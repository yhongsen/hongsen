import React from "react"
import { graphql } from "gatsby"
import PropTypes from "prop-types"

import Collection from "../components/Collection"
import Container from "../components/Container"
import Header from "../components/Header"
import Seo from "../components/SEO"

const description = "A collection of freelance and personal design projects I've worked on."

const designPage = ({ data }) => {
    const albums = data.allMarkdownRemark.nodes
    const displayHeader = false

    return (
        <Container>
            {displayHeader && (
                <Header title={"Design"} subtitle={"Collection"} description={description} />
            )}
            <Collection albums={albums} />
        </Container>
    )
}

designPage.propTypes = {
    data: PropTypes.shape({
        allMarkdownRemark: PropTypes.shape({
            nodes: PropTypes.arrayOf(PropTypes.object),
        }),
    }),
}

export default designPage

const DesignHead = ({ data }) => {
    // Use the share image of the first album on the page, because covers are vertical
    const metaImage = data.allMarkdownRemark.nodes[0]?.shareImage

    return <Seo title={"Design"} description={description} image={metaImage} />
}

DesignHead.propTypes = designPage.propTypes

export const Head = DesignHead

export const pageQuery = graphql`
    query {
        allMarkdownRemark(
            filter: { fields: { type: { eq: "design" } } }
            sort: { frontmatter: { date: DESC } }
        ) {
            nodes {
                fields {
                    slug
                }
                frontmatter {
                    title
                    subtitle
                    date(formatString: "YYYY-MM")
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
