import fs from "fs"
import path from "path"
import { test, expect } from "@playwright/test"
import {
    albums,
    blockPhotoDownloads,
    contentPages,
    DESKTOP,
    expectPhotoShown,
    getPhotoImages,
    getPhotos,
    homePage,
    PHONE,
    waitForLightbox,
} from "./helpers"

// Compares pages with the images in e2e/screenshots, which show how they should look. To replace
// those after a change to the design, see "Screenshots" in CLAUDE.md.

const SCREENSHOT_OPTIONS = {
    // Every pixel has to match. By default, small color differences are allowed.
    maxDiffPixels: 0,
    stylePath: path.join(__dirname, "screenshots.css"),
    threshold: 0,
}

// New albums have later dates, so adding one doesn't change which album this is
const getOldest = (list) => [...list].sort((a, b) => a.date.localeCompare(b.date))[0]

const hasSubAlbums = (album) => albums.some(({ parent }) => parent === album.path)
const travelAlbums = albums.filter(({ isSubAlbum, type }) => type === "travel" && !isSubAlbum)

// Has related albums and a submenu, if there are any on the site
const travelAlbum = getOldest(travelAlbums.filter(hasSubAlbums)) ?? getOldest(travelAlbums)
const designAlbum = getOldest(albums.filter(({ type }) => type === "design"))

const getMenu = (page) => page.getByRole("navigation")
const hoverMenuLink = (page, name) => getMenu(page).getByRole("link", { name, exact: true }).hover()

// Leaves out what other screenshots already cover, e.g. /design on a phone looks like /travel
const screenshots = [
    { name: "home-desktop", path: homePage.path, viewport: DESKTOP },
    { name: "home-phone", path: homePage.path, viewport: PHONE },
    { name: "travel-desktop", path: "/travel", viewport: DESKTOP },
    { name: "travel-phone", path: "/travel", viewport: PHONE },
    { name: "travel-album-desktop", path: travelAlbum.path, viewport: DESKTOP },
    { name: "travel-album-phone", path: travelAlbum.path, viewport: PHONE },
    { name: "design-desktop", path: "/design", viewport: DESKTOP },
    { name: "design-album-desktop", path: designAlbum.path, viewport: DESKTOP },
    { name: "about-desktop", path: "/about", viewport: DESKTOP },
    { name: "about-phone", path: "/about", viewport: PHONE },
    { name: "not-found-desktop", path: "/404", viewport: DESKTOP },
    { name: "not-found-phone", path: "/404", viewport: PHONE },
    {
        name: "menu-desktop",
        path: travelAlbum.path,
        viewport: DESKTOP,
        fullPage: false,
        prepare: async (page) => {
            await hoverMenuLink(page, "Travel")
            await hoverMenuLink(page, travelAlbum.menuTitle)
        },
    },
    {
        name: "menu-phone",
        path: "/about",
        viewport: PHONE,
        fullPage: false,
        // A tap opens a list of albums like the mouse does. The one for Design changes least.
        prepare: async (page) => {
            await getMenu(page).getByRole("button", { name: "Menu" }).click()
            await hoverMenuLink(page, "Design")
        },
    },
    {
        name: "lightbox-desktop",
        path: travelAlbum.path,
        viewport: DESKTOP,
        fullPage: false,
        needsPhotos: true,
        prepare: async (page) => {
            await waitForLightbox(page, travelAlbum)
            await getPhotos(page).first().click()
            await expectPhotoShown(page, travelAlbum.photos[0])
        },
    },
].map((screenshot) => ({ ...screenshot, fileName: `${screenshot.name}.png` }))

// The title is in the list of results, which doesn't give the reason for skipping a test
test.describe("screenshots, only compared in CI", () => {
    test.skip(
        !process.env.SCREENSHOTS,
        "Text looks different on each system, so CI compares these in a fixed Linux container"
    )

    // scripts/update-screenshots.mjs reads the file names from these titles
    for (const screenshot of screenshots) {
        const { fileName, fullPage = true, needsPhotos, prepare, viewport } = screenshot
        const { photos = [] } = contentPages.find(({ path }) => path === screenshot.path) ?? {}
        test(fileName, async ({ page }) => {
            if (!needsPhotos) {
                await blockPhotoDownloads(page)
            }
            // The year in the footer
            await page.clock.setFixedTime("2020-06-01")
            await page.setViewportSize(viewport)
            await page.goto(screenshot.path)

            // The footer has the year of the build until the page's JavaScript has run
            await expect(page.getByRole("contentinfo")).toContainText("Hongsen Yang 2020")
            await expect(getPhotoImages(page)).toHaveCount(photos.length)

            await prepare?.(page)
            await expect(page).toHaveScreenshot(fileName, { ...SCREENSHOT_OPTIONS, fullPage })
        })
    }

    test("no screenshots are left over from removed tests", () => {
        const folder = path.dirname(test.info().snapshotPath("any.png", { kind: "screenshot" }))
        const saved = fs.existsSync(folder) ? fs.readdirSync(folder) : []
        const used = screenshots.map(({ fileName }) => fileName)
        expect(saved.filter((fileName) => !used.includes(fileName))).toEqual([])
    })
})
