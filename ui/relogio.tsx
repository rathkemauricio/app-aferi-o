import { useEffect, useState } from 'react';
import { type StyleProp, Text, type TextStyle } from 'react-native';

/** Hora atual que só anda enquanto `ativo` (cronômetros). */
export function useAgora(ativo: boolean, passo = 100) {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    if (!ativo) return;
    setAgora(Date.now());
    const i = setInterval(() => setAgora(Date.now()), passo);
    return () => clearInterval(i);
  }, [ativo, passo]);
  return agora;
}

/**
 * Texto de cronômetro que se atualiza sozinho: só ele é redesenhado a cada passo, não a tela inteira (antes o relógio
 * ficava no componente da tela e ela toda era refeita 10 vezes por segundo, o que travava celulares mais simples).
 */
export function Relogio({ ativo, texto, style, passo = 100 }: { ativo: boolean; texto: (agora: number) => string; style?: StyleProp<TextStyle>; passo?: number }) {
  const agora = useAgora(ativo, passo);
  return <Text style={style}>{texto(agora)}</Text>;
}
