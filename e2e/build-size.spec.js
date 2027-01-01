import fs from "fs"
import path from "path"
import { test, expect } from "@playwright/test"
import { pagePaths } from "./helpers"

// GitHub Pages is meant for sites of up to 1 GB. Together, the original photos are over 800 MB,
// so only the ones that are used as share images may be in the build. These tests read the build
// from `public`, where Gatsby copies an original as soon as a query asks for one.

const PUBLIC_DIR = path.join(__dirname, "..", "public")

const readFile = (...paths) => fs.readFileSync(path.join(PUBLIC_DIR, ...paths), "utf8")

// Originals are at /static/<name>-<hash>.jpg or /static/<hash>/<name>.jpg, depending on the
// query. Resized photos are one folder deeper, at /static/<hash>/<settings>/<name>.jpg.
const ORIGINAL = /\/static\/(?:[0-9a-f]{32}\/)?[^/"]+\.(?:jpe?g|png)/g

const findOriginals = (text) => [...new Set(text.match(ORIGINAL))]

const RESIZED = /\/static\/[0-9a-f]{32}\/[^/"]+\/[^/"]+\.\w+/g

// The hash of the file's content. Unlike the name, it's written the same way everywhere.
const getHash = (file) => file.match(/[0-9a-f]{32}/g)?.pop()

// Returns a page's share image, and the originals that its HTML and its data mention
const readPage = (pagePath) => {
    const html = readFile(pagePath, "index.html")
    const data = readFile("page-data", pagePath === "/" ? "index" : pagePath, "page-data.json")
    const queries = JSON.parse(data).staticQueryHashes.map((hash) =>
        readFile("page-data", "sq", "d", `${hash}.json`)
    )
    const [shareImage] = html.match(/<meta property="og:image" content="[^"]+"/) ?? []
    return {
        path: pagePath,
        originals: findOriginals([html, data, ...queries].join("\n")),
        shareImage: shareImage && getHash(shareImage),
    }
}

test("pages only use original photos as their share image", () => {
    const problems = pagePaths.map(readPage).flatMap(({ path, originals, shareImage }) => {
        const others = originals.filter((file) => getHash(file) !== shareImage)
        return others.length ? [`${path} has ${others.length} others, e.g. ${others[0]}`] : []
    })
    expect(problems).toEqual([])
})

// A second format would double the size of the site. And the lightbox would use the other format than
// the gallery, so photos would download again when they're opened.
test("photos are only resized to WebP", () => {
    const files = pagePaths.flatMap((pagePath) => {
        const folder = pagePath === "/" ? "index" : pagePath
        return readFile("page-data", folder, "page-data.json").match(RESIZED) ?? []
    })
    expect(files.length).toBeGreaterThan(0)
    expect(files.filter((file) => !file.endsWith(".webp"))).toEqual([])
})

// Also finds originals that no page mentions, e.g. after a query in gatsby-node.js
test("the build has no pile of unused original photos", () => {
    const shareImages = pagePaths.map((pagePath) => readPage(pagePath).shareImage)
    const unused = fs
        .readdirSync(path.join(PUBLIC_DIR, "static"), { recursive: true })
        .map((file) => `/static/${file.replaceAll("\\", "/")}`)
        .filter((file) => findOriginals(file).length && !shareImages.includes(getHash(file)))

    // Gatsby never deletes originals of earlier builds from `public`. Pull requests start from
    // a build of master, which can leave each page's previous share image.
    expect(
        unused.length,
        `public/static has ${unused.length} original photos that aren't share images, ` +
            `e.g. ${unused[0]}. If an earlier build left them, run "yarn clean" and build again.`
    ).toBeLessThanOrEqual(pagePaths.length)
})
