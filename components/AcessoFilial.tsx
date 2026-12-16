import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useAuth } from '../lib/auth';
import { type Filial, filiaisCol } from '../lib/data';
import { FUNCOES, type FuncoesFilial, funcaoLigada, MODULOS_COM_NIVEL, type Nivel, nivelDe, ROTULO_NIVEL } from '../lib/funcoes';
import { supabase } from '../lib/supabase';
import { MODULES } from '../modules/registry';
import { CheckIcon, EnvelopeSimpleIcon, LockSimpleIcon, PlusIcon } from '../ui/icons';
import { Button, Card, confirmAction, Field, notify, SectionHeader, StatusPill } from '../ui/kit';
import { createTypography, radius, space, ThemeContext } from '../ui/theme';

export type SetorFilial = 'pista' | 'conveniencia';
export const SETOR_ROTULO: Record<SetorFilial, string> = { pista: 'Pista', conveniencia: 'Conveniência' };
export type ContaFilial = { user_id: string; email: string; ativo: boolean; filial_id: string; filial_setor: SetorFilial | null; modulos: string[] | null };
export const CAMPOS_CONTA_FILIAL = 'user_id,email,ativo,filial_id,filial_setor,modulos';

/** Chama a função "usuarios" e devolve o erro em português, se houver. */
async function chamarUsuarios(body: Record<string, unknown>): Promise<string | null> {
  if (!supabase) return 'Sem servidor configurado.';
  const { error } = await supabase.functions.invoke('usuarios', { body });
  if (!error) return null;
  let erro = 'Não foi possível falar com o servidor. Verifique a conexão.';
  try { const r = (error as { context?: Response }).context; const c = r ? await r.json() : null; if (c?.erro) erro = String(c.erro); } catch { /* sem JSON */ }
  return erro;
}

/** Módulos que uma conta de filial pode ter: os do plano, menos a Agenda (visitas da auditoria). */
export function useModulosDaFilial() {
  const { empresa } = useAuth();
  return useMemo(() => MODULES.filter(m => m.id !== 'agenda' && (!empresa || empresa.modulos.includes(m.id))), [empresa]);
}

function Chip({ on, rotulo, onPress, radio }: { on: boolean; rotulo: string; onPress: () => void; radio?: boolean }) {
  const { colors } = useContext(ThemeContext);
  return (
    <Pressable accessibilityRole={radio ? 'radio' : 'checkbox'} accessibilityState={radio ? { selected: on } : { checked: on }} onPress={onPress}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: 1, borderColor: on ? colors.accent : colors.borderStrong, backgroundColor: on ? colors.accentSoft : colors.surface }, pressed && { opacity: 0.7 }]}>
      {on ? <CheckIcon size={14} color={colors.accentText} weight="bold" /> : null}
      <Text style={{ fontSize: 13, fontWeight: '600', color: on ? colors.accentText : colors.textMuted }}>{rotulo}</Text>
    </Pressable>
  );
}

/** Categoria da conta (Pista ou Conveniência). */
export function SetorChips({ valor, onChange }: { valor: SetorFilial | null; onChange: (s: SetorFilial) => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      {(Object.keys(SETOR_ROTULO) as SetorFilial[]).map(s => <Chip key={s} radio on={valor === s} rotulo={SETOR_ROTULO[s]} onPress={() => onChange(s)} />)}
    </View>
  );
}

/** Módulos que a conta da filial vai usar (controle de acesso feito pelo administrador). */
export function ModulosFilialChips({ sel, onChange }: { sel: string[]; onChange: (m: string[]) => void }) {
  const mods = useModulosDaFilial();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      {mods.map(m => {
        const on = sel.includes(m.id);
        return <Chip key={m.id} on={on} rotulo={m.curto ?? m.name} onPress={() => onChange(on ? sel.filter(x => x !== m.id) : [...sel, m.id])} />;
      })}
    </View>
  );
}

/**
 * Controle de acesso da filial (só o administrador): nível de cada módulo (lança e consulta, ou só consulta) e as
 * funcionalidades de dentro dos módulos. Vale para todas as contas da filial; reabrir contagens é sempre só do
 * administrador.
 */
export function ControleAcessoFilial({ filial }: { filial: Filial }) {
  const { colors } = useContext(ThemeContext);
  const t = useMemo(() => createTypography(colors), [colors]);
  const mods = useModulosDaFilial();
  const funcoes = (filial.funcoes ?? {}) as FuncoesFilial;
  const gravar = (mud: FuncoesFilial) => filiaisCol.put({ ...filial, funcoes: { ...funcoes, ...mud } });
  const comNivel = mods.filter(m => (MODULOS_COM_NIVEL as readonly string[]).includes(m.id));
  return <>
    <SectionHeader title="Controle de acesso da filial" />
    <Card>
      <Text style={t.caption}>Vale para todas as contas desta filial. Em "Só consulta" a filial vê os dados do módulo, mas não lança. Reabrir contagens é sempre só do administrador: a filial lança como está, em qualquer método.</Text>
      {comNivel.map(m => {
        const nivel = nivelDe(funcoes, m.id);
        const fs = FUNCOES.filter(f => f.modulo === m.id);
        return (
          <View key={m.id} style={{ gap: space.sm, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
            <Text style={t.bodyStrong}>{m.name}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {(Object.keys(ROTULO_NIVEL) as Nivel[]).map(n => <Chip key={n} radio on={nivel === n} rotulo={ROTULO_NIVEL[n]} onPress={() => gravar({ [`nivel.${m.id}`]: n })} />)}
            </View>
            {fs.length && nivel === 'lancar' ? <>
              <Text style={t.label}>Funcionalidades</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {fs.map(f => {
                  const on = funcaoLigada(funcoes, f.id);
                  return <Chip key={f.id} on={on} rotulo={f.rotulo} onPress={() => {
                    if (on && (f.id === 'coleta.normal' || f.id === 'coleta.unico') && !funcaoLigada(funcoes, f.id === 'coleta.normal' ? 'coleta.unico' : 'coleta.normal')) {
                      notify('Deixe um método ligado', 'A filial precisa de ao menos um método de coleta (normal ou único).'); return;
                    }
                    gravar({ [f.id]: !on });
                  }} />;
                })}
              </View>
              <Text style={t.caption}>{fs.map(f => `${f.rotulo}: ${f.ajuda}`).join(' ')}</Text>
            </> : null}
          </View>
        );
      })}
      {!comNivel.length ? <Text style={t.body}>Nenhum módulo de lançamento no plano.</Text> : null}
    </Card>
  </>;
}

export const TEXTO_REGRAS_FILIAL = 'Cada conta vê só os dados desta filial nos módulos marcados e lança (contagens, medições, aferições…). Os cadastros (tanques, tabelas, bombas e bicos, croqui) ficam com a auditoria. As contas da mesma filial veem o que as outras fazem; as contagens da auditoria não aparecem para a filial.';

/**
 * Contas da filial (só o administrador vê). Uma filial pode ter várias (ex.: pista e conveniência), cada uma com os
 * módulos que o administrador marcar. Mostra também como a filial conta (com leitor ou celular sem leitor).
 */
export function AcessoFilial({ filial }: { filial: Filial }) {
  const { colors } = useContext(ThemeContext);
  const t = useMemo(() => createTypography(colors), [colors]);
  const [contas, setContas] = useState<ContaFilial[] | undefined>(undefined);
  const [novo, setNovo] = useState<{ email: string; setor: SetorFilial | null; modulos: string[] } | null>(null);
  const [enviando, setEnviando] = useState<string | null>(null); // user_id (ou 'novo') em andamento
  const leitor = filial.contagem_leitor !== false;

  const carregar = useCallback(async () => {
    if (!supabase) { setContas([]); return; }
    const { data } = await supabase.from('profiles').select(CAMPOS_CONTA_FILIAL).eq('filial_id', filial.id).order('created_at');
    setContas((data ?? []) as ContaFilial[]);
  }, [filial.id]);
  useEffect(() => { void carregar(); }, [carregar]);

  const criar = async () => {
    if (!novo) return;
    const e = novo.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { notify('E-mail inválido', 'Informe o e-mail da conta.'); return; }
    if (!novo.setor) { notify('Escolha a categoria', 'Pista ou Conveniência.'); return; }
    if (!novo.modulos.length) { notify('Marque os módulos', 'Escolha ao menos um módulo para a conta.'); return; }
    setEnviando('novo');
    const erro = await chamarUsuarios({ acao: 'acesso_filial', filial_id: filial.id, email: e, setor: novo.setor, modulos: novo.modulos });
    setEnviando(null);
    if (erro) { notify('Conta não criada', erro); return; }
    setNovo(null);
    void filiaisCol.sync();
    await carregar();
    notify('Acesso enviado', `${e} recebeu o link para criar a senha.`);
  };
  const reenviar = async (c: ContaFilial) => {
    setEnviando(c.user_id);
    const erro = await chamarUsuarios({ acao: 'acesso_filial', filial_id: filial.id, user_id: c.user_id, email: c.email });
    setEnviando(null);
    if (erro) { notify('Link não enviado', erro); return; }
    void filiaisCol.sync();
    await carregar();
    notify(c.ativo ? 'Link enviado de novo' : 'Acesso liberado', `${c.email} recebeu o link para criar a senha.`);
  };
  const ajustar = async (c: ContaFilial, mud: { setor?: SetorFilial; modulos?: string[] }) => {
    if (mud.modulos && !mud.modulos.length) { notify('Marque ao menos um módulo', 'Para tirar todo o acesso, bloqueie a conta.'); return; }
    setContas(l => l?.map(x => x.user_id === c.user_id ? { ...x, ...(mud.setor ? { filial_setor: mud.setor } : {}), ...(mud.modulos ? { modulos: mud.modulos } : {}) } : x));
    const erro = await chamarUsuarios({ acao: 'ajustar_filial', user_id: c.user_id, ...mud });
    if (erro) notify('Não foi possível alterar', erro);
    await carregar();
  };
  const bloquear = (c: ContaFilial) => confirmAction(`Bloquear ${c.email}?`, 'Esta conta deixa de entrar no EasyAudit. O que ela já fez continua guardado, e as outras contas da filial seguem funcionando. Para liberar de novo, use "Liberar acesso".', 'Bloquear', () => {
    void (async () => {
      setEnviando(c.user_id);
      const erro = await chamarUsuarios({ acao: 'bloquear_filial', filial_id: filial.id, user_id: c.user_id });
      setEnviando(null);
      if (erro) { notify('Não foi possível bloquear', erro); return; }
      void filiaisCol.sync();
      await carregar();
    })();
  });

  const ativas = contas?.filter(c => c.ativo).length ?? 0;
  return <>
    <SectionHeader title={`Contas da filial${contas?.length ? ` (${contas.length})` : ''}`} />
    <Card>
      <Text style={t.caption}>{TEXTO_REGRAS_FILIAL}</Text>
      {contas === undefined ? <Text style={t.caption}>Carregando…</Text>
        : !contas.length && !novo ? <Text style={t.body}>A filial ainda não tem conta de acesso.</Text> : null}

      {contas?.map(c => (
        <View key={c.user_id} style={{ gap: space.sm, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <EnvelopeSimpleIcon size={18} color={colors.textMuted} />
            <Text style={[t.bodyStrong, { flex: 1 }]} numberOfLines={1}>{c.email}</Text>
            {c.ativo ? <StatusPill label="Liberado" tone="success" /> : <StatusPill label="Bloqueado" tone="danger" />}
          </View>
          <Text style={t.label}>Categoria</Text>
          <SetorChips valor={c.filial_setor} onChange={s => void ajustar(c, { setor: s })} />
          {!c.filial_setor ? <Text style={[t.caption, { color: colors.warning }]}>Sem categoria: escolha Pista ou Conveniência.</Text> : null}
          <Text style={t.label}>Módulos</Text>
          <ModulosFilialChips sel={c.modulos ?? []} onChange={m => void ajustar(c, { modulos: m })} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button title={enviando === c.user_id ? 'Enviando…' : c.ativo ? 'Enviar o link de novo' : 'Liberar acesso'} icon={EnvelopeSimpleIcon} size="sm" variant="secondary" disabled={!!enviando} onPress={() => void reenviar(c)} />
            {c.ativo ? <Button title="Bloquear" icon={LockSimpleIcon} size="sm" variant="secondary" disabled={!!enviando} onPress={() => bloquear(c)} /> : null}
          </View>
        </View>
      ))}

      {novo ? (
        <View style={{ gap: space.sm, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
          <Text style={t.bodyStrong}>Nova conta da filial</Text>
          <Field value={novo.email} onChangeText={v => setNovo({ ...novo, email: v })} placeholder="pista.filial@empresa.com.br" autoCapitalize="none" keyboardType="email-address" autoComplete="off" icon={EnvelopeSimpleIcon} />
          <Text style={t.label}>Categoria</Text>
          <SetorChips valor={novo.setor} onChange={s => setNovo({ ...novo, setor: s })} />
          <Text style={t.label}>Módulos que esta conta vai usar</Text>
          <ModulosFilialChips sel={novo.modulos} onChange={m => setNovo({ ...novo, modulos: m })} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button title={enviando === 'novo' ? 'Enviando…' : 'Criar conta e enviar acesso'} icon={EnvelopeSimpleIcon} disabled={!!enviando} onPress={() => void criar()} />
            <Button title="Cancelar" variant="ghost" disabled={!!enviando} onPress={() => setNovo(null)} />
          </View>
        </View>
      ) : (
        <Button title={contas?.length ? 'Adicionar outra conta' : 'Criar conta da filial'} icon={PlusIcon} variant={contas?.length ? 'secondary' : 'primary'} style={{ alignSelf: 'flex-start' }}
          onPress={() => setNovo({ email: '', setor: contas?.some(c => c.filial_setor === 'pista') ? 'conveniencia' : 'pista', modulos: ['coleta'] })} />
      )}
      {ativas > 1 ? <Text style={t.caption}>{ativas} contas ativas: cada uma vê o que as outras lançam nesta filial.</Text> : null}

      <View style={{ height: 1, backgroundColor: colors.border, marginVertical: space.xs }} />
      <View style={{ gap: 2 }}>
        <Text style={t.bodyStrong}>Como a filial conta: {leitor ? 'com leitor de código' : 'celular sem leitor'}</Text>
        <Text style={t.caption}>{leitor
          ? 'Coletor com leitor de código.'
          : 'Celular sem leitor: a contagem usa a lista dos itens, a câmera ou a digitação do código.'} Quem escolhe é a própria filial, em Contagens.</Text>
      </View>
    </Card>
  </>;
}
