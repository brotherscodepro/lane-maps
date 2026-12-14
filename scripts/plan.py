#!/usr/bin/env python3
"""Escolhe as regiões a gerar a partir do índice da Geofabrik.

Uso: plan.py [filtro]   (ex.: "europe/portugal", "europe", "all")
Escreve em stdout um JSON [{id, name, parent, pbf, size}] para a matriz do GitHub Actions.
Regra: cada país é uma região; países com .pbf maior do que MAX_BYTES são divididos nas
sub-regiões da Geofabrik (recursivamente).
"""
import json, subprocess, sys

MAX_BYTES = 1_400_000_000  # o que cabe com folga nas máquinas gratuitas do GitHub
INDEX = "https://download.geofabrik.de/index-v1-nogeom.json"

# curl com IPv4 forçado e várias tentativas: as máquinas do GitHub às vezes não têm rota IPv6
CURL = ["curl", "-4", "-sSfL", "--retry", "6", "--retry-all-errors", "--retry-delay", "5", "--max-time", "120"]

def load():
    out = subprocess.run(CURL + [INDEX], check=True, capture_output=True).stdout
    return json.loads(out)["features"]

def head_size(url):
    out = subprocess.run(CURL + ["-I", url], check=True, capture_output=True, text=True).stdout
    size = 0
    for line in out.splitlines():
        if line.lower().startswith("content-length:"):
            size = int(line.split(":", 1)[1])
    return size

def main():
    flt = sys.argv[1] if len(sys.argv) > 1 else "all"
    feats = [f["properties"] for f in load()]
    by_id = {p["id"]: p for p in feats}
    children = {}
    for p in feats:
        children.setdefault(p.get("parent"), []).append(p)

    def path(p):
        parts = [p["id"]]
        while p.get("parent"):
            p = by_id[p["parent"]]
            parts.append(p["id"])
        return "/".join(reversed(parts))

    continents = [p for p in feats if not p.get("parent")]
    out = []

    def pick(p):
        url = p["urls"].get("pbf")
        if not url:
            return
        size = head_size(url)
        kids = [k for k in children.get(p["id"], []) if k["urls"].get("pbf")]
        if size > MAX_BYTES and kids:
            for k in kids:
                pick(k)
        else:
            out.append({"id": p["id"], "name": p["name"], "path": path(p), "pbf": url, "size": size,
                        "iso": (p.get("iso3166-1:alpha2") or p.get("iso3166-2") or [""])[0]})

    for cont in continents:
        for country in children.get(cont["id"], []):
            pth = path(country)
            if flt != "all" and not (pth == flt or pth.startswith(flt + "/") or flt == cont["id"]):
                continue
            pick(country)
    json.dump(out, sys.stdout)

if __name__ == "__main__":
    main()
