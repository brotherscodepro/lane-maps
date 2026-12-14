# Lane Launcher — pacotes de mapas offline

Pacotes por país/região gerados automaticamente a partir do OpenStreetMap, para o launcher
funcionar sem servidores externos: rotas (GraphHopper), pesquisa de moradas, estradas,
limites de velocidade e sinais.

- Dados: © colaboradores do OpenStreetMap, licença ODbL 1.0 — https://www.openstreetmap.org/copyright
- Os pacotes derivados são publicados sob a mesma licença (ODbL).
- Extratos por região: Geofabrik (download.geofabrik.de).

## Como funciona
1. `scripts/plan.py` lê o índice da Geofabrik e escolhe as regiões (países; os países grandes
   são divididos nas suas sub-regiões).
2. Para cada região, `scripts/build_region.sh`:
   - descarrega o `.osm.pbf`;
   - gera o grafo de rotas do GraphHopper (perfil carro);
   - gera `roads.sqlite` (estradas, limites, sinais) e `search.sqlite` (pesquisa);
   - comprime tudo num `.zip` e publica-o como *release* `region-<id>`.
3. `manifest.json` (release `manifest`) lista todas as regiões, tamanhos e versões; o launcher lê-o.
