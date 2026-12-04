import { useEffect, useMemo, useRef } from 'react';
import type { Filial } from '../../lib/data';
import { ehSomenteLeitura, isSyncEnabled, useCollection } from '../../lib/sync';
import { filialPorNumero, hojeISO, numeroDe } from '../../lib/util';
import { afericoesCol } from '../afericoes/registros';
import { auditoriasCol, modelosCol, useModelos } from '../auditoria/store';
import { inventariosCol as coletaInvCol } from '../coleta/store';
import { inventariosCol as historicoInvCol } from '../inventarios/store';
import { medicoesCol } from '../tanques/store';
import { type AfericaoResumo, type Avaliacao, avaliar, type Fontes, janela90, notaAuditoria, type ResumoContagem } from './integracao';
import { avaliada, CRITS, type Pontuacao, type Unidade } from './model';
import { idUnidadeDaFilial, pontuacoesCol, salvarUnidade, unidadesCol } from './store';

/** Dados de todos os módulos que alimentam o Mapa de Risco (o que a conta pode ler). */
export function useFontesRisco(filiais: Filial[]) {
  // Busca no servidor o que mudou em cada módulo (sem acesso ao módulo, o servidor devolve vazio).
  useEffect(() => {
    void Promise.all([auditoriasCol, modelosCol, medicoesCol, afericoesCol, coletaInvCol, historicoInvCol].map(c => c.sync().catch(() => undefined)));
  }, []);
  const aud = useCollection(auditoriasCol);
  const modelos = useModelos();
  const med = useCollection(medicoesCol);
  const afe = useCollection(afericoesCol);
  const inv = useCollection(coletaInvCol);
  const hist = useCollection(historicoInvCol);
  const fontes = useMemo<Fontes>(() => {
    const afericoes: AfericaoResumo[] = [];
    afe.list.forEach(r => {
      const a = r.payload?.value as (typeof r.payload.value & { andamento?: boolean }) | undefined;
      if (!a || r.status === 'open' || a.andamento) return;
      const feitos = a.results.filter(x => x.done);
      afericoes.push({ filialId: a.branchId, data: a.date || r.service_date, bicos: feitos.length, nc: feitos.filter(x => x.checks.includes('NC')).length });
    });
    const contagens: ResumoContagem[] = [];
    inv.list.forEach(i => {
      if (i.status !== 'encerrado' || !i.encerrado_em || !i.resumo) return;
      // Faltas em R$ positivas, como no histórico de inventários (no resumo da Contagem são negativas): somadas com
      // sinais trocados, uma fonte descontava a outra.
      contagens.push({ filialId: i.filial_id, data: i.encerrado_em.slice(0, 10), eficiencia: i.resumo.eficiencia, faltasRs: i.resumo.faltas_rs === null ? null : Math.abs(i.resumo.faltas_rs), origem: 'contagens' });
    });
    hist.list.forEach(i => {
      if (!i.ativo || !i.data) return;
      const fid = i.filial_id || filialPorNumero(filiais, numeroDe(i.empresa))?.id;
      if (!fid) return;
      contagens.push({ filialId: fid, data: i.data.slice(0, 10), eficiencia: i.eficiencia === null ? null : Number(i.eficiencia), faltasRs: Number(i.faltas_rs) || 0, origem: 'inventarios' });
    });
    return { auditorias: aud.list, modelos, medicoes: med.list, afericoes, contagens };
  }, [aud.list, modelos, med.list, afe.list, inv.list, hist.list, filiais]);
  const prontas = aud.loaded && med.loaded && afe.loaded && inv.loaded && hist.loaded;
  // Integração automática só depois da primeira leitura do servidor (não decide com cache velho).
  const sincronizadas = !isSyncEnabled() || [auditoriasCol, medicoesCol, afericoesCol, coletaInvCol].every(c => c.pulledOnce);
  return { fontes, prontas, sincronizadas };
}

/** Unidade da filial inteira (a que recebe a avaliação automática). */
export const unidadeDaFilial = (unidades: Unidade[], filialId: string) =>
  unidades.find(u => u.filial_id === filialId && !u.area?.trim()) ?? unidades.find(u => u.id === idUnidadeDaFilial(filialId));

const ehAuto = (p?: Pontuacao) => !p || p.obs.startsWith('Automático');

/**
 * Aplica a avaliação na unidade: critérios calculados (os sem dados ficam como estavam), última revisão = última
 * auditoria (ou hoje), notas mensais das auditorias e a pontuação do mês da última auditoria no Filial Destaque
 * (sem sobrescrever uma pontuação lançada à mão).
 */
export function aplicarAvaliacao(u: Unidade, av: Avaliacao, fontes: Fontes, origem: string) {
  const atual = unidadesCol.get(u.id) ?? u;
  const crit = Object.fromEntries(CRITS.map(k => [k, av.crit[k] ?? atual[k]])) as Record<(typeof CRITS)[number], number>;
  const notas = { ...(atual.notas ?? {}) };
  fontes.auditorias.filter(a => a.filial_id === av.filialId && a.status === 'concluida' && !a.deleted_at && a.data >= av.de && a.data < av.ate)
    .sort((a, b) => a.data.localeCompare(b.data))
    .forEach(a => { const n = notaAuditoria(a); if (n !== null) notas[a.data.slice(0, 7)] = n; });
  const nova: Unidade = { ...atual, ...crit, notas, ultima_revisao: av.ultimaAuditoria ?? hojeISO() };
  salvarUnidade(nova);
  if (av.ultimaAuditoria && av.nota !== null && avaliada(nova)) {
    const periodo = av.ultimaAuditoria.slice(0, 7);
    const id = `${u.id}:${periodo}`;
    const existente = pontuacoesCol.get(id);
    if (ehAuto(existente)) {
      pontuacoesCol.put({ id, unidade_id: u.id, periodo, nota: notas[periodo] ?? av.nota, p: nova.p, c: nova.c, cx: nova.cx, pe: nova.pe, h: nova.h, planos: existente?.planos ?? 100, obs: `Automático: ${origem}` });
    }
  }
}

/**
 * Integração automática: quando uma filial tem auditoria concluída mais nova que a última revisão do mapa, o mapa
 * é recalculado com os 90 dias até ela (auditoria, contagens, tanques e aferições). Roda ao abrir o Mapa de Risco.
 */
export function useIntegracaoAutomatica(unidades: Unidade[], filiais: Filial[], fontes: Fontes, pronto: boolean, podeGravar: boolean) {
  const feitas = useRef(new Set<string>());
  useEffect(() => {
    if (!pronto || !podeGravar || ehSomenteLeitura()) return;
    filiais.forEach(f => {
      const u = unidadeDaFilial(unidades, f.id);
      if (!u) return;
      const ult = fontes.auditorias.filter(a => a.filial_id === f.id && a.status === 'concluida' && !a.deleted_at).sort((a, b) => b.data.localeCompare(a.data))[0];
      if (!ult || (u.ultima_revisao && u.ultima_revisao >= ult.data)) return;
      const chave = `${u.id}:${ult.id}`;
      if (feitas.current.has(chave)) return;
      feitas.current.add(chave);
      aplicarAvaliacao(u, avaliar(f.id, janela90(ult.data), fontes), fontes, `auditoria de ${ult.data.split('-').reverse().join('/')} + 90 dias de contagens, tanques e aferições`);
    });
  }, [pronto, podeGravar, unidades, filiais, fontes]);
}
