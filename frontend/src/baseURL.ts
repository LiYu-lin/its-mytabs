/**
 * Shared backend base URL helper. Extracted from app.ts (M4) so that
 * non-DOM modules (e.g. the coach API client and its Node-run vitest tests)
 * can resolve the backend origin without importing app.ts's DOM side
 * effects (wake-lock listeners, socket.io, ...).
 */

/**
 * Get the base URL
 * Mainly used for dev, because the backend and the frontend are in different ports.
 * @returns Base URL
 */
export function getBaseURL(): string {
    const env = process.env.NODE_ENV;
    if (env === "development") {
        return location.protocol + "//" + location.hostname + ":47777";
    } else {
        return "";
    }
}

export const baseURL = getBaseURL();
