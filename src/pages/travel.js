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
        firstAlbum: PropTypes.shape({
            nodes: PropTypes.arrayOf(PropTypes.object),
        }),
    }),
}

export default travelPage

const TravelHead = ({ data }) => {
    // Use the cover photo of the first album on the page
    const metaImage = data.firstAlbum.nodes[0]?.frontmatter.hero.childImageSharp.original

    return <Seo title={"Travel"} description={description} image={metaImage} />
}

TravelHead.propTypes = travelPage.propTypes

export const Head = TravelHead

// Gatsby publishes the original file of every photo that MetaImageFragment is used for. So the
// share image has its own query, for only the first album. Keep its filter and sort the same.
export const pageQuery = graphql`
    query {
        allMarkdownRemark(
            filter: { fields: { type: { eq: "travel" }, isSubAlbum: { eq: false } } }
            sort: { fields: frontmatter___order, order: ASC }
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
            }
        }
        firstAlbum: allMarkdownRemark(
            filter: { fields: { type: { eq: "travel" }, isSubAlbum: { eq: false } } }
            sort: { fields: frontmatter___order, order: ASC }
            limit: 1
        ) {
            nodes {
                frontmatter {
                    hero {
                        childImageSharp {
                            ...MetaImageFragment
                        }
                    }
                }
            }
        }
    }
`
