// Project-band.tsx: the band above the message box.
//
// WHAT IT SHOWS. One compact row with three things the owner asked for: which
// project this window is in (the repository's name, in plain text), what is
// waiting in the folder the session was opened in (files to commit,
// commits to push, an update for the plugin copy of the kit), and the buttons
// that act on it.
//
// WHY IT NEVER SLOWS A SESSION. Drawing reads values the session already
// holds and does no git, file or network work. The values are gathered in the
// background, and each part is written the moment it is known: the project's
// name first, then the repository, once the row has been looked at, and the
// plugin copy from a pass of its own, so a network that does not answer
// never holds the name or the counts back. A session nobody looks at
// runs no git at all. Every git command has a time limit. A command that
// fails or runs out of time leaves its part of the row empty: a count that
// cannot be read is never guessed.
//
// WHY EVERY HOOK FALLS THROUGH. This mod loads in every Claude Code session on
// the owner's computer, in projects with the kit and without it. A mistake in
// it must cost a missing row and nothing else, so every hook catches its own
// failures and hands the event on unchanged.
//
// WHO PRESSES. Only the owner. Nothing here presses a button on the owner's
// behalf, and nothing is pushed or pulled before the owner answers a question.
// The question is asked in the row itself. A separate dialog was tried first:
// a terminal narrower than 144 columns never showed it, and one opened from
// the keyboard could not be answered from the keyboard, because the keys stay
// with the row that was pressed.

import { clearTurnBlocks, turnBlocks } from './Turn-blocks'
import { atom, read, update } from 'claude-code'
import type { Elements, EngineInterface, On, RenderElement } from 'claude-code'

import type {
  ProjectBandAsk,
  ProjectBandBusy,
  ProjectBandFacts,
  ProjectBandOnline,
  ProjectBandRepo,
} from '../types/Mod-state'

const facts = atom({ plugin: 'project-os', key: 'bandFacts' } as const, null)
const ask = atom({ plugin: 'project-os', key: 'bandAsk' } as const, null)
const busy = atom({ plugin: 'project-os', key: 'bandBusy' } as const, {
  isPushing: false,
  isUpdating: false,
  sending: [],
})

// The engine lets one module put a single hook without a matcher on an event,
// and refuses to load the whole module on a second one. The other parts of
// this plugin hook the same events, so every hook here carries a matcher.
// The first two are passed by every session start and every end of a turn.
const EVERY_SESSION = { isInteractive: [true, false] } as const
const EVERY_TURN_END = { isAborted: [true, false] } as const
// Passed by every prompt, typed with or without the ask to wait its turn.
const EVERY_PROMPT = { wait: [true, false] } as const
// Every step of a turn carries its turn's id.
const EVERY_STEP = { turnId: /^/ } as const
// Every tool call names its tool.
const EVERY_TOOL = { tool: /^/ } as const
// Every measurement names at least one unit that moved.
const EVERY_MEASURE = { changed: ['context', 'rateLimits', 'cost'] } as const
// A conversation that takes the place of another in the same window: after
// /clear, a resume, a compaction or a fork. No session start comes with it.
const NEW_CONVERSATION = { source: ['clear', 'resume', 'compact', 'fork'] } as const

// The shortcuts a button exists for, in the order More lists them. A button
// appears only when the project's CLAUDE.md carries the phrase as a heading,
// so a project without the kit never gets a button that does nothing.
// Go commit and backup has no button (owner, 2026-11-04: take it off); its
// heading is still read whole, so it is never taken for Go commit.
// Update rule has none either (owner, 2026-11-05): the word means something
// only right after a rule change is proposed, and that reply asks for it,
// so it comes as an asked word then.
const SHORTCUTS = [
  'Go commit',
  'FAST MODE',
  'Go conversation',
  'Go backup',
  'Go audit',
  'Go update kit',
  // Update rule's name until 2026-10-20, listed for a project whose CLAUDE.md
  // still carries it, until its kit update brings the new name.
  'Go rule',
  'Go code review',
  'GO visual qa',
] as const
const MAIN_SHORTCUT = 'Go commit'
// The desktop app keeps a conversation ready before anyone asks for one, in
// a folder of its own under the Claude folder, and hands it over to the
// project the owner picked. Until his first message enters, that
// conversation has not started, and Claude Code lets a plugin neither write
// in the message box nor send: a fill is refused "until the session
// starts", and words the row submits never enter. Worse, they leave the
// waiting conversation busy, so the app cannot hand it over and throws it
// away, row and all (owner, 2026-12-21: "after a press the bar just
// disappears"; read off a record the row kept for two days). So until the first message the
// row offers no button that sends words, and shows no name for the waiting
// folder. The buttons come with the first message.
const WAITING_FOLDER = /[\\/]\.claude[\\/]spares[\\/][^\\/]+[\\/]?$/

function isWaitingFolder(folder: string): boolean {
  return WAITING_FOLDER.test(folder)
}
// The button that opens the list of the other shortcuts reads as a menu of
// three dots, one above the other (owner, 2026-10-04). A button's label is
// text, so the dots are the character for them; the app colors and sizes it
// as it does every label.
const MORE_LABEL = '\u22ee'
// The visual pass keeps the kit's heading as the words it sends, and reads
// "Go visual QA" on its button (owner, 2026-10-04).
const VISUAL_SHORTCUT = 'GO visual qa'
const VISUAL_LABEL = 'Go visual QA'
// Deep research is not a kit phrase but a command of Claude Code itself. Its
// button sits in the More list wherever this Claude Code offers the command,
// and a press runs it as /deep-research typed by the owner (2026-10-04).
// The kit's update reads "Update Kit" on its button (owner, 2026-10-04). A
// project installed from a kit older than the shortcut carries the kit but
// not the phrase, and could never ask for the update that would bring it. So
// the button shows wherever the project carries the kit's marker file, and
// where the phrase is missing a press sends the whole instruction instead.
const UPDATE_SHORTCUT = 'Go update kit'
// The button that closes the list of shortcuts reads X (owner, 2026-10-04; it
// read Back).
const CLOSE_LABEL = 'X'
const UPDATE_LABEL = 'Update Kit'
const UPDATE_BY_LINK =
  'Update this project to the newest ProjectOS kit: fetch https://github.com/rotem914/ProjectOS and follow the "Go update kit" steps in its CLAUDE.md.'
const KIT_VERSION_FILE = 'project-os/Kit-version.json'
const KIT_MARKERS = ['project-os/Hooks-settings.json', 'project-os/hooks-settings.json']
const RESEARCH_SHORTCUT = '/deep-research'
const RESEARCH_COMMAND = 'deep-research'
const RESEARCH_LABEL = 'Deep Research'
// Compact is a command of Claude Code too, and sits in the More list of every
// project that carries the kit, at all times (owner, 2026-11-04: a permanent
// Compact button there, after the one beside the fill was taken out the same
// day). A press runs it as /compact typed by the owner, and the row reads the
// fill again when it is done.
const COMPACT_SHORTCUT = '/compact'
const COMPACT_COMMAND = 'compact'
const COMPACT_LABEL = 'Compact'
// Fast mode sits beside Go commit in the row (owner, 2026-10-03). The kit's
// heading for it is the mode's name, the button reads shorter, and the words
// it sends are the ones that switch the mode on.
const FAST_SHORTCUT = 'FAST MODE'
const FAST_LABEL = 'Fast mode'
const FAST_SENT = 'FAST ON'
// While the mode is on the button names what a press does: it switches the
// mode off (owner, 2026-10-04; it first read "Fast on").
const FAST_ON_LABEL = 'Fast Off'
const FAST_OFF_SENT = 'FAST OFF'
// Go conversation (owner, 2026-11-12): replies leave the reply format until
// the owner says Conversations off. Its button waits behind the three dots.
// While the mode is on, the button that switches it off stands where Fast
// mode does in the row, in ordinary letters, and the list no longer offers
// the mode. A press sends the words the kit's shortcut answers to.
const CONVERSATION_SHORTCUT = 'Go conversation'
const CONVERSATION_OFF_LABEL = 'Conversations off'
const CONVERSATION_OFF_SENT = 'Conversations off'
// The backup's age is read from the newest ZIP in the project's backups
// folder, where the kit's backup puts it. The row says nothing of it: Go
// backup waits behind the three dots (owner, 2026-11-04: not in the row at
// all, only as the button in the menu). It was a button in the row from 30
// days old (2026-10-04), then the age in the row's words, until that day.
// A press on the quiet words takes them out of the row, and runs no backup:
// they come back when the backup is a day older, or in the next conversation
// (owner, 2026-10-04).
const BACKUP_SHORTCUT = 'Go backup'
const BACKUP_FOLDER = 'backups'
const BACKUP_BUTTON_DAYS = 30
const DAY_MS = 24 * 60 * 60_000

const REFRESH_MS = 60_000
// Five minutes, where it was thirty: after the owner pushes the kit he should
// not wait half an hour for the row to say so (2026-10-04).
const PLUGIN_CHECK_MS = 5 * 60_000
// The kit's own listing of heavy files walks the whole project, so it runs
// in a pass of its own, this far apart, and is given this long.
const HEAVY_CHECK_MS = 30 * 60_000
const HEAVY_RUN_MS = 60_000
// Where a project keeps the listing: the kit's place, then the older one.
const HEAVY_SCRIPTS = ['project-os/Find-heavy-files.mjs', 'scripts/Find-heavy-files.mjs']
const LOCAL_GIT_MS = 10_000
const NETWORK_GIT_MS = 15_000
const PUSH_MS = 120_000
const REPEAT_PRESS_MS = 1_500
// Words a press sent that have not entered this long after are waiting on a
// running reply, and the row says so once.
const SENDING_SAY_MS = 400
const LONG_TOAST_MS = 8_000

// Counting the files is the one question that can take long, in a very large
// project. After a count that ran out of time the next one waits this long,
// twice as long after each further one, and never longer than the last value.
const FILES_FIRST_WAIT_MS = 2 * 60_000
const FILES_LONGEST_WAIT_MS = 15 * 60_000
// How long the rest of a pass waits for the count before it writes what it
// already knows. The count follows when it lands.
const FILES_GRACE_MS = 1_500

// Whose the waiting files are (owner, 2026-11-12): a file is this
// conversation's when it was last written while one of this conversation's
// tools ran. Some disks keep a file's time as coarsely as two seconds, so a
// tool's time is taken that much wider at both ends.
const OWN_SLACK_MS = 2_000
// The tool times kept between two counts, at most: past it the two oldest
// that have ended are joined into one.
const OWN_TIMES_KEPT = 200
// How many waiting files one count asks the disk about, at most. With more
// than that to ask, nothing is said about whose they are.
const OWN_ASKED_AT_ONCE = 300
// What a conversation changed is kept between sessions under its own id, so
// a window closed and opened again still knows. A record nothing has
// touched for this long is cleared away.
const OWN_KEY = 'band.own:'
const OWN_KEPT_MS = 30 * DAY_MS
// A record longer than this is not kept: the store is small and shared by
// every window. Such a conversation is then met again as one already at work.
const OWN_KEPT_PATHS = 1_000
// Tools that write no file themselves and can take minutes: some hand the
// work to an agent, whose tools are heard on their own, and the others wait
// for the owner.
const NOT_WRITERS = new Set(['Agent', 'Task', 'Skill', 'AskUserQuestion', 'ExitPlanMode'])

// A yes this soon after its question is the second half of a double press.
// The question may be drawn right where the button was, so without this a
// double click on Push would ask and answer in one go.
const CONFIRM_GUARD_MS = 600
// A question nobody answers is taken back, so the row never stays stuck on it.
const ASK_KEEP_MS = 2 * 60_000

// A press on Push turns the button into OK, in place, and a press on OK
// pushes (owner, 2026-10-05: no second row to answer). OK stays this long,
// then the button is Push again, so a press much later cannot push.
const PUSH_ARM_MS = 5_000
// The button reads Approve (owner, 2026-10-05); the comments call it OK.
const PUSH_OK_LABEL = 'Approve'

// Claude Code refuses a stored value for as long as a row is being drawn. A
// write waits for the row's own drawing to end, but not for longer than this,
// and a write refused all the same is tried again after a short wait, a few
// times.
const DRAWING_WAIT_MS = 2_000
const WRITE_TRIES = 5
const WRITE_WAIT_MS = 30

// The terminal draws its own collapse mark over the last cells of the band.
// The row keeps clear of them there, so the mark never covers a button.
const TERMINAL_MARK_CELLS = 4
// How much more room a remote surface has than its cells say (see the row's
// drawing, where the budget is set).
const REMOTE_ROOM = 1.2
// Words cut to fewer cells than this say nothing, so they are left out.
const WORDS_MIN_CELLS = 8

// Where the answer of the last online check of the plugin copy is kept. The
// store outlives the session, so every window of one profile shares the one
// check per five minutes.
const PLUGIN_CHECK_KEY = 'band.pluginCheck'

// A missing sign-in must fail instead of waiting for an answer nobody can
// type: no prompt in a terminal, and no sign-in window from the credential
// manager.
const QUIET_GIT = { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }

// The longest name the label shows.
const LABEL_MAX = 24

const SHA = /^[0-9a-f]{40,64}$/

type Dollar = EngineInterface

// Every surface has these three elements, so one drawing serves them all.
// The mark before the name is a drawing, which the terminal cannot show: it
// is drawn only where the surface offers the element.
type Table = Pick<Elements['mobile'], 'Box' | 'Text' | 'Button'> & {
  Svg?: Elements['desktop']['Svg']
}

// The Rotem E mark: the light triangle on its blue tile, so it reads on a
// dark window and on a light one. One path, no nesting. The size, the tile's
// corners, the triangle's color and its 16% of air at each side are the
// owner's, set on a mock (2026-10-03).
const MARK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">' +
  '<rect width="64" height="64" rx="13" fill="#192685"/>' +
  '<path fill="#B8BEEA" fill-rule="evenodd" ' +
  'transform="translate(10.24 17.01) scale(0.888) translate(-62 -42)" ' +
  'd="M86.5,58.7a3.465,3.465,0,1,1,3.548-3.464A3.507,3.507,0,0,1,86.5,58.7ZM108.866,42H64.132a2.069,2.069,0,0,0-1.816,3.09L63.022,46.1l5.76,0.085L68.1,46.1l36.987,0.088L89.321,68.39,86.5,72.415,71.315,50.372H66.248l13.808,20.1L84.5,76.817a1.965,1.965,0,0,0,.366.491,2.271,2.271,0,0,0,3.28-.014,1.953,1.953,0,0,0,.348-0.469L106.056,51.7l4.627-6.607A2.07,2.07,0,0,0,108.866,42Z"/>' +
  '</svg>'
const MARK_ALT = 'Rotem E'
// The mark's side on screen, and the cells of the row it and its gap take.
const MARK_PIXELS = 25
const MARK_CELLS = 4

// All committed: a check mark in a dark disc, drawn just before Go commit in
// place of the words (owner, 2026-10-04; the drawing is his). The terminal
// has no drawing and keeps the words.
const CHECK_SVG =
  '<svg width="29" height="29" viewBox="0 0 29 29" fill="none" xmlns="http://www.w3.org/2000/svg">' +
  '<circle cx="14.5" cy="14.5" r="14.5" fill="#383838"/>' +
  '<path d="M9 15.6056L12.4434 19.4359C12.9079 19.9527 13.7449 19.8498 14.0705 19.236L19.5 9" ' +
  'stroke="#B3B4BC" stroke-width="2" stroke-linecap="round"/>' +
  '</svg>'
const CHECK_ALT = 'All committed'
// 20, so that it measures about 29 on the owner's screen, which is scaled up.
const CHECK_PIXELS = 20
const CHECK_CELLS = 3

// The server light: a dot before the percentage, green while the project's
// local address answers and grey while it does not (owner, 2026-10-04). The
// sizes and both colors are his. The terminal has no drawing and shows none.
// 6, so that it measures about 8 on the owner's screen, which is scaled up:
// he asked for 8, saw 11, and chose this (2026-10-04).
const SERVER_PIXELS = 6
const SERVER_CELLS = 2
const SERVER_UP_COLOR = '#2E9B24'
const SERVER_DOWN_COLOR = '#646464'
const SERVER_UP_ALT = 'Local server is running'
const SERVER_DOWN_ALT = 'Local server is not running'
// How long an address may take to answer before it counts as closed.
const SERVER_WAIT_MS = 2_000
// The address a project works at on this computer, as its CLAUDE.md states
// it. The line that names it "Local app URL" wins over any other mention.
const SERVER_NAMED = /local app url[^\n]*?(https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?)/i
const SERVER_ANY = /https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?/i

function serverDot(color: string): string {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8" viewBox="0 0 8 8">' +
    `<circle cx="4" cy="4" r="4" fill="${color}"/>` +
    '</svg>'
  )
}

/** The local address a CLAUDE.md names, or null when it names none. */
export function serverUrlIn(text: string): string | null {
  return (SERVER_NAMED.exec(text)?.[1] ?? SERVER_ANY.exec(text)?.[0] ?? null)
}

type GitAnswer = {
  /** The exit code; null when git could not be run or was stopped. */
  code: number | null
  out: string
  err: string
  isTimeout: boolean
  /** True when the answer was longer than the engine reads: it is not whole. */
  isCut: boolean
}

type PluginCheck = {
  dir: string
  checkedAt: number
  remoteHead: string | null
}

/** The repository without its count of files: all a press needs to know. */
type BranchPart = Omit<ProjectBandRepo, 'files' | 'others'>

/** A count of the waiting files, and how many of them another chat changed. */
type Counted = { files: number; others: number | null }

/** What the row shows before a count has landed. */
const NOT_COUNTED: { files: number | null; others: number | null } = { files: null, others: null }

/** When one of this conversation's tools ran; one still running has no end yet. */
type ToolTime = { from: number; to: number | null }

/** The waiting files this conversation changed, as git names them. */
type OwnFiles = { id: string; top: string; paths: Set<string> }

/** What a button does. A promise is handed back to the engine, which waits. */
type Acts = {
  shortcut: (phrase: string) => Promise<void>
  askPush: () => Promise<void>
  askUpdate: () => Promise<void>
  askMore: (phrases: string[], hasUpdate: boolean) => Promise<void>
  hideBackup: () => Promise<void>
  recheckHeavy: () => Promise<void>
  confirmPush: () => void
  confirmUpdate: () => void
  cancel: () => Promise<void>
}

/** What one drawing of the band is made from. */
type Look = {
  known: ProjectBandFacts
  state: ProjectBandBusy
  open: ProjectBandAsk | null
  /** The cells the row may fill. */
  columns: number
  /** The cells left free at the end of the row, for the terminal's own mark. */
  reserve: number
  /** True where a check mark stands in for the words "All committed". */
  isCheckDrawn: boolean
  /** When this drawing is made, for the time left on the ring's card. */
  now: number
}

type RowPlan = {
  /** The label's name, cut shorter when the row is very narrow. */
  name: string
  /** How full the conversation is, as the row reads it; empty when unknown. */
  fill: string
  /** The five-hour window, "S: 73%", drawn before the fill; empty when unknown. */
  session: string
  /** True from 80% full: the number is orange words and Compact follows it. */
  isFillHigh: boolean
  words: string
  /**
   * True when the words are longer than the room counted for them and the
   * layout is left to cut them: the row then stays on one line.
   */
  isWordsCut: boolean
  /** The count of heavy things, as the words of a button behind More; empty when none. */
  heavy: string
  hasCommit: boolean
  hasFast: boolean
  /** What the Fast button reads: the mode's state rides in it. */
  fastLabel: string
  /** The shortcut that button stands for: Go conversation while that mode is on. */
  fastPhrase: string
  /** The backup's age as quiet words a press hides; empty when not shown. */
  backupQuiet: string
  /** True once the newest backup is old enough to call for a new one. */
  isBackupDue: boolean
  hasUpdate: boolean
  more: string[]
  moreHasUpdate: boolean
}

// SMALL PURE HELPERS. Text in, text out: nothing here touches the session.

function firstLine(text: string): string {
  return (text.split(/\r?\n/)[0] ?? '').trim()
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = (value ?? '').trim()

  return trimmed === '' ? undefined : trimmed
}

function withoutTrailingSlash(path: string): string {
  return path.replace(/[\\/]+$/, '')
}

// A path is joined with the separator it already uses, so a Windows folder
// stays a Windows folder on screen.
function joinPath(dir: string, ...parts: string[]): string {
  const separator = dir.includes('\\') ? '\\' : '/'

  return [withoutTrailingSlash(dir), ...parts].join(separator)
}

function isSamePath(one: string, other: string): boolean {
  const plain = (path: string) =>
    withoutTrailingSlash(path).replace(/\\/g, '/').toLowerCase()

  return plain(one) === plain(other)
}

// True when a folder is the other folder itself, or sits anywhere inside it.
function isInside(folder: string, outer: string): boolean {
  const plain = (path: string) =>
    withoutTrailingSlash(path).replace(/\\/g, '/').toLowerCase()
  const inner = plain(folder)
  const around = plain(outer)

  return inner === around || inner.startsWith(`${around}/`)
}

// The last name in a path: the folder itself, without what it sits in.
function nameOf(path: string): string {
  return withoutTrailingSlash(path).split(/[\\/]/).pop() ?? ''
}

// The folder a path sits in. The root of a drive or of the disk keeps its
// separator, so it still names a folder.
function parentOf(path: string): string | null {
  const plain = withoutTrailingSlash(path)
  const cut = Math.max(plain.lastIndexOf('/'), plain.lastIndexOf('\\'))

  if (cut < 0) {
    return null
  }

  const parent = plain.slice(0, cut)

  return parent === '' || /^[A-Za-z]:$/.test(parent) ? plain.slice(0, cut + 1) : parent
}

// Where a path git named leads: itself when it is whole, under the home
// folder when it opens with a tilde, else under the folder git was asked in.
function placeOf(path: string, base: string, home: string | undefined): string | null {
  if (/^(?:[A-Za-z]:[\\/]|[\\/])/.test(path)) {
    return path
  }

  if (/^~[\\/]/.test(path)) {
    return home === undefined ? null : joinPath(home, path.slice(2))
  }

  return joinPath(base, path)
}

// How long the last reply took, as the line under the message box says it:
// whole seconds under a minute (`12s`), minutes and seconds from there
// (`2:36m`).
function replyTimeOf(durationMs: number): string {
  const seconds = Math.max(0, Math.round(durationMs / 1000))

  if (seconds < 60) {
    return `${seconds}s`
  }

  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}m`
}

function countOf(count: number, one: string): string {
  return `${count} ${count === 1 ? one : `${one}s`}`
}

// A name too long for the label is cut, and ends on the mark of a cut.
function cutToLabel(name: string): string {
  return name.length > LABEL_MAX ? `${name.slice(0, LABEL_MAX - 1)}\u{2026}` : name
}

// The repository's name as its online address spells it: the last part,
// without the .git ending. https://github.com/owner/Name.git and
// git@github.com:owner/Name.git both answer Name.
function repoNameIn(url: string): string | undefined {
  const plain = withoutTrailingSlash(url.trim()).replace(/\.git$/i, '')

  return nonEmpty(plain.split(/[\\/:]/).pop())
}

// What the label says: the project's name, in plain text, and nothing until
// it is known. The row first named the window's owner there, Personal or a
// client, on a colored label. The owner asked for the repository's name
// instead, with no box around it, in every window (2026-10-03).
function labelOf(known: ProjectBandFacts): string {
  return known.project ?? ''
}

// An address can carry a sign-in token (https://name:token@host/...). It must
// never reach the screen or a log.
function shownUrl(url: string): string {
  const parts = /^([a-z][a-z0-9+.-]*:\/\/)([^/@]*)@(.*)$/i.exec(url)

  if (parts === null) {
    return url
  }

  const [, scheme = '', signIn = '', rest = ''] = parts

  if (/^https?:/i.test(scheme)) {
    return `${scheme}${rest}`
  }

  return `${scheme}${signIn.split(':')[0] ?? ''}@${rest}`
}

function withoutSecrets(text: string): string {
  return text.replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@]*@/gi, '$1')
}

// What git said, in a few plain words the owner can act on. The full text
// goes to the debug log for whoever looks into it later.
function reasonOf(said: string): string {
  const rules: readonly [RegExp, string][] = [
    [
      /could not read (username|password)|authentication failed|terminal prompts disabled|interactivity has been disabled|permission denied|permission to \S+ denied|returned error: 40[13]|logon failed|invalid credentials/i,
      'sign-in is missing',
    ],
    [
      /non-fast-forward|fetch first|updates were rejected|\[rejected\]/i,
      'the online copy has newer work',
    ],
    [
      /protected branch|gh006|pre-receive hook declined|remote rejected/i,
      'the online copy refused it',
    ],
    [
      /repository not found|does not appear to be a git repository|returned error: 404/i,
      'the online copy was not found',
    ],
    [
      /could not resolve host|failed to connect|connection timed out|network is unreachable|could not read from remote repository|unable to access|connection reset/i,
      'no connection to the online copy',
    ],
    [
      /not possible to fast-forward|diverg/i,
      'this copy has changes of its own',
    ],
    [
      /would be overwritten|commit your changes or stash/i,
      'this copy has unsaved changes',
    ],
    [/no tracking information/i, 'this copy does not know where to update from'],
    [/index\.lock|\.lock': file exists|another git process/i, 'git is busy with something else'],
  ]

  for (const [pattern, words] of rules) {
    if (pattern.test(said)) {
      return words
    }
  }

  return 'git reported a problem'
}

// The kit writes a shortcut as a heading: three hashes, then the phrase
// wrapped in backticks, then maybe more words on the line. The closing
// backtick must follow the phrase directly, so the heading for
// "Go commit and backup" is not read as "Go commit". Lines inside a code
// fence are examples, not headings. A fence closes only on its own mark, at
// least as long as the one that opened it and alone on its line, so a longer
// fence can quote a shorter one; a fence left open runs to the end.
function shortcutsIn(text: string): Set<string> {
  const found = new Set<string>()
  let mark = ''
  let length = 0

  for (const line of text.split(/\r?\n/)) {
    if (mark !== '') {
      const closed = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1]

      if (closed !== undefined && closed.charAt(0) === mark && closed.length >= length) {
        mark = ''
        length = 0
      }

      continue
    }

    const opened = /^[ \t]*(`{3,}|~{3,})/.exec(line)?.[1]

    if (opened !== undefined) {
      mark = opened.charAt(0)
      length = opened.length
      continue
    }

    const heading = /^###[ \t]+`([^`]+)`(?=[ \t]|$)/.exec(line)
    const said = (heading?.[1] ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

    for (const phrase of SHORTCUTS) {
      if (said === phrase.toLowerCase()) {
        found.add(phrase)
      }
    }
  }

  return found
}

// What the kit's listing of heavy files prints: one line per thing, its size,
// its kind, its path. Only the two kinds the owner has to judge are counted.
// Dependencies, build output and git's own history are heavy in most
// projects and call for nothing, so they never raise the mark.
function heavyIn(out: string): number {
  return out
    .split(/\r?\n/)
    .filter(line => /^\s+[\d.]+ (?:KB|MB|GB)\s+(?:leftover|backups)\s+\S/.test(line)).length
}

// Whether fast mode is on after a prompt, going by the words the kit answers
// to: the two that switch it on, the two that switch it off, the commit
// shortcuts, which end it by themselves, and the plain words for leaving it.
// Any other prompt leaves the mode as it was.
function fastAfter(text: string, isOn: boolean): boolean {
  const said = text.trim().replace(/\s+/g, ' ').replace(/[.!]+$/, '').toLowerCase()

  if (said === 'fast on' || said === 'fast mode') {
    return true
  }

  if (
    said === 'fast off' ||
    said === 'fast mode off' ||
    said === 'go commit' ||
    said === 'go c' ||
    said === 'go commit and backup'
  ) {
    return false
  }

  if (/\b(?:exit|stop|end|leave|quit)\s+fast\s+mode\b|\bturn\s+off\s+fast\s+mode\b/.test(said)) {
    return false
  }

  return isOn
}

// Whether Go conversation is on after a prompt: the shortcut switches it on,
// and its off words switch it off, with the s or without. Any other prompt
// leaves the mode as it was.
function conversationAfter(text: string, isOn: boolean): boolean {
  const said = text.trim().replace(/\s+/g, ' ').replace(/[.!]+$/, '').toLowerCase()

  if (said === 'go conversation') {
    return true
  }

  if (said === 'conversations off' || said === 'conversation off') {
    return false
  }

  return isOn
}

// The words a reply asks the owner to say are buttons, first in the row,
// until the next prompt enters (owner, 2026-10-09 for Go kit, 2026-10-11 for
// every word): "Say `Approve all`", "Say GO", "Say `Go kit`". A list of
// verdicts, "fix / drop / backlog", offers each verdict for every item. A
// reply that ends on a question and names no word offers Approve and Approve
// all. Three at most, in the order the reply names them; a word that has a
// button of its own in the row (FAST MODE) is left out, while a
// shortcut that sits behind the three dots (Go audit), or the word with no
// button at all (Update rule), is offered
// like any other word: it was asked for, and the owner cannot see it (seen
// 2026-10-16, after Go rule joined the list and lost its button). Two or more fixes
// asked by name (Say `fix map`, Say `fix rows`) get Fix all before them, and
// the row then holds one more than usual, so no fix is lost (owner,
// 2026-10-16).
const KIT_SHORTCUT = 'Go kit'
const ASKED_MAX = 3

// The word the row offers after a turn that ended before its reply did: the
// owner pressed Stop, an error ended it (a usage or rate limit, an overload,
// a dropped connection), or the model stopped mid-reply at its output limit
// or the conversation's. The owner typed "continue" by hand each time
// (owner, 2026-10-22). A press sends it; the next prompt takes it away.
export const CONTINUE_WORD = 'Continue'
const CUT_STOPS: readonly (string | null)[] = ['max_tokens', 'model_context_window_exceeded']

/** True when a turn ended before its reply did. */
export function isCutShort(reason: string, lastStop: string | null): boolean {
  return reason === 'aborted' || reason === 'error' || CUT_STOPS.includes(lastStop)
}

// How a stopped turn and a failed one are written into the conversation: the
// row Claude Code adds when the owner presses Stop, and the reply it writes
// in the model's place when an error or a limit ends the turn (read from the
// owner's own transcripts, 2026-10-22).
const STOPPED_ROW = /^\[Request interrupted by user/
const FAILED_REPLY =
  /^(?:API Error\b|You've hit your [\w ]*limit\b|You've reached your [\w .-]*limit\b|You're out of usage credits\b|Failed to authenticate\b)/

/** One row of the conversation, as much of it as the row reads. */
export type ConversationRow = {
  role: 'user' | 'assistant'
  text: string
  toolResults?: readonly unknown[]
}

/**
 * The buttons the conversation's last reply leaves, read back from its rows:
 * Continue when its turn was stopped or failed, else the words it asks for.
 * A reopened conversation starts with an empty row (owner, 2026-10-22: the
 * buttons were gone when he came back to a conversation), so the row reads
 * them again. The walk goes back from the end to the owner's last message.
 */
export function buttonsOfConversation(rows: readonly ConversationRow[]): string[] {
  const blocks: string[] = []

  for (let at = rows.length - 1; at >= 0; at -= 1) {
    const row = rows[at]

    if (row === undefined) {
      continue
    }

    const text = row.text.trim()

    if (row.role === 'user') {
      if (STOPPED_ROW.test(text)) {
        // Stopped with nothing after it: Continue. A reply after the stop
        // is the turn the row answers.
        return blocks.length === 0 ? [CONTINUE_WORD] : askedWordsOfTurn(blocks)
      }

      // A tool's answer is part of the turn; anything else the owner said
      // ends the walk.
      if (text === '' && (row.toolResults?.length ?? 0) > 0) {
        continue
      }

      break
    }

    if (text === '') {
      continue
    }

    if (blocks.length === 0 && FAILED_REPLY.test(text)) {
      return [CONTINUE_WORD]
    }

    blocks.unshift(row.text)
  }

  return askedWordsOfTurn(blocks)
}
const ASKED_LABEL_MAX = 24
// The answer buttons sit right after the project's name, 48 pixels from it
// on the desktop (owner, 2026-10-11; 64 at first, then 48 on sight), apart
// from the row's other buttons at its far end. A cell of gap sits on each
// side of the spacer, so 32 pixels of it make 48 at the desktop's text size;
// the terminal takes six cells.
const ASKED_GAP_PIXELS = 32
const ASKED_GAP_CELLS = 6
// An empty drawing is drawn with no width (seen 2026-10-11), so the spacer
// holds one transparent rectangle, and says what it stands before.
const ASKED_GAP_SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" width="${ASKED_GAP_PIXELS}" height="8" ` +
  `viewBox="0 0 ${ASKED_GAP_PIXELS} 8">` +
  `<rect width="${ASKED_GAP_PIXELS}" height="8" fill="#000000" fill-opacity="0"/>` +
  '</svg>'
const ASKED_GAP_ALT = 'Answers'
const APPROVE_WORDS = ['Approve', 'Approve all'] as const
const VERDICT_WORDS = ['Fix all', 'Drop all', 'Backlog all'] as const
const FIX_ALL = VERDICT_WORDS[0]
// The shortcuts with a button of their own in the row that are not offered
// twice. Go commit is offered among the asked words when a reply asks for
// it: its own button at the far end was missed beside the asked ones (owner,
// 2026-10-20, "Say Type tokens, say Go commit" read as one button), and that
// button then steps aside (planOf; owner, 2026-11-06).
// The words that end Go conversation have a button of their own too, there
// only while the mode is on. The install's closing list describes the mode,
// "until you say `Conversations off`", and the row offered that as an answer
// in a conversation that never entered it (owner, 2026-12-25).
const ROW_SHORTCUTS = [FAST_SHORTCUT, CONVERSATION_OFF_SENT] as const
const FIX_WORD = /^fix\s/i
const SAY_GO_KIT = /\bsay\s+`?go kit`?(?![\w])/gi
const SAY_QUOTED = /\bsay\s+`([^`\n]{1,24})`/gi
// The words chained to an asked one: "Say `Only 1` or `Only 2`", "Say `Fix`,
// `Drop` or `Backlog`". Each is asked as much as the first (owner, 2026-10-17,
// after Only 2 had no button).
const SAY_CHAINED = /^\s*(?:,|or|\/)\s*`([^`\n]{1,24})`/i
// The bare form is capitals only, as in "Say GO": a word in prose after "say"
// ("I would say Fast mode") is no ask. Any other word is asked in backticks.
const SAY_BARE = /\b[Ss]ay\s+([A-Z]{2,}(?:\s+[A-Z]{2,})?)(?=[\s,.!?;:]|$)/g
// The same ask in a Hebrew reply (owner, 2026-12-13, on a project whose
// replies are in Hebrew: "תגיד `fix` ואתקן, `backlog` ואוסיף לרשימה, או
// `drop`" drew no button). The verb is "say", "write" or "type"; the word
// itself stays as the owner types it. A Hebrew sentence puts what each word
// does between the words, so a chained word may follow a few words of prose,
// up to a comma or "או", inside the same sentence.
const HE_SAY = '(?<!\\p{L})(?:תגיד|תגידי|אמור|תאמר|כתוב|תכתוב|הקלד|תקליד)'
const SAY_QUOTED_HE = new RegExp(`${HE_SAY}\\s+\`([^\`\\n]{1,24})\``, 'gu')
const SAY_CHAINED_HE = /^[^`\n.!?]{0,40}?(?:,\s*(?:או\s+)?|\sאו\s+)`([^`\n]{1,24})`/u
const SAY_BARE_HE = new RegExp(`${HE_SAY}\\s+([A-Z]{2,}(?:\\s+[A-Z]{2,})?)(?=[\\s,.!?;:]|$)`, 'gu')
const VERDICTS = /\bfix\s*(?:\/|,)\s*drop\s*(?:\/|,|\s+or)\s*backlog\b/i
// The line a reply in a mode ends on: fast mode's, or Go conversation's.
const FAST_FOOTER = /^(?:fast|conversation) mode on\.?$/i

/**
 * The words a turn asks for: those of the last text block that asks any,
 * the turn's final text last. A note or a wrap-up line after the report is
 * that final text and asks nothing, so the report's words still count.
 */
export function askedWordsOfTurn(blocks: readonly string[]): string[] {
  for (let at = blocks.length - 1; at >= 0; at -= 1) {
    const words = askedWordsIn(blocks[at] ?? '')
    if (words.length > 0) return words
  }

  return []
}

export function askedWordsIn(answer: string): string[] {
  const found: Array<{ at: number; word: string }> = []
  const collect = (pattern: RegExp, text: string, wordOf: (match: RegExpMatchArray) => string) => {
    for (const match of text.matchAll(pattern)) {
      found.push({ at: match.index ?? 0, word: wordOf(match) })
    }
  }

  collect(SAY_GO_KIT, answer, () => KIT_SHORTCUT)
  collect(SAY_QUOTED, answer, match => match[1] ?? '')
  for (const match of answer.matchAll(SAY_QUOTED)) {
    let at = (match.index ?? 0) + match[0].length
    for (;;) {
      const chained = SAY_CHAINED.exec(answer.slice(at))
      if (chained === null) break
      found.push({ at, word: chained[1] ?? '' })
      at += chained[0].length
    }
  }
  collect(SAY_QUOTED_HE, answer, match => match[1] ?? '')
  for (const match of answer.matchAll(SAY_QUOTED_HE)) {
    let at = (match.index ?? 0) + match[0].length
    for (;;) {
      const chained = SAY_CHAINED_HE.exec(answer.slice(at))
      if (chained === null) break
      found.push({ at, word: chained[1] ?? '' })
      at += chained[0].length
    }
  }
  // "Say Go kit" is read above, so the bare form never reads a lone "Go".
  collect(SAY_BARE, answer.replace(SAY_GO_KIT, ' '), match => match[1] ?? '')
  collect(SAY_BARE_HE, answer, match => match[1] ?? '')
  const verdicts = VERDICTS.exec(answer)
  if (verdicts !== null) {
    for (const word of VERDICT_WORDS) found.push({ at: verdicts.index, word })
  }

  const words: string[] = []
  for (const { word } of found.sort((one, other) => one.at - other.at)) {
    const clean = word.trim().replace(/\s+/g, ' ')
    const isTaken = (other: string) => other.toLowerCase() === clean.toLowerCase()

    if (clean !== '' && clean.length <= ASKED_LABEL_MAX && !words.some(isTaken) && !ROW_SHORTCUTS.some(isTaken)) {
      words.push(clean)
    }
  }

  if (words.length === 0 && endsOnQuestion(answer)) {
    words.push(...APPROVE_WORDS)
  }

  // Two or more fixes asked by name take Fix all first, and one more slot.
  const hasFixAll = words.some(word => word.toLowerCase() === FIX_ALL.toLowerCase())
  const fixAll = !hasFixAll && words.filter(word => FIX_WORD.test(word)).length >= 2
  if (fixAll) words.unshift(FIX_ALL)

  return words.slice(0, fixAll ? ASKED_MAX + 1 : ASKED_MAX)
}

// Whether the reply's last line is a yes-or-no question, the fast mode
// footer and the divider above it set aside. Only such a question takes
// Approve: "What should I change first?" cannot be answered with it (owner,
// 2026-10-14). A yes-or-no question opens on a helping verb ("Shall I",
// "Should I", "Do you", "Is it"), or on "OK" or "Ready"; any other opening,
// "What", "Which", "How" among them, offers nothing.
const YES_NO_OPENING =
  /^(?:shall|should|do|does|did|can|could|will|would|is|are|was|were|may|might|want|ok|okay|ready)\b/i

function endsOnQuestion(answer: string): boolean {
  const lines = answer
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line !== '' && !/^-{3,}$/.test(line) && !FAST_FOOTER.test(line))
  const last = lines.at(-1) ?? ''

  if (!/\?[`*_)]*$/.test(last)) {
    return false
  }

  // The question is the last sentence of the line, read without list marks.
  const question = last
    .replace(/^(?:[-*+]|\d{1,3}[.)])\s+/, '')
    .split(/(?<=[.!:])\s+/)
    .at(-1)
    ?.replace(/^[`*_"'(]+/, '') ?? ''

  return YES_NO_OPENING.test(question)
}

function askedOf(known: ProjectBandFacts): readonly string[] {
  return known.asked ?? []
}

// A reply in fast mode ends on the line "Fast mode on" (the kit's FAST MODE
// shortcut). When a reply ends on it, the mode is on, whatever the button
// last heard: after a resume or a new copy of the code the button may have
// started at off while the conversation never left the mode (owner,
// 2026-10-09). A reply without the line changes nothing, since not every
// reply in the mode carries it.
function isFastFooterIn(answer: string): boolean {
  const lines = answer.split(/\r?\n/).map(line => line.trim()).filter(line => line !== '')
  const last = lines.at(-1) ?? ''

  return last.replace(/[.!]+$/, '').toLowerCase() === 'fast mode on'
}

// A reply in Go conversation ends on the line "Conversation mode on", and
// puts the row on the mode the same way. When fast mode is on too, its own
// footer and the divider above it still follow that line.
function isConversationFooterIn(answer: string): boolean {
  const lines = answer
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line !== '' && !/^-{3,}$/.test(line) && !/^fast mode on[.!]*$/i.test(line))
  const last = lines.at(-1) ?? ''

  return last.replace(/[.!]+$/, '').toLowerCase() === 'conversation mode on'
}

// How the row reads a backup's age: today, or its count of days.
function backupTextOf(days: number): string {
  return days === 0 ? 'Backup today' : `Backup ${days}d`
}

// What git's status answers in its second porcelain format: one line per
// changed file, which starts with the kind of change.
function filesIn(out: string): number {
  return out.split(/\r?\n/).filter(line => /^[12u?] /.test(line)).length
}

/** A changed file as git names it, and its name on the disk when that can be read. */
export type ChangedPath = { name: string; onDisk: string | null }

// Git writes a name with unusual letters in quotes, each such letter as its
// bytes in octal. The name as the disk has it, or null when it cannot be read.
function unquoted(name: string): string | null {
  if (!name.startsWith('"')) {
    return name
  }

  if (name.length < 2 || !name.endsWith('"')) {
    return null
  }

  const body = name.slice(1, -1)
  const escapes: Record<string, string> = { n: '\n', t: '\t', '"': '"', '\\': '\\' }
  let bytes = ''

  try {
    for (let at = 0; at < body.length; at += 1) {
      if (body[at] !== '\\') {
        const letter = String.fromCodePoint(body.codePointAt(at) ?? 0)

        bytes += encodeURIComponent(letter)
        at += letter.length - 1
        continue
      }

      const octal = /^[0-7]{3}/.exec(body.slice(at + 1))

      if (octal !== null) {
        bytes += `%${Number.parseInt(octal[0], 8).toString(16).padStart(2, '0')}`
        at += 3
        continue
      }

      const plain = escapes[body[at + 1] ?? '']

      if (plain === undefined) {
        return null
      }

      bytes += encodeURIComponent(plain)
      at += 1
    }

    return decodeURIComponent(bytes)
  } catch {
    return null
  }
}

// The file of each line of that status: its name follows a fixed count of
// fields, and a renamed file's old name follows a tab.
export function changedPathsIn(out: string): ChangedPath[] {
  const found: ChangedPath[] = []

  for (const line of out.split(/\r?\n/)) {
    const kind = line[0]
    const fields = kind === '1' ? 8 : kind === '2' ? 9 : kind === 'u' ? 10 : kind === '?' ? 1 : 0
    let isWhole = fields > 0 && line[1] === ' '
    let cut = 0

    for (let field = 0; isWhole && field < fields; field += 1) {
      const space = line.indexOf(' ', cut)

      isWhole = space >= 0
      cut = space + 1
    }

    if (!isWhole) {
      continue
    }

    const rest = line.slice(cut)
    const name = kind === '2' ? (rest.split('\t')[0] ?? '') : rest

    if (name !== '') {
      found.push({ name, onDisk: unquoted(name) })
    }
  }

  return found
}

/** True when a tool's call wrote no file: it was refused, or its tool held it read-only. */
export function wroteNothing(result: { deny?: unknown; isReadOnly?: unknown }): boolean {
  return result.deny !== undefined || result.isReadOnly === true
}

// How far the branch is ahead of its online copy, read from the words git's
// own listing of branches uses: nothing when both are level, "ahead 2",
// "behind 1", or both. Anything else is unknown and never read as zero:
// "gone" for one, which git says when the online copy was deleted.
function aheadIn(track: string): number | null {
  const said = /^(?:ahead (\d+))?(?:, )?(?:behind \d+)?$/.exec(track.trim())

  if (said === null) {
    return null
  }

  return said[1] === undefined ? 0 : Number(said[1])
}

// The folder a project keeps its own git hooks in, when it names one. Git
// lists every value with where it was set, the strongest last. Claude Code
// switches hooks off for the git it runs, with a setting of its own given on
// the command line: that one says nothing about the project, so it is skipped.
function hooksPathIn(out: string): string | null {
  let set: string | null = null

  for (const line of out.split(/\r?\n/)) {
    const cut = line.indexOf('\t')
    const scope = cut < 0 ? '' : line.slice(0, cut)
    const value = cut < 0 ? '' : line.slice(cut + 1).trim()

    if (scope !== '' && scope !== 'command' && value !== '') {
      set = value
    }
  }

  return set
}

function asPluginCheck(value: unknown): PluginCheck | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }

  const { dir, checkedAt, remoteHead } = value as Record<string, unknown>

  if (typeof dir !== 'string' || typeof checkedAt !== 'number') {
    return null
  }

  // The kept commit goes back to git as an argument, so only something that
  // looks like a commit id is taken from the store.
  return {
    dir,
    checkedAt,
    remoteHead: typeof remoteHead === 'string' && SHA.test(remoteHead) ? remoteHead : null,
  }
}

function pushTarget(
  repo: BranchPart | null,
): { branch: string; remote: string; ref: string; url: string; ahead: number } | null {
  if (repo === null || repo.branch === null || repo.online.kind !== 'tracked') {
    return null
  }

  // A project with a push step of its own is pushed from the owner's git app:
  // a push from here would skip that step and still say Pushed.
  if (!repo.canPushHere) {
    return null
  }

  const { remote, ref, url, ahead } = repo.online

  // Without an address there is nothing to name in the question, so no Push.
  if (url === null || ahead <= 0) {
    return null
  }

  return { branch: repo.branch, remote, ref, url, ahead }
}

// GATHERING. Git, files and the network, always in the background and never
// while a row is being drawn.

async function git(
  $: Dollar,
  args: readonly string[],
  cwd: string,
  timeoutMs: number,
): Promise<GitAnswer> {
  try {
    const ran = await $.process.run(['git', ...args], {
      cwd,
      timeoutMs,
      env: QUIET_GIT,
    })

    return {
      code: ran.exitCode,
      out: ran.stdout,
      err: ran.stderr,
      isTimeout: false,
      isCut: ran.isStdoutTruncated,
    }
  } catch (error) {
    // The engine rejects when git cannot start or outlives its time limit,
    // and says "still running after" for the second.
    const said = error instanceof Error ? error.message : String(error)

    return {
      code: null,
      out: '',
      err: said,
      isTimeout: /still running after|timed out/i.test(said),
      isCut: false,
    }
  }
}

// What git says of a folder that is in no repository at all. A repository it
// cannot read is refused in other words, and a git set to another language
// says it differently: both read as no answer, never as a new project.
const NO_REPOSITORY = /not a git repository \(or any /i

// The repository a folder is in: its top folder, and the folder git keeps its
// own files in, which is shared by every worktree of the repository. 'none'
// when git says there is none, null when it gave no answer.
async function whereOf(
  $: Dollar,
  folder: string,
  home: string | undefined,
): Promise<{ top: string; gitDir: string } | 'none' | null> {
  const asked = await git(
    $,
    ['rev-parse', '--show-toplevel', '--git-common-dir'],
    folder,
    LOCAL_GIT_MS,
  )
  const [top = '', named = ''] = asked.out.split(/\r?\n/).map(line => line.trim())

  if (asked.code !== 0 || top === '') {
    return asked.code !== null && NO_REPOSITORY.test(asked.err) ? 'none' : null
  }

  return {
    top,
    gitDir: (named === '' ? null : placeOf(named, folder, home)) ?? joinPath(top, '.git'),
  }
}

// The branch and its online copy, asked of git's own records of branches and
// never of the files. So it answers at once in a project of any size, and
// Push does not wait for the count of files.
async function branchOf(
  $: Dollar,
  top: string,
): Promise<{ branch: string | null; online: ProjectBandOnline }> {
  const head = await git($, ['symbolic-ref', '--quiet', '--short', 'HEAD'], top, LOCAL_GIT_MS)
  const branch = head.code === 0 ? (nonEmpty(firstLine(head.out)) ?? null) : null

  // No branch is checked out, or git did not say.
  if (branch === null) {
    return { branch, online: { kind: 'unknown' } }
  }

  // Which remote the upstream lives on, its name there, and how far ahead of
  // it this branch is. The short name (origin/main) cannot be split safely:
  // branch names hold slashes too.
  const asked = await git(
    $,
    [
      'for-each-ref',
      '--format=%(upstream:remotename)%09%(upstream:remoteref)%09%(upstream:track,nobracket)',
      `refs/heads/${branch}`,
    ],
    top,
    LOCAL_GIT_MS,
  )

  if (asked.code !== 0) {
    return { branch, online: { kind: 'unknown' } }
  }

  const [remote = '', ref = '', track = ''] = firstLine(asked.out).split('\t')

  // A branch with no upstream, or one that follows another local branch, has
  // no online copy.
  if (remote === '' || remote === '.') {
    return { branch, online: { kind: 'none' } }
  }

  // Both names go back to git as arguments later. Anything that does not look
  // like a remote and a full ref is not passed on.
  if (remote.startsWith('-') || !ref.startsWith('refs/')) {
    return { branch, online: { kind: 'unknown' } }
  }

  const ahead = aheadIn(track)

  if (ahead === null) {
    return { branch, online: { kind: 'unknown' } }
  }

  const address = await git($, ['remote', 'get-url', '--push', remote], top, LOCAL_GIT_MS)
  const url = address.code === 0 ? nonEmpty(firstLine(address.out)) : undefined

  return {
    branch,
    online: {
      kind: 'tracked',
      remote,
      ref,
      url: url === undefined ? null : shownUrl(url),
      ahead,
    },
  }
}

// Whether a push from the row does all that a push from the owner's git app
// would. Claude Code runs a plugin's git with the project's hooks switched
// off. A project that keeps large files in Git LFS uploads them from its push
// hook, and a project with push checks runs them there: pushed from here, the
// commits would go online without the files, or unchecked, and the row would
// still say Pushed. So a project with a push hook is left to the git app.
// Anything that cannot be read answers false: no Push from here.
async function canPushHereOf(
  $: Dollar,
  where: { top: string; gitDir: string },
  home: string | undefined,
): Promise<boolean> {
  try {
    const asked = await git(
      $,
      ['config', '--show-scope', '--get-all', 'core.hooksPath'],
      where.top,
      LOCAL_GIT_MS,
    )

    // Exit 1 is git's way of saying the setting is not there.
    if (asked.code !== 0 && asked.code !== 1) {
      return false
    }

    const named = hooksPathIn(asked.out)
    const dir = named === null ? joinPath(where.gitDir, 'hooks') : placeOf(named, where.top, home)

    if (dir === null) {
      return false
    }

    if (!(await $.fs.exists(joinPath(dir, 'pre-push')))) {
      return true
    }

    // Husky keeps a stand-in for every hook in its own folder. Each one only
    // runs the project's hook of the same name, one folder up, when the
    // project wrote one.
    if (/[\\/]\.husky[\\/]_$/.test(withoutTrailingSlash(dir))) {
      const above = parentOf(dir)

      return above !== null && !(await $.fs.exists(joinPath(above, 'pre-push')))
    }

    return false
  } catch (error) {
    note($, 'looking for a push hook failed', error)

    return false
  }
}

async function branchPartOf(
  $: Dollar,
  where: { top: string; gitDir: string },
  home: string | undefined,
): Promise<BranchPart> {
  const [named, canPushHere] = await Promise.all([
    branchOf($, where.top),
    canPushHereOf($, where, home),
  ])

  return { top: where.top, branch: named.branch, online: named.online, canPushHere }
}

// WHOSE THE WAITING FILES ARE (owner, 2026-11-12). Go commit says how many
// of the waiting files this conversation did not change, with an "e" for
// elsewhere: another chat's work, or the owner's own hand. A file is this
// conversation's when it was last written while one of this conversation's
// tools ran. A file whose time cannot be read is never called another
// chat's: the mark is put only on what was read.

type OwnKept = { top: string; paths: string[]; at: number }

function asOwnKept(value: unknown): OwnKept | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }

  const { top, paths, at } = value as Record<string, unknown>

  if (typeof top !== 'string' || typeof at !== 'number' || !Array.isArray(paths)) {
    return null
  }

  return { top, at, paths: paths.filter((path): path is string => typeof path === 'string') }
}

// The conversation's id, or nothing when Claude Code does not say: what the
// conversation changed is then known for as long as this copy of the code runs.
async function conversationOf($: Dollar): Promise<string> {
  try {
    return nonEmpty(await $.session.id()) ?? ''
  } catch {
    return ''
  }
}

async function keepOwn($: Dollar, own: OwnFiles): Promise<void> {
  if (own.id === '') {
    return
  }

  try {
    if (own.paths.size > OWN_KEPT_PATHS) {
      await $.store.delete(OWN_KEY + own.id)

      return
    }

    await $.store.set(OWN_KEY + own.id, {
      top: own.top,
      paths: [...own.paths],
      at: await $.clock.now(),
    })
  } catch (error) {
    note($, 'keeping what this conversation changed failed', error)
  }
}

// The records of conversations nobody came back to are cleared, once per
// copy of the code and never in the way of a count.
async function clearOldOwn($: Dollar, id: string): Promise<void> {
  const now = await $.clock.now()

  for (const key of await $.store.keys()) {
    if (!key.startsWith(OWN_KEY) || key === OWN_KEY + id) {
      continue
    }

    const kept = asOwnKept(await $.store.get(key))

    if (kept === null || now - kept.at > OWN_KEPT_MS) {
      await $.store.delete(key)
    }
  }
}

// What this conversation changed, read once per conversation and repository.
// A conversation first met with prompts already in it was at work before the
// row kept track: what waits then is taken as its own, so nothing is called
// another chat's on a guess. A new conversation starts with nothing.
async function ownOf($: Dollar, top: string, waiting: readonly string[]): Promise<OwnFiles> {
  const id = await conversationOf($)
  const held = work.own

  if (held !== null && held.id === id && isSamePath(held.top, top)) {
    return held
  }

  work.elsewhere = new Set()

  let kept: OwnKept | null = null

  if (id !== '') {
    try {
      kept = asOwnKept(await $.store.get(OWN_KEY + id))
    } catch (error) {
      note($, 'reading what this conversation changed failed', error)
    }
  }

  let own: OwnFiles

  if (kept !== null && isSamePath(kept.top, top)) {
    own = { id, top, paths: new Set(kept.paths) }
  } else {
    // A count of prompts that cannot be read is taken as already at work.
    let turns = 1

    try {
      turns = await $.session.turns()
    } catch {
      // Claude Code did not say.
    }

    own = { id, top, paths: new Set(turns > 0 ? waiting : []) }
    await keepOwn($, own)
  }

  work.own = own

  if (!work.isOwnCleared && id !== '') {
    work.isOwnCleared = true
    inBackground($, 'clearing old records failed', () => clearOldOwn($, id))
  }

  return own
}

// When a waiting file was last written: its own time, or its folder's when
// the file is gone, since deleting a file writes its folder. Null when
// neither can be read.
async function writtenAt($: Dollar, top: string, onDisk: string | null): Promise<number | null> {
  if (onDisk === null) {
    return null
  }

  try {
    return (await $.fs.stat(joinPath(top, onDisk))).mtimeMs
  } catch {
    // Gone, or not to be read: its folder is asked next.
  }

  const cut = onDisk.lastIndexOf('/')

  try {
    return (await $.fs.stat(cut < 0 ? top : joinPath(top, onDisk.slice(0, cut)))).mtimeMs
  } catch {
    return null
  }
}

// How many of the waiting files another chat changed, or null when there are
// too many to ask the disk about. `times` are the times this conversation's
// tools ran since the last count.
async function othersOf(
  $: Dollar,
  top: string,
  changed: readonly ChangedPath[],
  times: readonly { from: number; to: number }[],
): Promise<number | null> {
  const names = changed.map(one => one.name)
  const own = await ownOf($, top, names)
  const waiting = new Set(names)
  let isOwnChanged = false

  // A file that waits no more is forgotten on both sides.
  for (const path of [...own.paths]) {
    if (!waiting.has(path)) {
      own.paths.delete(path)
      isOwnChanged = true
    }
  }

  for (const path of [...work.elsewhere]) {
    if (!waiting.has(path)) {
      work.elsewhere.delete(path)
    }
  }

  // A file is asked about once, and again only after this conversation's
  // tools ran: they may have written it since.
  const asked = changed.filter(
    one => !own.paths.has(one.name) && (times.length > 0 || !work.elsewhere.has(one.name)),
  )

  if (asked.length > OWN_ASKED_AT_ONCE) {
    if (isOwnChanged) {
      await keepOwn($, own)
    }

    return null
  }

  const written = await Promise.all(asked.map(one => writtenAt($, top, one.onDisk)))

  asked.forEach((one, at) => {
    const when = written[at] ?? null
    const isOwn =
      when === null ||
      times.some(time => when >= time.from - OWN_SLACK_MS && when <= time.to + OWN_SLACK_MS)

    if (isOwn) {
      own.paths.add(one.name)
      work.elsewhere.delete(one.name)
      isOwnChanged = true
    } else {
      work.elsewhere.add(one.name)
    }
  })

  if (isOwnChanged) {
    await keepOwn($, own)
  }

  return work.elsewhere.size
}

// The list of tool times is kept short: past its length the two oldest that
// have ended are joined, so what they covered stays covered.
function noteToolTime(time: ToolTime): void {
  work.toolTimes.push(time)

  if (work.toolTimes.length <= OWN_TIMES_KEPT) {
    return
  }

  const [first, second] = work.toolTimes.filter(one => one.to !== null)

  if (first === undefined || second === undefined) {
    work.toolTimes.shift()

    return
  }

  first.from = Math.min(first.from, second.from)
  first.to = Math.max(first.to ?? 0, second.to ?? 0)
  work.toolTimes = work.toolTimes.filter(one => one !== second)
}

function dropToolTime(time: ToolTime): void {
  work.toolTimes = work.toolTimes.filter(one => one !== time)
}

// How many files have uncommitted changes. Two choices in this status. It
// takes no optional lock: a status run in the background must not hold the
// index while the session commits, or that commit could fail. And it lists
// every untracked file: a new folder with ten files counts as ten, not as
// one. After a count that ran out of time the next ones are skipped for a
// while, longer each time, so a very large project is not asked again and
// again for an answer it cannot give in time.
async function filesOf($: Dollar, top: string): Promise<Counted | null> {
  try {
    const now = await $.clock.now()

    if (!isSamePath(work.filesTop, top)) {
      work.filesTop = top
      work.filesWaitMs = 0
      work.filesNotBefore = 0
    }

    const wait = work.filesNotBefore - now

    if (wait > 0 && wait <= FILES_LONGEST_WAIT_MS) {
      return null
    }

    // The times this conversation's tools ran, as they stand before git is
    // asked: every file written in them is in git's answer.
    const running = [...work.toolTimes]
    const times = running.map(time => ({ from: time.from, to: time.to ?? now }))

    const asked = await git(
      $,
      ['--no-optional-locks', 'status', '--porcelain=v2', '--untracked-files=all'],
      top,
      LOCAL_GIT_MS,
    )

    if (asked.isTimeout) {
      work.filesWaitMs = Math.min(
        Math.max(work.filesWaitMs * 2, FILES_FIRST_WAIT_MS),
        FILES_LONGEST_WAIT_MS,
      )
      work.filesNotBefore = (await $.clock.now()) + work.filesWaitMs

      return null
    }

    work.filesWaitMs = 0
    work.filesNotBefore = 0

    // A list too long to be read whole cannot be counted, so it is not.
    if (asked.code !== 0 || asked.isCut) {
      return null
    }

    let others: number | null = null

    // Whose the files are is never in the way of their count. The times
    // that had ended before git was asked are used up by this count.
    try {
      others = await othersOf($, top, changedPathsIn(asked.out), times)

      if (others !== null) {
        work.toolTimes = work.toolTimes.filter(
          time => !(running.includes(time) && time.to !== null && time.to <= now),
        )
      }
    } catch (error) {
      note($, 'reading whose the files are failed', error)
      others = null
    }

    return { files: filesIn(asked.out), others }
  } catch (error) {
    note($, 'counting the files failed', error)

    return null
  }
}

// One count at a time: a pass that finds one under way waits for that one.
function countFiles($: Dollar, top: string): Promise<Counted | null> {
  if (work.counting !== null && isSamePath(work.countingTop, top)) {
    return work.counting
  }

  const counting = filesOf($, top).finally(() => {
    if (work.counting === counting) {
      work.counting = null
    }
  })

  work.counting = counting
  work.countingTop = top

  return counting
}

// Waits for the count, but not for long: `isDone` false means it is still
// under way and the pass goes on without it.
function countWithin(
  $: Dollar,
  counting: Promise<Counted | null>,
  ms: number,
): Promise<{ isDone: boolean; count: Counted | null }> {
  return new Promise(resolve => {
    let timer: { cancel: () => void } | null = null

    try {
      timer = $.clock.after(ms, () => resolve({ isDone: false, count: null }))
    } catch {
      // No clock to wait on: the count alone decides.
    }

    const done = (count: Counted | null): void => {
      try {
        timer?.cancel()
      } catch {
        // A timer that cannot be stopped fires into a settled promise.
      }

      resolve({ isDone: true, count })
    }

    counting.then(done, () => done(null))
  })
}

// The project's CLAUDE.md sits at the git top folder, or in the session
// folder when the project is a subfolder of a larger repository. A shortcut
// either file carries counts.
async function shortcutsOf($: Dollar, folders: readonly string[]): Promise<string[]> {
  const found = new Set<string>()
  const seen: string[] = []

  for (const folder of folders) {
    if (seen.some(other => isSamePath(other, folder))) {
      continue
    }

    seen.push(folder)

    try {
      const text = await $.fs.read(joinPath(folder, 'CLAUDE.md'))

      for (const phrase of shortcutsIn(text)) {
        found.add(phrase)
      }
    } catch {
      // No CLAUDE.md in this folder: no shortcuts from it.
    }
  }

  return SHORTCUTS.filter(phrase => found.has(phrase))
}

// What origin's main points at, asked online at most once per five minutes. The
// claim is written before the question goes out, so several windows that
// refresh together send one question between them, and a network that does
// not answer is not asked again for five minutes either.
async function remoteHeadOf($: Dollar, dir: string): Promise<string | null> {
  const now = await $.clock.now()
  const kept = asPluginCheck(await $.store.get(PLUGIN_CHECK_KEY))
  const mine = kept !== null && isSamePath(kept.dir, dir) ? kept : null
  const age = mine === null ? -1 : now - mine.checkedAt

  if (mine !== null && age >= 0 && age < PLUGIN_CHECK_MS) {
    return mine.remoteHead
  }

  await $.store.set(PLUGIN_CHECK_KEY, {
    dir,
    checkedAt: now,
    remoteHead: mine?.remoteHead ?? null,
  })

  const asked = await git($, ['ls-remote', 'origin', 'refs/heads/main'], dir, NETWORK_GIT_MS)
  const answer = /^([0-9a-f]{40,64})\s+refs\/heads\/main\s*$/m.exec(asked.out)
  const remoteHead = asked.code === 0 ? (answer?.[1] ?? null) : null

  await $.store.set(PLUGIN_CHECK_KEY, { dir, checkedAt: now, remoteHead })

  return remoteHead
}

// The plugin copy of the kit lives under the profile's config folder. It has
// an update ready when origin's main holds a commit this copy does not have.
// Anything that cannot be read (no folder, not a clone, no network) answers
// null, and the row then says nothing about the plugin.
async function pluginUpdateOf(
  $: Dollar,
  configDir: string | undefined,
  home: string | undefined,
): Promise<{ update: { dir: string; behind: number } | null; kitHead: string | null }> {
  const none = { update: null, kitHead: null }

  try {
    const base = configDir ?? (home === undefined ? undefined : joinPath(home, '.claude'))

    if (base === undefined) {
      return none
    }

    const dir = joinPath(base, 'skills', 'projectos')

    // The folder itself must be the clone. Asking git alone is not enough: a
    // plain folder inside some other repository would answer with that
    // repository's commit.
    if (!(await $.fs.exists(joinPath(dir, '.git')))) {
      return none
    }

    const local = await git($, ['rev-parse', 'HEAD'], dir, LOCAL_GIT_MS)
    const head = firstLine(local.out)

    if (local.code !== 0 || !SHA.test(head)) {
      return none
    }

    const remoteHead = await remoteHeadOf($, dir)

    if (remoteHead === null || remoteHead === head) {
      return { update: null, kitHead: remoteHead }
    }

    // The two differ. That is an update only when this copy lacks the online
    // commit: a copy that is ahead of the online one has nothing to pull.
    // Exit 0 means this copy already holds it; no exit code means git could
    // not say, and then nothing is shown.
    const held = await git(
      $,
      ['merge-base', '--is-ancestor', remoteHead, 'HEAD'],
      dir,
      LOCAL_GIT_MS,
    )

    if (held.code === null || held.code === 0) {
      return { update: null, kitHead: remoteHead }
    }

    return { update: { dir, behind: await commitsBehind($, dir, remoteHead) }, kitHead: remoteHead }
  } catch (error) {
    note($, 'checking the plugin copy failed', error)

    return none
  }
}

// How many commits the plugin copy is missing, for the button's count
// (owner, 2026-10-08). The online commit has to be in this copy's history
// before git can count up to it, so it is fetched once, the first time it is
// seen; nothing in the working copy moves. Zero when git cannot say, and the
// button then carries no count.
async function commitsBehind($: Dollar, dir: string, remoteHead: string): Promise<number> {
  const seen = await git($, ['cat-file', '-e', `${remoteHead}^{commit}`], dir, LOCAL_GIT_MS)

  if (seen.code !== 0) {
    const fetched = await git($, ['fetch', 'origin', 'main'], dir, NETWORK_GIT_MS)

    if (fetched.code !== 0) {
      return 0
    }
  }

  const counted = await git($, ['rev-list', '--count', `HEAD..${remoteHead}`], dir, LOCAL_GIT_MS)
  const behind = Number.parseInt(firstLine(counted.out), 10)

  return counted.code === 0 && Number.isInteger(behind) && behind > 0 ? behind : 0
}

// DRAWING. Values in, a tree out: no git, no files, no waiting.

// Each message opens on a capital letter, or on its count (owner, 2026-10-03).
function wordsOf(
  known: ProjectBandFacts,
  isShort: boolean,
  isCountInButton: boolean,
  backupWords: string,
  isCheckDrawn: boolean,
): string[] {
  const words: string[] = []
  const repo = known.repo

  if (repo === null) {
    return words
  }

  if (repo.files === 0) {
    // Where the check mark is drawn it says this, and the words stay out.
    if (!isCheckDrawn) {
      words.push('All committed')
    }
  } else if (repo.files !== null && !isCountInButton) {
    // The count alone, at every width: the owner reads "1 to commit". While
    // Go commit is in the row the count rides in the button instead.
    words.push(`${repo.files} to commit`)
  }

  if (repo.online.kind === 'none') {
    words.push(isShort ? 'No online copy' : 'No online copy yet')
  } else if (
    repo.online.kind === 'tracked' &&
    repo.online.ahead > 0 &&
    pushTarget(repo) === null
  ) {
    // While Push is in the row the count rides in the button, as it does in
    // Go commit (owner, 2026-10-04). Where the row offers no Push, because
    // the project has a push step of its own or the online copy has no
    // address, the words carry the count and say where to push from.
    words.push(
      isShort || repo.canPushHere
        ? `${repo.online.ahead} to push`
        : `${repo.online.ahead} to push from your git app`,
    )
  }

  // The backup's age, while it is not riding in a button of its own.
  if (backupWords !== '') {
    words.push(backupWords)
  }

  return words
}

// The heavy things are words of their own, with no mark beside them (owner,
// 2026-10-06): a press on them lists again. They wait behind the three dots,
// no longer in the row (owner, 2026-11-12), so they are never shortened.
// Empty when nothing heavy is known.
function heavyWordsOf(known: ProjectBandFacts): string {
  const heavy = known.repo === null ? 0 : (known.heavy ?? 0)

  if (heavy <= 0) {
    return ''
  }

  return countOf(heavy, 'heavy file')
}

// Push carries the count of commits waiting, after a middle dot, as Go commit
// carries its files (owner, 2026-10-04).
function pushLabelOf(state: ProjectBandBusy, known: ProjectBandFacts): string {
  if (state.isPushing) {
    return 'Pushing...'
  }

  const ahead = pushTarget(known.repo)?.ahead ?? 0

  return ahead > 0 ? `Push \u00b7 ${ahead}` : 'Push'
}

// Update plugin carries the count of commits the plugin copy is missing,
// after a middle dot, as Push does (owner, 2026-10-08; the row said "Plugin
// update ready" in words before).
function updateLabelOf(state: ProjectBandBusy, known: ProjectBandFacts): string {
  if (state.isUpdating) {
    return 'Updating...'
  }

  const behind = known.pluginUpdate?.behind ?? 0

  return behind > 0 ? `Update plugin \u00b7 ${behind}` : 'Update plugin'
}

// The cells a run of buttons takes as the terminal draws them: a button is
// its label and four more cells, and one cell separates neighbors.
function buttonsWidth(labels: readonly string[]): number {
  return labels.reduce((sum, text) => sum + 1 + text.length + 4, 0)
}

function fastLabelOf(isFast: boolean): string {
  return isFast ? FAST_ON_LABEL : FAST_LABEL
}

// The phrases whose words a press sent and the engine still holds: a reply is
// running, and a plugin's prompt enters once it ends.
function sendingOf(state: ProjectBandBusy): readonly string[] {
  return state.sending ?? []
}

// A button whose words are still on their way reads with three dots, its
// count dropped (owner, 2026-10-10): "Fast mode...", "Go commit...".
function sendingOr(state: ProjectBandBusy, phrase: string, label: string): string {
  return sendingOf(state).includes(phrase) ? `${label.replace(/ \u00b7 \d+$/, '')}...` : label
}

function waitingWordsOf(sent: string): string {
  return `${sent} is waiting for the current reply to end.`
}

// What a shortcut's button reads, and the words a press of it sends.
// True while the kit online is newer than what this project stands on, or
// may be. An install older than the update shortcut is behind by definition.
// A project that records its kit commit is compared with the kit's newest
// one. A project that carries the kit and records no commit cannot be told
// apart from one that is behind, so the update is offered there too: the
// update itself then finds where the project stands and records it (owner,
// 2026-10-04: his own projects must never be left without the button). Only
// a computer that could not ask, and a project without the kit, show nothing.
function isKitUpdateWaiting(known: ProjectBandFacts): boolean {
  const head = known.kitHead ?? null

  if (head === null) {
    return false
  }

  if (known.isUpdateByLink === true) {
    return true
  }

  const commit = known.kitCommit ?? null

  if (commit === null || commit === '') {
    return known.hasKit === true
  }

  return !head.startsWith(commit)
}

function buttonTextOf(
  phrase: string,
  isFast: boolean,
  isUpdateWaiting = false,
  isTalking = false,
): string {
  if (phrase === FAST_SHORTCUT) {
    return fastLabelOf(isFast)
  }

  if (phrase === CONVERSATION_SHORTCUT) {
    return isTalking ? CONVERSATION_OFF_LABEL : phrase
  }

  if (phrase === VISUAL_SHORTCUT) {
    return VISUAL_LABEL
  }

  // The 1 says an update waits; it is not a count (owner, 2026-10-04).
  if (phrase === UPDATE_SHORTCUT) {
    return isUpdateWaiting ? `${UPDATE_LABEL} \u00b7 1` : UPDATE_LABEL
  }

  if (phrase === COMPACT_SHORTCUT) {
    return COMPACT_LABEL
  }

  return phrase === RESEARCH_SHORTCUT ? RESEARCH_LABEL : phrase
}

// Go commit carries the count of files waiting, after a middle dot (owner,
// 2026-10-03). With nothing waiting, or before git has answered, it reads the
// phrase alone. The files another chat changed are counted apart, with an
// "e" for elsewhere (owner, 2026-11-12): "Go commit · 7e" when none of the
// waiting files is this conversation's, and "Go commit · 3 · 7e" when
// three of them are, this conversation's count first.
function commitLabelOf(known: ProjectBandFacts): string {
  const files = known.repo?.files ?? 0

  if (files <= 0) {
    return MAIN_SHORTCUT
  }

  const others = Math.min(files, Math.max(0, known.repo?.others ?? 0))

  if (others === 0) {
    return `${MAIN_SHORTCUT} · ${files}`
  }

  return others === files
    ? `${MAIN_SHORTCUT} · ${others}e`
    : `${MAIN_SHORTCUT} · ${files - others} · ${others}e`
}

function canCommitOf(known: ProjectBandFacts): boolean {
  return (
    known.shortcuts.includes(MAIN_SHORTCUT) &&
    (isNewProject(known) || (known.repo?.files ?? 0) > 0)
  )
}

// A project that carries the kit and has no repository until its first Go
// commit. Git has nothing to count there, so the button reads the phrase
// alone.
function isNewProject(known: ProjectBandFacts): boolean {
  return known.repo === null && known.isNew === true
}

function isCommitWord(word: string): boolean {
  return word.toLowerCase() === MAIN_SHORTCUT.toLowerCase()
}

// What an asked word reads on its button. Go commit asked by name stands in
// for the row's own button, so it carries that button's count (owner,
// 2026-11-06). The press still sends the word as the reply wrote it.
function askedLabelOf(known: ProjectBandFacts, word: string): string {
  return isCommitWord(word) && canCommitOf(known) ? commitLabelOf(known) : word
}

function sentOf(
  phrase: string,
  isFast: boolean,
  isUpdateByLink = false,
  isTalking = false,
): string {
  if (phrase === UPDATE_SHORTCUT && isUpdateByLink) {
    return UPDATE_BY_LINK
  }

  if (phrase === CONVERSATION_SHORTCUT) {
    return isTalking ? CONVERSATION_OFF_SENT : phrase
  }

  if (phrase !== FAST_SHORTCUT) {
    return phrase
  }

  return isFast ? FAST_OFF_SENT : FAST_SENT
}

// The row must fit the width it is given. When it cannot, the words get
// shorter first, then Fast mode moves behind More, then Go commit does, then
// Update plugin. Fast goes first because the words a reply asks for take its
// room, and Go commit is the button pressed most (owner, 2026-11-04, on a row
// with Go commit asked at the left and Go commit and Fast mode at the right).
// Past that the layout cuts the words, down to a handful of cells and then
// away, and when even the label and the buttons do not fit, the label's name
// is cut. Push stays in every step.
//
// All of it is counted in cells, and a surface that draws in pixels can find
// the row wider than the count said. The row then breaks onto a second line
// (see drawRow). Only a row whose words the layout is cutting stays on one.
function planOf(
  known: ProjectBandFacts,
  state: ProjectBandBusy,
  columns: number,
  isCheckDrawn = false,
  now: number | null = null,
): RowPlan {
  const isInRepo = known.repo !== null
  const isInProject = isInRepo || isNewProject(known)
  // Go commit shows only while there is something to commit (owner,
  // 2026-10-04): with nothing waiting, or before git has counted, it is in
  // neither the row nor the More list. A reply that asks for it already
  // offers it at the left, so its button at the far end steps aside until
  // the next message (owner, 2026-11-06): it is not moved behind More, and
  // the asked button carries its count.
  const isCommitAsked = askedOf(known).some(isCommitWord)
  const canCommit = canCommitOf(known)
  // A conversation the app keeps ready has not started: see WAITING_FOLDER.
  const canSend = known.isUnstarted !== true
  const hasMain = canSend && canCommit && !isCommitAsked
  // Go conversation is a mode only where the project carries its shortcut.
  // While it is on, the button that switches it off stands where Fast mode
  // does, in the row and behind More, and the list no longer offers the
  // mode (owner, 2026-11-12).
  const isTalking =
    isInProject && known.isConversation === true && known.shortcuts.includes(CONVERSATION_SHORTCUT)
  const hasFast =
    canSend && isInProject && (isTalking || known.shortcuts.includes(FAST_SHORTCUT))
  const fastPhrase = isTalking ? CONVERSATION_SHORTCUT : FAST_SHORTCUT
  const others: string[] = isInProject && canSend
    ? [
        ...SHORTCUTS.filter(
          phrase =>
            phrase !== MAIN_SHORTCUT &&
            phrase !== FAST_SHORTCUT &&
            phrase !== UPDATE_SHORTCUT &&
            (phrase !== CONVERSATION_SHORTCUT || !isTalking) &&
            known.shortcuts.includes(phrase),
        ),
        ...(known.hasResearch === true ? [RESEARCH_SHORTCUT] : []),
        ...(known.hasKit === true ? [COMPACT_SHORTCUT] : []),
        // The kit's update is offered only while one waits, and it comes
        // last, so it sits beside the button that closes the list (owner,
        // 2026-10-04).
        ...(known.shortcuts.includes(UPDATE_SHORTCUT) && isKitUpdateWaiting(known)
          ? [UPDATE_SHORTCUT]
          : []),
      ]
    : []
  const canPush = pushTarget(known.repo) !== null
  const canUpdate = isInRepo && known.pluginUpdate !== null
  const fastLabel = sendingOr(
    state,
    fastPhrase,
    isTalking ? CONVERSATION_OFF_LABEL : fastLabelOf(known.isFast === true),
  )
  // The backup's age shows only where the project carries the shortcut that
  // makes one, and only once a backup was found.
  const backupDays =
    isInRepo && known.shortcuts.includes(BACKUP_SHORTCUT) ? (known.backup?.days ?? null) : null
  const isBackupDue = backupDays !== null && backupDays >= BACKUP_BUTTON_DAYS
  // Before it is due the row says nothing about the backup: the owner wanted
  // a reminder once a month, not a count of days (2026-10-04). The quiet
  // words that showed the age, and the press that hid them, are switched off
  // here and draw nothing.
  const backupQuiet: string = ''
  const quietCells = backupQuiet === '' ? 0 : backupQuiet.length + 1
  const fullName = labelOf(known)
  // The percentage alone, before the words (owner, 2026-10-03). It is drawn
  // without a frame, so it takes its own cells and the one that separates it.
  // The five-hour window first, then the conversation (owner, 2026-10-16).
  // Each is a number behind a small picture where the surface draws one, a
  // ring filled to the window's percentage and a speech bubble (owner,
  // 2026-10-17, picked on a board of four); the terminal writes a letter
  // instead, S and C. The window is words, never a button. The cells count
  // the letter form, the wider of the two.
  const fill = known.fill ?? null
  const fillText = fill === null ? '' : `${Math.round(fill)}%`
  const session = known.session ?? null
  const sessionText = session === null ? '' : (sessionLeftOf(session, known.sessionResets, now) ?? `${Math.round(session)}%`)
  const isFillHigh = fill !== null && Math.round(fill) >= FILL_HIGH
  const fillCells =
    (sessionText === '' ? 0 : sessionText.length + 4) + (fillText === '' ? 0 : fillText.length + 4)
  const steps = [
    { isShort: false, hasFast, hasCommit: hasMain, hasUpdate: canUpdate },
    { isShort: true, hasFast, hasCommit: hasMain, hasUpdate: canUpdate },
    { isShort: true, hasFast: false, hasCommit: hasMain, hasUpdate: canUpdate },
    { isShort: true, hasFast: false, hasCommit: false, hasUpdate: canUpdate },
    { isShort: true, hasFast: false, hasCommit: false, hasUpdate: false },
  ]
  let plan: RowPlan = {
    name: fullName,
    fill: fillText,
    session: sessionText,
    isFillHigh,
    words: '',
    isWordsCut: false,
    heavy: '',
    hasCommit: false,
    hasFast: false,
    fastLabel,
    fastPhrase,
    backupQuiet,
    isBackupDue,
    hasUpdate: false,
    more: [],
    moreHasUpdate: false,
  }
  let fixed = 0
  // The heavy things wait behind More, so they alone are a reason for it.
  const heavyWords = heavyWordsOf(known)

  for (const step of steps) {
    // Fast mode is the first button behind More when the row is crowded, Go
    // commit the next. The backup says nothing in the row; its button is
    // behind More.
    const isFastInRow = step.hasFast
    const words = wordsOf(known, step.isShort, step.hasCommit || (canCommit && isCommitAsked), '', isCheckDrawn).join(' \u00b7 ')
    const more = [
      ...(hasMain && !step.hasCommit ? [MAIN_SHORTCUT] : []),
      ...(hasFast && !isFastInRow ? [fastPhrase] : []),
      ...others,
    ]
    const moreHasUpdate = canUpdate && !step.hasUpdate
    const buttons = [
      ...askedOf(known).map(word => sendingOr(state, word, askedLabelOf(known, word))),
      ...(step.hasCommit ? [sendingOr(state, MAIN_SHORTCUT, commitLabelOf(known))] : []),
      ...(isFastInRow ? [fastLabel] : []),
      ...(canPush ? [pushLabelOf(state, known)] : []),
      ...(step.hasUpdate ? [updateLabelOf(state, known)] : []),
      ...(more.length > 0 || moreHasUpdate || heavyWords !== '' ? [MORE_LABEL] : []),
    ]

    fixed =
      buttonsWidth(buttons) +
      fillCells +
      quietCells +
      (askedOf(known).length > 0 ? ASKED_GAP_CELLS : 0)
    plan = {
      name: fullName,
      fill: fillText,
      session: sessionText,
      isFillHigh,
      words,
      isWordsCut: false,
      heavy: heavyWords,
      hasCommit: step.hasCommit,
      hasFast: isFastInRow,
      fastLabel,
      fastPhrase,
      backupQuiet,
      isBackupDue,
      hasUpdate: step.hasUpdate,
      more,
      moreHasUpdate,
    }

    if (fullName.length + (words === '' ? 0 : 1 + words.length) + fixed <= columns) {
      return plan
    }
  }

  // The layout cuts the words to the cells that are left after the label,
  // the buttons and the one cell between. Too few to read anything in, and
  // the words are left out.
  const wordsRoom = columns - fullName.length - fixed - 1
  const words = wordsRoom >= WORDS_MIN_CELLS ? plan.words : ''
  // What the buttons leave is all the name can have, and never less than one
  // letter and the mark of a cut.
  const room = Math.max(columns - fixed, 2)

  return {
    ...plan,
    words,
    // No step fitted them, so words that stay are longer than their room.
    isWordsCut: words !== '',
    name: fullName.length <= room ? fullName : `${fullName.slice(0, room - 1)}\u2026`,
  }
}

// The keys of the buttons the plain row draws at this width, in order.
function keysOf(known: ProjectBandFacts, state: ProjectBandBusy, columns: number): string[] {
  const plan = planOf(known, state, columns)

  return [
    ...askedOf(known).map((_word, at) => `asked-${at}`),
    ...(plan.backupQuiet !== '' ? ['backup-age'] : []),
    ...(plan.hasCommit ? ['go-commit'] : []),
    ...(pushTarget(known.repo) !== null ? ['push'] : []),
    ...(plan.hasFast ? [keyOf(plan.fastPhrase)] : []),
    ...(plan.hasUpdate ? ['update-plugin'] : []),
    ...(plan.more.length > 0 || plan.moreHasUpdate || plan.heavy !== '' ? ['more'] : []),
  ]
}

function keyOf(phrase: string): string {
  return phrase.toLowerCase().replace(/\s+/g, '-')
}

// The name's color is the owner's choice (2026-10-04), a quiet grey.
const NAME_COLOR = '#B3B4BC'

// From 80% full the percentage turns a pastel orange, not a loud one (owner,
// 2026-10-08). The number is plain words at every fill: it was a button that
// ran /compact, with a Compact button beside it from 80, until the app drew
// buttons larger and the button's padding pushed the picture away from its
// number (owner, 2026-11-04). /compact is typed now.
const FILL_HIGH = 80
const FILL_HIGH_COLOR = '#F5BE8C'
// The two small pictures before the percentages, in the row's own grey: a
// ring whose arc fills to the five-hour window's percentage, and a rounded
// square that fills from its bottom to the conversation's (owner,
// 2026-11-04, picked as 2b on a second board of ten; the storage cylinder
// picked on the first board that day carried a rim line the eye read as a
// mess, and the speech bubble before it, picked 2026-10-17 on a board of
// four, did not read as "context").
// Drawn at 14 pixels on a 12-unit grid: 12 read as tiny (owner, 2026-10-17).
const FIGURE_PIXELS = 14
const FIGURE_COLOR = NAME_COLOR
const SESSION_ALT = 'Session limit'
const FILL_ALT = 'Conversation'
// A word for each figure, shown while the pointer rests on it (owner,
// 2026-11-04, through a side chat: the pictures alone did not say what they
// count). The figure's name and nothing more (owner: no need to load it).
// The card is drawn hidden and absolutely placed, so it moves nothing, and
// the surface shows it on hover with no hook run. It was placed to the
// figure's right, inside the bar, on the belief that the band's area clips
// it; the desktop app instead floats it above the bar, outside its bounds,
// as a tooltip of its own (seen 2026-11-04, the owner pleased).
const SERVER_TIP = 'Local server'
const SESSION_TIP = 'Usage limit'
const FILL_TIP = 'Context window'
const TIP_BACKGROUND = '#383838'
const TIP_COLOR = '#D4D4D4'
// The spacing of the figures (owner, 2026-10-17): 6 pixels between a picture
// and its number, a 6-pixel spacer and no gap (8 at first, one cell of gap,
// then two closer on sight); 20 between the groups, and between the server
// dot and the ring, which is a cell of gap on each side of a 4-pixel spacer.
// A spacer is a transparent drawing, since a box of nothing draws with no
// width and a margin comes in whole cells; the terminal has no pictures and
// keeps its cells.
const spacerSvg = (pixels: number): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="8" viewBox="0 0 ${pixels} 8">` +
  `<rect width="${pixels}" height="8" fill="#000000" fill-opacity="0"/>` +
  '</svg>'
const GROUP_GAP_PIXELS = 4
const GROUP_GAP_SVG = spacerSvg(GROUP_GAP_PIXELS)
const GROUP_GAP_ALT = 'Gap'
const FIGURE_GAP_PIXELS = 6
const FIGURE_GAP_SVG = spacerSvg(FIGURE_GAP_PIXELS)
const FIGURE_GAP_ALT = 'Figure gap'

/** A ring, faint, with an arc from the top filled to `percent` of the way round. */
/**
 * The ring's card: its name, then, once the engine has said when the window
 * resets, the time left and the clock time, as the owner wrote it on
 * 2026-11-04: "Usage limit \u00b7 Resets 1hr, 20m \u00b7 23:40". The clock time
 * is this computer's own; a reset already past says the name alone.
 */
export function sessionTipOf(resetsAt: string | null | undefined, now: number): string {
  const at = typeof resetsAt === 'string' ? Date.parse(resetsAt) : Number.NaN

  if (!Number.isFinite(at) || at <= now) {
    return SESSION_TIP
  }

  const minutes = Math.ceil((at - now) / 60_000)
  const hours = Math.floor(minutes / 60)
  const left = hours > 0 ? `${hours}hr, ${minutes % 60}m` : `${minutes}m`
  const local = new Date(at)
  const clock = `${String(local.getHours()).padStart(2, '0')}:${String(local.getMinutes()).padStart(2, '0')}`

  return `${SESSION_TIP} \u00b7 Resets ${left} \u00b7 ${clock}`
}

/**
 * At 100 the ring's number is the time left until the window resets, as
 * "1h, 20m" or "54m" (owner, 2026-11-04: at 100% the percentage says
 * nothing, the wait does). Null below 100, or when no future reset is known,
 * and the percentage shows.
 */
export function sessionLeftOf(percent: number, resetsAt: string | null | undefined, now: number | null): string | null {
  const at = typeof resetsAt === 'string' ? Date.parse(resetsAt) : Number.NaN

  if (Math.round(percent) < 100 || now === null || !Number.isFinite(at) || at <= now) {
    return null
  }

  const minutes = Math.ceil((at - now) / 60_000)
  const hours = Math.floor(minutes / 60)

  return hours > 0 ? `${hours}h, ${minutes % 60}m` : `${minutes}m`
}

export function sessionRing(percent: number): string {
  const share = Math.min(100, Math.max(0, percent)) / 100
  const r = 4.6
  const cx = 6
  const cy = 6
  const head =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${FIGURE_PIXELS}" height="${FIGURE_PIXELS}" viewBox="0 0 12 12" ` +
    `fill="none" stroke="${FIGURE_COLOR}" stroke-width="1.1" stroke-linecap="round">` +
    `<circle cx="${cx}" cy="${cy}" r="${r}" stroke-opacity="0.35"/>`
  if (share <= 0) return `${head}</svg>`
  if (share >= 1) return `${head}<circle cx="${cx}" cy="${cy}" r="${r}"/></svg>`
  const angle = share * Math.PI * 2
  const x = (cx + r * Math.sin(angle)).toFixed(2)
  const y = (cy - r * Math.cos(angle)).toFixed(2)
  const large = share > 0.5 ? 1 : 0

  return `${head}<path d="M${cx} ${(cy - r).toFixed(2)}A${r} ${r} 0 ${large} 1 ${x} ${y}"/></svg>`
}

// The rounded square: two pixels narrower than square, 8.5 pixels to the
// ring's 10.5, its top and bottom on the ring's own, 1.4 and 10.6 on the
// grid, so the two sit level (owner, 2026-11-04, on sight: first a pixel
// higher than centred, then, zoomed in, a pixel lower and a pixel taller). Its outline is faint, as the
// ring's track, and the fill solid, measured on the square's own height, so
// the room left is the faint outline above the fill and nothing crosses its
// top. The shape is closed, so the fill can be clipped to it.
const SQUARE_SHAPE = 'M4.35 1.4h3.3a2 2 0 0 1 2 2v5.2a2 2 0 0 1-2 2h-3.3a2 2 0 0 1-2-2v-5.2a2 2 0 0 1 2-2z'
const SQUARE_TOP = 1.4
const SQUARE_BOTTOM = 10.6

/**
 * A rounded square, filled from its bottom to `percent` of its height, in
 * `color`: the row's grey, or the number's orange from 80, so the picture
 * turns with its number (owner, 2026-11-04).
 */
export function fillSquare(percent: number, color: string = FIGURE_COLOR): string {
  const share = Math.min(100, Math.max(0, percent)) / 100
  const height = (SQUARE_BOTTOM - SQUARE_TOP) * share
  const fill =
    share <= 0
      ? ''
      : `<clipPath id="fill-clip"><path d="${SQUARE_SHAPE}"/></clipPath>` +
        `<rect x="0" y="${(SQUARE_BOTTOM - height).toFixed(2)}" width="12" height="${height.toFixed(2)}" ` +
        `fill="${color}" fill-opacity="0.9" stroke="none" clip-path="url(#fill-clip)"/>`

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${FIGURE_PIXELS}" height="${FIGURE_PIXELS}" viewBox="0 0 12 12" ` +
    `fill="none" stroke="${color}" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="${SQUARE_SHAPE}" stroke-opacity="0.35"/>${fill}</svg>`
  )
}

// The offsets place the card one cell right of the figure, for a surface
// that draws it where the tree says; the desktop app floats it above the
// bar instead (see the tips above).
function drawTip({ Box, Text }: Table, words: string): RenderElement {
  return (
    <Box
      position="absolute"
      top={0}
      right={-(words.length + 3)}
      display="none"
      hover={{ display: 'flex' }}
      backgroundColor={TIP_BACKGROUND}
      paddingX={1}
      flexShrink={0}
    >
      <Text color={TIP_COLOR}>{words}</Text>
    </Box>
  )
}

function drawLabel({ Box, Text, Svg }: Table, name: string): RenderElement {
  return (
    <Box flexDirection="row" alignItems="center" gap={1} flexShrink={0}>
      {Svg !== undefined && (
        <Svg source={MARK_SVG} alt={MARK_ALT} width={MARK_PIXELS} height={MARK_PIXELS} />
      )}
      <Text bold color={NAME_COLOR}>
        {name}
      </Text>
    </Box>
  )
}

// Go commit is drawn as every other button in the row, files waiting or not:
// the owner did not want the filled one (2026-10-03). Only the yes of a
// question is drawn as the main action.
function drawRow(table: Table, look: Look, acts: Acts): RenderElement | null {
  const { Box, Text, Button } = table
  const { known, state } = look
  const plan = planOf(known, state, look.columns, look.isCheckDrawn, look.now)
  const files = known.repo?.files ?? null
  const isPushArmed = look.open !== null && look.open.kind === 'push'
  const canPush = isPushArmed || pushTarget(known.repo) !== null
  const hasMore = plan.more.length > 0 || plan.moreHasUpdate || plan.heavy !== ''
  const isHeavy = known.repo !== null && (known.heavy ?? 0) > 0
  const server = known.repo !== null ? (known.server ?? null) : null
  // Nothing waiting reads quieter than something waiting.
  const isCalm =
    (files === null || files === 0) &&
    !(known.repo?.online.kind === 'tracked' && known.repo.online.ahead > 0) &&
    known.pluginUpdate === null &&
    !isHeavy
  const asked = askedOf(known)
  const hasButtons =
    plan.hasCommit ||
    plan.hasFast ||
    canPush ||
    plan.hasUpdate ||
    hasMore

  // The row has nothing to say before git has named the project: no name, no
  // counts, no buttons. Nothing is drawn then, not an empty row.
  if (
    plan.name === '' &&
    plan.fill === '' &&
    plan.words === '' &&
    plan.heavy === '' &&
    plan.backupQuiet === '' &&
    !hasButtons &&
    asked.length === 0
  ) {
    return null
  }

  // Centered across the row: on the desktop a button is taller than a line of
  // text, and the label and the words should sit level with it. The name
  // stays at the start of the row; the words and the buttons take the room
  // that is left and sit at its far end (owner, 2026-10-03).
  //
  // The row is planned in cells, and the surface that draws it may find it
  // wider than the plan said: the answers were once drawn under the dot and
  // the ring (owner, 2026-11-16). So the far end drops onto a second line
  // where the row does not fit, and the surface decides that, not the plan.
  // A row whose words the layout is cutting stays on one line: wrapping
  // comes before shrinking, and the words would never be cut.
  return (
    <Box
      flexDirection="row"
      flexWrap={plan.isWordsCut ? 'nowrap' : 'wrap'}
      alignItems="center"
      gap={1}
      paddingRight={look.reserve}
    >
      {plan.name !== '' && drawLabel(table, plan.name)}
      {/* The answers to the reply's question, right after the name. */}
      {asked.length > 0 && (
        <Box
          flexDirection="row"
          alignItems="center"
          gap={1}
          flexShrink={0}
          marginLeft={table.Svg === undefined ? ASKED_GAP_CELLS - 1 : 0}
        >
          {table.Svg !== undefined && (
            <table.Svg
              source={ASKED_GAP_SVG}
              alt={ASKED_GAP_ALT}
              width={ASKED_GAP_PIXELS}
              height={8}
            />
          )}
          {asked.map((word, at) => (
            <Button
              key={`asked-${at}`}
              label={sendingOr(state, word, askedLabelOf(known, word))}
              onPress={() => acts.shortcut(word)}
            />
          ))}
        </Box>
      )}
      <Box
        flexDirection="row"
        alignItems="center"
        justifyContent="flex-end"
        gap={1}
        flexGrow={1}
        flexShrink={1}
      >
        {server !== null && table.Svg !== undefined && (
          <Box key="server-dot" flexShrink={0}>
            <table.Svg
              source={serverDot(server === 'up' ? SERVER_UP_COLOR : SERVER_DOWN_COLOR)}
              alt={server === 'up' ? SERVER_UP_ALT : SERVER_DOWN_ALT}
              width={SERVER_PIXELS}
              height={SERVER_PIXELS}
            />
            {drawTip(table, SERVER_TIP)}
          </Box>
        )}
        {server !== null && table.Svg !== undefined && (plan.session !== '' || plan.fill !== '') && (
          <table.Svg source={GROUP_GAP_SVG} alt={GROUP_GAP_ALT} width={GROUP_GAP_PIXELS} height={8} />
        )}
        {plan.session !== '' && (
          <Box
            key="usage-limit"
            flexShrink={0}
            flexDirection="row"
            alignItems="center"
            gap={table.Svg === undefined ? 1 : 0}
          >
            {table.Svg !== undefined ? (
              <table.Svg
                source={sessionRing(known.session ?? 0)}
                alt={SESSION_ALT}
                width={FIGURE_PIXELS}
                height={FIGURE_PIXELS}
              />
            ) : (
              <Text>S:</Text>
            )}
            {table.Svg !== undefined && (
              <table.Svg source={FIGURE_GAP_SVG} alt={FIGURE_GAP_ALT} width={FIGURE_GAP_PIXELS} height={8} />
            )}
            <Text>{plan.session}</Text>
            {table.Svg !== undefined && drawTip(table, sessionTipOf(known.sessionResets, look.now))}
          </Box>
        )}
        {plan.session !== '' && plan.fill !== '' && table.Svg !== undefined && (
          <table.Svg source={GROUP_GAP_SVG} alt={GROUP_GAP_ALT} width={GROUP_GAP_PIXELS} height={8} />
        )}
        {plan.fill !== '' && (
          <Box
            key="context-window"
            flexShrink={0}
            flexDirection="row"
            alignItems="center"
            gap={table.Svg === undefined ? 1 : 0}
          >
            {/* The number is words at every fill, so the spacer alone leaves
                the six (owner, 2026-11-04: as a button it carried its own
                padding, which pushed the picture away from its number). */}
            {table.Svg !== undefined ? (
              <table.Svg
                source={fillSquare(known.fill ?? 0, plan.isFillHigh ? FILL_HIGH_COLOR : FIGURE_COLOR)}
                alt={FILL_ALT}
                width={FIGURE_PIXELS}
                height={FIGURE_PIXELS}
              />
            ) : (
              <Text>C:</Text>
            )}
            {table.Svg !== undefined && (
              <table.Svg source={FIGURE_GAP_SVG} alt={FIGURE_GAP_ALT} width={FIGURE_GAP_PIXELS} height={8} />
            )}
            {plan.isFillHigh ? <Text color={FILL_HIGH_COLOR}>{plan.fill}</Text> : <Text>{plan.fill}</Text>}
            {table.Svg !== undefined && drawTip(table, FILL_TIP)}
          </Box>
        )}
        {plan.fill !== '' && table.Svg !== undefined && (
          <table.Svg source={GROUP_GAP_SVG} alt={GROUP_GAP_ALT} width={GROUP_GAP_PIXELS} height={8} />
        )}
        {plan.words !== '' && (
          <Box flexShrink={1}>
            <Text wrap="truncate-end" dimColor={isCalm}>
              {plan.words}
            </Text>
          </Box>
        )}
        {plan.backupQuiet !== '' && (
          <Box flexShrink={0}>
            <Button
              key="backup-age"
              plain
              label={plan.backupQuiet}
              onPress={() => acts.hideBackup()}
            />
          </Box>
        )}
        {look.isCheckDrawn && table.Svg !== undefined && (
          <Box flexShrink={0}>
            <table.Svg
              source={CHECK_SVG}
              alt={CHECK_ALT}
              width={CHECK_PIXELS}
              height={CHECK_PIXELS}
            />
          </Box>
        )}
        {hasButtons && (
          <Box flexDirection="row" gap={1} flexShrink={0}>
            {plan.hasCommit && (
              <Button
                key="go-commit"
                label={sendingOr(state, MAIN_SHORTCUT, commitLabelOf(known))}
                onPress={() => acts.shortcut(MAIN_SHORTCUT)}
              />
            )}
            {/* Push sits before Fast (owner, 2026-10-04). */}
            {canPush && isPushArmed && (
              <Button
                key="confirm-push"
                label={PUSH_OK_LABEL}
                variant="primary"
                onPress={() => acts.confirmPush()}
              />
            )}
            {canPush && !isPushArmed && (
              <Button key="push" label={pushLabelOf(state, known)} onPress={() => acts.askPush()} />
            )}
            {plan.hasFast && (
              <Button
                key={keyOf(plan.fastPhrase)}
                label={plan.fastLabel}
                onPress={() => acts.shortcut(plan.fastPhrase)}
              />
            )}
            {plan.hasUpdate && (
              <Button
                key="update-plugin"
                label={updateLabelOf(state, known)}
                onPress={() => acts.askUpdate()}
              />
            )}
            {hasMore && (
              <Button
                key="more"
                label={MORE_LABEL}
                onPress={() => acts.askMore(plan.more, plan.moreHasUpdate)}
              />
            )}
          </Box>
        )}
      </Box>
    </Box>
  )
}

// A question takes the row's place until it is answered. Cancel comes first
// and the keyboard starts on it: a stray Enter then takes the question back,
// and only a deliberate press pushes or pulls. Like the plain row, the name
// stays at the start and the rest sits at the far end (owner, 2026-10-04). The words are never cut, so
// the address is always read whole: where they do not fit beside the
// buttons, they wrap and the buttons move to a row of their own.
function drawQuestion(
  table: Table,
  look: Look,
  said: string,
  yes: { key: string; label: string; onPress: () => void },
  acts: Acts,
): RenderElement {
  const { Box, Text, Button } = table
  const name = labelOf(look.known)
  const isOneRow =
    name.length + 1 + said.length + buttonsWidth(['Cancel', yes.label]) <= look.columns
  const buttons = (
    <Box flexDirection="row" gap={1} flexShrink={0}>
      <Button key="cancel" label="Cancel" autoFocus onPress={() => acts.cancel()} />
      <Button key={yes.key} label={yes.label} variant="primary" onPress={yes.onPress} />
    </Box>
  )

  if (isOneRow) {
    return (
      <Box flexDirection="row" alignItems="center" gap={1} paddingRight={look.reserve}>
        {name !== '' && drawLabel(table, name)}
        <Box
          flexDirection="row"
          alignItems="center"
          justifyContent="flex-end"
          gap={1}
          flexGrow={1}
          flexShrink={1}
        >
          <Box flexShrink={1}>
            <Text bold>{said}</Text>
          </Box>
          {buttons}
        </Box>
      </Box>
    )
  }

  return (
    <Box flexDirection="column" paddingRight={look.reserve}>
      <Box flexDirection="row" gap={1}>
        {name !== '' && drawLabel(table, name)}
        <Box flexDirection="row" justifyContent="flex-end" flexGrow={1} flexShrink={1}>
          <Text bold wrap="wrap">
            {said}
          </Text>
        </Box>
      </Box>
      <Box flexDirection="row" justifyContent="flex-end">
        {buttons}
      </Box>
    </Box>
  )
}

// The gap between the rows of More's buttons, on a surface that draws
// pictures: the row gap of one cell came out a third of the gap between two
// buttons on the desktop, so each button carries a transparent spacer this
// tall above it, and the two gaps read the same (owner, 2026-11-04: "the same
// gap as between the buttons"). The terminal keeps its row of gap.
const MORE_ROW_GAP_PIXELS = 5
const MORE_ROW_GAP_SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="${MORE_ROW_GAP_PIXELS}" ` +
  `viewBox="0 0 1 ${MORE_ROW_GAP_PIXELS}">` +
  `<rect width="1" height="${MORE_ROW_GAP_PIXELS}" fill="#000000" fill-opacity="0"/>` +
  '</svg>'
const MORE_ROW_GAP_ALT = 'Row gap'
// One of More's buttons, with the spacer above it where pictures are drawn.
function spacedInMore(table: Table, key: string, button: RenderElement): RenderElement {
  const { Box, Svg } = table

  if (Svg === undefined) {
    return button
  }

  return (
    <Box key={`spaced-${key}`} flexDirection="column" alignItems="flex-end" flexShrink={0}>
      <Svg source={MORE_ROW_GAP_SVG} alt={MORE_ROW_GAP_ALT} width={1} height={MORE_ROW_GAP_PIXELS} />
      {button}
    </Box>
  )
}

// More lists the shortcuts that have no room in the row, in the row's place.
// The buttons wrap onto further rows where one row is too narrow for them.
function drawMore(
  table: Table,
  look: Look,
  open: Extract<ProjectBandAsk, { kind: 'more' }>,
  acts: Acts,
): RenderElement {
  const { Box, Button } = table
  const name = labelOf(look.known)
  const heavy = heavyWordsOf(look.known)

  // The logo and the name stay at the top, however many rows the buttons wrap
  // onto (owner, 2026-11-05).
  return (
    <Box flexDirection="row" alignItems="flex-start" gap={1} paddingRight={look.reserve}>
      {name !== '' && drawLabel(table, name)}
      {/* The buttons sit at the far end, as in the plain row (owner, 2026-10-04). */}
      <Box
        flexDirection="row"
        flexWrap="wrap"
        alignItems="center"
        justifyContent="flex-end"
        columnGap={1}
        rowGap={1}
        flexGrow={1}
        flexShrink={1}
      >
        {/* The heavy things wait here, first in the list, and not in the row
            (owner, 2026-11-12). A press lists them again. */}
        {heavy !== '' &&
          spacedInMore(
            table,
            'heavy',
            <Button key="heavy" label={heavy} onPress={() => acts.recheckHeavy()} />,
          )}
        {open.phrases
          .filter(phrase => phrase !== UPDATE_SHORTCUT)
          .map(phrase =>
            spacedInMore(
              table,
              keyOf(phrase),
              <Button
                key={keyOf(phrase)}
                label={sendingOr(
                  look.state,
                  phrase,
                  buttonTextOf(
                    phrase,
                    look.known.isFast === true,
                    false,
                    look.known.isConversation === true,
                  ),
                )}
                onPress={() => acts.shortcut(phrase)}
              />,
            ),
          )}
        {open.hasUpdate &&
          spacedInMore(
            table,
            'update-plugin',
            <Button
              key="update-plugin"
              label={updateLabelOf(look.state, look.known)}
              onPress={() => acts.askUpdate()}
            />,
          )}
        {/* The kit's update comes last, beside the button that closes the list. */}
        {open.phrases.includes(UPDATE_SHORTCUT) &&
          spacedInMore(
            table,
            keyOf(UPDATE_SHORTCUT),
            <Button
              key={keyOf(UPDATE_SHORTCUT)}
              label={sendingOr(
                look.state,
                UPDATE_SHORTCUT,
                buttonTextOf(UPDATE_SHORTCUT, false, isKitUpdateWaiting(look.known)),
              )}
              onPress={() => acts.shortcut(UPDATE_SHORTCUT)}
            />,
          )}
        {spacedInMore(
          table,
          'cancel',
          <Button key="cancel" label={CLOSE_LABEL} onPress={() => acts.cancel()} />,
        )}
      </Box>
    </Box>
  )
}

function drawBand(table: Table, look: Look, acts: Acts): RenderElement | null {
  const open = look.open

  // A push waiting for its OK keeps the row: only the button changes.
  if (open === null || open.kind === 'push') {
    return drawRow(table, look, acts)
  }

  if (open.kind === 'update') {
    return drawQuestion(
      table,
      look,
      open.url === null
        ? `Update the ProjectOS plugin in ${open.dir}?`
        : `Update the ProjectOS plugin in ${open.dir} from ${open.url}?`,
      { key: 'confirm-update', label: 'Update', onPress: () => acts.confirmUpdate() },
      acts,
    )
  }

  return drawMore(table, look, open, acts)
}

// THE WORK. Every function that is handed `$` sits at the top of this file:
// the engine reads a module before it loads it, and follows `$` only into
// functions declared here.

// What this copy of the code is doing right now. It lives in the module and
// not in the session's values: a reload that drops the code drops the work.
const work: {
  startFolder: string
  /**
   * True for a conversation that began in the app's waiting folder, until
   * its first prompt enters.
   */
  isUnstarted: boolean
  /**
   * The folder the kit's files are in, as the last pass found it: the
   * owner's folder in an external project, the repository's top elsewhere.
   */
  kitTop: string | null
  /** The row was asked for at least once, so somebody may be looking. */
  isSeen: boolean
  /** Starts the first pass; set when the session starts. */
  wake: (() => void) | null
  /** The band's own id, as the engine named it at the last drawing. */
  bandId: string
  isGathering: boolean
  isAnotherPassWanted: boolean
  /** How many passes were asked for so far. */
  passes: number
  isCheckingPlugin: boolean
  isCheckingHeavy: boolean
  isCheckingServer: boolean
  /** The repository the heavy files were last listed in, and when next. */
  heavyTop: string
  heavyNotBefore: number
  timer: { cancel: () => void } | null
  lastShortcut: { phrase: string; at: number } | null
  /** The push or update this copy of the code has in flight. */
  running: ProjectBandBusy
  /** The count of files under way, and the repository it counts. */
  counting: Promise<Counted | null> | null
  countingTop: string
  /** How the last count ended decides when the next may start. */
  filesTop: string
  filesWaitMs: number
  filesNotBefore: number
  /** How many drawings of the row are under way, and who waits for them. */
  drawing: number
  afterDrawing: (() => void)[]
  /** The project's name, as git gave it for one repository: asked once. */
  project: { top: string; name: string } | null
  /**
   * Whether fast mode is on in this conversation. Kept here too, because a
   * compaction empties the session's values while the mode goes on.
   */
  isFast: boolean
  /** Whether Go conversation is on in this conversation; kept here the same way. */
  isConversation: boolean
  /** The backup's age the owner hid its words at; kept here the same way. */
  backupHidden: number | null
  /** Why the main loop's last model response stopped, until its turn ends. */
  lastStop: string | null
  /** Prompts entered so far: a read of the conversation started before one is stale. */
  prompts: number
  /**
   * The waiting files this conversation changed, with the conversation and
   * the repository they belong to. Null until they are first read.
   */
  own: OwnFiles | null
  /** The waiting files read as another chat's, as git names them. */
  elsewhere: Set<string>
  /** When this conversation's tools ran, since the last count used them. */
  toolTimes: ToolTime[]
  /** The records of old conversations were cleared by this copy of the code. */
  isOwnCleared: boolean
  /** The conversation the row last began in; empty until one is known. */
  conversation: string
  /** A start of the row has finished at least once. */
  isBegun: boolean
  /** How many starts of the row are under way. */
  beginning: number
  /** A look at the row is asking which conversation this is. */
  isNoticing: boolean
  /** A look found the window's values since they were last found gone. */
  hadFacts: boolean
} = {
  startFolder: '',
  isUnstarted: false,
  kitTop: null,
  isSeen: false,
  wake: null,
  bandId: 'above-prompt',
  isGathering: false,
  isAnotherPassWanted: false,
  passes: 0,
  isCheckingPlugin: false,
  isCheckingHeavy: false,
  isCheckingServer: false,
  heavyTop: '',
  heavyNotBefore: 0,
  timer: null,
  lastShortcut: null,
  running: { isPushing: false, isUpdating: false, sending: [] },
  counting: null,
  countingTop: '',
  filesTop: '',
  filesWaitMs: 0,
  filesNotBefore: 0,
  drawing: 0,
  afterDrawing: [],
  project: null,
  isFast: false,
  isConversation: false,
  backupHidden: null,
  lastStop: null,
  prompts: 0,
  own: null,
  elsewhere: new Set(),
  toolTimes: [],
  isOwnCleared: false,
  conversation: '',
  isBegun: false,
  beginning: 0,
  isNoticing: false,
  hadFacts: false,
}

function note($: Dollar, what: string, error: unknown): void {
  try {
    const said = error instanceof Error ? error.message : String(error)

    $.ui.log(`project band: ${what}: ${withoutSecrets(said).slice(0, 300)}`, {
      to: 'debug',
    })
  } catch {
    // A log line that cannot be written is not worth a second failure.
  }
}

// Work started by a press or a timer runs on after the hook returned, so
// nothing waits on it, and a failure in it lands in the debug log alone.
function inBackground($: Dollar, what: string, job: () => Promise<void>): void {
  void job().catch(error => note($, what, error))
}

// Resolves once no drawing of the row is under way. The wait is bounded: a
// drawing that never ends must not hold every later write back for good.
function drawingOver($: Dollar): Promise<void> {
  if (work.drawing <= 0) {
    return Promise.resolve()
  }

  return new Promise(resolve => {
    let timer: { cancel: () => void } | null = null
    const done = (): void => {
      try {
        timer?.cancel()
      } catch {
        // A timer that cannot be stopped fires into a settled promise.
      }

      resolve()
    }

    work.afterDrawing.push(done)

    try {
      timer = $.clock.after(DRAWING_WAIT_MS, done)
    } catch {
      // No clock to wait on: the end of the drawing alone decides.
    }
  })
}

// A write of one of the session's values. Claude Code refuses a write for as
// long as this plugin's row is being drawn, whoever makes it. So a write
// first lets the row's own drawing end. The moment can still be taken, by a
// drawing that has just been asked for or by another mod around this one, so
// a refused write waits a little and tries again, and only a write refused
// every time is given up.
async function retried($: Dollar, job: () => Promise<unknown>): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    if (work.drawing > 0) {
      await drawingOver($)
      // The drawing has ended here, but Claude Code has yet to hear of it.
      // One question to it first lets the answer of the drawing arrive.
      await $.clock.now()
    }

    try {
      await job()

      return
    } catch (error) {
      if (attempt >= WRITE_TRIES) {
        throw error
      }

      await $.clock.sleep(WRITE_WAIT_MS)
    }
  }
}

// An unchanged value is not written, so the row is not drawn again for it.
async function writeFacts(
  $: Dollar,
  change: (now: ProjectBandFacts | null) => ProjectBandFacts | null,
): Promise<void> {
  const now = await read($, facts)

  if (JSON.stringify(change(now)) !== JSON.stringify(now)) {
    await retried($, () => update($, facts, change))
  }
}

async function writeAsk($: Dollar, open: ProjectBandAsk | null): Promise<void> {
  await retried($, () => update($, ask, () => open))
}

async function writeBusy(
  $: Dollar,
  change: (now: ProjectBandBusy) => ProjectBandBusy,
): Promise<void> {
  await retried($, () => update($, busy, change))
}

async function homeOf($: Dollar): Promise<string | undefined> {
  return nonEmpty(await $.env.get('USERPROFILE')) ?? nonEmpty(await $.env.get('HOME'))
}

// The session's project root is the folder it was opened in. It follows a
// deliberate move (a worktree, /cd) and ignores a shell's cd.
async function folderOf($: Dollar): Promise<string> {
  try {
    const root = nonEmpty(await $.session.root())

    // A conversation the app has handed over to its project, while the
    // session still names the waiting folder, is in the project.
    if (
      root !== undefined &&
      !(isWaitingFolder(root) && work.startFolder !== '' && !isWaitingFolder(work.startFolder))
    ) {
      return root
    }
  } catch {
    // Fall back to the folder the session started in.
  }

  return work.startFolder
}

// The session's first value: nothing known yet. Every later write adds to
// it, so it has to be there before the first pass.
async function writeStart($: Dollar): Promise<void> {
  await writeFacts($, now =>
    now === null ? { project: null, repo: null, shortcuts: [], pluginUpdate: null } : now,
  )
}

// The project's name. Inside a repository it is the repository's name as its
// online address spells it, or the top folder's name when it has no online
// copy; git is asked once per repository and the answer is kept, so a later
// pass costs no git for it. Outside a repository it is the name of the folder
// the session was opened in.
async function projectOf($: Dollar, top: string | null, folder: string): Promise<string | null> {
  if (top === null) {
    // Git did not say where the folder is. Inside a repository whose name is
    // already known that is a git that failed for a moment, and the row keeps
    // the name it shows: a failure must not rename the project.
    if (work.project !== null && folder !== '' && isInside(folder, work.project.top)) {
      return work.project.name
    }

    const name = nonEmpty(nameOf(folder))

    return name === undefined ? null : cutToLabel(name)
  }

  if (work.project !== null && isSamePath(work.project.top, top)) {
    return work.project.name
  }

  const asked = await git($, ['remote', 'get-url', 'origin'], top, LOCAL_GIT_MS)
  const named = asked.code === 0 ? repoNameIn(firstLine(asked.out)) : undefined
  const name = named ?? nonEmpty(nameOf(top))

  if (name === undefined) {
    return null
  }

  // An answer that ran out of time is not kept: the next pass asks again.
  if (!asked.isTimeout) {
    work.project = { top, name: cutToLabel(name) }
  }

  return cutToLabel(name)
}

// The plugin copy of the kit, in a pass of its own: its online check can wait
// on the network for many seconds, and nothing else waits for it.
function startPluginPass($: Dollar): void {
  if (work.isCheckingPlugin) {
    return
  }

  work.isCheckingPlugin = true
  inBackground($, 'checking the plugin copy failed', async () => {
    try {
      const configDir = nonEmpty(await $.env.get('CLAUDE_CONFIG_DIR'))
      const { update: pluginUpdate, kitHead } = await pluginUpdateOf(
        $,
        configDir,
        await homeOf($),
      )

      await writeFacts($, now => (now === null ? now : { ...now, pluginUpdate, kitHead }))
    } finally {
      work.isCheckingPlugin = false
    }
  })
}

// The address the project's CLAUDE.md names, read the way the shortcuts are:
// the git top folder first, then the session folder.
async function serverUrlOf($: Dollar, folders: readonly string[]): Promise<string | null> {
  for (const folder of folders) {
    try {
      const url = serverUrlIn(await $.fs.read(joinPath(folder, 'CLAUDE.md')))

      if (url !== null) {
        return url
      }
    } catch {
      // No CLAUDE.md in this folder: no address from it.
    }
  }

  return null
}

// Whether the address answers, in a pass of its own so that nothing waits
// for it. Any answer at all counts as open, whatever its status: the server
// is there. No answer within the wait, or a refusal, counts as closed. Who
// started the server does not matter, only whether the address answers.
function startServerPass($: Dollar, folders: readonly string[]): void {
  if (work.isCheckingServer) {
    return
  }

  work.isCheckingServer = true
  inBackground($, 'checking the local server failed', async () => {
    try {
      const url = await serverUrlOf($, folders)

      if (url === null) {
        await writeFacts($, now => (now === null ? now : { ...now, server: null }))

        return
      }

      const isUp = await new Promise<boolean>(resolve => {
        let timer: { cancel: () => void } | null = null
        const done = (answer: boolean): void => {
          try {
            timer?.cancel()
          } catch {
            // A timer that cannot be stopped fires into a settled promise.
          }

          resolve(answer)
        }

        try {
          timer = $.clock.after(SERVER_WAIT_MS, () => done(false))
        } catch {
          // No clock to wait on: the address alone decides.
        }

        $.http.fetch(url).then(
          () => done(true),
          () => done(false),
        )
      })

      await writeFacts($, now => (now === null ? now : { ...now, server: isUp ? 'up' : 'down' }))
    } finally {
      work.isCheckingServer = false
    }
  })
}

// The heavy things in the project, in a pass of its own: the kit's listing
// walks every folder, which can take a while, and nothing waits for it. It
// runs where the project carries the listing, once per half hour. A run that
// failed keeps what the row shows. A pass the owner asked for by a press says
// what it found, since the row may look the same before and after.
function startHeavyPass($: Dollar, top: string, isAsked = false): void {
  if (work.isCheckingHeavy) {
    return
  }

  work.isCheckingHeavy = true
  inBackground($, 'listing the heavy files failed', async () => {
    try {
      const now = await $.clock.now()

      if (isSamePath(work.heavyTop, top) && now < work.heavyNotBefore) {
        return
      }

      work.heavyTop = top
      work.heavyNotBefore = now + HEAVY_CHECK_MS

      let script: string | null = null

      for (const place of HEAVY_SCRIPTS) {
        if (script === null && (await $.fs.exists(`${top}/${place}`))) {
          script = place
        }
      }

      if (script === null) {
        await writeFacts($, now => (now === null ? now : { ...now, heavy: null }))

        return
      }

      const ran = await $.process.run(['node', script], { cwd: top, timeoutMs: HEAVY_RUN_MS })

      if (ran.exitCode === 0 && !ran.isStdoutTruncated) {
        const heavy = heavyIn(ran.stdout)

        await writeFacts($, now =>
          now === null ? now : { ...now, heavy: heavy > 0 ? heavy : null },
        )

        if (isAsked) {
          $.ui.toast(
            heavy > 0 ? `Still ${countOf(heavy, 'heavy file')}.` : 'No heavy files any more.',
          )
        }
      } else if (isAsked) {
        $.ui.toast('Could not check for heavy files. Try again in a moment.')
      }
    } finally {
      work.isCheckingHeavy = false
    }
  })
}

// A press on the heavy words lists again, at once. The listing runs once per
// half hour on its own, so without this the list goes on naming a heavy file
// for up to half an hour after it is gone.
async function recheckHeavy($: Dollar, columns: number): Promise<void> {
  // Pressed in More: the list has done its job and the row comes back.
  if ((await read($, ask)) !== null) {
    await closeAsk($)
    await ringBack($, ['more'], columns)
  }

  // The listing is the kit's own, so it runs where the kit's files are: the
  // owner's folder in an external project, the repository's top elsewhere.
  const top = work.kitTop ?? (await read($, facts))?.repo?.top ?? null

  if (top === null) {
    return
  }

  if (work.isCheckingHeavy) {
    $.ui.toast('Still checking for heavy files.')

    return
  }

  work.heavyNotBefore = 0
  $.ui.toast('Checking for heavy files...')
  startHeavyPass($, top, true)
}

// How old the newest backup is, in whole days. Asked only where the project
// carries the shortcut that makes one. A project with no backups folder, or
// with no ZIP in it, answers null and the row says nothing: the owner may
// keep the ZIPs somewhere else, so a missing one is not read as never.
async function backupOf(
  $: Dollar,
  top: string,
  shortcuts: readonly string[],
): Promise<{ days: number } | null> {
  try {
    if (!shortcuts.includes(BACKUP_SHORTCUT)) {
      return null
    }

    const dir = joinPath(top, BACKUP_FOLDER)

    if (!(await $.fs.exists(dir))) {
      return null
    }

    let newest = 0

    for (const entry of await $.fs.list(dir)) {
      if (entry.kind === 'file' && /\.zip$/i.test(entry.name) && entry.mtimeMs > newest) {
        newest = entry.mtimeMs
      }
    }

    if (newest === 0) {
      return null
    }

    return { days: Math.max(0, Math.floor(((await $.clock.now()) - newest) / DAY_MS)) }
  } catch (error) {
    note($, 'reading the age of the backup failed', error)

    return null
  }
}

// Writes whether fast mode is on, here and in the session's values.
async function setAsked($: Dollar, asked: readonly string[]): Promise<void> {
  await writeFacts($, now =>
    now === null || askedOf(now).join('\n') === asked.join('\n') ? now : { ...now, asked: [...asked] },
  )
}

async function setFast($: Dollar, isFast: boolean): Promise<void> {
  work.isFast = isFast
  await writeFacts($, now => (now === null ? now : { ...now, isFast }))
}

// Writes whether Go conversation is on, here and in the session's values.
async function setConversation($: Dollar, isConversation: boolean): Promise<void> {
  work.isConversation = isConversation
  await writeFacts($, now => (now === null ? now : { ...now, isConversation }))
}

// A press on the backup's quiet words: they leave the row at the age they
// show, and nothing is sent. An older backup shows them again.
async function hideBackup($: Dollar): Promise<void> {
  const days = (await read($, facts))?.backup?.days

  if (days === undefined) {
    return
  }

  work.backupHidden = days
  await writeFacts($, now => (now === null ? now : { ...now, backupHidden: days }))
}

// AN EXTERNAL PROJECT (2026-12-25). ProjectOS sits with a project in one of
// two ways. Internal: the kit lives inside the project's own repository, so
// the folder the session opened on, its repository and the kit's files are
// one place. That is every project with no project-os/Code-folder.json.
// External: the session's folder is the owner's, holding the kit's files and
// his records, and the code is a client's repository in a folder inside it,
// which that file names (the folder guard, THE CLIENT'S FOLDER, has the
// whole rule; the reading here is the same one). The row then reads two
// places. The name, the branch, the counts and the push are the client's
// repository's, since that is the work the owner follows. The shortcuts,
// the kit's marker and commit, the backup, the heavy list and the local
// address are his folder's. Left as it was, the row counted his records and
// showed none of the client's code.
const CODE_SETTING = 'project-os/Code-folder.json'
// Never the client's folder: the kit's own folders, and the tools'.
const NEVER_CODE: readonly string[] = [
  'project-os',
  '.claude',
  '.codex',
  '.git',
  '.tmp',
  'plans',
  'backups',
  'features',
  'node_modules',
]

// The folder a setting names, as written there, or null when it names
// nothing a client's folder can be: no folder, one outside the project, or
// one of the kit's own.
function clientFolderIn(text: string): string | null {
  let kept: unknown

  try {
    kept = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    return null
  }

  const folder =
    typeof kept === 'object' && kept !== null ? (kept as { folder?: unknown }).folder : null
  const named =
    typeof folder === 'string'
      ? folder
          .trim()
          .replace(/\\/g, '/')
          .replace(/^(?:\.\/)+/, '')
          .replace(/\/+$/, '')
      : ''

  if (named === '' || /^(?:[A-Za-z]:|\/|~)/.test(named)) {
    return null
  }

  const parts = named.split('/')

  if (parts.some(part => part === '' || part === '.' || part === '..')) {
    return null
  }

  return NEVER_CODE.includes((parts[0] ?? '').toLowerCase()) ? null : named
}

type Repository = { top: string; gitDir: string }

// The folder the kit's files are in, looked for as the plugin and the folder
// guard look for it: the nearest folder at or above the session's own that
// carries the kit's marker. Null where there is none.
async function kitAbove($: Dollar, folder: string): Promise<string | null> {
  let dir: string | null = folder

  for (let step = 0; step < 64 && dir !== null && dir !== ''; step += 1) {
    const here: string = dir
    const found = await Promise.all(
      KIT_MARKERS.map(marker => $.fs.exists(joinPath(here, marker)).catch(() => false)),
    )

    if (found.some(Boolean)) {
      return here
    }

    const above: string | null = parentOf(here)

    dir = above === null || isSamePath(above, here) ? null : above
  }

  return null
}

// The client's folder the project's setting names, with the owner's folder
// above it, or null for an internal project. A folder with no .git of its
// own is no client's folder: the plugin says so when the session starts.
async function clientNamed(
  $: Dollar,
  folder: string,
): Promise<{ kit: string; client: string } | null> {
  const kit = await kitAbove($, folder)

  if (kit === null) {
    return null
  }

  try {
    const named = clientFolderIn(await $.fs.read(joinPath(kit, CODE_SETTING)))

    if (named === null) {
      return null
    }

    const client = joinPath(kit, named)

    return (await $.fs.exists(joinPath(client, '.git'))) ? { kit, client } : null
  } catch {
    // No setting there: an internal project.
    return null
  }
}

// What git says of the client's folder: the repository whose top it is,
// 'other' when it is only a folder inside another one, and 'silent' when git
// gave no answer. The prefix is empty exactly at a repository's top, so no
// two spellings of a path are compared, and a linked folder reads right.
async function clientAnswer(
  $: Dollar,
  client: string,
  home: string | undefined,
): Promise<Repository | 'other' | 'silent'> {
  const asked = await git(
    $,
    ['rev-parse', '--show-toplevel', '--git-common-dir', '--show-prefix'],
    client,
    LOCAL_GIT_MS,
  )
  const [top = '', named = '', prefix = ''] = asked.out.split(/\r?\n/).map(line => line.trim())

  if (asked.code !== 0 || top === '') {
    return 'silent'
  }

  if (prefix !== '') {
    return 'other'
  }

  return {
    top,
    gitDir: (named === '' ? null : placeOf(named, client, home)) ?? joinPath(top, '.git'),
  }
}

// Which repository the row follows, and the folder the kit's files are in.
// Everything that reads or pushes asks here, so the row can never count one
// repository and push the other (review 2026-12-25: a press on Push sent the
// owner's records and left the client's commits waiting). `silent` names a
// client's folder git gave no answer about: never read as the owner's own
// repository, which is a different project. A `kit` with no `where` is a new
// project: the kit is installed, and its first commit has not made the
// repository yet.
type Place =
  | { kind: 'found'; folder: string; where: Repository | null; kit: string | null }
  | { kind: 'silent'; kit: string; client: string }

async function currentPlace($: Dollar, home: string | undefined): Promise<Place> {
  const folder = await folderOf($)

  if (folder === '') {
    return { kind: 'found', folder, where: null, kit: null }
  }

  const [own, named] = await Promise.all([
    whereOf($, folder, home),
    clientNamed($, folder),
  ])

  if (named !== null) {
    const answer = await clientAnswer($, named.client, home)

    if (answer === 'silent') {
      return { kind: 'silent', kit: named.kit, client: named.client }
    }

    if (answer !== 'other') {
      return { kind: 'found', folder, where: answer, kit: named.kit }
    }
  }

  if (own === 'none') {
    return { kind: 'found', folder, where: null, kit: await kitAbove($, folder) }
  }

  return { kind: 'found', folder, where: own, kit: own?.top ?? null }
}

// What the kit's own files say of the project: the shortcuts its CLAUDE.md
// carries, whether it stands on the kit, and on which of its commits.
async function kitPartOf(
  $: Dollar,
  kit: string,
  folder: string,
): Promise<
  Required<
    Pick<ProjectBandFacts, 'shortcuts' | 'isUpdateByLink' | 'hasKit' | 'kitCommit' | 'hasResearch'>
  >
> {
  const [listed, hasKit, kitCommit, hasResearch] = await Promise.all([
    shortcutsOf($, [kit, folder]),
    // The kit's marker file, in either spelling.
    Promise.all(
      KIT_MARKERS.map(marker => $.fs.exists(joinPath(kit, marker)).catch(() => false)),
    )
      .then(found => found.some(Boolean))
      // The kit repository carries the marker as a template, and is never a
      // project to update.
      .then(async found =>
        found &&
        !(
          (await $.fs.exists(joinPath(kit, 'hooks/dispatch.mjs')).catch(() => false)) &&
          (await $.fs
            .exists(joinPath(kit, '.claude-plugin/plugin.json'))
            .catch(() => false))
        ),
      ),
    // The kit commit the project stands on, when it records one.
    $.fs.read(joinPath(kit, KIT_VERSION_FILE)).then(
      text => {
        const kept: unknown = JSON.parse(text)
        const commit =
          typeof kept === 'object' && kept !== null ? (kept as { commit?: unknown }).commit : null

        return typeof commit === 'string' && /^[0-9a-f]{7,64}$/.test(commit) ? commit : null
      },
      () => null,
    ).catch(() => null),
    // A Claude Code that cannot list its commands offers no such button.
    $.command.list().then(
      listed => listed.some(one => one.name === RESEARCH_COMMAND),
      () => false,
    ),
  ])
  // A project that carries the kit gets the update button, phrase or not.
  const isUpdateByLink = hasKit && !listed.includes(UPDATE_SHORTCUT)
  const shortcuts = isUpdateByLink
    ? SHORTCUTS.filter(phrase => phrase === UPDATE_SHORTCUT || listed.includes(phrase))
    : listed

  return { shortcuts, isUpdateByLink, hasKit, kitCommit, hasResearch }
}

// The repository the session is in: the branch, its online copy, the
// shortcuts, and the count of files.
async function passRepo($: Dollar): Promise<void> {
  const home = await homeOf($)
  const place = await currentPlace($, home)

  // Git gave no answer about the client's folder. The row keeps what the last
  // pass showed of this project, and with nothing to keep it is the label
  // alone. The next pass asks again.
  if (place.kind === 'silent') {
    const isKept = work.kitTop !== null && isSamePath(work.kitTop, place.kit)

    work.kitTop = place.kit
    await writeFacts($, now =>
      now === null || (isKept && now.repo !== null)
        ? now
        : {
            ...now,
            project: cutToLabel(nameOf(place.client)),
            repo: null,
            shortcuts: [],
            isNew: false,
          },
    )

    return
  }

  // In an external project the repository the row follows is the client's,
  // and the kit's files are in the owner's folder above it.
  const { folder, where, kit: kitTop } = place

  work.kitTop = kitTop
  // The start screen's waiting folder is no project: its name is not shown.
  const isWaiting = where === null && isWaitingFolder(folder)
  const project = isWaiting ? null : await projectOf($, where?.top ?? null, folder)

  // Outside a git repository the row is the label alone. Only a new project
  // that carries the kit has its buttons too: the install makes no
  // repository, the first Go commit does, and until then the row of a fresh
  // install stood empty (owner, 2026-12-25).
  if (where === null) {
    const isNew = kitTop !== null && !isWaiting
    const part = isNew ? await kitPartOf($, kitTop, folder) : { shortcuts: [] }

    await writeFacts($, now =>
      now === null
        ? now
        : {
            ...now,
            project,
            repo: null,
            ...part,
            isNew,
            pluginUpdate: null,
            heavy: null,
            backup: null,
            server: null,
            isUnstarted: work.isUnstarted,
          },
    )

    return
  }

  // The project's name is written before the rest is asked: it is the row's
  // label, and the label never waits for the counts.
  await writeFacts($, now => (now === null ? now : { ...now, project }))

  // The kit's files sit at the repository's top, and in an external project
  // in the owner's folder above the client's repository.
  const kit = kitTop ?? where.top

  startPluginPass($)
  startHeavyPass($, kit)
  startServerPass($, [kit, folder])

  const counting = countFiles($, where.top)
  const [part, kitPart] = await Promise.all([
    branchPartOf($, where, home),
    kitPartOf($, kit, folder),
  ])
  const [counted, backup] = await Promise.all([
    countWithin($, counting, FILES_GRACE_MS),
    backupOf($, kit, kitPart.shortcuts),
  ])

  // While a count is still under way the row keeps the number it shows.
  await writeFacts($, now => {
    if (now === null) {
      return now
    }

    const shown =
      now.repo !== null && isSamePath(now.repo.top, part.top)
        ? { files: now.repo.files, others: now.repo.others ?? null }
        : NOT_COUNTED

    return {
      ...now,
      repo: { ...part, ...(counted.isDone ? (counted.count ?? NOT_COUNTED) : shown) },
      ...kitPart,
      isNew: false,
      isUnstarted: work.isUnstarted,
      backup,
    }
  })

  if (!counted.isDone) {
    inBackground($, 'writing the count of files failed', async () => {
      const count = (await counting) ?? NOT_COUNTED

      await writeFacts($, now =>
        now === null || now.repo === null || !isSamePath(now.repo.top, part.top)
          ? now
          : { ...now, repo: { ...now.repo, ...count } },
      )
    })
  }
}

// The five-hour window among the rate-limit windows the engine reports, by
// its kind, read loosely: "five_hour" today, and any spelling that names five
// hours tomorrow. Null when no window is reported, off a subscription or
// before the first reading.
type SessionWindow = { percent: number; resetsAt: string | null }

function sessionWindowOf(
  limits: ReadonlyArray<{ kind: string; percentUsed: number; resetsAt?: string }>,
): SessionWindow | null {
  const window = limits.find(limit => /five|5/i.test(limit.kind))

  return window === undefined ? null : { percent: window.percentUsed, resetsAt: window.resetsAt ?? null }
}

// The window is the account's, not one conversation's, so its last reading
// is kept in the plugin's own store and shown until a new one lands: a
// window starts with no reading until a reply finishes, and a stopped turn
// brings none, which left the ring hidden after every restart (owner,
// 2026-11-04, "Keep last"). A reading older than the window itself is stale
// and is not shown.
const SESSION_WINDOW_KEY = 'session-window'
const SESSION_WINDOW_MS = 5 * 60 * 60_000

type SessionWindowKept = SessionWindow & { at: number }

function asSessionWindow(value: unknown): SessionWindowKept | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }

  const { percent, at, resetsAt } = value as Partial<SessionWindowKept>

  return typeof percent === 'number' && typeof at === 'number'
    ? { percent, at, resetsAt: typeof resetsAt === 'string' ? resetsAt : null }
    : null
}

/** The window's reading to show: the reported one, else the kept one while it is fresh. */
async function sessionWindowShown($: Dollar, reported: SessionWindow | null): Promise<SessionWindow | null> {
  try {
    if (reported !== null) {
      await $.store.set(SESSION_WINDOW_KEY, { ...reported, at: await $.clock.now() })

      return reported
    }

    const kept = asSessionWindow(await $.store.get(SESSION_WINDOW_KEY))

    if (kept === null) {
      return null
    }

    const age = (await $.clock.now()) - kept.at

    return age >= 0 && age < SESSION_WINDOW_MS ? { percent: kept.percent, resetsAt: kept.resetsAt } : null
  } catch (error) {
    note($, 'keeping the window\'s reading failed', error)

    return reported
  }
}

// The facts a window's reading writes: its percentage, its reset time, and,
// while a reset time is known, the minute, so the row draws each minute and
// the card's time left stays true.
async function sessionFacts(
  $: Dollar,
  shown: SessionWindow | null,
): Promise<Pick<ProjectBandFacts, 'session' | 'sessionResets' | 'minute'>> {
  const resetsAt = shown?.resetsAt ?? null

  return {
    session: shown?.percent ?? null,
    sessionResets: resetsAt,
    ...(resetsAt === null ? {} : { minute: Math.floor((await $.clock.now()) / 60_000) }),
  }
}

// The size the app's own context figure is measured against, in tokens: the
// point where the conversation is compacted, which can be far below the
// model's whole window. The engine's plain percentage is of the whole window,
// so on a model that compacts at 400K out of a million the row said 32% while
// the app said 81% (owner, 2026-12-25). Only the itemized reading carries the
// size; "summary" is estimated on this computer and sends no request. Null
// when it cannot be read, and before the first answer, when nothing is
// measured.
async function fillLimitOf($: Dollar, context: { tokens?: number }): Promise<number | null> {
  if (context.tokens === undefined) {
    return null
  }

  try {
    const itemized = await $.session.usage({ breakdown: 'summary' })
    const limit = itemized.context.breakdown?.rawMaxTokens

    return typeof limit === 'number' && limit > 0 ? limit : null
  } catch (error) {
    note($, 'reading where the conversation is compacted failed', error)

    return null
  }
}

// The fill as a whole percentage of that size, or the engine's own
// percentage where the size is not known.
function fillOf(context: { tokens?: number; percent?: number }, limit: number | null): number | null {
  if (context.tokens === undefined || limit === null) {
    return context.percent ?? null
  }

  return Math.min(100, Math.round((context.tokens / limit) * 100))
}

// How full the conversation is, and how much of the account's five-hour
// window is used. The session has no fill before its first answer, and none
// right after a compaction: the row shows nothing then; the window is absent
// off a subscription. A reading that failed keeps the figures the row shows.
async function passFill($: Dollar): Promise<void> {
  try {
    const usage = await $.session.usage()
    const fill = fillOf(usage.context, await fillLimitOf($, usage.context))
    const window = await sessionFacts($, await sessionWindowShown($, sessionWindowOf(usage.rateLimits)))

    await writeFacts($, now => (now === null ? now : { ...now, fill, ...window }))
  } catch (error) {
    note($, 'reading how full the conversation is failed', error)
  }
}

async function closeAsk($: Dollar): Promise<void> {
  if ((await read($, ask)) !== null) {
    await writeAsk($, null)
  }
}

// One pass at a time. A pass asked for while one runs is not dropped: the
// running one goes round once more, so the row ends on the newest values.
async function refresh($: Dollar): Promise<void> {
  work.passes += 1

  if (work.isGathering) {
    work.isAnotherPassWanted = true

    return
  }

  work.isGathering = true

  try {
    do {
      work.isAnotherPassWanted = false

      const open = await read($, ask)

      if (
        open !== null &&
        (await $.clock.now()) - open.askedAt >= (open.kind === 'push' ? PUSH_ARM_MS : ASK_KEEP_MS)
      ) {
        await closeAsk($)
      }

      await syncBusy($)

      if ((await read($, facts)) === null) {
        await writeStart($)
      }

      await passFill($)
      await passRepo($)
    } while (work.isAnotherPassWanted)
  } catch (error) {
    note($, 'gathering failed', error)
  } finally {
    work.isGathering = false
  }
}

// The branch and its online copy, read now: what a press needs before it
// asks or acts. No count of files, no network, nothing about the plugin copy.
async function branchNow($: Dollar): Promise<BranchPart | null> {
  const home = await homeOf($)
  const place = await currentPlace($, home)

  // No answer about the client's folder: the press is told so, and the row
  // keeps what it shows.
  if (place.kind === 'silent') {
    return null
  }

  const where = place.where
  const part = where === null ? null : await branchPartOf($, where, home)

  await writeFacts($, now => {
    if (now === null) {
      return now
    }

    if (part === null) {
      return { ...now, repo: null, shortcuts: [], pluginUpdate: null }
    }

    const shown =
      now.repo !== null && isSamePath(now.repo.top, part.top)
        ? { files: now.repo.files, others: now.repo.others ?? null }
        : NOT_COUNTED

    return { ...now, repo: { ...part, ...shown } }
  })

  return part
}

// Puts the keyboard on one of the row's buttons. The engine refuses when the
// row does not hold the keyboard, after a press with the mouse on the desktop
// for one. Nothing is lost by that: the owner presses with the mouse again.
async function moveRing($: Dollar, key: string): Promise<void> {
  try {
    await $.ui.focus({ requestId: work.bandId, key })
  } catch (error) {
    note($, 'moving the keyboard to a button failed', error)
  }
}

// After a question is gone, the keyboard goes back to the button that asked
// it, or to the first of `wanted` that the row draws at this width.
async function ringBack($: Dollar, wanted: readonly string[], columns: number): Promise<void> {
  const known = await read($, facts)

  if (known === null) {
    return
  }

  const drawn = keysOf(known, await read($, busy), columns)
  const key = wanted.find(one => drawn.includes(one))

  if (key !== undefined) {
    await moveRing($, key)
  }
}

// Takes the busy mark, and says whether this call was the one that took it.
// This copy of the code knows best what it has running: a cleared
// conversation starts with empty values while a push may still be on its way.
async function claim($: Dollar, what: 'isPushing' | 'isUpdating'): Promise<boolean> {
  if (work.running[what]) {
    return false
  }

  work.running[what] = true

  try {
    await writeBusy($, now =>
      what === 'isPushing' ? { ...now, isPushing: true } : { ...now, isUpdating: true },
    )
  } catch (error) {
    work.running[what] = false
    throw error
  }

  return true
}

// A mark that cannot be cleared here is put right by the next pass, which
// writes what this copy of the code has running.
async function release($: Dollar, what: 'isPushing' | 'isUpdating'): Promise<void> {
  work.running[what] = false

  try {
    await writeBusy($, now =>
      what === 'isPushing' ? { ...now, isPushing: false } : { ...now, isUpdating: false },
    )
  } catch (error) {
    note($, 'clearing the busy mark failed', error)
  }
}

// The words of a press still on their way, marked in the busy state so the
// row draws their button with its dots. A mark the write refused is still
// kept here, and the next pass puts the screen right.
async function markSending($: Dollar, phrase: string, isSending: boolean): Promise<void> {
  const without = (list: readonly string[]) => list.filter(other => other !== phrase)

  work.running.sending = isSending
    ? [...without(sendingOf(work.running)), phrase]
    : without(sendingOf(work.running))

  try {
    await writeBusy($, now => ({
      ...now,
      sending: isSending ? [...without(sendingOf(now)), phrase] : without(sendingOf(now)),
    }))
  } catch (error) {
    note($, 'marking the words on their way failed', error)
  }
}

// The busy mark on screen is the one this copy of the code has running. A
// reload of the code leaves the mark of a push that went with the old copy,
// and a new conversation starts without the mark of one still on its way.
async function syncBusy($: Dollar): Promise<void> {
  const state = await read($, busy)
  const isStale =
    state.isPushing !== work.running.isPushing ||
    state.isUpdating !== work.running.isUpdating ||
    sendingOf(state).join('\n') !== sendingOf(work.running).join('\n')

  if (isStale) {
    await writeBusy($, () => ({ ...work.running }))
  }
}

async function isTooSoon($: Dollar, askedAt: number): Promise<boolean> {
  const age = (await $.clock.now()) - askedAt

  return age >= 0 && age < CONFIRM_GUARD_MS
}

async function submitShortcut($: Dollar, phrase: string, columns: number): Promise<void> {
  const now = await $.clock.now()
  const last = work.lastShortcut
  const isRepeat =
    last !== null &&
    last.phrase === phrase &&
    now - last.at >= 0 &&
    now - last.at < REPEAT_PRESS_MS

  // A double click is one press: the second would queue the same prompt
  // again.
  if (isRepeat) {
    return
  }

  work.lastShortcut = { phrase, at: now }

  // Pressed in More: the list has done its job and the row comes back.
  if ((await read($, ask)) !== null) {
    await closeAsk($)
    await ringBack($, ['more'], columns)
  }

  // Compact is a command, not words for the model: it is run as the owner
  // typing /compact would run it, and waits its turn behind a running turn.
  if (phrase === COMPACT_SHORTCUT) {
    inBackground($, 'running /compact failed', async () => {
      try {
        await $.command.run({ command: COMPACT_COMMAND })
      } catch (error) {
        note($, 'running /compact failed', error)
        $.ui.toast('Could not run /compact. Type it in the message box instead.', {
          timeoutMs: LONG_TOAST_MS,
        })
      } finally {
        await refresh($)
      }
    })

    return
  }

  // Deep research is a command, not words for the model: it is run as the
  // owner typing /deep-research would run it, and asks him for its topic.
  if (phrase === RESEARCH_SHORTCUT) {
    inBackground($, 'running /deep-research failed', async () => {
      try {
        await $.command.run({ command: RESEARCH_COMMAND })
      } catch (error) {
        note($, 'running /deep-research failed', error)
        $.ui.toast('Could not run /deep-research. Type it in the message box instead.', {
          timeoutMs: LONG_TOAST_MS,
        })
      }
    })

    return
  }

  // The exact phrase, as the owner's own words: the project's CLAUDE.md
  // answers to the phrase itself. A prompt waits its turn behind a running
  // turn, so nothing here waits for it to enter.
  const knownNow = await read($, facts)
  const isFastNow = knownNow?.isFast === true
  const isTalkingNow = knownNow?.isConversation === true
  const sent = sentOf(phrase, isFastNow, knownNow?.isUpdateByLink === true, isTalkingNow)

  // The words of an earlier press are still on their way: a reply is running,
  // and the engine holds a plugin's prompt until it ends. A second press
  // would queue the words again, so it says so instead (owner, 2026-10-10:
  // five presses on Fast mode gave five FAST ON at once).
  if (sendingOf(work.running).includes(phrase)) {
    $.ui.toast(waitingWordsOf(sent))

    return
  }

  await markSending($, phrase, true)

  inBackground($, `submitting ${sent} failed`, async () => {
    let isEntered = false

    // Words not in within a moment are waiting on the reply: said once, here.
    try {
      $.clock.after(SENDING_SAY_MS, () => {
        if (!isEntered) {
          $.ui.toast(waitingWordsOf(sent))
        }
      })
    } catch {
      // No clock to wait on: the words enter without a word about it.
    }

    try {
      await $.prompt.submit({ text: sent, asUser: true })

      // The row's own words do not pass its hook on prompts, so what a prompt
      // answers is followed here: the Go kit ask is answered, Fast switches
      // the mode, and Go commit ends it.
      await setAsked($, [])

      const isFast = fastAfter(sent, isFastNow)

      if (isFast !== isFastNow) {
        await setFast($, isFast)
      }

      const isTalking = conversationAfter(sent, isTalkingNow)

      if (isTalking !== isTalkingNow) {
        await setConversation($, isTalking)
      }
    } catch (error) {
      // A press that did nothing would leave the owner waiting for a commit
      // that never starts.
      note($, `submitting ${sent} failed`, error)
      $.ui.toast(`Could not send "${sent}". Type it in the message box instead.`, {
        timeoutMs: LONG_TOAST_MS,
      })
    } finally {
      isEntered = true
      await markSending($, phrase, false)
    }
  })
}

async function askPush($: Dollar): Promise<void> {
  if (work.running.isPushing) {
    return
  }

  // The clock starts at the press, before the read below: the guard against
  // a double click counts from the click on Push, not from the moment Approve
  // appears (owner, 2026-10-10: the first click on Approve never counted).
  const askedAt = await $.clock.now()

  // Read again at the press, so the question names what is true now.
  const repo = await branchNow($)
  const target = pushTarget(repo)

  if (repo === null || target === null) {
    // Three different things, said apart: everything is online already, the
    // project is pushed from the git app, or git could not say what is
    // waiting. The last must not read like the first.
    const waiting = repo !== null && repo.online.kind === 'tracked' ? repo.online.ahead : null
    const isOwnPush = repo !== null && !repo.canPushHere && waiting !== null && waiting > 0

    $.ui.toast(
      waiting === 0
        ? 'Nothing to push. Everything is already online.'
        : isOwnPush
          ? 'This project has push steps of its own. Push it from your git app.'
          : 'Could not read what is waiting to be pushed. Try again in a moment.',
    )

    return
  }

  await writeAsk($, {
    kind: 'push',
    top: repo.top,
    branch: target.branch,
    url: target.url,
    commits: target.ahead,
    askedAt,
  })

  try {
    $.clock.after(PUSH_ARM_MS, () => {
      inBackground($, 'taking OK back failed', () => disarmPush($, askedAt))
    })
  } catch {
    // No clock to wait on: the next pass takes OK back.
  }
}

// OK that nobody pressed turns back into Push. A later press on Push asks
// again, so only the question this timer belongs to is taken back.
async function disarmPush($: Dollar, askedAt: number): Promise<void> {
  const open = await read($, ask)

  if (open !== null && open.kind === 'push' && open.askedAt === askedAt) {
    await closeAsk($)
  }
}

async function confirmPush($: Dollar, columns: number): Promise<void> {
  const open = await read($, ask)

  if (open === null || open.kind !== 'push' || (await isTooSoon($, open.askedAt))) {
    return
  }

  // An OK older than its time is no longer an OK, whatever the screen shows.
  if ((await $.clock.now()) - open.askedAt >= PUSH_ARM_MS) {
    await closeAsk($)

    return
  }

  await closeAsk($)

  if (!(await claim($, 'isPushing'))) {
    return
  }

  let isSent = false

  try {
    await ringBack($, ['push', 'more'], columns)

    // One more read: the push must be the one the owner said yes to. Another
    // branch, another address or another number of commits is a different
    // push, and that one was never confirmed.
    const repo = await branchNow($)
    const target = pushTarget(repo)
    const isSamePlace =
      repo !== null &&
      isSamePath(repo.top, open.top) &&
      repo.branch === open.branch &&
      repo.online.kind === 'tracked' &&
      repo.online.url === open.url
    const isAlreadyOnline =
      isSamePlace && repo.online.kind === 'tracked' && repo.online.ahead === 0

    if (repo !== null && isAlreadyOnline) {
      $.ui.toast('Nothing to push. Everything is already online.')

      return
    }

    if (repo === null || target === null || !isSamePlace || target.ahead !== open.commits) {
      $.ui.toast(
        'Push did not go through: the branch changed since you asked. Nothing was pushed.',
        { timeoutMs: LONG_TOAST_MS },
      )

      return
    }

    // The current branch to its own upstream, both named in full. No force
    // and no tags, and naming both ends keeps a git setting from sending any
    // other branch along.
    isSent = true

    const ran = await git(
      $,
      [
        'push',
        '--no-follow-tags',
        target.remote,
        `refs/heads/${target.branch}:${target.ref}`,
      ],
      repo.top,
      PUSH_MS,
    )

    if (ran.code === 0) {
      $.ui.toast(`Pushed ${countOf(target.ahead, 'commit')}`)
    } else if (ran.isTimeout) {
      // A push stopped halfway may still have landed, so this one does not
      // promise that nothing changed.
      $.ui.toast(
        'Push did not go through: it took too long. Check the online copy before pushing again.',
        { timeoutMs: LONG_TOAST_MS },
      )
    } else {
      note($, 'push failed', `${ran.err}\n${ran.out}`)
      $.ui.toast(
        `Push did not go through: ${reasonOf(`${ran.err}\n${ran.out}`)}. Nothing changed.`,
        { timeoutMs: LONG_TOAST_MS },
      )
    }
  } catch (error) {
    note($, 'push failed', error)

    if (!isSent) {
      $.ui.toast(
        'Push did not go through: something went wrong on this side. Nothing changed.',
        { timeoutMs: LONG_TOAST_MS },
      )
    }
  } finally {
    await release($, 'isPushing')
    await refresh($)
  }
}

async function askUpdate($: Dollar): Promise<void> {
  const dir = (await read($, facts))?.pluginUpdate?.dir

  if (dir === undefined || work.running.isUpdating) {
    return
  }

  const from = await git($, ['remote', 'get-url', 'origin'], dir, LOCAL_GIT_MS)
  const url = from.code === 0 ? nonEmpty(firstLine(from.out)) : undefined
  const askedAt = await $.clock.now()

  await writeAsk($, {
    kind: 'update',
    dir,
    url: url === undefined ? null : shownUrl(url),
    askedAt,
  })
  await moveRing($, 'cancel')
}

async function confirmUpdate($: Dollar, columns: number): Promise<void> {
  const open = await read($, ask)

  if (open === null || open.kind !== 'update' || (await isTooSoon($, open.askedAt))) {
    return
  }

  await closeAsk($)

  if (!(await claim($, 'isUpdating'))) {
    return
  }

  try {
    await ringBack($, ['update-plugin', 'more'], columns)

    // Fast-forward only: the plugin copy either moves straight to the online
    // version or stays exactly as it is.
    const ran = await git($, ['pull', '--ff-only'], open.dir, PUSH_MS)

    if (ran.code === 0) {
      $.ui.toast(
        /already up to date/i.test(ran.out)
          ? 'The plugin was already up to date'
          : 'Plugin updated',
      )
    } else if (ran.isTimeout) {
      // Stopped halfway, so no promise about what did or did not change.
      $.ui.toast('Update did not go through: it took too long. Try again in a moment.', {
        timeoutMs: LONG_TOAST_MS,
      })
    } else {
      note($, 'plugin update failed', `${ran.err}\n${ran.out}`)
      $.ui.toast(
        `Update did not go through: ${reasonOf(`${ran.err}\n${ran.out}`)}. Nothing changed.`,
        { timeoutMs: LONG_TOAST_MS },
      )
    }
  } catch (error) {
    note($, 'plugin update failed', error)
  } finally {
    await release($, 'isUpdating')
    await refresh($)
  }
}

async function askMore($: Dollar, phrases: string[], hasUpdate: boolean): Promise<void> {
  const askedAt = await $.clock.now()
  const first = phrases[0]

  await writeAsk($, { kind: 'more', phrases, hasUpdate, askedAt })
  await moveRing($, first !== undefined ? keyOf(first) : hasUpdate ? 'update-plugin' : 'heavy')
}

// Cancel, and Back in More: the question goes and the row comes back.
async function cancelAsk($: Dollar, columns: number): Promise<void> {
  const open = await read($, ask)

  if (open === null) {
    return
  }

  await closeAsk($)
  await ringBack(
    $,
    open.kind === 'push'
      ? ['push', 'more']
      : open.kind === 'update'
        ? ['update-plugin', 'more']
        : ['more'],
    columns,
  )
}

// What a new copy of this code, or a new conversation in the same window,
// starts from. A reload of the code leaves the session's values behind: a
// push that was running in the old copy is gone with it, so a busy mark this
// copy did not set, and any question left open, are cleared. A new
// conversation starts with empty values instead, while a push of this copy
// may still be on its way, so the mark is put back. Then the first value, and
// a pass when somebody is looking and the first look has not started one.
//
// Fast mode belongs to one conversation. A new copy of the code takes it
// from the session's values, which a reload leaves in place and a new session
// starts without. A compaction goes on in the same conversation, so the mode
// is kept through it; any other new conversation starts with the mode off.
// The backup words the owner hid follow the same road.
// The buttons the conversation's last reply left, put back when the row's
// values start empty: a reopened or resumed conversation, a new window. A
// prompt entered while the conversation was read wins: its turn decides.
async function restoreButtons($: Dollar): Promise<void> {
  const promptsBefore = work.prompts
  let buttons: string[]

  try {
    buttons = buttonsOfConversation(await $.session.messages())
  } catch (error) {
    note($, 'reading the last reply failed', error)

    return
  }

  if (buttons.length > 0 && work.prompts === promptsBefore) {
    await setAsked($, buttons)
  }
}

async function begin($: Dollar, isNewCode: boolean, keepsFast: boolean): Promise<void> {
  work.beginning += 1

  try {
    await beginNow($, isNewCode, keepsFast)
  } finally {
    // The conversation the row has begun in: a look at the row that finds
    // another one begins it again (noticeConversation).
    const id = await conversationOf($)

    if (id !== '') {
      work.conversation = id
    }

    work.isBegun = true
    work.beginning -= 1
  }
}

async function beginNow($: Dollar, isNewCode: boolean, keepsFast: boolean): Promise<void> {
  const passesBefore = work.passes

  await syncBusy($)

  if (isNewCode) {
    await closeAsk($)
    const kept = await read($, facts)

    work.isFast = kept?.isFast === true
    work.isConversation = kept?.isConversation === true
    work.backupHidden = kept?.backupHidden ?? null
  } else if (!keepsFast) {
    work.isFast = false
    work.isConversation = false
    work.backupHidden = null
  }

  // What a conversation changed belongs to that conversation: a new copy of
  // the code, or another conversation in the window, reads it again from
  // what was kept. A compaction goes on in the same one.
  if (isNewCode || !keepsFast) {
    work.own = null
    work.elsewhere = new Set()
    work.toolTimes = []
  }

  await writeStart($)
  await setFast($, work.isFast)
  await setConversation($, work.isConversation)
  await writeFacts($, now =>
    now === null ? now : { ...now, backupHidden: work.backupHidden },
  )
  await restoreButtons($)

  if (work.isSeen && work.passes === passesBefore) {
    await refresh($)
  }
}

// Another conversation takes the window's place with no session start, after
// /clear, a resume or a fork, and the window's values start empty then. The
// classic hook says so where it is heard. A plugin with more authority can
// send that event on past this one, though: an account's security plugin
// did, and the engine said so in the transcript (owner's picture,
// 2026-11-22). So every look at the row asks for itself. Another id is
// another conversation, and the row begins again without the last one's
// modes. The same id with its values gone is a compaction at most, and keeps
// them. Nothing is asked before the first start has finished, or while one
// is under way: a start begun too early would write over the modes the
// session's own start is about to read. Values found gone begin the row once,
// and not again until a look has found them back: values that cannot be
// written must not start a pass at every look.
async function noticeConversation($: Dollar): Promise<void> {
  if (!work.isBegun || work.beginning > 0 || work.isNoticing) {
    return
  }

  work.isNoticing = true

  try {
    const id = await conversationOf($)
    const isOther = id !== '' && work.conversation !== '' && work.conversation !== id
    const isEmptied = !isOther && work.hadFacts && (await read($, facts)) === null

    // A start that began while the two were asked has it in hand.
    if ((isOther || isEmptied) && work.beginning === 0) {
      work.hadFacts = false
      await begin($, false, !isOther)
    }
  } finally {
    work.isNoticing = false
  }
}

/**
 * Registers the band above the message box. The plugin's hooks module calls
 * this once, from its own `register(on)`.
 */
export function registerProjectBand(on: On): void {
  on('session.start', EVERY_SESSION, ($, e, next) => {
    try {
      work.startFolder = e.cwd
      work.isUnstarted = isWaitingFolder(e.cwd)
      work.timer?.cancel()
      work.timer = $.clock.every(REFRESH_MS, () => {
        if (work.isSeen) {
          inBackground($, 'the timed pass failed', () => refresh($))
        }
      })
      work.wake = () => {
        inBackground($, 'the first pass failed', () => refresh($))
      }
      // Not awaited: the first prompt must never wait for this.
      inBackground($, 'starting failed', () => begin($, true, true))
    } catch (error) {
      note($, 'starting failed', error)
    }

    return next(e)
  })

  // /clear, a resume, a compaction or a fork puts another conversation in
  // the same window with no session start. The window's values start empty
  // then, so the label and the counts are gathered again at once. Where this
  // event is sent on past the plugin, the next look at the row notices the
  // other conversation by itself (noticeConversation).
  on('classic.SessionStart', NEW_CONVERSATION, ($, e, next) => {
    try {
      work.startFolder = e.cwd
      inBackground($, 'starting the new conversation failed', () =>
        begin($, false, e.source === 'compact'),
      )
    } catch (error) {
      note($, 'starting the new conversation failed', error)
    }

    return next(e)
  })

  // The desktop app hands a conversation it kept ready over to the project
  // the owner picked, and says so as a start of its own, with the project's
  // folder. The row gathers again there, so the start screen shows the
  // project and not the waiting folder. Every other start comes with a
  // session start in the same folder, and changes nothing here.
  on('classic.SessionStart', { source: ['startup'] }, ($, e, next) => {
    try {
      if (
        isWaitingFolder(work.startFolder) &&
        nonEmpty(e.cwd) !== undefined &&
        !isWaitingFolder(e.cwd)
      ) {
        work.startFolder = e.cwd
        inBackground($, 'the pass after the hand-over failed', () => refresh($))
      }
    } catch (error) {
      note($, 'following the hand-over failed', error)
    }

    return next(e)
  })

  // The mode is switched by words: the row's own button sends them, and the
  // owner types them. Either way they pass here, and the Fast button follows.
  // A prompt that did not enter changes nothing.
  on('prompt.submit', EVERY_PROMPT, async ($, e, next) => {
    // A new prompt starts a new turn: the blocks of the last one are gone,
    // and so is the way its model stopped.
    try {
      clearTurnBlocks()
      work.lastStop = null
    } catch {
      // Nothing to clear.
    }

    const entered = await next(e)

    try {
      // Whatever was typed or pressed, the Go kit ask has had its answer.
      if (!('drop' in entered)) {
        work.prompts += 1
        inBackground($, 'clearing the asked words failed', () => setAsked($, []))

        // The first prompt to enter starts a conversation the app kept
        // ready: from here the row's buttons can send.
        if (work.isUnstarted) {
          work.isUnstarted = false
          inBackground($, 'writing the start failed', () =>
            writeFacts($, now => (now === null ? now : { ...now, isUnstarted: false })),
          )
        }
      }

      const isFast = fastAfter(e.text, work.isFast)

      if (!('drop' in entered) && isFast !== work.isFast) {
        work.isFast = isFast
        inBackground($, 'writing the fast mode failed', () => setFast($, isFast))
      }

      const isTalking = conversationAfter(e.text, work.isConversation)

      if (!('drop' in entered) && isTalking !== work.isConversation) {
        work.isConversation = isTalking
        inBackground($, 'writing the conversation mode failed', () =>
          setConversation($, isTalking),
        )
      }
    } catch (error) {
      note($, 'following the fast mode failed', error)
    }

    return entered
  })

  // The engine pushes a fresh measurement after each main turn and whenever
  // a rate-limit window moves a whole point: the window's figure lands in
  // the row the moment it is reported, not only when the pass after a turn
  // happens to read it (owner, 2026-10-17, after the ring stayed hidden).
  on('session.measure', EVERY_MEASURE, ($, e, next) => {
    try {
      const reported = sessionWindowOf(e.rateLimits)
      const context = e.context

      inBackground($, 'writing the measurement failed', async () => {
        const fill = fillOf(context, await fillLimitOf($, context))
        const window = await sessionFacts($, await sessionWindowShown($, reported))

        await writeFacts($, now => (now === null ? now : { ...now, fill, ...window }))
      })
    } catch (error) {
      note($, 'reading the measurement failed', error)
    }

    return next(e)
  })

  on('turn.complete', EVERY_TURN_END, ($, e, next) => {
    // A turn of the main conversation may have changed files or committed.
    // Subagents finish all the time; the main turn's end covers their work.
    if (e.agentId === undefined && work.isSeen) {
      inBackground($, 'the pass after a turn failed', () => refresh($))
    }

    // How long the reply took stays under the message box until the next one.
    if (e.agentId === undefined) {
      try {
        $.ui.status(replyTimeOf(e.durationMs))
      } catch (error) {
        note($, 'showing the reply time failed', error)
      }
    }

    // The words a reply asks for are its buttons; any other reply takes
    // them away. A turn that ended before its reply did offers Continue in
    // their place.
    if (e.agentId === undefined) {
      try {
        const lastStop = work.lastStop

        work.lastStop = null

        if (isCutShort(e.reason, lastStop)) {
          inBackground($, 'writing the continue word failed', () => setAsked($, [CONTINUE_WORD]))
        } else if (!e.isAborted) {
          const asked = askedWordsOfTurn([...turnBlocks(), e.answer])

          inBackground($, 'writing the asked words failed', () => setAsked($, asked))
        }
      } catch (error) {
        note($, 'reading the asked words failed', error)
      }
    }

    // The turn's blocks end with it: the buttons come from the last reply
    // alone. A prompt the row itself sends skips its hook on prompts, so
    // the blocks of the reply before stayed, and a report that asked
    // nothing still showed the words of the one before it (owner,
    // 2026-10-18, after a Go commit press).
    if (e.agentId === undefined) {
      try {
        clearTurnBlocks()
      } catch {
        // Nothing to clear.
      }
    }

    // A reply that ends on "Fast mode on" puts the button on the mode.
    if (e.agentId === undefined && !e.isAborted && !work.isFast) {
      try {
        if (isFastFooterIn(e.answer)) {
          work.isFast = true
          inBackground($, 'writing the fast mode failed', () => setFast($, true))
        }
      } catch (error) {
        note($, 'following the fast mode failed', error)
      }
    }

    // A reply that ends on "Conversation mode on" does the same for that mode.
    if (e.agentId === undefined && !e.isAborted && !work.isConversation) {
      try {
        if (isConversationFooterIn(e.answer)) {
          work.isConversation = true
          inBackground($, 'writing the conversation mode failed', () =>
            setConversation($, true),
          )
        }
      } catch (error) {
        note($, 'following the conversation mode failed', error)
      }
    }

    return next(e)
  })

  // When this conversation's tools ran: a waiting file last written in one
  // of those times is this conversation's own, and Go commit counts the rest
  // apart (owner, 2026-11-12). An agent's tools are heard here too. The time
  // spans the owner's answer to a permission question, where one is asked.
  // The call itself passes through untouched, whatever becomes of its note.
  on('tool.call', EVERY_TOOL, async ($, e, next) => {
    let time: ToolTime | null = null

    try {
      if (!NOT_WRITERS.has(e.tool)) {
        time = { from: await $.clock.now(), to: null }
        noteToolTime(time)
      }
    } catch {
      time = null
    }

    let wrote = true

    try {
      const result = await next(e)

      try {
        wrote = !wroteNothing(result)
      } catch {
        // A result that cannot be read is taken as a write.
      }

      return result
    } finally {
      if (time !== null) {
        try {
          if (wrote) {
            time.to = await $.clock.now()
          } else {
            dropToolTime(time)
          }
        } catch {
          dropToolTime(time)
        }
      }
    }
  })

  // Why the main loop's model stopped: a reply cut at the output limit, or
  // the conversation's, still ends its turn as an answer, so the turn's end
  // cannot tell. Everything passes through untouched.
  on('turn.step', EVERY_STEP, async function* ($, e, next) {
    const result = yield* next(e)

    if (e.agentId === undefined) {
      try {
        work.lastStop = result.stopReason
      } catch {
        // A stop that cannot be read offers nothing.
      }
    }

    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const isFirstLook = !work.isSeen
    const passesBefore = work.passes

    work.drawing += 1

    try {
      let row: RenderElement | null = null

      try {
        work.isSeen = true
        work.bandId = e.requestId

        // A survey holds the band while it runs; the row waits for it.
        const known = e.props.hasSurvey ? null : await read($, facts)

        if (known !== null) {
          work.hadFacts = true
          const reserve = e.surface === 'terminal' ? TERMINAL_MARK_CELLS : 0
          const resolved: Table = $.ui.resolve(e)
          // The terminal has no drawing to show, whatever its table holds.
          const table: Table =
            e.surface === 'terminal'
              ? { Box: resolved.Box, Text: resolved.Text, Button: resolved.Button }
              : resolved
          // Where the mark is drawn, the row is planned without its cells.
          // The check mark belongs to the plain row: a question or the More
          // list in the row's place draws none, and gives up no cells for it.
          // A push waiting for its OK is the plain row, so the mark stays.
          const open = await read($, ask)
          const isCheckDrawn =
            (open === null || open.kind === 'push') &&
            table.Svg !== undefined &&
            known.repo?.files === 0
          // A remote surface reports its width in cells of its code font,
          // wider than the letters the row is drawn in, and a button's real
          // padding is narrower than the cells counted for it. So the row
          // folded Go commit and Fast mode behind More with a third of the
          // row still free, once a Stop put Continue in it (owner,
          // 2026-11-04). Measured on two screenshots, the desktop has a
          // fifth more room than its cells say, and everything the row draws
          // stays under four fifths of its estimate, so a fifth more budget
          // never overflows. The terminal's cells are its own letters. It
          // did overflow once, with three answers in the row (owner,
          // 2026-11-16): the row breaks onto a second line then (drawRow).
          const reported = e.props.bodyColumns > 0 ? e.props.bodyColumns : 1_000
          const columns =
            Math.floor(e.surface === 'terminal' ? reported : reported * REMOTE_ROOM) -
            reserve -
            (table.Svg !== undefined ? MARK_CELLS : 0) -
            (table.Svg !== undefined && (known.server ?? null) !== null ? SERVER_CELLS : 0) -
            (isCheckDrawn ? CHECK_CELLS : 0)
          const look: Look = {
            known,
            state: await read($, busy),
            open,
            columns,
            reserve,
            isCheckDrawn,
            now: await $.clock.now(),
          }

          // The presses that ask are handed back to the engine, which waits
          // for them. The two that push or pull run on in the background:
          // they can take minutes, and nothing should wait that long.
          row = drawBand(table, look, {
            shortcut: phrase =>
              submitShortcut($, phrase, columns).catch(error =>
                note($, 'a shortcut press failed', error),
              ),
            askPush: () => askPush($).catch(error => note($, 'asking to push failed', error)),
            askUpdate: () =>
              askUpdate($).catch(error => note($, 'asking to update failed', error)),
            askMore: (phrases, hasUpdate) =>
              askMore($, phrases, hasUpdate).catch(error =>
                note($, 'opening More failed', error),
              ),
            hideBackup: () =>
              hideBackup($).catch(error => note($, 'hiding the backup words failed', error)),
            recheckHeavy: () =>
              recheckHeavy($, columns).catch(error =>
                note($, 'listing the heavy files again failed', error),
              ),
            confirmPush: () =>
              inBackground($, 'the push failed', () => confirmPush($, columns)),
            confirmUpdate: () =>
              inBackground($, 'the update failed', () => confirmUpdate($, columns)),
            cancel: () =>
              cancelAsk($, columns).catch(error =>
                note($, 'taking the question back failed', error),
              ),
          })
        }
      } catch (error) {
        note($, 'drawing the band failed', error)
        row = null
      }

      if (row === null) {
        return await next(e)
      }

      // Another mod may draw in the band too. Its tree stays, above this row;
      // the engine itself draws nothing here.
      try {
        const beneath = await next(e)

        if (beneath.type !== 'engine') {
          const { Box } = $.ui.resolve(e)

          return (
            <Box flexDirection="column">
              {beneath}
              {row}
            </Box>
          )
        }
      } catch (error) {
        note($, 'reading the band beneath failed', error)
      }

      return row
    } finally {
      // The drawing is over: the writes that waited for it go on.
      work.drawing -= 1

      if (work.drawing <= 0) {
        work.drawing = 0

        for (const goOn of work.afterDrawing.splice(0)) {
          goOn()
        }
      }

      // The first look at the row is what starts git: a session nobody looks
      // at runs none. It starts here, as the drawing ends, because nothing
      // may be written while a row is being drawn. The start of the session
      // may have sent a pass off while this row was being drawn, and one
      // look is worth one pass.
      if (isFirstLook && work.passes === passesBefore) {
        try {
          work.wake?.()
        } catch {
          // The next pass comes with the timer or the next finished turn.
        }
      }

      // Every look also asks which conversation this is: the event that
      // says so may never reach the plugin.
      inBackground($, 'noticing another conversation failed', () => noticeConversation($))
    }
  })
}
