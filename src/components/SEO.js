/**
 * The page's language and title, and the tags that search engines and link previews use. Pages and
 * templates put it in their `Head` export, which Gatsby renders into the page.
 *
 * See: https://www.gatsbyjs.com/docs/reference/built-in-components/gatsby-head/
 */

import React from "react"
import { useStaticQuery, graphql } from "gatsby"
import PropTypes from "prop-types"

const Seo = ({ description, image, title }) => {
    const { site } = useStaticQuery(graphql`
        query {
            site {
                siteMetadata {
                    title
                    description
                    keywords
                    siteUrl
                }
            }
        }
    `)

    const { keywords, siteUrl, title: siteTitle } = site.siteMetadata
    const metaDescription = description || site.siteMetadata.description
    const metaTitle = title || siteTitle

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
            <meta name="keywords" content={keywords.join(",")} />

            <meta property="og:title" content={metaTitle} />
            <meta property="og:description" content={metaDescription} />
            <meta property="og:type" content="website" />

            <meta name="twitter:title" content={metaTitle} />
            <meta name="twitter:description" content={metaDescription} />
            <meta name="twitter:card" content={image ? "summary_large_image" : "summary"} />

            {image && (
                <>
                    <meta property="og:image" content={`${siteUrl}${image.src}`} />
                    <meta property="og:image:width" content={image.width} />
                    <meta property="og:image:height" content={image.height} />
                </>
            )}
        </>
    )
}

Seo.propTypes = {
    description: PropTypes.string,
    title: PropTypes.string,
    image: PropTypes.shape({
        src: PropTypes.string,
        height: PropTypes.number,
        width: PropTypes.number,
    }),
}

export default Seo
