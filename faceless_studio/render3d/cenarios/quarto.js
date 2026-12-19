// Cenário "quarto": personagem low-poly na cama, criado-mudo com celular e despertador, janela que amanhece.
// Tudo é calculado a partir do tempo t (determinístico): o mesmo job gera sempre os mesmos quadros.
// O roteiro decide o ESTADO da cena (campo "cena3d"); os MARCOS (quando o alarme toca, quando o relógio corre...)
// vêm calculados do Python (studio/scene3d.py), que também usa os mesmos marcos para os efeitos sonoros.
import * as THREE from 'three';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ss = (a, b, t) => { if (b <= a) return t >= a ? 1 : 0; const x = clamp((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const lerp = (a, b, k) => a + (b - a) * k;
const easeBack = (k) => 1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * Math.pow(k - 1, 2);
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export const CAMERAS = {
  aberta: { p: [0.55, 3.1, 2.8], l: [0.25, 0.5, -0.5] },
  media: { p: [0.35, 2.35, 1.6], l: [0.14, 0.6, -0.62] },
  perto: { p: [0.22, 1.85, 0.75], l: [0.06, 0.66, -0.72] },
  rosto: { p: [0.03, 1.32, -0.32], l: [0.0, 0.78, -0.8] },
  sentado: { p: [0.5, 2.5, 2.6], l: [0.15, 0.85, -0.4] },
};
const OLHOS = { fechados: 0, semiabertos: 0.45, abertos: 1, arregalados: 1.8 };

export function criar(job) {
  const { w: W, h: H, estado: E, marcos: M } = job;
  const ant = job.anterior || {};
  const P = Object.assign({ pele: '#e0a476', cabelo: '#3b2416', pijama: '#6aa4d8', calca: '#2f4b73', cobertor: '#e76f51' }, job.personagem || {});
  const FONT = 'Studio, Montserrat, Arial, sans-serif';

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(W, H);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  document.body.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0d0f1a');
  const camera = new THREE.PerspectiveCamera(H > W ? 60 : 42, W / H, 0.05, 50);
  const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.85, ...o });
  const box = (w, h, d, m, x, y, z, parent = scene) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; parent.add(b); return b; };

  // luzes
  const hemi = new THREE.HemisphereLight(0x8090c8, 0x201830, 0.6); scene.add(hemi);
  const key = new THREE.DirectionalLight(0x9fb0ff, 0.4); key.position.set(2.5, 5, 4); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 15 }); key.shadow.bias = -0.0006;
  scene.add(key);
  const sunIn = new THREE.DirectionalLight(0xffc27a, 0); sunIn.position.set(-0.4, 2.0, -3); scene.add(sunIn);
  const phoneLight = new THREE.PointLight(0x9fd8ff, 0, 2.6, 2); phoneLight.position.set(1.15, 0.78, -0.72); scene.add(phoneLight);

  // quarto
  box(7, 0.1, 7, mat('#a0704c'), 0.4, -0.05, 1.2);
  const wallMat = mat('#d9d4ee');
  box(7, 3, 0.1, wallMat, 0.4, 1.5, -1.4); box(0.1, 3, 7, wallMat, -2.2, 1.5, 1.2);
  const winMat = new THREE.MeshStandardMaterial({ color: '#000000', emissive: new THREE.Color('#1b2a55'), emissiveIntensity: 1 });
  const win = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.8), winMat); win.position.set(-0.45, 1.75, -1.34); scene.add(win);
  const frameM = mat('#f4f1ea');
  box(1.1, 0.06, 0.06, frameM, -0.45, 2.18, -1.32); box(1.1, 0.06, 0.06, frameM, -0.45, 1.32, -1.32);
  box(0.06, 0.86, 0.06, frameM, -1.0, 1.75, -1.32); box(0.06, 0.86, 0.06, frameM, 0.1, 1.75, -1.32); box(0.04, 0.8, 0.04, frameM, -0.45, 1.75, -1.32);
  const moon = new THREE.Mesh(new THREE.CircleGeometry(0.07, 16), new THREE.MeshBasicMaterial({ color: '#fff6d8' })); moon.position.set(-0.2, 1.95, -1.335); scene.add(moon);
  const curtM = mat('#5a7bb5');
  box(0.22, 1.1, 0.05, curtM, -1.12, 1.7, -1.3); box(0.22, 1.1, 0.05, curtM, 0.22, 1.7, -1.3);
  box(0.36, 0.44, 0.03, mat('#2b2b33'), 0.75, 1.75, -1.34); box(0.28, 0.36, 0.01, mat('#e9c46a'), 0.75, 1.75, -1.32);
  box(0.3, 0.3, 0.03, mat('#2b2b33'), 1.25, 1.95, -1.34); box(0.22, 0.22, 0.01, mat('#2a9d8f'), 1.25, 1.95, -1.32);
  { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.01, 24), mat('#e9c46a')); r.position.set(0.2, 0.005, 1.7); r.receiveShadow = true; scene.add(r); }
  { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.3, 8), mat('#c8553d')); p.position.set(-1.6, 0.15, -0.9); scene.add(p);
    const lm = mat('#3a7d44'); const r = rng(3);
    for (let i = 0; i < 6; i++) { const l = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16 + r() * 0.08, 0), lm); l.position.set(-1.6 + (r() - .5) * 0.25, 0.42 + r() * 0.35, -0.9 + (r() - .5) * 0.25); l.castShadow = true; scene.add(l); } }
  // cama, criado-mudo, celular, despertador
  box(1.75, 0.3, 2.35, mat('#6b4f3a'), 0, 0.15, 0.0);
  box(1.75, 0.9, 0.1, mat('#6b4f3a'), 0, 0.75, -1.2);
  box(1.65, 0.25, 2.25, mat('#f1ece4'), 0, 0.42, 0.0);
  box(0.75, 0.14, 0.42, mat('#ffffff'), 0, 0.62, -0.9);
  box(0.48, 0.55, 0.45, mat('#8d6748'), 1.27, 0.275, -0.85);
  const phoneScr = new THREE.MeshStandardMaterial({ color: '#111', emissive: new THREE.Color('#0a0a0a'), roughness: 0.4 });
  const dark = mat('#222');
  const phone = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.014, 0.17), [dark, dark, phoneScr, dark, dark, dark]);
  phone.position.set(1.15, 0.557, -0.74); phone.rotation.y = 0.25; phone.castShadow = true; scene.add(phone);
  const clkCanvas = document.createElement('canvas'); clkCanvas.width = 256; clkCanvas.height = 112;
  const clkCtx = clkCanvas.getContext('2d'); const clkTex = new THREE.CanvasTexture(clkCanvas); clkTex.colorSpace = THREE.SRGBColorSpace;
  let clkLast = '';
  const setClock = (s) => { if (s === clkLast) return; clkLast = s; clkCtx.fillStyle = '#0b0b0b'; clkCtx.fillRect(0, 0, 256, 112); clkCtx.fillStyle = '#ff3b30'; clkCtx.font = `78px ${FONT}`; clkCtx.textAlign = 'center'; clkCtx.textBaseline = 'middle'; clkCtx.fillText(s, 128, 60); clkTex.needsUpdate = true; };
  const clkBody = mat('#2b2b2b');
  const clock = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.13, 0.09), [clkBody, clkBody, clkBody, clkBody, new THREE.MeshBasicMaterial({ map: clkTex }), clkBody]);
  clock.position.set(1.36, 0.62, -0.95); clock.rotation.y = -0.15; clock.castShadow = true; scene.add(clock);

  // personagem
  const skin = mat(P.pele), pj = mat(P.pijama), hairM = mat(P.cabelo);
  const upper = new THREE.Group(); upper.position.set(0, 0.66, 0.1); scene.add(upper);
  { const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.42, 4, 10), pj); torso.rotation.x = Math.PI / 2; torso.position.set(0, 0, -0.35); torso.castShadow = true; upper.add(torso); }
  const head = new THREE.Group(); head.position.set(0, 0.14, -0.9); upper.add(head);
  { const h = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 2), skin); h.castShadow = true; head.add(h);
    const hr = new THREE.Mesh(new THREE.IcosahedronGeometry(0.212, 2), hairM); hr.scale.set(1, 0.75, 1); hr.position.set(0, -0.06, -0.05); head.add(hr);
    const nose = new THREE.Mesh(new THREE.IcosahedronGeometry(0.035, 0), skin); nose.position.set(0, 0.2, 0.1); head.add(nose);
    for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.IcosahedronGeometry(0.035, 1), skin); e.position.set(s * 0.2, 0.0, 0.0); head.add(e); } }
  const eyes = [];
  for (const s of [-1, 1]) {
    const g = new THREE.Group(); g.position.set(s * 0.075, 0.18, 0.04); g.rotation.x = -0.35; head.add(g);
    const white = new THREE.Mesh(new THREE.SphereGeometry(0.042, 14, 10), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 })); white.scale.set(1, 0.5, 1); g.add(white);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), new THREE.MeshBasicMaterial({ color: '#111' })); pupil.position.set(0, 0.019, 0.01); g.add(pupil);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.008, 0.012), new THREE.MeshBasicMaterial({ color: '#4a2a1a' })); lid.position.set(0, 0.024, 0); g.add(lid);
    eyes.push({ g, white, pupil, lid });
  }
  const brows = [];
  for (const s of [-1, 1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.012, 0.015), hairM); b.position.set(s * 0.078, 0.17, -0.02); b.rotation.x = 0.4; head.add(b); brows.push(b); }
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.025, 12, 8), new THREE.MeshBasicMaterial({ color: '#5a1f14' })); mouth.position.set(0, 0.15, 0.15); mouth.rotation.x = -0.8; head.add(mouth);
  for (const s of [-1, 1]) { const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.4, 4, 8), pj); a.rotation.x = Math.PI / 2; a.position.set(s * 0.27, -0.02, -0.38); upper.add(a); }
  for (const s of [-1, 1]) { const l = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.7, 4, 8), mat(P.calca)); l.rotation.x = Math.PI / 2; l.position.set(s * 0.11, 0.62, 0.55); l.castShadow = true; scene.add(l); }
  const armM = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1, 8), pj); scene.add(armM);
  const hand = new THREE.Mesh(new THREE.IcosahedronGeometry(0.065, 1), skin); scene.add(hand);
  const shoulder = new THREE.Vector3(0.26, 0.7, -0.45), phonePos = new THREE.Vector3(1.13, 0.6, -0.74);
  // cobertor (malha moldada sobre o corpo)
  const bGeo = new THREE.PlaneGeometry(1.8, 1.7, 36, 34); bGeo.rotateX(-Math.PI / 2);
  { const p = bGeo.attributes.position.array;
    for (let i = 0; i < p.length; i += 3) { const x = p[i], z = p[i + 2];
      const along = clamp((z + 0.85) / 0.25, 0, 1); const bump = Math.exp(-x * x / 0.09) * (0.34 - 0.06 * clamp((z - 0.1) / 0.8, 0, 1)) * along;
      let y = 0.56 + bump; const ax = Math.abs(x); if (ax > 0.82) y -= (ax - 0.82) * 2.6; p[i + 1] = y + Math.sin(x * 9 + z * 5) * 0.008; } bGeo.computeVertexNormals(); }
  const blanket = new THREE.Group(); blanket.position.set(0, 0, 0.3); scene.add(blanket);
  { const m = new THREE.Mesh(bGeo, mat(P.cobertor, { side: THREE.DoubleSide })); m.castShadow = m.receiveShadow = true; blanket.add(m); }

  // ---------- estado da cena ----------
  const parseHM = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
  const fmtHM = (v) => `${String(Math.floor(v / 60) % 24).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
  const [rel0, rel1] = E.relogio ? String(E.relogio).split('>').map(s => s.trim()) : [null, null];
  const timeStr = (t) => {
    if (!rel0) return null;
    if (!rel1 || !M.rolagem) return rel0;
    const a = parseHM(rel0), b = parseHM(rel1);
    return fmtHM(Math.round(lerp(a, b, ss(M.rolagem[0], M.rolagem[1], t))));
  };
  const tocando = (t) => !!(M.toque && t >= M.toque[0] && t < M.toque[1]);
  const diaVal = (t) => {
    if (E.dia === 'amanhecendo') return ss(M.rolagem ? M.rolagem[0] : 0, M.rolagem ? M.rolagem[1] : Math.max(0.6, job.head), t);
    return E.dia === 'dia' ? 1 : 0;
  };
  const eoFrom = E.zzz ? 0 : (OLHOS[ant.olhos ?? E.olhos] ?? 0), eoTo = OLHOS[E.olhos] ?? 0; // com zzz ele cochilou: olhos fechados até a fala
  const eyeOpen = (t) => {
    const at = M.olhos_em;
    let v;
    if (eoTo > 1 && eoFrom < 1) v = t < at - 0.45 ? eoFrom : lerp(eoFrom, 1, ss(at - 0.45, at - 0.2, t)) + (eoTo - 1) * ss(at - 0.12, at, t);
    else v = lerp(eoFrom, eoTo, ss(at - 0.15, at + 0.15, t));
    if (v >= 0.95 && v <= 1.05) { const ph = (t + job.semente * 0.7) % 3.2; if (ph > 3.05) v = 0.04; } // piscar
    return v;
  };
  const camTo = CAMERAS[E.camera] || CAMERAS.aberta;
  const camFrom = (E.salto || !ant.camera) ? camTo : (CAMERAS[ant.camera] || camTo);
  const glide = E.camera === 'rosto' ? [Math.max(0, M.olhos_em - 0.3), Math.max(0.15, M.olhos_em - 0.05)] : [0, 0.7];
  const tmpP = new THREE.Vector3(), tmpL = new THREE.Vector3(), v3 = new THREE.Vector3();
  function camAt(t) {
    const k = ss(glide[0], glide[1], t);
    tmpP.set(...camFrom.p).lerp(v3.set(...camTo.p), k); tmpL.set(...camFrom.l).lerp(v3.set(...camTo.l), k);
    // aproximação lenta dentro da cena (vida), exceto no rosto
    if (E.camera !== 'rosto') tmpP.lerp(tmpL, 0.06 * clamp(t / job.total, 0, 1));
    if (M.levanta != null) { const s = ss(M.levanta - 0.1, M.levanta + 0.25, t); tmpP.lerp(v3.set(...CAMERAS.sentado.p), s); tmpL.lerp(v3.set(...CAMERAS.sentado.l), s); }
    let sh = tocando(t) ? 0.008 : 0;
    if (E.fala === 'grito' && t > job.head && t < job.head + 1.4) sh = 0.02 * (1 - ss(job.head, job.head + 1.4, t));
    if (sh) { tmpP.x += Math.sin(t * 91) * sh; tmpP.y += Math.cos(t * 73) * sh; }
    tmpP.x += Math.sin((t + job.semente) * 0.5) * 0.01;
    camera.position.copy(tmpP); camera.lookAt(tmpL);
  }

  // ---------- camada 2D (balões, relógio, letreiros) ----------
  const comp = document.createElement('canvas'); comp.width = W; comp.height = H; const cx = comp.getContext('2d');
  const S = W / 1080, VH = H / S; // tudo é desenhado numa tela virtual de 1080 de largura
  const rrect = (x, y, w, h, r) => { cx.beginPath(); cx.moveTo(x + r, y); cx.arcTo(x + w, y, x + w, y + h, r); cx.arcTo(x + w, y + h, x, y + h, r); cx.arcTo(x, y + h, x, y, r); cx.arcTo(x, y, x + w, y, r); cx.closePath(); };
  const font = (px) => { cx.font = `${px}px ${FONT}`; };
  const strokeText = (s, x, y, fill, lw = 14) => { cx.lineJoin = 'round'; cx.lineWidth = lw; cx.strokeStyle = '#120c10'; cx.strokeText(s, x, y); cx.fillStyle = fill; cx.fillText(s, x, y); };
  const toScreen = (obj, off) => { obj.getWorldPosition(v3); v3.x += off[0]; v3.y += off[1]; v3.z += off[2]; v3.project(camera); return [(v3.x + 1) / 2 * 1080, (1 - v3.y) / 2 * VH]; };
  const words = job.palavras || [];
  const fimFala = job.fim_fala;

  function balao(t) {
    if (E.fala !== 'pensamento' || E.fim || !words.length || t < job.head - 0.05 || t > fimFala + 0.35) return;
    const k = easeBack(clamp((t - job.head + 0.05) / 0.18, 0, 1)); const alpha = clamp((fimFala + 0.35 - t) / 0.12, 0, 1);
    font(60); const maxW = 800, lh = 74, lines = []; let cur = [];
    for (const wd of words) { const test = [...cur.map(x => x[0]), wd[0]].join(' '); if (cx.measureText(test).width > maxW && cur.length) { lines.push(cur); cur = [wd]; } else cur.push(wd); }
    if (cur.length) lines.push(cur);
    const norm = lines;
    const widths = norm.map(l => cx.measureText(l.map(x => x[0]).join(' ')).width);
    const bw = Math.max(...widths) + 90, bh = norm.length * lh + 60, cyb = VH * 0.245;
    const bx = 540 - bw / 2, by = cyb - bh / 2;
    const [hx, hy] = toScreen(head, [0, 0.25, 0]);
    cx.save(); cx.globalAlpha = alpha; cx.translate(540, cyb); cx.scale(0.85 + 0.15 * k, 0.85 + 0.15 * k); cx.translate(-540, -cyb);
    const sx = 540, sy = by + bh, ex = clamp(hx, 150, 930), ey = Math.max(hy, sy + 140);
    [[0.3, 22], [0.55, 15], [0.78, 10]].forEach(([f, r]) => { const x = lerp(sx, ex, f), y = lerp(sy + 10, ey, f); cx.beginPath(); cx.arc(x, y, r + 5, 0, 7); cx.fillStyle = '#141018'; cx.fill(); cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fillStyle = '#ffffff'; cx.fill(); });
    rrect(bx - 6, by - 6, bw + 12, bh + 12, 56); cx.fillStyle = '#141018'; cx.fill();
    rrect(bx, by, bw, bh, 50); cx.fillStyle = '#ffffff'; cx.fill();
    cx.textBaseline = 'middle'; cx.textAlign = 'left';
    const sp = cx.measureText(' ').width;
    norm.forEach((l, i) => { let x = 540 - widths[i] / 2; const y = by + 30 + lh / 2 + i * lh;
      for (const wd of l) { cx.fillStyle = t >= wd[1] - 0.02 ? '#1d1a24' : '#a7a2b4'; cx.fillText(wd[0], x, y); x += cx.measureText(wd[0]).width + sp; } });
    cx.restore();
  }
  function grito(t) {
    if (E.fala !== 'grito' || t < job.head || t > fimFala + 0.5) return;
    const k = easeBack(clamp((t - job.head) / 0.16, 0, 1)); const a = 1 - ss(fimFala + 0.25, fimFala + 0.5, t);
    font(112); const txt = words.map(w => w[0]).join(' ').toUpperCase(); const parts = []; let cur = '';
    for (const wd of txt.split(' ')) { const s = cur ? cur + ' ' + wd : wd; if (cx.measureText(s).width > 940 && cur) { parts.push(cur); cur = wd; } else cur = s; }
    if (cur) parts.push(cur);
    cx.save(); cx.globalAlpha = a; cx.translate(540 + Math.sin(t * 70) * 6, VH * 0.755 + Math.cos(t * 61) * 6); cx.scale(k, k); cx.rotate(-0.04);
    cx.textAlign = 'center'; cx.textBaseline = 'middle';
    parts.forEach((p, i) => strokeText(p, 0, (i - (parts.length - 1) / 2) * 130, i === parts.length - 1 ? '#ff4d4d' : '#ffffff', 20));
    cx.restore();
  }
  function trim(t) {
    if (!M.toque || !tocando(t)) return;
    const [px, py] = toScreen(phone, [0, 0.12, 0]); const k = easeBack(clamp((t - M.toque[0]) / 0.15, 0, 1)); const pulse = 1 + 0.06 * Math.sin(t * 40);
    cx.save(); cx.translate(clamp(px - 40, 260, 820), clamp(py - 120, 300, VH - 300)); cx.rotate(-0.12 + Math.sin(t * 55) * 0.05); cx.scale(k * pulse, k * pulse);
    font(104); cx.textAlign = 'center'; cx.textBaseline = 'middle'; strokeText(E.som_alarme || 'TRIIIM!', 0, 0, '#ffd23f', 18); cx.restore();
  }
  function pilula(t) {
    const s = timeStr(t); if (!s) return;
    const a = M.selo ? ss(M.selo[1] - 0.1, M.selo[1] + 0.2, t) : 1;
    let bump = 0; if (M.salto && t < 0.5) bump = Math.sin(t / 0.5 * Math.PI) * 0.25;
    const sc = 1 + bump + (E.alerta && t > job.head && t < job.head + 1.8 ? 0.08 * Math.sin(t * 18) : 0);
    cx.save(); cx.globalAlpha = a; cx.translate(540, 175); cx.scale(sc, sc);
    rrect(-170, -62, 340, 124, 62); cx.fillStyle = E.alerta ? '#e63946' : 'rgba(20,16,24,0.88)'; cx.fill();
    font(84); cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillStyle = '#ffffff'; cx.fillText(s, 0, 4); cx.restore();
  }
  function selo(t) {
    if (!M.selo || !E.selo || t > M.selo[1]) return; const a = ss(0.05, 0.3, t) * (1 - ss(M.selo[1] - 0.25, M.selo[1], t));
    cx.save(); cx.globalAlpha = a; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    if (E.selo.episodio) { rrect(540 - 95, 120, 190, 76, 38); cx.fillStyle = '#ffd23f'; cx.fill(); font(46); cx.fillStyle = '#141018'; cx.fillText(E.selo.episodio, 540, 160); }
    font(76); const tit = String(E.selo.titulo || '').toUpperCase(); const parts = []; let cur = '';
    for (const wd of tit.split(' ')) { const s = cur ? cur + ' ' + wd : wd; if (cx.measureText(s).width > 900 && cur) { parts.push(cur); cur = wd; } else cur = s; }
    if (cur) parts.push(cur);
    parts.forEach((p, i) => strokeText(p, 540, 270 + i * 82, '#ffffff'));
    cx.restore();
  }
  function salto(t) {
    if (!M.salto) return; const a = 1 - ss(M.salto[0] + 0.15, M.salto[1], t); if (a <= 0) return;
    cx.fillStyle = `rgba(0,0,0,${a * 0.85})`; cx.fillRect(0, 0, 1080, VH);
    if (typeof E.salto === 'string') { cx.save(); cx.globalAlpha = clamp(a * 1.6, 0, 1); font(70); cx.textAlign = 'center'; cx.textBaseline = 'middle'; strokeText(E.salto, 540, VH / 2, '#ffd23f'); cx.restore(); }
  }
  function zzz(t) {
    if (!M.zzz || t < M.zzz[0] || t > M.zzz[1]) return; const [hx, hy] = toScreen(head, [0, 0.2, 0]);
    font(64); cx.textAlign = 'center'; cx.textBaseline = 'middle';
    for (let i = 0; i < 3; i++) { const p = ((t - M.zzz[0]) * 0.9 + i / 3) % 1; cx.save(); cx.globalAlpha = Math.sin(p * Math.PI); strokeText('Z', hx + 40 + p * 140 + i * 10, hy - 60 - p * 220, '#ffffff', 10); cx.restore(); }
  }
  function cartaoFim(t) {
    if (M.fim == null || t < M.fim) return; const a = ss(M.fim, M.fim + 0.4, t);
    cx.fillStyle = `rgba(14,10,18,${0.82 * a})`; cx.fillRect(0, 0, 1080, VH);
    const k = easeBack(clamp((t - M.fim - 0.3) / 0.25, 0, 1));
    cx.save(); cx.globalAlpha = a; cx.translate(540, VH * 0.47); cx.scale(k, k); cx.textAlign = 'center'; cx.textBaseline = 'middle';
    font(50); cx.fillStyle = '#ffd23f'; cx.fillText(E.fim.rotulo || 'PRÓXIMO EPISÓDIO', 0, -170);
    font(104); const tit = String(E.fim.titulo || '').toUpperCase(); const parts = []; let cur = '';
    for (const wd of tit.split(' ')) { const s = cur ? cur + ' ' + wd : wd; if (cx.measureText(s).width > 940 && cur) { parts.push(cur); cur = wd; } else cur = s; }
    if (cur) parts.push(cur);
    parts.forEach((p, i) => strokeText(p, 0, -40 + i * 120, '#ffffff', 16));
    if (E.fim.episodio) { const y = -40 + parts.length * 120 + 30; rrect(-95, y, 190, 76, 38); cx.fillStyle = '#ffd23f'; cx.fill(); font(46); cx.fillStyle = '#141018'; cx.fillText(E.fim.episodio, 0, y + 40); }
    cx.restore();
  }

  // ---------- quadro ----------
  const night = new THREE.Color('#1b2a55'), morning = new THREE.Color('#ffd9a0'), c1 = new THREE.Color(), c2 = new THREE.Color();
  function renderAt(t) {
    const s = timeStr(t); if (s) setClock(s); clock.visible = !!s;
    const day = diaVal(t);
    winMat.emissive.copy(night).lerp(morning, day); winMat.emissiveIntensity = lerp(1, 1.6, day); moon.visible = day < 0.5;
    hemi.color.set('#8090c8').lerp(c1.set('#fff1e0'), day); hemi.groundColor.set('#201830').lerp(c2.set('#6a4a3a'), day); hemi.intensity = lerp(0.55, 1.5, day);
    key.color.set('#9fb0ff').lerp(c1.set('#ffe2b8'), day); key.intensity = lerp(0.45, 2.6, day); sunIn.intensity = lerp(0, 1.2, day);
    scene.background.set('#0d0f1a').lerp(c1.set('#2a2030'), day);
    const ring = tocando(t);
    phoneScr.emissive.set(ring ? '#a8e0ff' : '#0a0a0a'); phoneScr.emissiveIntensity = ring ? 1.4 + 0.6 * Math.sin(t * 30) : 1;
    phoneLight.intensity = ring ? 1.6 + 0.6 * Math.sin(t * 30) : 0; phone.position.x = 1.15 + (ring ? Math.sin(t * 120) * 0.006 : 0);
    let r = 0; if (M.toque_mao != null) { const a = M.toque_mao - 0.6; r = ss(a, a + 0.55, t) * (1 - ss(a + 0.75, a + 1.2, t)); }
    const hp = shoulder.clone().lerp(phonePos, r * 0.98); hp.y += Math.sin(r * Math.PI) * 0.12;
    const d = hp.clone().sub(shoulder), len = d.length();
    armM.visible = hand.visible = r > 0.02;
    armM.position.copy(shoulder).addScaledVector(d, 0.5); armM.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()); armM.scale.set(1, Math.max(len, 0.001), 1);
    hand.position.copy(hp);
    head.rotation.set(0, 0, -0.25 * r + Math.sin((t + job.semente) * 0.7) * 0.03);
    const eo = eyeOpen(t);
    for (const e of eyes) { const open = Math.min(eo, 1), wide = Math.max(0, eo - 1);
      e.white.visible = e.pupil.visible = open > 0.05; e.lid.visible = open <= 0.05;
      e.g.scale.set(1 + wide * 0.5, Math.max(0.05, open) * (1 + wide * 0.9), 1 + wide * 0.5); e.pupil.scale.setScalar(1 - wide * 0.45); }
    brows.forEach((b, i) => { b.position.y = 0.17 + 0.03 * Math.max(0, eo - 1); b.position.z = -0.02 - 0.03 * Math.max(0, eo - 1); b.rotation.z = (i ? -1 : 1) * (eo > 1 ? -0.15 : 0.05); });
    if (eo > 1) mouth.scale.set(1.2, 0.8, 1.8); else mouth.scale.set(1.4, 0.25, 0.45);
    const su = E.sentado ? 1 : M.levanta != null ? ss(M.levanta, M.levanta + 0.45, t) : 0;
    upper.rotation.x = su * Math.PI / 2 * 0.95; upper.position.y = 0.66 + su * 0.05;
    const bf = E.sentado ? 1 : M.levanta != null ? ss(M.levanta, M.levanta + 0.7, t) : 0;
    blanket.position.set(bf * 0.4, bf * 0.5 - (E.sentado ? 1 : M.levanta != null ? ss(M.levanta + 0.5, M.levanta + 1.0, t) : 0) * 0.55, 0.3 + bf * 1.4); blanket.rotation.set(bf * 0.6, 0, bf * 0.3);
    camAt(t);
    renderer.render(scene, camera);
    cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, W, H); cx.drawImage(renderer.domElement, 0, 0);
    cx.setTransform(S, 0, 0, S, 0, 0);
    trim(t); balao(t); zzz(t); grito(t); salto(t); pilula(t); selo(t); cartaoFim(t);
    return comp.toDataURL('image/jpeg', 0.92);
  }
  return { renderAt };
}
