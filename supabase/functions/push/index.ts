// Notificação no celular de um aviso da central (push). Chamada pelo banco, não pelo app: o gatilho em notificacoes
// (migração 20261201000600_push_celular) chama com { id } e o cabeçalho x-push-token.
// Envia pelo Expo Push (que entrega pelo Firebase no Android) para todos os aparelhos da conta do aviso e apaga os
// tokens de aparelhos que não existem mais (app desinstalado).
//
// Secrets: PUSH_TOKEN (o mesmo valor do segredo 'push_token' no Vault). Opcional: EXPO_ACCESS_TOKEN, se o projeto no
// Expo exigir "Enhanced Security for Push Notifications".
// Publicar: npx supabase functions deploy push --no-verify-jwt
import { createClient } from 'npm:@supabase/supabase-js@2.57.0';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const TOKEN = Deno.env.get('PUSH_TOKEN') ?? '';
const EXPO_ACCESS_TOKEN = Deno.env.get('EXPO_ACCESS_TOKEN') ?? '';
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function iguais(a: string, b: string) {
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

type Ticket = { status: 'ok' | 'error'; message?: string; details?: { error?: string } };

Deno.serve(async req => {
  if (req.method !== 'POST') return json(405, { erro: 'Use POST.' });
  if (!TOKEN || !iguais(req.headers.get('x-push-token') ?? '', TOKEN)) return json(401, { erro: 'Não autorizado.' });
  try {
    const { id } = await req.json().catch(() => ({ id: null }));
    if (!id) return json(400, { erro: 'Aviso não informado.' });
    const { data: aviso } = await admin.from('notificacoes').select('id,user_id,titulo,corpo,link,lida_em').eq('id', id).maybeSingle();
    if (!aviso || aviso.lida_em) return json(200, { ok: true, enviados: 0 });
    const { data: tokens } = await admin.from('push_tokens').select('token').eq('user_id', aviso.user_id);
    const destinos = (tokens ?? []).map(t => t.token as string);
    if (!destinos.length) return json(200, { ok: true, enviados: 0 });

    const mensagens = destinos.map(to => ({
      to, title: aviso.titulo, body: aviso.corpo, sound: 'default', priority: 'high', channelId: 'avisos',
      data: { id: aviso.id, link: aviso.link ?? '/avisos' },
    }));
    const r = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${EXPO_ACCESS_TOKEN}` } : {}) },
      body: JSON.stringify(mensagens),
    });
    const resposta = await r.json().catch(() => null) as { data?: Ticket[]; errors?: unknown } | null;
    if (!r.ok) throw new Error(`Expo Push ${r.status}: ${JSON.stringify(resposta?.errors ?? resposta)}`);

    // Aparelho que não existe mais: tira da lista (não adianta tentar de novo).
    const mortos = (resposta?.data ?? []).map((t, i) => (t.details?.error === 'DeviceNotRegistered' ? destinos[i] : null)).filter(Boolean) as string[];
    if (mortos.length) await admin.from('push_tokens').delete().in('token', mortos);
    const falhas = (resposta?.data ?? []).filter(t => t.status === 'error');
    if (falhas.length) console.error('push: tickets com erro', JSON.stringify(falhas));
    return json(200, { ok: true, enviados: destinos.length - falhas.length, falhas: falhas.map(f => f.details?.error ?? f.message) });
  } catch (e) {
    console.error('push', e);
    return json(500, { erro: e instanceof Error ? e.message : 'Erro inesperado.' });
  }
});
