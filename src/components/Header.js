import React from "react"
import PropTypes from "prop-types"

import "../styles/components/header.scss"
import { Link } from "gatsby"

const Header = ({ title, subtitle, description, subAlbum }) => (
    <div className="header-wrapper">
        <header className="header-title">
            <h1>{title}</h1>
            <h3 className="header-subtitle">{subtitle}</h3>
        </header>
        <div className="header-description" dangerouslySetInnerHTML={{ __html: description }} />
        {
            // Render sub-albums
            subAlbum.length > 0 && (
                <div>
                    <h4 className="header-subalbum">Related Albums</h4>
                    {subAlbum.map((album, idx) => {
                        return (
                            <Link
                                to={album.slug}
                                className="navigation-subalbum-link"
                                activeClassName="navigation__active"
                                key={idx}
                            >
                                {album.title}
                            </Link>
                        )
                    })}
                </div>
            )
        }
    </div>
)

Header.propTypes = {
    title: PropTypes.string.isRequired,
    subtitle: PropTypes.string.isRequired,
    description: PropTypes.string,
    subAlbum: PropTypes.arrayOf(
        PropTypes.shape({
            title: PropTypes.string.isRequired,
            slug: PropTypes.string.isRequired,
        })
    ).isRequired,
}

export default Header
