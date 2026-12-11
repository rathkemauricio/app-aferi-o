import { useEffect, useMemo } from 'react';
import { type Filial, ehCD } from '../../lib/data';
import { Collection, ehSomenteLeitura, type SyncRow, useCollection } from '../../lib/sync';
import { dataBR, isoDe } from '../../lib/util';
import { eventosCol, type Evento } from '../agenda/store';
import type { Fontes } from './integracao';
import { avaliada, type Classe, riscoDe, type Unidade } from './model';

// Plano do trimestre (apresentação "Planejamento de auditoria 2027"):
//  - Semana 1: cada filial recebe camada (A/B/C), tipo de visita (combinada ou simples) e porte (grande ou pequena).
//  - Toda filial tem inventário e SGI no trimestre; a camada soma visitas extras (A 3, B 2, C 1).
//  - Combinada: inventário, SGI e perdas no mesmo dia (só filial pequena). Grande: inventário de 2,5 dias, começa na
//    segunda ou na terça e termina até quinta.
//  - Segunda a quinta em campo (sem feriados); sexta é fechamento. O auditor marca cada visita num dia de campo.

export type Camada = 'A' | 'B' | 'C';
export const CAMADAS: Camada[] = ['A', 'B', 'C'];
export const COR_CAMADA: Record<Camada, string> = { A: '#d93a3a', B: '#d99a0b', C: '#16a36a' };
export const NOME_CAMADA: Record<Camada, string> = { A: 'risco alto', B: 'risco médio', C: 'risco baixo' };
export type TipoVisita = 'simples' | 'combinada';
export type Porte = 'pequena' | 'grande';
export type TipoItem = 'inventario' | 'sgi' | 'extra';

/** Uma visita do plano. `por` = conta que marcou a data (o evento vai para a Agenda dela). */
export type ItemPlano = {
  id: string; tipo: TipoItem; data: string | null;
  por?: string | null; por_nome?: string;
  /** Marcada como feita (no plano ou pelo "concluído" do evento na Agenda). */
  feito_em?: string | null;
  /** Último "concluído" da Agenda já copiado para o plano (desmarcar no plano não volta a marcar). */
  feito_visto?: string | null;
};
export type Bloqueio = { data: string; motivo: string };
export type Parametros = {
  auditores: number;
  extras: Record<Camada, number>;
  dias: { grande: number; pequena: number; sgi: number };
  /** Dias sem campo além dos feriados nacionais (feriado municipal, férias, treinamento). */
  bloqueados: Bloqueio[];
};
export type LinhaPlano = SyncRow & {
  ano: number; trimestre: number; filial_id: string | null;
  camada_mapa: Camada | null; camada: Camada | null; sobe: boolean; motivo: string;
  tipo: TipoVisita; porte: Porte; visitas: ItemPlano[]; parametros: Parametros | null;
};

export const PARAMETROS_PADRAO: Parametros = { auditores: 1, extras: { A: 3, B: 2, C: 1 }, dias: { grande: 2.5, pequena: 1, sgi: 1 }, bloqueados: [] };
export const MOTIVOS_SOBE = ['Plano de ação reincidente', 'Rotatividade recorrente'];

export const planoCol = new Collection<LinhaPlano>({ table: 'rm_plano_trimestre', cadastro: true, storageKey: 'nevoeiro.riscos.plano-trimestre.v1' });
export const usePlanoLinhas = () => {
  useEffect(() => { void planoCol.sync().catch(() => undefined); }, []);
  return useCollection(planoCol);
};

/* ---------- Trimestre ---------- */
export type Tri = { ano: number; t: number };
export const chaveTri = ({ ano, t }: Tri) => `${ano}T${t}`;
export const idLinha = (tri: Tri, filialId: string) => `${chaveTri(tri)}:${filialId}`;
export const rotuloTri = ({ ano, t }: Tri) => `${t}º trimestre de ${ano}`;
export const curtoTri = ({ ano, t }: Tri) => `${t}º tri ${ano}`;
export const triDe = (iso: string): Tri => ({ ano: Number(iso.slice(0, 4)), t: Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1 });
export const proximoTri = ({ ano, t }: Tri, passo = 1): Tri => { const n = ano * 4 + (t - 1) + passo; return { ano: Math.floor(n / 4), t: (n % 4) + 1 }; };
export const limitesTri = ({ ano, t }: Tri) => ({ ini: isoDe(new Date(ano, (t - 1) * 3, 1)), fim: isoDe(new Date(ano, t * 3, 0)) });
/** Trimestre que abre na tela: o atual, ou o próximo quando já se está no último mês (semana do balanço e da classificação). */
export function triInicial(hoje: string): Tri {
  const tri = triDe(hoje);
  return Number(hoje.slice(5, 7)) % 3 === 0 ? proximoTri(tri) : tri;
}

const dataDe = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const somaDias = (iso: string, n: number) => { const d = dataDe(iso); d.setDate(d.getDate() + n); return isoDe(d); };
export const diaSemana = (iso: string) => dataDe(iso).getDay();
export const NOME_DIA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
export const CURTO_DIA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
export const diaCurto = (iso: string) => `${CURTO_DIA[diaSemana(iso)]} ${dataBR(iso).slice(0, 5)}`;

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher). */
function pascoa(ano: number) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return isoDe(new Date(ano, mes - 1, dia));
}
/** Feriados nacionais e pontos facultativos de Carnaval e Corpus Christi (como na apresentação). Municipais: em "dias bloqueados". */
export function feriados(ano: number): Map<string, string> {
  const p = pascoa(ano);
  const fixos: [string, string][] = [
    ['01-01', 'Confraternização'], ['04-21', 'Tiradentes'], ['05-01', 'Dia do Trabalho'], ['09-07', 'Independência'],
    ['10-12', 'Nossa Senhora Aparecida'], ['11-02', 'Finados'], ['11-15', 'Proclamação da República'],
    ['11-20', 'Consciência Negra'], ['12-25', 'Natal'],
  ];
  const m = new Map<string, string>(fixos.map(([md, n]) => [`${ano}-${md}`, n]));
  m.set(somaDias(p, -48), 'Carnaval'); m.set(somaDias(p, -47), 'Carnaval');
  m.set(somaDias(p, -2), 'Sexta-feira Santa'); m.set(somaDias(p, 60), 'Corpus Christi');
  return m;
}

export type Dia = { iso: string; dentro: boolean; dow: number; feriado: string | null; bloqueio: string | null; campo: boolean };
export type Semana = { n: number; dias: Dia[] };
/** Semanas do trimestre (segunda a sexta), com o que é dia de campo (segunda a quinta, dentro do trimestre, sem feriado). */
export function semanasDoTri(tri: Tri, par: Parametros): Semana[] {
  const { ini, fim } = limitesTri(tri);
  const fer = new Map([...feriados(tri.ano), ...feriados(tri.ano + 1)]);
  const bloq = new Map(par.bloqueados.map(b => [b.data, b.motivo || 'Dia bloqueado']));
  const semanas: Semana[] = [];
  let seg = somaDias(ini, -((diaSemana(ini) + 6) % 7));
  for (; seg <= fim; seg = somaDias(seg, 7)) {
    const dias = Array.from({ length: 5 }, (_, i) => {
      const iso = somaDias(seg, i), dentro = iso >= ini && iso <= fim, dow = i + 1;
      const feriado = fer.get(iso) ?? null, bloqueio = bloq.get(iso) ?? null;
      return { iso, dentro, dow, feriado, bloqueio, campo: dentro && dow <= 4 && !feriado && !bloqueio };
    });
    // Semana que só tem a sexta dentro do trimestre (ex.: 1º de janeiro) não conta como semana do plano.
    if (dias.some(d => d.dentro && d.dow <= 4)) semanas.push({ n: semanas.length + 1, dias });
  }
  return semanas;
}

/* ---------- Camada ---------- */
const CAMADA_DA_CLASSE: Record<Classe, Camada> = { 'Risco Alto': 'A', 'Risco Médio': 'B', 'Risco Baixo': 'C' };
/** Camada pela classe do Mapa de Risco: a pior entre as unidades avaliadas da filial (nulo = sem avaliação). */
export function camadaDoMapa(unidades: Unidade[], filialId: string): Camada | null {
  const cls = unidades.filter(u => u.filial_id === filialId && avaliada(u)).map(u => CAMADA_DA_CLASSE[riscoDe(u).cl]);
  return cls.length ? [...cls].sort()[0] : null;
}
export const subir = (c: Camada): Camada => (c === 'C' ? 'B' : 'A');
export const camadaEfetiva = (l: Pick<LinhaPlano, 'camada' | 'camada_mapa' | 'sobe'>): Camada => {
  const base = l.camada ?? l.camada_mapa ?? 'C';
  return l.sobe ? subir(base) : base;
};

/* ---------- Visitas da filial ---------- */
export const diasItem = (tipo: TipoItem, l: Pick<LinhaPlano, 'porte'>, par: Parametros) =>
  tipo === 'inventario' ? (l.porte === 'grande' ? par.dias.grande : par.dias.pequena) : tipo === 'sgi' ? par.dias.sgi : 1;
export const tituloItem = (tipo: TipoItem, l: Pick<LinhaPlano, 'tipo'>) =>
  tipo === 'inventario' ? (l.tipo === 'combinada' ? 'Inventário + SGI + perdas' : 'Inventário') : tipo === 'sgi' ? 'SGI' : 'Visita extra';
export const descricaoItem = (tipo: TipoItem, l: Pick<LinhaPlano, 'tipo'>) =>
  tipo === 'extra' ? 'Prevenção de perdas e revisão de inventário e de planos de ação.'
    : tipo === 'sgi' ? 'Auditoria do SGI.'
      : l.tipo === 'combinada' ? 'Inventário, SGI e perdas no mesmo dia.' : 'Contagem de estoque (termina até quinta).';

/** Visitas que a classificação pede: inventário, SGI (fora da combinada) e as extras da camada. Mantém as já marcadas. */
export function ajustarVisitas(l: Pick<LinhaPlano, 'tipo' | 'camada' | 'camada_mapa' | 'sobe' | 'visitas'>, par: Parametros): ItemPlano[] {
  const pede: Record<TipoItem, number> = { inventario: 1, sgi: l.tipo === 'combinada' ? 0 : 1, extra: Math.max(0, Math.round(par.extras[camadaEfetiva(l)] ?? 0)) };
  const out: ItemPlano[] = [];
  (['inventario', 'sgi', 'extra'] as TipoItem[]).forEach(tipo => {
    // As marcadas e as feitas ficam primeiro: se a camada baixar, saem as que ainda não têm data.
    const atuais = l.visitas.filter(v => v.tipo === tipo).sort((a, b) => Number(!!b.feito_em) - Number(!!a.feito_em) || Number(!!b.data) - Number(!!a.data));
    const usados = new Set(atuais.map(v => v.id));
    for (let i = 0; i < pede[tipo]; i++) {
      if (atuais[i]) { out.push(atuais[i]); continue; }
      let n = 0; while (usados.has(`${tipo}-${n}`)) n++;
      usados.add(`${tipo}-${n}`);
      out.push({ id: `${tipo}-${n}`, tipo, data: null });
    }
  });
  return out;
}

/** Linha gravada ou a sugerida (filial ainda não classificada neste trimestre: herda tipo/porte do trimestre anterior). */
export function linhaDaFilial(f: Filial, tri: Tri, gravadas: Map<string, LinhaPlano>, todas: LinhaPlano[], unidades: Unidade[], par: Parametros): { linha: LinhaPlano; gravada: boolean } {
  const id = idLinha(tri, f.id);
  const g = gravadas.get(id);
  if (g) return { linha: { ...g, visitas: ajustarVisitas(g, par) }, gravada: true };
  const chave = tri.ano * 4 + tri.t;
  const anterior = todas.filter(x => x.filial_id === f.id && !x.deleted_at && x.ano * 4 + x.trimestre < chave)
    .sort((a, b) => (b.ano * 4 + b.trimestre) - (a.ano * 4 + a.trimestre))[0];
  const porte: Porte = anterior?.porte ?? (ehCD(f) ? 'grande' : 'pequena');
  const base: LinhaPlano = {
    id, ano: tri.ano, trimestre: tri.t, filial_id: f.id, camada_mapa: camadaDoMapa(unidades, f.id), camada: null,
    sobe: false, motivo: '', tipo: porte === 'grande' ? 'simples' : anterior?.tipo ?? 'simples', porte, visitas: [], parametros: null,
  };
  return { linha: { ...base, visitas: ajustarVisitas(base, par) }, gravada: false };
}

/** Grava a linha com as visitas ajustadas à classificação (grande nunca é combinada). */
export function salvarLinha(l: LinhaPlano, par: Parametros) {
  const tipo: TipoVisita = l.porte === 'grande' ? 'simples' : l.tipo;
  const linha = { ...l, tipo };
  planoCol.put({ ...linha, visitas: ajustarVisitas(linha, par) });
}
export function salvarParametros(tri: Tri, par: Parametros) {
  const atual = planoCol.get(chaveTri(tri));
  planoCol.put({
    ...(atual ?? { id: chaveTri(tri), ano: tri.ano, trimestre: tri.t, filial_id: null, camada_mapa: null, camada: null, sobe: false, motivo: '', tipo: 'simples', porte: 'pequena', visitas: [] }),
    parametros: par,
  });
}
export function parametrosDo(tri: Tri, linhas: LinhaPlano[]): Parametros {
  const p = linhas.find(x => x.id === chaveTri(tri) && !x.deleted_at)?.parametros;
  return p ? { ...PARAMETROS_PADRAO, ...p, extras: { ...PARAMETROS_PADRAO.extras, ...p.extras }, dias: { ...PARAMETROS_PADRAO.dias, ...p.dias }, bloqueados: p.bloqueados ?? [] } : PARAMETROS_PADRAO;
}

/* ---------- Dias ocupados e marcação ---------- */
/** Dias corridos que a visita ocupa a partir do início, com a carga de cada dia (2,5 = 1 + 1 + 0,5). */
export function ocupacao(inicio: string, dias: number) {
  const n = Math.max(1, Math.ceil(dias - 1e-9));
  return Array.from({ length: n }, (_, k) => ({ iso: somaDias(inicio, k), carga: Math.min(1, dias - k) }));
}
/** Pode começar neste dia: todos os dias ocupados são de campo, na mesma semana (até quinta). */
export function inicioValido(inicio: string, dias: number, campo: Set<string>) {
  return ocupacao(inicio, dias).every(o => campo.has(o.iso) && diaSemana(o.iso) >= 1 && diaSemana(o.iso) <= 4);
}

export type VisitaPlano = { linha: LinhaPlano; item: ItemPlano; filial: Filial; camada: Camada; dias: number; titulo: string };

/* ---------- Capacidade ---------- */
export function capacidade(visitas: VisitaPlano[], semanas: Semana[], par: Parametros) {
  const diasCampo = semanas.reduce((n, s) => n + s.dias.filter(d => d.campo).length, 0);
  const soma = (f: (v: VisitaPlano) => boolean) => visitas.filter(f).reduce((n, v) => n + v.dias, 0);
  const obrigatorio = soma(v => v.item.tipo !== 'extra');
  const extras = soma(v => v.item.tipo === 'extra');
  const total = obrigatorio + extras;
  const cap = diasCampo * Math.max(0, par.auditores);
  return {
    diasCampo, cap, obrigatorio, extras, total, saldo: cap - total,
    marcados: soma(v => !!v.item.data), aMarcar: visitas.filter(v => !v.item.data).length,
    auditoresNecessarios: diasCampo ? Math.ceil(total / diasCampo) : 0,
  };
}

/* ---------- Balanço ---------- */
export function balancoFilial(l: LinhaPlano, tri: Tri, fontes: Fontes | null) {
  const { ini, fim } = limitesTri(tri);
  const fid = l.filial_id!;
  const noTri = (d: string | null | undefined) => !!d && d.slice(0, 10) >= ini && d.slice(0, 10) <= fim;
  const invAuto = !!fontes?.contagens.some(c => c.filialId === fid && noTri(c.data));
  const sgiAuto = !!fontes?.auditorias.some(a => a.filial_id === fid && a.status === 'concluida' && !a.deleted_at && noTri(a.data));
  const inv = l.visitas.find(v => v.tipo === 'inventario');
  const sgi = l.visitas.find(v => v.tipo === 'sgi');
  const invFeito = invAuto || !!inv?.feito_em;
  const sgiFeito = sgiAuto || (l.tipo === 'combinada' ? !!inv?.feito_em : !!sgi?.feito_em);
  const feito = (v: ItemPlano) => !!v.feito_em || (v.tipo === 'inventario' && invFeito) || (v.tipo === 'sgi' && sgiFeito);
  const planejadas = l.visitas.length;
  const realizadas = l.visitas.filter(feito).length;
  const cob = planejadas ? realizadas / planejadas : 1;
  const camada = camadaEfetiva(l);
  const atencao: string[] = [];
  if (!invFeito) atencao.push('inventário em falta');
  if (!sgiFeito) atencao.push('SGI em falta');
  if (cob < 1 && camada !== 'C') atencao.push('visitas abaixo do plano');
  if (l.sobe && l.motivo) atencao.push(l.motivo.toLowerCase());
  const status: { texto: string; cor: string } = !invFeito ? { texto: 'Inventário em falta', cor: '#d93a3a' }
    : !sgiFeito ? { texto: 'SGI em falta', cor: '#d93a3a' }
      : cob < 1 ? { texto: 'Abaixo do plano', cor: '#d99a0b' } : { texto: 'Em dia', cor: '#16a36a' };
  return { invFeito, sgiFeito, invAuto, sgiAuto, planejadas, realizadas, cob, camada, atencao, status, feito };
}

/* ---------- Espelho na Agenda ---------- */
// Cada visita com data vira um evento na Agenda de quem marcou ('pl:<linha>:<visita>:<conta>'). Ao abrir a aba, os
// eventos da conta são acertados com o plano (data, título, filial) e o "concluído" da Agenda marca a visita como feita.
const prefixo = (uid: string) => `:${uid}`;
export const idEvento = (l: LinhaPlano, it: ItemPlano, uid: string) => `pl:${l.id}:${it.id}${prefixo(uid)}`;

export function useEspelhoAgenda(visitas: VisitaPlano[], uid: string | null, ativo: boolean, tri: Tri) {
  const ev = useCollection(eventosCol);
  useEffect(() => { if (ativo) void eventosCol.sync().catch(() => undefined); }, [ativo]);
  useEffect(() => {
    if (!ativo || !uid || !ev.loaded || ehSomenteLeitura()) return;
    const meus = new Map(ev.list.filter(e => e.id.startsWith('pl:') && e.id.endsWith(prefixo(uid)) && !e.deleted_at).map(e => [e.id, e]));
    const desejados = new Set<string>();
    const marcarFeito: { l: LinhaPlano; it: ItemPlano; em: string }[] = [];
    visitas.forEach(v => {
      if (!v.item.data || v.item.por !== uid) return;
      const id = idEvento(v.linha, v.item, uid);
      desejados.add(id);
      const oc = ocupacao(v.item.data, v.dias);
      const campos = {
        titulo: `${v.titulo} · ${v.filial.codigo} ${v.filial.nome}`.trim(),
        descricao: `Plano do ${rotuloTri(tri)} · Camada ${v.camada}. ${descricaoItem(v.item.tipo, v.linha)}`,
        data: v.item.data, data_fim: oc.length > 1 ? oc[oc.length - 1].iso : null, filial_id: v.filial.id,
      };
      const atual = meus.get(id);
      if (!atual) {
        eventosCol.put({ id, local: '', hora_inicio: null, hora_fim: null, origem: 'app', google_id: null, google_pendente: true, concluido_em: v.item.feito_em ?? null, ...campos } as Evento);
        return;
      }
      if (atual.titulo !== campos.titulo || atual.descricao !== campos.descricao || atual.data !== campos.data || (atual.data_fim ?? null) !== campos.data_fim || atual.filial_id !== campos.filial_id) {
        eventosCol.put({ ...atual, ...campos, google_pendente: true });
      }
      if (atual.concluido_em && !v.item.feito_em && v.item.feito_visto !== atual.concluido_em) marcarFeito.push({ l: v.linha, it: v.item, em: atual.concluido_em });
    });
    // Visitas só deste trimestre: eventos de outros trimestres ficam como estão.
    meus.forEach((e, id) => { if (!desejados.has(id) && id.startsWith(`pl:${chaveTri(tri)}:`)) eventosCol.put({ ...e, google_pendente: true, deleted_at: new Date().toISOString() }); });
    marcarFeito.forEach(({ l, it, em }) => {
      const atual = planoCol.get(l.id);
      if (!atual) return;
      planoCol.put({ ...atual, visitas: atual.visitas.map(x => (x.id === it.id ? { ...x, feito_em: em, feito_visto: em } : x)) });
    });
  }, [visitas, uid, ativo, ev.loaded, ev.list, tri]);
}

/** Marca/desmarca a visita como feita no plano e no evento da Agenda de quem a marcou (se for esta conta). */
export function alternarFeito(l: LinhaPlano, it: ItemPlano, uid: string | null, par: Parametros) {
  const em = it.feito_em ? null : new Date().toISOString();
  const base = baseDe(l, par);
  planoCol.put({ ...base, visitas: base.visitas.map(x => (x.id === it.id ? { ...x, feito_em: em } : x)) });
  if (uid && it.por === uid) {
    const e = eventosCol.get(idEvento(l, it, uid));
    if (e && !e.deleted_at) eventosCol.put({ ...e, concluido_em: em });
  }
}
/** Linha gravada (com as visitas ajustadas) ou, se ainda não foi gravada, a sugerida da tela. */
function baseDe(l: LinhaPlano, par: Parametros): LinhaPlano {
  const atual = planoCol.get(l.id);
  return atual ? { ...atual, visitas: ajustarVisitas(atual, par) } : l;
}

/** Marca (ou tira) a data da visita. */
export function marcarData(l: LinhaPlano, it: ItemPlano, data: string | null, uid: string | null, nome: string, par: Parametros) {
  const base = baseDe(l, par);
  const visitas = base.visitas.map(x => (x.id === it.id ? { ...x, data, por: data ? uid : null, por_nome: data ? nome : '' } : x));
  planoCol.put({ ...base, visitas });
}

/** Linhas das filiais do trimestre, prontas para a tela. */
export function useLinhasTri(filiais: Filial[], tri: Tri, unidades: Unidade[], todas: LinhaPlano[], par: Parametros) {
  return useMemo(() => {
    const gravadas = new Map(todas.filter(x => !x.deleted_at && x.filial_id).map(x => [x.id, x]));
    return filiais.map(f => ({ filial: f, ...linhaDaFilial(f, tri, gravadas, todas, unidades, par) }));
  }, [filiais, tri, unidades, todas, par]);
}
