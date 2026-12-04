import { type Href, useRouter } from 'expo-router';
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../lib/auth';
import { ATUALIZADO_EM, type DocumentoLegal, type Paragrafo } from '../lib/legal';
import { BotaoVoltar } from '../ui/voltar';
import { ID_ROLAGEM, useRolagemEstavel } from './site/rolagem';
import { SITE_CORES, SiteFooter, SiteNav, SiteTema, tipoSite, useSite } from './site/SiteChrome';

const C = SITE_CORES;

/**
 * Página da Política de Privacidade ou dos Termos de Uso (textos em lib/legalPrivacidade.ts e lib/legalTermos.ts).
 * Rota pública: na web, visitante vê o topo e o rodapé do site; no app (e logado) vê uma barra com Voltar.
 */
export function PaginaLegal({ doc, outro }: { doc: DocumentoLegal; outro: { titulo: string; rota: Href } }) {
  return <SiteTema><Pagina doc={doc} outro={outro} /></SiteTema>;
}

function Pagina({ doc, outro }: { doc: DocumentoLegal; outro: { titulo: string; rota: Href } }) {
  const router = useRouter();
  const { userEmail } = useAuth();
  const { desktop } = useSite();
  const tipo = tipoSite(desktop);
  const doSite = Platform.OS === 'web' && !userEmail;
  useRolagemEstavel();
  const voltar = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const texto = (p: Paragrafo, key: string, estilo: object) => (
    <Text key={key} style={estilo}>
      {p.map((t, i) => typeof t === 'string' ? t : (
        <Text key={i} accessibilityRole="link" style={st.link}
          onPress={() => (t.email ? void Linking.openURL(`mailto:${t.email}`) : t.rota ? router.push(t.rota as Href) : undefined)}>{t.texto}</Text>
      ))}
    </Text>
  );
  const corpo = [tipo.corpo, { color: C.textMuted }];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: doSite ? C.bg : C.surface }} edges={doSite ? [] : ['top']}>
      {doSite ? <SiteNav /> : (
        <View style={st.barra}>
          <BotaoVoltar label="Voltar" onPress={voltar} />
          <Text style={st.barraTitulo} numberOfLines={1}>{doc.titulo}</Text>
        </View>
      )}
      <ScrollView nativeID={ID_ROLAGEM} style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={[st.conteudo, { paddingHorizontal: desktop ? 40 : 18, paddingTop: desktop ? 56 : 28 }]}>
          <Text style={[tipo.display, { color: C.text }]} accessibilityRole="header">{doc.titulo}</Text>
          <Text style={[tipo.apoio, { color: C.textFaint, marginTop: 10 }]}>Última atualização: {ATUALIZADO_EM}</Text>
          <Text style={[tipo.destaque, { color: C.textMuted, marginTop: 18 }]}>{doc.resumo}</Text>

          {doc.secoes.map(s => (
            <View key={s.titulo} style={st.secao}>
              <Text style={[tipo.subtitulo, { color: C.text }]} accessibilityRole="header">{s.titulo}</Text>
              {s.paragrafos?.map((p, i) => texto(p, `p${i}`, corpo))}
              {s.itens?.length ? (
                <View style={{ gap: 8 }}>
                  {s.itens.map((p, i) => (
                    <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
                      <View style={st.marcador} />
                      <View style={{ flex: 1 }}>{texto(p, `i${i}`, corpo)}</View>
                    </View>
                  ))}
                </View>
              ) : null}
              {s.fecho?.map((p, i) => texto(p, `f${i}`, corpo))}
            </View>
          ))}

          <View style={st.outro}>
            <Text style={[tipo.apoio, { color: C.textMuted }]}>Veja também: </Text>
            <Text accessibilityRole="link" style={[tipo.apoio, st.link]} onPress={() => router.push(outro.rota)}>{outro.titulo}</Text>
          </View>
        </View>
        {doSite ? <SiteFooter /> : <View style={{ height: 48 }} />}
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  barra: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: C.surface, borderBottomWidth: 1, borderBottomColor: C.border },
  barraTitulo: { flex: 1, fontSize: 15.5, fontWeight: '800', color: C.text },
  conteudo: { width: '100%', maxWidth: 820, alignSelf: 'center', paddingBottom: 56 },
  secao: { marginTop: 36, gap: 12 },
  marcador: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.accent, marginTop: 11 },
  link: { color: C.accentText, fontWeight: '700', textDecorationLine: 'underline' },
  outro: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 48, paddingTop: 20, borderTopWidth: 1, borderTopColor: C.border },
});
