import { Pressable, StyleSheet, Text, View } from 'react-native';
import { XIcon } from '../../../ui/icons';
import { combustivelDoTanque, fuelOf, type Item, nBicos, T } from '../model';
import type { ligacoesDosBicos } from '../subsolo';

/* Interface por cima da maquete 3D (web e celular): botões, cartão do item tocado e estilos de vidro escuro. */

/** Fundo escuro? (tema escuro do croqui). */
export const escuro = (hex: string) => {
  const v = parseInt(hex.replace('#', '').slice(0, 6), 16);
  if (Number.isNaN(v)) return false;
  return ((v >> 16) & 255) * 0.299 + ((v >> 8) & 255) * 0.587 + (v & 255) * 0.114 < 110;
};

export function Botao({ titulo, onPress, ativo = false, noite = false }: { titulo: string; onPress: () => void; ativo?: boolean; noite?: boolean }) {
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

/** Cartão do item tocado: bomba (bicos, combustíveis e tanques), tanque (bicos que puxam dele) ou outro elemento. */
export function Cartao({ item, items, ligacoes, onFechar, estreita, noite }: {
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

export const st = StyleSheet.create({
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
