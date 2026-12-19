import {
  STUB_MAP,
  computeMapHash,
  flattenCampusMap,
  type CampusMapGeoJson,
  type FlattenedMap,
} from "@campus/shared";

export interface LoadedMap {
  raw: CampusMapGeoJson;
  flat: FlattenedMap;
  mapHash: string;
}

export interface MapLoader {
  listMapIds(): string[];
  getMap(mapId: string): Promise<LoadedMap | null>;
}

const BUILTIN_MAPS: Record<string, CampusMapGeoJson> = {
  [STUB_MAP.meta.id]: STUB_MAP,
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
