// Contas da empresa, pelo administrador da empresa (tela "Usuários e permissões").
//
// Chamada do app (supabase.functions.invoke('usuarios', { body })), com o JWT de quem está logado:
//   { acao: 'convidar', email, nome, papel: 'usuario'|'admin', modulos: string[] }
//        convida por e-mail para a empresa de quem chamou: a pessoa recebe o link, cria a própria senha e entra
//        já com o papel e os módulos escolhidos. Conta que já existe sem empresa é ligada à empresa. → { ok, user_id }
//   { acao: 'reenviar', user_id }      envia de novo o link de acesso (convite não aceito ou senha esquecida) → { ok }
//   { acao: 'criar', email, nome, senha, papel, modulos }   (antigo) cria a conta com senha inicial → { ok, user_id }
//   { acao: 'editar', user_id, nome?, email?, senha? }      altera nome, e-mail e/ou senha de uma conta da empresa → { ok }
//   { acao: 'status', user_id, ativo }                      inativa ou reativa uma conta da empresa → { ok }
//   { acao: 'acesso_filial', filial_id, email, setor?: 'pista'|'conveniencia', modulos?, user_id? }  conta da filial:
//        cria uma conta nova da filial (uma filial pode ter várias) ou, com user_id, troca o e-mail/categoria/módulos
//        de uma que ela já tem; reativa e envia o link para criar a senha. A conta só vê os dados da própria filial
//        (as políticas "Filial so a propria" do banco) → { ok, user_id }
//   { acao: 'ajustar_filial', user_id, setor?, modulos? }   muda categoria e/ou módulos sem mandar e-mail → { ok }
//   { acao: 'bloquear_filial', filial_id, user_id? }  bloqueia uma conta da filial (ou todas, sem user_id) → { ok }
//   { acao: 'aceitar_pedido', pedido_id, papel, modulos }  aprova o pedido de quem pediu para entrar na rede: a conta
//        passa a ser da empresa, com o papel e os módulos escolhidos, e a pessoa recebe um e-mail → { ok }
//   { acao: 'recusar_pedido', pedido_id }        recusa o pedido (a conta continua sem empresa) → { ok }
//
// Regras: só administrador ativo de empresa ativa; só contas da própria empresa; módulos limitados aos do plano;
// contas ativas limitadas ao plano (o banco também confere, pelo gatilho profiles_limite_contas).
//
// Publicar: npx supabase functions deploy usuarios --no-verify-jwt
// Secret opcional: APP_URL (endereço do EasyAudit na web) para o link do convite; sem ele, usa o endereço de onde
// o administrador chamou (painel web).
import { admin, entrarComoAtor, registrarAcao } from '../_shared/ator.ts';
import { contaDe, type Empresa } from '../_shared/conta.ts';
import { APP_URL, EMAIL_RE, enviar, esc, layout } from '../_shared/mailer.ts';
import { responderPedido } from '../_shared/pedidos.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const emailEmUso = (error: unknown) => /already|registered|exists/i.test(String((error as { message?: string })?.message ?? '')) || (error as { code?: string } | null)?.code === 'email_exists';
const limiteAtingido = (error: unknown) => /limite de contas/i.test(String((error as { message?: string })?.message ?? ''));
/** Login bloqueado "para sempre" no servidor (a pessoa não consegue entrar nem renovar a sessão). */
const BANIDO = '876000h';

type Ctx = { empresa: Empresa; eu: string; euNome: string; origem: string };
type Convite = { email?: string; nome?: string; senha?: string; papel?: string; modulos?: unknown };

// Links dos e-mails: sempre o endereço do EasyAudit na web (APP_URL), mesmo se o convite sair do app do celular.
const enderecoApp = (_ctx: Ctx) => APP_URL;

/** Contas ativas que ocupam vaga do plano (as contas de filial não ocupam). */
async function contasAtivas(empresaId: string) {
  const { count } = await admin.from('profiles').select('user_id', { count: 'exact', head: true }).eq('empresa_id', empresaId).eq('ativo', true).is('filial_id', null);
  return count ?? 0;
}
function lerConvite(body: Convite, empresa: Empresa) {
  const email = String(body.email ?? '').trim().toLowerCase();
  const nome = String(body.nome ?? '').trim().slice(0, 80);
  const papel = body.papel === 'admin' ? 'admin' : 'usuario';
  // Só módulos do plano da empresa.
  const modulos = Array.isArray(body.modulos) ? [...new Set(body.modulos.map(String).filter(m => empresa.modulos.includes(m)))] : [];
  return { email, nome, papel, modulos };
}
function validar(c: ReturnType<typeof lerConvite>) {
  if (!EMAIL_RE.test(c.email)) return 'Informe um e-mail válido.';
  if (!c.nome) return 'Informe o nome da pessoa (aparece nos registros e relatórios).';
  if (c.papel === 'usuario' && !c.modulos.length) return 'Marque ao menos um módulo para a conta.';
  return null;
}
const semVaga = (empresa: Empresa, usadas: number) =>
  json(409, { erro: `O plano da empresa permite ${empresa.limite_contas} conta(s) ativa(s) e todas estão em uso (${usadas}). Inative uma conta ou fale com o EasyAudit para aumentar o plano.` });

async function emailDeAcesso(ctx: Ctx, para: string, nome: string, link: string, novo: boolean) {
  await enviar({
    para,
    assunto: novo ? `Convite para o EasyAudit · ${ctx.empresa.nome}` : `Seu acesso ao EasyAudit · ${ctx.empresa.nome}`,
    html: layout({
      etiqueta: novo ? 'Convite' : 'Acesso',
      titulo: novo ? 'Você foi convidado para o EasyAudit' : 'Seu acesso ao EasyAudit',
      paragrafos: [
        `Olá${nome ? `, ${esc(nome)}` : ''}! <b style="color:#0f1f3d">${esc(ctx.euNome)}</b> ${novo ? 'convidou você para usar' : 'liberou o seu acesso a'} o EasyAudit da empresa <b style="color:#0f1f3d">${esc(ctx.empresa.nome)}</b>.`,
      ],
      destaques: [{ rotulo: 'Empresa', valor: ctx.empresa.nome }, { rotulo: 'Seu login', valor: para }],
      passos: [
        novo ? 'Toque no botão abaixo e crie a sua senha.' : 'Toque no botão abaixo e defina a sua senha.',
        `Entre no app do celular ou em <a href="${APP_URL}" style="color:#0f1f3d;font-weight:700">${esc(APP_URL.replace(/^https?:\/\//, ''))}</a> com este e-mail e a senha.`,
        'O link vale por pouco tempo. Se expirar, peça ao administrador para enviar de novo.',
      ],
      botao: { texto: novo ? 'Criar minha senha' : 'Definir senha e entrar', url: link },
      rodape: 'Se você não esperava este convite, ignore este e-mail.',
    }),
  });
}

async function convidar(body: Convite, ctx: Ctx) {
  const c = lerConvite(body, ctx.empresa);
  const erro = validar(c);
  if (erro) return json(400, { erro });
  const usadas = await contasAtivas(ctx.empresa.id);
  if (usadas >= ctx.empresa.limite_contas) return semVaga(ctx.empresa, usadas);
  const voltar = `${enderecoApp(ctx)}/redefinir-senha?convite=1`;

  // Conta que já existe (a pessoa criou sozinha, antes do convite).
  const { data: existente } = await admin.from('profiles').select('user_id,empresa_id,nome').eq('email', c.email).maybeSingle();
  if (existente) {
    if (existente.empresa_id === ctx.empresa.id) return json(409, { erro: `${c.email} já é uma conta da sua empresa. Procure-a na lista para liberar ou alterar os módulos.` });
    if (existente.empresa_id) return json(409, { erro: `${c.email} já pertence a outra empresa no EasyAudit.` });
    const { error } = await admin.from('profiles').update({ empresa_id: ctx.empresa.id, nome: existente.nome || c.nome, papel: c.papel, modulos: c.papel === 'admin' ? [] : c.modulos, ativo: true }).eq('user_id', existente.user_id);
    if (error) return limiteAtingido(error) ? semVaga(ctx.empresa, usadas) : json(500, { erro: `Não foi possível ligar a conta à empresa: ${error.message}` });
    await admin.auth.admin.updateUserById(existente.user_id, { ban_duration: 'none' });
    const { data: l } = await admin.auth.admin.generateLink({ type: 'recovery', email: c.email, options: { redirectTo: voltar } });
    if (l?.properties?.action_link) await emailDeAcesso(ctx, c.email, existente.nome || c.nome, l.properties.action_link, false);
    return json(200, { ok: true, user_id: existente.user_id, existente: true });
  }

  const { data, error } = await admin.auth.admin.generateLink({ type: 'invite', email: c.email, options: { data: { nome: c.nome }, redirectTo: voltar } });
  if (error || !data.user || !data.properties?.action_link) {
    if (emailEmUso(error)) return json(409, { erro: `Já existe uma conta com ${c.email}.` });
    throw new Error(error?.message || 'Falha ao gerar o convite.');
  }
  // O gatilho do banco já criou o perfil (sem empresa); aqui ele entra na empresa com o papel e os módulos.
  const { error: e2 } = await admin.from('profiles').update({ empresa_id: ctx.empresa.id, email: c.email, nome: c.nome, papel: c.papel, ativo: true, modulos: c.papel === 'admin' ? [] : c.modulos }).eq('user_id', data.user.id);
  if (e2) {
    await admin.auth.admin.deleteUser(data.user.id).catch(() => undefined); // não deixa conta solta
    return limiteAtingido(e2) ? semVaga(ctx.empresa, usadas) : json(500, { erro: `Não foi possível preparar a conta: ${e2.message}` });
  }
  await emailDeAcesso(ctx, c.email, c.nome, data.properties.action_link, true);
  return json(200, { ok: true, user_id: data.user.id });
}

async function alvoDaEmpresa(id: string, ctx: Ctx) {
  const { data } = await admin.from('profiles').select('user_id,email,nome,empresa_id,ativo').eq('user_id', id).maybeSingle();
  return data && data.empresa_id === ctx.empresa.id ? data : null;
}

async function reenviar(body: { user_id?: string }, ctx: Ctx) {
  const alvo = await alvoDaEmpresa(String(body.user_id ?? ''), ctx);
  if (!alvo) return json(404, { erro: 'Conta não encontrada na sua empresa.' });
  if (!alvo.ativo) return json(400, { erro: 'A conta está inativa. Reative-a antes de enviar o acesso.' });
  const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email: alvo.email, options: { redirectTo: `${enderecoApp(ctx)}/redefinir-senha?convite=1` } });
  if (error || !data.properties?.action_link) throw new Error(error?.message || 'Falha ao gerar o link.');
  await emailDeAcesso(ctx, alvo.email, alvo.nome ?? '', data.properties.action_link, false);
  return json(200, { ok: true });
}

async function criar(body: Convite, ctx: Ctx) {
  const c = lerConvite(body, ctx.empresa);
  const erro = validar(c);
  if (erro) return json(400, { erro });
  const senha = String(body.senha ?? '');
  if (senha.length < 8) return json(400, { erro: 'A senha inicial precisa ter pelo menos 8 caracteres.' });
  const usadas = await contasAtivas(ctx.empresa.id);
  if (usadas >= ctx.empresa.limite_contas) return semVaga(ctx.empresa, usadas);
  const { data, error } = await admin.auth.admin.createUser({ email: c.email, password: senha, email_confirm: true, user_metadata: { nome: c.nome } });
  if (error || !data.user) {
    if (emailEmUso(error)) return json(409, { erro: `Já existe uma conta com ${c.email}. Use "Convidar" para ligá-la à sua empresa.` });
    if (/password/i.test(error?.message ?? '')) return json(400, { erro: `Senha recusada pelo servidor: ${error?.message}` });
    throw new Error(error?.message || 'Falha ao criar a conta.');
  }
  const { error: e2 } = await admin.from('profiles').update({ empresa_id: ctx.empresa.id, email: c.email, nome: c.nome, papel: c.papel, ativo: true, modulos: c.papel === 'admin' ? [] : c.modulos }).eq('user_id', data.user.id);
  if (e2) {
    await admin.auth.admin.deleteUser(data.user.id).catch(() => undefined);
    return limiteAtingido(e2) ? semVaga(ctx.empresa, usadas) : json(500, { erro: `Conta criada, mas o perfil não foi salvo: ${e2.message}` });
  }
  return json(200, { ok: true, user_id: data.user.id });
}

async function editar(body: { user_id?: string; nome?: string; email?: string; senha?: string }, ctx: Ctx) {
  const id = String(body.user_id ?? '');
  if (!id) return json(400, { erro: 'Conta não informada.' });
  if (id === ctx.eu) return json(400, { erro: 'Para alterar o seu e-mail ou a sua senha, use Minha conta.' });
  const alvo = await alvoDaEmpresa(id, ctx);
  if (!alvo) return json(404, { erro: 'Conta não encontrada na sua empresa.' });
  const nome = body.nome === undefined ? undefined : String(body.nome).trim().slice(0, 80);
  const email = body.email === undefined ? undefined : String(body.email).trim().toLowerCase();
  const senha = body.senha ? String(body.senha) : undefined;
  if (nome !== undefined && !nome) return json(400, { erro: 'O nome não pode ficar vazio.' });
  if (email !== undefined && !EMAIL_RE.test(email)) return json(400, { erro: 'Informe um e-mail válido.' });
  if (senha !== undefined && senha.length < 8) return json(400, { erro: 'A nova senha precisa ter pelo menos 8 caracteres.' });

  const mudancaAuth: Record<string, unknown> = {};
  if (email !== undefined && email !== alvo.email) { mudancaAuth.email = email; mudancaAuth.email_confirm = true; }
  if (senha !== undefined) mudancaAuth.password = senha;
  if (nome !== undefined) mudancaAuth.user_metadata = { nome };
  if (Object.keys(mudancaAuth).length) {
    const { error } = await admin.auth.admin.updateUserById(id, mudancaAuth);
    if (error) {
      if (emailEmUso(error)) return json(409, { erro: `Já existe outra conta com ${email}.` });
      if (/password/i.test(error.message)) return json(400, { erro: `Senha recusada pelo servidor: ${error.message}` });
      throw new Error(error.message);
    }
  }
  const perfil: Record<string, unknown> = {};
  if (nome !== undefined) perfil.nome = nome;
  if (email !== undefined) perfil.email = email;
  if (Object.keys(perfil).length) {
    const { error } = await admin.from('profiles').update(perfil).eq('user_id', id);
    if (error) throw new Error(`Login alterado, mas o perfil não foi salvo: ${error.message}`);
  }
  return json(200, { ok: true });
}

async function status(body: { user_id?: string; ativo?: boolean }, ctx: Ctx) {
  const id = String(body.user_id ?? '');
  if (!id) return json(400, { erro: 'Conta não informada.' });
  if (id === ctx.eu) return json(400, { erro: 'Você não pode inativar a própria conta.' });
  const alvo = await alvoDaEmpresa(id, ctx);
  if (!alvo) return json(404, { erro: 'Conta não encontrada na sua empresa.' });
  const ativo = body.ativo === true;
  if (ativo && !alvo.ativo) {
    const usadas = await contasAtivas(ctx.empresa.id);
    if (usadas >= ctx.empresa.limite_contas) return semVaga(ctx.empresa, usadas);
  }
  // Perfil primeiro: se o limite do plano barrar, o login nem é liberado.
  const { error: e2 } = await admin.from('profiles').update({ ativo }).eq('user_id', id);
  if (e2) return limiteAtingido(e2) ? semVaga(ctx.empresa, await contasAtivas(ctx.empresa.id)) : json(500, { erro: `Não foi possível ${ativo ? 'reativar' : 'inativar'} a conta: ${e2.message}` });
  const { error: e1 } = await admin.auth.admin.updateUserById(id, { ban_duration: ativo ? 'none' : BANIDO });
  if (e1) throw new Error(`Perfil ${ativo ? 'liberado' : 'bloqueado'}, mas o login não: ${e1.message}`);
  return json(200, { ok: true });
}

// ---------- Acesso da filial ----------
// Uma filial pode ter várias contas (ex.: pista e conveniência). Todas veem os dados da própria filial e o que as
// outras fazem; a categoria só identifica a conta. O administrador escolhe os módulos de cada conta (Agenda fica fora).
const SETORES: Record<string, string> = { pista: 'Pista', conveniencia: 'Conveniência' };
const NOMES_MODULOS: Record<string, string> = {
  coleta: 'Contagens', tanques: 'Conferência de Estoque', afericoes: 'Aferições', croqui: 'Croqui', auditoria: 'Auditoria',
  riscos: 'Mapa de Risco', tempos: 'Tempos e Movimentos', inventarios: 'Inventários',
};
const lerSetor = (v: unknown) => (v === 'pista' || v === 'conveniencia' ? v : null);
/** Módulos que a conta de filial pode ter: os do plano da empresa, menos a Agenda (visitas da auditoria). */
function lerModulosFilial(v: unknown, empresa: Empresa) {
  if (!Array.isArray(v)) return null;
  return [...new Set(v.map(String).filter(m => m !== 'agenda' && empresa.modulos.includes(m)))];
}

async function filialDaEmpresa(id: string, ctx: Ctx) {
  const { data } = await admin.from('filiais').select('id,codigo,nome,email').eq('id', id).eq('empresa_id', ctx.empresa.id).is('deleted_at', null).maybeSingle();
  return data;
}
/** filiais.email = e-mail da primeira conta ativa da filial (aparece no cadastro; as contas ficam em profiles). */
async function atualizarEmailDaFilial(filialId: string, ctx: Ctx) {
  const { data } = await admin.from('profiles').select('email').eq('filial_id', filialId).eq('empresa_id', ctx.empresa.id).eq('ativo', true).order('created_at').limit(1);
  await admin.from('filiais').update({ email: (data?.[0]?.email as string | undefined) ?? null }).eq('id', filialId).eq('empresa_id', ctx.empresa.id);
}
const nomeDaConta = (f: { codigo: string; nome: string }, setor: string | null) =>
  `Filial ${f.codigo} · ${f.nome}${setor ? ` · ${SETORES[setor]}` : ''}`.slice(0, 80);

async function emailDaFilial(ctx: Ctx, para: string, filial: string, setor: string | null, modulos: string[], link: string) {
  const nomes = modulos.map(m => NOMES_MODULOS[m] ?? m);
  await enviar({
    para,
    assunto: `Acesso da filial ${filial} ao EasyAudit · ${ctx.empresa.nome}`,
    html: layout({
      etiqueta: 'Acesso da filial',
      titulo: 'A sua filial já pode usar o EasyAudit',
      paragrafos: [
        `<b style="color:#0f1f3d">${esc(ctx.euNome)}</b> liberou o acesso da filial ao EasyAudit da empresa <b style="color:#0f1f3d">${esc(ctx.empresa.nome)}</b>. Com ele você vê e lança os dados da sua filial nos módulos liberados. As outras contas da filial veem o que você faz, e você vê o que elas fazem.`,
      ],
      destaques: [
        { rotulo: 'Filial', valor: filial },
        ...(setor ? [{ rotulo: 'Categoria', valor: SETORES[setor] }] : []),
        { rotulo: 'Empresa', valor: ctx.empresa.nome }, { rotulo: 'Login', valor: para },
        { rotulo: nomes.length > 1 ? 'Módulos' : 'Módulo', valor: nomes.join(', ') || 'Contagens' },
      ],
      passos: [
        'Toque no botão abaixo e crie a sua senha.',
        `Entre no app do celular ou em <a href="${APP_URL}" style="color:#0f1f3d;font-weight:700">${esc(APP_URL.replace(/^https?:\/\//, ''))}</a> com este e-mail e a senha.`,
        ...(modulos.includes('coleta') ? ['Em Contagens, escolha como a filial conta: com leitor de código ou pelo celular (lista, câmera ou digitando).'] : []),
      ],
      botao: { texto: 'Criar a senha', url: link },
      rodape: 'O link vale por pouco tempo. Se expirar, peça ao administrador para enviar de novo. Se você não esperava este e-mail, ignore-o.',
    }),
  });
}

/**
 * Cria uma conta da filial ou, com user_id, ajusta uma que a filial já tem (e-mail, categoria, módulos), reativa e
 * manda o link de novo. Sem user_id, um e-mail que já é conta desta filial também é tratado como essa conta.
 */
async function acessoFilial(body: { filial_id?: string; email?: string; setor?: unknown; modulos?: unknown; user_id?: string }, ctx: Ctx) {
  const f = await filialDaEmpresa(String(body.filial_id ?? ''), ctx);
  if (!f) return json(404, { erro: 'Filial não encontrada na sua empresa.' });
  const email = String(body.email ?? '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return json(400, { erro: 'Informe um e-mail válido para a conta da filial.' });

  const { data: doEmail } = await admin.from('profiles').select('user_id,empresa_id,filial_id,email,filial_setor,modulos').eq('email', email).maybeSingle();
  let atual: { user_id: string; email: string; filial_setor: string | null; modulos: string[] | null } | null = null;
  if (body.user_id) {
    const { data } = await admin.from('profiles').select('user_id,email,filial_setor,modulos').eq('user_id', String(body.user_id)).eq('filial_id', f.id).eq('empresa_id', ctx.empresa.id).maybeSingle();
    if (!data) return json(404, { erro: 'Conta não encontrada nesta filial.' });
    atual = data;
  } else if (doEmail?.filial_id === f.id && doEmail.empresa_id === ctx.empresa.id) {
    atual = doEmail;
  }
  if (doEmail && doEmail.user_id !== atual?.user_id) {
    if (doEmail.empresa_id && doEmail.empresa_id !== ctx.empresa.id) return json(409, { erro: `${email} já pertence a outra empresa no EasyAudit.` });
    if (doEmail.filial_id === f.id) return json(409, { erro: `${email} já é uma conta desta filial.` });
    if (doEmail.filial_id) return json(409, { erro: `${email} já é o acesso de outra filial.` });
    if (doEmail.empresa_id) return json(409, { erro: `${email} já é uma conta da auditoria. Use um e-mail próprio da filial.` });
  }

  const setor = body.setor === undefined ? (atual?.filial_setor ?? null) : lerSetor(body.setor);
  const modulos = lerModulosFilial(body.modulos, ctx.empresa) ?? (atual?.modulos?.length ? atual.modulos : ['coleta']);
  if (!modulos.length) return json(400, { erro: 'Marque ao menos um módulo para a conta da filial.' });
  const rotulo = `${f.codigo} · ${f.nome}`;
  const nome = nomeDaConta(f, setor);
  const voltar = `${enderecoApp(ctx)}/redefinir-senha?convite=1`;
  const perfilFilial = { empresa_id: ctx.empresa.id, filial_id: f.id, filial_setor: setor, email, nome, papel: 'usuario', modulos, ativo: true };

  let userId: string;
  let link: string | undefined;
  if (atual) {
    // Conta que a filial já tem: troca o e-mail (se mudou), reativa e manda o link de novo.
    userId = atual.user_id;
    if (atual.email !== email) {
      const { error } = await admin.auth.admin.updateUserById(userId, { email, email_confirm: true });
      if (error) return emailEmUso(error) ? json(409, { erro: `Já existe outra conta com ${email}.` }) : json(500, { erro: error.message });
    }
    await admin.auth.admin.updateUserById(userId, { ban_duration: 'none' });
    const { error } = await admin.from('profiles').update(perfilFilial).eq('user_id', userId);
    if (error) return json(500, { erro: `Não foi possível preparar a conta da filial: ${error.message}` });
    const { data: l } = await admin.auth.admin.generateLink({ type: 'recovery', email, options: { redirectTo: voltar } });
    link = l?.properties?.action_link;
  } else if (doEmail) {
    // Conta criada sozinha com este e-mail, sem empresa: vira uma conta da filial.
    userId = doEmail.user_id;
    const { error } = await admin.from('profiles').update(perfilFilial).eq('user_id', userId);
    if (error) return json(500, { erro: `Não foi possível ligar a conta à filial: ${error.message}` });
    await admin.auth.admin.updateUserById(userId, { ban_duration: 'none' });
    const { data: l } = await admin.auth.admin.generateLink({ type: 'recovery', email, options: { redirectTo: voltar } });
    link = l?.properties?.action_link;
  } else {
    const { data, error } = await admin.auth.admin.generateLink({ type: 'invite', email, options: { data: { nome }, redirectTo: voltar } });
    if (error || !data.user || !data.properties?.action_link) {
      if (emailEmUso(error)) return json(409, { erro: `Já existe uma conta com ${email}.` });
      throw new Error(error?.message || 'Falha ao gerar o convite.');
    }
    userId = data.user.id;
    link = data.properties.action_link;
    const { error: e2 } = await admin.from('profiles').update(perfilFilial).eq('user_id', userId);
    if (e2) {
      await admin.auth.admin.deleteUser(userId).catch(() => undefined);
      return json(500, { erro: `Não foi possível preparar a conta da filial: ${e2.message}` });
    }
  }
  await atualizarEmailDaFilial(f.id, ctx);
  if (link) await emailDaFilial(ctx, email, rotulo, setor, modulos, link);
  return json(200, { ok: true, user_id: userId });
}

/** Muda a categoria e/ou os módulos de uma conta da filial, sem mandar e-mail. */
async function ajustarFilial(body: { user_id?: string; setor?: unknown; modulos?: unknown }, ctx: Ctx) {
  const { data: p } = await admin.from('profiles').select('user_id,filial_id,filial_setor').eq('user_id', String(body.user_id ?? '')).eq('empresa_id', ctx.empresa.id).maybeSingle();
  if (!p?.filial_id) return json(404, { erro: 'Conta da filial não encontrada na sua empresa.' });
  const f = await filialDaEmpresa(p.filial_id, ctx);
  if (!f) return json(404, { erro: 'Filial não encontrada na sua empresa.' });
  const mud: Record<string, unknown> = {};
  if (body.setor !== undefined) { const s = lerSetor(body.setor); mud.filial_setor = s; mud.nome = nomeDaConta(f, s); }
  if (body.modulos !== undefined) {
    const m = lerModulosFilial(body.modulos, ctx.empresa);
    if (!m?.length) return json(400, { erro: 'Marque ao menos um módulo para a conta da filial.' });
    mud.modulos = m;
  }
  if (!Object.keys(mud).length) return json(200, { ok: true });
  const { error } = await admin.from('profiles').update(mud).eq('user_id', p.user_id);
  if (error) throw new Error(error.message);
  return json(200, { ok: true });
}

/** Bloqueia uma conta da filial (user_id) ou, sem user_id, todas as contas da filial. */
async function bloquearFilial(body: { filial_id?: string; user_id?: string }, ctx: Ctx) {
  const f = await filialDaEmpresa(String(body.filial_id ?? ''), ctx);
  if (!f) return json(404, { erro: 'Filial não encontrada na sua empresa.' });
  let q = admin.from('profiles').select('user_id').eq('filial_id', f.id).eq('empresa_id', ctx.empresa.id);
  if (body.user_id) q = q.eq('user_id', String(body.user_id));
  const { data: contas } = await q;
  for (const p of contas ?? []) {
    const { error } = await admin.from('profiles').update({ ativo: false }).eq('user_id', p.user_id);
    if (error) throw new Error(error.message);
    const { error: e1 } = await admin.auth.admin.updateUserById(p.user_id, { ban_duration: BANIDO });
    if (e1) throw new Error(`Acesso marcado como bloqueado, mas o login não: ${e1.message}`);
  }
  await atualizarEmailDaFilial(f.id, ctx);
  return json(200, { ok: true });
}

/* ---------- Pedidos de acesso (conta sem empresa que pediu para entrar na rede) ---------- */
async function responder(body: { pedido_id?: string; papel?: unknown; modulos?: unknown }, ctx: Ctx, aceitar: boolean) {
  const res = await responderPedido({ pedidoId: String(body.pedido_id ?? ''), aceitar, papel: body.papel, modulos: body.modulos, quem: { id: ctx.eu, nome: ctx.euNome }, somenteEmpresa: ctx.empresa.id });
  return json(res.status, res.body);
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const conta = await contaDe(admin, req);
    if (!conta) return json(401, { erro: 'Sessão expirada. Entre de novo no EasyAudit.' });
    entrarComoAtor(conta.user.id); // rastreabilidade: as gravações ficam em nome de quem pediu
    if (!conta.admin || !conta.empresa) return json(403, { erro: 'Somente o administrador da empresa cadastra usuários.' });
    const ctx: Ctx = {
      empresa: conta.empresa, eu: conta.user.id,
      euNome: conta.perfil?.nome?.trim() || conta.user.email || 'O administrador',
      origem: (req.headers.get('Origin') ?? '').replace(/\/$/, ''),
    };
    const body = await req.json().catch(() => ({}));
    if ((body.acao === 'convidar' || body.acao === 'reenviar' || body.acao === 'acesso_filial') && !enderecoApp(ctx)) {
      return json(400, { erro: 'Envie o convite pelo painel web (ou configure APP_URL no servidor) para o link apontar para o EasyAudit.' });
    }
    switch (body.acao) {
      case 'convidar': return await convidar(body, ctx);
      case 'reenviar': {
        const r = await reenviar(body, ctx);
        if (r.ok) {
          const { data: a } = await admin.from('profiles').select('email').eq('user_id', String(body.user_id ?? '')).maybeSingle();
          await registrarAcao({ userId: ctx.eu, empresaId: ctx.empresa.id, acao: 'reenviou o link de acesso', tabela: 'funcao:usuarios', alvo: (a?.email as string) ?? String(body.user_id ?? '') });
        }
        return r;
      }
      case 'criar': return await criar(body, ctx);
      case 'editar': return await editar(body, ctx);
      case 'status': return await status(body, ctx);
      case 'acesso_filial': return await acessoFilial(body, ctx);
      case 'bloquear_filial': return await bloquearFilial(body, ctx);
      case 'ajustar_filial': return await ajustarFilial(body, ctx);
      case 'aceitar_pedido': return await responder(body, ctx, true);
      case 'recusar_pedido': return await responder(body, ctx, false);
      default: return json(400, { erro: 'Ação desconhecida.' });
    }
  } catch (e) {
    return json(500, { erro: e instanceof Error ? e.message : 'Erro inesperado no servidor.' });
  }
});
