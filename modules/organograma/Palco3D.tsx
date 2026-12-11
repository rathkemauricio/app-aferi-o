import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, type GestureResponderEvent, type LayoutChangeEvent, PanResponder, StyleSheet, Text, View } from 'react-native';
import { GLView } from 'expo-gl';
import type { MotorOrg } from './cena';
import type { PalcoProps } from './palco';

/*
 * Organograma 3D no celular: a mesma cena da web (cena.ts), desenhada pelo expo-gl (como a maquete do Croqui).
 * Um dedo gira, a pinça aproxima, toque curto seleciona. Se o WebGL do aparelho falhar, a tela mostra a lista.
 */

type Dedo = { x: number; y: number };
const dedos = (e: GestureResponderEvent): Dedo[] => e.nativeEvent.touches.map(t => ({ x: t.pageX, y: t.pageY }));
const distancia = (d: Dedo[]) => Math.hypot(d[0].x - d[1].x, d[0].y - d[1].y);
// Parâmetros de pixelStorei que o expo-gl não implementa (avisam no console a cada textura).
const IGNORADOS = new Set([0x9240, 0x9241, 0x9243]);

export function Palco3D({ arvore, sel, area, onSelecionar, controle, onFalha }: PalcoProps) {
  const motor = useRef<MotorOrg | null>(null);
  const [estado, setEstado] = useState<'carregando' | 'pronto' | 'falhou'>('carregando');
  const [tam, setTam] = useState({ w: 0, h: 0 });
  const aoSel = useRef(onSelecionar); aoSel.current = onSelecionar;
  const vivo = useRef({ pausado: false, raf: 0, fim: false });

  const aoCriarContexto = async (gl: Parameters<NonNullable<React.ComponentProps<typeof GLView>['onContextCreate']>>[0]) => {
    try {
      const reduzir = await AccessibilityInfo.isReduceMotionEnabled().catch(() => false);
      const THREE = await import('three');
      const { criarMotorOrg } = await import('./cena');
      const ps = gl.pixelStorei.bind(gl);
      gl.pixelStorei = (p: number, v: number | boolean) => { if (!IGNORADOS.has(p)) ps(p, v as number); };
      const g = gl as unknown as WebGL2RenderingContext & { getContextAttributes?: () => unknown };
      if (typeof g.getContextAttributes !== 'function') {
        g.getContextAttributes = () => ({ alpha: true, antialias: false, depth: true, stencil: true, premultipliedAlpha: true, preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: false, powerPreference: 'default' });
      }
      const PW = gl.drawingBufferWidth, PH = gl.drawingBufferHeight;
      const tela = { width: PW, height: PH, clientWidth: PW, clientHeight: PH, style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, dispatchEvent: () => false, getContext: () => gl } as unknown as HTMLCanvasElement;
      const renderer = new THREE.WebGLRenderer({ canvas: tela, context: g, antialias: false });
      renderer.setPixelRatio(1);
      renderer.setSize(PW, PH, false);
      const m = criarMotorOrg(renderer, { reduzir });
      motor.current = m;
      const laco = () => {
        const v = vivo.current;
        if (v.fim) return;
        if (!v.pausado) { m.quadro(); gl.endFrameEXP(); }
        v.raf = requestAnimationFrame(laco);
      };
      vivo.current.raf = requestAnimationFrame(laco);
      setEstado('pronto');
    } catch (e) {
      console.warn('Organograma 3D: WebGL indisponível', e);
      setEstado('falhou');
      onFalha?.();
    }
  };
  useEffect(() => () => { vivo.current.fim = true; cancelAnimationFrame(vivo.current.raf); motor.current?.destruir(); motor.current = null; }, []);
  useEffect(() => {
    const s = AppState.addEventListener('change', a => { vivo.current.pausado = a !== 'active'; });
    return () => s.remove();
  }, []);

  useEffect(() => { if (estado === 'pronto') motor.current?.medida(tam.w, tam.h); }, [estado, tam]);
  useEffect(() => { if (estado === 'pronto') motor.current?.montar(arvore); }, [estado, arvore]);
  useEffect(() => { if (estado === 'pronto') motor.current?.selecionar(sel); }, [estado, sel, arvore]);
  useEffect(() => { if (estado === 'pronto') motor.current?.filtrar(area); }, [estado, area, arvore]);
  useEffect(() => {
    if (!controle) return;
    controle.current = { vistaInicial: () => motor.current?.vistaInicial(), deCima: () => motor.current?.deCima(), autoGiro: l => motor.current?.autoGiro(l) };
  }, [controle]);

  const gesto = useMemo(() => {
    let ultimo: Dedo[] = [], inicio = { x: 0, y: 0, t: 0 }, andou = 0, multi = false;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: e => { ultimo = dedos(e); inicio = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY, t: Date.now() }; andou = 0; multi = false; },
      onPanResponderMove: e => {
        const d = dedos(e), m = motor.current;
        if (!m || !d.length) return;
        if (d.length !== ultimo.length) { ultimo = d; return; }
        if (d.length >= 2) {
          multi = true;
          const r0 = distancia(ultimo), r1 = distancia(d);
          if (r1 > 10) m.aproximar(r0 / r1);
          andou += Math.abs(r1 - r0);
        } else {
          const dx = d[0].x - ultimo[0].x, dy = d[0].y - ultimo[0].y;
          m.girar(dx, dy); andou += Math.hypot(dx, dy);
        }
        ultimo = d;
      },
      onPanResponderTerminate: () => { motor.current?.soltar(); },
      onPanResponderRelease: () => {
        motor.current?.soltar();
        if (!multi && andou < 8 && Date.now() - inicio.t < 500 && motor.current) aoSel.current(motor.current.tocar(inicio.x, inicio.y));
      },
    });
  }, []);

  const medir = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width), h = Math.round(e.nativeEvent.layout.height);
    setTam(t => (t.w === w && t.h === h ? t : { w, h }));
  };

  return (
    <View onLayout={medir} style={s.caixa} accessibilityLabel="Organograma em 3D">
      {tam.w ? <GLView style={StyleSheet.absoluteFill} onContextCreate={aoCriarContexto} /> : null}
      <View style={StyleSheet.absoluteFill} {...gesto.panHandlers} />
      {estado !== 'pronto' ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, s.centro]}>
          <Text style={s.txt}>{estado === 'falhou' ? 'Este aparelho não mostra 3D. Use a vista em lista.' : 'Montando o organograma…'}</Text>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  caixa: { flex: 1, backgroundColor: '#0b1020', overflow: 'hidden' },
  centro: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  txt: { color: '#8d99b8', fontSize: 14, textAlign: 'center' },
});
