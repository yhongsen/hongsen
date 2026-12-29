// Builds the site and serves it at localhost:9000, for the browser tests.
//
// With --no-build, it serves the build that's already in `public`. With --no-serve, it only
// builds. CI does these in separate steps.
//
// This is a Node script so that it also works in cmd on Windows, which has no `rm -rf`.

import { spawn } from "child_process"
import fs from "fs"
import { createRequire } from "module"
import net from "net"
import os from "os"
import path from "path"
import { fileURLToPath } from "url"

const PORT = "9000"
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")

const require = createRequire(import.meta.url)
const gatsby = require.resolve("gatsby/cli.js")

// Gatsby works on the folder it's started from
process.chdir(ROOT)

// Gatsby sends usage statistics from separate processes, which keep running after the tests
process.env.GATSBY_TELEMETRY_DISABLED = "1"

// Returns an error code if the port can't be used at this address, e.g. EADDRINUSE
const getPortError = (host) =>
    new Promise((resolve) => {
        const server = net.createServer()
        server.once("error", ({ code }) => resolve(code))
        server.listen({ host, port: PORT }, () => server.close(() => resolve(null)))
    })

// When the port is taken, `gatsby serve` asks whether to use another one, and waits forever if
// nobody answers. So stop before that, and before spending time on a build.
const checkPort = async () => {
    // Another program can be listening on just one of the computer's addresses, IPv4 or IPv6, or
    // on all of them. Addresses with a scope only work on one network, and can't be used here.
    const addresses = Object.values(os.networkInterfaces())
        .flat()
        .filter(({ scopeid }) => !scopeid)
        .map(({ address }) => address)
    for (const host of ["::", "0.0.0.0", ...addresses]) {
        const error = await getPortError(host)
        // These mean that the computer doesn't have this address, e.g. because IPv6 is off
        if (error && !["EADDRNOTAVAIL", "EAFNOSUPPORT"].includes(error)) {
            console.error(
                `Port ${PORT} can't be used (${error}). If the site is already being served ` +
                    "there, e.g. by `yarn serve`, stop that first."
            )
            process.exit(1)
        }
    }
}

const build = async () => {
    // Existing caches can break the build. On macOS, it sometimes crashes when Parcel, which
    // Gatsby uses to compile its config files, starts with one. And webpack's makes it fail
    // after a style change, with "unexpected caching problem". Clearing only these two keeps
    // the processed photos.
    for (const cache of [".parcel-cache", "webpack"]) {
        // On Windows, files can't be deleted while another program has them open, such as a
        // virus scanner. That's usually over quickly, so try again for a few seconds.
        fs.rmSync(path.join(".cache", cache), { force: true, maxRetries: 10, recursive: true })
    }

    const child = spawn(process.execPath, [gatsby, "build"], { stdio: "inherit" })

    // On macOS and Linux, the build would carry on after this script is stopped, so stop it too.
    // On Windows, only Ctrl+C and closing the window can be noticed here. Anything else ends
    // this script at once, and Node makes Windows end the build with it.
    const signals = ["SIGHUP", "SIGINT", "SIGTERM"]
    let isStopping = false
    const stop = () => {
        isStopping = true
        // Always SIGTERM, because Windows can't send every signal
        child.kill()
    }
    signals.forEach((signal) => process.on(signal, stop))
    const code = await new Promise((resolve, reject) => {
        child.once("error", reject)
        child.once("exit", resolve)
    })
    signals.forEach((signal) => process.off(signal, stop))

    // Don't serve after a failed build. `public` may still hold an older one, which would be
    // tested.
    if (isStopping || code !== 0) {
        process.exit(code || 1)
    }
}

const serve = () => {
    // Runs `gatsby serve` in this process instead of starting another one, so nothing is left
    // running when this one is stopped
    process.argv = [process.execPath, gatsby, "serve", "--port", PORT]
    require(gatsby)
}

const main = async () => {
    const shouldBuild = !process.argv.includes("--no-build")
    const shouldServe = !process.argv.includes("--no-serve")

    if (shouldServe) {
        await checkPort()
    }
    if (shouldBuild) {
        await build()
    }
    if (shouldServe) {
        serve()
    }
}

main()
