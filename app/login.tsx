import { StatusBar } from 'expo-status-bar';
import AuthScreen from '../components/AuthScreen';
import { SiteTema } from '../components/site/SiteChrome';

/**
 * Tela de login (entrar, criar conta, esqueci a senha). Acessível só sem sessão; ao entrar, a casca leva à central.
 * Dentro do SiteTema: na web, a mesma fonte do site (é a porta de entrada vinda dele).
 */
export default function LoginRoute() {
  return <SiteTema><StatusBar style="light" /><AuthScreen /></SiteTema>;
}
