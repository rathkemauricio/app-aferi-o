// Quem está chamando a função: conta, empresa e módulos liberados (multiempresa).
// As funções usam a chave de serviço (passa por cima das regras do banco), então TODA leitura e gravação
// precisa filtrar pela empresa de quem chamou (empresa_id) e toda inserção precisa gravar empresa_id.
import type { SupabaseClient, User } from 'npm:@supabase/supabase-js@2.57.0';

export type Empresa = { id: string; nome: string; status: 'aguardando' | 'ativa' | 'suspensa'; modulos: string[]; limite_contas: number; plano_id: string };
export type Conta = {
  user: User;
  perfil: { user_id: string; email: string; nome: string | null; papel: 'admin' | 'usuario'; ativo: boolean; modulos: string[]; empresa_id: string | null; filial_id: string | null; visitando?: string | null; visita_edita?: boolean } | null;
  empresa: Empresa | null;
  /** Conta ativa, empresa ativa e módulo no plano da empresa (administrador: todos do plano; usuário: os liberados). */
  libera: (modulo: string) => boolean;
  /** Administrador ativo de empresa ativa. */
  admin: boolean;
  /** Conta de filial: id da filial (módulos marcados pelo administrador, só os dados da própria filial). null = auditoria. */
  filial: string | null;
};

/** Dono da plataforma (mesmo e-mail de private.dono_plataforma() no banco); DONO_EMAIL no servidor substitui. */
export const DONO_EMAIL = (Deno.env.get('DONO_EMAIL') ?? 'mauriciotestesdev@gmail.com').toLowerCase();
export const ehDono = (u: User) => (u.email ?? '').toLowerCase() === DONO_EMAIL && !!u.email_confirmed_at;

/** Mesma empresa da migração 20261119000100_multiempresa (dados que já existiam). */
export const REDE_NEVOEIRO = '0e7e0e10-0000-4000-8000-000000000001';

export async function contaDe(admin: SupabaseClient, req: Request): Promise<Conta | null> {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: u, error } = await admin.auth.getUser(token);
  if (error || !u.user) return null;
  const { data: p } = await admin.from('profiles')
    .select('user_id,email,nome,papel,ativo,modulos,empresa_id,filial_id,visitando,visita_edita,empresas(id,nome,status,modulos,limite_contas,plano_id)')
    .eq('user_id', u.user.id).maybeSingle();
  // deno-lint-ignore no-explicit-any
  let empresa = ((p as any)?.empresas ?? null) as Empresa | null;
  const perfil = p ? { ...p, modulos: (p.modulos as string[] | null) ?? [] } as Conta['perfil'] : null;
  // Dono visitando outra rede: "só ver" → as funções não fazem nada em nome dele; "administrar" → a empresa de quem
  // chamou passa a ser a rede visitada, e o dono age como administrador dela.
  const visita = !!perfil?.visitando && ehDono(u.user);
  let ok = !!perfil?.ativo && empresa?.status === 'ativa' && !visita;
  if (visita && perfil?.visita_edita && perfil.ativo) {
    const { data: v } = await admin.from('empresas').select('id,nome,status,modulos,limite_contas,plano_id').eq('id', perfil.visitando!).maybeSingle();
    if (v?.status === 'ativa') { empresa = v as Empresa; perfil.papel = 'admin'; ok = true; }
  }
  const filial = perfil?.filial_id ?? null;
  return {
    user: u.user, perfil, empresa, filial,
    admin: ok && !filial && perfil!.papel === 'admin',
    // Conta de filial: os módulos que o administrador marcou (menos a Agenda); os dados ficam presos à filial.
    libera: (m: string) => ok && (empresa!.modulos ?? []).includes(m) && (filial ? m !== 'agenda' && perfil!.modulos.includes(m) : perfil!.papel === 'admin' || perfil!.modulos.includes(m)),
  };
}
