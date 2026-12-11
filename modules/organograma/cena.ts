import * as THREE from 'three';
import { pintar } from '../croqui/maquete/tela';
import { type Arvore, caminho, type No } from './model';

/*
 * Cena 3D do organograma (a mesma da página "Organograma 3D"): cada nível é um anel mais abaixo; cada cargo é um disco
 * na cor da área, ligado ao superior por uma curva; o nome flutua acima do disco numa plaquinha (pintada em canvas na
 * web e no Skia no celular, pelo `pintar` do Croqui). O componente de cada plataforma cria o renderer, chama
 * `quadro()` a cada quadro e repassa os gestos (girar, aproximar, tocar) em pixels de layout.
 */

export type MotorOrg = {
  montar: (a: Arvore) => void;
  selecionar: (id: string | null) => void;
  filtrar: (area: string | null) => void;
  medida: (w: number, h: number) => void;
  girar: (dx: number, dy: number) => void;
  /** Fim do arrasto: o giro continua um pouco (inércia) e para suave. */
  soltar: () => void;
  aproximar: (fator: number) => void;
  tocar: (x: number, y: number) => string | null;
  vistaInicial: () => void;
  deCima: () => void;
  autoGiro: (ligado: boolean) => void;
  quadro: () => void;
  destruir: () => void;
};

const GAP = 5.2;
const DISCO = [1.7, 1.35, 1.1, 0.95, 0.8, 0.7];
const RAIO_BASE = [0, 7, 12, 16.5, 20.5, 24];
const raioDisco = (n: number) => DISCO[Math.min(n, DISCO.length - 1)];
const RESP_GESTO = 0.3, RESP_ANIM = 0.08;
const limitaPhi = (p: number) => Math.min(2.9, Math.max(0.15, p));
const difAngulo = (a: number, b: number) => ((((b - a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;

/** Quebra o nome em até 2 linhas (sem medir: o Skia do celular não mede texto pela mesma API). */
function linhas(texto: string, max = 22): string[] {
  const out: string[] = [];
  let atual = '';
  for (const p of texto.split(/\s+/).filter(Boolean)) {
    if ((atual + ' ' + p).trim().length > max && atual) { out.push(atual); atual = p; } else atual = (atual + ' ' + p).trim();
  }
  if (atual) out.push(atual);
  if (out.length > 2) { out.length = 2; out[1] = out[1].slice(0, max - 1) + '…'; }
  return out.length ? out : ['(sem nome)'];
}

function plaquinha(n: No) {
  const ls = linhas(n.nome);
  const W = 512, H = ls.length > 1 ? 176 : 128;
  const t = pintar(W, H, (g, w, h) => {
    const r = 22;
    const caixa = () => { g.beginPath(); g.moveTo(r, 2); g.arcTo(w - 2, 2, w - 2, h - 2, r); g.arcTo(w - 2, h - 2, 2, h - 2, r); g.arcTo(2, h - 2, 2, 2, r); g.arcTo(2, 2, w - 2, 2, r); g.closePath(); };
    g.fillStyle = 'rgba(22,30,56,0.92)'; caixa(); g.fill();
    g.strokeStyle = n.corFinal; g.lineWidth = 4; caixa(); g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#e8ecf7'; g.font = '700 38px sans-serif';
    ls.forEach((l, i) => g.fillText(l, w / 2 + 4, 40 + i * 46));
    g.fillStyle = '#8d99b8'; g.font = '400 28px sans-serif';
    g.fillText(n.tipo || '', w / 2 + 4, h - 30);
  });
  t.colorSpace = THREE.SRGBColorSpace;
  return { textura: t, aspecto: W / H };
}

export function criarMotorOrg(renderer: THREE.WebGLRenderer, opcoes: { reduzir: boolean }): MotorOrg {
  const cena = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 400);
  cena.add(new THREE.AmbientLight(0xffffff, 0.75 * Math.PI));
  const luz = new THREE.DirectionalLight(0xffffff, 0.9 * Math.PI); luz.position.set(10, 25, 12); cena.add(luz);
  const ponto = new THREE.PointLight(0x88aaff, 40, 160, 1); ponto.position.set(-15, 5, -10); cena.add(ponto);
  renderer.setClearColor(0x0b1020, 1);

  let objetos: THREE.Object3D[] = [];
  let discos: THREE.Mesh[] = [];
  let arvore: Arvore | null = null;
  const vis = new Map<string, { disco: THREE.Mesh; placa: THREE.Sprite; ligacao: THREE.Line | null; pos: THREE.Vector3 }>();
  let sel: string | null = null, area: string | null = null;
  let W = 1, H = 1, nivelMax = 1, medido = false, montado = false, esfera = 30;

  // Câmera em órbita (como na página): ângulos, distância e alvo com transição suave.
  const casa = { theta: 0.55, phi: 1.12, dist: 52, alvo: new THREE.Vector3(0, -10, 0) };
  // O gesto só mexe no destino (aTheta/aPhi/tDist/tAlvo); a câmera chega lá aos poucos a cada quadro, na mesma
  // velocidade com 30, 60 ou 144 quadros por segundo. Assim eventos de mouse irregulares não viram trancos.
  let theta = casa.theta, phi = casa.phi, dist = casa.dist, tDist = dist;
  let aTheta = theta, aPhi = phi;
  let resposta = RESP_GESTO; // quanto do caminho a câmera anda por quadro de 60 Hz
  let vTheta = 0, vPhi = 0, arrastando = false, ultimoGesto = 0;
  const alvo = casa.alvo.clone(), tAlvo = alvo.clone();
  let giro = !opcoes.reduzir;
  /** Leva a câmera até um ângulo pelo caminho mais curto, numa transição mais lenta (seleção, vistas prontas). */
  const irPara = (th: number, ph: number) => { aTheta = theta + difAngulo(theta, th); aPhi = ph; vTheta = vPhi = 0; resposta = RESP_ANIM; };

  const limpar = () => {
    objetos.forEach(o => {
      cena.remove(o);
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material & { map?: THREE.Texture | null };
      mat?.map?.dispose(); mat?.dispose();
    });
    objetos = []; discos = []; vis.clear();
  };
  const por = <T extends THREE.Object3D>(o: T) => { cena.add(o); objetos.push(o); return o; };

  function montar(a: Arvore) {
    limpar();
    arvore = a;
    if (!a.raiz) return;
    nivelMax = Math.max(1, a.nivelMax);
    const conta: number[] = [];
    a.nos.forEach(n => { conta[n.nivel] = (conta[n.nivel] ?? 0) + 1; });
    const RAIO = [0];
    for (let l = 1; l <= nivelMax; l++) RAIO[l] = Math.max(RAIO_BASE[l] ?? RAIO[l - 1] + 4.5, ((conta[l] ?? 0) * 2.5) / (2 * Math.PI), RAIO[l - 1] + 4.5);
    const pos = new Map<string, THREE.Vector3>();
    const dispor = (n: No, a0: number, a1: number) => {
      const am = (a0 + a1) / 2, r = RAIO[n.nivel];
      pos.set(n.id, new THREE.Vector3(Math.cos(am) * r, -n.nivel * GAP, Math.sin(am) * r));
      let x = a0;
      const tot = n.filhos.reduce((s, f) => s + f.folhas, 0);
      n.filhos.forEach(f => { const v = ((a1 - a0) * f.folhas) / tot; dispor(f, x, x + v); x += v; });
    };
    dispor(a.raiz, -Math.PI * 0.5, Math.PI * 1.5);

    for (let l = 1; l <= a.nivelMax; l++) {
      const g = new THREE.RingGeometry(RAIO[l] - 0.04, RAIO[l] + 0.04, 128); g.rotateX(-Math.PI / 2);
      const anel = por(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x5b7cff, transparent: true, opacity: 0.18, side: THREE.DoubleSide })));
      anel.position.y = -l * GAP;
    }
    por(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -a.nivelMax * GAP, 0)]), new THREE.LineBasicMaterial({ color: 0x5b7cff, transparent: true, opacity: 0.12 })));

    a.nos.forEach(n => {
      const p = pos.get(n.id)!;
      const r = raioDisco(n.nivel);
      const cor = new THREE.Color(n.corFinal);
      const disco = por(new THREE.Mesh(
        new THREE.CylinderGeometry(r, r, 0.4, n.nivel < 2 ? 48 : n.nivel === 2 ? 32 : 6),
        new THREE.MeshStandardMaterial({ color: cor, roughness: 0.35, metalness: 0.25, emissive: cor, emissiveIntensity: 0.18, transparent: true }),
      ));
      disco.position.copy(p); disco.userData.id = n.id; discos.push(disco);
      let ligacao: THREE.Line | null = null;
      if (n.pai) {
        const pp = pos.get(n.pai.id)!;
        const ctrl = new THREE.Vector3((pp.x + p.x) / 2, pp.y - GAP * 0.15, (pp.z + p.z) / 2);
        const pts = new THREE.QuadraticBezierCurve3(pp.clone(), ctrl, p.clone()).getPoints(24);
        ligacao = por(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: cor, transparent: true, opacity: 0.35 })));
      }
      const { textura, aspecto } = plaquinha(n);
      const placa = por(new THREE.Sprite(new THREE.SpriteMaterial({ map: textura, transparent: true, depthTest: false })));
      const larg = n.nivel === 0 ? 6.4 : n.nivel === 1 ? 5.4 : 4.6;
      placa.scale.set(larg, larg / aspecto, 1);
      placa.position.set(p.x, p.y + r * 0.5 + 0.4 + larg / aspecto / 2, p.z);
      placa.renderOrder = 10; placa.userData.id = n.id;
      vis.set(n.id, { disco, placa, ligacao, pos: p });
    });
    // Enquadra a árvore toda: esfera que contém o cone (raio do último anel e a altura).
    const alt = nivelMax * GAP;
    esfera = Math.hypot(RAIO[nivelMax] + 2, alt / 2 + 3);
    casa.alvo.set(0, -alt * 0.6, 0);
    enquadrar();
    if (!montado) { montado = true; tAlvo.copy(casa.alvo); tDist = casa.dist; }
    if (sel && !a.porId.has(sel)) sel = null;
    estilo();
  }

  function estilo() {
    if (!arvore) return;
    const no = sel ? arvore.porId.get(sel) : undefined;
    const rota = new Set(no ? caminho(no).map(x => x.id) : []);
    arvore.nos.forEach(n => {
      const v = vis.get(n.id); if (!v) return;
      const naArea = !area || n.area === area || n.nivel === 0;
      const eSel = n.id === sel, naRota = rota.has(n.id);
      const m = v.disco.material as THREE.MeshStandardMaterial;
      m.opacity = naArea ? 1 : 0.12;
      m.emissiveIntensity = eSel ? 0.9 : naRota ? 0.45 : 0.18;
      v.disco.scale.set(eSel ? 1.28 : 1, eSel ? 1.8 : 1, eSel ? 1.28 : 1);
      (v.placa.material as THREE.SpriteMaterial).opacity = naArea ? 1 : 0.15;
      v.placa.visible = true;
      v.disco.userData.ativo = naArea;
      if (v.ligacao) {
        const lm = v.ligacao.material as THREE.LineBasicMaterial;
        lm.opacity = !naArea ? 0.05 : naRota && sel ? 0.95 : 0.35;
        lm.color.set(naRota && sel ? '#ffffff' : n.corFinal);
      }
    });
  }

  const raio = new THREE.Raycaster(), ptr = new THREE.Vector2();
  function tocar(x: number, y: number) {
    ptr.set((x / W) * 2 - 1, -(y / H) * 2 + 1);
    raio.setFromCamera(ptr, camera);
    const alvos: THREE.Object3D[] = [];
    vis.forEach(v => { if (v.disco.userData.ativo !== false) alvos.push(v.disco, v.placa); });
    const h = raio.intersectObjects(alvos, false);
    return h.length ? (h[0].object.userData.id as string) : null;
  }

  function selecionar(id: string | null) {
    sel = id;
    const v = id ? vis.get(id) : undefined;
    if (v && arvore) {
      giro = false;
      tAlvo.copy(v.pos); tDist = Math.min(tDist, 32);
      const n = arvore.porId.get(id!);
      if (n && n.nivel > 0) irPara(Math.atan2(v.pos.z, v.pos.x), 1.25);
    } else tAlvo.copy(casa.alvo);
    estilo();
  }

  /** Distância em que a esfera da árvore cabe na tela (o menor dos dois campos de visão). */
  function enquadrar() {
    const v = THREE.MathUtils.degToRad(camera.fov) / 2;
    const hz = Math.atan(Math.tan(v) * camera.aspect);
    casa.dist = Math.min(150, (esfera / Math.sin(Math.min(v, hz))) * 0.74);
  }

  const inicio = Date.now();
  let antes = 0;
  /** Fração do caminho a andar neste quadro, para uma resposta `k` dada a 60 Hz. */
  const passo = (k: number, f: number) => 1 - Math.pow(1 - k, f);
  function quadro() {
    const agora = Date.now();
    const f = antes ? Math.min(6, Math.max(0.25, (agora - antes) / (1000 / 60))) : 1; // quadros de 60 Hz passados
    antes = agora;
    if (giro && !sel) aTheta += 0.0016 * f;
    if (!arrastando && (vTheta || vPhi)) {
      aTheta += vTheta * f; aPhi = limitaPhi(aPhi + vPhi * f);
      const atrito = Math.pow(0.9, f); vTheta *= atrito; vPhi *= atrito;
      if (Math.abs(vTheta) < 1e-5 && Math.abs(vPhi) < 1e-5) vTheta = vPhi = 0;
    }
    const k = passo(resposta, f);
    theta += (aTheta - theta) * k; phi += (aPhi - phi) * k;
    if (resposta !== RESP_GESTO && Math.abs(aTheta - theta) < 0.002 && Math.abs(aPhi - phi) < 0.002) resposta = RESP_GESTO;
    alvo.lerp(tAlvo, passo(0.08, f)); dist += (tDist - dist) * passo(0.14, f);
    camera.position.set(alvo.x + dist * Math.sin(phi) * Math.cos(theta), alvo.y + dist * Math.cos(phi), alvo.z + dist * Math.sin(phi) * Math.sin(theta));
    camera.lookAt(alvo);
    const v = sel ? vis.get(sel) : undefined;
    if (v && !opcoes.reduzir) v.disco.rotation.y = ((Date.now() - inicio) / 1000) * 0.8;
    renderer.render(cena, camera);
  }

  return {
    montar, selecionar, tocar, quadro,
    filtrar: a => { area = a; estilo(); },
    medida: (w, h) => {
      W = Math.max(1, w); H = Math.max(1, h);
      camera.aspect = W / H; camera.updateProjectionMatrix();
      enquadrar();
      if (!medido) { medido = true; dist = tDist = casa.dist; }
    },
    girar: (dx, dy) => {
      giro = false; arrastando = true; resposta = RESP_GESTO;
      const gt = -dx * 0.006, gp = -dy * 0.006;
      aTheta += gt; aPhi = limitaPhi(aPhi + gp);
      // Velocidade para a inércia: média curta dos últimos movimentos (por quadro de 60 Hz).
      const agora = Date.now(), f = Math.max(1, (agora - ultimoGesto) / (1000 / 60)); ultimoGesto = agora;
      vTheta = vTheta * 0.4 + (gt / f) * 0.6; vPhi = vPhi * 0.4 + (gp / f) * 0.6;
    },
    soltar: () => {
      arrastando = false;
      if (Date.now() - ultimoGesto > 90) vTheta = vPhi = 0; // parou antes de soltar: sem inércia
    },
    aproximar: f => { giro = false; tDist = Math.min(170, Math.max(10, tDist * f)); },
    vistaInicial: () => { sel = null; irPara(casa.theta, casa.phi); tDist = casa.dist; tAlvo.copy(casa.alvo); estilo(); },
    deCima: () => { giro = false; irPara(-Math.PI / 2 + 0.001, 0.2); tDist = Math.max(tDist, casa.dist); },
    autoGiro: l => { giro = l; },
    destruir: () => { limpar(); renderer.dispose(); },
  };
}
