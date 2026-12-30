import type { AgentRole } from '../../shared/agents'
import { Avatar } from './ui/avatar'

/** A role's badge: the face of an agent, with the first letter of the role and
 *  its name under the pointer. A role that is gone keeps the face, without a
 *  letter of its own, so a stale card still reads. */
export function RoleMark({
  role,
  size = 14,
  className,
  style,
}: {
  role?: Pick<AgentRole, 'name'>
  size?: number
  className?: string
  style?: React.CSSProperties
}) {
  return (
    <Avatar
      aria-hidden
      name={role?.name ?? ''}
      title={role?.name}
      who="agent"
      size={size}
      className={['inline-grid align-middle shadow-none', className].filter(Boolean).join(' ')}
      style={style}
    />
  )
}
