import type { Identidade } from '../../lib/identidade';
import { dataBR, esc, fmtNum } from '../../lib/util';
import { type capacidade, COR_CAMADA, CURTO_DIA, diaSemana, type LinhaPlano, ocupacao, rotuloTri, type Semana, type Tri, type VisitaPlano } from './plano';

/** Título impresso no topo do PDF (e nome do arquivo). */
export const tituloPlano = (tri: Tri) => `Plano do trimestre · ${rotuloTri(tri)}`;

const n1 = (v: number) => fmtNum(v, 1);

export function planoHtml(tri: Tri, linhas: { filial: { codigo: string; nome: string }; linha: LinhaPlano; camada: string; dias: number }[],
  visitas: VisitaPlano[], semanas: Semana[], cap: ReturnType<typeof capacidade>, auditores: number, marca: Identidade) {
  const titulo = tituloPlano(tri);
  const porDia = new Map<string, string[]>();
  visitas.forEach(v => {
    if (!v.item.data) return;
    ocupacao(v.item.data, v.dias).forEach((o, k) => {
      const txt = `<span class="cm" style="background:${COR_CAMADA[v.camada]}">${v.camada}</span> ${esc(v.filial.codigo)} ${esc(v.filial.nome)} · ${esc(v.titulo)}${k ? ` (${k + 1}º dia)` : ''}${v.item.feito_em ? ' ✓' : ''}`;
      porDia.set(o.iso, [...(porDia.get(o.iso) ?? []), txt]);
    });
  });
  const classif = linhas.map(l => `<tr><td>${esc(l.filial.codigo)} · ${esc(l.filial.nome)}</td>
    <td><span class="cm" style="background:${COR_CAMADA[l.camada as 'A']}">${l.camada}</span>${l.linha.sobe ? ' ↑' : ''}</td>
    <td>${l.linha.tipo === 'combinada' ? 'Combinada' : 'Simples'}</td><td>${l.linha.porte === 'grande' ? 'Grande' : 'Pequena'}</td>
    <td>${l.linha.visitas.length}</td><td>${n1(l.dias)}</td></tr>`).join('');
  const agenda = semanas.map(s => {
    const dias = s.dias.filter(d => d.dentro).map(d => {
      const nome = `${CURTO_DIA[diaSemana(d.iso)]} ${dataBR(d.iso).slice(0, 5)}`;
      if (d.dow === 5) return `<tr class="sex"><td>${nome}</td><td>${d.feriado ? `Feriado: ${esc(d.feriado)}. Fechamento na quinta ou na segunda.` : 'Fechamento: comunicar as auditorias da semana, finalizar e comunicar o inventário.'}</td></tr>`;
      if (d.feriado || d.bloqueio) return `<tr class="off"><td>${nome}</td><td>${esc(d.feriado ? `Feriado: ${d.feriado}` : d.bloqueio ?? '')}</td></tr>`;
      const l = porDia.get(d.iso) ?? [];
      return `<tr><td>${nome}</td><td>${l.length ? l.join('<br>') : '<span class="vazio">Livre</span>'}</td></tr>`;
    }).join('');
    return `<tr class="sem"><th colspan="2">Semana ${s.n}</th></tr>${dias}`;
  }).join('');
  const faltam = visitas.filter(v => !v.item.data);
  const aMarcar = faltam.length ? `<h2>Visitas a marcar (${faltam.length})</h2><p>${faltam.map(v => `${esc(v.filial.codigo)} ${esc(v.titulo)}`).join(' · ')}</p>` : '';
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>
@page{size:A4 portrait;margin:10mm}*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;margin:0;color:#111;font-size:10px}
.cab{background:#07345a;color:#fff;padding:7mm 8mm 6mm;border-bottom:2px solid #e7b923;margin-bottom:6mm}.rede{font-size:9px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;margin-bottom:4px}
h1{font-size:18px;margin:0}h2{font-size:13px;color:#07345a;margin:14px 0 6px}p{margin:0 0 6px;line-height:1.4}
.kpis{display:flex;gap:6px;margin-bottom:6px}.kpi{flex:1;border:1px solid #ccc;border-radius:4px;padding:6px}.kpi b{display:block;font-size:15px}.kpi span{font-size:8px;color:#555;text-transform:uppercase}
table{width:100%;border-collapse:collapse;font-size:9px}th,td{border:1px solid #bbb;padding:4px 5px;text-align:left;vertical-align:top}th{background:#e7b923;font-size:8px;text-transform:uppercase}
tr.sem th{background:#07345a;color:#fff}tr.sex td{background:#fbf3dc;color:#555}tr.off td{color:#999}.vazio{color:#aaa}td:first-child{width:62px;white-space:nowrap}
.cm{display:inline-block;color:#fff;font-weight:800;border-radius:3px;padding:0 4px;font-size:8px}.neg{color:#c62828}
@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body>
<div class="cab"><div class="rede">${esc(marca.nome.toUpperCase())} • PREVENÇÃO DE PERDAS</div><h1>${esc(titulo)}</h1></div>
<div class="kpis">
<div class="kpi"><span>Dias de campo</span><b>${cap.diasCampo} × ${auditores}</b></div>
<div class="kpi"><span>Inventário + SGI (dias)</span><b>${n1(cap.obrigatorio)}</b></div>
<div class="kpi"><span>Visitas extras (dias)</span><b>${n1(cap.extras)}</b></div>
<div class="kpi"><span>Saldo (dias)</span><b class="${cap.saldo < 0 ? 'neg' : ''}">${cap.saldo > 0 ? '+' : ''}${n1(cap.saldo)}</b></div>
</div>
<p>Toda filial tem inventário e SGI no trimestre; a camada soma visitas extras. Segunda a quinta em campo, sexta é fechamento.</p>
<h2>Classificação das filiais</h2>
<table><thead><tr><th>Filial</th><th>Camada</th><th>Tipo</th><th>Porte</th><th>Visitas</th><th>Dias</th></tr></thead><tbody>${classif}</tbody></table>
<h2>Agenda do trimestre</h2>
<table><tbody>${agenda}</tbody></table>
${aMarcar}
</body></html>`;
}
