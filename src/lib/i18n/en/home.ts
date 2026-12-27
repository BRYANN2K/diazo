/** Home: the hero and composer, the canvas list, the workspace dialogs and the agent allowance. */
export const home = {
  /* header */
  import: 'Import',
  newCanvas: 'New canvas',
  newShort: 'New',
  hidePromptBox: 'Hide Prompt Box',
  hidePromptBoxTitle: 'Hide Prompt Box?',
  hidePromptBoxLede:
    'This removes the prompt box from your home dashboard. You can turn it back on anytime in Settings, under General.',

  /* failures and toasts */
  createCanvasFailed: 'Couldn’t create the canvas',
  startCanvasFailed: 'Couldn’t start the canvas',
  startImportFailed: 'Couldn’t start the import',
  briefNotQueued: 'The brief didn’t queue — try sending it again',
  duplicateFailed: 'Couldn’t duplicate canvas',
  shareFailed: 'Couldn’t open sharing',
  linkCopied: 'Canvas link copied',
  movedTo: 'Moved to {name}',
  movedToFallback: 'the workspace',
  movedToPersonal: 'Moved to Personal',

  /* upgrade reasons */
  reasonAddCanvas: 'Adding a canvas to a workspace needs a Team plan.',
  reasonMoveCanvas: 'Moving a canvas into a workspace needs a Team plan.',
  reasonWorkspaceReady: '"{name}" is ready — pick a plan to start using it.',

  /* scopes */
  ownedByMe: 'Owned by me',
  sharedWithMe: 'Shared with me',
  allCanvases: 'All canvases',

  /* a workspace without a plan */
  noPlanTitle: '{name} has no plan yet.',
  noPlanAskOwner: 'Ask the owner to choose one — until then no canvases can be added here.',
  noPlanChoose: 'Choose a Team plan to add canvases and invite your team.',
  choosePlan: 'Choose a plan',

  /* list header */
  sortAria: 'Sort: {label}',
  sortUpdated: 'Last edited',
  sortName: 'Name',
  sortCreated: 'Newest',
  viewAria: 'View',
  gridView: 'Grid view',
  listView: 'List view',

  /* list body */
  emptyTitle: 'Start your first canvas',
  emptyDescription: 'Describe a screen above and the Diazo Agent drafts it, or start from a blank canvas.',
  nothingHere: 'Nothing here yet — try another scope.',
  frames: { one: '{count} frame', other: '{count} frames' },

  /* delete */
  deleteTitle: 'Delete “{name}”?',
  deleteFallbackName: 'canvas',
  deleteDescription: 'This permanently deletes the canvas and everything in it. This can’t be undone.',
  deleteConfirm: 'Delete canvas',

  /* tile meta */
  claimTitle: 'This canvas predates accounts and is visible to everyone. Claim it to make it yours.',
  claimBadge: 'unclaimed — make mine',
  sharedByTitle: 'You were invited to collaborate on this canvas',
  sharedBy: 'Shared by {name}',
  edited: 'Edited {time}',
  inWorkspace: 'In the {workspace} workspace',

  /* canvas actions */
  actionsFor: 'Actions for {name}',
  share: 'Share',
  duplicating: 'Duplicating…',
  duplicate: 'Duplicate',
  move: 'Move…',
  moveToWorkspace: 'Move to workspace…',

  /* hero: the composer */
  chipAutomation: 'Run an automation',
  chipAgents: 'Connect your agents',
  chipImport: 'Import a design',
  chipIntegrations: 'Explore integrations',
  chipTemplates: 'Explore templates',
  composerAria: 'Ask Diazo what to design',
  attachTitle: 'Attach a design to start from',
  addAria: 'Add to the brief',
  draftsAria: 'Drafts per prompt: {count}',
  drafts: { one: '{count} draft', other: '{count} drafts' },
  draftsCaption: 'Drafts per prompt',
  draftsDescription: { one: 'One take on the brief', other: '{count} takes, side by side, to pick from' },
  create: 'Create',
  dictate: 'Dictate',
  dictateStop: 'Stop dictation',
  dictateDenied: 'Diazo could not use the microphone ({error}).',
  connectDesigns: 'Connect your existing designs',
  connectDesignsHint: 'Figma, GitHub, Canva and Photoshop',
  /* the ghost suggestion typed inside the empty composer; Tab takes it */
  suggest1: 'Pricing page with a yearly toggle',
  suggest2: 'Three-step signup for a mobile app',
  suggest3: 'Landing page for a coffee roaster',
  suggest4: 'Analytics dashboard on a phone',
  tabKey: 'Tab',
  ghostDescription: 'Suggestion: {text}. Press Tab to use it, or the down arrow for more.',
  suggestionsCaption: 'Suggestions',
  commandsCaption: 'Commands',

  /* recent */
  recent: 'Recent',
  scopeAria: 'Show',
  scopeAll: 'All',
  agentMarker: 'agent',
  agentsHere: 'Agents on this canvas: {names}',

  /* agent allowance */
  meterGeminiCloud: 'Diazo Agent on your Gemini cloud connection',
  meterClaudeLocal: 'Diazo Agent on your local Claude CLI',
  meterDevinLocal: 'Diazo Agent on your local Devin CLI',
  meterGrokLocal: 'Diazo Agent on your local Grok CLI',
  meterChatgpt: 'Diazo Agent on your ChatGPT',
  meterProviderKey: 'Diazo Agent on your {provider} key',
  meterCustomProvider: 'Diazo Agent on {provider}',
  meterCustomProviderUnnamed: 'Diazo Agent on your custom provider',
  meterNoFreeTier: 'Connect a plan in Settings to use the Diazo Agent',
  meterUsedUp: 'Free Diazo Agent tasks used up — connect ChatGPT to continue',
  meterUsedUpLine: 'free Diazo Agent tasks used up — connect ChatGPT to continue',
  meterLeft: {
    one: '{left} of {count} free Diazo Agent task left',
    other: '{left} of {count} free Diazo Agent tasks left',
  },
  wallUsedUpTitle: 'Your free Diazo Agent tasks are used up',
  wallConnectTitle: 'Connect a plan to use the Diazo Agent',
  wallUsedUpBefore: 'Those were on the house. Connect your',
  wallUsedUpBold: 'ChatGPT subscription',
  wallUsedUpAfter:
    'and the Diazo Agent keeps working exactly as it does now — same canvas, same agent, running on your plan instead of ours.',
  wallConnectBefore: 'The Diazo Agent designs on your canvases using a subscription you already have. Connect',
  wallConnectAfter: 'once and every task runs on your plan — nothing metered, no separate bill.',
  wallConnectButton: 'Connect your plan',
  wallMcp:
    'Prefer to drive the canvas yourself from Claude Code, Codex, or another MCP client? That agent designs as you prompt it — queued tasks stay with the Diazo Agent.',
  wallMcpLink: 'See how to connect it',

  /* create a workspace */
  nameWorkspace: 'Name your workspace',
  createWorkspaceLede:
    'A workspace is your team’s shared home: everyone in it can open every canvas inside. You can move existing canvases in afterwards.',
  workspaceNameAria: 'Workspace name',
  creating: 'Creating…',
  createWorkspace: 'Create workspace',
  createWorkspaceFailed: 'Couldn’t create the workspace',

  /* the upgrade wall */
  upgradePrice: 'Team plan · {price} per seat per month',
  plansFor: 'Plans for {name}',
  unlock: 'Unlock {name}',
  plans: 'Plans',
  upgradeDefaultReason: 'Shared workspaces are the paid part of Diazo.',
  upgradeLede:
    'Everyone in a workspace opens every canvas in it — no per-canvas invites, no links to pass around. Seats are billed as people join and refunded as they leave.',
  billingOff: 'Billing isn’t set up on this server, so workspaces are included. Nothing to buy — go make one.',
  monthly: 'Monthly',
  yearly: 'Yearly',
  yearlyPrice: '{perMonth} a seat a month, billed {perYear} a year',
  monthlyPrice: '{price} a seat, billed monthly',
  seats: { one: '{count} seat × {price}', other: '{count} seats × {price}' },
  totalPerMonth: '= {total} per month',
  totalPerYear: '= {total} per year',
  alreadyOnTeam: ' — already on Team; manage it from Billing.',
  countingSeats: 'Counting seats…',
  plansLoadFailed: 'Could not load the plans of this workspace.',
  stripeNote: 'You’ll set up payment on Stripe’s secure checkout. Cancel any time from the billing portal.',
  askOwnerBefore: 'Ask',
  askOwnerAfter: 'to choose a plan — the owner holds the billing.',
  workspaceOwnerFallback: 'the workspace owner',
  openingStripe: 'Opening Stripe…',
  continueCheckout: 'Continue to checkout',
  checkoutFailed: 'Couldn’t start checkout',
  planAlready: 'This workspace already has a plan. Manage it from Billing.',
  needMore: 'Need invoicing, SSO or a bigger team?',
  talkToUs: 'Talk to us',
  needMoreEnd: '.',
  receipts: 'Receipts go to {email}.',
  popular: 'Popular',
  current: 'Current',
  letsTalk: 'Let’s talk',
  perSeatMonth: '/ seat / month',
  billedYearly: 'billed {price} a seat yearly',
  contactUs: 'Contact us',
  /* what each plan is; the English says what shared/billing.ts says */
  personalTagline: 'For you and your agents.',
  personalCanvases: 'Unlimited personal canvases',
  personalCollaborators: 'Invite collaborators per canvas',
  personalAgents: 'AI agents over MCP and the Diazo Agent',
  personalGallery: 'Community gallery, imports, design memory',
  teamTagline: 'A shared workspace for your whole org.',
  teamWorkspaces: 'Shared workspaces — every member opens every canvas',
  teamRoles: 'Roles: owner, admin, member',
  teamInvites: 'Invite by email, seats billed as people join',
  teamMoves: 'Move canvases between personal and workspace',
  teamEverything: 'Everything in Personal',
  enterpriseName: 'Enterprise',
  enterpriseTagline: 'Self-host it, or let us run it for you.',
  enterpriseSignIn: 'SSO (OIDC), Google and Microsoft sign-in',
  enterpriseSupport: 'Dedicated support',
  enterpriseTerms: 'Custom terms and invoicing',

  /* move a canvas */
  moveTitle: 'Move “{name}”',
  moveLede:
    'A canvas in a workspace is open to everyone in it. Move it back to Personal and only you and the people you invited keep access.',
  destinationAria: 'Destination',
  personalOption: 'Personal — just you and invitees',
  needsPlanSuffix: ' (needs a plan)',
  targetNoPlan: '{name} has no plan yet — you’ll be asked to choose one.',
  moving: 'Moving…',
  moveCanvas: 'Move canvas',
  moveFailed: 'Couldn’t move the canvas',
} as const
