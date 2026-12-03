// Configuração do Metro: a padrão do Expo, com o transformador que tira dos ícones os pesos não usados
// (metro.transformer.js).
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.transformer.babelTransformerPath = require.resolve('./metro.transformer.js');

module.exports = config;
