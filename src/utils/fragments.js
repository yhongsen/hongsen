import { graphql } from "gatsby"

/**
 * How photos are resized, and which file browsers download. Photos are only resized to WebP files.
 * The lightbox uses the same files as the gallery, so phones don't have to download a photo twice.
 *
 * `breakpoints` are the widths that each photo is resized to, if it's large enough. Gatsby also
 * makes one at full size. Every width adds another file per photo to the site:
 * - 768: laptops and most tablets, which have 2 pixels per CSS pixel. Monitors with 1 pixel per CSS
 *   pixel only need half of that, but a smaller file for them isn't worth the space.
 * - 1320: phones. The largest iPhone's screen is that wide, so its lightbox can use this file too.
 *
 * `sizes` tells the browser how wide a photo is shown, before the page's layout is known. It has to
 * match the page's padding and columns. If it's too small, photos look blurry. If it's too large,
 * browsers download more than they need.
 *
 * Relevant Links:
 * https://www.gatsbyjs.com/docs/reference/built-in-components/gatsby-plugin-image/
 * https://developer.mozilla.org/en-US/docs/Web/API/HTMLImageElement/sizes
 */

/**
 * Photos in galleries with up to 3 columns:
 * - 3 columns: 306px to 353px wide
 * - 2 columns: half of the window, without the padding and the gap between photos
 * - 1 column: the window without its padding
 */
export const imageFragment_3 = graphql`
    fragment ImageFragment_3 on ImageSharp {
        gatsbyImageData(
            breakpoints: [768, 1320]
            formats: [WEBP]
            sizes: "(min-width: 1120px) 360px, (min-width: 720px) calc(50vw - 50px), calc(100vw - 60px)"
            placeholder: NONE
        )
    }
`

/**
 * Album covers on /travel and /design, which have 3 columns down to a window width of 641px
 */
export const imageFragment_2 = graphql`
    fragment ImageFragment_2 on ImageSharp {
        gatsbyImageData(
            breakpoints: [768, 1320]
            formats: [WEBP]
            sizes: "(min-width: 1200px) 360px, (min-width: 641px) 30vw, calc(100vw - 60px)"
            placeholder: NONE
        )
    }
`

/**
 * Photos on design pages, which fill the page. Without breakpoints, Gatsby makes files of a quarter,
 * half and all of the photo's width. Some photos are up to 4800px wide, and with the breakpoints
 * above, laptops would download those at full size.
 */
export const imageFragment_1 = graphql`
    fragment ImageFragment_1 on ImageSharp {
        gatsbyImageData(
            formats: [WEBP]
            sizes: "(min-width: 1120px) 1200px, (max-width: 1120px) 100vw"
            placeholder: NONE
        )
    }
`

/**
 * A page's share image. Apps don't show previews much wider than 1200px, and some refuse large
 * files. Photos stay JPEG or PNG files, because not every app can show WebP. This doesn't use
 * `gatsbyImageData`, because that gives the wrong size for photos narrower than 1200px.
 *
 * Don't query a photo's `original` or `publicURL` instead. Gatsby publishes the original file of
 * every photo that's queried for, which would add over 800 MB to the site for all of them.
 */
export const metaImageFragment = graphql`
    fragment MetaImageFragment on File {
        childImageSharp {
            resize(width: 1200) {
                src
                height
                width
            }
        }
    }
`

export const shareImageFragment = graphql`
    fragment ShareImageFragment on ShareImage {
        alt
        file {
            ...MetaImageFragment
        }
    }
`
