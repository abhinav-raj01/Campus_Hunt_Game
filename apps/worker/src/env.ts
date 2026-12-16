import type { MatchRoom } from "./matchRoom.js";

export interface Env {
  MATCH_ROOM: DurableObjectNamespace<MatchRoom>;
  ALLOWED_ORIGINS?: string;
}
