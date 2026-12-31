import React, { useEffect, useMemo, useRef } from "react"
import { GatsbyImage, getImage } from "gatsby-plugin-image"
import PropTypes from "prop-types"
import { useResizeObserver } from "use-resize-observer"

import { createLightbox, getLightboxProps } from "../utils/lightbox"
import {
    getBreakPoint,
    getContentHeight,
    getContentWidth,
    getLayoutPosition,
    getImageLoadBehavior,
} from "../utils/masonry"
import "photoswipe/style.css"
import "../styles/components/gallery.scss"
import "../styles/components/lightbox.scss"

const Gallery = ({ images, columns }) => {
    const { ref: containerRef, width: containerWidth } = useResizeObserver()

    const defaultColumns = columns ? columns : 3
    const defaultGutter = 20

    const { contentWidth, contentHeight, coordinates, maxHeight } = useMemo(() => {
        if (!containerWidth) {
            return { contentWidth: null, contentHeight: null, coordinates: null, maxHeight: 0 }
        }

        const numColumns = getBreakPoint(containerWidth, defaultColumns)
        const { contentWidth, gutter } = getContentWidth(containerWidth, numColumns, defaultGutter)
        const contentHeight = getContentHeight(images, contentWidth)
        const { coordinates, maxHeight } = getLayoutPosition(
            contentHeight,
            contentWidth,
            gutter,
            numColumns
        )

        return { contentWidth, contentHeight, coordinates, maxHeight }
    }, [images, containerWidth, defaultColumns])

    const galleryRef = useRef(null)
    useEffect(() => createLightbox(galleryRef.current), [])

    // Currently does not correctly render images with max-width < containerWidth.
    return (
        <div ref={containerRef}>
            <div ref={galleryRef} className="gallery-wrapper" style={{ height: maxHeight }}>
                {contentWidth &&
                    images.map(({ alt, image }, i) => {
                        const imageData = getImage(image)
                        return (
                            <a
                                key={image.id}
                                {...getLightboxProps(alt, imageData)}
                                style={{
                                    position: "absolute",
                                    top: coordinates[i].y,
                                    left: coordinates[i].x,
                                    width: contentWidth,
                                    height: contentHeight[i],
                                }}
                            >
                                <GatsbyImage
                                    image={imageData}
                                    alt={alt}
                                    loading={getImageLoadBehavior(containerWidth, i)}
                                />
                            </a>
                        )
                    })}
            </div>
        </div>
    )
}

export default Gallery

Gallery.propTypes = {
    images: PropTypes.arrayOf(
        PropTypes.shape({
            alt: PropTypes.string.isRequired,
            image: PropTypes.shape({
                id: PropTypes.string.isRequired,
                childImageSharp: PropTypes.shape({
                    gatsbyImageData: PropTypes.shape({
                        height: PropTypes.number,
                        images: PropTypes.object,
                        layout: PropTypes.string,
                        width: PropTypes.number,
                    }).isRequired,
                }).isRequired,
            }).isRequired,
        })
    ).isRequired,
    columns: PropTypes.number,
}
