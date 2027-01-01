import React from "react"

import NotFoundPage from "../components/NotFoundPage"
import Seo from "../components/SEO"

const errorPage = () => <NotFoundPage />

export default errorPage

export const Head = () => <Seo title={"404: Not Found"} hasUrl={false} />
