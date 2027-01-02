import React, { useState, useEffect, useContext } from "react"
import { Link, useStaticQuery, graphql } from "gatsby"
import PropTypes from "prop-types"

import { PathContext } from "./PathContext"
import Container from "./Container"
import Logo from "../../content/assets/logo.svg"
import Hamburger from "../../content/assets/hamburger.svg"
import Cross from "../../content/assets/cross.svg"
import "../styles/components/navigation.scss"

const { sortPagesByType, getSubAlbums } = require(`../utils/albums`)

/**
 * Helper function to determine if a nav link is partially active to conditionally
 * style elements. Note: Gatsby <Link> component has 'isPartiallyActive' built into it.
 *
 * Example: currentPath = /travel/japan/japan-2017
 *          navPath = /travel and /travel/japan will return true
 *
 * @param {string} navPath - The navigation menu path
 * @param {string} currentPath - The path of the current page
 * @returns true if the navPath is an exact or partial match of the currentPath, else
 * returns false
 */
const isActive = (navPath, currentPath) => {
    return currentPath.includes(navPath)
}

const NavItem = ({ path, pathName, isMobile = false, callbackFn = undefined, children }) => {
    const listClassName = children ? "navigation-dropdown" : ""
    const arrowClassName = isMobile ? "navigation-arrow-dropdown" : "navigation-arrow-mainnav"

    const currentPath = useContext(PathContext)
    const arrowIsActive = isActive(path, currentPath) ? "arrow__active" : ""

    return (
        <li className={listClassName}>
            <Link
                to={path}
                className="navigation-main__link"
                activeClassName="navigation__active"
                // Every address starts with "/", so a partial match would mark the home page's link
                // as the current one on every page
                partiallyActive={path !== "/"}
                onClick={callbackFn}
            >
                {pathName}
                {children && <span className={`${arrowClassName} ${arrowIsActive}`} />}
            </Link>

            {
                // Render dropdown & dropdown items if children exist
                children && <ul className="navigation-dropdown__list">{children}</ul>
            }
        </li>
    )
}

NavItem.propTypes = {
    path: PropTypes.string.isRequired,
    pathName: PropTypes.string.isRequired,
    isMobile: PropTypes.bool,
    callbackFn: PropTypes.func,
    children: PropTypes.node,
}

const DropdownItem = ({ path, pathName, isMobile = false, callbackFn = undefined, children }) => {
    const hasChildren = children.length > 0
    const listClassName = hasChildren ? "navigation-submenu" : ""

    const currentPath = useContext(PathContext)
    const arrowIsActive = isActive(path, currentPath) ? "arrow__active" : ""

    return (
        <li className={listClassName}>
            <Link
                to={path}
                className="navigation-dropdown__link"
                activeClassName="navigation__active"
                partiallyActive={true}
                onClick={callbackFn}
            >
                {pathName}
                {!isMobile && hasChildren && (
                    <span className={`navigation-arrow-dropdown ${arrowIsActive}`} />
                )}
            </Link>

            {
                // Render submenu & submenu items if children exist
                hasChildren && <ul className="navigation-submenu__list">{children}</ul>
            }
        </li>
    )
}

DropdownItem.propTypes = {
    path: PropTypes.string.isRequired,
    pathName: PropTypes.string.isRequired,
    isMobile: PropTypes.bool,
    callbackFn: PropTypes.func,
    // An empty list, or false on mobile, when there are no sub-albums to show
    children: PropTypes.node.isRequired,
}

const SubmenuItem = ({ path, pathName }) => (
    <li>
        <Link to={path} className="navigation-submenu__link" activeClassName="navigation__active">
            {pathName}
        </Link>
    </li>
)

SubmenuItem.propTypes = {
    path: PropTypes.string.isRequired,
    pathName: PropTypes.string.isRequired,
}

/**
 * A helper function to convert the albumPages map into an array in order to render DropdownItems
 * and SubmenuItems in the Navigation component.
 *
 * @param {Map[parentAlbum][object]} albumPages - a map where the key is the parentAlbum and the
 * value is an object containing title, slug, and subAlbum attributes of the parentAlbum.
 * @param {bool} isMobile - a boolean to determine if calling from NavMobile or NavDesktop. For
 * NavMobile, do not render the SubMenuItem for simplicity and avoid cluttering the mobile UI.
 * @param {*} callbackFn - a pass-through function used for NavMobile to close the menu when a
 * link is clicked.
 * @returns a DropdownItem and any associated sub-albums.
 */
const renderDropdownItems = (albumPages, isMobile = false, callbackFn = undefined) =>
    /**
     * Convert map to an array to use the .map() iteration method.
     * Note: A map doesn't have the .map() method. The .foreach() method can't be used since it
     * doesn't return anything.
     */
    Array.from(albumPages, ([, value]) => value).map((parentAlbum, idx) => {
        const { title, slug } = { ...parentAlbum }
        const subAblums = getSubAlbums(parentAlbum)

        // Render DropdownItem and sub-albums if they exist.
        return (
            <DropdownItem
                path={slug}
                pathName={title}
                isMobile={isMobile}
                key={idx}
                callbackFn={callbackFn}
            >
                {!isMobile &&
                    subAblums.map((subAlbum, idx) => (
                        <SubmenuItem path={subAlbum.slug} pathName={subAlbum.title} key={idx} />
                    ))}
            </DropdownItem>
        )
    })

const NavDesktop = (pagesByType) => (
    <div className="navigation-wrapper__desktop">
        <Link to="/" className="navigation">
            <h1 className="navigation-header">Hongsen Yang</h1>
        </Link>

        <nav className="navigation-main">
            <ul className="navigation-main__list">
                <NavItem path={"/"} pathName={"Home"} />

                <NavItem path={"/travel"} pathName={"Travel"}>
                    {renderDropdownItems(pagesByType.get("travel"))}
                </NavItem>

                <NavItem path={"/design"} pathName={"Design"}>
                    {renderDropdownItems(pagesByType.get("design"))}
                </NavItem>

                <NavItem path={"/about"} pathName={"About"} />
            </ul>
        </nav>
    </div>
)

const NavMobile = (pagesByType) => {
    const [isOpen, setIsOpen] = useState(false)
    // The button is on the page before React has loaded, but can't open the menu until then
    const [isReady, setIsReady] = useState(false)

    useEffect(() => setIsReady(true), [])

    const toggleMenu = () => {
        setIsOpen(!isOpen)
    }

    const closeMenu = () => setIsOpen(false)

    // The browser's Back and Forward buttons change the page without using the menu
    const currentPath = useContext(PathContext)
    useEffect(closeMenu, [currentPath])

    useEffect(() => {
        // prevent scrolling when mobile nav is open
        document.body.classList.toggle("navigation-mobile-menu__no-scroll", isOpen)
    }, [isOpen])

    return (
        <div className="navigation-wrapper__mobile">
            <nav className="navigation-main navigation-mobile">
                <div className="navigation-mobile-bar">
                    <Link to="/" aria-label="Hongsen Yang" onClick={closeMenu}>
                        <Logo className="logo" aria-hidden="true" />
                    </Link>
                    <button
                        aria-expanded={isOpen}
                        aria-label="Menu"
                        className="navigation-mobile-menu__button"
                        disabled={!isReady}
                        onClick={toggleMenu}
                    >
                        {!isOpen ? (
                            <Hamburger className="icon" aria-hidden="true" />
                        ) : (
                            <Cross className="icon" aria-hidden="true" />
                        )}
                    </button>
                </div>

                <div
                    className={`navigation-mobile-menu ${isOpen ? "navigation-mobile-menu__open" : ""}`}
                >
                    <ul className="navigation-mobile-menu__list">
                        <NavItem
                            path={"/"}
                            pathName={"Home"}
                            isMobile={true}
                            callbackFn={closeMenu}
                        />

                        <NavItem
                            path={"/travel"}
                            pathName={"Travel"}
                            isMobile={true}
                            callbackFn={closeMenu}
                        >
                            {renderDropdownItems(pagesByType.get("travel"), true, closeMenu)}
                        </NavItem>

                        <NavItem
                            path={"/design"}
                            pathName={"Design"}
                            isMobile={true}
                            callbackFn={closeMenu}
                        >
                            {renderDropdownItems(pagesByType.get("design"), true, closeMenu)}
                        </NavItem>

                        <NavItem
                            path={"/about"}
                            pathName={"About"}
                            isMobile={true}
                            callbackFn={closeMenu}
                        />
                    </ul>
                </div>
            </nav>
        </div>
    )
}

const Navigation = () => {
    const data = useStaticQuery(graphql`
        query {
            allMarkdownRemark(
                sort: [{ frontmatter: { order: ASC } }, { frontmatter: { date: ASC } }]
            ) {
                nodes {
                    fields {
                        slug
                        type
                        isSubAlbum
                    }
                    frontmatter {
                        title
                        subAlbumTitle
                    }
                }
            }
        }
    `)

    const pages = data.allMarkdownRemark.nodes
    const pagesByType = sortPagesByType(pages)

    return (
        <Container>
            {NavDesktop(pagesByType)}
            {NavMobile(pagesByType)}
        </Container>
    )
}

export default Navigation
