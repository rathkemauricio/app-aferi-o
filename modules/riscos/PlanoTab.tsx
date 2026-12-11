import { type ReactElement, useMemo, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { useAuth } from '../../lib/auth';
import type { Filial } from '../../lib/data';
import { useIdentidade } from '../../lib/identidade';
import { dataBR, fmtNum, hojeISO, imprimirHtml, isoValida, rotuloFilial } from '../../lib/util';
import { CalendarBlankIcon, CaretLeftIcon, CaretRightIcon, CheckCircleIcon, GearIcon, PlusIcon, PrinterIcon, ArrowClockwiseIcon, FloppyDiskIcon, TrashIcon, XIcon } from '../../ui/icons';
import { Button, Card, ChoiceChips, EmptyState, Field, IconButton, notify, Sheet } from '../../ui/kit';
import { space } from '../../ui/theme';
import { planoHtml, tituloPlano } from './impressoPlano';
import type { Fontes } from './integracao';
import { COR_CLASSE, riscoDe } from './model';
import {
  alternarFeito, balancoFilial, type Camada, camadaDoMapa, camadaEfetiva, CAMADAS, capacidade, COR_CAMADA, descricaoItem, diaCurto, diasItem,
  inicioValido, type LinhaPlano, marcarData, MOTIVOS_SOBE, NOME_CAMADA, NOME_DIA, ocupacao, type Parametros, parametrosDo, proximoTri, rotuloTri,
  salvarLinha, salvarParametros, semanasDoTri, type Tri, triInicial, tituloItem, useEspelhoAgenda, useLinhasTri, usePlanoLinhas, type VisitaPlano,
} from './plano';
import type { DadosRiscos } from './store';
import { Barra, Caixa, Etiqueta, Kpis, Marcar, Meta, useEstilos } from './ui';

const VISTAS = ['Classificação', 'Agenda', 'Balanço'];
const n1 = (v: number) => fmtNum(v, 1);
const ORDEM: Record<Camada, number> = { A: 0, B: 1, C: 2 };
const ORDEM_TIPO = { inventario: 0, sgi: 1, extra: 2 };

export default function PlanoTab({ d, fontes }: { d: DadosRiscos; fontes: Fontes | null }) {
  const { s, t } = useEstilos();
  const { userId, nome, podeAcessar } = useAuth();
  const marca = useIdentidade();
  const [tri, setTri] = useState<Tri>(() => triInicial(hojeISO()));
  const [vista, setVista] = useState('Classificação');
  const [verParametros, setVerParametros] = useState(false);
  const [escolher, setEscolher] = useState<VisitaPlano | null>(null);
  const pl = usePlanoLinhas();
  const par = useMemo(() => parametrosDo(tri, pl.list), [tri, pl.list]);
  const semanas = useMemo(() => semanasDoTri(tri, par), [tri, par]);
  const linhas = useLinhasTri(d.filiais, tri, d.unidades, pl.list, par);
  const visitas = useMemo<VisitaPlano[]>(() => linhas.flatMap(({ linha, filial }) => linha.visitas.map(item => ({
    linha, item, filial, camada: camadaEfetiva(linha), dias: diasItem(item.tipo, linha, par), titulo: tituloItem(item.tipo, linha),
  }))), [linhas, par]);
  const cap = useMemo(() => capacidade(visitas, semanas, par), [visitas, semanas, par]);
  useEspelhoAgenda(visitas, userId, podeAcessar('agenda'), tri);

  const imprimir = async () => {
    const ls = linhas.map(({ filial, linha }) => ({ filial, linha, camada: camadaEfetiva(linha), dias: linha.visitas.reduce((n, v) => n + diasItem(v.tipo, linha, par), 0) }));
    try { await imprimirHtml(planoHtml(tri, ls, visitas, semanas, cap, par.auditores, marca), tituloPlano(tri)); }
    catch (e) { notify('Não foi possível gerar o PDF', e instanceof Error ? e.message : ''); }
  };

  const cabecalho = (
    <View style={[s.stack, { marginBottom: space.md }]}>
      <Card>
        <View style={s.row}>
          <IconButton icon={CaretLeftIcon} label="Trimestre anterior" onPress={() => setTri(x => proximoTri(x, -1))} />
          <View style={[s.flex, { alignItems: 'center' }]}>
            <Text style={t.bodyStrong}>{rotuloTri(tri)}</Text>
            <Text style={t.caption}>{cap.diasCampo} dias de campo (seg a qui, sem feriados)</Text>
          </View>
          <IconButton icon={CaretRightIcon} label="Próximo trimestre" onPress={() => setTri(x => proximoTri(x, 1))} />
        </View>
        <View style={s.wrap}>
          <Button title="Parâmetros" icon={GearIcon} variant="secondary" size="sm" onPress={() => setVerParametros(true)} />
          <Button title="Imprimir plano" icon={PrinterIcon} variant="secondary" size="sm" onPress={() => void imprimir()} />
        </View>
      </Card>
      <Kpis itens={[
        { label: `Capacidade (${par.auditores} auditor${par.auditores === 1 ? '' : 'es'})`, valor: n1(cap.cap) },
        { label: 'Inventário + SGI (dias)', valor: n1(cap.obrigatorio) },
        { label: 'Visitas extras (dias)', valor: n1(cap.extras) },
        { label: 'Saldo (dias)', valor: `${cap.saldo > 0 ? '+' : ''}${n1(cap.saldo)}`, cor: cap.saldo < 0 ? '#d93a3a' : '#16a36a' },
        { label: 'Visitas a marcar', valor: cap.aMarcar, cor: cap.aMarcar ? '#d99a0b' : '#16a36a' },
      ]} />
      {cap.saldo < 0 ? (
        <Caixa cor="#d93a3a">
          <Text style={t.bodyStrong}>A conta não fecha: faltam {n1(-cap.saldo)} dias.</Text>
          <Text style={t.body}>Garanta inventário e SGI antes das visitas extras ({n1(cap.obrigatorio)} de {n1(cap.cap)} dias). Caminhos: SGI no dia do inventário nas filiais pequenas (visita combinada), inventário feito pela filial com coletor, ou mais auditores (o plano pede {cap.auditoresNecessarios}).</Text>
        </Caixa>
      ) : null}
      <ChoiceChips value={vista} options={VISTAS} onChange={setVista} />
    </View>
  );

  return (
    <>
      {vista === 'Classificação' ? <Classificacao linhas={linhas} par={par} unidades={d.unidades} cabecalho={cabecalho} />
        : vista === 'Agenda' ? <AgendaTri visitas={visitas} semanas={semanas} par={par} cabecalho={cabecalho} onEscolher={setEscolher} />
          : <Balanco linhas={linhas} tri={tri} par={par} fontes={fontes} uid={userId} cabecalho={cabecalho} />}
      {verParametros && <ParametrosSheet tri={tri} par={par} onClose={() => setVerParametros(false)} />}
      {escolher && <EscolherDia v={escolher} visitas={visitas} semanas={semanas} par={par} uid={userId} nome={nome}
        onClose={() => setEscolher(null)} />}
    </>
  );
}

/* ---------- Classificação (semana 1) ---------- */
type LinhaTela = { filial: Filial; linha: LinhaPlano; gravada: boolean };

function Classificacao({ linhas, par, unidades, cabecalho }: { linhas: LinhaTela[]; par: Parametros; unidades: DadosRiscos['unidades']; cabecalho: ReactElement }) {
  const { s, t } = useEstilos();
  const semGravar = linhas.filter(l => !l.gravada);
  const desatualizadas = linhas.filter(l => l.gravada && l.linha.camada_mapa !== camadaDoMapa(unidades, l.filial.id));
  const conta = (c: Camada) => linhas.filter(l => camadaEfetiva(l.linha) === c).length;
  return (
    <FlatList
      data={linhas}
      keyExtractor={l => l.filial.id}
      contentContainerStyle={s.content}
      keyboardShouldPersistTaps="handled"
      ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
      ListHeaderComponent={<>
        {cabecalho}
        <View style={[s.stack, { marginBottom: space.md }]}>
          <Text style={t.captionBg}>Semana 1: classifique cada filial em camada, tipo de visita e porte. Toda filial tem inventário e SGI; a camada soma visitas extras (A {par.extras.A}, B {par.extras.B}, C {par.extras.C}).</Text>
          <Kpis itens={CAMADAS.map(c => ({ label: `Camada ${c} · ${NOME_CAMADA[c]}`, valor: conta(c), cor: COR_CAMADA[c] }))} />
          {semGravar.length || desatualizadas.length ? (
            <View style={s.wrap}>
              {semGravar.length ? <Button title={`Gravar classificação (${semGravar.length} filial${semGravar.length === 1 ? '' : 'is'})`} icon={FloppyDiskIcon} size="sm"
                onPress={() => semGravar.forEach(l => salvarLinha(l.linha, par))} /> : null}
              {desatualizadas.length ? <Button title={`Atualizar pelo Mapa de Risco (${desatualizadas.length})`} icon={ArrowClockwiseIcon} variant="secondary" size="sm"
                onPress={() => desatualizadas.forEach(l => salvarLinha({ ...l.linha, camada_mapa: camadaDoMapa(unidades, l.filial.id) }, par))} /> : null}
            </View>
          ) : null}
        </View>
      </>}
      ListEmptyComponent={<EmptyState icon={CalendarBlankIcon} title="Nenhuma filial cadastrada" text="Cadastre as filiais para montar o plano." />}
      renderItem={({ item }) => <CartaoClassificacao {...item} par={par} unidades={unidades} />}
    />
  );
}

function CartaoClassificacao({ filial, linha, gravada, par, unidades }: LinhaTela & { par: Parametros; unidades: DadosRiscos['unidades'] }) {
  const { s, t } = useEstilos();
  const camada = camadaEfetiva(linha);
  const mapaAgora = camadaDoMapa(unidades, filial.id);
  const doMapa = unidades.filter(u => u.filial_id === filial.id).map(u => riscoDe(u)).sort((a, b) => b.tot - a.tot)[0];
  const salvar = (mud: Partial<LinhaPlano>) => salvarLinha({ ...linha, ...mud }, par);
  const dias = linha.visitas.reduce((n, v) => n + diasItem(v.tipo, linha, par), 0);
  const extras = linha.visitas.filter(v => v.tipo === 'extra').length;
  return (
    <Card style={{ borderLeftWidth: 4, borderLeftColor: COR_CAMADA[camada] }}>
      <View style={s.row}>
        <Text style={[t.bodyStrong, s.flex]} numberOfLines={1}>{rotuloFilial(filial)}</Text>
        {!gravada ? <Etiqueta texto="Sugestão" cor="#7c8798" /> : null}
        <Etiqueta texto={`Camada ${camada}${linha.sobe ? ' ↑' : ''}`} cor={COR_CAMADA[camada]} />
      </View>
      <Text style={t.caption}>
        {linha.camada_mapa ? `Mapa de Risco: camada ${linha.camada_mapa}` : 'Sem avaliação no Mapa de Risco (fica C até avaliar)'}
        {doMapa && doMapa.tot ? <Text style={{ color: COR_CLASSE[doMapa.cl] }}> · {doMapa.cl} ({doMapa.tot})</Text> : null}
        {gravada && mapaAgora !== linha.camada_mapa ? ` · no Mapa agora: ${mapaAgora ?? 'sem avaliação'}` : ''}
      </Text>
      <Text style={t.label}>Camada</Text>
      <ChoiceChips value={linha.camada ?? 'Mapa'} options={['Mapa', ...CAMADAS]} onChange={v => salvar({ camada: v === 'Mapa' ? null : (v as Camada) })}
        labelFor={o => (o === 'Mapa' ? `Do Mapa (${linha.camada_mapa ?? 'C'})` : o)} />
      <Marcar valor={linha.sobe} onChange={v => salvar({ sobe: v, motivo: v ? linha.motivo || MOTIVOS_SOBE[0] : '' })}
        texto="Sobe uma camada (2 reincidências do mesmo plano de ação ou rotatividade de pessoal recorrente)" />
      {linha.sobe ? <ChoiceChips value={linha.motivo} options={MOTIVOS_SOBE} onChange={v => salvar({ motivo: v })} toneFor={() => 'warning'} /> : null}
      <View style={[s.twoCol, { flexWrap: 'wrap' }]}>
        <View style={{ gap: 4, minWidth: 200, flex: 1 }}>
          <Text style={t.label}>Porte</Text>
          <ChoiceChips value={linha.porte} options={['pequena', 'grande']} onChange={v => salvar({ porte: v as LinhaPlano['porte'] })}
            labelFor={o => (o === 'grande' ? `Grande (${n1(par.dias.grande)} dias)` : `Pequena (${n1(par.dias.pequena)} dia)`)} />
        </View>
        <View style={{ gap: 4, minWidth: 200, flex: 1 }}>
          <Text style={t.label}>Tipo de visita</Text>
          {linha.porte === 'grande'
            ? <Text style={t.caption}>Simples: na filial grande o inventário leva {n1(par.dias.grande)} dias, uma coisa por visita.</Text>
            : <ChoiceChips value={linha.tipo} options={['simples', 'combinada']} onChange={v => salvar({ tipo: v as LinhaPlano['tipo'] })}
              labelFor={o => (o === 'combinada' ? 'Combinada' : 'Simples')} />}
        </View>
      </View>
      <Text style={t.caption}>
        No trimestre: {linha.tipo === 'combinada' ? 'inventário + SGI no mesmo dia' : 'inventário + SGI'}
        {extras ? ` + ${extras} visita${extras === 1 ? '' : 's'} extra${extras === 1 ? '' : 's'}` : ''} = {n1(dias)} dia{dias === 1 ? '' : 's'} de campo
      </Text>
    </Card>
  );
}

/* ---------- Agenda do trimestre ---------- */
function cargaPorDia(visitas: VisitaPlano[]) {
  const m = new Map<string, { carga: number; lista: { v: VisitaPlano; k: number }[] }>();
  visitas.forEach(v => {
    if (!v.item.data) return;
    ocupacao(v.item.data, v.dias).forEach((o, k) => {
      const atual = m.get(o.iso) ?? { carga: 0, lista: [] };
      atual.carga += o.carga; atual.lista.push({ v, k });
      m.set(o.iso, atual);
    });
  });
  return m;
}

function ChipVisita({ v, extra, semFilial, onPress }: { v: VisitaPlano; extra?: string; semFilial?: boolean; onPress: () => void }) {
  const { t, colors } = useEstilos();
  const feito = !!v.item.feito_em;
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1.5, borderColor: COR_CAMADA[v.camada], backgroundColor: feito ? '#16a36a1f' : colors.surface }, pressed && { opacity: 0.7 }]}>
      <Text style={{ fontWeight: '800', fontSize: 12, color: COR_CAMADA[v.camada] }}>{v.camada}</Text>
      <Text style={[t.body, { fontSize: 13 }]} numberOfLines={1}>{semFilial ? '' : `${v.filial.codigo} · `}{v.titulo}{extra ? ` ${extra}` : ''}</Text>
      {feito ? <CheckCircleIcon size={15} color="#16a36a" weight="fill" /> : null}
    </Pressable>
  );
}

function AgendaTri({ visitas, semanas, par, cabecalho, onEscolher }: { visitas: VisitaPlano[]; semanas: ReturnType<typeof semanasDoTri>; par: Parametros; cabecalho: ReactElement; onEscolher: (v: VisitaPlano) => void }) {
  const { s, t, colors } = useEstilos();
  const carga = useMemo(() => cargaPorDia(visitas), [visitas]);
  // A marcar: risco maior primeiro (o SGI começa pelas filiais de maior risco), depois inventário, SGI e extras.
  const aMarcar = useMemo(() => {
    const porFilial = new Map<string, VisitaPlano[]>();
    visitas.filter(v => !v.item.data).forEach(v => porFilial.set(v.filial.id, [...(porFilial.get(v.filial.id) ?? []), v]));
    return [...porFilial.values()].map(l => l.sort((a, b) => ORDEM_TIPO[a.item.tipo] - ORDEM_TIPO[b.item.tipo]))
      .sort((a, b) => ORDEM[a[0].camada] - ORDEM[b[0].camada] || a[0].filial.codigo.localeCompare(b[0].filial.codigo, 'pt-BR', { numeric: true }));
  }, [visitas]);
  return (
    <FlatList
      data={semanas}
      keyExtractor={x => String(x.n)}
      contentContainerStyle={s.content}
      ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
      ListHeaderComponent={<>
        {cabecalho}
        <View style={[s.stack, { marginBottom: space.md }]}>
          <Text style={t.captionBg}>Segunda a quinta em campo; sexta é fechamento. Toque numa visita para escolher o dia. Filial grande começa na segunda ou na terça e termina até quinta. Cada visita marcada entra na sua Agenda.</Text>
          {aMarcar.length ? <>
            <Text style={t.sectionBg}>A marcar ({visitas.filter(v => !v.item.data).length})</Text>
            {aMarcar.map(lista => (
              <Card key={lista[0].filial.id}>
                <Text style={t.bodyStrong} numberOfLines={1}>{rotuloFilial(lista[0].filial)}</Text>
                <View style={s.wrap}>{lista.map(v => <ChipVisita key={v.item.id} v={v} semFilial extra={`· ${n1(v.dias)} ${v.dias > 1 ? 'dias' : 'dia'}`} onPress={() => onEscolher(v)} />)}</View>
              </Card>
            ))}
          </> : <Caixa cor="#16a36a"><Text style={t.bodyStrong}>Todas as visitas do trimestre estão marcadas.</Text></Caixa>}
          <Text style={t.sectionBg}>Semanas</Text>
        </View>
      </>}
      renderItem={({ item: sem }) => {
        const dentro = sem.dias.filter(x => x.dentro);
        const usado = dentro.reduce((n, x) => n + (carga.get(x.iso)?.carga ?? 0), 0);
        const campo = dentro.filter(x => x.campo).length * par.auditores;
        return (
          <Card>
            <View style={s.row}>
              <Text style={[t.bodyStrong, s.flex]}>Semana {sem.n} · {dataBR(dentro[0].iso).slice(0, 5)} a {dataBR(dentro[dentro.length - 1].iso).slice(0, 5)}</Text>
              <Text style={[t.caption, usado > campo && { color: '#d93a3a', fontWeight: '800' }]}>{n1(usado)} de {campo} dias</Text>
            </View>
            {dentro.map(dia => {
              const c = carga.get(dia.iso);
              const nomeDia = `${NOME_DIA[dia.dow]} ${dataBR(dia.iso).slice(0, 5)}`;
              if (dia.dow === 5) {
                return (
                  <View key={dia.iso} style={[s.row, { paddingVertical: 4, borderTopWidth: 1, borderTopColor: colors.border }]}>
                    <Text style={[t.caption, { width: 118, fontWeight: '700' }]}>{nomeDia}</Text>
                    <Text style={[t.caption, s.flex]}>{dia.feriado ? `Feriado (${dia.feriado}): fechamento na quinta ou na segunda.` : 'Fechamento: comunicar as auditorias da semana, finalizar e comunicar o inventário.'}</Text>
                  </View>
                );
              }
              return (
                <View key={dia.iso} style={[s.row, { alignItems: 'flex-start', paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.border }]}>
                  <View style={{ width: 118 }}>
                    <Text style={[t.body, { fontWeight: '700' }]}>{nomeDia}</Text>
                    {c && dia.campo ? <Text style={[t.caption, c.carga > par.auditores && { color: '#d93a3a', fontWeight: '800' }]}>{n1(c.carga)} dia{c.carga === 1 ? '' : 's'}</Text> : null}
                  </View>
                  <View style={[s.flex, s.wrap]}>
                    {!dia.campo ? <Text style={t.caption}>{dia.feriado ? `Feriado: ${dia.feriado}` : dia.bloqueio}</Text>
                      : c?.lista.length ? c.lista.map(({ v, k }) => <ChipVisita key={`${v.linha.id}:${v.item.id}`} v={v} extra={k ? `(${k + 1}º dia)` : undefined} onPress={() => onEscolher(v)} />)
                        : <Text style={t.caption}>Livre</Text>}
                  </View>
                </View>
              );
            })}
          </Card>
        );
      }}
    />
  );
}

function EscolherDia({ v, visitas, semanas, par, uid, nome, onClose }: { v: VisitaPlano; visitas: VisitaPlano[]; semanas: ReturnType<typeof semanasDoTri>; par: Parametros; uid: string | null; nome: string; onClose: () => void }) {
  const { s, t, colors } = useEstilos();
  // Carga dos dias sem esta visita (para mostrar o que já está marcado em cada dia).
  const carga = useMemo(() => cargaPorDia(visitas.filter(x => !(x.linha.id === v.linha.id && x.item.id === v.item.id))), [visitas, v]);
  const campo = useMemo(() => new Set(semanas.flatMap(x => x.dias.filter(d => d.campo).map(d => d.iso))), [semanas]);
  const escolher = (iso: string | null) => { marcarData(v.linha, v.item, iso, uid, nome, par); onClose(); };
  return (
    <Sheet title={`${v.titulo} · ${v.filial.codigo} ${v.filial.nome}`} onClose={onClose}
      footer={v.item.data ? (
        <View style={s.wrap}>
          <Button title={v.item.feito_em ? 'Desmarcar feita' : 'Marcar como feita'} icon={CheckCircleIcon} variant="secondary" onPress={() => { alternarFeito(v.linha, v.item, uid, par); onClose(); }} />
          <Button title="Tirar da agenda" icon={XIcon} variant="danger" onPress={() => escolher(null)} />
        </View>
      ) : undefined}>
      <Meta itens={[
        { label: 'Camada', valor: v.camada, cor: COR_CAMADA[v.camada] },
        { label: 'Duração', valor: `${n1(v.dias)} dia${v.dias === 1 ? '' : 's'}` },
        { label: 'Marcada', valor: v.item.data ? diaCurto(v.item.data) : 'Ainda não' },
        ...(v.item.por_nome ? [{ label: 'Por', valor: v.item.por_nome }] : []),
      ]} />
      <Text style={t.body}>{descricaoItem(v.item.tipo, v.linha)}</Text>
      {v.dias > 1 ? <Text style={t.caption}>Ocupa {Math.ceil(v.dias)} dias seguidos na mesma semana: só dá para começar na segunda ou na terça.</Text> : null}
      {semanas.map(sem => {
        const dias = sem.dias.filter(d => d.dentro && d.dow <= 4);
        if (!dias.some(d => d.campo)) return null;
        return (
          <View key={sem.n} style={{ gap: 6 }}>
            <Text style={t.label}>Semana {sem.n}</Text>
            <View style={s.wrap}>
              {dias.map(d => {
                const ok = inicioValido(d.iso, v.dias, campo);
                const sel = v.item.data === d.iso;
                const c = carga.get(d.iso);
                return (
                  <Pressable key={d.iso} disabled={!ok} accessibilityRole="button" accessibilityState={{ disabled: !ok, selected: sel }} onPress={() => escolher(d.iso)}
                    style={({ pressed }) => [{ minWidth: 92, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 8, borderWidth: 1.5, borderColor: sel ? colors.accent : colors.border, backgroundColor: sel ? colors.accent + '22' : colors.surface, opacity: ok ? 1 : 0.4 }, pressed && { opacity: 0.7 }]}>
                    <Text style={[t.body, { fontWeight: '700', fontSize: 13 }]}>{diaCurto(d.iso)}</Text>
                    <Text style={[t.caption, (c?.carga ?? 0) >= par.auditores && { color: '#d99a0b' }]} numberOfLines={1}>
                      {d.feriado ? d.feriado : d.bloqueio ? d.bloqueio : c ? `${c.lista.length} visita${c.lista.length === 1 ? '' : 's'}` : 'Livre'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        );
      })}
    </Sheet>
  );
}

/* ---------- Balanço (semana 13) ---------- */
function Balanco({ linhas, tri, par, fontes, uid, cabecalho }: { linhas: LinhaTela[]; tri: Tri; par: Parametros; fontes: Fontes | null; uid: string | null; cabecalho: ReactElement }) {
  const { s, t } = useEstilos();
  const [ordem, setOrdem] = useState('Menos cobertas primeiro');
  const dados = useMemo(() => linhas.map(l => ({ ...l, b: balancoFilial(l.linha, tri, fontes) })), [linhas, tri, fontes]);
  const lista = [...dados].sort((a, b) => ordem === 'Menos cobertas primeiro'
    ? a.b.cob - b.b.cob || Number(a.b.invFeito) - Number(b.b.invFeito) || ORDEM[a.b.camada] - ORDEM[b.b.camada]
    : b.b.cob - a.b.cob || b.b.realizadas - a.b.realizadas);
  const P = dados.reduce((n, x) => n + x.b.planejadas, 0), D = dados.reduce((n, x) => n + x.b.realizadas, 0);
  return (
    <FlatList
      data={lista}
      keyExtractor={x => x.filial.id}
      contentContainerStyle={s.content}
      ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
      ListHeaderComponent={<>
        {cabecalho}
        <View style={[s.stack, { marginBottom: space.md }]}>
          <Kpis itens={[
            { label: `Visitas feitas de ${P}`, valor: D, destaque: true },
            { label: 'Sem inventário', valor: dados.filter(x => !x.b.invFeito).length, cor: '#d93a3a' },
            { label: 'Sem SGI', valor: dados.filter(x => !x.b.sgiFeito).length, cor: '#d93a3a' },
            { label: 'Em atenção', valor: dados.filter(x => x.b.atencao.length).length, cor: '#d99a0b' },
          ]} />
          <Text style={t.captionBg}>Inventário e SGI contam sozinhos quando a filial tem contagem encerrada ou auditoria concluída no trimestre. As outras visitas: marque aqui ou como concluídas na Agenda.</Text>
          <ChoiceChips value={ordem} options={['Menos cobertas primeiro', 'Mais visitadas primeiro']} onChange={setOrdem} />
        </View>
      </>}
      renderItem={({ item: { filial, linha, b } }) => (
        <Card style={{ borderLeftWidth: 4, borderLeftColor: b.status.cor }}>
          <View style={s.row}>
            <Text style={[t.bodyStrong, s.flex]} numberOfLines={1}>{rotuloFilial(filial)}</Text>
            <Etiqueta texto={`Camada ${b.camada}`} cor={COR_CAMADA[b.camada]} />
            <Etiqueta texto={b.status.texto} cor={b.status.cor} />
          </View>
          <Meta itens={[
            { label: 'Planejadas', valor: String(b.planejadas) },
            { label: 'Realizadas', valor: String(b.realizadas) },
            { label: 'Cobertura', valor: `${Math.round(b.cob * 100)}%` },
            { label: 'Inventário', valor: b.invFeito ? (b.invAuto ? 'Feito (Contagens)' : 'Feito') : 'Em falta', cor: b.invFeito ? '#16a36a' : '#d93a3a' },
            { label: 'SGI', valor: b.sgiFeito ? (b.sgiAuto ? 'Feito (Auditoria)' : 'Feito') : 'Em falta', cor: b.sgiFeito ? '#16a36a' : '#d93a3a' },
          ]} />
          <Barra pct={b.cob * 100} cor={b.status.cor} />
          {linha.visitas.map(it => {
            const auto = !it.feito_em && b.feito(it);
            return auto
              ? <Text key={it.id} style={t.caption}>✓ {tituloItem(it.tipo, linha)}{it.data ? ` · ${diaCurto(it.data)}` : ''} (registro do módulo)</Text>
              : <Marcar key={it.id} valor={!!it.feito_em} onChange={() => alternarFeito(linha, it, uid, par)} texto={`${tituloItem(it.tipo, linha)}${it.data ? ` · ${diaCurto(it.data)}` : ' · sem data'}`} />;
          })}
          <Text style={t.caption}><Text style={{ fontWeight: '800' }}>Atenção:</Text> {b.atencao.length ? b.atencao.join('; ') : 'sem alerta'}</Text>
        </Card>
      )}
    />
  );
}

/* ---------- Parâmetros do trimestre ---------- */
function ParametrosSheet({ tri, par, onClose }: { tri: Tri; par: Parametros; onClose: () => void }) {
  const { s, t } = useEstilos();
  const [v, setV] = useState(() => ({
    auditores: String(par.auditores), A: String(par.extras.A), B: String(par.extras.B), C: String(par.extras.C),
    grande: String(par.dias.grande).replace('.', ','), pequena: String(par.dias.pequena).replace('.', ','), sgi: String(par.dias.sgi).replace('.', ','),
  }));
  const [bloq, setBloq] = useState(par.bloqueados);
  const [novaData, setNovaData] = useState('');
  const [novoMotivo, setNovoMotivo] = useState('');
  const num = (x: string, min: number) => { const n = Number(x.replace(',', '.')); return Number.isFinite(n) && n >= min ? n : null; };
  const salvar = () => {
    const auditores = num(v.auditores, 1), A = num(v.A, 0), B = num(v.B, 0), C = num(v.C, 0), grande = num(v.grande, 0.5), pequena = num(v.pequena, 0.5), sgi = num(v.sgi, 0.5);
    if ([auditores, A, B, C, grande, pequena, sgi].some(x => x === null)) { notify('Confira os números', 'Auditores a partir de 1, visitas extras a partir de 0 e dias a partir de 0,5.'); return; }
    salvarParametros(tri, { auditores: Math.round(auditores!), extras: { A: Math.round(A!), B: Math.round(B!), C: Math.round(C!) }, dias: { grande: grande!, pequena: pequena!, sgi: sgi! }, bloqueados: bloq });
    onClose();
  };
  const campo = (rotulo: string, k: keyof typeof v) => <Field style={s.flex} label={rotulo} value={v[k]} keyboardType="decimal-pad" onChangeText={x => setV(o => ({ ...o, [k]: x }))} />;
  return (
    <Sheet title={`Parâmetros · ${rotuloTri(tri)}`} onClose={onClose} footer={<Button title="Salvar" icon={FloppyDiskIcon} onPress={salvar} />}>
      <Text style={t.caption}>Valem só para este trimestre. Ficam como proposta da apresentação até você ajustar.</Text>
      <View style={s.twoCol}>{campo('Auditores', 'auditores')}</View>
      <Text style={t.label}>Visitas extras por camada, no trimestre</Text>
      <View style={s.twoCol}>{campo('Camada A', 'A')}{campo('Camada B', 'B')}{campo('Camada C', 'C')}</View>
      <Text style={t.label}>Dias de campo</Text>
      <View style={s.twoCol}>{campo('Inventário grande', 'grande')}{campo('Inventário pequena', 'pequena')}{campo('SGI sozinho', 'sgi')}</View>
      <Text style={t.label}>Dias bloqueados (feriado municipal, férias, treinamento)</Text>
      <Text style={t.caption}>Os feriados nacionais, o Carnaval e o Corpus Christi já saem dos dias de campo.</Text>
      {bloq.map(b => (
        <View key={b.data} style={s.row}>
          <Text style={[t.body, s.flex]}>{diaCurto(b.data)} · {b.motivo || 'Dia bloqueado'}</Text>
          <IconButton icon={TrashIcon} tone="danger" label="Tirar" onPress={() => setBloq(l => l.filter(x => x.data !== b.data))} />
        </View>
      ))}
      <View style={s.twoCol}>
        <Field style={s.flex} icon={CalendarBlankIcon} value={novaData} onChangeText={setNovaData} placeholder="AAAA-MM-DD" />
        <Field style={s.flex} value={novoMotivo} onChangeText={setNovoMotivo} placeholder="Motivo" />
      </View>
      <Button title="Bloquear dia" icon={PlusIcon} variant="secondary" size="sm" style={s.alignStart} onPress={() => {
        if (!isoValida(novaData)) { notify('Data inválida', 'Use o formato AAAA-MM-DD.'); return; }
        setBloq(l => [...l.filter(x => x.data !== novaData), { data: novaData, motivo: novoMotivo.trim() }].sort((a, b) => a.data.localeCompare(b.data)));
        setNovaData(''); setNovoMotivo('');
      }} />
    </Sheet>
  );
}
