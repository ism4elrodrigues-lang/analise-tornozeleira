# Análise de Tornozeleira Eletrônica

Página web para analisar logs de acesso/geolocalização de
monitoramento eletrônico (XLSX, CSV ou PDF) e gerar mapa, linha do tempo e um
playback do deslocamento.

## Privacidade

Todo o processamento acontece **localmente, no navegador**. Nenhum dado do
arquivo carregado é enviado a servidores. A única exceção é o botão opcional
**"Buscar geolocalização por IP"**, disponível por linha para eventos sem
coordenadas — ao clicar, apenas aquele IP é enviado ao serviço externo
[ipapi.co](https://ipapi.co) para obter uma localização aproximada. Nada
acontece automaticamente.

Anotações, fotos e pontos de interesse também ficam só na memória da aba —
não são salvos em disco nem persistem se a aba for fechada. Se quiser manter
o que anotou, exporte o relatório (PDF/imagem) antes de fechar.

## Como usar

Abra a página publicada (GitHub Pages) — não há nada para instalar. O
`index.html` da raiz é o próprio painel. Mesmo publicado, **o processamento
é 100% local no navegador de quem acessa**: o arquivo carregado nunca é
enviado ao servidor do site, que só entrega os arquivos HTML/JS.

Para publicar: em *Settings → Pages* do repositório, em *Build and
deployment*, escolha *Deploy from a branch*, branch `main`, pasta `/ (root)`.
O site fica em `https://<usuário>.github.io/analise-tornozeleira/`.

Para testar localmente: `python3 -m http.server` na pasta do repositório e
abra `http://localhost:8000/` (abrir o HTML direto via `file://` não
funciona, por causa dos módulos JS).

## Uso

1. Na página, clique em "Adicionar caso (CSV, XLSX ou PDF)".
2. O formato é reconhecido automaticamente pela extensão do nome do arquivo (.csv, .xlsx, .pdf).
3. **Cada arquivo carregado vira um novo caso** na lista "Casos carregados" —
   os anteriores continuam abertos, cada um com sua própria cor no mapa e na
   linha do tempo. Na lista dá para: mostrar/ocultar um caso, marcar qual é o
   "ativo" (o usado no cabeçalho do caso, na reprodução e na exportação) e
   remover um caso.
4. Se um caso (XLSX) trouxer dados do monitorado (nome, CPF, zona de
   exclusão, processo), um cabeçalho aparece no topo quando ele está ativo, e
   o mapa desenha o círculo da zona de exclusão dele (mesmo se não for o
   ativo, contanto que esteja visível).
5. Use os campos "De" / "Até" para restringir o período analisado — o filtro
   vale para todos os casos carregados.
6. O mapa mostra os pontos com geolocalização de cada caso visível, na cor
   dele (vermelho nos pontos/trechos marcados como violação); a linha do
   tempo mostra uma raia por caso visível, cada uma na sua cor. Acima do
   mapa, **"Exibição no mapa"** alterna entre "Ver tudo" (todos os pontos do
   período filtrado, útil pra visão geral) e "Rastro" (só os últimos N
   pontos — 10 por padrão, ajustável — pra não poluir quando há muitos
   pontos próximos). O modo **Rastro é o padrão** ao abrir a página;
   durante a reprodução, ele acompanha a posição atual como um rastro que
   vai se movendo.
7. Com 2+ casos visíveis, o painel **"Possíveis encontros entre casos"**
   sinaliza quando pontos de dois casos estiveram próximos no tempo e no
   espaço (até 200m e 10min de diferença, por padrão) — um indício de
   possível conexão entre os monitorados, a ser confirmado por outros meios.
8. Use os controles de reprodução para animar o deslocamento do caso ativo
   no mapa. O orçamento total de tempo do playback é fixo (entre ~20s e
   ~90s, dependendo da quantidade de pontos) e distribuído entre os trechos
   numa escala log do intervalo real — não trava com rastros de centenas de
   pontos por minuto nem passa rápido demais em logs esparsos de dias.
9. "Gerar vídeo do deslocamento" grava a animação do caso ativo como
   `.webm`, desenhando também o círculo da zona de exclusão quando houver.
10. "Exportar relatório (PDF/imagem)" gera um resumo do caso ativo com
    cabeçalho, mapa, contagens, lista de violações/anomalias, narrativa
    automática e anotações (texto e fotos), para anexar a despacho/relatório.
11. Em eventos, violações e possíveis encontros há um botão **"+ nota"** para
    anexar uma anotação de texto e/ou foto (com uma anotação simples em cima —
    caneta ou texto) — útil para registrar confirmações, dúvidas ou evidência
    visual. Um painel **"Anotações"** no fim da página reúne todas, com
    editar/remover. **Dando duplo clique num marcador do mapa** (evento,
    ponto de interesse ou local frequente) abre direto o mesmo modal de
    anotação, sem precisar achar o item na lista.
12. **"Pontos de interesse"**: marque manualmente um local (endereço da
    vítima, do crime etc.) clicando em "+ Adicionar ponto de interesse" e
    depois no mapa — fica visível independente do caso ativo, para comparar
    com o rastro. Ao anotar (ou editar depois, pela lista, pelo painel de
    anotações ou com duplo clique no marcador), dá para escolher o ícone
    entre 24 emoji, incluindo vários voltados a investigação (👤 pessoa, 🕵️
    suspeito, 👮 policial, 🚗🚙🚓🏍️ veículos, 💀 local de morte, 🩸 cena de
    crime, 🔫 arma, 💰 valores, 📱 celular, 🚪 arrombamento, 🏥 hospital,
    entre outros — passe o mouse sobre cada um pra ver o nome).
13. **"Narrativa automática"**: monta um rascunho cronológico em texto a
    partir das violações, anomalias, encontros e anotações do caso ativo —
    "Gerar narrativa" e "Copiar" para colar num relatório/despacho.
14. **"Locais frequentes (padrão de vida)"**: agrupa por proximidade os
    pontos do caso ativo visitados repetidamente, com uma heurística simples
    de horário (predomínio noturno → possível residência; predomínio diurno
    em dia útil → possível trabalho) — é um indício, não uma identificação
    confirmada, por isso também aceita anotação e ícone customizado. Um local
    que não fizer sentido pode ser tirado da lista/mapa com "Ocultar" (não
    apaga os eventos, só o marcador).

## Formatos de entrada suportados

### XLSX de sistemas de rastreamento de tornozeleira (ex.: SAC24)

Planilha com (idealmente) duas abas, localizadas pelo conteúdo, não pelo nome:

- uma aba de **ficha do monitorado**, em pares rótulo/valor, com campos como
  `Nome Completo:`, `CPF:`, `ID Monitorado:`, `Equipamento:`,
  `Endereço Regulamentado:`, `Raio de Restrição:`, `Latitude de Referência:`,
  `Longitude de Referência:`, `Processo Judicial:` — o que for reconhecido
  vira o cabeçalho do caso e a zona de exclusão no mapa; o que faltar
  simplesmente não aparece, sem quebrar a análise do rastro;
- uma aba de **log de rastreamento**, com uma linha por posição de GPS:
  `Data`, `Hora`, `Latitude`, `Longitude`, `Altitude (m)`, `Logradouro`,
  `Alarme/Status` (`Regular`/`Violação`), `Sinal/Dispositivo`.

Os episódios de violação da zona de exclusão são recalculados a partir do
status `Violação` de cada linha (agrupando trechos consecutivos, tolerando
falhas de sinal de até 3 minutos), não copiados de um resumo em texto que a
planilha porventura já traga — então cobrem violações que uma síntese manual
poderia ter arredondado ou deixado de fora.

### PDF "Relatorio de Rastro de Monitorados SAC24"

O PDF que o SAC24 gera a partir de uma consulta por endereço + raio +
período (o que costuma ser juntado ao Projudi como certidão) é reconhecido
automaticamente pelo título e lido por um parser próprio
(`src/parsers/sac24PdfParser.js`):

- **Parâmetros utilizados** (1ª página): endereço, latitude/longitude e raio
  da consulta viram a **"Área consultada"** no cabeçalho do caso e o círculo
  tracejado no mapa — é o raio da busca do relatório, **não** uma zona de
  exclusão, então nenhum ponto é marcado como violação por estar dentro dele
  (a distância de cada ponto até o centro aparece no popup);
- **Legenda**: nome, sexo, CPF, prontuário SIGEP e equipamento do monitorado;
- **Posicionamentos**: data/hora, latitude, longitude, logradouro, altitude,
  alarmes (ex.: `uMov`, `gprs`, mantidos como vieram) e eventos (`gps`,
  `sim1`, `tLig`... no campo de sinal);
- processo, referência do movimento e assinatura vêm do carimbo do Projudi.

O layout desse PDF tem colunas estreitas — nome, latitude e longitude
quebram em duas linhas (`-25.516` / `89` = `-25.51689`) — e, no fim de
algumas páginas, a parte quebrada de uma linha é impressa no topo da página
seguinte. O parser usa a data/hora de cada linha como âncora, remonta as
células quebradas e devolve esse "transbordo" à linha certa.

### CSV / PDF de logs de acesso/geolocalização genéricos

CSV (ou PDF com texto selecionável, exportado da mesma tabela) com as colunas:

```
account_number, cpf, dt_hr_criacao_utc-3, context_device_model,
sistema_operacional, versao_so, context_latitude, context_longitude,
logical-port-ip, dt_hr_envio_utc-3, acao_evento
```

O parser de PDF localiza o cabeçalho da tabela pelas mesmas colunas e
reconstrói as linhas pela posição horizontal do texto — funciona bem para
PDFs gerados a partir de uma tabela real (texto selecionável), mas **não**
funciona com PDFs escaneados (imagem). Nesse caso, prefira o CSV/XLSX.

Nesse formato (sem zona de exclusão), o painel usa como sinal de anomalia a
velocidade implícita entre dois pontos consecutivos — veja abaixo.

## Detecção de anomalias

- **Com zona de exclusão** (XLSX com coordenadas de referência): anomalia =
  episódio com status `Violação`, agrupado com início/fim/duração/distância
  mínima até a referência.
- **Sem zona de exclusão** (CSV/PDF genérico): um trecho entre dois pontos
  consecutivos é sinalizado quando a velocidade implícita (distância/tempo)
  ultrapassa 250 km/h — indício de possível falha ou burla do dispositivo,
  não uma conclusão definitiva.

## Modo de deslocamento estimado

A mesma velocidade implícita entre pontos consecutivos também é usada para
estimar o modo de deslocamento em cada trecho: parado (≤1 km/h), a pé (≤7
km/h), bicicleta (≤25 km/h) ou carro/moto (acima disso). Aparece na coluna
"Modo" da tabela de eventos, num resumo por modo (distância/tempo/% do
trajeto) e na narrativa automática. Opcionalmente, o trajeto no mapa pode ser
colorido por modo em vez da cor sólida do caso ("Colorir trajeto por modo de
deslocamento", acima do mapa) — os PONTOS (marcadores) também mudam de cor
pelo modo, tanto no modo "Ver tudo" quanto no "Rastro", parado ou durante a
reprodução. É uma heurística por faixa de velocidade, não uma medição real —
as faixas se sobrepõem na prática (carro parado no trânsito anda como uma
caminhada) e funciona melhor com pontos densos (tipo o rastro do SAC24) do
que com logs esparsos de CSV/PDF genérico.

## Vídeo do deslocamento

O vídeo gerado segue a mesma opção "Exibição no mapa" (acima do mapa): em
"Ver tudo" o trajeto vai se acumulando do início ao fim; em "Rastro (últimos
N pontos)", o vídeo mostra só a janela móvel dos últimos N pontos, igual ao
mapa ao vivo — útil pra gerar um vídeo mais curto/focado num trecho, sem o
resto do trajeto poluindo a cena.

Se um ponto do trajeto tiver foto anexada (anotação com foto), o vídeo pausa
mostrando essa foto em tela cheia por alguns segundos antes de continuar a
animação — útil pra emendar uma foto do local, de um documento ou de uma
câmera no meio do trajeto reproduzido. A duração de cada pausa (padrão 5s) é
configurável no botão "⚙" ao lado de "Gerar vídeo do deslocamento".

## Lacunas de sinal

O painel **"Lacunas de sinal"** aponta, para o caso ativo, os trechos em que
não se pode afirmar onde o monitorado estava:

- **Sem registro**: dois registros consecutivos com intervalo maior que o
  limite (padrão 5 min, ajustável na tela) — e pelo menos 3x o intervalo
  típico do próprio arquivo, para não gerar alertas em logs naturalmente
  esparsos. Mostra a última posição antes e a que distância o monitorado
  "reapareceu".
- **Posição repetida**: coordenadas exatamente iguais (5 casas decimais,
  ~1 m) por mais que o limite (padrão 10 min). Um GPS fazendo leituras
  novas oscila mesmo com a pessoa parada; coordenada idêntica minuto a
  minuto indica que o equipamento repetiu a última posição. Pode ser perda
  do sinal de GPS ou economia de bateria com o monitorado parado — o arquivo
  não permite distinguir. Nos relatórios SAC24 analisados, esses trechos
  coincidem com a marca `gps` na coluna Eventos (o painel informa em
  quantos registros ela aparece, sem interpretar o código).

As lacunas entram também no resumo do caso, na narrativa automática e no
relatório exportado, e aceitam anotação ("+ nota").

## Possíveis conexões entre casos

Com dois ou mais casos visíveis simultaneamente, a página procura pares de
pontos (um de cada caso) que estiveram a até 200m de distância e 10min um do
outro, agrupando ocorrências próximas no tempo num único episódio. É apenas
um indício estatístico de coincidência de tempo/local — não é prova de
encontro nem leva em conta contexto (ex.: local público de grande circulação).

## Mapa

Os tiles vêm da Esri (`server.arcgisonline.com`, sem cadastro nem API key),
com o tile server padrão do OpenStreetMap como alternativa automática — se um
provider não conseguir carregar tiles (rede bloqueada, política do provider
mudou, como já aconteceu com a CARTO), a página detecta e troca para o
próximo sozinha; se todos falharem, mostra um aviso no lugar do mapa base (os
pontos, trajetos e ícones continuam funcionando normalmente, só o fundo do
mapa que fica em branco). Para adicionar/reordenar providers, edite
`TILE_PROVIDERS` em `src/map/mapView.js` — cada um precisa liberar CORS nos
tiles, para que o exportador de vídeo/relatório consiga ler o mapa de volta
via `<canvas>`.

Se o mapa aparecer sem o fundo (só pontos/linhas num fundo cinza) mesmo com
internet normal, abra o Console do navegador (F12) com a página aberta e veja se
há erros de rede envolvendo `arcgisonline.com` ou `openstreetmap.org` — pode
ser bloqueio de ad-blocker/extensão de privacidade do navegador ou de rede corporativa.

O scroll do mouse sobre o mapa não dá zoom (rola a página normalmente, como em
qualquer outra parte do painel). O zoom fica nos botões "+"/"-" no canto
superior esquerdo do mapa, ou nos gestos de zoom padrão do navegador/trackpad
(pinça, Ctrl/Cmd + scroll).

## Fuso horário

Datas/horas dos três formatos são tratadas como horário de Brasília (UTC-3,
sem horário de verão desde 2019) — tanto na exibição quanto nos filtros de
período — independente do fuso configurado no sistema de quem usa a página.

## Estrutura do projeto

```
index.html              A página (painel: mapa, linha do tempo, playback)
dashboard/              CSS e JS do painel
src/parsers/            Leitura de CSV, XLSX e PDF -> registros normalizados
src/map/                Mapa (Leaflet), zona de exclusão e captura de tiles para vídeo/relatório
src/timeline/           Linha do tempo (canvas)
src/playback/           Controlador de reprodução/animação
src/anomalies/          Detecção de velocidade implausível, violação de zona e conexões entre casos
src/annotations/        Anotações (texto/foto) em memória + modal de nota + editor de foto
src/patterns/           Detecção de locais frequentes (padrão de vida)
src/narrative/          Narrativa automática em texto a partir do que foi calculado
src/report/             Exportação de vídeo e relatório (PDF/imagem)
src/ipgeo/              Geolocalização por IP (opt-in)
lib/                    Bibliotecas de terceiros vendorizadas (Leaflet, PapaParse, pdf.js, SheetJS, jsPDF)
scripts/generate-icons.js  Gera os ícones/favicon (dev-time)
```

## Desenvolvimento

As bibliotecas em `lib/` são copiadas do `node_modules` (não usamos CDN: a página
funciona sem depender de terceiros além dos tiles do mapa). Para atualizar:

```
npm install
cp node_modules/leaflet/dist/leaflet.{js,css} lib/leaflet/
cp node_modules/papaparse/papaparse.min.js lib/papaparse/
cp node_modules/pdfjs-dist/legacy/build/pdf.min.mjs node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs lib/pdfjs/
cp node_modules/jspdf/dist/jspdf.umd.min.js lib/jspdf/
cp node_modules/xlsx/dist/xlsx.full.min.js lib/xlsx/
```
