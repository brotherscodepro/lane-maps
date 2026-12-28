# Preços das portagens

`pt.json` é a tabela que o Lane Launcher usa para o preço aproximado das portagens em Portugal (classe 1). A app traz uma cópia e procura aqui uma mais recente, no máximo uma vez por dia.

**Atualizar os preços (todos os anos, em janeiro):**
1. Muda só os `cents` de cada lanço, a partir das páginas em `sources`. Os pontos `p` ficam iguais.
2. Muda `year` para o ano novo e põe `revision` a 1. Para corrigir um preço a meio do ano, soma 1 à `revision`.
3. Junta na `main`: os aparelhos recebem a tabela sozinhos, sem versão nova da app.

Totais para conferir (2026): A1 25,05 € · A3 10,20 € · A9 3,75 € · A41 a sul 3,45 € · Lisboa → Algarve 23,80 €.

`cents: null` quer dizer que há portagem, mas não encontrámos o preço oficial (A33, A19 e A8 em Leiria): a app mostra "mais de".
