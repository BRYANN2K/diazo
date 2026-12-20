import type { LibraryFacet } from '../../../shared/library'
import { useT } from '../../lib/i18n'
import { cn } from '@/lib/utils'
import { DashNavItem, DashSectionLabel } from '../ui/dash'
import { Pressable } from '../ui/pressable'

/** The gallery's left column: kinds as quiet text filters (Home's scope
 *  style: colour says which is on), then the categories with their family
 *  counts. The empty value is "all". */
export function LibraryFacets({
  kinds,
  categories,
  kind,
  category,
  onKind,
  onCategory,
}: {
  kinds: LibraryFacet[]
  categories: LibraryFacet[]
  kind: string
  category: string
  onKind: (kind: string) => void
  onCategory: (category: string) => void
}) {
  const t = useT()
  return (
    <aside className="flex w-52 flex-none flex-col gap-2 max-md:w-full" aria-label={t('library.facets')}>
      {kinds.length > 0 && (
        <div
          role="group"
          aria-label={t('library.kinds')}
          className="flex flex-wrap items-center gap-x-3.5 gap-y-1 px-[11px]"
        >
          {[{ value: '', label: t('library.allKinds') }, ...kinds].map((k) => (
            <Pressable
              key={k.value || 'all'}
              layout="inline"
              focus="ring"
              aria-pressed={kind === k.value}
              className={cn(
                'h-7 whitespace-nowrap rounded-row text-body transition-colors duration-fast',
                kind === k.value ? 'text-ink' : 'text-ink-2 hover:text-ink',
              )}
              onClick={() => onKind(k.value)}
            >
              {k.label}
            </Pressable>
          ))}
        </div>
      )}
      <div>
        <DashSectionLabel density="rail">{t('library.categories')}</DashSectionLabel>
        <nav
          className="flex flex-col gap-0.5 max-md:flex-row max-md:overflow-x-auto"
          data-testid="library-categories-nav"
        >
          <DashNavItem density="rail" active={!category} onClick={() => onCategory('')}>
            {t('library.allCategories')}
          </DashNavItem>
          {categories.map((c) => (
            <DashNavItem
              key={c.value}
              density="rail"
              active={category === c.value}
              count={c.count}
              onClick={() => onCategory(c.value)}
            >
              {c.label}
            </DashNavItem>
          ))}
        </nav>
      </div>
    </aside>
  )
}
