import { useContext, useMemo, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { CalendarCheckIcon, CheckCircleIcon, CircleIcon, EnvelopeSimpleIcon, PlusIcon, XIcon } from '../../ui/icons';
import { Button, Card, Field, IconButton, notify } from '../../ui/kit';
import { createTypography, radius, space, ThemeContext } from '../../ui/theme';
import type { Realizado } from './Realizados';
import { dataDe, diaLongo, diasDaSemana, type Evento, horario, MESES, ocorreEm } from './store';

// Agenda → Resumo da semana (abre sozinho às sextas): os eventos de segunda a domingo para marcar como concluídos
// (ex.: "Mandar e-mail com o fechamento"), o que ainda está pendente, o que foi realizado nos módulos e um atalho
// para mandar o resumo por e-mail.

const ROTULO_REALIZADO: Record<Realizado['tipo'], [string, string]> = {
  inventario: ['inventário encerrado', 'inventários encerrados'],
  medicao: ['conferência de estoque', 'conferências de estoque'],
  afericao: ['aferição', 'aferições'],
  auditoria: ['auditoria concluída', 'auditorias concluídas'],
};

export function ResumoSemana({ dia, eventos, realizados, nomeFilial, onAbrir, onConcluir, onNovaTarefa, onFechar }: {
  /** Qualquer dia da semana mostrada. */
  dia: string;
  eventos: Evento[];
  realizados: Map<string, Realizado[]>;
  nomeFilial: (id: string | null) => string;
  onAbrir: (e: Evento) => void;
  onConcluir: (e: Evento) => void;
  /** Cria uma tarefa de dia inteiro na sexta desta semana. */
  onNovaTarefa: (titulo: string, data: string) => void;
  onFechar?: () => void;
}) {
  const { colors } = useContext(ThemeContext);
  const t = useMemo(() => createTypography(colors), [colors]);
  const [nova, setNova] = useState('');
  const dias = useMemo(() => diasDaSemana(dia), [dia]);
  const sexta = dias[4];
  const daSemana = useMemo(() => eventos.filter(e => dias.some(d => ocorreEm(e, d))), [eventos, dias]);
  const feitos = daSemana.filter(e => e.concluido_em);
  const pendentes = daSemana.filter(e => !e.concluido_em);
  const feitosNaSemana = dias.flatMap(d => realizados.get(d) ?? []);
  const porTipo = (Object.keys(ROTULO_REALIZADO) as Realizado['tipo'][]).map(k => [k, feitosNaSemana.filter(x => x.tipo === k).length] as const).filter(([, n]) => n);
  const pct = daSemana.length ? Math.round((feitos.length / daSemana.length) * 100) : 0;
  const ini = dataDe(dias[0]), fim = dataDe(dias[6]);
  const periodo = ini.getMonth() === fim.getMonth()
    ? `${ini.getDate()} a ${fim.getDate()} de ${MESES[fim.getMonth()]}`
    : `${ini.getDate()} de ${MESES[ini.getMonth()]} a ${fim.getDate()} de ${MESES[fim.getMonth()]}`;
  const quando = (e: Evento) => `${diaLongo(e.data).split(',')[0]} · ${horario(e)}${e.filial_id ? ` · ${nomeFilial(e.filial_id)}` : ''}`;

  const adicionar = () => {
    const titulo = nova.trim();
    if (!titulo) { notify('Escreva a tarefa', 'Ex.: Mandar e-mail com o fechamento da semana.'); return; }
    onNovaTarefa(titulo, sexta);
    setNova('');
  };

  const enviarEmail = async () => {
    const L = [`Resumo da semana (${periodo})`, '', `Eventos: ${daSemana.length} · concluídos: ${feitos.length} · pendentes: ${pendentes.length}`];
    if (feitos.length) { L.push('', 'Concluídos:'); feitos.forEach(e => L.push(`- ${e.titulo || '(sem título)'} (${quando(e)})`)); }
    if (pendentes.length) { L.push('', 'Pendentes:'); pendentes.forEach(e => L.push(`- ${e.titulo || '(sem título)'} (${quando(e)})`)); }
    if (feitosNaSemana.length) {
      L.push('', 'Realizado nos módulos:');
      porTipo.forEach(([k, n]) => L.push(`- ${n} ${ROTULO_REALIZADO[k][n === 1 ? 0 : 1]}`));
      feitosNaSemana.forEach(x => L.push(`  · ${x.titulo} — ${nomeFilial(x.filialId)}`));
    }
    const url = `mailto:?subject=${encodeURIComponent(`Resumo da semana · ${periodo}`)}&body=${encodeURIComponent(L.join('\n'))}`;
    try { await Linking.openURL(url); } catch { notify('Não foi possível abrir o e-mail', 'Confira se há um aplicativo de e-mail no aparelho.'); }
  };

  const linha = (e: Evento) => {
    const ok = !!e.concluido_em;
    return (
      <View key={e.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: ok }} accessibilityLabel={`${ok ? 'Desmarcar' : 'Marcar'} como concluído: ${e.titulo}`}
          hitSlop={8} onPress={() => onConcluir(e)} style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}>
          {ok ? <CheckCircleIcon size={26} color={colors.success} weight="fill" /> : <CircleIcon size={26} color={colors.textMuted} />}
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => onAbrir(e)} style={{ flex: 1 }}>
          <Text style={[t.bodyStrong, ok && { textDecorationLine: 'line-through', color: colors.textMuted }]} numberOfLines={2}>{e.titulo || '(sem título)'}</Text>
          <Text style={t.caption} numberOfLines={1}>{quando(e)}</Text>
        </Pressable>
      </View>
    );
  };

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <CalendarCheckIcon size={22} color={colors.accentText} weight="fill" />
        <View style={{ flex: 1 }}>
          <Text style={t.section}>Resumo da semana</Text>
          <Text style={t.caption}>{periodo}</Text>
        </View>
        {onFechar ? <IconButton icon={XIcon} label="Fechar o resumo" onPress={onFechar} /> : null}
      </View>

      <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
        {([[daSemana.length, 'eventos', colors.text], [feitos.length, 'concluídos', colors.success], [pendentes.length, 'pendentes', pendentes.length ? colors.warning : colors.textMuted], [feitosNaSemana.length, 'realizados nos módulos', colors.accentText]] as const).map(([n, r, cor]) => (
          <View key={r} style={{ flexGrow: 1, flexBasis: 110, backgroundColor: colors.surfaceMuted, borderRadius: radius.control, padding: 10 }}>
            <Text style={{ fontSize: 22, fontWeight: '800', color: cor, fontVariant: ['tabular-nums'] }}>{n}</Text>
            <Text style={t.caption}>{r}</Text>
          </View>
        ))}
      </View>
      {daSemana.length ? (
        <View style={{ gap: 4 }}>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.surfaceMuted, overflow: 'hidden' }}>
            <View style={{ width: `${pct}%`, height: 8, backgroundColor: colors.success }} />
          </View>
          <Text style={t.caption}>{pct}% dos eventos da semana concluídos</Text>
        </View>
      ) : null}

      <View>
        <Text style={t.label}>{pendentes.length ? `Para marcar como concluído (${pendentes.length})` : daSemana.length ? 'Tudo concluído nesta semana' : 'Nenhum evento nesta semana'}</Text>
        {pendentes.map(linha)}
        {feitos.length ? <>
          <Text style={[t.label, { marginTop: space.sm }]}>Concluídos ({feitos.length})</Text>
          {feitos.map(linha)}
        </> : null}
      </View>

      {porTipo.length ? (
        <View style={{ gap: 2 }}>
          <Text style={t.label}>Realizado nos módulos</Text>
          {porTipo.map(([k, n]) => <Text key={k} style={t.body}>• {n} {ROTULO_REALIZADO[k][n === 1 ? 0 : 1]}</Text>)}
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <Field label="Nova tarefa da semana" value={nova} onChangeText={setNova} onSubmitEditing={adicionar} returnKeyType="done" placeholder="Ex.: Mandar e-mail com o fechamento" />
        </View>
        <IconButton icon={PlusIcon} label="Adicionar tarefa na sexta-feira" onPress={adicionar} />
      </View>
      <Text style={t.caption}>A tarefa entra na sexta-feira ({dataDe(sexta).toLocaleDateString('pt-BR')}) como evento de dia inteiro.</Text>
      <Button title="Enviar o resumo por e-mail" icon={EnvelopeSimpleIcon} variant="secondary" onPress={() => void enviarEmail()} />
    </Card>
  );
}
