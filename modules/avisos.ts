import { useCollection } from '../lib/sync';
import { afericoesCol } from './afericoes/registros';
import { auditoriasCol } from './auditoria/store';
import { inventariosCol } from './coleta/store';
import { medicoesCol } from './tanques/store';

// Avisos nos cartões dos módulos (tela inicial): o que está aberto ou em andamento em cada um.

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export function useAvisoColeta() {
  const { list } = useCollection(inventariosCol);
  const n = list.filter(i => i.status !== 'encerrado').length;
  return n ? `${plural(n, 'inventário aberto', 'inventários abertos')}` : null;
}

export function useAvisoTanques() {
  const { list } = useCollection(medicoesCol);
  const n = list.filter(m => m.status === 'rascunho').length;
  return n ? `${plural(n, 'medição em andamento', 'medições em andamento')}` : null;
}

export function useAvisoAuditoria() {
  const { list } = useCollection(auditoriasCol);
  const n = list.filter(a => a.status !== 'concluida').length;
  return n ? `${plural(n, 'auditoria em andamento', 'auditorias em andamento')}` : null;
}

/** Aferições em andamento (gravadas no servidor desde a escolha da filial, até finalizar). */
export function useAvisoAfericoes() {
  const { list } = useCollection(afericoesCol);
  const n = list.filter(r => r.status === 'open').length;
  return n ? `${plural(n, 'aferição em andamento', 'aferições em andamento')}` : null;
}
