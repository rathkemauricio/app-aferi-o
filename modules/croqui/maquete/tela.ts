import * as THREE from 'three';

/*
 * Tela de pintura das texturas na web: canvas do navegador → CanvasTexture. No celular, tela.native.ts pinta no Skia
 * com a mesma API (subconjunto do CanvasRenderingContext2D usado em texturas.ts) e entrega uma DataTexture.
 */

export type Pinta = (g: CanvasRenderingContext2D, w: number, h: number) => void;
/** Imagem carregada (logotipo): HTMLImageElement na web; no celular, um SkImage embrulhado. */
export type Imagem = { width: number; height: number };

export function pintar(w: number, h: number, pinta: Pinta): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  pinta(c.getContext('2d')!, w, h);
  return new THREE.CanvasTexture(c);
}

/** Carrega uma imagem (logotipo da bandeira, data URL). Sem imagem: null. */
export const carregarImagem = (src?: string | null) => new Promise<Imagem | null>(res => {
  if (!src) { res(null); return; }
  const i = new Image();
  i.onload = () => res(i); i.onerror = () => res(null);
  i.src = src;
});
