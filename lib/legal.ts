/**
 * Textos da Política de Privacidade (/privacidade) e dos Termos de Uso (/termos).
 * Para mudar o texto, edite aqui e atualize ATUALIZADO_EM (a data aparece no topo das páginas).
 * Ao ligar um serviço novo que recebe dados (provedor, integração, IA), inclua-o em "Com quem compartilhamos".
 */
export const ATUALIZADO_EM = '2 de dezembro de 2026';
export const CONTATO_PRIVACIDADE = 'mauriciotestesdev@gmail.com';
export const FORO = 'Santa Cruz do Sul, RS';

/** Trecho de texto; `rota` vira link para outra página do EasyAudit, `email` abre o e-mail. */
export type Trecho = string | { texto: string; rota?: string; email?: string };
export type Paragrafo = Trecho[];
/** Ordem na tela: paragrafos, itens (lista) e fecho. */
export type Secao = { titulo: string; paragrafos?: Paragrafo[]; itens?: Paragrafo[]; fecho?: Paragrafo[] };
export type DocumentoLegal = { titulo: string; resumo: string; secoes: Secao[] };

const email = { texto: CONTATO_PRIVACIDADE, email: CONTATO_PRIVACIDADE };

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
        ['Gerar análises de Tempos e Movimentos com inteligência artificial, quando a empresa usa esse recurso.'],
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
        ['Google: envio dos e-mails do serviço (Gmail); análises de Tempos com o Gemini, que recebe as medições de tempo, as atividades e os setores, sem e-mails nem senhas; Google Agenda, só para quem conecta a própria agenda; e Google Analytics no site, com consentimento.'],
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

export const TERMOS: DocumentoLegal = {
  titulo: 'Termos de Uso',
  resumo: 'As regras para usar o EasyAudit, no app Android e no painel web. Ao criar uma conta ou usar o serviço, você concorda com estes termos e com a Política de Privacidade.',
  secoes: [
    {
      titulo: '1. O serviço',
      paragrafos: [['O EasyAudit é um sistema para redes de postos de combustível registrarem e acompanharem auditorias, contagens de estoque, aferições, tanques, tempos e movimentos, mapa de risco e outras rotinas da operação. Os módulos disponíveis dependem do plano da empresa.']],
    },
    {
      titulo: '2. Contas e acesso',
      itens: [
        ['Quem cadastra a rede se torna o administrador da empresa e responde pelas contas que convida, pelos módulos que libera e pelo uso que a equipe faz do sistema.'],
        ['Cada pessoa usa a própria conta. Não compartilhe a sua senha. Contas de filial são para uso da equipe daquela filial.'],
        ['Você é responsável pelo que for feito com a sua conta. Se suspeitar de uso indevido, troque a senha e avise o administrador da empresa.'],
        ['Os dados do cadastro precisam ser verdadeiros e mantidos atualizados.'],
      ],
    },
    {
      titulo: '3. Uso permitido',
      paragrafos: [['Use o EasyAudit só para as rotinas da sua empresa e dentro da lei. Não é permitido:']],
      itens: [
        ['tentar acessar dados de outra empresa ou de módulos não liberados, ou burlar as regras de acesso;'],
        ['enviar conteúdo ilegal, ofensivo ou que viole direitos de terceiros;'],
        ['sobrecarregar, copiar, revender ou fazer engenharia reversa do sistema;'],
        ['registrar informações falsas para enganar a empresa, auditores ou autoridades.'],
      ],
    },
    {
      titulo: '4. Dados da empresa',
      paragrafos: [
        ['Os dados que a empresa e a equipe registram pertencem à empresa. O EasyAudit os trata para prestar o serviço, como descrito na ', { texto: 'Política de Privacidade', rota: '/privacidade' }, '.'],
        ['A empresa é responsável por ter base legal para registrar dados da própria equipe, como nomes e fotos, e por orientar a equipe sobre o uso do sistema.'],
      ],
    },
    {
      titulo: '5. Planos e pagamento',
      paragrafos: [['O número de contas ativas e os módulos dependem do plano da empresa. Preço, forma de pagamento e prazo são combinados diretamente com o EasyAudit. Em caso de falta de pagamento, o acesso da empresa pode ser suspenso até a regularização, sem apagar os dados.']],
    },
    {
      titulo: '6. Resultados, cálculos e inteligência artificial',
      itens: [
        ['Relatórios, cálculos (como volumes pela tabela de arqueação, diferenças de contagem e margens de aferição) e análises dependem dos dados informados. Confira os resultados antes de tomar decisões.'],
        ['O EasyAudit não substitui as verificações, os registros e as obrigações exigidas por lei e pelos órgãos reguladores (como ANP e Inmetro), que continuam sendo responsabilidade do posto.'],
        ['As análises com inteligência artificial (em Tempos e Movimentos) são estimativas para apoiar a gestão e podem conter erros. Elas não decidem nada sozinhas: as decisões sobre a equipe são da empresa.'],
      ],
    },
    {
      titulo: '7. Disponibilidade e uso sem internet',
      paragrafos: [['Trabalhamos para manter o serviço no ar e os dados protegidos, mas podem ocorrer interrupções para manutenção ou por falhas de fornecedores e da internet. No celular, os registros feitos sem sinal ficam guardados no aparelho e são enviados quando a conexão volta. Se o app for desinstalado ou os dados do aparelho forem apagados antes do envio, esses registros se perdem.']],
    },
    {
      titulo: '8. Integrações',
      paragrafos: [['Recursos ligados a serviços de terceiros, como Google Agenda e o ERP da empresa, dependem desses serviços e das regras deles. Você pode desligar uma integração a qualquer momento.']],
    },
    {
      titulo: '9. Propriedade intelectual',
      paragrafos: [['O EasyAudit, a marca, o app, o painel e o site pertencem ao EasyAudit. O uso do serviço não transfere nenhum desses direitos; a empresa recebe uma licença de uso, pessoal e intransferível, enquanto durar a contratação.']],
    },
    {
      titulo: '10. Responsabilidade',
      paragrafos: [['Na medida em que a lei permite, o EasyAudit não responde por prejuízos indiretos, lucros cessantes ou perdas causadas por dados informados de forma errada, por uso em desacordo com estes termos ou por falhas de serviços de terceiros. Nada nestes termos limita direitos que a lei garante e não permite afastar.']],
    },
    {
      titulo: '11. Suspensão e encerramento',
      itens: [
        ['O administrador da empresa pode inativar contas a qualquer momento.'],
        ['Você pode excluir a sua conta quando quiser, em Minha conta → Excluir minha conta ou pela página ', { texto: 'Excluir conta', rota: '/excluir-conta' }, '.'],
        ['Podemos suspender contas ou empresas que violem estes termos ou coloquem em risco o serviço ou outros clientes.'],
        ['Ao fim da contratação, a empresa pode pedir uma cópia dos dados dela antes da exclusão.'],
      ],
    },
    {
      titulo: '12. Mudanças nos termos',
      paragrafos: [['Podemos atualizar estes termos. A data da última atualização fica no topo da página e, se a mudança for relevante, avisaremos pelo app ou por e-mail. Continuar usando o serviço depois do aviso significa concordar com a nova versão.']],
    },
    {
      titulo: '13. Lei e foro',
      paragrafos: [[`Estes termos seguem as leis do Brasil. Fica eleito o foro da comarca de ${FORO} para resolver qualquer questão sobre eles, salvo quando a lei garantir outro foro.`, ' Dúvidas: ', email, '.']],
    },
  ],
};
