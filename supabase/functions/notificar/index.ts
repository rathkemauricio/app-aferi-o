// Avisos por e-mail chamados pelo app (supabase.functions.invoke('notificar', { body })):
//
//   { acao: 'conta_pendente' }                       conta nova (já com e-mail confirmado) avisa os administradores; só uma vez por conta
//   { acao: 'conta_alterada', user_id }              administrador liberou ou bloqueou a conta → avisa o dono da conta
//   { acao: 'relatorio', para, titulo, html, pdf_base64?, nome_arquivo?, modulo? }
//                                                    envia um relatório (PDF anexado; sem PDF, vai no corpo).
//                                                    modulo: 'afericoes' (padrão) ou 'auditoria'; exige acesso ao módulo
//
// Publicar: npx supabase functions deploy notificar --no-verify-jwt
// O JWT do usuário é conferido aqui dentro (as chaves novas do Supabase não são JWT, por isso --no-verify-jwt).
// Secret opcional: APP_URL (endereço do EasyAudit na web) para os links dos avisos.
import { createClient, type User } from 'npm:@supabase/supabase-js@2.57.0';
import { APP_URL, EMAIL_RE, enviar, esc, layout } from '../_shared/mailer.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// Mesmos ids e nomes de modules/registry.ts.
const MODULOS: Record<string, string> = { afericoes: 'Aferições', tempos: 'Tempos e Movimentos', croqui: 'Croqui', auditoria: 'Auditoria', riscos: 'Mapa de Risco', inventarios: 'Inventários', agenda: 'Agenda', coleta: 'Contagens', tanques: 'Conferência de Estoque de Combustíveis', organograma: 'Organograma' };

type Perfil = { user_id: string; email: string; nome: string | null; papel: 'admin' | 'usuario'; ativo: boolean; modulos: string[] | null; empresa_id: string | null };

async function perfilDe(userId: string) {
  const { data, error } = await admin.from('profiles').select('user_id,email,nome,papel,ativo,modulos,empresa_id').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(`Falha ao ler o perfil: ${error.message}`);
  return data as Perfil | null;
}

const nomeDe = (p: Perfil) => p.nome?.trim() || p.email;

// ── Ações ────────────────────────────────────────────────────────────────────────────────────────

async function contaPendente(user: User, perfil: Perfil | null) {
  // Multiempresa: conta sem empresa (sem convite) não tem a quem pedir; com empresa, avisa só os administradores dela.
  if (!perfil || perfil.ativo || perfil.papel === 'admin' || !perfil.empresa_id) return json(200, { ok: true, enviado: false });
  if (user.app_metadata?.aviso_admin_em) return json(200, { ok: true, enviado: false }); // já avisou

  const { data: admins, error } = await admin.from('profiles').select('email').eq('papel', 'admin').eq('ativo', true).eq('empresa_id', perfil.empresa_id);
  if (error) throw new Error(`Falha ao listar administradores: ${error.message}`);
  const para = [...new Set((admins ?? []).map(a => String(a.email).toLowerCase()).filter(e => EMAIL_RE.test(e)))];
  if (!para.length) return json(200, { ok: true, enviado: false });

  await enviar({
    para,
    assunto: `Nova conta aguardando aprovação: ${perfil.email}`,
    html: layout({
      titulo: 'Nova conta aguardando aprovação',
      paragrafos: [
        `<b>${esc(nomeDe(perfil))}</b>${perfil.nome ? ` (${esc(perfil.email)})` : ''} criou uma conta no EasyAudit e confirmou o e-mail.`,
        'A conta ainda não vê nenhum dado. Para liberar, abra o EasyAudit em <b>Minha conta → Usuários e permissões</b> e escolha os módulos.',
      ],
      botao: APP_URL ? { texto: 'Abrir usuários e permissões', url: `${APP_URL}/usuarios` } : undefined,
      rodape: 'Você recebeu este aviso porque é administrador do EasyAudit.',
    }),
  });

  await admin.auth.admin.updateUserById(user.id, {
    app_metadata: { ...user.app_metadata, aviso_admin_em: new Date().toISOString() },
  });
  return json(200, { ok: true, enviado: true });
}

async function contaAlterada(perfil: Perfil | null, body: Record<string, unknown>) {
  if (!perfil?.ativo || perfil.papel !== 'admin') return json(403, { erro: 'Somente o administrador pode enviar este aviso.' });
  const alvo = await perfilDe(String(body.user_id ?? ''));
  if (!alvo || alvo.empresa_id !== perfil.empresa_id || !EMAIL_RE.test(alvo.email)) return json(404, { erro: 'Conta não encontrada.' });

  if (alvo.ativo) {
    const mods = alvo.papel === 'admin'
      ? ['todos os módulos (administrador)']
      : (alvo.modulos ?? []).map(m => MODULOS[m] ?? m);
    await enviar({
      para: alvo.email,
      assunto: 'Seu acesso ao EasyAudit foi liberado',
      html: layout({
        titulo: 'Acesso liberado',
        paragrafos: [
          `Olá${alvo.nome ? `, ${esc(alvo.nome)}` : ''}! O administrador liberou a sua conta no EasyAudit.`,
          mods.length
            ? `Módulos liberados: <b>${mods.map(esc).join(', ')}</b>.`
            : 'Ainda não há módulos liberados para a sua conta. Fale com o administrador.',
          'Abra o app e entre com o seu e-mail e senha.',
        ],
        botao: APP_URL ? { texto: 'Abrir o EasyAudit', url: APP_URL } : undefined,
      }),
    });
  } else {
    await enviar({
      para: alvo.email,
      assunto: 'Seu acesso ao EasyAudit foi bloqueado',
      html: layout({
        titulo: 'Acesso bloqueado',
        paragrafos: [
          'O administrador bloqueou o acesso da sua conta no EasyAudit. Os registros que você fez continuam guardados.',
          'Se achar que isso foi um engano, fale com o administrador.',
        ],
      }),
    });
  }
  return json(200, { ok: true, enviado: true });
}

/**
 * O relatório vem pronto do app: tira o que um e-mail nunca precisa e que serviria para golpe (scripts, formulários,
 * janelas embutidas, eventos e links javascript:). Os relatórios do EasyAudit não usam nada disso.
 */
function limparHtml(html: string) {
  const PERIGOSAS = 'script|iframe|object|embed|form|frame|frameset|applet|base|meta|link';
  return html
    // o bloco inteiro (abre … fecha) e depois qualquer tag dessas que tenha sobrado sozinha
    .replace(new RegExp(`<\\s*(${PERIGOSAS})\\b[^>]*>[\\s\\S]*?<\\s*\\/\\s*\\1\\s*>`, 'gi'), '')
    .replace(new RegExp(`<\\s*\\/?\\s*(${PERIGOSAS})\\b[^>]*>`, 'gi'), '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src|action|formaction)\s*=\s*(["']?)\s*(javascript|vbscript):[^"'\s>]*\2/gi, '$1="#"');
}

async function relatorio(user: User, perfil: Perfil | null, body: Record<string, unknown>) {
  const modulo = body.modulo === 'auditoria' ? 'auditoria' : 'afericoes';
  const pode = perfil?.ativo && (perfil.papel === 'admin' || (perfil.modulos ?? []).includes(modulo));
  if (!pode) return json(403, { erro: `Sua conta não tem acesso ao módulo ${MODULOS[modulo]}.` });

  const para = Array.isArray(body.para)
    ? [...new Set(body.para.map(e => String(e).trim().toLowerCase()).filter(Boolean))]
    : [];
  if (!para.length || para.length > 10 || !para.every(e => EMAIL_RE.test(e))) {
    return json(400, { erro: 'Informe de 1 a 10 e-mails válidos.' });
  }
  const bruto = typeof body.html === 'string' ? body.html : '';
  if (!bruto || bruto.length > 2_000_000) return json(400, { erro: 'Relatório inválido.' });
  const html = limparHtml(bruto);
  // Limite por conta: 40 destinatários por hora (o remetente é o do EasyAudit; evita uso para envio em massa).
  const { data: usados, error: eLim } = await admin.rpc('contar_uso', { p_chave: `relatorio:${user.id}`, p_minutos: 60, p_inc: para.length });
  if (!eLim && Number(usados) > 40) return json(429, { erro: 'Limite de envios por hora atingido. Tente de novo mais tarde.' });
  const pdf = typeof body.pdf_base64 === 'string' ? body.pdf_base64 : '';
  if (pdf.length > 12_000_000) return json(413, { erro: 'O PDF é grande demais para enviar por e-mail.' });

  const nomeRelatorio = modulo === 'auditoria' ? 'relatório de auditoria' : 'relatório de aferição';
  const titulo = String(body.titulo ?? '').replace(/\s+/g, ' ').trim().slice(0, 150) || `Relatório de ${modulo === 'auditoria' ? 'auditoria' : 'aferição'}`;
  // Nome do anexo = título impresso no PDF (acentos e espaços mantidos; só tira o que não vale em nome de arquivo).
  const arquivo = String(body.nome_arquivo ?? 'Relatório').replace(/[\u0000-\u001f\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Relatório';
  const remetente = perfil!.nome?.trim() ? `${perfil!.nome.trim()} (${user.email})` : String(user.email);

  if (pdf) {
    await enviar({
      para,
      assunto: titulo,
      responderPara: user.email,
      html: layout({
        titulo,
        paragrafos: [`<b>${esc(remetente)}</b> enviou o ${nomeRelatorio} pelo EasyAudit. O PDF está em anexo.`],
        rodape: 'Para responder, use “Responder”: a resposta vai direto para quem enviou o relatório.',
      }),
      anexos: [{ filename: `${arquivo}.pdf`, content: pdf, encoding: 'base64', contentType: 'application/pdf' }],
    });
  } else {
    // Sem PDF (versão web): o próprio relatório vai no corpo do e-mail, com uma faixa de identificação.
    const faixa = `<div style="font-family:Arial,sans-serif;font-size:13px;padding:10px 14px;margin-bottom:12px;background:#eef0ff;color:#3f37c9;border-radius:8px">Enviado por <b>${esc(remetente)}</b> pelo EasyAudit.</div>`;
    const corpo = /<body[^>]*>/i.test(html) ? html.replace(/<body[^>]*>/i, m => m + faixa) : faixa + html;
    await enviar({ para, assunto: titulo, responderPara: user.email, html: corpo });
  }
  return json(200, { ok: true, enviado: true });
}

// ── Entrada ──────────────────────────────────────────────────────────────────────────────────────

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { erro: 'Método não permitido.' });

  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: auth, error: authErr } = await admin.auth.getUser(jwt);
  if (authErr || !auth?.user) return json(401, { erro: 'Sessão inválida. Entre novamente no app.' });
  const user = auth.user;

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.acao !== 'string') return json(400, { erro: 'Pedido inválido.' });

  try {
    const perfil = await perfilDe(user.id);
    switch (body.acao) {
      case 'conta_pendente': return await contaPendente(user, perfil);
      case 'conta_alterada': return await contaAlterada(perfil, body);
      case 'relatorio': return await relatorio(user, perfil, body);
      default: return json(400, { erro: 'Ação desconhecida.' });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('notificar:', body.acao, message);
    return json(500, { erro: `Não foi possível enviar o e-mail: ${message}` });
  }
});
