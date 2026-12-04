import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState, useSyncExternalStore } from 'react';

// Aparência deste aparelho (celular ou navegador): fundo de cada card de módulo e fundo do app, com cor sólida ou
// imagem. Não vai para o servidor. As chaves ficam fora do prefixo "nevoeiro." de propósito: trocar de rede no
// aparelho apaga os dados da rede anterior, não a aparência.
// Sem fundo escolhido, o card usa o fundo padrão (ui/cardModulo.tsx) e o app, a cor do tema.

/** Fundo escolhido: cor sólida (#rrggbb) ou imagem (id da imagem guardada neste aparelho). */
export type Fundo = { tipo: 'cor'; cor: string } | { tipo: 'imagem'; imagem: string };
export type Aparencia = {
  /** Fundo do app: cor em todas as telas; imagem atrás dos cards da tela inicial. Com ele, só os temas claro e escuro. */
  app: Fundo | null;
  /** Fundo de cada card de módulo (id do módulo → fundo). Sem entrada: a arte padrão. */
  cards: Record<string, Fundo>;
};

const CHAVE = 'easyaudit.aparencia.v1';
const chaveImagem = (id: string) => `easyaudit.aparencia.img.${id}`;
const VAZIA: Aparencia = { app: null, cards: {} };

let atual: Aparencia = VAZIA;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach(f => f());
void AsyncStorage.getItem(CHAVE).then(v => {
  if (!v) return;
  try {
    const p = JSON.parse(v) as Partial<Aparencia>;
    atual = { app: p.app ?? null, cards: p.cards ?? {} };
    avisar();
  } catch { /* corrompido: fica sem personalização */ }
}).catch(() => undefined);

const gravar = (nova: Aparencia) => {
  atual = nova;
  void AsyncStorage.setItem(CHAVE, JSON.stringify(nova)).catch(() => undefined);
  avisar();
};
/** A imagem deixou de ser usada (trocada ou removida): sai do aparelho. */
const descartarImagem = (f: Fundo | null | undefined) => {
  if (f?.tipo !== 'imagem') return;
  imagens.delete(f.imagem);
  void AsyncStorage.removeItem(chaveImagem(f.imagem)).catch(() => undefined);
};

export const aparencia = () => atual;
export function useAparencia() {
  return useSyncExternalStore(f => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => atual, () => atual);
}
export function setFundoApp(f: Fundo | null) {
  if (atual.app !== f) descartarImagem(atual.app);
  gravar({ ...atual, app: f });
}
export function setFundoCard(modulo: string, f: Fundo | null) {
  descartarImagem(atual.cards[modulo]);
  const cards = { ...atual.cards };
  if (f) cards[modulo] = f; else delete cards[modulo];
  gravar({ ...atual, cards });
}

/* ---------- Imagens (data URL JPEG reduzida, uma chave por imagem) ---------- */
const imagens = new Map<string, string>();
const ouvintesImg = new Set<() => void>();

/** Guarda a imagem neste aparelho e devolve o id dela. */
export async function guardarImagem(dataUrl: string) {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  await AsyncStorage.setItem(chaveImagem(id), dataUrl);
  imagens.set(id, dataUrl);
  ouvintesImg.forEach(f => f());
  return id;
}
/** Data URL da imagem guardada (null enquanto carrega ou se sumiu). */
export function useImagem(id: string | null | undefined) {
  const [, recarregar] = useState(0);
  useEffect(() => {
    const f = () => recarregar(n => n + 1);
    ouvintesImg.add(f);
    return () => { ouvintesImg.delete(f); };
  }, []);
  useEffect(() => {
    if (!id || imagens.has(id)) return;
    let vivo = true;
    void AsyncStorage.getItem(chaveImagem(id)).then(v => { if (v && vivo) { imagens.set(id, v); recarregar(n => n + 1); } }).catch(() => undefined);
    return () => { vivo = false; };
  }, [id]);
  return id ? imagens.get(id) ?? null : null;
}

/**
 * Escolhe uma imagem da galeria e reduz (lado maior até `lado` px, JPEG): cabe no armazenamento do aparelho e abre
 * rápido. Devolve a data URL, ou null se o usuário cancelar.
 */
export async function escolherImagemDeFundo(lado: number): Promise<string | null> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  const maior = Math.max(a.width || 0, a.height || 0);
  const acoes: ImageManipulator.Action[] = maior > lado ? [{ resize: (a.width || 0) >= (a.height || 0) ? { width: lado } : { height: lado } }] : [];
  const out = await ImageManipulator.manipulateAsync(a.uri, acoes, { compress: 0.68, format: ImageManipulator.SaveFormat.JPEG, base64: true });
  if (!out.base64) throw new Error('Não foi possível processar a imagem.');
  return `data:image/jpeg;base64,${out.base64}`;
}

/* ---------- Cores ---------- */
/** Luminância relativa de #rrggbb (0 = preto, 1 = branco). */
export function luminancia(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0.5;
  const n = parseInt(m[1], 16);
  const canal = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
}
/** A cor é escura (texto claro por cima)? */
export const ehEscura = (hex: string) => luminancia(hex) < 0.22;
/** #rrggbb com transparência, para véus sobre imagens. */
export function comAlfa(hex: string, alfa: number) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alfa})`;
}
