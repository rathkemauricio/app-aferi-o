// Avisos do dono da plataforma por e-mail (os mesmos do sino: novo cadastro, nova rede, conta que entrou numa rede,
// rede no limite do plano, análise de IA com erro e conta excluída).
//
// Chamada pelo banco, não pelo app: o pg_cron roda a cada 5 min (migração 20261201000500_avisos_dono_email) e, se houver
// aviso do dono ainda sem e-mail, chama esta função com o cabeçalho x-avisos-token. Ela junta os avisos pendentes com
// mais de 1 minuto (tempo para o convite completar o "Novo cadastro" com a rede) num e-mail só e marca email_em.
// Falha no envio: nada é marcado e a próxima rodada tenta de novo.
//
// Secrets: AVISOS_TOKEN (o mesmo valor do segredo 'avisos_dono_token' no Vault do banco); DONO_EMAIL opcional.
// Publicar: npx supabase functions deploy avisos-email --no-verify-jwt
import { createClient } from 'npm:@supabase/supabase-js@2.57.0';
import { DONO_EMAIL } from '../_shared/conta.ts';
import { APP_URL, enviar, esc, layout } from '../_shared/mailer.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const TOKEN = Deno.env.get('AVISOS_TOKEN') ?? '';
/** Mesmos tipos dos gatilhos de avisos do dono (migrações 20261201000300 e 20261201000400). */
const TIPOS_DONO = ['dono_cadastro', 'dono_conta_rede', 'dono_rede', 'dono_limite', 'dono_ia_erro', 'conta_excluida'];
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type Aviso = { id: string; tipo: string; titulo: string; corpo: string; link: string | null; criada_em: string };

/** Comparação em tempo constante (o token não vaza pela demora da resposta). */
function iguais(a: string, b: string) {
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const hora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

Deno.serve(async req => {
  if (req.method !== 'POST') return json(405, { erro: 'Use POST.' });
  if (!TOKEN || !iguais(req.headers.get('x-avisos-token') ?? '', TOKEN)) return json(401, { erro: 'Não autorizado.' });
  try {
    const { data: dono } = await admin.from('profiles').select('user_id').eq('email', DONO_EMAIL).maybeSingle();
    if (!dono) return json(200, { ok: true, enviados: 0, motivo: 'sem conta do dono' });

    const { data, error } = await admin.from('notificacoes').select('id,tipo,titulo,corpo,link,criada_em')
      .eq('user_id', dono.user_id).in('tipo', TIPOS_DONO).is('email_em', null)
      .lt('criada_em', new Date(Date.now() - 60_000).toISOString())
      .order('criada_em', { ascending: true }).limit(50);
    if (error) throw new Error(error.message);
    const avisos = (data ?? []) as Aviso[];
    if (!avisos.length) return json(200, { ok: true, enviados: 0 });

    const um = avisos.length === 1 ? avisos[0] : null;
    await enviar({
      para: DONO_EMAIL,
      assunto: um ? `EasyAudit · ${um.titulo}` : `EasyAudit · ${avisos.length} avisos da plataforma`,
      html: layout({
        etiqueta: 'Avisos da plataforma',
        titulo: um ? um.titulo : `${avisos.length} avisos da plataforma`,
        paragrafos: avisos.map(a => `<b style="color:#0f1f3d">${esc(a.titulo)}</b> <span style="color:#6b7280">· ${esc(hora(a.criada_em))}</span><br>${esc(a.corpo)}`),
        botao: { texto: 'Abrir os avisos', url: `${APP_URL}/${um?.link ? um.link.replace(/^\//, '') : 'avisos'}` },
        rodape: 'Você recebe este e-mail por ser o dono do EasyAudit. Os mesmos avisos ficam no sino do app.',
      }),
    });

    const { error: e2 } = await admin.from('notificacoes').update({ email_em: new Date().toISOString() }).in('id', avisos.map(a => a.id));
    if (e2) console.error('marcar email_em', e2);
    return json(200, { ok: true, enviados: avisos.length });
  } catch (e) {
    console.error('avisos-email', e);
    return json(500, { erro: e instanceof Error ? e.message : 'Erro inesperado.' });
  }
});
