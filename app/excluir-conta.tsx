import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { C } from '../components/AuthScreen';
import { ExcluirContaSheet } from '../components/ExcluirConta';
import { Logo } from '../components/Logo';
import { SiteTema } from '../components/site/SiteChrome';
import { EMAIL_PRIVACIDADE } from '../lib/legal';
import { useAuth } from '../lib/auth';
import { TrashIcon } from '../ui/icons';

/** Na web, a mesma fonte do site e do login. */
export default function ExcluirConta() {
  return <SiteTema><ExcluirContaTela /></SiteTema>;
}

/**
 * Página pública "Excluir conta" (endereço exigido pela Play Store no formulário de Segurança dos Dados).
 * Logado: exclui na hora (mesma janela de Minha conta). Sem login: explica o caminho e oferece o pedido por e-mail.
 */
function ExcluirContaTela() {
  const router = useRouter();
  const { userEmail } = useAuth();
  const [aberta, setAberta] = useState(false);
  const assunto = encodeURIComponent('Excluir minha conta do EasyAudit');
  const pedirPorEmail = () => void Linking.openURL(`mailto:${EMAIL_PRIVACIDADE}?subject=${assunto}`);

  return (
    <SafeAreaView style={st.safe} edges={['top']}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={st.scroll}>
        <View style={st.topo}><Logo claro altura={24} /></View>
        <View style={st.faixaMenta} />
        <View style={st.card}>
          <View style={st.icon}><TrashIcon size={28} color={C.error} weight="duotone" /></View>
          <Text style={st.title} accessibilityRole="header">Excluir conta do EasyAudit</Text>
          <Text style={st.sub}>
            Você pode excluir a sua conta a qualquer momento. Apagamos o seu login, nome, e-mail e foto de perfil em até 30 dias.
          </Text>

          <Text style={st.h2}>Como excluir</Text>
          <Text style={st.item}>1. No app ou no site, entre na sua conta.</Text>
          <Text style={st.item}>2. Abra <Text style={st.forte}>Minha conta</Text> e toque em <Text style={st.forte}>Excluir minha conta</Text>.</Text>
          <Text style={st.item}>3. Digite EXCLUIR para confirmar. Você recebe uma confirmação por e-mail.</Text>
          <Text style={st.item}>
            Sem acesso à conta? Escreva para {EMAIL_PRIVACIDADE} a partir do e-mail cadastrado, pedindo a exclusão.
          </Text>

          <Text style={st.h2}>O que é apagado e o que fica</Text>
          <Text style={st.item}>• Apagados: login, nome, e-mail, foto de perfil, notificações, presença online e a conexão com o Google Agenda.</Text>
          <Text style={st.item}>
            • Ficam com a sua empresa: auditorias, contagens e outros registros de trabalho, que pertencem a ela. Para apagá-los, fale com o administrador da empresa.
          </Text>
          <Text style={st.item}>• Guardamos o registro de acessos e ações por 6 meses, como exige o Marco Civil da Internet.</Text>

          {userEmail ? (
            <Pressable style={({ pressed }) => [st.btn, pressed && { opacity: 0.85 }]} onPress={() => setAberta(true)} accessibilityRole="button">
              <Text style={st.btnText}>Excluir a conta {userEmail}</Text>
            </Pressable>
          ) : (
            <Pressable style={({ pressed }) => [st.btn, pressed && { opacity: 0.85 }]} onPress={() => router.push('/login')} accessibilityRole="button">
              <Text style={st.btnText}>Entrar para excluir</Text>
            </Pressable>
          )}
          <Pressable style={st.linkBox} onPress={pedirPorEmail} accessibilityRole="link" hitSlop={8}>
            <Text style={st.link}>Pedir a exclusão por e-mail</Text>
          </Pressable>
        </View>
        <Text style={st.rodape}>EasyAudit · auditorias, contagens e aferições sem papel</Text>
      </ScrollView>
      {aberta && <ExcluirContaSheet onClose={() => setAberta(false)} />}
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.navy },
  scroll: { flexGrow: 1, alignItems: 'center', backgroundColor: C.bg, paddingBottom: 32 },
  topo: { width: '100%', backgroundColor: C.navy, alignItems: 'center', paddingTop: 28, paddingBottom: 72 },
  faixaMenta: { width: '100%', height: 4, backgroundColor: C.mint },
  card: { width: '92%', maxWidth: 560, marginTop: -52, backgroundColor: C.panel, borderRadius: 22, borderWidth: 1, borderColor: C.border, paddingHorizontal: 24, paddingTop: 26, paddingBottom: 24, gap: 6, boxShadow: '0 24px 60px rgba(15, 31, 61, 0.16)' },
  icon: { alignSelf: 'center', width: 60, height: 60, borderRadius: 18, backgroundColor: 'rgba(192,54,44,0.1)', alignItems: 'center', justifyContent: 'center' },
  title: { color: C.text, fontSize: 24, fontWeight: '800', textAlign: 'center', marginTop: 10, letterSpacing: -0.3 },
  sub: { color: C.muted, fontSize: 14, textAlign: 'center', marginTop: 4, marginBottom: 6, lineHeight: 21 },
  h2: { color: C.text, fontSize: 15.5, fontWeight: '800', marginTop: 14 },
  item: { color: C.muted, fontSize: 14, lineHeight: 21 },
  forte: { color: C.text, fontWeight: '700' },
  btn: { marginTop: 20, minHeight: 50, paddingHorizontal: 18, borderRadius: 999, backgroundColor: C.error, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '800', textAlign: 'center' },
  linkBox: { alignSelf: 'center', marginTop: 14, paddingVertical: 4 },
  link: { color: C.accent, fontSize: 13.5, fontWeight: '700' },
  rodape: { color: C.faint, fontSize: 12, marginTop: 22, textAlign: 'center' },
});
