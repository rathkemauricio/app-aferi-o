import { type Href, useRouter } from 'expo-router';
import { type ComponentRef, type ReactNode, useContext, useMemo, useRef } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, Text, type TextStyle, View, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { MODULES } from '../../modules/registry';
import { Logo } from '../Logo';
import { color, ThemeContext, type ThemeColors } from '../../ui/theme';
import { useTela } from '../../ui/zoom';
import { dados, EASE } from './motion';
import { useCoreografiaFaixa } from './rolagem';

/** Largura máxima do conteúdo do site. */
export const SITE_MAX = 1180;
/** As duas ações do site: começar (cadastro) e entender (página de como funciona). */
export const CTA_COMECAR = 'Começar agora';
export const CTA_ENTENDER = 'Entender se isso é para mim';
export const ROTA_COMECAR = '/comecar' as Href;
export const ROTA_ENTENDER = '/como-funciona' as Href;

/**
 * Paleta do site, dentro da marca: papel quente (#f4f3ef) como fundo, tinta azul-marinho no texto, cartões e campos
 * brancos por cima, e o verde-menta reservado à ação principal ("Começar agora") e aos checks.
 * Texto secundário ≥ 4,5:1 no papel e no branco. Tons de apoio (aros, halos, trilhos) vêm da tinta com transparência.
 * Travada em qualquer tema do aparelho; os campos e botões do sistema herdam esta paleta só dentro do site.
 */
export const SITE_CORES: ThemeColors = {
  ...color,
  bg: '#f4f3ef', surface: '#ffffff', surfaceMuted: '#eceae3', border: '#e2dfd6', borderStrong: '#c9c5b9',
  text: '#0f1f3d', textMuted: '#45536d', textFaint: '#5d6a82',
  accent: '#0f1f3d', accentPressed: '#0a1630', accentSoft: '#e9eef7', accentText: '#14305e', primaryText: '#ffffff',
  campo: '#ffffff', folha: '#f4f3ef', onBg: '#0f1f3d', onBgMuted: '#45536d', neutralSoft: '#eceae3',
};
/** Verde-menta da marca: a ação principal e os checks (sempre com texto/ícone marinho por cima). */
export const MENTA = '#5fd39a';
/** Tinta da marca com transparência: aros, halos e trilhos sobre o papel. */
export const TINTA_SUAVE = (a: number) => `rgba(15, 31, 61, ${a})`;

/* ---------- Tipografia do site ---------- */

/** Fonte do site na web: Schibsted Grotesk (variável, pesos 400–900), servida de /fonts (pasta public/fonts). */
export const FONTE_SITE = '"Schibsted Grotesk", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const papel = (tamanho: number, entrelinha: number, peso: TextStyle['fontWeight'], tracking = 0): TextStyle => ({
  fontSize: tamanho, lineHeight: Math.round(tamanho * entrelinha), fontWeight: peso, letterSpacing: Math.round(tamanho * tracking * 100) / 100,
});

/**
 * Escala de texto do site, por papel (computador / celular). Todo texto do site usa um destes papéis; ajustes locais
 * mudam só peso ou cor, não o tamanho.
 * display: título da página · titulo: título de seção · subtitulo: passo, cartão, bloco · destaque: texto de abertura ·
 * corpo: texto corrido · apoio: legendas, notas e texto de cartão · rotulo: menu em maiúsculas.
 */
export function tipoSite(desktop: boolean) {
  return {
    display: papel(desktop ? 48 : 36, 1.08, '800', -0.025),
    titulo: papel(desktop ? 40 : 28, 1.12, '800', -0.02),
    subtitulo: papel(desktop ? 24 : 20, 1.25, '700', -0.01),
    destaque: papel(desktop ? 19 : 17, 1.55, '400'),
    corpo: papel(desktop ? 17 : 16, 1.6, '400'),
    apoio: papel(15, 1.45, '400'),
    rotulo: { ...papel(12, 1.3, '700', 0.08), textTransform: 'uppercase' } as TextStyle,
  };
}
/** Escalas prontas para estilos fixos (fora de componentes). */
export const TIPO_D = tipoSite(true);
export const TIPO_M = tipoSite(false);

// Na web, a fonte vale para todo texto dentro de <SiteTema> (#site-raiz), inclusive campos e botões do sistema;
// o logotipo (aria-label "EasyAudit") fica na fonte do app. A Schibsted tem o espaço entre palavras curto: +0,06em.
// Títulos com quebra balanceada; texto corrido sem viúvas. Superfícies do navegador na marca: seleção em menta, cursor
// marinho e foco de teclado com anel duplo (marinho rente, menta por fora: aparece no papel e no azul). Campo preenchido
// pelo navegador (autofill) sem o fundo azul dele; avisos do login entram pelo CSS ([data-aviso]).
const CSS_SITE = `
@font-face{font-family:"Schibsted Grotesk";font-style:normal;font-weight:400 900;font-display:swap;src:url("/fonts/schibsted-grotesk-latin-ext.woff2") format("woff2");unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF}
@font-face{font-family:"Schibsted Grotesk";font-style:normal;font-weight:400 900;font-display:swap;src:url("/fonts/schibsted-grotesk-latin.woff2") format("woff2");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
:is(#site-raiz,#site-cookies) [dir]:not([aria-label="EasyAudit"] *),#site-raiz input,#site-raiz textarea{font-family:${FONTE_SITE};word-spacing:.06em}
#site-raiz [role="heading"]{text-wrap:balance}
#site-raiz [dir]:not([role="heading"]){text-wrap:pretty}
#site-raiz ::selection{background:rgba(95,211,154,.4);color:#0f1f3d}
#site-raiz input,#site-raiz textarea{caret-color:#0f1f3d}
#site-raiz input:is(:-webkit-autofill,:autofill){-webkit-text-fill-color:#0f1f3d;transition:background-color 600000s 0s,color 600000s 0s}
#site-raiz [data-aviso]{animation:site-aviso .26s cubic-bezier(.23,1,.32,1) both}
@keyframes site-aviso{from{opacity:0;transform:translateY(6px)}}
@media (prefers-reduced-motion:reduce){#site-raiz [data-aviso]{animation:none}}
:is(#site-raiz,#site-cookies) :is([role="button"],[role="link"],[role="tab"]):focus-visible{outline:3px solid #5fd39a;outline-offset:2px;box-shadow:0 0 0 2px #0f1f3d;border-radius:999px}
`;
if (Platform.OS === 'web' && typeof document !== 'undefined' && !document.getElementById('site-fonte')) {
  const el = document.createElement('style');
  el.id = 'site-fonte';
  el.textContent = CSS_SITE;
  document.head.appendChild(el);
}

/** Módulos que não aparecem no site público (o Croqui é privado). */
const MODULOS_PRIVADOS = ['croqui'];
/** Módulos mostrados no site (lista e contagem). */
export const MODULOS_SITE = MODULES.filter(m => !MODULOS_PRIVADOS.includes(m.id));

export function SiteTema({ children }: { children: ReactNode }) {
  const ctx = useContext(ThemeContext);
  const valor = useMemo(() => ({ ...ctx, mode: 'light' as const, colors: SITE_CORES }), [ctx]);
  return <ThemeContext.Provider value={valor}><View nativeID="site-raiz" style={{ flex: 1 }}>{children}</View></ThemeContext.Provider>;
}

export function useSite() {
  const { width, height } = useTela();
  const desktop = width >= 960;
  return { c: SITE_CORES, desktop, width, height };
}

/**
 * Faixa com a largura do site, centralizada, com o recuo lateral de celular e computador.
 * Na web, cada faixa é uma cena: encadeia a entrada (data-entra) e as revelações (Revela) dos seus elementos.
 */
export function Faixa({ children, style }: { children: ReactNode; style?: ViewStyle | (ViewStyle | false | undefined)[] }) {
  const { desktop } = useSite();
  const ref = useRef<ComponentRef<typeof View>>(null);
  useCoreografiaFaixa(ref);
  return <View ref={ref} {...dados({ secao: '1' })} style={[{ width: '100%', maxWidth: SITE_MAX, alignSelf: 'center', paddingHorizontal: desktop ? 40 : 18 }, style as ViewStyle]}>{children}</View>;
}

/**
 * Botão do site (pílula). Toque: encolhe 3% para confirmar. Mouse: sobe 1 px (só no computador).
 * primario: azul-marinho; destaque: verde-menta com texto marinho; secundario: contorno; claro: branco sobre fundo escuro.
 */
export function BotaoSite({ titulo, onPress, tipo = 'primario', grande = false, pequeno = false, disabled = false, style }: {
  titulo: string; onPress: () => void; tipo?: 'primario' | 'destaque' | 'secundario' | 'claro'; grande?: boolean; pequeno?: boolean; disabled?: boolean; style?: ViewStyle;
}) {
  const reduz = useReducedMotion();
  const toque = useSharedValue(0);
  const hover = useSharedValue(0);
  const anim = useAnimatedStyle(() => ({ transform: [{ translateY: hover.value * -1 }, { scale: 1 - toque.value * 0.03 }] }));
  const t = (v: { value: number }, alvo: number, ms: number) => { v.value = reduz ? alvo : withTiming(alvo, { duration: ms, easing: EASE }); };
  const cor = tipo === 'primario' ? SITE_CORES.primaryText : SITE_CORES.text; // destaque: menta com texto marinho
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      onPressIn={() => t(toque, 1, 100)} onPressOut={() => t(toque, 0, 160)}
      onHoverIn={() => Platform.OS === 'web' && t(hover, 1, 160)} onHoverOut={() => t(hover, 0, 200)} style={style}
      hitSlop={pequeno ? 4 : 0}>
      <Animated.View style={[st.botao, grande && st.botaoGrande, pequeno && st.botaoPequeno, st[tipo], disabled && { opacity: 0.55 }, anim]}>
        <Text numberOfLines={1} style={[st.botaoTxt, grande && { fontSize: 16 }, pequeno && st.botaoTxtPequeno, { color: cor }]}>{titulo}</Text>
      </Animated.View>
    </Pressable>
  );
}

function Marca() {
  const router = useRouter();
  return (
    <Pressable accessibilityRole="link" accessibilityLabel="EasyAudit, página inicial" onPress={() => router.push('/inicio')} style={({ pressed }) => [pressed && { opacity: 0.7 }]}>
      <Logo altura={22} />
    </Pressable>
  );
}

/** Topo do site: marca, menu central em maiúsculas pequenas e, à direita, Entrar e Começar agora (uma linha). */
export function SiteNav({ onPosto, onTelas }: { onPosto?: () => void; onTelas?: () => void }) {
  const { desktop, width } = useSite();
  const router = useRouter();
  const link = (rotulo: string, onPress: () => void) => (
    <Pressable key={rotulo} accessibilityRole="link" onPress={onPress} style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [st.navLink, hovered && { backgroundColor: TINTA_SUAVE(0.06) }, pressed && { opacity: 0.6 }]}>
      <Text style={st.navLinkTxt}>{rotulo}</Text>
    </Pressable>
  );
  return (
    <View style={st.navFundo}>
      <Faixa style={st.nav}>
        <View style={{ flex: 1, alignItems: 'flex-start' }}><Marca /></View>
        {desktop ? (
          <View style={st.navCentro}>
            {link('COMO FUNCIONA', () => router.push(ROTA_ENTENDER))}
            {link('NO POSTO', onPosto ?? (() => router.push('/inicio')))}
            {link('TELAS', onTelas ?? (() => router.push('/inicio')))}
          </View>
        ) : null}
        <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}>
          <BotaoSite titulo="Entrar" tipo="secundario" pequeno onPress={() => router.push('/login')} />
          {/* Celular: rótulo curto para caber ao lado da marca e do Entrar. Abaixo de 360 px não cabe: fica só o
              Entrar (o "Começar agora" grande está logo abaixo, na abertura). */}
          {width >= 360 ? <BotaoSite titulo={desktop ? CTA_COMECAR : 'Começar'} tipo="destaque" pequeno onPress={() => router.push(ROTA_COMECAR)} /> : null}
        </View>
      </Faixa>
    </View>
  );
}

export function SiteFooter() {
  const router = useRouter();
  return (
    <View style={st.rodape}>
      <Faixa style={st.rodapeLinha}>
        <Marca />
        <View style={{ flex: 1 }} />
        {([['Como funciona', ROTA_ENTENDER], ['Entrar', '/login' as Href], ['Privacidade', '/privacidade' as Href], ['Termos', '/termos' as Href], ['Excluir conta', '/excluir-conta' as Href]] as const).map(([rotulo, rota]) => (
          <Pressable key={rotulo} accessibilityRole="link" onPress={() => router.push(rota)} style={st.rodapeAlvo}>
            {(estado: PressableStateCallbackType) => <Text style={[st.rodapeLink, (estado as { hovered?: boolean }).hovered && { color: SITE_CORES.text, textDecorationLine: 'underline' }]}>{rotulo}</Text>}
          </Pressable>
        ))}
        <Text style={st.rodapeTxt}>© {new Date().getFullYear()} EasyAudit</Text>
      </Faixa>
    </View>
  );
}

const st = StyleSheet.create({
  navFundo: { backgroundColor: SITE_CORES.bg, borderBottomWidth: 1, borderBottomColor: SITE_CORES.border },
  nav: { height: 68, flexDirection: 'row', alignItems: 'center' },
  navCentro: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  navLink: { paddingHorizontal: 12, height: 40, justifyContent: 'center', borderRadius: 999 },
  navLinkTxt: { ...TIPO_D.rotulo, color: SITE_CORES.textMuted },
  botao: { height: 46, paddingHorizontal: 22, borderRadius: 999, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  botaoGrande: { height: 52, paddingHorizontal: 26 },
  // 40 de altura + 4 de folga em volta = 48 de área de toque.
  botaoPequeno: { height: 40, paddingHorizontal: 16 },
  botaoTxtPequeno: { fontSize: 14, fontWeight: '700' },
  primario: { backgroundColor: SITE_CORES.accent, borderColor: SITE_CORES.accent },
  destaque: { backgroundColor: MENTA, borderColor: MENTA },
  secundario: { backgroundColor: '#ffffff', borderColor: SITE_CORES.borderStrong },
  claro: { backgroundColor: '#ffffff', borderColor: '#ffffff' },
  botaoTxt: { fontSize: 15, fontWeight: '700' },
  rodape: { borderTopWidth: 1, borderTopColor: SITE_CORES.border, paddingVertical: 30, backgroundColor: SITE_CORES.bg },
  rodapeLinha: { flexDirection: 'row', alignItems: 'center', gap: 20, flexWrap: 'wrap' },
  rodapeLink: { ...TIPO_D.apoio, fontWeight: '600', color: SITE_CORES.textMuted },
  rodapeAlvo: { minHeight: 44, justifyContent: 'center' },
  rodapeTxt: { ...TIPO_D.apoio, color: SITE_CORES.textFaint },
});
