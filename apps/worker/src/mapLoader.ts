import {
  STUB_MAP,
  computeMapHash,
  flattenCampusMap,
  type CampusMapGeoJson,
  type FlattenedMap,
} from "@campus/shared";
import campusV1Text from "../../../maps/campus-v1.geojson";
import pilotV0Text from "../../../maps/pilot-v0.geojson";

export interface LoadedMap {
  raw: CampusMapGeoJson;
  flat: FlattenedMap;
  mapHash: string;
}

export interface MapLoader {
  listMapIds(): string[];
  getMap(mapId: string): Promise<LoadedMap | null>;
}

const CAMPUS_V1_MAP = JSON.parse(campusV1Text) as CampusMapGeoJson;
const PILOT_V0_MAP = JSON.parse(pilotV0Text) as CampusMapGeoJson;

const BUILTIN_MAPS: Record<string, CampusMapGeoJson> = {
  [STUB_MAP.meta.id]: STUB_MAP,
  [PILOT_V0_MAP.meta.id]: PILOT_V0_MAP,
  [CAMPUS_V1_MAP.meta.id]: CAMPUS_V1_MAP,
};

const cachedMaps = new Map<string, Promise<LoadedMap>>();

async function buildLoadedMap(raw: CampusMapGeoJson): Promise<LoadedMap> {
  const mapHash = await computeMapHash(raw);
  const flat = flattenCampusMap(raw);
  return { raw, flat, mapHash };
}

/** Build-time static map loader backed by CampusMapGeoJson modules (< 500 KB). */
export const staticMapLoader: MapLoader = {
  listMapIds(): string[] {
    return Object.keys(BUILTIN_MAPS);
  },

  async getMap(mapId: string): Promise<LoadedMap | null> {
    const raw = BUILTIN_MAPS[mapId];
    if (!raw) {
      return null;
    }
    let promise = cachedMaps.get(mapId);
    if (!promise) {
      promise = buildLoadedMap(raw);
      cachedMaps.set(mapId, promise);
    }
    return promise;
  },
};
