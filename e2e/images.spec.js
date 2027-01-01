import { test, expect } from "@playwright/test"
import {
    albums,
    blockPhotoDownloads,
    breakpoints,
    DESKTOP,
    getLargestAlbum,
    getPhotoImages,
    homePage,
    openGallery,
    PHONE,
} from "./helpers"

const EAGER_COUNT = 6

const designAlbum = albums.find((album) => album.type === "design")

const getFileName = (url) => decodeURIComponent(url).split("/").pop()

// A photo has no size of its own until it's downloaded, or if it's broken. Most take a few
// milliseconds, so check often, but a busy computer can take seconds.
const expectToLoad = (image) =>
    expect
        .poll(
            () => image.evaluate((img) => (img.naturalWidth ? "loaded" : `${img.alt}: no photo`)),
            { intervals: [20, 50, 100], timeout: 15_000 }
        )
        .toBe("loaded")

// Photos start out transparent and fade in once they've loaded, which toBeVisible() ignores
const expectToShow = async (image) => {
    await expect(image).toBeInViewport()
    await expectToLoad(image)
    await expect(image).toHaveCSS("opacity", "1")
}

test.describe("every photo shows", { tag: "@webkit" }, () => {
    const pages = [
        { path: homePage.path, count: homePage.photos.length },
        { path: designAlbum.path, count: designAlbum.photos.length },
        ...["travel", "design"].map((type) => ({
            path: `/${type}`,
            count: albums.filter((album) => album.type === type && !album.isSubAlbum).length,
        })),
    ]
    pages.forEach(({ path, count }) => {
        test(`on ${path}`, async ({ page }) => {
            // Scrolling through a whole gallery can take long on a busy computer
            test.slow()
            await page.goto(path)
            const images = page.locator("main img[data-main-image]")
            await expect(images).toHaveCount(count)
            // Photos further down only download once they're scrolled to
            for (const image of await images.all()) {
                await image.scrollIntoViewIfNeeded()
                await expectToShow(image)
            }
        })
    })
})

test.describe("loading", { tag: ["@firefox", "@webkit"] }, () => {
    // One column of large photos in a low window, so that most photos are far away
    test.use({ viewport: { width: breakpoints.mobile + 60, height: 400 } })

    // Browsers download lazy photos before they're scrolled to. Chromium has the longest
    // distance, up to 2500px on slow connections.
    const FAR = 3000

    // Returns the names of the photos that are far below or above the window. A photo that's in
    // the gallery twice only counts if both are far away.
    const getFarPhotos = async (page, names) => {
        const isFar = await getPhotoImages(page).evaluateAll(
            (images, far) =>
                images.map((image) => {
                    const { bottom, top } = image.getBoundingClientRect()
                    return top > window.innerHeight + far || bottom < -far
                }),
            FAR
        )
        const closeNames = names.filter((_, i) => !isFar[i])
        return names.filter((name) => !closeNames.includes(name))
    }

    test(`the first ${EAGER_COUNT} photos download right away, and others when they're close`, async ({
        page,
    }) => {
        const names = homePage.photos.map(({ fileName }) => fileName)
        const requested = new Set()
        page.on("request", (request) => {
            if (request.resourceType() === "image") {
                requested.add(getFileName(request.url()))
            }
        })
        const getRequested = (photos) => photos.filter((name) => requested.has(name))

        await openGallery(page, homePage)
        const images = getPhotoImages(page)
        const eager = names.slice(0, EAGER_COUNT)
        await expect.poll(() => getRequested(eager)).toEqual(eager)
        // Once these are done, any others that were going to download have been requested
        for (let i = 0; i < EAGER_COUNT; i++) {
            await expectToLoad(images.nth(i))
        }

        const farFromTop = (await getFarPhotos(page, names)).filter((name) => !eager.includes(name))
        expect(farFromTop.length, "photos far from the top").toBeGreaterThan(0)
        expect(getRequested(farFromTop), "far photos requested at the top").toEqual([])

        // Jump to the end, past the photos in the middle
        await images.last().scrollIntoViewIfNeeded()
        await expectToShow(images.last())
        const farFromBoth = (await getFarPhotos(page, names)).filter((name) =>
            farFromTop.includes(name)
        )
        expect(farFromBoth.length, "photos far from both ends").toBeGreaterThan(0)
        expect(getRequested(farFromBoth), "far photos requested at the end").toEqual([])
    })
})

/**
 * For each photo, returns how many pixels wide it's shown, how wide its file is, and the widths
 * of the files that the browser could choose from.
 */
const measureFiles = (images) =>
    images.evaluateAll((imgs) =>
        imgs.map((img) => {
            const sources = [...img.parentElement.querySelectorAll("source"), img]
            const files = sources.flatMap(({ srcset }) =>
                // e.g. "/small.jpg 512w, /large.jpg 1024w"
                srcset.split(",").map((file) => {
                    const [url, width] = file.trim().split(/\s+/)
                    return { url: new URL(url, document.baseURI).href, width: parseInt(width) }
                })
            )
            return {
                alt: img.alt,
                shown: img.getBoundingClientRect().width * window.devicePixelRatio,
                chosen: files.find(({ url }) => url === img.currentSrc)?.width,
                offered: files.map(({ width }) => width).sort((a, b) => a - b),
            }
        })
    )

test.describe("photo files suit the screen", { tag: ["@firefox", "@webkit"] }, () => {
    // Browsers reuse larger files that they already have, so each screen needs its own test:
    // every test starts with an empty cache
    const screens = [
        { name: "desktop", viewport: DESKTOP, deviceScaleFactor: 1 },
        { name: "2x desktop", viewport: DESKTOP, deviceScaleFactor: 2 },
        { name: "2x tablet", viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2 },
        { name: "3x phone", viewport: PHONE, deviceScaleFactor: 3 },
    ]
    screens.forEach(({ name, viewport, deviceScaleFactor }) => {
        test.describe(name, () => {
            test.use({ viewport, deviceScaleFactor })

            // With a maxExtraWidth of 1, browsers have to choose the smallest file that's as wide as
            // the photo is shown
            const pages = [
                {
                    path: homePage.path,
                    count: homePage.photos.length,
                    isLargeEnough: true,
                    maxExtraWidth: 1,
                },
                {
                    path: "/travel",
                    count: albums.filter(({ isSubAlbum, type }) => type === "travel" && !isSubAlbum)
                        .length,
                    isLargeEnough: true,
                    maxExtraWidth: 1,
                },
                {
                    path: designAlbum.path,
                    count: designAlbum.photos.length,
                    // Some design photos are smaller than a 2x desktop needs, even at full size
                    isLargeEnough: false,
                    // The `sizes` of design photos leave out the page's padding, so they ask for up to
                    // 21% more, or 30% where scrollbars take up space
                    maxExtraWidth: 1.35,
                },
            ]
            pages.forEach(({ path, count, isLargeEnough, maxExtraWidth }) => {
                test(`${path} is sharp, without needlessly large files`, async ({ page }) => {
                    // Scrolling through a whole gallery can take long on a busy computer
                    test.slow()
                    await page.goto(path)
                    const images = page.locator("main img[data-main-image]")
                    await expect(images).toHaveCount(count)
                    for (const image of await images.all()) {
                        await image.scrollIntoViewIfNeeded()
                        await expectToLoad(image)
                    }

                    const photos = await measureFiles(images)
                    photos.forEach(({ alt, shown, chosen, offered }) => {
                        const largest = offered[offered.length - 1]
                        expect(chosen, `${alt}: file width is enough`).toBeGreaterThanOrEqual(
                            Math.floor(isLargeEnough ? shown : Math.min(shown, largest))
                        )

                        const enough = offered.find((width) => width >= shown * maxExtraWidth)
                        expect(chosen, `${alt}: file width isn't too much`).toBeLessThanOrEqual(
                            enough ?? largest
                        )
                    })
                })
            })
        })
    })
})

test("photos are sent as WebP", { tag: ["@firefox", "@webkit"] }, async ({ page }) => {
    const types = []
    page.on("response", (response) => {
        if (new URL(response.url()).pathname.startsWith("/static/")) {
            types.push(response.headers()["content-type"])
        }
    })
    await openGallery(page, homePage)
    await expectToShow(getPhotoImages(page).first())
    expect([...new Set(types)]).toEqual(["image/webp"])
})

test.describe("photos don't get their own GPU layers, which crash iPhones when zooming", () => {
    const screens = [
        { name: "phone", viewport: PHONE },
        { name: "desktop", viewport: DESKTOP },
    ]
    screens.forEach(({ name, viewport }) => {
        test(`on a ${name}`, async ({ page }) => {
            await blockPhotoDownloads(page)
            await page.setViewportSize(viewport)
            await openGallery(page, getLargestAlbum("travel"))

            const styles = await getPhotoImages(page).evaluateAll((images) =>
                images.map((image) => {
                    const { transform, willChange } = getComputedStyle(image)
                    return `transform: ${transform}; will-change: ${willChange}`
                })
            )
            expect([...new Set(styles)]).toEqual(["transform: none; will-change: auto"])
        })
    })
})
