import type { Catalog } from '..'

export const editor: Catalog['editor'] = {
  layersToggle: 'Camadas',
  columnToggle: 'Camadas, recursos',
  pageSettings: 'Configurações da página',

  barLabel: 'Ferramentas do canvas',
  talk: 'Falar',
  talkTitle: 'Falar: dite para o agente',
  talkListening: 'Ouvindo',
  talkStop: 'Parar o ditado',
  talkDenied: 'O Diazo não conseguiu usar o microfone ({error}).',
  ask: 'Perguntar',
  askTitle: 'Pergunte ao agente',
  askClose: 'Fechar Perguntar',
  askHeading: 'Perguntar',
  more: 'Mais',
  moreTitle: 'Mais ferramentas e ações',
  moreEdit: 'Editar',
  moreTools: 'Mais ferramentas',
  moreCanvas: 'Canvas',
  moreAgents: 'Agentes',
  zoomTool: 'Zoom (segure Z)',
  canvasInfo: 'Informações do canvas',
  canvasIdCaption: 'ID do canvas, para as ferramentas MCP',
  agentActivity: 'Atividade dos agentes',
  memory: 'Memória',
  versionHistoryReason: 'Selecione um frame para ver as versões dele',

  frameDrafting: 'rascunhando',
  frameDraftingStep: 'rascunhando, {index} de {total}',

  frameDrawingStep: '{name}, {index} de {total}',
  frameWaitingAnswer: 'espera sua resposta',
  frameWaitingAnyAnswer: 'espera uma resposta',
  frameCreatedBy: 'novo, por {name}',
  frameChangedBy: 'alterado por {name}',
}
