// Serves builds of the site side by side, and logs what each open page does. Use it to compare
// fixes for a bug by hand, in any browser on this computer or a phone.
//
//   node scripts/compare-builds.mjs current=/tmp/current fix=public --path travel/japan
//
// Each build gets its own port, so the builds don't share a cache or storage. Run it with --help
// for the options.

import fs from "fs"
import http from "http"
import net from "net"
import os from "os"
import path from "path"
import { pipeline } from "stream"
import { parseArgs } from "util"

const HELP = `Usage: node scripts/compare-builds.mjs <name>=<folder>... [options]

  <name>=<folder>    a build to serve. Copy "public" somewhere else before making the next
                     build, because each build replaces it. Delete the copies when you're done.
  --path <path>      page to open, such as travel/japan (default: the home page). Leave out the
                     first slash, because Git Bash on Windows turns /travel into a folder.
  --scroll-y <px>    open the page scrolled down this far
  --watch <css>      also log which matching element is in the middle of the screen, such as
                     ".gallery-wrapper > div" for photos. The first one is 0.
  --scroll-to <n>    open the page with this --watch element in the middle
  --lan              let phones and other devices on the same network open it. Without this,
                     only this computer can.
  --port <port>      first port to try (default: 9100)
  --log <file>       file to add events to, one JSON object per line (default: a new file in the
                     temporary folder)`

const LOG_PATH = "/__log"
const MAX_LOG_BYTES = 64 * 1024
// Pages report every 2 seconds
const QUIET_MS = 10_000
const MAX_PORT = 65_535

const CONTENT_TYPES = {
    ".avif": "image/avif",
    ".css": "text/css",
    ".gif": "image/gif",
    ".html": "text/html; charset=utf-8",
    ".ico": "image/x-icon",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".js": "text/javascript",
    ".json": "application/json",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".webmanifest": "application/manifest+json",
    ".webp": "image/webp",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".xml": "application/xml",
}

// Runs inside the page, before the site's own code, so it can't use anything from outside this
// function
const recordPage = ({ logPath, watch }) => {
    const HEARTBEAT_MS = 2000
    // How long to keep logging frames after the page's width last changed
    const SETTLE_MS = 1200
    // A width that lasted this long was the end of a resize, not a step in one. Shorter steps
    // happen while a window's edge is dragged.
    const STEADY_MS = 300
    const MAX_FRAMES = 200

    const root = document.documentElement
    const params = new URLSearchParams(window.location.search)
    const newId = () => Math.random().toString(36).slice(2, 8)

    // Stays the same when a tab reloads, which shows that a page has crashed
    const getTabId = () => {
        try {
            const id = sessionStorage.getItem("compare-builds") ?? newId()
            sessionStorage.setItem("compare-builds", id)
            return id
        } catch {
            return newId() // Storage can be turned off
        }
    }
    const ids = { tab: getTabId(), visit: newId() }

    const getWatched = () => {
        try {
            return watch ? [...document.querySelectorAll(watch)] : []
        } catch {
            return [] // Not a valid selector
        }
    }

    // Returns the index of the --watch element in the middle of the screen, or -1. Photos in
    // other columns can be there too, so this picks the one whose own middle is the nearest.
    const getMiddleIndex = () => {
        const middle = window.innerHeight / 2
        let nearest = -1
        let nearestDistance = Infinity
        getWatched().forEach((element, i) => {
            const { bottom, top } = element.getBoundingClientRect()
            const distance = Math.abs((top + bottom) / 2 - middle)
            if (top <= middle && bottom >= middle && distance < nearestDistance) {
                nearest = i
                nearestDistance = distance
            }
        })
        return nearest
    }

    // Where the page is scrolled to, and its size, in px
    const getPosition = () => ({
        width: root.clientWidth,
        screenHeight: window.innerHeight,
        y: Math.round(window.scrollY),
        pageHeight: root.scrollHeight,
        ...(watch && { middle: getMiddleIndex() }),
    })

    const send = (event, details) =>
        navigator.sendBeacon(
            logPath,
            JSON.stringify({
                ...ids,
                event,
                path: window.location.pathname,
                isHidden: document.hidden,
                ...getPosition(),
                // Without the placeholders that Gatsby puts in the page itself
                imagesLoaded: [...document.images].filter(
                    ({ complete, currentSrc, naturalWidth }) =>
                        complete && naturalWidth && !currentSrc.startsWith("data:")
                ).length,
                ...details,
            })
        )

    // Logs the frames drawn after the page's width changes, such as when a phone is rotated or a
    // window is resized. Doesn't wait for the resize event, because some browsers send it late.
    let before = null
    let lastWidth = null
    let recording = null
    const finishRecording = () => {
        if (!recording) {
            return
        }
        const { frames } = recording
        send("resize", { before, frames })
        recording = null
        before = frames[frames.length - 1]
    }
    const onFrameDrawn = () => {
        const now = performance.now()
        const width = root.clientWidth
        if (width !== lastWidth) {
            // Rotating back can come before the last rotation's frames are sent
            if (recording && now - recording.changedAt > STEADY_MS) {
                finishRecording()
            }
            recording ??= { startedAt: now, frames: [] }
            recording.changedAt = now
            lastWidth = width
        }
        if (!recording) {
            // Not in every frame, because it could slow down the page
            if (Math.round(window.scrollY) !== before.y) {
                before = getPosition()
            }
            return
        }
        const { startedAt, changedAt, frames } = recording
        const position = getPosition()
        const last = frames[frames.length - 1]
        const isSame = last && Object.keys(position).every((key) => position[key] === last[key])
        if (!isSame && frames.length < MAX_FRAMES) {
            // The time is since the width started to change
            frames.push({ ms: Math.round(now - startedAt), ...position })
        }
        if (now - changedAt > SETTLE_MS) {
            finishRecording()
        }
    }
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = onFrameDrawn
    const onFrame = () => {
        port2.postMessage(null) // Arrives after the frame is drawn
        requestAnimationFrame(onFrame)
    }
    const watchWidth = () => {
        before = getPosition()
        lastWidth = before.width
        requestAnimationFrame(onFrame)
    }

    // Waits for the page to be tall enough, since galleries are laid out late
    const scrollToStart = () => {
        const y = Number(params.get("scroll-y"))
        const index = params.get("scroll-to")
        const [navigation] = performance.getEntriesByType("navigation")
        // Going back should return to where the page was
        if (navigation?.type === "back_forward" || (!y && index === null)) {
            return
        }

        const isReady = () =>
            document.readyState === "complete" &&
            (index === null
                ? root.scrollHeight >= y + window.innerHeight
                : getWatched()[index] !== undefined)
        const scroll = () => {
            if (index === null) {
                window.scrollTo(0, y)
            } else if (getWatched()[index]) {
                getWatched()[index].scrollIntoView({ block: "center" })
            } else {
                send("start not found")
                return
            }
            send("scrolled to start")
        }
        const startedAt = performance.now()
        const timer = setInterval(() => {
            if (!isReady() && performance.now() - startedAt < 10_000) {
                return
            }
            clearInterval(timer)
            setTimeout(scroll, 500) // After the site restores its own position
        }, 100)
    }

    send("load", { userAgent: navigator.userAgent })
    scrollToStart()
    // Not earlier, because phones report the wrong width until the viewport tag is read
    document.addEventListener("DOMContentLoaded", watchWidth)
    setInterval(() => send("alive"), HEARTBEAT_MS)
    window.addEventListener("error", ({ message }) => {
        if (message) {
            send("error", { message: message.slice(0, 500) })
        }
    })
    window.addEventListener("unhandledrejection", ({ reason }) =>
        send("error", { message: String(reason).slice(0, 500) })
    )
    document.addEventListener("visibilitychange", () => send(document.visibilityState))
    window.addEventListener("pagehide", () => {
        finishRecording()
        send("leave")
    })
    window.addEventListener("pageshow", ({ persisted }) => {
        if (persisted) {
            send("return")
        }
    })
}

// Names the browser and device, such as "Chrome 160 on iPhone". An iPad can say it's a Mac.
const describeBrowser = (userAgent) => {
    const browsers = [
        ["Edge", /Edg(?:e|A|iOS)?\/(\d+)/],
        ["Chrome", /CriOS\/(\d+)/],
        ["Firefox", /(?:FxiOS|Focus|Firefox)\/(\d+)/],
        ["Chrome", /Chrome\/(\d+)/],
        ["Safari", /Version\/([\d.]+).*Safari/],
    ]
    const devices = ["iPhone", "iPad", "Android", "Windows", "Mac", "Linux"]
    const [name, pattern] = browsers.find(([, p]) => p.test(userAgent)) ?? []
    const browser = name ? `${name} ${userAgent.match(pattern)[1]}` : "Unknown browser"
    const device = devices.find((d) => userAgent.includes(d))
    return device ? `${browser} on ${device}` : browser
}

const describeResize = (before, frames) => {
    const last = frames[frames.length - 1]
    // Positions at other widths can't be compared with the final one
    const settling = frames.filter(({ width }) => width === last.width)
    const furthest = Math.max(...settling.map(({ y }) => Math.abs(y - last.y)))
    const heights = new Set(settling.map(({ pageHeight }) => pageHeight))

    const parts = [`width ${before.width} -> ${last.width}`, `scroll ${before.y} -> ${last.y}`]
    if (last.middle !== undefined) {
        const [from, to] = [before, last].map(({ middle }) => (middle < 0 ? "none" : middle))
        parts.push(`middle ${from} -> ${to}`)
    }
    if (furthest) {
        parts.push(`moved up to ${furthest}px before settling`)
    }
    if (heights.size > 1) {
        parts.push(`drew ${heights.size} page heights`)
    }
    return parts.join(", ")
}

// Keeps track of each time a page was opened, prints what happens, and adds every event to the
// log file
const createLog = (file) => {
    const visits = new Map()
    // Fails now if the file can't be written, rather than at the first event
    fs.appendFileSync(file, "")

    const print = (visit, message) => {
        const time = new Date().toLocaleTimeString("en-GB")
        // Pages could send characters that change how the terminal looks
        const text = `${visit.browser}, ${visit.id}: ${message}`.replace(/\p{Cc}/gu, " ")
        console.log(`${time}  ${visit.build.padEnd(12)} ${text}`)
    }

    const setCrashed = (visit, message) => {
        if (visit.hasCrashed || visit.isDone || visit.isHidden) {
            return
        }
        visit.hasCrashed = true
        print(visit, `POSSIBLE CRASH: ${message}`)
    }

    const add = (build, details) => {
        const { event, tab, visit: id } = details
        const now = Date.now()
        const time = new Date(now).toISOString()
        fs.appendFileSync(file, JSON.stringify({ time, build, ...details }) + "\n")

        if (event === "load") {
            const previous = [...visits.values()].filter(
                (visit) => visit.tab === tab && visit.build === build
            )
            // The "leave" event can arrive just after the next page's "load"
            setTimeout(() => {
                previous.forEach((visit) =>
                    setCrashed(visit, "the page reloaded without being left")
                )
            }, 1000).unref()
            visits.set(id, {
                id,
                tab,
                build,
                browser: describeBrowser(String(details.userAgent)),
                startedAt: now,
                resizes: 0,
                errors: 0,
            })
        }

        const visit = visits.get(id)
        if (!visit) {
            return // From before the server was restarted
        }
        if (visit.hasCrashed && event !== "leave") {
            visit.hasCrashed = false
            print(visit, "responding again, so it hadn't crashed")
        }
        visit.lastSeenAt = now
        visit.isDone = event === "leave"
        visit.isHidden = details.isHidden // Browsers pause pages in the background

        // Gatsby removes the slash at the end once the page has loaded
        const pagePath = details.path.replace(/(?<=.)\/$/, "")
        if (pagePath !== visit.path) {
            visit.path = pagePath
            print(visit, `opened ${pagePath}`)
        }
        if (event === "scrolled to start") {
            print(visit, `ready, scrolled to ${details.y}px`)
        }
        if (event === "start not found") {
            print(visit, "couldn't scroll, because --watch doesn't match that many elements")
        }
        if (event === "resize" && details.frames.length) {
            visit.resizes++
            print(visit, describeResize(details.before, details.frames))
        }
        if (event === "error") {
            visit.errors++
            print(visit, `error: ${details.message}`)
        }
    }

    const checkForQuietPages = () =>
        visits.forEach((visit) => {
            if (Date.now() - visit.lastSeenAt > QUIET_MS) {
                setCrashed(visit, "the page stopped responding")
            }
        })

    const printSummary = () => {
        if (!visits.size) {
            console.log("\nNo pages were opened.")
            return
        }
        console.log("\nEvery time a page was opened:")
        console.table(
            [...visits.values()].map((visit) => ({
                build: visit.build,
                browser: visit.browser,
                id: visit.id,
                seconds: Math.round((visit.lastSeenAt - visit.startedAt) / 1000),
                resizes: visit.resizes,
                errors: visit.errors,
                "possible crash": visit.hasCrashed ? "YES" : "no",
            }))
        )
        console.log(`Full log: ${file}`)
    }

    return { add, checkForQuietPages, printSummary }
}

// Returns the file for a URL, or null if the build doesn't have it. `folder` has to be a real
// path, without links.
const findFile = (folder, url) => {
    // Follows links first, so that one to a file outside the build isn't served
    const getRealPath = (file) => {
        const realPath = fs.realpathSync(file)
        if (realPath !== folder && !realPath.startsWith(folder + path.sep)) {
            throw new Error("Outside the build")
        }
        return realPath
    }
    try {
        const { pathname } = new URL(url, "http://localhost")
        let file = getRealPath(path.join(folder, decodeURIComponent(pathname)))
        if (fs.statSync(file).isDirectory()) {
            file = getRealPath(path.join(file, "index.html"))
        }
        return fs.statSync(file).isFile() ? file : null
    } catch {
        return null // Also when the file doesn't exist, or the URL isn't valid
    }
}

const receiveEvent = (request, response, onEvent) => {
    let body = ""
    request.setEncoding("utf8")
    request.on("data", (chunk) => {
        body += chunk
        if (body.length > MAX_LOG_BYTES) {
            request.destroy()
        }
    })
    request.on("end", () => {
        response.writeHead(204).end()
        // With --lan, anything on the network could send something else here
        try {
            const details = JSON.parse(body)
            const names = ["event", "path", "tab", "visit"]
            if (!names.every((name) => typeof details[name] === "string")) {
                throw new Error("Not from the script in the page")
            }
            onEvent(details)
        } catch {
            console.log("Skipped an event that couldn't be read")
        }
    })
}

const createServer = ({ name, folder }, script, log) =>
    http.createServer((request, response) => {
        if (request.method === "POST" && request.url === LOG_PATH) {
            receiveEvent(request, response, (event) => log.add(name, event))
            return
        }

        const found = findFile(folder, request.url)
        const file = found ?? findFile(folder, "/404.html")
        if (!file) {
            response.writeHead(404).end("Not found")
            return
        }

        const extension = path.extname(file)
        const isPage = extension === ".html"
        response.writeHead(found ? 200 : 404, {
            "content-type": CONTENT_TYPES[extension] ?? "application/octet-stream",
            // Pages and data keep their names between builds. The rest is cached for as long as
            // on GitHub Pages.
            "cache-control": isPage || extension === ".json" ? "no-cache" : "max-age=600",
        })
        if (isPage) {
            const html = fs.readFileSync(file, "utf8")
            response.end(html.replace(/<head[^>]*>/, (head) => head + script))
            return
        }
        // Closes the file when the browser cancels, and carries on if the file disappears
        pipeline(fs.createReadStream(file), response, () => {})
    })

// Trying to listen isn't enough. macOS lets two servers share a port if only one of them uses
// --lan, and then a link could open the wrong build.
const isPortUsed = (port) =>
    new Promise((resolve) => {
        const socket = net.connect(port, "127.0.0.1")
        const finish = (isUsed) => {
            socket.destroy()
            resolve(isUsed)
        }
        socket.once("connect", () => finish(true))
        socket.once("error", () => finish(false))
    })

// Uses the first free port, starting from the given one
const listen = async (server, firstPort, host) => {
    for (let port = firstPort; port <= MAX_PORT; port++) {
        if (await isPortUsed(port)) {
            continue
        }
        const error = await new Promise((resolve) => {
            server.once("error", resolve)
            server.listen(port, host, () => {
                server.off("error", resolve)
                resolve(null)
            })
        })
        if (!error) {
            return port
        }
        // Windows keeps some ports for itself, and answers with EACCES
        if (!["EACCES", "EADDRINUSE"].includes(error.code)) {
            throw error
        }
    }
    throw new Error(`There's no free port from ${firstPort} up`)
}

const getNetworkAddresses = () =>
    Object.values(os.networkInterfaces())
        .flat()
        .filter(({ family, internal }) => family === "IPv4" && !internal)
        .map(({ address }) => address)

// Not in the project, so that logs don't pile up there
const getDefaultLog = () => {
    const time = new Date().toISOString().replace(/[:.]/g, "-")
    return path.join(os.tmpdir(), `compare-builds-${time}.log`)
}

const readOptions = () => {
    const { values, positionals } = parseArgs({
        allowPositionals: true,
        options: {
            help: { type: "boolean" },
            lan: { type: "boolean" },
            log: { type: "string" },
            path: { type: "string" },
            port: { type: "string" },
            "scroll-to": { type: "string" },
            "scroll-y": { type: "string" },
            watch: { type: "string" },
        },
    })
    if (values.help) {
        return null
    }
    if (!positionals.length) {
        throw new Error("Add at least one build to serve")
    }

    for (const name of ["port", "scroll-to", "scroll-y"]) {
        if (values[name] !== undefined && !/^\d+$/.test(values[name])) {
            throw new Error(`--${name} has to be a whole number`)
        }
    }
    const port = Number(values.port ?? 9100)
    if (port < 1 || port > MAX_PORT) {
        throw new Error(`--port has to be from 1 to ${MAX_PORT}`)
    }
    if (values["scroll-to"] && !values.watch) {
        throw new Error("--scroll-to needs --watch")
    }

    // With a slash at the end, like GitHub Pages. In cmd, people may type backslashes.
    const pagePath = `/${values.path ?? ""}/`.replace(/[\\/]+/g, "/")
    const builds = positionals.map((build) => {
        const [, name, folder] = build.match(/^([^=]+)=(.+)$/) ?? []
        if (!name) {
            throw new Error(`"${build}" should be <name>=<folder>`)
        }
        if (!fs.existsSync(path.join(folder, "index.html"))) {
            throw new Error(`There's no build in ${folder}`)
        }
        const realFolder = fs.realpathSync(folder)
        if (!findFile(realFolder, pagePath)) {
            throw new Error(`The build in ${folder} has no page at ${pagePath}`)
        }
        return { name, folder: realFolder }
    })
    return { ...values, builds, log: path.resolve(values.log ?? getDefaultLog()), pagePath, port }
}

const main = async () => {
    const options = readOptions()
    if (!options) {
        console.log(HELP)
        return
    }

    const query = new URLSearchParams()
    for (const name of ["scroll-y", "scroll-to"]) {
        if (options[name]) {
            query.set(name, options[name])
        }
    }
    const page = options.pagePath + (query.toString() && `?${query}`)

    const settings = JSON.stringify({ logPath: LOG_PATH, watch: options.watch })
    const script = `<script>(${recordPage})(${settings.replace(/</g, "\\u003c")})</script>`

    const log = createLog(options.log)
    const host = options.lan ? "0.0.0.0" : "127.0.0.1"
    // Not localhost, because browsers try its IPv6 address first, where another server could be
    const addresses = ["127.0.0.1", ...(options.lan ? getNetworkAddresses() : [])]
    const servers = []
    let port = options.port
    for (const build of options.builds) {
        const server = createServer(build, script, log)
        port = await listen(server, port, host)
        servers.push(server)
        console.log(`${build.name} (${build.folder})`)
        addresses.forEach((address) => console.log(`  http://${address}:${port}${page}`))
        port++
    }
    console.log(`\nLog: ${options.log}`)
    console.log("Press Ctrl+C to stop and see a summary.\n")

    const timer = setInterval(log.checkForQuietPages, 2000)
    // Ends by itself once everything is closed. On Windows, process.exit() could cut off the
    // summary.
    const stop = () => {
        clearInterval(timer)
        servers.forEach((server) => {
            server.close()
            server.closeAllConnections()
        })
        log.printSummary()
    }
    process.once("SIGINT", stop)
    process.once("SIGTERM", stop)
}

main().catch((error) => {
    console.error(`${error.message}\nRun it with --help to see the options.`)
    process.exit(1)
})
