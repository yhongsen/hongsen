// Copies a new album's photos into the project and checks the finished album.
//
// node album.mjs copy <folder with the photos> travel/peru-2026 peru_2026 [--resave]
// node album.mjs check travel/peru-2026
//
// "copy" stops before writing anything if a photo has a problem. With --resave, it fixes those
// photos in their copies. It never changes the original files, or replaces files in the project.

import { spawnSync } from "child_process"
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import yaml from "js-yaml"
import sharp from "sharp"

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..")
const CONTENT = path.join(ROOT, "content")

// The largest of the existing travel photos. Most are 2048 wide or 1600 high.
const MAX_SIZE = 2400
const RESAVED_SIZE = { width: 2048, height: 1600 }

// The name of each type of file in the project, whatever its ending was. `sharp` calls it "jpeg".
const EXTENSIONS = { jpeg: ".jpg", png: ".png" }

// Photos may only have the kinds of data that the existing ones have: a copyright notice, and
// technical details such as their size and colors. Anything else could be personal, such as a
// location, a date, a camera or a caption.
const ALLOWED_EXIF_TAGS = [
    // Size, colors, orientation and resolution
    0x0100, 0x0101, 0x0102, 0x0106, 0x0112, 0x0115, 0x011a, 0x011b, 0x0128, 0x0213,
    // Artist, copyright, and the list with the last line's tags
    0x013b, 0x8298, 0x8769,
    // Versions, colors and size
    0x9000, 0x9101, 0xa000, 0xa001, 0xa002, 0xa003,
]
const ALLOWED_XMP =
    /^(x|rdf|xml|xmlns|xmpRights):|^xmpMM:(Original)?DocumentID$|^xmpMM:InstanceID$|^xmp:MetadataDate$|^dc:(creator|format|rights)$/
// The text's encoding, the version, the photographer and the copyright notice
const ALLOWED_IPTC_FIELDS = ["1:90", "2:0", "2:80", "2:116"]
// Photoshop can also keep the camera's data (EXIF) and XMP in its own block
const PHOTOSHOP_IPTC = 0x0404
const PHOTOSHOP_COPIES = [0x0422, 0x0423, 0x0424]
const ALLOWED_PNG_CHUNKS =
    /^(IHDR|PLTE|IDAT|IEND|tRNS|cHRM|gAMA|iCCP|sBIT|sRGB|cICP|bKGD|hIST|pHYs)$/

// Shows only the message, and not where in the code it came from
class Problem extends Error {}

const fail = (message, problems = []) => {
    throw new Problem([message, ...problems.map((problem) => `- ${problem}`)].join("\n"))
}

const listFiles = (dir) =>
    fs
        .readdirSync(dir)
        // Leave out the files that macOS and Windows add to folders
        .filter((name) => !name.startsWith(".") && !/^(thumbs\.db|desktop\.ini)$/i.test(name))
        .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))

// People may type "\\" on Windows, or a slash at the end
const cleanPath = (value) => value.replace(/[\\/]+/g, "/").replace(/\/$/, "")

const toUrlPath = (file) => path.relative(ROOT, file).replaceAll("\\", "/")

// Returns the tags in a photo's EXIF data, with their values if they're a single small number
const readExif = (data) => {
    const isLittleEndian = data.toString("latin1", 0, 2) === "II"
    const read16 = (at) => (isLittleEndian ? data.readUInt16LE(at) : data.readUInt16BE(at))
    const read32 = (at) => (isLittleEndian ? data.readUInt32LE(at) : data.readUInt32BE(at))
    const readTags = (start) =>
        Array.from({ length: read16(start) }, (_, i) => start + 2 + i * 12).flatMap((at) => {
            const [tag, value] = [read16(at), read16(at + 8)]
            // The camera's tags are in a second list, which this one points to
            return tag === 0x8769 ? [[tag], ...readTags(read32(at + 8))] : [[tag, value]]
        })
    return new Map(readTags(read32(4)))
}

const isExifAllowed = (data) =>
    [...readExif(data).keys()].every((tag) => ALLOWED_EXIF_TAGS.includes(tag))

const isXmpAllowed = (data) => {
    // The names of all elements and attributes
    const names = [...data.toString().matchAll(/[\s<]\/?([\w.-]+:[\w.-]+)(?=[\s=/>])/g)].map(
        ([, name]) => name
    )
    return names.includes("rdf:RDF") && names.every((name) => ALLOWED_XMP.test(name))
}

const isIptcAllowed = (data) => {
    let at = 0
    while (data[at] === 0x1c) {
        if (!ALLOWED_IPTC_FIELDS.includes(`${data[at + 1]}:${data[at + 2]}`)) {
            return false
        }
        at += 5 + data.readUInt16BE(at + 3)
    }
    // Something else follows, apart from padding
    return data.subarray(at).every((byte) => byte === 0)
}

// Photoshop's block has several parts, each with a number, a name, a size and its data. Names and
// data are padded to an even length.
const isPhotoshopAllowed = (data) => {
    for (let at = 0; data.toString("latin1", at, at + 4) === "8BIM";) {
        const id = data.readUInt16BE(at + 4)
        const sizeAt = at + 6 + ((data[at + 6] + 2) & ~1)
        const size = data.readUInt32BE(sizeAt)
        const part = data.subarray(sizeAt + 4, sizeAt + 4 + size)
        if (PHOTOSHOP_COPIES.includes(id) || (id === PHOTOSHOP_IPTC && !isIptcAllowed(part))) {
            return false
        }
        at = sizeAt + 4 + size + (size % 2)
    }
    return true
}

const isJpegAllowed = (data) => {
    // Every block starts with 0xff, its type and its size. The photo itself starts at 0xda.
    for (let at = 2; data[at + 1] !== 0xda; at += 2 + data.readUInt16BE(at + 2)) {
        const type = data[at + 1]
        const block = data.subarray(at + 4, at + 2 + data.readUInt16BE(at + 2))
        const startsWith = (text) => block.toString("latin1", 0, text.length) === text
        const isAllowed = () => {
            if (startsWith("Exif\0\0")) {
                return isExifAllowed(block.subarray(6))
            }
            if (startsWith("http://ns.adobe.com/xap/1.0/\0")) {
                return isXmpAllowed(block.subarray(29))
            }
            if (startsWith("Photoshop 3.0\0")) {
                return isPhotoshopAllowed(block.subarray(14))
            }
            return ["JFIF\0", "ICC_PROFILE\0", "Adobe", "Ducky"].some(startsWith)
        }
        const isComment = type === 0xfe
        const isAppData = type >= 0xe0 && type <= 0xef
        if (data[at] !== 0xff || isComment || (isAppData && !isAllowed())) {
            return false
        }
    }
    return true
}

const readPngChunks = (data) => {
    const chunks = []
    for (let at = 8; at < data.length;) {
        const size = data.readUInt32BE(at)
        const type = data.toString("latin1", at + 4, at + 8)
        chunks.push({ type, content: data.subarray(at + 8, at + 8 + size) })
        at += 12 + size
    }
    return chunks
}

const isPngAllowed = (data) => {
    const xmpStart = "XML:com.adobe.xmp\0\0\0\0\0"
    return readPngChunks(data).every(({ content, type }) => {
        if (type === "eXIf") {
            return isExifAllowed(content)
        }
        if (type === "iTXt" && content.toString("latin1", 0, xmpStart.length) === xmpStart) {
            return isXmpAllowed(content.subarray(xmpStart.length))
        }
        return ALLOWED_PNG_CHUNKS.test(type)
    })
}

const hasOtherData = (data, format) => {
    try {
        return !(format === "png" ? isPngAllowed(data) : isJpegAllowed(data))
    } catch {
        // Damaged, so there's no telling what's in it
        return true
    }
}

// `sharp` doesn't notice when a PNG is stored on its side, so it can't turn it either
const isPngTurned = (data) => {
    try {
        const exif = readPngChunks(data).find(({ type }) => type === "eXIf")
        return exif !== undefined && (readExif(exif.content).get(0x0112) ?? 1) !== 1
    } catch {
        return false // Also has other data then
    }
}

// Returns what's wrong with a photo's file, and what's needed to copy it
const readPhoto = async (file) => {
    let data
    let metadata
    try {
        data = fs.readFileSync(file)
        metadata = await sharp(data).metadata()
    } catch {
        return { fatal: "can't be read as a photo" }
    }
    const { format, height, orientation = 1, width } = metadata
    if (!EXTENSIONS[format]) {
        return { fatal: `is a ${format} file, but it has to be a JPEG or PNG` }
    }
    if (format === "png" && isPngTurned(data)) {
        return { fatal: "is stored on its side, and only turned when it's shown" }
    }
    const problems = []
    if (orientation !== 1) {
        problems.push("is stored on its side or mirrored, and only turned when it's shown")
    }
    if (Math.max(height, width) > MAX_SIZE) {
        problems.push(`is ${width}x${height}, larger than the site needs`)
    }
    if (hasOtherData(data, format)) {
        problems.push("has more data than a copyright notice, such as a location, date or camera")
    }
    return { extension: EXTENSIONS[format], format, height, problems, width }
}

const copy = async ([source, albumPath, prefix, ...options]) => {
    const album = cleanPath(albumPath)
    if (!/^(travel|design)\/[a-z0-9-]+$/.test(album) || !/^[a-z0-9_-]+$/.test(prefix)) {
        fail("Give the photos' folder, e.g. travel/peru-2026, and the start of their names.")
    }
    const target = path.join(CONTENT, "images", ...album.split("/"))
    const gallery = `${path.join(CONTENT, "galleries", ...album.split("/"))}.yaml`
    for (const file of [target, gallery]) {
        if (fs.existsSync(file)) {
            fail(`${toUrlPath(file)} already exists. Nothing was copied.`)
        }
    }

    const isFolder = fs.existsSync(source) && fs.statSync(source).isDirectory()
    const names = isFolder ? listFiles(source) : []
    if (!names.length) {
        fail(`There's no folder with photos at ${source}.`)
    }
    const photos = []
    for (const [i, name] of names.entries()) {
        const photo = await readPhoto(path.join(source, name))
        const number = String(i + 1).padStart(names.length > 99 ? 3 : 2, "0")
        photos.push({ ...photo, from: name, name: `${prefix}-${number}${photo.extension}` })
    }

    const fatal = photos.filter((photo) => photo.fatal)
    if (fatal.length) {
        const list = fatal.map((photo) => `${photo.from} ${photo.fatal}`)
        fail("Nothing was copied. Export these again, or take them out of the folder:", list)
    }
    const flawed = photos.filter(({ problems }) => problems.length)
    if (flawed.length && !options.includes("--resave")) {
        const list = flawed.map(({ from, problems }) => `${from} ${problems.join(", and ")}`)
        fail("Nothing was copied. Export these again, or fix the copies with --resave:", list)
    }

    // A half-finished album would stop the next try, so remove it after an error or Ctrl+C. Both
    // were just checked not to exist, so nothing else is in them.
    const removeCopies = () => {
        fs.rmSync(target, { force: true, recursive: true })
        fs.rmSync(gallery, { force: true })
    }
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.mkdirSync(path.dirname(gallery), { recursive: true })
    fs.mkdirSync(target)
    const stop = () => {
        removeCopies()
        console.error("Stopped, and removed the copies that were made.")
        process.exit(130)
    }
    process.once("SIGINT", stop)
    process.once("SIGTERM", stop)
    try {
        for (const { format, from, name, problems } of photos) {
            const [original, file] = [path.join(source, from), path.join(target, name)]
            if (problems.length) {
                // Turns the photo upright, changes its colors to sRGB and leaves out all its data
                const resaved = sharp(original)
                    .rotate()
                    .resize({ ...RESAVED_SIZE, fit: "inside", withoutEnlargement: true })
                await (format === "png" ? resaved.png() : resaved.jpeg({ quality: 92 })).toFile(
                    file
                )
            } else {
                fs.copyFileSync(original, file, fs.constants.COPYFILE_EXCL)
            }
            console.log(`${from} -> ${name}${problems.length ? " (saved again)" : ""}`)
        }
        const entries = photos.map(({ name }) => `- image: ../../images/${album}/${name}\n  alt:\n`)
        fs.writeFileSync(gallery, `${entries.join("")}\n# Total Photos: ${photos.length}\n`)
    } catch (error) {
        removeCopies()
        throw error
    }
    console.log(`Copied ${photos.length} photos. Now add the alt texts in ${toUrlPath(gallery)}.`)
}

// Files can have Windows line endings
const readPage = (file) =>
    yaml.load(fs.readFileSync(file, "utf8").split(/^---\r?$/m)[1] ?? "") ?? {}

const check = async ([albumPath]) => {
    const album = cleanPath(albumPath)
    const [type, ...names] = album.split("/")
    const file = `${path.join(CONTENT, "pages", type, ...names)}.md`
    const collection = path.join(CONTENT, "pages", type)
    if (!names.length || !fs.existsSync(file)) {
        fail(`There's no ${toUrlPath(file)}.`)
    }
    const page = readPage(file)
    const isSubAlbum = names.length > 1
    const problems = []

    for (const field of ["title", "subtitle", "date", "hero", "photos"]) {
        if (!page[field]) {
            problems.push(`The page has no ${field}`)
        }
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(page.date)) {
        problems.push("The page's date has to be in quotes, like 2026-05-31")
    }

    const others = listFiles(collection)
        .filter((name) => name.endsWith(".md") && path.join(collection, name) !== file)
        .map((name) => ({ name, ...readPage(path.join(collection, name)) }))
    if (isSubAlbum) {
        if (names.length > 2 || !others.some(({ name }) => name === `${names[0]}.md`)) {
            problems.push(`There's no parent page, ${type}/${names[0]}.md`)
        }
    } else if (typeof page.order !== "number") {
        problems.push("The page's order has to be a number")
    } else {
        others
            .filter(({ order }) => order === page.order)
            .forEach(({ name }) => problems.push(`${name} has the same order, ${page.order}`))
    }

    const resolve = (from, value) => path.resolve(path.dirname(from), value)
    const gallery = page.photos && resolve(file, page.photos)
    const hero = page.hero && resolve(file, page.hero)
    if (!gallery || !hero || ![gallery, hero].every((name) => fs.existsSync(name))) {
        fail(`Fix these first:`, [...problems, "The page's cover or gallery file doesn't exist"])
    }

    const text = fs.readFileSync(gallery, "utf8")
    const photos = (yaml.load(text) ?? []).map(({ alt, image }) => ({
        alt,
        file: resolve(gallery, image ?? ""),
    }))
    const files = photos.map((photo) => photo.file)
    const total = text.match(/^# Total Photos: (\d+)/m)?.[1]
    if (total && Number(total) !== photos.length) {
        problems.push(`The gallery has ${photos.length} photos, but its comment says ${total}`)
    }
    for (const [i, { alt, file }] of photos.entries()) {
        const name = path.basename(file)
        if (typeof alt !== "string" || !alt.trim()) {
            problems.push(`${name} has no alt text`)
        }
        if (files.indexOf(file) !== i) {
            problems.push(`${name} is in the gallery twice`)
        }
    }
    // The cover too, because it isn't always in the gallery
    const used = [...new Set([...files, hero])]
    const details = new Map()
    for (const file of used) {
        const name = path.basename(file)
        const photo = await readPhoto(file)
        details.set(file, photo)
        if (photo.extension && photo.extension !== path.extname(file)) {
            problems.push(
                `${name} is a ${photo.format} file, so it has to end in ${photo.extension}`
            )
        }
        for (const problem of photo.fatal ? [photo.fatal] : photo.problems) {
            problems.push(`${name} ${problem}`)
        }
    }

    // Only look in this album's own folder. Highlights use photos from other albums' folders.
    const folder = path.join(CONTENT, "images", type, path.basename(gallery, ".yaml"))
    for (const name of fs.existsSync(folder) ? listFiles(folder) : []) {
        if (!used.includes(path.join(folder, name))) {
            problems.push(`${name} isn't in the gallery`)
        }
    }

    const cover = details.get(hero)
    const otherCover = others.find((other) => other.hero)?.hero
    if (otherCover && !cover.fatal) {
        const { height, width } = await readPhoto(resolve(path.join(collection, "x"), otherCover))
        if (Math.abs(cover.width / cover.height - width / height) > 0.02) {
            problems.push(
                `The cover is ${cover.width}x${cover.height}, but others are ${width}x${height}`
            )
        }
    }

    const git = spawnSync("git", ["check-attr", "filter", "--stdin"], {
        cwd: ROOT,
        encoding: "utf8",
        input: used.map(toUrlPath).join("\n"),
    })
    const tracked = git.stdout?.match(/: filter: lfs$/gm)?.length ?? 0
    if (tracked !== used.length) {
        problems.push(`Git LFS only stores ${tracked} of the ${used.length} photos`)
    }

    if (problems.length) {
        fail(`Problems in ${album}:`, problems)
    }
    const firstHorizontal = files.findIndex((file) => {
        const { height, width } = details.get(file)
        return width >= height
    })
    console.log(
        `${album} has ${photos.length} photos and no problems. Share image: ` +
            (firstHorizontal < 0
                ? "none, because every photo is vertical"
                : path.basename(files[firstHorizontal]))
    )
}

const main = async () => {
    const [command, ...args] = process.argv.slice(2)
    const [run, count] = { copy: [copy, 3], check: [check, 1] }[command] ?? []
    if (!run || args.length < count) {
        fail("Use `copy <folder with the photos> <travel/name> <file name>` or `check <page>`.")
    }
    await run(args)
}

main().catch((error) => {
    console.error(error instanceof Problem ? error.message : error)
    // Not process.exit(), which could cut off a long list on Windows
    process.exitCode = 1
})
