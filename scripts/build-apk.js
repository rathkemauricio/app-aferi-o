#!/usr/bin/env node
/**
 * Sobe a versão do app (patch: 1.0.1 -> 1.0.2, versionCode +1) e gera o APK de release.
 * Só é preciso para mudanças nativas (módulo nativo novo, permissões, ícone): mudanças de tela e regras
 * vão pelos celulares sem instalar nada, com `npm run atualizar -- "mensagem"` (EAS Update).
 *
 *   npm run apk            -> sobe patch (1.0.1 -> 1.0.2)
 *   npm run apk -- minor   -> sobe minor (1.0.1 -> 1.1.0)
 *   npm run apk -- major   -> sobe major (1.0.1 -> 2.0.0)
 *   npm run apk -- 1.4.0   -> usa a versão informada
 *   npm run apk -- --no-bump -> só gera o APK, sem mudar a versão
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const file = (p) => path.join(root, p);
const read = (p) => fs.readFileSync(file(p), 'utf8');
const write = (p, s) => fs.writeFileSync(file(p), s);

// Chave de assinatura própria (plugins/withReleaseSigning.js): conferida ANTES de mexer na versão.
const os = require('os');
function propsGradle() {
  const p = path.join(process.env.GRADLE_USER_HOME || path.join(os.homedir(), '.gradle'), 'gradle.properties');
  const out = {};
  if (fs.existsSync(p)) {
    for (const l of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = l.match(/^\s*(EASYAUDIT_RELEASE_[A-Z_]+)\s*=\s*(.*?)\s*$/);
      if (m) out[m[1]] = m[2];
    }
  }
  return out;
}
const assinatura = propsGradle();
const keystore = assinatura.EASYAUDIT_RELEASE_STORE_FILE;
if (!keystore || !fs.existsSync(keystore) || !assinatura.EASYAUDIT_RELEASE_STORE_PASSWORD) {
  console.error('\nFalta a chave de assinatura do EasyAudit (EASYAUDIT_RELEASE_* em ~/.gradle/gradle.properties ou o arquivo .keystore).');
  console.error('Restaure o backup da chave. Gerar uma chave nova obriga desinstalar o app de todos os celulares.');
  process.exit(1);
}
if (!fs.readFileSync(file('android/app/build.gradle'), 'utf8').includes('easyaudit-release-signing')) {
  console.error('\nO android/app/build.gradle não usa a chave própria (rode "npx expo prebuild -p android" para aplicar plugins/withReleaseSigning.js).');
  process.exit(1);
}

const arg = process.argv[2] ?? 'patch';
const gradlePath = 'android/app/build.gradle';
let gradle = read(gradlePath);

const appJson = read('app.json');
const current = JSON.parse(appJson).expo.version;
const currentCode = Number(/versionCode\s+(\d+)/.exec(gradle)[1]);

let version = current;
let code = currentCode;

if (arg !== '--no-bump') {
  const [maj, min, pat] = current.split('.').map(Number);
  if (/^\d+\.\d+\.\d+$/.test(arg)) version = arg;
  else if (arg === 'major') version = `${maj + 1}.0.0`;
  else if (arg === 'minor') version = `${maj}.${min + 1}.0`;
  else if (arg === 'patch') version = `${maj}.${min}.${pat + 1}`;
  else {
    console.error(`Argumento inválido: ${arg}`);
    process.exit(1);
  }
  code = currentCode + 1;

  // app.json: expo.version e expo.android.versionCode
  write(
    'app.json',
    appJson
      .replace(/("version":\s*")[^"]+(")/, `$1${version}$2`)
      .replace(/("runtimeVersion":\s*")[^"]+(")/, `$1${version}$2`)
      .replace(/("versionCode":\s*)\d+/, `$1${code}`),
  );

  // "Versão nativa" das atualizações automáticas (expo-updates): um APK novo só recebe atualizações
  // publicadas para a mesma versão, então ela acompanha a versão do app a cada APK.
  const stringsPath = 'android/app/src/main/res/values/strings.xml';
  write(stringsPath, read(stringsPath).replace(/(<string name="expo_runtime_version">)[^<]*(<\/string>)/, `$1${version}$2`));

  // package.json e as duas primeiras ocorrências do package-lock.json (raiz do projeto)
  write('package.json', read('package.json').replace(/("version":\s*")[^"]+(")/, `$1${version}$2`));
  let n = 0;
  write(
    'package-lock.json',
    read('package-lock.json').replace(/("version":\s*")[^"]+(")/g, (m, a, b) => (n++ < 2 ? `${a}${version}${b}` : m)),
  );

  // build.gradle
  gradle = gradle
    .replace(/versionCode\s+\d+/, `versionCode ${code}`)
    .replace(/versionName\s+"[^"]+"/, `versionName "${version}"`);
  write(gradlePath, gradle);

  console.log(`\nVersão: ${current} (${currentCode}) -> ${version} (${code})\n`);
}

const env = { ...process.env, NODE_ENV: 'production' };
if (!env.ANDROID_HOME && process.env.LOCALAPPDATA) {
  env.ANDROID_HOME = path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk');
}

const isWin = process.platform === 'win32';
const gradlew = file(isWin ? 'android/gradlew.bat' : 'android/gradlew');
const result = spawnSync(isWin ? `"${gradlew}"` : gradlew, ['assembleRelease', '--console=plain'], {
  cwd: file('android'),
  env,
  stdio: 'inherit',
  shell: isWin,
});

if (result.status !== 0) {
  console.error('\nBuild falhou. A versão já foi alterada nos arquivos; rode "npm run apk -- --no-bump" para tentar de novo.');
  process.exit(result.status ?? 1);
}

const apk = file('android/app/build/outputs/apk/release/app-release.apk');

// Confere que o APK saiu assinado com a chave própria (e não com a de debug).
const esperado = spawnSync('keytool', ['-list', '-keystore', keystore, '-storepass', assinatura.EASYAUDIT_RELEASE_STORE_PASSWORD, '-alias', assinatura.EASYAUDIT_RELEASE_KEY_ALIAS || 'easyaudit'], { encoding: 'utf8', shell: false });
const digest = (/SHA-?256\)?:\s*([0-9A-F:]+)/i.exec(esperado.stdout || '') || [])[1]?.replace(/:/g, '').toLowerCase();
const buildTools = path.join(env.ANDROID_HOME || '', 'build-tools');
const versoes = fs.existsSync(buildTools) ? fs.readdirSync(buildTools).sort() : [];
const apksigner = versoes.length ? path.join(buildTools, versoes[versoes.length - 1], isWin ? 'apksigner.bat' : 'apksigner') : null;
if (digest && apksigner && fs.existsSync(apksigner)) {
  const v = spawnSync(isWin ? `"${apksigner}"` : apksigner, ['verify', '--print-certs', `"${apk}"`], { encoding: 'utf8', shell: isWin });
  const noApk = (/SHA-256 digest:\s*([0-9a-f]+)/i.exec(v.stdout || '') || [])[1]?.toLowerCase();
  if (v.status !== 0 || noApk !== digest) {
    console.error('\nATENÇÃO: o APK não está assinado com a chave do EasyAudit. Não distribua este arquivo.');
    process.exit(2);
  }
  console.log('\nAssinatura conferida: chave própria do EasyAudit.');
} else {
  console.warn('\nNão consegui conferir a assinatura (keytool/apksigner não encontrados).');
}

console.log(`\nAPK pronto — versão ${version} (versionCode ${code})`);
console.log(apk);
