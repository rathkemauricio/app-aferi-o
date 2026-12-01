import { type Href, useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAvisos } from '../lib/notificacoes';
import { BellIcon } from '../ui/icons';

/** Sino da central de avisos, com o número de não lidos. Abre a tela Avisos. */
export function Sino({ cor, tamanho = 19, caixa = 38, fundoAtivo }: { cor: string; tamanho?: number; caixa?: number; fundoAtivo?: string }) {
  const router = useRouter();
  const { naoLidas } = useAvisos();
  const rotulo = naoLidas ? `Avisos: ${naoLidas} não ${naoLidas === 1 ? 'lido' : 'lidos'}` : 'Avisos';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={rotulo} hitSlop={6} onPress={() => router.push('/avisos' as Href)}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        { width: caixa, height: caixa, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
        (pressed || hovered) && fundoAtivo ? { backgroundColor: fundoAtivo } : null, pressed && { transform: [{ scale: 0.94 }] },
      ]}>
      <BellIcon size={tamanho} color={cor} weight={naoLidas ? 'fill' : 'regular'} />
      {naoLidas ? (
        <View style={s.badge} pointerEvents="none">
          <Text style={s.badgeTxt} allowFontScaling={false}>{naoLidas > 99 ? '99+' : naoLidas}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  badge: {
    position: 'absolute', top: 3, right: 1, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9,
    backgroundColor: '#d92d20', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#ffffff',
  },
  badgeTxt: { color: '#ffffff', fontSize: 10, fontWeight: '800', lineHeight: 12 },
});
