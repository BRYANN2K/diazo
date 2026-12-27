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
  letGo: 'Solte e fica assim. {mod}Z volta atrás.',
  count: { one: '1 controle', other: '{count} controles' },
  pullThing: {
    one: 'Puxe-o, ou puxe a própria coisa na página.',
    other: 'Puxe um, ou puxe a própria coisa na página.',
  },
  pullRow: { one: 'Puxe-o à direita.', other: 'Puxe um à direita.' },
}
