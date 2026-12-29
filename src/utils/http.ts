import { getVersion } from "@tauri-apps/api/app";

const APP_NAME = "ChessCoach";

let userAgent = APP_NAME;

export async function initUserAgent(): Promise<void> {
    try {
        const version = await getVersion();
        userAgent = `${APP_NAME}/${version}`;
    } catch {
        userAgent = APP_NAME;
    }
}

export function apiHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
        "User-Agent": userAgent,
        ...extra,
    };
}
