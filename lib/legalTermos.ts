// Texto dos Termos de Uso (/termos). Data, foro, contato e tipos em lib/legal.ts.
import { type DocumentoLegal, FORO, TRECHO_EMAIL as email } from './legal';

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
