import React from "react"
import { graphql } from "gatsby"
import PropTypes from "prop-types"

import { GalleryButtons } from "../components/Button"
import Container from "../components/Container"
import Gallery from "../components/Gallery"
import Header from "../components/Header"
import Seo from "../components/SEO"

const GalleryTemplate = ({ data, pageContext }) => {
    const page = data.markdownRemark
    const images = page.frontmatter.photos ? page.frontmatter.photos.childrenYaml : []
    const { title, subtitle } = { ...page.frontmatter }
    const { subAlbum, type } = pageContext
    // const { previous, next } = pageContext;

    return (
        <Container>
            {!!title && (
                <Header
                    title={title}
                    subtitle={subtitle}
                    description={page.html}
                    subAlbum={subAlbum}
                />
            )}
            <Gallery images={images} />
            <GalleryButtons renderButton={!!title} type={type} />
        </Container>
    )
}

GalleryTemplate.propTypes = {
    data: PropTypes.shape({
        markdownRemark: PropTypes.shape({
            html: PropTypes.string,
            excerpt: PropTypes.string,
            frontmatter: PropTypes.shape({
                title: PropTypes.string,
                subtitle: PropTypes.string,
                date: PropTypes.string,
                photos: PropTypes.shape({
                    childrenYaml: PropTypes.array,
                }),
            }),
        }),
        shareImage: PropTypes.shape({
            childImageSharp: PropTypes.shape({
                original: PropTypes.object,
            }),
        }),
    }).isRequired,
    pageContext: PropTypes.object,
}

export default GalleryTemplate

const GalleryTemplateHead = ({ data }) => {
    const { excerpt, frontmatter } = data.markdownRemark
    const metaImage = data.shareImage?.childImageSharp.original

    return <Seo title={frontmatter.title} description={excerpt} image={metaImage} />
}

GalleryTemplateHead.propTypes = GalleryTemplate.propTypes

export const Head = GalleryTemplateHead

export const pageQuery = graphql`
    query GalleryPageBySlug($slug: String!, $shareImageId: String) {
        markdownRemark(fields: { slug: { eq: $slug } }) {
            html
            excerpt(pruneLength: 160)
            frontmatter {
                title
                subtitle
                date(formatString: "YYYY MM")
                photos {
                    childrenYaml {
                        alt
                        image {
                            id
                            childImageSharp {
                                ...ImageFragment_3
                            }
                        }
                    }
                }
            }
        }
        shareImage: file(id: { eq: $shareImageId }) {
            childImageSharp {
                ...MetaImageFragment
            }
        }
    }
`
