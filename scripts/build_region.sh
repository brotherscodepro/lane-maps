#!/usr/bin/env bash
# Gera o pacote de uma região. Uso: build_region.sh <id> <url-do-pbf>
set -euo pipefail
ID="$1"; URL="$2"
GH_VERSION="10.2"
WORK="$(mktemp -d)"; OUT="$PWD/out"; mkdir -p "$OUT"
cd "$WORK"

echo "::group::Descarregar $ID"
CACHE="$GITHUB_WORKSPACE/pbf-cache/$ID.osm.pbf"; mkdir -p "$(dirname "$CACHE")"
if [ ! -s "$CACHE" ]; then
  curl -4 -sSfL --retry 6 --retry-all-errors --retry-delay 5 -o "$CACHE" "$URL"
fi
cp "$CACHE" region.osm.pbf
ls -la region.osm.pbf
echo "::endgroup::"

echo "::group::Grafo de rotas (GraphHopper $GH_VERSION)"
curl -4 -sSfL --retry 6 --retry-all-errors --retry-delay 5 -o gh.jar "https://repo1.maven.org/maven2/com/graphhopper/graphhopper-web/${GH_VERSION}/graphhopper-web-${GH_VERSION}.jar"
cp "$GITHUB_WORKSPACE/config/gh-config.yml" config.yml
cp "$GITHUB_WORKSPACE/config/lane_car.json" lane_car.json
java -Xmx12g -jar gh.jar import config.yml
du -sh graph-cache
echo "::endgroup::"

echo "::group::Estradas, sinais e pesquisa"
python3 "$GITHUB_WORKSPACE/scripts/extract.py" region.osm.pbf roads.sqlite search.sqlite
ls -la roads.sqlite search.sqlite
echo "::endgroup::"

echo "::group::Empacotar"
DATE="$(date -u +%Y-%m-%d)"
cat > info.json <<JSON
{"id":"$ID","date":"$DATE","graphhopper":"$GH_VERSION","source":"$URL","license":"ODbL 1.0 — © colaboradores do OpenStreetMap"}
JSON
rm -f region.osm.pbf gh.jar
zip -qr -9 "$OUT/$ID.zip" graph-cache roads.sqlite search.sqlite info.json config.yml lane_car.json
ls -la "$OUT"
echo "::endgroup::"
