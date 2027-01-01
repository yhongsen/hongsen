import { devices, expect, test as base } from "@playwright/test"
import {
    albums,
    collectErrors,
    expectPhotoShown,
    getGallery,
    getLargestAlbum,
    getLightbox,
    getPhotoImages,
    getPhotos,
    getShownPhoto,
    homePage,
    openGallery,
} from "./helpers"

const parentAlbums = albums.filter((album) => !album.isSubAlbum)
const travelAlbum = getLargestAlbum("travel")
const designAlbum = parentAlbums.find((album) => album.type === "design")

const test = base.extend({
    // Every test here also checks that nothing logs an error while it runs.
    // Playwright's docs name the second parameter `use`, but ESLint would report that
    // as a misplaced React hook.
    page: async ({ page }, runTest) => {
        const errors = await collectErrors(page)
        await runTest(page)
        expect(errors).toEqual([])
    },
})

// Playwright hides scrollbars in headless Chromium, but the page can only shift when a
// scrollbar that takes up space disappears. This has to apply to the whole file.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } })

const getButton = (page, name) => getLightbox(page).getByRole("button", { name, exact: true })

// It fades out first, and the page can't be scrolled until it's gone
const expectClosed = (page) => expect(getLightbox(page)).toHaveCount(0)

const getScrollPosition = (page) => page.evaluate(() => window.scrollY)

for (const album of [homePage, travelAlbum, designAlbum]) {
    test(
        `clicking a photo on ${album.path} opens that photo`,
        { tag: ["@webkit", "@firefox"] },
        async ({ page }) => {
            await openGallery(page, album)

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

// An image with a srcset gives the width it's shown at as its naturalWidth, whichever file it loaded
const getFileWidth = (photo) =>
    photo.evaluate(async ({ currentSrc }) => {
        const file = new Image()
        file.src = currentSrc
        await file.decode()
        return file.naturalWidth
    })

// Design albums are left out because their photos already fill the page
test("photos are larger than in the gallery, and still sharp", async ({ page }) => {
    await openGallery(page, travelAlbum)
    const galleryPhoto = await getPhotos(page).first().boundingBox()

    await getPhotos(page).first().click()
    await expectPhotoShown(page, travelAlbum.photos[0])

    const photo = getShownPhoto(page)
    const { height, width } = await photo.boundingBox()
    expect(width).toBeGreaterThan(galleryPhoto.width)
    expect(height).toBeGreaterThan(galleryPhoto.height)
    // A file smaller than this would be stretched
    expect(await getFileWidth(photo)).toBeGreaterThanOrEqual(width)
})

test("small windows get a smaller file", async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 500 })
    await openGallery(page, travelAlbum)
    const largestWidth = Number(await getPhotos(page).first().getAttribute("data-pswp-width"))
    await getPhotos(page).first().click()
    await expectPhotoShown(page, travelAlbum.photos[0])

    const { width } = await getShownPhoto(page).boundingBox()
    const fileWidth = await getFileWidth(getShownPhoto(page))
    expect(fileWidth).toBeGreaterThanOrEqual(width)
    expect(fileWidth).toBeLessThan(largestWidth)
})

test.describe("on the largest iPhone", () => {
    // Smaller phones need smaller files, so if this one can use the gallery's files, they can too
    test.use({ viewport: { width: 440, height: 956 }, deviceScaleFactor: 3 })

    test(
        "photos open without downloading them again, and zooming in gets the largest file",
        { tag: ["@webkit", "@firefox"] },
        async ({ page }) => {
            await openGallery(page, travelAlbum)
            // Vertical photos are too narrow to have a smaller file for phones
            const index = await getPhotos(page).evaluateAll((photos) =>
                photos.findIndex(({ dataset }) => Number(dataset.pswpWidth) > 1500)
            )
            const photo = getPhotos(page).nth(index)
            const largestWidth = Number(await photo.getAttribute("data-pswp-width"))
            await photo.scrollIntoViewIfNeeded()
            const galleryFile = () =>
                photo.locator("img[data-main-image]").evaluate((image) => image.currentSrc)
            await expect.poll(galleryFile).not.toBe("")

            await photo.click()
            await expectPhotoShown(page, travelAlbum.photos[index])
            const shownPhoto = getShownPhoto(page)
            expect(await shownPhoto.evaluate((image) => image.currentSrc)).toBe(await galleryFile())
            expect(await getFileWidth(shownPhoto)).toBeLessThan(largestWidth)

            // Browsers send a pinch on a trackpad as the mouse wheel with Ctrl
            await shownPhoto.evaluate((image) => {
                for (let i = 0; i < 8; i++) {
                    image.dispatchEvent(
                        new WheelEvent("wheel", {
                            bubbles: true,
                            cancelable: true,
                            clientX: window.innerWidth / 2,
                            clientY: window.innerHeight / 2,
                            ctrlKey: true,
                            deltaY: -25,
                        })
                    )
                }
            })
            // While the larger file downloads, Chromium gives the photo an empty currentSrc, which
            // getFileWidth can't load (Chromium 161, December 2026). toPass tries again after an
            // error, but expect.poll doesn't.
            await expect(async () => {
                expect(await getFileWidth(shownPhoto)).toBe(largestWidth)
            }).toPass({ timeout: 10_000 })
        }
    )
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
            await openGallery(page, travelAlbum)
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

// Clicks Next as often as asked, each time while the last fade is partway. Returns what can be seen
// during the last one.
const getPhotosDuringFade = (page, { clicks }) =>
    getLightbox(page).evaluate(async (lightbox, clicks) => {
        // Leaves out CSS transitions, which PhotoSwipe uses to open and close
        const getFades = () =>
            lightbox
                .getAnimations({ subtree: true })
                .filter(({ transitionProperty }) => !transitionProperty)
        const getVisibleSlides = () =>
            [...lightbox.querySelectorAll('[aria-roledescription="slide"]')].filter(
                (slide) => Math.abs(slide.getBoundingClientRect().left) < window.innerWidth
            )
        const getPhoto = (slide) => slide.querySelector("img:not(.pswp__img--placeholder)")
        for (let i = 0; i < clicks; i++) {
            lightbox.querySelector('button[title="Next"]').click()
            getFades().forEach((fade) => {
                fade.pause()
                fade.currentTime = 150
            })
            // A photo is only added to its slide once the browser has decoded it
            while (!getVisibleSlides().every(getPhoto)) {
                await new Promise(requestAnimationFrame)
            }
        }
        // More than 0 if the page keeps space for a scrollbar
        const lightboxLeft = lightbox.getBoundingClientRect().left
        const photos = getVisibleSlides().map((slide) => {
            const opacity = Number(getComputedStyle(slide).opacity)
            return {
                fileName: decodeURIComponent(getPhoto(slide).src.split("/").pop()),
                isFading: opacity > 0 && opacity < 1,
                left: Math.round(slide.getBoundingClientRect().left - lightboxLeft),
            }
        })
        getFades().forEach((fade) => fade.play())
        return photos
    }, clicks)

test(
    "photos fade into each other in place, also when moving fast",
    { tag: ["@webkit", "@firefox"] },
    async ({ page }) => {
        const { photos } = travelAlbum
        await openGallery(page, travelAlbum)
        await getPhotos(page).first().click()
        await expectPhotoShown(page, photos[0])

        const expectFade = async (clicks, ...expected) => {
            const shown = await getPhotosDuringFade(page, { clicks })
            expect(shown).toHaveLength(expected.length)
            expect(shown).toEqual(
                expect.arrayContaining(
                    expected.map(({ fileName }) => ({ fileName, isFading: true, left: 0 }))
                )
            )
        }
        await expectFade(1, photos[0], photos[1])
        await expectPhotoShown(page, photos[1])
        // PhotoSwipe has 3 slides that it uses again, so the last photo is in one that was fading
        await expectFade(3, photos[3], photos[4])
        await expectPhotoShown(page, photos[4])
    }
)

// Playwright can't pinch on a trackpad, so these send what browsers do when the fingers move twice as
// far apart
const pinches = [
    {
        name: "Chrome and Firefox",
        pinch: async (page) => {
            await page.keyboard.down("Control")
            // 100 * Math.log(2) in total. Playwright's WebKit only sends whole numbers.
            for (let i = 0; i < 10; i++) {
                await page.mouse.wheel(0, -7)
            }
            await page.keyboard.up("Control")
        },
    },
    {
        name: "Safari",
        pinch: (page, clientX, clientY) =>
            getShownPhoto(page).evaluate(
                (photo, position) => {
                    for (const [type, scale] of [
                        ["gesturestart", 1],
                        ["gesturechange", 1.5],
                        ["gesturechange", 2],
                        ["gestureend", 2],
                    ]) {
                        const event = new Event(type, { bubbles: true, cancelable: true })
                        photo.dispatchEvent(Object.assign(event, { scale, ...position }))
                        // Safari would zoom the page as well
                        if (type !== "gestureend" && !event.defaultPrevented) {
                            throw new Error(`${type} wasn't prevented`)
                        }
                    }
                },
                { clientX, clientY }
            ),
    },
]

for (const { name, pinch } of pinches) {
    test(
        `pinching on a trackpad in ${name} zooms the photo as far as the fingers move`,
        { tag: ["@webkit", "@firefox"] },
        async ({ page }) => {
            const { photos } = travelAlbum
            await openGallery(page, travelAlbum)
            await getPhotos(page).first().click()
            await expectPhotoShown(page, photos[0])
            const photo = getShownPhoto(page)
            const start = await photo.boundingBox()

            const x = 600
            const y = 400
            await page.mouse.move(x, y)
            await pinch(page, x, y)
            await expect
                .poll(async () => (await photo.boundingBox()).width / start.width)
                .toBeCloseTo(2, 1)
            // The part of the photo under the mouse stays about there. It moves a little, because
            // PhotoSwipe keeps the photo in the middle until it fills the window.
            const zoomed = await photo.boundingBox()
            expect(Math.abs(x - zoomed.x - 2 * (x - start.x))).toBeLessThan(40)
            expect(Math.abs(y - zoomed.y - 2 * (y - start.y))).toBeLessThan(40)

            // The arrow keys and the wheel move around in the photo now, instead of changing it
            const getPosition = async () => {
                const { x, y } = await photo.boundingBox()
                return { x: Math.round(x), y: Math.round(y) }
            }
            for (const move of [
                () => page.keyboard.press("ArrowRight"),
                () => page.mouse.wheel(0, 100),
            ]) {
                const position = await getPosition()
                await move()
                await expect.poll(getPosition).not.toEqual(position)
                await expect(photo).toHaveAttribute("alt", photos[0].alt)
                expect((await photo.boundingBox()).width).toBeCloseTo(zoomed.width, 0)
            }
        }
    )
}

test("a Safari pinch that began before the lightbox opened doesn't break later ones", async ({
    page,
}) => {
    await openGallery(page, travelAlbum)
    await getPhotos(page).first().click()
    await expectPhotoShown(page, travelAlbum.photos[0])
    const photo = getShownPhoto(page)
    const position = await photo.boundingBox()

    await photo.evaluate((photo) => {
        const event = new Event("gesturechange", { bubbles: true, cancelable: true })
        photo.dispatchEvent(Object.assign(event, { scale: 2, clientX: 600, clientY: 400 }))
    })
    expect(await photo.boundingBox()).toEqual(position)

    await pinches.find(({ name }) => name === "Safari").pinch(page, 600, 400)
    const { width } = await photo.boundingBox()
    expect(width / position.width).toBeCloseTo(2, 1)
})

test("one turn of a mouse wheel with Ctrl zooms a little", async ({ page }) => {
    await openGallery(page, travelAlbum)
    await getPhotos(page).first().click()
    await expectPhotoShown(page, travelAlbum.photos[0])
    const photo = getShownPhoto(page)
    const { width } = await photo.boundingBox()
    const getZoom = async () => (await photo.boundingBox()).width / width

    await page.mouse.move(600, 400)
    await page.keyboard.down("Control")
    await page.mouse.wheel(0, -100)
    await page.keyboard.up("Control")
    await expect.poll(getZoom).toBeGreaterThan(1.1)
    expect(await getZoom()).toBeLessThan(1.5)
})

test("the lightbox fades in and out in 0.6 seconds", async ({ page }) => {
    await openGallery(page, travelAlbum)
    await page.evaluate(() => {
        window.fades = []
        document.addEventListener("transitionend", ({ elapsedTime, propertyName, target }) => {
            if (target.getAttribute("role") === "dialog") {
                window.fades.push({ elapsedTime, propertyName })
            }
        })
    })
    const fade = { elapsedTime: 0.6, propertyName: "opacity" }
    const getFades = () => page.evaluate(() => window.fades)

    await getPhotos(page).first().click()
    // The gallery's file shows the photo from the start of the fade
    await expect(getLightbox(page).locator("img.pswp__img--placeholder")).toHaveJSProperty(
        "complete",
        true
    )
    await expect.poll(getFades).toEqual([fade])
    await page.keyboard.press("Escape")
    await expect.poll(getFades).toEqual([fade, fade])
})

test("photos open before the gallery's photos have loaded", async ({ page }) => {
    let allowPhotos
    const areAllowed = new Promise((resolve) => (allowPhotos = resolve))
    await page.route(/\/static\/.+\.(jpe?g|png|webp)$/, async (route) => {
        await areAllowed
        await route.continue()
    })
    await openGallery(page, travelAlbum)
    await getPhotos(page).first().click()
    await expect(getLightbox(page)).toHaveCSS("opacity", "1")

    // The next photo fades in once it has loaded, instead of appearing all at once
    await page.keyboard.press("ArrowRight")
    const getSlideOpacity = () =>
        getLightbox(page)
            .locator('[aria-hidden="false"]')
            .evaluate((slide) => getComputedStyle(slide).opacity)
    await page.waitForTimeout(700)
    expect(await getSlideOpacity()).toBe("0")
    allowPhotos()
    await expectPhotoShown(page, travelAlbum.photos[1])
})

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
            // When a click misses, Playwright scrolls the page or the lightbox before clicking
            // again. The test would fail because of that, even if the site never moved them.
            const withoutScrolling = { scroll: "none" }
            await openGallery(page, travelAlbum)
            // Clicking would scroll the photo into view, so do that before reading the position
            await getPhotos(page).nth(middle).scrollIntoViewIfNeeded()
            const scrollPosition = await getScrollPosition(page)
            expect(scrollPosition).toBeGreaterThan(0)

            await getPhotos(page).nth(middle).click(withoutScrolling)
            await expectPhotoShown(page, photos[middle])
            // The page behind doesn't scroll, and clicking the photo does nothing. Neither do the
            // mouse wheel, or keys together with others, which can be the browser's shortcuts.
            await page.mouse.wheel(0, 100)
            await page.keyboard.press("ArrowUp")
            await page.keyboard.press("PageDown")
            await page.keyboard.press("Shift+ArrowRight")
            await getShownPhoto(page).click(withoutScrolling)
            await page.waitForTimeout(100)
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

test(
    "closing and moving also work while the lightbox is fading in",
    { tag: ["@webkit", "@firefox"] },
    async ({ page }) => {
        const { photos } = travelAlbum
        await openGallery(page, travelAlbum)
        // Presses the key as soon as the lightbox is there, before Playwright could
        const pressWhenOpening = (key) =>
            page.evaluate((key) => {
                new MutationObserver((_, observer) => {
                    if (!document.querySelector(".pswp--open")) return
                    observer.disconnect()
                    setTimeout(
                        () => document.dispatchEvent(new KeyboardEvent("keydown", { key })),
                        200
                    )
                }).observe(document.body, { attributes: true, childList: true, subtree: true })
            }, key)

        await pressWhenOpening("ArrowRight")
        await getPhotos(page).first().click()
        await expectPhotoShown(page, photos[1])
        await page.keyboard.press("Escape")
        await expectClosed(page)

        await pressWhenOpening("Escape")
        await getPhotos(page).first().click()
        await expect(getLightbox(page)).toBeAttached()
        await expectClosed(page)
    }
)

test("photos can be opened with the keyboard, which returns to the same photo", async ({
    page,
}) => {
    await openGallery(page, travelAlbum)
    await getPhotos(page).nth(1).focus()
    await page.keyboard.press("Enter")
    await expectPhotoShown(page, travelAlbum.photos[1])
    await page.keyboard.press("Escape")
    await expectClosed(page)
    await expect(getPhotos(page).nth(1)).toBeFocused()
})

test("going back closes the lightbox", async ({ page }) => {
    await page.goto("/travel")
    await page.getByRole("main").locator(`a[href="${travelAlbum.path}"]`).click()
    await getPhotos(page).first().click()
    await expectPhotoShown(page, travelAlbum.photos[0])
    await page.goBack()
    await expect(page).toHaveURL("/travel")
    await expectClosed(page)
})

// Scrolling is off while the lightbox is open, which hides the scrollbar. Only Chromium can show
// scrollbars in headless mode.
test("the page doesn't shift sideways when the lightbox opens or closes", async ({ page }) => {
    await openGallery(page, travelAlbum)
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
    await openGallery(page, travelAlbum)
    await getPhotos(page).first().click()
    await expectPhotoShown(page, travelAlbum.photos[0])

    for (const name of ["Close", "Next", "Previous"]) {
        await expect(getButton(page, name)).toBeInViewport({ ratio: 1 })
    }
    await expect(getLightbox(page).getByRole("button")).toHaveCount(3)
    await expect(getLightbox(page)).toHaveText("")
})

test("the buttons hide when the mouse rests, and come back when it moves", async ({ page }) => {
    await openGallery(page, travelAlbum)
    await getPhotos(page).first().click()
    for (const name of ["Close", "Next", "Previous"]) {
        await expect(getButton(page, name)).toHaveCSS("opacity", "0")
    }
    await page.mouse.move(100, 100)
    for (const name of ["Close", "Next", "Previous"]) {
        await expect(getButton(page, name)).toHaveCSS("opacity", "1")
    }
})

test("works after moving between pages with links", async ({ page }) => {
    const parentAlbum = parentAlbums.find(({ path }) =>
        albums.some((album) => album.parent === path)
    )
    test.skip(!parentAlbum, "needs an album with sub-albums")
    const subAlbum = albums.find((album) => album.parent === parentAlbum.path)

    const openLastPhoto = async (album) => {
        await expect(getPhotoImages(page)).toHaveCount(album.photos.length)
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

    test(
        "tapping opens a photo, and Close or tapping beside it closes it",
        { tag: "@webkit" },
        async ({ page }) => {
            const { photos } = travelAlbum
            await openGallery(page, travelAlbum)

            const waysToClose = [
                () => getButton(page, "Close").tap(),
                () => page.touchscreen.tap(page.viewportSize().width / 2, 20),
            ]
            for (const [index, close] of waysToClose.entries()) {
                await getPhotos(page).nth(index).tap()
                await expectPhotoShown(page, photos[index])
                await expect(getButton(page, "Next")).toBeHidden()

                // Tapping the photo does nothing, and Close is still there after 2 seconds
                await getShownPhoto(page).tap()
                await page.waitForTimeout(2500)
                await expectPhotoShown(page, photos[index])
                await expect(getButton(page, "Close")).toHaveCSS("opacity", "1")

                await close()
                await expectClosed(page)
            }
        }
    )

    // Playwright has no swipes, so this uses Chromium's own protocol
    test("swiping changes the photo, and scrolls the page after closing", async ({ page }) => {
        const client = await page.context().newCDPSession(page)
        const swipe = async (from, to, beforeLifting = () => {}) => {
            const send = (type, ...touchPoints) =>
                client.send("Input.dispatchTouchEvent", { type, touchPoints })
            // Small steps, like a finger. PhotoSwipe leaves out the first one, and a slow swipe has to
            // move the photo by half the window.
            const steps = 20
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
            await beforeLifting()
            await send("touchEnd")
        }
        const { height, width } = page.viewportSize()
        const left = { x: width * 0.2, y: height / 2 }
        const right = { x: width * 0.8, y: height / 2 }

        const { photos } = travelAlbum
        await openGallery(page, travelAlbum)
        await getPhotos(page).first().tap()
        await expectPhotoShown(page, photos[0])

        const { x: startX } = await getShownPhoto(page).boundingBox()
        await swipe(right, left, async () => {
            const { x } = await getShownPhoto(page).boundingBox()
            expect(x, "the photo follows the finger").toBeLessThan(startX - width * 0.4)
        })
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
