import { Platform, Share } from 'react-native';
import { dataBR, esc } from '../../lib/util';
import { registrarEvento } from '../../lib/rastro';
import { comSobraCaixa, type Consolidado, fmtQ, type Inventario, type LinhaRelatorio, porCategoria, type relatorio, valorSobraCaixa } from './model';

// Relatório de final de contagem para colar no e-mail. O HTML usa só tabelas e estilos na linha (sem <style>, SVG
// nem imagens): é o que Gmail, Outlook e o Mail do celular mantêm ao colar. Os gráficos são barras feitas de
// células coloridas, que sobrevivem à colagem e à impressão. A mesma peça entra no PDF do inventário.

const NAVY = '#102a46', TEXTO = '#1b2230', SUAVE = '#4a5263', LINHA = '#d9dde5', FUNDO = '#f2f4f7', TRILHO = '#e6e9ef';
/** Cores da situação dos itens (as mesmas na tela, no PDF e no e-mail). */
export const COR_SITUACAO = { corretos: '#2e8b57', divergentes: '#c0392b', naoEncontrados: '#6b7c99', faltas: '#c0392b', sobras: '#b7791f' };
const FONTE = 'font-family:Arial,Helvetica,sans-serif';

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const sinal = (v: number) => `${v > 0 ? '+' : ''}${fmtQ(v)}`;
const pctTxt = (v: number | null) => (v === null ? '—' : `${fmtQ(v)}%`);
/** Cor da acurácia: perto de 100% é bom; longe (para mais ou para menos) é problema. */
export const corAcuracia = (v: number | null) => (v === null ? '#8a94a6' : Math.abs(100 - v) <= 2 ? COR_SITUACAO.corretos : Math.abs(100 - v) <= 5 ? COR_SITUACAO.sobras : COR_SITUACAO.divergentes);

/** Barra horizontal em células de tabela. Cada parte: [valor, cor]. */
export function barraHtml(partes: [number, string][], altura = 12) {
  const total = partes.reduce((s, [v]) => s + Math.max(0, v), 0);
  const vis = partes.filter(([v]) => v > 0);
  const celula = (w: number, c: string) => `<td width="${w}%" bgcolor="${c}" style="background:${c};height:${altura}px;line-height:${altura}px;font-size:1px;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact">&nbsp;</td>`;
  let usado = 0;
  const cel = !total ? celula(100, TRILHO) : vis.map(([v, c], i) => {
    const w = i === vis.length - 1 ? 100 - usado : Math.max(1, Math.round((v / total) * 100));
    usado += w;
    return celula(w, c);
  }).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;table-layout:fixed;width:100%"><tr>${cel}</tr></table>`;
}
/** Barra de um valor só (0–100 % da largura) sobre um trilho cinza. */
const barraUnica = (frac: number, c: string, altura = 10) => { const f = Math.max(0, Math.min(1, frac)); return barraHtml([[f, c], [1 - f, TRILHO]], altura); };

const titulo2 = (t: string) => `<tr><td style="${FONTE};padding:22px 0 8px;font-size:16px;font-weight:bold;color:${NAVY}">${esc(t)}</td></tr>`;
const linhaTd = (html: string) => `<tr><td style="${FONTE};padding:0">${html}</td></tr>`;
const tabela = (corpo: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%">${corpo}</table>`;
const th = (t: string, dir = false) => `<th align="${dir ? 'right' : 'left'}" style="${FONTE};font-size:12px;color:${SUAVE};font-weight:bold;padding:6px 6px;border-bottom:2px solid ${NAVY};text-align:${dir ? 'right' : 'left'}">${esc(t)}</th>`;
const td = (html: string, dir = false, extra = '') => `<td align="${dir ? 'right' : 'left'}" style="${FONTE};font-size:13px;color:${TEXTO};padding:7px 6px;border-bottom:1px solid ${LINHA};text-align:${dir ? 'right' : 'left'};${dir ? 'white-space:nowrap;font-variant-numeric:tabular-nums;' : ''}${extra}">${html}</td>`;

/** Gráfico da situação dos itens: barra empilhada e legenda com os números. */
export function graficoSituacaoHtml(r: { corretos: number; divergentes: number; naoEncontrados: number }) {
  const tot = r.corretos + r.divergentes + r.naoEncontrados;
  const leg = ([['Corretos', r.corretos, COR_SITUACAO.corretos], ['Divergentes', r.divergentes, COR_SITUACAO.divergentes], ['Não encontrados', r.naoEncontrados, COR_SITUACAO.naoEncontrados]] as const)
    .map(([t, n, c]) => `<td style="${FONTE};font-size:13px;color:${TEXTO};padding:8px 12px 0 0;white-space:nowrap"><span style="display:inline-block;width:10px;height:10px;background:${c};-webkit-print-color-adjust:exact;print-color-adjust:exact">&nbsp;</span>&nbsp;${esc(t)}: <b>${n.toLocaleString('pt-BR')}</b>${tot ? ` (${Math.round((n / tot) * 100)}%)` : ''}</td>`).join('');
  return barraHtml([[r.corretos, COR_SITUACAO.corretos], [r.divergentes, COR_SITUACAO.divergentes], [r.naoEncontrados, COR_SITUACAO.naoEncontrados]], 16)
    + `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr>${leg}</tr></table>`;
}

/** Gráfico da acurácia por categoria (contado ÷ sistema): uma barra por categoria. */
export function graficoCategoriasHtml(categorias: Consolidado[]) {
  const linhas = categorias.filter(c => c.sistema > 0 || c.contagem > 0).map(c => `<tr>
    ${td(esc(c.nome || 'Sem categoria'), false, 'width:34%')}
    ${td(barraUnica((c.acuracia ?? 0) / 100, corAcuracia(c.acuracia)), false, 'width:40%;vertical-align:middle')}
    ${td(`<b>${pctTxt(c.acuracia)}</b>`, true)}
    ${td(sinal(c.resultado), true, c.resultado < 0 ? `color:${COR_SITUACAO.faltas}` : c.resultado > 0 ? `color:${COR_SITUACAO.sobras}` : '')}
  </tr>`).join('');
  return tabela(`<tr>${th('Categoria')}${th('Acurácia (contado ÷ sistema)')}${th('%', true)}${th('Resultado (un.)', true)}</tr>${linhas || `<tr>${td('Sem categorias com saldo.')}</tr>`}`);
}

/** Faltas × sobras em R$ (custo e venda), em barras na mesma escala. */
export function graficoValoresHtml(rel: ReturnType<typeof relatorio>) {
  const linhas = ([['Preço de custo', rel.custo, rel.temCusto], ['Preço de venda', rel.venda, rel.temVenda]] as const).filter(([, , tem]) => tem);
  if (!linhas.length) return '';
  const max = Math.max(1, ...linhas.flatMap(([, v]) => [Math.abs(v.faltas), Math.abs(v.sobras)]));
  const corpo = linhas.map(([t, v]) => `<tr>${td(`<b>${esc(t)}</b>`, false, 'padding-top:12px')}${td('', false)}${td(`Resultado <b style="color:${v.resultado < 0 ? COR_SITUACAO.faltas : TEXTO}">${brl(v.resultado)}</b>`, true, 'padding-top:12px')}</tr>
    <tr>${td('Faltas', false, `color:${SUAVE};border-bottom:0`)}${td(barraUnica(Math.abs(v.faltas) / max, COR_SITUACAO.faltas), false, 'width:50%;border-bottom:0;vertical-align:middle')}${td(brl(Math.abs(v.faltas)), true, 'border-bottom:0')}</tr>
    <tr>${td('Sobras', false, `color:${SUAVE}`)}${td(barraUnica(Math.abs(v.sobras) / max, COR_SITUACAO.sobras), false, 'width:50%;vertical-align:middle')}${td(brl(Math.abs(v.sobras)), true)}</tr>`).join('');
  return tabela(corpo);
}

export type EntradaEmail = {
  inv: Inventario; filialNome: string; usuario?: string;
  /** Nome da contagem quando o relatório é de uma contagem só. */
  soDela?: string;
  rel: ReturnType<typeof relatorio>;
  geral: { pct: number; coletados: number; itens: number } | null;
  /** Início e pausas de cada contagem (texto pronto da tela). */
  tempos: { nome: string; texto: string }[];
};

/** Maiores diferenças (por R$ a custo; sem preço, por unidades). */
const maioresDiferencas = (linhas: LinhaRelatorio[], n = 10) =>
  linhas.filter(l => l.status !== 'correto' && l.diferenca !== 0)
    .sort((a, b) => Math.abs(b.difCusto ?? 0) - Math.abs(a.difCusto ?? 0) || Math.abs(b.diferenca) - Math.abs(a.diferenca)).slice(0, n);

/** Relatório para o e-mail: assunto, HTML (para colar com formatação) e texto simples (para onde não aceita HTML). */
export function relatorioEmail(o: EntradaEmail) {
  const { inv, rel } = o;
  const enc = inv.status === 'encerrado';
  const t = porCategoria(rel.linhas);
  const assunto = `${o.soDela ? `Contagem ${o.soDela}` : 'Inventário'} ${inv.codigo}${inv.nome?.trim() ? ` · ${inv.nome.trim()}` : ''} · ${o.filialNome}`;
  const sub = [o.filialNome, enc ? `Finalizado em ${dataBR(inv.encerrado_em)}` : 'Em andamento (parcial)', o.usuario ? `Responsável: ${o.usuario}` : ''].filter(Boolean).join(' · ');
  const top = maioresDiferencas(rel.linhas);

  const kpi = (rot: string, val: string, cor = TEXTO) => `<td width="25%" valign="top" bgcolor="${FUNDO}" style="${FONTE};background:${FUNDO};padding:10px 12px;border:4px solid #ffffff">
    <div style="font-size:12px;color:${SUAVE}">${esc(rot)}</div><div style="font-size:22px;font-weight:bold;color:${cor};font-variant-numeric:tabular-nums">${esc(val)}</div></td>`;
  const kpis = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;table-layout:fixed;width:100%"><tr>
    ${kpi(o.soDela ? 'Percentual da contagem' : 'Percentual contado', pctTxt(t.total.acuracia))}
    ${kpi('Itens corretos', rel.corretos.toLocaleString('pt-BR'), COR_SITUACAO.corretos)}
    ${kpi('Divergentes', rel.divergentes.toLocaleString('pt-BR'), rel.divergentes ? COR_SITUACAO.divergentes : TEXTO)}
    ${kpi('Não encontrados', rel.naoEncontrados.toLocaleString('pt-BR'))}
  </tr></table>`;

  const porContagem = rel.porContagem.length > (o.soDela ? 0 : 1) || o.soDela ? tabela(`<tr>${th('Contagem')}${th('Itens', true)}${th('Contado', true)}${th('Corretos', true)}${th('Diverg.', true)}${th('Não enc.', true)}</tr>`
    + rel.porContagem.map(p => `<tr>${td(esc(p.contagem.nome))}${td(p.itens.toLocaleString('pt-BR'), true)}${td(`<b>${fmtQ(Math.round(p.pct * 1000) / 10)}%</b>`, true)}${td(p.corretos.toLocaleString('pt-BR'), true)}${td(p.divergentes.toLocaleString('pt-BR'), true)}${td(p.naoEncontrados.toLocaleString('pt-BR'), true)}</tr>`).join('')) : '';

  const difs = top.length ? tabela(`<tr>${th('Código')}${th('Produto')}${th('Sistema', true)}${th('Contado', true)}${th('Dif.', true)}${rel.temCusto ? th('R$ custo', true) : ''}</tr>`
    + top.map(l => `<tr>${td(esc(l.produto.codigo), false, `color:${SUAVE}`)}${td(esc(l.produto.nome))}${td(fmtQ(l.produto.saldo), true)}${td(fmtQ(l.qtd), true)}${td(`<b>${sinal(l.diferenca)}</b>`, true, `color:${l.diferenca < 0 ? COR_SITUACAO.faltas : COR_SITUACAO.sobras}`)}${rel.temCusto ? td(l.difCusto === null ? '—' : brl(l.difCusto), true) : ''}</tr>`).join('')) : '';

  // Sobras de caixa autorizadas: abatidas das faltas no resultado final (só no relatório geral do inventário).
  const vCaixa = o.soDela ? 0 : valorSobraCaixa(inv);
  const quemCaixa = inv.sobra_caixa?.autorizado_por?.trim() || '—';
  const finais = [rel.temCusto ? `custo ${brl(comSobraCaixa(rel.custo.resultado, inv))}` : '', rel.temVenda ? `venda ${brl(comSobraCaixa(rel.venda.resultado, inv))}` : ''].filter(Boolean).join(' · ');
  const caixa = vCaixa ? `<div style="${FONTE};font-size:14px;color:${TEXTO};padding:4px 0">Sobras de caixa autorizadas pelo(a) <b>${esc(quemCaixa)}</b> R$: <b>${esc(brl(vCaixa).replace(/^R\$\s?/, ''))}</b></div>${finais ? `<div style="${FONTE};font-size:14px;color:${TEXTO};padding:2px 0">Resultado final (com as sobras de caixa descontadas das faltas): <b>${esc(finais)}</b></div>` : ''}` : '';

  const tempos = o.tempos.length ? o.tempos.map(x => `<div style="${FONTE};font-size:13px;color:${TEXTO};padding:2px 0">${o.tempos.length > 1 ? `<b>${esc(x.nome)}</b>: ` : ''}${esc(x.texto)}</div>`).join('') : '';

  const html = `<div style="${FONTE};color:${TEXTO};max-width:680px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;max-width:680px">
<tr><td style="${FONTE};font-size:20px;font-weight:bold;color:${NAVY};padding:0 0 4px">${esc(o.soDela ? `Relatório da contagem ${o.soDela}` : 'Relatório do inventário')} · ${esc(inv.codigo)}${inv.nome?.trim() ? ` · ${esc(inv.nome.trim())}` : ''}</td></tr>
<tr><td style="${FONTE};font-size:13px;color:${SUAVE};padding:0 0 12px">${esc(sub)}</td></tr>
${linhaTd(kpis)}
${o.geral ? `<tr><td style="${FONTE};font-size:13px;color:${SUAVE};padding:6px 4px 0">Percentual geral dos itens com saldo: <b style="color:${TEXTO}">${fmtQ(Math.round(o.geral.pct * 1000) / 10)}%</b> · ${o.geral.coletados.toLocaleString('pt-BR')} de ${o.geral.itens.toLocaleString('pt-BR')} itens coletados</td></tr>` : ''}
${titulo2('Situação dos itens')}${linhaTd(graficoSituacaoHtml(rel))}
${rel.temCusto || rel.temVenda ? `${titulo2('Faltas e sobras em R$')}${linhaTd(graficoValoresHtml(rel))}` : ''}
${caixa ? `${titulo2('Sobras de caixa e resultado final')}${linhaTd(caixa)}` : ''}
${titulo2('Acurácia por categoria')}${linhaTd(graficoCategoriasHtml(t.categorias))}
${porContagem ? `${titulo2(o.soDela ? 'Resultado da contagem' : 'Resultado por contagem')}${linhaTd(porContagem)}` : ''}
${difs ? `${titulo2(`Maiores diferenças (${top.length} de ${(rel.divergentes + rel.naoEncontrados).toLocaleString('pt-BR')})`)}${linhaTd(difs)}` : ''}
${tempos ? `${titulo2('Início e pausas')}${linhaTd(tempos)}` : ''}
<tr><td style="${FONTE};font-size:12px;color:${SUAVE};padding:18px 0 0">Acurácia = contado ÷ estoque do sistema. A lista completa das faltas e sobras está no PDF do inventário (EasyAudit).</td></tr>
</table></div>`;

  const L: string[] = [];
  L.push(`${o.soDela ? `Relatório da contagem ${o.soDela}` : 'Relatório do inventário'} · ${inv.codigo}${inv.nome?.trim() ? ` · ${inv.nome.trim()}` : ''}`, sub, '');
  L.push(`${o.soDela ? 'Percentual da contagem' : 'Percentual contado'}: ${pctTxt(t.total.acuracia)}`);
  L.push(`Itens corretos: ${rel.corretos.toLocaleString('pt-BR')}  ·  Divergentes: ${rel.divergentes.toLocaleString('pt-BR')}  ·  Não encontrados: ${rel.naoEncontrados.toLocaleString('pt-BR')}`);
  if (o.geral) L.push(`Percentual geral dos itens com saldo: ${fmtQ(Math.round(o.geral.pct * 1000) / 10)}% (${o.geral.coletados.toLocaleString('pt-BR')} de ${o.geral.itens.toLocaleString('pt-BR')} itens)`);
  if (rel.temCusto) L.push(`R$ a custo: faltas ${brl(Math.abs(rel.custo.faltas))} · sobras ${brl(Math.abs(rel.custo.sobras))} · resultado ${brl(rel.custo.resultado)}`);
  if (rel.temVenda) L.push(`R$ a venda: faltas ${brl(Math.abs(rel.venda.faltas))} · sobras ${brl(Math.abs(rel.venda.sobras))} · resultado ${brl(rel.venda.resultado)}`);
  if (vCaixa) { L.push(`Sobras de caixa autorizadas pelo(a) ${quemCaixa} R$: ${brl(vCaixa).replace(/^R\$\s?/, '')}`); if (finais) L.push(`Resultado final (com as sobras de caixa descontadas das faltas): ${finais}`); }
  L.push('', 'Acurácia por categoria:');
  t.categorias.filter(c => c.sistema > 0 || c.contagem > 0).forEach(c => L.push(`- ${c.nome || 'Sem categoria'}: ${pctTxt(c.acuracia)} (resultado ${sinal(c.resultado)} un.)`));
  if (top.length) { L.push('', 'Maiores diferenças:'); top.forEach(l => L.push(`- ${l.produto.codigo} ${l.produto.nome}: ${sinal(l.diferenca)}${l.difCusto !== null ? ` (${brl(l.difCusto)})` : ''}`)); }
  if (o.tempos.length) { L.push('', 'Início e pausas:'); o.tempos.forEach(x => L.push(`- ${o.tempos.length > 1 ? `${x.nome}: ` : ''}${x.texto}`)); }
  return { assunto, html, texto: L.join('\n') };
}

/**
 * Copia o relatório para colar no e-mail. Na web vai com formatação (HTML) e texto simples juntos; no celular abre o
 * compartilhamento com o texto (Gmail, Outlook, WhatsApp…), porque o app não tem área de transferência com HTML.
 * Devolve como foi: 'html', 'texto' ou 'compartilhado'.
 */
export async function copiarParaEmail(r: { assunto: string; html: string; texto: string }): Promise<'html' | 'texto' | 'compartilhado'> {
  registrarEvento('exportou arquivo', `e-mail: ${r.assunto}`); // rastreabilidade
  if (Platform.OS !== 'web') {
    await Share.share({ title: r.assunto, message: `${r.assunto}\n\n${r.texto}` });
    return 'compartilhado';
  }
  const nav = globalThis.navigator as Navigator | undefined;
  const CI = (globalThis as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem;
  if (nav?.clipboard?.write && CI) {
    try {
      await nav.clipboard.write([new CI({ 'text/html': new Blob([r.html], { type: 'text/html' }), 'text/plain': new Blob([r.texto], { type: 'text/plain' }) })]);
      return 'html';
    } catch { /* navegador sem permissão: tenta a seleção abaixo */ }
  }
  // Plano B: seleciona um bloco invisível com o HTML e copia (mantém a formatação na maioria dos navegadores).
  const doc = globalThis.document;
  if (doc) {
    const div = doc.createElement('div');
    div.innerHTML = r.html;
    div.setAttribute('contenteditable', 'true');
    div.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none';
    doc.body.appendChild(div);
    const sel = globalThis.getSelection?.();
    const range = doc.createRange();
    range.selectNodeContents(div);
    sel?.removeAllRanges(); sel?.addRange(range);
    let ok = false;
    try { ok = doc.execCommand('copy'); } catch { ok = false; }
    sel?.removeAllRanges(); div.remove();
    if (ok) return 'html';
  }
  await nav?.clipboard?.writeText?.(r.texto);
  return 'texto';
}
