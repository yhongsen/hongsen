import { devices, expect, test as base } from "@playwright/test"
import {
    albums,
    getGallery,
    getLargestAlbum,
    getPhotoImages,
    getPhotos,
    homePage,
    openGallery,
} from "./helpers"

const parentAlbums = albums.filter((album) => !album.isSubAlbum)
const travelAlbum = getLargestAlbum("travel")
const designAlbum = parentAlbums.find((album) => album.type === "design")

const test = base.extend({
    // Every test here also checks that nothing logs an error while it runs
    page: async ({ page }, use) => {
        const errors = []
        page.on("pageerror", (error) => errors.push(error.message))
        page.on("console", (message) => {
            if (message.type() === "error") {
                errors.push(message.text())
            }
        })
        await use(page)
        expect(errors).toEqual([])
    },
})

// Playwright hides scrollbars in headless Chromium, but the page can only shift when a
// scrollbar that takes up space disappears. This has to apply to the whole file.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } })

// The lightbox has no role or name to find it by
const getLightbox = (page) => page.locator("#SRLLightbox")
const getButton = (page, name) => getLightbox(page).getByRole("button", { name, exact: true })

// Clicks do nothing until the first photos have loaded. That's when the lightbox numbers the
// photos and starts listening for clicks.
const waitForLightbox = (page, album) =>
    expect(getPhotoImages(page).and(page.locator("[srl_elementid]"))).toHaveCount(
        album.photos.length
    )

const openAlbum = async (page, album) => {
    await openGallery(page, album)
    await waitForLightbox(page, album)
}

const expectPhotoShown = async (page, { alt, fileName }) => {
    const photo = getLightbox(page).locator("img")
    // The previous photo is still there while it slides away, so wait for it to go
    await expect
        .poll(
            () =>
                photo.evaluateAll((images) =>
                    images.map((image) => {
                        const { height, width } = image.getBoundingClientRect()
                        // The photo is also see-through when something around it is
                        let opacity = 1
                        for (let element = image; element; element = element.parentElement) {
                            opacity *= getComputedStyle(element).opacity
                        }
                        return {
                            alt: image.alt,
                            fileName: decodeURIComponent(image.src.split("/").pop()),
                            // Photos are as wide as the window, or 90% as high
                            fillsWindow:
                                width > window.innerWidth * 0.85 ||
                                height > window.innerHeight * 0.85,
                            hasLoaded: image.naturalWidth > 0,
                            opacity,
                        }
                    })
                ),
            // The photo is done moving within a second, so check often. But it can take a while to
            // download, because it has to wait for the gallery's photos.
            { intervals: [50], timeout: 15_000 }
        )
        .toEqual([{ alt, fileName, fillsWindow: true, hasLoaded: true, opacity: 1 }])
    // Allows for a fraction of a pixel of rounding
    await expect(photo).toBeInViewport({ ratio: 0.99 })
}

// It fades out first, and the page can't be scrolled until it's gone
const expectClosed = (page) => expect(getLightbox(page)).toHaveCount(0)

const getScrollPosition = (page) => page.evaluate(() => window.scrollY)

for (const album of [homePage, travelAlbum, designAlbum]) {
    test(
        `clicking a photo on ${album.path} opens that photo`,
        { tag: ["@webkit", "@firefox"] },
        async ({ page }) => {
            await openAlbum(page, album)

            const last = album.photos.length - 1
            for (const index of [0, Math.floor(last / 2), last]) {
                await getPhotos(page).nth(index).click()
                await expectPhotoShown(page, album.photos[index])

                await page.keyboard.press("Escape")
                await expectClosed(page)
            }
        }
    )
}

// Design albums are left out because their photos already fill the page
test("photos are larger than in the gallery, and still sharp", async ({ page }) => {
    await openAlbum(page, travelAlbum)
    const galleryPhoto = await getPhotos(page).first().boundingBox()

    await getPhotos(page).first().click()
    await expectPhotoShown(page, travelAlbum.photos[0])

    const photo = getLightbox(page).locator("img")
    const { height, width } = await photo.boundingBox()
    expect(width).toBeGreaterThan(galleryPhoto.width)
    expect(height).toBeGreaterThan(galleryPhoto.height)
    // A file smaller than this would be stretched
    expect(await photo.evaluate((img) => img.naturalWidth)).toBeGreaterThanOrEqual(width)
})

const waysToMove = [
    {
        name: "buttons",
        next: (page) => getButton(page, "Next").click(),
        previous: (page) => getButton(page, "Previous").click(),
    },
    {
        name: "arrow keys",
        next: (page) => page.keyboard.press("ArrowRight"),
        previous: (page) => page.keyboard.press("ArrowLeft"),
    },
]

for (const { name, next, previous } of waysToMove) {
    test(
        `the ${name} go through the photos, and around at both ends`,
        { tag: ["@webkit", "@firefox"] },
        async ({ page }) => {
            const { photos } = travelAlbum
            await openAlbum(page, travelAlbum)
            await getPhotos(page).first().click()
            await expectPhotoShown(page, photos[0])

            await next(page)
            await expectPhotoShown(page, photos[1])
            await previous(page)
            await expectPhotoShown(page, photos[0])

            await previous(page)
            await expectPhotoShown(page, photos[photos.length - 1])
            await next(page)
            await expectPhotoShown(page, photos[0])
        }
    )
}

const waysToClose = [
    { name: "the Close button", close: (page) => getButton(page, "Close").click() },
    { name: "Escape", close: (page) => page.keyboard.press("Escape") },
    {
        name: "clicking beside the photo",
        // Photos leave a gap above them
        close: async (page) => {
            const { width } = await getLightbox(page).boundingBox()
            await getLightbox(page).click({ position: { x: width / 2, y: 10 } })
        },
    },
]

for (const { name, close } of waysToClose) {
    test(
        `${name} closes the lightbox and returns to the same place`,
        { tag: ["@webkit", "@firefox"] },
        async ({ page }) => {
            const { photos } = travelAlbum
            const middle = Math.floor(photos.length / 2)
            await openAlbum(page, travelAlbum)
            // Clicking would scroll the photo into view, so do that before reading the position
            await getPhotos(page).nth(middle).scrollIntoViewIfNeeded()
            const scrollPosition = await getScrollPosition(page)
            expect(scrollPosition).toBeGreaterThan(0)

            await getPhotos(page).nth(middle).click()
            await expectPhotoShown(page, photos[middle])
            await close(page)
            await expectClosed(page)
            expect(await getScrollPosition(page)).toBe(scrollPosition)

            // The page can be used again
            await page.mouse.wheel(0, 100)
            await expect.poll(() => getScrollPosition(page)).toBeGreaterThan(scrollPosition)
            await getPhotos(page)
                .nth(middle + 1)
                .click()
            await expectPhotoShown(page, photos[middle + 1])
        }
    )
}

// See the note in Gallery.js. The library makes up for the missing scrollbar only the first
// time, so open it twice. Only Chromium can show scrollbars in headless mode.
test("the page doesn't shift sideways when the lightbox opens or closes", async ({ page }) => {
    await openAlbum(page, travelAlbum)
    const scrollbarWidth = await page.evaluate(
        () => window.innerWidth - document.documentElement.clientWidth
    )
    // By default, macOS lays scrollbars over the page unless a mouse is connected. Nothing can
    // shift then, so a pass would mean nothing.
    test.skip(
        process.platform === "darwin" && scrollbarWidth === 0,
        "needs a mouse, or scroll bars set to always show in System Settings"
    )
    expect(scrollbarWidth, "needs a scrollbar that takes up space").toBeGreaterThan(0)

    const getPositions = async () => {
        const positions = {}
        for (const [name, locator] of Object.entries({
            footer: page.locator("footer"),
            gallery: getGallery(page),
            lastPhoto: getPhotos(page).last(),
            title: page.getByRole("main").getByRole("heading", { level: 1 }),
        })) {
            const { width, x } = await locator.boundingBox()
            positions[name] = { width, x }
        }
        return positions
    }
    const positions = await getPositions()

    for (const time of ["first", "second"]) {
        await getPhotos(page).first().click()
        await expectPhotoShown(page, travelAlbum.photos[0])
        expect(await getPositions(), `opened for the ${time} time`).toEqual(positions)

        await page.keyboard.press("Escape")
        await expectClosed(page)
        expect(await getPositions(), `closed for the ${time} time`).toEqual(positions)
    }
})

test("only shows the buttons that are switched on, and no caption", async ({ page }) => {
    await openAlbum(page, travelAlbum)
    await getPhotos(page).first().click()
    await expectPhotoShown(page, travelAlbum.photos[0])

    for (const name of ["Close", "Next", "Previous"]) {
        await expect(getButton(page, name)).toBeInViewport({ ratio: 1 })
    }
    await expect(getLightbox(page).getByRole("button")).toHaveCount(3)
    await expect(getLightbox(page)).toHaveText("")
})

test("works after moving between pages with links", async ({ page }) => {
    const parentAlbum = parentAlbums.find(({ path }) =>
        albums.some((album) => album.parent === path)
    )
    test.skip(!parentAlbum, "needs an album with sub-albums")
    const subAlbum = albums.find((album) => album.parent === parentAlbum.path)

    const openLastPhoto = async (album) => {
        await expect(getPhotoImages(page)).toHaveCount(album.photos.length)
        await waitForLightbox(page, album)
        await getPhotos(page).last().click()
        await expectPhotoShown(page, album.photos[album.photos.length - 1])
        await page.keyboard.press("Escape")
        await expectClosed(page)
    }
    const followLink = async (locator, path) => {
        await locator.click()
        await expect(page).toHaveURL(path)
    }
    const main = page.getByRole("main")
    const menu = page.getByRole("navigation")

    await page.goto(homePage.path)
    // A reload would clear this
    await page.evaluate(() => (window.isSameVisit = true))
    await openLastPhoto(homePage)

    await followLink(menu.getByRole("link", { name: "Design", exact: true }), "/design")
    await followLink(main.locator(`a[href="${designAlbum.path}"]`), designAlbum.path)
    await openLastPhoto(designAlbum)

    await followLink(menu.getByRole("link", { name: "Travel", exact: true }), "/travel")
    await followLink(main.locator(`a[href="${parentAlbum.path}"]`), parentAlbum.path)
    await openLastPhoto(parentAlbum)

    // Both of these pages use the same template
    await followLink(main.locator(`a[href="${subAlbum.path}"]`), subAlbum.path)
    await openLastPhoto(subAlbum)

    expect(await page.evaluate(() => window.isSameVisit)).toBe(true)
})

test.describe("on a phone", () => {
    // Not the whole device, because that would also set the browser, which can't be done here
    const { deviceScaleFactor, hasTouch, isMobile, userAgent, viewport } = devices["iPhone 13"]
    test.use({ deviceScaleFactor, hasTouch, isMobile, userAgent, viewport })

    test("tapping opens a photo, and Close closes it", { tag: "@webkit" }, async ({ page }) => {
        const { photos } = travelAlbum
        await openAlbum(page, travelAlbum)

        for (const index of [1, 0]) {
            await getPhotos(page).nth(index).tap()
            await expectPhotoShown(page, photos[index])
            await getButton(page, "Close").tap()
            await expectClosed(page)
        }
    })

    // Playwright has no swipes, so this uses Chromium's own protocol
    test("swiping changes the photo, and scrolls the page after closing", async ({ page }) => {
        const client = await page.context().newCDPSession(page)
        const swipe = async (from, to) => {
            const send = (type, ...touchPoints) =>
                client.send("Input.dispatchTouchEvent", { type, touchPoints })
            const steps = 5
            await send("touchStart", from)
            for (let step = 1; step <= steps; step++) {
                await send("touchMove", {
                    x: from.x + ((to.x - from.x) * step) / steps,
                    y: from.y + ((to.y - from.y) * step) / steps,
                })
            }
            // Rest the finger before lifting it. After a fast swipe, Chromium takes a tap as
            // stopping the swipe's momentum, and doesn't click. Seen in Playwright's Chromium 149
            // on Windows, December 2026.
            await page.waitForTimeout(200)
            await send("touchMove", { x: to.x, y: to.y + 1 })
            await send("touchEnd")
        }
        const { height, width } = page.viewportSize()
        const left = { x: width * 0.2, y: height / 2 }
        const right = { x: width * 0.8, y: height / 2 }

        const { photos } = travelAlbum
        await openAlbum(page, travelAlbum)
        await getPhotos(page).first().tap()
        await expectPhotoShown(page, photos[0])

        await swipe(right, left)
        await expectPhotoShown(page, photos[1])
        await swipe(left, right)
        await expectPhotoShown(page, photos[0])

        await getButton(page, "Close").tap()
        await expectClosed(page)
        const scrollPosition = await getScrollPosition(page)
        await swipe({ x: width / 2, y: height * 0.8 }, { x: width / 2, y: height * 0.2 })
        await expect.poll(() => getScrollPosition(page)).toBeGreaterThan(scrollPosition)
    })
})
