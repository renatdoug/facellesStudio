"""Cenas 3D (campo "cena3d"): validação, herança de estado, marcos de tempo, efeitos sonoros e cache do clipe.
O render de verdade (Node + Chrome) só roda com FACELESS_TEST_3D=1."""
import json
import os
import shutil
import subprocess
import sys
import time
import wave
from pathlib import Path

import pytest

import main
from studio import layouts, scene3d, script_check
from studio.subtitles import Word
from studio.util import StudioError

ROOT = Path(__file__).resolve().parent.parent
EXEMPLO = ROOT.parent / 'canais' / 'cotidiano' / 'ep01_so_mais_5_minutos.json'


def roteiro(scenes, **extra):
    return {'resolution': '1080x1920', 'cena3d': {'cenario': 'quarto'}, 'scenes': scenes, **extra}


# ------------------------------------------------------------------ validação

def test_exemplo_do_episodio_1_e_valido_e_sem_avisos():
    data = main.validate_script(json.loads(EXEMPLO.read_text(encoding='utf-8')))
    assert all(layouts.detect_layout(s) == 'cena3d' for s in data['scenes'])
    assert script_check.check(data, EXEMPLO.parent) == []


def test_cena3d_vazia_ja_e_cena_3d():
    assert layouts.detect_layout({'narration': 'oi', 'cena3d': {}}) == 'cena3d'
    assert layouts.detect_layout({'narration': 'oi'}) == 'card'


@pytest.mark.parametrize('spec, trecho', [
    ({'camera': 'drone'}, 'cena3d.camera'),
    ({'olhos': 'piscando'}, 'cena3d.olhos'),
    ({'relogio': '6h'}, 'cena3d.relogio'),
    ({'relogio': '06:15>06:25>06:30'}, 'cena3d.relogio'),
    ({'antes': 9}, 'cena3d.antes'),
    ({'alarme': 'sim'}, 'cena3d.alarme'),
    ({'soneca': True}, 'soneca'),
    ({'fim': {'episodio': 'EP. 2'}}, 'cena3d.fim'),
    ([], 'objeto'),
])
def test_cena3d_invalida_e_recusada(spec, trecho):
    with pytest.raises(StudioError, match=trecho.replace('.', r'\.')):
        main.validate_script(roteiro([{'narration': 'Oi.', 'cena3d': spec}]))


def test_config_invalida_e_recusada():
    with pytest.raises(StudioError, match='cenario'):
        main.validate_script(roteiro([{'narration': 'Oi.', 'cena3d': {}}], cena3d={'cenario': 'praia'}))
    with pytest.raises(StudioError, match='#RRGGBB'):
        main.validate_script(roteiro([{'narration': 'Oi.', 'cena3d': {}}], cena3d={'personagem': {'pele': 'bege'}}))


def test_campo_desconhecido_em_cena3d_vira_aviso_com_sugestao():
    data = main.validate_script(roteiro([{'narration': 'Oi.', 'cena3d': {'relgio': '06:00'}}]))
    issues = script_check.check(data)
    assert [(i['level'], i['field']) for i in issues] == [('aviso', 'relgio')]
    assert 'relogio' in issues[0]['message']


# ------------------------------------------------------------------ estado e marcos

def test_estado_continua_da_cena_anterior():
    s1 = scene3d.scene_state({'relogio': '06:15>06:25', 'dia': 'amanhecendo', 'camera': 'rosto', 'olhos': 'arregalados',
                              'alarme': True, 'soneca': True, 'levanta': True})
    s2 = scene3d.scene_state({}, scene3d.end_state(s1))
    assert s2['relogio'] == '06:25' and s2['dia'] == 'dia'          # herda o ponto em que a cena anterior TERMINOU
    assert s2['sentado'] is True and s2['camera'] == 'aberta'      # levantou: continua sentado, plano aberto
    assert not s2.get('alarme') and not s2.get('soneca')           # eventos não se repetem sozinhos
    assert scene3d.scene_state({})['olhos'] == 'fechados'          # padrão


def test_marcos_alarme_com_soneca_aperta_no_fim_da_fala():
    st = scene3d.scene_state({'alarme': True, 'soneca': True})
    m = scene3d.marcos(st, head=1.6, speech_end=3.6, total=3.8)
    assert m['toque'] == [0.1, 3.5] and m['toque_mao'] == 3.5
    assert 'rolagem' not in m and 'levanta' not in m


def test_marcos_relogio_correndo_zzz_levanta_selo_e_fim():
    st = scene3d.scene_state({'relogio': '06:15>06:25', 'zzz': True, 'levanta': True, 'selo': {'titulo': 'X'},
                              'fim': {'titulo': 'Y'}})
    m = scene3d.marcos(st, head=2.2, speech_end=3.4, total=4.6)
    assert m['rolagem'] == [0.2, 1.95] and m['zzz'] == [0.0, 1.9]
    assert m['levanta'] == 3.5 and m['fim'] == 1.9 and m['selo'] == [0.0, 1.6]


def test_job_leva_palavras_estado_e_marcos():
    st = scene3d.scene_state({'camera': 'perto'})
    job = scene3d.build_job({}, 3, {'personagem': {'pijama': '#112233', 'chapeu': '#000000'}}, st, None,
                            [Word('Mudam', 0.5, 0.8), Word('sim.', 0.8, 1.1)], 0.5, 1.1, 1.4, 720, 1280, 30, 42)
    assert job['palavras'] == [['Mudam', 0.5, 0.8], ['sim.', 0.8, 1.1]]
    assert job['personagem'] == {'pijama': '#112233'}  # só cores conhecidas
    assert job['frames'] == 42 and job['cenario'] == 'quarto' and job['estado']['camera'] == 'perto'


# ------------------------------------------------------------------ efeitos sonoros

def _wav(path, seconds):
    with wave.open(str(path), 'wb') as wf:
        wf.setnchannels(2); wf.setsampwidth(2); wf.setframerate(48000)
        wf.writeframes(b'\x00\x00' * 2 * int(48000 * seconds))


def test_efeitos_entram_na_faixa_sem_mudar_a_duracao(tmp_path):
    st = scene3d.scene_state({'alarme': True, 'soneca': True, 'salto': '+5 MIN'})
    m = scene3d.marcos(st, 1.0, 2.5, 3.0)
    wav = tmp_path / 'cena.wav'
    _wav(wav, 3.0)
    assert scene3d.add_sfx(wav, st, m, 1.0, 3.0)
    with wave.open(str(wav)) as wf:
        assert wf.getnframes() == 48000 * 3
        assert any(wf.readframes(48000))  # o alarme toca no 1º segundo


def test_sem_eventos_nao_mexe_no_audio(tmp_path):
    st = scene3d.scene_state({'fala': 'nenhuma'})
    wav = tmp_path / 'cena.wav'
    _wav(wav, 1.0)
    before = wav.read_bytes()
    assert scene3d.add_sfx(wav, st, scene3d.marcos(st, 0, 0.8, 1.0), 0, 1.0) is False
    assert wav.read_bytes() == before


# ------------------------------------------------------------------ render (cache e erros)

def test_sem_node_explica_o_que_instalar(monkeypatch):
    monkeypatch.setattr(scene3d.shutil, 'which', lambda _: None)
    with pytest.raises(StudioError, match='Node.js'):
        scene3d.check_renderer()


def test_sem_dependencias_pede_npm_install(monkeypatch, tmp_path):
    monkeypatch.setattr(scene3d.shutil, 'which', lambda _: '/usr/bin/node')
    monkeypatch.setattr(scene3d, 'RENDER_DIR', tmp_path)
    with pytest.raises(StudioError, match='npm install'):
        scene3d.check_renderer()


def test_clipe_fica_em_cache(monkeypatch, tmp_path):
    calls = []

    def fake_run(job_file, out, timeout, cpu=False):
        calls.append(cpu)
        Path(out).write_bytes(b'mp4')
        return 0, ''
    monkeypatch.setattr(scene3d, '_run_renderer', fake_run)
    job = {'cenario': 'quarto', 'frames': 10, 'estado': {}}
    a = scene3d.render(job, tmp_path, 1)
    b = scene3d.render(job, tmp_path, 1)
    assert a == b and len(calls) == 1
    scene3d.render({**job, 'frames': 11}, tmp_path, 1)
    assert len(calls) == 2  # mudou o job: desenha de novo


def test_falha_do_render_vira_erro_legivel_e_sem_chrome_nao_tenta_de_novo(monkeypatch, tmp_path):
    calls = []

    def fake_run(job_file, out, timeout, cpu=False):
        calls.append(cpu)
        return 3, 'Nenhum Chrome ou Edge encontrado.'
    monkeypatch.setattr(scene3d, '_run_renderer', fake_run)
    monkeypatch.delenv('FACELESS_3D_CPU', raising=False)
    with pytest.raises(StudioError, match='Chrome ou Edge'):
        scene3d.render({'cenario': 'quarto', 'frames': 1}, tmp_path, 4)
    assert calls == [False]


def test_falha_na_placa_de_video_tenta_uma_vez_por_software(monkeypatch, tmp_path):
    calls = []

    def fake_run(job_file, out, timeout, cpu=False):
        calls.append(cpu)
        if not cpu:
            return 4, 'O WebGL não abriu'
        Path(out).write_bytes(b'mp4')
        return 0, ''
    monkeypatch.setattr(scene3d, '_run_renderer', fake_run)
    monkeypatch.delenv('FACELESS_3D_CPU', raising=False)
    assert scene3d.render({'cenario': 'quarto', 'frames': 1}, tmp_path, 5).exists()
    assert calls == [False, True]


def test_tempo_maximo_proporcional_e_configuravel(monkeypatch):
    monkeypatch.delenv('FACELESS_3D_TIMEOUT', raising=False)
    assert scene3d.render_timeout(100) == 420
    monkeypatch.setenv('FACELESS_3D_TIMEOUT', '30')
    assert scene3d.render_timeout(100) == 30


def test_node_antigo_e_recusado_antes_de_renderizar(monkeypatch):
    monkeypatch.setattr(scene3d.shutil, 'which', lambda _: '/usr/bin/node')
    monkeypatch.setattr(scene3d, 'node_version', lambda: (20, 18))
    with pytest.raises(StudioError, match='22.12'):
        scene3d.check_renderer()


@pytest.mark.skipif(not shutil.which('node'), reason='precisa do Node')
def test_render_travado_e_interrompido_sem_deixar_processo(monkeypatch, tmp_path):
    fake = tmp_path / 'r3d'
    fake.mkdir()
    pidfile = tmp_path / 'filho.pid'
    # simula um render que abre um processo filho (o "navegador") e trava
    (fake / 'render.mjs').write_text(
        "import { spawn } from 'node:child_process'; import fs from 'node:fs';\n"
        f"const c = spawn(process.execPath, ['-e', 'setInterval(()=>{{}}, 1000)'], {{ stdio: 'ignore' }});\n"
        f"fs.writeFileSync({json.dumps(str(pidfile))}, String(c.pid));\n"
        "setInterval(() => {}, 1000);\n", encoding='utf-8')
    monkeypatch.setattr(scene3d, 'RENDER_DIR', fake)
    monkeypatch.setenv('FACELESS_3D_TIMEOUT', '2')
    monkeypatch.setenv('FACELESS_3D_CPU', '1')  # sem 2ª tentativa
    t0 = time.time()
    with pytest.raises(StudioError, match='tempo máximo'):
        scene3d.render({'cenario': 'quarto', 'frames': 1}, tmp_path / 'work', 1)
    assert time.time() - t0 < 20
    if sys.platform != 'win32':
        time.sleep(0.3)
        child = int(pidfile.read_text())
        status = Path(f'/proc/{child}/status')
        alive = status.exists() and 'State:\tZ' not in status.read_text()  # zumbi = já morreu, só não foi recolhido
        assert not alive  # o "navegador" foi encerrado junto


def test_cena_isolada_herda_o_estado_do_roteiro_inteiro():
    data = main.validate_script(json.loads(EXEMPLO.read_text(encoding='utf-8')))
    states = scene3d.chain_states(data['scenes'])
    st5, prev5 = states[5]  # "Eu tava no melhor sonho..." (a cena 4 mudou para 06:05, câmera perto)
    assert prev5['relogio'] == '06:05' and prev5['camera'] == 'perto'
    assert st5['relogio'] == '06:05' and st5['camera'] == 'perto' and st5['olhos'] == 'fechados'
    st15, prev15 = states[15]  # cartão final: depois do susto, ele está sentado e já é dia
    assert st15['sentado'] and st15['dia'] == 'dia' and st15['relogio'] == '06:25'


def test_cenas_comuns_no_meio_nao_quebram_a_continuidade():
    scenes = [{'narration': 'a', 'cena3d': {'relogio': '07:00', 'camera': 'rosto'}},
              {'narration': 'b'},
              {'narration': 'c', 'cena3d': {}}]
    states = scene3d.chain_states(scenes)
    assert set(states) == {1, 3}
    assert states[3][0]['relogio'] == '07:00' and states[3][0]['camera'] == 'rosto'


@pytest.mark.skipif(os.environ.get('FACELESS_TEST_3D') != '1' or not shutil.which('node'),
                    reason='render 3D real: defina FACELESS_TEST_3D=1 (precisa de Node, npm install em render3d/ e Chrome/Edge)')
def test_render_real_entrega_o_numero_exato_de_quadros(tmp_path):
    scene3d.check_renderer()
    st = scene3d.scene_state({'alarme': True, 'soneca': True, 'relogio': '06:00'})
    job = scene3d.build_job({}, 1, {}, st, None, [Word('Não.', 0.4, 0.7)], 0.4, 0.7, 1.0, 360, 640, 30, 30)
    out = scene3d.render(job, tmp_path, 1)
    frames = subprocess.run(['ffprobe', '-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries',
                             'stream=nb_read_frames', '-of', 'csv=p=0', str(out)], capture_output=True, text=True).stdout
    assert int(frames.strip()) == 30
