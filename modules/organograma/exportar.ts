import { baixarArquivo, dataBR, esc, hojeISO, nomeDoArquivo } from '../../lib/util';
import type { Arvore } from './model';

/** Título da cópia baixada: vira também o nome do arquivo. */
export const tituloExportacao = (rede: string) => `Organograma · ${rede || 'Rede'} · ${dataBR(hojeISO())}`;

/**
 * Página HTML avulsa (a mesma do "Organograma 3D" original) com os cargos de agora embutidos: abre em qualquer
 * navegador, gira, busca e mostra as fichas. O three.js vem da CDN, então precisa de internet para o 3D.
 */
export async function gerarPaginaOrganograma(arvore: Arvore, rede: string) {
  const { MODELO_PAGINA } = await import('./modeloPagina');
  const nos = arvore.nos.map(n => ({
    id: n.id, p: n.pai?.id ?? null, n: n.nome, t: n.tipo, d: n.proposito,
    r: n.atividades, ind: n.indicadores.map(i => ({ t: i.titulo, d: i.descricao })),
    obs: n.observacoes, who: n.ocupante, q: n.pessoas,
    // A página antiga herda a cor da área (nível 1); a Direção e as áreas levam a cor final explícita.
    ...(n.nivel <= 1 ? { color: n.corFinal } : {}),
  }));
  // JSON dentro de <script>: "<" e os separadores de linha do Unicode escapados para não fechar a tag nem quebrar o JS.
  const json = JSON.stringify(nos).split('<').join('\\u003c').split(String.fromCharCode(0x2028)).join('\\u2028').split(String.fromCharCode(0x2029)).join('\\u2029');
  const titulo = tituloExportacao(rede);
  const troca = (html: string, marca: string, valor: string) => html.split(marca).join(valor);
  let html = MODELO_PAGINA;
  html = troca(html, '__TITULO__', esc(titulo));
  html = troca(html, '__NOME__', esc(`Organograma ${rede}`.trim()));
  html = troca(html, '__SUB__', esc(`Retrato de ${dataBR(hojeISO())} · clique em um cargo ou setor para ver os detalhes`));
  html = troca(html, '__NOS__', json);
  return { html, titulo };
}

export async function baixarOrganograma(arvore: Arvore, rede: string) {
  const { html, titulo } = await gerarPaginaOrganograma(arvore, rede);
  await baixarArquivo(`${nomeDoArquivo(titulo)}.html`, html, 'text/html');
}
