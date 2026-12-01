import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, type GestureResponderEvent, type LayoutChangeEvent, PanResponder, StyleSheet, Text, View } from 'react-native';
import { GLView } from 'expo-gl';
import { useCatalogoCroqui } from './Canvas';
import { Croqui3D } from './Croqui3D';
import type { MotorNativo } from './maquete/motorNativo';
import { Botao, Cartao, st } from './maquete/painel';
import { type Item, T } from './model';
import { ligacoesDosBicos } from './subsolo';

/*
 * Maquete 3D no celular: a mesma cena three.js da web, desenhada pelo expo-gl (maquete/motorNativo.ts). Um dedo gira,
 * dois dedos movem e a pinça aproxima; tocar num item abre o cartão. Se o WebGL do aparelho falhar, volta para a
 * maquete desenhada (Croqui3D).
 */

type Props = React.ComponentProps<typeof Croqui3D>;
type Dedo = { x: number; y: number };

const dedos = (e: GestureResponderEvent): Dedo[] => e.nativeEvent.touches.map(t => ({ x: t.pageX, y: t.pageY }));
const centro = (d: Dedo[]) => ({ x: (d[0].x + d[1].x) / 2, y: (d[0].y + d[1].y) / 2 });
const distancia = (d: Dedo[]) => Math.hypot(d[0].x - d[1].x, d[0].y - d[1].y);

export function Maquete3D(props: Props) {
  const { items, bandeira, vista, zoom = 1, onDragChange, onZoom } = props;
  const catalogo = useCatalogoCroqui();
  const motor = useRef<MotorNativo | null>(null);
  const [estado, setEstado] = useState<'carregando' | 'pronto' | 'falhou'>('carregando');
  const [raioX, setRaioX] = useState(false);
  const [noite, setNoite] = useState(true);
  const [sel, setSel] = useState<string | null>(null);
  const [tam, setTam] = useState({ w: 0, h: 0 });
  const cbs = useRef({ onDragChange, onZoom, items });
  cbs.current = { onDragChange, onZoom, items };

  const aoCriarContexto = async (gl: Parameters<NonNullable<React.ComponentProps<typeof GLView>['onContextCreate']>>[0]) => {
    try {
      const reduzir = await AccessibilityInfo.isReduceMotionEnabled().catch(() => false);
      const { criarMotorNativo } = await import('./maquete/motorNativo');
      motor.current = criarMotorNativo(gl, {
        aoSelecionar: id => {
          setSel(id);
          if (id && cbs.current.items.find(i => i.id === id && T[i.type]?.k === 't')) setRaioX(true);
        },
        aoZoom: z => cbs.current.onZoom?.(z),
      }, reduzir);
      setEstado('pronto');
    } catch (e) {
      console.warn('Maquete 3D: WebGL indisponível', e);
      setEstado('falhou');
    }
  };
  useEffect(() => () => { motor.current?.destruir(); motor.current = null; }, []);
  useEffect(() => {
    const s = AppState.addEventListener('change', a => motor.current?.pausar(a !== 'active'));
    return () => s.remove();
  }, []);

  useEffect(() => { if (estado === 'pronto') void motor.current?.montar(items, bandeira); }, [estado, items, bandeira, catalogo]);
  useEffect(() => { motor.current?.medida(tam.w, tam.h); }, [estado, tam]);
  useEffect(() => { motor.current?.raioX(raioX); }, [estado, raioX]);
  useEffect(() => { motor.current?.tema(noite); }, [estado, noite]);
  useEffect(() => { motor.current?.vista(vista); }, [estado, vista]);
  useEffect(() => { motor.current?.zoom(zoom); }, [estado, zoom]);
  useEffect(() => { if (sel && !items.some(i => i.id === sel)) { setSel(null); motor.current?.selecionar(null); } }, [items, sel]);

  // Gestos: 1 dedo gira; 2 dedos movem e a pinça aproxima; toque curto seleciona.
  const gesto = useMemo(() => {
    let ultimo: Dedo[] = [], inicio = { x: 0, y: 0, t: 0 }, andou = 0, multi = false;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: e => {
        ultimo = dedos(e);
        inicio = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY, t: Date.now() };
        andou = 0; multi = false;
        cbs.current.onDragChange?.(true);
      },
      onPanResponderMove: e => {
        const d = dedos(e), m = motor.current;
        if (!m || !d.length) return;
        if (d.length !== ultimo.length) { ultimo = d; return; } // mudou o número de dedos: só troca a referência
        if (d.length >= 2) {
          multi = true;
          const c0 = centro(ultimo), c1 = centro(d), r0 = distancia(ultimo), r1 = distancia(d);
          m.mover(c1.x - c0.x, c1.y - c0.y);
          if (r0 > 10) m.aproximar(r1 / r0);
          andou += Math.hypot(c1.x - c0.x, c1.y - c0.y) + Math.abs(r1 - r0);
        } else {
          const dx = d[0].x - ultimo[0].x, dy = d[0].y - ultimo[0].y;
          m.girar(dx, dy);
          andou += Math.hypot(dx, dy);
        }
        ultimo = d;
      },
      onPanResponderRelease: () => {
        cbs.current.onDragChange?.(false);
        if (!multi && andou < 8 && Date.now() - inicio.t < 500) motor.current?.tocar(inicio.x, inicio.y);
      },
      onPanResponderTerminate: () => cbs.current.onDragChange?.(false),
    });
  }, []);

  const ligacoes = useMemo(() => ligacoesDosBicos(items), [items]);
  const item = sel ? items.find(i => i.id === sel) : undefined;
  const fechar = () => { setSel(null); motor.current?.selecionar(null); };

  if (estado === 'falhou') return <Croqui3D {...props} />;

  const W = tam.w, estreita = W < 560;
  const altura = W ? Math.round(Math.min(680, Math.max(360, W * (estreita ? 1.15 : 0.6)))) : 420;

  return (
    <View onLayout={(e: LayoutChangeEvent) => setW(e)} style={[st.caixa, { height: altura, backgroundColor: noite ? '#0b100e' : '#eef0ea' }]}
      accessibilityLabel="Maquete 3D do posto">
      {W ? <GLView style={StyleSheet.absoluteFill} onContextCreate={aoCriarContexto} /> : null}
      <View style={StyleSheet.absoluteFill} {...gesto.panHandlers} />
      {estado === 'carregando' ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <Text style={[st.carregando, noite && { color: '#b9c4bd' }]}>Montando a maquete…</Text>
        </View>
      ) : null}
      <View pointerEvents="none" style={[st.dica, noite && st.vidro, { maxWidth: W - 16 }]}>
        <Text style={[st.dicaTxt, noite && st.claro]} numberOfLines={2}>
          {raioX ? 'Subsolo: tanques e tubos até cada bico · o tubo em uso acende' : 'Arraste para girar · dois dedos movem · pinça: zoom · toque num item'}
        </Text>
      </View>
      {item ? <Cartao item={item} items={items} ligacoes={ligacoes} onFechar={fechar} estreita={estreita} noite={noite} /> : null}
      <View style={st.botoes}>
        <Botao titulo={noite ? 'Dia' : 'Noite'} onPress={() => setNoite(n => !n)} noite={noite} />
        <Botao titulo="Vista padrão" onPress={() => motor.current?.vistaPadrao()} noite={noite} />
        <Botao titulo="Subsolo" ativo={raioX} onPress={() => setRaioX(r => !r)} noite={noite} />
      </View>
    </View>
  );

  function setW(e: LayoutChangeEvent) {
    const { width, height } = e.nativeEvent.layout;
    const w = Math.round(width), h = Math.round(height);
    if (w !== tam.w || h !== tam.h) setTam({ w, h });
  }
}
