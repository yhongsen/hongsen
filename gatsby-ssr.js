import React from "react"

import Layout from "./src/components/Layout"
import "./src/styles/styles.scss"

/**
 * All props avaiable to a page will be available to Layout (incl. location prop).
 * Note: gatsby-browser.js and gatsby-ssr.js should match. See link below for more info.
 * https://www.gatsbyjs.com/docs/reference/rendering-options/server-side-rendering/
 *
 * @param {*} element { ReactNode } - The "Page" React Element built by Gatsby
 * @param {*} props { object } - The "Page" React Element built by Gatsby
 * @returns { ReactNode } - Wrapped Element
 */
export const wrapPageElement = ({ element, props }) => {
    return <Layout {...props}>{element}</Layout>
}

// Sets the language here because Gatsby 4's Head API can't. Without it, screen readers may read
// the page in the wrong language.
export const onRenderBody = ({ setHtmlAttributes }) => {
    setHtmlAttributes({ lang: "en" })
}
