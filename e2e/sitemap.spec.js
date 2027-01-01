import fs from "fs"
import path from "path"
import { test, expect } from "@playwright/test"
import { siteMetadata } from "../gatsby-config"
import {
    blockPhotoDownloads,
    contentPages,
    getLargestAlbum,
    getPhotoImages,
    openGallery,
    pagePaths,
    PUBLIC_DIR,
} from "./helpers"

const toUrl = (pagePath) => `${siteMetadata.siteUrl}${pagePath}`

// Returns the file in the build that's served at a URL
const getFile = (url) => {
    const { origin, pathname } = new URL(url)
    expect(origin).toBe(siteMetadata.siteUrl)
    return path.join(PUBLIC_DIR, decodeURIComponent(pathname))
}

const matchAll = (text, regex) => [...text.matchAll(regex)].map(([, match]) => match)

// Finds the sitemap through robots.txt, like search engines do
const readSitemap = () => {
    const robots = fs.readFileSync(path.join(PUBLIC_DIR, "robots.txt"), "utf8")
    const indexUrls = matchAll(robots, /^Sitemap: (.+)$/gm)
    expect(indexUrls, "sitemaps in robots.txt").toHaveLength(1)

    const index = fs.readFileSync(getFile(indexUrls[0]), "utf8")
    return matchAll(index, /<loc>(.+?)<\/loc>/g)
        .map((url) => fs.readFileSync(getFile(url), "utf8"))
        .flatMap((sitemap) => matchAll(sitemap, /<url>(.+?)<\/url>/gs))
        .map((entry) => ({
            url: matchAll(entry, /<loc>(.+?)<\/loc>/g)[0],
            photoUrls: matchAll(entry, /<image:loc>(.+?)<\/image:loc>/g),
        }))
}

test.describe("the sitemap", () => {
    test("lists every page, except the 404 page", () => {
        const urls = readSitemap().map(({ url }) => url)
        const expectedUrls = pagePaths.filter((path) => path !== "/404").map(toUrl)
        expect(urls.sort()).toEqual(expectedUrls.sort())
    })

    test("lists each gallery's photos in order", () => {
        const pages = readSitemap().filter(({ photoUrls }) => photoUrls.length > 0)
        const photos = pages.map(({ photoUrls, url }) => [
            url,
            photoUrls.map((photoUrl) => path.basename(getFile(photoUrl))),
        ])
        const expectedPhotos = contentPages.map((page) => [
            toUrl(page.path),
            page.photos.map(({ fileName }) => fileName),
        ])
        expect(Object.fromEntries(photos)).toEqual(Object.fromEntries(expectedPhotos))

        const missingFiles = pages
            .flatMap(({ photoUrls }) => photoUrls.map(getFile))
            .filter((file) => !fs.existsSync(file))
        expect(missingFiles).toEqual([])
    })

    // Travel and design pages resize their photos differently. Google asks for one URL per photo.
    for (const type of ["travel", "design"]) {
        test(`uses the same photo URLs as a ${type} page`, async ({ page }) => {
            const album = getLargestAlbum(type)
            await blockPhotoDownloads(page)
            await openGallery(page, album)
            const sources = await getPhotoImages(page).evaluateAll((images) =>
                images.map((image) => image.src)
            )
            const { photoUrls } = readSitemap().find(({ url }) => url === toUrl(album.path))
            expect(photoUrls.map((url) => new URL(url).pathname)).toEqual(
                sources.map((src) => new URL(src).pathname)
            )
        })
    }
})
