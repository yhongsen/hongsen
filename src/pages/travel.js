import React from "react"
import { graphql } from "gatsby"
import PropTypes from "prop-types"

import Collection from "../components/Collection"
import Container from "../components/Container"
import Header from "../components/Header"
import Seo from "../components/SEO"

const description = "A collection of travel photos from my trips from over the years."

const travelPage = ({ data }) => {
    const albums = data.allMarkdownRemark.nodes
    const displayHeader = false

    return (
        <Container>
            {displayHeader && (
                <Header title={"Travel"} subtitle={"Collection"} description={description} />
            )}
            <Collection albums={albums} />
        </Container>
    )
}

travelPage.propTypes = {
    data: PropTypes.shape({
        allMarkdownRemark: PropTypes.shape({
            nodes: PropTypes.arrayOf(PropTypes.object),
        }),
    }),
}

export default travelPage

const TravelHead = ({ data }) => {
    // Use the share image of the first album on the page, because covers are vertical
    const metaImage = data.allMarkdownRemark.nodes[0]?.shareImage

    return <Seo title={"Travel"} description={description} image={metaImage} />
}

TravelHead.propTypes = travelPage.propTypes

export const Head = TravelHead

export const pageQuery = graphql`
    query {
        allMarkdownRemark(
            filter: { fields: { type: { eq: "travel" }, isSubAlbum: { eq: false } } }
            sort: { frontmatter: { order: ASC } }
        ) {
            nodes {
                fields {
                    slug
                }
                frontmatter {
                    title
                    subtitle
                    date(formatString: "YYYY-MM")
                    order
                    hero {
                        id
                        childImageSharp {
                            ...ImageFragment_2
                        }
                    }
                }
                shareImage {
                    ...ShareImageFragment
                }
            }
        }
    }
`
