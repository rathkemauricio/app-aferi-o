import { useEffect, useMemo } from 'react';
import { useAuth } from './auth';
import { type Filial, useFiliais } from './data';
import { setTabelasSoLeitura } from './sync';

/**
 * Controle de acesso das filiais (pedido do usuário, 16/12/2026): o administrador configura, para cada filial, o nível
 * de acesso a cada módulo e as funcionalidades dentro dos módulos. Fica em `filiais.funcoes` (só o administrador grava;
 * o banco desfaz a mudança feita por outra conta) e vale para todas as contas da filial. Quais módulos cada conta usa
 * continua em profiles.modulos (tela da filial). A auditoria e o administrador não têm essas restrições.
 *
 * Formato: { "nivel.<modulo>": "lancar" | "consultar", "<modulo>.<funcao>": true | false }. Ausente = padrão.
 */
export type Nivel = 'lancar' | 'consultar';
export const ROTULO_NIVEL: Record<Nivel, string> = { lancar: 'Lança e consulta', consultar: 'Só consulta' };
export type FuncoesFilial = Record<string, boolean | string>;

/** Módulos em que a filial lança (os demais a filial só lê: cadastros ficam com a auditoria). */
export const MODULOS_COM_NIVEL = ['coleta', 'tanques', 'afericoes', 'auditoria', 'tempos', 'riscos'] as const;
/** Tabelas em que cada módulo grava (o nível "Só consulta" bloqueia a gravação nelas; o banco confere o mesmo). */
export const TABELAS_DO_MODULO: Record<string, string[]> = {
  coleta: ['ce_inventarios', 'ce_contagens', 'ce_coletas'],
  tanques: ['tq_medicoes'],
  afericoes: ['service_records'],
  auditoria: ['aud_auditorias'],
  tempos: ['tm_coletas', 'tm_atendimentos', 'tm_plano', 'tm_filiais_status'],
  riscos: ['rm_atividades'],
};

export type Funcao = { id: string; modulo: string; rotulo: string; ajuda: string; padrao: boolean };
/** Funcionalidades dentro dos módulos que o administrador liga e desliga por filial. */
export const FUNCOES: Funcao[] = [
  { id: 'coleta.abrir', modulo: 'coleta', rotulo: 'Abrir contagens', ajuda: 'Abre contagens novas, cada uma com o PDF de saldos.', padrao: true },
  { id: 'coleta.normal', modulo: 'coleta', rotulo: 'Método normal (3 contagens)', ajuda: 'A 2ª e a 3ª contagem recontam o que divergiu.', padrao: true },
  { id: 'coleta.unico', modulo: 'coleta', rotulo: 'Método único (1 contagem)', ajuda: 'Uma contagem só, que já é o resultado.', padrao: true },
  { id: 'coleta.saldo', modulo: 'coleta', rotulo: 'Contar vendo o saldo', ajuda: 'Desligado, toda contagem da filial é cega.', padrao: true },
  { id: 'coleta.editar', modulo: 'coleta', rotulo: 'Editar contagem', ajuda: 'Nome e categorias no meio da contagem.', padrao: true },
  { id: 'coleta.pausar', modulo: 'coleta', rotulo: 'Pausar e retomar', ajuda: 'Pausa a contagem em todos os aparelhos.', padrao: true },
  { id: 'coleta.excluir', modulo: 'coleta', rotulo: 'Excluir contagem', ajuda: 'Apaga a contagem e as coletas dela.', padrao: true },
  { id: 'coleta.relatorio', modulo: 'coleta', rotulo: 'Ver relatórios', ajuda: 'Relatório, detalhamento e PDF de divergências.', padrao: true },
];

export const nivelDe = (f: FuncoesFilial | null | undefined, modulo: string): Nivel => (f?.[`nivel.${modulo}`] === 'consultar' ? 'consultar' : 'lancar');
export function funcaoLigada(f: FuncoesFilial | null | undefined, id: string) {
  const def = FUNCOES.find(x => x.id === id);
  const v = f?.[id];
  return typeof v === 'boolean' ? v : def?.padrao ?? true;
}
/** Pode usar a funcionalidade? Módulo em "Só consulta" desliga todas as funções de lançamento dele. */
export const podeFuncao = (f: FuncoesFilial | null | undefined, id: string) => nivelDe(f, id.split('.')[0]) === 'lancar' && funcaoLigada(f, id);

/** Tabelas que a filial só lê (módulos em "Só consulta"). */
export function tabelasSoLeitura(f: FuncoesFilial | null | undefined) {
  return MODULOS_COM_NIVEL.filter(m => nivelDe(f, m) === 'consultar').flatMap(m => TABELAS_DO_MODULO[m] ?? []);
}

/**
 * Permissões da conta logada: a conta de filial segue o que o administrador marcou na filial dela (lido da lista de
 * filiais, que sincroniza sozinha); auditoria e administrador podem tudo.
 */
export function usePermissoes() {
  const { filialConta } = useAuth();
  const { filiais } = useFiliais();
  const f: Filial | undefined = filialConta ? filiais.find(x => x.id === filialConta) : undefined;
  return useMemo(() => {
    const funcoes = (f?.funcoes ?? null) as FuncoesFilial | null;
    return {
      filial: !!filialConta,
      pode: (id: string) => !filialConta || podeFuncao(funcoes, id),
      nivel: (modulo: string): Nivel => (filialConta ? nivelDe(funcoes, modulo) : 'lancar'),
    };
  }, [filialConta, f?.funcoes]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Liga na sincronização o bloqueio das tabelas dos módulos em "Só consulta" da filial da conta logada. */
export function useNivelDaFilialNaSync() {
  const { filialConta } = useAuth();
  const { filiais } = useFiliais();
  const funcoes = filialConta ? (filiais.find(x => x.id === filialConta)?.funcoes ?? null) : null;
  const chave = filialConta ? tabelasSoLeitura(funcoes as FuncoesFilial | null).join(',') : '';
  useEffect(() => { setTabelasSoLeitura(chave ? chave.split(',') : []); }, [chave]);
}
