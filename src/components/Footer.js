import React, { useState, useEffect } from "react"
import { useStaticQuery, graphql } from "gatsby"

import Container from "./Container"
import { Instagram } from "./SocialLinks"
import "../styles/components/footer.scss"

const Footer = () => {
    const { site } = useStaticQuery(graphql`
        query {
            site {
                buildTime(formatString: "YYYY")
            }
        }
    `)

    // React needs the first render to match the built page, so start with the year of the build
    const [year, setYear] = useState(site.buildTime)

    useEffect(() => setYear(new Date().getFullYear()), [])

    return (
        <footer className="footer">
            <Container>
                <div className="footer-social">
                    <Instagram />
                </div>
                <div className={"footer-copyright"}>Copyright Hongsen Yang {year}.</div>
            </Container>
        </footer>
    )
}

export default Footer
