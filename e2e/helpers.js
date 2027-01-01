import fs from "fs"
import path from "path"
import { expect } from "@playwright/test"
import yaml from "js-yaml"
import { getPageType, getParentAlbum, isSubAlbum, resolvePath } from "../src/utils/albums"

const ROOT = path.join(__dirname, "..")
export const PUBLIC_DIR = path.join(ROOT, "public")
const CONTENT_PAGES_DIR = path.join(ROOT, "content", "pages")
const SRC_PAGES_DIR = path.join(ROOT, "src", "pages")

const readFile = (...paths) => fs.readFileSync(path.join(...paths), "utf8")

// Lists a folder's files as URL paths, e.g. travel\japan.md -> /travel/japan on Windows
const listUrlPaths = (dir, extension) =>
    fs
        .readdirSync(dir, { recursive: true })
        .filter((file) => file.endsWith(extension))
        .map((file) => `/${file.slice(0, -extension.length).replaceAll("\\", "/")}`)

/**
 * Expected values, read from the site's source so the tests keep up with it
 */

const settings = readFile(ROOT, "src", "styles", "base", "_settings.scss")
const getBreakpoint = (name) => Number(settings.match(new RegExp(`\\$${name}: (\\d+);`))[1])

export const breakpoints = {
    mobile: getBreakpoint("break-mobile"),
    desktop: getBreakpoint("break-desktop"),
}

// The site only shows resized photos, which are WebP files. Share images keep the original's format.
const getResizedName = (file) => `${path.parse(file).name}.webp`

// Returns the alt and file names of each photo in a gallery file
const readGallery = (...paths) =>
    yaml.load(readFile(...paths)).map(({ alt, image }) => ({
        alt,
        fileName: getResizedName(image),
        originalFileName: path.basename(image),
    }))

const readPage = (filePath) => {
    const markdownPath = path.join(CONTENT_PAGES_DIR, `${filePath}.md`)
    // The front matter is between two lines of dashes, and the description comes after it
    const [, frontmatter, ...body] = readFile(markdownPath).split(/^---$/m)
    const { date, hero, order, photos, shareImage, subAlbumTitle, subtitle, title } =
        yaml.load(frontmatter)
    const type = getPageType(filePath)
    return {
        // YAML turns a date without quotes into a Date
        date: date instanceof Date ? date.toISOString().slice(0, 10) : date,
        // Paragraphs, without the Markdown for links and emphasis
        description: body
            .join("---")
            .replace(/\[(.+?)\]\(.+?\)/g, "$1")
            .replace(/[*_`]/g, "")
            .split(/\n\s*\n/)
            .map((paragraph) => paragraph.trim())
            .filter(Boolean),
        // The file name of the cover photo
        hero: hero && getResizedName(hero),
        isSubAlbum: isSubAlbum(filePath),
        // The name used in the menu and in Related Albums
        menuTitle: subAlbumTitle || title,
        order,
        // The path of a sub-album's parent, e.g. /travel/japan
        parent: isSubAlbum(filePath) ? `/${type}/${getParentAlbum(filePath)}` : null,
        path: resolvePath(filePath),
        photos: photos ? readGallery(path.dirname(markdownPath), photos) : [],
        // The file name of the share image, if the page names one
        shareImage: shareImage && path.basename(shareImage),
        subAlbumTitle,
        subtitle,
        title,
        type,
    }
}

// Every page in content/pages, in the order the menus use. Sub-albums have no order, so they
// come last, oldest first.
export const contentPages = listUrlPaths(CONTENT_PAGES_DIR, ".md")
    .map(readPage)
    .sort((a, b) => {
        const [orderA, orderB] = [a.order ?? Number.MAX_VALUE, b.order ?? Number.MAX_VALUE]
        return orderA - orderB || a.date.localeCompare(b.date)
    })

export const homePage = contentPages.find((page) => page.path === "/")

// Every travel and design album, including sub-albums
export const albums = contentPages.filter((page) => page !== homePage)

// Long galleries have the most photos to go wrong, and are always long enough to scroll
export const getLargestAlbum = (type) =>
    albums
        .filter((album) => album.type === type)
        .reduce((a, b) => (b.photos.length > a.photos.length ? b : a))

// Every page on the site, including the ones in src/pages, e.g. /about and /404
export const pagePaths = [
    ...contentPages.map((page) => page.path),
    ...listUrlPaths(SRC_PAGES_DIR, ".js"),
]

// Travel albums and the home page have up to 3 columns, depending on the gallery's own width
// rather than the window's. Design albums always have 1.
export const getColumnCount = (galleryWidth, type) => {
    if (type === "design" || galleryWidth < breakpoints.mobile) {
        return 1
    }
    return galleryWidth < breakpoints.desktop ? 2 : 3
}

/**
 * Page helpers
 */

export const DESKTOP = { width: 1440, height: 900 }
export const PHONE = { width: 390, height: 844 }

export const getGallery = (page) => page.locator(".gallery-wrapper")

// The link around each photo in the gallery. Clicking it opens the lightbox.
export const getPhotos = (page) => getGallery(page).locator("> a")

// The photo itself. Gatsby also puts an empty <img> in each box, to set its size.
export const getPhotoImages = (page) => getPhotos(page).locator("img[data-main-image]")

// Photos aren't in the built HTML. They're placed once the page has measured the gallery's
// width, and Gatsby adds the images after that.
export const openGallery = async (page, album) => {
    await page.goto(album.path)
    await expect(getPhotoImages(page)).toHaveCount(album.photos.length)
}

export const getLightbox = (page) => page.getByRole("dialog")

// The photo that the lightbox is on. The ones before and after it wait beside the window. For a
// moment after opening, the gallery's smaller file is still behind the photo.
export const getShownPhoto = (page) =>
    getLightbox(page).locator('[aria-hidden="false"] img:not(.pswp__img--placeholder)')

export const expectPhotoShown = async (page, { alt, fileName }) => {
    const photos = getLightbox(page).locator("img:not(.pswp__img--placeholder)")
    // The previous photo is still there while it goes away, so wait for that
    await expect
        .poll(
            () =>
                photos.evaluateAll((images) =>
                    images.flatMap((image) => {
                        const { height, left, right, width } = image.getBoundingClientRect()
                        const isBesideWindow = right <= 0 || left >= window.innerWidth
                        if (isBesideWindow) return []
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
    await expect(getShownPhoto(page)).toBeInViewport({ ratio: 0.99 })
}

const PHOTO_URL = /\/static\/.+\.(jpe?g|png|webp)$/

// Speeds up tests that don't look at the photos. The layout doesn't depend on the photo files
// because their sizes are part of the page.
export const blockPhotoDownloads = (page) => page.route(PHOTO_URL, (route) => route.abort())

/**
 * Returns a list that errors are added to as they happen. Call this before opening the page.
 *
 * Chromium logs an error for each photo that blockPhotoDownloads blocks. Set ignoreBlockedPhotos to
 * leave those out.
 */
export const collectErrors = async (page, { ignoreBlockedPhotos = false } = {}) => {
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))
    page.on("console", (message) => {
        const isBlockedPhoto = ignoreBlockedPhotos && PHOTO_URL.test(message.location().url)
        if (message.type() === "error" && !isBlockedPhoto) {
            errors.push(message.text())
        }
    })
    // Chromium and Firefox only report some errors to the page itself, such as "ResizeObserver loop
    // completed with undelivered notifications"
    await page.addInitScript(() => {
        window.addEventListener("error", ({ message }) => console.error(message))
    })
    return errors
}
