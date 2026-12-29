// Formats a file with Prettier right after Claude Code edits it. Runs as a hook, see
// .claude/settings.json. Written in Node because Windows doesn't come with jq.
import fs from "node:fs"
import path from "node:path"

// The same file types as "lint-staged" in package.json
const FORMATTED_FILES = /\.(js|jsx|mjs|cjs|json|md|css|scss)$/i

// Resolves symlinks. On Windows, also settles the drive letter's case.
const realPath = (file) => {
    try {
        return fs.realpathSync.native(file)
    } catch {
        return null
    }
}

const isInside = (folder, file) => {
    const relative = path.relative(folder, file)
    return relative !== "" && relative.split(path.sep)[0] !== ".." && !path.isAbsolute(relative)
}

// A worktree inside the project has its own ignore files, so start from the file
const findCheckout = (file) => {
    let folder = path.dirname(file)
    while (!fs.existsSync(path.join(folder, ".git"))) {
        const parent = path.dirname(folder)
        if (parent === folder) return null
        folder = parent
    }
    return folder
}

const loadPrettier = async () => {
    try {
        return (await import("prettier")).default
    } catch (error) {
        if (error.code === "ERR_MODULE_NOT_FOUND") return null
        throw error
    }
}

const main = async () => {
    const input = JSON.parse(fs.readFileSync(0, "utf8"))
    // The hook's command starts this in the project's folder
    const project = realPath(process.cwd())
    const file = realPath(input.tool_input?.file_path ?? "")
    if (!file || !isInside(project, file) || !FORMATTED_FILES.test(file)) return

    const prettier = await loadPrettier()
    if (!prettier) return

    // Prettier's own command skips files in these too
    const checkout = findCheckout(file) ?? project
    const { ignored, inferredParser } = await prettier.getFileInfo(file, {
        ignorePath: [".gitignore", ".prettierignore"].map((name) => path.join(checkout, name)),
    })
    if (ignored || !inferredParser) return

    const original = fs.readFileSync(file)
    const source = original.toString("utf8")
    // Not UTF-8, so writing it back would damage it
    if (!Buffer.from(source).equals(original)) return

    const options = await prettier.resolveConfig(file, { editorconfig: true })
    try {
        const formatted = await prettier.format(source, {
            ...options,
            filepath: file,
        })
        // Leave it alone if it was saved again in the meantime
        if (formatted !== source && fs.readFileSync(file).equals(original)) {
            fs.writeFileSync(file, formatted)
        }
    } catch (error) {
        // Usually a syntax error, often because more edits are coming. Passes it on as
        // a note, because a failing exit code would show up as a broken hook.
        const note = `Prettier couldn't format ${file}: ${error.message}`
        const output = {
            hookEventName: "PostToolUse",
            additionalContext: note,
        }
        console.log(JSON.stringify({ hookSpecificOutput: output }))
    }
}

main()
