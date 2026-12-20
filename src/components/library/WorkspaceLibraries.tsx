import { useEffect, useState } from 'react'
import type { LibraryListEntry } from '../../../shared/library'
import { api } from '../../lib/api'
import { navigate } from '../../lib/navigate'
import { useT } from '../../lib/i18n'
import { LibraryTile } from './LibraryTile'

/** A workspace's design libraries, as tiles: every member can use them. */
export function WorkspaceLibraries({ workspaceId }: { workspaceId: string }) {
  const t = useT()
  const [libraries, setLibraries] = useState<LibraryListEntry[]>([])
  useEffect(() => {
    Promise.resolve()
      .then(() => api.listLibraries('workspace'))
      .then((r) => setLibraries(r.libraries.filter((l) => l.workspaceId === workspaceId)))
      .catch(() => {})
  }, [workspaceId])
  if (!libraries.length) return null
  return (
    <section className="mt-8 max-w-[880px]" data-testid="workspace-libraries">
      <h2 className="mb-3 text-heading font-medium text-ink">{t('library.workspaceLibraries')}</h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-x-6 gap-y-7">
        {libraries.map((l) => (
          <LibraryTile key={l.id} library={l} onOpen={() => navigate(`/l/${l.id}`)} />
        ))}
      </div>
    </section>
  )
}
