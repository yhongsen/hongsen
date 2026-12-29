import React from "react"
import { graphql } from "gatsby"
import PropTypes from "prop-types"

import AboutPage from "../components/AboutPage"
import Seo from "../components/SEO"

const about = () => <AboutPage />

export default about

const AboutHead = ({ data }) => (
    <Seo title={"About"} image={data.aboutSEO.childImageSharp.original} />
)

AboutHead.propTypes = {
    data: PropTypes.shape({
        aboutSEO: PropTypes.shape({
            childImageSharp: PropTypes.shape({
                original: PropTypes.object,
            }),
        }),
    }).isRequired,
}

export const Head = AboutHead

// Alternate crop of profile picture for SEO.
export const pageQuery = graphql`
    query {
        aboutSEO: file(absolutePath: { regex: "/hongsen-seo.jpg/" }) {
            childImageSharp {
                ...MetaImageFragment
            }
        }
    }
`
