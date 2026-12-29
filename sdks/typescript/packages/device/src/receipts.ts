/**
 * @author WMXPY
 * @package Device
 * @namespace Root
 * @description Receipts
 */

import type { DeviceAuthorizeResponse } from "./declare.js";

// Keep local timing out of the wire response and release it with the response.
export const authorizationReceipts = new WeakMap<DeviceAuthorizeResponse, number>();
