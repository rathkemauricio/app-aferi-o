import * as THREE from 'three';

/*
 * Texturas da maquete, pintadas em canvas (nada baixado da internet). Sorteio com semente: a maquete sai igual a cada
 * abertura. Cores em sRGB; o que é dado (faixas do fluxo) também, porque só multiplica a cor do material.
 */

type Pinta = (g: CanvasRenderingContext2D, w: number, h: number) => void;

function tela(w: number, h: number, pinta: Pinta) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  pinta(c.getContext('2d')!, w, h);
  return c;
}

/** Sorteio com semente (gerador congruencial). */
function sorteio(semente: number) {
  let s = semente >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** Grãos espalhados (cimento, asfalto, grama). */
function salpica(g: CanvasRenderingContext2D, w: number, h: number, n: number, cores: string[], tam: [number, number], semente: number) {
  const r = sorteio(semente);
  for (let i = 0; i < n; i++) {
    g.fillStyle = cores[Math.floor(r() * cores.length)];
    const t = tam[0] + r() * (tam[1] - tam[0]);
    g.fillRect(r() * w, r() * h, t, t);
  }
}

/** Manchas suaves (desgaste). */
function manchas(g: CanvasRenderingContext2D, w: number, h: number, n: number, cor: string, semente: number) {
  const r = sorteio(semente);
  for (let i = 0; i < n; i++) {
    const x = r() * w, y = r() * h, raio = w * (0.12 + r() * 0.25);
    const gr = g.createRadialGradient(x, y, 0, x, y, raio);
    gr.addColorStop(0, cor); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }
}

function textura(c: HTMLCanvasElement, repetir = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repetir) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Placa de concreto do pátio: um ladrilho = 100 × 100 do croqui, com a junta de dilatação na borda. */
export const concreto = () => textura(tela(256, 256, (g, w, h) => {
  g.fillStyle = '#d6d3ca'; g.fillRect(0, 0, w, h);
  salpica(g, w, h, 2600, ['rgba(0,0,0,0.05)', 'rgba(255,255,255,0.4)', 'rgba(120,110,95,0.07)'], [1, 2.4], 7);
  manchas(g, w, h, 4, 'rgba(90,85,75,0.06)', 3);
  g.strokeStyle = 'rgba(72,68,60,0.32)'; g.lineWidth = 2.5; g.strokeRect(1, 1, w - 2, h - 2);
}));

/** Asfalto da rua. */
export const asfalto = () => textura(tela(256, 256, (g, w, h) => {
  g.fillStyle = '#464a50'; g.fillRect(0, 0, w, h);
  salpica(g, w, h, 5200, ['#55595f', '#383b40', '#62666d', '#4d5157'], [1, 2.2], 11);
  manchas(g, w, h, 3, 'rgba(20,22,26,0.18)', 5);
}));

/** Grama do entorno. */
export const grama = () => textura(tela(256, 256, (g, w, h) => {
  g.fillStyle = '#a3c487'; g.fillRect(0, 0, w, h);
  manchas(g, w, h, 6, 'rgba(120,160,90,0.35)', 2);
  manchas(g, w, h, 4, 'rgba(190,210,150,0.3)', 9);
  salpica(g, w, h, 3800, ['#8fb373', '#b4d299', '#7fa564', '#c3dca9'], [1, 2.6], 13);
}));

/** Laterais da maquete: grama no topo e camadas de solo. Repete só na horizontal. */
export const terra = () => {
  const t = textura(tela(512, 128, (g, w, h) => {
    const camadas: [number, string][] = [[0, '#7fa860'], [0.09, '#9b7d57'], [0.34, '#8a6d4a'], [0.6, '#a38763'], [0.82, '#7a5f40'], [1, '#7a5f40']];
    for (let i = 0; i < camadas.length - 1; i++) {
      g.fillStyle = camadas[i][1];
      g.fillRect(0, camadas[i][0] * h, w, (camadas[i + 1][0] - camadas[i][0]) * h + 1);
    }
    // limites ondulados entre as camadas
    const r = sorteio(17);
    [0.34, 0.6, 0.82].forEach(f => {
      g.strokeStyle = 'rgba(60,45,30,0.35)'; g.lineWidth = 1.4; g.beginPath();
      for (let x = 0; x <= w; x += 8) { const y = f * h + Math.sin(x / 37 + f * 9) * 2.2 + (r() - 0.5) * 1.2; if (x) g.lineTo(x, y); else g.moveTo(x, y); }
      g.stroke();
    });
    salpica(g, w, h, 900, ['rgba(255,240,210,0.25)', 'rgba(40,30,20,0.25)', '#b59b78'], [1, 3], 19); // pedrinhas
  }));
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
};

/** Meio-fio da ilha: zebrado amarelo e preto. */
export const zebrado = () => textura(tela(128, 32, (g, w, h) => {
  g.fillStyle = '#f2c230'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#23262b';
  for (let x = -h; x < w + h; x += 32) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 16, h); g.lineTo(x + 16 + h, 0); g.lineTo(x + h, 0); g.closePath(); g.fill(); }
}));

/** Fluxo dentro do tubo: traços claros sobre cinza (multiplica a cor do combustível). */
export const fluxo = () => textura(tela(128, 16, (g, w, h) => {
  g.fillStyle = '#a9a9a9'; g.fillRect(0, 0, w, h);
  [0.3].forEach(f => {
    const x = f * w, gr = g.createLinearGradient(x, 0, x + w * 0.36, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.7, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(x, 0, w * 0.36, h);
  });
}));

/** Sombra de contato (mancha macia embaixo da maquete). */
export const sombraContato = () => textura(tela(128, 128, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  gr.addColorStop(0, 'rgba(15,31,61,0.42)'); gr.addColorStop(0.55, 'rgba(15,31,61,0.16)'); gr.addColorStop(1, 'rgba(15,31,61,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
}), false);

function arredondado(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/** Placa com o número da bomba (no topo do equipamento). */
export const placaNumero = (texto: string, fundo: string, letra: string) => textura(tela(128, 128, (g, w, h) => {
  g.fillStyle = fundo; g.fillRect(0, 0, w, h);
  g.fillStyle = letra; g.font = `800 ${texto.length > 2 ? 54 : 76}px Arial, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(texto, w / 2, h / 2 + 4);
}), false);

/** Visor da bomba: tela escura com dígitos claros. */
export const visor = () => textura(tela(128, 48, (g, w, h) => {
  g.fillStyle = '#0e1a2e'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#7fe3b0'; g.font = '700 22px monospace'; g.textAlign = 'right'; g.textBaseline = 'middle';
  g.fillText('0000', w - 10, h * 0.34);
  g.fillStyle = '#a9c3e8'; g.font = '700 16px monospace'; g.fillText('00,000', w - 10, h * 0.74);
}), false);

/** Carrega uma imagem (logotipo da bandeira, data URL). Sem imagem: null. */
export const carregarImagem = (src?: string | null) => new Promise<HTMLImageElement | null>(res => {
  if (!src) { res(null); return; }
  const i = new Image();
  i.onload = () => res(i); i.onerror = () => res(null);
  i.src = src;
});

/** Desenha o logotipo centrado e contido num retângulo. */
function logoContido(g: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const k = Math.min(w / img.width, h / img.height), lw = img.width * k, lh = img.height * k;
  g.drawImage(img, x + (w - lw) / 2, y + (h - lh) / 2, lw, lh);
}

/**
 * Testeira da cobertura: faixa na cor da bandeira. Com logotipo, uma placa branca com o logo a cada trecho;
 * sem logotipo, o nome da bandeira. `comp` e `alt` em unidades do croqui (define a proporção).
 */
export function testeira(comp: number, alt: number, cor: string, corTexto: string, nome: string, logo: HTMLImageElement | null) {
  const H = 64, W = Math.max(64, Math.min(2048, Math.round((comp / alt) * H)));
  return textura(tela(W, H, (g, w, h) => {
    g.fillStyle = cor; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(0, 0, w, h * 0.12); // brilho da borda de cima
    const n = Math.max(1, Math.floor(w / 520));
    for (let i = 0; i < n; i++) {
      const cx = ((i + 0.5) / n) * w;
      if (logo) {
        const pw = h * 2.6, ph = h * 0.78;
        g.fillStyle = '#ffffff'; arredondado(g, cx - pw / 2, (h - ph) / 2, pw, ph, 6); g.fill();
        logoContido(g, logo, cx - pw / 2 + 6, (h - ph) / 2 + 4, pw - 12, ph - 8);
      } else {
        g.fillStyle = corTexto; g.font = '800 34px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(nome.toUpperCase(), cx, h / 2 + 2);
      }
    }
  }), false);
}

/** Totem de preços: bandeira no alto e a lista de combustíveis da filial (cor e nome), sem preços inventados. */
export function placaTotem(cor: string, corTexto: string, nome: string, logo: HTMLImageElement | null, combustiveis: { nome: string; cor: string }[]) {
  return textura(tela(256, 512, (g, w, h) => {
    g.fillStyle = cor; g.fillRect(0, 0, w, h);
    // cabeça com a marca
    g.fillStyle = '#ffffff'; arredondado(g, 14, 14, w - 28, 150, 14); g.fill();
    if (logo) logoContido(g, logo, 26, 24, w - 52, 130);
    else {
      g.fillStyle = cor; g.font = '800 34px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(nome.toUpperCase().slice(0, 12), w / 2, 90);
    }
    // painel escuro com os combustíveis
    g.fillStyle = '#121a26'; arredondado(g, 14, 182, w - 28, h - 196, 12); g.fill();
    const lista = combustiveis.slice(0, 6), passo = Math.min(52, (h - 220) / Math.max(1, lista.length));
    lista.forEach((c, i) => {
      const y = 206 + i * passo;
      g.fillStyle = c.cor; arredondado(g, 28, y, 14, passo * 0.62, 4); g.fill();
      g.fillStyle = '#e9eef6'; g.font = `700 ${Math.min(22, passo * 0.42)}px Arial, sans-serif`; g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillText(c.nome.slice(0, 16), 52, y + passo * 0.31);
    });
    g.fillStyle = corTexto; g.globalAlpha = 0.9; g.fillRect(0, h - 10, w, 10); g.globalAlpha = 1;
  }), false);
}
