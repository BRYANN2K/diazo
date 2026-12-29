import * as React from 'react'
import { authClient } from '../lib/auth'
import { navigate } from '../App'
import { useMe } from '../lib/me'
import { isDesktopShell } from '../lib/shell'
import { isTheme, useTheme } from '../lib/theme'
import { useT } from '../lib/i18n'
import { avatarUrl } from '../../shared/avatar'
import { themeOptions } from './ThemePicker'
import { Badge } from './ui/badge'
import { Avatar } from './ui/avatar'
import { IconButton } from './ui/icon-button'
import { Pressable } from './ui/pressable'
import { PersonRow } from './ui/list'
import {
  DropdownMenu,
  DropdownMenuCaption,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { DesktopIcon, HelpIcon, LogOutIcon, SettingsIcon, ShieldIcon, WebIcon } from './ui/icons'
import { DOWNLOAD_URL, HELP_URL, WEBSITE_URL } from '../lib/siteLinks'
import { unsentCount } from '../lib/keptComments'
import { logOut } from '../lib/logOut'
import { useStore } from '../lib/store'
import { useIsMobile } from '../hooks/use-mobile'
import { ConfirmDialog } from './ui/alert-dialog'

/** The account menu the signed-in shell repeats on every page: in the rail
 *  and in the settings header. It lives here so they cannot drift apart. */

export function AccountMenu({
  face = false,
  side,
  align,
  children,
}: {
  /** the smaller face the slim rail wears, inside a round icon button */
  face?: boolean
  side?: React.ComponentProps<typeof DropdownMenuContent>['side']
  align?: React.ComponentProps<typeof DropdownMenuContent>['align']
  /** the shell's own rows (the app rail's integrations and agents), after the links */
  children?: React.ReactNode
} = {}) {
  const { data: session } = authClient.useSession()
  const me = useMe(session?.user.id)
  const { theme, setTheme } = useTheme()
  const t = useT()
  const name = session?.user.name ?? ''
  const image = avatarUrl(session?.user.image)
  const isPhone = useIsMobile()
  /* how many comments one would lose, while one is asked */
  const [leaving, setLeaving] = React.useState(0)
  const [isAsked, setAsked] = React.useState(false)

  async function leave() {
    if (session && !(await logOut(session.user.id))) useStore.getState().pushNotice(t('shell.logOutFailed'))
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {face ? (
            <IconButton
              aria-label={t('shell.account')}
              title={name}
              className="rounded-full hover:bg-transparent data-[state=open]:ring-2 data-[state=open]:ring-ink-faint md:size-[30px]"
            >
              <Avatar name={name} image={image} who="you" size={30} className="shadow-none" />
            </IconButton>
          ) : (
            <Pressable
              aria-label={t('shell.account')}
              title={name}
              layout="inline"
              focus="ring"
              className="flex-none rounded-full"
            >
              <Avatar name={name} image={image} who="you" size={34} className="shadow-none" />
            </Pressable>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent side={side} align={align} width="lg">
          <DropdownMenuLabel className="px-2.5 pb-2.5 pt-2">
            <PersonRow
              avatar={<Avatar name={name} image={image} who="you" size={32} className="shadow-none" />}
              name={name}
              detail={me?.email ?? session?.user.email}
            />
          </DropdownMenuLabel>
          {/* the plan is a workspace thing; this line says which side of it the
            account is on — a member of a live paid workspace is on Team */}
          <div className="mx-2.5 mb-2 flex items-center gap-[7px] text-caption text-ink-soft">
            {me?.plan === 'team' ? (
              <>
                <Badge tone="accent">team</Badge> {t('shell.teamPlan')}
              </>
            ) : (
              <>
                <Badge>free</Badge> {t('shell.personalPlan')}
              </>
            )}
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => navigate('/settings')}>
            <SettingsIcon size="rail" /> {t('shell.settings')}
          </DropdownMenuItem>
          {me?.admin && (
            <DropdownMenuItem onSelect={() => navigate('/admin')}>
              <ShieldIcon size="rail" /> {t('shell.admin')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem asChild>
            <a href={HELP_URL} target="_blank" rel="noopener noreferrer">
              <HelpIcon size="rail" /> {t('shell.helpDocs')}
            </a>
          </DropdownMenuItem>
          {/* new tabs, which the desktop shell hands to the system browser
            (initDesktopShell); the desktop app has nothing to download */}
          {!isDesktopShell() && (
            <DropdownMenuItem asChild>
              <a href={DOWNLOAD_URL} target="_blank" rel="noopener noreferrer">
                <DesktopIcon size="rail" /> {t('shell.desktopApp')}
              </a>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem asChild>
            <a href={WEBSITE_URL} target="_blank" rel="noopener noreferrer">
              <WebIcon size="rail" /> {t('shell.website')}
            </a>
          </DropdownMenuItem>
          {children}
          <DropdownMenuSeparator />
          {/* the theme is one click from every page; picking one keeps the menu
            open so the change can be seen, and judged, before it closes */}
          <DropdownMenuCaption>{t('shell.appearance')}</DropdownMenuCaption>
          <DropdownMenuRadioGroup value={theme} onValueChange={(next) => isTheme(next) && setTheme(next)}>
            {themeOptions.map(({ value, label, Icon }) => (
              <DropdownMenuRadioItem key={value} value={value} onSelect={(e) => e.preventDefault()}>
                <Icon size="rail" /> {t(label)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            tone="danger"
            onSelect={() => {
              const count = unsentCount()
              if (!count) return void leave()
              setLeaving(count)
              setAsked(true)
            }}
          >
            <LogOutIcon size="rail" /> {t('shell.logOut')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={isAsked}
        onOpenChange={setAsked}
        title={t('shell.logOut')}
        description={t(isPhone ? 'shell.logOutUnsentPhone' : 'shell.logOutUnsent', { count: leaving })}
        cancelLabel={t('shell.logOutStay')}
        confirmLabel={t('shell.logOut')}
        destructive
        onConfirm={() => void leave()}
      />
    </>
  )
}
