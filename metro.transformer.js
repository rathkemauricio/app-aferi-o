// Transformador do Metro: o mesmo do Expo, mais um corte nos ícones Phosphor.
//
// Cada arquivo de ícone (phosphor-react-native/src/defs/*.tsx) traz o desenho em 6 pesos. O app usa regular, bold,
// fill e duotone; light e thin nunca aparecem e pesavam ~1/3 dos ~360 KB de ícones no código da web (e também no
// pacote do celular). Aqui esses dois pesos saem do código antes de compilar.
// Atenção: um ícone com weight="light" ou weight="thin" ficaria vazio. Para usar um desses pesos, tirar do PESOS_FORA.
const upstream = require('@expo/metro-config/babel-transformer');

const ICONES = /phosphor-react-native[\\/]src[\\/]defs[\\/]/;
// Formato fixo dos arquivos gerados pelo Phosphor (conferido nos 1512 arquivos da versão instalada).
const PESOS_FORA = /\n  \[\n    '(light|thin)',\n    <>\n[\s\S]*?\n    <\/>,\n  \],/g;
const VERSAO_DO_CORTE = 'phosphor-sem-light-thin-v1';

module.exports = {
  ...upstream,
  transform(args) {
    if (ICONES.test(args.filename)) return upstream.transform({ ...args, src: args.src.replace(PESOS_FORA, '') });
    return upstream.transform(args);
  },
  getCacheKey(...a) {
    return `${upstream.getCacheKey ? upstream.getCacheKey(...a) : ''}:${VERSAO_DO_CORTE}`;
  },
};
