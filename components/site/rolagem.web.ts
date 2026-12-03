import { type RefObject, useEffect, useLayoutEffect } from 'react';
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
 * - O GSAP é baixado sob demanda (dez/2026): antes ia no código inicial de todo mundo, inclusive de quem só usa o
 *   painel. Este arquivo só é carregado pelas páginas do site (e pelo login), e começa a baixar o GSAP assim que é
 *   avaliado, antes de a página desenhar. Se ele chegar tarde, a entrada da abertura é pulada (o texto já está
 *   visível e não "pula" de volta); as revelações pela rolagem continuam.
 */

type Gsap = typeof import('gsap')['gsap'];
type ScrollTriggerT = typeof import('gsap/ScrollTrigger')['ScrollTrigger'];
type Libs = { gsap: Gsap; ScrollTrigger: ScrollTriggerT };
let libs: Libs | null = null;
let carregando: Promise<Libs> | null = null;
function carregarGsap() {
  carregando ??= Promise.all([import('gsap'), import('gsap/ScrollTrigger')]).then(([g, s]) => {
    const { gsap } = g, { ScrollTrigger } = s;
    gsap.registerPlugin(ScrollTrigger);
    // No celular, a barra de endereço que some e volta muda a altura da tela: não recalcula tudo por isso.
    ScrollTrigger.config({ ignoreMobileResize: true });
    libs = { gsap, ScrollTrigger };
    return libs;
  });
  return carregando;
}
void carregarGsap().catch(() => { carregando = null; /* sem internet: o site fica sem animação, com tudo visível */ });

/** Depois disto (ms desde a montagem), a entrada da abertura não roda: o texto já foi visto parado. */
const ENTRADA_ATE = 180;

/**
 * Como o useGSAP do @gsap/react (contexto revertido ao desmontar ou quando `deps` mudam), mas esperando o GSAP
 * chegar. `atrasado` = chegou depois de ENTRADA_ATE.
 */
function useGsap(criar: (l: Libs, atrasado: boolean) => void, ref: RefObject<unknown>, deps: unknown[] = []) {
  useLayoutEffect(() => {
    let vivo = true;
    let ctx: { revert(): void } | null = null;
    const inicio = performance.now();
    const montar = (l: Libs) => {
      if (!vivo) return;
      const atrasado = performance.now() - inicio > ENTRADA_ATE;
      ctx = l.gsap.context(() => criar(l, atrasado), (ref.current as Element | null) ?? undefined);
    };
    if (libs) montar(libs); else void carregarGsap().then(montar, () => undefined);
    return () => { vivo = false; ctx?.revert(); };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}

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

const SEM_MOVIMENTO_REDUZIDO = '(prefers-reduced-motion: no-preference)';

/** Mantém os gatilhos no lugar quando a altura do conteúdo muda (imagens, fontes, seções que abrem). */
export function useRolagemEstavel() {
  useEffect(() => {
    // A primeira faixa dentro de uma área que rola (a do menu fica fora do ScrollView).
    let rolagem: HTMLElement | null = null;
    for (const faixa of Array.from(document.querySelectorAll('[data-secao]'))) { rolagem = rolagemDe(faixa); if (rolagem) break; }
    if (!rolagem) return;
    let espera: ReturnType<typeof setTimeout> | undefined;
    const recalcular = () => { clearTimeout(espera); espera = setTimeout(() => libs?.ScrollTrigger.refresh(), 120); };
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
  useGsap(({ gsap, ScrollTrigger }, atrasado) => {
    const raiz = ref.current as HTMLElement | null;
    if (!raiz) return;
    const daFaixa = (sel: string) => Array.from(raiz.querySelectorAll<HTMLElement>(sel)).filter(el => el.closest('[data-secao]') === raiz);
    const mm = gsap.matchMedia();
    mm.add(SEM_MOVIMENTO_REDUZIDO, () => {
      const texto = daFaixa('[data-entra="texto"]'), cena = daFaixa('[data-entra="cena"]'), fatos = daFaixa('[data-entra="fato"]');
      if (!atrasado && (texto.length || cena.length)) {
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

      // Já na tela ao abrir: entrada a partir do visível, sem esconder nada (e nada, se o GSAP chegou tarde).
      if (raiz.getBoundingClientRect().top < scroller.getBoundingClientRect().bottom) {
        if (!atrasado) gsap.from(revela, { y: (i: number, el: HTMLElement) => dist(i, el) * 0.8, opacity: 0.35, duration: 0.9, ease: 'expo.out', stagger: 0.08 });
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
  }, ref);
}

/**
 * História contada pela rolagem: o progresso p (0 → 1) segue a rolagem da seção, com um rótulo por ato.
 * O palco fica preso com position: sticky (o navegador fixa no mesmo quadro da rolagem, sem tremer); aqui o
 * ScrollTrigger só mede a seção e o scrub suaviza o progresso.
 */
export function useProgressoPorRolagem(ref: RefObject<unknown>, p: SharedValue<number>, atos: string[], desktop: boolean) {
  useGsap(({ gsap }) => {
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
  }, ref, [desktop, atos.length]);
}
