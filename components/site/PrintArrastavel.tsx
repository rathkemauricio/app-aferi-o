import { type ComponentRef, type ReactNode, useRef } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SITE_CORES, TIPO_D } from './SiteChrome';

/**
 * Print de tela grande (painel, relatório). No computador ocupa a largura toda; no celular, encolher até a largura
 * da tela deixa o texto ilegível: o print fica num tamanho legível (`larguraCelular`) e se arrasta para os lados,
 * começando em `inicio` (ex.: pula a barra lateral do painel).
 */
export function PrintArrastavel({ desktop, proporcao, larguraCelular, inicio = 0, rotulo, children }: {
  desktop: boolean; proporcao: number; larguraCelular: number; inicio?: number; rotulo: string; children: ReactNode;
}) {
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  if (desktop) return <View style={{ width: '100%', aspectRatio: proporcao }}>{children}</View>;
  return (
    <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator accessibilityLabel={`${rotulo}; arraste para os lados para ver inteiro`}
      onLayout={() => { if (inicio) ref.current?.scrollTo({ x: inicio, animated: false }); }}>
      <View style={{ width: larguraCelular, height: larguraCelular / proporcao }}>{children}</View>
    </ScrollView>
  );
}

/** Dica embaixo do print arrastável (só no celular). */
export function DicaArrastar({ desktop }: { desktop: boolean }) {
  return desktop ? null : <Text style={st.dica}>Arraste o print para os lados para ver inteiro.</Text>;
}

const st = StyleSheet.create({
  dica: { ...TIPO_D.apoio, color: SITE_CORES.textMuted, marginTop: 10 },
});
