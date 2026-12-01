import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, type LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import { XIcon } from '../../ui/icons';
import { useCatalogoCroqui } from './Canvas';
import { Croqui3D } from './Croqui3D';
import type { Vista } from './iso';
import type { Motor } from './maquete/motor';
import { combustivelDoTanque, fuelOf, type Item, nBicos, T } from './model';
import { ligacoesDosBicos } from './subsolo';

/*
 * Maquete 3D do croqui na web, em three.js (o motor e a cena carregam sob demanda: o three.js não pesa no site nem
 * nas outras telas). Arrastar gira; botão direito ou dois dedos movem; Ctrl + rolar ou pinça aproximam. Tocar num
 * item mostra os detalhes; "Subsolo" deixa a terra translúcida e mostra os tanques e os tubos até cada bico.
 * Sem WebGL, volta para a maquete desenhada (Croqui3D).
 */

type Props = {
  items: Item[]; bandeira: string; mostrarNomes: boolean; vista: Vista; fundo: string; zoom?: number; pessoas?: boolean;
  onDragChange?: (arrastando: boolean) => void;
  onZoom?: (zoom: number) => void;
};

/** Fundo escuro? (tema escuro do croqui). */
const escuro = (hex: string) => {
  const v = parseInt(hex.replace('#', '').slice(0, 6), 16);
  if (Number.isNaN(v)) return false;
  return ((v >> 16) & 255) * 0.299 + ((v >> 8) & 255) * 0.587 + (v & 255) * 0.114 < 110;
};

function Botao({ titulo, onPress, ativo = false, noite = false }: { titulo: string; onPress: () => void; ativo?: boolean; noite?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={titulo} accessibilityState={{ selected: ativo }}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        st.botao, noite && st.vidro, ativo && (noite ? st.botaoAtivoNoite : st.botaoAtivo),
        (pressed || hovered) && !ativo && { backgroundColor: noite ? 'rgba(255,255,255,0.16)' : '#f1f2ee' },
      ]}>
      <Text style={[st.botaoTxt, noite && st.claro, ativo && !noite && { color: '#ffffff' }, ativo && noite && { color: '#0f1f3d' }]}>{titulo}</Text>
    </Pressable>
  );
}

export function Maquete3D(props: Props) {
  const { items, bandeira, mostrarNomes, vista, fundo, zoom = 1, onDragChange, onZoom } = props;
  const catalogo = useCatalogoCroqui();
  const palco = useRef<React.ComponentRef<typeof View>>(null);
  const motor = useRef<Motor | null>(null);
  const [estado, setEstado] = useState<'carregando' | 'pronto' | 'sem-webgl'>('carregando');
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
      try {
        const teste = document.createElement('canvas');
        if (!teste.getContext('webgl2') && !teste.getContext('webgl')) throw new Error('sem webgl');
        const { criarMotor } = await import('./maquete/motor');
        const host = palco.current as unknown as HTMLElement | null;
        if (!vivo || !host) return;
        motor.current = criarMotor(host, {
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

  const ligacoes = useMemo(() => ligacoesDosBicos(items), [items]);
  const item = sel ? items.find(i => i.id === sel) : undefined;
  const fechar = () => { setSel(null); motor.current?.selecionar(null); };

  if (estado === 'sem-webgl') return <Croqui3D {...props} />;

  const estreita = W < 560;
  const dica = estreita
    ? 'Arraste para girar · pinça: zoom · toque num item'
    : 'Arraste para girar · botão direito move · Ctrl + rolar: zoom · clique num item para ver os detalhes';
  const altura = W ? Math.round(Math.min(680, Math.max(360, W * (estreita ? 1.15 : 0.6)))) : 420;

  return (
    <View onLayout={(e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width))} style={[st.caixa, { height: altura }]}
      accessibilityLabel="Maquete 3D do posto">
      <View ref={palco} style={StyleSheet.absoluteFill} />
      {estado === 'carregando' ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <Text style={[st.carregando, noite && { color: '#b9c4bd' }]}>Montando a maquete…</Text>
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

/** Cartão do item tocado: bomba (bicos, combustíveis e tanques), tanque (bicos que puxam dele) ou outro elemento. */
function Cartao({ item, items, ligacoes, onFechar, estreita, noite }: {
  item: Item; items: Item[]; ligacoes: ReturnType<typeof ligacoesDosBicos>; onFechar: () => void; estreita: boolean; noite: boolean;
}) {
  const t = T[item.type];
  if (!t) return null;
  let titulo = item.label || t.n, linhas: { cor: string; texto: string }[] = [];
  if (t.k === 'b') {
    titulo = `Bomba ${item.label || ''}`.trim();
    linhas = Array.from({ length: nBicos(item) }, (_, i) => {
      const f = fuelOf(item, i), lig = ligacoes.find(l => l.bombaId === item.id && l.bico === i);
      const tq = lig ? items.find(x => x.id === lig.tanqueId) : undefined;
      return { cor: T[f]?.c ?? t.c, texto: `Bico ${item.bicosNum?.[i] ?? i + 1} · ${T[f]?.n ?? ''}${tq ? ` · ${tq.label}${lig?.inferida ? ' (pelo combustível)' : ''}` : ''}` };
    });
  } else if (t.k === 't') {
    const f = combustivelDoTanque(item);
    linhas = [{ cor: f ? T[f].c : t.c, texto: f ? T[f].n : 'Combustível não informado' }];
    ligacoes.filter(l => l.tanqueId === item.id).forEach(l => {
      const b = items.find(x => x.id === l.bombaId);
      if (b) linhas.push({ cor: l.cor, texto: `Abastece a bomba ${b.label} · bico ${b.bicosNum?.[l.bico] ?? l.bico + 1}` });
    });
  } else {
    linhas = [{ cor: t.c, texto: t.n }];
  }
  return (
    <View style={[st.cartao, noite && st.vidro, estreita ? { left: 8, right: 8, top: 52 } : { right: 12, top: 12, width: 300 }]} accessibilityLiveRegion="polite">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={[st.cartaoTitulo, noite && st.claro, { flex: 1 }]} numberOfLines={1}>{titulo}</Text>
        <Pressable onPress={onFechar} accessibilityRole="button" accessibilityLabel="Fechar detalhes" hitSlop={8} style={[st.fechar, noite && { backgroundColor: 'rgba(255,255,255,0.12)' }]}>
          <XIcon size={14} color={noite ? '#dfe6e1' : '#45536d'} weight="bold" />
        </Pressable>
      </View>
      {linhas.map((l, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: l.cor }} />
          <Text style={[st.cartaoTxt, noite && { color: '#d5ddd8' }]}>{l.texto}</Text>
        </View>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  caixa: { width: '100%', borderRadius: 14, overflow: 'hidden', backgroundColor: '#0b100e' },
  carregando: { fontSize: 14, fontWeight: '600', color: '#45536d' },
  dica: { position: 'absolute', left: 8, top: 8, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.92)', borderWidth: 1, borderColor: '#e2dfd6' },
  dicaTxt: { fontSize: 12, fontWeight: '600', color: '#1f2937' },
  botoes: { position: 'absolute', right: 10, bottom: 10, flexDirection: 'row', gap: 6 },
  botao: { minHeight: 36, paddingHorizontal: 14, borderRadius: 999, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.96)', borderWidth: 1, borderColor: '#e2dfd6' },
  botaoAtivo: { backgroundColor: '#0f1f3d', borderColor: '#0f1f3d' },
  botaoTxt: { fontSize: 13, fontWeight: '700', color: '#0f1f3d' },
  cartao: { position: 'absolute', gap: 8, padding: 14, borderRadius: 12, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2dfd6', shadowColor: '#0f1f3d', shadowOpacity: 0.14, shadowRadius: 18, shadowOffset: { width: 0, height: 8 } },
  cartaoTitulo: { fontSize: 16, fontWeight: '800', color: '#0f1f3d' },
  cartaoTxt: { flex: 1, fontSize: 13.5, color: '#1f2937' },
  /** Vidro escuro (tema noite), como a interface da referência. */
  vidro: { backgroundColor: 'rgba(12,18,16,0.72)', borderColor: 'rgba(255,255,255,0.14)' },
  claro: { color: '#eef2ec' },
  botaoAtivoNoite: { backgroundColor: '#5fd39a', borderColor: '#5fd39a' },
  fechar: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f1f2ee' },
});
