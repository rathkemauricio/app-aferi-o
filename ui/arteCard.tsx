import { memo, useId, useMemo, useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

/*
 * Arte padrão dos cards de módulo (pedido do usuário em dez/2026, a partir de uma imagem de referência): fundo quase
 * preto, blocos "pixelados" que se apagam em degradê, rastros de luz que terminam num quadradinho brilhante, cruzinhas
 * de estrela, linhas-guia finas e um arco. No lugar do verde da referência, tons de azul; âmbar e vermelho como acento.
 * Cada módulo tem a sua composição, sempre a mesma (sorteio com semente no id do módulo). Embaixo, um degradê escuro
 * deixa o nome e a descrição legíveis.
 */

export const FUNDO_ARTE = '#0a0e15';
/** Azul de destaque dos cards (seta e avisos): no lugar do verde-menta. */
export const AZUL_CARD = '#3d7fe0';

const BLOCOS = ['#1f3a5c', '#28507d', '#3a6ea5', '#4f7fa8', '#5b7a99', '#22406a'];
const ACENTOS = ['#b8742e', '#7d2f24', '#c98a3c'];
const RASTROS = [
  { cor: '#8fbcf5', cabeca: '#eaf4ff' }, // azul-claro
  { cor: '#eea24a', cabeca: '#ffe3bd' }, // âmbar
  { cor: '#d9553f', cabeca: '#ffc0b3' }, // vermelho
];
/** Altura do desenho em unidades; a largura acompanha a proporção do card (card largo ganha mais elementos, não zoom). */
const H = 200;

function semente(texto: string) {
  let h = 2166136261;
  for (let i = 0; i < texto.length; i++) { h ^= texto.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/** Sorteio repetível (mulberry32). */
function sorteador(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Bloco = { x: number; y: number; w: number; h: number; cor: string; op: number; desce: boolean };
type Rastro = { x0: number; y0: number; cx: number; cy: number; x: number; y: number; cor: string; cabeca: string; lado: number; largura: number };
type Composicao = { blocos: Bloco[]; rastros: Rastro[]; estrelas: [number, number][]; pontos: [number, number, string][]; linhas: number[]; guia: number; arco: { cx: number; cy: number; r: number } | null };

function compor(chave: string, W: number): Composicao {
  const r = sorteador(semente(chave));
  /** Quantos "cards normais" cabem na largura (multiplica a quantidade de elementos). */
  const k = Math.min(3, Math.max(1, W / 320));
  const entre = (a: number, b: number) => a + r() * (b - a);
  const um = <T,>(l: T[]) => l[Math.floor(r() * l.length)];

  // Aglomerados de blocos, à direita e no alto (o nome e a descrição do card ficam embaixo, à esquerda).
  const blocos: Bloco[] = [];
  const nGrupos = Math.round((4 + Math.floor(r() * 3)) * k);
  for (let g = 0; g < nGrupos; g++) {
    const noAlto = r() < 0.3;
    const x = noAlto ? entre(-8, W * 0.4) : entre(W * 0.47, W * 0.95);
    const y = noAlto ? entre(-14, 40) : entre(-12, 170);
    const lado = entre(16, 40);
    const cor = r() < 0.7 ? um(BLOCOS) : um(ACENTOS);
    const partes = 1 + Math.floor(r() * 3);
    const coluna = r() < 0.35; // coluna alta, como na referência
    for (let p = 0; p < partes; p++) {
      const w = lado * entre(0.6, 1.25), h = lado * (coluna ? entre(1.4, 2.3) : entre(0.6, 1.5));
      blocos.push({ x: x + (p % 2) * lado * 0.92, y: y + Math.floor(p / 2) * lado * 0.95 + (p % 2) * entre(-6, 10), w, h, cor, op: entre(0.55, 0.92), desce: r() < 0.6 });
    }
  }

  // Rastros de luz: um ou dois, com a cabeça no lado direito.
  const rastros: Rastro[] = [];
  const nRastros = Math.min(3, (r() < 0.55 ? 2 : 1) + (k >= 2 ? 1 : 0));
  const usados = new Set<number>();
  for (let i = 0; i < nRastros; i++) {
    let k = Math.floor(r() * RASTROS.length);
    if (usados.has(k)) k = (k + 1) % RASTROS.length;
    usados.add(k);
    // Na metade de cima (não passa por cima do nome e da descrição) e longe do canto da seta (alto, à direita).
    const x = entre(W * 0.55, W * 0.8), y = entre(22, 78);
    const comp = Math.min(x - 10, entre(W * 0.35, W * 0.7));
    const x0 = x - comp, y0 = Math.max(8, y + entre(-24, 20));
    rastros.push({ x0, y0, cx: (x0 + x) / 2, cy: Math.max(6, (y0 + y) / 2 + entre(-18, 18)), x, y, ...RASTROS[k], lado: entre(6, 8.5), largura: entre(2.2, 3.4) });
  }

  const estrelas = Array.from({ length: Math.round((3 + Math.floor(r() * 4)) * k) }, (): [number, number] => [entre(10, W - 10), entre(8, 192)]);
  const pontos = Array.from({ length: Math.round((2 + Math.floor(r() * 3)) * k) }, (): [number, number, string] => [entre(20, W - 20), entre(10, 190), r() < 0.5 ? '#c98a3c' : '#8fbcf5']);
  const linhas = Array.from({ length: 1 + Math.floor(r() * 2) }, () => entre(40, 170));
  const guia = r() < 0.5 ? entre(6, 16) : entre(W - 16, W - 6);
  const arco = r() < 0.5 ? { cx: entre(-60, 20), cy: entre(-70, -10), r: entre(90, 150) } : null;
  return { blocos, rastros, estrelas, pontos, linhas, guia, arco };
}

/** Arte padrão do card do módulo `chave`, ocupando o card inteiro (fica atrás do conteúdo). */
export const ArteCard = memo(function ArteCard({ chave }: { chave: string }) {
  // Largura do desenho pela proporção do card medido (antes de medir, a de um card comum).
  const [W, setW] = useState(320);
  const medir = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) { const w = Math.round(Math.min(1000, Math.max(200, (H * width) / height)) / 10) * 10; if (w !== W) setW(w); }
  };
  const c = useMemo(() => compor(chave, W), [chave, W]);
  // Ids dos degradês únicos na página (na web eles são globais no documento).
  const base = `arte${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const id = (s: string) => `${base}-${s}`;
  return (
    <View style={StyleSheet.absoluteFill} onLayout={medir} pointerEvents="none">
    <Svg style={StyleSheet.absoluteFill} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" pointerEvents="none">
      <Defs>
        <RadialGradient id={id('luz')} cx="18%" cy="8%" r="75%">
          <Stop offset="0" stopColor="#17263d" stopOpacity="0.95" />
          <Stop offset="1" stopColor={FUNDO_ARTE} stopOpacity="0" />
        </RadialGradient>
        <LinearGradient id={id('base')} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0.38" stopColor="#05070b" stopOpacity="0" />
          <Stop offset="1" stopColor="#05070b" stopOpacity="0.78" />
        </LinearGradient>
        {c.blocos.map((b, i) => (
          <LinearGradient key={i} id={id(`b${i}`)} x1="0" y1={b.desce ? '0' : '1'} x2="0" y2={b.desce ? '1' : '0'}>
            <Stop offset="0" stopColor={b.cor} stopOpacity={b.op} />
            <Stop offset="1" stopColor={b.cor} stopOpacity="0.04" />
          </LinearGradient>
        ))}
        {c.rastros.map((t, i) => (
          <LinearGradient key={`r${i}`} id={id(`r${i}`)} gradientUnits="userSpaceOnUse" x1={t.x0} y1={t.y0} x2={t.x} y2={t.y}>
            <Stop offset="0" stopColor={t.cor} stopOpacity="0" />
            <Stop offset="0.7" stopColor={t.cor} stopOpacity="0.45" />
            <Stop offset="1" stopColor={t.cor} stopOpacity="0.95" />
          </LinearGradient>
        ))}
        {c.rastros.map((t, i) => (
          <RadialGradient key={`h${i}`} id={id(`h${i}`)} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={t.cor} stopOpacity="0.6" />
            <Stop offset="1" stopColor={t.cor} stopOpacity="0" />
          </RadialGradient>
        ))}
      </Defs>

      <Rect x="0" y="0" width={W} height={H} fill={FUNDO_ARTE} />
      <Rect x="0" y="0" width={W} height={H} fill={`url(#${id('luz')})`} />

      {/* Linhas-guia finas, com marcas na borda. */}
      {c.linhas.map((y, i) => <Line key={`l${i}`} x1="0" y1={y} x2={W} y2={y} stroke="#ffffff" strokeOpacity="0.06" strokeWidth="0.6" />)}
      <Line x1={c.guia} y1="0" x2={c.guia} y2={H} stroke="#ffffff" strokeOpacity="0.05" strokeWidth="0.6" />
      {c.linhas.map((y, i) => <Circle key={`m${i}`} cx={c.guia} cy={y} r="2" fill="none" stroke="#ffffff" strokeOpacity="0.18" strokeWidth="0.6" />)}
      {c.arco ? <Circle cx={c.arco.cx} cy={c.arco.cy} r={c.arco.r} fill="none" stroke="#dfe7f5" strokeOpacity="0.16" strokeWidth="0.8" /> : null}

      {/* Blocos pixelados. */}
      {c.blocos.map((b, i) => <Rect key={`b${i}`} x={b.x} y={b.y} width={b.w} height={b.h} fill={`url(#${id(`b${i}`)})`} />)}

      {/* Estrelas e pontos. */}
      {c.estrelas.map(([x, y], i) => (
        <G key={`e${i}`} stroke="#ffffff" strokeOpacity="0.3" strokeWidth="0.7">
          <Line x1={x - 2.4} y1={y} x2={x + 2.4} y2={y} />
          <Line x1={x} y1={y - 2.4} x2={x} y2={y + 2.4} />
        </G>
      ))}
      {c.pontos.map(([x, y, cor], i) => <Rect key={`p${i}`} x={x} y={y} width="1.8" height="1.8" fill={cor} fillOpacity="0.75" />)}

      {/* Rastros de luz com o quadradinho brilhante na ponta. */}
      {c.rastros.map((t, i) => (
        <G key={`t${i}`}>
          {/* Brilho largo por baixo e o feixe por cima. */}
          <Path d={`M ${t.x0} ${t.y0} Q ${t.cx} ${t.cy} ${t.x} ${t.y}`} stroke={`url(#${id(`r${i}`)})`} strokeOpacity="0.22" strokeWidth={t.largura * 3.6} strokeLinecap="round" fill="none" />
          <Path d={`M ${t.x0} ${t.y0} Q ${t.cx} ${t.cy} ${t.x} ${t.y}`} stroke={`url(#${id(`r${i}`)})`} strokeWidth={t.largura} strokeLinecap="round" fill="none" />
          <Circle cx={t.x} cy={t.y} r={t.lado * 3.2} fill={`url(#${id(`h${i}`)})`} />
          <Rect x={t.x - t.lado / 2} y={t.y - t.lado / 2} width={t.lado} height={t.lado} fill={t.cor} stroke={t.cabeca} strokeWidth="1" />
          <Rect x={t.x - 1.3} y={t.y - 1.3} width="2.6" height="2.6" fill={t.cabeca} />
        </G>
      ))}

      <Rect x="0" y="0" width={W} height={H} fill={`url(#${id('base')})`} />
    </Svg>
    </View>
  );
});
