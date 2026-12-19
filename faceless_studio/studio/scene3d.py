"""Cenas 3D (campo "cena3d"): minissérie com personagem low-poly num cenário 3D desenhado por código (Three.js).

Divisão do trabalho:
  - aqui (Python): valida o roteiro, herda o estado da cena anterior (relógio, olhos, câmera, dia), calcula os
    MARCOS de tempo da cena (quando o alarme toca, quando o relógio corre, quando o personagem levanta...), gera os
    efeitos sonoros desses mesmos marcos e guarda o clipe em cache;
  - `render3d/` (Node + Chrome/Edge sem janela): desenha o cenário quadro a quadro e entrega um MP4 mudo com o número
    exato de quadros. O Studio trata o clipe como uma cena de vídeo (legenda, fades e áudio iguais às outras cenas).

A fala da cena (`narration`) vira o pensamento do personagem: aparece num balão (`fala: pensamento`, padrão), num
letreiro gritado (`grito`) ou só na legenda normal do Studio (`nenhuma`).
"""
import hashlib
import json
import math
import os
import re
import shutil
import signal
import subprocess
import sys
import wave
from pathlib import Path

from .util import StudioError, ensure_dir

RENDER_DIR = Path(__file__).resolve().parent.parent / 'render3d'
CENARIOS = ('quarto',)
CAMERAS = ('aberta', 'media', 'perto', 'rosto')
OLHOS = ('fechados', 'semiabertos', 'abertos', 'arregalados')
DIAS = ('noite', 'dia', 'amanhecendo')
FALAS = ('pensamento', 'grito', 'nenhuma')
CONFIG_FIELDS = ('cenario', 'personagem')
PERSONAGEM_FIELDS = ('pele', 'cabelo', 'pijama', 'calca', 'cobertor')
SCENE_FIELDS = ('relogio', 'olhos', 'camera', 'dia', 'fala', 'alarme', 'som_alarme', 'soneca', 'salto', 'zzz',
                'levanta', 'alerta', 'selo', 'fim', 'antes', 'depois')
INHERITED = ('relogio', 'olhos', 'camera', 'dia')  # sem o campo, a cena continua de onde a anterior parou
DEFAULTS = {'olhos': 'fechados', 'camera': 'aberta', 'dia': 'noite', 'fala': 'pensamento'}
MAX_ANTES, MAX_DEPOIS = 4.0, 4.0
NODE_MIN = (22, 12)  # puppeteer-core 26 exige Node 22.12+ (o Node 20 saiu de suporte em abril/2026)
# Códigos de saída do render.mjs: 2 uso errado, 3 sem Chrome/Edge, 5 Node antigo -> não adianta tentar de novo.
NO_RETRY = (2, 3, 5)
SR = 48000
_HM = re.compile(r'([01]\d|2[0-3]):[0-5]\d')


# ------------------------------------------------------------------ validação

def validate_config(cfg):
    if not isinstance(cfg, dict):
        raise ValueError('"cena3d" do roteiro deve ser um objeto (ex.: {"cenario": "quarto"}).')
    if cfg.get('cenario', 'quarto') not in CENARIOS:
        raise ValueError('"cena3d.cenario" deve ser ' + ', '.join(CENARIOS) + '.')
    pers = cfg.get('personagem', {})
    if not isinstance(pers, dict):
        raise ValueError('"cena3d.personagem" deve ser um objeto de cores (pele, cabelo, pijama, calca, cobertor).')
    for k, v in pers.items():
        if k in PERSONAGEM_FIELDS and not re.fullmatch(r'#[0-9a-fA-F]{6}', str(v)):
            raise ValueError(f'"cena3d.personagem.{k}" deve ser uma cor no formato #RRGGBB.')


def validate_scene(spec, n):
    """Recusa o que impede de renderizar a cena 3D nº `n`."""
    if not isinstance(spec, dict):
        raise ValueError(f'Cena {n}: "cena3d" deve ser um objeto (pode ser vazio: {{}}).')
    for field, allowed in (('camera', CAMERAS), ('olhos', OLHOS), ('dia', DIAS), ('fala', FALAS)):
        if field in spec and spec[field] not in allowed:
            raise ValueError(f'Cena {n}: "cena3d.{field}" deve ser ' + ', '.join(allowed) + '.')
    if 'relogio' in spec:
        parts = str(spec['relogio']).split('>')
        if len(parts) > 2 or not all(_HM.fullmatch(p.strip()) for p in parts):
            raise ValueError(f'Cena {n}: "cena3d.relogio" deve ser "HH:MM" ou "HH:MM>HH:MM" (o relógio corre).')
    for field, top in (('antes', MAX_ANTES), ('depois', MAX_DEPOIS)):
        v = spec.get(field)
        if v is not None and (isinstance(v, bool) or not isinstance(v, (int, float)) or not 0 <= v <= top):
            raise ValueError(f'Cena {n}: "cena3d.{field}" deve ser um número de segundos entre 0 e {top:g}.')
    for field in ('alarme', 'soneca', 'zzz', 'levanta', 'alerta'):
        if field in spec and not isinstance(spec[field], bool):
            raise ValueError(f'Cena {n}: "cena3d.{field}" deve ser true ou false.')
    if 'salto' in spec and not isinstance(spec['salto'], (str, bool)):
        raise ValueError(f'Cena {n}: "cena3d.salto" deve ser um texto curto (ex.: "+5 MIN") ou true.')
    for field in ('selo', 'fim'):
        if field in spec and not (isinstance(spec[field], dict) and str(spec[field].get('titulo', '')).strip()):
            raise ValueError(f'Cena {n}: "cena3d.{field}" deve ter "titulo" (e, opcional, "episodio").')
    if spec.get('soneca') and not spec.get('alarme'):
        raise ValueError(f'Cena {n}: "cena3d.soneca" só faz sentido com "alarme": true.')


def extra_head(spec):
    """Segundos de cena ANTES da fala (alarme tocando, relógio correndo...)."""
    return float((spec or {}).get('antes') or 0)


def extra_tail(spec):
    """Segundos de cena DEPOIS da fala (o personagem levantando, o cartão final...)."""
    return float((spec or {}).get('depois') or 0)


# ------------------------------------------------------------------ estado e marcos

def scene_state(spec, prev=None):
    """Estado completo da cena: o que o roteiro pediu + o que continua da cena 3D anterior."""
    spec = spec or {}
    prev = prev or {}
    st = dict(DEFAULTS)
    for k in INHERITED:
        if k in prev:
            st[k] = prev[k]
    if 'relogio' in st:  # herda a hora em que a cena anterior TERMINOU
        st['relogio'] = str(st['relogio']).split('>')[-1].strip()
    if st.get('dia') == 'amanhecendo':
        st['dia'] = 'dia'
    if prev.get('sentado'):  # já levantou numa cena anterior: continua sentado
        st['sentado'] = True
    st.update({k: v for k, v in spec.items() if k in SCENE_FIELDS})
    return st


def end_state(state):
    """O que a próxima cena herda (relógio e dia no ponto em que esta terminou)."""
    out = {k: state[k] for k in INHERITED if k in state}
    if 'relogio' in out:
        out['relogio'] = str(out['relogio']).split('>')[-1].strip()
    if out.get('dia') == 'amanhecendo':
        out['dia'] = 'dia'
    if state.get('levanta') or state.get('sentado'):
        out['camera'] = 'aberta'
        out['olhos'] = 'abertos'
        out['sentado'] = True
    return out


def chain_states(scenes):
    """Estado de TODAS as cenas 3D do roteiro, em ordem: {índice (1, 2...): (estado, estado herdado)}.

    Calculado sobre o roteiro inteiro, e não só sobre as cenas escolhidas, para que renderizar uma cena isolada
    (`--scenes 5-5`, "Prévia desta cena" na interface, `--preview`) dê o mesmo resultado que o vídeo completo:
    a cena 5 continua com o relógio, os olhos, a câmera e o dia em que a cena 4 terminou."""
    from . import layouts  # import tardio: layouts carrega PIL e charts
    out, prev = {}, None
    for i, scene in enumerate(scenes, 1):
        if layouts.detect_layout(scene) != 'cena3d':
            continue  # cenas comuns no meio não interrompem a continuidade
        st = scene_state(scene.get('cena3d'), prev)
        out[i] = (st, prev)
        prev = end_state(st)
    return out


def marcos(state, head, speech_end, total):
    """Momentos (em segundos, dentro da cena) que o desenho e os efeitos sonoros usam."""
    r = lambda x: round(float(x), 3)  # noqa: E731
    m = {'olhos_em': r(head)}
    if state.get('alarme'):
        end = min(max(speech_end - 0.1, 1.0), total - 0.1) if state.get('soneca') else min(max(head + 1.0, 1.2), total)
        m['toque'] = [0.1, r(end)]
        m['toque_mao'] = r(end) if state.get('soneca') else None
    if '>' in str(state.get('relogio', '')):
        m['rolagem'] = [0.2, r(max(0.8, head - 0.25))]
    if state.get('salto'):
        m['salto'] = [0.0, 0.6]
    if state.get('zzz'):
        m['zzz'] = [0.0, r(max(0.6, head - 0.3))]
    if state.get('levanta'):
        m['levanta'] = r(min(speech_end + 0.1, total - 0.8))
    if state.get('fim'):
        m['fim'] = r(max(0.0, head - 0.3))
    if state.get('selo'):
        m['selo'] = [0.0, r(min(1.6, max(0.8, head - 0.1)))]
    return m


def build_job(scene, idx, config, state, prev_state, words, head, speech_end, total, w, h, fps, frames,
              font_path=None, preset='veryfast'):
    config = config or {}
    return {
        'cenario': config.get('cenario', 'quarto'),
        'personagem': {k: v for k, v in (config.get('personagem') or {}).items() if k in PERSONAGEM_FIELDS},
        'w': w, 'h': h, 'fps': fps, 'frames': frames, 'total': round(total, 4),
        'head': round(head, 4), 'fim_fala': round(speech_end, 4),
        'palavras': [[x.text, round(x.start, 3), round(x.end, 3)] for x in words],
        'estado': state, 'anterior': prev_state or None,
        'marcos': marcos(state, head, speech_end, total),
        'semente': idx, 'fonte': str(font_path) if font_path else None, 'preset': preset,
    }


# ------------------------------------------------------------------ render

def check_renderer():
    """Confere, antes de renderizar qualquer coisa, que o Node e o renderizador 3D estão instalados."""
    if not shutil.which('node'):
        raise StudioError('Cenas 3D precisam do Node.js 22.12 ou mais novo (versão LTS em https://nodejs.org). '
                          'Instale e rode o setup de novo.')
    version = node_version()
    if version and version < NODE_MIN:
        raise StudioError(f'Node.js {".".join(map(str, version))} é antigo para as cenas 3D (o renderizador usa o '
                          f'puppeteer-core 26, que exige {NODE_MIN[0]}.{NODE_MIN[1]} ou mais novo). '
                          'Instale a versão LTS em https://nodejs.org e rode o setup de novo.')
    if not (RENDER_DIR / 'node_modules' / 'three').is_dir() or not (RENDER_DIR / 'node_modules' / 'puppeteer-core').is_dir():
        raise StudioError(f'Renderizador 3D sem dependências. Rode uma vez:\n  cd "{RENDER_DIR}"\n  npm install')


def node_version():
    """(maior, menor) do Node instalado, ou None se não deu para ler."""
    try:
        out = subprocess.run(['node', '--version'], capture_output=True, text=True, timeout=15).stdout
    except (OSError, subprocess.TimeoutExpired):
        return None
    m = re.match(r'v?(\d+)\.(\d+)', out.strip())
    return (int(m.group(1)), int(m.group(2))) if m else None


def _renderer_fingerprint():
    h = hashlib.sha1()
    for p in sorted([RENDER_DIR / 'render.mjs', RENDER_DIR / 'pagina.js', RENDER_DIR / 'index.html',
                     *(RENDER_DIR / 'cenarios').glob('*.js')]):
        if p.is_file():
            h.update(p.name.encode()); h.update(p.read_bytes())
    return h.hexdigest()[:10]


def render_timeout(frames):
    """Tempo máximo de uma cena: folgado (3 s por quadro, o pior caso medido foi ~0,5 s com WebGL por software em
    1080x1920) + 2 min para abrir o navegador. FACELESS_3D_TIMEOUT (segundos) substitui."""
    env = os.environ.get('FACELESS_3D_TIMEOUT')
    if env:
        try:
            return max(1.0, float(env))
        except ValueError:
            pass
    return 120.0 + 3.0 * frames


def _kill_tree(proc):
    """Encerra o Node E o Chrome/Edge que ele abriu (senão o navegador fica aberto escondido)."""
    try:
        if sys.platform == 'win32':
            subprocess.run(['taskkill', '/PID', str(proc.pid), '/T', '/F'], capture_output=True, timeout=30)
        else:
            os.killpg(proc.pid, signal.SIGKILL)
    except (OSError, subprocess.SubprocessError):
        pass
    try:
        proc.kill()
    except OSError:
        pass


def _run_renderer(job_file, out, timeout, cpu=False):
    """Roda o render.mjs com tempo máximo. Devolve (código de saída, stderr); código None = estourou o tempo."""
    env = dict(os.environ)
    if cpu:
        env['FACELESS_3D_CPU'] = '1'
    kw = {'creationflags': subprocess.CREATE_NEW_PROCESS_GROUP} if sys.platform == 'win32' else {'start_new_session': True}
    proc = subprocess.Popen(['node', str(RENDER_DIR / 'render.mjs'), str(job_file), str(out)], cwd=str(RENDER_DIR),
                            stdout=None, stderr=subprocess.PIPE, text=True, encoding='utf-8', errors='replace', env=env, **kw)
    try:
        _, err = proc.communicate(timeout=timeout)
        return proc.returncode, err or ''
    except subprocess.TimeoutExpired:
        _kill_tree(proc)
        try:
            _, err = proc.communicate(timeout=10)
        except (subprocess.TimeoutExpired, ValueError):
            err = ''
        return None, err or ''


def render(job, work, idx):
    """Gera (ou reaproveita do cache) o clipe 3D da cena. Devolve o caminho do MP4."""
    out_dir = ensure_dir(Path(work) / 'cena3d')
    key = hashlib.sha1((json.dumps(job, sort_keys=True, ensure_ascii=False) + _renderer_fingerprint())
                       .encode('utf-8')).hexdigest()[:12]
    out = out_dir / f'cena3d_{idx:02}_{key}.mp4'
    if out.exists():
        print('  cena 3D: reaproveitada do cache', flush=True)
        return out
    job_file = out_dir / f'job_{idx:02}.json'
    job_file.write_text(json.dumps(job, ensure_ascii=False), encoding='utf-8')
    timeout = render_timeout(int(job.get('frames') or 0))
    cpu = os.environ.get('FACELESS_3D_CPU') == '1'
    code, err = _run_renderer(job_file, out, timeout, cpu)
    if (code != 0 or not out.exists()) and not cpu and code not in NO_RETRY:
        # Placa de vídeo/driver com problema (WebGL não abre, trava ou cai): tenta UMA vez com WebGL por software.
        motivo = f'passou de {timeout:.0f} s' if code is None else 'falhou'
        print(f'  cena 3D {motivo} com a placa de vídeo; tentando de novo por software (mais lento)...', flush=True)
        code, err = _run_renderer(job_file, out, timeout, cpu=True)
    if code is None:
        raise StudioError(f'A cena 3D {idx} passou do tempo máximo ({timeout:.0f} s) e foi interrompida. '
                          'Se o computador for lento, aumente com a variável FACELESS_3D_TIMEOUT (em segundos).'
                          + (f'\n{err.strip()[-1500:]}' if err.strip() else ''))
    if code != 0 or not out.exists():
        raise StudioError(f'Falha ao desenhar a cena 3D {idx}:\n{err.strip()[-2000:] or f"código de saída {code}"}')
    return out


# ------------------------------------------------------------------ efeitos sonoros

def _np():
    import numpy as np  # vem com o matplotlib (requirements.txt)
    return np


def sfx_track(state, m, head, total, seed=0):
    """Efeitos da cena, sintetizados (sem arquivos de som): alarme, toque na soneca, passagem de tempo, relógio
    correndo, passarinhos, balão, susto, levantar e vinheta do cartão final. Devolve amostras mono float."""
    np = _np()
    n = int(math.ceil(total * SR))
    out = np.zeros(n)
    rnd = np.random.default_rng(1000 + seed)

    def add(sig, start, gain=1.0):
        i = int(start * SR)
        if i >= n or i < 0:
            return
        j = min(n, i + len(sig))
        out[i:j] += gain * sig[:j - i]

    def env(length, a=0.004, r=0.02):
        t = np.arange(length) / SR
        return np.minimum(1, t / a) * np.minimum(1, (length / SR - t) / r)

    def tone(f, dur, square=True):
        L = int(SR * dur)
        s = np.sin(2 * np.pi * f * np.arange(L) / SR)
        return (np.tanh(3 * s) if square else s) * env(L)

    def whoosh(dur):
        L = int(SR * dur)
        nz = np.convolve(rnd.standard_normal(L), np.ones(40) / 40, 'same')
        return nz * np.sin(np.pi * np.arange(L) / L) ** 2

    if m.get('toque'):
        a, b = m['toque']
        x = a
        while x < b - 0.1:
            for k in range(4):
                if x + k * 0.12 < b:
                    add(tone(2093 if k % 2 == 0 else 1760, 0.08), x + k * 0.12, 0.22)
            x += 0.75
        if m.get('toque_mao') is not None:
            L = int(SR * 0.04)
            add(rnd.standard_normal(L) * np.exp(-np.arange(L) / SR * 120), m['toque_mao'], 0.4)
    if m.get('salto'):
        add(whoosh(0.7), 0.0, 1.2)
    if m.get('rolagem'):
        x = m['rolagem'][0]
        while x < m['rolagem'][1]:
            add(tone(2600, 0.01, False), x, 0.08)
            x += 0.14
        if state.get('dia') == 'amanhecendo':
            L = int(SR * 0.18)
            t = np.arange(L) / SR
            chirp = np.sin(2 * np.pi * np.cumsum(3200 + 1500 * np.sin(2 * np.pi * 12 * t)) / SR) * env(L, 0.01, 0.05)
            for k in range(3):
                add(chirp, m['rolagem'][1] - 0.5 + k * 0.35, 0.06)
    fala = state.get('fala', 'pensamento')
    if fala == 'pensamento':
        L = int(SR * 0.07)
        t = np.arange(L) / SR
        add(np.sin(2 * np.pi * (600 + 3000 * t) * t) * np.exp(-t * 50), head, 0.12)
    elif fala == 'grito':
        for k, f in enumerate((98, 92.5)):
            L = int(SR * 0.45)
            t = np.arange(L) / SR
            hit = sum(np.sin(2 * np.pi * f * h * t) / h for h in range(1, 8)) * np.exp(-t * 4) * env(L, 0.005, 0.1)
            add(hit, head + k * 0.28, 0.35)
    if m.get('levanta') is not None:
        add(whoosh(0.5), m['levanta'] - 0.1, 1.5)
    if m.get('fim') is not None:
        for k, f in enumerate((523.25, 659.25, 783.99, 1046.5)):
            L = int(SR * 0.35)
            t = np.arange(L) / SR
            add(np.sin(2 * np.pi * f * t) * np.exp(-t * 5) * env(L, 0.005, 0.05), m['fim'] + 0.2 + k * 0.13, 0.18)
    return out


def add_sfx(scene_wav, state, m, head, total, seed=0):
    """Mistura os efeitos na faixa da cena (WAV 48 kHz estéreo do Studio), mantendo a duração exata."""
    np = _np()
    fx = sfx_track(state, m, head, total, seed)
    if not np.any(fx):
        return False
    scene_wav = Path(scene_wav)
    with wave.open(str(scene_wav), 'rb') as wf:
        ch, sw, rate, nframes = wf.getnchannels(), wf.getsampwidth(), wf.getframerate(), wf.getnframes()
        data = np.frombuffer(wf.readframes(nframes), dtype=np.int16).astype(np.float64).reshape(-1, ch)
    if rate != SR or sw != 2:
        raise StudioError('Áudio da cena em formato inesperado para os efeitos 3D.')
    N = data.shape[0]
    fx = np.pad(fx, (0, N - len(fx))) if len(fx) < N else fx[:N]
    mixed = data + (fx * 0.5 * 32767)[:, None]
    mixed = np.clip(mixed, -32767, 32767).astype(np.int16)
    with wave.open(str(scene_wav), 'wb') as wf:
        wf.setnchannels(ch); wf.setsampwidth(2); wf.setframerate(SR)
        wf.writeframes(mixed.tobytes())
    return True


def transparent_shade(path, w, h):
    """Camada vazia (o render de vídeo do Studio sempre sobrepõe uma 'sombra'; a cena 3D não precisa)."""
    from PIL import Image
    path = Path(path)
    if not path.exists():
        Image.new('RGBA', (w, h), (0, 0, 0, 0)).save(path)
    return path
