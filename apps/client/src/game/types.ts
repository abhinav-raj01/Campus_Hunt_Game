import type {
  ClientMessage,
  DamageMessage,
  EliminatedMessage,
  HitResultMessage,
  ItemReceivedMessage,
  KillFeedMessage,
  LobbyStateMessage,
  MatchEndMessage,
  MatchEndPlayerStat,
  MatchPhase,
  PhaseMessage,
  RevealCircle,
  RevealMessage,
  StateMessage,
  ZoneWarnMessage,
} from "@campus/shared";

export type {
  ClientMessage,
  DamageMessage,
  EliminatedMessage,
  HitResultMessage,
  ItemReceivedMessage,
  KillFeedMessage,
  LobbyStateMessage,
  MatchEndMessage,
  MatchEndPlayerStat,
  PhaseMessage,
  RevealCircle,
  RevealMessage,
  StateMessage,
  ZoneWarnMessage,
};
export interface LatLng {
  lat: number;
  lng: number;
}
export interface Fix extends LatLng {
  acc: number;
}

export interface Mate extends LatLng {
  id: string;
  name: string;
  hp: number;
  alive: boolean;
}
export type Phase = MatchPhase;
export type MatchStat = MatchEndPlayerStat;

/** Server -> client gameplay events validated by @campus/shared (protocol v0.3). */
export type GameEvent =
  | LobbyStateMessage
  | PhaseMessage
  | StateMessage
  | RevealMessage
  | HitResultMessage
  | DamageMessage
  | KillFeedMessage
  | EliminatedMessage
  | ItemReceivedMessage
  | ZoneWarnMessage
  | MatchEndMessage;
