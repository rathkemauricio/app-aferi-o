import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { type RefObject, useEffect } from 'react';
import type { SharedValue } from 'react-native-reanimated';

/*
 * Coreografia do site na web (GSAP + ScrollTrigger). No app nativo, rolagem.ts deixa tudo com o Reanimated.
 *
 * - Quem rola é o ScrollView da página (um div com overflow), não a janela: cada ScrollTrigger recebe esse div
 *   como scroller (rolagemDe sobe a partir do próprio elemento).
 * - Layout que muda depois (imagens, fonte, acordeões, a história que entra depois de medir a tela) desloca os
 *   gatilhos: um ResizeObserver no conteúdo chama ScrollTrigger.refresh() (agrupado).
 * - Sem rolagem suave (Lenis etc.): a rolagem é a nativa, então não há scrollerProxy para sincronizar.
 * - Só transform e opacity (autoAlpha) nas animações, para não travar no celular.
 */

gsap.registerPlugin(ScrollTrigger, useGSAP);

/** Id do contêiner que rola nas páginas do site (nativeID do ScrollView). */
export const ID_ROLAGEM = 'site-rolagem';
export const GSAP_ATIVO = true;

/** O contêiner que rola acima de `el` (o div do ScrollView com overflow). Sem ele, nenhum gatilho é criado. */
export function rolagemDe(el: Element | null): HTMLElement | null {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
  }
  return null;
}

// No celular, a barra de endereço que some e volta muda a altura da tela: não recalcula tudo por isso.
ScrollTrigger.config({ ignoreMobileResize: true });

const SEM_MOVIMENTO_REDUZIDO = '(prefers-reduced-motion: no-preference)';

/** Mantém os gatilhos no lugar quando a altura do conteúdo muda (imagens, fontes, seções que abrem). */
export function useRolagemEstavel() {
  useEffect(() => {
    // A primeira faixa dentro de uma área que rola (a do menu fica fora do ScrollView).
    let rolagem: HTMLElement | null = null;
    for (const faixa of Array.from(document.querySelectorAll('[data-secao]'))) { rolagem = rolagemDe(faixa); if (rolagem) break; }
    if (!rolagem) return;
    let espera: ReturnType<typeof setTimeout> | undefined;
    const recalcular = () => { clearTimeout(espera); espera = setTimeout(() => ScrollTrigger.refresh(), 120); };
    const ro = new ResizeObserver(recalcular);
    if (rolagem.firstElementChild) ro.observe(rolagem.firstElementChild);
    rolagem.addEventListener('load', recalcular, true); // imagens que terminam de carregar (load não sobe: captura)
    void document.fonts?.ready.then(recalcular);
    return () => { clearTimeout(espera); ro.disconnect(); rolagem.removeEventListener('load', recalcular, true); };
  }, []);
}

/**
 * Coreografia de uma faixa do site. Elementos marcados:
 * - data-entra="texto" | "cena" | "fato": entrada da abertura, uma timeline ao carregar a página;
 * - data-revela (com data-dist): sobem e aparecem em sequência, na ordem da página, quando a faixa entra na tela.
 * Só pega os elementos da própria faixa (não os de uma faixa dentro dela).
 *
 * Texto visível por padrão: nada nasce invisível. O que está na tela ao abrir entra a partir de um estado já
 * visível (desliza e firma a opacidade); o que está abaixo da dobra só é escondido no instante em que a faixa
 * encosta na borda de baixo da tela (ainda fora da vista) e é revelado ao chegar a 82%. Quem não rola a página
 * (buscador, impressão, leitor) vê tudo.
 */
export function useCoreografiaFaixa(ref: RefObject<unknown>) {
  useGSAP(() => {
    const raiz = ref.current as HTMLElement | null;
    if (!raiz) return;
    const daFaixa = (sel: string) => Array.from(raiz.querySelectorAll<HTMLElement>(sel)).filter(el => el.closest('[data-secao]') === raiz);
    const mm = gsap.matchMedia();
    mm.add(SEM_MOVIMENTO_REDUZIDO, () => {
      const texto = daFaixa('[data-entra="texto"]'), cena = daFaixa('[data-entra="cena"]'), fatos = daFaixa('[data-entra="fato"]');
      if (texto.length || cena.length) {
        gsap.timeline({ defaults: { duration: 0.9, ease: 'expo.out' } })
          .addLabel('texto')
          .from(texto, { y: 20, opacity: 0.35, stagger: 0.08 }, 'texto')
          .addLabel('cena', 'texto+=0.15')
          .from(cena, { opacity: 0.4, scale: 0.97, duration: 1.1 }, 'cena')
          .from(fatos, { x: 12, opacity: 0.35, stagger: 0.07 }, 'cena+=0.45');
      }

      const revela = daFaixa('[data-revela]');
      const scroller = rolagemDe(raiz);
      if (!revela.length || !scroller) return;
      const dist = (_i: number, el: HTMLElement) => Number(el.dataset.dist ?? 24);

      // Já na tela ao abrir: entrada a partir do visível, sem esconder nada.
      if (raiz.getBoundingClientRect().top < scroller.getBoundingClientRect().bottom) {
        gsap.from(revela, { y: (i: number, el: HTMLElement) => dist(i, el) * 0.8, opacity: 0.35, duration: 0.9, ease: 'expo.out', stagger: 0.08 });
        return;
      }

      // Abaixo da dobra: esconde fora da vista, revela em sequência quando a faixa sobe.
      let escondido = false;
      const tl = gsap.timeline({ paused: true, defaults: { duration: 0.8, ease: 'expo.out' } })
        .fromTo(revela, { y: dist, autoAlpha: 0 }, { y: 0, autoAlpha: 1, stagger: 0.09, immediateRender: false });
      ScrollTrigger.create({
        trigger: raiz, scroller, start: 'top bottom', once: true,
        onEnter: () => { gsap.set(revela, { y: dist, autoAlpha: 0 }); escondido = true; },
      });
      ScrollTrigger.create({
        trigger: raiz, scroller, start: 'top 82%', once: true,
        onEnter: () => { if (escondido) tl.play(); },
      });
    });
  }, { scope: ref as RefObject<HTMLElement> });
}

/**
 * História contada pela rolagem: o progresso p (0 → 1) segue a rolagem da seção, com um rótulo por ato.
 * O palco fica preso com position: sticky (o navegador fixa no mesmo quadro da rolagem, sem tremer); aqui o
 * ScrollTrigger só mede a seção e o scrub suaviza o progresso.
 */
export function useProgressoPorRolagem(ref: RefObject<unknown>, p: SharedValue<number>, atos: string[], desktop: boolean) {
  useGSAP(() => {
    const raiz = ref.current as HTMLElement | null;
    const scroller = rolagemDe(raiz);
    if (!raiz || !scroller) return;
    const prog = { v: 0 };
    const tl = gsap.timeline({
      defaults: { ease: 'none', duration: 1 },
      onUpdate: () => { p.value = prog.v; },
      // Começa quando a seção está entrando (75% da tela): a cena já se move enquanto sobe, antes de prender.
      scrollTrigger: { trigger: raiz, scroller, start: 'top 75%', end: 'bottom bottom', scrub: desktop ? 0.6 : 0.3, invalidateOnRefresh: true },
    });
    atos.forEach((nome, i) => { tl.addLabel(nome).to(prog, { v: (i + 1) / atos.length }); });
  }, { scope: ref as RefObject<HTMLElement>, dependencies: [desktop, atos.length], revertOnUpdate: true });
}
