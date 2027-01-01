/**
 * @author WMXPY
 * @package Root
 * @namespace Workspace
 * @description .pnpmfile
 */

// The OpenAPI CLI needs its own TypeScript 5 compiler. SDK builds use TypeScript 6.
exports.hooks = {
    readPackage(pkg) {
        if (pkg.name === "openapi-typescript" && pkg.version === "7.13.0") {
            pkg.dependencies.typescript = "5.9.3";
            delete pkg.peerDependencies.typescript;
        }
        return pkg;
    },
};
