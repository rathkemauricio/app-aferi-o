import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, type LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import { useCatalogoCroqui } from './Canvas';
import type { Vista } from './iso';
import type { Motor } from './maquete/motor';
import { Botao, Cartao, escuro, st } from './maquete/painel';
import { type Item, T } from './model';
import type { Ligacao } from './subsolo';

/** Motor, maquete desenhada e ligações: um pedaço só, carregado sob demanda (ver maquete/pacote.ts). */
type Pacote = typeof import('./maquete/pacote');
const SEM_LIGACOES: Ligacao[] = [];

/*
 * Maquete 3D do croqui na web, em three.js (o motor e a cena carregam sob demanda: o three.js não pesa no site nem
 * nas outras telas). Arrastar gira; botão direito ou dois dedos movem; Ctrl + rolar ou pinça aproximam. Tocar num
 * item mostra os detalhes; "Subsolo" deixa a terra translúcida e mostra os tanques e os tubos até cada bico.
 * Sem WebGL, volta para a maquete desenhada (Croqui3D), que vem no mesmo pedaço do motor.
 */

type Props = {
  items: Item[]; bandeira: string; mostrarNomes: boolean; vista: Vista; fundo: string; zoom?: number; pessoas?: boolean;
  onDragChange?: (arrastando: boolean) => void;
  onZoom?: (zoom: number) => void;
};

export function Maquete3D(props: Props) {
  const { items, bandeira, mostrarNomes, vista, fundo, zoom = 1, onDragChange, onZoom } = props;
  const catalogo = useCatalogoCroqui();
  const palco = useRef<React.ComponentRef<typeof View>>(null);
  const motor = useRef<Motor | null>(null);
  const [estado, setEstado] = useState<'carregando' | 'pronto' | 'sem-webgl' | 'falhou'>('carregando');
  const [pacote, setPacote] = useState<Pacote | null>(null);
  const [raioX, setRaioX] = useState(false);
  const [noite, setNoite] = useState(true);
  const [sel, setSel] = useState<string | null>(null);
  const [W, setW] = useState(0);
  const cbs = useRef({ onDragChange, onZoom });
  cbs.current = { onDragChange, onZoom };

  // Motor: carrega o three.js só agora e liga ao palco.
  useEffect(() => {
    let vivo = true;
    void (async () => {
      const reduzir = await AccessibilityInfo.isReduceMotionEnabled().catch(() => false);
      let pac: Pacote;
      try { pac = await import('./maquete/pacote'); } catch { if (vivo) setEstado('falhou'); return; } // sem internet
      if (!vivo) return;
      setPacote(pac);
      try {
        const teste = document.createElement('canvas');
        if (!teste.getContext('webgl2') && !teste.getContext('webgl')) throw new Error('sem webgl');
        const host = palco.current as unknown as HTMLElement | null;
        if (!host) return;
        motor.current = pac.criarMotor(host, {
          aoSelecionar: id => { setSel(id); if (id && items.find(i => i.id === id && T[i.type]?.k === 't')) setRaioX(true); },
          aoArrastar: a => cbs.current.onDragChange?.(a),
          aoZoom: z => cbs.current.onZoom?.(z),
        }, reduzir);
        setEstado('pronto');
      } catch {
        if (vivo) setEstado('sem-webgl');
      }
    })();
    return () => { vivo = false; motor.current?.destruir(); motor.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (estado === 'pronto') void motor.current?.montar(items, bandeira); }, [estado, items, bandeira, catalogo]);
  // Tela estreita: sem os nomes flutuando (amontoam); tocar no item abre o cartão com os detalhes.
  const estreitaTela = W > 0 && W < 560;
  useEffect(() => { motor.current?.nomes(mostrarNomes && !estreitaTela); }, [estado, mostrarNomes, estreitaTela]);
  useEffect(() => { motor.current?.raioX(raioX); }, [estado, raioX]);
  useEffect(() => { motor.current?.tema(noite); }, [estado, noite]);
  useEffect(() => { motor.current?.vista(vista); }, [estado, vista]);
  useEffect(() => { motor.current?.zoom(zoom); }, [estado, zoom]);
  useEffect(() => { if (sel && !items.some(i => i.id === sel)) { setSel(null); motor.current?.selecionar(null); } }, [items, sel]);

  // Enquanto o three.js carrega, o palco já fica na cor do céu do tema.
  useEffect(() => {
    const el = palco.current as unknown as HTMLElement | null;
    if (el) el.style.background = noite ? '#0b100e' : (escuro(fundo) ? '#1f252e' : '#eef0ea');
  }, [fundo, noite]);

  const ligacoes = useMemo(() => (pacote ? pacote.ligacoesDosBicos(items) : SEM_LIGACOES), [pacote, items]);
  const item = sel ? items.find(i => i.id === sel) : undefined;
  const fechar = () => { setSel(null); motor.current?.selecionar(null); };

  if (estado === 'sem-webgl' && pacote) { const Desenhada = pacote.Croqui3D; return <Desenhada {...props} />; }

  const estreita = W < 560;
  const dica = estreita
    ? 'Arraste para girar · pinça: zoom · toque num item'
    : 'Arraste para girar · botão direito move · Ctrl + rolar: zoom · clique num item para ver os detalhes';
  const altura = W ? Math.round(Math.min(680, Math.max(360, W * (estreita ? 1.15 : 0.6)))) : 420;

  return (
    <View onLayout={(e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width))} style={[st.caixa, { height: altura }]}
      accessibilityLabel="Maquete 3D do posto">
      <View ref={palco} style={StyleSheet.absoluteFill} />
      {estado === 'carregando' || estado === 'falhou' ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <Text style={[st.carregando, noite && { color: '#b9c4bd' }]}>{estado === 'falhou' ? 'Não foi possível carregar a maquete. Confira a internet e abra de novo.' : 'Montando a maquete…'}</Text>
        </View>
      ) : null}
      <View pointerEvents="none" style={[st.dica, noite && st.vidro, { maxWidth: W - 16 }]}>
        <Text style={[st.dicaTxt, noite && st.claro]} numberOfLines={2}>{raioX ? 'Subsolo: tanques e tubos até cada bico · o tubo em uso acende' : dica}</Text>
      </View>
      {item ? <Cartao item={item} items={items} ligacoes={ligacoes} onFechar={fechar} estreita={estreita} noite={noite} /> : null}
      <View style={st.botoes}>
        <Botao titulo={noite ? 'Dia' : 'Noite'} onPress={() => setNoite(n => !n)} noite={noite} />
        <Botao titulo="Vista padrão" onPress={() => motor.current?.vistaPadrao()} noite={noite} />
        <Botao titulo="Subsolo" ativo={raioX} onPress={() => setRaioX(r => !r)} noite={noite} />
      </View>
    </View>
  );
}
