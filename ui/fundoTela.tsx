import { useContext, useId } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { comAlfa, useAparencia, useImagem } from '../lib/aparencia';
import { ThemeContext } from './theme';

/**
 * Foto escolhida para o fundo do app (Configurações → Aparência), atrás dos cards da tela inicial, com um véu na cor
 * do tema por cima (os textos continuam legíveis). Coloque como primeiro filho do contêiner da tela; sem foto, não
 * desenha nada. (Cor sólida não passa por aqui: ela vira a cor de fundo do tema em todas as telas.)
 */
export function FundoDaTela() {
  const { mode, colors } = useContext(ThemeContext);
  const f = useAparencia().app;
  const uri = useImagem(f?.tipo === 'imagem' ? f.imagem : null);
  if (!uri) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: comAlfa(colors.bg, mode === 'dark' ? 0.66 : 0.72) }]} />
    </View>
  );
}

/** Imagem do card de módulo, com um degradê escuro embaixo para o nome e a descrição ficarem legíveis. */
export function ImagemDoCard({ uri }: { uri: string | null }) {
  const id = `veu${useId().replace(/[^a-zA-Z0-9]/g, '')}`; // único na página (na web os ids são globais)
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
      <Svg style={StyleSheet.absoluteFill} viewBox="0 0 10 10" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#05070b" stopOpacity="0.25" />
            <Stop offset="1" stopColor="#05070b" stopOpacity="0.8" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="10" height="10" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
