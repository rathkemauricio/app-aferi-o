import type { RefObject } from 'react';
import type { SharedValue } from 'react-native-reanimated';

// App nativo: sem GSAP. As animações do site ficam com o Reanimated (Revela, entering, rolagem por scrollY).
// A versão da web, com GSAP e ScrollTrigger, está em rolagem.web.ts (mesmas assinaturas).

export const ID_ROLAGEM = 'site-rolagem';
export const GSAP_ATIVO = false;

export function useRolagemEstavel() {}
export function useCoreografiaFaixa(_ref: RefObject<unknown>) {}
export function useProgressoPorRolagem(_ref: RefObject<unknown>, _p: SharedValue<number>, _atos: string[], _desktop: boolean) {}
