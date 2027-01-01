# Working on this site

A Gatsby 5 photo portfolio, live at [hongsenyang.com](https://hongsenyang.com). It's worked on from both macOS and Windows. Browser tests in `e2e/` check the built site.

## Reference repo

[ylingene/lingene](https://github.com/ylingene/lingene/) is a very similar website. When the owner mentions "lingene" or "the reference repo", they mean this one.

- Read its current `master` with `gh` or a temporary clone outside this repo. Don't rely on memory of it.
- When asked to review its recent pull requests, start with `gh pr list --repo ylingene/lingene --state merged`. Read the descriptions and diffs, then list which changes would be useful here and which don't apply, before changing anything.
- Check how this site differs before bringing a change over, and adapt it instead of copying it as is.
- Treat it as read-only. Never push or open pull requests there unless asked to.

## Commands

- `yarn develop`: serves the site at `localhost:8000` and reloads on changes.
- `yarn build`: builds the site into `public`. The first build takes much longer, because it resizes every photo. If it fails with "unexpected caching problem" after a style change, delete `.cache/webpack` and try again. `yarn test` already does.
- `yarn serve`: serves the last build at `localhost:9000`.
- `yarn test`: builds the site and runs every browser test. Run `yarn playwright install chromium webkit firefox` once first, and again after upgrading Playwright. It needs port 9000, so stop `yarn serve` first.
- `yarn test lightbox.spec.js`: runs one spec. It still builds first.
- `yarn screenshots:update`: replaces the saved screenshots with CI's new ones. See "Screenshots" before running it.
- `yarn lint`: checks the code with ESLint. Warnings fail too.
- `yarn format:check`: checks formatting with Prettier. `yarn format` fixes it. Files that Claude Code edits are formatted right away, by `.claude/hooks/format-edited-file.mjs`.

Use Yarn 1, and the Node version in `.nvmrc`. If `node` isn't found, it was probably installed with nvm, which only loads in interactive shells. Run `. scripts/load-node.sh` from the repo's folder first, in the same command. `.claude/launch.json` does the same, and starts through `git` because `sh` usually isn't on the `PATH` on Windows.

## Testing rules

- Run `yarn test` before calling a change done.
- Never skip, loosen or delete a test to get a pass. If a test looks wrong, say so and ask.
- Before writing a new test, consider strengthening an existing one. Add a separate test when it checks a different behavior.
- If a behavior exists on both desktop and mobile, test both.
- Test what the code has to cope with, not a copy of how one browser or app version behaves. If a test is based on something seen in a real browser, note its version and the date in a comment.
- When adding or changing a test, break the behavior it covers and check that the test fails. Then undo the break. If a fix has several parts, do this for each part, and say if no test covers one.
- Tests have to pass on macOS, Windows and Linux. Read expected values from the site's content with `e2e/helpers.js`, so that they keep up when albums change.
- Chromium runs every test. To run a test there too, add `@webkit` or `@firefox` to its `tag` option, not to its title.
- The test that the page doesn't shift when the lightbox opens is skipped on a Mac that hides its scrollbars. To run it, connect a mouse or set scrollbars to always show in System Settings.
- Keep the Mac's display on while the WebKit tests run, for example with `caffeinate -d yarn test`. With the display off, clicks land in the wrong place and many tests fail (WebKit 27.2, December 2026).
- Don't switch between Spaces or full-screen apps on the Mac while the WebKit tests run. Until the switch is over, the mouse lands in the wrong place. Clicks miss, often with "`<html>` intercepts pointer events" in the trace, and menus close (WebKit 27.2, December 2026).
- To skip the build, start `node scripts/serve-build.mjs` and set `REUSE_SERVER=1` for `yarn test`. This tests whatever that server is serving, so changes made since its build aren't tested.

## Code comments

Write a comment only for what the code and names can't show, such as a workaround. If simpler code or a better name would remove the need for it, do that instead.

- Write for someone who hasn't seen the pull request or the discussion behind it.
- Name the thing. Avoid "it", "one", "here" or "this" unless the same sentence says what it means.
- Say what would go wrong without the code, not only that it's needed.
- Explain a tool's own terms, or leave them out.
- Put a comment about a field on that field, as `/** */`.
- Before committing, read each new comment without the code around it. If it doesn't make sense, rewrite or delete it.

## Screenshots

The images in `e2e/screenshots/` are the expected look of the site, with photos hidden. `e2e/screenshots.spec.js` compares every pixel, so it only runs in CI, in one fixed Linux container. `yarn test` skips it on every computer.

To update them after an intended change to the design or content:

1. Push the change to its pull request and let the `test` job fail.
2. Look at the differences in the run's `screenshot-report`.
3. Run `yarn screenshots:update`. It downloads the complete new set from that run, but doesn't commit it.
4. Look at every changed image, commit them, and say in the PR which ones changed and why.

Rules:

- Agents have to ask the owner before running `yarn screenshots:update`, and show them the differences. Never run it just to make a failing check pass.
- Don't save screenshots from your own computer. Text looks different there.
- The images stay out of Git LFS, unlike every other `.png`. See `.gitattributes`.
- Content changes them too. A new travel album changes `menu-desktop`, `travel-desktop` and `travel-phone`, and a new design album changes `design-desktop` and `menu-phone`. New photos only do near the top of a gallery that's in them.
- After upgrading Playwright, `test` stops until `PLAYWRIGHT_IMAGE` in `test.yml` matches. Its error has the new value. The new browser may change the screenshots too.

## Content

- `content/pages/`: a Markdown file for each page.
- `content/galleries/`: a YAML file for each page, listing its photos in order. Each has an `image` and an `alt`.
- `content/images/`: the photos. Use `.jpg` or `.png`, because `.gitattributes` doesn't send `.jpeg` to Git LFS.

A page's path under `content/pages/` decides what it is (`src/utils/albums.js` and `gatsby-node.js`):

| File                         | Slug                       | Type     | Sub-album       |
| ---------------------------- | -------------------------- | -------- | --------------- |
| `travel/japan.md`            | `/travel/japan`            | `travel` | No              |
| `travel/japan/japan-2025.md` | `/travel/japan/japan-2025` | `travel` | Yes, of `japan` |
| `design/w2.md`               | `/design/w2`               | `design` | No              |
| `home.md`                    | `/`                        | `home`   | No              |

- A sub-album goes in a folder named after its parent. The parent page has to exist, or the build fails.
- Sub-albums are in the desktop menu and in Related Albums, but not on the `/travel` page.

Frontmatter fields:

- `title`, `subtitle`: the page heading. The home page leaves them empty, which hides its header.
- `subAlbumTitle`: optional. A different name to use in the menu and in Related Albums.
- `date`: orders sub-albums, oldest first, and the `/design` page, newest first.
- `order`: orders the `/travel` page and the menus. Sub-albums don't need it.
- `hero`: the cover photo on `/travel` and `/design`.
- `shareImage`: optional. The photo that link previews show. Without it, they show the gallery's first horizontal photo.
- `photos`: the page's gallery file.

Paths in Markdown and YAML files are relative to that file. Upper and lower case have to match the file's name exactly, because CI runs on Linux.

Each page has one address, without a slash at the end, e.g. `/travel/japan`. GitHub Pages would redirect it to `/travel/japan/` if the build only had a folder for the page, so `onPostBuild` in `gatsby-node.js` also makes `travel/japan.html`. The canonical link and `og:url` in `src/components/SEO.js` name the same address.

The sitemap lists every page and its gallery's photos, because galleries add their photos with JavaScript and search engines may miss them. It's set up in `gatsby-config.js`, and `static/robots.txt` links to it. On the live site, Cloudflare adds its own rules to `robots.txt`.

Link previews are usually horizontal, so choose a horizontal `shareImage`. Covers are vertical, which is why `hero` isn't used for previews. `/travel` and `/design` use the share image of the first album on the page. `getShareImage` in `gatsby-node.js` picks the photo, and its alt text comes from the page's gallery.

Never query a photo's `original` or `publicURL`. Gatsby publishes the original file of every photo that it's queried for, even in `gatsby-node.js`. All of them together would add over 800 MB to the site, and GitHub Pages' limit is 1 GB. Share images use `ShareImageFragment`, which resizes them.

## Galleries

- `src/components/Gallery.js` places photos in a masonry layout, using the calculations in `src/utils/masonry.js`. Travel pages and the home page have up to 3 columns, and design pages have 1.
- The number of columns depends on the gallery's own width, not the window's, because the page has padding that also changes with the window. So galleries change columns at window widths of about 720 and 1120, which is what the image `sizes` in `src/utils/fragments.js` use, or a little more where scrollbars take up space. In media queries, the same 640 and 960 variables are plain window widths.
- Photos are resized to the widths in `src/utils/fragments.js`, and only as WebP files. A second format would double the size of the site. The lightbox uses the same files as the gallery. After changing the widths or the page's padding, check the `sizes` too.
- Photos open in PhotoSwipe, which `src/utils/lightbox.js` sets up. That file adds what PhotoSwipe doesn't have, such as fading between photos. It replaces some of PhotoSwipe's functions and relies on how 5.4.4 works, so read it again when upgrading PhotoSwipe.
- Photos in the lightbox are changed by the buttons and keys with a fade, but swipes slide them.

## macOS and Windows

- Scripts in `package.json` run in `cmd` on Windows. Don't use `rm -rf`, `VAR=value command` or other `sh` syntax there. Put anything longer in a Node script.
- In Node, build file paths with `path.join`, and don't assume that they contain `/`.
- Files use LF line endings on both systems. `.gitattributes` and Prettier take care of it.

## Git hooks

`yarn install` sets these up with `scripts/install-git-hooks.sh`:

- Before a commit, `.githooks/pre-commit` lints and formats the staged files. It needs Node 22.22.1 or later. In a terminal with an older one, it only prints a warning and lets the commit through unchecked, so run `nvm use` first.
- Before a push, `.githooks/pre-push` checks that CI has its photo cache, and starts `keep-photos.yml` to fill it if not. It never blocks a push, but waits up to about 3 minutes while the cache fills. Let it finish.

Rules:

- Never push with `--no-verify`. It also skips uploading new photos.
- Don't switch to Husky or `core.hooksPath`. Both make Git ignore `.git/hooks`, where the Git LFS hook that uploads photos is.
- The photo check needs Git 2.54 or later. If `git --version` is older on a Mac, that may be Apple's Git. Homebrew's has to come first on the `PATH`: `export PATH="/opt/homebrew/bin:$PATH"` on Apple silicon.
- If a commit warns that the photo check isn't set up, run `yarn install`.

## Photos in CI

Photos are stored in Git LFS, which allows 10 GiB of downloads a month. All of them together are about 850 MB, so CI can only download them about 12 times.

- `keep-photos.yml` downloads them once and keeps them in the GitHub Actions cache. GitHub deletes a cache that goes unused for 7 days, so it refreshes the cache twice a week, and fills it again if it's gone.
- `test.yml` runs `lint`, which needs no photos, and `test`, which builds the site and runs the browser tests. Keep `lfs: false` when checking out the code in both.
- `test` stops on pull requests if there's no photo cache. Run "Keep photos" on `master`, then re-run it.
- When a browser test fails, the run has a `playwright-report` to download, with traces of the failed tests. When a screenshot fails, it has a `screenshot-report` and `new-screenshots`.
- Pull requests can't save photos, so each push downloads the ones that the pull request adds or changes. Push large batches of photos as few times as possible.
- If `gatsby-node.js` starts loading another file, add it to `SETUP` in `test.yml`. Locally, run `yarn clean` after changing such a file, because Gatsby keeps the old page data.

## Installing or upgrading packages

Only Yarn may change `yarn.lock`. Never edit it with an editor, shell command or script, or edit a copy and put it back.

- Direct packages: use `yarn add`, `yarn upgrade` or `yarn remove`. After editing `package.json`, run `yarn install`.
- Indirect packages: run `yarn upgrade` with no package names. It can also move direct packages within their ranges, so list those in the PR. To force one version, ask before adding `resolutions` to `package.json`.
- Rebase conflicts in `yarn.lock`: resolve `package.json` first, then run `yarn install`.
- To see which version is installed, use `yarn why <package>`.

Before upgrading a package, read the `//` notes in `package.json`. They say which ones are held back, and why.

## Deploying

Merging to `master` publishes the site. Once `lint` and `test` pass, the `deploy` job in `test.yml` publishes the build that was tested, about 15 to 20 minutes after the merge.

- Agents must never merge a pull request into `master` unless the owner explicitly approves merging that pull request. Passing checks, an approving review or approval of an earlier pull request don't count. The same goes for turning on auto-merge or pushing straight to `master`.
- Try changes on a phone before merging.
- If `master` moves on before a deploy starts, that deploy is skipped, and the newer commit's run publishes both changes. If that run fails, nothing is published until it's fixed or reverted.
- To undo a deploy, revert the commit in a pull request and merge that.
- If a deploy fails, the live site stays as it was. Read the `deploy` job's log, then use "Re-run failed jobs". That works for 7 days.
- The site is about 0.64 GB, and GitHub's limit is 1 GB. The job warns when it's over that, but 1.9 GB still deployed in October 2026. Each photo adds about 0.6 MB.
- The domain is set in the repository's Pages settings. Keep `static/CNAME` anyway, because the fallback needs it.
- `yarn deploy` is only a fallback, for when deploying from CI doesn't work. It updates the `gh-pages` branch from whatever is in the folder, including uncommitted changes. To put that branch live, set the Pages source back to it afterwards. Never run it unless asked to.
