import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AuthInput, C } from '../components/AuthScreen';
import { Logo } from '../components/Logo';
import { SiteTema } from '../components/site/SiteChrome';
import { useAuth } from '../lib/auth';
import { excluirConta } from '../lib/excluirConta';
import { CheckCircleIcon, EnvelopeIcon, LockSimpleIcon, TrashIcon } from '../ui/icons';

/**
 * Exclusão da conta (exigência da Google Play: caminho dentro do app e link na web).
 * Rota pública: no app, Minha conta → "Excluir minha conta"; na web, /excluir-conta (link no rodapé do site), com ou
 * sem sessão aberta. A senha é conferida de novo e a pessoa digita EXCLUIR. Ver supabase/functions/excluir-conta.
 */
export default function ExcluirContaRota() {
  return <SiteTema><ExcluirConta /></SiteTema>;
}

const PALAVRA = 'EXCLUIR';
/** Fora do componente: ao sair da conta a casca pode remontar a tela, e a confirmação não pode sumir. */
let excluida: string | null = null;

function ExcluirConta() {
  const router = useRouter();
  const { userEmail } = useAuth();
  const [email, setEmail] = useState(userEmail ?? '');
  const [senha, setSenha] = useState('');
  const [palavra, setPalavra] = useState('');
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState('');
  const [feito, setFeito] = useState(excluida);

  const pode = /^\S+@\S+\.\S+$/.test(email.trim()) && !!senha && palavra.trim().toUpperCase() === PALAVRA && !busy;
  const excluir = async () => {
    if (!pode) return;
    setBusy(true); setErro('');
    const e = await excluirConta(userEmail ?? email, senha);
    setBusy(false);
    if (e) { setErro(e); return; }
    excluida = (userEmail ?? email).trim().toLowerCase();
    setFeito(excluida);
  };
  const voltar = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const esqueci = () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.location.assign('/login?recuperar=1');
    else router.replace('/login');
  };
  const inicio = () => { excluida = null; router.replace('/'); };

  return (
    <SafeAreaView style={st.safe} edges={['top']}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={st.scroll} keyboardShouldPersistTaps="handled">
        <View style={st.topo}><Logo claro altura={24} /></View>
        <View style={st.faixaMenta} />
        <View style={st.card}>
          <View style={[st.icon, !feito && { backgroundColor: 'rgba(192,54,44,0.1)' }]}>
            {feito ? <CheckCircleIcon size={30} color={C.accent} weight="fill" /> : <TrashIcon size={28} color={C.error} weight="duotone" />}
          </View>
          <Text style={st.title} accessibilityRole="header">{feito ? 'Conta excluída' : 'Excluir conta'}</Text>

          {feito ? <>
            <Text style={st.sub}>A conta {feito} foi excluída do EasyAudit e não entra mais no app nem na web. Enviamos uma confirmação para esse e-mail.</Text>
            <Pressable style={({ pressed }) => [st.btn, pressed && { opacity: 0.85 }]} onPress={inicio} accessibilityRole="button"><Text style={st.btnText}>Ir para o início</Text></Pressable>
          </> : <>
            <Text style={st.sub}>A exclusão é definitiva e vale na hora, no app e na web.</Text>

            <View style={st.bloco}>
              <Text style={st.blocoTitulo}>O que é apagado</Text>
              {['Seu login (e-mail e senha)', 'Nome, foto, papel e módulos liberados', 'Sua agenda e o vínculo com o Google Agenda', 'Avisos, presença online e pedidos de acesso', 'Os dados desta conta guardados neste aparelho'].map(t => <Text key={t} style={st.item}>•  {t}</Text>)}
              <Text style={[st.blocoTitulo, { marginTop: 12 }]}>O que continua com a empresa</Text>
              {['Auditorias, contagens, aferições e outros registros que você fez para a empresa, com o seu nome como autor', 'O histórico de ações da empresa (rastreabilidade)'].map(t => <Text key={t} style={st.item}>•  {t}</Text>)}
              <Text style={[st.item, { marginTop: 8 }]}>Se você é o único administrador e há outras contas ativas, passe a administração para outra pessoa antes.</Text>
            </View>

            <AuthInput label="E-mail da conta" leading={<EnvelopeIcon size={18} color={C.accent} />} value={userEmail ?? email} onChangeText={setEmail} editable={!userEmail}
              keyboardType="email-address" autoComplete="email" textContentType="emailAddress" placeholder="voce@empresa.com" />
            <AuthInput label="Senha" leading={<LockSimpleIcon size={18} color={C.accent} />} secure value={senha} onChangeText={setSenha}
              autoComplete="current-password" textContentType="password" placeholder="Confirme a sua senha" />
            <AuthInput label={`Digite ${PALAVRA} para confirmar`} value={palavra} onChangeText={setPalavra} placeholder={PALAVRA}
              invalid={palavra.length > 0 && !PALAVRA.startsWith(palavra.trim().toUpperCase())} onSubmitEditing={() => void excluir()} />

            {erro ? <Text style={st.erro}>{erro}</Text> : null}
            <Pressable style={({ pressed }) => [st.btn, st.btnPerigo, !pode && { opacity: 0.4 }, pressed && pode && { opacity: 0.85 }]} disabled={!pode} onPress={() => void excluir()} accessibilityRole="button">
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={st.btnText}>Excluir minha conta</Text>}
            </Pressable>
            {!userEmail ? <Pressable style={st.linkBox} onPress={esqueci} accessibilityRole="link" hitSlop={8}><Text style={st.link}>Esqueci a senha</Text></Pressable> : null}
            <Pressable style={st.linkBox} onPress={voltar} accessibilityRole="link" hitSlop={8}><Text style={[st.link, { color: C.muted }]}>Cancelar e voltar</Text></Pressable>
          </>}
        </View>
        <Text style={st.rodape}>EasyAudit · auditorias, contagens e aferições sem papel</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.navy },
  scroll: { flexGrow: 1, alignItems: 'center', backgroundColor: C.bg, paddingBottom: 32 },
  topo: { width: '100%', backgroundColor: C.navy, alignItems: 'center', paddingTop: 28, paddingBottom: 72 },
  faixaMenta: { width: '100%', height: 4, backgroundColor: C.mint },
  card: { width: '92%', maxWidth: 480, marginTop: -52, backgroundColor: C.panel, borderRadius: 22, borderWidth: 1, borderColor: C.border, paddingHorizontal: 24, paddingTop: 26, paddingBottom: 24, gap: 6, boxShadow: '0 24px 60px rgba(15, 31, 61, 0.16)' },
  icon: { alignSelf: 'center', width: 60, height: 60, borderRadius: 18, backgroundColor: 'rgba(95,211,154,0.16)', alignItems: 'center', justifyContent: 'center' },
  title: { color: C.text, fontSize: 24, fontWeight: '800', textAlign: 'center', marginTop: 10, letterSpacing: -0.3 },
  sub: { color: C.muted, fontSize: 13.5, textAlign: 'center', marginTop: 4, marginBottom: 10, lineHeight: 20 },
  bloco: { backgroundColor: '#faf9f6', borderWidth: 1, borderColor: C.border, borderRadius: 14, padding: 14, marginBottom: 6 },
  blocoTitulo: { color: C.text, fontSize: 13.5, fontWeight: '800', marginBottom: 4 },
  item: { color: C.muted, fontSize: 13, lineHeight: 19 },
  erro: { color: C.error, fontSize: 12.5, marginTop: 12, textAlign: 'center' },
  btn: { marginTop: 20, height: 50, borderRadius: 999, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  btnPerigo: { backgroundColor: C.error },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  linkBox: { alignSelf: 'center', marginTop: 14, paddingVertical: 4 },
  link: { color: C.accent, fontSize: 13.5, fontWeight: '700' },
  rodape: { color: C.faint, fontSize: 12, marginTop: 22, textAlign: 'center' },
});
