import type { Catalog } from '..'

export const tune: Catalog['tune'] = {
  title: 'Ajustar',
  setByYou: 'Definido por você',
  setBy: 'Definido por {name}',
  somebodyElse: 'outra pessoa',
  asLeft: 'Como {name} deixou',
  asAgentLeft: 'Como o agente deixou',
  justMoved: '{name} acabou de mover',
  back: 'Voltar para {value}, como {name} deixou',
  backUnnamed: 'Voltar para {value}, como o agente deixou',
  on: 'ligado',
  off: 'desligado',
  noWord: 'nenhuma palavra',
  ends: 'De {min} a {max}',
  drawing: '{name} está desenhando este frame',
  locked: 'Este frame está bloqueado',
  letGo: 'Solte para manter assim. {mod}Z desfaz.',
  count: { one: '1 controle', other: '{count} controles' },
  pullThing: {
    one: 'Arraste-o, ou arraste o próprio elemento na página.',
    other: 'Arraste um, ou arraste o próprio elemento na página.',
  },
  pullRow: { one: 'Arraste-o na coluna da direita.', other: 'Arraste um na coluna da direita.' },
}
