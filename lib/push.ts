// Notificações no celular (push): os mesmos avisos da central (sino) chegam na barra do Android, com o app fechado.
// Caminho: aviso gravado em notificacoes → gatilho no banco → função "push" → Expo Push → Firebase (FCM) → celular.
// O app registra o "endereço" do aparelho (token do Expo) em push_tokens pela função registrar_push(); ao sair da
// conta, remove (o aparelho não recebe avisos de quem saiu).
//
// O módulo nativo só existe a partir do APK 1.0.15: em APK antigo (atualização automática sem o nativo), tudo aqui
// vira "não faz nada" em vez de fechar o app. Sem google-services.json no APK, o token não sai e nada é registrado.
import Constants from 'expo-constants';
import { requireOptionalNativeModule } from 'expo';
import { type Href, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { supabase } from './supabase';

type Notifs = typeof import('expo-notifications');
let modulo: Notifs | null | undefined;
/** expo-notifications, se o APK tem o módulo nativo (null na web e em APK antigo). */
function notifs(): Notifs | null {
  if (modulo !== undefined) return modulo;
  modulo = null;
  if (Platform.OS === 'web' || !requireOptionalNativeModule('ExpoPushTokenManager')) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modulo = require('expo-notifications') as Notifs;
    // Com o app aberto, o aviso já aparece no topo da tela (toast da central de avisos): sem banner duplicado.
    modulo.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
    });
  } catch { modulo = null; }
  return modulo;
}

export const CANAL_AVISOS = 'avisos';
let tokenAtual: string | null = null;

/** Pede a permissão (Android 13+), cria o canal e grava o token do aparelho para a conta logada. */
async function registrar() {
  const N = notifs();
  if (!N || !supabase) return;
  try {
    await N.setNotificationChannelAsync(CANAL_AVISOS, {
      name: 'Avisos', description: 'Avisos da central: contagens, auditorias, agenda, contas e outros',
      importance: N.AndroidImportance.HIGH, vibrationPattern: [0, 200, 120, 200], lightColor: '#5fd39a',
    });
    let { status } = await N.getPermissionsAsync();
    if (status !== 'granted') ({ status } = await N.requestPermissionsAsync());
    if (status !== 'granted') return;
    const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
    const { data: token } = await N.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    if (!token) return;
    const { error } = await supabase.rpc('registrar_push', { p_token: token, p_plataforma: Platform.OS });
    if (!error) tokenAtual = token;
  } catch (e) {
    // Sem Firebase no APK (google-services.json) ou sem internet: tenta de novo na próxima abertura.
    console.warn('push: não registrado', e instanceof Error ? e.message : e);
  }
}

/** Ao sair da conta: este aparelho deixa de receber os avisos dela. */
export async function removerPush() {
  if (!tokenAtual || !supabase) return;
  const t = tokenAtual;
  tokenAtual = null;
  await supabase.rpc('remover_push', { p_token: t }).then(() => undefined, () => undefined);
}

/** Liga o push na área logada: registra o aparelho e abre a tela do aviso tocado na barra. */
export function usePush(userId: string | null) {
  const router = useRouter();
  useEffect(() => {
    const N = notifs();
    if (!N || !userId) return;
    void registrar();
    const abrir = (r: { notification: { request: { content: { data?: Record<string, unknown> } } } } | null) => {
      const link = r?.notification.request.content.data?.link;
      if (typeof link === 'string' && link.startsWith('/')) router.push(link as Href);
    };
    // App aberto pelo toque na notificação (estava fechado) e toques com o app em segundo plano.
    void N.getLastNotificationResponseAsync().then(abrir, () => undefined);
    const sub = N.addNotificationResponseReceivedListener(abrir);
    return () => sub.remove();
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps
}
