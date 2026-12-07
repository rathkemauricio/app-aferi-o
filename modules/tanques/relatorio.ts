// Relatório da conferência de estoque (PDF A4 paisagem). Fica fora do TanquesModule para a Agenda (Realizados) poder
// gerar o PDF sem levar o módulo inteiro para o código inicial da web.
import { esc } from '../../lib/util';
import { dataBR, fmtL, fmtSinal, type Medicao, resumo } from './model';

const AZUL = '#0f1f3d'; // azul-marinho da marca

/** Relatório da medição (A4 paisagem): tanques medidos + conferência por combustível (venda unificada) + total geral. */
/** Título impresso no topo do PDF da conferência (e nome do arquivo), com a data da medição. */
export const tituloMedicao = (m: Pick<Medicao, 'data'>, filialNome: string) => `Conferência de estoque de combustíveis · ${filialNome} · ${dataBR(m.data)}`;

export function relatorioHtml(m: Medicao, filialNome: string, nomeComb: (id: string) => string) {
  const r = resumo(m);
  const n = (v: number | null) => fmtL(v);
  const cor = (v: number) => (v < 0 ? 'neg' : v > 0 ? 'pos' : '');
  const pc = (v: number | null) => (v === null ? '—' : `${fmtSinal(Math.round(v * 100) / 100)}%`);
  const tanques = m.tanques.map(l => `<tr><td>${esc(l.tanque)}</td><td>${esc(nomeComb(l.combustivel))}</td><td class="n">${n(l.metragem)}</td><td class="n">${n(l.litros)}${l.litros === null ? '' : `<br><span class="peq">${l.litrosTabela ? `tabela ${esc(l.litrosTabela)}` : 'digitado'}</span>`}</td><td class="n">${n(l.informada)}${l.informadaDe ? `<br><span class="peq">medição de ${dataBR(l.informadaDe)}</span>` : ''}</td></tr>`).join('');
  const conferencia = [...r.porCombustivel, r.geral].map(x => `<tr${x.combustivel === 'Total' ? ' class="tot"' : ''}><td>${x.combustivel === 'Total' ? 'Total geral' : esc(nomeComb(x.combustivel))}</td><td>${esc(x.tanques.join(', '))}</td><td class="n">${n(x.litros)}</td><td class="n">${n(x.venda)}</td><td class="n"><b>${n(x.total)}</b></td><td class="n">${n(x.informada)}</td><td class="n">${n(x.recebimento)}</td><td class="n ${cor(x.resultado)}"><b>${fmtSinal(x.resultado)}</b></td><td class="n">${pc(x.pct)}</td></tr>`).join('');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Conferência de estoque de combustíveis · ${esc(filialNome)}</title><style>
@page{size:A4 landscape;margin:10mm}body{font:11px Arial,sans-serif;color:#1b2230;margin:0}h1{font-size:17px;margin:0 0 2px;color:${AZUL}}.sub{color:#5b6475;margin-bottom:8px}
h2{font-size:12.5px;margin:12px 0 4px;color:${AZUL}}table{width:100%;border-collapse:collapse}th{background:${AZUL};color:#fff;text-align:left;padding:4px 5px;font-size:10px}td{border-bottom:1px solid #e3e6ec;padding:3px 5px}
.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.neg{color:#c0262d}.pos{color:#a86400}.tot td{font-weight:700;background:#eef4f6;border-top:2px solid ${AZUL}}
.obs{white-space:pre-wrap;border:1px solid #e3e6ec;border-radius:6px;padding:6px;min-height:24px}.ass{display:flex;gap:40px;margin-top:34px}.ass div{flex:1;border-top:1px solid #1b2230;padding-top:4px;text-align:center}
.nota{color:#5b6475;font-size:10px;margin-top:6px}.peq{color:#5b6475;font-size:9px}</style></head><body>
<h1>${esc(tituloMedicao(m, filialNome))}</h1>
<div class="sub">Data ${dataBR(m.data)}${m.medido_em ? ` · finalizada em ${new Date(m.medido_em).toLocaleString('pt-BR')}` : ''} · Responsável: ${esc(m.responsavel_nome || '—')} · Emitido em ${new Date().toLocaleString('pt-BR')}</div>
<h2>Conferência por combustível</h2>
<table><tr><th>Combustível</th><th>Tanques</th><th class="n">Litros medidos</th><th class="n">Venda</th><th class="n">Total</th><th class="n">Informada</th><th class="n">Recebimento</th><th class="n">Resultado final</th><th class="n">% da venda</th></tr>${conferencia}</table>
<p class="nota">A venda é unificada por combustível, por isso a conferência soma os tanques de cada combustível. Total = litros medidos + venda. Resultado final = informada + recebimento − total (negativo = falta; positivo = sobra).</p>
<h2>Tanques medidos</h2>
<table><tr><th>Tanque</th><th>Combustível</th><th class="n">Metragem (cm)</th><th class="n">Litros medidos</th><th class="n">Informada (medição anterior)</th></tr>${tanques}</table>
<p class="nota">Litros calculados pela tabela de arqueação do tanque a partir da metragem (entre dois centímetros, em linha reta) ou digitados. Informada = litros da medição anterior do tanque.</p>
<h2>Observações</h2><div class="obs">${esc(m.obs || '—')}</div>
<div class="ass"><div>Responsável pela medição — ${esc(m.responsavel_nome || '')}</div><div>Gerente da filial</div></div>
</body></html>`;
}
