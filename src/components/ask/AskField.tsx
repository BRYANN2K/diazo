import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { MAX_CHAT_TEXT_CHARS } from '../../../shared/chat'
import type { Run } from '../../../shared/runs'
import { autosize } from '../../lib/agentUi'
import { askSelection, selectionKey, selectionName, type AskSelection } from '../../lib/askContext'
import { IMAGE_TYPES } from '../../lib/askExtras'
import {
  attachImages,
  dropAskSelection,
  dropAskTarget,
  dropAttachment,
  pickAskTarget,
  sendAsk,
  showAskThread,
  useAskField,
} from '../../lib/askField'
import { showPast } from '../../lib/askOpen'
import { useT } from '../../lib/i18n'
import { isComposingEnter } from '../../lib/keys'
import { showRuns } from '../../lib/runsView'
import { hasNoConnection } from '../../lib/connection'
import { canEditOpenCanvas, useStore } from '../../lib/store'
import { phoneLayout } from '@/hooks/use-mobile'
import { useResolvedPick } from '@/hooks/use-model-pick'
import { cn } from '@/lib/utils'
import { DuelDialog } from '../DuelDialog'
import { LayerKindIcon } from '../LayerKindIcon'
import { ModelPicker } from '../ModelPicker'
import { SkillModal } from '../SkillModal'
import { meterText, type Allowance } from '../TeamAllowance'
import { OnlineButton } from '../OnlineButton'
import { AttachmentIcon, FrameIcon, MicIcon } from '../ui/icons'
import { IconButton } from '../ui/icon-button'
import { Input } from '../ui/input'
import { Note } from '../ui/note'
import { Textarea, composerTextClass } from '../ui/textarea'
import { useAskDictation } from './AskDictation'
import { useActEntries, usePointEntries } from './askEntries'
import { AskPlus } from './AskPlus'
import { AskChip, AskHostContext, ExtraChips, FIELD_CHIP } from './AskParts'
import { useAskMenu } from './useAskMenu'

/** The field grows with the draft up to this many lines, then scrolls. */
const MAX_LINES = 8
/** A request for the keyboard older than this is not for a field that mounts now. */
const FOCUS_REQUEST_TTL_MS = 2000
/** the microphone while it listens, here and in a phone's bar; still for who asked for less motion */
export const MIC_PULSE = 'animate-[status-pulse_1.6s_ease-in-out_infinite]'

/**
 * The one field of Ask (mockup 06): a question, a change, a new screen, the
 * answer to what the agent asked. What is selected on the canvas attaches
 * itself as a chip; `@` points at a frame or a page, `/` names a skill or runs
 * an action. A person who cannot edit writes to the room with it.
 */
export function AskField({
  canvasId,
  allowance,
  waiting,
  onConnect,
}: {
  canvasId: string
  allowance: Allowance | null
  /** the ask of this conversation that waits on the person */
  waiting: { run: Run; plan: boolean } | undefined
  /** opens Connect AI (an editor's only) */
  onConnect?: () => void
}) {
  const t = useT()
  const canEdit = useStore(canEditOpenCanvas)
  const text = useStore((s) => s.composerDrafts[canvasId] ?? '')
  const setDraft = useStore((s) => s.setComposerDraft)
  const hydrateDraft = useStore((s) => s.hydrateComposerDraft)
  const focusAt = useStore((s) => s.composerFocusAt)
  /* this canvas's send only: another one's outcome is not ours to show */
  const send = useStore((s) => (s.composerSend?.canvasId === canvasId ? s.composerSend : null))
  const busy = send?.status === 'busy'
  const { threadId, picks, attachError } = useAskField()
  const model = useResolvedPick()
  const selection = useFieldSelection()
  const dictation = useAskDictation()
  /* a phone has Talk, in its bar */
  const inSheet = useContext(AskHostContext).in === 'sheet'
  const hasMic = !inSheet && canEdit && dictation.supported
  const [duel, setDuel] = useState(false)
  const [newSkill, setNewSkill] = useState(false)
  const boxRef = useRef<HTMLFormElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  /* a draft parked before a reload rejoins the field before paint */
  useLayoutEffect(() => {
    hydrateDraft(canvasId)
  }, [canvasId, hydrateDraft])
  useLayoutEffect(() => {
    if (inputRef.current) autosize(inputRef.current, MAX_LINES)
  }, [text])
  /* the words wrap elsewhere once the column is dragged, and there is nothing to
     measure while another tab hides the field */
  useEffect(() => {
    const box = boxRef.current
    if (!box || typeof ResizeObserver === 'undefined') return
    let width = box.clientWidth
    const watch = new ResizeObserver(() => {
      if (box.clientWidth === width) return
      width = box.clientWidth
      if (inputRef.current) autosize(inputRef.current, MAX_LINES)
    })
    watch.observe(box)
    return () => watch.disconnect()
  }, [])
  useEffect(() => {
    if (!focusAt || Date.now() - focusAt >= FOCUS_REQUEST_TTL_MS) return
    inputRef.current?.focus()
    /* answered: a field that mounts right after, as the column closes and
       opens, leaves the keyboard where it is */
    if (document.activeElement === inputRef.current) useStore.setState({ composerFocusAt: 0 })
  }, [focusAt])

  const points = usePointEntries(picks, pickAskTarget)
  const starts = {
    onAttach: () => fileRef.current?.click(),
    onPast: showPast,
    onDuel: () => setDuel(true),
    onConnect,
  }
  const acts = useActEntries({
    ...starts,
    canEdit,
    inSheet,
    onNewSkill: () => setNewSkill(true),
    onNewThread: threadId ? () => showAskThread(null) : undefined,
  })
  const menu = useAskMenu({
    value: text,
    onChange: (next) => setDraft(canvasId, next),
    fieldRef: inputRef,
    points,
    acts,
    foot: inSheet ? undefined : t('ask.listFoot'),
  })

  function submit() {
    const clean = text.trim()
    if (busy || hasNoConnection()) return
    if (!clean) return inputRef.current?.focus()
    /* a word that comes late is not for the empty field, nor for the next request */
    dictation.cut()
    void sendAsk({ canvasId, text: clean, selection, answers: !!waiting, allowance })
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (menu.onKeyDown(e)) return
    /* in the column, Esc leaves the field and what is picked stays in it */
    if (e.key === 'Escape' && selection && phoneLayout()) {
      e.preventDefault()
      dropAskSelection(selectionKey(selection))
      return
    }
    if (e.key === 'Enter' && !e.shiftKey && !isComposingEnter(e)) {
      e.preventDefault()
      submit()
    }
  }

  const list = t(inSheet ? 'ask.listOfActions' : 'ask.listOfSkills')
  const placeholder = !canEdit
    ? t('ask.placeholderRoom')
    : hasMic && dictation.listening
      ? t('editor.talkListening')
      : waiting
        ? t(waiting.plan ? 'ask.placeholderPlan' : 'ask.placeholderAnswer', { list })
        : t(threadId ? 'ask.placeholderReply' : 'ask.placeholderNew', { list })
  const error = attachError ?? (send?.status === 'error' ? send.message : null)
  const meter = canEdit ? meterText(allowance, t, model?.pick.provider, model?.runner.name) : null

  return (
    <div className="flex flex-none flex-col px-3.5 pt-3 pb-3.5 in-data-right-column:px-2.5 in-data-right-column:pb-2.5">
      {error && (
        <Note tone="error" size="sm" className="mx-1 mb-2 self-start">
          {error}
        </Note>
      )}
      <form
        ref={boxRef}
        data-ask-field=""
        className="relative cursor-text rounded-card bg-fill shadow-field transition-shadow duration-fast focus-within:shadow-field-focus"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
        onMouseDown={(e) => {
          /* the whole box is the field, not only its line of text; a press in the menu of "+" comes up here too */
          if (!(e.target instanceof Element) || !e.currentTarget.contains(e.target)) return
          if (e.target.closest('button, textarea, input, [role="listbox"]')) return
          e.preventDefault()
          inputRef.current?.focus()
        }}
      >
        {menu.list}
        {/* in the column the placeholder may take a second line, and the field grows with it */}
        <div className="relative px-3.5 pt-3 pb-1.5 in-data-right-column:grid in-data-right-column:px-2.5 in-data-right-column:*:col-start-1 in-data-right-column:*:row-start-1">
          <Textarea
            ref={inputRef}
            variant="bare"
            rows={1}
            maxLength={MAX_CHAT_TEXT_CHARS}
            aria-label={t(canEdit ? 'ask.label' : 'ask.labelRoom')}
            /* drawn over the field in its place, for the key in it */
            placeholder={placeholder}
            className={cn(
              'block placeholder:text-transparent in-data-right-column:placeholder:whitespace-nowrap',
              composerTextClass,
            )}
            value={text}
            onKeyDown={onKeyDown}
            onChange={(e) => {
              setDraft(canvasId, e.target.value)
              menu.onCaret(e)
            }}
            onPaste={(e) => {
              const files = [...(e.clipboardData?.files ?? [])].filter((file) => file.type.startsWith('image/'))
              if (!files.length || !canEdit) return
              e.preventDefault()
              if (!busy) attachImages(files)
            }}
            {...menu.fieldProps}
          />
          {!text && <Placeholder text={placeholder} />}
        </div>
        {/* in the column, what it points at has a line of its own */}
        <div className="flex items-end gap-1.5 px-2 pt-1.5 pb-2 in-data-right-column:flex-wrap">
          {canEdit && (
            <>
              <Input
                ref={fileRef}
                type="file"
                accept={IMAGE_TYPES}
                multiple
                hidden
                tabIndex={-1}
                onChange={(e) => {
                  attachImages(e.target.files ?? [])
                  e.target.value = '' // the same file can be picked again once removed
                }}
              />
              {inSheet ? (
                <IconButton
                  aria-label={t('ask.attach')}
                  disabled={busy}
                  className="mb-px"
                  onClick={() => fileRef.current?.click()}
                >
                  <AttachmentIcon className="size-4" />
                </IconButton>
              ) : (
                <AskPlus starts={starts} fieldRef={inputRef} onSign={menu.openList} disabled={busy} />
              )}
            </>
          )}
          <FieldChips selection={selection} busy={busy} />
          <span className="ml-auto flex min-w-0 flex-none items-center in-data-right-column:flex-1 in-data-right-column:flex-wrap in-data-right-column:justify-end in-data-right-column:gap-y-1">
            {canEdit && <ModelPicker disabled={busy} over={boxRef} onCompare={() => setDuel(true)} />}
            {/* short of room, the two go on the second line together */}
            <span className="flex flex-none items-center">
              {hasMic && (
                <IconButton
                  data-ask-mic=""
                  aria-label={t('ask.dictate')}
                  title={t(dictation.listening ? 'editor.talkStop' : 'ask.dictate')}
                  on={dictation.listening}
                  aria-pressed={dictation.listening}
                  onClick={(e) => {
                    dictation.toggle()
                    /* pressed with a pointer, one goes on in the field; a key stays on its button */
                    if (e.detail > 0) inputRef.current?.focus()
                  }}
                >
                  <MicIcon className={cn('size-4', dictation.listening && MIC_PULSE)} />
                </IconButton>
              )}
              <OnlineButton
                tip={meter ?? t('ask.sendHint')}
                tipAlign="end"
                variant="action"
                type="submit"
                data-composer-send=""
                disabled={busy}
                className={cn('ml-1.5 px-3.5', busy && 'disabled:text-ink-2')}
              >
                {t(busy ? 'ask.sending' : 'ask.send')}
              </OnlineButton>
            </span>
          </span>
        </div>
      </form>
      {newSkill && (
        <SkillModal
          canvasId={canvasId}
          name={null}
          onClose={() => {
            setNewSkill(false)
            useStore.getState().requestComposerFocus()
          }}
        />
      )}
      {duel && (
        <DuelDialog
          canvasId={canvasId}
          brief={text}
          onClose={() => {
            setDuel(false)
            /* once it started, its runs are in place of the field */
            if (!inSheet && useStore.getState().askView === 'ask') useStore.getState().requestComposerFocus()
          }}
          onStarted={() => {
            dictation.cut()
            setDraft(canvasId, '')
            showRuns(canvasId)
          }}
        />
      )}
    </div>
  )
}

/** The field's placeholder, its "/" set as the key it is. */
function Placeholder({ text }: { text: string }) {
  const [before, after] = text.split('/')
  return (
    <span
      aria-hidden
      data-ask-placeholder=""
      className={cn(
        'pointer-events-none absolute inset-x-3.5 top-3 truncate text-ink-3 in-data-right-column:static in-data-right-column:whitespace-normal',
        composerTextClass,
      )}
    >
      {before}
      {after !== undefined && (
        <>
          <span className="text-caption text-ink-2">/</span>
          {after}
        </>
      )}
    </span>
  )
}

/* ---- what it points at ---- */

/** The canvas selection as the field attaches it, unless it was taken off or
 *  is already named among the picks. */
function useFieldSelection(): AskSelection | undefined {
  const frames = useStore((s) => s.canvas?.frames)
  const selectedIds = useStore((s) => s.selectedIds)
  const selectedElement = useStore((s) => s.selectedElement)
  const components = useStore((s) => s.canvas?.components)
  const dismissed = useAskField((s) => s.dismissed)
  const picks = useAskField((s) => s.picks)
  const selection = useMemo(
    () => askSelection({ frames: frames ?? [], selectedIds, selectedElement, components }),
    [frames, selectedIds, selectedElement, components],
  )
  if (!selection || selectionKey(selection) === dismissed) return undefined
  if (selection.kind === 'frames' && selection.frames.every(({ id }) => picks.some((pick) => pick.id === id)))
    return undefined
  return selection
}

/** The selection, then what else goes with the ask: one chip each, with its way off
 *  the field. */
function FieldChips({ selection, busy }: { selection: AskSelection | undefined; busy: boolean }) {
  const t = useT()
  const { picks, attachments } = useAskField()
  const name = selection && selectionName(selection, t)
  return (
    <span className="flex min-h-8 min-w-0 flex-wrap items-center gap-1.5 in-data-right-column:order-first in-data-right-column:min-h-0 in-data-right-column:basis-full in-data-right-column:empty:hidden">
      {selection && name && (
        <AskChip
          className={FIELD_CHIP}
          label={name}
          title={name}
          removeLabel={t('ask.remove', { name })}
          disabled={busy}
          onRemove={() => dropAskSelection(selectionKey(selection))}
          icon={
            selection.kind === 'element' ? (
              <LayerKindIcon kind={selection.layer} />
            ) : (
              <FrameIcon className="size-[13px]" />
            )
          }
        />
      )}
      <ExtraChips
        picks={picks}
        attachments={attachments}
        disabled={busy}
        onDropPick={dropAskTarget}
        onDropImage={dropAttachment}
      />
    </span>
  )
}
