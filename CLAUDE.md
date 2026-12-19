# Faceless Studio — guia para quem for trabalhar neste repositório

## O que é

Programa em Python que transforma um roteiro em JSON em um vídeo MP4 narrado: voz por IA (edge-tts),
legendas palavra a palavra em estilo karaokê, cenas com layout adaptado automaticamente ao conteúdo
(lista, número, gráfico, comparação, citação, imagem), e imagens geradas por IA. Serve para produzir
vídeos "faceless" para YouTube sem o criador aparecer na câmera. Está na v0.14.0 (versão única em
`studio/__init__.py`), desenvolvido de forma incremental (v0.1 → v0.3.2 no chat; v0.4 → v0.6 no Claude Code:
interface Tkinter, interface web e cenas com vídeo de fundo).

Dono do projeto: Renato Douglas, enfermeiro/coordenador com perfil técnico (Python, dados), cursando
pós em ML/MLOps. Primeiro canal: "Dados na Saúde".

## Estrutura de pastas (IMPORTANTE — não mudar sem avisar)

Este repositório tem DOIS tipos de conteúdo, deliberadamente separados:

```
D:\Faceless\                      <- raiz do repositório git
├── faceless_studio\              <- SÓ o código do programa (isto é "o produto")
│   ├── main.py
│   ├── web.py / webui\ / abrir_studio.bat  <- interface web (v0.5), só orquestra o main.py
│   ├── gui.py / abrir_studio_simples.bat   <- janela Tkinter antiga (v0.4.0)
│   ├── studio\
│   ├── tests\
│   ├── setup.bat / run.bat / setup.sh / run.sh
│   └── .env.exemplo
└── canais\                       <- dados dos canais, FORA do código
    └── dados-na-saude\
        ├── teste_3cenas.json     <- roteiro de teste validado
        ├── .env                 <- chaves de API deste canal (NUNCA commitar)
        ├── assets/generated/    <- cache de imagens IA
        ├── temp/                <- arquivos intermediários de uma renderização
        └── output/              <- vídeo final, srt, folha de revisão de imagens
```

Motivo da separação: quando o programa for atualizado (nova versão do `faceless_studio/`), os dados dos
canais (roteiros, imagens já geradas, vídeos) não podem ser perdidos. Por isso `canais/` nunca fica
dentro de `faceless_studio/`.

Isso é suportado nativamente pelo código: em `main.py`, `project_dir = script.parent` — ou seja, tudo
que um roteiro gera (assets/generated, temp, output) fica ao lado do PRÓPRIO arquivo de roteiro, não da
instalação do programa. Por isso o roteiro pode morar em qualquer lugar, incluindo fora do repositório
do programa.

## Arquitetura do código

- `web.py` + `webui/` — interface web local (v0.5, a principal): `webui/app.py` (FastAPI, só 127.0.0.1,
  confere Host/Origin; só serve `assets/generated` e `output`), `webui/jobs.py` (roda o `main.py` como
  subprocesso, UTF-8, progresso por parsing do log, 1 job por vez, cancelar = `taskkill /T`) e
  `webui/frontend/` (React + TypeScript + Vite). O `dist/` compilado É versionado (Node só é preciso para
  alterar o front: `npm install && npm run build`). Não contém lógica de render. `main.validate_script()`
  é reaproveitada pela API. Aberta por `abrir_studio.bat`; `web.py --channels PASTA` aponta outra pasta de
  canais (usado para testar sem tocar nos dados reais). Salvar reformata o JSON do roteiro e cria `.bak`.
  Testes em `tests/test_webui.py` (precisam de `requirements-dev.txt`).
- `gui.py` — janela Tkinter antiga (v0.4.0, agora `abrir_studio_simples.bat`), sem dependências pip. NÃO contém lógica de render: monta a linha
  de comando e roda `main.py` como subprocesso (`--script` absoluto, `--images-only`, `--preview`,
  `--image-provider`, `--regen`, `--strict-images`, `--no-voice`), lendo a saída em tempo real. Procura canais
  em `../canais`. Cancelar usa `taskkill /T` para matar também o ffmpeg. Aberta por
  `abrir_studio_simples.bat` (usa `.venv\Scripts\pythonw.exe`). Foi aberta e validada na máquina do Renato.
- Cenas 3D / minissérie (v0.14, EXPERIMENTAL, PR de rascunho, 18/12/2026; Node 22.12+ por causa do puppeteer-core 26): campo `cena3d` (layout `cena3d`). `studio/scene3d.py` valida,
  herda estado (`relogio`/`olhos`/`camera`/`dia` + `sentado`) sobre o roteiro INTEIRO (`chain_states`, vale para render parcial), calcula os MARCOS de tempo (`marcos()`), sintetiza os efeitos
  sonoros desses marcos (numpy) e chama `render3d/render.mjs` (Node + Three.js + Chrome/Edge headless via puppeteer-core),
  que devolve MP4 mudo com `frames` exatos (tempo máximo + encerramento do navegador + 1 nova tentativa por software); o main trata como cena de vídeo (`render_video_scene` com camada vazia).
  Cenário único `render3d/cenarios/quarto.js` (desenho determinístico por `t`; overlays 2D numa tela virtual de 1080 de
  largura). Legenda do Studio desligada na cena quando a fala vai no balão/grito. Roteiro: `canais/cotidiano/ep01_so_mais_5_minutos.json`.
  Validado só no Linux (WebGL por software, `--no-voice --draft`); FALTA testar no Windows do Renato (Chrome/Edge com GPU) e
  com voz real. Testes: `tests/test_scene3d.py` (`FACELESS_TEST_3D=1` liga o render real). `render3d/node_modules` fora do Git.
- Experimento de personagem por IA (23/11/2026, SÓ etapas 1-2, nada de motor ainda): `tools/personagem_teste.py` gerou 1 personagem (Marina, `canais/geeklab/personagens/teste_marina/`) em 4 expressões pelo Gemini (R$ 2,48 estimados, 4 x R$ 0,62, 3:4 2K, ~15 s cada). A 1ª imagem só por texto e as 3 seguintes com a 1ª como IMAGEM DE REFERÊNCIA (`gen_gemini` agora aceita `cfg['references']` e `cfg['prompt_suffix']`; antes o sufixo "Widescreen 16:9" era sempre anexado, inclusive em retrato). Resultado (`tools/personagem_avaliar.py`): caixa do personagem idêntica ao pixel nas 4, cabeça/corpo deslocados 0-2 px, cores dentro de 2-4/255; a troca só de rosto ou só de boca sobre o corpo-base fica sem emenda. O Gemini devolve JPEG (sem transparência real): fundo magenta sólido + recorte por cor funcionou (halo quase invisível). Limites vistos: enquadramento termina na coxa; cabeça NÃO separável do corpo (cabelo sobre o cardigan), então inclinar a cabeça sozinha não dá; só 1 personagem testado.
- Personagens por RECORTES (v0.13, protótipo): `studio/cutout.py` + pasta `personagens/<nome>/` (manifesto `personagem.json`); ficha com `"asset"`. Marina em `canais/geeklab/personagens/marina/`, roteiro `prototipo_marina.json`. Boca por vogal com abertura gradual, piscar, expressões, inclinação suave; ~0,17 s/quadro. Só 4 expressões; piscar/bocas intermediárias são aproximações; 1 personagem testado. Mudança de código a lembrar: `gen_gemini` aceita `references`/`prompt_suffix`. NÃO feito: 2º personagem por recortes, gestos de braço, interface web/guia para `asset`, expressões extras (olhos fechados/boca intermediária reais).
- Bonecos v0.11 (protótipo v3 do GeekLab, `canais/geeklab/prototipo_v3.json`, 22,7 s): cabeça inclina/acena (`_Ink.rot` gira os pontos da cabeça), ouvinte reage com atraso (`REACT_DELAY`) e com gesto, boca por vogal (`mouth_shape`), 3 planos `wide`/`speaker`/`reaction` calculados por geometria para NUNCA cortar o outro personagem (`Stage._rect`; teste cobre vertical e horizontal), câmera desliza entre cenas (`GLIDE_S`), campo `demo` (+`demo_at`) = tela na parede com `ninja_water`/`formula` (`studio/toon_props.py`; `visual` já é o subtítulo do cartão, por isso o nome), SRT sem sobreposição (`fix_srt_overlaps` + `srt_blocks(scene_total)`). Enfermeiro: ficha com `preset: nurse`/`outfit`/`accessories`/`hair: short` (roteiro `canais/geeklab/prototipo_enfermeiro.json`). v4 (`prototipo_enfermeiro_v4.json`): personagens maiores (`unit` 1.30, x 0.26/0.74), ouvinte reage à ênfase do falante, `demo` `hero_hit` com `frame: bubble`. Voz gravada (v0.12): cena com `audio` usa a gravação do Renato; `studio/align.py` (faster-whisper local, opcional via `requirements-voz.txt`, ou `<áudio>.palavras.json`) dá os tempos, NUNCA o edge-tts; relatório de confiança (`align.assess`): `erro` = para antes de renderizar; `--recording-sheet`; fim do render imprime "CONFERIR ANTES DE PUBLICAR" e grava `<vídeo>_alinhamento.txt`; gravações em `**/audio/` são ignoradas pelo Git (sintéticos em `audio_ensaio/` não). Precisão medida: mediana 40 ms. Teste de aceitação com a VOZ REAL do Renato pendente (ele precisa gravar as falas do Téo; roteiro `prototipo_enfermeiro_v4_minha_voz.json`). Ideia discutida, NÃO feita: vozes mais expressivas por API (Gemini TTS/ElevenLabs) e clonagem. Pendente: a interface web ainda não lista `demo`/`reaction`/`preset`/`outfit`; o v2 do protótipo não estava no repositório.
- Bonecos animados / cartum (v0.10, MVP): `studio/toon.py` = personagens DESENHADOS POR CÓDIGO (Pillow, camadas RGBA
  por personagem, supersampling 2x) + `Actor` (boca por sílaba sincronizada com `Word.start/end`, piscar determinístico
  com trecho fechado, olhar, gestos, 7 emoções) + `Stage` (cenário `room`/`plain`/imagem + câmera wide/speaker por
  recorte `resize(box=)`). `video.render_frames` manda os quadros RGB para o stdin do FFmpeg (legenda `topbox` e
  fades entram no mesmo comando). Cena de cartum = `speaker` (layout `toon`); bloco `toon.characters` (máx. 2).
  `main.py`: voz = `voice` da cena > voz do personagem > global. `text_script.dialogue_from_text` converte
  `Nome (emoção) [gesto]: fala` em roteiro (exatamente 2 nomes, >=3 falas, >=70% das linhas); a voz vem do NOME
  (termina em "a" = Francisca), nunca igual nos dois; a opção `voice` do painel NÃO vale no diálogo
  (`dialogue_voices` vale). ~0,04 s/quadro => ~5 s por segundo de vídeo. Pedido do Renato: GeekLab primeiro, 2
  personagens, SEM copiar os personagens do canal de referência (@meme_animado), sem API de vídeo. Ainda não feito:
  sentar/andar, 3+ personagens, narrador, trocar roupa/cenário pela interface, acabamento do desenho (cabelo).
- Roteiro em texto (v0.9): `studio/text_script.py` converte texto simples em roteiro (parágrafo = cena; frases
  agrupadas; abreviações protegidas; `Título:`; `Fonte:` -> campo `fontes`, não narrado), SEM IA. `webui/importer.analyze`
  detecta JSON (começa com `{` ou bloco ```json) x texto e aceita `options` (format, scene_size, images, provider,
  voice, title). Estimativa de custo = `importer.GEMINI_IMAGE_BRL` (R$ 0,62, medido). Pedido do Renato (22/11/2026):
  ele usará DADOS REAIS de artigos publicados, então o vídeo NUNCA mostra "A VERIFICAR"/"ilustrativo"; o guia de IA
  manda usar só os dados fornecidos (fonte em `source`) e, sem dado, não criar número/gráfico (lacuna em `revisar`).
- Roteiros de IA (v0.8): `guia_roteiro_ia.md` (texto para colar no Claude/ChatGPT/Gemini, servido por
  `GET /api/guide`), `webui/importer.py` (extrai o JSON do texto colado, valida com `main.validate_script`,
  grava como arquivo NOVO com `open(..., 'x')`: nunca sobrescreve) e `studio/script_check.py` (avisos por
  cena/campo: erro, verificar, aviso). Campo `revisar` (lista de textos, por cena ou no roteiro) = itens que uma
  pessoa precisa conferir; o motor ignora, a interface mostra. Regra de ouro do guia: não inventar dado;
  sem fonte => `"source": "A VERIFICAR"` + `revisar`. NÃO há chamada a API de LLM no produto (decisão do
  Renato: comparar os modelos à mão primeiro; "Diretor de IA" por API só depois). **Ao adicionar campo ou valor
  ao motor, atualize `script_check.py` (SCENE_KEYS etc.) E o guia**: `tests/test_import.py` falha se divergirem.
- Animação e vertical (v0.7): `studio/chart_anim.py` desenha barras/linha em ASS (`\\clip` animado dentro de
  `\\t`; linha = caminho ida-e-volta com `\\bord` grosso); `layouts.layout_chart` usa o animado por padrão e cai
  para `charts.py` (matplotlib) com `"animate": false` ou barras agrupadas. `studio/ass_helpers.py`
  (`style`, `ev(min_dur=...)`) é compartilhado; eventos de contagem DEVEM usar `min_dur` pequeno (senão se
  sobrepõem). `subtitles.caption_metrics()` + `write_scene_ass(font_path=...)` medem a largura real (o tamanho
  ASS rende texto 16% mais estreito que o do Pillow: `PIL_PER_ASS`). `Ctx.portrait/bottom/src_y` adaptam os
  layouts ao vertical (legenda sobe para ~78% da altura; conteúdo termina em 68%). Entradas `punch`/`flash`
  e movimentos novos em `studio/video.py` (`ENTRIES`, `motion_exprs(punch_frames=...)`). `ImageBank(orientation=)`
  gera imagens no formato do vídeo. `--draft`/`--preview` mantêm o formato em 720p (`draft_resolution`).
  Versão única: `studio/__init__.py`. Exemplo: `exemplo_shorts.json`. Ainda sem vídeo IA nem personagem animado.
- Cena de vídeo (v0.6): `"video"` (+ `video_start`/`video_end`) vira o layout `video` (prioridade sobre
  imagem). `studio/video.py`: `prepare_clip()` recorta/enche o quadro/descarta o áudio e guarda em cache em
  `temp/`; `render_video_scene()` faz o loop (`-stream_loop`), sobrepõe a sombra (`visuals.shade_overlay`) e
  as legendas. `main.resolve_videos()` valida os arquivos antes de renderizar. Biblioteca por canal em
  `assets/media` (ignorada pelo Git; API em `webui/library.py`). "Vídeo IA" = futuro: gerar um MP4 em
  `assets/media` e preencher `video`, sem mudar o motor. Vídeo importado vem do usuário: lembrar de licença.
  Detalhe: `--scenes N-N` + `--output` já fazia prévia de uma cena; a interface usa isso ("Prévia desta cena").
- `main.py` — CLI e orquestração. `ROOT` = pasta onde `main.py` está (só usada como fallback para achar
  o workflow padrão do ComfyUI). `project_dir = script.parent` (ver acima).
- `.env` — carregado em ordem de prioridade via `os.environ.setdefault` (quem carrega primeiro "ganha"):
  primeiro `project_dir/.env` (chaves específicas do canal), depois `ROOT/.env` (fallback compartilhado
  entre canais). Nunca commitar `.env` com chaves reais — `.env.exemplo` é o único template versionado,
  em branco. O `.gitignore` da raiz já exclui `.env`, `**/.env`, `.venv/`, `**/temp/`, `**/output/`,
  `**/assets/generated/` e os pacotes `.zip`/FFmpeg.
- `studio/util.py` — `check_ffmpeg()` valida que ffmpeg/ffprobe existem E que os filtros/encoders
  necessários estão disponíveis: `ass`, `zoompan`, `sidechaincompress`, `loudnorm`, `fade`, `libx264`.
- `studio/voice.py` — narração via edge-tts; captura os eventos `WordBoundary` (timing palavra a
  palavra, em unidades de 100ns); cache em disco por hash de voz+texto+rate.
- `studio/subtitles.py` — alinhamento fuzzy (NFKD, acentos) das palavras da narração com o texto do
  roteiro; gera legendas ASS (com tags `\k` de karaokê) e SRT.
- `studio/video.py` — zoompan usando a variável `on` (contínua pela cena inteira, não reseta por
  frame — isso foi um bug real da v0.1); concatenação final dos clipes.
- `studio/audio.py` — ducking de música de fundo (`sidechaincompress`) sob a narração + `loudnorm`
  mirando -14 LUFS integrado (referência do YouTube).
- `studio/charts.py` — gráficos via matplotlib (backend `Agg`, headless), compostos sobre o fundo
  temático da cena.
- `studio/layouts.py` — detecção automática do layout pelo CONTEÚDO do JSON da cena (presença de
  `items`, `number`, `chart`, `compare`, `quote`, `prompt`/`image`) — ver `detect_layout()`. Cada layout
  tem sua própria função de desenho em `BUILDERS`.
- `studio/images_ai.py` — geração de imagem por IA com fornecedores plugáveis via `PROVIDERS` dict:
  `pollinations`, `openai`, `gemini`, `comfyui`. Cache em `assets/generated/` + `manifest.json`
  (fingerprint de prompt+style+provider+config decide quando regenerar). Chaves via variáveis de
  ambiente: `OPENAI_API_KEY`, `GEMINI_API_KEY`, `POLLINATIONS_API_KEY` (opcional).

## Fornecedores de imagem — decisão já tomada

- Renato tem acesso de API tanto à OpenAI quanto ao Gemini (assinatura paga em ambos).
- Fornecedor principal escolhido: **Gemini** (`gemini-3.1-flash-image`), por custo/qualidade. OpenAI
  (`gpt-image-2`) fica como alternativa para comparar qualidade quando necessário.
- Achado real de teste: Pollinations grátis (`pollinations`) marca a imagem com um watermark
  "pollinations." no canto, **mesmo enviando `nologo=true`** — o nível anônimo ignora esse parâmetro.
  Registrar uma conta gratuita em enter.pollinations.ai e usar `POLLINATIONS_API_KEY` resolve, sem
  precisar de plano pago.
- Ideia para o futuro (NÃO prioridade agora, só documentando): um "comparador" que gere a mesma cena em
  2+ fornecedores ao mesmo tempo e deixe escolher a melhor antes da montagem final.

## Ambiente Windows do Renato — já resolvido, não precisa redescobrir

- FFmpeg: a build **"essentials"** do gyan.dev já basta (tem `libass` e `libx264`). O texto de erro
  dentro de `setup.bat` já foi corrigido para "essentials" (v0.4.0).
- Ele tem três Pythons instalados: Anaconda, Microsoft Store, e um em
  `C:\Users\User\AppData\Local\Python\bin\python.exe`. **O Python do Anaconda tem o módulo `ssl`
  quebrado nessa máquina** (`ImportError: DLL load failed while importing _ssl`), o que quebra o pip
  dentro do `.venv` se o `setup.bat` pegar esse Python primeiro no PATH. Resolvido recriando o `.venv`
  manualmente a partir do Python local funcional. Se o problema voltar (ex: numa reinstalação), a causa
  é essa.
- Primeiro vídeo real (narração edge-tts real + imagem real via Pollinations) já foi gerado e
  **validado de verdade** (não só "rodou sem erro"): 1920x1080 @ 30fps, áudio -17.6dB médio / -1.4dB
  pico, legendas karaokê sincronizadas palavra a palavra, lista e gráfico renderizando como esperado.
  Único problema real encontrado foi o watermark do Pollinations (acima).

## Testes

`tests/` usa pytest + `tests/fake_apis.py` (servidor HTTP local mockado) para testar os 4 fornecedores
de imagem offline, sem gastar API de verdade nem precisar de rede. Rodar a suíte depois de qualquer
mudança em `images_ai.py`, `layouts.py`, `subtitles.py` ou `video.py`. Doutrina já seguida nas versões
anteriores: toda correção reportada foi primeiro verificada (reproduzida de fato), depois corrigida com
o mínimo necessário, com teste de regressão adicionado, antes de reempacotar — manter essa disciplina.

## Estado atual / próximos passos

- Repositório GitHub: https://github.com/renatdoug/facellesStudio (raiz local em `D:\Faceless`). O push
  inicial falhou por causa dos binários do FFmpeg terem entrado no primeiro commit (>100MB) — corrigido
  com `git rm --cached` + `.gitignore` na raiz + `git commit --amend`. Repositório confirmado limpo
  (sem FFmpeg/zips no histórico).
- Em andamento: reteste do roteiro `canais/dados-na-saude/teste_3cenas.json` usando Gemini como
  fornecedor de imagem — o JSON ainda está com `"provider": "pollinations"` (conferido em 22/11/2026);
  para testar o Gemini, escolher "gemini" no seletor da interface (ou `--image-provider gemini`) e
  confirmar que `GEMINI_API_KEY` está no `.env` do canal e que a geração funciona sem o watermark.
- Janela Tkinter (v0.4.0) abriu na máquina do Renato e rodou "Gerar imagens" (cache do Pollinations) com log em
  tempo real, e a "Prévia de 2 cenas" gerou `output/preview.mp4` (16,9 s, 1280x720, 11 s de render).
  Ainda não testados: vídeo completo, Cancelar e o Gemini.
- Interface web v0.5 construída a pedido do Renato (ele não gostou da Tkinter). Verificada no navegador
  em cópia temporária do canal: carrega canais/cenas, edita e salva, roda a prévia (`--no-voice`) com
  progresso e toca no player. NÃO testado: geração real de imagem/voz pela web, Cancelar, chaves de API.
  Fora de escopo por ora: "Criar projeto com IA" (roteiro gerado a partir de tema, via Gemini).
- Achado: a imagem em cache da cena 1 do `teste_3cenas.json` AINDA tem o watermark "pollinations.ai"
  (visto na interface); o teste com Gemini continua pendente.
- Teste real do Gemini (22/11/2026, feito pelo Renato, passo a passo): a chave criada no Google AI Studio vem em
  "nível gratuito" e o modelo `gemini-3.1-flash-image` responde HTTP 429 com `limit: 0` no free tier: **imagem
  exige faturamento ativado** no projeto (ele usou a "conta de faturamento de teste" com R$ 30 de crédito). Depois
  disso: 1 imagem 16:9 em 2K (2752x1536) levou 17 s, saiu **sem marca d'água** e custou **~R$ 0,62** (saldo
  30,00 -> 29,38). Cada "Gerar de novo" cobra de novo. Ideia ainda NÃO testada: `"images": {"image_size": "1K"}`
  no roteiro para baratear (o preço por tamanho não foi verificado). Pendente: vídeo completo com voz real
  (o 1º render saiu mudo porque "Teste sem voz" ficou marcado em Opções) e a comparação Gemini x OpenAI.
- Achado do 1º vídeo real com voz (22/11/2026): o edge-tts deixa ~0,87 s de silêncio DEPOIS da última palavra
  (e ~0,17 s antes da primeira). Isso criava 1,4 s de pausa entre cenas (2,1 s com `fade`). Corrigido na v0.8.1
  (`voice.speech_seconds` + campo `pause`). Para ritmo de Short prefira `punch`/`flash`/`cut` em vez de `fade`.
- 1º Short vertical real (22/11/2026): formato, `pop`, barras/linha animadas e contagem funcionaram. Achados: (a) `fade`
  na última cena = ~1,4 s de silêncio; (b) gancho fraco (tela vazia ~1,5 s) -> v0.8.2: 1ª cena com `punch`/`flash`
  começa na hora e `"at": 0` põe o elemento no 1º quadro; (c) AINDA falta: fecho é cartão parado/vazio, fonte
  ("Fonte: ...") pequena e cinza, nenhuma ilustração (plano: testar 1–2 imagens Gemini em 9:16, ~R$ 0,62 cada).
- Short vertical com imagens Gemini (22/11/2026): 2 imagens 1536x2752 (9:16, 2K) em ~29 s. A de equipamento
  ficou excelente (traçados abstratos, sem números); a do gancho veio como faixa horizontal no meio de fundo liso:
  em vertical o prompt DEVE pedir "full-bleed ... fills the entire frame edge to edge, no empty margins" (agora no
  guia). O saldo do AI Studio atrasa no painel, mas fechou: 30,00 -> 29,38 (1ª imagem) -> 27,51 depois de mais 3 imagens
  (2 do Short + 1 regerada) = **R$ 0,62 por imagem 2K, igual em 16:9 e em 9:16** (medido pelo Renato em 22/11/2026).
- Short vertical gerado de TEXTO (22/11/2026, v0.9): 4 imagens por prompts derivados do texto = R$ 2,49 (R$ 0,62 cada, a
  estimativa da prévia acertou). Imagens coerentes com a fala e 'full-bleed'. Achados: (a) legenda verde-água sobre imagem
  verde-água: o escurecimento da base era do horizontal -> v0.9.1 faz o degradê vertical cobrir a legenda (~75% da altura);
  (b) cena de 14 palavras = 6,4 s com 1 imagem parada (longo para Short). Ideias ainda NÃO feitas, aguardando o Renato:
  reaproveitar a imagem em 2 enquadramentos (`image_from`, sem custo de imagem) e opção de legenda maior (`caption_scale`).
- Decisão em aberto, não antecipar: se vale a pena construir o comparador de fornecedores (acima) ou
  seguir para outras melhorias — aguardar o Renato decidir depois de ver os resultados reais.
