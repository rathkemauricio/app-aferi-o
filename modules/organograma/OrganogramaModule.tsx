import { useRouter } from 'expo-router';
import { type ComponentRef, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, FlatList, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../lib/auth';
import { isSupabaseConfigured } from '../../lib/supabase';
import { ehSomenteLeitura } from '../../lib/sync';
import {
  ArrowClockwiseIcon, ArrowDownIcon, CloudCheckIcon, CloudSlashIcon, CopySimpleIcon, CubeIcon, DownloadSimpleIcon, FloppyDiskIcon, ListBulletsIcon,
  MagnifyingGlassIcon, PauseIcon, PencilSimpleIcon, PlayIcon, PlusIcon, TrashIcon, TreeStructureIcon, XIcon,
} from '../../ui/icons';
import { Button, Card, ChoiceChips, confirmAction, EmptyState, Field, IconButton, MarcaModulo, notify, StatusPill } from '../../ui/kit';
import { space } from '../../ui/theme';
import { Carregando } from '../../ui/carregando';
import { BotaoVoltar } from '../../ui/voltar';
import { Etiqueta, Meta, useEstilos } from '../riscos/ui';
import {
  type Cargo, COR_TOPO, descendentes, excluirCargo, type Indicador, type No, nomeArea, normalizar, novoIdCargo, PALETA, salvarCargo, TIPOS,
  useOrganograma,
} from './model';
import { baixarOrganograma } from './exportar';
import { Palco3D } from './Palco3D';
import type { ControlePalco } from './palco';

type Vista = '3d' | 'lista';

export default function OrganogramaModule() {
  const router = useRouter();
  const { s, t, colors } = useEstilos();
  const { isAdmin, filialConta, empresa } = useAuth();
  const org = useOrganograma();
  const { arvore } = org;
  const podeEditar = isAdmin && !filialConta && !ehSomenteLeitura();
  const [vista, setVista] = useState<Vista>('3d');
  const [sel, setSel] = useState<string | null>(null);
  const [area, setArea] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const [girando, setGirando] = useState(true);
  const [editar, setEditar] = useState<Cargo | null>(null);
  const [baixando, setBaixando] = useState(false);
  const controle = useRef<ControlePalco | null>(null);
  const larga = useWindowDimensions().width >= LARGURA_LADO;

  const no = sel ? arvore.porId.get(sel) : undefined;
  const achados = useMemo(() => {
    const q = normalizar(busca.trim());
    return q ? arvore.nos.filter(n => normalizar(`${n.nome} ${n.tipo} ${n.ocupante}`).includes(q)).slice(0, 12) : [];
  }, [busca, arvore]);
  const voltar = () => { if (router.canGoBack()) router.back(); else router.replace('/'); };
  const proximaOrdem = () => arvore.nos.reduce((m, n) => Math.max(m, n.ordem), 0) + 1;
  const novoSubordinado = (pai: No) => setEditar({
    id: novoIdCargo(), pai_id: pai.id, nome: '', tipo: pai.nivel === 0 ? 'Diretoria' : pai.nivel === 1 ? 'Setor' : 'Cargo', proposito: '',
    atividades: [], indicadores: [], observacoes: '', ocupante: '', pessoas: '', cor: pai.nivel === 0 ? PALETA[pai.filhos.length % PALETA.length] : null, ordem: proximaOrdem(),
  });
  const criarTopo = () => setEditar({ id: novoIdCargo(), pai_id: null, nome: 'Diretoria Geral', tipo: 'Direção', proposito: '', atividades: [], indicadores: [], observacoes: '', ocupante: '', pessoas: '', cor: COR_TOPO, ordem: 0 });
  const duplicar = (n: No) => {
    const novo: Cargo = { id: novoIdCargo(), pai_id: n.pai_id, nome: n.nome, tipo: n.tipo, proposito: n.proposito, atividades: [...n.atividades], indicadores: n.indicadores.map(i => ({ ...i })), observacoes: n.observacoes, ocupante: '', pessoas: '', cor: n.nivel === 1 ? PALETA[(n.pai?.filhos.length ?? 0) % PALETA.length] : null, ordem: proximaOrdem() };
    salvarCargo(novo); setSel(novo.id);
  };
  const excluir = (n: No) => {
    const abaixo = descendentes(n).size - 1;
    confirmAction('Excluir do organograma', abaixo ? `${n.nome} e ${abaixo} cargo(s) abaixo dele saem do organograma.` : `${n.nome} sai do organograma.`, 'Excluir', () => { excluirCargo(n); setSel(n.pai?.id ?? null); });
  };

  /** Cópia do organograma de agora numa página HTML avulsa (abre no navegador, sem o app). */
  const baixar = async () => {
    if (baixando || !arvore.raiz) return;
    setBaixando(true);
    try { await baixarOrganograma(arvore, empresa?.nome ?? ''); }
    catch (err) { notify('Não foi possível baixar', err instanceof Error ? err.message : String(err), { tom: 'erro' }); }
    finally { setBaixando(false); }
  };

  const syncPill = !isSupabaseConfigured ? null
    : org.status === 'error' ? <StatusPill icon={CloudSlashIcon} label="Sem sincronizar" tone="warning" /> : <StatusPill icon={CloudCheckIcon} label="Sincronizado" tone="success" />;
  const areas = arvore.raiz?.filhos ?? [];

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={[e.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <BotaoVoltar label="Voltar aos módulos" onPress={voltar} />
        <MarcaModulo icon={TreeStructureIcon} />
        <View style={s.flex}>
          <Text style={[e.nome, { color: colors.text }]}>Organograma</Text>
          <Text style={t.caption}>{arvore.nos.length} cargos e setores · {areas.length} áreas</Text>
        </View>
        {arvore.raiz ? <Button title={baixando ? 'Gerando…' : 'Baixar HTML'} icon={DownloadSimpleIcon} variant="secondary" size="sm" disabled={baixando} onPress={() => void baixar()} /> : null}
        {syncPill}
      </View>
      <View style={[e.barra, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <View style={[s.row, { flexWrap: 'wrap' }]}>
          <Field style={{ flex: 1, minWidth: 200 }} icon={MagnifyingGlassIcon} value={busca} onChangeText={setBusca} placeholder="Buscar cargo, setor ou ocupante" />
          <ChoiceChips value={vista} options={['3d', 'lista']} onChange={v => setVista(v as Vista)} labelFor={o => (o === '3d' ? '3D' : 'Lista')} />
        </View>
        {areas.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {areas.map(a => {
              const on = area === a.id;
              return (
                <Pressable key={a.id} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setArea(on ? null : a.id)}
                  style={[e.chip, { borderColor: on ? a.corFinal : colors.border, backgroundColor: on ? a.corFinal + '22' : colors.surface }]}>
                  <View style={[e.ponto, { backgroundColor: a.corFinal }]} />
                  <Text style={[t.caption, { color: colors.text, fontWeight: on ? '800' : '600' }]} numberOfLines={1}>{a.nome}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
      </View>

      <View style={e.corpo}>
      <View style={s.flex}>
      {!org.loaded ? <Carregando texto="Carregando o organograma…" />
        : !arvore.raiz ? (
          <View style={s.content}>
            <EmptyState icon={TreeStructureIcon} title="Organograma vazio"
              text={podeEditar ? 'Comece pela Direção e vá incluindo as áreas e os cargos abaixo dela.' : 'O administrador da rede ainda não cadastrou o organograma.'}
              action={podeEditar ? { label: 'Criar a Direção', onPress: criarTopo, icon: PlusIcon } : undefined} />
          </View>
        )
          : busca.trim() ? (
            <FlatList data={achados} keyExtractor={n => n.id} contentContainerStyle={s.content}
              ListEmptyComponent={<EmptyState icon={MagnifyingGlassIcon} title="Nada encontrado" text="Tente outro nome." />}
              ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
              renderItem={({ item: n }) => <LinhaCargo n={n} onPress={() => { setSel(n.id); setBusca(''); }} />} />
          )
            : vista === 'lista' ? <Lista arvore={arvore.nos} area={area} onAbrir={setSel} />
              : (
                <View style={s.flex}>
                  <Palco3D arvore={arvore} sel={sel} area={area} onSelecionar={setSel} controle={controle} onFalha={() => setVista('lista')} />
                  <View style={e.botoes} pointerEvents="box-none">
                    <BotaoEscuro titulo="Vista inicial" icone={ArrowClockwiseIcon} onPress={() => { setSel(null); controle.current?.vistaInicial(); }} />
                    <BotaoEscuro titulo="De cima" icone={ArrowDownIcon} onPress={() => controle.current?.deCima()} />
                    <BotaoEscuro titulo={girando ? 'Parar' : 'Girar'} icone={girando ? PauseIcon : PlayIcon} onPress={() => { controle.current?.autoGiro(!girando); setGirando(g => !g); }} />
                  </View>
                </View>
              )}
      </View>

      {editar ? <Edicao cargo={editar} nos={arvore.nos} larga={larga} onFechar={() => setEditar(null)} onSalvo={id => { setEditar(null); setSel(id); }} />
        : no ? (
          <Ficha n={no} larga={larga} podeEditar={podeEditar} onFechar={() => setSel(null)} onAbrir={setSel} onEditar={() => setEditar(no)}
            onSubordinado={() => novoSubordinado(no)} onDuplicar={() => duplicar(no)} onExcluir={() => excluir(no)} />
        ) : null}
      </View>
    </SafeAreaView>
  );
}

function BotaoEscuro({ titulo, icone: Icone, onPress }: { titulo: string; icone: typeof CubeIcon; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [e.botao, pressed && { opacity: 0.7 }]}>
      <Icone size={15} color="#e8ecf7" />
      <Text style={e.botaoTxt}>{titulo}</Text>
    </Pressable>
  );
}

function LinhaCargo({ n, onPress, recuo = 0 }: { n: No; onPress: () => void; recuo?: number }) {
  const { t, colors } = useEstilos();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [pressed && { opacity: 0.7 }, { marginLeft: recuo }]}>
      <Card style={{ borderLeftWidth: 4, borderLeftColor: n.corFinal, paddingVertical: 10 }}>
        <Text style={t.bodyStrong} numberOfLines={2}>{n.nome}</Text>
        <Text style={t.caption} numberOfLines={1}>
          {[n.tipo, n.nivel > 1 ? nomeArea(n) : '', n.ocupante, n.pessoas ? `${n.pessoas} pessoa(s)` : '', n.filhos.length ? `${n.filhos.length} abaixo` : ''].filter(Boolean).join(' · ')}
        </Text>
        {!n.proposito ? <Text style={[t.caption, { color: colors.textMuted, fontStyle: 'italic' }]}>Sem propósito cadastrado</Text> : null}
      </Card>
    </Pressable>
  );
}

/** Lista em árvore (recuo por nível), na ordem do organograma. */
function Lista({ arvore, area, onAbrir }: { arvore: No[]; area: string | null; onAbrir: (id: string) => void }) {
  const { s } = useEstilos();
  const lista = arvore.filter(n => !area || n.area === area || n.nivel === 0);
  return (
    <FlatList data={lista} keyExtractor={n => n.id} contentContainerStyle={s.content}
      ItemSeparatorComponent={() => <View style={{ height: 6 }} />}
      renderItem={({ item: n }) => <LinhaCargo n={n} recuo={Math.min(n.nivel, 6) * 14} onPress={() => onAbrir(n.id)} />} />
  );
}

/** Largura a partir da qual a ficha fica ao lado do 3D (o palco encolhe); abaixo dela, sobrepõe pela direita. */
const LARGURA_LADO = 820;
const LARGURA_FICHA = 400;

/**
 * Painel na lateral direita (ficha e edição do cargo): o organograma continua à vista e dá para tocar em outro cargo.
 * Fecha no X, com Esc na web e com o "voltar" do Android. `topo` muda quando o conteúdo troca (volta a rolagem ao início).
 */
function PainelLateral({ larga, titulo, rotulo, cor, topo, rodape, onFechar, children }: {
  larga: boolean; titulo: string; rotulo: string; cor: string; topo: string; rodape?: ReactNode; onFechar: () => void; children: ReactNode;
}) {
  const { s, t, colors } = useEstilos();
  const { width } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const rolagem = useRef<ComponentRef<typeof ScrollView>>(null);
  const x = useRef(new Animated.Value(32)).current;
  const o = useRef(new Animated.Value(0)).current;
  const fechar = useRef(onFechar); fechar.current = onFechar;

  useEffect(() => {
    const nativo = Platform.OS !== 'web';
    Animated.parallel([
      Animated.timing(o, { toValue: 1, duration: 160, useNativeDriver: nativo }),
      Animated.spring(x, { toValue: 0, damping: 24, stiffness: 280, useNativeDriver: nativo }),
    ]).start();
  }, [o, x]);
  useEffect(() => {
    if (Platform.OS === 'android') {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => { fechar.current(); return true; });
      return () => sub.remove();
    }
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const tecla = (ev: KeyboardEvent) => { if (ev.key === 'Escape') fechar.current(); };
      window.addEventListener('keydown', tecla);
      return () => window.removeEventListener('keydown', tecla);
    }
    return undefined;
  }, []);
  useEffect(() => { rolagem.current?.scrollTo({ y: 0, animated: false }); }, [topo]);

  return (
    <Animated.View accessibilityLabel={rotulo}
      style={[e.ficha, larga ? { width: LARGURA_FICHA } : [e.fichaSobre, { width: Math.min(LARGURA_FICHA, width * 0.92) }],
        { backgroundColor: colors.folha, borderLeftColor: colors.border, opacity: o, transform: [{ translateX: x }] }]}>
      <View style={[e.fichaFaixa, { backgroundColor: cor }]} />
      <View style={e.fichaHead}>
        <Text style={[t.section, s.flex, { color: colors.text }]} numberOfLines={3}>{titulo}</Text>
        <IconButton icon={XIcon} label="Fechar" onPress={onFechar} />
      </View>
      <ScrollView ref={rolagem} style={s.flex} contentContainerStyle={e.fichaCorpo} keyboardShouldPersistTaps="handled">{children}</ScrollView>
      {rodape ? (
        <View style={[e.fichaRodape, { backgroundColor: colors.surface, borderTopColor: colors.border, paddingBottom: space.md + bottom }]}>{rodape}</View>
      ) : null}
    </Animated.View>
  );
}

/** Ficha do cargo (só leitura; o admin tem os botões de edição no rodapé). */
function Ficha({ n, larga, podeEditar, onFechar, onAbrir, onEditar, onSubordinado, onDuplicar, onExcluir }: {
  n: No; larga: boolean; podeEditar: boolean; onFechar: () => void; onAbrir: (id: string) => void; onEditar: () => void; onSubordinado: () => void; onDuplicar: () => void; onExcluir: () => void;
}) {
  const { s, t, colors } = useEstilos();
  const vinculo = (v: No) => (
    <Pressable key={v.id} accessibilityRole="button" onPress={() => onAbrir(v.id)} style={[e.vinculo, { borderColor: colors.border, borderLeftColor: v.corFinal, backgroundColor: colors.surface }]}>
      <Text style={[t.body, { fontSize: 13 }]} numberOfLines={1}>{v.nome}</Text>
    </Pressable>
  );
  return (
    <PainelLateral larga={larga} titulo={n.nome} rotulo={`Ficha de ${n.nome}`} cor={n.corFinal} topo={n.id} onFechar={onFechar} rodape={podeEditar ? (
      <View style={s.wrap}>
        <Button title="Editar" icon={PencilSimpleIcon} size="sm" onPress={onEditar} />
        <Button title="Subordinado" icon={PlusIcon} size="sm" variant="secondary" onPress={onSubordinado} />
        {n.pai ? <Button title="Duplicar" icon={CopySimpleIcon} size="sm" variant="secondary" onPress={onDuplicar} /> : null}
        {n.pai ? <Button title="Excluir" icon={TrashIcon} size="sm" variant="danger" onPress={onExcluir} /> : null}
      </View>
    ) : undefined}>
      <Etiqueta texto={`${nomeArea(n)} · ${n.tipo || 'Sem tipo'}`} cor={n.corFinal} />
      <Meta itens={[{ label: 'Ocupante', valor: n.ocupante || '—' }, { label: 'Pessoas', valor: n.pessoas || '—' }]} />
      <Text style={t.label}>Propósito da função</Text>
      <Text style={t.body}>{n.proposito || 'Nada cadastrado'}</Text>
      <Text style={t.label}>Atividades da função</Text>
      {n.atividades.length ? n.atividades.map((a, i) => <Text key={i} style={t.body}>•  {a}</Text>) : <Text style={t.caption}>Nada cadastrado</Text>}
      <Text style={t.label}>Indicadores</Text>
      {n.indicadores.length ? n.indicadores.map((x, i) => (
        <View key={i} style={[e.indicador, { borderLeftColor: n.corFinal, backgroundColor: colors.surfaceMuted }]}>
          <Text style={t.bodyStrong}>{x.titulo}</Text>
          {x.descricao ? <Text style={t.caption}>{x.descricao}</Text> : null}
        </View>
      )) : <Text style={t.caption}>Nada cadastrado</Text>}
      {n.observacoes ? <><Text style={t.label}>Observações</Text><Text style={t.body}>{n.observacoes}</Text></> : null}
      <Text style={t.label}>Reporta a</Text>
      <View style={s.wrap}>{n.pai ? vinculo(n.pai) : <Text style={t.caption}>Topo da estrutura</Text>}</View>
      <Text style={t.label}>Equipe direta</Text>
      <View style={s.wrap}>{n.filhos.length ? n.filhos.map(vinculo) : <Text style={t.caption}>Sem subordinados diretos</Text>}</View>
    </PainelLateral>
  );
}

const indicadoresTexto = (l: Indicador[]) => l.map(x => x.titulo + (x.descricao ? ` | ${x.descricao}` : '')).join('\n');
const textoIndicadores = (v: string): Indicador[] => v.split('\n').map(x => x.trim()).filter(Boolean).map(x => {
  const k = x.indexOf('|');
  return k < 0 ? { titulo: x, descricao: '' } : { titulo: x.slice(0, k).trim(), descricao: x.slice(k + 1).trim() };
});

function Edicao({ cargo, nos, larga, onFechar, onSalvo }: { cargo: Cargo; nos: No[]; larga: boolean; onFechar: () => void; onSalvo: (id: string) => void }) {
  const { s, t, colors } = useEstilos();
  const [c, setC] = useState(cargo);
  const [ativ, setAtiv] = useState(cargo.atividades.join('\n'));
  const [ind, setInd] = useState(indicadoresTexto(cargo.indicadores));
  const [verSup, setVerSup] = useState(false);
  const atual = nos.find(n => n.id === cargo.id);
  const pai = nos.find(n => n.id === c.pai_id);
  const nivel = c.pai_id ? (pai ? pai.nivel + 1 : 1) : 0;
  // Não pode reportar a si mesmo nem a alguém da própria equipe (viraria um ciclo).
  const proibidos = atual ? descendentes(atual) : new Set([cargo.id]);
  const mudar = (m: Partial<Cargo>) => setC(x => ({ ...x, ...m }));
  const salvar = () => {
    salvarCargo({ ...c, atividades: ativ.split('\n').map(x => x.trim()).filter(Boolean), indicadores: textoIndicadores(ind) });
    onSalvo(c.id);
  };
  return (
    <PainelLateral larga={larga} titulo={atual ? `Editar · ${atual.nome}` : 'Novo cargo ou setor'} rotulo="Edição do cargo" topo={cargo.id}
      cor={c.cor ?? (nivel > 1 ? pai?.corFinal : undefined) ?? atual?.corFinal ?? COR_TOPO} onFechar={onFechar}
      rodape={(
        <View style={s.wrap}>
          <Button title="Salvar" icon={FloppyDiskIcon} size="sm" onPress={salvar} />
          <Button title="Cancelar" size="sm" variant="secondary" onPress={onFechar} />
        </View>
      )}>
      <Field label="Nome do cargo ou setor" value={c.nome} onChangeText={v => mudar({ nome: v })} placeholder="Ex.: Gerente de Filial" />
      <Field label="Tipo" value={c.tipo} onChangeText={v => mudar({ tipo: v })} />
      <ChoiceChips value={c.tipo} options={TIPOS} onChange={v => mudar({ tipo: v })} />
      <View style={s.twoCol}>
        <Field style={s.flex} label="Ocupante / responsável" value={c.ocupante} onChangeText={v => mudar({ ocupante: v })} />
        <Field style={{ width: 120 }} label="Pessoas (qtd.)" value={c.pessoas} onChangeText={v => mudar({ pessoas: v })} keyboardType="number-pad" />
      </View>
      <Field label="Propósito da função" value={c.proposito} onChangeText={v => mudar({ proposito: v })} multiline />
      <Field label="Atividades da função (uma por linha)" value={ativ} onChangeText={setAtiv} multiline />
      <Field label="Indicadores (um por linha: Título | explicação)" value={ind} onChangeText={setInd} multiline />
      <Field label="Observações" value={c.observacoes} onChangeText={v => mudar({ observacoes: v })} multiline />
      {nivel <= 1 ? <>
        <Text style={t.label}>{nivel === 0 ? 'Cor da Direção' : 'Cor desta área (vale para toda a equipe abaixo)'}</Text>
        <View style={s.wrap}>
          {[...(nivel === 0 ? [COR_TOPO] : []), ...PALETA].map(cor => (
            <Pressable key={cor} accessibilityRole="button" accessibilityLabel={`Cor ${cor}`} accessibilityState={{ selected: c.cor === cor }} onPress={() => mudar({ cor })}
              style={[e.cor, { backgroundColor: cor, borderColor: c.cor === cor ? colors.text : 'transparent' }]} />
          ))}
        </View>
      </> : null}
      {c.pai_id ? <>
        <Text style={t.label}>Reporta a</Text>
        <Button title={pai ? pai.nome : 'Escolher superior'} icon={ListBulletsIcon} variant="secondary" style={s.alignStart} onPress={() => setVerSup(v => !v)} />
        {verSup ? (
          <View style={[s.listBox, { maxHeight: 280 }]}>
            <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled">
              {nos.filter(n => !proibidos.has(n.id)).map((n, i) => (
                <Pressable key={n.id} accessibilityRole="button" onPress={() => { mudar({ pai_id: n.id, cor: n.nivel === 0 ? c.cor ?? PALETA[0] : null }); setVerSup(false); }}
                  style={[s.opcao, i > 0 && s.divided, { paddingLeft: 12 + Math.min(n.nivel, 6) * 12 }, n.id === c.pai_id && { backgroundColor: colors.surfaceMuted }]}>
                  <View style={[e.ponto, { backgroundColor: n.corFinal }]} />
                  <Text style={[t.body, s.flex]} numberOfLines={1}>{n.nome}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}
      </> : null}
      <Text style={t.caption}>Para um cargo repetido (vários frentistas, jovens aprendizes), use Duplicar ou preencha "Pessoas".</Text>
    </PainelLateral>
  );
}

const e = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md, borderBottomWidth: 1 },
  nome: { fontSize: 15.5, fontWeight: '800' },
  barra: { paddingHorizontal: space.lg, paddingVertical: space.sm, gap: space.sm, borderBottomWidth: 1 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, maxWidth: 260 },
  ponto: { width: 10, height: 10, borderRadius: 5 },
  botoes: { position: 'absolute', left: 12, bottom: 12, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  botao: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: '#25304f', backgroundColor: 'rgba(18,26,48,0.9)' },
  botaoTxt: { color: '#e8ecf7', fontSize: 12.5, fontWeight: '600' },
  corpo: { flex: 1, flexDirection: 'row' },
  ficha: { borderLeftWidth: 1, overflow: 'hidden' },
  fichaSobre: { position: 'absolute', top: 0, right: 0, bottom: 0, zIndex: 5, shadowColor: '#1b2333', shadowOpacity: 0.22, shadowRadius: 24, shadowOffset: { width: -6, height: 0 }, elevation: 12 },
  fichaFaixa: { height: 4 },
  fichaHead: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, paddingLeft: space.lg, paddingRight: space.sm, paddingTop: space.md, paddingBottom: space.xs },
  fichaCorpo: { padding: space.lg, paddingTop: space.sm, gap: space.md },
  fichaRodape: { paddingHorizontal: space.lg, paddingTop: space.md, borderTopWidth: 1 },
  vinculo: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderLeftWidth: 4, maxWidth: 280 },
  indicador: { borderLeftWidth: 3, borderRadius: 8, padding: 10, gap: 2 },
  cor: { width: 32, height: 32, borderRadius: 16, borderWidth: 3 },
});
