// Central de avisos (tabela notificacoes): os avisos nascem no banco, por gatilhos, e chegam ao vivo pelo Realtime.
// Um único estado por app (lista + não lidas), ligado em app/(app)/_layout.tsx; sino e tela "Avisos" só leem.
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { supabase } from './supabase';

export type Aviso = {
  id: string; tipo: string; modulo: string | null; titulo: string; corpo: string; link: string | null;
  criada_em: string; lida_em: string | null;
};

type Estado = { lista: Aviso[]; carregado: boolean };
let estado: Estado = { lista: [], carregado: false };
const ouvintes = new Set<() => void>();
const mudar = (novo: Partial<Estado>) => { estado = { ...estado, ...novo }; ouvintes.forEach(f => f()); };
const assinar = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };

const LIMITE = 80;
const CAMPOS = 'id,tipo,modulo,titulo,corpo,link,criada_em,lida_em';

async function carregar() {
  if (!supabase) return;
  const { data, error } = await supabase.from('notificacoes').select(CAMPOS).order('criada_em', { ascending: false }).limit(LIMITE);
  if (!error) mudar({ lista: (data ?? []) as Aviso[], carregado: true });
}

/** Liga a central para a conta logada: carrega, escuta novidades e recarrega ao voltar ao app. */
export function useCentralDeAvisos(userId: string | null, aoChegar?: (a: Aviso) => void) {
  useEffect(() => {
    if (!supabase || !userId) { mudar({ lista: [], carregado: false }); return; }
    const sb = supabase;
    void carregar();
    const canal = sb.channel(`avisos:${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notificacoes', filter: `user_id=eq.${userId}` }, p => {
        const a = p.new as Aviso;
        if (estado.lista.some(x => x.id === a.id)) return;
        mudar({ lista: [a, ...estado.lista].slice(0, LIMITE) });
        aoChegar?.(a);
      })
      .subscribe();
    const app = AppState.addEventListener('change', s => { if (s === 'active') void carregar(); });
    return () => { app.remove(); void sb.removeChannel(canal); };
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function useAvisos() {
  const e = useSyncExternalStore(assinar, () => estado, () => estado);
  return { ...e, naoLidas: e.lista.filter(a => !a.lida_em).length };
}

export async function marcarLida(id: string) {
  const agora = new Date().toISOString();
  if (!estado.lista.some(a => a.id === id && !a.lida_em)) return;
  mudar({ lista: estado.lista.map(a => (a.id === id ? { ...a, lida_em: agora } : a)) });
  await supabase?.from('notificacoes').update({ lida_em: agora }).eq('id', id);
}

export async function marcarTodasLidas() {
  const agora = new Date().toISOString();
  if (!estado.lista.some(a => !a.lida_em)) return;
  mudar({ lista: estado.lista.map(a => (a.lida_em ? a : { ...a, lida_em: agora })) });
  await supabase?.from('notificacoes').update({ lida_em: agora }).is('lida_em', null);
}

export async function apagarLidas() {
  mudar({ lista: estado.lista.filter(a => !a.lida_em) });
  await supabase?.from('notificacoes').delete().not('lida_em', 'is', null);
}

export const recarregarAvisos = carregar;
