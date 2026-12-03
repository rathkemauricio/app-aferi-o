// Propriedades do build Android (android/gradle.properties) que deixam o app menor e o armazenamento local maior.
// Ficam num plugin para `npx expo prebuild` manter os valores (o build-apk não roda prebuild, então o
// android/gradle.properties também tem os mesmos valores direto).
//
// - reactNativeArchitectures: só celulares ARM. x86/x86_64 são de emuladores e quase dobravam o APK (186 MB, dos
//   quais 93 MB eram dessas duas). Também filtra as bibliotecas prontas (ndk.abiFilters pelo plugin do React Native).
// - expo.useLegacyPackaging: bibliotecas nativas comprimidas dentro do APK (arquivo bem menor para baixar; o Android
//   extrai na instalação, então ocupa um pouco mais depois de instalado).
// - expo.gif.enabled / expo.webp.enabled: suporte extra do Fresco a GIF e WebP no <Image>. O app não mostra GIF/WebP
//   (fotos e logotipos são convertidos para JPEG/PNG antes); o Android já lê WebP estático sozinho.
// - AsyncStorage_db_size_in_MB: o banco local do AsyncStorage tinha teto de 6 MB NO TOTAL (cache das coleções,
//   produtos das contagens e leituras); passando disso, as gravações falhavam sem aviso. É só um teto.
const { withGradleProperties } = require('@expo/config-plugins');

const PROPRIEDADES = {
  reactNativeArchitectures: 'armeabi-v7a,arm64-v8a',
  'expo.useLegacyPackaging': 'true',
  'expo.gif.enabled': 'false',
  'expo.webp.enabled': 'false',
  AsyncStorage_db_size_in_MB: '200',
};

module.exports = function withPropriedadesAndroid(config) {
  return withGradleProperties(config, c => {
    c.modResults = c.modResults.filter(i => !(i.type === 'property' && i.key in PROPRIEDADES));
    for (const [key, value] of Object.entries(PROPRIEDADES)) c.modResults.push({ type: 'property', key, value });
    return c;
  });
};
