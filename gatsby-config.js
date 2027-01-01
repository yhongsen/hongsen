/**
 * Configure your Gatsby site with this file.
 *
 * See: https://www.gatsbyjs.com/docs/gatsby-config/
 */

module.exports = {
    // Each page's address has no slash at the end. See also onPostBuild in gatsby-node.js.
    trailingSlash: "never",

    // Enables server side render (SSR) in develop - used to detect SSR bugs
    flags: {
        DEV_SSR: true,
    },

    siteMetadata: {
        title: "Hongsen Yang",
        description:
            "Portfolio website of Hongsen Yang. Photographer, designer, and RF engineer based in the Bay Area.",
        keywords: ["photography", "travel", "portrait", "design", "illustration", "portfolio"],
        siteUrl: "https://www.hongsenyang.com",
    },

    plugins: [
        // Generates favicon for browser tabs
        {
            resolve: `gatsby-plugin-manifest`,
            options: {
                name: `Hongsen Yang`,
                short_name: `Hongsen`,
                start_url: `/`,
                background_color: `#ffffff`,
                theme_color: `#121212`,
                display: `minimal-ui`,
                icon: `content/assets/favicon.png`,
            },
        },

        // Lists every page and its gallery's photos for search engines. Galleries add their photos
        // with JavaScript, so the photos aren't in the built HTML.
        {
            resolve: `gatsby-plugin-sitemap`,
            options: {
                createLinkInHead: false,
                // With a pixel density of 1, Gatsby only returns the full-size file, which is also
                // the gallery's <img src>. Other settings would add more files to the site.
                query: `
                    {
                        site {
                            siteMetadata {
                                siteUrl
                            }
                        }
                        allSitePage {
                            nodes {
                                path
                            }
                        }
                        allMarkdownRemark {
                            nodes {
                                fields {
                                    slug
                                }
                                frontmatter {
                                    photos {
                                        childrenYaml {
                                            image {
                                                childImageSharp {
                                                    gatsbyImageData(
                                                        formats: [WEBP]
                                                        outputPixelDensities: [1]
                                                        placeholder: NONE
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                `,
                resolvePages: ({ allMarkdownRemark, allSitePage }) => {
                    const galleries = new Map(
                        allMarkdownRemark.nodes.map(({ fields, frontmatter }) => [
                            fields.slug,
                            frontmatter.photos?.childrenYaml,
                        ])
                    )
                    return allSitePage.nodes.map(({ path }) => ({
                        path,
                        photos: galleries.get(path) ?? [],
                    }))
                },
                serialize: ({ path, photos }) => ({
                    url: path,
                    img: photos.map(({ image }) => ({
                        url: image.childImageSharp.gatsbyImageData.images.fallback.src,
                    })),
                }),
            },
        },

        // CSS Plugins
        {
            resolve: `gatsby-plugin-sass`,
            options: {
                // Override the file regex for CSS modules (see https://www.gatsbyjs.com/plugins/gatsby-plugin-sass/)
                // sassRuleModulesTest: /style\.s(a|c)ss$/,
            },
        },

        // Image plugins
        `gatsby-plugin-image`,
        `gatsby-transformer-sharp`,
        {
            resolve: `gatsby-plugin-sharp`,
            options: {
                useMozJpeg: false,
                stripMetadata: false,
                defaultQuality: 80,
            },
        },

        // File parsers
        `gatsby-transformer-remark`,
        {
            resolve: `gatsby-transformer-yaml`,
            options: {
                typeName: `Yaml`,
            },
        },

        // gatsby-source-filesystem
        {
            resolve: `gatsby-source-filesystem`,
            options: {
                path: `${__dirname}/content/assets`,
                name: `assets`,
            },
        },
        {
            resolve: `gatsby-source-filesystem`,
            options: {
                path: `${__dirname}/content/pages`,
                name: `pages`,
            },
        },
        {
            resolve: `gatsby-source-filesystem`,
            options: {
                path: `${__dirname}/content/images`,
                name: `images`,
            },
        },
        {
            resolve: `gatsby-source-filesystem`,
            options: {
                path: `${__dirname}/content/galleries`,
                name: `galleries`,
            },
        },
    ],
}
