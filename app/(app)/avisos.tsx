import { type Href, useRouter } from 'expo-router';
import { useContext, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { apagarLidas, type Aviso, marcarLida, marcarTodasLidas, recarregarAvisos, useAvisos } from '../../lib/notificacoes';
import { MODULES } from '../../modules/registry';
import { BellIcon, ChecksIcon, UserCircleIcon } from '../../ui/icons';
import { Button, ChoiceChips, confirmAction, EmptyState, IconTile, SectionHeader, Skeleton } from '../../ui/kit';
import { createTypography, pageMaxWidth, radius, space, ThemeContext } from '../../ui/theme';
import { BotaoVoltar } from '../../ui/voltar';

const DIA = 24 * 60 * 60_000;
const inicioDoDia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

function quando(iso: string, agora: number) {
  const min = Math.max(0, Math.round((agora - new Date(iso).getTime()) / 60_000));
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  if (min < 12 * 60) return `há ${Math.floor(min / 60)} h`;
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** Central de avisos: o que aconteceu nos módulos e na conta. Tocar marca como lido e abre o lugar do aviso. */
export default function AvisosScreen() {
  const router = useRouter();
  const { colors } = useContext(ThemeContext);
  const t = useMemo(() => createTypography(colors), [colors]);
  const { lista, carregado, naoLidas } = useAvisos();
  const [filtro, setFiltro] = useState<'Todos' | 'Não lidos'>('Todos');
  const [atualizando, setAtualizando] = useState(false);
  const agora = Date.now();
  const voltar = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const grupos = useMemo(() => {
    const hoje = inicioDoDia(new Date());
    const vis = filtro === 'Não lidos' ? lista.filter(a => !a.lida_em) : lista;
    const g: { titulo: string; itens: Aviso[] }[] = [{ titulo: 'Hoje', itens: [] }, { titulo: 'Ontem', itens: [] }, { titulo: 'Anteriores', itens: [] }];
    vis.forEach(a => {
      const d = new Date(a.criada_em).getTime();
      g[d >= hoje ? 0 : d >= hoje - DIA ? 1 : 2].itens.push(a);
    });
    return g.filter(x => x.itens.length);
  }, [lista, filtro]);

  const abrir = (a: Aviso) => {
    void marcarLida(a.id);
    if (a.link) router.push(a.link as Href);
  };

  const linha = (a: Aviso) => {
    const mod = MODULES.find(m => m.id === a.modulo);
    const nova = !a.lida_em;
    return (
      <Pressable key={a.id} onPress={() => abrir(a)} accessibilityRole="button"
        accessibilityLabel={`${nova ? 'Não lido. ' : ''}${a.titulo}. ${a.corpo}`}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [{
          flexDirection: 'row', gap: space.md, alignItems: 'flex-start', padding: space.md, borderRadius: radius.card,
          backgroundColor: nova ? colors.surface : 'transparent', borderWidth: 1, borderColor: nova ? colors.border : 'transparent',
        }, (pressed || hovered) && { backgroundColor: colors.neutralSoft }]}>
        <IconTile icon={mod?.icon ?? UserCircleIcon} tint={mod?.tint ?? 'slate'} size={38} />
        <View style={{ flex: 1, gap: 3 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <Text style={[t.label, { flex: 1, color: nova ? colors.text : colors.textMuted }]} numberOfLines={2}>{a.titulo}</Text>
            <Text style={t.caption}>{quando(a.criada_em, agora)}</Text>
          </View>
          {a.corpo ? <Text style={[t.body, { color: colors.textMuted }]}>{a.corpo}</Text> : null}
          {mod ? <Text style={t.caption}>{mod.curto ?? mod.name}</Text> : null}
        </View>
        {nova ? <View accessibilityElementsHidden style={{ width: 9, height: 9, borderRadius: 5, marginTop: 6, backgroundColor: colors.accent }} /> : null}
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <BotaoVoltar label="Voltar" onPress={voltar} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 15.5, fontWeight: '800', color: colors.text }}>Avisos</Text>
          <Text style={t.caption}>{naoLidas ? `${naoLidas} não ${naoLidas === 1 ? 'lido' : 'lidos'}` : 'Tudo em dia'}</Text>
        </View>
        {naoLidas ? <Button title="Marcar todos como lidos" icon={ChecksIcon} variant="ghost" size="sm" onPress={() => void marcarTodasLidas()} /> : null}
      </View>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, width: '100%', maxWidth: pageMaxWidth(820), alignSelf: 'center', paddingBottom: 56 }}
        refreshControl={<RefreshControl refreshing={atualizando} onRefresh={() => { setAtualizando(true); void recarregarAvisos().finally(() => setAtualizando(false)); }} />}>
        {!carregado ? <><Skeleton height={76} /><Skeleton height={76} /><Skeleton height={76} /></> : <>
          {lista.length ? <ChoiceChips value={filtro} options={['Todos', 'Não lidos']} onChange={v => setFiltro(v as typeof filtro)} /> : null}
          {grupos.length ? grupos.map(g => (
            <View key={g.titulo} style={{ gap: space.xs }}>
              <SectionHeader title={g.titulo} />
              {g.itens.map(linha)}
            </View>
          )) : (
            <EmptyState icon={BellIcon} title={filtro === 'Não lidos' && lista.length ? 'Nenhum aviso novo' : 'Sem avisos por enquanto'}
              text="Aqui aparecem contagens pausadas ou concluídas, inventários encerrados, auditorias, aferições e conferências de estoque finalizadas, mudanças na sua agenda e na sua conta." />
          )}
          {lista.some(a => a.lida_em) ? (
            <Button title="Apagar avisos lidos" variant="ghost" size="sm" style={{ alignSelf: 'center', marginTop: space.md }}
              onPress={() => confirmAction('Apagar os avisos lidos?', 'Os avisos ainda não lidos continuam na lista.', 'Apagar', () => void apagarLidas())} />
          ) : null}
          <Text style={[t.caption, { textAlign: 'center', marginTop: space.sm }]}>Avisos lidos somem sozinhos depois de 60 dias.</Text>
        </>}
      </ScrollView>
    </SafeAreaView>
  );
}
