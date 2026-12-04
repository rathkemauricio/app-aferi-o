// Tudo o que a maquete 3D da web (Maquete3D.web.tsx) carrega sob demanda, num pedaço só: o motor (three.js e a cena),
// a maquete desenhada (Croqui3D, quando o navegador não tem WebGL) e as ligações tanque → bico.
// Num pedaço só, os auxiliares que eles dividem (iso, movimento, subsolo, uniformes) ficam fora do código inicial da
// web: em dois pedaços (como era, Croqui3D direto na tela e o motor sob demanda), o Expo os punha no pacote comum,
// baixado por todo mundo ao abrir o site ou o painel.
export { criarMotor } from './motor';
export { Croqui3D } from '../Croqui3D';
export { ligacoesDosBicos } from '../subsolo';
