---
name: debugging-workflow
description: Find the cause of a bug or a flaky browser test on this site and choose a fix, on desktop or mobile. Measure the current site first, compare fixes side by side with logging (scripts/compare-builds.mjs), confirm the cause from evidence, then simplify the fix. Use when the user reports a crash, layout shift, flicker, stutter, slowness or lost scroll position, when a bug or a test failure only shows up in some browsers, devices or runs, or when they want to compare several fixes. Not needed for a simple bug with an obvious cause.
---

# Debugging a problem on this site

Scale this to the bug. Most need steps 1, 4 and 6. Use the test links in step 3 when a bug has to be
judged by eye, or only shows up in a real browser or on a phone.

For anything on an iPhone, also read the `ios-mobile-testing` skill.

## 1. Reproduce it on the current site

- Ask for the page, browser, device and exact steps if the user didn't give them.
- Measure the current site before trying a fix, with the steps you'll use for the fixes. Otherwise you
  can't tell a new problem from one that was already there.
- Use a production build. `yarn develop` prepares each page on its first visit, so photos can take
  seconds to appear there.
- Check every browser the bug could affect. Chromium, WebKit and Firefox come with Playwright.
- If automated browsers don't show the bug, find out what the real one does differently, such as the
  order of its events. Then imitate that.

If a test fails, look at its trace before blaming the site or the test. CI's traces are in the run's
`playwright-report`.

```bash
yarn playwright trace open test-results/<test>/trace.zip
yarn playwright trace errors    # also: actions, requests, console, screenshot <action>
yarn playwright trace close     # deletes the .playwright-cli folder that "open" made in the repo
```

One run proves little if a bug comes and goes. Repeat the test before and after the fix, and don't
hide the problem with a wait:

```bash
yarn test lightbox.spec.js -g "swiping" --repeat-each=20
```

These have looked like bugs in the site or a test before:

- `page.route` turns off the browser's cache, so a request that a test delays can be delayed twice.
- After a fast swipe, Chromium takes the next tap as stopping the scroll, and doesn't click. This
  showed up on Windows.
- After following a link, the title, the tags in `<head>` and the page's `lang` are gone for a few
  milliseconds. Gatsby removes the old ones before it adds the new ones.
- On a slow computer, a photo in the lightbox waits for the gallery's photos to download first.

## 2. Prototype the fixes

- Start from a clean working tree. Build and copy the current site first (step 3).
- Change one thing per prototype, so a difference has one explanation.
- Don't commit prototypes. From the repo's folder, save each one to the scratchpad and
  undo it before starting the next:
    ```bash
    git add -A && git diff --cached --binary > <scratchpad>/fix-a.diff && git apply -R --index <scratchpad>/fix-a.diff
    ```
    `git apply <scratchpad>/fix-a.diff` brings it back.
- Drop a prototype that doesn't help, rather than adding to it.

## 3. Compare them side by side

`scripts/compare-builds.mjs` serves each build on its own port and logs what every open page does.

1. Make each build and copy it, because the next one replaces `public`. This also clears the caches
   that can hide a style change:
    ```bash
    node scripts/serve-build.mjs --no-serve && cp -cR public <scratchpad>/current
    ```
    `-c` saves space on a Mac. Leave it out on Windows, where each copy takes over 1 GB. Use a new
    name every time, such as `fix-a2`. If the folder exists, the new build ends up inside the old one,
    and the old one is still served.
2. Serve them in the user's Terminal panel, always including the current site:
    ```bash
    node scripts/compare-builds.mjs current=<scratchpad>/current fix-a=<scratchpad>/fix-a --path travel/japan/japan-2025 --watch ".gallery-wrapper > div" --scroll-to 30
    ```
    - `--scroll-to 30` opens the page at photo 30 (the first is 0), so every run starts in the same
      place. `--scroll-y` does the same for a position in pixels.
    - Add `--lan` for phones. It also lets anyone else on the network open the site.
3. Give the user the printed links, with short numbered steps for each browser. Ask what they see. Don't
   make them record anything the log already has.
4. Read the output and the log file it names. Check that every step you asked for is there before
   saying it was tested. Times in the log file are UTC.
    - A resize line shows the width, scroll position and middle photo before and after. "Drew 2 page
      heights" is normal, because the gallery rearranges just after a resize.
    - `POSSIBLE CRASH` means the page reloaded without being left, or stopped responding for 10
      seconds. It doesn't say why. Closing a page from a Playwright script also causes it.
5. Stop the server with Ctrl+C, which prints a summary of every page that was opened.

If the script doesn't log what this bug needs, add it to the script in a way that other bugs can use.

## 4. Confirm the cause

- Look for evidence before settling on a cause: a trace, browser or system logs, or a measurement that
  changes when only the suspected cause does.
- Tell the user what's confirmed and what's still a guess.
- A fix that works doesn't prove the cause. Neither does one browser.
- Only use the lines about the bug from system logs, which can include other apps. Keep those logs out
  of the repo and pull requests.
- If you find a second, separate bug, say so and don't mix its fix into this one.

## 5. Choose a fix and simplify it

- The user judges how the fixes feel first, then which code is cleaner, less hacky and easier to
  maintain. Compare the code for them, and recommend one.
- Remove each part of the chosen fix in turn, and test without it. Delete the parts that make no
  difference. For the rest, say in a comment why they're needed.
- Check that the page doesn't load more slowly than before.

## 6. Test it

- Follow "Testing rules" in `CLAUDE.md`. If a test still passes without the fix, something else may be
  hiding the bug, such as a second fix. Find out what before relying on the test.
- Repeat the user's own test on the final code, in every affected browser, before merging.

## 7. Clean up

- Stop the servers you started.
- Once the results are written up and the user is done testing, delete the copied builds and the logs.
  Delete only the ones made for this comparison, after checking that no server or other session still
  uses them.
