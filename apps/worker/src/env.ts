import type { MatchRoom } from "./matchRoom.js";

export interface Env {
  MATCH_ROOM: DurableObjectNamespace<MatchRoom>;
  ALLOWED_ORIGINS?: string;
  LEADERBOARD_ALLOWED_ORIGINS?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}
