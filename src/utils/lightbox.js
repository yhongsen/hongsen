import PhotoSwipeLightbox from "photoswipe/lightbox"

const FADE_MS = 600
const FADE_OUT_MS = 300
const HIDE_BUTTONS_AFTER_MS = 2000
// Zooming in by 2.7 (e) takes this much wheel movement, which is what browsers send for a pinch that
// moves the fingers 2.7 times as far apart
const PINCH_DELTA = 100
// A mouse wheel with Ctrl sends about 100 at once, which would zoom too far
const MAX_DELTA = 25

// Downloads PhotoSwipe separately, so that pages don't have to wait for it
const importPhotoSwipe = () => import("photoswipe")

const KEY_ACTIONS = {
    ArrowLeft: "prev",
    ArrowRight: "next",
    Escape: "close",
}

const getIcon = (path) =>
    `<svg class="pswp__icn" viewBox="11 11 30 30" aria-hidden="true"><path d="${path}"/></svg>`

const OPTIONS = {
    // addKeys handles these two
    arrowKeys: false,
    escKey: false,
    arrowNextSVG: getIcon(
        "M24.53 11.36l-.44.44c-.29.29-.29.76 0 1.05l11.09 11.09H11.83c-.41 0-.75.33-.75.75v.62c0 .41.33.75.75.75h23.35L24.09 37.14c-.29.29-.29.76 0 1.05l.44.44c.29.29.76.29 1.05 0l13.11-13.11c.29-.29.29-.76 0-1.05l-13.1-13.11a.754.754 0 0 0-1.06 0z"
    ),
    arrowPrevSVG: getIcon(
        "M25.47 38.64l.44-.44c.29-.29.29-.76 0-1.05L14.82 26.06h23.35c.41 0 .75-.33.75-.75v-.62c0-.41-.33-.75-.75-.75H14.82l11.09-11.09c.29-.29.29-.76 0-1.05l-.44-.44a.742.742 0 0 0-1.05 0L11.31 24.47c-.29.29-.29.76 0 1.05l13.11 13.11c.29.3.76.3 1.05.01z"
    ),
    closeSVG: getIcon(
        "M27.92 25l8.84-8.84 1.82-1.82c.27-.27.27-.71 0-.97l-1.95-1.95a.682.682 0 0 0-.97 0L25 22.08 14.34 11.42a.682.682 0 0 0-.97 0l-1.95 1.95c-.27.27-.27.71 0 .97L22.08 25 11.42 35.66c-.27.27-.27.71 0 .97l1.95 1.95c.27.27.71.27.97 0L25 27.92l8.84 8.84 1.82 1.82c.27.27.71.27.97 0l1.95-1.95c.27-.27.27-.71 0-.97L27.92 25z"
    ),
    bgOpacity: 0.95,
    counter: false,
    doubleTapAction: false,
    easing: "linear",
    hideAnimationDuration: FADE_MS,
    // The page keeps space for a scrollbar on both sides, which the lightbox can't cover. PhotoSwipe
    // would count that space, and cut off the right edge of wide photos.
    getViewportSizeFn: () => ({
        x: document.documentElement.offsetWidth,
        y: window.innerHeight,
    }),
    imageClickAction: false,
    // Leaves a gap above and below each photo
    paddingFn: ({ y }) => ({ top: y * 0.05, bottom: y * 0.05, left: 0, right: 0 }),
    showAnimationDuration: FADE_MS,
    showHideAnimationType: "fade",
    zoom: false,
}

/**
 * Gets the props that tell the lightbox which photo to show for a link in the gallery.
 * @param {string} alt - Description of the photo.
 * @param {*} image - GatsbyImageData of the photo.
 * @returns props for the photo's <a>.
 */
export const getLightboxProps = (alt, { height, images, width }) => ({
    href: images.fallback.src,
    "data-pswp-alt": alt,
    "data-pswp-height": height,
    "data-pswp-srcset": images.fallback.srcSet,
    "data-pswp-width": width,
})

/**
 * PhotoSwipe ignores requests to close while it's fading in, and changes the photo without showing
 * the new one. This makes both wait until it's open.
 */
const waitUntilOpen = (pswp) => {
    for (const name of ["close", "goTo"]) {
        const original = pswp[name].bind(pswp)
        pswp[name] = (...args) => {
            if (pswp.opener.isOpening) {
                pswp.on("openingAnimationEnd", () => original(...args))
            } else {
                original(...args)
            }
        }
    }
}

/**
 * Fades between photos when using the buttons or keys, which PhotoSwipe does without an animation. Swipes don't use goTo(), so photos still follow the finger.
 */
const addCrossfade = (pswp) => {
    const animate = (element, keyframes, options) => {
        // When moving fast, the last animation of this element may still be running
        element.getAnimations().forEach((animation) => animation.cancel())
        return element.animate(keyframes, options)
    }

    const goTo = pswp.goTo.bind(pswp)
    let waiting = null
    pswp.goTo = (index) => {
        const oldSlide = pswp.currSlide
        const { opacity } = getComputedStyle(oldSlide.holderElement)
        goTo(index)
        const newSlide = pswp.currSlide
        if (newSlide === oldSlide) return

        // The old photo is beside the new one now, so keep it in front of it while it fades
        const { transform } = newSlide.holderElement.style
        animate(
            oldSlide.holderElement,
            { opacity: [opacity, 0], transform: [transform, transform] },
            { duration: FADE_OUT_MS, easing: "ease-in" }
        )
        const fadeIn = animate(
            newSlide.holderElement,
            { opacity: [0, 1] },
            { duration: FADE_MS, easing: "ease-in-out" }
        )
        waiting = null
        if (newSlide.content.isLoading()) {
            fadeIn.pause()
            waiting = { fadeIn, slide: newSlide }
        }
    }
    pswp.on("loadComplete", ({ slide }) => {
        if (slide === waiting?.slide) {
            waiting.fadeIn.play()
        }
    })
}

const addKeys = (pswp) => {
    // PhotoSwipe has its own keys, but doesn't listen for them until it has faded in
    pswp.events.add(document, "keydown", ({ altKey, ctrlKey, key, metaKey, shiftKey }) => {
        const action = KEY_ACTIONS[key]
        if (!action || altKey || ctrlKey || metaKey || shiftKey) return
        // While a photo is zoomed in, PhotoSwipe uses the arrow keys to move around in it
        if (action === "close" || !pswp.currSlide?.isPannable()) {
            pswp[action]()
        }
    })
}

/**
 * Makes photos zoom as much as the fingers move when pinching on a trackpad. PhotoSwipe zooms far
 * less in Chrome and Firefox, and not at all in Safari, which would zoom the whole page.
 */
const addTrackpadPinch = (pswp) => {
    const zoomTo = (zoomLevel, { clientX, clientY }) => {
        // The lightbox starts further right if the page keeps space for a scrollbar
        const { left } = pswp.element.getBoundingClientRect()
        pswp.currSlide?.zoomTo(zoomLevel, { x: clientX - left, y: clientY })
    }

    // Chrome and Firefox send a pinch as the mouse wheel with Ctrl
    pswp.on("wheel", (event) => {
        const { originalEvent } = event
        if (!originalEvent.ctrlKey) return
        event.preventDefault()
        const delta = Math.max(-MAX_DELTA, Math.min(MAX_DELTA, originalEvent.deltaY))
        zoomTo(pswp.currSlide?.currZoomLevel * Math.exp(-delta / PINCH_DELTA), originalEvent)
    })

    // iPhones and iPads send Safari's events too, but PhotoSwipe already handles their touches
    if (navigator.maxTouchPoints > 0) return
    let startZoomLevel
    pswp.events.add(pswp.element, "gesturestart", (event) => {
        event.preventDefault()
        startZoomLevel = pswp.currSlide?.currZoomLevel
    })
    pswp.events.add(pswp.element, "gesturechange", (event) => {
        event.preventDefault()
        // There's no start if the pinch began before the lightbox opened
        if (startZoomLevel) {
            zoomTo(startZoomLevel * event.scale, event)
        }
    })
}

const hideButtonsWhenIdle = (pswp) => {
    let timer
    const showButtons = () => {
        pswp.element.classList.remove("pswp--idle")
        clearTimeout(timer)
        timer = setTimeout(() => pswp.element.classList.add("pswp--idle"), HIDE_BUTTONS_AFTER_MS)
    }
    pswp.on("bindEvents", () => {
        showButtons()
        pswp.events.add(window, "keydown pointerdown pointermove wheel", showButtons)
    })
    pswp.on("destroy", () => clearTimeout(timer))
}

/**
 * Makes the links in a gallery open their photo in a lightbox.
 * @param {HTMLElement} gallery - Element with a link for each photo, made with getLightboxProps.
 * @returns function that removes the lightbox.
 */
export const createLightbox = (gallery) => {
    const lightbox = new PhotoSwipeLightbox({
        ...OPTIONS,
        children: "a",
        gallery,
        pswpModule: importPhotoSwipe,
        tapAction: (_, { target }) => {
            if (!target.closest(".pswp__img")) {
                lightbox.pswp.close()
            }
        },
    })

    lightbox.addFilter("domItemData", (data, link) => ({
        ...data,
        alt: link.dataset.pswpAlt,
        // Shown until the lightbox has faded in, or the larger file has loaded. PhotoSwipe takes the
        // link's first <img>, but Gatsby's first one is empty.
        msrc: link.querySelector("[data-main-image]")?.currentSrc,
    }))

    // Otherwise the photo can be blank until the browser has decoded it
    lightbox.on("contentLoadImage", ({ content }) => {
        content.element.decoding = "sync"
    })

    // In Safari, PhotoSwipe leaves the slide blank until the photo is decoded, even if it has loaded
    lightbox.on("contentAppend", (event) => {
        const { content } = event
        if (content.slide?.isActive && content.state === "loaded") {
            event.preventDefault()
            content.appendImage()
        }
    })

    // PhotoSwipe's own element doesn't exist before this
    lightbox.on("firstUpdate", () => addTrackpadPinch(lightbox.pswp))
    lightbox.on("beforeOpen", () => {
        const { pswp } = lightbox
        addCrossfade(pswp)
        waitUntilOpen(pswp)
        addKeys(pswp)
        hideButtonsWhenIdle(pswp)
    })

    lightbox.init()
    // If this fails, opening a photo tries again. Without the catch, Gatsby would reload the page.
    importPhotoSwipe().catch(() => {})

    return () => lightbox.destroy()
}
