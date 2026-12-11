import { useId, useState } from 'react';
import { type LayoutChangeEvent, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, G, Image as SvgImage, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { ehEscura, useAparencia, useImagem } from '../lib/aparencia';
import type { AppModule } from '../modules/registry';

/*
 * Card de módulo da tela inicial no estilo pedido pelo usuário (dez/2026, a partir de um print de referência):
 * cartão escuro com um desenho discreto do assunto do módulo à direita (mapa, planta, rastros de movimento, bomba…),
 * aba colorida no canto de cima à direita com ícone e sigla, ícone colorido ao lado do nome, descrição em cinza e,
 * embaixo, informações e o botão "Abrir módulo". O fundo pode ser trocado por cor ou imagem (Configurações → Fundos).
 */

/** Cor e sigla de cada módulo (aba e quadrado do ícone). */
const ESTILO: Record<string, { cor: string; sigla: string; desenho: Desenho }> = {
  riscos: { cor: '#c0392b', sigla: 'RISCO', desenho: 'mapa' },
  croqui: { cor: '#2f6b5f', sigla: 'CROQUI', desenho: 'planta' },
  tempos: { cor: '#3b4a8f', sigla: 'TM', desenho: 'rastros' },
  afericoes: { cor: '#6b3fa0', sigla: 'AF', desenho: 'bomba' },
  auditoria: { cor: '#b5651d', sigla: 'AUDITORIA', desenho: 'lista' },
  inventarios: { cor: '#7a5a2f', sigla: 'INV', desenho: 'prateleira' },
  agenda: { cor: '#2b6cb0', sigla: 'AGENDA', desenho: 'calendario' },
  coleta: { cor: '#1f7a8c', sigla: 'CONT', desenho: 'barras' },
  tanques: { cor: '#2c5f8a', sigla: 'TQ', desenho: 'tanque' },
  organograma: { cor: '#5b4bb7', sigla: 'ORG', desenho: 'arvore' },
};
type Desenho = 'mapa' | 'planta' | 'rastros' | 'bomba' | 'lista' | 'prateleira' | 'calendario' | 'barras' | 'tanque' | 'arvore';
export const estiloDoModulo = (id: string) => ESTILO[id] ?? { cor: '#3b4a5f', sigla: 'MÓDULO', desenho: 'mapa' as Desenho };

const RAIO = 22;

/** Desenho de traço fino, à direita do card (coordenadas num quadro de 200 × 160). */
function Traco({ tipo, tinta }: { tipo: Desenho; tinta: string }) {
  // Tinta: branco que vai aparecendo da esquerda para a direita (o desenho some suavemente perto do texto).
  const p = { stroke: tinta, strokeOpacity: 0.11, strokeWidth: 1, fill: 'none' } as const;
  switch (tipo) {
    case 'mapa': return <G {...p}>
      <Path d="M0 40 L60 30 L120 55 L200 35" /><Path d="M10 100 L80 90 L140 120 L200 95" /><Path d="M40 0 L55 60 L45 160" />
      <Path d="M120 0 L110 70 L130 160" /><Path d="M170 0 L160 80 L185 160" /><Path d="M0 140 L90 130 L200 150" />
      <Circle cx="110" cy="70" r="14" /><Circle cx="110" cy="70" r="4" />
    </G>;
    case 'planta': return <G {...p}>
      <Rect x="20" y="20" width="160" height="120" /><Line x1="20" y1="70" x2="110" y2="70" /><Line x1="110" y1="20" x2="110" y2="140" />
      <Line x1="110" y1="95" x2="180" y2="95" /><Rect x="35" y="85" width="50" height="40" /><Rect x="125" y="35" width="40" height="45" />
      <Path d="M60 70 A16 16 0 0 1 76 54" /><Path d="M110 120 A14 14 0 0 1 124 106" />
    </G>;
    case 'rastros': return <G {...p} strokeOpacity={0.14}>
      <Line x1="0" y1="120" x2="200" y2="20" /><Line x1="20" y1="140" x2="200" y2="50" /><Line x1="60" y1="150" x2="200" y2="80" />
      <Line x1="0" y1="90" x2="160" y2="10" /><Line x1="100" y1="160" x2="200" y2="110" />
    </G>;
    case 'bomba': return <G {...p}>
      <Rect x="70" y="20" width="60" height="130" rx="6" /><Rect x="80" y="35" width="40" height="28" rx="3" />
      <Path d="M130 60 L150 60 L150 120 L162 120" /><Path d="M162 112 L172 120 L162 128" /><Line x1="70" y1="150" x2="130" y2="150" />
    </G>;
    case 'lista': return <G {...p}>
      <Rect x="50" y="15" width="100" height="130" rx="6" />{[45, 70, 95, 120].map(y => <G key={y}><Rect x="62" y={y - 6} width="12" height="12" /><Line x1="82" y1={y} x2="138" y2={y} /></G>)}
    </G>;
    case 'prateleira': return <G {...p}>
      {[40, 80, 120].map(y => <Line key={y} x1="20" y1={y} x2="190" y2={y} />)}
      {[30, 60, 100, 140, 160].map((x, i) => <Rect key={x} x={x} y={(i % 3) * 40 + 15} width="22" height="25" />)}
    </G>;
    case 'calendario': return <G {...p}>
      <Rect x="40" y="25" width="120" height="110" rx="6" /><Line x1="40" y1="50" x2="160" y2="50" />
      {[70, 100, 130].map(x => <Line key={x} x1={x} y1="50" x2={x} y2="135" />)}{[75, 105].map(y => <Line key={y} x1="40" y1={y} x2="160" y2={y} />)}
    </G>;
    case 'barras': return <G {...p}>
      {[30, 38, 44, 56, 62, 74, 80, 92, 100, 112, 118, 130, 142, 150, 158, 170].map((x, i) => <Line key={x} x1={x} y1="40" x2={x} y2="120" strokeWidth={i % 3 === 0 ? 3 : 1} />)}
    </G>;
    case 'tanque': return <G {...p}>
      <Rect x="25" y="55" width="150" height="70" rx="35" /><Line x1="100" y1="55" x2="100" y2="25" /><Line x1="85" y1="25" x2="115" y2="25" />
      <Line x1="45" y1="100" x2="155" y2="100" strokeDasharray="4 4" />
    </G>;
    case 'arvore': return <G {...p}>
      <Rect x="80" y="14" width="40" height="22" rx="5" /><Line x1="100" y1="36" x2="100" y2="58" /><Line x1="40" y1="58" x2="160" y2="58" />
      <Line x1="40" y1="58" x2="40" y2="76" /><Line x1="100" y1="58" x2="100" y2="76" /><Line x1="160" y1="58" x2="160" y2="76" />
      <Rect x="22" y="76" width="36" height="20" rx="5" /><Rect x="82" y="76" width="36" height="20" rx="5" /><Rect x="142" y="76" width="36" height="20" rx="5" />
      <Line x1="40" y1="96" x2="40" y2="118" /><Line x1="160" y1="96" x2="160" y2="118" /><Circle cx="40" cy="128" r="10" /><Circle cx="160" cy="128" r="10" />
    </G>;
  }
}

export function CardModulo({ modulo: m, filiais, onOpen }: { modulo: AppModule; filiais: number; onOpen: () => void }) {
  const Icone = m.icon;
  const estilo = estiloDoModulo(m.id);
  const aviso = m.useAviso?.() ?? null;
  const fundo = useAparencia().cards[m.id];
  const imagem = useImagem(fundo?.tipo === 'imagem' ? fundo.imagem : null);
  const [tam, setTam] = useState({ w: 0, h: 0 });
  const id = `card${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const claro = fundo?.tipo === 'cor' && !ehEscura(fundo.cor);
  const texto = claro ? '#0f1f3d' : '#ffffff';
  const suave = claro ? '#4a5874' : '#a3aab0';
  const medir = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (Math.round(width) !== tam.w || Math.round(height) !== tam.h) setTam({ w: Math.round(width), h: Math.round(height) });
  };
  // Desenho à direita, ocupando ~55% da largura.
  const dw = tam.w * 0.55, escala = tam.h / 160;

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Abrir módulo ${m.name}`} onPress={onOpen} onLayout={medir}
      style={({ pressed }) => [s.card, fundo?.tipo === 'cor' && { backgroundColor: fundo.cor }, pressed && s.pressionado]}>
      {tam.w ? (
        <Svg style={StyleSheet.absoluteFill} width={tam.w} height={tam.h} pointerEvents="none">
          <Defs>
            <LinearGradient id={`${id}f`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#2b3431" /><Stop offset="1" stopColor="#151918" />
            </LinearGradient>
            <LinearGradient id={`${id}d`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="90" y2="0">
              <Stop offset="0" stopColor="#ffffff" stopOpacity="0" /><Stop offset="1" stopColor="#ffffff" stopOpacity="1" />
            </LinearGradient>
            <LinearGradient id={`${id}v`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#05070b" stopOpacity="0.45" /><Stop offset="1" stopColor="#05070b" stopOpacity="0.85" />
            </LinearGradient>
          </Defs>
          {fundo?.tipo === 'imagem' ? <>
            {imagem ? <SvgImage href={imagem} x="0" y="0" width={tam.w} height={tam.h} preserveAspectRatio="xMidYMid slice" /> : null}
            <Rect x="0" y="0" width={tam.w} height={tam.h} fill={`url(#${id}v)`} />
          </> : fundo?.tipo === 'cor' ? null : <>
            <Rect x="0" y="0" width={tam.w} height={tam.h} fill={`url(#${id}f)`} />
            <G transform={`translate(${tam.w - dw}, 0) scale(${dw / 200}, ${escala})`}><Traco tipo={estilo.desenho} tinta={`url(#${id}d)`} /></G>
          </>}
        </Svg>
      ) : null}

      {/* Aba colorida no canto. */}
      <View style={[s.aba, { backgroundColor: estilo.cor }]}>
        <Icone size={18} color="#ffffff" weight="fill" />
        <Text style={s.abaTxt} numberOfLines={1}>{estilo.sigla}</Text>
      </View>

      <View style={s.topo}>
        <View style={[s.icone, { backgroundColor: estilo.cor }]}><Icone size={30} color="#ffffff" /></View>
        <Text style={[s.nome, { color: texto }]} numberOfLines={2}>{m.name}</Text>
      </View>
      <Text style={[s.desc, { color: suave }]} numberOfLines={3}>{m.description}</Text>

      <View style={s.rodape}>
        <View style={s.infos}>
          <Text style={[s.info, { color: texto }]} numberOfLines={1}>Filiais: {filiais}</Text>
          <Text style={[s.info, { color: texto }]} numberOfLines={1}>{aviso ?? 'Em dia'}</Text>
        </View>
        <View style={s.botao}>
          <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
            <Defs>
              <LinearGradient id={`${id}b`} x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor="#8ef0b8" /><Stop offset="1" stopColor="#4fd08a" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" rx="22" ry="22" fill={`url(#${id}b)`} />
          </Svg>
          <Text style={s.botaoTxt}>Abrir módulo</Text>
        </View>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: { flexGrow: 1, flexBasis: 320, minWidth: 260, borderRadius: RAIO, overflow: 'hidden', backgroundColor: '#1b201f', padding: 22, gap: 12 },
  pressionado: { transform: [{ scale: 0.985 }], opacity: 0.94 },
  aba: { position: 'absolute', top: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18, paddingVertical: 11, borderBottomLeftRadius: 18 },
  abaTxt: { color: '#ffffff', fontSize: 15, fontWeight: '700', letterSpacing: 0.6 },
  topo: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingRight: 110 },
  icone: { width: 58, height: 58, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  nome: { fontSize: 23, fontWeight: '700', flexShrink: 1 },
  desc: { fontSize: 14, lineHeight: 20 },
  rodape: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 4 },
  infos: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 22, rowGap: 4, flexShrink: 1 },
  info: { fontSize: 14.5, fontWeight: '600' },
  botao: {
    height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, overflow: 'hidden',
    ...(Platform.OS === 'web' ? { boxShadow: '0 0 18px rgba(95,211,154,0.55)' } : { shadowColor: '#5fd39a', shadowOpacity: 0.5, shadowRadius: 12, shadowOffset: { width: 0, height: 0 } }),
  } as object,
  botaoTxt: { color: '#0b2a1c', fontSize: 15.5, fontWeight: '700' },
});
