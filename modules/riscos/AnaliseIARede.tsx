import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import type { Filial } from '../../lib/data';
import { supabase } from '../../lib/supabase';
import { ehSomenteLeitura } from '../../lib/sync';
import { esc } from '../../lib/util';
import { SparkleIcon } from '../../ui/icons';
import { Button, Card, notify, StatusPill } from '../../ui/kit';
import { tituloCurto } from '../auditoria/model';
import { unidadeDaFilial } from './avaliacoes';
import { type Avaliacao, type Fontes, intervalo, rotuloPeriodo, type TipoPeriodo } from './integracao';
import { avaliada, riscoDe, type Unidade } from './model';
import { useEstilos } from './ui';

// Mapa de Risco → Avaliações → "Analisar com IA": a IA (Gemini, função analise-ia, ação 'auditorias') lê o consolidado do
// período — auditorias, contagens e inventários, medições de tanques, aferições e o mapa de cada filial, onde ficam os
// principais históricos — e escreve o contexto final das auditorias como um todo. Sem nomes de pessoas.
// O pedido roda em segundo plano no servidor; o app acompanha rm_analises_ia até ficar pronto (ou falhar, com o motivo).

export type ResultadoIARede = {
  resumo?: string;
  panorama?: { nota_media?: number | null; tendencia?: string; leitura?: string };
  por_modulo?: { auditorias?: string; contagens_inventarios?: string; medicoes_combustiveis?: string; afericoes?: string; mapa_de_risco?: string };
  destaques_positivos?: string[]; pontos_criticos?: string[];
  filiais_prioritarias?: { filial?: string; motivo?: string; acao?: string }[];
  filiais_destaque?: { filial?: string; motivo?: string }[];
  ncs_recorrentes?: { requisito?: string; filiais?: number; leitura?: string }[];
  plano_proximo_periodo?: string[]; dados_faltantes?: string[]; confianca?: string;
};
export type AnaliseRede = { id: string; status?: string; erro?: string | null; modelo: string | null; resultado: ResultadoIARede | null; usuario_nome: string; updated_at: string; periodo: string };
const CAMPOS = 'id,status,erro,modelo,resultado,usuario_nome,updated_at,periodo';

type Linha = { f: Filial; nome: string; atual: Avaliacao; serie: Avaliacao[] };
const r1 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
const dentro = (iso: string | null | undefined, r: { de: string; ate: string }) => !!iso && iso.slice(0, 10) >= r.de && iso.slice(0, 10) < r.ate;
const curto = (s: string, n = 160) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Consolidado do período enviado à IA (números já calculados pelo sistema; sem nomes de pessoas nem observações livres). */
export function montarDadosRede(o: { tipo: TipoPeriodo; periodo: string; periodos: string[]; linhas: Linha[]; rede: { rotulo: string; valor: number | null }[]; fontes: Fontes; unidades: Unidade[] }) {
  const r = intervalo(o.periodo);
  const auds = o.fontes.auditorias.filter(a => a.status === 'concluida' && !a.deleted_at && dentro(a.data, r));
  // Não conformidades: em quantas filiais cada requisito ficou NC no período (e quantas vezes).
  const ncs = new Map<string, { filiais: Set<string>; vezes: number }>();
  auds.forEach(a => a.itens.filter(i => i.status === 'NC').forEach(i => {
    const k = curto(tituloCurto(i.titulo));
    const x = ncs.get(k) ?? { filiais: new Set<string>(), vezes: 0 };
    x.filiais.add(a.filial_id); x.vezes++; ncs.set(k, x);
  }));
  const ncsRede = [...ncs.entries()].sort((a, b) => b[1].filiais.size - a[1].filiais.size || b[1].vezes - a[1].vezes).slice(0, 15)
    .map(([requisito, x]) => ({ requisito, filiais: x.filiais.size, vezes: x.vezes }));
  const comNota = o.linhas.filter(l => l.atual.nota !== null);
  const classes = (['Risco Baixo', 'Risco Médio', 'Risco Alto'] as const).map(c => [c, o.linhas.filter(l => l.atual.classe === c).length]);
  return {
    periodo: rotuloPeriodo(o.periodo), tipo: o.tipo, de: r.de, ate_exclusive: r.ate,
    escalas: 'Critérios do Mapa de Risco: 1 = risco baixo … 5 = risco alto. Classe pelo total (5–9 baixo, 10–17 médio, 18–25 alto). Nota da auditoria 0–10.',
    rede: {
      filiais: o.linhas.length,
      filiais_com_dados: o.linhas.filter(l => l.atual.det.auditorias.n + l.atual.det.contagens.n + l.atual.det.tanques.n + l.atual.det.afericoes.n > 0).length,
      filiais_com_auditoria: comNota.length,
      nota_media: r1(comNota.length ? comNota.reduce((s, l) => s + l.atual.nota!, 0) / comNota.length : null),
      classes: Object.fromEntries(classes),
      evolucao_nota_media: o.rede.map(p => ({ periodo: p.rotulo, nota: r1(p.valor) })),
      totais: {
        auditorias: auds.length,
        contagens_inventarios: o.linhas.reduce((s, l) => s + l.atual.det.contagens.n, 0),
        medicoes_combustiveis: o.linhas.reduce((s, l) => s + l.atual.det.tanques.n, 0),
        afericoes: o.linhas.reduce((s, l) => s + l.atual.det.afericoes.n, 0),
        faltas_inventarios_rs: r1(o.linhas.reduce((s, l) => s + (l.atual.det.contagens.faltasRs ?? 0), 0)),
      },
      ncs_mais_frequentes: ncsRede,
    },
    filiais: o.linhas.map(l => {
      const a = l.atual, d = a.det;
      const u = unidadeDaFilial(o.unidades, l.f.id);
      const ncsFilial = new Map<string, number>();
      auds.filter(x => x.filial_id === l.f.id).forEach(x => x.itens.filter(i => i.status === 'NC').forEach(i => { const k = curto(tituloCurto(i.titulo)); ncsFilial.set(k, (ncsFilial.get(k) ?? 0) + 1); }));
      return {
        filial: l.nome,
        nota: r1(a.nota), nota_auditoria_anterior: r1(d.auditorias.anterior), classe: a.classe, total_criterios: a.total,
        criterios: { produtos: a.crit.p, combustiveis: a.crit.c, caixa_valores: a.crit.cx, pessoas_gestao: a.crit.pe, historico: a.crit.h },
        auditorias: {
          quantidade: d.auditorias.n, notas: d.auditorias.notas.map(x => ({ data: x.data, nota: r1(x.nota) })), nc_reincidentes: d.auditorias.reincidentes,
          conformidade_pct: Object.fromEntries(Object.entries(d.auditorias.porCrit).filter(([, v]) => v.itens).map(([k, v]) => [k, r1(v.pct)])),
          principais_ncs: [...ncsFilial.entries()].sort((x, y) => y[1] - x[1]).slice(0, 6).map(([k]) => k),
        },
        contagens_inventarios: { quantidade: d.contagens.n, eficiencia_media_pct: r1(d.contagens.eficiencia), faltas_rs: r1(d.contagens.faltasRs) },
        medicoes_combustiveis: { quantidade: d.tanques.n, media_pct_da_venda: r1(d.tanques.pctMedio), pior_pct: r1(d.tanques.pior) },
        afericoes: { quantidade: d.afericoes.n, bicos: d.afericoes.bicos, bicos_nc: d.afericoes.nc, pct_nc: r1(d.afericoes.pct) },
        mapa_de_risco_gravado: u && avaliada(u) ? { criterios: { produtos: u.p, combustiveis: u.c, caixa_valores: u.cx, pessoas_gestao: u.pe, historico: u.h }, classe: riscoDe(u).cl, ultima_revisao: u.ultima_revisao, proxima_visita: u.proxima_visita } : null,
        evolucao: l.serie.map((s, i) => ({ periodo: rotuloPeriodo(o.periodos[i], true), nota: r1(s.nota), classe: s.classe })),
      };
    }),
  };
}

const lista = (v: unknown) => (Array.isArray(v) ? v.map(x => (typeof x === 'string' ? x : '')).filter(Boolean) : []);
const TENDENCIA: Record<string, string> = { melhora: 'Melhora', estavel: 'Estável', piora: 'Piora', sem_dados: 'Sem dados' };
const MODULOS: [keyof NonNullable<ResultadoIARede['por_modulo']>, string][] = [
  ['auditorias', 'Auditorias'], ['contagens_inventarios', 'Contagens e inventários'], ['medicoes_combustiveis', 'Medições de combustíveis'], ['afericoes', 'Aferições'], ['mapa_de_risco', 'Mapa de Risco'],
];

/** Card da análise com IA do período: botão, acompanhamento e o contexto final. Avisa o pai da última pronta (vai no PDF). */
export function AnaliseIARede({ tipo, periodo, montar, onUltima }: { tipo: TipoPeriodo; periodo: string; montar: () => unknown; onUltima: (a: AnaliseRede | null) => void }) {
  const { s, t, colors } = useEstilos();
  const [ultima, setUltima] = useState<AnaliseRede | null>(null);
  const [pedido, setPedido] = useState<AnaliseRede | null>(null);
  const [analisando, setAnalisando] = useState(false);
  const vivo = useRef(true);
  useEffect(() => () => { vivo.current = false; }, []);
  const avisar = useRef(onUltima);
  avisar.current = onUltima;
  useEffect(() => { avisar.current(ultima); }, [ultima]);

  const carregar = useCallback(async () => {
    if (!supabase) return;
    const { data: rows } = await supabase.from('rm_analises_ia').select(CAMPOS).eq('periodo', periodo).is('deleted_at', null).order('updated_at', { ascending: false }).limit(5);
    if (!vivo.current) return;
    const xs = (rows ?? []) as AnaliseRede[];
    setUltima(xs.find(r => r.status === 'pronta' && r.resultado) ?? null);
    setPedido(xs[0] && xs[0].status !== 'pronta' ? xs[0] : null);
  }, [periodo]);
  useEffect(() => { setUltima(null); setPedido(null); void carregar(); }, [carregar]);

  const acompanhar = useCallback(async (id: string) => {
    if (!supabase) return;
    setAnalisando(true);
    const fim = Date.now() + 4 * 60_000;
    while (vivo.current && Date.now() < fim) {
      await new Promise(r => setTimeout(r, 4000));
      const { data: row } = await supabase.from('rm_analises_ia').select(CAMPOS).eq('id', id).maybeSingle();
      const reg = row as AnaliseRede | null;
      if (!reg || reg.status === 'processando') continue;
      if (!vivo.current) return;
      setAnalisando(false);
      if (reg.status === 'erro') { setPedido(reg); notify('Análise não concluída', reg.erro || 'O servidor não informou o motivo.'); return; }
      setPedido(null); setUltima(reg); return;
    }
    if (vivo.current) { setAnalisando(false); notify('A análise está demorando', 'Ela continua no servidor. Volte a esta tela em alguns minutos para ver o resultado.'); }
  }, []);
  useEffect(() => { if (pedido?.status === 'processando' && !analisando) void acompanhar(pedido.id); }, [pedido?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const analisar = async () => {
    if (!supabase) { notify('Sem servidor', 'A análise com IA precisa da internet e do servidor.'); return; }
    setAnalisando(true); setPedido(null);
    const { data: r, error } = await supabase.functions.invoke('analise-ia', { body: { acao: 'auditorias', tipo, periodo, dados: montar() } });
    if (error) {
      setAnalisando(false);
      let msg = 'Não foi possível falar com o servidor. Verifique a conexão.';
      try { const res = (error as { context?: Response }).context; const c = res ? await res.json() : null; if (c?.erro) msg = String(c.erro); } catch { /* sem JSON */ }
      notify('Análise não concluída', msg); return;
    }
    void acompanhar((r as { id: string }).id);
  };

  const a = ultima?.resultado;
  const bloco = (titulo: string, itens: unknown) => {
    const xs = lista(itens);
    return xs.length ? <View style={{ gap: 3 }}><Text style={t.bodyStrong}>{titulo}</Text>{xs.map((x, i) => <Text key={i} style={t.body}>• {x}</Text>)}</View> : null;
  };
  return (
    <Card>
      <View style={[s.row, { gap: 8 }]}>
        <SparkleIcon size={20} color={colors.accentText} weight="fill" />
        <Text style={[t.section, { flex: 1 }]}>Contexto geral com IA · {rotuloPeriodo(periodo)}</Text>
        {a?.confianca ? <StatusPill label={`Confiança ${a.confianca}`} tone={a.confianca === 'alta' ? 'success' : a.confianca === 'media' ? 'warning' : 'danger'} /> : null}
      </View>
      <Text style={t.caption}>A IA lê o consolidado do período — auditorias, contagens e inventários, medições de combustíveis, aferições e o Mapa de Risco de cada filial — e resume as auditorias como um todo. Nenhum nome de pessoa é enviado.</Text>
      {!ehSomenteLeitura() ? (
        <Button title={analisando ? 'Analisando…' : ultima ? 'Analisar de novo com IA' : 'Analisar com IA'} icon={SparkleIcon} disabled={analisando} onPress={() => void analisar()} />
      ) : null}
      {analisando ? <View style={[s.row, { gap: 8 }]}><ActivityIndicator color={colors.accent} /><Text style={t.caption}>A IA está lendo os históricos do período. Pode levar até 2 minutos; pode sair desta tela.</Text></View> : null}
      {pedido?.status === 'erro' && !analisando ? <Text style={[t.caption, { color: colors.danger }]}>Última tentativa falhou: {pedido.erro || 'sem motivo informado.'}</Text> : null}
      {a ? (
        <View style={{ gap: 10 }}>
          {a.resumo ? <Text style={t.body}>{a.resumo}</Text> : null}
          {a.panorama?.leitura ? <Text style={t.body}><Text style={{ fontWeight: '800' }}>Panorama{a.panorama.tendencia ? ` (${TENDENCIA[a.panorama.tendencia] ?? a.panorama.tendencia})` : ''}: </Text>{a.panorama.leitura}</Text> : null}
          {MODULOS.filter(([k]) => a.por_modulo?.[k]).map(([k, rot]) => <Text key={k} style={t.body}><Text style={{ fontWeight: '800' }}>{rot}: </Text>{a.por_modulo![k]}</Text>)}
          {bloco('Pontos críticos', a.pontos_criticos)}
          {bloco('Destaques positivos', a.destaques_positivos)}
          {(a.filiais_prioritarias ?? []).length ? <View style={{ gap: 3 }}><Text style={t.bodyStrong}>Filiais prioritárias</Text>{a.filiais_prioritarias!.map((x, i) => <Text key={i} style={t.body}>• <Text style={{ fontWeight: '800' }}>{x.filial}</Text>: {x.motivo}{x.acao ? ` → ${x.acao}` : ''}</Text>)}</View> : null}
          {(a.filiais_destaque ?? []).length ? <View style={{ gap: 3 }}><Text style={t.bodyStrong}>Filiais em destaque</Text>{a.filiais_destaque!.map((x, i) => <Text key={i} style={t.body}>• <Text style={{ fontWeight: '800' }}>{x.filial}</Text>: {x.motivo}</Text>)}</View> : null}
          {(a.ncs_recorrentes ?? []).length ? <View style={{ gap: 3 }}><Text style={t.bodyStrong}>Não conformidades recorrentes</Text>{a.ncs_recorrentes!.map((x, i) => <Text key={i} style={t.body}>• {x.requisito}{x.filiais ? ` (${x.filiais} filial(is))` : ''}{x.leitura ? `: ${x.leitura}` : ''}</Text>)}</View> : null}
          {bloco('Plano para o próximo período', a.plano_proximo_periodo)}
          {bloco('Dados que faltam', a.dados_faltantes)}
          <Text style={t.caption}>{new Date(ultima!.updated_at).toLocaleString('pt-BR')}{ultima!.usuario_nome ? ` · pedida por ${ultima!.usuario_nome}` : ''} · {ultima!.modelo ?? ''} · Gerada por IA: confira antes de decidir. Vai junto no relatório em PDF.</Text>
        </View>
      ) : !analisando ? <Text style={t.caption}>Ainda não há análise deste período.</Text> : null}
    </Card>
  );
}

/** Seção do PDF das avaliações com o contexto final da IA. */
export function iaRedeHtml(x: AnaliseRede) {
  const a = x.resultado;
  if (!a) return '';
  const ul = (v: unknown) => { const xs = lista(v); return xs.length ? `<ul>${xs.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : ''; };
  const sec = (titulo: string, corpo: string) => (corpo ? `<p><b>${esc(titulo)}</b></p>${corpo}` : '');
  return `<h3>Contexto geral das auditorias (análise com IA)</h3>
<div class="ia">
${a.resumo ? `<p>${esc(a.resumo)}</p>` : ''}
${a.panorama?.leitura ? `<p><b>Panorama${a.panorama.tendencia ? ` (${esc(TENDENCIA[a.panorama.tendencia] ?? a.panorama.tendencia)})` : ''}:</b> ${esc(a.panorama.leitura)}</p>` : ''}
${MODULOS.filter(([k]) => a.por_modulo?.[k]).map(([k, rot]) => `<p><b>${esc(rot)}:</b> ${esc(a.por_modulo![k])}</p>`).join('')}
${sec('Pontos críticos', ul(a.pontos_criticos))}
${sec('Destaques positivos', ul(a.destaques_positivos))}
${(a.filiais_prioritarias ?? []).length ? `<p><b>Filiais prioritárias</b></p><table><tr><th>Filial</th><th>Motivo</th><th>Ação</th></tr>${a.filiais_prioritarias!.map(f => `<tr><td><b>${esc(f.filial)}</b></td><td>${esc(f.motivo)}</td><td>${esc(f.acao)}</td></tr>`).join('')}</table>` : ''}
${(a.filiais_destaque ?? []).length ? `<p><b>Filiais em destaque</b></p><ul>${a.filiais_destaque!.map(f => `<li><b>${esc(f.filial)}</b>: ${esc(f.motivo)}</li>`).join('')}</ul>` : ''}
${(a.ncs_recorrentes ?? []).length ? `<p><b>Não conformidades recorrentes</b></p><ul>${a.ncs_recorrentes!.map(n => `<li>${esc(n.requisito)}${n.filiais ? ` (${n.filiais} filial(is))` : ''}${n.leitura ? `: ${esc(n.leitura)}` : ''}</li>`).join('')}</ul>` : ''}
${sec('Plano para o próximo período', ul(a.plano_proximo_periodo))}
${sec('Dados que faltam', ul(a.dados_faltantes))}
<p class="fontes">Análise gerada por inteligência artificial (${esc(x.modelo ?? 'Gemini')}) em ${esc(new Date(x.updated_at).toLocaleString('pt-BR'))}${x.usuario_nome ? `, pedida por ${esc(x.usuario_nome)}` : ''}${a.confianca ? ` · confiança ${esc(a.confianca)}` : ''}, a partir dos números calculados pelo sistema. Confira antes de decidir.</p>
</div>`;
}
