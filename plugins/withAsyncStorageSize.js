// Banco local do AsyncStorage no Android: o padrão da biblioteca é 6 MB NO TOTAL (cache de todas as coleções, produtos
// das contagens e leituras). Passando disso, as gravações falham sem aviso e o que foi feito sem internet deixa de
// ficar no aparelho. Sobe o limite (é só um teto: o espaço é usado conforme a necessidade).
// Fica num plugin para `npx expo prebuild` manter a configuração no android/gradle.properties.
const { withGradleProperties } = require('@expo/config-plugins');

const CHAVE = 'AsyncStorage_db_size_in_MB';
const VALOR = '200';

module.exports = function withAsyncStorageSize(config) {
  return withGradleProperties(config, c => {
    c.modResults = c.modResults.filter(i => !(i.type === 'property' && i.key === CHAVE));
    c.modResults.push({ type: 'property', key: CHAVE, value: VALOR });
    return c;
  });
};
