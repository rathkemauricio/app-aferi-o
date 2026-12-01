import { type Auditoria, catalogoDa, type ItemAuditoria, MODELO_PADRAO, type ModeloChecklist, REQUISITOS } from '../auditoria/model';
import { resumo as resumoMedicao, type Medicao } from '../tanques/model';
import { type Classe, type Crit, CRITS, risco } from './model';

/*
 * Avaliações periódicas (trimestral, semestral e anual) e integração automática do Mapa de Risco.
 *
 * Cada critério da matriz (1 = risco baixo … 5 = risco alto) é calculado a partir dos módulos:
 *   Produtos (p)      ← Contagens (eficiência dos inventários encerrados) + requisitos da auditoria ligados a Produtos
 *   Combustíveis (c)  ← Conferência de Estoque (sobra/falta % da venda) + Aferições (bicos não conformes)
 *                       + requisitos da auditoria ligados a Combustíveis
 *   Caixa (cx)        ← requisitos da auditoria ligados a Caixa / Valores
 *   Pessoas (pe)      ← requisitos da auditoria ligados a Pessoas e Gestão
 *   Histórico (h)     ← nota da auditoria, queda em relação à anterior, não conformidades reincidentes e
 *                       requisitos ligados ao Histórico (ex.: "NCs da última auditoria foram ajustadas?")
 * A nota 0–10 é a conformidade ponderada da auditoria (Conforme/Ponto positivo 1; Observação 0,75;
 * Melhoria 0,5; Não conforme 0; Não aplicável fica de fora).
 * Cada requisito da auditoria é ligado a um critério: pelo que foi escolhido no modelo de checklist, pelo
 * mapeamento do checklist padrão ou, em modelos próprios sem escolha, pelas palavras do requisito.
 */

/* ---------- Períodos ---------- */
export type TipoPeriodo = 'trimestral' | 'semestral' | 'anual';
export const TIPOS: { id: TipoPeriodo; rotulo: string }[] = [
  { id: 'trimestral', rotulo: 'Trimestral' }, { id: 'semestral', rotulo: 'Semestral' }, { id: 'anual', rotulo: 'Anual' },
];
/** Chave do período: '2026-T1', '2026-S2' ou '2026'. */
export function periodoDe(dataIso: string, tipo: TipoPeriodo) {
  const ano = dataIso.slice(0, 4), mes = Number(dataIso.slice(5, 7)) || 1;
  return tipo === 'anual' ? ano : tipo === 'semestral' ? `${ano}-S${mes <= 6 ? 1 : 2}` : `${ano}-T${Math.ceil(mes / 3)}`;
}
const pad = (n: number) => String(n).padStart(2, '0');
/** Intervalo do período: de (inclusive) até (exclusive), em AAAA-MM-DD. */
export function intervalo(chave: string): { de: string; ate: string } {
  const ano = Number(chave.slice(0, 4));
  const m = chave.match(/-(T|S)(\d)$/);
  const meses = !m ? 12 : m[1] === 'T' ? 3 : 6;
  const ini = !m ? 1 : (Number(m[2]) - 1) * meses + 1;
  const fimMes = ini + meses; // mês seguinte ao fim
  return { de: `${ano}-${pad(ini)}-01`, ate: fimMes > 12 ? `${ano + 1}-01-01` : `${ano}-${pad(fimMes)}-01` };
}
export function rotuloPeriodo(chave: string, curto = false) {
  const m = chave.match(/^(\d{4})-(T|S)(\d)$/);
  if (!m) return chave;
  return m[2] === 'T' ? (curto ? `${m[3]}T/${m[1].slice(2)}` : `${m[3]}º trimestre de ${m[1]}`) : (curto ? `${m[3]}S/${m[1].slice(2)}` : `${m[3]}º semestre de ${m[1]}`);
}
/** Períodos do ano (na ordem). */
export const periodosDoAno = (ano: number, tipo: TipoPeriodo) =>
  tipo === 'anual' ? [String(ano)] : tipo === 'semestral' ? [1, 2].map(s => `${ano}-S${s}`) : [1, 2, 3, 4].map(t => `${ano}-T${t}`);
/** Os n períodos até `ultimo` (inclusive), do mais antigo ao mais novo. */
export function periodosAte(ultimo: string, tipo: TipoPeriodo, n: number) {
  const ano = Number(ultimo.slice(0, 4));
  const todos = [ano - 3, ano - 2, ano - 1, ano].flatMap(a => periodosDoAno(a, tipo));
  const i = todos.indexOf(ultimo);
  return todos.slice(Math.max(0, i - n + 1), i + 1);
}
const dentro = (iso: string | null | undefined, r: { de: string; ate: string }) => !!iso && iso.slice(0, 10) >= r.de && iso.slice(0, 10) < r.ate;

/* ---------- Requisitos da auditoria → critérios do mapa ---------- */
/** 'g' = geral: entra só na nota da auditoria (documentação, estrutura, limpeza…). */
export type CritAud = Crit | 'g';
export const CRITS_AUD: CritAud[] = ['p', 'c', 'cx', 'pe', 'h', 'g'];
export const ROTULO_CRIT_AUD: Record<CritAud, string> = { p: 'Produtos', c: 'Combustíveis', cx: 'Caixa / Valores', pe: 'Pessoas e Gestão', h: 'Histórico', g: 'Geral (só nota)' };

/** Checklist padrão (53 requisitos, na ordem da planilha). */
const PADRAO: Record<number, CritAud> = {};
([['cx', [1, 2, 19, 50]], ['c', [3, 4, 5, 15, 44, 45, 48]], ['p', [6, 17, 18, 20, 22, 23, 24, 49]], ['pe', [27, 28, 29, 30, 31, 32, 33, 34, 51]], ['h', [52, 53]]] as [CritAud, number[]][])
  .forEach(([k, ns]) => ns.forEach(n => { PADRAO[n] = k; }));

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** Pelas palavras do requisito (modelos próprios sem critério escolhido). */
export function criterioPorTexto(texto: string): CritAud {
  const t = norm(texto);
  if (/auditoria interna|reincid|nao conformidades encontradas|ultima auditoria/.test(t)) return 'h';
  if (/fundo de caixa|fechamento.*caixa|caixa em operacao|desconto|sangria|cartao|dinheiro|\bpix\b|valores|cupom/.test(t) || (/\bcaixa\b/.test(t) && !/caixa separadora/.test(t))) return 'cx';
  if (/combust|tanque|drenag|aferi|\bbicos?\b|bomba|lacre|\banp\b|sump|descarga|diesel|arla|\blmc\b|mediç|medic/.test(t)) return 'c';
  if (/estoque|produto|validade|vencid|descart|avaria|mercadoria|contagem|inventar|embalag/.test(t)) return 'p';
  if (/colaborador|funcionar|uniforme|\bepi|treinament|folha ponto|escala|celular|equipe|jornada/.test(t)) return 'pe';
  return 'g';
}
/** Critério de um requisito do modelo (escolhido no modelo, do padrão ou pelas palavras). */
export function criterioDoRequisito(texto: string, escolhido?: string | null): CritAud {
  if (escolhido && (CRITS_AUD as string[]).includes(escolhido)) return escolhido as CritAud;
  const i = REQUISITOS.indexOf(texto);
  if (i >= 0) return PADRAO[i + 1] ?? 'g';
  return criterioPorTexto(texto);
}
/** Critério de um item de auditoria já feita (pelo modelo usado, quando ele ainda tem o requisito). */
export function criterioDoItem(item: ItemAuditoria & { criterio?: string }, a: Pick<Auditoria, 'modelo_id'>, modelos: ModeloChecklist[]): CritAud {
  if (item.criterio) return criterioDoRequisito(item.titulo, item.criterio);
  const m = modelos.find(x => x.id === (a.modelo_id || MODELO_PADRAO));
  const req = m?.requisitos.find(r => r.texto === item.titulo) as { criterio?: string } | undefined;
  return criterioDoRequisito(item.titulo, req?.criterio);
}

/* ---------- Escalas (indicador → nível 1–5) ---------- */
const faixa = (v: number, limites: number[], maiorMelhor: boolean) => {
  // limites em ordem do nível 1 ao 4; passou de todos = 5
  for (let i = 0; i < limites.length; i++) if (maiorMelhor ? v >= limites[i] : v <= limites[i]) return i + 1;
  return 5;
};
export const ESCALAS = {
  conformidade: { limites: [95, 85, 70, 50], txt: 'Conformidade dos requisitos: ≥95% = 1 · ≥85% = 2 · ≥70% = 3 · ≥50% = 4 · abaixo = 5' },
  eficiencia: { limites: [99.5, 99, 98, 96], txt: 'Eficiência do inventário: ≥99,5% = 1 · ≥99% = 2 · ≥98% = 3 · ≥96% = 4 · abaixo = 5' },
  tanques: { limites: [0.15, 0.3, 0.45, 0.6], txt: 'Sobra/falta dos tanques (% da venda, média sem sinal): ≤0,15% = 1 · ≤0,30% = 2 · ≤0,45% = 3 · ≤0,60% = 4 · acima = 5' },
  afericoes: { limites: [0, 5, 10, 20], txt: 'Bicos com não conformidade na aferição: 0% = 1 · ≤5% = 2 · ≤10% = 3 · ≤20% = 4 · acima = 5' },
  nota: { limites: [9, 8, 7, 5], txt: 'Histórico: nota ≥9 = 1 · ≥8 = 2 · ≥7 = 3 · ≥5 = 4 · abaixo = 5; +1 com 3 ou mais NCs reincidentes e +1 se a nota caiu mais de 1 ponto' },
};
const media = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const combinar = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? Math.min(5, Math.max(1, Math.round(media(v)!))) : null; };

/* ---------- Pontuação da auditoria ---------- */
function peso(status: string, a: Auditoria): number | null {
  if (!status || status === 'NA') return null;
  const cat = catalogoDa(a);
  const def = cat.def(status);
  if (status === 'C' || status === 'PP') return 1;
  if (status === 'OB') return 0.75;
  if (status === 'OM') return 0.5;
  if (status === 'NC') return 0;
  if (def && /aplic/i.test(def.nome)) return null; // "não aplicável" de modelos próprios
  return def?.acao ? 0.5 : 1;
}
/** Nota 0–10 da auditoria (conformidade ponderada dos itens avaliados). */
export function notaAuditoria(a: Auditoria) {
  const ps = a.itens.map(i => peso(i.status, a)).filter((x): x is number => x !== null);
  return ps.length ? Math.round((ps.reduce((s, x) => s + x, 0) / ps.length) * 100) / 10 : null;
}
const ncsDe = (a: Auditoria) => new Set(a.itens.filter(i => i.status === 'NC').map(i => i.titulo));

/* ---------- Dados de entrada (dos módulos) ---------- */
export type ResumoContagem = { filialId: string; data: string; eficiencia: number | null; faltasRs: number | null; origem: 'contagens' | 'inventarios' };
export type AfericaoResumo = { filialId: string; data: string; bicos: number; nc: number };
export type Fontes = {
  auditorias: Auditoria[]; modelos: ModeloChecklist[]; medicoes: Medicao[]; afericoes: AfericaoResumo[]; contagens: ResumoContagem[];
};

/* ---------- Avaliação de uma filial num intervalo ---------- */
export type Avaliacao = {
  filialId: string; de: string; ate: string;
  nota: number | null;
  crit: Record<Crit, number | null>;
  classe: Classe | null; total: number | null;
  /** Data da última auditoria concluída do intervalo. */
  ultimaAuditoria: string | null;
  det: {
    auditorias: { n: number; nota: number | null; porCrit: Record<CritAud, { pct: number | null; itens: number; nivel: number | null }>; reincidentes: number; anterior: number | null; notas: { data: string; nota: number | null }[] };
    contagens: { n: number; eficiencia: number | null; faltasRs: number; nivel: number | null };
    tanques: { n: number; pctMedio: number | null; pior: number | null; nivel: number | null };
    afericoes: { n: number; bicos: number; nc: number; pct: number | null; nivel: number | null };
  };
};

export function avaliar(filialId: string, r: { de: string; ate: string }, f: Fontes): Avaliacao {
  // Auditoria
  const auds = f.auditorias.filter(a => a.filial_id === filialId && a.status === 'concluida' && !a.deleted_at && dentro(a.data, r)).sort((a, b) => a.data.localeCompare(b.data));
  const porCrit = Object.fromEntries(CRITS_AUD.map(k => [k, { soma: 0, itens: 0 }])) as Record<CritAud, { soma: number; itens: number }>;
  auds.forEach(a => a.itens.forEach(i => {
    const p = peso(i.status, a);
    if (p === null) return;
    const k = criterioDoItem(i, a, f.modelos);
    porCrit[k].soma += p; porCrit[k].itens++;
  }));
  const pc = Object.fromEntries(CRITS_AUD.map(k => {
    const x = porCrit[k]; const pct = x.itens ? (x.soma / x.itens) * 100 : null;
    return [k, { pct, itens: x.itens, nivel: pct === null ? null : faixa(pct, ESCALAS.conformidade.limites, true) }];
  })) as Avaliacao['det']['auditorias']['porCrit'];
  const totItens = CRITS_AUD.reduce((s, k) => s + porCrit[k].itens, 0);
  const nota = totItens ? Math.round((CRITS_AUD.reduce((s, k) => s + porCrit[k].soma, 0) / totItens) * 100) / 10 : null;
  const ultima = auds[auds.length - 1];
  const anteriores = ultima ? f.auditorias.filter(a => a.filial_id === filialId && a.status === 'concluida' && !a.deleted_at && a.data < ultima.data).sort((a, b) => a.data.localeCompare(b.data)) : [];
  const ant = anteriores[anteriores.length - 1];
  const reinc = ultima && ant ? [...ncsDe(ultima)].filter(t => ncsDe(ant).has(t)).length : 0;
  const notaUlt = ultima ? notaAuditoria(ultima) : null, notaAnt = ant ? notaAuditoria(ant) : null;
  let nivelH: number | null = null;
  if (notaUlt !== null) {
    nivelH = faixa(notaUlt, ESCALAS.nota.limites, true);
    if (reinc >= 3) nivelH++;
    if (notaAnt !== null && notaUlt < notaAnt - 1) nivelH++;
    nivelH = Math.min(5, nivelH);
  }
  // Contagens
  const conts = f.contagens.filter(c => c.filialId === filialId && dentro(c.data, r));
  const efs = conts.map(c => c.eficiencia).filter((x): x is number => x !== null && Number.isFinite(x));
  const efMedia = media(efs);
  const nivelCont = efMedia === null ? null : faixa(efMedia, ESCALAS.eficiencia.limites, true);
  // Tanques
  const meds = f.medicoes.filter(m => m.filial_id === filialId && m.status === 'finalizada' && !m.deleted_at && dentro(m.data, r));
  const pcts = meds.map(m => resumoMedicao(m).geral.pct).filter((x): x is number => x !== null && Number.isFinite(x));
  const pctMedio = media(pcts.map(Math.abs));
  const nivelTq = pctMedio === null ? null : faixa(pctMedio, ESCALAS.tanques.limites, false);
  // Aferições
  const afs = f.afericoes.filter(a => a.filialId === filialId && dentro(a.data, r));
  const bicos = afs.reduce((s, a) => s + a.bicos, 0), nc = afs.reduce((s, a) => s + a.nc, 0);
  const pctNc = bicos ? (nc / bicos) * 100 : null;
  const nivelAf = pctNc === null ? null : faixa(pctNc, ESCALAS.afericoes.limites, false);

  const crit: Record<Crit, number | null> = {
    p: combinar([nivelCont, pc.p.nivel]),
    c: combinar([nivelTq, nivelAf, pc.c.nivel]),
    cx: pc.cx.nivel,
    pe: pc.pe.nivel,
    h: combinar([nivelH, pc.h.nivel]),
  };
  const completo = CRITS.every(k => crit[k] !== null);
  const rk = completo ? risco(crit.p!, crit.c!, crit.cx!, crit.pe!, crit.h!) : null;
  return {
    filialId, ...r, nota, crit, classe: rk?.cl ?? null, total: rk?.tot ?? null, ultimaAuditoria: ultima?.data ?? null,
    det: {
      auditorias: { n: auds.length, nota, porCrit: pc, reincidentes: reinc, anterior: notaAnt, notas: auds.map(a => ({ data: a.data, nota: notaAuditoria(a) })) },
      contagens: { n: conts.length, eficiencia: efMedia, faltasRs: conts.reduce((s, c) => s + (c.faltasRs ?? 0), 0), nivel: nivelCont },
      tanques: { n: meds.length, pctMedio, pior: pcts.length ? pcts.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a)) : null, nivel: nivelTq },
      afericoes: { n: afs.length, bicos, nc, pct: pctNc, nivel: nivelAf },
    },
  };
}
export const temDados = (a: Avaliacao) => a.det.auditorias.n + a.det.contagens.n + a.det.tanques.n + a.det.afericoes.n > 0;

/** Janela usada pela integração automática: os 90 dias até a data (inclusive). */
export function janela90(dataIso: string) {
  const d = new Date(`${dataIso}T12:00:00`);
  const ini = new Date(d); ini.setDate(ini.getDate() - 89);
  const fim = new Date(d); fim.setDate(fim.getDate() + 1);
  const iso = (x: Date) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  return { de: iso(ini), ate: iso(fim) };
}
