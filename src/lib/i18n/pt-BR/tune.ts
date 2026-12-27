import type { Catalog } from '..'

export const tune: Catalog['tune'] = {
  title: 'Ajustar',
  setByYou: 'Definido por você',
  setBy: 'Definido por {name}',
  somebodyElse: 'outra pessoa',
  asLeft: 'Como {name} deixou',
  asAgentLeft: 'Como o agente deixou',
  justMoved: '{name} acabou de mover',
  isMoving: '{name} está movendo',
  pulls: '{name} está movendo {slider}',
  back: 'Voltar para {value}, como {name} deixou',
  backUnnamed: 'Voltar para {value}, como o agente deixou',
  ends: 'De {min} a {max}',
  drawing: '{name} está desenhando este frame',
  locked: 'Este frame está bloqueado',
}
