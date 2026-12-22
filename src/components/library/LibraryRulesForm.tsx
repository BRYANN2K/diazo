import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { LibraryPreview } from '../../../shared/library'
import { parseLibraryRules, type LibraryRules } from '../../../shared/libraryRules'
import { api } from '../../lib/api'
import { useT } from '../../lib/i18n'
import { FailureLine } from '../FailureLine'
import { Button } from '../ui/button'
import { CardHeader, CardRow, CardTitle, SettingsCard } from '../ui/card'
import { InfoIcon } from '../ui/icons'
import { Input } from '../ui/input'
import { Segmented, SegmentedItem } from '../ui/segmented'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { Switch } from '../ui/switch'
import { Textarea } from '../ui/textarea'

/** How long an edit settles before its effect is previewed. */
export const PREVIEW_DEBOUNCE_MS = 400

/** Where the parser reports a wrong entry of "Read from". */
const CATEGORISE_PATHS = ['categorise.by.0', 'categorise.by.1', 'categorise.by.2', 'categorise.by.3']

const list = (text: string) =>
  text
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)

function synonymsText(synonyms: Record<string, string[]>): string {
  return Object.entries(synonyms)
    .map(([word, others]) => `${word}: ${others.join(', ')}`)
    .join('\n')
}

function parseSynonyms(text: string): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const line of text.split('\n')) {
    const at = line.indexOf(':')
    if (at < 1) continue
    out[line.slice(0, at).trim().toLowerCase()] = list(line.slice(at + 1))
  }
  return out
}

/**
 * A library's rules, one card per group, with their effect previewed (a dry
 * run of the edited rules, 400 ms after the last edit) before saving.
 */
export function LibraryRulesForm({
  libraryId,
  rules: initial,
  onSaved,
}: {
  libraryId: string
  rules: LibraryRules
  onSaved?: (rules: LibraryRules) => void
}) {
  const t = useT()
  const [rules, setRules] = useState<LibraryRules>(initial)
  const [synonyms, setSynonyms] = useState(() => synonymsText(initial.search.synonyms))
  const [baseline, setBaseline] = useState<LibraryPreview | null>(null)
  const [preview, setPreview] = useState<LibraryPreview | null>(null)
  const [previewFailed, setPreviewFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [outcome, setOutcome] = useState<'saved' | 'failed' | null>(null)
  const first = useRef(true)

  const candidate = useMemo(() => ({ ...rules, search: { synonyms: parseSynonyms(synonyms) } }), [rules, synonyms])
  const parsed = parseLibraryRules(candidate)
  const errors = parsed.ok ? new Map<string, string>() : new Map(parsed.errors.map((e) => [e.path, e.message]))

  /* the rules as saved, once: what an edit is compared against */
  useEffect(() => {
    api
      .previewLibrary(libraryId)
      .then((r) => setBaseline(r.preview))
      .catch(() => setPreviewFailed(true))
  }, [libraryId])

  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    if (!parsed.ok) return
    let stale = false
    const timer = window.setTimeout(() => {
      api
        .previewLibrary(libraryId, { rules: candidate })
        .then((r) => {
          if (stale) return
          setPreview(r.preview)
          setPreviewFailed(false)
        })
        .catch(() => {
          if (!stale) setPreviewFailed(true)
        })
    }, PREVIEW_DEBOUNCE_MS)
    return () => {
      stale = true
      window.clearTimeout(timer)
    }
  }, [libraryId, candidate, parsed.ok])

  const set = (patch: (r: LibraryRules) => LibraryRules) => {
    setOutcome(null)
    setRules((r) => patch(structuredClone(r)))
  }

  async function save() {
    if (!parsed.ok) return
    setSaving(true)
    setOutcome(null)
    try {
      await api.updateLibrary(libraryId, { rules: parsed.rules })
      setOutcome('saved')
      onSaved?.(parsed.rules)
    } catch {
      setOutcome('failed')
    } finally {
      setSaving(false)
    }
  }

  const error = (path: string): ReactNode =>
    errors.has(path) ? (
      <span data-error-for={path} role="alert" className="flex min-w-0 items-start gap-1.5 text-caption text-danger">
        <InfoIcon size="rail" className="mt-px flex-none" />
        <span className="min-w-0 break-words">{errors.get(path)}</span>
      </span>
    ) : null
  /** the red line a field takes while its rule is wrong */
  const invalid = (...paths: string[]) => paths.some((path) => errors.has(path)) || undefined

  const v = rules.detect.variants
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 lg:grid-cols-[minmax(0,1fr)_240px]">
      <div className="min-w-0">
        <SettingsCard>
          <CardHeader>
            <CardTitle>{t('library.rulesIds')}</CardTitle>
          </CardHeader>
          <CardRow
            label={t('library.rulesPattern')}
            control={
              <Select
                value={rules.ids.pattern}
                onValueChange={(p) =>
                  set((r) => ({ ...r, ids: { ...r.ids, pattern: p as LibraryRules['ids']['pattern'] } }))
                }
              >
                <SelectTrigger className="w-full" aria-label={t('library.rulesPattern')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="kind.source-slug">kind.source-slug</SelectItem>
                  <SelectItem value="kind.slug">kind.slug</SelectItem>
                  <SelectItem value="slug">slug</SelectItem>
                </SelectContent>
              </Select>
            }
          />
          <CardRow
            label={t('library.rulesDefaultKind')}
            control={
              <Input
                variant="well"
                aria-label={t('library.rulesDefaultKind')}
                aria-invalid={invalid('ids.defaultKind')}
                value={rules.ids.defaultKind}
                onChange={(e) => set((r) => ({ ...r, ids: { ...r.ids, defaultKind: e.target.value } }))}
              />
            }
          >
            {error('ids.defaultKind')}
          </CardRow>
          <CardRow
            label={t('library.rulesNaming')}
            control={
              <Segmented
                value={rules.naming.frameName}
                onValueChange={(n) =>
                  set((r) => ({ ...r, naming: { frameName: n as LibraryRules['naming']['frameName'] } }))
                }
              >
                <SegmentedItem value="{id} — {label}">{'{id} — {label}'}</SegmentedItem>
                <SegmentedItem value="{label}">{'{label}'}</SegmentedItem>
              </Segmented>
            }
          />
        </SettingsCard>

        <SettingsCard>
          <CardHeader>
            <CardTitle>{t('library.rulesDetection')}</CardTitle>
          </CardHeader>
          <CardRow
            label={t('library.rulesIgnore')}
            control={
              <Input
                variant="well"
                aria-label={t('library.rulesIgnore')}
                value={rules.detect.ignore.join(', ')}
                onChange={(e) => set((r) => ({ ...r, detect: { ...r.detect, ignore: list(e.target.value) } }))}
              />
            }
          />
          <CardRow
            label={t('library.rulesSection')}
            control={
              <Input
                variant="well"
                aria-label={t('library.rulesSection')}
                value={rules.detect.section ?? ''}
                onChange={(e) =>
                  set((r) => ({
                    ...r,
                    detect: { ...r.detect, section: e.target.value.trim() ? e.target.value : null },
                  }))
                }
              />
            }
          />
          <CardRow
            label={t('library.rulesVariants')}
            control={
              <Segmented
                aria-label={t('library.rulesVariants')}
                value={v.mode}
                onValueChange={(mode) =>
                  set((r) => ({
                    ...r,
                    detect: {
                      ...r.detect,
                      variants: { ...r.detect.variants, mode: mode as LibraryRules['detect']['variants']['mode'] },
                    },
                  }))
                }
              >
                <SegmentedItem value="auto">{t('library.rulesAuto')}</SegmentedItem>
                <SegmentedItem value="selectors">{t('library.rulesSelectors')}</SegmentedItem>
                <SegmentedItem value="none">{t('library.rulesNone')}</SegmentedItem>
              </Segmented>
            }
          />
          {v.mode === 'selectors' &&
            (['cell', 'id', 'label', 'design'] as const).map((key) => (
              <CardRow
                key={key}
                label={t(`library.rulesSelector_${key}`)}
                control={
                  <Input
                    variant="well"
                    aria-label={t(`library.rulesSelector_${key}`)}
                    aria-invalid={invalid(`detect.variants.${key}`)}
                    value={v[key] ?? ''}
                    onChange={(e) =>
                      set((r) => ({
                        ...r,
                        detect: {
                          ...r.detect,
                          variants: { ...r.detect.variants, [key]: e.target.value || undefined },
                        },
                      }))
                    }
                  />
                }
              >
                {error(`detect.variants.${key}`)}
              </CardRow>
            ))}
        </SettingsCard>

        <SettingsCard>
          <CardHeader>
            <CardTitle>{t('library.rulesCategories')}</CardTitle>
          </CardHeader>
          <CardRow
            label={t('library.rulesCategoriseBy')}
            control={
              <Input
                variant="well"
                aria-label={t('library.rulesCategoriseBy')}
                aria-invalid={invalid(...CATEGORISE_PATHS)}
                value={rules.categorise.by.join(', ')}
                onChange={(e) =>
                  set((r) => ({
                    ...r,
                    categorise: { ...r.categorise, by: list(e.target.value) as LibraryRules['categorise']['by'] },
                  }))
                }
              />
            }
          >
            {CATEGORISE_PATHS.map(error).find(Boolean)}
          </CardRow>
          <CardRow
            label={t('library.rulesFallback')}
            control={
              <Input
                variant="well"
                aria-label={t('library.rulesFallback')}
                aria-invalid={invalid('categorise.fallback')}
                value={rules.categorise.fallback}
                onChange={(e) => set((r) => ({ ...r, categorise: { ...r.categorise, fallback: e.target.value } }))}
              />
            }
          >
            {error('categorise.fallback')}
          </CardRow>
        </SettingsCard>

        <SettingsCard>
          <CardHeader>
            <CardTitle>{t('library.rulesCss')}</CardTitle>
          </CardHeader>
          <CardRow label={t('library.rulesInlineSymbols')}>
            <Switch
              aria-label={t('library.rulesInlineSymbols')}
              checked={rules.css.inlineSymbols}
              onCheckedChange={(on) => set((r) => ({ ...r, css: { ...r.css, inlineSymbols: on } }))}
            />
          </CardRow>
          <CardRow
            label={t('library.rulesTokens')}
            control={
              <Segmented
                value={rules.tokens.map}
                onValueChange={(map) => set((r) => ({ ...r, tokens: { map: map as LibraryRules['tokens']['map'] } }))}
              >
                <SegmentedItem value="off">{t('library.rulesOff')}</SegmentedItem>
                <SegmentedItem value="suggest">{t('library.rulesSuggest')}</SegmentedItem>
                <SegmentedItem value="apply">{t('library.rulesApply')}</SegmentedItem>
              </Segmented>
            }
          />
        </SettingsCard>

        <SettingsCard>
          <CardHeader>
            <CardTitle>{t('library.rulesQuality')}</CardTitle>
          </CardHeader>
          <CardRow
            label={t('library.rulesGate')}
            control={
              <Segmented
                value={rules.lint.gate}
                onValueChange={(gate) =>
                  set((r) => ({ ...r, lint: { ...r.lint, gate: gate as LibraryRules['lint']['gate'] } }))
                }
              >
                <SegmentedItem value="off">{t('library.rulesOff')}</SegmentedItem>
                <SegmentedItem value="warn">{t('library.rulesWarn')}</SegmentedItem>
                <SegmentedItem value="draft">{t('library.status_draft')}</SegmentedItem>
              </Segmented>
            }
          />
          <CardRow
            label={t('library.rulesMinScore')}
            control={
              <Input
                variant="well"
                inputMode="numeric"
                aria-label={t('library.rulesMinScore')}
                aria-invalid={invalid('lint.minScore')}
                value={String(rules.lint.minScore)}
                onChange={(e) => set((r) => ({ ...r, lint: { ...r.lint, minScore: Number(e.target.value) } }))}
              />
            }
          >
            {error('lint.minScore')}
          </CardRow>
          <CardRow
            label={t('library.rulesDuplicates')}
            control={
              <Select
                value={rules.dedup.onDuplicate}
                onValueChange={(d) =>
                  set((r) => ({ ...r, dedup: { ...r.dedup, onDuplicate: d as LibraryRules['dedup']['onDuplicate'] } }))
                }
              >
                <SelectTrigger className="w-full" aria-label={t('library.rulesDuplicates')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="draft">{t('library.status_draft')}</SelectItem>
                  <SelectItem value="skip">{t('library.rulesSkip')}</SelectItem>
                  <SelectItem value="replace">{t('library.rulesReplace')}</SelectItem>
                </SelectContent>
              </Select>
            }
          />
        </SettingsCard>

        <SettingsCard>
          <CardHeader>
            <CardTitle>{t('library.rulesSynonyms')}</CardTitle>
          </CardHeader>
          <CardRow
            controlWidth="lg"
            control={
              <Textarea
                variant="well"
                aria-label={t('library.rulesSynonyms')}
                value={synonyms}
                onChange={(e) => {
                  setOutcome(null)
                  setSynonyms(e.target.value)
                }}
              />
            }
          />
        </SettingsCard>
      </div>
      <aside
        className="mt-6 self-start rounded-card bg-fill p-4 text-body text-ink-2 lg:sticky lg:top-0 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-8"
        data-testid="rules-preview"
        aria-live="polite"
      >
        <p className="m-0 font-medium text-ink">{t('library.rulesWhatChanges')}</p>
        {previewFailed ? (
          <FailureLine className="mt-2">{t('library.rulesPreviewFailed')}</FailureLine>
        ) : preview && baseline ? (
          <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0">
            <li>{t('library.rulesFamiliesDelta', { before: baseline.families, after: preview.families })}</li>
            <li>{t('library.rulesVariantsDelta', { before: baseline.variants, after: preview.variants })}</li>
            <li>
              {t('library.rulesIgnoredDelta', { before: baseline.ignored.length, after: preview.ignored.length })}
            </li>
          </ul>
        ) : (
          <p className="m-0 mt-1 text-caption text-ink-2">{t('library.rulesEditToPreview')}</p>
        )}
      </aside>
      <div className="mt-6 flex flex-wrap items-center gap-3 pb-1">
        <Button variant="primary" disabled={!parsed.ok || saving} onClick={() => void save()}>
          {t('library.save')}
        </Button>
        {outcome === 'saved' && (
          <span role="status" className="text-caption text-ok">
            {t('library.rulesSaved')}
          </span>
        )}
        {outcome === 'failed' && <FailureLine>{t('library.rulesSaveFailed')}</FailureLine>}
      </div>
    </div>
  )
}
