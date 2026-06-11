/**
 * Kraken Futures API authentication (v3, post-Feb-2024 flow).
 *
 * Authent = base64( HMAC-SHA512( base64decode(secret), SHA256(postData + nonce + endpointPath) ) )
 *
 * - postData: query/body params as "a=1&b=2" (raw, NOT url-decoded — current flow)
 * - endpointPath: path AFTER the host, e.g. "/derivatives/api/v3/openpositions"
 *   stripped of the "/derivatives" prefix → "/api/v3/openpositions"
 *
 * Pure functions only. The secret enters, a signature leaves. Nothing is logged.
 */

import { createHash, createHmac } from "crypto";

const DERIVATIVES_PREFIX = "/derivatives";

export function buildAuthent(
  apiSecretB64: string,
  endpointPath: string,
  postData: string = "",
  nonce: string = ""
): string {
  const path = endpointPath.startsWith(DERIVATIVES_PREFIX)
    ? endpointPath.slice(DERIVATIVES_PREFIX.length)
    : endpointPath;

  const message = postData + nonce + path;
  const hash = createHash("sha256").update(message, "utf8").digest();
  const secret = Buffer.from(apiSecretB64, "base64");
  return createHmac("sha512", secret).update(hash).digest("base64");
}

export interface KrakenAuthHeaders {
  APIKey: string;
  Authent: string;
  Nonce?: string;
}

export function buildAuthHeaders(
  apiKey: string,
  apiSecretB64: string,
  endpointPath: string,
  postData: string = "",
  withNonce: boolean = true
): KrakenAuthHeaders {
  const nonce = withNonce ? Date.now().toString() : "";
  const headers: KrakenAuthHeaders = {
    APIKey: apiKey,
    Authent: buildAuthent(apiSecretB64, endpointPath, postData, nonce),
  };
  if (withNonce) headers.Nonce = nonce;
  return headers;
}
