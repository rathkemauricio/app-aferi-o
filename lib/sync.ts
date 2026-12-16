import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { supabase } from './supabase';

/**
 * Coleção local-first sincronizada com uma tabela do Supabase.
 *
 * - Toda alteração é gravada primeiro no aparelho (funciona offline e sobrevive ao fechamento do app).
 * - Alterações entram numa fila de envio por registro; só as linhas alteradas são enviadas (upsert).
 * - Leitura incremental: busca apenas linhas com updated_at maior que o último valor recebido
 *   (o servidor define updated_at por gatilho, então o relógio do aparelho não interfere).
 * - Exclusão é lógica (deleted_at), para que outros aparelhos percebam a remoção na leitura incremental.
 *
 * Gravação no aparelho sem travar a tela (dez/2026): antes, cada alteração (cada bipe da contagem) regravava a coleção
 * inteira num valor só. Agora:
 * - Cópia completa em partes de até PARTE caracteres (o Android não lê de volta um valor acima de ~2 MB), na chave
 *   `${chave}#${geracao}.${i}`, com um índice na própria chave da coleção (geração, partes, cursor e fila de envio).
 * - Entre uma cópia completa e outra, só um diário com as linhas que mudaram (`${chave}~diario`), que vale apenas
 *   para a geração em que foi escrito. Quando o diário fica grande, sai uma cópia completa nova e ele recomeça.
 * - Gravações seguidas são juntadas (GRAVAR_DEPOIS) e feitas uma por vez, na ordem; ao ir para segundo plano ou
 *   fechar a página, o que estava esperando é gravado na hora.
 * - Formato antigo (um valor só com items/outbox) continua sendo lido e vira o novo na primeira gravação.
 */
export type SyncRow = { id: string; updated_at?: string; deleted_at?: string | null };
export type SyncStatus = 'local' | 'idle' | 'syncing' | 'ok' | 'error';

/** Formato antigo: tudo num valor só. */
type PersistidoV1<T> = { items: T[]; cursor: string | null; cursorId?: string | null; outbox: T[] };
/**
 * Índice da cópia completa. Fila de envio: `pendentes` são ids cuja linha a enviar é a mesma da lista;
 * `tumbas`, as que não estão na lista (exclusões ainda não enviadas), guardadas inteiras.
 */
type Indice<T> = { v: 2; geracao: number; partes: number; cursor: string | null; cursorId: string | null; pendentes: string[]; tumbas: T[] };
/** Diário: linhas que mudaram desde a cópia completa da mesma geração (null = saiu da lista) e o estado da fila. */
type Diario<T> = { geracao: number; mudou: [string, T | null][]; cursor: string | null; cursorId: string | null; pendentes: string[]; tumbas: T[] };
type Options = {
  table: string;
  storageKey: string;
  filter?: (q: any) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** Tabela sem coluna deleted_at (ex.: service_records): não envia esse campo. */
  softDelete?: boolean;
  /**
   * Cadastro da auditoria (tanques, tabelas, bombas, croqui, modelos…): a conta de filial só lê. As gravações dela
   * são ignoradas aqui (o banco também barra), para nada ficar preso na fila de envio do aparelho.
   */
  cadastro?: boolean;
};

const PAGE = 1000;
const FLUSH_DELAY = 1500;
/** Junta alterações seguidas (ex.: leituras do coletor) numa gravação só. */
const GRAVAR_DEPOIS = 400;
/** Acima disto o diário vira cópia completa (linhas alteradas / tamanho do texto). */
const DIARIO_MAX_LINHAS = 300;
const DIARIO_MAX_TEXTO = 400_000;
/** Tamanho de cada parte da cópia completa, em caracteres (texto acentuado pode ocupar até 3 bytes por caractere). */
const PARTE = 500_000;
/** Depois de uma cópia completa que falhou (armazenamento cheio), o diário segue sozinho por este tempo. */
const ESPERA_APOS_FALHA = 30_000;
let syncEnabled = false; // ligado pela casca quando há sessão com acesso
const registry: Collection<SyncRow>[] = [];

const chaveParte = (base: string, geracao: number, i: number) => `${base}#${geracao}.${i}`;
const chaveDiario = (base: string) => `${base}~diario`;
/** Chaves do aparelho que pertencem à coleção gravada em `base`. */
const ehDaColecao = (base: string, k: string) => k === base || k === chaveDiario(base) || k.startsWith(`${base}#`);
/** Corta o texto em partes sem separar um par substituto (emoji) entre duas delas. */
function fatiar(texto: string, tamanho: number) {
  const partes: string[] = [];
  for (let i = 0; i < texto.length;) {
    let fim = Math.min(texto.length, i + tamanho);
    const c = texto.charCodeAt(fim - 1);
    if (fim < texto.length && c >= 0xd800 && c <= 0xdbff) fim--;
    partes.push(texto.slice(i, fim));
    i = fim;
  }
  return partes;
}

export class Collection<T extends SyncRow> {
  private items = new Map<string, T>();
  private outbox = new Map<string, T>();
  private cursor: string | null = null;
  /** Desempate do cursor: várias linhas gravadas na mesma transação têm o mesmo updated_at. */
  private cursorId: string | null = null;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pulling: Promise<void> | null = null;
  /**
   * Muda a cada limpeza do cache (outra rede entrou no aparelho). Uma leitura que estava em andamento na hora da troca
   * descarta o que trouxe: senão gravaria linhas e o cursor da rede anterior, e a rede nova perderia os registros
   * mais antigos que esse cursor (foi o que fez as filiais sumirem ao entrar em outra rede, em 23/11/2026).
   */
  private epoca = 0;
  /**
   * Versão dos dados: muda quando a lista muda (ou na primeira leitura do servidor), não a cada troca de status.
   * Telas com useMemo([snap.list]) ou efeitos com [snap.version] não recalculam à toa a cada sincronização.
   */
  private version = 0;
  private listaSuja = true;
  private versaoNova = false;
  private snapshot: { list: T[]; version: number; loaded: boolean; status: SyncStatus; pending: number } =
    { list: [], version: 0, loaded: false, status: 'local', pending: 0 };
  loaded = false;
  status: SyncStatus = 'local';
  /** Verdadeiro depois da primeira leitura bem-sucedida do servidor nesta sessão. */
  pulledOnce = false;
  private loading: Promise<void>;

  /* Gravação no aparelho (ver o comentário do topo). */
  /** Geração e número de partes da cópia completa gravada. */
  private geracao = 0;
  private partes = 0;
  /** Sem cópia completa no formato novo ainda (coleção nova, formato antigo ou cache limpo): a próxima é completa. */
  private precisaCompleta = true;
  /** Linhas alteradas desde a cópia completa (vão no diário). */
  private mudadas = new Set<string>();
  /** Há algo ainda não gravado no aparelho. */
  private sujo = false;
  private timerGravar: ReturnType<typeof setTimeout> | null = null;
  /** Gravações uma por vez, na ordem. */
  private fila: Promise<void> = Promise.resolve();
  private completaFalhouEm = 0;

  constructor(private opts: Options) {
    this.loading = this.load();
    registry.push(this as unknown as Collection<SyncRow>);
    ouvirSaida();
  }

  /* ---------- Assinatura para React ---------- */
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getSnapshot = () => this.snapshot;
  private emit() {
    // A lista só é refeita quando as linhas mudaram: troca de status ("sincronizando" → "ok") mantém a mesma lista.
    if (this.listaSuja || this.versaoNova) this.version++;
    const list = this.listaSuja ? [...this.items.values()] : this.snapshot.list;
    this.listaSuja = false; this.versaoNova = false;
    this.snapshot = { list, version: this.version, loaded: this.loaded, status: this.status, pending: this.outbox.size };
    this.listeners.forEach(fn => fn());
    recalcularAtividade();
  }
  private setStatus(s: SyncStatus) { if (this.status !== s) { this.status = s; this.emit(); } }

  /* ---------- Persistência local ---------- */
  private async load() {
    const base = this.opts.storageKey;
    try {
      const raw = await AsyncStorage.getItem(base);
      if (raw) {
        const p = JSON.parse(raw) as PersistidoV1<T> | Indice<T>;
        if ('v' in p && p.v === 2) await this.lerV2(p);
        else {
          const v1 = p as PersistidoV1<T>;
          v1.items.forEach(i => this.items.set(i.id, i));
          v1.outbox.forEach(i => this.outbox.set(i.id, i));
          this.cursor = v1.cursor;
          this.cursorId = v1.cursorId ?? null;
          this.sujo = true; // passa para o formato novo
        }
      }
    } catch {
      // Cache corrompido: começa vazio e a leitura do servidor repõe.
      this.items.clear(); this.outbox.clear(); this.mudadas.clear(); this.cursor = null; this.cursorId = null;
      this.precisaCompleta = true; this.sujo = true;
    }
    this.loaded = true;
    this.listaSuja = true;
    this.emit();
    if (this.sujo) this.gravarDepois();
  }
  private async lerV2(ind: Indice<T>) {
    const base = this.opts.storageKey;
    const chaves = Array.from({ length: ind.partes }, (_, i) => chaveParte(base, ind.geracao, i));
    const pares = await AsyncStorage.multiGet([...chaves, chaveDiario(base)]);
    const textos = pares.slice(0, ind.partes).map(([, v]) => v);
    if (textos.some(t => t === null)) throw new Error('Parte do cache ausente.');
    const lista = ind.partes ? (JSON.parse(textos.join('')) as T[]) : [];
    lista.forEach(i => this.items.set(i.id, i));
    let { cursor, cursorId, pendentes, tumbas } = ind;
    const rawDiario = pares[ind.partes]?.[1];
    if (rawDiario) {
      const d = JSON.parse(rawDiario) as Diario<T>;
      if (d.geracao === ind.geracao) {
        // O diário é cumulativo: as linhas voltam para `mudadas` e seguem nos próximos diários.
        d.mudou.forEach(([id, v]) => { if (v) this.items.set(id, v); else this.items.delete(id); this.mudadas.add(id); });
        ({ cursor, cursorId, pendentes, tumbas } = d);
      }
    }
    this.cursor = cursor;
    this.cursorId = cursorId ?? null;
    pendentes.forEach(id => { const v = this.items.get(id); if (v) this.outbox.set(id, v); });
    tumbas.forEach(t => this.outbox.set(t.id, t));
    this.geracao = ind.geracao;
    this.partes = ind.partes;
    this.precisaCompleta = false;
  }
  whenLoaded() { return this.loading; }
  /** Chave do cache deste aparelho. */
  get chave() { return this.opts.storageKey; }
  /** A chave do aparelho é desta coleção (índice, partes ou diário)? */
  ehMinha(k: string) { return ehDaColecao(this.opts.storageKey, k); }

  /** Pede para gravar no aparelho; alterações seguidas viram uma gravação só. */
  private gravarDepois(ids?: Iterable<string>) {
    if (ids) for (const id of ids) this.mudadas.add(id);
    this.sujo = true;
    if (this.timerGravar) return;
    this.timerGravar = setTimeout(() => { this.timerGravar = null; void this.gravarJa(); }, GRAVAR_DEPOIS);
  }
  /** Grava agora o que estiver esperando (app indo para segundo plano, página fechando, troca de rede). */
  gravarJa(): Promise<void> {
    if (this.timerGravar) { clearTimeout(this.timerGravar); this.timerGravar = null; }
    if (!this.sujo) return this.fila;
    const tarefa = () => this.gravar();
    this.fila = this.fila.then(tarefa, tarefa);
    return this.fila;
  }
  /** Fila de envio no formato gravado: ids (mesma linha da lista) e exclusões inteiras. */
  private pendencias() {
    const pendentes: string[] = [], tumbas: T[] = [];
    this.outbox.forEach((v, id) => { if (this.items.get(id) === v) pendentes.push(id); else tumbas.push(v); });
    return { pendentes, tumbas };
  }
  private async gravar() {
    if (!this.sujo || !this.loaded) return;
    this.sujo = false;
    const { pendentes, tumbas } = this.pendencias();
    const aposFalha = Date.now() - this.completaFalhouEm < ESPERA_APOS_FALHA;
    if (!this.precisaCompleta && (aposFalha || this.mudadas.size <= DIARIO_MAX_LINHAS)) {
      const diario: Diario<T> = {
        geracao: this.geracao, mudou: [...this.mudadas].map((id): [string, T | null] => [id, this.items.get(id) ?? null]),
        cursor: this.cursor, cursorId: this.cursorId, pendentes, tumbas,
      };
      const texto = JSON.stringify(diario);
      if (aposFalha || texto.length <= DIARIO_MAX_TEXTO) {
        try { await AsyncStorage.setItem(chaveDiario(this.opts.storageKey), texto); } catch { this.sujo = true; }
        return;
      }
    }
    await this.gravarCompleta(pendentes, tumbas);
  }
  private async gravarCompleta(pendentes: string[], tumbas: T[]) {
    const base = this.opts.storageKey;
    const antes = { geracao: this.geracao, partes: this.partes, tinha: !this.precisaCompleta };
    const geracao = this.geracao + 1;
    const pedacos = fatiar(JSON.stringify([...this.items.values()]), PARTE);
    const indice: Indice<T> = { v: 2, geracao, partes: pedacos.length, cursor: this.cursor, cursorId: this.cursorId, pendentes, tumbas };
    // O que mudar enquanto grava fica para o próximo diário (já da geração nova).
    const capturadas = this.mudadas;
    this.mudadas = new Set();
    try {
      await AsyncStorage.multiSet(pedacos.map((p, i): [string, string] => [chaveParte(base, geracao, i), p]));
      // A troca de geração é uma gravação só: até aqui, vale a cópia anterior com o diário dela.
      await AsyncStorage.setItem(base, JSON.stringify(indice));
    } catch {
      // Armazenamento cheio ou indisponível: tudo continua em memória e nos próximos diários.
      capturadas.forEach(id => this.mudadas.add(id));
      this.completaFalhouEm = Date.now();
      this.sujo = true;
      void AsyncStorage.multiRemove(pedacos.map((_, i) => chaveParte(base, geracao, i))).catch(() => undefined);
      return;
    }
    this.geracao = geracao;
    this.partes = pedacos.length;
    this.precisaCompleta = false;
    this.completaFalhouEm = 0;
    const sobras = antes.tinha ? Array.from({ length: antes.partes }, (_, i) => chaveParte(base, antes.geracao, i)) : [];
    await AsyncStorage.multiRemove([...sobras, chaveDiario(base)]).catch(() => undefined);
  }

  /* ---------- Leitura ---------- */
  get(id: string) { return this.items.get(id); }
  list() { return [...this.items.values()]; }

  /* ---------- Escrita local ---------- */
  private clean(item: T): T { return this.opts.softDelete === false ? item : ({ ...item, deleted_at: null } as T); }
  put(item: T) {
    if (bloqueado(this.opts.cadastro, this.opts.table)) return;
    const clean = this.clean(item);
    this.items.set(item.id, clean);
    this.outbox.set(item.id, clean);
    this.listaSuja = true;
    this.gravarDepois([item.id]); this.emit(); this.scheduleFlush();
  }
  putMany(list: T[]) {
    if (bloqueado(this.opts.cadastro, this.opts.table)) return;
    list.forEach(item => { const clean = this.clean(item); this.items.set(item.id, clean); this.outbox.set(item.id, clean); });
    this.listaSuja = true;
    this.gravarDepois(list.map(i => i.id)); this.emit(); this.scheduleFlush();
  }
  remove(id: string) {
    if (bloqueado(this.opts.cadastro, this.opts.table)) return;
    const cur = this.items.get(id);
    if (!cur) return;
    this.items.delete(id);
    this.outbox.set(id, { ...cur, deleted_at: new Date().toISOString() });
    this.listaSuja = true;
    this.gravarDepois([id]); this.emit(); this.scheduleFlush();
  }
  /** Apaga o cache deste aparelho (outra empresa entrou): a próxima leitura traz tudo do servidor de novo. */
  reset() {
    this.epoca++;
    this.pulling = null;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.items.clear(); this.outbox.clear(); this.mudadas.clear(); this.cursor = null; this.cursorId = null; this.pulledOnce = false;
    this.precisaCompleta = true; this.sujo = true; this.listaSuja = true;
    this.emit();
    // Grava já: o app pode fechar logo depois, e os dados da outra rede não podem voltar a aparecer.
    return this.gravarJa();
  }
  /** Substitui tudo localmente (usado por importação de backup no modo local). */
  replaceLocal(list: T[]) {
    this.items = new Map(list.map(i => [i.id, i])); this.outbox = new Map(list.map(i => [i.id, i]));
    this.precisaCompleta = true; this.listaSuja = true;
    this.gravarDepois(); this.emit(); this.scheduleFlush();
  }

  /* ---------- Envio ---------- */
  private scheduleFlush() {
    if (!syncEnabled || !supabase) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.flush(); }, FLUSH_DELAY);
  }
  async flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!syncEnabled || !supabase || !this.outbox.size) return;
    const batch = [...this.outbox.values()];
    this.setStatus('syncing');
    // updated_at é definido pelo servidor; não enviamos o valor local.
    const rows = batch.map(r => { const { updated_at: _u, ...rest } = r; if (this.opts.softDelete === false) delete (rest as SyncRow).deleted_at; return rest; });
    // defaultToNull: false → coluna que não veio na linha usa o valor padrão do banco (ex.: empresa_id = empresa de
    // quem grava), mesmo quando outras linhas do mesmo envio trazem a coluna.
    const { error } = await supabase.from(this.opts.table).upsert(rows as Record<string, unknown>[], { defaultToNull: false });
    if (error) { this.setStatus('error'); return; }
    // Remove da fila apenas o que não mudou durante o envio.
    batch.forEach(r => { if (this.outbox.get(r.id) === r) this.outbox.delete(r.id); });
    this.gravarDepois(); // a fila de envio gravada no aparelho mudou (as linhas não)
    this.status = 'ok';
    this.emit();
  }

  /* ---------- Leitura incremental ---------- */
  pull() {
    if (!syncEnabled || !supabase) return Promise.resolve();
    if (!this.pulling) {
      const p: Promise<void> = this.doPull(this.epoca).finally(() => { if (this.pulling === p) this.pulling = null; });
      this.pulling = p;
    }
    return this.pulling;
  }
  private async doPull(epoca: number) {
    if (!supabase) return;
    await this.loading;
    if (epoca !== this.epoca) return;
    this.setStatus('syncing');
    const mudou: string[] = [];
    const cursorAntes = `${this.cursor}|${this.cursorId}`;
    /** Linhas e cursor já recebidos vão para o aparelho (também quando uma página seguinte falha). */
    const guardarRecebido = () => {
      if (mudou.length) this.listaSuja = true;
      if (mudou.length || cursorAntes !== `${this.cursor}|${this.cursorId}`) this.gravarDepois(mudou);
    };
    try {
      for (;;) {
        // Ordem (updated_at, id) com cursor composto: nenhuma linha se perde entre páginas, mesmo com horários iguais.
        let q = supabase.from(this.opts.table).select('*').order('updated_at', { ascending: true }).order('id', { ascending: true }).limit(PAGE);
        // Valores entre aspas no filtro, com aspas e barras escapadas (o id é texto livre).
        const aspas = (v: string) => `"${v.replace(/[\\"]/g, m => '\\' + m)}"`;
        if (this.cursor && this.cursorId) q = q.or(`updated_at.gt.${aspas(this.cursor)},and(updated_at.eq.${aspas(this.cursor)},id.gt.${aspas(this.cursorId)})`);
        else if (this.cursor) q = q.gt('updated_at', this.cursor);
        if (this.opts.filter) q = this.opts.filter(q);
        const { data, error } = await q;
        if (epoca !== this.epoca) return; // o cache foi limpo (troca de rede) enquanto lia: descarta
        if (error) throw error;
        const rows = (data ?? []) as T[];
        rows.forEach(r => {
          if (this.outbox.has(r.id)) return; // alteração local pendente tem prioridade
          if (r.deleted_at) { if (this.items.delete(r.id)) mudou.push(r.id); } else { this.items.set(r.id, r); mudou.push(r.id); }
        });
        if (rows.length) { const ult = rows[rows.length - 1]; this.cursor = ult.updated_at ?? this.cursor; this.cursorId = ult.id; }
        if (rows.length < PAGE) break;
      }
      // Efeitos que esperam a primeira leitura (pulledOnce) rodam de novo mesmo se ela não trouxe nada.
      if (!this.pulledOnce) { this.pulledOnce = true; this.versaoNova = true; }
      guardarRecebido();
      this.status = 'ok';
      this.emit();
    } catch {
      if (epoca !== this.epoca) return;
      guardarRecebido();
      this.status = 'error';
      this.emit();
    }
  }

  async sync() { await this.flush(); await this.pull(); }
}

/* ---------- Só leitura (dono da plataforma visitando outra rede como auditor) ---------- */
let somenteLeitura = false;
let aoBloquear: (() => void) | null = null;
let ultimoAviso = 0;
/** Enquanto ligado, nenhuma coleção grava (o banco também barra). `aviso` explica ao usuário, no máximo a cada 4 s. */
export function setSomenteLeitura(on: boolean) { somenteLeitura = on; }
/** Mensagem mostrada quando algo tenta gravar no modo só leitura (definida pelo layout, que tem os avisos). */
export function setAvisoSomenteLeitura(aviso: (() => void) | null) { aoBloquear = aviso; }
export const ehSomenteLeitura = () => somenteLeitura;
/** Conta de filial: os cadastros (coleções com `cadastro`) ficam só para ler. */
let contaDeFilial = false;
let aoBloquearCadastro: (() => void) | null = null;
export function setContaDeFilial(on: boolean) { contaDeFilial = on; }
export const ehContaDeFilial = () => contaDeFilial;
export function setAvisoCadastro(aviso: (() => void) | null) { aoBloquearCadastro = aviso; }
/** Conta de filial com módulo em "Só consulta" (controle de acesso da filial): as tabelas dele ficam só para ler. */
let tabelasSoLeitura = new Set<string>();
export function setTabelasSoLeitura(tabelas: string[]) { tabelasSoLeitura = new Set(tabelas); }
function bloqueado(cadastro?: boolean, tabela?: string) {
  const porVisita = somenteLeitura;
  const porFilial = !porVisita && contaDeFilial && (!!cadastro || (!!tabela && tabelasSoLeitura.has(tabela)));
  if (!porVisita && !porFilial) return false;
  if (Date.now() - ultimoAviso > 4000) { ultimoAviso = Date.now(); (porVisita ? aoBloquear : aoBloquearCadastro)?.(); }
  return true;
}

/** Liga/desliga a sincronização com o servidor para todas as coleções (sessão com acesso). */
export function setSyncEnabled(on: boolean) {
  syncEnabled = on && !!supabase;
  registry.forEach(c => { c.status = syncEnabled ? 'idle' : 'local'; });
  recalcularAtividade();
}

/* ---------- Atividade geral (para a barra de sincronização do app) ---------- */
type Atividade = { sincronizando: number; erro: boolean };
let atividade: Atividade = { sincronizando: 0, erro: false };
const ouvintesAtividade = new Set<() => void>();
function recalcularAtividade() {
  const sincronizando = registry.filter(c => c.status === 'syncing').length;
  const erro = registry.some(c => c.status === 'error');
  if (sincronizando === atividade.sincronizando && erro === atividade.erro) return;
  atividade = { sincronizando, erro };
  ouvintesAtividade.forEach(fn => fn());
}
const assinarAtividade = (fn: () => void) => { ouvintesAtividade.add(fn); return () => { ouvintesAtividade.delete(fn); }; };
/** Quantas coleções estão sincronizando agora e se alguma falhou (para o aviso no alto da tela). */
export function useAtividadeSync() {
  return useSyncExternalStore(assinarAtividade, () => atividade, () => atividade);
}
export const isSyncEnabled = () => syncEnabled;
export async function syncAll() { await Promise.all(registry.map(c => c.sync())); }
export async function flushAll() { await Promise.all(registry.map(c => c.flush())); }
/** Chaves "nevoeiro.*" do aparelho que não são dados de empresa (ficam quando outra empresa entra no aparelho). */
const PREFERENCIAS_DO_APARELHO = new Set([
  'nevoeiro.auth.ultimo-email', 'nevoeiro.preferencias.v1', 'nevoeiro.modulos.recentes.v1', 'nevoeiro.coleta.dispositivo',
  'nevoeiro.display-escala.v1', 'nevoeiro.display-theme.v1',
]);
const ehPreferencia = (k: string) => PREFERENCIAS_DO_APARELHO.has(k) || k.startsWith('nevoeiro.perfil.');

/**
 * Limpa o cache local de todas as coleções (troca de empresa no aparelho).
 * Os módulos são carregados sob demanda: a coleção de um módulo que ainda não foi aberto nesta sessão não está no
 * registro, e o cache dela (da empresa anterior) apareceria quando o módulo abrisse. Por isso também são apagados
 * do aparelho todos os outros dados "nevoeiro.*" (caches, rascunhos, produtos da contagem e telas abertas), menos
 * as preferências do aparelho. A sessão de login e os tutoriais vistos usam outras chaves e não são tocados.
 */
export async function resetAll() {
  await Promise.all(registry.map(c => c.whenLoaded()));
  await Promise.all(registry.map(c => c.reset()));
  try {
    const sobras = (await AsyncStorage.getAllKeys()).filter(k => k.startsWith('nevoeiro.') && !ehPreferencia(k) && !registry.some(c => c.ehMinha(k)));
    if (sobras.length) await AsyncStorage.multiRemove(sobras);
  } catch { /* armazenamento indisponível: o registro acima já limpou o que estava em uso */ }
}

/** Grava já, em todas as coleções, o que estava esperando para ir ao aparelho. */
export function gravarTudoAgora() { return Promise.all(registry.map(c => c.gravarJa())); }
let ouvindoSaida = false;
/** App indo para segundo plano ou página fechando: grava na hora (o sistema pode encerrar o app em seguida). */
function ouvirSaida() {
  if (ouvindoSaida) return;
  ouvindoSaida = true;
  AppState.addEventListener('change', s => { if (s !== 'active') void gravarTudoAgora(); });
  // Na web o armazenamento é síncrono: a gravação termina antes de a página fechar.
  if (Platform.OS === 'web' && typeof window !== 'undefined') window.addEventListener('pagehide', () => { void gravarTudoAgora(); });
}

/**
 * Apaga do aparelho o cache de uma coleção que não está aberta nesta sessão, só se nada dele estiver esperando envio.
 * Devolve se apagou. (Ex.: leituras de inventários já encerrados, que só ocupavam espaço.)
 */
export async function apagarCacheSemPendencias(base: string): Promise<boolean> {
  if (registry.some(c => c.chave === base)) return false;
  try {
    const raw = await AsyncStorage.getItem(base);
    if (raw) {
      const p = JSON.parse(raw) as PersistidoV1<SyncRow> | Indice<SyncRow>;
      if ('v' in p && p.v === 2) {
        // O diário da mesma geração é mais novo que o índice: a fila que vale é a dele.
        const rawDiario = await AsyncStorage.getItem(chaveDiario(base));
        const d = rawDiario ? (JSON.parse(rawDiario) as Diario<SyncRow>) : null;
        const fila = d && d.geracao === p.geracao ? d : p;
        if (fila.pendentes.length || fila.tumbas.length) return false;
      } else if ((p as PersistidoV1<SyncRow>).outbox?.length) return false;
    }
    const chaves = (await AsyncStorage.getAllKeys()).filter(k => ehDaColecao(base, k));
    if (chaves.length) await AsyncStorage.multiRemove(chaves);
    return true;
  } catch { return false; /* não deu para conferir: deixa como está */ }
}

/** Hook: lista viva da coleção e seu estado. */
export function useCollection<T extends SyncRow>(c: Collection<T>) {
  return useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
}

/** Estado resumido de várias coleções, para o selo "Sincronizado / Sem sincronizar". */
export function combinedStatus(states: SyncStatus[]): SyncStatus {
  if (states.includes('error')) return 'error';
  if (states.includes('syncing')) return 'syncing';
  if (states.every(s => s === 'local')) return 'local';
  return states.includes('ok') ? 'ok' : 'idle';
}
