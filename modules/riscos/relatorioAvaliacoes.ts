import { type Avaliacao, CRITS_AUD, ESCALAS, intervalo, rotuloPeriodo, ROTULO_CRIT_AUD, type TipoPeriodo } from './integracao';
import { COR_CLASSE, CRITS, corNivel, fmtNota, MATRIZ, notaFaixa } from './model';

// Relatório das avaliações periódicas (HTML → PDF): resumo da rede, evolução da nota média, tabela por filial
// com os critérios e uma linha de evolução de cada filial, mais a metodologia (de onde vem cada critério).

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));
const n1 = (v: number | null | undefined, suf = '') => (v === null || v === undefined || !Number.isFinite(v) ? '—' : `${v.toFixed(1).replace('.', ',')}${suf}`);
const TINTA = '#1f2a37', MUTED = '#6b7685', GRADE = '#e6e9ee', LINHA = '#2f5fd0';

/** Linha de evolução (nota 0–10) em SVG: uma série, marcadores de 8px, valor só no último ponto. */
const textoTipo = (tipo: TipoPeriodo) => (tipo === 'anual' ? 'Avaliação anual' : tipo === 'semestral' ? 'Avaliação semestral' : 'Avaliação trimestral');
/** Título impresso no topo do PDF das avaliações (e nome do arquivo). */
export const tituloAvaliacoes = (tipo: TipoPeriodo, periodo: string) => `Mapa de Risco · ${textoTipo(tipo)} · ${rotuloPeriodo(periodo)}`;

export function svgEvolucao(pontos: { rotulo: string; valor: number | null }[], larg = 680, alt = 200, compacto = false) {
  const ml = compacto ? 4 : 30, mr = compacto ? 26 : 34, mt = compacto ? 8 : 14, mb = compacto ? 6 : 26;
  const w = larg - ml - mr, h = alt - mt - mb;
  const x = (i: number) => ml + (pontos.length <= 1 ? w / 2 : (i / (pontos.length - 1)) * w);
  const y = (v: number) => mt + h - (Math.max(0, Math.min(10, v)) / 10) * h;
  const grade = compacto ? '' : [0, 5, 7, 9, 10].map(v => `<line x1="${ml}" x2="${ml + w}" y1="${y(v)}" y2="${y(v)}" stroke="${GRADE}" stroke-width="1"/><text x="${ml - 6}" y="${y(v) + 4}" font-size="10" text-anchor="end" fill="${MUTED}">${v}</text>`).join('');
  const rot = compacto ? '' : pontos.map((p, i) => `<text x="${x(i)}" y="${alt - 8}" font-size="10" text-anchor="middle" fill="${MUTED}">${esc(p.rotulo)}</text>`).join('');
  // Segmentos só entre pontos com valor (período sem dados interrompe a linha).
  let d = ''; let aberto = false;
  pontos.forEach((p, i) => { if (p.valor === null) { aberto = false; return; } d += `${aberto ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.valor).toFixed(1)} `; aberto = true; });
  const marcas = pontos.map((p, i) => (p.valor === null ? '' : `<circle cx="${x(i)}" cy="${y(p.valor)}" r="${compacto ? 3 : 4}" fill="${LINHA}" stroke="#fff" stroke-width="2"/>`)).join('');
  const ult = [...pontos.keys()].reverse().find(i => pontos[i].valor !== null);
  const rotUlt = ult === undefined ? '' : `<text x="${x(ult) + 7}" y="${y(pontos[ult].valor!) + 4}" font-size="${compacto ? 10 : 11}" font-weight="700" fill="${TINTA}">${n1(pontos[ult].valor)}</text>`;
  return `<svg width="${larg}" height="${alt}" viewBox="0 0 ${larg} ${alt}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Evolução da nota">${grade}${rot}<path d="${d}" fill="none" stroke="${LINHA}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${marcas}${rotUlt}</svg>`;
}

const celNivel = (v: number | null) => (v === null ? '<td class="c muted">—</td>' : `<td class="c"><span class="niv" style="background:${corNivel(v)}">${v}</span></td>`);

export type LinhaRel = { nome: string; atual: Avaliacao; serie: Avaliacao[] };

export function relatorioAvaliacoesHtml(o: {
  tipo: TipoPeriodo; periodo: string; periodos: string[]; linhas: LinhaRel[]; rede: { rotulo: string; valor: number | null }[]; marca: { nome: string; logo: string | null };
  /** Contexto geral das auditorias gerado pela IA (seção pronta em HTML), quando houver. */
  ia?: string;
}) {
  const r = intervalo(o.periodo);
  const comNota = o.linhas.filter(l => l.atual.nota !== null);
  const mediaRede = comNota.length ? comNota.reduce((s, l) => s + l.atual.nota!, 0) / comNota.length : null;
  const porClasse = (['Risco Baixo', 'Risco Médio', 'Risco Alto'] as const).map(c => ({ c, n: o.linhas.filter(l => l.atual.classe === c).length }));
  const ordenadas = [...o.linhas].sort((a, b) => (b.atual.total ?? -1) - (a.atual.total ?? -1) || a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
  const tipoTxt = textoTipo(o.tipo);
  const linhaTabela = (l: LinhaRel) => {
    const a = l.atual;
    const ant = l.serie.length > 1 ? l.serie[l.serie.length - 2].nota : null;
    const delta = a.nota !== null && ant !== null ? a.nota - ant : null;
    return `<tr><td><b>${esc(l.nome)}</b></td>
      <td class="c">${a.nota === null ? '—' : `<b style="color:${notaFaixa(a.nota).cor}">${fmtNota(Math.round(a.nota * 10) / 10)}</b>`}</td>
      <td class="c ${delta === null ? 'muted' : ''}">${delta === null ? '—' : `${delta > 0 ? '▲ +' : delta < 0 ? '▼ ' : ''}${n1(delta)}`}</td>
      ${CRITS.map(k => celNivel(a.crit[k])).join('')}
      <td class="c">${a.total ?? '—'}</td>
      <td>${a.classe ? `<span class="cl" style="color:${COR_CLASSE[a.classe]};border-color:${COR_CLASSE[a.classe]}">${a.classe}</span>` : '<span class="muted">incompleta</span>'}</td>
      <td class="fontes">${a.det.auditorias.n} aud · ${a.det.contagens.n} inv · ${a.det.tanques.n} med · ${a.det.afericoes.n} afer</td></tr>`;
  };
  const cartaoFilial = (l: LinhaRel) => {
    const a = l.atual, d = a.det;
    return `<div class="fil"><div class="filHead"><b>${esc(l.nome)}</b><span>${a.nota === null ? 'sem auditoria' : `nota ${n1(a.nota)}`}${a.classe ? ` · <span style="color:${COR_CLASSE[a.classe]}">${a.classe}</span>` : ''}</span></div>
      ${svgEvolucao(l.serie.map((s, i) => ({ rotulo: rotuloPeriodo(o.periodos[i], true), valor: s.nota })), 300, 70, true)}
      <div class="mini">
        <span>Auditoria: ${d.auditorias.n ? `${d.auditorias.n} · ${d.auditorias.reincidentes} NC reincidente(s)` : '—'}</span>
        <span>Contagens: ${d.contagens.n ? `${d.contagens.n} · eficiência ${n1(d.contagens.eficiencia, '%')}` : '—'}</span>
        <span>Tanques: ${d.tanques.n ? `${d.tanques.n} · média ${n1(d.tanques.pctMedio, '%')}` : '—'}</span>
        <span>Aferições: ${d.afericoes.n ? `${d.afericoes.nc}/${d.afericoes.bicos} bicos NC` : '—'}</span>
      </div>
      <table class="evo"><tr><th></th>${o.periodos.map(p => `<th>${esc(rotuloPeriodo(p, true))}</th>`).join('')}</tr>
        ${CRITS.map(k => `<tr><td>${esc(MATRIZ.find(m => m.k === k)!.curto)}</td>${l.serie.map(s => celNivel(s.crit[k])).join('')}</tr>`).join('')}
      </table></div>`;
  };
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(tipoTxt)} · ${esc(rotuloPeriodo(o.periodo))}</title>
<style>
@page{size:A4 landscape;margin:12mm}body{font:12px/1.45 Arial,Helvetica,sans-serif;color:${TINTA};margin:0}
.head{border-bottom:4px solid #c43d48;padding-bottom:10px;display:flex;justify-content:space-between;align-items:flex-end;gap:12px}
.marca{font-weight:900;color:#174b78;letter-spacing:1px;font-size:12px}h1{margin:4px 0;font-size:21px}h3{margin:20px 0 8px;font-size:15px;border-bottom:1px solid ${GRADE};padding-bottom:5px}
.muted{color:${MUTED}}.kpis{display:flex;gap:8px;flex-wrap:wrap}.kpi{flex:1 1 120px;background:#f3f6fa;border-radius:8px;padding:9px}.kpi b{display:block;font-size:20px}
table{border-collapse:collapse;width:100%}th{font-size:10.5px;text-transform:uppercase;color:${MUTED};text-align:left;padding:5px;border-bottom:1px solid ${GRADE}}
td{padding:5px;border-bottom:1px solid #f0f2f5}.c{text-align:center}.niv{display:inline-block;min-width:20px;border-radius:5px;color:#fff;font-weight:800;padding:1px 5px}
.cl{border:1.5px solid;border-radius:999px;padding:1px 8px;font-weight:800;font-size:11px}.fontes{font-size:10.5px;color:${MUTED}}
.grid{display:flex;flex-wrap:wrap;gap:10px}.fil{flex:1 1 300px;max-width:32%;border:1px solid ${GRADE};border-radius:8px;padding:8px;break-inside:avoid}
.filHead{display:flex;justify-content:space-between;gap:6px;font-size:12px}.mini{display:flex;flex-direction:column;font-size:10.5px;color:${MUTED};margin:4px 0}
.evo th,.evo td{padding:2px 3px;font-size:10px}.metodo li{margin:3px 0}
.ia{border-left:4px solid #174b78;padding-left:10px}.ia p{margin:5px 0}.ia ul{margin:3px 0;padding-left:18px}.ia table{margin:4px 0}.ia td,.ia th{vertical-align:top}
</style></head><body>
<div class="head"><div>${o.marca.logo ? `<img src="${o.marca.logo}" alt="" style="max-height:40px;max-width:170px;object-fit:contain;display:block;margin-bottom:6px">` : ''}<div class="marca">${esc(o.marca.nome.toUpperCase())}</div>
<h1>Mapa de Risco · ${esc(tipoTxt)}</h1><div class="muted">Integração automática: auditoria, contagens, conferência de tanques e aferições</div></div>
<div style="text-align:right"><b>${esc(rotuloPeriodo(o.periodo))}</b><div class="muted">${r.de.split('-').reverse().join('/')} a ${new Date(new Date(`${r.ate}T12:00:00`).getTime() - 864e5).toLocaleDateString('pt-BR')}</div></div></div>
<h3>Resumo da rede</h3>
<div class="kpis"><div class="kpi"><b>${o.linhas.length}</b>Filiais</div><div class="kpi"><b>${comNota.length}</b>Com auditoria no período</div>
<div class="kpi"><b style="color:${mediaRede === null ? MUTED : notaFaixa(mediaRede).cor}">${n1(mediaRede)}</b>Nota média</div>
${porClasse.map(x => `<div class="kpi"><b style="color:${COR_CLASSE[x.c]}">${x.n}</b>${x.c}</div>`).join('')}</div>
${o.ia ?? ''}
<h3>Evolução da nota média da rede</h3>${svgEvolucao(o.rede)}
<h3>Avaliação por filial</h3>
<table><tr><th>Filial</th><th class="c">Nota</th><th class="c">Variação</th>${MATRIZ.map(m => `<th class="c">${esc(m.curto)}</th>`).join('')}<th class="c">Total</th><th>Classe</th><th>Fontes</th></tr>
${ordenadas.map(linhaTabela).join('')}</table>
<h3>Evolução por filial</h3><div class="grid">${ordenadas.filter(l => l.serie.some(s => s.nota !== null || CRITS.some(k => s.crit[k] !== null))).map(cartaoFilial).join('') || '<p class="muted">Sem dados nos períodos.</p>'}</div>
<h3>Metodologia</h3><ul class="metodo">
<li><b>Nota 0–10</b>: conformidade ponderada dos requisitos da auditoria (Conforme e Ponto positivo 1; Observação 0,75; Melhoria 0,5; Não conforme 0; Não aplicável fora).</li>
<li><b>Requisitos → critérios</b>: cada requisito do checklist é ligado a ${CRITS_AUD.map(k => esc(ROTULO_CRIT_AUD[k])).join(', ')}. ${esc(ESCALAS.conformidade.txt)}.</li>
<li><b>Produtos</b>: média entre a auditoria e as contagens/inventários. ${esc(ESCALAS.eficiencia.txt)}.</li>
<li><b>Combustíveis</b>: média entre a auditoria, a conferência de tanques e as aferições. ${esc(ESCALAS.tanques.txt)}. ${esc(ESCALAS.afericoes.txt)}.</li>
<li><b>Histórico</b>: ${esc(ESCALAS.nota.txt)}.</li>
<li>Classe pelo total dos 5 critérios (5–9 baixo · 10–17 médio · 18–25 alto). Critério sem dados no período aparece como “—”.</li></ul>
</body></html>`;
}
