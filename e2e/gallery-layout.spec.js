import { test, expect } from "@playwright/test"
import {
    blockPhotoDownloads,
    breakpoints,
    collectErrors,
    contentPages,
    DESKTOP,
    getColumnCount,
    getGallery,
    getLargestAlbum,
    getPhotoImages,
    homePage,
    openGallery,
    pagePaths,
    PHONE,
} from "./helpers"

const TABLET = { width: 820, height: 1180 }

const PHOTO_GAP = 20
// The gaps grow by up to 1px, so that columns with whole widths can fill the gallery
const MAX_EXTRA_GAP = 1
// Photo heights are rounded down to whole pixels, so a photo's edge can be about 1px off
const ROUNDING = 2

// The home page and design albums have their own column rules
const galleries = [homePage, getLargestAlbum("travel"), getLargestAlbum("design")]

const max = (numbers) => Math.max(...numbers)
const min = (numbers) => Math.min(...numbers)

/**
 * Measures the gallery, its photos, and what comes after it. These are all measured at once, so
 * that a resize can't happen in between.
 */
const measure = (page) =>
    getGallery(page).evaluate((gallery) => {
        const getBox = (element) => {
            const { bottom, left, right, top, width } = element.getBoundingClientRect()
            return { bottom, left, right, top, width }
        }
        return {
            gallery: getBox(gallery),
            photos: [...gallery.querySelectorAll("img[data-main-image]")].map((image) => ({
                alt: image.alt,
                ...getBox(image),
            })),
            backToTop: getBox(document.querySelector("button[aria-label='Back to top']")),
            footer: getBox(document.querySelector("footer")),
        }
    })

/**
 * Checks that photos are in tidy columns, and that each one is in the column that was the
 * shortest when it was placed.
 */
const expectTidyColumns = async (page, { photos: { length: photoCount }, type }) => {
    // The gallery rearranges shortly after a resize, so try until it's settled
    await expect(async () => {
        const { gallery, photos, backToTop, footer } = await measure(page)
        expect(photos).toHaveLength(photoCount)

        const lefts = [...new Set(photos.map(({ left }) => left))].sort((a, b) => a - b)
        expect(lefts.length, `columns in a ${gallery.width}px wide gallery`).toBe(
            Math.min(getColumnCount(gallery.width, type), photoCount)
        )

        const widths = photos.map(({ width }) => width)
        expect(max(widths) - min(widths), "difference in photo widths").toBeLessThan(0.1)
        const [photoWidth] = widths

        // Columns fill the gallery, with even gaps
        expect(Math.abs(lefts[0] - gallery.left), "px left of the columns").toBeLessThan(0.5)
        const lastRight = lefts[lefts.length - 1] + photoWidth
        expect(Math.abs(gallery.right - lastRight), "px right of the columns").toBeLessThan(0.5)
        lefts.slice(1).forEach((left, i) => {
            const gap = left - (lefts[i] + photoWidth)
            expect(gap, `gap after column ${i + 1}`).toBeGreaterThan(PHOTO_GAP - 0.1)
            expect(gap, `gap after column ${i + 1}`).toBeLessThan(PHOTO_GAP + MAX_EXTRA_GAP + 0.1)
        })

        // Follow the photos in order, keeping track of where each column ends
        const columnEnds = lefts.map(() => null)
        photos.forEach(({ alt, bottom, left, top }, i) => {
            const name = `photo ${i + 1} (${alt})`
            const column = lefts.indexOf(left)
            const end = columnEnds[column]
            const isFirst = end === null

            // Empty columns are the shortest, and are filled from the left
            const firstEmpty = columnEnds.indexOf(null)
            if (firstEmpty !== -1) {
                expect(column, `column of ${name}`).toBe(firstEmpty)
            } else {
                expect(end - min(columnEnds), `px that ${name} could be higher`).toBeLessThan(
                    ROUNDING
                )
            }

            const gap = isFirst ? top - gallery.top : top - end
            const expectedGap = isFirst ? 0 : PHOTO_GAP
            expect(gap, `gap above ${name}`).toBeGreaterThan(expectedGap - ROUNDING)
            expect(gap, `gap above ${name}`).toBeLessThan(expectedGap + MAX_EXTRA_GAP + ROUNDING)
            columnEnds[column] = bottom
        })

        // The photos are positioned by hand, so the page doesn't make room for them by itself
        const lastBottom = max(photos.map(({ bottom }) => bottom))
        expect(backToTop.top, "top of the button below").toBeGreaterThanOrEqual(lastBottom)
        expect(footer.top, "top of the footer").toBeGreaterThanOrEqual(lastBottom)
    }).toPass({ timeout: 10_000 })
}

// Resizes the window until the gallery has the given width. The difference between the two
// depends on the page's padding, and on whether scrollbars take up space.
const resizeGalleryTo = async (page, width) => {
    await expect(async () => {
        const { width: currentWidth } = await getGallery(page).boundingBox()
        const viewport = page.viewportSize()
        await page.setViewportSize({
            ...viewport,
            width: viewport.width + width - Math.round(currentWidth),
        })
        expect(currentWidth, "gallery width").toBe(width)
    }).toPass({ timeout: 10_000 })
}

test.describe("columns", { tag: ["@firefox", "@webkit"] }, () => {
    test.beforeEach(({ page }) => blockPhotoDownloads(page))

    const { mobile, desktop } = breakpoints
    // Both sides of each breakpoint, a phone, and then wider again
    const GALLERY_WIDTHS = [desktop, desktop - 1, mobile, mobile - 1, 330, mobile, desktop]

    galleries.forEach((gallery) => {
        test(`${gallery.path} stays tidy when the window is resized`, async ({ page }) => {
            const errors = await collectErrors(page, { ignoreBlockedPhotos: true })
            await page.setViewportSize(DESKTOP)
            await openGallery(page, gallery)
            await expectTidyColumns(page, gallery)
            expect(errors, "errors while loading").toEqual([])

            for (const width of GALLERY_WIDTHS) {
                await test.step(`${width}px wide gallery`, async () => {
                    await resizeGalleryTo(page, width)
                    await expectTidyColumns(page, gallery)
                    expect(errors, "errors after resizing").toEqual([])
                })
            }
        })
    })
})

test.describe("opening a gallery", () => {
    const screens = [
        { name: "phone", viewport: PHONE },
        { name: "tablet", viewport: TABLET },
    ]
    screens.forEach(({ name, viewport }) => {
        test(`is tidy on a ${name}`, async ({ page }) => {
            await blockPhotoDownloads(page)
            await page.setViewportSize(viewport)
            for (const gallery of galleries) {
                await test.step(gallery.path, async () => {
                    await openGallery(page, gallery)
                    await expectTidyColumns(page, gallery)
                })
            }
        })
    })
})

test("photos keep their shape", async ({ page }) => {
    // Scrolling through a whole gallery can take long on a busy computer
    test.slow()
    await page.setViewportSize(DESKTOP)
    await openGallery(page, homePage)
    const images = getPhotoImages(page)

    // The shapes of the photo files. Photos further down only download once they're scrolled to.
    for (const image of await images.all()) {
        await image.scrollIntoViewIfNeeded()
        await expect
            .poll(() => image.evaluate((img) => img.naturalWidth), {
                intervals: [20, 50, 100],
                timeout: 15_000,
            })
            .toBeGreaterThan(0)
    }
    const fileShapes = await images.evaluateAll((imgs) =>
        imgs.map((img) => img.naturalWidth / img.naturalHeight)
    )

    for (const viewport of [DESKTOP, TABLET, PHONE]) {
        await test.step(`${viewport.width}px wide window`, async () => {
            await page.setViewportSize(viewport)
            await expectTidyColumns(page, homePage)

            // A photo with a different shape than its file is cropped or stretched
            const distorted = await images.evaluateAll(
                (imgs, shapes) =>
                    imgs
                        .map((img, i) => {
                            const { width, height } = img.getBoundingClientRect()
                            const percent = Math.abs(width / height / shapes[i] - 1) * 100
                            return { alt: img.alt, percent }
                        })
                        // Rounding to whole pixels changes the shape by less than 1%
                        .filter(({ percent }) => percent > 1),
                fileShapes
            )
            expect(distorted).toEqual([])
        })
    }
})

test.describe("every gallery shows its photos in order", () => {
    contentPages.forEach((album) => {
        test(album.path, async ({ page }) => {
            await blockPhotoDownloads(page)
            await openGallery(page, album)

            const shown = await getPhotoImages(page).evaluateAll((images) =>
                images.map((image) => ({
                    alt: image.alt,
                    fileName: decodeURIComponent(image.getAttribute("src").split("/").pop()),
                }))
            )
            expect(shown).toEqual(album.photos.map(({ alt, fileName }) => ({ alt, fileName })))
        })
    })
})

test.describe("no page scrolls sideways", () => {
    const screens = [
        // The narrowest phones
        { name: "phone", viewport: { width: 320, height: 568 } },
        { name: "tablet", viewport: TABLET },
        { name: "desktop", viewport: DESKTOP },
    ]
    screens.forEach(({ name, viewport }) => {
        test(`on a ${name}`, async ({ page }) => {
            await blockPhotoDownloads(page)
            await page.setViewportSize(viewport)

            const scrolling = []
            for (const path of pagePaths) {
                const album = contentPages.find((contentPage) => contentPage.path === path)
                if (album) {
                    await openGallery(page, album)
                } else {
                    await page.goto(path)
                }
                const distance = await page.evaluate(() => {
                    window.scrollTo(1000, 0)
                    return window.scrollX
                })
                if (distance > 0) {
                    scrolling.push(`${path} by ${distance}px`)
                }
            }
            expect(scrolling).toEqual([])
        })
    })
})
