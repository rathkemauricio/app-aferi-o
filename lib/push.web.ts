// Web: sem notificações na barra do sistema (os avisos chegam pelo sino, ao vivo). Versão vazia de lib/push.ts, com as
// mesmas exportações, para o expo-notifications não entrar no código da web.
export const CANAL_AVISOS = 'avisos';

export async function removerPush() { /* nada a remover: a web não registra aparelho */ }

export function usePush(_userId: string | null) { /* web: sem push */ }
