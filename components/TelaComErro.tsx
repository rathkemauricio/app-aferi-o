import { useRouter, type ErrorBoundaryProps } from 'expo-router';
import { useContext, useEffect } from 'react';
import { Platform, Text, View } from 'react-native';
import { ArrowClockwiseIcon, HouseIcon, WarningIcon } from '../ui/icons';
import { Button } from '../ui/kit';
import { createTypography, space, ThemeContext } from '../ui/theme';

const CHAVE_RECARGA = 'easyaudit.recarregou-por-versao';

/**
 * Arquivo de código de uma tela que não existe mais: a aba foi aberta antes de uma publicação nova do painel web
 * e pediu o pedaço antigo da tela. Recarregar a página traz a versão nova.
 */
function ehVersaoAntiga(e: Error) {
  return e?.name === 'AsyncRequireError' || /Loading module .* failed|Requiring unknown module|Unexpected token '<'|ChunkLoad|dynamically imported module/i.test(String(e?.message ?? ''));
}

/**
 * Tela que quebrou ao abrir (vale para todas as telas, pelo `unstable_screenErrorBoundary` do layout raiz).
 * Sem isto a tela ficava em branco e, no celular (sem a barra lateral), não havia como sair dela.
 */
export function TelaComErro({ error, retry }: ErrorBoundaryProps) {
  const router = useRouter();
  const { colors } = useContext(ThemeContext);
  const t = createTypography(colors);
  const web = Platform.OS === 'web' && typeof window !== 'undefined';
  const versaoAntiga = ehVersaoAntiga(error);

  // Versão antiga do site: recarrega sozinho uma vez (a cada 30 s no máximo, para não entrar em laço).
  useEffect(() => {
    if (!web || !versaoAntiga) return;
    try {
      const ultima = Number(sessionStorage.getItem(CHAVE_RECARGA) ?? 0);
      if (Date.now() - ultima < 30_000) return;
      sessionStorage.setItem(CHAVE_RECARGA, String(Date.now()));
    } catch { /* sem armazenamento: recarrega mesmo assim */ }
    window.location.reload();
  }, [web, versaoAntiga]);

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.lg, gap: space.md, backgroundColor: colors.bg }}>
      <WarningIcon size={40} color={colors.warning} weight="duotone" />
      <Text style={[t.bodyStrong, { textAlign: 'center' }]}>{versaoAntiga ? 'O EasyAudit foi atualizado' : 'Esta tela não abriu'}</Text>
      <Text style={[t.caption, { textAlign: 'center', maxWidth: 360 }]}>
        {versaoAntiga
          ? 'Recarregue a página para usar a versão nova.'
          : 'Aconteceu um erro ao abrir esta tela. Tente de novo ou volte ao início.'}
      </Text>
      <View style={{ width: '100%', maxWidth: 320, gap: space.sm }}>
        {web ? <Button title="Recarregar a página" icon={ArrowClockwiseIcon} onPress={() => window.location.reload()} /> : null}
        {!versaoAntiga ? <Button title="Tentar de novo" icon={ArrowClockwiseIcon} variant={web ? 'secondary' : 'primary'} onPress={() => void retry()} /> : null}
        <Button title="Voltar ao início" icon={HouseIcon} variant="ghost" onPress={() => router.replace('/')} />
      </View>
      {!versaoAntiga && error?.message ? <Text style={[t.caption, { textAlign: 'center', opacity: 0.6, maxWidth: 360 }]} numberOfLines={3}>{error.message}</Text> : null}
    </View>
  );
}
