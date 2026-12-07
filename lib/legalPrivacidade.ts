// Texto da Política de Privacidade (/privacidade). Data, contato e tipos em lib/legal.ts.
import { type DocumentoLegal, TRECHO_EMAIL as email } from './legal';

export const PRIVACIDADE: DocumentoLegal = {
  titulo: 'Política de Privacidade',
  resumo: 'Como o EasyAudit coleta, usa, guarda e protege os dados de quem usa o app e o painel web, e como exercer os seus direitos pela Lei Geral de Proteção de Dados (LGPD, Lei 13.709/2018).',
  secoes: [
    {
      titulo: '1. Quem somos',
      paragrafos: [
        ['O EasyAudit é um sistema de auditoria e operação para redes de postos de combustível, usado no app Android e no painel web. Nesta política, "EasyAudit", "nós" e "nosso" se referem ao responsável pelo serviço.'],
        ['Contato para assuntos de privacidade e pedidos sobre os seus dados (encarregado): ', email, '.'],
      ],
    },
    {
      titulo: '2. Papéis: empresa cliente e EasyAudit',
      paragrafos: [
        ['O EasyAudit é contratado por empresas (redes de postos). Os dados que a empresa e a equipe dela registram no sistema, como auditorias, contagens, aferições e medições de tempo, pertencem à empresa, que decide como usá-los. Para esses dados, a empresa é a controladora e o EasyAudit atua como operador, tratando os dados em nome dela.'],
        ['Para os dados da conta de acesso, do site e da segurança do serviço, o EasyAudit é o controlador.'],
      ],
    },
    {
      titulo: '3. Dados que coletamos',
      itens: [
        ['Conta: nome, e-mail, senha (guardada cifrada pelo provedor de login; nunca a vemos), foto de perfil opcional, papel (administrador ou usuário), módulos liberados e a empresa ou filial a que a conta pertence.'],
        ['Cadastro da empresa: nome da rede e, se informados, CNPJ e telefone.'],
        ['Dados de trabalho: o que a equipe registra nos módulos, como auditorias, fotos anexadas, contagens de estoque, códigos de barra, aferições de bombas, tanques e tabelas de arqueação, tempos e movimentos, croquis, mapa de risco, agenda e avisos. Cada registro guarda o nome de quem fez e quando.'],
        ['Registro de atividades (rastreabilidade): as ações feitas no sistema (criar, alterar, excluir, entrar), com data, hora, conta e se foi pelo app ou pelo navegador.'],
        ['Presença: enquanto o app está aberto, qual tela a conta está usando e quando foi vista pela última vez, para a empresa ver quem está online e acompanhar coletas ao vivo.'],
        ['Câmera e fotos: usadas só quando você aciona, para ler códigos de barra, tirar fotos de auditoria ou escolher a foto de perfil. A leitura do código de barras acontece no aparelho; só as fotos que você anexa são enviadas. O app não grava áudio e não usa a sua localização.'],
        ['Notificações no celular: se você permitir, guardamos um identificador do aparelho para enviar os avisos da central (como contagens, auditorias e agenda). Ao sair da conta, o identificador é apagado; você pode desligar as notificações nas configurações do Android.'],
        ['Dados do aparelho guardados localmente: cópias dos dados para uso sem internet, preferências (tema, sons, tamanho das letras) e a sessão de login.'],
        ['Site: com o seu aceite no aviso de cookies, o Google Analytics mede visitas às páginas públicas (páginas vistas, origem da visita, tipo de aparelho e cidade aproximada). Sem aceite, nada é medido. O app e o painel logado não usam ferramentas de análise nem de publicidade.'],
      ],
    },
    {
      titulo: '4. Para que usamos os dados',
      itens: [
        ['Prestar o serviço contratado: login, permissões, sincronização entre aparelhos, relatórios e avisos (execução de contrato).'],
        ['Mostrar quem fez cada registro e manter o histórico de ações da empresa, que é parte do que o serviço oferece (execução de contrato e legítimo interesse da empresa cliente).'],
        ['Enviar e-mails do serviço: convites, confirmação de cadastro, recuperação de senha, relatórios e lembretes.'],
        ['Gerar análises com inteligência artificial (Tempos e Movimentos e o contexto geral das auditorias no Mapa de Risco), quando a empresa usa esse recurso.'],
        ['Proteger o serviço, investigar falhas e abusos e cumprir obrigações legais (legítimo interesse e obrigação legal).'],
        ['Medir o uso do site público, somente com o seu consentimento.'],
      ],
      fecho: [['Não vendemos dados pessoais, não os usamos para publicidade e não os compartilhamos para fins de marketing.']],
    },
    {
      titulo: '5. Com quem compartilhamos',
      paragrafos: [['Usamos fornecedores que tratam dados em nosso nome, só no necessário para cada função:']],
      itens: [
        ['Supabase: banco de dados, login, arquivos (fotos e relatórios) e funções do servidor.'],
        ['Vercel: hospedagem do site e do painel web.'],
        ['Expo (EAS): entrega das atualizações do app e das notificações no celular.'],
        ['Google Firebase Cloud Messaging: entrega das notificações no Android (recebe o identificador do aparelho, o título e o texto do aviso).'],
        ['Google: envio dos e-mails do serviço (Gmail); análises com o Gemini: em Tempos, as medições de tempo, as atividades e os setores; no Mapa de Risco, os números consolidados das auditorias, contagens, medições e aferições por filial e os títulos dos requisitos não conformes — sem nomes de pessoas, e-mails nem senhas; Google Agenda, só para quem conecta a própria agenda; e Google Analytics no site, com consentimento.'],
        ['Sistemas da própria empresa cliente, como o ERP, quando ela configura a integração das contagens.'],
      ],
    },
    {
      titulo: '6. Transferência internacional',
      paragrafos: [['Alguns desses fornecedores guardam ou processam dados em servidores fora do Brasil. Nesses casos, a transferência segue a LGPD (art. 33), com fornecedores que oferecem garantias contratuais e de segurança adequadas.']],
    },
    {
      titulo: '7. Por quanto tempo guardamos',
      itens: [
        ['Dados da conta: enquanto a conta existir. Ao excluir a conta, eles são apagados na hora.'],
        ['Dados de trabalho e histórico de ações: enquanto a empresa cliente usar o serviço, ou pelo prazo que ela definir. Quando uma conta é excluída, os registros que ela fez para a empresa continuam com a empresa, só com o nome de quem fez.'],
        ['Cópias de segurança: são substituídas automaticamente dentro do ciclo do provedor.'],
        ['Dados guardados por obrigação legal ou para defesa em processos: pelo prazo que a lei exigir.'],
      ],
    },
    {
      titulo: '8. Segurança',
      paragrafos: [['Os dados trafegam cifrados (HTTPS). Cada empresa só acessa os próprios dados, por regras aplicadas no banco de dados, e cada pessoa só acessa os módulos liberados para ela. O login no celular fica no armazenamento seguro do aparelho. Nenhum sistema é infalível: se acontecer um incidente que possa causar risco relevante, avisaremos os afetados e a ANPD, como manda a lei.']],
    },
    {
      titulo: '9. Seus direitos',
      paragrafos: [['Pela LGPD, você pode pedir: confirmação de que tratamos seus dados, acesso a eles, correção, anonimização, bloqueio ou eliminação de dados desnecessários, portabilidade, informação sobre com quem compartilhamos, revogação do consentimento e revisão de decisões automatizadas.']],
      itens: [
        ['Nome, foto, e-mail e senha: você mesmo altera em Minha conta, no app ou no painel.'],
        ['Excluir a conta: no app, em Minha conta → Excluir minha conta, ou pela página ', { texto: 'Excluir conta', rota: '/excluir-conta' }, '.'],
        ['Cookies do site: você pode mudar a escolha no aviso de cookies a qualquer momento.'],
        ['Outros pedidos: escreva para ', email, '. Respondemos em até 15 dias. Se o pedido for sobre dados de trabalho de uma empresa cliente, nós o encaminhamos à empresa, que é quem decide sobre eles.'],
      ],
    },
    {
      titulo: '10. Crianças e adolescentes',
      paragrafos: [['O EasyAudit é uma ferramenta de trabalho para empresas e não é destinado a menores de 18 anos.']],
    },
    {
      titulo: '11. Mudanças nesta política',
      paragrafos: [['Podemos atualizar esta política. A data da última atualização fica no topo da página e, se a mudança for relevante, avisaremos pelo app ou por e-mail.']],
    },
  ],
};
