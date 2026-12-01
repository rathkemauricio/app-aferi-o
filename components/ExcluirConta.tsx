import { useContext, useMemo, useState } from 'react';
import { Text } from 'react-native';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { TrashIcon } from '../ui/icons';
import { Button, Field, notify, Sheet } from '../ui/kit';
import { createTypography, ThemeContext } from '../ui/theme';

/** Chama a função "excluir-conta"; devolve o erro em português (ou null se deu certo). */
async function excluirMinhaConta(): Promise<string | null> {
  if (!supabase) return 'Sem servidor configurado.';
  const { error } = await supabase.functions.invoke('excluir-conta', { body: { confirmar: 'EXCLUIR' } });
  if (!error) return null;
  try { const r = (error as { context?: Response }).context; const c = r ? await r.json() : null; if (c?.erro) return String(c.erro); } catch { /* sem JSON */ }
  return 'Não foi possível falar com o servidor. Verifique a conexão.';
}

/**
 * Janela "Excluir minha conta" (Play Store e LGPD): a pessoa digita EXCLUIR para confirmar.
 * Apaga o login e o perfil; os registros de trabalho continuam com a empresa. Depois, sai da conta.
 */
export function ExcluirContaSheet({ onClose }: { onClose: () => void }) {
  const { colors } = useContext(ThemeContext);
  const t = useMemo(() => createTypography(colors), [colors]);
  const { userEmail, signOut } = useAuth();
  const [texto, setTexto] = useState('');
  const [excluindo, setExcluindo] = useState(false);
  const pode = texto.trim().toUpperCase() === 'EXCLUIR' && !excluindo;

  const excluir = async () => {
    setExcluindo(true);
    const erro = await excluirMinhaConta();
    setExcluindo(false);
    if (erro) { notify('Conta não excluída', erro); return; }
    onClose();
    notify('Conta excluída', 'Sua conta foi excluída. Enviamos uma confirmação para o seu e-mail.');
    await signOut().catch(() => undefined);
  };

  return (
    <Sheet title="Excluir minha conta" onClose={onClose}
      footer={<Button title={excluindo ? 'Excluindo…' : 'Excluir conta definitivamente'} icon={TrashIcon} variant="danger" disabled={!pode} onPress={() => void excluir()} />}>
      <Text style={t.body}>
        A conta {userEmail ?? ''} será apagada, com seu nome, foto e acesso. Não dá para desfazer.
      </Text>
      <Text style={t.caption}>
        Auditorias, contagens e outros registros de trabalho pertencem à sua empresa e continuam com ela. Para pedir que
        também sejam apagados ou anonimizados, fale com o administrador da sua empresa.
      </Text>
      <Field label="Digite EXCLUIR para confirmar" value={texto} onChangeText={setTexto} autoCapitalize="characters" placeholder="EXCLUIR" />
    </Sheet>
  );
}
