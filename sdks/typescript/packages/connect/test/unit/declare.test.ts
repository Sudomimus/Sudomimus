/**
 * @author WMXPY
 * @package Connect
 * @namespace Test_Unit
 * @description Declare.test
 */

import {
    AUTHENTICATION_METHOD,
    REALIZE_CONSTRAINT_TYPE,
    RETURN_METHOD,
} from "../../src/declare";

describe("Connect schema-derived types", () => {

    it("exposes the public enum values", () => {

        expect(AUTHENTICATION_METHOD.PASSKEY_USERNAMELESS).toBe("PASSKEY_USERNAMELESS");
        expect(AUTHENTICATION_METHOD.PASSKEY_REASONED).toBe("PASSKEY_REASONED");
        expect(AUTHENTICATION_METHOD.EMAIL_VERIFICATION).toBe("EMAIL_VERIFICATION");
        expect(REALIZE_CONSTRAINT_TYPE.EMAIL).toBe("EMAIL");
        expect(RETURN_METHOD.CALLBACK).toBe("CALLBACK");
        expect(RETURN_METHOD.STATUS_POLL).toBe("STATUS_POLL");
        expect(RETURN_METHOD.REVEAL).toBe("REVEAL");
    });
});
