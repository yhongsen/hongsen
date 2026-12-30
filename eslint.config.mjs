// `gatsby develop` doesn't use this file. It shows Gatsby's own warnings, using the
// ESLint 7 that's installed with Gatsby. Don't add an .eslintrc file, or "eslintConfig"
// in package.json: Gatsby would turn off most of its warnings.
//
// Keep ESLint on version 9 until eslint-plugin-react and eslint-plugin-jsx-a11y
// support version 10.
import { fileURLToPath } from "node:url"
import { includeIgnoreFile } from "@eslint/compat"
import js from "@eslint/js"
import prettier from "eslint-config-prettier/flat"
import jsxA11y from "eslint-plugin-jsx-a11y"
import react from "eslint-plugin-react"
import reactHooks from "eslint-plugin-react-hooks"
import { defineConfig } from "eslint/config"
import globals from "globals"

export default defineConfig([
    // Includes .claude/worktrees, which holds whole copies of this repository
    includeIgnoreFile(fileURLToPath(new URL(".gitignore", import.meta.url))),
    {
        files: ["**/*.{js,jsx,mjs,cjs}"],
        extends: [
            js.configs.recommended,
            react.configs.flat.recommended,
            jsxA11y.flatConfigs.recommended,
        ],
        plugins: { "react-hooks": reactHooks },
        languageOptions: {
            ecmaVersion: 2021,
            // The site runs in the browser, and the gatsby-*.js files run in Node
            globals: { ...globals.browser, ...globals.node },
        },
        linterOptions: { reportUnusedDisableDirectives: true },
        rules: {
            // The plugin's recommended set also has rules for the React Compiler,
            // which this site doesn't use
            "react-hooks/rules-of-hooks": "error",
            "react-hooks/exhaustive-deps": "warn",
            // Allow quotes and apostrophes in text. The others are usually typos.
            "react/no-unescaped-entities": ["error", { forbid: [">", "}"] }],
        },
        settings: { react: { version: "detect" } },
    },
    // Must be last. Turns off the rules that overlap with Prettier.
    prettier,
])
