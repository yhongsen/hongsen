import { test, expect } from "@playwright/test"
import { GITHUB_URL, INSTAGRAM_URL, LINKEDIN_URL } from "../src/utils/defs"
import {
    albums,
    blockPhotoDownloads,
    DESKTOP,
    getPhotos,
    homePage,
    openGallery,
    pagePaths,
    PHONE,
} from "./helpers"

// Submenus and Related Albums start with the parent album, under this name
const PARENT_NAME = "Highlights"

// Covers are in up to this many columns on desktop
const COVER_COLUMNS = 3

/**
 * Expected values
 */

const getTopAlbums = (type) => albums.filter((album) => album.type === type && !album.isSubAlbum)
const getSubAlbums = (parent) => albums.filter((album) => album.parent === parent.path)

const collections = [
    { albums: getTopAlbums("travel"), name: "Travel", path: "/travel" },
    { albums: getTopAlbums("design"), name: "Design", path: "/design" },
]
const [travel, design] = collections

const parentAlbums = albums.filter((album) => getSubAlbums(album).length > 0)
const singleAlbum = travel.albums.find((album) => !parentAlbums.includes(album))

const toMenuLink = ({ menuTitle, path }) => ({ name: menuTitle, path })

const getRelatedLinks = (parent) => [
    { name: PARENT_NAME, path: parent.path },
    ...getSubAlbums(parent).map(toMenuLink),
]

/**
 * Page helpers
 */

// There's one menu for desktop and one for phones. Only the visible one can be found by its role.
const getMenu = (page) => page.getByRole("navigation")
const getMenuLink = (page, name) => getMenu(page).getByRole("link", { name, exact: true })

// A menu link together with the list it opens. An album's item is also part of its collection's
// item, which comes first.
const getMenuItem = (page, name) =>
    getMenu(page)
        .getByRole("listitem")
        .filter({ has: page.getByRole("link", { name, exact: true }) })
        .last()

const getRelatedAlbums = (page) =>
    page.getByRole("heading", { name: "Related Albums" }).locator("..")

// Some addresses get a slash at the end when they're opened directly
const expectPath = (page, path) =>
    expect.poll(() => new URL(page.url()).pathname.replace(/(.)\/$/, "$1")).toBe(path)

const expectAlbumPage = async (page, { description, path, subtitle, title }) => {
    const main = page.getByRole("main")
    await expectPath(page, path)
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(title)
    await expect(main.getByRole("heading", { level: 3 })).toHaveText(subtitle)
    for (const paragraph of description) {
        await expect(main.getByText(paragraph)).toBeVisible()
    }
}

const expectHomePage = async (page) => {
    await expectPath(page, "/")
    await expect(getPhotos(page)).toHaveCount(homePage.photos.length)
}

const expectCollectionPage = async (page, { albums, path }) => {
    await expectPath(page, path)
    await expect(page.getByRole("main").getByRole("heading", { level: 2 })).toHaveCount(
        albums.length
    )
}

// Links in closed menus are left out, because visitors can't see them
const expectLinks = (container, links) =>
    expect
        .poll(() =>
            container.getByRole("link").evaluateAll((elements) =>
                elements.map((element) => ({
                    // Covers have their title in a heading, below the photo
                    name: (element.querySelector("h2") ?? element).textContent.trim(),
                    path: element.getAttribute("href"),
                }))
            )
        )
        .toEqual(links)

// Moves the mouse across the page like a visitor does. A gap between a link and the list it
// opens would close the list on the way there.
const moveTo = async (page, link) => {
    const { height, width, x, y } = await link.boundingBox()
    await page.mouse.move(x + width / 2, y + height / 2, { steps: 10 })
}

const expectPhotoLoaded = (photo) =>
    expect.poll(() => photo.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0)

const getScrollPosition = (page) => page.evaluate(() => window.scrollY)

test.describe("pages", () => {
    for (const path of pagePaths) {
        test(`${path} opens without errors or broken links`, async ({ page }) => {
            const problems = []
            page.on("console", (message) => {
                if (message.type() === "error") {
                    problems.push(message.text())
                }
            })
            page.on("pageerror", (error) => problems.push(error.message))
            page.on("requestfailed", (failed) =>
                problems.push(`${failed.url()}: ${failed.failure().errorText}`)
            )
            page.on("response", (response) => {
                if (response.status() >= 400) {
                    problems.push(`${response.url()}: ${response.status()}`)
                }
            })

            // Wait for the photos and scripts too, so that their errors are included
            const response = await page.goto(path, { waitUntil: "networkidle" })
            expect(problems).toEqual([])

            // Search engines and visitors without JavaScript get the links in the served HTML.
            // Others get the links that are on the page once it has loaded.
            const links = await page.evaluate(
                (html) =>
                    [new DOMParser().parseFromString(html, "text/html"), document]
                        .flatMap((doc) => [...doc.querySelectorAll("a[href]")])
                        .map((link) => new URL(link.getAttribute("href"), window.location.href))
                        .filter(({ origin }) => origin === window.location.origin)
                        .map(({ pathname }) => pathname),
                await response.text()
            )
            const uniqueLinks = [...new Set(links)]
            expect(uniqueLinks).toContain("/")

            // Playwright's own requests sometimes fail here, when they reuse a connection that the
            // server is just closing. Browsers deal with that themselves.
            const statuses = await page.evaluate(
                (paths) =>
                    Promise.all(paths.map(async (path) => [path, (await fetch(path)).status])),
                uniqueLinks
            )
            expect(statuses.filter(([, status]) => status !== 200)).toEqual([])
        })
    }
})

test.describe("desktop", () => {
    test.beforeEach(({ page }) => blockPhotoDownloads(page))

    for (const collection of collections) {
        test(
            `${collection.name} menu lists its albums`,
            { tag: ["@firefox", "@webkit"] },
            async ({ page }) => {
                const { albums, name, path } = collection
                const lastAlbum = albums[albums.length - 1]
                await page.goto("/")
                await expectLinks(getMenuItem(page, name), [{ name, path }])

                await moveTo(page, getMenuLink(page, name))
                await expectLinks(getMenuItem(page, name), [
                    { name, path },
                    ...albums.map(toMenuLink),
                ])

                await moveTo(page, getMenuLink(page, lastAlbum.menuTitle))
                await getMenuLink(page, lastAlbum.menuTitle).click()
                await expectAlbumPage(page, lastAlbum)

                await getMenuLink(page, name).click()
                await expectCollectionPage(page, collection)
            }
        )

        test(`${collection.path} lists its albums`, async ({ page }) => {
            // The design page has the newest first. The travel page has the same order as the menu.
            const albums =
                collection === design
                    ? [...design.albums].sort((a, b) => b.date.localeCompare(a.date))
                    : collection.albums
            const covers = page.getByRole("main").getByRole("link")
            await page.goto(collection.path)
            await expectLinks(
                page.getByRole("main"),
                albums.map(({ path, title }) => ({ name: title, path }))
            )
            await expect
                .poll(() =>
                    covers
                        .getByRole("img")
                        .evaluateAll((images) =>
                            images.map(({ src }) => decodeURIComponent(src.split("/").pop()))
                        )
                )
                .toEqual(albums.map(({ hero }) => hero))

            await covers.last().getByRole("img").click()
            await expectAlbumPage(page, albums[albums.length - 1])
        })

        test(`${collection.path} has covers side by side on desktop, but not on a phone`, async ({
            page,
        }) => {
            const { albums, path } = collection
            const covers = page.getByRole("main").getByRole("link")
            // Returns the number of covers in the fullest row
            const getCoversPerRow = async () => {
                const tops = await covers.evaluateAll((links) =>
                    links.map((link) => Math.round(link.getBoundingClientRect().top))
                )
                return Math.max(...tops.map((top) => tops.filter((other) => other === top).length))
            }

            await page.goto(path)
            await expect(covers).toHaveCount(albums.length)
            await expect.poll(getCoversPerRow).toBe(Math.min(COVER_COLUMNS, albums.length))

            await page.setViewportSize(PHONE)
            await expect.poll(getCoversPerRow).toBe(1)
        })
    }

    for (const parent of parentAlbums) {
        test(
            `${parent.title} submenu lists its sub-albums`,
            { tag: ["@firefox", "@webkit"] },
            async ({ page }) => {
                const { name } = collections.find(({ albums }) => albums.includes(parent))
                const subAlbums = getSubAlbums(parent)
                const lastSubAlbum = subAlbums[subAlbums.length - 1]
                await page.goto("/")
                await moveTo(page, getMenuLink(page, name))
                await moveTo(page, getMenuLink(page, parent.menuTitle))
                await expectLinks(getMenuItem(page, parent.menuTitle), [
                    toMenuLink(parent),
                    ...getRelatedLinks(parent),
                ])

                // Go across to the submenu first, because the album below would open its own
                await moveTo(page, getMenuLink(page, PARENT_NAME))
                await moveTo(page, getMenuLink(page, lastSubAlbum.menuTitle))
                await getMenuLink(page, lastSubAlbum.menuTitle).click()
                await expectAlbumPage(page, lastSubAlbum)
            }
        )
    }

    test("menu marks the current page", async ({ page }) => {
        test.skip(
            !singleAlbum || parentAlbums.length === 0,
            "needs travel albums with and without sub-albums"
        )
        // Includes the links in closed menus, which have their color before they're opened
        const getLinkColors = () =>
            getMenu(page)
                .locator("a")
                .evaluateAll((links) =>
                    links.map((link) => ({
                        color: getComputedStyle(link).color,
                        name: link.textContent.trim(),
                        path: link.getAttribute("href"),
                    }))
                )

        await page.goto("/")
        // None of the links lead to the home page, so none are marked
        const colors = new Set((await getLinkColors()).map(({ color }) => color))
        expect(colors.size).toBe(1)
        const [normalColor] = colors

        const [parent] = parentAlbums
        const [subAlbum] = getSubAlbums(parent)
        const collectionLinks = collections.map(({ name, path }) => ({ name, path }))
        const [travelLink, designLink] = collectionLinks
        const parentLink = collectionLinks.find(({ path }) => path === `/${parent.type}`)
        const pages = [
            [travelLink],
            [travelLink, toMenuLink(singleAlbum)],
            [parentLink, toMenuLink(parent), { name: PARENT_NAME, path: parent.path }],
            [parentLink, toMenuLink(parent), toMenuLink(subAlbum)],
            [designLink, toMenuLink(design.albums[0])],
            [{ name: "About", path: "/about" }],
        ]
        for (const markedLinks of pages) {
            await page.goto(markedLinks[markedLinks.length - 1].path)
            await expect
                .poll(async () =>
                    (await getLinkColors())
                        .filter(({ color }) => color !== normalColor)
                        .map(({ name, path }) => ({ name, path }))
                )
                .toEqual(markedLinks)
        }
    })

    test("menu works with a keyboard", async ({ page }) => {
        // The lists of albums only open on hover, so this covers the links that are always shown
        for (const { name, path } of [travel, design, { name: "About", path: "/about" }]) {
            await page.goto("/")
            const link = getMenuLink(page, name)
            // The site's name comes before the menu
            for (let presses = 0; presses <= 3; presses++) {
                await page.keyboard.press("Tab")
                if (await link.evaluate((element) => element === document.activeElement)) {
                    break
                }
            }
            await expect(link).toBeFocused()
            await page.keyboard.press("Enter")
            await expectPath(page, path)
        }
    })

    test("back to top button scrolls to the top", async ({ page }) => {
        const button = page.getByRole("button", { name: "Back to top" })
        await openGallery(page, homePage)
        await button.scrollIntoViewIfNeeded()
        expect(await getScrollPosition(page)).toBeGreaterThan(0)

        await button.click()
        await expect.poll(() => getScrollPosition(page)).toBe(0)
    })

    // The other tests work out addresses with the site's own code, so they wouldn't notice if it
    // changed them all. Links from elsewhere would break, so a few are written out here. If one
    // of these albums is removed on purpose, take it out here too.
    test("albums keep their addresses", async ({ page }) => {
        for (const path of ["/travel/new-england", "/travel/japan/japan-2025", "/design/w2"]) {
            const response = await page.goto(path)
            expect(response.status(), path).toBe(200)
            await expect(getPhotos(page).first()).toBeVisible()
        }
    })

    test("unknown addresses show the not-found page", async ({ page }) => {
        const response = await page.goto("/this-page-does-not-exist")
        expect(response.status()).toBe(404)
        await expect(page.getByRole("heading", { name: "404" })).toBeVisible()

        await page.getByRole("link", { name: "Back to Home" }).click()
        await expectHomePage(page)
    })
})

// The menu is different on phones, but these links have to work on both
for (const { name, viewport } of [
    { name: "desktop", viewport: DESKTOP },
    { name: "phone", viewport: PHONE },
]) {
    test.describe(`links between albums on a ${name}`, () => {
        test.use({ viewport })
        test.beforeEach(({ page }) => blockPhotoDownloads(page))

        for (const parent of parentAlbums) {
            test(
                `${parent.title} and its sub-albums link to each other`,
                { tag: ["@firefox", "@webkit"] },
                async ({ page }) => {
                    const relatedLinks = getRelatedLinks(parent)
                    await page.goto(parent.path)
                    for (const subAlbum of getSubAlbums(parent)) {
                        await expectLinks(getRelatedAlbums(page), relatedLinks)
                        await getRelatedAlbums(page)
                            .getByRole("link", { name: subAlbum.menuTitle, exact: true })
                            .click()
                        await expectAlbumPage(page, subAlbum)
                    }

                    await expectLinks(getRelatedAlbums(page), relatedLinks)
                    await getRelatedAlbums(page).getByRole("link", { name: PARENT_NAME }).click()
                    await expectAlbumPage(page, parent)
                }
            )
        }

        test("albums without sub-albums have no related albums", async ({ page }) => {
            test.skip(!singleAlbum, "needs a travel album without sub-albums")
            await openGallery(page, singleAlbum)
            await expect(getRelatedAlbums(page)).toHaveCount(0)
        })

        test("albums link back to their collection", async ({ page }) => {
            const link = page.getByRole("link", { name: "Back to Collection" })
            const subAlbum = albums.find((album) => album.isSubAlbum)
            // The site may have no albums of the first two kinds
            for (const album of [singleAlbum, subAlbum, design.albums[0]].filter(Boolean)) {
                await openGallery(page, album)
                await link.click()
                await expectCollectionPage(
                    page,
                    collections.find(({ path }) => path === `/${album.type}`)
                )
            }

            // The home page isn't part of a collection
            await openGallery(page, homePage)
            await expect(link).toHaveCount(0)
        })
    })
}

test("about page has its content, and the site's name leads home", async ({ page }) => {
    await page.goto("/")
    await getMenuLink(page, "About").click()
    await expectPath(page, "/about")

    const main = page.getByRole("main")
    await expect(main.getByRole("heading", { name: "Hongsen Yang" })).toBeVisible()
    await expect(main.getByText("my name is Hongsen")).toBeVisible()
    await expectPhotoLoaded(main.getByRole("img", { name: "Hongsen Yang" }))
    await expectLinks(main, [
        { name: "LinkedIn", path: LINKEDIN_URL },
        { name: "Github", path: GITHUB_URL },
        { name: "Instagram", path: INSTAGRAM_URL },
    ])

    await page.getByRole("link", { name: "Hongsen Yang", exact: true }).click()
    await expectHomePage(page)
})

// Browsers restore the scroll position in different ways
test(
    "back and forward return to the same place",
    { tag: ["@firefox", "@webkit"] },
    async ({ page }) => {
        const album = travel.albums[travel.albums.length - 1]
        const cover = page.getByRole("main").getByRole("link").last()
        await openGallery(page, homePage)
        await getMenuLink(page, travel.name).click()
        await expectCollectionPage(page, travel)
        await cover.scrollIntoViewIfNeeded()
        // Firefox can only return to the same place if the covers have loaded before
        await expectPhotoLoaded(cover.getByRole("img"))
        const scrollPosition = await getScrollPosition(page)
        expect(scrollPosition).toBeGreaterThan(0)

        await cover.click()
        await expectAlbumPage(page, album)
        await expect.poll(() => getScrollPosition(page)).toBe(0)

        await page.goBack()
        await expectCollectionPage(page, travel)
        await expect.poll(() => getScrollPosition(page)).toBe(scrollPosition)

        await page.goBack()
        await expectHomePage(page)
        await page.goForward()
        await expectCollectionPage(page, travel)
        await page.goForward()
        await expectAlbumPage(page, album)
    }
)

test.describe("phone menu", { tag: "@webkit" }, () => {
    test.use({ viewport: PHONE })

    const getMenuButton = (page) => getMenu(page).getByRole("button")

    // The closed menu is see-through rather than removed from the page, so also check that
    const expectMenuOpen = (page, isOpen) =>
        expect
            .poll(() =>
                page.locator("nav a", { hasText: "About" }).evaluateAll((links) =>
                    links.some((link) =>
                        link.checkVisibility({
                            opacityProperty: true,
                            visibilityProperty: true,
                        })
                    )
                )
            )
            .toBe(isOpen)

    test.beforeEach(async ({ page }) => {
        await blockPhotoDownloads(page)
        // The button only works once the page has loaded, which is when the photos appear
        await openGallery(page, homePage)
        await expectMenuOpen(page, false)
    })

    test("opens, and stops the page scrolling behind it", async ({ page }) => {
        await getMenuButton(page).click()
        await expectMenuOpen(page, true)

        // Listen for scrolling instead of comparing positions, because clicking the button
        // brings it back into view, which would undo the scrolling
        const scrollEvents = await page.evaluateHandle(() => {
            const events = []
            window.addEventListener("scroll", () => events.push(window.scrollY))
            return events
        })
        const getScrollCount = () => scrollEvents.evaluate((events) => events.length)
        await page.mouse.wheel(0, 300)
        await getMenuButton(page).click()
        await expectMenuOpen(page, false)
        expect(await getScrollCount()).toBe(0)

        // WebKit can miss scrolling right after the menu closes, so keep scrolling
        await expect(async () => {
            await page.mouse.wheel(0, 300)
            expect(await getScrollCount()).toBeGreaterThan(0)
        }).toPass()
    })

    test("links lead to their pages and close the menu", async ({ page }) => {
        for (const { name, path } of [travel, design, { name: "About", path: "/about" }]) {
            await getMenuButton(page).click()
            await expectMenuOpen(page, true)
            await getMenuLink(page, name).click()
            await expectPath(page, path)
            await expectMenuOpen(page, false)
        }

        const [album] = travel.albums
        await getMenuButton(page).click()
        await getMenuLink(page, travel.name).hover()
        await getMenuLink(page, album.menuTitle).click()
        await expectAlbumPage(page, album)
        await expectMenuOpen(page, false)

        // The logo has no name to find it by
        await getMenu(page).locator("a[href='/']").click()
        await expectHomePage(page)
    })
})
