import { useRouter } from 'expo-router';
import { Sino } from '../../components/Sino';
import { useContext, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTela } from '../../ui/zoom';
import { rotuloVersao } from '../../lib/versao';
import { marcarUsoModulo, useOrdemRecentes } from '../../lib/recentes';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar } from '../../components/Avatar';
import { LogoSimbolo } from '../../components/Logo';
import { useAuth } from '../../lib/auth';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { useFiliais } from '../../lib/data';
import { MODULES, type AppModule } from '../../modules/registry';
import { Alvo, RolagemTutorial, useTutorialAutomatico } from '../../tutoriais';
import { ArrowRightIcon, DropIcon, HourglassIcon, GasPumpIcon, LockSimpleIcon, MoonIcon, SignOutIcon, SquaresFourIcon, StorefrontIcon, SunIcon, UserCircleIcon } from '../../ui/icons';
import { Card, confirmAction, EmptyState, IconButton, IconTile, ListRow, SectionHeader, StatusPill } from '../../ui/kit';
import { createTypography, radius, space, ThemeContext, type ThemeColors } from '../../ui/theme';
import { ehEscura, useAparencia, useImagem } from '../../lib/aparencia';
import { ArteCard, AZUL_CARD, FUNDO_ARTE } from '../../ui/arteCard';
import { FundoDaTela, ImagemDoCard } from '../../ui/fundoTela';

// Tela inicial após o login: lista os módulos disponíveis. Não conhece detalhes de nenhum módulo.
export default function ModuleLauncher() {
  const router = useRouter();
  const { userEmail, isAdmin, podeAcessar, nome, avatar, signOut, empresa, filialConta } = useAuth();
  const { width } = useTela();
  const desktop = Platform.OS === 'web' && width >= 980;
  const { filiais, loaded: filiaisLoaded } = useFiliais();
  const [pendentes, setPendentes] = useState(0);
  // Administrador: quantas contas novas esperam aprovação (contas da empresa sem acesso e pedidos de quem quer entrar).
  useEffect(() => {
    if (!isAdmin || !supabase) return;
    const sb = supabase;
    void Promise.all([
      sb.from('profiles').select('user_id', { count: 'exact', head: true }).eq('ativo', false).eq('papel', 'usuario').eq('modulos', '{}'),
      sb.from('pedidos_acesso').select('id', { count: 'exact', head: true }).eq('status', 'pendente'),
    ]).then(([a, b]) => setPendentes((a.count ?? 0) + (b.count ?? 0)));
  }, [isAdmin]);
  // No app, o módulo aberto por último fica em cima (na web, a ordem do catálogo).
  const modulos = useOrdemRecentes(MODULES.filter(m => podeAcessar(m.id)));
  // Primeira vez neste aparelho: abre o tutorial de primeiros passos.
  useTutorialAutomatico('primeiros-passos');
  const abrirModulo = (m: AppModule) => { marcarUsoModulo(m.id); router.push(m.route); };
  const { mode, colors, toggleTheme } = useContext(ThemeContext);
  const t = useMemo(() => createTypography(colors), [colors]);
  const s = useMemo(() => createStyles(colors, desktop), [colors, desktop]);

  if (desktop) {
    const hora = new Date().getHours();
    const saudacao = hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite';
    const indicadores = [
      ...(filialConta ? [] : [{ label: 'Filiais cadastradas', valor: filiaisLoaded ? String(filiais.length) : '…', nota: 'Cadastro compartilhado' }]),
      { label: 'Módulos disponíveis', valor: String(modulos.length), nota: 'Acessos da sua conta' },
      ...(isAdmin && isSupabaseConfigured ? [{ label: 'Contas para aprovar', valor: String(pendentes), nota: 'Usuários aguardando acesso' }] : []),
    ];
    return (
      <SafeAreaView style={s.webSafe} edges={['top', 'bottom']}>
        <FundoDaTela />
        <RolagemTutorial contentContainerStyle={s.webContent}>
          <View style={s.webGreeting}>
            <View style={s.flex}>
              <Text style={s.webTitle}>{saudacao}{nome ? `, ${nome.split(' ')[0]}` : ''}</Text>
              <Text style={s.webSubtitle}>Acompanhe a rede e escolha uma área para continuar.</Text>
            </View>
            <View style={s.networkBadge}><StorefrontIcon size={15} color={colors.text} weight="fill" /><Text style={s.networkText}>{empresa?.nome ?? 'EasyAudit'}</Text></View>
          </View>

          <View style={s.metricGrid}>
            {indicadores.map(item => <View key={item.label} style={s.metric}>
              <Text style={s.metricLabel}>{item.label}</Text>
              <Text style={s.metricValue}>{item.valor}</Text>
              <Text style={s.metricNote}>{item.nota}</Text>
            </View>)}
          </View>

          {pendentes > 0 && isAdmin ? (
            <Card style={s.pendingCard}>
              <ListRow icon={UserCircleIcon} tint="amber" title={`${pendentes} conta${pendentes > 1 ? 's' : ''} aguardando aprovação`} subtitle="Revise o cadastro e escolha os módulos de cada usuário" onPress={() => router.push('/usuarios')} />
            </Card>
          ) : null}

          <View style={s.webSectionHead}>
            <View><Text style={s.webSectionTitle}>Áreas de trabalho</Text><Text style={s.webSectionSub}>Abra um módulo para consultar ou atualizar os dados.</Text></View>
            <Text style={s.countLabel}>{modulos.length} disponíveis</Text>
          </View>
          {!modulos.length ? <EmptyState icon={LockSimpleIcon} title="Nenhum módulo liberado" text="O administrador ainda não liberou módulos para a sua conta." /> : null}
          <Alvo id="inicio-modulos"><View style={s.grid}>
            {modulos.map(m => <ModuleCard key={m.id} module={m} desktop onOpen={() => router.push(m.route)} />)}
          </View></Alvo>

          {/* Conta de filial: só Contagens (sem cadastros da rede). */}
          {filialConta ? null : <>
          <View style={s.webSectionHead}>
            <View><Text style={s.webSectionTitle}>Cadastros da rede</Text><Text style={s.webSectionSub}>Informações compartilhadas entre os módulos.</Text></View>
          </View>
          <Alvo id="inicio-cadastros"><Card style={s.listCard}>
            <ListRow icon={StorefrontIcon} tint="sky" title="Filiais" subtitle="Dados, bandeira, croqui e equipamentos" onPress={() => router.push('/filiais')} />
            <ListRow style={s.divided} icon={DropIcon} tint="amber" title="Combustíveis" subtitle="Tipos utilizados nas bombas e croquis" onPress={() => router.push('/combustiveis')} />
            <ListRow style={s.divided} icon={StorefrontIcon} tint="indigo" title="Bandeiras" subtitle="Identidade de cada posto" onPress={() => router.push('/bandeiras')} />
            {isAdmin && isSupabaseConfigured ? <ListRow style={s.divided} icon={UserCircleIcon} tint="slate" title="Usuários e permissões" subtitle="Acessos e módulos de cada conta" onPress={() => router.push('/usuarios')} /> : null}
          </Card></Alvo>
          </>}
        </RolagemTutorial>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <FundoDaTela />
      <View style={s.header}>
        <LogoSimbolo altura={26} cor={colors.text} check={colors.mint} />
        <View style={s.flex}>
          <Text style={s.brandName}>EasyAudit</Text>
          <Text style={s.brandSub}>Central de módulos</Text>
        </View>
        {isSupabaseConfigured && userEmail ? <Sino cor={colors.textMuted} caixa={36} tamanho={20} fundoAtivo={colors.neutralSoft} /> : null}
        <IconButton icon={mode === 'dark' ? SunIcon : MoonIcon} label={mode === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'} onPress={toggleTheme} />
        <Pressable onPress={() => router.push('/conta')} accessibilityRole="button" accessibilityLabel="Minha conta" hitSlop={6}>
          <Avatar uri={avatar} nome={nome || userEmail} size={36} />
        </Pressable>
        {isSupabaseConfigured && userEmail ? (
          <IconButton icon={SignOutIcon} label="Sair da conta" onPress={() => confirmAction('Sair da conta?', 'Você volta para a tela de login. Registros ainda não enviados continuam salvos neste aparelho.', 'Sair', () => void signOut())} />
        ) : null}
      </View>

      <RolagemTutorial contentContainerStyle={s.content}>
        <Pressable style={s.account} onPress={() => router.push('/conta')} accessibilityRole="button" accessibilityLabel="Minha conta">
          <UserCircleIcon size={18} color={colors.onBgMuted} />
          <Text style={t.captionBg} numberOfLines={1}>
            {nome || userEmail || (isSupabaseConfigured ? 'Sessão sem e-mail' : 'Modo local, sem conta conectada')}
          </Text>
          {isAdmin && isSupabaseConfigured ? <View style={[s.aviso, { marginTop: 0 }]}><Text style={s.avisoTxt}>Administrador</Text></View> : null}
        </Pressable>

        {pendentes > 0 ? (
          <Card style={s.listCard}>
            <ListRow icon={UserCircleIcon} tint="amber" title={`${pendentes} conta${pendentes > 1 ? 's' : ''} aguardando aprovação`} subtitle="Aprovar e escolher os módulos de cada uma" onPress={() => router.push('/usuarios')} />
          </Card>
        ) : null}

        <View style={s.head}>
          <Text style={t.title}>Módulos</Text>
          <Text style={t.captionBg}>Escolha onde você quer trabalhar.</Text>
        </View>

        {!modulos.length ? (
          <EmptyState icon={LockSimpleIcon} title="Nenhum módulo liberado" text="O administrador ainda não liberou módulos para a sua conta." />
        ) : null}
        <Alvo id="inicio-modulos"><View style={s.grid}>
          {modulos.map(m => <ModuleCard key={m.id} module={m} onOpen={() => abrirModulo(m)} />)}
          <View style={[s.tile, s.placeholder]}>
            <IconTile icon={SquaresFourIcon} tint="slate" size={44} />
            <Text style={[t.bodyStrong, { color: colors.onBg }]}>Novos módulos</Text>
            <Text style={t.captionBg}>Aparecem aqui assim que forem integrados à plataforma.</Text>
          </View>
        </View></Alvo>

        {filialConta ? null : <>
        <SectionHeader title="Cadastros" />
        <Alvo id="inicio-cadastros"><Card style={s.listCard}>
          <ListRow icon={StorefrontIcon} tint="sky" title="Filiais" subtitle="Cadastro único: dados, bandeira, croqui e equipamentos de cada filial" onPress={() => router.push('/filiais')} />
          <ListRow style={s.divided} icon={DropIcon} tint="amber" title="Combustíveis" subtitle="Tipos de combustível usados nos bicos e nos croquis" onPress={() => router.push('/combustiveis')} />
          <ListRow style={s.divided} icon={StorefrontIcon} tint="indigo" title="Bandeiras" subtitle="Bandeiras dos postos, com cores para o croqui" onPress={() => router.push('/bandeiras')} />
          {isAdmin && isSupabaseConfigured ? <ListRow style={s.divided} icon={UserCircleIcon} tint="slate" title="Usuários e permissões" subtitle="Liberar contas e escolher os módulos de cada uma" onPress={() => router.push('/usuarios')} /> : null}
        </Card></Alvo>
        </>}
        <Text style={[t.captionBg, { textAlign: 'center', marginTop: space.sm }]}>{rotuloVersao}</Text>
      </RolagemTutorial>
    </SafeAreaView>
  );
}

/**
 * Card do módulo. Fundo: a arte padrão (fundo escuro com blocos e rastros de luz, ui/arteCard.tsx) ou a cor ou imagem
 * escolhida em Configurações → Aparência (por módulo, neste aparelho). Seta e avisos em azul.
 */
function ModuleCard({ module: m, onOpen, desktop = false }: { module: AppModule; onOpen: () => void; desktop?: boolean }) {
  const { colors } = useContext(ThemeContext);
  const Icone = m.icon;
  const t = useMemo(() => createTypography(colors), [colors]);
  const s = useMemo(() => createStyles(colors, desktop), [colors, desktop]);
  const aviso = m.useAviso?.() ?? null;
  const fundo = useAparencia().cards[m.id];
  const imagem = useImagem(fundo?.tipo === 'imagem' ? fundo.imagem : null);
  // Texto claro sobre a arte, a imagem ou uma cor escura; escuro sobre uma cor clara.
  const claro = fundo?.tipo === 'cor' && !ehEscura(fundo.cor);
  const corTexto = claro ? '#0f1f3d' : '#f3f6fb';
  const corSuave = claro ? '#3f4d68' : '#b9c4d6';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Abrir módulo ${m.name}`}
      onPress={onOpen}
      style={({ pressed }) => [s.tile, s.cardArte, fundo?.tipo === 'cor' && { backgroundColor: fundo.cor }, pressed && s.pressedArte]}
    >
      {!fundo ? <ArteCard chave={m.id} /> : fundo.tipo === 'imagem' ? <ImagemDoCard uri={imagem} /> : null}
      <View style={s.tileTop}>
        <View style={[s.iconeModulo, claro ? s.iconeClaro : s.iconeEscuro]}>
          <Icone size={24} color={corTexto} />
        </View>
        <View style={s.open}><ArrowRightIcon size={16} color="#ffffff" weight="bold" /></View>
      </View>
      <Text style={[t.section, s.tileName, { color: corTexto }]}>{m.name}</Text>
      <Text style={[t.caption, { color: corSuave }]}>{m.description}</Text>
      {aviso ? <View style={[s.avisoCard, { flexDirection: 'row', alignItems: 'center', gap: 5 }]}><HourglassIcon size={13} color="#ffffff" weight="bold" /><Text style={s.avisoCardTxt}>{aviso}</Text></View> : null}
    </Pressable>
  );
}

const createStyles = (c: ThemeColors, desktop = false) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.bg },
  flex: { flex: 1 },

  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md, backgroundColor: c.surface, borderBottomWidth: 1, borderBottomColor: c.border },
  brandMark: { width: 34, height: 34, borderRadius: radius.tile, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' },
  brandName: { fontSize: 15.5, fontWeight: '800', color: c.text, letterSpacing: -0.2 },
  brandSub: { fontSize: 12, color: c.textMuted },

  content: { padding: space.lg, paddingBottom: space.xxl * 2, gap: space.lg, width: '100%', maxWidth: 960, alignSelf: 'center' },
  webSafe: { flex: 1, minHeight: '100%', backgroundColor: c.bg },
  webContent: { width: '100%', maxWidth: '100%', alignSelf: 'center', paddingHorizontal: desktop ? 34 : space.lg, paddingTop: desktop ? 28 : space.lg, paddingBottom: 54, gap: 22 },
  webGreeting: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 58 },
  webTitle: { color: c.text, fontSize: 27, lineHeight: 34, fontWeight: '700', letterSpacing: -0.65 },
  webSubtitle: { color: c.textMuted, fontSize: 13, marginTop: 3 },
  networkBadge: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: c.border, borderRadius: radius.pill, backgroundColor: c.surface, paddingHorizontal: 13, paddingVertical: 9 },
  networkText: { color: c.text, fontSize: 11.5, fontWeight: '700' },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  metric: { flexGrow: 1, flexBasis: 190, minWidth: 170, minHeight: 112, paddingHorizontal: 17, paddingVertical: 14, borderRadius: radius.card, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
  metricLabel: { color: c.textMuted, fontSize: 11.5, fontWeight: '600' },
  metricValue: { color: c.text, fontSize: 27, lineHeight: 34, fontWeight: '700', letterSpacing: -0.5, marginTop: 5 },
  metricNote: { color: c.textFaint, fontSize: 10.5, marginTop: 2 },
  pendingCard: { padding: space.xs, borderColor: c.warning, backgroundColor: c.warningSoft },
  webSectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 2 },
  webSectionTitle: { color: c.text, fontSize: 17, fontWeight: '700', letterSpacing: -0.2 },
  webSectionSub: { color: c.textMuted, fontSize: 11.5, marginTop: 3 },
  countLabel: { color: c.textMuted, fontSize: 11, fontWeight: '600' },
  account: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  head: { gap: 2 },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: desktop ? 14 : space.md },
  tile: { flexGrow: 1, flexBasis: desktop ? 265 : 260, minHeight: desktop ? 150 : 172, padding: desktop ? 17 : space.lg, gap: 6, borderRadius: radius.card },
  card: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, shadowColor: '#1b2333', shadowOpacity: 0.05, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
  pressed: { transform: [{ scale: 0.98 }], backgroundColor: c.surfaceMuted },
  placeholder: { borderWidth: 1, borderStyle: 'dashed', borderColor: c.borderStrong },
  tileTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: space.sm },
  tileName: { marginTop: 2 },
  listCard: { padding: space.xs, gap: 0 },
  divided: { borderTopWidth: 1, borderTopColor: c.border, borderRadius: 0 },
  open: { width: 32, height: 32, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: AZUL_CARD },
  cardArte: { backgroundColor: FUNDO_ARTE, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)', shadowColor: '#05070b', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  pressedArte: { transform: [{ scale: 0.98 }], opacity: 0.92 },
  iconeEscuro: { backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  iconeClaro: { backgroundColor: 'rgba(15,31,61,0.07)', borderWidth: 1, borderColor: 'rgba(15,31,61,0.08)' },
  avisoCard: { alignSelf: 'flex-start', marginTop: 6, backgroundColor: AZUL_CARD, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  avisoCardTxt: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  iconeModulo: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  aviso: { alignSelf: 'flex-start', marginTop: 6, backgroundColor: c.mint, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  avisoTxt: { color: c.onMint, fontSize: 12, fontWeight: '700' },
});
