import { useContext } from 'react';
import { Image, StyleSheet, View } from 'react-native';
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
