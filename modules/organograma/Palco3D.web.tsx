import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import type { MotorOrg } from './cena';
import type { PalcoProps } from './palco';

/*
 * Organograma 3D no navegador: o three.js e a cena carregam só quando o módulo abre (não pesam no site nem nas outras
 * telas). Arrastar gira; rolar ou pinça aproxima; clicar num disco ou num nome seleciona.
 */
export function Palco3D({ arvore, sel, area, onSelecionar, controle, onFalha }: PalcoProps) {
  const falha = useRef(onFalha); falha.current = onFalha;
  const palco = useRef<React.ComponentRef<typeof View>>(null);
  const motor = useRef<MotorOrg | null>(null);
  const [estado, setEstado] = useState<'carregando' | 'pronto' | 'sem-webgl'>('carregando');
  const aoSel = useRef(onSelecionar); aoSel.current = onSelecionar;

  useEffect(() => {
    let vivo = true, raf = 0;
    let soltar = () => undefined as void;
    void (async () => {
      const reduzir = await AccessibilityInfo.isReduceMotionEnabled().catch(() => false);
      const host = palco.current as unknown as HTMLElement | null;
      let THREE: typeof import('three'), cena: typeof import('./cena');
      try { [THREE, cena] = await Promise.all([import('three'), import('./cena')]); } catch { if (vivo) setEstado('sem-webgl'); return; } // sem internet
      if (!vivo || !host) return;
      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try { renderer = new THREE.WebGLRenderer({ antialias: true }); } catch { setEstado('sem-webgl'); falha.current?.(); return; }
      // Resolução: até 2× em telas nítidas; baixa sozinha se o computador não der conta (quadros lentos seguidos).
      let densidade = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(densidade);
      const cv = renderer.domElement;
      Object.assign(cv.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', touchAction: 'none', cursor: 'grab', outline: 'none' });
      host.appendChild(cv);
      const m = cena.criarMotorOrg(renderer, { reduzir });
      motor.current = m;
      const medir = () => { const r = host.getBoundingClientRect(); renderer.setSize(r.width, r.height, false); m.medida(r.width, r.height); };
      const ro = new ResizeObserver(medir); ro.observe(host); medir();

      // Gestos: um dedo/mouse gira, dois dedos aproximam, toque curto seleciona.
      const ptrs = new Map<number, { x: number; y: number }>();
      let andou = 0, pinca = 0;
      const pos = (e: PointerEvent) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
      const down = (e: PointerEvent) => { cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); andou = 0; if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinca = Math.hypot(a.x - b.x, a.y - b.y); } };
      // Passar o mouse por cima: o teste do que está embaixo roda no máximo uma vez por quadro, nunca a cada evento.
      let sobre: { x: number; y: number } | null = null, cursor = 'grab';
      const move = (e: PointerEvent) => {
        const p = ptrs.get(e.pointerId);
        if (!p) { if (e.pointerType === 'mouse') sobre = pos(e); return; }
        const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; andou += Math.abs(dx) + Math.abs(dy);
        if (ptrs.size === 1 && andou > 4) m.girar(dx, dy);
        else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const n = Math.hypot(a.x - b.x, a.y - b.y); if (pinca) m.aproximar(pinca / n); pinca = n; }
      };
      const up = (e: PointerEvent) => {
        const tinha = ptrs.delete(e.pointerId);
        if (ptrs.size < 2) pinca = 0;
        if (ptrs.size === 0) m.soltar();
        if (tinha && andou < 6 && ptrs.size === 0) { const q = pos(e); aoSel.current(m.tocar(q.x, q.y)); }
      };
      const cancel = (e: PointerEvent) => { ptrs.delete(e.pointerId); if (ptrs.size === 0) m.soltar(); };
      const sair = () => { sobre = null; };
      const roda = (e: WheelEvent) => { e.preventDefault(); m.aproximar(Math.exp(e.deltaY * 0.0012)); };
      cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up);
      cv.addEventListener('pointercancel', cancel); cv.addEventListener('pointerleave', sair); cv.addEventListener('wheel', roda, { passive: false });
      let antes = 0, lentos = 0;
      const laco = (t: number) => {
        raf = requestAnimationFrame(laco);
        if (sobre && ptrs.size === 0) {
          const c = m.tocar(sobre.x, sobre.y) ? 'pointer' : 'grab'; sobre = null;
          if (c !== cursor) { cursor = c; cv.style.cursor = c; }
        }
        m.quadro();
        // Mais de 40 quadros seguidos acima de 24 ms: um degrau a menos de resolução (até 1×).
        if (antes && !document.hidden) {
          lentos = t - antes > 24 ? lentos + 1 : Math.max(0, lentos - 2);
          if (lentos > 40 && densidade > 1) { densidade = Math.max(1, densidade - 0.5); renderer.setPixelRatio(densidade); medir(); lentos = 0; }
        }
        antes = t;
      };
      raf = requestAnimationFrame(laco);
      soltar = () => { ro.disconnect(); cv.removeEventListener('wheel', roda); cv.remove(); };
      setEstado('pronto');
    })();
    return () => { vivo = false; cancelAnimationFrame(raf); soltar(); motor.current?.destruir(); motor.current = null; };
  }, []);

  useEffect(() => { if (estado === 'pronto') motor.current?.montar(arvore); }, [estado, arvore]);
  useEffect(() => { if (estado === 'pronto') motor.current?.selecionar(sel); }, [estado, sel, arvore]);
  useEffect(() => { if (estado === 'pronto') motor.current?.filtrar(area); }, [estado, area, arvore]);
  useEffect(() => {
    if (!controle) return;
    controle.current = { vistaInicial: () => motor.current?.vistaInicial(), deCima: () => motor.current?.deCima(), autoGiro: l => motor.current?.autoGiro(l) };
  }, [controle]);

  return (
    <View style={e.caixa} accessibilityLabel="Organograma em 3D">
      <View ref={palco} style={StyleSheet.absoluteFill} />
      {estado !== 'pronto' ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, e.centro]}>
          <Text style={e.txt}>{estado === 'sem-webgl' ? 'Este navegador não mostra 3D. Use a vista em lista.' : 'Montando o organograma…'}</Text>
        </View>
      ) : null}
    </View>
  );
}

const e = StyleSheet.create({
  caixa: { flex: 1, backgroundColor: '#0b1020', overflow: 'hidden' },
  centro: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  txt: { color: '#8d99b8', fontSize: 14, textAlign: 'center' },
});
