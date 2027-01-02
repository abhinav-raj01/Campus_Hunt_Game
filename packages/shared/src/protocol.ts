import { z } from "zod";
import { BALANCE, WeaponFireModeSchema, WeaponKeySchema } from "./balance.js";

export const PROTOCOL_VERSION = 1 as const;
export const ECHO_ROOM_CODE = "ECHO00" as const;
export const ROOM_CODE_LENGTH = 6 as const;
export const ROOM_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ" as const;

export const ERROR_CODES = [
  "BAD_VERSION",
  "ROOM_NOT_FOUND",
  "ROOM_FULL",
  "BAD_MESSAGE",
  "KICKED",
  "RATE_LIMIT",
  "NOT_ENOUGH_PLAYERS",
  "FORBIDDEN",
  "INVALID_STATE",
] as const;

export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const CLOSE_CODES = {
  BAD_VERSION: 4001,
  ROOM_NOT_FOUND: 4002,
  ROOM_FULL: 4003,
  BAD_MESSAGE: 4004,
  KICKED: 4005,
  RATE_LIMIT: 4006,
} as const;

export type CloseErrorCode = keyof typeof CLOSE_CODES;

export const GameModeSchema = z.enum(["hide_seek", "team_battle", "solo"]);
export type GameMode = z.infer<typeof GameModeSchema>;

export const CreateRoomBodySchema = z
  .object({
    mode: GameModeSchema.optional(),
    scope: z.string().min(1).optional(),
    mapId: z.string().min(1).optional(),
    testMatch: z.boolean().optional(),
    allowManualAim: z.boolean().optional(),
    hideSec: z.number().int().nonnegative().optional(),
    huntSec: z.number().int().positive().optional(),
    durationSec: z.number().int().positive().optional(),
    revealEverySec: z.number().int().positive().optional(),
  })
  .optional();
export type CreateRoomBody = z.infer<typeof CreateRoomBodySchema>;

export function parseCreateRoomBody(raw: unknown) {
  return CreateRoomBodySchema.safeParse(raw);
}

export const MatchPhaseSchema = z.enum([
  "LOBBY",
  "COUNTDOWN",
  "HIDE",
  "HUNT",
  "OVERTIME",
  "PAUSED",
  "ENDED",
]);
export type MatchPhase = z.infer<typeof MatchPhaseSchema>;

export const ActiveMatchPhaseSchema = z.enum(["COUNTDOWN", "HIDE", "HUNT", "OVERTIME"]);
export type ActiveMatchPhase = z.infer<typeof ActiveMatchPhaseSchema>;

export const ZoneTypeSchema = z.enum(["start", "hide", "battle", "safe", "restricted"]);
export type ProtocolZoneType = z.infer<typeof ZoneTypeSchema>;

export const PlayerStatusSchema = z.enum(["ACTIVE", "AWAY", "OUT"]);
export type PlayerStatus = z.infer<typeof PlayerStatusSchema>;

export const RoleSchema = z.enum(["finder", "hider", "free"]);
export type PlayerRole = z.infer<typeof RoleSchema>;

export const TeamSchema = z.enum(["finder", "hider", "red", "blue", "solo"]);
export type PlayerTeam = z.infer<typeof TeamSchema>;

export const PosSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  acc: z.number().finite().nonnegative(),
  spd: z.number().finite().nonnegative(),
});
export type Pos = z.infer<typeof PosSchema>;

export const RoomConfigSchema = z.object({
  mode: GameModeSchema,
  scope: z.string().min(1),
  mapId: z.string().min(1),
  findersCount: z
    .number()
    .int()
    .min(BALANCE.match.hideSeekFinderRange[0])
    .max(BALANCE.match.hideSeekFinderRange[1])
    .optional(),
  durationSec: z.number().int().positive().optional(),
  hideSec: z.number().int().nonnegative(),
  huntSec: z.number().int().positive(),
  revealEverySec: z.number().int().positive().max(BALANCE.reveal.everySecRange[1]),
  hiderSeesFinders: z.boolean(),
  allowManualAim: z.boolean().default(true),
  testMatch: z.boolean().default(false),
});
export type RoomConfig = z.infer<typeof RoomConfigSchema>;

/**
 * Validate RoomConfig against mode-specific ranges in balance.json (R-95, R-96, R-99).
 * Returns null if valid, or a descriptive error reason string if invalid.
 */
export function validateRoomConfigRanges(config: RoomConfig): string | null {
  const {
    hideSecMin: testHideMin,
    revealEverySecMin: testRevealMin,
    huntSecMin: testHuntMin,
  } = BALANCE.testMatch;

  const minReveal = config.testMatch ? testRevealMin : BALANCE.reveal.everySecRange[0];
  const maxReveal = BALANCE.reveal.everySecRange[1];
  if (config.revealEverySec < minReveal || config.revealEverySec > maxReveal) {
    return `revealEverySec must be between ${minReveal} and ${maxReveal}`;
  }

  if (config.mode === "hide_seek") {
    const minHide = config.testMatch ? testHideMin : BALANCE.match.hideSec;
    const maxHide = Math.max(BALANCE.match.hideSec, 600);
    if (config.hideSec < minHide || config.hideSec > maxHide) {
      return `hide_seek hideSec must be between ${minHide} and ${maxHide}`;
    }

    const [normMinH, maxH] = BALANCE.match.huntSecRange;
    const minH = config.testMatch ? Math.min(normMinH, testHuntMin) : normMinH;
    if (config.huntSec < minH || config.huntSec > maxH) {
      return `hide_seek huntSec must be between ${minH} and ${maxH}`;
    }
    if (
      config.durationSec !== undefined &&
      (config.durationSec < minH || config.durationSec > maxH)
    ) {
      return `hide_seek durationSec must be between ${minH} and ${maxH}`;
    }
  } else if (config.mode === "team_battle") {
    const [normMinD, maxD] = BALANCE.modes.team_battle.durationSecRange;
    const minD = config.testMatch ? Math.min(normMinD, testHuntMin) : normMinD;
    const effective = config.durationSec ?? BALANCE.modes.team_battle.durationSec;
    if (effective < minD || effective > maxD) {
      return `team_battle durationSec must be between ${minD} and ${maxD}`;
    }
  } else if (config.mode === "solo") {
    const [normMinD, maxD] = BALANCE.modes.solo.durationSecRange;
    const minD = config.testMatch ? Math.min(normMinD, testHuntMin) : normMinD;
    const effective = config.durationSec ?? BALANCE.modes.solo.durationSec;
    if (effective < minD || effective > maxD) {
      return `solo durationSec must be between ${minD} and ${maxD}`;
    }
  }
  return null;
}

// ------------------------- Client -> Server -------------------------

export const HelloMessageSchema = z.object({
  t: z.literal("HELLO"),
  pv: z.number().int().positive(),
  playerId: z.string().uuid(),
  name: z.string().trim().min(1).max(24),
  token: z.string().min(1).nullable(),
  clientTs: z.number().finite(),
});
export type HelloMessage = z.infer<typeof HelloMessageSchema>;

export const PingMessageSchema = z.object({
  t: z.literal("PING"),
  id: z.number().int().nonnegative(),
  clientTs: z.number().finite(),
});
export type PingMessage = z.infer<typeof PingMessageSchema>;

export const EchoClientMessageSchema = z.object({
  t: z.literal("ECHO"),
  data: z.string().max(1024),
});
export type EchoClientMessage = z.infer<typeof EchoClientMessageSchema>;

export const ReadyMessageSchema = z.object({
  t: z.literal("READY"),
  ready: z.boolean(),
});
export type ReadyMessage = z.infer<typeof ReadyMessageSchema>;

export const AckRulesMessageSchema = z.object({
  t: z.literal("ACK_RULES"),
  clientTs: z.number().finite().optional(),
});
export type AckRulesMessage = z.infer<typeof AckRulesMessageSchema>;

export const SetSettingsMessageSchema = z.object({
  t: z.literal("SET_SETTINGS"),
  config: RoomConfigSchema,
});
export type SetSettingsMessage = z.infer<typeof SetSettingsMessageSchema>;

export const StartMatchMessageSchema = z.object({
  t: z.literal("START_MATCH"),
});
export type StartMatchMessage = z.infer<typeof StartMatchMessageSchema>;

export const HostCtrlMessageSchema = z
  .object({
    t: z.literal("HOST_CTRL"),
    action: z.enum(["pause", "resume", "kick", "end"]),
    playerId: z.string().uuid().optional(),
    reason: z.string().max(120).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.action === "kick" && !val.playerId) {
      ctx.addIssue({
        code: "custom",
        path: ["playerId"],
        message: "playerId is required when action is 'kick'",
      });
    }
  });
export type HostCtrlMessage = z.infer<typeof HostCtrlMessageSchema>;

export const ClientStatusMessageSchema = z.object({
  t: z.literal("CLIENT_STATUS"),
  ai: z.enum(["online", "offline"]).optional(),
  hidden: z.boolean().optional(),
});
export type ClientStatusMessage = z.infer<typeof ClientStatusMessageSchema>;

export const PosMessageSchema = z.object({
  t: z.literal("POS"),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  acc: z.number().finite().nonnegative(),
  heading: z.number().finite().min(0).max(360),
  spd: z.number().finite().nonnegative(),
  ts: z.number().finite(),
});
export type PosMessage = z.infer<typeof PosMessageSchema>;

export const FireClaimSchema = z.object({
  v: z.literal(1),
  ai: z.enum(["online", "offline"]).default("online"),
  hasTarget: z.boolean().default(false),
  head: z.boolean().default(false),
  estDistM: z.number().finite().nonnegative().optional(),
  conf: z.number().finite().min(0).max(1).default(0),
  bboxH: z.number().finite().min(0).max(1).default(0),
  ageMs: z.number().finite().nonnegative().default(0),
  zoom: z.number().finite().positive().optional(),
});
export type FireClaim = z.infer<typeof FireClaimSchema>;

export const FireMessageSchema = z.object({
  t: z.literal("FIRE"),
  seq: z.number().int().nonnegative(),
  ts: z.number().finite(),
  pos: PosSchema,
  heading: z.number().finite().min(0).max(360),
  claim: FireClaimSchema,
});
export type FireMessage = z.infer<typeof FireMessageSchema>;

export const SwapWeaponMessageSchema = z.object({
  t: z.literal("SWAP_WEAPON"),
  seq: z.number().int().nonnegative(),
  ts: z.number().finite(),
  to: WeaponKeySchema.optional(),
});
export type SwapWeaponMessage = z.infer<typeof SwapWeaponMessageSchema>;

export const ReloadMessageSchema = z.object({
  t: z.literal("RELOAD"),
  seq: z.number().int().nonnegative(),
  ts: z.number().finite().optional(),
});
export type ReloadMessage = z.infer<typeof ReloadMessageSchema>;

export const PickupMessageSchema = z.object({
  t: z.literal("PICKUP"),
  seq: z.number().int().nonnegative(),
  nodeId: z.string().min(1),
});
export type PickupMessage = z.infer<typeof PickupMessageSchema>;

export const UseItemMessageSchema = z.object({
  t: z.literal("USE_ITEM"),
  seq: z.number().int().nonnegative(),
  item: z.enum(["health_kit", "ammo_pack"]),
});
export type UseItemMessage = z.infer<typeof UseItemMessageSchema>;

export const PassItemMessageSchema = z.object({
  t: z.literal("PASS_ITEM"),
  seq: z.number().int().nonnegative(),
  item: z.enum(["health_kit", "ammo_pack"]),
  toPlayerId: z.string().uuid(),
  hint: z.object({
    score: z.number().finite().min(0).max(1),
    method: z.enum(["bearing+color", "manual"]),
  }),
});
export type PassItemMessage = z.infer<typeof PassItemMessageSchema>;

export const ClientMessageSchema = z.discriminatedUnion("t", [
  HelloMessageSchema,
  PingMessageSchema,
  EchoClientMessageSchema,
  ReadyMessageSchema,
  AckRulesMessageSchema,
  SetSettingsMessageSchema,
  StartMatchMessageSchema,
  HostCtrlMessageSchema,
  ClientStatusMessageSchema,
  PosMessageSchema,
  FireMessageSchema,
  SwapWeaponMessageSchema,
  ReloadMessageSchema,
  PickupMessageSchema,
  UseItemMessageSchema,
  PassItemMessageSchema,
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

// ------------------------- Server -> Client -------------------------

export const JoinOkMessageSchema = z.object({
  t: z.literal("JOIN_OK"),
  pv: z.literal(PROTOCOL_VERSION),
  roomCode: z.string().length(ROOM_CODE_LENGTH),
  you: z.object({
    id: z.string().uuid(),
    name: z.string().min(1),
    isHost: z.boolean(),
  }),
  token: z.string().min(1),
  serverTs: z.number().finite(),
  mapHash: z.string().min(1).nullable(),
  config: RoomConfigSchema.nullable(),
});
export type JoinOkMessage = z.infer<typeof JoinOkMessageSchema>;

export const ErrorMessageSchema = z.object({
  t: z.literal("ERROR"),
  code: ErrorCodeSchema,
  msg: z.string(),
});
export type ErrorMessage = z.infer<typeof ErrorMessageSchema>;

export const PongMessageSchema = z.object({
  t: z.literal("PONG"),
  id: z.number().int().nonnegative(),
  clientTs: z.number().finite(),
  serverTs: z.number().finite(),
});
export type PongMessage = z.infer<typeof PongMessageSchema>;

export const EchoServerMessageSchema = z.object({
  t: z.literal("ECHO"),
  data: z.string(),
  serverTs: z.number().finite(),
});
export type EchoServerMessage = z.infer<typeof EchoServerMessageSchema>;

export const LobbyPlayerViewSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  isHost: z.boolean(),
  ready: z.boolean(),
  rulesAck: z.boolean(),
  connected: z.boolean(),
  status: PlayerStatusSchema,
  aiOffline: z.boolean().optional(),
  gpsLost: z.boolean().optional(),
});
export type LobbyPlayerView = z.infer<typeof LobbyPlayerViewSchema>;

export const LobbyStateMessageSchema = z.object({
  t: z.literal("LOBBY_STATE"),
  roomCode: z.string().length(ROOM_CODE_LENGTH),
  hostId: z.string().uuid(),
  players: z.array(LobbyPlayerViewSchema),
  config: RoomConfigSchema,
  serverTs: z.number().finite(),
});
export type LobbyStateMessage = z.infer<typeof LobbyStateMessageSchema>;

export const PhaseMessageSchema = z.object({
  t: z.literal("PHASE"),
  phase: MatchPhaseSchema,
  endsAt: z.number().finite().nullable(),
  nextRevealAt: z.number().finite().nullable().optional(),
  serverTs: z.number().finite(),
  pausedFrom: ActiveMatchPhaseSchema.optional(),
  by: z.string().min(1).optional(),
  reason: z.string().optional(),
  pausedAt: z.number().finite().optional(),
  ackCount: z.number().int().nonnegative().optional(),
  playerCount: z.number().int().nonnegative().optional(),
  waitingForAck: z.array(z.string().uuid()).optional(),
});
export type PhaseMessage = z.infer<typeof PhaseMessageSchema>;

export const StateWeaponSchema = z.object({
  slot: z.union([z.literal(1), z.literal(2)]),
  id: WeaponKeySchema,
  fireMode: WeaponFireModeSchema.optional(),
  mag: z.number().int().nonnegative(),
  reserve: z.number().int().nonnegative(),
  reloading: z.boolean(),
  reloadEndsAt: z.number().finite().nullable().optional(),
  swapUntil: z.number().finite(),
});
export type StateWeapon = z.infer<typeof StateWeaponSchema>;

export const StateOtherWeaponSchema = z.object({
  id: WeaponKeySchema,
  mag: z.number().int().nonnegative(),
  reserve: z.number().int().nonnegative(),
});
export type StateOtherWeapon = z.infer<typeof StateOtherWeaponSchema>;

export const StateScoreSchema = z.object({
  kills: z.number().int().nonnegative(),
  deaths: z.number().int().nonnegative(),
  teamKills: z.record(z.string(), z.number().int().nonnegative()).optional(),
  alive: z
    .object({
      finders: z.number().int().nonnegative(),
      hiders: z.number().int().nonnegative(),
    })
    .optional(),
  leaderKills: z.number().int().nonnegative().optional(),
});
export type StateScore = z.infer<typeof StateScoreSchema>;

export const HostPlayerAlertSchema = z.object({
  playerId: z.string().uuid(),
  name: z.string().min(1),
  status: PlayerStatusSchema,
  aiOffline: z.boolean(),
  gpsLost: z.boolean(),
  antiCheatFlag: z.string().optional(),
});
export type HostPlayerAlert = z.infer<typeof HostPlayerAlertSchema>;

export const SpectatePlayerSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  role: RoleSchema,
  team: TeamSchema,
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  hp: z.number().int().min(0).max(100),
  alive: z.boolean(),
});
export type SpectatePlayer = z.infer<typeof SpectatePlayerSchema>;

export const StateMessageSchema = z.object({
  t: z.literal("STATE"),
  hp: z.number().int().min(0).max(100),
  alive: z.boolean(),
  weapon: StateWeaponSchema,
  other: StateOtherWeaponSchema,
  score: StateScoreSchema.optional(),
  items: z.object({
    health_kit: z.number().int().nonnegative(),
    ammo_pack: z.number().int().nonnegative(),
  }),
  posRateMs: z.number().int().positive(),
  nextRevealAt: z.number().finite().nullable().optional(),
  zoneFlags: z.object({
    currentZoneType: ZoneTypeSchema.nullable(),
    inGrace: z.boolean(),
    graceEndsAt: z.number().finite().nullable(),
  }),
  role: RoleSchema.optional(),
  team: TeamSchema.optional(),
  teammates: z.array(
    z.object({
      id: z.string().uuid(),
      name: z.string().min(1),
      lat: z.number().finite().min(-90).max(90),
      lng: z.number().finite().min(-180).max(180),
      alive: z.boolean(),
      hp: z.number().int().min(0).max(100),
    }),
  ),
  shrinkCircle: z
    .object({
      lat: z.number().finite().min(-90).max(90),
      lng: z.number().finite().min(-180).max(180),
      radiusM: z.number().positive(),
      nextShrinkAt: z.number().finite().nullable(),
    })
    .optional(),
  hostAlerts: z.array(HostPlayerAlertSchema).optional(),
  spectatePlayers: z.array(SpectatePlayerSchema).optional(),
  serverTs: z.number().finite(),
});
export type StateMessage = z.infer<typeof StateMessageSchema>;

export const RevealCircleSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["hider_ping", "finder_radar"]),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  radiusM: z.number().positive(),
  expiresAt: z.number().finite(),
  ghostUntil: z.number().finite(),
});
export type RevealCircle = z.infer<typeof RevealCircleSchema>;

export const RevealMessageSchema = z.object({
  t: z.literal("REVEAL"),
  circles: z.array(RevealCircleSchema),
  serverTs: z.number().finite(),
});
export type RevealMessage = z.infer<typeof RevealMessageSchema>;

export const ZoneWarnMessageSchema = z.object({
  t: z.literal("ZONE_WARN"),
  zoneType: z.enum(["restricted", "start", "shrink"]),
  graceMs: z.number().int().nonnegative(),
  endsAt: z.number().finite(),
});
export type ZoneWarnMessage = z.infer<typeof ZoneWarnMessageSchema>;

export const HitResultMessageSchema = z
  .object({
    t: z.literal("HIT_RESULT"),
    seq: z.number().int().nonnegative(),
    outcome: z.enum(["hit", "miss", "rejected"]),
    mode: z.enum(["ai", "manual"]),
    reason: z.string().min(1).optional(),
    dmg: z.number().int().nonnegative(),
    head: z.boolean(),
    kill: z.boolean(),
    targetId: z.string().uuid().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.outcome === "rejected" && !val.reason) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: "reason is required when outcome is 'rejected'",
      });
    }
  });
export type HitResultMessage = z.infer<typeof HitResultMessageSchema>;

export const DamageMessageSchema = z.object({
  t: z.literal("DAMAGE"),
  dmg: z.number().int().nonnegative(),
  hp: z.number().int().min(0).max(100),
  shooterBearing: z.number().finite().min(0).max(360),
  shooterName: z.string().min(1),
});
export type DamageMessage = z.infer<typeof DamageMessageSchema>;

export const KillFeedMessageSchema = z.object({
  t: z.literal("KILL_FEED"),
  victimId: z.string().uuid(),
  victimName: z.string().min(1),
  killerId: z.string().uuid().nullable(),
  killerName: z.string().min(1).nullable(),
  weapon: WeaponKeySchema,
  head: z.boolean(),
  ts: z.number().finite(),
});
export type KillFeedMessage = z.infer<typeof KillFeedMessageSchema>;

export const EliminatedMessageSchema = z.object({
  t: z.literal("ELIMINATED"),
  victimId: z.string().uuid(),
  killerName: z.string().min(1).nullable(),
  reason: z.enum(["SHOT", "OUT_OF_BOUNDS", "DISCONNECT", "KICKED"]),
  respawnAt: z.number().finite().nullable(),
  weapon: WeaponKeySchema.optional(),
  head: z.boolean().optional(),
  distanceM: z.number().finite().nonnegative().optional(),
});
export type EliminatedMessage = z.infer<typeof EliminatedMessageSchema>;

export const ItemReceivedMessageSchema = z.object({
  t: z.literal("ITEM_RECEIVED"),
  item: z.enum(["health_kit", "ammo_pack"]),
  fromPlayerId: z.string().uuid(),
  fromName: z.string().min(1),
});
export type ItemReceivedMessage = z.infer<typeof ItemReceivedMessageSchema>;

export const MatchEndPlayerStatSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  role: RoleSchema,
  team: TeamSchema,
  kills: z.number().int().nonnegative(),
  deaths: z.number().int().nonnegative(),
  shots: z.number().int().nonnegative(),
  hits: z.number().int().nonnegative(),
  damage: z.number().int().nonnegative(),
  survivedSeconds: z.number().int().nonnegative(),
});
export type MatchEndPlayerStat = z.infer<typeof MatchEndPlayerStatSchema>;

export const MatchEndMessageSchema = z.object({
  t: z.literal("MATCH_END"),
  reason: z.string().min(1),
  winner: z.string().min(1),
  testMatch: z.boolean(),
  stats: z.array(MatchEndPlayerStatSchema),
  serverTs: z.number().finite(),
});
export type MatchEndMessage = z.infer<typeof MatchEndMessageSchema>;

export const ServerMessageSchema = z.discriminatedUnion("t", [
  JoinOkMessageSchema,
  ErrorMessageSchema,
  PongMessageSchema,
  EchoServerMessageSchema,
  LobbyStateMessageSchema,
  PhaseMessageSchema,
  StateMessageSchema,
  RevealMessageSchema,
  ZoneWarnMessageSchema,
  HitResultMessageSchema,
  DamageMessageSchema,
  KillFeedMessageSchema,
  EliminatedMessageSchema,
  ItemReceivedMessageSchema,
  MatchEndMessageSchema,
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

/** Parse an incoming client WebSocket payload with Zod validation. */
export function parseClientMessage(raw: unknown) {
  return ClientMessageSchema.safeParse(raw);
}

/** Parse an incoming server WebSocket payload with Zod validation. */
export function parseServerMessage(raw: unknown) {
  return ServerMessageSchema.safeParse(raw);
}

/** Map a connection-fatal ErrorCode to its WebSocket close code (4001..4006). */
export function closeCodeForError(code: CloseErrorCode): number {
  return CLOSE_CODES[code];
}
