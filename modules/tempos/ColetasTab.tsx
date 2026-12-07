import { useRouter } from 'expo-router';
import { useUsuarioLogado } from '../../lib/auth';
import { useIdentidade } from '../../lib/identidade';
import { imprimirHtml } from '../../lib/util';
import { relatorioTemposHtml, tituloTempos } from './relatorio';
import { OpcoesImpressao } from './OpcoesImpressao';
import type { OpcoesRelatorio } from './relatorio';

import { ultimaAnaliseDaFilial } from './AnaliseIA';
import { type ReactNode, useMemo, useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';
import {
  ArrowLeftIcon, CalendarBlankIcon, ChartBarIcon, CheckIcon, FilePdfIcon, FlagCheckeredIcon, ListBulletsIcon, MagnifyingGlassIcon, PencilSimpleIcon, PlayIcon, PlusIcon,
  QueueIcon, ResetIcon, StopIcon, StorefrontIcon, TimerIcon, TrashIcon, XIcon,
} from '../../ui/icons';
import { Button, Card, ChoiceChips, confirmAction, EmptyState, Field, IconButton, ListRow, notify, SectionHeader, Sheet, StatusPill } from '../../ui/kit';
import {
  type Atendimento, type Atividade, type Coleta, COLETA_TODOS_SETORES, coletaDoCiclo, DEMANDAS, FAIXAS, dataBR, duracaoAtendimento, duracaoEtapa, etapaAberta, etapaPausada, fmtCrono, fmtDur, hoje,
  horaBR, pausaSeg, TIPOS_OPERACAO, type TipoOperacao, TURNOS,
} from './model';
import { radius, space } from '../../ui/theme';
import { CardEmColeta, CardFilial, corDaFilial, Grade, useFotos } from './FiliaisCards';
import { type AoVivo, EtiquetaAoVivo, LinhaAoVivo, useAoVivo, useSegundo } from './AoVivo';
import { Roleta } from '../afericoes/Roleta';
import { Deslizavel } from './Deslizavel';
import { ops } from './ops';
import { progressoFilial, setoresDasEtapas } from './calc';
import { type ColetasView, finalizarFilial, finalizada, reabrirFilial, sequenciaDe, setorDoCiclo, setoresDoTipo, statusDaFilial, tipoDe, type TmData } from './store';
import { ActivityPicker, useLook } from './ui';
import { Relogio } from '../../ui/relogio';
import { estiloDoModulo } from '../../ui/cardModulo';

type Nav = { push: (v: ColetasView) => void; pop: () => void };

/** Atividades oferecidas na coleta: as do setor (e as que valem para todos) ou, na coleta de todos os setores, todo o ciclo da unidade. */
const atividadesDaColeta = (d: TmData, c: Coleta) => (coletaDoCiclo(c) ? sequenciaDe(d, tipoDe(d, c.filial_id))
  : d.atividades.filter(a => a.ativo !== false && (a.setor === c.setor || a.setor === '')));
/** Agrupa as atividades por setor (as que valem para todos por último), mantendo a ordem recebida. */
const porSetor = (lista: Atividade[]) => {
  const m = new Map<string, Atividade[]>();
  lista.forEach(a => m.set(a.setor, [...(m.get(a.setor) ?? []), a]));
  return [...m.entries()].sort((x, y) => (x[0] === '' ? 1 : 0) - (y[0] === '' ? 1 : 0));
};
const nomeAtv = (d: TmData, id: string) => d.atividades.find(a => a.id === id)?.nome ?? 'Atividade removida';
const resumoEtapas = (d: TmData, a: Atendimento) => a.etapas.map(e => nomeAtv(d, e.atividade_id)).join(' › ') || 'Sem etapas';
const nomeVeiculo = (d: TmData, id?: string) => (id ? d.veiculos.find(v => v.id === id)?.nome ?? '' : '');
const nomeFilial = (d: TmData, id: string) => { const f = d.filiais.find(x => x.id === id); return f ? `${f.codigo} · ${f.nome}` : 'Filial removida'; };

/* =====================================================================
   Lista: Filial → Data → Coletas
   ===================================================================== */
export function ColetasHome({ data, nav, setFilialId }: { data: TmData; nav: Nav; filialId: string; setFilialId: (id: string) => void }) {
  const { s, t } = useLook();
  const router = useRouter();
  const [busca, setBusca] = useState('');
  const foto = useFotos(data.coletas.map(c => c.auditor));
  const vivos = useAoVivo(data);
  // 1º passo: a filial. Cards agrupados: em coleta (escuros, com a meta e os auditores), finalizadas e sem coletas (cor sólida).
  const g = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const itens = data.filiais.filter(f => !q || `${f.codigo} ${f.nome} ${f.cidade}`.toLowerCase().includes(q))
      .map(f => ({ f, fim: statusDaFilial(data, f.id)?.finalizado_em ?? null, pr: progressoFilial(data, f.id), cd: tipoDe(data, f.id) === 'cd' }));
    const porCodigo = (a: (typeof itens)[number], b: (typeof itens)[number]) => String(a.f.codigo).localeCompare(String(b.f.codigo), 'pt-BR', { numeric: true });
    // Cronômetro aberto na filial (neste aparelho ou em outro): o ícone do card gira.
    const aoVivo = new Set(vivos.filter(v => !v.pausada).map(v => v.filial));
    return {
      emColeta: itens.filter(i => !i.fim && i.pr.coletas).sort((a, b) => b.pr.ultimaData.localeCompare(a.pr.ultimaData) || porCodigo(a, b)),
      finalizadas: itens.filter(i => i.fim).sort((a, b) => String(b.fim).localeCompare(String(a.fim))),
      semColetas: itens.filter(i => !i.fim && !i.pr.coletas).sort(porCodigo),
      aoVivo, total: itens.length,
    };
  }, [data, busca, vivos]);
  const abrir = (id: string) => { setFilialId(id); nav.push({ name: 'filial', filialId: id }); };
  const local = (f: (typeof data.filiais)[number]) => [f.cidade, f.uf].filter(Boolean).join('/');

  if (!data.filiais.length) {
    return <>
      <PageHead title="Coletas" subtitle="Filial, coletas, finalização e análise" />
      <EmptyState icon={StorefrontIcon} title="Nenhuma filial cadastrada" text="As coletas pertencem a uma filial do cadastro único." action={{ label: 'Abrir cadastro de filiais', onPress: () => router.push('/filiais') }} />
    </>;
  }
  const secao = (titulo: string, n: number) => (
    <View style={[s.row, { marginTop: space.sm }]}><Text style={t.sectionBg}>{titulo}</Text><Text style={t.captionBg}>{n}</Text></View>
  );
  const base = g.emColeta.length ? 160 : 0;
  return <>
    <PageHead title="Coletas por filial" subtitle="Escolha a filial: faça as coletas, finalize e analise o dimensionamento" />
    <Field icon={MagnifyingGlassIcon} value={busca} onChangeText={setBusca} placeholder="Buscar filial por código, nome ou cidade" />

    {g.emColeta.length ? <>
      {secao('Em coleta', g.emColeta.length)}
      <Grade min={340}>
        {g.emColeta.map(({ f, pr, cd }, i) => (
          <CardEmColeta key={f.id} titulo={f.nome} etiqueta={[f.codigo, cd ? 'Centro de distribuição' : local(f)].filter(Boolean).join(' · ')}
            pct={pr.pct} trilho={`${pr.coletas} de ${pr.meta} coletas`} auditores={pr.auditores} aoVivo={g.aoVivo.has(f.id)}
            onPress={() => abrir(f.id)} foto={foto} atraso={Math.min(i, 6) * 70} />
        ))}
      </Grade>
    </> : null}

    {g.finalizadas.length ? <>
      {secao('Finalizadas', g.finalizadas.length)}
      <Grade min={250}>
        {g.finalizadas.map(({ f, pr, fim }, i) => (
          <CardFilial key={f.id} codigo={f.codigo} nome={f.nome} local={local(f)} cor={corDaFilial(f.id)} etiqueta={{ texto: 'Finalizada', ok: true }}
            numeros={[[pr.coletas, 'coletas'], [pr.registros, 'registros'], [[pr.ciclo.cronometradas, pr.ciclo.cadastradas], 'atividades']]}
            pct={1} rodape={`Finalizada em ${new Date(String(fim)).toLocaleDateString('pt-BR')}`} onPress={() => abrir(f.id)} atraso={base + Math.min(i, 8) * 50} />
        ))}
      </Grade>
    </> : null}

    {g.semColetas.length ? <>
      {secao('Sem coletas', g.semColetas.length)}
      <Grade min={250}>
        {g.semColetas.map(({ f, pr, cd }, i) => (
          <CardFilial key={f.id} codigo={f.codigo} nome={f.nome} local={local(f)} cor={corDaFilial(f.id)} etiqueta={cd ? { texto: 'CD' } : undefined}
            numeros={[[pr.ciclo.cadastradas, 'atividades'], [setoresDoTipo(data, cd ? 'cd' : 'posto').length, 'setores'], [pr.meta, 'coletas (meta)']]}
            pct={0} rodape="Nenhuma coleta ainda" onPress={() => abrir(f.id)} atraso={base + Math.min(i + g.finalizadas.length, 8) * 50} />
        ))}
      </Grade>
    </> : null}

    {!g.total ? <Text style={t.captionBg}>Nenhuma filial com &quot;{busca.trim()}&quot;.</Text> : null}
  </>;
}

/* =====================================================================
   Filial: coletas, progresso da meta, finalização e análise
   ===================================================================== */
export function FilialScreen({ data, nav, filialId }: { data: TmData; nav: Nav; filialId: string }) {
  const { s, t, colors } = useLook();
  const [form, setForm] = useState<ColetaForm | null>(null);
  const [pdf, setPdf] = useState(false);
  const usuario = useUsuarioLogado();
  const marca = useIdentidade();
  const filial = data.filiais.find(f => f.id === filialId) ?? null;
  const tipo = tipoDe(data, filialId);
  const setores = setoresDoTipo(data, tipo);
  const st = statusDaFilial(data, filialId);
  const fim = st?.finalizado_em ?? null;
  const pr = progressoFilial(data, filialId);
  const emAndamento = data.rascunhos.filter(a => data.coletas.some(c => c.id === a.coleta_id && c.filial_id === filialId)).length;
  // Ao vivo: cronômetros abertos nesta filial (deste aparelho e dos outros), com o relógio correndo.
  const vivos = useAoVivo(data).filter(v => v.filial === filialId);
  const agora = useSegundo(vivos.length > 0);
  const fotoDe = useFotos(vivos.filter(v => !v.meu).map(v => v.quem));
  const vivosDa = (id: string) => vivos.filter(v => v.coleta === id);
  // No celular a linha ao vivo ocupa a largura toda; no computador fica alinhada ao título da coleta.
  const recuo = useWindowDimensions().width < 600 ? 12 : 64;

  const comVivo = vivos.map(v => v.coleta).join('|');
  const porData = useMemo(() => {
    const m = new Map<string, Coleta[]>();
    // No mesmo dia, as coletas com cronômetro aberto vêm primeiro.
    const vivas = new Set(comVivo.split('|'));
    data.coletas.filter(c => c.filial_id === filialId).forEach(c => m.set(c.data, [...(m.get(c.data) ?? []), c]));
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([dia, cs]) => [dia, [...cs].sort((x, y) => (vivas.has(y.id) ? 1 : 0) - (vivas.has(x.id) ? 1 : 0))] as const);
  }, [data.coletas, filialId, comVivo]);

  if (!filial) return <Missing onBack={nav.pop} />;

  const finalizar = () => {
    if (emAndamento) { notify('Há atendimentos em andamento', `Encerre os ${emAndamento} atendimento(s) em andamento nesta filial antes de finalizar as coletas.`); return; }
    const resumo = { coletas: pr.coletas, meta: pr.meta, atendimentos: pr.atendimentos, atividades: pr.atividades, atividades_com_amostra: pr.comAmostra, faltas: pr.faltas };
    const fazer = () => { finalizarFilial(filialId, usuario, resumo); nav.push({ name: 'analise', filialId }); };
    if (pr.completo) confirmAction('Finalizar as coletas?', `${filial.nome}: ${pr.coletas} coletas, meta cumprida. Em seguida você faz a análise e o dimensionamento desta filial.`, 'Finalizar', fazer);
    else confirmAction('Finalizar sem cumprir a meta?', `Ainda falta:\n• ${pr.faltas.join('\n• ')}\n\nA análise fica menos confiável. Finalizar mesmo assim?`, 'Finalizar assim', fazer);
  };

  const sim = (ok: boolean) => (ok ? '✓' : '✗');
  // O meu cronômetro abre direto no registro; o de outra pessoa abre a coleta.
  const abrirVivo = (v: AoVivo) => (v.meu
    ? { rotuloAbrir: 'Continuar cronômetro', onAbrir: () => { nav.push({ name: 'coleta', coletaId: v.coleta }); nav.push({ name: 'atendimento', coletaId: v.coleta, atendimentoId: v.id }); } }
    : { rotuloAbrir: 'Abrir a coleta', onAbrir: () => nav.push({ name: 'coleta', coletaId: v.coleta }) });
  const gerarPdf = async (o: OpcoesRelatorio) => {
    try { await imprimirHtml(relatorioTemposHtml(data, { filialId, setor: '', demanda: '' }, marca, usuario, { ...(await ultimaAnaliseDaFilial(filialId)), opcoes: o }), tituloTempos(data, filialId)); }
    catch (e) { notify('PDF não gerado', e instanceof Error ? e.message : 'Tente de novo.'); }
  };
  return <>
    <Button title="Filiais" icon={ArrowLeftIcon} variant="ghost" size="sm" style={s.alignStart} onPress={nav.pop} />
    <PageHead title={`${filial.codigo} · ${filial.nome}`} subtitle={fim ? `Coletas finalizadas em ${new Date(fim).toLocaleString('pt-BR')}${st?.finalizado_por_nome ? ` por ${st.finalizado_por_nome}` : ''}` : 'Em coleta'}
      action={<View style={[s.row, { flexWrap: 'wrap', justifyContent: 'flex-end' }]}>
        {pr.coletas ? <IconButton icon={FilePdfIcon} label="Relatório em PDF" onPress={() => setPdf(true)} /> : null}
        {!fim ? <Button title="Nova coleta" icon={PlusIcon} size="sm" onPress={() => setForm(novaColetaForm(usuario))} /> : null}
      </View>} />

    {tipo === 'cd' ? (
      <Card>
        <View style={s.row}><Text style={[t.section, s.flex]}>Centro de distribuição</Text><StatusPill label="Critérios de CD" tone="accent" /></View>
        <Text style={t.caption}>Setores: {setores.join(', ')}. As atividades e os setores do CD ficam em Gestão → Cadastros. A classificação vem do cadastro da unidade (campo bandeira).</Text>
      </Card>
    ) : null}

    {/* Progresso pela meta padrão (Gestão → Cadastros → Parâmetros) */}
    <Card>
      <View style={s.row}>
        <Text style={[t.section, s.flex]}>Meta de coletas</Text>
        <StatusPill label={pr.completo ? 'Meta cumprida' : `${Math.round(pr.pct * 100)}%`} tone={pr.completo ? 'success' : 'accent'} />
      </View>
      <Text style={t.body}><Text style={{ fontWeight: '800' }}>{pr.coletas}</Text> de {pr.meta} coletas · {pr.atendimentos} atendimento(s)</Text>
      <Text style={t.caption}>Turnos: {pr.turnos.map(([x, n]) => `${x} ${sim(n > 0)}`).join('  ·  ')}</Text>
      <Text style={t.caption}>Demandas: {pr.demandas.map(([x, n]) => `${x} ${sim(n > 0)}`).join('  ·  ')}</Text>
      <Text style={t.caption}>Atividades com {pr.minimo}+ ciclos: {pr.comAmostra} de {pr.atividades}</Text>
      <Text style={t.caption}>Ciclo completo (todos os setores): {pr.ciclo.cronometradas} de {pr.ciclo.cadastradas} atividades cadastradas já cronometradas</Text>
      {!pr.completo && pr.faltas.length ? <Text style={[t.caption, { color: colors.warning }]}>Falta: {pr.faltas.join('; ')}.</Text> : null}
    </Card>

    {/* Passo final: finalizar e analisar */}
    {fim ? (
      <Card>
        <Text style={t.section}>Coletas finalizadas</Text>
        <Text style={t.caption}>Faça a análise e o dimensionamento desta filial. Para registrar mais coletas, reabra.</Text>
        <Button title="Análise e dimensionamento da filial" icon={ChartBarIcon} onPress={() => nav.push({ name: 'analise', filialId })} />
        <Button title="Reabrir coletas" icon={ResetIcon} variant="secondary" size="sm" style={s.alignStart}
          onPress={() => confirmAction('Reabrir as coletas?', 'A filial volta para "em coleta" e aceita novas coletas. A análise já feita continua guardada.', 'Reabrir', () => reabrirFilial(filialId))} />
      </Card>
    ) : pr.coletas ? (
      <Button title={pr.completo ? 'Finalizar coletas e analisar' : 'Finalizar coletas'} icon={FlagCheckeredIcon} variant={pr.completo ? 'primary' : 'secondary'} onPress={finalizar} />
    ) : null}

    {porData.length ? porData.map(([dia, cs]) => (
      <View key={dia} style={s.group}>
        <View style={s.row}>
          <View style={s.flex}><SectionHeader title={rotuloDia(dia)} /></View>
          {(() => { const n = vivos.filter(v => cs.some(c => c.id === v.coleta)).length; return n ? <EtiquetaAoVivo n={n} /> : null; })()}
        </View>
        <Card style={s.listCard}>
          {cs.map((c, i) => {
            const vv = vivosDa(c.id);
            const feitos = data.atendimentos.filter(a => a.coleta_id === c.id).length;
            return (
              <View key={c.id} style={i > 0 && s.divided}>
                <ListRow icon={QueueIcon} tint="indigo"
                  title={c.funcao ? `${c.setor} · ${c.funcao}` : c.setor}
                  subtitle={`${c.turno}, ${c.demanda.toLowerCase()} · ${feitos} registro(s)${c.auditor ? ` · ${c.auditor}` : ''}`}
                  right={vv.length ? <EtiquetaAoVivo n={vv.length} /> : undefined}
                  onPress={() => nav.push({ name: 'coleta', coletaId: c.id })} />
                {vv.length ? (
                  <View style={{ paddingLeft: recuo, paddingRight: 12, paddingBottom: 12, gap: 8 }}>
                    {vv.map(v => <LinhaAoVivo key={v.id} v={v} agora={agora} fotoDe={fotoDe} {...abrirVivo(v)} />)}
                  </View>
                ) : null}
              </View>
            );
          })}
        </Card>
      </View>
    )) : (
      <EmptyState icon={CalendarBlankIcon} title="Nenhuma coleta nesta filial" text="Abra uma coleta para registrar atendimentos e atividades com cronômetro."
        action={!fim ? { label: 'Nova coleta', icon: PlusIcon, onPress: () => setForm(novaColetaForm(usuario)) } : undefined} />
    )}

    {pdf ? <OpcoesImpressao onClose={() => setPdf(false)} onGerar={o => void gerarPdf(o)} /> : null}
    {form && (
      <ColetaSheet title="Nova coleta" form={form} setForm={setForm} onClose={() => setForm(null)} setores={setores} tipo={tipo}
        onSave={() => {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(form.data)) { notify('Data inválida', 'Use o formato AAAA-MM-DD.'); return; }
          const id = ops.criarColeta({ filial_id: filial.id, ...form });
          setForm(null);
          nav.push({ name: 'coleta', coletaId: id });
        }} />
    )}
  </>;
}

/* =====================================================================
   Coleta: atendimentos e atividades individuais
   ===================================================================== */
export function ColetaScreen({ data, nav, coletaId }: { data: TmData; nav: Nav; coletaId: string }) {
  const { s, t, colors } = useLook();
  const [form, setForm] = useState<ColetaForm | null>(null);
  const c = data.coletas.find(x => x.id === coletaId);
  const abertos = data.rascunhos.filter(a => a.coleta_id === coletaId);
  // Cronômetros: cada <Relogio> se redesenha sozinho (a tela não é refeita 10 vezes por segundo).
  const rodando = abertos.length > 0;
  // Outras pessoas cronometrando nesta mesma coleta (os deste aparelho já aparecem como cartões abaixo).
  const deles = useAoVivo(data).filter(v => v.coleta === coletaId && !v.meu);
  const agoraVivo = useSegundo(deles.length > 0);
  const fotoDe = useFotos(deles.map(v => v.quem));
  if (!c) return <Missing onBack={nav.pop} />;
  const tipoColeta = tipoDe(data, c.filial_id);
  const ciclo = TIPOS_OPERACAO[tipoColeta].ciclo;

  const feitos = data.atendimentos.filter(a => a.coleta_id === coletaId).sort((x, y) => (y.inicio ?? '').localeCompare(x.inicio ?? ''));
  const completos = [...feitos].reverse().filter(a => a.tipo === 'completo');
  const ultimoFuncionario = [...abertos, ...feitos].find(a => a.funcionario)?.funcionario ?? '';

  const iniciar = (tipo: Atendimento['tipo']) => {
    const id = ops.iniciar(coletaId, tipo, ultimoFuncionario);
    nav.push({ name: 'atendimento', coletaId, atendimentoId: id });
  };

  return <>
    <Button title="Filial" icon={ArrowLeftIcon} variant="ghost" size="sm" style={s.alignStart} onPress={nav.pop} />
    <PageHead title={nomeFilial(data, c.filial_id)} subtitle={`${dataBR(c.data)} · ${c.setor}`}
      action={<IconButton icon={PencilSimpleIcon} label="Editar coleta" onPress={() => setForm({ data: c.data, setor: c.setor, funcao: c.funcao, turno: c.turno, demanda: c.demanda, auditor: c.auditor })} />} />
    <View style={[s.row, { flexWrap: 'wrap' }]}>
      <StatusPill label={c.turno} />
      <StatusPill label={c.demanda} />
      {c.funcao ? <StatusPill label={c.funcao} /> : null}
      {c.auditor ? <StatusPill label={`Auditor: ${c.auditor}`} /> : null}
    </View>

    {abertos.map(a => {
      const etapa = etapaAberta(a);
      const pausado = !!etapa && etapaPausada(etapa);
      const nome = a.tipo === 'completo' ? ciclo.nome : 'Atividade individual';
      return (
        <Deslizavel key={a.id}
          direita={{ rotulo: 'Encerrar e gravar', cor: colors.success, icone: FlagCheckeredIcon, habilitada: a.etapas.length > 0 }}
          esquerda={{ rotulo: 'Descartar', cor: colors.danger, icone: TrashIcon }}
          onDireita={() => ops.finalizar(a.id)}
          onEsquerda={() => confirmAction(`Descartar ${nome.toLowerCase()}?`, 'As etapas cronometradas serão apagadas.', 'Descartar', () => ops.descartar(a.id))}
          onBloqueada={() => notify('Nada para gravar', 'Inicie ao menos uma etapa antes de encerrar, ou deslize para a esquerda para descartar.')}>
          <Card style={[s.running, pausado && { borderColor: colors.warning }]}>
            <View style={s.row}>
              <View style={[s.liveDot, pausado && { backgroundColor: colors.warning }]} />
              <Text style={[t.bodyStrong, s.flex]}>{`${nome} ${pausado ? (a.tipo === 'completo' ? 'pausado' : 'pausada') : 'em andamento'}`}</Text>
              <Relogio ativo={rodando} style={[s.clockSmall, pausado && { color: colors.warning }]} texto={agora => fmtCrono(duracaoAtendimento(a, agora))} />
            </View>
            <Text style={t.caption}>{[tipoColeta === 'cd' ? '' : nomeVeiculo(data, a.veiculo), resumoEtapas(data, a)].filter(Boolean).join(' · ')}</Text>
            <Button title="Continuar" icon={PlayIcon} onPress={() => nav.push({ name: 'atendimento', coletaId, atendimentoId: a.id })} />
          </Card>
        </Deslizavel>
      );
    })}
    {abertos.length ? <Text style={t.caption}>Deslize o cartão para a direita para encerrar e gravar, ou para a esquerda para descartar.</Text> : null}

    {deles.length ? (
      <View style={s.group}>
        <View style={s.row}><Text style={[t.sectionBg, s.flex]}>Agora nesta coleta</Text><EtiquetaAoVivo n={deles.length} /></View>
        {deles.map(v => <LinhaAoVivo key={v.id} v={v} agora={agoraVivo} fotoDe={fotoDe} />)}
      </View>
    ) : null}

    <View style={s.twoCol}>
      {finalizada(data, c.filial_id) ? <Text style={[t.caption, s.flex]}>As coletas desta filial foram finalizadas. Para registrar mais, reabra na tela da filial.</Text> : <>
      <Button title={`${ciclo.nome} completo`} icon={PlayIcon} style={s.flex} onPress={() => iniciar('completo')} />
      <Button title="Atividade individual" icon={TimerIcon} variant="secondary" style={s.flex} onPress={() => iniciar('isolada')} />
      </>}
    </View>

    <SectionHeader title={`Registros (${feitos.length})`} />
    {feitos.length ? (
      <Card style={s.listCard}>
        {feitos.map((a, i) => (
          <ListRow key={a.id} style={i > 0 && s.divided}
            icon={a.tipo === 'completo' ? ListBulletsIcon : TimerIcon} tint={a.tipo === 'completo' ? 'indigo' : 'slate'}
            title={a.tipo === 'completo' ? `${ciclo.nome} ${completos.indexOf(a) + 1}` : nomeAtv(data, a.etapas[0]?.atividade_id ?? '')}
            subtitle={`${a.inicio ? horaBR(a.inicio).slice(0, 5) : 'Importado'} · ${a.tipo === 'completo' ? resumoEtapas(data, a) : 'Atividade individual'}${tipoColeta !== 'cd' && nomeVeiculo(data, a.veiculo) ? ` · ${nomeVeiculo(data, a.veiculo)}` : ''}${a.funcionario ? ` · ${a.funcionario}` : ''}`}
            right={<Text style={s.clockSmall}>{fmtDur(a.duracao_s)}</Text>}
            onPress={() => nav.push({ name: 'atendimento', coletaId, atendimentoId: a.id })} />
        ))}
      </Card>
    ) : <EmptyState icon={TimerIcon} title="Nenhum registro finalizado" text={tipoColeta === 'cd' ? 'Ciclo completo cronometra as etapas de um pedido ou de uma carga; atividade individual cronometra uma tarefa avulsa.' : 'Atendimento completo cronometra as etapas de um cliente; atividade individual cronometra uma tarefa avulsa.'} />}

    <Button title="Excluir coleta" icon={TrashIcon} variant="danger" size="sm"
      onPress={() => confirmAction('Excluir coleta?', `Os ${feitos.length + abertos.length} registro(s) desta coleta também serão excluídos.`, 'Excluir', () => { ops.excluirColeta(c, data.atendimentos); nav.pop(); })} />

    {form && (
      <ColetaSheet title="Editar coleta" form={form} setForm={setForm} onClose={() => setForm(null)} setores={setoresDoTipo(data, tipoColeta)} tipo={tipoColeta}
        onSave={() => {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(form.data)) { notify('Data inválida', 'Use o formato AAAA-MM-DD.'); return; }
          ops.editarColeta({ ...c, ...form }); setForm(null);
        }} />
    )}
  </>;
}

/* =====================================================================
   Atendimento: cronômetro por etapa
   ===================================================================== */
export function AtendimentoScreen({ data, nav, coletaId, atendimentoId }: { data: TmData; nav: Nav; coletaId: string; atendimentoId: string }) {
  const { s, t, colors } = useLook();
  const c = data.coletas.find(x => x.id === coletaId);
  const rascunho = data.rascunhos.find(x => x.id === atendimentoId) ?? null;
  const a = rascunho ?? data.atendimentos.find(x => x.id === atendimentoId) ?? null;
  const aberta = a ? etapaAberta(a) : null;
  const pausada = aberta ? etapaPausada(aberta) : false;
  // Cronômetros: cada <Relogio> se redesenha sozinho (a tela não é refeita 10 vezes por segundo).
  const rodando = !!aberta && !pausada;
  const [verTodas, setVerTodas] = useState(false);
  // Quem está online / ao vivo: o envio da cronometragem fica no TemposModule (vale em qualquer tela do módulo).
  // Coleta de todos os setores: o setor de cada etapa sai da atividade cronometrada.
  const setores = c && a ? setoresDasEtapas(data, c, a) : [];
  const ciclo = !!c && coletaDoCiclo(c);
  if (!c || !a) return <Missing onBack={nav.pop} />;

  const emAndamento = !!rascunho;
  const lista = atividadesDaColeta(data, c);
  // Ciclo completo com ordem sugerida: no posto, o atendimento na pista; no CD, as etapas são escolhidas livremente.
  const cicloTipo = TIPOS_OPERACAO[tipoDe(data, c.filial_id)].ciclo;
  const setorPista = setorDoCiclo(data, tipoDe(data, c.filial_id));
  const sequencia = a.tipo === 'completo' && setorPista !== null && (setorPista === c.setor || ciclo)
    ? cicloTipo.etapas.map(nome => lista.find(x => x.nome === nome)).filter((x): x is Atividade => !!x)
    : [];
  const outras = lista.filter(x => !sequencia.includes(x));
  const atalhos = outras.filter(x => x.classe === 'Espera' || x.classe === 'Retrabalho');
  const restantes = outras.filter(x => !atalhos.includes(x));
  const feitas = a.etapas.map(e => e.atividade_id);
  const ultimaSeq = Math.max(-1, ...a.etapas.map(e => sequencia.findIndex(x => x.id === e.atividade_id)));
  const proxima = sequencia[ultimaSeq + 1]?.id;
  const completos = data.atendimentos.filter(x => x.coleta_id === coletaId && x.tipo === 'completo').sort((x, y) => (x.inicio ?? '').localeCompare(y.inicio ?? ''));
  const n = emAndamento ? completos.length + 1 : completos.findIndex(x => x.id === a.id) + 1;

  const pick = (x: Atividade) => ops.iniciarEtapa(a.id, x.id);
  const corTM = estiloDoModulo('tempos').cor;
  const descartar = () => confirmAction(emAndamento ? 'Descartar atendimento?' : 'Excluir registro?', 'As etapas cronometradas serão apagadas.', emAndamento ? 'Descartar' : 'Excluir',
    () => { if (emAndamento) ops.descartar(a.id); else ops.excluirFinalizado(a.id); nav.pop(); });
  const editar = (patch: Partial<Pick<Atendimento, 'funcionario' | 'obs' | 'volume' | 'volume_faixa' | 'deslocamentos' | 'veiculo'>>) => (emAndamento ? ops.editarRascunho(a.id, patch) : ops.editarFinalizado(a, patch));
  const numero = (v: string) => { const x = Number(v.replace(',', '.')); return v.trim() === '' || Number.isNaN(x) ? null : x; };

  return <>
    <Button title="Voltar à coleta" icon={ArrowLeftIcon} variant="ghost" size="sm" style={s.alignStart} onPress={nav.pop} />
    <PageHead title={a.tipo === 'completo' ? `${cicloTipo.nome} ${n}` : 'Atividade individual'} subtitle={a.inicio ? `Início ${horaBR(a.inicio)}` : 'Registro importado'}
      action={<StatusPill label={emAndamento ? (pausada ? 'Pausado' : 'Em andamento') : 'Finalizado'} tone={emAndamento ? (pausada ? 'warning' : 'accent') : 'success'} icon={emAndamento ? undefined : CheckIcon} />} />

    {/* Relógio no centro: etapa atual em destaque, total do atendimento embaixo e Pausar/Finalizar ao alcance do polegar. */}
    <Card style={[{ alignItems: 'stretch', overflow: 'hidden', gap: 6, paddingTop: 22 }, aberta ? s.running : null]}>
      <View style={{ position: 'absolute', top: 0, right: 0, backgroundColor: corTM, paddingHorizontal: 12, paddingVertical: 5, borderBottomLeftRadius: 12 }}>
        <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>TM</Text>
      </View>
      {aberta ? <>
        <View style={[s.row, { justifyContent: 'center' }]}>
          <View style={[s.liveDot, pausada && { backgroundColor: colors.warning }]} />
          <Text style={[t.section, { textAlign: 'center', flexShrink: 1 }]} numberOfLines={2}>{nomeAtv(data, aberta.atividade_id)}</Text>
        </View>
        <Text style={[t.caption, { textAlign: 'center' }]}>{pausada ? 'Pausada · ' : ''}Iniciada às {horaBR(aberta.inicio)}{aberta.pausas.length ? <Relogio ativo={rodando} texto={agora => ` · pausas ${fmtDur(pausaSeg(aberta, agora))}`} /> : null}</Text>
        {ciclo && setores[setores.length - 1] ? <View style={[s.row, { justifyContent: 'center' }]}><StatusPill label={`Setor: ${setores[setores.length - 1]}`} tone="accent" /></View> : null}
        <Relogio ativo={rodando} style={[s.clock, { fontSize: 64, lineHeight: 72, color: pausada ? colors.warning : colors.text }]} texto={agora => fmtCrono(duracaoEtapa(aberta, agora))} />
      </> : <Text style={[t.section, { textAlign: 'center' }]}>{emAndamento ? (a.etapas.length ? 'Nenhuma etapa rodando' : 'Escolha a primeira atividade') : 'Atendimento finalizado'}</Text>}
      <View style={[s.row, { justifyContent: 'center', gap: 6 }]}>
        <Text style={t.caption}>{aberta ? 'Total do atendimento' : 'Tempo total'}{a.tipo === 'completo' ? ' (sem pausas)' : ''}</Text>
        <Relogio ativo={rodando} style={aberta ? s.clockSmall : [s.clock, { fontSize: 40 }]} texto={agora => fmtCrono(duracaoAtendimento(a, agora))} />
      </View>
      {aberta ? (
        <View style={[s.twoCol, { marginTop: 6 }]}>
          <Button title={pausada ? 'Retomar' : 'Pausar'} icon={pausada ? PlayIcon : TimerIcon} variant="secondary" style={s.flex} onPress={() => (pausada ? ops.retomar(a.id) : ops.pausar(a.id))} />
          <Button title={a.tipo === 'isolada' ? 'Finalizar' : 'Finalizar etapa'} icon={StopIcon} style={[s.flex, { flexGrow: 1.4 }]} onPress={() => ops.finalizarEtapa(a.id)} />
        </View>
      ) : null}
    </Card>

    {emAndamento && (a.tipo === 'completo' || !a.etapas.length) && <>
      <SectionHeader title={aberta ? 'Trocar para outra atividade' : a.etapas.length ? 'Adicionar outra atividade' : 'Primeira atividade'} />
      {aberta ? <Text style={t.caption}>Tocar em uma atividade encerra a etapa atual e já inicia a próxima.</Text> : null}
      {sequencia.length ? <>
        <Text style={t.label}>Sequência do atendimento (as intermediárias são opcionais)</Text>
        <ActivityPicker atividades={sequencia} onPick={pick} destaque={aberta ? undefined : proxima} feitas={feitas} />
        {atalhos.length ? <><Text style={t.label}>Pausas e correções</Text><ActivityPicker atividades={atalhos} onPick={pick} feitas={feitas} /></> : null}
        {verTodas ? (ciclo ? <PorSetor lista={restantes} onPick={pick} feitas={feitas} />
          : <><Text style={t.label}>Outras atividades do setor</Text><ActivityPicker atividades={restantes} onPick={pick} feitas={feitas} /></>) : null}
        {restantes.length ? <Button title={verTodas ? 'Ocultar outras atividades' : `Mostrar outras atividades (${restantes.length})`} variant="ghost" size="sm" style={s.alignStart} onPress={() => setVerTodas(v => !v)} /> : null}
      </> : ciclo ? <PorSetor lista={lista} onPick={pick} feitas={feitas} /> : <ActivityPicker atividades={lista} onPick={pick} feitas={feitas} />}
    </>}

    {a.etapas.length > 0 && <>
      <SectionHeader title={`Etapas (${a.etapas.length})`} />
      <Card style={s.listCard}>
        {a.etapas.map((e, i) => (
          <View key={`${e.ordem}-${e.atividade_id}`} style={[s.row, { padding: 12 }, i > 0 && s.divided]}>
            <View style={s.stepNum}><Text style={s.stepNumText}>{e.ordem}</Text></View>
            <View style={s.flex}>
              <Text style={t.bodyStrong} numberOfLines={1}>{nomeAtv(data, e.atividade_id)}</Text>
              <Text style={[t.caption, s.mono]}>
                {e.inicio ? `${horaBR(e.inicio)} até ${e.fim ? horaBR(e.fim) : 'agora'}` : 'Sem horário (importado)'}
                {e.pausas.length ? <Relogio ativo={rodando && !e.fim} texto={agora => ` · pausas ${fmtDur(pausaSeg(e, agora))}`} /> : null}
                {ciclo && setores[i] ? ` · ${setores[i]}` : ''}
              </Text>
            </View>
            {e.fim ? <Text style={s.clockSmall}>{fmtCrono(duracaoEtapa(e))}</Text> : <Relogio ativo={rodando} style={s.clockSmall} texto={agora => fmtCrono(duracaoEtapa(e, agora))} />}
            {e.fim ? <IconButton icon={XIcon} tone="danger" label="Remover etapa"
              onPress={() => confirmAction('Remover etapa?', nomeAtv(data, e.atividade_id), 'Remover', () => (emAndamento ? ops.removerEtapaRascunho(a.id, e.ordem) : ops.removerEtapaFinalizado(a, e.ordem)))} /> : null}
          </View>
        ))}
      </Card>
    </>}

    <SectionHeader title="Dados do atendimento" />
    <Card>
      {/* CD não atende veículos na pista. */}
      {tipoDe(data, c.filial_id) === 'posto' ? <>
        <Text style={t.label}>Tipo de veículo</Text>
        {(() => {
          const ativos = data.veiculos.filter(v => v.ativo !== false);
          const atual = data.veiculos.find(v => v.id === a.veiculo);
          const opcoes = atual && atual.ativo === false ? [...ativos, atual] : ativos;
          return <ChoiceChips value={atual?.nome ?? ''} options={opcoes.map(v => v.nome)} onChange={nome => { const v = opcoes.find(x => x.nome === nome); editar({ veiculo: v && v.id !== a.veiculo ? v.id : '' }); }} />;
        })()}
      </> : null}
      <Field label="Funcionário observado" value={a.funcionario} placeholder="Opcional" onChangeText={v => editar({ funcionario: v })} />
      {/* CD: quantidade movimentada (itens, volumes ou caixas). Posto: volume por faixa na roleta (≥ 10, ≤ 10, ≥ 20 … L,
          as mesmas do Dimensionamento): deslizar dentro do campo gira a roleta. */}
      {tipoDe(data, c.filial_id) === 'cd' ? (
        <Field estavel label="Quantidade movimentada" helper="Itens, volumes ou caixas deste registro (opcional)" keyboardType="numeric" placeholder="Qtd."
          value={a.volume === null ? '' : String(a.volume)} onChangeText={v => editar({ volume: numero(v), volume_faixa: '' })} />
      ) : <>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={t.label}>Volume (faixa em litros)</Text>
        {a.volume !== null
          ? <Button title="Limpar" variant="ghost" size="sm" onPress={() => editar({ volume: null, volume_faixa: '' })} />
          : <Text style={t.caption}>Opcional</Text>}
      </View>
      <View style={{ borderRadius: radius.control, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.campo, overflow: 'hidden' }}>
        <Roleta rotulo="Faixa de volume em litros" valores={valoresVolume(a)} valor={chaveVolume(a)} vazio={a.volume === null}
          formatar={rotuloVolume} onChange={v => { const f = deChave(v); editar({ volume: f.l, volume_faixa: f.op }); }} altura={42} visiveis={3} />
      </View>
      </>}
      <Field estavel label="Deslocamentos" keyboardType="numeric" placeholder="Qtd." value={a.deslocamentos === null ? '' : String(a.deslocamentos)} onChangeText={v => editar({ deslocamentos: numero(v) })} />
      <Field label="Observações" multiline value={a.obs} placeholder={tipoDe(data, c.filial_id) === 'cd' ? 'Ocorrências, falta de produto, espera por equipamento' : 'Ocorrências, dificuldades, espera do cliente'} onChangeText={v => editar({ obs: v })} />
    </Card>

    {emAndamento ? (
      <View style={s.group}>
        {a.tipo === 'completo' && <Button title={`Finalizar ${cicloTipo.nome.toLowerCase()}`} icon={FlagCheckeredIcon} disabled={!a.etapas.length} onPress={() => ops.finalizar(a.id)} />}
        <Text style={t.caption}>O atendimento fica salvo neste aparelho enquanto está em andamento e é enviado ao servidor ao finalizar.</Text>
        <Button title="Descartar" icon={TrashIcon} variant="ghost" size="sm" style={s.alignStart} onPress={descartar} />
      </View>
    ) : (
      <Button title="Excluir registro" icon={TrashIcon} variant="danger" size="sm" onPress={descartar} />
    )}
  </>;
}

/* ---------- Peças auxiliares ---------- */
/**
 * Roleta de volume por faixa: ≥ 10, ≤ 10, ≥ 20, ≤ 20 … até 1000 L (as mesmas faixas do Dimensionamento).
 * Cada valor é gravado como sinal (`volume_faixa`) + litros (`volume`). Um volume exato antigo/importado aparece no topo.
 */
const FAIXAS_VOLUME = FAIXAS.map(f => `${f.op}${f.l}`);
const chaveVolume = (a: Atendimento) => (a.volume === null ? '' : `${a.volume_faixa ?? ''}${a.volume}`);
const deChave = (v: string): { op: '≥' | '≤' | ''; l: number } => (v[0] === '≥' || v[0] === '≤' ? { op: v[0], l: Number(v.slice(1)) } : { op: '', l: Number(v) });
const rotuloVolume = (v: string) => { const f = deChave(v); return `${f.op ? `${f.op} ` : ''}${String(f.l).replace('.', ',')} L`; };
const valoresVolume = (a: Atendimento) => {
  const atual = chaveVolume(a);
  return atual === '' || FAIXAS_VOLUME.includes(atual) ? FAIXAS_VOLUME : [atual, ...FAIXAS_VOLUME];
};

type ColetaForm = { data: string; setor: string; funcao: string; turno: string; demanda: string; auditor: string };
/** Nova coleta: o auditor já vem com o usuário logado (dá para editar); o padrão é o ciclo completo, sem escolher setor. */
const novaColetaForm = (auditor: string): ColetaForm => ({ data: hoje(), setor: COLETA_TODOS_SETORES, funcao: '', turno: TURNOS[0], demanda: DEMANDAS[1], auditor });

function ColetaSheet({ title, form, setForm, onClose, onSave, setores, tipo }: { title: string; form: ColetaForm; setForm: (f: ColetaForm) => void; onClose: () => void; onSave: () => void; setores: string[]; tipo: TipoOperacao }) {
  const { s, t } = useLook();
  const set = (k: keyof ColetaForm) => (v: string) => setForm({ ...form, [k]: v });
  return (
    <Sheet title={title} onClose={onClose}
      footer={<View style={s.twoCol}><Button title="Cancelar" variant="secondary" style={s.flex} onPress={onClose} /><Button title="Salvar" icon={CheckIcon} style={s.flex} onPress={onSave} /></View>}>
      <Field label="Data" icon={CalendarBlankIcon} helper="Formato AAAA-MM-DD" value={form.data} onChangeText={set('data')} />
      <View style={s.group}>
        <Text style={t.label}>Setor</Text>
        <ChoiceChips value={form.setor} options={[COLETA_TODOS_SETORES, ...(form.setor && form.setor !== COLETA_TODOS_SETORES && !setores.includes(form.setor) ? [form.setor] : []), ...setores]} onChange={set('setor')} />
        <Text style={t.caption}>{coletaDoCiclo(form)
          ? 'Ciclo completo: aparecem todas as atividades cadastradas da filial, e o setor de cada registro é escolhido sozinho pela atividade cronometrada.'
          : 'Só as atividades deste setor (e as que valem para todos).'}</Text>
      </View>
      <Field label="Função observada" value={form.funcao} onChangeText={set('funcao')} placeholder={tipo === 'cd' ? 'Conferente, separador, operador de empilhadeira' : 'Frentista, caixa, gerente'} />
      <View style={s.group}><Text style={t.label}>Turno</Text><ChoiceChips value={form.turno} options={[...TURNOS]} onChange={set('turno')} /></View>
      <View style={s.group}><Text style={t.label}>Condição de demanda</Text><ChoiceChips value={form.demanda} options={[...DEMANDAS]} onChange={set('demanda')} /></View>
      <Field label="Auditor" value={form.auditor} onChangeText={set('auditor')} placeholder="Nome de quem está cronometrando" />
    </Sheet>
  );
}

/** Atividades agrupadas por setor (coleta de todos os setores): o setor da etapa é o do grupo tocado. */
function PorSetor({ lista, onPick, feitas }: { lista: Atividade[]; onPick: (a: Atividade) => void; feitas: string[] }) {
  const { s, t } = useLook();
  return <>
    {porSetor(lista).map(([setor, xs]) => (
      <View key={setor || 'todos'} style={s.group}>
        <Text style={t.label}>{setor || 'Pausas e correções (qualquer setor)'}</Text>
        <ActivityPicker atividades={xs} onPick={onPick} feitas={feitas} />
      </View>
    ))}
  </>;
}

export function FilialPicker({ data, atual, onClose, onPick, incluirTodas = false }: { data: TmData; atual: string; onClose: () => void; onPick: (id: string) => void; incluirTodas?: boolean }) {
  const { s, t } = useLook();
  const [busca, setBusca] = useState('');
  const lista = data.filiais.filter(f => `${f.codigo} ${f.nome}`.toLowerCase().includes(busca.toLowerCase()));
  return (
    <Sheet title="Escolha a filial" onClose={onClose}>
      <Field icon={MagnifyingGlassIcon} value={busca} onChangeText={setBusca} placeholder="Código ou nome" />
      <Card style={s.listCard}>
        {incluirTodas && <ListRow icon={StorefrontIcon} tint="slate" title="Todas as filiais" right={!atual ? <StatusPill label="Atual" tone="accent" /> : undefined} onPress={() => onPick('')} />}
        {lista.map((f, i) => (
          <ListRow key={f.id} style={(i > 0 || incluirTodas) && s.divided} icon={StorefrontIcon} tint={tipoDe(data, f.id) === 'cd' ? 'amber' : 'sky'} title={`${f.codigo} · ${f.nome}`}
            subtitle={[tipoDe(data, f.id) === 'cd' ? 'Centro de distribuição' : '', f.cidade, f.uf].filter(Boolean).join(' · ')}
            right={f.id === atual ? <StatusPill label="Atual" tone="accent" /> : tipoDe(data, f.id) === 'cd' ? <StatusPill label="CD" tone="accent" /> : undefined} onPress={() => onPick(f.id)} />
        ))}
        {!lista.length && <Text style={[t.caption, { padding: 12 }]}>Nenhuma filial encontrada.</Text>}
      </Card>
    </Sheet>
  );
}

export function PageHead({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  const { s, t } = useLook();
  return (
    <View style={s.pageHead}>
      <View style={s.flex}>
        <Text style={t.title} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={t.captionBg} numberOfLines={1}>{subtitle}</Text> : null}
      </View>
      {action}
    </View>
  );
}

function Missing({ onBack }: { onBack: () => void }) {
  return <EmptyState icon={QueueIcon} title="Registro não encontrado" text="Ele pode ter sido excluído em outro aparelho." action={{ label: 'Voltar', onPress: onBack }} />;
}

function rotuloDia(dia: string) {
  if (dia === hoje()) return `Hoje, ${dataBR(dia)}`;
  const d = new Date(`${dia}T12:00:00`);
  const semana = Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR', { weekday: 'long' });
  return semana ? `${dataBR(dia)}, ${semana}` : dataBR(dia);
}
