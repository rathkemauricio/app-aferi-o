import AsyncStorage from '@react-native-async-storage/async-storage';
import { traduzirErro } from '../components/AuthScreen';
import { clienteAvulso, supabase } from './supabase';
import { resetAll } from './sync';

/**
 * Exclui a conta de `email` (página /excluir-conta, aberta pelo app em Minha conta e pelo link na web).
 * 1. Confere a senha num cliente avulso (o login do app não muda; o servidor exige um login de agora há pouco).
 * 2. Chama a função "excluir-conta" com esse login novo.
 * 3. Se era a conta aberta neste aparelho: apaga os dados dela do aparelho e sai.
 * Devolve a mensagem de erro em português, ou null se a conta foi excluída.
 */
export async function excluirConta(email: string, senha: string): Promise<string | null> {
  const avulso = clienteAvulso();
  if (!avulso || !supabase) return 'O app está sem servidor configurado.';
  const mail = email.trim().toLowerCase();
  const { data: login, error: e1 } = await avulso.auth.signInWithPassword({ email: mail, password: senha });
  if (e1 || !login.session) return /invalid login/i.test(e1?.message ?? '') ? 'E-mail ou senha incorretos.' : traduzirErro(e1);
  const id = login.user.id;

  try {
    const { error } = await avulso.functions.invoke('excluir-conta', { body: { confirmar: 'EXCLUIR' } });
    if (error) {
      try { const r = (error as { context?: Response }).context; const c = r ? await r.json() : null; if (c?.erro) return String(c.erro); } catch { /* sem JSON */ }
      return 'Não foi possível falar com o servidor. Verifique a internet e tente de novo.';
    }
  } catch {
    return 'Sem conexão com o servidor. Verifique a internet e tente de novo.';
  } finally {
    // A sessão avulsa morre junto com a conta; se a exclusão falhou, encerra o login avulso.
    void avulso.auth.signOut({ scope: 'local' }).catch(() => undefined);
  }

  // Conta aberta neste aparelho: tira os dados dela daqui (cópias locais, pendências e perfil guardado) e sai.
  const { data: atual } = await supabase.auth.getSession();
  if (atual.session?.user.id === id) {
    await resetAll().catch(() => undefined);
    await AsyncStorage.multiRemove([`nevoeiro.perfil.${id}`, 'easyaudit.empresa-do-aparelho']).catch(() => undefined);
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
  }
  return null;
}
