import { defineConfig } from "@playwright/test"

const URL = "http://localhost:9000"

export default defineConfig({
    testDir: "./e2e",
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: 0,
    reporter: [["list"], ["html", { open: "never" }]],
    use: {
        baseURL: URL,
        // Fail with the name of the missing button or link, rather than waiting for the whole
        // test to time out
        actionTimeout: 10_000,
        trace: "retain-on-failure",
        viewport: { width: 1440, height: 900 },
    },
    // Chromium runs every test. The others run only the tests tagged for them.
    projects: [
        { name: "chromium", use: { browserName: "chromium" } },
        { name: "webkit", grep: /@webkit/, use: { browserName: "webkit" } },
        { name: "firefox", grep: /@firefox/, use: { browserName: "firefox" } },
    ],
    webServer: {
        command: "node scripts/serve-build.mjs",
        url: URL,
        // Show the build's output. Gatsby reports errors there, so a failed build would
        // otherwise give no reason.
        stdout: "pipe",
        // The first build resizes every photo, which can take over 10 minutes on a slow computer
        timeout: 30 * 60 * 1000,
        // A server that's already running may be serving an old build, so only reuse one when
        // asked to
        reuseExistingServer: process.env.REUSE_SERVER === "1",
    },
})
