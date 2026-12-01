import type { ComponentProps } from 'react';
import { Croqui3D } from './Croqui3D';

/*
 * App nativo: a maquete continua desenhada (Croqui3D, SVG). Na web, Maquete3D.web.tsx usa three.js.
 * Levar o three.js ao celular pede um módulo nativo de WebGL (expo-gl) e um APK novo; a cena (maquete/cena.ts) não
 * depende de câmera nem de renderizador, só as texturas usam canvas (no celular, trocar por um canvas nativo).
 */
export function Maquete3D(props: ComponentProps<typeof Croqui3D>) {
  return <Croqui3D {...props} />;
}
