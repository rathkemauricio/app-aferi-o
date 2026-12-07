// Exclusão da própria conta (pedido da Google Play e da LGPD): a pessoa apaga o próprio login sem depender de ninguém.
//
// Chamada da página /excluir-conta (app e web), com o JWT de quem vai ser excluído:
//   { confirmar: 'EXCLUIR' } → { ok }
//
// Segurança: a página confere a senha logo antes (novo login num cliente separado), e aqui só vale um login feito há
// menos de RECENTE_MIN minutos. Um token antigo esquecido num aparelho não consegue apagar a conta.
//
// O que é apagado: o login (auth.users) e, em cascata, o perfil (nome, e-mail, foto, papel, módulos), a agenda e o
// vínculo com o Google Agenda, a presença, os avisos e os pedidos de acesso. Os campos "criado_por" viram nulos.
// O que fica com a empresa: auditorias, contagens, aferições e demais registros de trabalho (guardam só o nome de
// quem fez, como texto) e a trilha de rastreabilidade (auditoria_log), que é registro da empresa.
//
// Regras: o dono da plataforma não se exclui por aqui; o último administrador de uma rede com outras contas ativas
// precisa passar a administração antes (senão a rede fica sem ninguém para liberar contas).
//
// Avisos: os administradores da rede e o dono da plataforma recebem "Conta excluída" na central de avisos (gatilho no
// registro da rastreabilidade, gravado depois que a exclusão deu certo).
//
// Publicar: npx supabase functions deploy excluir-conta --no-verify-jwt
import { admin, entrarComoAtor, registrarAcao } from '../_shared/ator.ts';
import { contaDe, ehDono } from '../_shared/conta.ts';
import { enviar, esc, layout } from '../_shared/mailer.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

/** Minutos que o login (conferência da senha) vale para excluir a conta. */
const RECENTE_MIN = 10;

async function emailDeConfirmacao(para: string, nome: string) {
  await enviar({
    para,
    assunto: 'Sua conta no EasyAudit foi excluída',
    html: layout({
      etiqueta: 'Conta excluída',
      titulo: 'Sua conta foi excluída',
      paragrafos: [
        `Olá${nome ? `, ${esc(nome)}` : ''}. Como você pediu, a conta <b style="color:#0f1f3d">${esc(para)}</b> foi excluída do EasyAudit.`,
        'Apagamos o seu login, nome, foto, permissões, agenda e avisos. Os registros de trabalho feitos para a empresa (auditorias, contagens, aferições) continuam com a empresa, só com o seu nome como autor, e o histórico de ações da empresa também é mantido.',
      ],
      rodape: 'Se não foi você quem pediu a exclusão, responda este e-mail.',
    }),
  });
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const conta = await contaDe(admin, req);
    if (!conta) return json(401, { erro: 'Sessão expirada. Entre de novo para excluir a conta.' });
    const body = await req.json().catch(() => ({}));
    if (body?.confirmar !== 'EXCLUIR') return json(400, { erro: 'Confirme a exclusão digitando EXCLUIR.' });

    const u = conta.user;
    const ultimoLogin = u.last_sign_in_at ? new Date(u.last_sign_in_at).getTime() : 0;
    if (Date.now() - ultimoLogin > RECENTE_MIN * 60_000) return json(401, { erro: 'Por segurança, confirme a sua senha de novo antes de excluir a conta.' });
    if (ehDono(u)) return json(403, { erro: 'A conta do dono da plataforma não pode ser excluída por aqui.' });

    const p = conta.perfil;
    // Último administrador de uma rede com outras contas ativas: a rede ficaria sem quem libera contas.
    if (p?.empresa_id && p.papel === 'admin' && !p.filial_id) {
      const { data: outras } = await admin.from('profiles').select('papel').eq('empresa_id', p.empresa_id).eq('ativo', true).is('filial_id', null).neq('user_id', u.id);
      if (outras?.length && !outras.some(o => o.papel === 'admin')) {
        return json(409, { erro: 'Você é o único administrador da empresa e há outras contas ativas. Em "Usuários e permissões", torne outra conta administradora (ou inative as demais) e depois exclua a sua.' });
      }
    }

    entrarComoAtor(u.id); // rastreabilidade: a exclusão fica registrada em nome de quem pediu
    const email = (u.email ?? p?.email ?? '').toLowerCase();
    const nome = p?.nome?.trim() ?? '';
    const filial = p?.filial_id
      ? ((await admin.from('filiais').select('codigo,nome').eq('id', p.filial_id).maybeSingle()).data as { codigo: string; nome: string } | null)
      : null;

    // Conta de filial: o e-mail da filial passa a ser o de outra conta ativa dela (ou nenhum).
    if (p?.filial_id) {
      const { data: outra } = await admin.from('profiles').select('email').eq('filial_id', p.filial_id).eq('empresa_id', p.empresa_id).eq('ativo', true).neq('user_id', u.id).order('created_at').limit(1);
      await admin.from('filiais').update({ email: (outra?.[0]?.email as string | undefined) ?? null }).eq('id', p.filial_id).eq('empresa_id', p.empresa_id);
    }

    const { error } = await admin.auth.admin.deleteUser(u.id);
    if (error) {
      // Algum vínculo impediu apagar o login (ex.: arquivo antigo no Storage em nome da conta). Plano B: o login é
      // anonimizado pelo próprio Supabase (sem e-mail nem telefone, não entra mais) e os dados pessoais são apagados.
      console.error('deleteUser', error);
      const { error: e2 } = await admin.auth.admin.deleteUser(u.id, true);
      if (e2) throw new Error(`Não foi possível excluir a conta: ${e2.message}`);
      for (const [tabela, coluna] of [['agenda_google', 'user_id'], ['presenca', 'user_id'], ['notificacoes', 'user_id'], ['pedidos_acesso', 'user_id'], ['agenda_eventos', 'dono'], ['profiles', 'user_id']] as const) {
        const { error: e3 } = await admin.from(tabela).delete().eq(coluna, u.id);
        if (e3) console.error(`limpar ${tabela}`, e3);
      }
    }

    // Só depois de excluída: o registro dispara o aviso aos administradores da rede e ao dono (gatilho
    // private.aviso_conta_excluida, migração 20261201000300). O perfil já não existe: nome e e-mail vão junto.
    await registrarAcao({
      userId: u.id, empresaId: p?.empresa_id ?? null, acao: 'excluiu a própria conta', tabela: 'funcao:excluir-conta', alvo: email,
      nome, email, filial: filial ? `${filial.codigo} · ${filial.nome}` : undefined, detalhes: { papel: p?.papel ?? null },
    });
    if (email) await emailDeConfirmacao(email, nome).catch(e => console.error('email', e));
    return json(200, { ok: true });
  } catch (e) {
    return json(500, { erro: e instanceof Error ? e.message : 'Erro inesperado no servidor.' });
  }
});
