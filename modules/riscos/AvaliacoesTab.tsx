import { useMemo, useState } from 'react';
import { type LayoutChangeEvent, Pressable, ScrollView, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { useAuth } from '../../lib/auth';
import { useIdentidade } from '../../lib/identidade';
import { ehSomenteLeitura } from '../../lib/sync';
import { hojeISO, imprimirHtml } from '../../lib/util';
import { CaretRightIcon, CheckIcon, FilePdfIcon, ListChecksIcon } from '../../ui/icons';
import { Button, Card, ChoiceChips, confirmAction, EmptyState, notify, Sheet } from '../../ui/kit';
import { space } from '../../ui/theme';
import { type ModeloChecklist, tituloCurto } from '../auditoria/model';
import { modelosCol } from '../auditoria/store';
import { AnaliseIARede, type AnaliseRede, iaRedeHtml, montarDadosRede } from './AnaliseIARede';
import { aplicarAvaliacao, unidadeDaFilial } from './avaliacoes';
import {
  type Avaliacao, avaliar, criterioDoRequisito, type CritAud, CRITS_AUD, ESCALAS, type Fontes, intervalo, periodoDe, periodosAte, periodosDoAno,
  rotuloPeriodo, ROTULO_CRIT_AUD, temDados, type TipoPeriodo, TIPOS,
} from './integracao';
import { COR_CLASSE, corNivel, CRITS, fmtNota, MATRIZ, notaFaixa } from './model';
import { relatorioAvaliacoesHtml, tituloAvaliacoes } from './relatorioAvaliacoes';
import { type DadosRiscos, nomeUnidade } from './store';
import { EtiquetaClasse, Kpis, useEstilos } from './ui';

const N_SERIE = 6; // períodos na evolução
const n1 = (v: number | null | undefined, suf = '') => (v === null || v === undefined || !Number.isFinite(v) ? '—' : `${v.toFixed(1).replace('.', ',')}${suf}`);

export default function AvaliacoesTab({ d, fontes }: { d: DadosRiscos; fontes: Fontes }) {
  const { s, t, colors } = useEstilos();
  const { podeAcessar } = useAuth();
  const marca = useIdentidade();
  const hoje = hojeISO();
  const [tipo, setTipo] = useState<TipoPeriodo>('trimestral');
  const anoAtual = Number(hoje.slice(0, 4));
  const [ano, setAno] = useState(anoAtual);
  const [periodo, setPeriodo] = useState(periodoDe(hoje, 'trimestral'));
  const [aberta, setAberta] = useState<string | null>(null);
  const [mapeamento, setMapeamento] = useState(false);
  const somenteLeitura = ehSomenteLeitura();
  /** Última análise com IA pronta do período (vai junto no PDF). */
  const [ia, setIa] = useState<AnaliseRede | null>(null);

  const trocarTipo = (tp: TipoPeriodo) => { setTipo(tp); setPeriodo(ano === anoAtual ? periodoDe(hoje, tp) : periodosDoAno(ano, tp).slice(-1)[0]); };
  const trocarAno = (a: number) => { setAno(a); setPeriodo(a === anoAtual ? periodoDe(hoje, tipo) : periodosDoAno(a, tipo).slice(-1)[0]); };
  const anos = useMemo(() => {
    const set = new Set<number>([anoAtual]);
    fontes.auditorias.forEach(a => set.add(Number(a.data.slice(0, 4))));
    fontes.medicoes.forEach(m => set.add(Number(m.data.slice(0, 4))));
    return [...set].filter(Number.isFinite).sort((a, b) => b - a).slice(0, 5);
  }, [fontes, anoAtual]);

  const filiais = d.filiais;
  const serie = useMemo(() => periodosAte(periodo, tipo, N_SERIE), [periodo, tipo]);
  const linhas = useMemo(() => filiais.map(f => {
    const avs = serie.map(p => avaliar(f.id, intervalo(p), fontes));
    return { f, nome: nomeUnidade(f), atual: avs[avs.length - 1], serie: avs };
  }), [filiais, serie, fontes]);
  const comDados = linhas.filter(l => temDados(l.atual));
  const rede = serie.map((p, i) => {
    const ns = linhas.map(l => l.serie[i].nota).filter((x): x is number => x !== null);
    return { rotulo: rotuloPeriodo(p, true), valor: ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : null };
  });
  const media = rede[rede.length - 1].valor;
  const conta = (c: string) => linhas.filter(l => l.atual.classe === c).length;
  const sel = linhas.find(l => l.f.id === aberta);

  const aplicar = (ls: typeof linhas) => {
    const alvo = ls.map(l => ({ l, u: unidadeDaFilial(d.unidades, l.f.id) })).filter(x => x.u && temDados(x.l.atual));
    if (!alvo.length) { notify('Nada para aplicar', 'Nenhuma filial tem dados neste período.'); return; }
    confirmAction(`Aplicar ao Mapa de Risco?`, `${alvo.length} filial(is) recebem os critérios calculados de ${rotuloPeriodo(periodo)} (os critérios sem dados ficam como estão), as notas mensais das auditorias e a pontuação automática do Filial Destaque.`, 'Aplicar', () => {
      alvo.forEach(x => aplicarAvaliacao(x.u!, x.l.atual, fontes, `avaliação ${rotuloPeriodo(periodo)}`));
      notify('Mapa de Risco atualizado', `${alvo.length} filial(is) atualizada(s).`);
    });
  };
  const pdf = async () => {
    try {
      await imprimirHtml(relatorioAvaliacoesHtml({ tipo, periodo, periodos: serie, linhas: linhas.map(l => ({ nome: l.nome, atual: l.atual, serie: l.serie })), rede, marca, ia: ia && ia.periodo === periodo ? iaRedeHtml(ia) : undefined }), tituloAvaliacoes(tipo, periodo), true);
    } catch (e) { notify('Erro ao gerar o relatório', e instanceof Error ? e.message : ''); }
  };

  return (
    <ScrollView contentContainerStyle={s.content}>
      <View style={s.stack}>
        <Text style={t.sectionBg}>Avaliações periódicas</Text>
        <Text style={t.captionBg}>Os critérios do mapa calculados com o que os módulos registraram no período: auditorias concluídas, contagens (inventários), conferência de tanques e aferições. Quando uma auditoria é concluída, o mapa da filial se atualiza sozinho (90 dias até a auditoria).</Text>
        <ChoiceChips value={tipo} options={TIPOS.map(x => x.id)} labelFor={o => TIPOS.find(x => x.id === o)?.rotulo ?? o} onChange={v => trocarTipo(v as TipoPeriodo)} />
        <View style={s.row}>
          <ChoiceChips value={String(ano)} options={anos.map(String)} onChange={v => trocarAno(Number(v))} />
        </View>
        {tipo !== 'anual' ? <ChoiceChips value={periodo} options={periodosDoAno(ano, tipo)} labelFor={o => rotuloPeriodo(o, true)} onChange={setPeriodo} /> : null}

        <Kpis itens={[
          { label: 'Com dados', valor: `${comDados.length} de ${linhas.length}`, cor: colors.accent },
          { label: 'Nota média', valor: n1(media), cor: media === null ? undefined : notaFaixa(media).cor },
          { label: 'Risco baixo', valor: conta('Risco Baixo'), cor: COR_CLASSE['Risco Baixo'] },
          { label: 'Risco médio', valor: conta('Risco Médio'), cor: COR_CLASSE['Risco Médio'] },
          { label: 'Risco alto', valor: conta('Risco Alto'), cor: COR_CLASSE['Risco Alto'] },
        ]} />

        <Card>
          <Text style={t.label}>Evolução da nota média da rede</Text>
          <GraficoEvolucao pontos={rede} />
        </Card>

        <AnaliseIARede tipo={tipo} periodo={periodo} onUltima={setIa}
          montar={() => montarDadosRede({ tipo, periodo, periodos: serie, linhas, rede, fontes, unidades: d.unidades })} />

        <View style={s.wrap}>
          <Button title="Relatório com gráficos (PDF)" icon={FilePdfIcon} variant="secondary" style={{ flexGrow: 1 }} onPress={() => void pdf()} />
          {!somenteLeitura ? <Button title="Aplicar todas ao mapa" icon={CheckIcon} style={{ flexGrow: 1 }} disabled={!comDados.length} onPress={() => aplicar(linhas)} /> : null}
        </View>

        <Text style={[t.sectionBg, { marginTop: space.sm }]}>Filiais · {rotuloPeriodo(periodo)}</Text>
        {linhas.length ? (
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {linhas.map((l, i) => {
              const a = l.atual;
              return (
                <Pressable key={l.f.id} accessibilityRole="button" onPress={() => setAberta(l.f.id)}
                  style={({ pressed }) => [{ padding: space.md, gap: 6 }, i > 0 && s.divided, pressed && { backgroundColor: colors.surfaceMuted }]}>
                  <View style={s.row}>
                    <Text style={[t.bodyStrong, s.flex]} numberOfLines={1}>{l.nome}</Text>
                    {a.nota !== null ? <Text style={{ fontWeight: '800', color: notaFaixa(a.nota).cor }}>nota {n1(a.nota)}</Text> : <Text style={t.caption}>{temDados(a) ? 'sem auditoria' : 'sem dados'}</Text>}
                    <CaretRightIcon size={14} color={colors.textMuted} />
                  </View>
                  <View style={s.row}>
                    <NiveisLinha crit={a.crit} />
                    <View style={s.flex} />
                    {a.classe ? <EtiquetaClasse cl={a.classe} /> : null}
                  </View>
                </Pressable>
              );
            })}
          </Card>
        ) : <EmptyState icon={ListChecksIcon} title="Nenhuma filial" text="Cadastre as filiais para avaliar." />}

        <Card>
          <Pressable accessibilityRole="button" onPress={() => setMapeamento(true)} style={s.row}>
            <ListChecksIcon size={20} color={colors.accent} />
            <View style={s.flex}>
              <Text style={t.bodyStrong}>Critérios da auditoria → Mapa de Risco</Text>
              <Text style={t.caption}>Cada requisito do checklist alimenta um critério do mapa. Veja e ajuste a ligação.</Text>
            </View>
            <CaretRightIcon size={16} color={colors.textMuted} />
          </Pressable>
        </Card>
      </View>

      {sel ? (
        <Sheet title={sel.nome} onClose={() => setAberta(null)}
          footer={!somenteLeitura && temDados(sel.atual) && unidadeDaFilial(d.unidades, sel.f.id) ? <Button title="Aplicar ao Mapa de Risco" icon={CheckIcon} onPress={() => aplicar([sel])} /> : undefined}>
          <Detalhe a={sel.atual} serie={sel.serie} periodos={serie} />
        </Sheet>
      ) : null}
      {mapeamento ? <Mapeamento onClose={() => setMapeamento(false)} podeEditar={podeAcessar('auditoria') && !somenteLeitura} modelos={fontes.modelos} /> : null}
    </ScrollView>
  );
}

/** Os 5 critérios: número do nível com a cor da classe (o número sempre visível, não só a cor). */
function NiveisLinha({ crit }: { crit: Avaliacao['crit'] }) {
  const { t, colors } = useEstilos();
  return (
    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
      {CRITS.map(k => {
        const v = crit[k];
        return (
          <View key={k} style={{ alignItems: 'center', width: 52 }}>
            <View style={{ minWidth: 26, height: 24, borderRadius: 7, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: v === null ? colors.surfaceMuted : corNivel(v) }}>
              <Text style={{ color: v === null ? colors.textMuted : '#fff', fontWeight: '800', fontSize: 12.5 }}>{v ?? '—'}</Text>
            </View>
            <Text style={[t.caption, { fontSize: 10 }]} numberOfLines={1}>{MATRIZ.find(m => m.k === k)!.curto}</Text>
          </View>
        );
      })}
    </View>
  );
}

function Detalhe({ a, serie, periodos }: { a: Avaliacao; serie: Avaliacao[]; periodos: string[] }) {
  const { s, t, colors } = useEstilos();
  const d = a.det;
  const fonte = (titulo: string, nivel: number | null, texto: string) => (
    <View style={[s.row, { paddingVertical: 6 }]}>
      <View style={{ width: 26, height: 24, borderRadius: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: nivel === null ? colors.surfaceMuted : corNivel(nivel) }}>
        <Text style={{ color: nivel === null ? colors.textMuted : '#fff', fontWeight: '800', fontSize: 12 }}>{nivel ?? '—'}</Text>
      </View>
      <View style={s.flex}><Text style={t.bodyStrong}>{titulo}</Text><Text style={t.caption}>{texto}</Text></View>
    </View>
  );
  return (
    <View style={s.stack}>
      <View style={s.row}>
        <Text style={[t.title, { color: a.nota === null ? colors.textMuted : notaFaixa(a.nota).cor }]}>{a.nota === null ? '—' : fmtNota(Math.round(a.nota * 10) / 10)}</Text>
        <Text style={[t.caption, s.flex]}>nota da auditoria no período{d.auditorias.anterior !== null ? ` · anterior ${n1(d.auditorias.anterior)}` : ''}</Text>
        {a.classe ? <EtiquetaClasse cl={a.classe} /> : <Text style={t.caption}>classe incompleta</Text>}
      </View>
      <NiveisLinha crit={a.crit} />
      <Card>
        <Text style={t.label}>Evolução da nota</Text>
        <GraficoEvolucao pontos={serie.map((x, i) => ({ rotulo: rotuloPeriodo(periodos[i], true), valor: x.nota }))} />
      </Card>
      <Card>
        <Text style={t.label}>Critérios por período</Text>
        <ScrollView horizontal>
          <View>
            <View style={s.row}>
              <Text style={[t.caption, { width: 82 }]} />
              {periodos.map(p => <Text key={p} style={[t.caption, { width: 46, textAlign: 'center', fontWeight: '700' }]}>{rotuloPeriodo(p, true)}</Text>)}
            </View>
            {CRITS.map(k => (
              <View key={k} style={[s.row, { paddingVertical: 2 }]}>
                <Text style={[t.caption, { width: 82 }]} numberOfLines={1}>{MATRIZ.find(m => m.k === k)!.curto}</Text>
                {serie.map((x, i) => {
                  const v = x.crit[k];
                  return (
                    <View key={i} style={{ width: 46, alignItems: 'center' }}>
                      <View style={{ minWidth: 24, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: v === null ? colors.surfaceMuted : corNivel(v) }}>
                        <Text style={{ color: v === null ? colors.textMuted : '#fff', fontWeight: '800', fontSize: 11.5 }}>{v ?? '—'}</Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            ))}
          </View>
        </ScrollView>
      </Card>
      <Card>
        <Text style={t.label}>De onde vem cada critério</Text>
        {fonte('Auditoria', d.auditorias.porCrit.g.nivel, d.auditorias.n ? `${d.auditorias.n} concluída(s) · ${d.auditorias.reincidentes} NC reincidente(s) em relação à anterior` : 'Nenhuma auditoria concluída no período')}
        {CRITS_AUD.filter(k => k !== 'g').map(k => d.auditorias.porCrit[k].itens ? fonte(`Requisitos de ${ROTULO_CRIT_AUD[k]}`, d.auditorias.porCrit[k].nivel, `${n1(d.auditorias.porCrit[k].pct, '%')} de conformidade em ${d.auditorias.porCrit[k].itens} item(ns)`) : null)}
        {fonte('Contagens e inventários → Produtos', d.contagens.nivel, d.contagens.n ? `${d.contagens.n} inventário(s) · eficiência média ${n1(d.contagens.eficiencia, '%')}${d.contagens.faltasRs ? ` · faltas R$ ${Math.abs(d.contagens.faltasRs).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}` : ''}` : 'Nenhum inventário encerrado no período')}
        {fonte('Conferência de tanques → Combustíveis', d.tanques.nivel, d.tanques.n ? `${d.tanques.n} medição(ões) · média ${n1(d.tanques.pctMedio, '%')} da venda · pior ${n1(d.tanques.pior, '%')}` : 'Nenhuma medição finalizada no período')}
        {fonte('Aferições → Combustíveis', d.afericoes.nivel, d.afericoes.n ? `${d.afericoes.n} aferição(ões) · ${d.afericoes.nc} de ${d.afericoes.bicos} bicos com não conformidade` : 'Nenhuma aferição finalizada no período')}
      </Card>
      <Text style={t.caption}>{[ESCALAS.conformidade.txt, ESCALAS.eficiencia.txt, ESCALAS.tanques.txt, ESCALAS.afericoes.txt, ESCALAS.nota.txt].join('\n')}</Text>
    </View>
  );
}

/** Linha de evolução da nota (0–10). Uma série; toque num ponto mostra o valor. */
function GraficoEvolucao({ pontos }: { pontos: { rotulo: string; valor: number | null }[] }) {
  const { t, colors } = useEstilos();
  const [larg, setLarg] = useState(0);
  const [toque, setToque] = useState<number | null>(null);
  const alt = 170, ml = 26, mr = 30, mt = 12, mb = 24;
  const w = Math.max(10, larg - ml - mr), h = alt - mt - mb;
  const x = (i: number) => ml + (pontos.length <= 1 ? w / 2 : (i / (pontos.length - 1)) * w);
  const y = (v: number) => mt + h - (Math.max(0, Math.min(10, v)) / 10) * h;
  let dPath = ''; let aberto = false;
  pontos.forEach((p, i) => { if (p.valor === null) { aberto = false; return; } dPath += `${aberto ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.valor).toFixed(1)} `; aberto = true; });
  const ult = [...pontos.keys()].reverse().find(i => pontos[i].valor !== null);
  const sem = pontos.every(p => p.valor === null);
  const mostrar = toque ?? ult;
  return (
    <View onLayout={(e: LayoutChangeEvent) => setLarg(e.nativeEvent.layout.width)}>
      {sem ? <Text style={[t.caption, { paddingVertical: space.md }]}>Sem auditorias concluídas nestes períodos.</Text> : larg > 0 ? <>
        <Svg width={larg} height={alt}>
          {[0, 5, 7, 9, 10].map(v => (
            <Line key={v} x1={ml} x2={ml + w} y1={y(v)} y2={y(v)} stroke={colors.border} strokeWidth={1} />
          ))}
          {[0, 5, 7, 9, 10].map(v => <SvgText key={`t${v}`} x={ml - 6} y={y(v) + 4} fontSize={10} textAnchor="end" fill={colors.textMuted}>{v}</SvgText>)}
          {pontos.map((p, i) => <SvgText key={`r${i}`} x={x(i)} y={alt - 6} fontSize={10} textAnchor="middle" fill={colors.textMuted}>{p.rotulo}</SvgText>)}
          {toque !== null && pontos[toque]?.valor !== null ? <Line x1={x(toque)} x2={x(toque)} y1={mt} y2={mt + h} stroke={colors.textMuted} strokeWidth={1} strokeDasharray="3,3" /> : null}
          <Path d={dPath} fill="none" stroke={colors.accent} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {pontos.map((p, i) => (p.valor === null ? null : <Circle key={`c${i}`} cx={x(i)} cy={y(p.valor)} r={toque === i ? 5.5 : 4} fill={colors.accent} stroke={colors.surface} strokeWidth={2} />))}
          {mostrar !== undefined && mostrar !== null && pontos[mostrar]?.valor !== null ? (
            <SvgText x={Math.min(x(mostrar) + 7, ml + w + mr - 2)} y={y(pontos[mostrar].valor!) - 8} fontSize={11.5} fontWeight="700" fill={colors.text} textAnchor={x(mostrar) > ml + w - 10 ? 'end' : 'start'}>{n1(pontos[mostrar].valor)}</SvgText>
          ) : null}
        </Svg>
        {/* Alvos de toque maiores que os pontos (uma faixa por período). */}
        <View style={{ position: 'absolute', left: 0, top: 0, width: larg, height: alt, flexDirection: 'row' }}>
          {pontos.map((p, i) => {
            const ini = i === 0 ? 0 : (x(i - 1) + x(i)) / 2, fim = i === pontos.length - 1 ? larg : (x(i) + x(i + 1)) / 2;
            return <Pressable key={i} accessibilityLabel={`${p.rotulo}: ${p.valor === null ? 'sem nota' : n1(p.valor)}`} onPress={() => setToque(o => (o === i ? null : i))} style={{ position: 'absolute', left: ini, width: fim - ini, top: 0, bottom: 0 }} />;
          })}
        </View>
      </> : <View style={{ height: alt }} />}
      {toque !== null ? <Text style={t.caption}>{pontos[toque].rotulo}: {pontos[toque].valor === null ? 'sem auditoria' : `nota ${n1(pontos[toque].valor)}`}</Text> : null}
    </View>
  );
}

/** Ligação requisito → critério em cada modelo de checklist (gravada no modelo; vale para as próximas auditorias e para o cálculo). */
function Mapeamento({ onClose, podeEditar, modelos }: { onClose: () => void; podeEditar: boolean; modelos: ModeloChecklist[] }) {
  const { s, t, colors } = useEstilos();
  const [mid, setMid] = useState(modelos[0]?.id ?? '');
  const m = modelos.find(x => x.id === mid) ?? modelos[0];
  const mudar = (i: number, k: CritAud) => {
    if (!m) return;
    modelosCol.put({ ...m, requisitos: m.requisitos.map((r, j) => (j === i ? { ...r, criterio: k } : r)) });
  };
  const contagem = m ? CRITS_AUD.map(k => ({ k, n: m.requisitos.filter(r => criterioDoRequisito(r.texto, r.criterio) === k).length })) : [];
  return (
    <Sheet title="Critérios da auditoria" onClose={onClose}>
      <Text style={t.caption}>Cada requisito do checklist alimenta um critério do Mapa de Risco (a conformidade dele vira o nível 1–5 do critério). “Geral” entra só na nota. {podeEditar ? 'Toque noutro critério para mudar a ligação.' : 'Só quem acessa a Auditoria muda a ligação.'}</Text>
      {modelos.length > 1 ? <ChoiceChips value={m?.id ?? ''} options={modelos.map(x => x.id)} labelFor={o => modelos.find(x => x.id === o)?.nome ?? o} onChange={setMid} /> : null}
      <View style={s.wrap}>{contagem.map(c => <Text key={c.k} style={t.caption}><Text style={{ fontWeight: '800', color: colors.text }}>{c.n}</Text> {ROTULO_CRIT_AUD[c.k]}</Text>)}</View>
      {m?.requisitos.map((r, i) => {
        const k = criterioDoRequisito(r.texto, r.criterio);
        return (
          <View key={i} style={[{ gap: 6, paddingVertical: space.sm }, i > 0 && s.divided]}>
            <Text style={t.bodyStrong}>{i + 1}. {tituloCurto(r.texto)}</Text>
            <ChoiceChips value={k} options={CRITS_AUD} labelFor={o => ROTULO_CRIT_AUD[o as CritAud]} onChange={v => { if (podeEditar && v !== k) mudar(i, v as CritAud); }} />
          </View>
        );
      })}
    </Sheet>
  );
}
