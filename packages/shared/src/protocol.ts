import { z } from "zod";
import { WeaponKeySchema } from "./balance.js";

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
} as const satisfies Record<ErrorCode, number>;

export const PosSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  acc: z.number().finite().nonnegative(),
  spd: z.number().finite().nonnegative(),
});
export type Pos = z.infer<typeof PosSchema>;

export const RoomConfigSchema = z.object({
  mode: z.enum(["hide_seek", "team_battle", "solo"]),
  scope: z.string().min(1),
  mapId: z.string().min(1),
  findersCount: z.number().int().min(1).max(16).optional(),
  hideSec: z.number().int().nonnegative(),
  huntSec: z.number().int().positive(),
  revealEverySec: z.number().int().positive(),
  hiderSeesFinders: z.boolean(),
  allowManualAim: z.boolean().default(true),
});
export type RoomConfig = z.infer<typeof RoomConfigSchema>;

/**
 * Note: pv allows any positive integer here so version mismatches parse cleanly
 * and the server can reply with ERROR BAD_VERSION + close code 4001.
 */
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

export const FireClaimSchema = z.object({
  v: z.literal(1),
  ai: z.enum(["online", "offline"]).default("online"),
  hasTarget: z.boolean().default(false),
  head: z.boolean().default(false),
  estDistM: z.number().finite().nonnegative().optional(),
  conf: z.number().finite().min(0).max(1).default(0),
  bboxH: z.number().finite().min(0).max(1).default(0),
  ageMs: z.number().finite().nonnegative().default(0),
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
  FireMessageSchema,
  SwapWeaponMessageSchema,
  PassItemMessageSchema,
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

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

export const StateWeaponSchema = z.object({
  slot: z.union([z.literal(1), z.literal(2)]),
  id: WeaponKeySchema,
  mag: z.number().int().nonnegative(),
  reserve: z.number().int().nonnegative(),
  reloading: z.boolean(),
  swapUntil: z.number().finite(),
});
export type StateWeapon = z.infer<typeof StateWeaponSchema>;

export const StateOtherWeaponSchema = z.object({
  id: WeaponKeySchema,
  mag: z.number().int().nonnegative(),
  reserve: z.number().int().nonnegative(),
});
export type StateOtherWeapon = z.infer<typeof StateOtherWeaponSchema>;

export const StateMessageSchema = z.object({
  t: z.literal("STATE"),
  hp: z.number().int().min(0).max(100),
  alive: z.boolean(),
  weapon: StateWeaponSchema,
  other: StateOtherWeaponSchema,
  items: z.object({
    health_kit: z.number().int().nonnegative(),
    ammo_pack: z.number().int().nonnegative(),
  }),
  posRateMs: z.number().int().positive(),
  zoneFlags: z.object({
    currentZoneType: z.enum(["start", "hide", "battle", "safe", "restricted"]).nullable(),
    inGrace: z.boolean(),
    graceEndsAt: z.number().finite().nullable(),
  }),
  role: z.enum(["finder", "hider", "free"]).optional(),
  team: z.enum(["finder", "hider", "red", "blue", "solo"]).optional(),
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
  serverTs: z.number().finite(),
});
export type StateMessage = z.infer<typeof StateMessageSchema>;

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

export const ServerMessageSchema = z.discriminatedUnion("t", [
  JoinOkMessageSchema,
  ErrorMessageSchema,
  PongMessageSchema,
  EchoServerMessageSchema,
  StateMessageSchema,
  HitResultMessageSchema,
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

/** Map an ErrorCode to its WebSocket close code (4001..4006). */
export function closeCodeForError(code: ErrorCode): number {
  return CLOSE_CODES[code];
}
