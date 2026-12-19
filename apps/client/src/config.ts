import { ECHO_ROOM_CODE } from "@campus/shared";

// Set in apps/client/.env.local (see .env.example). Defaults target `pnpm --filter @campus/worker dev`.
const env = import.meta.env as Record<string, string | undefined>;
export const API_BASE = env.VITE_API_BASE ?? "http://127.0.0.1:8787";
export const WS_BASE = env.VITE_WS_BASE ?? API_BASE.replace(/^http/, "ws");
export const roomWsUrl = (code: string) => `${WS_BASE}/api/rooms/${code.toUpperCase()}/ws`;
export { ECHO_ROOM_CODE };
