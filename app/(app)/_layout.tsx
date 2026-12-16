import { Stack, usePathname, useRouter } from 'expo-router';
import { useContext, useEffect, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DesktopShell } from '../../components/DesktopShell';
import { TrocarRede } from '../../components/TrocarRede';
import { useAuth } from '../../lib/auth';
import { useNivelDaFilialNaSync } from '../../lib/funcoes';
import { useCentralDeAvisos } from '../../lib/notificacoes';
import { usePush } from '../../lib/push';
import { acompanhando, usePresenca } from '../../lib/presenca';
import { isSupabaseConfigured } from '../../lib/supabase';
import { flushAll, setAvisoCadastro, setAvisoSomenteLeitura, setSyncEnabled, syncAll } from '../../lib/sync';
import { EyeIcon, PencilSimpleIcon } from '../../ui/icons';
import { notify } from '../../ui/kit';
import { ThemeContext } from '../../ui/theme';

/** Área logada: liga a sincronização (ao entrar, ao voltar ao app e a cada minuto, se houver pendências). */
export default function AppLayout() {
  const { colors } = useContext(ThemeContext);
  const pathname = usePathname();
  const { userId } = useAuth();
  usePresenca(pathname);
  // Controle de acesso da filial: módulos em "Só consulta" não gravam neste aparelho (o banco também barra).
  useNivelDaFilialNaSync();
  // Central de avisos: aviso novo chega ao vivo e aparece também como aviso rápido (fora da tela Avisos).
  const naTelaDeAvisos = pathname === '/avisos';
  useCentralDeAvisos(userId, a => { if (!naTelaDeAvisos) notify(a.titulo, a.corpo, { tom: 'info' }); });
  // Os mesmos avisos como notificação do celular (app fechado); tocar abre a tela do aviso.
  usePush(userId);
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    setSyncEnabled(true);
    void syncAll();
    const app = AppState.addEventListener('change', s => { if (s === 'active') void syncAll(); else void flushAll(); });
    const timer = setInterval(() => { void flushAll(); }, 60_000);
    // Acompanhando a coleta de outra pessoa (lista "Quem está online"): traz as novidades a cada 15 s.
    const vivo = setInterval(() => { if (acompanhando()) void syncAll(); }, 15_000);
    return () => { app.remove(); clearInterval(timer); clearInterval(vivo); void flushAll(); setSyncEnabled(false); };
  }, []);
  useEffect(() => {
    setAvisoSomenteLeitura(() => notify('Só para ver', 'Você está nesta rede como auditor e não pode alterar nada. Para alterar, toque em "Trocar de rede" no alto e escolha "Administrar".', { tom: 'info' }));
    setAvisoCadastro(() => notify('Cadastro da auditoria', 'Tanques, tabelas, bombas, croqui e os demais cadastros são feitos pela auditoria. A conta da filial vê e lança, mas não altera cadastros. Módulo marcado como "Só consulta" pelo administrador também não grava.', { tom: 'info' }));
    return () => { setAvisoSomenteLeitura(null); setAvisoCadastro(null); };
  }, []);
  const stack = <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />;
  const conteudo = <View style={s.flex}><FaixaVisita />{stack}</View>;
  return Platform.OS === 'web' ? <DesktopShell>{conteudo}</DesktopShell> : conteudo;
}

/** Faixa no alto enquanto o dono da plataforma está em outra rede: só ver (âmbar) ou administrar (vermelho). */
function FaixaVisita() {
  const { visita, visitaEdita, visitar } = useAuth();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [saindo, setSaindo] = useState(false);
  const [trocar, setTrocar] = useState(false);
  if (!visita) return null;
  const sair = async () => {
    setSaindo(true);
    const erro = await visitar(null);
    setSaindo(false);
    if (erro) { notify('Não deu para sair da rede', erro); return; }
    router.replace('/plataforma');
  };
  return (
    <View style={[s.faixa, { backgroundColor: visitaEdita ? '#b42318' : '#9a5b00', paddingTop: Platform.OS === 'web' ? 8 : insets.top + 6 }]}>
      {visitaEdita ? <PencilSimpleIcon size={18} color="#fff" /> : <EyeIcon size={18} color="#fff" />}
      <Text style={s.texto} numberOfLines={2}>
        {visitaEdita ? 'Administrando ' : 'Vendo '}<Text style={s.forte}>{visita.nome}</Text>{visitaEdita ? ' · as alterações valem para esta rede' : ' como auditor · só para ver'}
      </Text>
      <Pressable accessibilityRole="button" onPress={() => setTrocar(true)} style={({ pressed }) => [s.botao, pressed && { opacity: 0.7 }]}>
        <Text style={s.botaoTexto}>Trocar de rede</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => { void sair(); }} disabled={saindo} style={({ pressed }) => [s.botao, pressed && { opacity: 0.7 }]}>
        <Text style={s.botaoTexto}>{saindo ? 'Saindo…' : 'Sair'}</Text>
      </Pressable>
      {trocar ? <TrocarRede onClose={() => setTrocar(false)} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  faixa: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  texto: { flex: 1, minWidth: 180, color: '#fff', fontSize: 13 },
  forte: { fontWeight: '700' },
  botao: { backgroundColor: 'rgba(255,255,255,0.22)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  botaoTexto: { color: '#fff', fontWeight: '700', fontSize: 13 },
});
