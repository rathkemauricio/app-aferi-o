import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { TERRA } from '../iso';
import type { Item } from '../model';
import { azimuteDa, ceu, distanciaDeEncaixe, FOV, luzDoTema, POLAR_MAX, POLAR_MIN, POLAR_PADRAO, suave } from './camera';
import { type Maquete, montarMaquete } from './cena';

/*
 * Motor da maquete na web: renderizador WebGL (tons ACES, sombras suaves, reflexos de ambiente), câmera em
 * perspectiva de lente fechada (cara de diorama), OrbitControls com amortecimento, rótulos em HTML (CSS2D) e toque
 * por raycast. Só renderiza com a maquete na tela e a aba visível. Rolar a página continua rolando: o zoom pela
 * roda só com Ctrl (ou ⌘), como no croqui antigo; no celular, pinça.
 */

export type Callbacks = {
  aoSelecionar: (id: string | null) => void;
  aoArrastar: (arrastando: boolean) => void;
  aoZoom: (zoom: number) => void;
};
export type Motor = {
  montar: (items: Item[], bandeira: string) => Promise<void>;
  nomes: (mostrar: boolean) => void;
  raioX: (ligado: boolean) => void;
  selecionar: (id: string | null) => void;
  /** Giro em passos de 90° (botão "Girar a vista"). */
  vista: (v: number) => void;
  zoom: (z: number) => void;
  vistaPadrao: () => void;
  /** Noite (cena escura, luzes acesas e brilho) ou dia. */
  tema: (noite: boolean) => void;
  destruir: () => void;
};

export function criarMotor(host: HTMLElement, cb: Callbacks, reduzir: boolean): Motor {
  // ---------- Renderizador e camadas ----------
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', outline: 'none' });
  host.appendChild(canvas);
  const rotulos = new CSS2DRenderer();
  Object.assign(rotulos.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
  host.appendChild(rotulos.domElement);

  const cena = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 20, 9000);
  const camera_ = () => camera;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const sala = new RoomEnvironment();
  cena.environment = pmrem.fromScene(sala, 0.04).texture;
  cena.environmentIntensity = 0.36;
  sala.dispose(); pmrem.dispose();

  // Luz de estúdio: céu e sol (dia) ou lua fria (noite), sempre com sombra macia.
  const ceuLuz = new THREE.HemisphereLight('#eef4ff', '#c2b08c', 0.95);
  cena.add(ceuLuz);
  const sol = new THREE.DirectionalLight('#fff2dc', 2.8);
  sol.position.set(-520, 900, 380);
  sol.castShadow = true;
  sol.shadow.mapSize.set(2048, 2048);
  const sc = sol.shadow.camera;
  sc.left = -640; sc.right = 640; sc.top = 520; sc.bottom = -520; sc.near = 200; sc.far = 2200;
  sol.shadow.bias = -0.0004; sol.shadow.normalBias = 0.6; sol.shadow.radius = 4;
  cena.add(sol);

  // Pós-processamento (noite): brilho suave nas luzes, como numa maquete fotografada no escuro.
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(cena, camera_()));
  const brilho = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.5, 0.9);
  composer.addPass(brilho);
  composer.addPass(new OutputPass());
  let noite = true;
  const fundos = { dia: ceu(false), noite: ceu(true) };
  const aplicarTema = () => {
    cena.background = noite ? fundos.noite : fundos.dia;
    const l = luzDoTema(noite);
    cena.fog = l.neblina;
    ceuLuz.color.set(l.ceu); ceuLuz.groundColor.set(l.chao); ceuLuz.intensity = l.ceuInt;
    sol.color.set(l.sol); sol.intensity = l.solInt;
    cena.environmentIntensity = l.ambiente;
    renderer.toneMappingExposure = l.exposicao;
    maquete?.tema(noite);
    objetosRotulo.forEach(r => { const el = r.obj.element.querySelector<HTMLElement>('[data-pilula]'); if (el) pintarPilula(el); });
    sujo = 2;
  };

  // (a câmera existe antes do composer; ver camera_)
  const alvo = new THREE.Vector3(0, -TERRA * 0.15, 0);
  const controles = new OrbitControls(camera, canvas);
  controles.target.copy(alvo);
  controles.enableDamping = true; controles.dampingFactor = 0.08;
  controles.minPolarAngle = POLAR_MIN;
  controles.maxPolarAngle = POLAR_MAX;
  controles.screenSpacePanning = false; // move rente ao chão
  controles.zoomToCursor = true;
  controles.rotateSpeed = 0.7;

  let encaixe = 1600, vistaAtual = 0, zoomAtual = 1;
  const esfera = (raio: number, polar: number, azimute: number) =>
    new THREE.Vector3().setFromSphericalCoords(raio, polar, azimute).add(controles.target);
  camera.position.copy(esfera(encaixe, POLAR_PADRAO, azimuteDa(0)));

  // ---------- Tamanho ----------
  const medir = () => {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    rotulos.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const novo = distanciaDeEncaixe(camera.aspect);
    // mantém o zoom relativo ao novo encaixe
    if (Math.abs(novo - encaixe) > 1) {
      const d = camera.position.distanceTo(controles.target) * (novo / encaixe);
      camera.position.sub(controles.target).setLength(d).add(controles.target);
      encaixe = novo;
    }
    controles.minDistance = encaixe * 0.28;
    controles.maxDistance = encaixe * 1.7;
    sujo = 2;
  };
  const ro = new ResizeObserver(medir);
  ro.observe(host);

  // ---------- Transições de câmera (vista padrão, girar, entrada) ----------
  type Voo = { de: THREE.Vector3; para: THREE.Vector3; alvoDe: THREE.Vector3; alvoPara: THREE.Vector3; t: number; dur: number };
  let voo: Voo | null = null;
  const voar = (raio: number, polar: number, azimute: number, dur = 0.9, alvoPara = alvo) => {
    const para = new THREE.Vector3().setFromSphericalCoords(raio, polar, azimute).add(alvoPara);
    if (reduzir) { camera.position.copy(para); controles.target.copy(alvoPara); controles.update(); sujo = 2; return; }
    voo = { de: camera.position.clone(), para, alvoDe: controles.target.clone(), alvoPara: alvoPara.clone(), t: 0, dur };
    controles.enabled = false;
  };

  // ---------- Maquete, rótulos e estado ----------
  let maquete: Maquete | null = null;
  let mostrarNomes = true, raioXAlvo = 0, raioXAgora = 0, selecionado: string | null = null;
  let objetosRotulo: { obj: CSS2DObject; subsolo: boolean }[] = [];
  let sujo = 2;

  // O CSS2DRenderer troca o display do elemento a cada quadro (mostrar/esconder): o layout vai num elemento interno.
  const pilula = (texto: string, cor: string, cores?: string[]) => {
    const fora = document.createElement('div');
    const el = document.createElement('div');
    fora.appendChild(el);
    fora.style.pointerEvents = 'none'; el.style.pointerEvents = 'none'; // o toque passa para a maquete
    Object.assign(el.style, {
      display: 'flex', alignItems: 'center', gap: '6px', padding: '3px 10px 3px 8px', borderRadius: '999px', whiteSpace: 'nowrap',
      font: '700 12px "Schibsted Grotesk", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
      transform: 'translateY(-50%)', backdropFilter: 'blur(6px)',
    });
    el.dataset.pilula = '1';
    pintarPilula(el);
    const ponto = document.createElement('span');
    Object.assign(ponto.style, { width: '8px', height: '8px', borderRadius: '50%', background: cor, flex: 'none' });
    el.appendChild(ponto);
    el.appendChild(document.createTextNode(texto));
    (cores ?? []).forEach(c => {
      const b = document.createElement('span');
      Object.assign(b.style, { width: '7px', height: '7px', borderRadius: '50%', background: c, border: '1px solid #fff', flex: 'none' });
      el.appendChild(b);
    });
    return fora;
  };
  /** Pílula clara (dia) ou de vidro escuro (noite). */
  function pintarPilula(el: HTMLElement) {
    Object.assign(el.style, noite
      ? { background: 'rgba(12,18,16,0.72)', border: '1px solid rgba(255,255,255,0.14)', boxShadow: '0 6px 16px rgba(0,0,0,0.35)', color: '#eef2ec' }
      : { background: 'rgba(255,255,255,0.94)', border: '1px solid #e2dfd6', boxShadow: '0 4px 12px rgba(15,31,61,0.14)', color: '#0f1f3d' });
  }
  const aplicarRotulos = () => objetosRotulo.forEach(r => { r.obj.visible = mostrarNomes && (r.subsolo ? raioXAgora > 0.5 : raioXAgora < 0.5); });

  // Uma montagem por vez: pedidos que chegam enquanto monta viram um só (o mais recente).
  let pedidoMontar: { items: Item[]; bandeira: string } | null = null, montando = false;
  const montar = async (items: Item[], bandeira: string) => {
    pedidoMontar = { items, bandeira };
    if (montando) return;
    montando = true;
    try {
      while (pedidoMontar && !destruido) {
        const proximo = pedidoMontar;
        pedidoMontar = null;
        await montarUma(proximo.items, proximo.bandeira);
      }
    } finally { montando = false; }
  };
  const montarUma = async (items: Item[], bandeira: string) => {
    const nova = await montarMaquete(items, { bandeira, reduzir });
    if (destruido) { nova.descartar(); return; }
    if (maquete) { cena.remove(maquete.raiz); maquete.descartar(); }
    objetosRotulo.forEach(r => r.obj.element.remove());
    maquete = nova;
    cena.add(nova.raiz);
    objetosRotulo = nova.rotulos.map(r => {
      const obj = new CSS2DObject(pilula(r.texto, r.cor, r.cores));
      obj.position.copy(r.pos);
      nova.raiz.add(obj);
      return { obj, subsolo: !!r.subsolo };
    });
    aplicarRotulos();
    nova.tema(noite);
    nova.destacar(selecionado && items.some(i => i.id === selecionado) ? selecionado : null);
    sujo = 2;
  };

  // ---------- Toque (raycast) ----------
  const raio = new THREE.Raycaster(), ponteiro = new THREE.Vector2();
  const visivel = (o: THREE.Object3D | null) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const itemNoPonto = (ev: PointerEvent) => {
    if (!maquete) return null;
    const r = canvas.getBoundingClientRect();
    ponteiro.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    raio.setFromCamera(ponteiro, camera);
    for (const hit of raio.intersectObjects(maquete.alvos, true)) {
      if (!visivel(hit.object)) continue;
      for (let p: THREE.Object3D | null = hit.object; p; p = p.parent) if (p.userData.itemId) return p.userData.itemId as string;
    }
    return null;
  };
  let inicio: { x: number; y: number; t: number } | null = null;
  const aoBaixar = (ev: PointerEvent) => { inicio = { x: ev.clientX, y: ev.clientY, t: performance.now() }; };
  const aoSoltar = (ev: PointerEvent) => {
    const i = inicio; inicio = null;
    if (!i || Math.hypot(ev.clientX - i.x, ev.clientY - i.y) > 6 || performance.now() - i.t > 600) return;
    const id = itemNoPonto(ev);
    selecionado = id;
    maquete?.destacar(id);
    cb.aoSelecionar(id);
    sujo = 2;
  };
  let pairando: string | null = null, pedidoPairar = 0;
  const aoMover = (ev: PointerEvent) => {
    if (ev.pointerType !== 'mouse' || ev.buttons) return;
    if (pedidoPairar) return;
    pedidoPairar = requestAnimationFrame(() => {
      pedidoPairar = 0;
      const id = itemNoPonto(ev);
      if (id === pairando) return;
      pairando = id;
      maquete?.pairar(id);
      canvas.style.cursor = id ? 'pointer' : 'grab';
      sujo = 2;
    });
  };
  const aoSair = () => { pairando = null; maquete?.pairar(null); canvas.style.cursor = 'grab'; sujo = 2; };
  canvas.style.cursor = 'grab';
  canvas.addEventListener('pointerdown', aoBaixar);
  canvas.addEventListener('pointerup', aoSoltar);
  canvas.addEventListener('pointermove', aoMover);
  canvas.addEventListener('pointerleave', aoSair);
  // Roda sem Ctrl: deixa a página rolar (o OrbitControls nem fica sabendo).
  const aoRolar = (ev: WheelEvent) => { if (!ev.ctrlKey && !ev.metaKey) ev.stopPropagation(); };
  host.addEventListener('wheel', aoRolar, { capture: true });

  let ultimoZoom = 1;
  // Zooms informados à tela no último segundo: o eco deles volta pela tela logo depois (um pedido de verdade, pela
  // barra de zoom, pode repetir um valor antigo e precisa valer).
  let informados: { z: number; t: number }[] = [];
  const informarZoom = (z: number) => { const t = Date.now(); informados = [...informados.filter(i => t - i.t < 1000), { z, t }]; cb.aoZoom(z); };
  const ehEco = (z: number) => { const t = Date.now(); return informados.some(i => i.z === z && t - i.t < 1000); };
  controles.addEventListener('start', () => cb.aoArrastar(true));
  controles.addEventListener('end', () => cb.aoArrastar(false));
  controles.addEventListener('change', () => {
    sujo = 2;
    zoomAtual = encaixe / camera.position.distanceTo(controles.target);
    if (Math.abs(zoomAtual - ultimoZoom) > 0.02) { ultimoZoom = zoomAtual; informarZoom(Math.round(zoomAtual * 100) / 100); }
  });

  // ---------- Laço: só com a maquete na tela e a aba visível ----------
  let naTela = true, destruido = false;
  const io = new IntersectionObserver(([e]) => { naTela = e.isIntersecting; ligar(); }, { threshold: 0.01 });
  io.observe(host);
  const aoTrocarAba = () => ligar();
  document.addEventListener('visibilitychange', aoTrocarAba);
  const relogio = new THREE.Timer();
  relogio.connect(document);
  let tempo = 0;
  const quadro = (ms: number) => {
    relogio.update(ms);
    const real = Math.min(0.25, relogio.getDelta()); // tempo real (voo da câmera não fica lento em máquina fraca)
    const dt = Math.min(0.05, real);
    tempo += dt;
    if (voo) {
      voo.t += real;
      const u = suave(Math.min(1, voo.t / voo.dur));
      camera.position.lerpVectors(voo.de, voo.para, u);
      controles.target.lerpVectors(voo.alvoDe, voo.alvoPara, u);
      if (u >= 1) { voo = null; controles.enabled = true; }
      sujo = 2;
    }
    const mexeu = controles.update(dt);
    const antes = raioXAgora;
    raioXAgora += (raioXAlvo - raioXAgora) * Math.min(1, dt * (reduzir ? 60 : 7));
    if (Math.abs(raioXAgora - raioXAlvo) < 0.002) raioXAgora = raioXAlvo;
    if ((antes < 0.5) !== (raioXAgora < 0.5)) aplicarRotulos();
    const animando = !reduzir || raioXAgora !== antes;
    if (!(animando || mexeu || sujo > 0)) return;
    sujo = Math.max(0, sujo - 1);
    maquete?.animar(tempo, dt, raioXAgora);
    if (noite) composer.render(); else renderer.render(cena, camera);
    rotulos.render(cena, camera);
  };
  function ligar() {
    const roda = naTela && document.visibilityState === 'visible' && !destruido;
    renderer.setAnimationLoop(roda ? quadro : null);
  }

  aplicarTema();
  medir();
  // Entrada: a câmera desce de longe até a vista padrão.
  camera.position.copy(esfera(encaixe * 1.45, THREE.MathUtils.degToRad(28), azimuteDa(0) - 0.8));
  voar(encaixe, POLAR_PADRAO, azimuteDa(0), 1.8);
  ligar();

  return {
    montar,
    nomes: v => { mostrarNomes = v; aplicarRotulos(); sujo = 2; },
    raioX: v => { raioXAlvo = v ? 1 : 0; sujo = 2; },
    selecionar: id => { selecionado = id; maquete?.destacar(id); sujo = 2; },
    vista: v => {
      if (v === vistaAtual) return;
      vistaAtual = v;
      const s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controles.target));
      // gira pelo caminho mais curto até o novo quadrante
      let alvoAz = azimuteDa(v);
      while (alvoAz - s.theta > Math.PI) alvoAz -= Math.PI * 2;
      while (s.theta - alvoAz > Math.PI) alvoAz += Math.PI * 2;
      voar(s.radius, s.phi, alvoAz, 0.8, controles.target.clone());
    },
    zoom: z => {
      // Eco de um aviso da própria maquete: a tela devolve o zoom que ela informou (às vezes um quadro depois, já com
      // outro valor informado). Não é um pedido; senão o voo de entrada mudava de destino e a câmera parava num zoom qualquer.
      if (ehEco(z)) return;
      if (Math.abs(z - zoomAtual) < 0.03) return;
      const d = encaixe / Math.max(0.6, z);
      camera.position.sub(controles.target).setLength(d).add(controles.target);
      if (voo) voo.para.sub(voo.alvoPara).setLength(d).add(voo.alvoPara); // durante a entrada, o voo termina no zoom pedido
      zoomAtual = z; ultimoZoom = z;
      controles.update(); sujo = 2;
    },
    tema: v => { if (v !== noite) { noite = v; aplicarTema(); } },
    vistaPadrao: () => { voar(encaixe, POLAR_PADRAO, azimuteDa(vistaAtual), 0.9); zoomAtual = 1; ultimoZoom = 1; informarZoom(1); },
    destruir: () => {
      destruido = true;
      renderer.setAnimationLoop(null);
      ro.disconnect(); io.disconnect();
      document.removeEventListener('visibilitychange', aoTrocarAba);
      host.removeEventListener('wheel', aoRolar, { capture: true });
      canvas.removeEventListener('pointerdown', aoBaixar);
      canvas.removeEventListener('pointerup', aoSoltar);
      canvas.removeEventListener('pointermove', aoMover);
      canvas.removeEventListener('pointerleave', aoSair);
      if (pedidoPairar) cancelAnimationFrame(pedidoPairar);
      controles.dispose(); relogio.dispose();
      objetosRotulo.forEach(r => r.obj.element.remove());
      if (maquete) { cena.remove(maquete.raiz); maquete.descartar(); }
      (cena.environment as THREE.Texture | null)?.dispose();
      fundos.dia.dispose(); fundos.noite.dispose();
      composer.dispose();
      renderer.dispose();
      canvas.remove(); rotulos.domElement.remove();
    },
  };
}
