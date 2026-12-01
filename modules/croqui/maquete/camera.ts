import * as THREE from 'three';
import { BORDA } from '../iso';
import { VH, VW } from '../model';
import { pintar } from './tela';

/* Lente, enquadramento e céu: iguais na web (motor.ts) e no celular (motorNativo.ts). */

export const FOV = 28;
export const POLAR_PADRAO = THREE.MathUtils.degToRad(54);
export const POLAR_MIN = THREE.MathUtils.degToRad(12);
export const POLAR_MAX = THREE.MathUtils.degToRad(82);
export const azimuteDa = (v: number) => THREE.MathUtils.degToRad(45 + 90 * v);
export const suave = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

/** Distância para a maquete inteira caber no quadro (lado mais apertado). */
export function distanciaDeEncaixe(aspecto: number) {
  const R = Math.hypot((VW + 2 * BORDA) / 2, (VH + 2 * BORDA) / 2) * 0.62;
  const v = THREE.MathUtils.degToRad(FOV) / 2, h = Math.atan(Math.tan(v) * aspecto);
  return R / Math.tan(Math.min(v, h));
}

/** Céu de fundo: degradê radial com vinheta (pintado uma vez por tema). */
export function ceu(noite: boolean) {
  const t = pintar(512, 512, g => {
    const gr = g.createRadialGradient(256, 150, 20, 256, 300, 420);
    if (noite) { gr.addColorStop(0, '#1c2723'); gr.addColorStop(0.55, '#0e1513'); gr.addColorStop(1, '#050807'); }
    else { gr.addColorStop(0, '#fbfaf6'); gr.addColorStop(0.6, '#eef0ea'); gr.addColorStop(1, '#dde2d8'); }
    g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
  });
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Ajustes de luz e névoa por tema (sem o ambiente de reflexos, que só a web liga). */
export function luzDoTema(noite: boolean) {
  return noite
    ? { neblina: new THREE.FogExp2('#070b0a', 0.00028), ceu: '#33465a', chao: '#0d110e', ceuInt: 0.36, sol: '#9fb6d8', solInt: 0.55, ambiente: 0.12, exposicao: 1.0 }
    : { neblina: null, ceu: '#eef4ff', chao: '#c2b08c', ceuInt: 0.95, sol: '#fff2dc', solInt: 2.8, ambiente: 0.36, exposicao: 0.98 };
}
