import type { ClientMessage, HitResultMessage, StateMessage } from '@campus/shared'

export type { ClientMessage }
export interface LatLng { lat: number; lng: number }
export interface Fix extends LatLng { acc: number }

export interface Mate extends LatLng { id: string; name: string; hp: number; alive: boolean }
export interface RevealCircle extends LatLng {
  id: string; kind: 'hider_ping' | 'finder_radar'; radiusM: number; expiresAt: number; ghostUntil: number
}
export type Phase = 'LOBBY' | 'COUNTDOWN' | 'HIDE' | 'HUNT' | 'OVERTIME' | 'PAUSED' | 'ENDED'
export interface MatchStat { id: string; name: string; role: string; team: string; kills: number; deaths: number; shots: number; hits: number; damage: number; survivedSec: number }

/**
 * Server -> client gameplay events. STATE and HIT_RESULT are real (validated by @campus/shared); the rest are shaped like
 * Account C's PLANNED messages, are NOT in the protocol yet, and are produced only by the offline MockTransport.
 * TODO(protocol v0.2): replace with the schemas from @campus/shared and validate with parseServerMessage.
 */
export type GameEvent =
  | { t: 'PHASE'; phase: Phase; endsAt: number | null; serverTs: number; pausedFrom?: string; reason?: string }
  | StateMessage // real, validated message (CHANGE-001): both weapons, items, teammates, zone flags
  | { t: 'REVEAL'; circles: RevealCircle[] }
  | HitResultMessage // real, validated message (carries mode: "ai" | "manual")
  | { t: 'DAMAGE'; dmg: number; hp: number; shooterBearing: number; shooterName: string }
  | { t: 'KILL_FEED'; victimId: string; victimName: string; killerId: string | null; killerName: string | null; weapon: string; head: boolean; ts: number }
  | { t: 'ELIMINATED'; victimId: string; killerName: string | null; reason: 'SHOT' | 'OUT_OF_BOUNDS' | 'DISCONNECT' | 'KICKED'; respawnAt: number | null }
  | { t: 'ITEM_RECEIVED'; item: 'health_kit' | 'ammo_pack'; fromPlayerId: string; fromName: string }
  | { t: 'ZONE_WARN'; zoneType: 'restricted' | 'start' | 'shrink'; graceMs: number; endsAt: number }
  | { t: 'MATCH_END'; winner: string; reason: string; stats: MatchStat[] }

/** Client -> server messages that are planned (C) or requested (A) but not in @campus/shared yet. Never sent to the real Worker. */
export type PendingClientMsg =
  | { t: 'POS'; lat: number; lng: number; acc: number; heading: number; spd: number; ts: number; hidden?: boolean }
  | { t: 'RELOAD'; seq: number }
  | { t: 'USE_ITEM'; seq: number; item: 'health_kit' | 'ammo_pack' }
  | { t: 'PICKUP'; seq: number; nodeId: string }
