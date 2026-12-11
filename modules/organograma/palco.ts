import type { RefObject } from 'react';
import type { Arvore } from './model';

/** Comandos que a tela manda ao 3D (botões da barra). */
export type ControlePalco = { vistaInicial: () => void; deCima: () => void; autoGiro: (ligado: boolean) => void };
export type PalcoProps = {
  arvore: Arvore; sel: string | null; area: string | null;
  onSelecionar: (id: string | null) => void;
  controle?: RefObject<ControlePalco | null>;
  /** O aparelho/navegador não mostra 3D: a tela troca para a lista. */
  onFalha?: () => void;
};
