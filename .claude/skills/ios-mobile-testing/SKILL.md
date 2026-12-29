---
name: ios-mobile-testing
description: Test this site on a real iPhone or in the iOS Simulator - serve it on the local network, give the user the link and short steps to try, and find the cause of crashes or odd behavior with Safari's Web Inspector. Use when the user wants to open the site on their phone, or reports a problem that only shows up on a phone.
---

# Testing on an iPhone

| From macOS and Windows                       | Only from a Mac                              |
| -------------------------------------------- | -------------------------------------------- |
| Opening the site on a phone, and every check | Safari's Web Inspector, the phone's live log |
| Crash logs on the phone itself               | The iOS Simulator, which also needs Xcode    |
| The log from the `debugging-workflow` skill  |                                              |

## 1. Serve the site on the network

Pick one. Don't run both from the same folder, because they both write to `.cache` and `public`.

| To check                                                            | Run                                        | Port |
| ------------------------------------------------------------------- | ------------------------------------------ | ---- |
| A change while editing it                                           | `yarn develop -H 0.0.0.0`                  | 8000 |
| Loading, scrolling, crashes, or anything before calling it finished | `yarn build`, then `yarn serve -H 0.0.0.0` | 9000 |

- Start it in the user's Terminal panel, so that they can see and stop it.
- Check first whether the port is in use: `lsof -nP -iTCP:8000 -sTCP:LISTEN` on macOS,
  `netstat -ano | findstr :8000` on Windows. A server started without `-H`, such as the one in
  `.claude/launch.json`, can't be reached from a phone. Ask before stopping one you didn't start.
- The dev server prepares each page and photo when it's first opened, so photos can take seconds to
  appear. It also runs slower development code. Don't report either as a bug in the site.
- `yarn serve` only has the last build. Build again after every change.
- Anyone on the same network can open the site while it runs, so only do this on a trusted one. The dev
  server also gives them its data (`/___graphql`) and can open files in the editor on this computer, so
  prefer the build for anything longer than a quick look.

## 2. Give the user the link

The server prints it after "On Your Network". If it doesn't open, check that address:

- macOS: `ipconfig getifaddr en0`, or `en1` if that prints nothing.
- Windows: `ipconfig`, then "IPv4 Address" under the Wi-Fi or Ethernet adapter. Ignore the ones for
  virtual machines and VPNs.

If the link still doesn't open on the phone:

- Both have to be on the same network. Guest Wi-Fi often keeps devices apart, and a VPN can too.
- Windows' firewall may ask about Node.js the first time. Allow it on private networks. If that was
  cancelled, Windows blocks it without asking again, until the user removes the blocking rules for
  Node.js in the firewall settings. macOS may ask too, if its firewall is on.

Link straight to the page to test. For a long gallery, use the one in `content/galleries/travel/` with
the most photos.

## 3. What to try

Only list the steps that matter for the change. Ask what they see, and for the iOS version and browser.

**Phone menu**

- Open and close it. The page shouldn't scroll behind it, and should scroll again afterwards.
- Follow a link, open the menu again and go back, with the button and by swiping from the edge. The
  menu should close, and the page should scroll.
- Tap Travel and Design. Their lists of albums open on hover, which a phone doesn't have, so check
  whether one tap opens the page or only the list.

**Lightbox**, from a photo in the middle of a long gallery

- Swipe both ways, slowly and fast. The page behind shouldn't move.
- Tap Close right after a fast swipe. It should close on the first tap.
- After closing, the gallery should be in the same place, and scroll.

**Long galleries**

- Scroll fast to the end and back, then open a photo. Watch for blank photos, stutter and reloads.
- Rotate the phone halfway down, then back, also with the menu or the lightbox open. On most iPhones,
  the gallery changes from 1 column to 2 and the desktop menu appears. The gallery doesn't keep its
  place, so other photos can be on screen until the phone is turned back.

Try Safari first, then Chrome. Both normally use Apple's WebKit on an iPhone, but their toolbars and
gestures differ.

## 4. Why Playwright isn't enough

Its WebKit isn't Safari on iOS, even with an iPhone's screen size. It has no toolbars that shrink while
scrolling, no notch or home bar, no real fingers or momentum, and not a phone's memory limit. A pass
there doesn't rule out a problem on the phone.

The Simulator does have Safari's toolbars and the notch, but uses the Mac's memory and a mouse. Use a
real phone for crashes, speed and gestures. If `xcrun simctl list devices available` lists an iPhone:

```bash
xcrun simctl boot "<name>" && open -a Simulator
xcrun simctl openurl booted http://localhost:8000/
xcrun simctl shutdown "<name>"    # when done, if you booted it
```

It shares the Mac's network, so it doesn't need `-H`. If the command isn't found, Xcode isn't installed.
Say so, and don't install it without asking.

## 5. Look inside the page (Mac only)

Set up once:

- iPhone: Settings > Apps > Safari > Advanced > Web Inspector. Before iOS 18, Safari is directly in
  Settings.
- Mac: Safari > Settings > Advanced > "Show features for web developers".
- Connect the phone with a cable, unlock it and tap Trust.

Then open the page in Safari on the phone, and choose it on the Mac in Safari > Develop > the phone's
name.

- **Console:** errors. The dev server also shows React warnings that a build doesn't, so check a build.
- **Network:** which size of each photo was downloaded.
- **Timelines:** what runs during a stutter. Low numbers under Memory don't rule out a memory crash,
  because decoded photos and layers mostly aren't counted.
- **Layers:** how much memory each layer takes. A layer for every photo would be a warning sign.

Styles changed in the inspector are lost on every reload, including after a crash.

On Windows, use the log from `debugging-workflow` instead. It also works on a Mac, and is the better
choice for comparing fixes.

## 6. If the page crashes

The page reloads by itself, or shows "A problem repeatedly occurred". The inspector disconnects too.

- On the phone: Settings > Privacy & Security > Analytics & Improvements > Analytics Data. Look for a
  file that starts with `JetsamEvent` from that time. Not every crash leaves one.
- On a Mac: open Console, select the phone, start streaming, search for `memorystatus`, and repeat the
  crash. `highwater` or `per-process-limit` next to `WebContent` means that iOS closed the page for
  using too much memory.

These logs include other apps. Only use the lines about the browser, and keep the logs out of the repo
and pull requests.

## 7. When done

Stop the servers you started, or tell the user to press Ctrl+C in that Terminal tab.
