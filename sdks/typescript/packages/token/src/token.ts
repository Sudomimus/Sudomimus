/**
 * @author WMXPY
 * @package Token
 * @namespace Root
 * @description Token
 */

import { decodeBase64Url, verifyApplicationSignature, type ApplicationSigningJwk } from "./signing.js";

const parseObject = (segment: string): Record<string, unknown> | null => {

    const bytes = decodeBase64Url(segment);
    if (bytes === null) {

        return null;
    }
    try {

        const value: unknown = JSON.parse(bytes.toString("utf8"));
        return typeof value === "object" && value !== null && !Array.isArray(value)
            ? value as Record<string, unknown>
            : null;
    } catch {

        return null;
    }
};

export class ApplicationToken<
    Header extends Record<string, unknown>,
    Body extends { readonly exp: number },
> {

    public readonly rawToken: string;
    public readonly signingInput: Buffer;
    public readonly signature: Buffer;
    public readonly header: Header;
    public readonly body: Body;

    public constructor(
        rawToken: string,
        signingInput: Buffer,
        signature: Buffer,
        header: Header,
        body: Body,
    ) {

        this.rawToken = rawToken;
        this.signingInput = signingInput;
        this.signature = signature;
        this.header = header;
        this.body = body;
    }

    public static parse(jwt: string): ApplicationToken<Record<string, unknown>, Record<string, unknown> & { exp: number }> | null {

        const segments = jwt.split(".");

        if (segments.length !== 3) {

            return null;
        }

        const header = parseObject(segments[0]);
        const body = parseObject(segments[1]);
        const signature = decodeBase64Url(segments[2]);
        if (header === null || body === null || signature === null) {

            return null;
        }
        return new ApplicationToken(
            jwt,
            Buffer.from(`${segments[0]}.${segments[1]}`, "ascii"),
            signature,
            header,
            body as Record<string, unknown> & { exp: number },
        );
    }

    public verifySignature(publicKey: string | ApplicationSigningJwk): boolean {

        const input = Buffer.from(this.signingInput);
        const separator = input.indexOf(0x2e);
        if (separator < 1) {

            return false;
        }
        const protectedHeader = parseObject(input.toString("latin1", 0, separator));
        return protectedHeader !== null
            && typeof protectedHeader.kid === "string" && protectedHeader.kid.length > 0
            && protectedHeader.kid === this.header.kid && protectedHeader.alg === this.header.alg
            && verifyApplicationSignature(protectedHeader, publicKey, input, this.signature);
    }

    public verifyExpiration(now: Date = new Date()): boolean {

        return Number.isInteger(this.body.exp) && this.body.exp * 1000 > now.getTime();
    }
}
