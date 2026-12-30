import type { Catalog } from '..'

export const shell: Catalog['shell'] = {
  account: 'Conta',
  teamPlan: 'Plano Team',
  personalPlan: 'Plano pessoal',
  settings: 'Configurações',
  admin: 'Admin',
  helpDocs: 'Ajuda e documentação',
  desktopApp: 'Baixar o app para desktop',
  website: 'Site do Diazo',
  appearance: 'Aparência',
  logOut: 'Sair',
  logOutUnsent: {
    one: '{count} comentário está só neste computador. Sair o exclui.',
    other: '{count} comentários estão só neste computador. Sair os exclui.',
  },
  logOutUnsentPhone: {
    one: '{count} comentário está só neste celular. Sair o exclui.',
    other: '{count} comentários estão só neste celular. Sair os exclui.',
  },
  logOutStay: 'Ficar',
  logOutFailed: 'Você ainda está conectado: o servidor não respondeu.',
  pageNotFoundTitle: 'Não há nada aqui',
  pageNotFoundBody: 'Nenhuma página tem este endereço. O link pode estar errado, ou a página pode não existir mais.',
  updateTitle: 'Atualização disponível',
  updateBody: 'O Diazo {version} está pronto. Reinicie para aplicar a atualização.',
  updateAgentNote: 'Reiniciar interrompe uma execução de agente em andamento.',
  updateRestart: 'Reiniciar e atualizar',
  updateRestarting: 'Reiniciando…',
  updateLater: 'Agora não',
}
