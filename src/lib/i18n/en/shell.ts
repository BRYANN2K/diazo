/** The shell every page repeats: the account menu and the desktop app's update card. */
export const shell = {
  account: 'Account',
  teamPlan: 'Team plan',
  personalPlan: 'Personal plan',
  settings: 'Settings',
  admin: 'Admin',
  helpDocs: 'Help & docs',
  desktopApp: 'Get desktop app',
  website: 'Diazo website',
  appearance: 'Appearance',
  logOut: 'Log out',
  logOutUnsent: {
    one: '{count} comment is only on this computer. Logging out deletes it.',
    other: '{count} comments are only on this computer. Logging out deletes them.',
  },
  logOutUnsentPhone: {
    one: '{count} comment is only on this phone. Logging out deletes it.',
    other: '{count} comments are only on this phone. Logging out deletes them.',
  },
  logOutStay: 'Stay',
  logOutFailed: 'You are still logged in: the server did not answer.',
  updateTitle: 'Update available',
  updateBody: 'Diazo {version} is ready. Restart to apply the update.',
  updateAgentNote: 'Restarting stops an agent run in progress.',
  updateRestart: 'Restart to update',
  updateRestarting: 'Restarting…',
  updateLater: 'Not now',
} as const
