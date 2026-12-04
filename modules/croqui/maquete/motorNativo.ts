import type { ExpoWebGLRenderingContext } from 'expo-gl';
import * as THREE from 'three';
import { TERRA } from '../iso';
import type { Item } from '../model';
import { VH, VW } from '../model';
import { azimuteDa, ceu, distanciaDeEncaixe, FOV, luzDoTema, POLAR_MAX, POLAR_MIN, POLAR_PADRAO, suave } from './camera';
import { type Maquete, montarMaquete } from './cena';

/*
 * Motor da maquete no celular: three.js sobre o WebGL do expo-gl. Mesma cena, lente e luzes da web; sem o brilho
 * (bloom) e sem o ambiente de reflexos (alvos de render em ponto flutuante não são garantidos nos aparelhos), sem
 * rótulos flutuantes (no celular eles amontoam: tocar abre o cartão). Os gestos chegam prontos do componente
 * (girar, mover, aproximar, tocar), em pixels da tela.
 */

export type CallbacksNativo = {
  aoSelecionar: (id: string | null) => void;
  aoZoom: (zoom: number) => void;
};
export type MotorNativo = {
  montar: (items: Item[], bandeira: string) => Promise<void>;
  raioX: (ligado: boolean) => void;
  selecionar: (id: string | null) => void;
  vista: (v: number) => void;
  zoom: (z: number) => void;
  vistaPadrao: () => void;
  tema: (noite: boolean) => void;
  /** Tamanho da área em pixels de layout (os gestos chegam nessa escala). */
  medida: (w: number, h: number) => void;
  girar: (dx: number, dy: number) => void;
  mover: (dx: number, dy: number) => void;
  aproximar: (fator: number) => void;
  tocar: (x: number, y: number) => void;
  pausar: (pausado: boolean) => void;
  destruir: () => void;
};

// Parâmetros de pixelStorei que o expo-gl não implementa (avisam no console a cada textura).
const IGNORADOS = new Set([0x9240, 0x9241, 0x9243]); // UNPACK_FLIP_Y, PREMULTIPLY_ALPHA, COLORSPACE_CONVERSION

export function criarMotorNativo(gl: ExpoWebGLRenderingContext, cb: CallbacksNativo, reduzir: boolean): MotorNativo {
  const ps = gl.pixelStorei.bind(gl);
  gl.pixelStorei = (p: number, v: number | boolean) => { if (!IGNORADOS.has(p)) ps(p, v as number); };
  const g = gl as unknown as WebGL2RenderingContext & { getContextAttributes?: () => unknown };
  if (typeof g.getContextAttributes !== 'function') {
    g.getContextAttributes = () => ({ alpha: true, antialias: false, depth: true, stencil: true, premultipliedAlpha: true, preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: false, powerPreference: 'default' });
  }

  const PW = gl.drawingBufferWidth, PH = gl.drawingBufferHeight;
  const tela = {
    width: PW, height: PH, clientWidth: PW, clientHeight: PH, style: {},
    addEventListener: () => undefined, removeEventListener: () => undefined, dispatchEvent: () => false, getContext: () => gl,
  } as unknown as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({ canvas: tela, context: g, antialias: false });
  renderer.setPixelRatio(1);
  renderer.setSize(PW, PH, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const cena = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, PW / PH, 20, 9000);
  const ceuLuz = new THREE.HemisphereLight('#eef4ff', '#c2b08c', 0.95);
  cena.add(ceuLuz);
  const sol = new THREE.DirectionalLight('#fff2dc', 2.8);
  sol.position.set(-520, 900, 380);
  sol.castShadow = true;
  sol.shadow.mapSize.set(1024, 1024);
  const sc = sol.shadow.camera;
  sc.left = -640; sc.right = 640; sc.top = 520; sc.bottom = -520; sc.near = 200; sc.far = 2200;
  sol.shadow.bias = -0.0006; sol.shadow.normalBias = 0.8;
  cena.add(sol);

  let noite = true;
  const fundos = { dia: ceu(false), noite: ceu(true) };
  const aplicarTema = () => {
    const l = luzDoTema(noite);
    cena.background = noite ? fundos.noite : fundos.dia;
    cena.fog = l.neblina;
    // sem o ambiente de reflexos: o céu compensa um pouco
    ceuLuz.color.set(l.ceu); ceuLuz.groundColor.set(l.chao); ceuLuz.intensity = l.ceuInt * (noite ? 1.6 : 1.35);
    sol.color.set(l.sol); sol.intensity = l.solInt;
    renderer.toneMappingExposure = l.exposicao;
    maquete?.tema(noite);
    sujo = 2;
  };

  // ---------- Câmera em coordenadas esféricas em volta do alvo ----------
  const alvoPadrao = new THREE.Vector3(0, -TERRA * 0.15, 0);
  const alvo = alvoPadrao.clone();
  let encaixe = distanciaDeEncaixe(PW / PH);
  const esf = new THREE.Spherical(encaixe, POLAR_PADRAO, azimuteDa(0));
  const pendente = { theta: 0, phi: 0 };
  let largura = PW, altura = PH, vistaAtual = 0, zoomAtual = 1, ultimoZoom = 1;
  // Zooms informados à tela no último segundo: o eco deles volta pela tela logo depois (um pedido de verdade, pela
  // barra de zoom, pode repetir um valor antigo e precisa valer).
  let informados: { z: number; t: number }[] = [];
  const informarZoom = (z: number) => { const t = Date.now(); informados = [...informados.filter(i => t - i.t < 1000), { z, t }]; cb.aoZoom(z); };
  const ehEco = (z: number) => { const t = Date.now(); return informados.some(i => i.z === z && t - i.t < 1000); };
  const limitarRaio = () => { esf.radius = THREE.MathUtils.clamp(esf.radius, encaixe * 0.28, encaixe * 1.7); };
  const posicionar = () => {
    esf.phi = THREE.MathUtils.clamp(esf.phi, POLAR_MIN, POLAR_MAX);
    camera.position.setFromSpherical(esf).add(alvo);
    camera.lookAt(alvo);
    zoomAtual = encaixe / esf.radius;
    if (Math.abs(zoomAtual - ultimoZoom) > 0.02) { ultimoZoom = zoomAtual; informarZoom(Math.round(zoomAtual * 100) / 100); }
  };

  type Pose = { r: number; phi: number; theta: number; alvo: THREE.Vector3 };
  let voo: { de: Pose; para: Pose; t: number; dur: number } | null = null;
  const voar = (para: Pose, dur = 0.9) => {
    pendente.theta = 0; pendente.phi = 0;
    if (reduzir) { esf.set(para.r, para.phi, para.theta); alvo.copy(para.alvo); sujo = 2; return; }
    voo = { de: { r: esf.radius, phi: esf.phi, theta: esf.theta, alvo: alvo.clone() }, para, t: 0, dur };
  };

  // ---------- Maquete ----------
  let maquete: Maquete | null = null;
  let raioXAlvo = 0, raioXAgora = 0, selecionado: string | null = null, sujo = 2, destruido = false, pausado = false;

  // Uma montagem por vez: pedidos que chegam enquanto monta viram um só (o mais recente), em vez de várias cenas
  // inteiras (texturas, geometria, envio à GPU) sendo montadas ao mesmo tempo.
  let pedidoMontar: { items: Item[]; bandeira: string } | null = null, montando = false;
  const montar = async (items: Item[], bandeira: string) => {
    pedidoMontar = { items, bandeira };
    if (montando) return;
    montando = true;
    try {
      while (pedidoMontar && !destruido) {
        const proximo = pedidoMontar;
        pedidoMontar = null;
        const nova = await montarMaquete(proximo.items, { bandeira: proximo.bandeira, reduzir });
        if (destruido) { nova.descartar(); return; }
        if (maquete) { cena.remove(maquete.raiz); maquete.descartar(); }
        maquete = nova;
        cena.add(nova.raiz);
        nova.tema(noite);
        nova.destacar(selecionado && proximo.items.some(i => i.id === selecionado) ? selecionado : null);
        sujo = 2;
      }
    } finally { montando = false; }
  };

  // ---------- Toque (raycast) ----------
  const raio = new THREE.Raycaster(), ponteiro = new THREE.Vector2();
  const visivel = (o: THREE.Object3D | null) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const tocar = (x: number, y: number) => {
    if (!maquete) return;
    ponteiro.set((x / largura) * 2 - 1, -(y / altura) * 2 + 1);
    camera.updateMatrixWorld();
    raio.setFromCamera(ponteiro, camera);
    let id: string | null = null;
    for (const hit of raio.intersectObjects(maquete.alvos, true)) {
      if (!visivel(hit.object)) continue;
      for (let p: THREE.Object3D | null = hit.object; p && !id; p = p.parent) if (p.userData.itemId) id = p.userData.itemId as string;
      if (id) break;
    }
    selecionado = id;
    maquete.destacar(id);
    cb.aoSelecionar(id);
    sujo = 2;
  };

  // ---------- Laço ----------
  // Tudo aqui roda no mesmo processamento que atende os toques e botões do app. A animação de fundo (carros,
  // frentistas, combustível nos tubos) é desenhada a no máximo 30 quadros por segundo; com o dedo na tela, numa
  // transição ou com algo a redesenhar, cada quadro é desenhado (giro fluido).
  const INTERVALO_FUNDO = 1000 / 30;
  let pedido = 0, antes = 0, tempo = 0, ultimoDesenho = 0, dtAcumulado = 0;
  const quadro = (ms: number) => {
    if (destruido || pausado) { pedido = 0; return; }
    pedido = requestAnimationFrame(quadro);
    const real = antes ? Math.min(0.25, (ms - antes) / 1000) : 1 / 60;
    antes = ms;
    const dt = Math.min(0.05, real);
    tempo += dt;
    dtAcumulado = Math.min(0.1, dtAcumulado + dt);
    let mexeu = false;
    if (voo) {
      voo.t += real;
      const u = suave(Math.min(1, voo.t / voo.dur)), a = voo.de, b = voo.para;
      esf.set(a.r + (b.r - a.r) * u, a.phi + (b.phi - a.phi) * u, a.theta + (b.theta - a.theta) * u);
      alvo.lerpVectors(a.alvo, b.alvo, u);
      if (u >= 1) voo = null;
      mexeu = true;
    }
    // inércia do giro: o resto do arrasto vai sendo aplicado aos poucos
    if (Math.abs(pendente.theta) + Math.abs(pendente.phi) > 1e-4) {
      const k = 1 - Math.pow(1 - 0.2, dt * 60);
      esf.theta += pendente.theta * k; esf.phi += pendente.phi * k;
      pendente.theta -= pendente.theta * k; pendente.phi -= pendente.phi * k;
      mexeu = true;
    }
    const rx0 = raioXAgora;
    raioXAgora += (raioXAlvo - raioXAgora) * Math.min(1, dt * (reduzir ? 60 : 7));
    if (Math.abs(raioXAgora - raioXAlvo) < 0.002) raioXAgora = raioXAlvo;
    const transicao = raioXAgora !== rx0;
    const animando = !reduzir || transicao;
    if (!(animando || mexeu || sujo > 0)) return;
    // Só a animação de fundo: espera completar o intervalo (o tempo pulado entra no próximo quadro desenhado).
    if (!mexeu && !transicao && sujo === 0 && ms - ultimoDesenho < INTERVALO_FUNDO) return;
    ultimoDesenho = ms;
    sujo = Math.max(0, sujo - 1);
    posicionar();
    maquete?.animar(tempo, dtAcumulado, raioXAgora);
    dtAcumulado = 0;
    renderer.render(cena, camera);
    gl.endFrameEXP();
  };
  const ligar = () => { if (!pedido && !destruido && !pausado) { antes = 0; pedido = requestAnimationFrame(quadro); } };

  aplicarTema();
  // Entrada: a câmera desce de longe até a vista padrão.
  esf.set(encaixe * 1.45, THREE.MathUtils.degToRad(28), azimuteDa(0) - 0.8);
  voar({ r: encaixe, phi: POLAR_PADRAO, theta: azimuteDa(0), alvo: alvoPadrao.clone() }, 1.8);
  posicionar();
  ligar();

  const giroPorPx = () => (2 * Math.PI * 0.7) / Math.max(1, altura);
  const metade = (VW + VH) / 2;

  return {
    montar,
    raioX: v => { raioXAlvo = v ? 1 : 0; sujo = 2; },
    selecionar: id => { selecionado = id; maquete?.destacar(id); sujo = 2; },
    vista: v => {
      if (v === vistaAtual) return;
      vistaAtual = v;
      let az = azimuteDa(v);
      while (az - esf.theta > Math.PI) az -= Math.PI * 2;
      while (esf.theta - az > Math.PI) az += Math.PI * 2;
      voar({ r: esf.radius, phi: esf.phi, theta: az, alvo: alvo.clone() }, 0.8);
    },
    zoom: z => {
      // Eco de um aviso da própria maquete: a tela devolve o zoom que ela informou (às vezes um quadro depois, já com
      // outro valor informado). Não é um pedido; senão o voo de entrada mudava de destino e a câmera parava num zoom qualquer.
      if (ehEco(z)) return;
      if (Math.abs(z - zoomAtual) < 0.03) return;
      const r = encaixe / Math.max(0.6, z);
      if (voo) voo.para.r = r; else esf.radius = r;
      zoomAtual = z; ultimoZoom = z; sujo = 2;
    },
    vistaPadrao: () => {
      voar({ r: encaixe, phi: POLAR_PADRAO, theta: azimuteDa(vistaAtual), alvo: alvoPadrao.clone() }, 0.9);
      zoomAtual = 1; ultimoZoom = 1; informarZoom(1);
    },
    tema: v => { if (v !== noite) { noite = v; aplicarTema(); } },
    medida: (w, h) => {
      if (!w || !h) return;
      largura = w; altura = h;
      renderer.setSize(gl.drawingBufferWidth, gl.drawingBufferHeight, false); // o expo-gl acompanha o layout
      const novo = distanciaDeEncaixe(w / h);
      camera.aspect = w / h; camera.updateProjectionMatrix();
      if (Math.abs(novo - encaixe) > 1) { esf.radius *= novo / encaixe; if (voo) voo.para.r *= novo / encaixe; encaixe = novo; }
      sujo = 2;
    },
    girar: (dx, dy) => {
      if (voo) return;
      pendente.theta -= dx * giroPorPx(); pendente.phi -= dy * giroPorPx();
    },
    mover: (dx, dy) => {
      if (voo) return;
      // rente ao chão: direita da câmera e "para frente" no plano
      const porPx = (2 * esf.radius * Math.tan(THREE.MathUtils.degToRad(FOV) / 2)) / Math.max(1, altura);
      const direita = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0);
      const frente = new THREE.Vector3().crossVectors(camera.up, direita);
      alvo.addScaledVector(direita, -dx * porPx).addScaledVector(frente, dy * porPx);
      alvo.x = THREE.MathUtils.clamp(alvo.x, -metade, metade);
      alvo.z = THREE.MathUtils.clamp(alvo.z, -metade, metade);
      sujo = 2;
    },
    aproximar: f => {
      if (voo || !(f > 0)) return;
      esf.radius /= f; limitarRaio(); sujo = 2;
    },
    tocar,
    pausar: p => { pausado = p; if (!p) { sujo = 2; ligar(); } },
    destruir: () => {
      destruido = true;
      if (pedido) cancelAnimationFrame(pedido);
      if (maquete) { cena.remove(maquete.raiz); maquete.descartar(); }
      fundos.dia.dispose(); fundos.noite.dispose();
      renderer.dispose();
    },
  };
}
