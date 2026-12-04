import { PaginaLegal } from '../components/PaginaLegal';
import { TERMOS } from '../lib/legalTermos';

/** Termos de Uso (públicos: site, login, cadastro e Configurações do app). Texto em lib/legalTermos.ts. */
export default function Termos() {
  return <PaginaLegal doc={TERMOS} outro={{ titulo: 'Política de Privacidade', rota: '/privacidade' }} />;
}
