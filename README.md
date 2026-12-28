# Lane Launcher — site e pacotes de mapas

## Site (lanelauncher.pro)

A pasta `site/` é o site público, em inglês e português (botão EN/PT; abre na língua do browser).
Está alojado na Hostinger: para atualizar, carrega o conteúdo de `site/` (ou o ZIP) para a pasta `public_html` no Gestor de ficheiros do hPanel.
A página inicial é uma cena 3D (WebGL, com o three.js guardado em `site/lib/`, sem passo de compilação):
- `scene.js`: a estrada, o tablet e o resto da cena; cada secção `data-pose` do HTML tem a sua pose em `poses`.
- `vehicles.js`: o carro em 3D do mapa, igual ao da app.
- `home.css`: estilo da página inicial (`style.css` serve a política de privacidade e a página 404).
- `img/3d/`: capturas da app em PT e EN, e os carros. Para trocar uma captura, substitui `<ecrã>-pt.webp` e `<ecrã>-en.webp` com a mesma proporção (16:10). O Início flutuante usa três imagens: `home-back.webp` (estrada e mapa, sem texto da app) e `home-top-pt.webp` / `home-top-en.webp` (velocidade, carro, cartões e barra, com fundo transparente); as posições das peças estão em `PIECES`, no `scene.js`.
- Sem WebGL, a página mostra as capturas como imagens normais.

Depois de mudar `home.css` ou `scene.js`, sobe o `?v=` em `index.html` e limpa a cache da CDN no hPanel.
Para mudar textos edita `site/index.html` (cada frase tem uma versão `lang="en"` e outra `lang="pt"`).

## Preços das portagens

`tolls/pt.json` é a tabela de preços que a app vai buscar. Muda todos os anos em janeiro: ver [tolls/README.md](tolls/README.md).

## Pacotes de mapas offline (já não usados pela app)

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
