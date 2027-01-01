import fs from "fs"
import path from "path"
import { test, expect } from "@playwright/test"
import yaml from "js-yaml"

const ROOT = path.join(__dirname, "..")

// Returns the paths of a folder's files from the project's folder, with "/" on Windows too
const listFiles = (dir, extension) =>
    fs
        .readdirSync(path.join(ROOT, dir), { recursive: true })
        .filter((file) => file.endsWith(extension))
        .map((file) => `${dir}/${file.replaceAll("\\", "/")}`)

const readFile = (file) => fs.readFileSync(path.join(ROOT, file), "utf8")

// macOS and Windows find files whose upper and lower case is different, but Linux doesn't, and
// the site is built there in CI. So look for the exact names in each folder.
const exists = (file) =>
    file.split("/").every((name, i, names) => {
        const folder = path.join(ROOT, ...names.slice(0, i))
        return fs.existsSync(folder) && fs.readdirSync(folder).includes(name)
    })

// Returns what's wrong with a path that's written in a content file, if anything
const findProblems = (file, field, value, extensions) => {
    if (typeof value !== "string") {
        return [`${file}: "${field}" has no path`]
    }
    const target = path.posix.join(path.posix.dirname(file), value)
    if (!exists(target)) {
        return [`${file}: "${field}" is ${value}, but there's no ${target} with that exact name`]
    }
    if (!extensions.includes(path.posix.extname(target))) {
        return [`${file}: "${field}" is ${value}, but it has to be ${extensions.join(" or ")}`]
    }
    return []
}

// .gitattributes only sends these to Git LFS
const PHOTO_EXTENSIONS = [".jpg", ".png"]

test("every page's cover, share image and gallery file exist", () => {
    const pages = listFiles("content/pages", ".md")
    expect(pages.length).toBeGreaterThan(0)
    const problems = pages.flatMap((file) => {
        const frontmatter = yaml.load(readFile(file).split("---")[1])
        // A page can leave these out, but not leave them empty
        return [
            ["hero", PHOTO_EXTENSIONS],
            ["shareImage", PHOTO_EXTENSIONS],
            ["photos", [".yaml"]],
        ].flatMap(([field, extensions]) =>
            field in frontmatter ? findProblems(file, field, frontmatter[field], extensions) : []
        )
    })
    expect(problems).toEqual([])
})

test("every photo in the galleries exists", () => {
    const galleries = listFiles("content/galleries", ".yaml")
    expect(galleries.length).toBeGreaterThan(0)
    const problems = galleries.flatMap((file) =>
        yaml
            .load(readFile(file))
            .flatMap(({ image }) => findProblems(file, "image", image, PHOTO_EXTENSIONS))
    )
    expect(problems).toEqual([])
})
