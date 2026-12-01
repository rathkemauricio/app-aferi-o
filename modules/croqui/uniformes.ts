import { BANDEIRAS } from '../../lib/data';

/** Uniforme por bandeira (camisa, detalhes do boné e da faixa, calça). As demais usam as cores da bandeira. */
const UNIFORMES: Record<string, { camisa: string; detalhe: string; calca: string }> = {
  ipiranga: { camisa: '#0b4ea2', detalhe: '#ffcc00', calca: '#1c2b4a' },
  shell: { camisa: '#dd1d21', detalhe: '#ffd500', calca: '#2b2d33' },
  petrobras: { camisa: '#009b3a', detalhe: '#ffd500', calca: '#1f3b2c' },
};

export function uniforme(bandeira: string) {
  const u = UNIFORMES[bandeira];
  if (u) return u;
  const b = BANDEIRAS[bandeira] ?? BANDEIRAS.branca ?? { c: '#6b7280', tc: '#ffffff' };
  return { camisa: b.c, detalhe: b.tc, calca: '#2f3640' };
}

/** Tons de pele dos frentistas (variam por pessoa). */
export const PELES = ['#f1c27d', '#c68642', '#8d5524', '#e0ac69', '#ffdbac'];
