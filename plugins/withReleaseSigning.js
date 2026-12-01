// Assina o APK de release com a chave própria do EasyAudit (não com a chave de debug, que é pública).
// A chave e as senhas ficam FORA do repositório, em ~/.gradle/gradle.properties:
//   EASYAUDIT_RELEASE_STORE_FILE, EASYAUDIT_RELEASE_STORE_PASSWORD,
//   EASYAUDIT_RELEASE_KEY_ALIAS, EASYAUDIT_RELEASE_KEY_PASSWORD
// Sem elas, o build de release falha (nunca cai de volta na chave de debug).
// Perder o .keystore = não dá mais para atualizar o app instalado nos celulares: manter backup.
const { withAppBuildGradle } = require('@expo/config-plugins');

const MARCA = '// easyaudit-release-signing';

function aplicarAssinatura(gradle) {
  if (gradle.includes(MARCA)) return gradle;

  const release = `
        release { ${MARCA}
            if (findProperty('EASYAUDIT_RELEASE_STORE_FILE')) {
                storeFile file(findProperty('EASYAUDIT_RELEASE_STORE_FILE'))
                storePassword findProperty('EASYAUDIT_RELEASE_STORE_PASSWORD')
                keyAlias findProperty('EASYAUDIT_RELEASE_KEY_ALIAS')
                keyPassword findProperty('EASYAUDIT_RELEASE_KEY_PASSWORD')
            }
        }`;
  let out = gradle.replace(/(signingConfigs\s*\{\s*\n\s*debug\s*\{[^}]*\})/, `$1${release}`);
  if (out === gradle) throw new Error('withReleaseSigning: não achei signingConfigs { debug { … } } no build.gradle');

  const antes = out;
  out = out.replace(/(release\s*\{[^{}]*?)signingConfig\s+signingConfigs\.debug/, '$1signingConfig signingConfigs.release');
  if (out === antes) throw new Error('withReleaseSigning: não achei o signingConfig do buildType release');

  out += `

${MARCA}: build de release sem a chave própria falha em vez de sair sem assinatura ou com a chave de debug.
gradle.taskGraph.whenReady { graph ->
    def release = graph.allTasks.any { it.project == project && it.name.matches(/(assemble|bundle|package)Release/) }
    if (release && !findProperty('EASYAUDIT_RELEASE_STORE_FILE')) {
        throw new GradleException('Falta a chave de assinatura do EasyAudit (EASYAUDIT_RELEASE_* em ~/.gradle/gradle.properties).')
    }
}
`;
  return out;
}

const withReleaseSigning = (config) =>
  withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = aplicarAssinatura(cfg.modResults.contents);
    return cfg;
  });

module.exports = withReleaseSigning;
module.exports.aplicarAssinatura = aplicarAssinatura;
