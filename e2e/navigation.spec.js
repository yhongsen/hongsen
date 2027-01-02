import fs from "fs"
import path from "path"
import { test, expect } from "@playwright/test"
import { siteMetadata } from "../gatsby-config"
import { GITHUB_URL, INSTAGRAM_URL, LINKEDIN_URL } from "../src/utils/defs"
import {
    albums,
    blockPhotoDownloads,
    collectErrors,
    DESKTOP,
    getPhotos,
    homePage,
    openGallery,
    pagePaths,
    PHONE,
    PUBLIC_DIR,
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

const homeLink = { name: "Home", path: "/" }
const aboutLink = { name: "About", path: "/about" }
// The links that the menu always shows, in order
const mainLinks = [homeLink, ...collections.map(({ name, path }) => ({ name, path })), aboutLink]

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

const expectPath = (page, path) => expect.poll(() => new URL(page.url()).pathname).toBe(path)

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
            const problems = await collectErrors(page)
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
            expect(new URL(response.url()).pathname, "opens without a redirect").toBe(path)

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
            const responses = await page.evaluate(
                (paths) =>
                    Promise.all(
                        paths.map(async (path) => {
                            const { redirected, status } = await fetch(path)
                            return { path, redirected, status }
                        })
                    ),
                uniqueLinks
            )
            expect(
                responses.filter(({ redirected, status }) => redirected || status !== 200)
            ).toEqual([])
        })
    }
})

// The tests can't show what GitHub Pages does with these files, only that they're there
test("every page has a .html file, so that GitHub Pages doesn't add a slash to its address", () => {
    const pagesWithFile = pagePaths.filter((pagePath) => {
        const folder = path.join(PUBLIC_DIR, pagePath)
        const file = `${folder}.html`
        const page = path.join(folder, "index.html")
        return fs.existsSync(file) && fs.readFileSync(file).equals(fs.readFileSync(page))
    })
    // The home page has no other address. Gatsby makes 404.html, which isn't a copy of /404.
    expect(pagesWithFile).toEqual(pagePaths.filter((path) => !["/", "/404"].includes(path)))
})

test(
    "old addresses that end in a slash still open the page, and lose the slash",
    { tag: ["@firefox", "@webkit"] },
    async ({ page }) => {
        await blockPhotoDownloads(page)
        const { path } = parentAlbums[0]
        const response = await page.goto(`${path}/`)
        expect(response.status()).toBe(200)
        await expectAlbumPage(page, parentAlbums[0])
        // Search engines also read the tags after running the page's JavaScript
        await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
            "href",
            `${siteMetadata.siteUrl}${path}`
        )
    }
)

test("footer shows the current year, even if the site was built in an earlier one", async ({
    page,
}) => {
    const nextYear = new Date().getFullYear() + 1
    const errors = await collectErrors(page)
    await page.clock.setFixedTime(new Date(nextYear, 5, 1))
    // Wait for the photos and scripts too, so that their errors are included
    await page.goto("/", { waitUntil: "networkidle" })
    await expect(page.getByRole("contentinfo")).toContainText(`Copyright Hongsen Yang ${nextYear}.`)
    expect(errors).toEqual([])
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

        // None of the links lead to the not-found page, so none are marked
        await page.goto("/404")
        const colors = new Set((await getLinkColors()).map(({ color }) => color))
        expect(colors.size).toBe(1)
        const [normalColor] = colors

        const [parent] = parentAlbums
        const [subAlbum] = getSubAlbums(parent)
        const collectionLinks = collections.map(({ name, path }) => ({ name, path }))
        const [travelLink, designLink] = collectionLinks
        const parentLink = collectionLinks.find(({ path }) => path === `/${parent.type}`)
        const pages = [
            [homeLink],
            [travelLink],
            [travelLink, toMenuLink(singleAlbum)],
            [parentLink, toMenuLink(parent), { name: PARENT_NAME, path: parent.path }],
            [parentLink, toMenuLink(parent), toMenuLink(subAlbum)],
            [designLink, toMenuLink(design.albums[0])],
            [aboutLink],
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
        for (const { name, path } of mainLinks) {
            // None of the links lead to the not-found page, so each one changes the page
            await page.goto("/404")
            const link = getMenuLink(page, name)
            // The site's name comes before the menu
            for (let presses = 0; presses <= mainLinks.length; presses++) {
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

    const getMenuButton = (page) => getMenu(page).getByRole("button", { name: "Menu" })
    const getLogo = (page) => getMenu(page).getByRole("link", { name: "Hongsen Yang" })

    // The closed menu is both see-through and hidden, and either would hide the links
    const isMenuVisible = (page) =>
        page.locator("nav a", { hasText: "About" }).evaluateAll((links) =>
            links.some((link) =>
                link.checkVisibility({
                    opacityProperty: true,
                    visibilityProperty: true,
                })
            )
        )

    const expectMenuOpen = async (page, isOpen) => {
        await expect(getMenuButton(page)).toHaveAttribute("aria-expanded", `${isOpen}`)
        await expect.poll(() => isMenuVisible(page)).toBe(isOpen)
        if (!isOpen) {
            // Links in a menu that has faded out can still take focus until the menu is hidden too.
            // If the menu closes while it's still fading in, Chromium 161 hides it up to 30 ms
            // after it has faded out (December 2026).
            await expect(page.locator(".navigation-mobile-menu")).toBeHidden()
        }
    }

    test.beforeEach(async ({ page }) => {
        await blockPhotoDownloads(page)
        await openGallery(page, homePage)
        await expectMenuOpen(page, false)
    })

    test("button is disabled until it works", async ({ page }) => {
        // Hold back the scripts, like a slow connection does
        let loadScripts
        const scriptsAllowed = new Promise((resolve) => (loadScripts = resolve))
        await page.route(/\.js$/, async (route) => {
            await scriptsAllowed
            await route.continue()
        })
        await page.goto("/", { waitUntil: "domcontentloaded" })
        await expect(getMenuButton(page)).toBeDisabled()

        loadScripts()
        await getMenuButton(page).click()
        await expectMenuOpen(page, true)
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

    test("page scrolls after widening the window while the menu is open", async ({ page }) => {
        await getMenuButton(page).click()
        await expectMenuOpen(page, true)

        // The phone menu isn't shown at this width, so there's no button to close it with
        await page.setViewportSize({ width: 1440, height: 900 })
        await expect(getMenuButton(page)).toHaveCount(0)
        await expect(async () => {
            await page.mouse.wheel(0, 300)
            expect(await getScrollPosition(page)).toBeGreaterThan(0)
        }).toPass()
    })

    test("fades out when it closes", async ({ page }) => {
        await getMenuButton(page).click()
        await expectMenuOpen(page, true)

        // Slow the fade down, so that it's still going on when the menu is checked
        await page.addStyleTag({
            content: ".navigation-mobile-menu { transition-duration: 1000s !important }",
        })
        await getMenuButton(page).click()
        await expect(getMenuButton(page)).toHaveAttribute("aria-expanded", "false")
        expect(await isMenuVisible(page)).toBe(true)
    })

    test("links can take focus only while open", async ({ page }) => {
        const canFocusLinks = () =>
            page.locator(".navigation-mobile-menu a").evaluateAll((links) =>
                links
                    // Lists of albums are hidden until their link is hovered over
                    .filter((link) => !link.closest(".navigation-dropdown__list"))
                    .map((link) => {
                        link.focus()
                        return document.activeElement === link
                    })
            )
        expect(await canFocusLinks()).toEqual(mainLinks.map(() => false))
        await getMenuButton(page).click()
        await expectMenuOpen(page, true)
        expect(await canFocusLinks()).toEqual(mainLinks.map(() => true))
        await getMenuButton(page).click()
        await expectMenuOpen(page, false)
        await getMenuButton(page).focus()
        expect(await canFocusLinks()).toEqual(mainLinks.map(() => false))
    })

    test("Tab reaches the links only while open", async ({ browserName, page }) => {
        const isWebKit = browserName === "webkit"
        // Seen in Playwright's WebKit 26.5, December 2026
        test.skip(
            isWebKit && process.platform === "win32",
            "On Windows, Tab skips every link in WebKit. No Safari has this, as it isn't made for Windows"
        )
        // By default, Tab skips links in Safari, and Option+Tab includes them. WebKit only does this
        // on macOS.
        const tabKey = isWebKit && process.platform === "darwin" ? "Alt+Tab" : "Tab"
        const expectTabSkipsMenu = async () => {
            await getMenuButton(page).focus()
            await page.keyboard.press(tabKey)
            await expect(page.getByRole("main").locator(":focus")).toHaveCount(1)
        }

        // Unlike click(), focus() doesn't wait for the button to be enabled
        await expect(getMenuButton(page)).toBeEnabled()
        await expectTabSkipsMenu()

        await getLogo(page).focus()
        await page.keyboard.press(tabKey)
        await expect(getMenuButton(page)).toBeFocused()
        await page.keyboard.press("Enter")
        await expectMenuOpen(page, true)
        for (const { name } of mainLinks) {
            await page.keyboard.press(tabKey)
            await expect(getMenuLink(page, name)).toBeFocused()
        }

        await getMenuButton(page).focus()
        await page.keyboard.press("Enter")
        await expectMenuOpen(page, false)
        await expectTabSkipsMenu()
    })

    test("links lead to their pages and close the menu", async ({ page }) => {
        // Starts on the home page, where its own link only has to close the menu. Ends with the same
        // link, to check that it also leads there from another page.
        for (const { name, path } of [...mainLinks, homeLink]) {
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

        await getLogo(page).click()
        await expectHomePage(page)
    })

    test("closes when going back", async ({ page }) => {
        await getMenuButton(page).click()
        await getMenuLink(page, "About").click()
        await expectPath(page, "/about")
        await expectMenuOpen(page, false)

        await getMenuButton(page).click()
        await expectMenuOpen(page, true)
        await page.goBack()
        await expectHomePage(page)
        await expectMenuOpen(page, false)
        await expect(async () => {
            await page.mouse.wheel(0, 300)
            expect(await getScrollPosition(page)).toBeGreaterThan(0)
        }).toPass()
    })

    test("stays closed when Enter is pressed twice on a link", async ({ page }) => {
        await getMenuButton(page).click()
        await expectMenuOpen(page, true)

        // The link can be pressed until the menu has faded out, so make that last
        await page.addStyleTag({
            content: ".navigation-mobile-menu { transition-duration: 1000s !important }",
        })
        const link = getMenuLink(page, "About")
        await link.press("Enter")
        // Changing the page closes the menu too, so only press it again after that
        await expect(link).toHaveAttribute("aria-current", "page")
        await link.press("Enter")
        await expect(getMenuButton(page)).toHaveAttribute("aria-expanded", "false")
    })
})
