/**
 * The page's language and title, and the tags that search engines and link previews use. Pages and
 * templates put it in their `Head` export, which Gatsby renders into the page.
 *
 * See: https://www.gatsbyjs.com/docs/reference/built-in-components/gatsby-head/
 */

import React from "react"
import { useLocation } from "@reach/router"
import { useStaticQuery, graphql } from "gatsby"
import PropTypes from "prop-types"

const Seo = ({ description, hasUrl = true, image, title }) => {
    const { pathname } = useLocation()
    const { site } = useStaticQuery(graphql`
        query {
            site {
                siteMetadata {
                    title
                    description
                    siteUrl
                }
            }
        }
    `)

    const { siteUrl, title: siteTitle } = site.siteMetadata
    const metaDescription = description || site.siteMetadata.description
    const metaTitle = title || siteTitle
    const shareImage = image?.file.childImageSharp.resize
    const pageUrl = `${siteUrl}${pathname}`

    /**
     * The text that's shown in the browser tab
     * Example 1: title is Travel -> "Travel | Hongsen Yang"
     * Example 2: title is empty -> "Hongsen Yang"
     */
    const tabTitle = title ? `${title} | ${siteTitle}` : siteTitle

    return (
        <>
            <html lang="en" />
            <title>{tabTitle}</title>
            <meta name="description" content={metaDescription} />

            <meta property="og:title" content={metaTitle} />
            <meta property="og:description" content={metaDescription} />
            <meta property="og:type" content="website" />

            <meta name="twitter:title" content={metaTitle} />
            <meta name="twitter:description" content={metaDescription} />
            <meta name="twitter:card" content={shareImage ? "summary_large_image" : "summary"} />

            {shareImage && (
                <>
                    <meta property="og:image" content={`${siteUrl}${shareImage.src}`} />
                    <meta property="og:image:width" content={shareImage.width} />
                    <meta property="og:image:height" content={shareImage.height} />
                    <meta property="og:image:alt" content={image.alt || metaTitle} />
                </>
            )}

            {hasUrl && (
                <>
                    <link rel="canonical" href={pageUrl} />
                    <meta property="og:url" content={pageUrl} />
                </>
            )}
        </>
    )
}

Seo.propTypes = {
    description: PropTypes.string,
    /** False for the 404 page, which is shown at every unknown address */
    hasUrl: PropTypes.bool,
    title: PropTypes.string,
    image: PropTypes.shape({
        /** Without it, the page's title is used */
        alt: PropTypes.string,
        /** With the data from MetaImageFragment */
        file: PropTypes.object.isRequired,
    }),
}

export default Seo
