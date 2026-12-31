/**
 * @author WMXPY
 * @package Scripts
 * @namespace Scripts_Test
 * @description Device Runtime.test
 */

import assert from "node:assert/strict";
import { isBuiltin, registerHooks } from "node:module";
import test from "node:test";

test("the compiled Device entry loads without Node built-ins", async (t) => {
    const hooks = registerHooks({
        resolve(specifier, context, next) {
            assert.ok(!isBuiltin(specifier), `Device loads ${specifier} from ${context.parentURL}`);
            return next(specifier, context);
        },
    });
    t.after(() => hooks.deregister());
    await import(new URL("../../packages/device/dist/index.js", import.meta.url).href);
});
