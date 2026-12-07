// Análise com IA (Gemini): dimensionamento de equipe em Tempos e Movimentos e o contexto geral das auditorias da rede.
//
// Chamada do app (supabase.functions.invoke('analise-ia', { body })), com o JWT de quem está logado:
//   { acao: 'tempos', filial_id, perfil?: 'posto_combustivel', dados }
//        dados = resumo montado no app (tempos cronometrados, demanda, turnos, dimensionamento; sem nomes de pessoas)
//        → { ok, id, modelo, resultado } e grava em tm_analises_ia (com quem pediu)
//   { acao: 'auditorias', tipo: 'anual' | 'semestral' | 'trimestral', periodo: '2026' | '2026-S2' | '2026-T4', dados }
//        dados = consolidado do Mapa de Risco → Avaliações (auditorias, contagens e inventários, medições de tanques,
//        aferições e o mapa de cada filial), montado no app sem nomes de pessoas → grava em rm_analises_ia
//
// Secrets (npx supabase secrets set ...): GEMINI_API_KEY (obrigatório) e GEMINI_MODEL (opcional; padrão
// gemini-3.8-flash). Só modelos com cota gratuita na reserva (nov/2026: 3.8 Flash, 3.6 Flash, 3.5 Flash-Lite,
// 2.5 Flash — este é desativado em 1/12/2026). gemini-4-argon/carbon e os "pro" são só pagos.
// Roda em segundo plano (EdgeRuntime.waitUntil): responde 202 com o id e o app acompanha tm_analises_ia.status
// (processando, pronta ou erro, com a mensagem). Publicar: npx supabase functions deploy analise-ia --no-verify-jwt
import { admin, entrarComoAtor, registrarAcao } from '../_shared/ator.ts';
import { contaDe } from '../_shared/conta.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const CHAVE = Deno.env.get('GEMINI_API_KEY') ?? '';
// Se o modelo não existir para a chave (404) ou estiver sem cota/créditos (429), tenta o seguinte.
const MODELOS = [...new Set([Deno.env.get('GEMINI_MODEL') ?? '', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash'].filter(Boolean))];

/** Perfis de negócio: hoje só postos de combustível; outros (lojas, oficinas…) entram aqui depois. */
const PERFIS: Record<string, { nome: string; contexto: string }> = {
  posto_combustivel: {
    nome: 'posto de combustível',
    contexto: [
      'Negócio: posto de combustível no Brasil (pista de abastecimento, loja de conveniência, troca de óleo, gerência).',
      'Jornada CLT de 44 h semanais (cerca de 220 h/mês por funcionário; liderança cerca de 176 h/mês); escalas típicas 6x1 ou 12x36.',
      'A pista precisa de cobertura nos horários de pico e prontidão mínima mesmo em baixo movimento (segurança e atendimento):',
      'nunca proponha menos que a prontidão mínima da pista em cada turno aberto.',
      'Considere folgas, férias, faltas e intervalos ao converter horas de trabalho em quadro de pessoas.',
    ].join(' '),
  },
  centro_distribuicao: {
    nome: 'centro de distribuição',
    contexto: [
      'Negócio: centro de distribuição (CD) de uma rede de postos no Brasil: recebimento de mercadorias, armazenagem,',
      'separação de pedidos (picking), conferência, embalagem/paletização, expedição e carregamento, inventário e rotinas administrativas.',
      'Não há pista nem atendimento ao público: a cobertura mínima é dada pelas janelas de recebimento e de expedição (horário de',
      'chegada dos fornecedores e de saída das cargas para as filiais) e pelos equipamentos (empilhadeira/paleteira exigem operador habilitado).',
      'A carga de trabalho depende do volume: notas e volumes recebidos, pedidos e itens separados, cargas expedidas por dia;',
      '"quantidade movimentada" nos registros são itens, volumes ou caixas. Picos costumam ocorrer antes das saídas das cargas.',
      'Jornada CLT de 44 h semanais (cerca de 220 h/mês por funcionário; liderança cerca de 176 h/mês).',
      'Considere folgas, férias, faltas e intervalos ao converter horas de trabalho em quadro de pessoas.',
    ].join(' '),
  },
};

const SISTEMA = `Você é especialista em engenharia de métodos (tempos e movimentos) e dimensionamento de equipes de redes de postos de combustível
(postos e centros de distribuição). O tipo de unidade e as regras dele vêm no início dos dados.
Você recebe a cronometragem de uma unidade (já calculada pelo sistema) e precisa responder, para o gestor, três perguntas:
1) Quanto tempo um funcionário leva para fazer cada atividade (use tempo médio observado e o tempo padrão, que já inclui ritmo e tolerância).
2) Quanto tempo o funcionário fica ocioso (use "ociosidade": % do tempo observado, minutos ociosos por hora, por turno/demanda/setor).
3) Quantos funcionários são necessários para manter o posto funcionando.
Como chegar ao número de funcionários:
- Carga de trabalho = tempos padrão × quantidades/frequências do dimensionamento (planilha) e o tempo médio do atendimento completo × volume de atendimentos.
- Compare com o quadro atual e com o cálculo da planilha; use a ociosidade observada para dizer se há folga (ociosidade alta) ou sobrecarga (ociosidade baixa, espera do cliente, retrabalho).
- Meta saudável de ocupação: 75% a 85% (abaixo disso há ociosidade sobrando; acima, risco de fila e de fadiga).
- Respeite a cobertura mínima própria do tipo de unidade (descrita no início dos dados), mesmo em baixo movimento.
- Converta horas em pessoas pela jornada (cerca de 220 h/mês por funcionário CLT; liderança cerca de 176 h/mês) e considere folgas, férias e faltas.
Regras:
- Use só os dados recebidos; não invente números. Quando faltar dado, diga o que falta e trabalhe com premissas explícitas.
- Amostras pequenas (poucos ciclos ou poucas coletas) reduzem a confiança: diga isso.
- Atividades com a_qualquer_hora_do_dia (ex.: entrega, descarga de caminhão) acontecem em qualquer momento: trate como demanda eventual
  que exige folga ou cobertura na equipe, não como etapa de horário fixo.
- Não avalie pessoas individualmente: fale de funções, turnos e setores.
- Responda em português do Brasil, de forma objetiva, para os gestores da unidade.
- Responda SOMENTE com um JSON válido neste formato:
{
  "resumo": "3 a 5 frases respondendo às três perguntas",
  "tempo_por_atividade": [ { "atividade": "texto", "media_min": número, "padrao_min": número ou null, "leitura": "texto curto" } ],
  "atendimento_completo_min": número ou null,
  "ociosidade": { "percentual": número, "minutos_por_hora": número, "horas_por_funcionario_dia": número ou null, "leitura": "texto", "por_turno": [ { "turno": "texto", "percentual": número, "leitura": "texto" } ] },
  "funcionarios_necessarios": número (pode ter casa decimal),
  "faixa": { "minimo": número, "maximo": número },
  "comparacao": { "quadro_atual": número ou null, "planilha": número ou null, "diferenca_para_quadro": número ou null, "comentario": "texto" },
  "por_turno_setor": [ { "turno": "texto", "setor": "texto", "funcionarios": número, "observacao": "texto" } ],
  "justificativa": ["texto"],
  "riscos": ["texto"],
  "recomendacoes": ["texto"],
  "dados_faltantes": ["texto"],
  "confianca": "alta" | "media" | "baixa"
}`;

/** Resumo geral das auditorias da rede (Mapa de Risco → Avaliações → "Analisar com IA"). */
const SISTEMA_AUDITORIAS = `Você é especialista em auditoria interna e prevenção de perdas de redes de postos de combustível no Brasil
(pista, loja de conveniência, caixa, estoque de combustíveis e de produtos).
Você recebe o consolidado de um período (em geral o ano) de TODOS os controles da rede, já calculado pelo sistema:
- auditorias concluídas: nota 0–10 (conformidade ponderada), conformidade por critério, não conformidades (NC) mais frequentes e reincidentes;
- contagens e inventários de produtos: eficiência (%), faltas em R$ a custo;
- medições / conferência de estoque de combustíveis: sobra ou falta em % da venda;
- aferições de bombas: bicos com não conformidade;
- Mapa de Risco: critérios de 1 (risco baixo) a 5 (risco alto) — Produtos, Combustíveis, Caixa/Valores, Pessoas e Gestão, Histórico —,
  a classe de risco de cada filial e a evolução por período (onde ficam os principais históricos das auditorias).
Escreva o CONTEXTO FINAL para a diretoria: um resumo das auditorias como um todo, ligando os módulos entre si (ex.: falta de
combustível alta + NCs de descarga/medição; inventário com faltas + NCs de estoque), o que melhorou e o que piorou, quais
filiais exigem prioridade e por quê, e um plano para o próximo período.
Regras:
- Use só os dados recebidos; não invente números. Cite os números que sustentam cada conclusão.
- Se um módulo não tem dados no período, diga isso (falta de controle também é um risco).
- Não avalie pessoas individualmente: fale de filiais, processos e critérios.
- Responda em português do Brasil, de forma objetiva.
- Responda SOMENTE com um JSON válido neste formato:
{
  "resumo": "1 a 2 parágrafos com o contexto geral do período",
  "panorama": { "nota_media": número ou null, "tendencia": "melhora" | "estavel" | "piora" | "sem_dados", "leitura": "texto" },
  "por_modulo": { "auditorias": "texto", "contagens_inventarios": "texto", "medicoes_combustiveis": "texto", "afericoes": "texto", "mapa_de_risco": "texto" },
  "destaques_positivos": ["texto"],
  "pontos_criticos": ["texto"],
  "filiais_prioritarias": [ { "filial": "texto", "motivo": "texto", "acao": "texto" } ],
  "filiais_destaque": [ { "filial": "texto", "motivo": "texto" } ],
  "ncs_recorrentes": [ { "requisito": "texto", "filiais": número, "leitura": "texto" } ],
  "plano_proximo_periodo": ["texto"],
  "dados_faltantes": ["texto"],
  "confianca": "alta" | "media" | "baixa"
}`;

type Resultado = Record<string, unknown>;

/** Tempo máximo de cada modelo e do pedido inteiro (o servidor encerra o trabalho em segundo plano por volta de 150 s). */
const LIMITE_MODELO_MS = 55_000;
const LIMITE_TOTAL_MS = 130_000;

/** Modelos "flash" que a chave enxerga (para quando os da lista não existem mais), do mais novo para o mais antigo. */
async function modelosDisponiveis(): Promise<string[]> {
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': CHAVE } });
    if (!r.ok) return [];
    const j = await r.json();
    return ((j?.models ?? []) as { name: string; supportedGenerationMethods?: string[] }[])
      .filter(m => m.supportedGenerationMethods?.includes('generateContent'))
      .map(m => m.name.replace(/^models\//, ''))
      .filter(n => /flash/i.test(n) && !/(image|tts|audio|live|exp|preview|thinking)/i.test(n))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  } catch { return []; }
}

async function perguntarGemini(perfil: { nome: string; contexto: string }, dados: unknown, sistema = SISTEMA): Promise<{ modelo: string; resultado: Resultado }> {
  const pedido = `${perfil.contexto}\n\nDados (JSON):\n${JSON.stringify(dados)}`;
  const inicio = Date.now();
  const tentativas: string[] = [];
  let fila = [...MODELOS];
  let descobriu = false;
  while (fila.length) {
    const modelo = fila.shift()!;
    const resta = LIMITE_TOTAL_MS - (Date.now() - inicio);
    if (resta < 8_000) { tentativas.push(`${modelo}: sem tempo para tentar`); break; }
    const espera = Math.min(LIMITE_MODELO_MS, resta);
    const ctrl = new AbortController();
    const relogio = setTimeout(() => ctrl.abort(), espera);
    let r: Response;
    try {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`, {
        method: 'POST', signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': CHAVE },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sistema }] },
          contents: [{ role: 'user', parts: [{ text: pedido }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.3, maxOutputTokens: 8192 },
        }),
      });
    } catch (e) {
      clearTimeout(relogio);
      tentativas.push(`${modelo}: ${ctrl.signal.aborted ? `demorou mais de ${Math.round(espera / 1000)} s` : String(e).slice(0, 120)}`);
      continue;
    }
    clearTimeout(relogio);
    const corpo = await r.json().catch(() => null);
    if (!r.ok) {
      const msg = String(corpo?.error?.message ?? `HTTP ${r.status}`);
      console.error('analise-ia', modelo, r.status, msg.slice(0, 300));
      if (r.status === 400 && /api key/i.test(msg)) throw new Error('A chave do Gemini (GEMINI_API_KEY) foi recusada pelo Google. Gere uma chave nova no Google AI Studio e grave no servidor.');
      if (r.status === 403) throw new Error(`O Google bloqueou a chave do Gemini: ${msg.slice(0, 200)}`);
      tentativas.push(`${modelo}: ${r.status === 404 ? 'modelo não existe para esta chave' : r.status === 429 ? 'sem cota agora' : msg.slice(0, 160)}`);
      // Modelo inexistente: na primeira vez, acrescenta os modelos "flash" que a chave realmente enxerga.
      if (r.status === 404 && !descobriu) {
        descobriu = true;
        const extras = (await modelosDisponiveis()).filter(m => !MODELOS.includes(m) && !fila.includes(m)).slice(0, 3);
        fila = [...fila, ...extras];
      }
      continue;
    }
    const cand = corpo?.candidates?.[0];
    const texto = ((cand?.content?.parts ?? []) as { text?: string; thought?: boolean }[]).filter(p => !p.thought).map(p => p.text ?? '').join('').trim();
    if (!texto) { tentativas.push(`${modelo}: resposta vazia${cand?.finishReason ? ` (${cand.finishReason})` : ''}`); continue; }
    const limpo = texto.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    try { return { modelo, resultado: JSON.parse(limpo) as Resultado }; } catch { /* tenta extrair abaixo */ }
    // Às vezes vem texto antes ou depois do JSON: usa o bloco entre a primeira e a última chave.
    const a = limpo.indexOf('{'), b = limpo.lastIndexOf('}');
    if (a >= 0 && b > a) { try { return { modelo, resultado: JSON.parse(limpo.slice(a, b + 1)) as Resultado }; } catch { /* segue */ } }
    if (cand?.finishReason === 'MAX_TOKENS') { tentativas.push(`${modelo}: resposta cortada (longa demais)`); continue; }
    return { modelo, resultado: { resumo: texto.slice(0, 4000), confianca: 'baixa', dados_faltantes: ['A resposta não veio no formato esperado; texto bruto no resumo.'] } };
  }
  throw new Error(`Nenhum modelo do Gemini respondeu. ${tentativas.join(' · ')}`);
}

/** Conclui a análise em segundo plano e grava o resultado (ou o motivo da falha) no registro. */
async function processar(id: string, perfilId: string, dados: unknown) {
  try {
    const { modelo, resultado } = await perguntarGemini(PERFIS[perfilId], dados);
    const { error } = await admin.from('tm_analises_ia').update({ status: 'pronta', modelo, resultado, erro: null }).eq('id', id);
    if (error) throw new Error(`Análise feita, mas não foi salva: ${error.message}`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Erro inesperado na análise.';
    console.error('analise-ia falhou', id, msg);
    await admin.from('tm_analises_ia').update({ status: 'erro', erro: msg.slice(0, 1500) }).eq('id', id);
  }
}

/** Resumo geral das auditorias: roda em segundo plano e grava em rm_analises_ia. */
async function processarAuditorias(id: string, dados: unknown) {
  try {
    const perfil = { nome: 'rede de postos', contexto: 'Negócio: rede de postos de combustível no Brasil (pista, conveniência, troca de óleo e, às vezes, centro de distribuição).' };
    const { modelo, resultado } = await perguntarGemini(perfil, dados, SISTEMA_AUDITORIAS);
    const { error } = await admin.from('rm_analises_ia').update({ status: 'pronta', modelo, resultado, erro: null }).eq('id', id);
    if (error) throw new Error(`Análise feita, mas não foi salva: ${error.message}`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Erro inesperado na análise.';
    console.error('analise-ia auditorias falhou', id, msg);
    await admin.from('rm_analises_ia').update({ status: 'erro', erro: msg.slice(0, 1500) }).eq('id', id);
  }
}

async function analisarAuditorias(body: { tipo?: string; periodo?: string; dados?: unknown }, usuario: { id: string; nome: string }, emp: string) {
  if (!CHAVE) return json(400, { erro: 'A análise com IA ainda não está configurada: falta a chave do Gemini (GEMINI_API_KEY) no servidor.' });
  const tipo = ['anual', 'semestral', 'trimestral'].includes(String(body.tipo)) ? String(body.tipo) : 'anual';
  const periodo = String(body.periodo ?? '').slice(0, 10);
  if (!/^\d{4}(-[TS]\d)?$/.test(periodo)) return json(400, { erro: 'Período inválido.' });
  const tamanho = JSON.stringify(body.dados ?? null).length;
  if (!body.dados || tamanho > 400_000) return json(400, { erro: 'Dados da análise ausentes ou grandes demais.' });
  // Uma análise por vez por período (evita pedidos repetidos enquanto a anterior ainda roda).
  const { data: rodando } = await admin.from('rm_analises_ia').select('id,updated_at').eq('empresa_id', emp).eq('periodo', periodo)
    .eq('status', 'processando').is('deleted_at', null).limit(1);
  if (rodando?.[0] && Date.now() - new Date(rodando[0].updated_at as string).getTime() < 3 * 60_000) return json(202, { ok: true, id: rodando[0].id, status: 'processando' });

  const id = `ia-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const { error } = await admin.from('rm_analises_ia').insert({ id, empresa_id: emp, tipo, periodo, status: 'processando', dados: body.dados, usuario: usuario.id, usuario_nome: usuario.nome });
  if (error) throw new Error(`Não foi possível registrar a análise: ${error.message}`);
  const tarefa = processarAuditorias(id, body.dados);
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(tarefa); else await tarefa;
  return json(202, { ok: true, id, status: 'processando' });
}

async function analisarTempos(body: { filial_id?: string; perfil?: string; dados?: unknown }, usuario: { id: string; nome: string }, emp: string) {
  if (!CHAVE) return json(400, { erro: 'A análise com IA ainda não está configurada: falta a chave do Gemini (GEMINI_API_KEY) no servidor.' });
  const filialId = String(body.filial_id ?? '');
  const { data: f } = await admin.from('filiais').select('id').eq('id', filialId).eq('empresa_id', emp).maybeSingle();
  if (!f) return json(400, { erro: 'Filial não encontrada.' });
  const tamanho = JSON.stringify(body.dados ?? null).length;
  if (!body.dados || tamanho > 300_000) return json(400, { erro: 'Dados da análise ausentes ou grandes demais.' });
  const perfilId = body.perfil && PERFIS[body.perfil] ? body.perfil : 'posto_combustivel';
  // Uma análise por vez por filial (evita pedidos repetidos enquanto a anterior ainda roda).
  const { data: rodando } = await admin.from('tm_analises_ia').select('id,updated_at').eq('filial_id', filialId).eq('empresa_id', emp)
    .eq('status', 'processando').is('deleted_at', null).limit(1);
  if (rodando?.[0] && Date.now() - new Date(rodando[0].updated_at as string).getTime() < 3 * 60_000) return json(202, { ok: true, id: rodando[0].id, status: 'processando' });

  const id = `ia-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const { error } = await admin.from('tm_analises_ia').insert({ id, empresa_id: emp, filial_id: filialId, perfil: perfilId, status: 'processando', dados: body.dados, usuario: usuario.id, usuario_nome: usuario.nome });
  if (error) throw new Error(`Não foi possível registrar a análise: ${error.message}`);
  // Responde na hora; o Gemini pode levar mais de um minuto (antes isso estourava o tempo limite: erros 504/546).
  const tarefa = processar(id, perfilId, body.dados);
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(tarefa); else await tarefa;
  return json(202, { ok: true, id, status: 'processando' });
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const conta = await contaDe(admin, req);
    if (!conta) return json(401, { erro: 'Sessão expirada. Entre de novo no EasyAudit.' });
    entrarComoAtor(conta.user.id); // rastreabilidade: as gravações ficam em nome de quem pediu
    const body = await req.json().catch(() => ({}));
    // Cada ação exige o módulo dela: Tempos e Movimentos ou Mapa de Risco.
    const modulo = body.acao === 'auditorias' ? 'riscos' : 'tempos';
    if (!conta.libera(modulo) || !conta.empresa) return json(403, { erro: modulo === 'riscos' ? 'O módulo Mapa de Risco não está liberado para esta conta.' : 'O módulo Tempos e Movimentos não está liberado para esta conta.' });
    // Conta de filial: a análise da rede (auditorias) fica com a auditoria; a de Tempos, só da própria filial.
    if (conta.filial && (body.acao === 'auditorias' || String(body.filial_id ?? '') !== conta.filial)) {
      return json(403, { erro: 'A conta da filial só analisa os dados da própria filial.' });
    }
    const u = { user: conta.user };
    const p = conta.perfil!;
    const nome = String(p.nome || String(p.email ?? u.user.email ?? '').split('@')[0]);
    switch (body.acao) {
      case 'tempos': return await analisarTempos(body, { id: u.user.id, nome }, conta.empresa.id);
      case 'auditorias': return await analisarAuditorias(body, { id: u.user.id, nome }, conta.empresa.id);
      default: return json(400, { erro: 'Ação desconhecida.' });
    }
  } catch (e) {
    return json(500, { erro: e instanceof Error ? e.message : 'Erro inesperado no servidor.' });
  }
});
