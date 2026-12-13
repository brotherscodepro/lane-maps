#!/usr/bin/env python3
"""Do .osm.pbf de uma região gera:
  roads.sqlite  — estradas de carro (geometria, tipo, nome, limite, sentido único, faixas, rotunda)
                  e sinais (semáforos, STOP, cedência, passadeiras, radares), com índice espacial R*Tree
  search.sqlite — pesquisa (FTS5) de lugares, ruas e moradas com coordenadas
"""
import sqlite3, struct, sys
import osmium

CAR = {"motorway","motorway_link","trunk","trunk_link","primary","primary_link","secondary","secondary_link",
       "tertiary","tertiary_link","unclassified","residential","living_street","service","road"}
SIGNS = {"traffic_signals":"TRAFFIC_SIGNALS","stop":"STOP","give_way":"GIVE_WAY","crossing":"CROSSING","speed_camera":"SPEED_CAMERA"}
PLACES = {"city","town","village","hamlet","suburb","neighbourhood","locality","quarter"}

def pack(coords):
    # lat/lon em 1e-6 graus, primeiro absoluto e depois diferenças (int32) — compacto e simples de ler em Kotlin
    out = bytearray(struct.pack("<i", len(coords)))
    plat = plon = 0
    for lat, lon in coords:
        a, b = round(lat * 1e6), round(lon * 1e6)
        out += struct.pack("<ii", a - plat, b - plon)
        plat, plon = a, b
    return bytes(out)

class H(osmium.SimpleHandler):
    def __init__(self, roads, search):
        super().__init__()
        self.r, self.s = roads, search
        self.n_way = self.n_sign = self.n_place = 0

    def node(self, n):
        t = n.tags
        hw = t.get("highway")
        if hw in SIGNS or t.get("enforcement") == "maxspeed":
            kind = SIGNS.get(hw, "SPEED_CAMERA")
            val = t.get("maxspeed")
            self.n_sign += 1
            self.r.execute("insert into signs(id,kind,value,lat,lon) values(?,?,?,?,?)",
                           (n.id, kind, val, n.location.lat, n.location.lon))
            self.r.execute("insert into signs_idx values(?,?,?,?,?)",
                           (n.id, n.location.lat, n.location.lat, n.location.lon, n.location.lon))
        name = t.get("name")
        if name and (t.get("place") in PLACES or "amenity" in t or "shop" in t or "tourism" in t):
            kind = t.get("place") or t.get("amenity") or t.get("shop") or t.get("tourism")
            self._search(name, kind, n.location.lat, n.location.lon, t.get("addr:city", ""))
        elif "addr:housenumber" in t and "addr:street" in t:
            self._search(f'{t["addr:street"]} {t["addr:housenumber"]}', "address", n.location.lat, n.location.lon, t.get("addr:city", ""))

    def _search(self, name, kind, lat, lon, city):
        self.n_place += 1
        self.s.execute("insert into places(name,kind,lat,lon,city) values(?,?,?,?,?)", (name, kind, lat, lon, city))

    def way(self, w):
        t = w.tags
        hw = t.get("highway")
        if hw not in CAR:
            return
        try:
            coords = [(nd.location.lat, nd.location.lon) for nd in w.nodes]
        except osmium.InvalidLocationError:
            return
        if len(coords) < 2:
            return
        ms = t.get("maxspeed")
        maxspeed = None
        if ms:
            num = "".join(ch for ch in ms if ch.isdigit())
            if num:
                maxspeed = int(round(int(num) * (1.609 if "mph" in ms else 1)))
        oneway = 1 if t.get("oneway") in ("yes", "1", "true") or t.get("junction") == "roundabout" or hw == "motorway" else (-1 if t.get("oneway") == "-1" else 0)
        lanes = int(t.get("lanes")) if (t.get("lanes") or "").isdigit() else 0
        rb = 1 if t.get("junction") in ("roundabout", "circular") else 0
        self.n_way += 1
        lats = [c[0] for c in coords]; lons = [c[1] for c in coords]
        self.r.execute("insert into ways(id,hw,name,maxspeed,oneway,lanes,roundabout,geom) values(?,?,?,?,?,?,?,?)",
                       (w.id, hw, t.get("ref") and t.get("name") and f'{t["ref"]} · {t["name"]}' or t.get("name") or t.get("ref"),
                        maxspeed, oneway, lanes, rb, pack(coords)))
        self.r.execute("insert into ways_idx values(?,?,?,?,?)", (w.id, min(lats), max(lats), min(lons), max(lons)))
        if t.get("name") and hw not in ("service",):
            mid = coords[len(coords) // 2]
            self._search(t["name"], "street", mid[0], mid[1], "")

def main(pbf, roads_path, search_path):
    r = sqlite3.connect(roads_path); s = sqlite3.connect(search_path)
    r.executescript("""
      pragma journal_mode=off; pragma synchronous=off;
      create table ways(id integer primary key, hw text, name text, maxspeed integer, oneway integer, lanes integer, roundabout integer, geom blob);
      create virtual table ways_idx using rtree(id, minLat, maxLat, minLon, maxLon);
      create table signs(id integer primary key, kind text, value text, lat real, lon real);
      create virtual table signs_idx using rtree(id, minLat, maxLat, minLon, maxLon);
    """)
    s.executescript("""
      pragma journal_mode=off; pragma synchronous=off;
      create table places(id integer primary key, name text, kind text, lat real, lon real, city text);
    """)
    h = H(r, s)
    h.apply_file(pbf, locations=True, idx="flex_mem")
    # pesquisa: tirar repetidos (a mesma rua aparece em muitos troços) e criar o índice de texto
    s.executescript("""
      delete from places where id not in (select min(id) from places group by lower(name), kind, round(lat,2), round(lon,2));
      create virtual table places_fts using fts5(name, city, content='places', content_rowid='id', tokenize='unicode61 remove_diacritics 2');
      insert into places_fts(rowid, name, city) select id, name, city from places;
      insert into places_fts(places_fts) values('optimize');
    """)
    r.commit(); s.commit()
    r.execute("vacuum"); s.execute("vacuum")
    print(f"ways={h.n_way} signs={h.n_sign} places={h.n_place}", file=sys.stderr)

if __name__ == "__main__":
    main(*sys.argv[1:4])
