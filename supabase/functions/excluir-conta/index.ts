// Exclusão da própria conta (exigência da Play Store e direito do titular na LGPD, art. 18).
//
// Chamada do app (supabase.functions.invoke('excluir-conta', { body })), com o JWT de quem está logado:
//   { confirmar: 'EXCLUIR' }  → apaga a conta de quem chamou → { ok }
//
// O que é apagado: o login (auth.users) e, em cascata, o perfil, a presença, o vínculo com o Google Agenda, as
// notificações e os pedidos de acesso da conta. Os registros de operação da empresa (auditorias, contagens etc.)
// continuam com a empresa (são dados do Cliente); colunas "criado_por" ficam vazias (ON DELETE SET NULL).
// O registro em auditoria_log é mantido (Marco Civil, art. 15) e ganha uma linha "excluiu a própria conta".
//
// Bloqueios: o dono da plataforma não se exclui por aqui; o último administrador ativo de uma empresa que ainda
// tem outras contas ativas precisa antes passar a administração para outra pessoa (senão a empresa fica sem gestor).
//
// Publicar: npx supabase functions deploy excluir-conta --no-verify-jwt
// (o JWT é conferido aqui dentro, como nas outras funções)
import { admin, registrarAcao } from '../_shared/ator.ts';
import { contaDe, ehDono } from '../_shared/conta.ts';
import { EMAIL_RE, enviar, layout } from '../_shared/mailer.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { erro: 'Use POST.' });
  try {
    const conta = await contaDe(admin, req);
    if (!conta) return json(401, { erro: 'Entre na sua conta para excluí-la.' });
    const body = await req.json().catch(() => ({})) as { confirmar?: string };
    if (String(body.confirmar ?? '').trim().toUpperCase() !== 'EXCLUIR') return json(400, { erro: 'Digite EXCLUIR para confirmar.' });

    const { user, perfil } = conta;
    if (ehDono(user)) return json(403, { erro: 'A conta do dono da plataforma não pode ser excluída pelo app.' });

    // Último administrador ativo de uma empresa que ainda tem outras contas ativas: precisa passar a administração.
    if (perfil?.empresa_id && perfil.papel === 'admin' && perfil.ativo) {
      const { data: outras, error } = await admin.from('profiles').select('user_id,papel')
        .eq('empresa_id', perfil.empresa_id).eq('ativo', true).neq('user_id', user.id);
      if (error) throw new Error(`Falha ao conferir a empresa: ${error.message}`);
      const restantes = outras ?? [];
      if (restantes.length > 0 && !restantes.some(o => o.papel === 'admin')) {
        return json(409, {
          erro: 'Você é o único administrador da sua empresa. Antes de excluir a conta, torne outra pessoa administradora em Usuários e permissões.',
        });
      }
    }

    const email = (user.email ?? perfil?.email ?? '').toLowerCase();
    await registrarAcao({
      userId: user.id, empresaId: perfil?.empresa_id ?? null, tabela: 'funcao:excluir-conta', acao: 'excluiu a própria conta', alvo: email,
    });

    const { error: e } = await admin.auth.admin.deleteUser(user.id);
    if (e) throw new Error(`Não foi possível excluir a conta: ${e.message}`);

    // Confirmação por e-mail (falha no envio não desfaz a exclusão).
    if (EMAIL_RE.test(email)) {
      await enviar({
        para: email,
        assunto: 'Sua conta do EasyAudit foi excluída',
        html: layout({
          titulo: 'Conta excluída',
          paragrafos: [
            'A sua conta do EasyAudit foi excluída a seu pedido. Seus dados de acesso e de perfil foram apagados.',
            'Registros de trabalho que pertencem à sua empresa (como auditorias e contagens) continuam com ela. Se você não pediu esta exclusão, responda este e-mail.',
          ],
        }),
      }).catch(err => console.error('excluir-conta: e-mail', err));
    }
    return json(200, { ok: true });
  } catch (err) {
    console.error('excluir-conta', err);
    return json(500, { erro: err instanceof Error ? err.message : 'Erro inesperado.' });
  }
});
