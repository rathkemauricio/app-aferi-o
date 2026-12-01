import { PaginaLegal } from '../components/PaginaLegal';
import { PRIVACIDADE } from '../lib/legal';

/** Política de Privacidade (pública: site, login, cadastro e Configurações do app). Texto em lib/legal.ts. */
export default function Privacidade() {
  return <PaginaLegal doc={PRIVACIDADE} outro={{ titulo: 'Termos de Uso', rota: '/termos' }} />;
}
