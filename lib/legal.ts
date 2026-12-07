/**
 * Base da Política de Privacidade (/privacidade) e dos Termos de Uso (/termos): data, contato, foro e tipos.
 * Os textos ficam em lib/legalPrivacidade.ts e lib/legalTermos.ts (cada um só na sua página: juntos aqui, iam para o
 * código inicial da web de todo mundo). Ao mudar um texto, atualize ATUALIZADO_EM (a data aparece no topo das páginas).
 * Ao ligar um serviço novo que recebe dados (provedor, integração, IA), inclua-o em "Com quem compartilhamos".
 */
export const ATUALIZADO_EM = '7 de dezembro de 2026';
export const CONTATO_PRIVACIDADE = 'mauriciotestesdev@gmail.com';
export const FORO = 'Santa Cruz do Sul, RS';

/** Trecho de texto; `rota` vira link para outra página do EasyAudit, `email` abre o e-mail. */
export type Trecho = string | { texto: string; rota?: string; email?: string };
export type Paragrafo = Trecho[];
/** Ordem na tela: paragrafos, itens (lista) e fecho. */
export type Secao = { titulo: string; paragrafos?: Paragrafo[]; itens?: Paragrafo[]; fecho?: Paragrafo[] };
export type DocumentoLegal = { titulo: string; resumo: string; secoes: Secao[] };

/** O e-mail de contato como trecho clicável dos textos. */
export const TRECHO_EMAIL = { texto: CONTATO_PRIVACIDADE, email: CONTATO_PRIVACIDADE };
