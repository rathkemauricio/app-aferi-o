import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BANDEIRAS } from '../../../lib/data';
import { baseDaBomba, BORDA, CARRO, dentro, raioDoTanque, TERRA, TOPO_TANQUE } from '../iso';
import { combustivelDoTanque, fuelOf, type Item, nBicos, resumo, T, VH, VW } from '../model';
import { bicoDaVisita, type Chave, planejarMovimento } from '../movimento';
import { type Ligacao, ligacoesDosBicos } from '../subsolo';
import { PELES, uniforme } from '../uniformes';
import * as tx from './texturas';

/*
 * Maquete do posto em three.js (só a cena: sem renderizador nem câmera, para servir também a um renderizador nativo
 * no futuro; só as texturas usam canvas). Mesmo desenho da planta: 1 unidade = 1 unidade do croqui, x/y da planta → X/Z, altura em Y.
 * Diorama sobre um bloco de terra com grama; pátio de concreto com juntas; cobertura com testeira da bandeira;
 * bombas com visor e bicos na cor de cada combustível; loja de vidro; totem com a bandeira e os combustíveis.
 * Subsolo (raio X): a terra fica translúcida e aparecem os tanques e os tubos até cada bico, com o combustível
 * correndo. Carros e frentistas seguem o plano de movimento.ts. Só transform e opacidade por quadro.
 */

export type Rotulo = { id: string; pos: THREE.Vector3; texto: string; cor: string; cores?: string[]; subsolo?: boolean };
export type Maquete = {
  raiz: THREE.Group;
  /** Grupos tocáveis (userData.itemId). */
  alvos: THREE.Object3D[];
  rotulos: Rotulo[];
  ligacoes: Ligacao[];
  /** t = segundos desde o início; dt = segundos do quadro; raioX = 0 (normal) a 1 (subsolo à mostra). */
  animar: (t: number, dt: number, raioX: number) => void;
  /** Item selecionado (anel e tubos ligados em destaque) e item sob o mouse. */
  destacar: (id: string | null) => void;
  pairar: (id: string | null) => void;
  /** Noite: acende as luzes da cobertura, da loja, dos postes e o brilho das placas. */
  tema: (noite: boolean) => void;
  descartar: () => void;
};

const X = (x: number) => x - VW / 2;
const Z = (y: number) => y - VH / 2;
const rad = (g: number) => (g * Math.PI) / 180;
const MENTA = '#5fd39a';

/** Grupo no lugar do item (centro, altura e rotação da planta). */
function noItem(it: Pick<Item, 'x' | 'y' | 'rot'>, alt = 0) {
  const g = new THREE.Group();
  g.position.set(X(it.x), alt, Z(it.y));
  g.rotation.y = -rad(it.rot);
  return g;
}
const em = <O extends THREE.Object3D>(o: O, x: number, y: number, z: number) => { o.position.set(x, y, z); return o; };
/** Lança e recebe sombra em tudo dentro de `o`. */
function sombreia<O extends THREE.Object3D>(o: O, lanca = true, recebe = true) {
  o.traverse(c => { if ((c as THREE.Mesh).isMesh) { c.castShadow = lanca; c.receiveShadow = recebe; } });
  return o;
}
/** Não entra no toque (telhado translúcido, enfeites): o raio passa direto. */
const semToque = (o: THREE.Object3D) => { o.traverse(c => { c.raycast = () => undefined; }); return o; };

/** Materiais lisos reaproveitados por cor. */
function fabricaMateriais() {
  const cache = new Map<string, THREE.MeshStandardMaterial>();
  return (cor: string, rugosidade = 0.6, metal = 0, emissivo = 0) => {
    const k = `${cor}|${rugosidade}|${metal}|${emissivo}`;
    let m = cache.get(k);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: cor, roughness: rugosidade, metalness: metal, ...(emissivo ? { emissive: cor, emissiveIntensity: emissivo } : {}) });
      cache.set(k, m);
    }
    return m;
  };
}

/** Posição na trilha (chaves de tempo) e o deslocamento do trecho atual. */
function naTrilha(tr: Chave[], t: number) {
  if (!tr.length) return { x: 0, y: 0, dx: 0, dy: 0 };
  if (t <= tr[0].t) return { x: tr[0].x, y: tr[0].y, dx: 0, dy: 0 };
  for (let i = 0; i < tr.length - 1; i++) {
    const a = tr[i], b = tr[i + 1];
    if (t <= b.t) {
      const u = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, dx: b.x - a.x, dy: b.y - a.y };
    }
  }
  const f = tr[tr.length - 1];
  return { x: f.x, y: f.y, dx: 0, dy: 0 };
}
/** 0 → 1 entre a e b (suave). */
const passa = (t: number, a: number, b: number) => { const u = Math.min(1, Math.max(0, (t - a) / Math.max(1e-6, b - a))); return u * u * (3 - 2 * u); };
const dentroDe = (t: number, [a, b]: [number, number]) => t >= a && t <= b;

export async function montarMaquete(items: Item[], opts: { bandeira: string; reduzir: boolean }): Promise<Maquete> {
  const raiz = new THREE.Group();
  const mat = fabricaMateriais();
  const band = BANDEIRAS[opts.bandeira] ?? BANDEIRAS.branca ?? { n: 'Bandeira', c: '#6b7280', tc: '#ffffff' };
  const logo = await tx.carregarImagem(band.logo);
  const alvos: THREE.Object3D[] = [];
  const rotulos: Rotulo[] = [];
  /** Terra, grama, pátio e rua: ficam translúcidos no raio X. */
  const chao: THREE.MeshStandardMaterial[] = [];
  const marcaAlvo = (g: THREE.Object3D, it: Item) => { g.userData.itemId = it.id; alvos.push(g); };
  /** Luzes que só acendem à noite e materiais que brilham mais à noite (dia → noite). */
  const noturnas: THREE.Light[] = [];
  const brilhos: { m: THREE.MeshStandardMaterial; dia: number; noite: number }[] = [];
  const brilha = (m: THREE.MeshStandardMaterial, dia: number, noite: number, cor?: string, mapa?: THREE.Texture) => {
    if (cor) m.emissive = new THREE.Color(cor);
    if (mapa) m.emissiveMap = mapa;
    m.emissiveIntensity = dia;
    brilhos.push({ m, dia, noite });
    return m;
  };
  const luz = <L extends THREE.Light>(l: L) => { l.visible = false; noturnas.push(l); return l; };

  // ---------- Bloco do diorama: terra em camadas, grama em cima, sombra de contato embaixo ----------
  const largM = VW + 2 * BORDA, profM = VH + 2 * BORDA;
  const terraL = tx.terra(); terraL.repeat.set(largM / 260, 1);
  const terraC = terraL.clone(); terraC.repeat.set(profM / 260, 1);
  const gramaT = tx.grama(); gramaT.repeat.set(largM / 150, profM / 150);
  const mLadoL = new THREE.MeshStandardMaterial({ map: terraL, roughness: 1, transparent: true });
  const mLadoC = new THREE.MeshStandardMaterial({ map: terraC, roughness: 1, transparent: true });
  const mGrama = new THREE.MeshStandardMaterial({ map: gramaT, roughness: 0.95, transparent: true });
  const mFundo = new THREE.MeshStandardMaterial({ color: '#6d5638', roughness: 1, transparent: true });
  chao.push(mLadoL, mLadoC, mGrama, mFundo);
  const bloco = new THREE.Mesh(new THREE.BoxGeometry(largM, TERRA, profM), [mLadoC, mLadoC, mGrama, mFundo, mLadoL, mLadoL]);
  bloco.position.y = -TERRA / 2 - 0.05;
  bloco.receiveShadow = true;
  raiz.add(semToque(bloco));

  const sombraBase = new THREE.Mesh(new THREE.PlaneGeometry(largM * 1.45, profM * 1.6),
    new THREE.MeshBasicMaterial({ map: tx.sombraContato(), transparent: true, depthWrite: false }));
  sombraBase.rotation.x = -Math.PI / 2; sombraBase.position.y = -TERRA - 2;
  raiz.add(semToque(sombraBase));

  // Pátio de concreto (placas de 100 × 100 com juntas).
  const conc = tx.concreto(); conc.repeat.set((VW - 12) / 100, (VH - 12) / 100);
  const mPatio = new THREE.MeshStandardMaterial({ map: conc, roughness: 0.92, transparent: true });
  chao.push(mPatio);
  const patio = new THREE.Mesh(new THREE.PlaneGeometry(VW - 12, VH - 12), mPatio);
  patio.rotation.x = -Math.PI / 2; patio.position.y = 0.12; patio.receiveShadow = true;
  raiz.add(semToque(patio));

  // ---------- Itens ----------
  const subsolo = new THREE.Group(); subsolo.visible = false;
  raiz.add(subsolo);
  const visorTex = tx.visor();
  const branco = mat('#f5f5f2', 0.55), metalClaro = mat('#d4d8de', 0.35, 0.55), escuro = mat('#262a31', 0.7);
  const vidro = new THREE.MeshStandardMaterial({ color: '#9cc7e6', roughness: 0.06, metalness: 0.3, envMapIntensity: 1.5 });
  const marca = mat(band.c, 0.45, 0.1);
  brilha(vidro, 0, 0.7, '#ffcf8a');
  brilha(marca, 0, 0.16, band.c);

  for (const it of items) {
    const t = T[it.type];
    if (!t) continue;
    switch (t.k) {
      case 'r': {
        if (it.type === 'rua') {
          const g = noItem(it);
          const asf = tx.asfalto(); asf.repeat.set(it.w / 120, it.h / 120);
          const mAsf = new THREE.MeshStandardMaterial({ map: asf, roughness: 0.95, transparent: true });
          chao.push(mAsf);
          const pista = new THREE.Mesh(new THREE.PlaneGeometry(it.w, it.h), mAsf);
          pista.rotation.x = -Math.PI / 2; pista.position.y = 0.3; pista.receiveShadow = true;
          g.add(pista);
          // faixa central tracejada, ao longo do lado maior
          const aoX = it.w >= it.h, comp = aoX ? it.w : it.h;
          const faixa = mat('#f3f1e7', 0.6, 0, 0.15);
          for (let s = -comp / 2 + 14; s < comp / 2 - 14; s += 26) {
            const d = new THREE.Mesh(new THREE.PlaneGeometry(aoX ? 14 : 2.2, aoX ? 2.2 : 14), faixa);
            d.rotation.x = -Math.PI / 2; d.position.set(aoX ? s + 7 : 0, 0.42, aoX ? 0 : s + 7); d.receiveShadow = true;
            g.add(d);
          }
          // postes de luz na calçada do lado do posto (até 3)
          const nPostes = Math.min(3, Math.max(1, Math.floor(comp / 260)));
          for (let k = 0; k < nPostes; k++) {
            const s = -comp / 2 + ((k + 0.5) * comp) / nPostes, lado = -(aoX ? it.h : it.w) / 2 - 7;
            const poste = new THREE.Group();
            poste.position.set(aoX ? s : lado, 0, aoX ? lado : s);
            poste.add(em(new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.8, 72, 10), mat('#3a3f47', 0.5, 0.6)), 0, 36, 0));
            poste.add(em(new THREE.Mesh(new THREE.BoxGeometry(aoX ? 3 : 16, 2.4, aoX ? 16 : 3), mat('#3a3f47', 0.5, 0.6)), aoX ? 0 : 6, 71, aoX ? 6 : 0));
            poste.add(em(new THREE.Mesh(new THREE.BoxGeometry(aoX ? 5 : 9, 1.6, aoX ? 9 : 5), brilha(new THREE.MeshStandardMaterial({ color: '#fff1d6' }), 0.3, 3, '#ffc27a')), aoX ? 0 : 11, 69.6, aoX ? 11 : 0));
            const l = luz(new THREE.PointLight('#ffb766', 110, 220, 1));
            l.position.set(aoX ? 0 : 11, 64, aoX ? 11 : 0);
            poste.add(l);
            g.add(sombreia(poste, true, false));
          }
          raiz.add(semToque(g));
          break;
        }
        if (it.type === 'ilha') {
          const g = noItem(it);
          const zl = tx.zebrado(); zl.repeat.set(it.h / 18, 1);
          const zc = zl.clone(); zc.repeat.set(it.w / 18, 1);
          const mZl = new THREE.MeshStandardMaterial({ map: zl, roughness: 0.7 }), mZc = new THREE.MeshStandardMaterial({ map: zc, roughness: 0.7 });
          const topo = mat('#d8dade', 0.85);
          g.add(sombreia(em(new THREE.Mesh(new THREE.BoxGeometry(it.w, 6, it.h), [mZl, mZl, topo, topo, mZc, mZc]), 0, 3, 0), false, true));
          raiz.add(g); marcaAlvo(g, it);
          break;
        }
        if (it.type === 'loja') {
          const g = noItem(it), w = it.w, h = it.h, alt = 50;
          g.add(em(new THREE.Mesh(new THREE.BoxGeometry(w, alt, h), branco), 0, alt / 2, 0));
          // faixa de vidro com montantes em volta, porta na frente (+z local)
          const faixas: [number, number, number, number][] = [[w - 20, 0.8, 0, h / 2 + 0.4], [w - 20, 0.8, 0, -h / 2 - 0.4], [0.8, h - 20, w / 2 + 0.4, 0], [0.8, h - 20, -w / 2 - 0.4, 0]];
          faixas.forEach(([fx, fz, px, pz]) => {
            if (Math.max(fx, fz) < 20) return;
            g.add(em(new THREE.Mesh(new THREE.BoxGeometry(fx, 22, fz), vidro), px, 27, pz));
            const comp = Math.max(fx, fz), n = Math.floor(comp / 18);
            for (let k = 1; k < n; k++) {
              const s = -comp / 2 + (k * comp) / n;
              g.add(em(new THREE.Mesh(new THREE.BoxGeometry(fx > fz ? 1.2 : 1.4, 22, fx > fz ? 1.4 : 1.2), escuro), fx > fz ? s : px * 1.002, 27, fx > fz ? pz * 1.002 : s));
            }
          });
          g.add(em(new THREE.Mesh(new THREE.BoxGeometry(16, 28, 1.2), mat('#1d2a3b', 0.25, 0.4)), 0, 14, h / 2 + 0.9));
          // platibanda na cor da bandeira e equipamentos no telhado
          g.add(em(new THREE.Mesh(new THREE.BoxGeometry(w + 6, 7, h + 6), marca), 0, alt + 3.5, 0));
          g.add(em(new THREE.Mesh(new THREE.BoxGeometry(w - 2, 0.6, h - 2), mat('#b9bdc4', 0.9)), 0, alt + 6.6, 0));
          if (w > 60) [-w * 0.22, w * 0.18].forEach(x => g.add(em(new THREE.Mesh(new RoundedBoxGeometry(14, 7, 12, 2, 1), metalClaro), x, alt + 10, -h * 0.15)));
          // à noite a loja ilumina a calçada pela fachada de vidro
          g.add(em(luz(new THREE.PointLight('#ffc98a', 120, Math.max(w, h) * 1.4, 1)), 0, 26, h / 2 + 14));
          raiz.add(sombreia(g)); marcaAlvo(g, it);
          rotulos.push({ id: it.id, pos: new THREE.Vector3(X(it.x), alt + 26, Z(it.y)), texto: it.label || 'Loja', cor: band.c });
          break;
        }
        if (it.type === 'lavagem') {
          // pórtico: paredes laterais, fundo e cobertura, com as escovas no meio
          const g = noItem(it), w = it.w, h = it.h, alt = 40, cor = mat(t.c, 0.5);
          g.add(em(new THREE.Mesh(new THREE.BoxGeometry(w, 4, h), cor), 0, alt + 2, 0));
          [-1, 1].forEach(s => g.add(em(new THREE.Mesh(new THREE.BoxGeometry(w, alt, 3), branco), 0, alt / 2, s * (h / 2 - 1.5))));
          [-1, 1].forEach(s => g.add(em(new THREE.Mesh(new THREE.CylinderGeometry(5, 5, alt - 6, 16), mat('#2b6fd6', 0.9)), s * w * 0.18, alt / 2, 0)));
          raiz.add(sombreia(g)); marcaAlvo(g, it);
          rotulos.push({ id: it.id, pos: new THREE.Vector3(X(it.x), alt + 18, Z(it.y)), texto: it.label || t.n, cor: t.c });
          break;
        }
        const alt = it.type === 'banheiro' ? 30 : 12;
        const g = noItem(it);
        g.add(em(new THREE.Mesh(new RoundedBoxGeometry(it.w, alt, it.h, 2, 1.5), mat(t.c, 0.55)), 0, alt / 2, 0));
        if (it.type === 'banheiro') g.add(em(new THREE.Mesh(new THREE.BoxGeometry(10, 20, 1), escuro), 0, 10, it.h / 2 + 0.3));
        raiz.add(sombreia(g)); marcaAlvo(g, it);
        if (it.type === 'banheiro') rotulos.push({ id: it.id, pos: new THREE.Vector3(X(it.x), alt + 16, Z(it.y)), texto: it.label || t.n, cor: t.c });
        break;
      }

      case 'b': {
        const z0 = baseDaBomba(it, items), g = noItem(it, z0);
        const bw = Math.max(12, it.w * 0.5), bd = it.h * 0.84, bh = 28, n = nBicos(it);
        const cores = Array.from({ length: n }, (_, i) => T[fuelOf(it, i)]?.c ?? t.c);
        g.add(em(new THREE.Mesh(new THREE.BoxGeometry(bw + 5, 2, bd + 5), mat('#9aa0a8', 0.8)), 0, 1, 0));
        g.add(em(new THREE.Mesh(new RoundedBoxGeometry(bw, bh, bd, 3, 1.4), branco), 0, 2 + bh / 2, 0));
        g.add(em(new THREE.Mesh(new THREE.BoxGeometry(bw + 0.5, 4, bd + 0.5), marca), 0, 2 + bh * 0.3, 0));
        // visores dos dois lados
        const mVisor = new THREE.MeshBasicMaterial({ map: visorTex });
        [-1, 1].forEach(s => {
          const v = new THREE.Mesh(new THREE.PlaneGeometry(bd * 0.52, 7), mVisor);
          v.rotation.y = s * Math.PI / 2; v.position.set(s * (bw / 2 + 0.06), 2 + bh * 0.74, 0);
          g.add(v);
        });
        // coroa na cor da bandeira; bolinhas dos bicos no topo (onde chegam os tubos do subsolo)
        g.add(em(new THREE.Mesh(new RoundedBoxGeometry(bw + 3, 4, bd + 3, 2, 1), marca), 0, 2 + bh + 2, 0));
        const dyDo = (i: number) => (n === 1 ? 0 : -it.h * 0.32 + (i * (it.h * 0.64)) / (n - 1));
        cores.forEach((c, i) => g.add(em(new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 0.7, 16), mat(c, 0.4, 0, 0.35)), 0, 34.35, dyDo(i))));
        // bicos pendurados nas laterais (alternando os lados), com a mangueira
        const mangueira = mat('#1c1f24', 0.6);
        cores.forEach((c, i) => {
          const s = i % 2 === 0 ? 1 : -1, dy = dyDo(i), xb = s * (bw / 2 + 1.6), yb = 2 + bh * 0.46;
          g.add(em(new THREE.Mesh(new THREE.BoxGeometry(2.4, 6.5, 3.2), mat(c, 0.45)), xb, yb, dy));
          const bico = em(new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 4.5, 8), mat('#9aa1ab', 0.3, 0.7)), xb + s * 1.2, yb - 4, dy);
          bico.rotation.z = s * 0.5; g.add(bico);
          const curva = new THREE.QuadraticBezierCurve3(new THREE.Vector3(xb, yb + 3.2, dy), new THREE.Vector3(xb + s * 7, yb + 2, dy), new THREE.Vector3(s * (bw / 2), 2 + bh * 0.88, dy));
          g.add(new THREE.Mesh(new THREE.TubeGeometry(curva, 12, 0.55, 6, false), mangueira));
        });
        // placa com o número em cima
        const num = (it.label || '').slice(0, 3);
        if (num) {
          const mNum = new THREE.MeshBasicMaterial({ map: tx.placaNumero(num, '#ffffff', '#0f1f3d') });
          g.add(em(new THREE.Mesh(new THREE.BoxGeometry(1.2, 9, Math.min(16, bd * 0.55)), [mNum, mNum, branco, branco, branco, branco]), 0, 34 + 5.5, 0));
        }
        raiz.add(sombreia(g)); marcaAlvo(g, it);
        rotulos.push({ id: it.id, pos: new THREE.Vector3(X(it.x), z0 + 58, Z(it.y)), texto: `Bomba ${it.label || ''}`.trim(), cor: t.c, cores }); // bicos e tanques: no cartão ao tocar
        break;
      }

      case 'o': {
        // cobertura: pilares, laje fosca translúcida (dá para ver as bombas de cima), testeira com a bandeira e LEDs embaixo
        const g = noItem(it), w = it.w, h = it.h, H0 = 84, esp = 12;
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sz]) => g.add(sombreia(em(new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.8, H0, 20), metalClaro), sx * (w / 2 - 16), H0 / 2, sz * (h / 2 - 16)))));
        const laje = em(new THREE.Mesh(new THREE.BoxGeometry(w - 3, 2.5, h - 3), new THREE.MeshStandardMaterial({ color: '#f6f7f9', roughness: 0.4, transparent: true, opacity: 0.16, depthWrite: false })), 0, H0 + esp - 1.2, 0);
        g.add(semToque(laje));
        const lx = band.tc && band.tc !== band.c ? band.tc : '#ffffff';
        const tL = tx.testeira(w, esp, band.c, lx, band.n, logo), tC = tx.testeira(h, esp, band.c, lx, band.n, logo);
        const mLongo = brilha(new THREE.MeshStandardMaterial({ map: tL, roughness: 0.4 }), 0, 0.6, '#ffffff', tL);
        const mCurto = brilha(new THREE.MeshStandardMaterial({ map: tC, roughness: 0.4 }), 0, 0.6, '#ffffff', tC);
        const mBorda = mat(band.c, 0.45);
        [-1, 1].forEach(s => {
          g.add(sombreia(em(new THREE.Mesh(new THREE.BoxGeometry(w, esp, 2), [mBorda, mBorda, mBorda, mBorda, mLongo, mLongo]), 0, H0 + esp / 2, s * (h / 2 - 1)), true, false));
          g.add(sombreia(em(new THREE.Mesh(new THREE.BoxGeometry(2, esp, h - 4), [mCurto, mCurto, mBorda, mBorda, mBorda, mBorda]), s * (w / 2 - 1), H0 + esp / 2, 0), true, false));
        });
        // painéis de LED (só aparecem de baixo)
        const led = new THREE.MeshBasicMaterial({ color: '#fffdf2', side: THREE.FrontSide });
        const paineis: [number, number][] = [];
        for (let x = -w / 2 + 34; x <= w / 2 - 34; x += 52) for (let z = -h / 2 + 34; z <= h / 2 - 34; z += 52) {
          const p = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), led);
          p.rotation.x = Math.PI / 2; p.position.set(x, H0 - 0.05, z);
          g.add(p); paineis.push([x, z]);
        }
        // à noite: focos brancos sob a cobertura (até 6, espalhados), fazendo as poças de luz no pátio
        const nFocos = Math.min(6, paineis.length);
        for (let k = 0; k < nFocos; k++) {
          const [x, z] = paineis[Math.floor(((k + 0.5) * paineis.length) / nFocos)];
          const foco = luz(new THREE.SpotLight('#eef4ff', 150, H0 * 2, 0.78, 0.9, 1));
          foco.position.set(x, H0 - 1, z);
          foco.target.position.set(x, 0, z);
          g.add(foco, foco.target);
        }
        raiz.add(semToque(g));
        break;
      }

      case 't': {
        const f = combustivelDoTanque(it), cor = f ? T[f].c : t.c;
        // na superfície: área do tanque marcada e as duas tampas de visita
        const g = noItem(it);
        const area = new THREE.Mesh(new THREE.PlaneGeometry(it.w, it.h), new THREE.MeshStandardMaterial({ color: cor, transparent: true, opacity: 0.22, roughness: 0.9, depthWrite: false }));
        area.rotation.x = -Math.PI / 2; area.position.y = 0.28;
        g.add(area);
        [-1, 1].forEach(s => g.add(sombreia(em(new THREE.Mesh(new THREE.CylinderGeometry(7, 7.4, 0.9, 28), mat('#a2a8b1', 0.45, 0.6)), s * it.w * 0.2, 0.5, 0), false, true)));
        raiz.add(g); marcaAlvo(g, it);
        // no subsolo: o tanque deitado (topo em TOPO_TANQUE), cintas e as bocas subindo até o piso
        const r = raioDoTanque(it), comp = it.w * 0.94, s = noItem(it, TOPO_TANQUE - r);
        // material próprio: à noite o tanque brilha de leve (no escuro, embaixo da terra, nenhuma luz chega)
        const mTanque = brilha(new THREE.MeshStandardMaterial({ color: cor, roughness: 0.38, metalness: 0.35 }), 0, 0.55, cor);
        const corpo = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(1, comp - 2 * r), 8, 28), mTanque);
        corpo.rotation.z = Math.PI / 2;
        s.add(corpo);
        [-0.3, 0.3].forEach(k => { const cinta = new THREE.Mesh(new THREE.TorusGeometry(r + 0.3, 0.7, 8, 36), mat('#3b4048', 0.6, 0.4)); cinta.rotation.y = Math.PI / 2; cinta.position.x = k * comp; s.add(cinta); });
        [-1, 1].forEach(k => s.add(em(new THREE.Mesh(new THREE.CylinderGeometry(3, 3, -TOPO_TANQUE + 1, 14), mat(cor, 0.5, 0.2)), k * it.w * 0.2, r + (-TOPO_TANQUE + 1) / 2 - 0.5, 0)));
        s.userData.itemId = it.id; alvos.push(s);
        subsolo.add(s);
        rotulos.push({ id: it.id, pos: new THREE.Vector3(X(it.x), 10, Z(it.y)), texto: `${it.label || 'Tanque'}${f ? ` · ${T[f].n}` : ''}`, cor, subsolo: true });
        break;
      }

      case 'm': {
        // totem: a bandeira no alto e os combustíveis da filial
        const g = noItem(it), larg = Math.max(28, it.w), alt = 118, esp = 8;
        const usados = resumo(items).porCombustivel.map(c => ({ nome: c.nome, cor: c.cor }));
        const tPlaca = tx.placaTotem(band.c, band.tc, band.n, logo, usados);
        const mPlaca = brilha(new THREE.MeshStandardMaterial({ map: tPlaca, roughness: 0.5 }), 0, 0.85, '#ffffff', tPlaca);
        g.add(em(new THREE.Mesh(new THREE.BoxGeometry(larg + 8, 5, esp + 8), mat('#5b6068', 0.7)), 0, 2.5, 0));
        g.add(em(new THREE.Mesh(new THREE.BoxGeometry(larg, alt, esp), [marca, marca, marca, marca, mPlaca, mPlaca]), 0, 5 + alt / 2, 0));
        g.add(em(new THREE.Mesh(new THREE.BoxGeometry(larg + 3, 3, esp + 3), mat(band.c, 0.35, 0.2)), 0, 5 + alt + 1.5, 0));
        raiz.add(sombreia(g)); marcaAlvo(g, it);
        rotulos.push({ id: it.id, pos: new THREE.Vector3(X(it.x), alt + 22, Z(it.y)), texto: band.n, cor: band.c });
        break;
      }

      case 'a': {
        // seta pintada no chão (entrada verde, saída vermelha)
        const w = it.w, h = it.h, forma = new THREE.Shape();
        forma.moveTo(-w / 2, -h / 2); forma.lineTo(w / 2 - 14, -h / 2); forma.lineTo(w / 2, 0); forma.lineTo(w / 2 - 14, h / 2); forma.lineTo(-w / 2, h / 2); forma.closePath();
        const g = noItem(it);
        const seta = new THREE.Mesh(new THREE.ShapeGeometry(forma), mat(t.c, 0.6, 0, 0.12));
        seta.rotation.x = -Math.PI / 2; seta.position.y = 0.5; seta.receiveShadow = true;
        g.add(seta);
        raiz.add(g); marcaAlvo(g, it);
        break;
      }

      case 'c': {
        if (it.type === 'arvore') { raiz.add(semToque(arvore(mat, X(it.x), Z(it.y), it.w * 0.55, it.x + it.y))); break; }
        // calibrador e outros: poste com a cabeça colorida
        const g = noItem(it);
        g.add(em(new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.6, 18, 14), metalClaro), 0, 9, 0));
        g.add(em(new THREE.Mesh(new RoundedBoxGeometry(it.w * 0.5, 9, it.h * 0.4, 2, 1.2), mat(t.c, 0.5)), 0, 22, 0));
        raiz.add(sombreia(g)); marcaAlvo(g, it);
        break;
      }
      default: break;
    }
  }

  // Árvores enfeitando as bordas (só onde não há nada desenhado).
  const livre = (x: number, y: number) => !items.some(i => Math.hypot(i.x - x, i.y - y) < Math.max(i.w, i.h) / 2 + 40);
  [[22, 22], [VW - 22, 22], [22, VH - 22], [VW - 22, VH - 22], [VW / 2, 14], [14, VH / 2], [VW - 14, VH / 2], [VW * 0.28, 12], [VW * 0.74, 14]]
    .filter(([x, y]) => livre(x, y))
    .forEach(([x, y], i) => raiz.add(semToque(arvore(mat, X(x), Z(y), 13 + (i % 3) * 3, i * 7 + 3))));

  // ---------- Tubos do subsolo: do tanque até o bico, com o combustível correndo ----------
  const ligacoes = ligacoesDosBicos(items);
  const fluxoBase = tx.fluxo();
  const tubos = ligacoes.map(l => {
    const pts = l.caminho.map(c => new THREE.Vector3(X(c.p.x), c.z, Z(c.p.y)))
      .filter((p, i, a) => i === 0 || p.distanceTo(a[i - 1]) > 0.01);
    const caminho = new THREE.CurvePath<THREE.Vector3>();
    for (let i = 0; i < pts.length - 1; i++) caminho.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
    const comp = caminho.getLength();
    const tex = fluxoBase.clone(); tex.repeat.set(Math.max(1, comp / 90), 1);
    const m = new THREE.MeshStandardMaterial({ color: l.cor, map: tex, emissive: l.cor, emissiveMap: tex, emissiveIntensity: 0.45, roughness: 0.4, transparent: true, opacity: l.inferida ? 0.6 : 1 });
    const tubo = new THREE.Mesh(new THREE.TubeGeometry(caminho, Math.max(24, Math.round(comp / 3)), 1.7, 10, false), m);
    subsolo.add(tubo);
    const fim = new THREE.Mesh(new THREE.SphereGeometry(2.4, 14, 10), m);
    fim.position.copy(pts[pts.length - 1]);
    subsolo.add(fim);
    return { l, m, tex };
  });

  // ---------- Anéis de seleção e de "sob o mouse" ----------
  const anel = (opac: number) => {
    const a = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 56), new THREE.MeshBasicMaterial({ color: MENTA, transparent: true, opacity: opac, depthTest: false }));
    a.rotation.x = -Math.PI / 2; a.renderOrder = 10; a.visible = false;
    raiz.add(semToque(a));
    return a;
  };
  const anelSel = anel(0.95), anelPaira = anel(0.45);
  const coloca = (a: THREE.Mesh, id: string | null) => {
    const it = id ? items.find(i => i.id === id) : undefined;
    if (!it) { a.visible = false; return; }
    const s = Math.max(it.w, it.h) / 2 + 10;
    a.scale.set(s, s, 1);
    a.position.set(X(it.x), (T[it.type]?.k === 'b' ? baseDaBomba(it, items) : 0) + 0.8, Z(it.y));
    a.visible = true;
  };
  let foco: string | null = null;

  // ---------- Carros e frentistas ----------
  const nBombas = items.filter(i => T[i.type]?.k === 'b').length;
  const mov = !opts.reduzir && nBombas ? planejarMovimento(items, { frentistas: Math.min(4, Math.max(2, nBombas)) }) : null;
  const u = uniforme(opts.bandeira);
  const ilhas = items.filter(i => i.type === 'ilha');
  const alturaPiso = (x: number, y: number) => (ilhas.some(il => dentro(il, { x, y })) ? 6 : 0);
  const gente = (mov?.frentistas ?? []).map((f, i) => {
    const g = sombreia(frentista(mat, u, PELES[(i * 3) % PELES.length]), true, false);
    raiz.add(semToque(g));
    return { f, g, rumo: 0 };
  });
  const carros = (mov?.visitas ?? []).map(v => {
    const c = carro(v.corCarro);
    brilhos.push({ m: c.mats[3], dia: 0.8, noite: 3 }, { m: c.mats[4], dia: 0.6, noite: 2 });
    c.g.rotation.y = -Math.atan2(v.dir.y, v.dir.x);
    raiz.add(semToque(sombreia(c.g, true, false)));
    const bico = bicoDaVisita(v, items);
    let mangueira: THREE.Mesh | null = null;
    if (bico) {
      const a = new THREE.Vector3(X(bico.p.x), bico.z, Z(bico.p.y)), b = new THREE.Vector3(X(v.bocal.x), 11, Z(v.bocal.y));
      const meio = a.clone().lerp(b, 0.5); meio.y = Math.min(a.y, b.y) - 6;
      mangueira = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, meio, b), 24, 0.75, 6, false), mat('#1c1f24', 0.6));
      mangueira.visible = false;
      raiz.add(semToque(mangueira));
    }
    const tubo = tubos.find(tb => tb.l.bombaId === v.bombaId && tb.l.bico === v.bico);
    return { v, c, mangueira, tubo };
  });

  const animar = (tempo: number, dt: number, rx: number) => {
    // raio X: chão translúcido, subsolo à mostra
    const op = 1 - 0.84 * rx;
    chao.forEach(m => { m.opacity = op; m.depthWrite = rx < 0.5; });
    subsolo.visible = rx > 0.01;
    // combustível correndo nos tubos; o tubo do abastecimento em curso acende
    const t = mov ? tempo % mov.duracao : 0;
    const ativos = new Set(carros.filter(k => k.tubo && dentroDe(t, k.v.abastece)).map(k => k.tubo!));
    const ligadosAoFoco = (l: Ligacao) => !foco || l.bombaId === foco || l.tanqueId === foco;
    tubos.forEach(tb => {
      const ativo = ativos.has(tb);
      tb.tex.offset.x -= dt * (ativo ? 1.6 : 0.45);
      tb.m.emissiveIntensity = ativo ? 1.2 : 0.45;
      tb.m.opacity = (ligadosAoFoco(tb.l) ? 1 : 0.18) * (tb.l.inferida ? 0.6 : 1);
    });
    if (!mov) return;
    gente.forEach(p => {
      const q = naTrilha(p.f.trilha, t);
      const anda = Math.hypot(q.dx, q.dy) > 0.5;
      if (anda) p.rumo = -Math.atan2(q.dy, q.dx);
      p.g.position.set(X(q.x), alturaPiso(q.x, q.y) + (anda ? Math.abs(Math.sin(tempo * 9)) * 0.9 : 0), Z(q.y));
      p.g.rotation.y = p.rumo;
    });
    carros.forEach(k => {
      const q = naTrilha(k.v.carro, t);
      k.c.g.position.set(X(q.x), 0, Z(q.y));
      const [a0, a1, a2, a3] = k.v.aparece;
      const vis = passa(t, a0, a1) * (1 - passa(t, a2, a3));
      k.c.g.visible = vis > 0.01;
      k.c.mats.forEach(m => { m.opacity = vis; m.transparent = vis < 0.999; m.depthWrite = vis > 0.5; });
      if (k.mangueira) k.mangueira.visible = dentroDe(t, k.v.abastece);
    });
  };

  const descartar = () => {
    const vistos = new Set<unknown>();
    raiz.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.geometry && !vistos.has(m.geometry)) { vistos.add(m.geometry); m.geometry.dispose(); }
      const lista = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      lista.forEach(ma => {
        if (vistos.has(ma)) return;
        vistos.add(ma);
        Object.values(ma).forEach(v => { if (v && (v as THREE.Texture).isTexture && !vistos.has(v)) { vistos.add(v); (v as THREE.Texture).dispose(); } });
        ma.dispose();
      });
    });
    fluxoBase.dispose();
  };

  return {
    raiz, alvos, rotulos, ligacoes, animar, descartar,
    destacar: id => { foco = id; coloca(anelSel, id); },
    tema: noite => {
      brilhos.forEach(b => { b.m.emissiveIntensity = noite ? b.noite : b.dia; });
      noturnas.forEach(l => { l.visible = noite; });
    },
    pairar: id => coloca(anelPaira, id && id !== foco ? id : null),
  };
}

/** Árvore de maquete: tronco e copa facetada em dois tons. */
function arvore(mat: ReturnType<typeof fabricaMateriais>, x: number, z: number, r: number, semente: number) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = semente * 1.7;
  const tronco = mat('#8b6b4a', 0.9);
  g.add(sombreia(em(new THREE.Mesh(new THREE.CylinderGeometry(1.4, 2.2, 16, 8), tronco), 0, 8, 0)));
  const verde = ['#5fa85a', '#6fb565', '#4f9a52'][semente % 3];
  const copa = new THREE.MeshStandardMaterial({ color: verde, roughness: 0.85, flatShading: true });
  const claro = new THREE.MeshStandardMaterial({ color: '#86c57a', roughness: 0.85, flatShading: true });
  g.add(sombreia(em(new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), copa), 0, 14 + r * 0.8, 0)));
  g.add(sombreia(em(new THREE.Mesh(new THREE.IcosahedronGeometry(r * 0.62, 1), claro), -r * 0.3, 14 + r * 1.25, r * 0.15)));
  return g;
}

/** Frentista uniformizado (frente = +X local). */
function frentista(mat: ReturnType<typeof fabricaMateriais>, u: { camisa: string; detalhe: string; calca: string }, pele: string) {
  const g = new THREE.Group();
  const calca = mat(u.calca, 0.8), camisa = mat(u.camisa, 0.7), detalhe = mat(u.detalhe, 0.6), corPele = mat(pele, 0.7);
  [-1.4, 1.4].forEach(z => g.add(em(new THREE.Mesh(new THREE.BoxGeometry(2.2, 7, 2.2), calca), 0, 3.5, z)));
  const tronco = em(new THREE.Mesh(new THREE.CapsuleGeometry(3, 4, 4, 12), camisa), 0, 11.6, 0);
  tronco.scale.set(0.8, 1, 1);
  g.add(tronco);
  const faixa = em(new THREE.Mesh(new THREE.CylinderGeometry(3.05, 3.05, 1.2, 14), detalhe), 0, 10.6, 0);
  faixa.scale.set(0.8, 1, 1);
  g.add(faixa);
  g.add(em(new THREE.Mesh(new THREE.SphereGeometry(2.5, 16, 12), corPele), 0, 17.6, 0));
  g.add(em(new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 1.3, 16), detalhe), 0, 19.3, 0));
  g.add(em(new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.4, 3.2), detalhe), 2.4, 18.8, 0));
  return g;
}

/** Carro de maquete (frente = +X local). Materiais próprios: aparece e some com opacidade. */
function carro(cor: string) {
  const g = new THREE.Group(), C = CARRO.comp, L = CARRO.larg;
  const lata = new THREE.MeshStandardMaterial({ color: cor, roughness: 0.32, metalness: 0.45 });
  const vidro = new THREE.MeshStandardMaterial({ color: '#2c3d52', roughness: 0.08, metalness: 0.6 });
  const pneu = new THREE.MeshStandardMaterial({ color: '#1c1e22', roughness: 0.9 });
  const farol = new THREE.MeshStandardMaterial({ color: '#fff6c2', emissive: '#fff1a8', emissiveIntensity: 0.8 });
  const lanterna = new THREE.MeshStandardMaterial({ color: '#d63031', emissive: '#d63031', emissiveIntensity: 0.6 });
  g.add(em(new THREE.Mesh(new RoundedBoxGeometry(C, 10, L, 3, 2.5), lata), 0, 8, 0));
  g.add(em(new THREE.Mesh(new RoundedBoxGeometry(C * 0.46, 9, L - 4, 3, 2.5), vidro), -C * 0.05, 16.5, 0));
  g.add(em(new THREE.Mesh(new RoundedBoxGeometry(C * 0.4, 1.2, L - 5, 2, 0.5), lata), -C * 0.05, 21.2, 0));
  [-C * 0.3, C * 0.3].forEach(x => [-1, 1].forEach(s => {
    const r = new THREE.Mesh(new THREE.CylinderGeometry(5.4, 5.4, 3.6, 18), pneu);
    r.rotation.x = Math.PI / 2; r.position.set(x, 5.4, s * (L / 2 - 1.2));
    g.add(r);
  }));
  [-1, 1].forEach(s => {
    g.add(em(new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.6, 5), farol), C / 2 + 0.2, 9.5, s * (L / 2 - 5)));
    g.add(em(new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.6, 5), lanterna), -C / 2 - 0.2, 9.5, s * (L / 2 - 5)));
  });
  return { g, mats: [lata, vidro, pneu, farol, lanterna] };
}
