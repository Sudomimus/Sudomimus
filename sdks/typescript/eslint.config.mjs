/**
 * @author WMXPY
 * @package Root
 * @namespace Workspace
 * @description Eslint.config
 */

import stylistic from "@stylistic/eslint-plugin";
import typescriptEslint from "@typescript-eslint/eslint-plugin";
import typescriptParser from "@typescript-eslint/parser";

// Keep trailing commas and semicolons scoped to JavaScript syntax.
function javascriptRule(rule) {
    return {
        ...rule,
        create(context) {
            const listeners = rule.create(context);
            return Object.fromEntries(Object.entries(listeners).filter(([node]) =>
                !node.startsWith("TS") && node !== "AccessorProperty"));
        },
    };
}

const formatting = {
    ...stylistic,
    rules: {
        ...stylistic.rules,
        "comma-dangle": javascriptRule(stylistic.rules["comma-dangle"]),
        semi: javascriptRule(stylistic.rules.semi),
    },
};

export default [
    {
        files: ["packages/*/src/**/*.ts"],
        ignores: ["packages/*/src/_generated/**"],
        languageOptions: {
            parser: typescriptParser,
            parserOptions: {
                sourceType: "module",
            },
        },
        plugins: {
            "@stylistic": formatting,
            "@typescript-eslint": typescriptEslint,
        },
        rules: {
            "@typescript-eslint/no-explicit-any": "off",
            "@typescript-eslint/no-unused-vars": [
                "error",
                {
                    argsIgnorePattern: "^_",
                },
            ],
            "@stylistic/comma-dangle": [
                "error",
                {
                    arrays: "always-multiline",
                    objects: "always-multiline",
                    functions: "always-multiline",
                    imports: "always-multiline",
                    exports: "always-multiline",
                    importAttributes: "ignore",
                    dynamicImports: "ignore",
                },
            ],
            "@stylistic/quotes": [
                "error",
                "double",
                {
                    avoidEscape: true,
                },
            ],
            "@stylistic/semi": [
                "error",
                "always",
            ],
        },
    },
];
