/**
 * @author WMXPY
 * @package Device
 * @namespace Root
 * @description Receipts
 */

import type { DeviceAuthorizeResponse } from "./declare.js";

export function assertPollable(response: DeviceAuthorizeResponse | null): asserts response is DeviceAuthorizeResponse {
    if (
        typeof response?.deviceCode !== "string" ||
        !response.deviceCode.trim() ||
        !Number.isInteger(response.expiresIn) ||
        response.expiresIn <= 0 ||
        !Number.isInteger(response.interval) ||
        response.interval <= 0
    ) {
        throw new TypeError("Invalid device authorization response.");
    }
}

// Keep local timing out of the wire response and release it with the response.
export const authorizationReceipts = new WeakMap<DeviceAuthorizeResponse, number>();
