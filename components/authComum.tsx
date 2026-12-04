// Partes da tela de login usadas também em outras telas (criar conta, redefinir senha, excluir conta, Minha conta):
// paleta, regras e medidor de força da senha, campo de texto e mensagens de erro em português.
// Ficam fora do AuthScreen para essas telas não levarem a tela de login inteira (ela ia para o código inicial da web).
import { type ReactNode, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';
import Animated, { Easing, interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { CheckIcon, EyeIcon, EyeSlashIcon, XIcon } from '../ui/icons';

/* ---------- Paleta (marca EasyAudit: papel, azul-marinho e verde-menta; textos fracos ≥ 4,5:1) ---------- */
export const C = {
  bg: '#f4f3ef',
  panel: '#ffffff',
  border: '#e2dfd6',
  text: '#0f1f3d',
  muted: '#45536d',
  faint: '#5d6a82',
  line: '#d6dce6',
  lineFocus: '#0f1f3d',
  primary: '#0f1f3d',
  primaryPressed: '#0a1630',
  accent: '#17865a',
  ok: '#1a8f58',
  error: '#c0362c',
  navy: '#0f1f3d',
  mint: '#5fd39a',
};

/** Curva de saída (entradas e foco dos campos). */
export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

/* ---------- Regras de senha ---------- */
export const PASSWORD_RULES: { label: string; test: (v: string) => boolean }[] = [
  { label: 'Mínimo de 8 caracteres', test: v => v.length >= 8 },
  { label: 'Pelo menos uma letra maiúscula', test: v => /[A-Z]/.test(v) },
  { label: 'Pelo menos uma letra minúscula', test: v => /[a-z]/.test(v) },
  { label: 'Pelo menos um número', test: v => /\d/.test(v) },
  { label: 'Pelo menos um caractere especial', test: v => /[^A-Za-z0-9\s]/.test(v) },
  { label: 'Sem espaços', test: v => !/\s/.test(v) },
];

export const isStrongPassword = (v: string) => PASSWORD_RULES.every(r => r.test(v));

const STRENGTH_LEVELS = [
  { min: 0, label: 'Fraca', color: '#d93b30' },
  { min: 3, label: 'Regular', color: '#e07a12' },
  { min: 4, label: 'Boa', color: '#c99a06' },
  { min: 5, label: 'Forte', color: '#1a8f58' },
];

function strengthOf(value: string) {
  if (!value) return { score: 0, level: null as null | (typeof STRENGTH_LEVELS)[number] };
  const score = PASSWORD_RULES.filter(r => r.test(value)).length;
  const level = [...STRENGTH_LEVELS].reverse().find(l => score >= l.min)!;
  return { score, level };
}

/* ---------- Campos ---------- */
type InputProps = TextInputProps & { label: string; leading?: ReactNode; secure?: boolean; invalid?: boolean };

export function AuthInput({ label, leading, secure = false, invalid = false, ...rest }: InputProps) {
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  const focus = useSharedValue(0);

  useEffect(() => {
    focus.set(withTiming(focused ? 1 : 0, { duration: 180, easing: EASE_OUT }));
  }, [focused, focus]);

  const rowStyle = useAnimatedStyle(() => ({
    borderColor: invalid ? C.error : interpolateColor(focus.get(), [0, 1], [C.line, C.lineFocus]),
    backgroundColor: interpolateColor(focus.get(), [0, 1], ['#faf9f6', '#ffffff']),
  }));
  const glowStyle = useAnimatedStyle(() => ({ opacity: focus.get() }));

  return (
    <View style={f.field}>
      <Text style={[f.label, focused && f.labelFocus, invalid && { color: C.error }]}>{label}</Text>
      <View>
        <Animated.View pointerEvents="none" style={[f.glow, invalid && f.glowInvalid, glowStyle]} />
        <Animated.View style={[f.row, rowStyle]}>
          {leading ? <View style={f.leading}>{leading}</View> : null}
          <TextInput
            {...rest}
            secureTextEntry={secure && !visible}
            placeholderTextColor={C.faint}
            autoCapitalize="none"
            autoCorrect={false}
            onFocus={e => { setFocused(true); rest.onFocus?.(e); }}
            onBlur={e => { setFocused(false); rest.onBlur?.(e); }}
            style={[f.input, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
          />
          {secure && (
            <Pressable
              onPress={() => setVisible(v => !v)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={visible ? 'Ocultar senha' : 'Mostrar senha'}
              style={f.eye}
            >
              {visible ? <EyeSlashIcon size={20} color={C.muted} /> : <EyeIcon size={20} color={C.muted} />}
            </Pressable>
          )}
        </Animated.View>
      </View>
    </View>
  );
}

/* ---------- Medidor de força ---------- */
export function PasswordStrength({ value }: { value: string }) {
  const { score, level } = strengthOf(value);
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.set(withTiming(score / PASSWORD_RULES.length, { duration: 260, easing: EASE_OUT }));
  }, [score, progress]);

  // Barra absoluta e sem filhos: animar a largura não força o layout de mais nada.
  const barStyle = useAnimatedStyle(() => ({ width: `${progress.get() * 100}%` }));

  return (
    <View style={m.wrap}>
      <View style={m.head}>
        <Text style={m.title}>Força da senha</Text>
        {level && <Text style={[m.level, { color: level.color }]}>{level.label}</Text>}
      </View>
      <View style={m.track}>
        <Animated.View style={[m.bar, { backgroundColor: level?.color ?? 'transparent' }, barStyle]} />
      </View>
      <Text style={m.reqTitle}>Requisitos:</Text>
      {PASSWORD_RULES.map(rule => {
        const ok = rule.test(value);
        return (
          <View key={rule.label} style={m.req} accessibilityLabel={`${rule.label}: ${ok ? 'atendido' : 'pendente'}`}>
            {ok ? <CheckIcon size={14} color={C.ok} weight="bold" /> : <XIcon size={14} color={C.faint} weight="bold" />}
            <Text style={[m.reqText, ok ? m.okText : m.pendingText]}>{rule.label}</Text>
          </View>
        );
      })}
    </View>
  );
}

/* ---------- Mensagens de erro do Supabase em português ---------- */
export function traduzirErro(e: { message?: string; status?: number; code?: string } | null | undefined): string {
  const msg = (e?.message ?? '').toLowerCase();
  if (!e) return '';
  if (msg.includes('invalid login credentials')) return 'E-mail ou senha incorretos.';
  if (msg.includes('email not confirmed')) return 'Este e-mail ainda não foi confirmado. Abra o link que enviamos ou reenvie a confirmação.';
  if (msg.includes('banned') || e.code === 'user_banned') return 'Este usuário está inativo. Fale com o administrador do EasyAudit.';
  if (msg.includes('user already registered') || e.code === 'user_already_exists') return 'Já existe uma conta com este e-mail. Use Entrar ou Esqueci a senha.';
  if (e.status === 429 || msg.includes('rate limit') || msg.includes('security purposes')) return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.';
  if (msg.includes('password') && (msg.includes('weak') || msg.includes('should'))) return 'A senha não atende à política de segurança do servidor. Use uma senha mais forte.';
  if (msg.includes('same password') || msg.includes('different from the old')) return 'A nova senha precisa ser diferente da atual.';
  if (msg.includes('signups not allowed') || msg.includes('signup is disabled')) return 'O cadastro de novas contas está desativado. Fale com o administrador.';
  if (msg.includes('failed to fetch') || msg.includes('network')) return 'Sem conexão com o servidor. Verifique sua internet.';
  return e.message ?? 'Não foi possível concluir. Tente novamente.';
}

/* ---------- Estilos ---------- */
const f = StyleSheet.create({
  field: { marginTop: 14 },
  label: { color: C.muted, fontSize: 12, fontWeight: '700', marginBottom: 6, marginLeft: 2 },
  labelFocus: { color: C.text },
  row: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 14, minHeight: 50, paddingHorizontal: 14 },
  glow: { position: 'absolute', top: -4, left: -4, right: -4, bottom: -4, borderRadius: 18, borderWidth: 4, borderColor: 'rgba(95, 211, 154, 0.32)' },
  glowInvalid: { borderColor: 'rgba(192, 54, 44, 0.18)' },
  leading: { width: 28, alignItems: 'flex-start', justifyContent: 'center' },
  input: { flex: 1, color: C.text, fontSize: 15, paddingVertical: 12 },
  eye: { paddingLeft: 10, paddingVertical: 8 },
});

const m = StyleSheet.create({
  wrap: { marginTop: 16 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: C.muted, fontSize: 12 },
  level: { fontSize: 12, fontWeight: '800' },
  track: { height: 6, borderRadius: 3, backgroundColor: '#e6eaf0', marginTop: 8, overflow: 'hidden' },
  bar: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 3 },
  reqTitle: { color: C.muted, fontSize: 12, marginTop: 14, marginBottom: 4 },
  req: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2 },
  reqText: { fontSize: 12.5 },
  okText: { color: C.ok },
  pendingText: { color: C.faint },
});
