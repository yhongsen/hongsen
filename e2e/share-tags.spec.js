import { test, expect } from "@playwright/test"
import { siteMetadata } from "../gatsby-config"
import {
    albums,
    blockPhotoDownloads,
    contentPages,
    getPhotos,
    openGallery,
    pagePaths,
} from "./helpers"

// These pages have no share image
const PAGES_WITHOUT_IMAGE = ["/404"]

// Pages in src/pages have their title and description in their code. Those without a description
// use the site's.
const SRC_PAGES = {
    "/404": { title: "404: Not Found" },
    "/about": { title: "About" },
    "/design": {
        title: "Design",
        description: "A collection of freelance and personal design projects I've worked on.",
    },
    "/travel": {
        title: "Travel",
        description: "A collection of travel photos from my trips from over the years.",
    },
}

// Pages also have tags that are the same everywhere, e.g. the viewport. These are the others.
const PAGE_TAGS = [
    "description",
    "keywords",
    "og:title",
    "og:description",
    "og:type",
    "twitter:title",
    "twitter:description",
    "twitter:card",
]
// Every page has these, except the 404 page, which is shown at every unknown address
const URL_TAGS = ["og:url"]
const PAGES_WITHOUT_URL = ["/404"]
const IMAGE_TAGS = ["og:image", "og:image:width", "og:image:height"]
const SHARED_TAGS = ["generator", "theme-color", "viewport"]

const getTabTitle = (title) => (title ? `${title} | ${siteMetadata.title}` : siteMetadata.title)

// Returns the name and content of each tag. Tags without a name are left out, e.g. the charset.
const readTags = (page) =>
    page.locator("meta[name], meta[property]").evaluateAll((tags) =>
        tags.map((tag) => ({
            name: tag.getAttribute("name") ?? tag.getAttribute("property"),
            content: tag.getAttribute("content"),
        }))
    )

// An album's description is the start of its text
const getDescription = async (page, path) => {
    if (SRC_PAGES[path]) {
        return SRC_PAGES[path].description ?? siteMetadata.description
    }
    const texts = await page.locator(".header-description").allTextContents()
    return texts.join(" ").replace(/\s+/g, " ").trim() || siteMetadata.description
}

test.describe("in the served HTML", () => {
    // Search engines and link previews may read pages without running JavaScript
    test.use({ javaScriptEnabled: false })

    test.beforeEach(({ page }) => blockPhotoDownloads(page))

    // Unknown addresses get 404.html, which is built separately from the page at /404
    for (const servedPath of [...pagePaths, "/404.html"]) {
        test(`${servedPath} has the right title and tags`, async ({ page }) => {
            const path = servedPath.replace(/\.html$/, "")
            const { title } = SRC_PAGES[path] ?? contentPages.find((page) => page.path === path)
            await page.goto(servedPath)

            await expect(page.locator("html")).toHaveAttribute("lang", "en")
            // toHaveText() can't be used here, because it takes the text in <head> as empty
            expect(await page.locator("head title").allTextContents()).toEqual([getTabTitle(title)])

            const tags = await readTags(page)
            const hasUrl = !PAGES_WITHOUT_URL.includes(path)
            const hasImage = tags.some(({ name }) => name === "og:image")
            expect(hasImage, "has a share image, unless it's in PAGES_WITHOUT_IMAGE").toBe(
                !PAGES_WITHOUT_IMAGE.includes(path)
            )
            // Also fails for missing and repeated tags
            expect(tags.map(({ name }) => name).sort()).toEqual(
                [
                    ...PAGE_TAGS,
                    ...SHARED_TAGS,
                    ...(hasImage ? IMAGE_TAGS : []),
                    ...(hasUrl ? URL_TAGS : []),
                ].sort()
            )
            for (const { name, content } of tags) {
                expect(content?.trim(), name).toBeTruthy()
                expect(content, name).not.toMatch(/\[object Object\]|undefined/)
            }

            const {
                description,
                "og:image": image,
                "og:image:height": height,
                "og:image:width": width,
                ...others
            } = Object.fromEntries(tags.map(({ name, content }) => [name, content]))
            expect(others).toMatchObject({
                keywords: siteMetadata.keywords.join(","),
                "og:title": title || siteMetadata.title,
                "og:description": description,
                "og:type": "website",
                "twitter:title": title || siteMetadata.title,
                "twitter:description": description,
                "twitter:card": hasImage ? "summary_large_image" : "summary",
            })

            const urls = hasUrl ? [`${siteMetadata.siteUrl}${path}`] : []
            const canonicalUrls = await page
                .locator('head link[rel="canonical"]')
                .evaluateAll((links) => links.map((link) => link.getAttribute("href")))
            expect(canonicalUrls).toEqual(urls)
            expect(tags.filter(({ name }) => name === "og:url").map((tag) => tag.content)).toEqual(
                urls
            )

            // Long descriptions are cut off after a word, with "…" at the end
            const fullDescription = await getDescription(page, path)
            if (description.endsWith("…")) {
                expect(description.length).toBeGreaterThan(100)
                expect(fullDescription.slice(0, description.length - 1)).toBe(
                    description.slice(0, -1)
                )
            } else {
                expect(description).toBe(fullDescription)
            }

            if (hasImage) {
                const { origin, pathname } = new URL(image)
                expect(origin).toBe(siteMetadata.siteUrl)

                // Open the share image itself, from the build that's being tested
                await page.unrouteAll()
                const response = await page.goto(pathname)
                expect(response.status(), pathname).toBe(200)
                const size = await page
                    .locator("img")
                    .evaluate((img) => ({ height: img.naturalHeight, width: img.naturalWidth }))
                expect({ height: Number(height), width: Number(width) }).toEqual(size)
            }
        })
    }
})

test.describe("the share image is", () => {
    test.beforeEach(({ page }) => blockPhotoDownloads(page))

    // Gatsby adds the file's hash to its name, e.g. japan-01.jpg -> japan-01-<hash>.jpg
    const getShareImage = async (page) => {
        const urls = await page
            .locator('meta[property="og:image"]')
            .evaluateAll((tags) => tags.map(({ content }) => content))
        expect(urls).toHaveLength(1)
        const [url] = urls
        return decodeURIComponent(new URL(url).pathname)
            .split("/")
            .pop()
            .replace(/-[0-9a-f]{32}(\.\w+)$/, "$1")
    }

    for (const album of contentPages.filter(({ path }) => !PAGES_WITHOUT_IMAGE.includes(path))) {
        test(`the first horizontal photo on ${album.path}`, async ({ page }) => {
            await openGallery(page, album)
            const firstHorizontal = await getPhotos(page).evaluateAll((photos) =>
                photos.findIndex(({ offsetHeight, offsetWidth }) => offsetWidth >= offsetHeight)
            )
            expect(await getShareImage(page)).toBe(album.photos[firstHorizontal]?.originalFileName)
        })
    }

    for (const path of ["/travel", "/design"]) {
        test(`the first album's cover on ${path}`, async ({ page }) => {
            await page.goto(path)
            const link = page.getByRole("main").getByRole("link").first()
            const albumPath = await link.getAttribute("href")
            const { originalHero } = albums.find((album) => album.path === albumPath)
            expect(await getShareImage(page)).toBe(originalHero)
        })
    }
})

// Gatsby replaces the tags in the browser, instead of loading a new page
test(
    "title and tags change when following links, and after going back",
    { tag: ["@firefox", "@webkit"] },
    async ({ page }) => {
        // Compares all tags with the page's served HTML, which is tested above, so tags that are
        // left over from the previous page also fail the test
        const expectTagsOf = async ({ path, title }) => {
            await expect(page).toHaveTitle(getTabTitle(title))
            await expect.poll(() => new URL(page.url()).pathname).toBe(path)
            await expect(async () => {
                const { current, served } = await page.evaluate(async () => {
                    const getTags = (doc) =>
                        [
                            ...doc.head.querySelectorAll(
                                "title, meta[name], meta[property], link[rel=canonical]"
                            ),
                        ]
                            .map((tag) => {
                                // Leave out the mark that Gatsby uses to find its own tags
                                const attributes = [...tag.attributes]
                                    .filter(({ name }) => name !== "data-gatsby-head")
                                    .map(({ name, value }) => `${name}="${value}"`)
                                    .sort()
                                return [tag.localName, ...attributes, tag.textContent].join(" ")
                            })
                            .sort()
                    const html = await (await fetch(window.location.href)).text()
                    return {
                        current: getTags(document),
                        served: getTags(new DOMParser().parseFromString(html, "text/html")),
                    }
                })
                expect(current).toEqual(served)
            }).toPass({ timeout: 5000 })
            await expect(page.locator("html")).toHaveAttribute("lang", "en")
        }

        const getSubAlbums = (parent) => albums.filter((album) => album.parent === parent.path)
        const parent = albums.find((album) => getSubAlbums(album).length > 0)
        const [subAlbum] = getSubAlbums(parent)
        const home = contentPages.find((page) => page.path === "/")
        const getPage = (path) => ({ path, ...SRC_PAGES[path] })
        const main = page.getByRole("main")
        const menu = page.getByRole("navigation")

        // Goes between pages with and without a share image, and between two with the same template
        const steps = [
            [menu.getByRole("link", { name: "About", exact: true }), getPage("/about")],
            [menu.getByRole("link", { name: "Travel", exact: true }), getPage("/travel")],
            [main.getByRole("link", { name: parent.title }), parent],
            [main.getByRole("link", { name: subAlbum.menuTitle, exact: true }), subAlbum],
            [menu.getByRole("link", { name: "Design", exact: true }), getPage("/design")],
            [page.getByRole("link", { name: siteMetadata.title, exact: true }).first(), home],
        ]

        await blockPhotoDownloads(page)
        await openGallery(page, home)
        await expectTagsOf(home)
        // Goes missing if a link loads a new page, which would get the right tags by itself
        await page.evaluate(() => (window.isSameLoad = true))

        for (const [link, target] of steps) {
            await link.click()
            await expectTagsOf(target)
        }

        const visited = [home, ...steps.map(([, target]) => target)]
        for (const target of visited.slice(0, -1).reverse()) {
            await page.goBack()
            await expectTagsOf(target)
        }
        await page.goForward()
        await expectTagsOf(visited[1])
        expect(await page.evaluate(() => window.isSameLoad)).toBe(true)
    }
)
