import {
  bearingDeg,
  distanceM,
  fromLocalMeters,
  randomOffsetWithinRadius,
  type FlattenedMap,
  type FlatNode,
  type LatLng,
} from "@campus/shared";

export interface BotWalkerState {
  currentNodeId: string;
  targetNodeId: string;
  x: number;
  y: number;
  heading: number;
  speedMps: number;
}

export interface BotPosSample {
  lat: number;
  lng: number;
  acc: number;
  heading: number;
  spd: number;
}

function buildAdjacency(map: FlattenedMap): Map<string, string[]> {
  const adj = new Map<string, string[]>();
  for (const node of map.nodes) {
    adj.set(node.id, []);
  }
  for (const edge of map.edges) {
    adj.get(edge.from)?.push(edge.to);
    adj.get(edge.to)?.push(edge.from);
  }
  return adj;
}

export class MapGraphWalker {
  private readonly nodesById = new Map<string, FlatNode>();
  private readonly adj: Map<string, string[]>;
  private state: BotWalkerState;

  constructor(
    private readonly map: FlattenedMap,
    startIndex: number = 0,
    speedMps: number = 1.6,
    private readonly rng: () => number = Math.random,
  ) {
    if (map.nodes.length === 0) {
      throw new Error("Map must contain at least one node for bot walking");
    }
    for (const node of map.nodes) {
      this.nodesById.set(node.id, node);
    }
    this.adj = buildAdjacency(map);

    const startNode = map.nodes[startIndex % map.nodes.length] ?? map.nodes[0];
    if (!startNode) {
      throw new Error("Missing start node");
    }
    const targetNodeId = this.pickNextTarget(startNode.id);
    this.state = {
      currentNodeId: startNode.id,
      targetNodeId,
      x: startNode.x,
      y: startNode.y,
      heading: 0,
      speedMps,
    };
  }

  private pickNextTarget(fromId: string): string {
    const neighbors = this.adj.get(fromId) ?? [];
    if (neighbors.length === 0) {
      return fromId;
    }
    const idx = Math.floor(this.rng() * neighbors.length);
    return neighbors[idx] ?? fromId;
  }

  step(dtSec: number, noiseRadiusM: number = 4): BotPosSample {
    const target = this.nodesById.get(this.state.targetNodeId);
    if (target) {
      const dist = distanceM({ x: this.state.x, y: this.state.y }, { x: target.x, y: target.y });
      const stepDist = this.state.speedMps * Math.max(0, dtSec);
      const fromLatLng = fromLocalMeters(this.map.origin, { x: this.state.x, y: this.state.y });
      const toLatLng: LatLng = { lat: target.lat, lng: target.lng };
      if (dist > 0.1) {
        this.state.heading = bearingDeg(fromLatLng, toLatLng);
      }

      if (dist <= stepDist || dist < 0.2) {
        this.state.x = target.x;
        this.state.y = target.y;
        this.state.currentNodeId = target.id;
        this.state.targetNodeId = this.pickNextTarget(target.id);
      } else {
        const frac = stepDist / dist;
        this.state.x += (target.x - this.state.x) * frac;
        this.state.y += (target.y - this.state.y) * frac;
      }
    }

    const cleanPos = fromLocalMeters(this.map.origin, { x: this.state.x, y: this.state.y });
    const noisyPos =
      noiseRadiusM > 0
        ? randomOffsetWithinRadius(cleanPos, noiseRadiusM, this.rng(), this.rng())
        : cleanPos;

    return {
      lat: Number(noisyPos.lat.toFixed(6)),
      lng: Number(noisyPos.lng.toFixed(6)),
      acc: Number((3 + this.rng() * 4).toFixed(1)),
      heading: Number(this.state.heading.toFixed(1)),
      spd: this.state.speedMps,
    };
  }

  getLocalPosition(): { x: number; y: number } {
    return { x: this.state.x, y: this.state.y };
  }
}
