import { EffortMenu, ModelMenu } from './ModelMenu'
import { useModelPick } from '@/hooks/use-model-pick'
import { useT } from '@/lib/i18n'
import { MenuButton } from './ui/menu-button'

/* 28px tall, the name alone in quiet mono */
const PILL = 'h-7 min-w-0 gap-1 rounded-pill px-2 font-mono text-caption text-ink-3 hover:bg-fill-2 hover:text-ink'

/**
 * Where the next task goes, in the foot of Home's composer: every connection
 * the person has — the Claude Plan on their desktop, their ChatGPT or API key
 * — as the model, and the effort its connection supports. The pick rides on
 * the card (this browser remembers it) and is independent of the Settings
 * default, which is what comments, @mentions and automations run on. With
 * nothing connected there is nothing to choose between, so the model says so
 * and links to Settings. The menus themselves are `ModelMenu` and
 * `EffortMenu`, shared with the duel; Ask has both in one (AskField).
 */
export function ModelPicker({ disabled = false }: { disabled?: boolean }) {
  const t = useT()
  const { runners, resolved, chooseModel, chooseEffort } = useModelPick()

  return (
    <>
      <ModelMenu
        runners={runners?.runners ?? null}
        value={resolved?.pick}
        onModel={chooseModel}
        trigger={(picked) => {
          const label = picked?.name ?? 'Diazo Agent'
          return (
            <MenuButton
              variant="quiet"
              disabled={disabled || !runners}
              aria-label={t('panels.modelAria', { label })}
              title={label}
              /* the one that gives way in a narrow foot: MenuButton is
                 flex-none, so it opts back into shrinking, down to a letter
                 and its chevron */
              className={`${PILL} min-w-[52px] flex-initial`}
            >
              <span className="truncate">{label}</span>
            </MenuButton>
          )
        }}
      />
      <EffortMenu
        runner={resolved?.runner}
        effort={resolved?.pick.effort}
        onEffort={chooseEffort}
        effortDefault
        trigger={(picked) => (
          <MenuButton
            variant="quiet"
            disabled={disabled || !runners}
            aria-label={t('panels.modelEffortAria', { label: picked.text })}
            title={picked.text}
            className={PILL}
          >
            <span className="truncate">{picked.text}</span>
          </MenuButton>
        )}
      />
    </>
  )
}
