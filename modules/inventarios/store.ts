import { useCallback, useEffect, useMemo, useState } from 'react';
import { type Filial, useFiliais } from '../../lib/data';
import { supabase } from '../../lib/supabase';
import { Collection, combinedStatus, type SyncRow, useCollection } from '../../lib/sync';
import { dataBR, filialPorNumero, numeroDe, rotuloFilial } from '../../lib/util';
import { comSobraCaixa, inicioContagem, type Inventario as InventarioColeta, type ResumoCategoria, rotuloInv, valorSobraCaixa } from '../coleta/model';
import { inventariosCol as coletaInvCol } from '../coleta/store';

// Inventários de cada filial da rede: os importados de um sistema anterior (base histórica), os lançados à mão no app e
// os feitos no módulo Contagens (entram sozinhos quando o inventário é encerrado lá; aqui são só para ver).
// Hierarquia: Unidade (filial do cadastro) → Inventário (linhas por tipo, mesmo cau_id) → Resultado por categoria.
// Toda filial do cadastro aparece, mesmo sem inventário; inventários antigos sem filial ligada aparecem pelo nome
// que vieram (e são ligados à filial pelo número, quando dá).

type Valores = {
  sistema: number; contagem: number; faltas: number; sobras: number; resultado: number;
  faltas_rs: number; sobras_rs: number; resultado_rs: number; acuracia: number | null; eficiencia: number | null;
};
export type Inventario = SyncRow & Valores & {
  cau_id: number; descricao: string; tin_id: number | null; cfi_id: number | null; empresa: string; filial_id: string | null;
  agendamento: string; data: string | null; ativo: boolean; origem: 'historico' | 'manual' | 'contagem';
  /** Quem lançou no app (vazio na base histórica). */
  criado_por_nome?: string;
  /*
   * Só nas linhas vindas do módulo Contagens (origem 'contagem'; nunca gravadas em inv_inventarios): o inventário de lá,
   * o resultado por categoria do resumo e se o resumo é antigo (encerrado antes de guardar as quantidades).
   */
  contagem_id?: string; categorias_contagem?: ResumoCategoria[]; sem_quantidades?: boolean;
  /** Sobras de caixa autorizadas no inventário da Contagem (já descontadas das faltas em resultado_rs) e quem autorizou. */
  /** Sobras de caixa autorizadas (Contagens): descontadas só do resultado a preço de venda. */
  sobra_caixa_rs?: number; sobra_caixa_por?: string; resultado_venda_rs?: number | null; resultado_venda_final_rs?: number | null;
};
export type Categoria = SyncRow & Valores & {
  cau_id: number; empresa: string; classe: string; ativo: boolean; origem: 'historico' | 'manual';
  faltas_venda_rs: number | null; sobras_venda_rs: number | null; resultado_venda_rs: number | null;
};

/** Inventários: poucos milhares de linhas, ficam no aparelho e funcionam sem internet. */
export const inventariosCol = new Collection<Inventario>({ table: 'inv_inventarios', cadastro: true, storageKey: 'nevoeiro.inventarios.lista.v1' });

export type Unidade = {
  chave: string; nome: string; legado: string; filial?: Filial;
  inventarios: Inventario[]; contagem: number; inativos: number;
  sobraR: number; faltaR: number; resultadoR: number; sobraQ: number; faltaQ: number; ultima: string | null; ultimaTxt: string;
};

/** Unidade do inventário: filial do cadastro (escolhida no lançamento ou pelo número do nome antigo). */
export function chaveUnidade(inv: Inventario, filiais: Filial[]) {
  const f = (inv.filial_id && filiais.find(x => x.id === inv.filial_id)) || filialPorNumero(filiais, numeroDe(inv.empresa));
  return { chave: f ? `f:${f.id}` : `e:${inv.empresa || '—'}`, filial: f || undefined };
}

export const num = (v: unknown) => Number(v ?? 0) || 0;

/** Traz do servidor o histórico daqui e os inventários encerrados no módulo Contagens. */
export const sincronizarInventarios = () => Promise.all([inventariosCol.sync(), coletaInvCol.sync()]);

/**
 * Inventário encerrado no módulo Contagens como linha do histórico da filial (só leitura; o original continua lá).
 * Faltas em R$ ficam positivas, como no histórico (no resumo da Contagem elas são negativas).
 */
export function linhaDaContagem(i: InventarioColeta, filiais: Filial[]): Inventario | null {
  const r = i.resumo;
  if (i.status !== 'encerrado' || !i.encerrado_em || !r) return null;
  const positivo = (v: number | null | undefined) => (v === null || v === undefined ? null : Math.abs(v));
  const inicio = inicioContagem(i);
  return {
    id: `ce:${i.id}`, cau_id: 0, descricao: rotuloInv(i), tin_id: null, cfi_id: null,
    empresa: filiais.find(f => f.id === i.filial_id)?.nome ?? '', filial_id: i.filial_id,
    agendamento: inicio ? `${dataBR(inicio)} ~ ${dataBR(i.encerrado_em)}` : dataBR(i.encerrado_em), data: i.encerrado_em.slice(0, 10),
    ativo: true, origem: 'contagem', criado_por_nome: i.criado_por_nome ?? undefined,
    sistema: r.sistema ?? 0, contagem: r.contagem ?? 0, faltas: r.faltas ?? 0, sobras: r.sobras ?? 0, resultado: r.resultado ?? 0,
    faltas_rs: positivo(r.faltas_rs) ?? 0, sobras_rs: r.sobras_rs ?? 0,
    // Resultado a custo: as sobras de caixa não entram (elas descontam só do preço de venda).
    resultado_rs: r.resultado_rs ?? 0,
    acuracia: r.acuracia, eficiencia: r.eficiencia,
    contagem_id: i.id, categorias_contagem: r.categorias, sem_quantidades: r.sistema === undefined,
    ...(valorSobraCaixa(i) ? {
      sobra_caixa_rs: valorSobraCaixa(i), sobra_caixa_por: i.sobra_caixa?.autorizado_por ?? '',
      resultado_venda_rs: r.resultado_venda_rs ?? null,
      resultado_venda_final_rs: r.resultado_venda_rs === null || r.resultado_venda_rs === undefined ? null : comSobraCaixa(r.resultado_venda_rs, i),
    } : {}),
  };
}
/** Chave de um inventário para contar quantos são (as linhas da base histórica de um inventário dividem o cau_id). */
const chaveContagem = (i: Inventario) => (i.origem === 'contagem' ? i.id : String(i.cau_id));

export function useInventarios() {
  const f = useFiliais();
  const snap = useCollection(inventariosCol);
  const ce = useCollection(coletaInvCol);
  /** Encerrados no módulo Contagens (quem não tem acesso às contagens não recebe nenhum: a lista fica vazia). */
  const daContagem = useMemo(() => ce.list.map(i => linhaDaContagem(i, f.filiais)).filter((x): x is Inventario => !!x), [ce.list, f.filiais]);
  const unidades = useMemo(() => {
    const mapa = new Map<string, Unidade>();
    [...snap.list, ...daContagem].forEach(inv => {
      const { chave, filial } = chaveUnidade(inv, f.filiais);
      let u = mapa.get(chave);
      if (!u) {
        u = { chave, filial, nome: filial ? rotuloFilial(filial) : inv.empresa || '—', legado: inv.empresa, inventarios: [], contagem: 0, inativos: 0, sobraR: 0, faltaR: 0, resultadoR: 0, sobraQ: 0, faltaQ: 0, ultima: null, ultimaTxt: '' };
        mapa.set(chave, u);
      }
      u.inventarios.push(inv);
      if (!inv.ativo) { u.inativos++; return; }
      u.sobraR += num(inv.sobras_rs); u.faltaR += num(inv.faltas_rs); u.resultadoR += num(inv.resultado_rs);
      u.sobraQ += num(inv.sobras); u.faltaQ += num(inv.faltas);
      if (inv.data && (!u.ultima || inv.data > u.ultima)) { u.ultima = inv.data; u.ultimaTxt = inv.agendamento; }
    });
    mapa.forEach(u => { u.contagem = new Set(u.inventarios.filter(i => i.ativo).map(chaveContagem)).size; });
    // Filiais do cadastro ainda sem inventário também aparecem (para lançar o primeiro).
    f.filiais.forEach(fl => {
      const chave = `f:${fl.id}`;
      if (!mapa.has(chave)) mapa.set(chave, { chave, filial: fl, nome: rotuloFilial(fl), legado: '', inventarios: [], contagem: 0, inativos: 0, sobraR: 0, faltaR: 0, resultadoR: 0, sobraQ: 0, faltaQ: 0, ultima: null, ultimaTxt: '' });
    });
    return [...mapa.values()].sort((a, b) => (a.filial ? 0 : 1) - (b.filial ? 0 : 1) || a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
  }, [snap.list, daContagem, f.filiais]);
  return { unidades, todos: snap.list, daContagem, filiais: f.filiais, loaded: snap.loaded && f.loaded && ce.loaded, status: combinedStatus([snap.status, f.status]) };
}

/* ---------- Categorias: buscadas no servidor quando o inventário é aberto ----------
   São milhares de linhas de detalhe; não cabem bem no armazenamento do aparelho. */
const cache = new Map<number, Categoria[]>();

export function useCategorias(cauId: number | null) {
  const [lista, setLista] = useState<Categoria[] | null>(cauId !== null ? cache.get(cauId) ?? null : null);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(false);
  const carregar = useCallback(async () => {
    if (cauId === null) return;
    if (!supabase) { setErro('O detalhamento por categoria fica no servidor: o app está em modo local.'); return; }
    setCarregando(true); setErro('');
    const { data, error } = await supabase.from('inv_categorias').select('*').eq('cau_id', cauId).is('deleted_at', null).order('id');
    setCarregando(false);
    if (error) { setErro(error.message.includes('fetch') ? 'Sem conexão com o servidor. Tente de novo com internet.' : error.message); return; }
    const rows = (data ?? []) as Categoria[];
    cache.set(cauId, rows);
    setLista(rows);
  }, [cauId]);
  useEffect(() => { void carregar(); }, [carregar]);

  const gravar = useCallback(async (row: Partial<Categoria> & { id: string }) => {
    if (!supabase) throw new Error('Sem servidor configurado.');
    const { updated_at: _u, ...rest } = row;
    const { error } = await supabase.from('inv_categorias').upsert(rest);
    if (error) throw new Error(error.message.includes('fetch') ? 'Sem conexão com o servidor. Tente de novo com internet.' : error.message);
    await carregar();
  }, [carregar]);
  return { lista, erro, carregando, recarregar: carregar, gravar };
}
