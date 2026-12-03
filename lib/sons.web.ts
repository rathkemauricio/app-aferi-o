import { preferencias } from './preferencias';

// Web: os mesmos sons curtos da coleta (lib/sons.ts), tocados pelo próprio navegador (HTMLAudioElement) em vez do
// expo-audio, que ocupava ~35 KB no código inicial da web. Na web, o require de um .wav vira o endereço do arquivo.
const ARQUIVOS = {
  correto: require('../assets/sons/correto.wav'),
  salvo: require('../assets/sons/salvo.wav'),
  barrado: require('../assets/sons/barrado.wav'),
} as const;
export type Som = keyof typeof ARQUIVOS;

const players = new Map<Som, HTMLAudioElement>();

/** Endereço do arquivo: texto na web; por garantia, também aceita { uri }. */
function endereco(x: unknown) { return typeof x === 'string' ? x : ((x as { uri?: string } | null)?.uri ?? ''); }

export function tocar(som: Som) {
  if (!preferencias().sons) return; // desligados em Configurações
  try {
    let p = players.get(som);
    if (!p) { p = new Audio(endereco(ARQUIVOS[som])); p.preload = 'auto'; players.set(som, p); }
    p.currentTime = 0;
    void p.play().catch(() => undefined); // navegador pode bloquear som sem um toque antes: segue em silêncio
  } catch { /* som é só um retorno extra: nunca atrapalha a coleta */ }
}
