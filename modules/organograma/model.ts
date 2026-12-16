import { useEffect, useMemo } from 'react';
import { Collection, combinedStatus, type SyncRow, useCollection } from '../../lib/sync';

// Organograma (pedido do usuário em 11/12/2026, a partir da página "Organograma 3D - Nevoeiro"): cada cargo ou setor
// é um registro com o superior em `pai_id`. Topo = Direção; nível 1 = áreas (cada uma com a sua cor, herdada pela
// equipe abaixo). Todos com o módulo leem; só o administrador da rede altera (o banco garante).

export type Indicador = { titulo: string; descricao: string };
export type Cargo = SyncRow & {
  pai_id: string | null; nome: string; tipo: string; proposito: string;
  atividades: string[]; indicadores: Indicador[]; observacoes: string;
  ocupante: string; pessoas: string; cor: string | null; ordem: number;
};

export const cargosCol = new Collection<Cargo>({ table: 'org_cargos', cadastro: true, storageKey: 'nevoeiro.organograma.cargos.v1' });

export const PALETA = ['#4aa3ff', '#3ecf8e', '#ff7a59', '#a78bfa', '#f06292', '#22c1c3', '#f2994a', '#9bdc5a', '#e8a33d', '#ff6b9d'];
export const COR_TOPO = '#f2c14e';
export const TIPOS = ['Direção', 'Diretoria', 'Gerência', 'Setor', 'Equipe', 'Cargo', 'Terceiro', 'Jovem Aprendiz', 'Estagiário'];

/** Cargo com a posição na árvore (nível, área, cor herdada, filhos). */
export type No = Cargo & { nivel: number; area: string; corFinal: string; filhos: No[]; pai: No | null; folhas: number };
export type Arvore = { raiz: No | null; nos: No[]; porId: Map<string, No>; nivelMax: number };

/**
 * Monta a árvore. Cargo sem superior (ou com superior excluído) além do topo fica abaixo da Direção, para não sumir.
 * Ciclo (A → B → A, por edição simultânea) é quebrado no primeiro repetido.
 */
export function montarArvore(cargos: Cargo[]): Arvore {
  const vivos = cargos.filter(c => !c.deleted_at).sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, 'pt-BR'));
  const porId = new Map<string, No>(vivos.map(c => [c.id, { ...c, nivel: 0, area: '', corFinal: c.cor || PALETA[0], filhos: [], pai: null, folhas: 1 }]));
  const raiz = [...porId.values()].find(n => !n.pai_id || !porId.has(n.pai_id)) ?? null;
  if (!raiz) return { raiz: null, nos: [], porId, nivelMax: 0 };
  porId.forEach(n => {
    if (n === raiz) return;
    const pai = n.pai_id && n.pai_id !== n.id ? porId.get(n.pai_id) : undefined;
    const p = pai ?? raiz;
    n.pai = p; p.filhos.push(n);
  });
  const nos: No[] = [];
  const visitados = new Set<string>();
  let nivelMax = 0;
  const andar = (n: No, nivel: number, area: string, cor: string) => {
    if (visitados.has(n.id)) return;
    visitados.add(n.id); nos.push(n);
    n.nivel = nivel; nivelMax = Math.max(nivelMax, nivel);
    if (nivel === 0) { n.area = n.id; n.corFinal = n.cor || COR_TOPO; }
    else if (nivel === 1) { n.area = n.id; n.corFinal = n.cor || PALETA[(raiz.filhos.indexOf(n) + PALETA.length) % PALETA.length]; }
    else { n.area = area; n.corFinal = cor; }
    n.filhos = n.filhos.filter(f => !visitados.has(f.id));
    n.filhos.forEach(f => andar(f, nivel + 1, n.area, n.corFinal));
  };
  andar(raiz, 0, '', COR_TOPO);
  // Ciclo: o que não foi alcançado fica abaixo do topo.
  porId.forEach(n => { if (!visitados.has(n.id)) { n.pai = raiz; raiz.filhos.push(n); andar(n, 1, n.id, n.cor || PALETA[0]); } });
  const contar = (n: No): number => (n.folhas = n.filhos.length ? n.filhos.reduce((s, f) => s + contar(f), 0) : 1);
  contar(raiz);
  return { raiz, nos, porId, nivelMax };
}

/** Nome da área (nível 1) do cargo. */
export function nomeArea(n: No) { let x: No | null = n; while (x && x.nivel > 1) x = x.pai; return x && x.nivel === 1 ? x.nome : 'Direção'; }
/** O cargo e todos abaixo dele. */
export function descendentes(n: No, s = new Set<string>()) { s.add(n.id); n.filhos.forEach(f => descendentes(f, s)); return s; }
/** Do cargo até o topo. */
export function caminho(n: No) { const a: No[] = []; let x: No | null = n; while (x) { a.push(x); x = x.pai; } return a; }
export const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const novoIdCargo = () => `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export function useOrganograma() {
  useEffect(() => { void cargosCol.sync().catch(() => undefined); }, []);
  const c = useCollection(cargosCol);
  const arvore = useMemo(() => montarArvore(c.list), [c.list]);
  return { cargos: c.list, arvore, loaded: c.loaded, status: combinedStatus([c.status]) };
}

/**
 * Só as colunas de org_cargos. A edição recebe o nó da árvore (No), que traz pai/filhos (referência circular) e
 * nivel/area/corFinal/folhas: mandados ao servidor, o envio falhava e a alteração se perdia ao recarregar.
 */
function soColunas(c: Cargo): Cargo {
  return {
    id: c.id, pai_id: c.pai_id ?? null, nome: c.nome, tipo: c.tipo ?? '', proposito: c.proposito ?? '',
    atividades: [...(c.atividades ?? [])], indicadores: (c.indicadores ?? []).map(i => ({ titulo: i.titulo, descricao: i.descricao })),
    observacoes: c.observacoes ?? '', ocupante: c.ocupante ?? '', pessoas: c.pessoas ?? '', cor: c.cor ?? null, ordem: c.ordem ?? 0,
    deleted_at: c.deleted_at ?? null, ...(c.updated_at ? { updated_at: c.updated_at } : {}),
  };
}

export function salvarCargo(c: Cargo) { cargosCol.put(soColunas({ ...c, nome: c.nome.trim() || 'Sem nome' })); }
/**
 * Exclui o cargo e toda a equipe abaixo dele (exclusão lógica). Pelo remove(): o put() da coleção sempre limpa
 * deleted_at, então gravar a linha com deleted_at preenchido não excluía nada.
 */
export function excluirCargo(n: No) { descendentes(n).forEach(id => cargosCol.remove(id)); }
