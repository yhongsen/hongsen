import fs from "fs"
import path from "path"
import { test, expect } from "@playwright/test"
import { PUBLIC_DIR, pagePaths } from "./helpers"

// GitHub Pages is meant for sites of up to 1 GB. Together, the original photos are over 800 MB,
// so none of them may be in the build. These tests read the build from `public`, where Gatsby copies
// an original as soon as a query asks for one.

const readFile = (...paths) => fs.readFileSync(path.join(PUBLIC_DIR, ...paths), "utf8")

// Originals are at /static/<name>-<hash>.jpg or /static/<hash>/<name>.jpg, depending on the
// query. Resized photos are one folder deeper, at /static/<hash>/<settings>/<name>.jpg.
const ORIGINAL = /\/static\/(?:[0-9a-f]{32}\/)?[^/"]+\.(?:jpe?g|png)/g

const findOriginals = (text) => [...new Set(text.match(ORIGINAL))]

const RESIZED = /\/static\/[0-9a-f]{32}\/[^/"]+\/[^/"]+\.\w+/g

// Returns a page's share image, its data, and everything that its HTML and data mention
const readPage = (pagePath) => {
    const html = readFile(pagePath, "index.html")
    const data = readFile("page-data", pagePath === "/" ? "index" : pagePath, "page-data.json")
    const queries = JSON.parse(data).staticQueryHashes.map((hash) =>
        readFile("page-data", "sq", "d", `${hash}.json`)
    )
    const [, shareImage] = html.match(/<meta property="og:image" content="([^"]+)"/) ?? []
    return {
        data,
        path: pagePath,
        shareImage: shareImage && new URL(shareImage).pathname,
        text: [html, data, ...queries].join("\n"),
    }
}

test("pages don't use original photos", () => {
    const problems = pagePaths.map(readPage).flatMap(({ path, text }) => {
        const originals = findOriginals(text)
        return originals.length ? [`${path} has ${originals.length}, e.g. ${originals[0]}`] : []
    })
    expect(problems).toEqual([])
})

// A second format would double the size of the site. And the lightbox would use the other format than
// the gallery, so photos would download again when they're opened.
test("photos are only resized to WebP, except share images", () => {
    const pages = pagePaths.map(readPage)
    const shareImages = pages.map(({ shareImage }) => shareImage)
    const files = pages.flatMap(({ data }) => data.match(RESIZED) ?? [])
    expect(files.length).toBeGreaterThan(0)
    const others = files.filter((file) => !file.endsWith(".webp") && !shareImages.includes(file))
    expect(others).toEqual([])
})

// Also finds originals that no page mentions, e.g. after a query in gatsby-node.js
test("the build has no pile of original photos", () => {
    const originals = fs
        .readdirSync(path.join(PUBLIC_DIR, "static"), { recursive: true })
        .flatMap((file) => findOriginals(`/static/${file.replaceAll("\\", "/")}`))

    // Gatsby never deletes originals of earlier builds from `public`. Share images used to be
    // originals, so an older build can have left one for each page.
    expect(
        originals.length,
        `public/static has ${originals.length} original photos, e.g. ${originals[0]}. ` +
            `If an earlier build left them, run "yarn clean" and build again.`
    ).toBeLessThanOrEqual(pagePaths.length)
})
