// Replaces the images in e2e/screenshots with the new set from CI's run for the current commit.
// CI only makes a new set when a screenshot has changed or is missing. Doesn't commit anything.
//
// This is a Node script so that it also works in cmd on Windows.

import { spawnSync } from "child_process"
import fs from "fs"
import { createRequire } from "module"
import os from "os"
import path from "path"
import { fileURLToPath } from "url"

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const SAVED_DIR = path.join(ROOT, "e2e", "screenshots")
// Ignored by Git, and on the same disk as the saved images, so folders can be moved between them
const RESULTS_DIR = path.join(ROOT, "screenshot-results")

// These match .github/workflows/test.yml
const WORKFLOW = "test.yml"
const ARTIFACT = "new-screenshots"

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

const require = createRequire(import.meta.url)

const run = (command, args, env) =>
    spawnSync(command, args, { cwd: ROOT, encoding: "utf8", env: { ...process.env, ...env } })

const git = (...args) => {
    const { error, status, stderr, stdout } = run("git", args)
    if (error || status !== 0) {
        throw new Error(`Git failed: ${error?.message ?? stderr.trim()}`)
    }
    return stdout.trim()
}

const gh = (...args) => {
    const { error, status, stderr, stdout } = run("gh", args)
    if (error?.code === "ENOENT") {
        throw new Error("This needs GitHub's command line tool, gh: https://cli.github.com")
    }
    // gh stops with 4 when it's signed out. GitHub answers with 401 when the sign-in has expired.
    if (status === 4 || /HTTP 401/.test(stderr)) {
        throw new Error('gh is signed out of GitHub. Run "gh auth login" first.')
    }
    if (error || status !== 0) {
        throw new Error(
            `"gh ${args.slice(0, 2).join(" ")}" failed: ${error?.message ?? stderr.trim()}`
        )
    }
    return stdout
}

const isOnGitHub = (commit) => {
    try {
        gh("api", "--silent", `repos/{owner}/{repo}/commits/${commit}`)
        return true
    } catch (error) {
        if (/HTTP (404|422)/.test(error.message)) {
            return false
        }
        throw error
    }
}

// Returns the newest finished run for the commit that's checked out
const findRun = () => {
    const branch = git("branch", "--show-current")
    const commit = git("rev-parse", "HEAD")
    if (!branch) {
        throw new Error("No branch is checked out, so there's no run to look for.")
    }

    const fields = "createdAt,databaseId,headSha,status,url"
    const filters = ["--workflow", WORKFLOW, "--branch", branch, "--commit", commit]
    const [newest] = JSON.parse(gh("run", "list", ...filters, "--json", fields))
        .filter(({ headSha }) => headSha === commit)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

    const name = `${commit.slice(0, 8)} on ${branch}`
    if (!newest) {
        throw new Error(
            isOnGitHub(commit)
                ? `CI has no run for ${name}. It only runs for pull requests, so open one. If you've ` +
                      "just pushed, try again in a minute."
                : `${name} isn't on GitHub yet. Push it, and wait for its run to finish.`
        )
    }
    if (newest.status !== "completed") {
        throw new Error(`The run for ${name} isn't finished yet: ${newest.url}`)
    }
    return { ...newest, name }
}

// Downloads the new set into an empty folder
const download = ({ databaseId, name, url }, folder) => {
    const { artifacts } = JSON.parse(
        gh("api", `repos/{owner}/{repo}/actions/runs/${databaseId}/artifacts?name=${ARTIFACT}`)
    )
    if (artifacts.length === 0) {
        throw new Error(
            `The run for ${name} has no new screenshots. Either they all matched, or it stopped ` +
                `before comparing them: ${url}`
        )
    }
    if (artifacts.every(({ expired }) => expired)) {
        throw new Error(`GitHub has deleted the new screenshots by now. Re-run the tests: ${url}`)
    }
    gh("run", "download", `${databaseId}`, "--name", ARTIFACT, "--dir", folder)
}

// The tests have the names of their images as titles
const getExpectedNames = () => {
    const playwright = require.resolve("@playwright/test/cli")
    const args = [playwright, "test", "screenshots.spec.js", "--list", "--reporter=json"]
    const { status, stderr, stdout } = run(process.execPath, args, { SCREENSHOTS: "compare" })
    if (status !== 0) {
        throw new Error(`Couldn't list the screenshot tests: ${stderr || stdout}`)
    }
    const getTitles = ({ specs = [], suites = [] }) => [
        ...specs.map(({ title }) => title),
        ...suites.flatMap(getTitles),
    ]
    return getTitles(JSON.parse(stdout)).filter((title) => title.endsWith(".png"))
}

// Returns the content of each new image, by name. The files come from the internet, so nothing is
// used unless they're exactly the images that the tests expect.
const readImages = (folder, expectedNames) => {
    const entries = fs.readdirSync(folder, { withFileTypes: true })
    const names = entries.map(({ name }) => name)
    const problems = [
        ...names.filter((name) => !expectedNames.includes(name)).map((name) => `unknown: ${name}`),
        ...expectedNames.filter((name) => !names.includes(name)).map((name) => `missing: ${name}`),
    ]
    const images = new Map()
    for (const entry of entries.filter(({ name }) => expectedNames.includes(name))) {
        // False for folders, and for links to other files
        const content = entry.isFile() && fs.readFileSync(path.join(folder, entry.name))
        if (content && content.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
            images.set(entry.name, content)
        } else {
            problems.push(`not a PNG image: ${entry.name}`)
        }
    }
    if (problems.length > 0) {
        // Escapes characters that could do something in the terminal
        const list = problems.map((problem) => `  ${JSON.stringify(problem).slice(1, -1)}`)
        throw new Error(
            `The downloaded files aren't the ones in screenshots.spec.js, so nothing was changed:\n` +
                list.join("\n")
        )
    }
    return images
}

const readSavedImages = () => {
    const names = fs.existsSync(SAVED_DIR) ? fs.readdirSync(SAVED_DIR) : []
    return new Map(
        names
            .filter((name) => name.endsWith(".png"))
            .map((name) => [name, fs.readFileSync(path.join(SAVED_DIR, name))])
    )
}

// Moves the old images away only once all the new ones are on the disk
const replaceImages = (images) => {
    const newDir = path.join(RESULTS_DIR, "downloaded")
    const oldDir = path.join(RESULTS_DIR, "replaced")
    for (const dir of [newDir, oldDir]) {
        fs.rmSync(dir, { force: true, recursive: true })
    }
    fs.mkdirSync(newDir, { recursive: true })
    images.forEach((content, name) => fs.writeFileSync(path.join(newDir, name), content))

    const hasOldImages = fs.existsSync(SAVED_DIR)
    if (hasOldImages) {
        // Fails on Windows while another program has the folder open. Nothing has changed then.
        fs.renameSync(SAVED_DIR, oldDir)
    }
    try {
        fs.renameSync(newDir, SAVED_DIR)
    } catch (error) {
        if (hasOldImages) {
            fs.renameSync(oldDir, SAVED_DIR)
        }
        throw error
    }
    fs.rmSync(oldDir, { force: true, recursive: true })
}

const main = () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "new-screenshots-"))
    try {
        const latestRun = findRun()
        download(latestRun, folder)
        const newImages = readImages(folder, getExpectedNames())
        const oldImages = readSavedImages()

        const newNames = [...newImages.keys()].sort()
        const changes = [
            ...newNames.filter((name) => !oldImages.has(name)).map((name) => `added: ${name}`),
            ...newNames
                .filter(
                    (name) =>
                        oldImages.has(name) && !oldImages.get(name).equals(newImages.get(name))
                )
                .map((name) => `changed: ${name}`),
            ...[...oldImages.keys()]
                .filter((name) => !newImages.has(name))
                .map((name) => `removed: ${name}`),
        ]
        if (changes.length === 0) {
            console.log(
                `e2e/screenshots already has the images from the run for ${latestRun.name}.`
            )
            return
        }
        replaceImages(newImages)
        console.log(`Updated e2e/screenshots from the run for ${latestRun.name}:`)
        changes.forEach((change) => console.log(`  ${change}`))
        console.log("Nothing has been committed. Look at each of these images first.")
    } catch (error) {
        console.error(error.message)
        process.exitCode = 1
    } finally {
        fs.rmSync(folder, { force: true, recursive: true })
    }
}

main()
