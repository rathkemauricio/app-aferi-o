import { AlphaType, ColorType, matchFont, PaintStyle, Skia, type SkFont, type SkImage, type SkPathBuilder, type SkShader, TileMode } from '@shopify/react-native-skia';
import * as THREE from 'three';

/*
 * Tela de pintura das texturas no celular: o Skia pinta numa superfície de CPU (mesma API do canvas do navegador,
 * só o que texturas.ts usa) e os pixels viram uma DataTexture. As linhas são invertidas aqui (o WebGL do expo-gl não
 * aceita o UNPACK_FLIP_Y), então a textura sai com flipY = false.
 */

export type Pinta = (g: CanvasRenderingContext2D, w: number, h: number) => void;
export type Imagem = { width: number; height: number };
type ImagemSkia = Imagem & { sk: SkImage };

class Degrade {
  paradas: [number, string][] = [];
  constructor(private readonly faz: (cores: Float32Array[], pos: number[]) => SkShader) {}
  addColorStop(o: number, cor: string) { this.paradas.push([o, cor]); }
  shader() { return this.faz(this.paradas.map(p => Skia.Color(p[1])), this.paradas.map(p => p[0])); }
}

const fontes = new Map<string, SkFont>();
function fonte(css: string) {
  let f = fontes.get(css);
  if (f) return f;
  const m = /(\d{3})?\s*([\d.]+)px\s*(.*)$/.exec(css);
  const peso = (m?.[1] ?? '400') as '400';
  const tam = Number(m?.[2] ?? 16);
  const familia = m?.[3]?.includes('monospace') ? 'monospace' : 'sans-serif';
  f = matchFont({ fontFamily: familia, fontSize: tam, fontWeight: peso });
  fontes.set(css, f);
  return f;
}

/** Contexto 2D sobre um SkCanvas (subconjunto). */
function contexto(canvas: ReturnType<NonNullable<ReturnType<typeof Skia.Surface.Make>>['getCanvas']>) {
  let caminho: SkPathBuilder = Skia.PathBuilder.Make();
  const g = {
    fillStyle: '#000' as string | Degrade,
    strokeStyle: '#000' as string | Degrade,
    lineWidth: 1,
    font: '16px sans-serif',
    textAlign: 'left' as CanvasTextAlign,
    textBaseline: 'alphabetic' as CanvasTextBaseline,
    globalAlpha: 1,
    pincel(preencher: boolean) {
      const p = Skia.Paint();
      p.setAntiAlias(true);
      p.setStyle(preencher ? PaintStyle.Fill : PaintStyle.Stroke);
      if (!preencher) p.setStrokeWidth(g.lineWidth);
      const estilo = preencher ? g.fillStyle : g.strokeStyle;
      if (estilo instanceof Degrade) { p.setShader(estilo.shader()); p.setAlphaf(g.globalAlpha); }
      else { p.setColor(Skia.Color(estilo)); if (g.globalAlpha < 1) p.setAlphaf(p.getAlphaf() * g.globalAlpha); }
      return p;
    },
    fillRect(x: number, y: number, w: number, h: number) { canvas.drawRect(Skia.XYWHRect(x, y, w, h), g.pincel(true)); },
    strokeRect(x: number, y: number, w: number, h: number) { canvas.drawRect(Skia.XYWHRect(x, y, w, h), g.pincel(false)); },
    beginPath() { caminho = Skia.PathBuilder.Make(); },
    moveTo(x: number, y: number) { caminho.moveTo(x, y); },
    lineTo(x: number, y: number) { caminho.lineTo(x, y); },
    arcTo(x1: number, y1: number, x2: number, y2: number, r: number) { caminho.arcToTangent(x1, y1, x2, y2, r); },
    closePath() { caminho.close(); },
    fill() { canvas.drawPath(caminho.build(), g.pincel(true)); },
    stroke() { canvas.drawPath(caminho.build(), g.pincel(false)); },
    createLinearGradient(x0: number, y0: number, x1: number, y1: number) {
      return new Degrade((c, p) => Skia.Shader.MakeLinearGradient(Skia.Point(x0, y0), Skia.Point(x1, y1), c, p, TileMode.Clamp));
    },
    createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) {
      return new Degrade((c, p) => Skia.Shader.MakeTwoPointConicalGradient(Skia.Point(x0, y0), r0, Skia.Point(x1, y1), r1, c, p, TileMode.Clamp));
    },
    fillText(texto: string, x: number, y: number) {
      const f = fonte(g.font);
      const larg = f.measureText(texto).width;
      const dx = g.textAlign === 'center' ? -larg / 2 : g.textAlign === 'right' || g.textAlign === 'end' ? -larg : 0;
      const { ascent, descent } = f.getMetrics(); // ascent negativo
      const dy = g.textBaseline === 'middle' ? -(ascent + descent) / 2 : g.textBaseline === 'top' ? -ascent : 0;
      canvas.drawText(texto, x + dx, y + dy, g.pincel(true), f);
    },
    drawImage(img: ImagemSkia, x: number, y: number, w: number, h: number) {
      const p = Skia.Paint(); p.setAntiAlias(true); p.setAlphaf(g.globalAlpha);
      canvas.drawImageRect(img.sk, Skia.XYWHRect(0, 0, img.width, img.height), Skia.XYWHRect(x, y, w, h), p);
    },
  };
  return g;
}

export function pintar(w: number, h: number, pinta: Pinta): THREE.Texture {
  const sup = Skia.Surface.Make(w, h);
  if (!sup) throw new Error('Skia: superfície indisponível');
  pinta(contexto(sup.getCanvas()) as unknown as CanvasRenderingContext2D, w, h);
  sup.flush();
  const px = sup.makeImageSnapshot().readPixels(0, 0, { width: w, height: h, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  const dados = new Uint8Array(w * h * 4);
  if (px) {
    const linha = w * 4;
    for (let y = 0; y < h; y++) dados.set((px as Uint8Array).subarray(y * linha, (y + 1) * linha), (h - 1 - y) * linha);
  }
  const t = new THREE.DataTexture(dados, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.flipY = false;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Logotipo (data URL PNG) decodificado pelo Skia. */
export const carregarImagem = async (src?: string | null): Promise<Imagem | null> => {
  if (!src) return null;
  try {
    const b64 = src.slice(src.indexOf(',') + 1);
    const sk = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBase64(b64));
    return sk ? ({ width: sk.width(), height: sk.height(), sk } as ImagemSkia) : null;
  } catch {
    return null;
  }
};
