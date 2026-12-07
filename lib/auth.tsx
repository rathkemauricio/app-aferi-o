import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { registrarEvento } from './rastro';
import { supabase } from './supabase';
import { sairPresenca } from './presenca';
import { removerPush } from './push';
import { flushAll, isSyncEnabled, resetAll, setContaDeFilial, setSomenteLeitura, syncAll } from './sync';

/** Contas que já registraram a entrada nesta abertura do app. */
const JA_ENTROU = new Set<string>();
/** Empresa da conta logada, para quem não é componente (ex.: caminho dos arquivos enviados ao servidor). */
let empresaAtualId: string | null = null;
export const empresaAtual = () => empresaAtualId;
const PERFIL_KEY = (id: string) => `nevoeiro.perfil.${id}`;
/** Empresa cujos dados estão guardados neste aparelho (se entrar conta de outra empresa, o cache local é limpo). */
const EMPRESA_DO_APARELHO = 'easyaudit.empresa-do-aparelho';
/** Empresa dos dados guardados antes do registro acima existir (migração 20261119000100_multiempresa). */
const EMPRESA_ANTES_DO_REGISTRO = '0e7e0e10-0000-4000-8000-000000000001';
/** Escopo já limpo depois da correção do cache dos módulos carregados sob demanda (22/11/2026). */
const LIMPEZA_V2 = 'easyaudit.limpeza-caches.v2';
export type EmpresaStatus = 'aguardando' | 'ativa' | 'suspensa';
export type Empresa = { id: string; nome: string; status: EmpresaStatus; modulos: string[]; limite_contas: number; plano_id: string };
type PerfilCache = { papel: Papel; ativo: boolean; modulos: string[]; nome?: string; avatar?: string | null; empresa?: Empresa | null; filial?: string | null; visita?: boolean; visitaEdita?: boolean };

// Sessão compartilhada por todos os módulos. Nenhum módulo deve ler o Supabase Auth diretamente.
export type Papel = 'admin' | 'usuario';

type AuthState = {
  ready: boolean;
  userEmail: string | null;
  userId: string | null;
  /** Papel do usuário. Nulo enquanto carrega ou no modo local (sem Supabase). */
  papel: Papel | null;
  /** Conta liberada pelo administrador E empresa ativa (pode usar o sistema). No modo local é sempre verdadeiro. */
  ativo: boolean;
  /** Empresa da conta (nula: conta sem empresa, ainda sem convite). */
  empresa: Empresa | null;
  /** Dono da plataforma EasyAudit (vê o painel Empresas e planos). */
  dono: boolean;
  /**
   * Dono da plataforma visitando outra rede "como auditor" (`empresa` passa a ser a rede visitada): só leitura,
   * nada é gravado (o app não grava e o banco barra). Nulo fora da visita.
   */
  visita: Empresa | null;
  /** Visita no modo "administrar": o dono altera os dados da rede visitada como administrador dela. */
  visitaEdita: boolean;
  /** Dono: entra numa rede (só ver, ou administrar com `editar`); null = volta para a própria rede. Devolve o erro, se houver. */
  visitar: (empresaId: string | null, editar?: boolean) => Promise<string | null>;
  isAdmin: boolean;
  /**
   * Conta de filial (id da filial): uma filial pode ter várias (ex.: pista e conveniência). Usa os módulos que o
   * administrador marcou, só com os dados da própria filial: lança (medições, aferições…), mas não cadastra (tanques,
   * bombas, tabelas, croqui ficam com a auditoria). Em Contagens vê só as que a filial abriu. Nula nas contas da auditoria.
   */
  filialConta: string | null;
  /** Módulos liberados pelo administrador para esta conta (administrador acessa todos). */
  modulos: string[];
  /** Nome de exibição e foto (data URL) da própria conta. */
  nome: string;
  avatar: string | null;
  podeAcessar: (modulo: string) => boolean;
  perfilPronto: boolean;
  recarregarPerfil: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState>({
  ready: false, userEmail: null, userId: null, papel: null, ativo: false, empresa: null, dono: false, visita: null, visitaEdita: false, visitar: async () => null, isAdmin: false, filialConta: null, modulos: [], nome: '', avatar: null, podeAcessar: () => false, perfilPronto: false,
  recarregarPerfil: async () => undefined, signOut: async () => undefined,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(!supabase);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [papel, setPapel] = useState<Papel | null>(null);
  const [ativo, setAtivo] = useState(!supabase);
  // Conta cujo perfil já foi carregado (undefined = nenhuma). O perfil só conta como pronto para a conta logada agora:
  // sem isso, ao abrir um link direto, as guardas rodavam com o perfil "pronto" de antes da sessão e mandavam para o início.
  const [perfilDe, setPerfilDe] = useState<string | null | undefined>(undefined);
  const perfilPronto = !supabase || perfilDe === userId;
  const [modulos, setModulos] = useState<string[]>([]);
  const [nome, setNome] = useState('');
  const [avatar, setAvatar] = useState<string | null>(null);
  const [empresa, setEmpresa] = useState<Empresa | null>(null);
  const [dono, setDono] = useState(false);
  const [visita, setVisita] = useState(false);
  const [visitaEdita, setVisitaEdita] = useState(false);
  const [filialConta, setFilialConta] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession()
      .then(({ data }) => { setUserEmail(data.session?.user.email ?? null); setUserId(data.session?.user.id ?? null); })
      .finally(() => setReady(true));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserEmail(session?.user.email ?? null);
      setUserId(session?.user.id ?? null);
      setReady(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const recarregarPerfil = useCallback(async () => {
    if (!supabase || !userId) { setPapel(null); setFilialConta(null); setModulos([]); setNome(''); setAvatar(null); setEmpresa(null); setDono(false); setAtivo(!supabase); setPerfilDe(userId); return; }
    const { data, error } = await supabase.from('profiles').select('papel,ativo,modulos,nome,avatar,empresa_id,filial_id,visitando,visita_edita,empresas(id,nome,status,modulos,limite_contas,plano_id)').eq('user_id', userId).maybeSingle();
    let perfil: PerfilCache | null;
    if (error) {
      // Sem conexão: usa o último perfil conhecido neste aparelho (o banco continua aplicando as regras ao sincronizar).
      const raw = await AsyncStorage.getItem(PERFIL_KEY(userId)).catch(() => null);
      perfil = raw ? (JSON.parse(raw) as PerfilCache) : null;
    } else {
      let emp = (data?.empresas ?? null) as unknown as Empresa | null;
      // Visita do dono (só o servidor grava `visitando`, e só para o dono): os dados são os da rede visitada.
      const visitando = (data?.visitando as string | null) ?? null;
      let emVisita = false;
      if (visitando && visitando !== emp?.id) {
        const r = await supabase.from('empresas').select('id,nome,status,modulos,limite_contas,plano_id').eq('id', visitando).maybeSingle();
        // Rede visitada suspensa (ou aguardando): ignora a visita e fica na própria rede, para não travar a entrada.
        if (r.data && (r.data as { status?: string }).status === 'ativa') { emp = r.data as unknown as Empresa; emVisita = true; }
        // Encerra a visita também no servidor (lá a rede da conta ainda seria a visitada).
        else void supabase.functions.invoke('empresas', { body: { acao: 'visitar', empresa_id: null } }).catch(() => undefined);
      }
      perfil = {
        papel: (data?.papel as Papel) ?? 'usuario', ativo: !!data?.ativo, modulos: Array.isArray(data?.modulos) ? (data.modulos as string[]) : [],
        nome: (data?.nome as string) ?? '', avatar: (data?.avatar as string | null) ?? null,
        empresa: emp ? { ...emp, modulos: Array.isArray(emp.modulos) ? emp.modulos : [] } : null,
        filial: (data?.filial_id as string | null) ?? null,
        visita: emVisita,
        visitaEdita: emVisita && data?.visita_edita === true,
      };
      void AsyncStorage.setItem(PERFIL_KEY(userId), JSON.stringify(perfil)).catch(() => undefined);
    }
    // Outra empresa (ou outra filial / auditoria) neste aparelho: limpa o cache local antes de ligar a sincronização
    // (dados de uma empresa nunca vão para a outra, e as contagens da auditoria não ficam no aparelho da filial).
    // Aparelho sem registro: o que estiver guardado é de antes das empresas, ou seja, da Rede Nevoeiro.
    const empId = perfil?.empresa?.id ? (perfil.filial ? `${perfil.empresa.id}|${perfil.filial}` : perfil.empresa.id) : null;
    if (empId) {
      const anterior = await AsyncStorage.getItem(EMPRESA_DO_APARELHO).catch(() => null);
      // Limpeza única (v2): aparelhos que já tinham trocado de empresa antes da correção podem ter cópias de módulos
      // ainda não abertos com dados da empresa anterior; apaga tudo uma vez e baixa de novo do servidor.
      const limpo = await AsyncStorage.getItem(LIMPEZA_V2).catch(() => null);
      if ((anterior ?? EMPRESA_ANTES_DO_REGISTRO) !== empId || limpo !== empId) {
        await resetAll();
        await AsyncStorage.setItem(LIMPEZA_V2, empId).catch(() => undefined);
        // Troca de rede com a área logada já aberta (ex.: dono entrando em outra rede): busca tudo de novo na hora.
        if (isSyncEnabled()) void syncAll();
      }
      if (anterior !== empId) await AsyncStorage.setItem(EMPRESA_DO_APARELHO, empId).catch(() => undefined);
    }
    empresaAtualId = perfil?.empresa?.id ?? null;
    const emVisita = !!perfil?.visita;
    const podeAlterar = !!perfil?.visitaEdita;
    // Visita "só ver": nada é gravado (o banco também barra). "Administrar": grava normalmente na rede visitada.
    setSomenteLeitura(emVisita && !podeAlterar);
    setVisita(emVisita); setVisitaEdita(emVisita && podeAlterar);
    setPapel(perfil?.papel ?? null);
    setFilialConta(perfil?.filial ?? null);
    setContaDeFilial(!!perfil?.filial); // cadastros ficam só para ler na conta de filial
    // Perfil guardado antes da versão com empresas (sem o campo): vale só a liberação da conta (uso offline continua).
    setAtivo(perfil ? perfil.ativo && (perfil.empresa === undefined || perfil.empresa?.status === 'ativa') : !!error);
    setModulos(perfil?.modulos ?? []); setNome(perfil?.nome ?? ''); setAvatar(perfil?.avatar ?? null); setEmpresa(perfil?.empresa ?? null);
    setPerfilDe(userId);
    if (!error) void supabase.rpc('sou_dono').then(r => setDono(r.data === true), () => undefined);
    // Rastreabilidade: uma entrada por abertura do app/navegador (não a cada recarga do perfil).
    if (!error && perfil?.ativo && !JA_ENTROU.has(userId)) { JA_ENTROU.add(userId); registrarEvento('entrou', Platform.OS === 'web' ? 'navegador' : 'app'); }
  }, [userId]);

  useEffect(() => { void recarregarPerfil(); }, [recarregarPerfil]);

  // "Sair" encerra só a sessão deste aparelho (o padrão do Supabase encerraria em todos os aparelhos da conta).
  const signOut = useCallback(async () => { await sairPresenca(); await removerPush(); await supabase?.auth.signOut({ scope: 'local' }); }, []);
  const visitar = useCallback(async (empresaId: string | null, editar = false) => {
    if (!supabase) return 'Sem servidor configurado.';
    // Envia o que estiver pendente antes: ao trocar de rede o cache do aparelho é limpo.
    await flushAll().catch(() => undefined);
    const { error } = await supabase.functions.invoke('empresas', { body: { acao: 'visitar', empresa_id: empresaId, editar } });
    if (error) {
      let erro = 'Não foi possível falar com o servidor. Verifique a conexão.';
      try { const r = (error as { context?: Response }).context; const c = r ? await r.json() : null; if (c?.erro) erro = String(c.erro); } catch { /* sem JSON */ }
      return erro;
    }
    await recarregarPerfil();
    return null;
  }, [recarregarPerfil]);
  const value = useMemo(() => {
    const isAdmin = !supabase || (papel === 'admin' && !filialConta);
    // O plano da empresa limita os módulos; dentro dele, o administrador usa todos e o usuário, os liberados.
    const doPlano = (m: string) => !supabase || !empresa || empresa.modulos.includes(m);
    return {
      ready, userEmail, userId, papel, ativo, empresa, dono, isAdmin, filialConta, modulos, nome, avatar, perfilPronto, recarregarPerfil, signOut,
      visita: visita ? empresa : null, visitaEdita, visitar,
      // Conta de filial: os módulos marcados pelo administrador (a Agenda fica com a auditoria).
      podeAcessar: (m: string) => doPlano(m) && (filialConta ? m !== 'agenda' && modulos.includes(m) : isAdmin || modulos.includes(m)),
    };
  }, [ready, userEmail, userId, papel, ativo, empresa, dono, visita, visitaEdita, visitar, filialConta, modulos, nome, avatar, perfilPronto, recarregarPerfil, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

/** Nome de quem está usando o app: o nome de exibição ou, sem ele, o login do e-mail (ex.: mauricio.rathke). */
export const nomeDoUsuario = (nome: string, email: string | null) => nome.trim() || email?.split('@')[0] || '';
/** Usuário logado, para preencher sozinho os campos "quem está fazendo" (aferidor, auditor, responsável pela coleta…). */
export function useUsuarioLogado() {
  const { nome, userEmail } = useAuth();
  return nomeDoUsuario(nome, userEmail);
}
