/**
 * @author WMXPY
 * @package Device
 * @namespace Workspace
 * @description Jest.config
 */

/** @type {import("jest").Config} */
module.exports = {
    preset: "ts-jest",
    testEnvironment: "node",
    verbose: true,
    testMatch: ["<rootDir>/test/**/*.test.ts"],
    moduleNameMapper: {
        "^@sudomimus/session/public-client$": "<rootDir>/../session/src/public-client.ts",
        "^(\\.{1,2}/.*)\\.js$": "$1",
    },
    collectCoverageFrom: ["src/**/*.ts", "!src/_generated/**"],
    coverageReporters: ["json", "text-summary"],
};
