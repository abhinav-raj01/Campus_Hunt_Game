#!/usr/bin/env python3
"""Design step for campus-v1 (DRAFT, unverified).

Reads maps/source/campus-traced.json (hand-traced from map screenshots, local metres E/N around the
planner origin) and writes maps/source/campus-v1-layers.json (local metres) with all game layers.
export-geojson.mjs then converts that file to WGS84 GeoJSON.

Usage: python3 -I maps/tools/design_campus_v1.py <repo-root>
Deterministic: no randomness.
"""
import json, math, sys, collections
from shapely.geometry import Polygon, Point, LineString, MultiPolygon, box
from shapely.ops import unary_union, nearest_points
from shapely.validation import make_valid
from shapely import affinity, set_precision

ROOT = sys.argv[1] if len(sys.argv) > 1 else "."
src = json.load(open(f"{ROOT}/maps/source/campus-traced.json"))
N = {n["id"]: n for n in src["nodes"]}
POI = {p["key"]: p for p in src["poi"]}
r2 = lambda v: round(v + 0.0, 2)


def circ(c, r, k=24):
    return Polygon([(c[0] + r * math.cos(2 * math.pi * i / k), c[1] + r * math.sin(2 * math.pi * i / k)) for i in range(k)])


def largest(g):
    if g.is_empty:
        return None
    if g.geom_type == "Polygon":
        return g
    parts = [x for x in getattr(g, "geoms", []) if x.geom_type == "Polygon"]
    return max(parts, key=lambda x: x.area) if parts else None


def ccw(p):
    return Polygon(p.exterior.coords, [list(h.coords) for h in p.interiors]) if p.exterior.is_ccw else Polygon(list(p.exterior.coords)[::-1], [list(h.coords)[::-1] for h in p.interiors])


def orient(p):
    # exterior CCW, holes CW
    from shapely.geometry.polygon import orient as so
    return so(p, 1.0)


# ---------------------------------------------------------------- geometry inputs
play = Polygon(src["play"])
buildings = []
for i, b in enumerate(src["buildings"]):
    g = Polygon(b["ring"])
    if not g.is_valid:
        g = largest(make_valid(g))
    buildings.append(g.simplify(0.05))
bun = unary_union(buildings)

restricted = {}  # id -> (name, polygon)
def add_r(rid, name, poly):
    restricted[rid] = (name, poly)

for z in src["zones"]:
    if z["name"].startswith("NH-62"):
        add_r("z_restricted_nh62", "NH-62 highway", Polygon(z["ring"]))
    else:
        add_r("z_restricted_hospital", "Medical College and Hospital", Polygon(z["ring"]))
add_r("z_restricted_bus_yard_n", "Bus Yard north and SETG Parking", Polygon(next(a for a in src["areas"] if a["name"].startswith("Bus Yard (north")) ["ring"]))
add_r("z_restricted_bus_yard_se", "Bus Yard south-east and Bus Parking", Polygon(next(a for a in src["areas"] if a["name"].startswith("Bus Yard (south")) ["ring"]))
for key, rid, nm in [("parking_ne", "z_restricted_parking_east", "East Parking (approximate extent)"), ("parking_e", "z_restricted_parking_stadium", "Stadium Parking (approximate extent)")]:
    p = POI[key]
    add_r(rid, nm, box(p["e"] - 15, p["n"] - 9, p["e"] + 15, p["n"] + 9))
GATE_R = 15.0
gate_w = (N[64]["e"], N[64]["n"])
gate_se = (N[93]["e"], N[93]["n"])
add_r("z_restricted_gate_west", "West Crossing gate buffer 15 m", circ(gate_w, GATE_R))
add_r("z_restricted_gate_se", "South-East Crossing gate buffer 15 m", circ(gate_se, GATE_R))
# Owner-marked restricted areas (2026-12-24, red marks on the planner Plan tab).
# Metres, hand-fitted from screenshot pixels (about 3 m fit error). Replace with GPS-surveyed outlines later.
OWNER_NW = [(-535.1, 228.8), (-260.2, 302.2), (-210.4, 120.5), (-486.3, 45.1)]
OWNER_NORTH = [(-7.5, 331.9), (36.1, 338.1), (81.8, 356.4), (127.4, 378.8), (149.7, 362.6), (159.9, 329.1), (188.3, 305.8), (223.8, 313.9), (274.6, 295.7), (315.2, 242.9), (340.6, 197.3), (325.4, 146.5), (300.0, 123.1), (239.1, 124.0), (158.0, 118.9), (76.8, 110.7), (36.2, 88.3), (29.1, 74.1), (51.5, 67.0), (81.9, 110.7), (107.2, 151.3), (112.3, 197.0), (102.1, 242.7), (71.7, 278.2), (36.1, 305.6)]
OWNER_SOUTH = [(316.1, -339.3), (310.3, -356.0), (299.7, -371.4), (284.4, -385.4), (264.7, -397.6), (240.9, -407.8), (213.5, -416.0), (182.9, -421.8), (149.6, -425.3), (114.3, -426.4), (77.4, -425.0), (39.7, -421.2), (1.8, -415.0), (-35.7, -406.6), (-72.1, -396.0), (-106.8, -383.6), (-139.3, -369.4), (-168.8, -353.8), (-195.0, -336.9), (-217.4, -319.2), (-235.7, -300.8), (-249.4, -282.1), (-258.4, -263.5), (-262.5, -245.1), (-261.6, -227.5), (-255.8, -210.8), (-245.2, -195.3), (-229.9, -181.4), (-210.2, -169.2), (-186.4, -158.9), (-159.0, -150.8), (-128.4, -145.0), (-95.1, -141.5), (-59.7, -140.4), (-22.9, -141.8), (14.8, -145.6), (52.8, -151.8), (90.2, -160.2), (126.7, -170.7), (161.4, -183.2), (193.8, -197.4), (223.3, -213.0), (249.6, -229.8), (272.0, -247.6), (290.2, -266.0), (303.9, -284.7), (312.9, -303.3), (317.0, -321.6)]
add_r("z_restricted_owner_nw", "North-west block (owner-marked)", Polygon(OWNER_NW))
add_r("z_restricted_owner_north", "North-east open ground (owner-marked)", largest(make_valid(Polygon(OWNER_NORTH))).simplify(0.3))
add_r("z_restricted_owner_south", "South road loop L8-L12 (owner-marked)", Polygon(OWNER_SOUTH))
rall = unary_union([p for _, p in restricted.values()])

# ---------------------------------------------------------------- graph
nodes = {nid: dict(id=nid, e=n["e"], n=n["n"], label=n["label"], key=n["key"]) for nid, n in N.items()}
edges = []  # dict(a,b,pts)
for e in src["edges"]:
    edges.append(dict(a=e["a"], b=e["b"], pts=[tuple(p) for p in e["pts"]]))
report = collections.OrderedDict(dropped=[], relocated=[], bypass=[])

def inside_bad(pt, pad=0.0):
    p = Point(pt)
    return (bun.buffer(pad).contains(p)) or rall.buffer(pad).contains(p)

def poly_len(pts):
    return sum(math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) for i in range(len(pts) - 1))

def exit_point(pts, pad=1.0):
    """walk the polyline from its first point; return (index_of_segment, point, polyline_from_point) at the first location that is outside buildings/restricted by pad."""
    L = LineString(pts)
    step = 0.25
    s = 0.0
    total = L.length
    while s <= total:
        q = L.interpolate(s)
        if not inside_bad((q.x, q.y), pad):
            # return remaining polyline starting at q
            rest = [(q.x, q.y)]
            for c in pts:
                if L.project(Point(c)) > s + 1e-6:
                    rest.append(c)
            return s, rest
        s += step
    return None, None

def drop_node(nid, why):
    report["dropped"].append((nid, nodes[nid]["label"], why))

# which nodes are bad
bad = [nid for nid, n in nodes.items() if inside_bad((n["e"], n["n"]))]
relocate = {40: "inside Central Library footprint", 83: "inside Canteen footprint", 89: "inside bus yard and a building", 64: "inside the West Crossing gate buffer"}
new_nodes = {}  # relocated nodes keep id
landmark_orig = {}
for nid in relocate:
    n = nodes[nid]
    orig = (n["e"], n["n"])
    inc = [e for e in edges if e["a"] == nid or e["b"] == nid]
    best = None
    for e in inc:
        pts = e["pts"] if e["a"] == nid else e["pts"][::-1]
        s, rest = exit_point(pts)
        if rest is None:
            continue
        if best is None or s < best[0]:
            best = (s, rest, e)
    if best is None or best[0] > 40:
        drop_node(nid, "no walkable point outside within 40 m: DROPPED (owner to decide)")
        continue
    s, rest, e0 = best
    landmark_orig[nid] = orig
    n["e"], n["n"] = rest[0]
    report["relocated"].append((nid, n["label"], relocate[nid], round(s, 1)))
    # truncate the chosen edge, re-attach the others
    for e in inc:
        pts = e["pts"] if e["a"] == nid else e["pts"][::-1]
        other = e["b"] if e["a"] == nid else e["a"]
        s2, rest2 = exit_point(pts)
        if rest2 is None:
            # edge never leaves the forbidden area: keep it as a through-edge from the new node via the old position
            e["a"], e["b"] = nid, other
            e["pts"] = [rest[0], orig] + pts[1:]
            continue
        # edge from relocated node to other
        e["a"], e["b"] = nid, other
        if e is e0:
            e["pts"] = rest2
        else:
            # connect new node position to this edge's exit point: straight if clear, else drop
            seg = LineString([rest[0], rest2[0]])
            if seg.length < 0.5:
                e["pts"] = rest2
            elif not seg.intersects(bun.buffer(-0.2)) and not seg.intersects(rall):
                e["pts"] = [rest[0]] + rest2
            else:
                # walk around the building: use the buffered outline arc
                host = next((b for b in buildings if b.buffer(1.0).contains(Point(orig))), None)
                if host is not None:
                    ring = LineString(host.buffer(1.5).exterior.coords)
                    a, b = ring.project(Point(rest[0])), ring.project(Point(rest2[0]))
                    lo, hi = min(a, b), max(a, b)
                    k1 = [ring.interpolate(lo + (hi - lo) * t / 8.0) for t in range(9)]
                    arc1 = [(p.x, p.y) for p in k1]
                    k2 = [ring.interpolate((lo - (ring.length - (hi - lo)) * t / 8.0) % ring.length) for t in range(9)]
                    arc2 = [(p.x, p.y) for p in k2]
                    arc = arc1 if poly_len(arc1) <= poly_len(arc2) else arc2
                    if a > b:
                        arc = arc[::-1]
                    e["pts"] = arc + rest2 if math.hypot(arc[0][0]-rest[0][0], arc[0][1]-rest[0][1]) < 3 else [rest[0]] + arc + rest2
                else:
                    e["dead"] = True
edges = [e for e in edges if not e.get("dead")]

# drop remaining bad nodes
for nid in [x for x in bad if x not in relocate]:
    drop_node(nid, "inside restricted zone or building")
dropped = {d[0] for d in report["dropped"]}
keep = set(nodes) - dropped

# bypass edges so that the graph stays connected
def components(keepset, es):
    adj = collections.defaultdict(set)
    for e in es:
        if e["a"] in keepset and e["b"] in keepset:
            adj[e["a"]].add(e["b"]); adj[e["b"]].add(e["a"])
    seen, out = set(), []
    for s in sorted(keepset):
        if s in seen:
            continue
        st, c = [s], set()
        while st:
            x = st.pop()
            if x in c: continue
            c.add(x); st += list(adj[x] - c)
        seen |= c; out.append(c)
    return out

def full_path_through_dropped(u, w):
    """shortest path u->w using only dropped nodes in between (original edges); returns concatenated polyline or None"""
    import heapq
    adj = collections.defaultdict(list)
    for e in edges:
        pts = e["pts"]
        adj[e["a"]].append((e["b"], pts, poly_len(pts)))
        adj[e["b"]].append((e["a"], pts[::-1], poly_len(pts)))
    pq = [(0, u, [])]; seen = {}
    while pq:
        dcost, x, path = heapq.heappop(pq)
        if x in seen: continue
        seen[x] = 1
        if x == w:
            out = []
            for seg in path:
                out += seg if not out else seg[1:]
            return out
        for y, pts, L in adj[x]:
            if y in seen: continue
            if y != w and y not in dropped: continue
            heapq.heappush(pq, (dcost + L, y, path + [pts]))
    return None

comps = components(keep, edges)
comps.sort(key=len, reverse=True)
main = comps[0]
for c in comps[1:]:
    best = None
    for u in c:
        for w in main:
            pth = full_path_through_dropped(u, w)
            if pth and (best is None or poly_len(pth) < poly_len(best[2])):
                best = (u, w, pth)
    if best:
        edges.append(dict(a=best[0], b=best[1], pts=best[2], bypass=True))
        report["bypass"].append((best[0], best[1], round(poly_len(best[2]), 1)))
        main |= c
    else:
        for nid in c:
            drop_node(nid, "disconnected from the main graph")
dropped = {d[0] for d in report["dropped"]}
keep = set(nodes) - dropped
edges = [e for e in edges if e["a"] in keep and e["b"] in keep]
assert len(components(keep, edges)) == 1, "graph is not connected"

# ---------------------------------------------------------------- zones
start_src = Polygon(next(a for a in src["areas"] if a["name"] == "Cricket Ground")["ring"])
clear = unary_union([bun.buffer(0.5), rall.buffer(1.0)])
start_poly = largest(start_src.buffer(-6).difference(clear))
adjacent = lambda x: x

def pt(nid): return (nodes[nid]["e"], nodes[nid]["n"])

def node_in(poly, nid): return poly.contains(Point(pt(nid)))

# landmarks (calibration): Engineering Block 49, Central Library 40, Cricket Ground 59, West Crossing 64, Canteen 83
LANDMARKS = {49: ("n_landmark_engineering_block", "Engineering Block", ["calibration", "poi:jiet_main"]),
             40: ("n_landmark_central_library", "Central Library", ["calibration", "entrance", "poi:central_lib"]),
             59: ("n_landmark_cricket_ground", "Cricket Ground", ["calibration", "open_sky", "poi:cricket"]),
             64: ("n_landmark_west_crossing", "West Crossing", ["calibration", "gate", "poi:gate_w"]),
             83: ("n_landmark_canteen", "JIET Canteen", ["entrance", "poi:canteen"])}
named = {p["node"]: p for p in src["poi"]}

def cands():
    out = []
    for nid in sorted(keep):
        n = nodes[nid]
        if nid in LANDMARKS or n["key"]:
            continue
        p = Point(pt(nid))
        if start_poly.buffer(0).contains(p):
            continue
        if bun.buffer(2.0).contains(p) or rall.buffer(2.0).contains(p):
            continue
        if not play.contains(p):
            continue
        out.append(nid)
    return out

C = cands()

# spawn nodes: 4 far-apart nodes inside the start zone
inside_start = [nid for nid in sorted(keep) if start_poly.contains(Point(pt(nid))) and nid not in LANDMARKS]
def far_set(ids, k, first=None):
    ids = list(ids); chosen = [first or ids[0]] if ids else []
    while len(chosen) < k and len(chosen) < len(ids):
        nxt = max([i for i in ids if i not in chosen], key=lambda i: min(math.dist(pt(i), pt(c)) for c in chosen))
        chosen.append(nxt)
    return chosen
spawn = far_set(inside_start, 4)
spawn = sorted(spawn)

# hide zones
garden = Polygon(next(a for a in src["areas"] if a["name"] == "SETG Garden")["ring"])
umax = POI["umax"]
hide_defs = []  # (id, name, poly)
def clip_hide(poly):
    g = poly.intersection(play).difference(unary_union([bun.buffer(0.5), rall.buffer(0.5), start_poly.buffer(1.0)]))
    return largest(g)
hz = [("z_hide_setg_garden", "SETG Garden", clip_hide(garden)),
      ("z_hide_umax_garden", "Umax Garden", clip_hide(circ((nodes[84]["e"], nodes[84]["n"]), 30)))]
# remaining zones: cover score = building mass within 30 m, spread by farthest-point sampling
def cover(nid):
    return bun.intersection(circ(pt(nid), 30)).area
scored = [(cover(nid), nid) for nid in C]
pool = [nid for s, nid in sorted(scored, reverse=True) if s > 250]
centres = [pt(5), pt(84)]
extra = []
for nid in pool:
    if len(extra) >= 5: break
    if min(math.dist(pt(nid), c) for c in centres + [pt(x) for x in extra]) >= 85 and math.dist(pt(nid), start_poly.centroid.coords[0]) >= 70:
        extra.append(nid)
for i, nid in enumerate(extra, 1):
    hz.append((f"z_hide_cover_{i:02d}", f"Hide area {i}", clip_hide(circ(pt(nid), 34))))
hide_zones = [(i, nm, p) for i, nm, p in hz if p is not None and p.area > 150]

# hide spots: 2 per zone, graph nodes inside the zone, far from each other
hide_spots = []
for zid, nm, p in hide_zones:
    inside = [nid for nid in C if p.contains(Point(pt(nid))) and nid not in hide_spots]
    chosen = far_set(inside, 3) if inside else []
    hide_spots += chosen
hide_spots = sorted(hide_spots)

# loot: 12 spots >= 45 m apart, on path nodes, not in start / buildings, spread evenly; 3 near the start zone
LOOT_MIN = 45.0
loot_pool = [nid for nid in C if nid not in hide_spots and rall.distance(Point(pt(nid))) >= 10.0]
sc = start_poly.centroid.coords[0]
near_start = sorted([nid for nid in loot_pool if 15 <= start_poly.distance(Point(pt(nid))) <= 90], key=lambda i: start_poly.distance(Point(pt(i))))
loot = []
for nid in near_start:
    if len(loot) >= 3: break
    if all(math.dist(pt(nid), pt(x)) >= LOOT_MIN * 1.5 for x in loot):
        loot.append(nid)
rest = [nid for nid in loot_pool if nid not in loot]
while len(loot) < 12:
    cand = [nid for nid in rest if all(math.dist(pt(nid), pt(x)) >= LOOT_MIN for x in loot)]
    if not cand: break
    nxt = max(cand, key=lambda i: min(math.dist(pt(i), pt(x)) for x in loot))
    loot.append(nxt)
loot = sorted(loot)

# scopes
def centroid_of(ids): 
    return (sum(pt(i)[0] for i in ids) / len(ids), sum(pt(i)[1] for i in ids) / len(ids))
core_c = centroid_of([49, 40, 55])          # Engineering Block, Central Library, Mess
west_c = centroid_of([14, 27, 8, 6])         # Auditorium, Girls Hostel 3, Pharmacy, Management School
scopes = [dict(id="classic", name="Whole campus", center=[r2(x) for x in play.centroid.coords[0]], startRadiusM=r2(max(math.dist(play.centroid.coords[0], c) for c in play.exterior.coords)), ring=[list(c) for c in play.exterior.coords]),
          dict(id="small_core", name="Academic core", center=[r2(core_c[0]), r2(core_c[1])], startRadiusM=90.0, ring=[list(c) for c in circ(core_c, 90, 32).exterior.coords]),
          dict(id="small_west", name="West quad", center=[r2(west_c[0]), r2(west_c[1])], startRadiusM=90.0, ring=[list(c) for c in circ(west_c, 90, 32).exterior.coords])]

# ---------------------------------------------------------------- output (local metres)
def ring_json(poly, grid=0.0):
    if grid:
        poly = largest(set_precision(poly, grid)) or poly
    poly = orient(poly)
    return [[[r2(x), r2(y)] for x, y in poly.exterior.coords]] + [[[r2(x), r2(y)] for x, y in h.coords] for h in poly.interiors]

zones = []
zones.append(dict(id="z_battle_01", type="battle", name="JIET campus play area", rings=ring_json(play)))
for rid, (nm, p) in restricted.items():
    zones.append(dict(id=rid, type="restricted", name=nm, rings=ring_json(p)))
zones.append(dict(id="z_start_01", type="start", name="Cricket Ground start area", rings=ring_json(start_poly.simplify(0.3), 0.25)))
for zid, nm, p in hide_zones:
    zones.append(dict(id=zid, type="hide", name=nm, rings=ring_json(p.simplify(0.3), 0.25)))
bname = {}
for p in src["poi"]:
    pass
for i, b in enumerate(src["buildings"], 1):
    nm = b["name"] or f"Building {i:03d}"
    zones.append(dict(id=f"z_safe_bld_{i:03d}", type="safe", name=nm, rings=ring_json(buildings[i - 1])))
walls = []
for i, g in enumerate(buildings, 1):
    walls.append(dict(id=f"w_bld_{i:03d}", kind="solid", note=f"building footprint {i:03d} outline (traced, unverified)", line=[[r2(x), r2(y)] for x, y in orient(g).exterior.coords]))

out_nodes = []
def add_node(oid, nid, kind, name, tags):
    n = nodes[nid]
    d = dict(id=oid, kind=kind, name=name, tags=tags, e=r2(n["e"]), n=r2(n["n"]), old=nid)
    if nid in landmark_orig:
        d["orig"] = [r2(landmark_orig[nid][0]), r2(landmark_orig[nid][1])]
    out_nodes.append(d)
idmap = {}
role = {}
for nid in LANDMARKS:
    if nid in keep: role[nid] = ("landmark",) + LANDMARKS[nid]
def hint(nid):
    l = nodes[nid]["label"]
    return [("area:" + l[5:])[:40]] if l.startswith("Near ") else []
for i, nid in enumerate(spawn, 1): role[nid] = ("spawn", f"n_spawn_{i:02d}", f"Finder spawn {i}", ["start"] + hint(nid))
for i, nid in enumerate(hide_spots, 1): role[nid] = ("hide_spot", f"n_hide_{i:02d}", f"Hide spot {i:02d}", ["hide"] + hint(nid))
for i, nid in enumerate(loot, 1): role[nid] = ("loot", f"n_loot_{i:02d}", f"Loot {i:02d}", ["loot"] + hint(nid))
for nid in sorted(keep):
    if nid in role:
        kind, oid, nm, tags = role[nid]
    else:
        n = nodes[nid]
        kind, oid = "junction", f"n_j_{nid:03d}"
        nm = n["label"] if n["key"] or n["label"] != "Path" else f"Junction {nid:03d}"
        tags = [f"poi:{n['key']}"] if n["key"] else []
    idmap[nid] = oid
    add_node(oid, nid, kind, nm, tags)
out_edges = []
for i, e in enumerate(sorted(edges, key=lambda e: (min(e["a"], e["b"]), max(e["a"], e["b"]))), 1):
    pts = [(r2(x), r2(y)) for x, y in e["pts"]]
    # make geometry end exactly at node positions
    pts[0] = (r2(nodes[e["a"]]["e"]), r2(nodes[e["a"]]["n"])); pts[-1] = (r2(nodes[e["b"]]["e"]), r2(nodes[e["b"]]["n"]))
    out_edges.append(dict(id=f"e_{i:03d}", frm=idmap[e["a"]], to=idmap[e["b"]], kind="path", weight=r2(poly_len(pts)), pts=[list(p) for p in pts], bypass=bool(e.get("bypass"))))

result = dict(zones=zones, walls=walls, nodes=out_nodes, edges=out_edges, scopes=scopes,
              report=dict(dropped=[list(x) for x in report["dropped"]], relocated=[list(x) for x in report["relocated"]], bypass=[list(x) for x in report["bypass"]],
                          spawn=[idmap[i] for i in spawn], hide_spots=[idmap[i] for i in hide_spots], loot=[idmap[i] for i in loot],
                          hide_zones=[z[0] for z in hide_zones]))
json.dump(result, open(f"{ROOT}/maps/source/campus-v1-layers.json", "w"), separators=(",", ":"))
print(json.dumps(result["report"], indent=1))
print("nodes", len(out_nodes), "edges", len(out_edges), "zones", len(zones), "walls", len(walls))
