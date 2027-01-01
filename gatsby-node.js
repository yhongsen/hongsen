const fs = require(`fs`)
const path = require(`path`)
const { getImageSize } = require(`gatsby-plugin-sharp`)
const { createFilePath } = require(`gatsby-source-filesystem`)
const {
    isSubAlbum,
    getPageType,
    getParentAlbum,
    sortPagesByType,
    getSubAlbums,
    resolvePath,
} = require(`./src/utils/albums`)

// Gatsby leaves out files that it can't find, without saying so
const PATH_HINT = "Check its path, including upper and lower case."

/**
 * Gets the photo that's shown when a page is shared on social media: the page's `shareImage`, or
 * else the first horizontal photo in its gallery, because previews are usually horizontal.
 *
 * @param {object} page - a Markdown page's node
 * @param {object} nodeModel - Gatsby's nodeModel, which finds other nodes
 * @returns the id of the photo's file, and its alt text if the photo is in the gallery. Or null if
 * the page has no horizontal photo.
 */
const getShareImage = async ({ fields, fileAbsolutePath, frontmatter }, nodeModel) => {
    // Gatsby's own paths contain "/" on Windows too
    const resolveFrom = (file, relativePath) =>
        path.posix.join(path.posix.dirname(file), relativePath)
    const findFile = async (absolutePath) => {
        const file = await nodeModel.findOne({
            type: `File`,
            query: { filter: { absolutePath: { eq: absolutePath } } },
        })
        if (!file) {
            throw new Error(`${absolutePath}, used by ${fields.slug}, doesn't exist. ${PATH_HINT}`)
        }
        return file
    }

    let photos = []
    if (frontmatter.photos) {
        const gallery = await findFile(resolveFrom(fileAbsolutePath, frontmatter.photos))
        photos = nodeModel.getNodesByIds({ ids: gallery.children }).map(({ alt, image }) => ({
            alt,
            absolutePath: resolveFrom(gallery.absolutePath, image),
        }))
    }

    if (frontmatter.shareImage) {
        const file = await findFile(resolveFrom(fileAbsolutePath, frontmatter.shareImage))
        const photo = photos.find(({ absolutePath }) => absolutePath === file.absolutePath)
        return { alt: photo?.alt, file: file.id }
    }

    for (const { absolutePath, alt } of photos) {
        const file = await findFile(absolutePath)
        const { height, width } = getImageSize(file)
        if (width >= height) {
            return { alt, file: file.id }
        }
    }
    return null
}

exports.createSchemaCustomization = ({ actions }) => {
    actions.createTypes(`
        type MarkdownRemark implements Node {
            shareImage: ShareImage
        }
        type ShareImage {
            alt: String
            file: File! @link
        }
    `)
}

exports.createResolvers = ({ createResolvers }) => {
    createResolvers({
        MarkdownRemark: {
            shareImage: {
                resolve: (page, args, { nodeModel }) => getShareImage(page, nodeModel),
            },
        },
    })
}

exports.createPages = async ({ graphql, actions }) => {
    const { createPage } = actions

    const result = await graphql(`
        {
            allMarkdownRemark(sort: { frontmatter: { date: ASC } }, limit: 1000) {
                nodes {
                    fields {
                        slug
                        type
                        isSubAlbum
                    }
                    frontmatter {
                        title
                        subAlbumTitle
                        hero {
                            id
                        }
                        photos {
                            childrenYaml {
                                image {
                                    id
                                }
                            }
                        }
                    }
                }
            }
        }
    `)

    if (result.errors) {
        throw result.errors
    }

    // Create blog post pages.
    const pages = result.data.allMarkdownRemark.nodes
    // Sort page data.
    const pagesByType = sortPagesByType(pages)

    const galleryPage = path.resolve(`./src/templates/gallery-template.js`)
    const designPage = path.resolve(`./src/templates/design-template.js`)
    pages.forEach((page) => {
        // const previous = index === pages.length - 1 ? null : pages[index + 1].node;
        // const next = index === 0 ? null : pages[index - 1].node;

        const { slug, type } = { ...page.fields }

        const photos = page.frontmatter.photos?.childrenYaml ?? []
        const missing = photos.findIndex(({ image }) => !image)
        if (missing >= 0) {
            throw new Error(
                `Photo ${missing + 1} in the gallery of ${slug} doesn't exist. ${PATH_HINT}`
            )
        }

        // /travel and /design show the cover photo of these
        if (type !== "home" && !page.fields.isSubAlbum && !page.frontmatter.hero) {
            throw new Error(`The cover photo of ${slug} is missing. ${PATH_HINT}`)
        }

        const parentAlbum = getParentAlbum(slug)
        const subAlbum = getSubAlbums(pagesByType.get(type).get(parentAlbum))

        const resolvedSlug = resolvePath(slug)

        const componentPage = () => {
            switch (type) {
                case "design":
                    return designPage
                default:
                    return galleryPage
            }
        }

        // The slug is used as a Graphql variable in the template's graphql query.
        // See https://www.gatsbyjs.com/docs/creating-and-modifying-pages/#creating-pages-in-gatsby-nodejs.
        createPage({
            path: resolvedSlug,
            component: componentPage(),
            context: {
                slug: resolvedSlug,
                subAlbum: subAlbum,
                type: type,
                // previous,
                // next,
            },
        })
    })
}

/**
 * Creates a new 'fields' node in the MarkdownRemark query and add parameters not supplied
 * in the markdown file. These parameters are determined based on the markdown filepath.
 *
 * Generated parameters:
 * - slug: The page URL
 * - type: The page type used to distinguish between design and travel collections
 * - isSubAlbum: A bool tracking whether or not a page is a sub-album (will be used to
 * render only parent albums on collections pages)
 */
exports.onCreateNode = ({ node, actions, getNode }) => {
    const { createNodeField } = actions

    if (node.internal.type === `MarkdownRemark`) {
        // Creates the page slug in the field node based on the relative filepath of markdown files.
        const relativeFilePath = createFilePath({
            node,
            getNode,
            trailingSlash: false,
        })
        createNodeField({
            name: `slug`,
            node,
            value: `${resolvePath(relativeFilePath)}`,
        })

        // Infer the page type (design, travel, etc.) based on the relative filepath.
        createNodeField({
            name: `type`,
            node,
            value: `${getPageType(relativeFilePath)}`,
        })

        // Determine if a page is a sub-album based on the relative filepath.
        // Note: The parent albums will be considered as 'false'.
        createNodeField({
            name: `isSubAlbum`,
            node,
            value: isSubAlbum(relativeFilePath),
        })
    }
}

exports.onCreateWebpackConfig = ({ actions, getConfig, plugins, rules, stage }) => {
    // Lets the icons in content/assets be imported as React components. SVGR drops styles inside
    // CDATA markers without an error, so remove the markers from new icons.
    const icons = { test: /\.svg$/, include: path.resolve(`content/assets`) }
    const config = getConfig()
    // Gatsby would otherwise also load the icons as image files
    const imageTest = String(rules.images().test)
    const imageRule = config.module.rules.find(({ test }) => String(test) === imageTest)
    imageRule.exclude = { and: [icons.test, icons.include] }
    config.module.rules.push({
        ...icons,
        loader: `@svgr/webpack`,
        // SVGO would remove the viewBox of some icons, so they'd be cut off instead of scaled
        options: { svgo: false },
    })
    actions.replaceWebpackConfig(config)

    // gatsby-plugin-image puts all of React's server renderer in the browser's JavaScript, but
    // doesn't use its streaming half. Load only the other half, which saves about 30 KB per page.
    // This file is internal to react-dom, so a React upgrade can move it, and break the build.
    if (stage === `build-javascript`) {
        actions.setWebpackConfig({
            plugins: [
                plugins.normalModuleReplacement(
                    /^react-dom\/server$/,
                    `react-dom/cjs/react-dom-server-legacy.browser.production.js`
                ),
            ],
        })
    }
}

/**
 * Copies each page's <path>/index.html to <path>.html, which GitHub Pages serves at <path>. With
 * only the folder, GitHub Pages would redirect <path> to <path>/, so every page would have two
 * addresses. The folder stays, so that old links that end in a slash still work.
 */
exports.onPostBuild = ({ getNodesByType }) => {
    // The home page has no other address, and Gatsby already makes 404.html
    const skippedPaths = ["/", "/404", "/404.html"]

    getNodesByType(`SitePage`)
        .filter((page) => !skippedPaths.includes(page.path))
        .forEach((page) => {
            const folder = path.join(__dirname, `public`, page.path)
            fs.copyFileSync(path.join(folder, `index.html`), `${folder}.html`)
        })
}
