// Tests for the band above the message box (hooks/Project-band.tsx).
//
// Nothing here touches a real repository or the network. Each test builds a
// small world (a folder, what git would answer in it, a CLAUDE.md, the plugin
// copy of the kit) and answers the engine's calls from it, beneath the mod.
// Every test that draws runs once per surface, terminal and desktop, so the
// row is proven not to depend on one of them.
//
// One thing the test kit cannot show: where the keyboard's ring stands. A
// mod's `$.ui.focus` has nothing beneath it in the kit, so the call fails
// there and the band carries on without it, which is itself tested. The ring
// was checked in a real terminal instead; the tests here hold the part that
// is drawn: Cancel comes first and asks for the ring.

import { describe, expect, mock, test } from 'claude-code/testing'
import type { On, RenderElement } from 'claude-code'
import type { Engine, MockClock } from 'claude-code/testing'

import {
  buttonsOfConversation,
  changedPathsIn,
  sessionRing,
  sessionTimeOf,
  sessionTipOf,
  wroteNothing,
} from '../hooks/Project-band'

const PLUGIN = 'project-os'
const SURFACES = ['terminal', 'desktop'] as const

// The cells the terminal keeps at the end of the band for its collapse mark.
const MARK = 4
// The cells the desktop row gives the drawing before the name, and its gap.
const MARK_CELLS = 4

// The desktop app's waiting folder, where a conversation sits before the
// first message moves it into the project.
const WAITING = 'C:\\Users\\Dana\\.claude\\spares\\spare-C30uzG'

const KIT_HEADINGS = [
  '# Project rules',
  '',
  '### `Go code review`',
  'Start a code review.',
  '### `Go commit` (short form: `Go c`)',
  'Commit everything.',
  '### `Go audit`',
  '### `Go update kit`',
  '### `Go backup`',
  '### `Go commit and backup`',
  '### `Backlog`',
  '',
].join('\n')

const LOCAL_HEAD = 'a'.repeat(40)
const ONLINE_HEAD = 'b'.repeat(40)

// What the engine itself draws in the band: nothing of its own.
const ENGINE_DRAWING: RenderElement = { type: 'engine', ref: 0 }

type Surface = (typeof SURFACES)[number]

type GitCall = {
  args: string[]
  cwd: string
  env: Record<string, string>
  timeoutMs: number | undefined
}

type World = {
  /** The environment the mod reads. */
  env: Record<string, string>
  /** The folder the session was opened in. */
  folder: string
  /** The git top folder; null outside a repository. */
  top: string | null
  /**
   * The git top folder as asked from one folder, by that folder's path, for
   * a world that holds two repositories. A folder not listed answers `top`.
   */
  tops: Record<string, string | null>
  /** What differs in the repository at a folder, for a world that holds two. */
  repos: Record<string, Partial<Pick<World, 'ahead' | 'changed' | 'origin' | 'upstream' | 'broken' | 'silent'>>>
  /** The folder git keeps its own files in, as git names it from `folder`. */
  gitDir: string
  /** The branch checked out; null for a detached HEAD. */
  branch: string | null
  /** The upstream's short name; null when the branch was never put online. */
  upstream: string | null
  /** Commits ahead of the upstream; null when the upstream is gone. */
  ahead: number | null
  /** Commits the online copy has that this branch lacks. */
  behind: number
  /** How many files have uncommitted changes. */
  changed: number
  remote: string
  remoteRef: string
  pushUrl: string
  /** The address of the project's remote named origin; null when it has none. */
  origin: string | null
  /** Text files by path, for `$.fs.read`. */
  files: Record<string, string>
  /** Other paths that exist: a hook file, for one. */
  present: string[]
  /** The hooks folder the project names in its git settings; null for none. */
  hooksPath: string | null
  /** Git subcommands that answer with an error. */
  broken: string[]
  /** Git subcommands that never answer: the engine gives up on them. */
  silent: string[]
  /** How long a git subcommand takes on the test's clock, in milliseconds. */
  slow: Record<string, number>
  /** True when the list of changed files is longer than the engine reads. */
  isStatusCut: boolean
  /** The conversation's id, as Claude Code names it; '' when it does not say. */
  chat: string
  /** How many prompts the conversation holds. */
  turns: number
  /** When each file or folder was last written, by path; one not listed cannot be read. */
  written: Record<string, number>
  /** What one of the conversation's tools does to the world while it runs. */
  duringTool: ((now: number) => void) | null
  plugin: {
    dir: string
    isClone: boolean
    head: string
    onlineHead: string
    /** Whether this copy already holds the online commit. */
    isHeld: boolean
    /** Whether the online commit has been fetched into this copy's history. */
    isFetched: boolean
    /** The commits this copy is missing, as git counts them after a fetch. */
    behind: number
    origin: string
  }
  push: { code: number; err: string; delayMs: number }
  pull: { code: number; out: string; err: string; delayMs: number }
  /** What the store holds before the session starts. */
  stored: Record<string, unknown>
  isPromptRefused: boolean
  /** How long the engine holds a prompt before it enters: a reply running. */
  promptHoldMs: number
  /** How full the conversation is, in percent; null before its first answer. */
  fill: number | null
  /** The tokens in use, and the size at which the conversation is compacted. */
  tokens: number | null
  compactsAt: number | null
  /** The five-hour window used, in percent; null off a subscription. */
  session: number | null
  /** When that window resets, as the engine reports it; null for none. */
  sessionResets: string | null
  /** What the project's listing of heavy files prints. */
  heavyOut: string
  /** Whether the project's local address answers, and every address asked. */
  isServerUp: boolean
  /** Why the model stops in the next step the mod sees. */
  stop: 'end_turn' | 'max_tokens' | 'model_context_window_exceeded' | null
  /** The conversation's rows, as the mod reads them back. */
  messages: { role: 'user' | 'assistant'; text: string; toolUses: never[] }[]
  fetched: string[]
  /** Every slash command the mod ran. */
  commands: string[]
  /** The slash commands this Claude Code offers. */
  offered: string[]
  /** A tree some other mod draws in the band, beneath this one. */
  beneath: RenderElement | null
  /** How long the drawing beneath takes on the test's clock, in milliseconds. */
  slowDraw: number
  /** How many of the next writes of a stored value Claude Code refuses. */
  refusals: number
  // What happened.
  git: GitCall[]
  toasts: string[]
  statuses: (string | undefined)[]
  prompts: { text: string; origin: unknown }[]
  /** The folder each run of node was started in: the heavy listing's. */
  nodeRuns: string[]
  logs: string[]
  /**
   * The ZIPs and other files in the project's backups folder, each with its
   * age in days as the session starts; null when the folder is not there.
   */
  backups: { name: string; daysOld: number }[] | null
  /** Every folder the mod listed. It lists the backups folder, and no other. */
  listed: string[]
  /** Every pane the mod opened. It should open none. */
  opened: string[]
}

type Kit = { world: World; clock: MockClock }

let startOfTime = Date.UTC(2026, 9, 3, 9, 0, 0)

// A path in one spelling: forward slashes, lower case, no trailing slash, and
// every "go up one folder" already taken.
function plain(path: string): string {
  const parts: string[] = []

  for (const part of path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase().split('/')) {
    if (part === '..' && parts.length > 0 && parts.at(-1) !== '..' && parts.at(-1) !== '') {
      parts.pop()
    } else if (part !== '.') {
      parts.push(part)
    }
  }

  return parts.join('/')
}

// The engine resolves a path for the computer it runs on before a test sees
// it: on Windows a Mac path gains a drive letter, and on a Mac a Windows path
// is read as a name under the working folder. So a file of the world is
// matched by the end of the path, without the drive and the leading slash,
// and the worlds below, Windows and Mac alike, work on either computer.
function isAt(asked: string, file: string): boolean {
  const tail = (path: string) => plain(path).replace(/^[a-z]:/, '').replace(/^\/+/, '')

  return `/${tail(asked)}`.endsWith(`/${tail(file)}`)
}

function worldOf(changes: Partial<World> = {}): World {
  return {
    env: {
      CLAUDE_CONFIG_DIR: 'C:\\ClaudeConfigs\\Darrow',
      USERPROFILE: 'C:\\Users\\Dana',
    },
    folder: 'D:\\Work\\Site',
    top: 'D:/Work/Site',
    tops: {},
    repos: {},
    gitDir: '.git',
    branch: 'main',
    upstream: 'origin/main',
    ahead: 0,
    behind: 0,
    changed: 0,
    remote: 'origin',
    remoteRef: 'refs/heads/main',
    pushUrl: 'https://github.com/example/site.git',
    origin: 'https://github.com/example/site-web.git',
    files: { 'D:/Work/Site/CLAUDE.md': KIT_HEADINGS },
    present: [],
    hooksPath: null,
    broken: [],
    silent: [],
    slow: {},
    isStatusCut: false,
    chat: 'chat-1',
    turns: 0,
    written: {},
    duringTool: null,
    plugin: {
      dir: 'C:\\ClaudeConfigs\\Darrow\\skills\\projectos',
      isClone: true,
      head: LOCAL_HEAD,
      onlineHead: LOCAL_HEAD,
      isHeld: false,
      isFetched: false,
      behind: 1,
      origin: 'https://github.com/example/kit',
    },
    push: { code: 0, err: '', delayMs: 0 },
    pull: { code: 0, out: 'Updating aaaaaaa..bbbbbbb\nFast-forward\n', err: '', delayMs: 0 },
    stored: {},
    isPromptRefused: false,
    promptHoldMs: 0,
    fill: null,
    tokens: null,
    compactsAt: null,
    session: null,
    sessionResets: null,
    heavyOut: '',
    isServerUp: false,
    stop: 'end_turn',
    messages: [],
    fetched: [],
    commands: [],
    offered: ['compact'],
    beneath: null,
    slowDraw: 0,
    refusals: 0,
    git: [],
    toasts: [],
    statuses: [],
    prompts: [],
    nodeRuns: [],
    logs: [],
    backups: null,
    listed: [],
    opened: [],
    ...changes,
  }
}

// One of each kind of line git writes for a changed file: edited, renamed,
// in conflict, and new.
function statusText(world: World): string {
  const kinds = [
    (n: number) => `1 .M N... 100644 100644 100644 ${'c'.repeat(40)} ${'c'.repeat(40)} src/page ${n}.txt`,
    (n: number) => `2 R. N... 100644 100644 100644 ${'d'.repeat(40)} ${'d'.repeat(40)} R100 new ${n}.txt\told ${n}.txt`,
    (n: number) => `u UU N... 100644 100644 100644 100644 ${'e'.repeat(40)} ${'e'.repeat(40)} ${'e'.repeat(40)} clash ${n}.txt`,
    (n: number) => `? notes/new ${n}.txt`,
  ]
  const lines: string[] = []

  for (let n = 0; n < world.changed; n += 1) {
    lines.push((kinds[n % kinds.length] ?? kinds[0]!)(n))
  }

  return lines.length === 0 ? '' : `${lines.join('\n')}\n`
}

// What git's listing of branches says about the branch checked out: the
// remote its upstream lives on, the upstream's name there, and how the two
// stand, in git's own words.
function branchLine(world: World): string {
  if (world.upstream === null) {
    return '\t\t'
  }

  const stand =
    world.ahead === null
      ? 'gone'
      : [
          ...(world.ahead > 0 ? [`ahead ${world.ahead}`] : []),
          ...(world.behind > 0 ? [`behind ${world.behind}`] : []),
        ].join(', ')

  return `${world.remote}\t${world.remoteRef}\t${stand}`
}

function answer(code: number, out: string, err = '') {
  return {
    value: {
      exitCode: code,
      stdout: out,
      stderr: err,
      isStdoutTruncated: false,
      isStderrTruncated: false,
    },
  }
}

// Where a folder sits under a repository's top, as git names it: empty at
// the top itself, and for a top git spells by another path (a linked folder).
function prefixOf(cwd: string, top: string): string {
  const inner = plain(cwd)
  const outer = `${plain(top)}/`

  return inner.startsWith(outer) ? `${inner.slice(outer.length)}/` : ''
}

// Stands in for git: answers each command the way git would in this world.
async function gitOf(
  world: World,
  clock: MockClock,
  argv: readonly string[],
  init: { cwd?: string; env?: Record<string, string>; timeoutMs?: number } | undefined,
) {
  const args = argv.slice(1)
  const command = args.find(arg => !arg.startsWith('-')) ?? ''
  const cwd = init?.cwd ?? ''
  const isInPlugin = plain(cwd) === plain(world.plugin.dir)

  const near = Object.entries(world.repos).find(([place]) => plain(place) === plain(cwd))?.[1]
  // The repository asked about: the world's own, or the one at this folder.
  const seen: World = { ...world, ...near }

  world.git.push({ args: [...args], cwd, env: { ...(init?.env ?? {}) }, timeoutMs: init?.timeoutMs })

  if (argv[0] !== 'git') {
    return answer(127, '', 'not git')
  }

  if (seen.silent.includes(command)) {
    return {
      deny: `${PLUGIN}: $.process.run(git) aborted: still running after ${init?.timeoutMs ?? 30000}ms`,
    }
  }

  const wait = world.slow[command] ?? 0

  if (wait > 0) {
    await clock.sleep(wait)
  }

  if (seen.broken.includes(command)) {
    return answer(128, '', `fatal: ${command} could not be read`)
  }

  switch (command) {
    case 'rev-parse':
      if (args.includes('--show-toplevel')) {
        const named = Object.entries(world.tops).find(([place]) => plain(place) === plain(cwd))
        const top = named === undefined ? world.top : named[1]

        return top === null
          ? answer(128, '', 'fatal: not a git repository (or any of the parent directories): .git')
          : answer(
              0,
              `${top}\n${world.gitDir}\n${args.includes('--show-prefix') ? `${prefixOf(cwd, top)}\n` : ''}`,
            )
      }

      return answer(0, `${isInPlugin ? world.plugin.head : '1'.repeat(40)}\n`)
    case 'symbolic-ref':
      return world.branch === null ? answer(1, '') : answer(0, `${world.branch}\n`)
    case 'for-each-ref':
      return answer(0, `${branchLine(seen)}\n`)
    case 'config':
      // The last line is Claude Code's own: it switches hooks off for the
      // git a plugin runs, with a setting given on the command line.
      return answer(
        0,
        `${world.hooksPath === null ? '' : `local\t${world.hooksPath}\n`}command\t\\\\.\\NUL\n`,
      )
    case 'status': {
      const status = answer(0, statusText(seen))

      return { value: { ...status.value, isStdoutTruncated: world.isStatusCut } }
    }
    case 'remote':
      if (args.includes('--push')) {
        return answer(0, `${world.pushUrl}\n`)
      }

      if (isInPlugin) {
        return answer(0, `${world.plugin.origin}\n`)
      }

      // The project's own origin: where the band reads the project's name.
      return seen.origin === null
        ? answer(2, '', "error: No such remote 'origin'")
        : answer(0, `${seen.origin}\n`)
    case 'ls-remote':
      return answer(0, `${world.plugin.onlineHead}\trefs/heads/main\n`)
    case 'merge-base':
      return answer(world.plugin.isHeld ? 0 : 1, '')
    case 'cat-file':
      return answer(world.plugin.isFetched ? 0 : 1, '')
    case 'fetch':
      world.plugin.isFetched = true

      return answer(0, '')
    case 'rev-list':
      return answer(0, `${world.plugin.behind}\n`)
    case 'push':
      if (world.push.delayMs > 0) {
        await clock.sleep(world.push.delayMs)
      }

      if (world.push.code === 0) {
        if (near === undefined) {
          world.ahead = 0
        } else {
          near.ahead = 0
        }
      }

      return answer(world.push.code, '', world.push.err)
    case 'pull':
      if (world.pull.delayMs > 0) {
        await clock.sleep(world.pull.delayMs)
      }

      if (world.pull.code === 0) {
        world.plugin.head = world.plugin.onlineHead
      }

      return answer(world.pull.code, world.pull.out, world.pull.err)
    default:
      return answer(1, '', `git: '${command}' is not a git command`)
  }
}

// Answers, beneath the mod, everything the mod asks of the engine.
function install(on: On, changes: Partial<World> = {}): Kit {
  const world = worldOf(changes)

  startOfTime += 3_600_000

  const startedAt = startOfTime

  const clock = mock.clock(on, { now: startOfTime })

  mock.env(on, world.env)
  mock.store(on, world.stored)

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.SessionStart', () => ({}))
  on('session.root', () => ({ value: world.folder }))
  on('session.id', () => ({ value: world.chat }))
  on('session.turns', () => ({ value: world.turns }))
  on('session.messages', () => ({ value: world.messages }))
  // A tool of the conversation: it does what the test gave it to do, at
  // the moment the test's clock shows.
  on('tool.call', async () => {
    world.duringTool?.(await clock.now())

    return { result: 'done' }
  })
  on('fs.stat', (_, e) => {
    const found = Object.entries(world.written).find(([path]) => isAt(e.path, path))

    return found === undefined
      ? { deny: `ENOENT: no such file or directory, stat '${e.path}'` }
      : { value: { kind: 'file' as const, size: 1, mtimeMs: found[1], isLink: false } }
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: world.stop, usage: null }
  })
  on('process.run', (_, e) => {
    if (e.argv[0] === 'node') {
      world.nodeRuns.push(e.init?.cwd ?? '')

      return answer(0, world.heavyOut)
    }

    return gitOf(world, clock, e.argv, e.init)
  })
  on('http.fetch', (_, e) => {
    world.fetched.push(e.url)

    return world.isServerUp
      ? { value: { status: 404, ok: false, headers: {}, text: '' } }
      : { deny: 'connect ECONNREFUSED 127.0.0.1:4321' }
  })
  on('fs.read', (_, e) => {
    const found = Object.entries(world.files).find(([path]) => isAt(e.path, path))

    return found === undefined ? { deny: `ENOENT: no such file, open '${e.path}'` } : { value: found[1] }
  })
  on('fs.exists', (_, e) => {
    if (isAt(e.path, `${world.plugin.dir}/.git`)) {
      return { value: world.plugin.isClone }
    }

    if (world.backups !== null && isAt(e.path, `${world.top}/backups`)) {
      return { value: true }
    }

    return { value: [...Object.keys(world.files), ...world.present].some(path => isAt(e.path, path)) }
  })
  on('fs.list', (_, e) => {
    world.listed.push(e.path ?? '')

    if (world.backups !== null && isAt(e.path ?? '', `${world.top}/backups`)) {
      return {
        value: world.backups.map(file => ({
          name: file.name,
          kind: 'file' as const,
          size: 1_000,
          // A minute older than its count of days, so the count is whole.
          mtimeMs: startedAt - file.daysOld * 24 * 60 * 60_000 - 60_000,
          isLink: false,
        })),
      }
    }

    return { deny: `ENOENT: no such directory, scandir '${e.path ?? ''}'` }
  })
  on('prompt.submit', async (_, e) => {
    // A hook that throws is skipped, and nothing beneath it answers: that is
    // how a prompt the engine cannot take reaches the mod, as a rejection.
    if (world.isPromptRefused) {
      throw new Error('the session takes no prompts')
    }

    // The engine holds a plugin's prompt while a reply runs: it enters once
    // the reply ends.
    if (world.promptHoldMs > 0) {
      await clock.sleep(world.promptHoldMs)
    }

    world.prompts.push({ text: e.text, origin: e.origin })

    return { text: e.text }
  })
  on('session.usage', (_, e) => ({
    value: {
      startedAt: startOfTime,
      context: {
        window: 200_000,
        ...(world.fill === null ? {} : { percent: world.fill }),
        ...(world.tokens === null ? {} : { tokens: world.tokens }),
        // Itemized only when asked for, as the engine answers it.
        ...(world.compactsAt === null || !JSON.stringify(e).includes('summary')
          ? {}
          : { breakdown: { rawMaxTokens: world.compactsAt } as never }),
      },
      rateLimits:
        world.session === null
          ? []
          : [
              {
                kind: 'five_hour',
                percentUsed: world.session,
                ...(world.sessionResets === null ? {} : { resetsAt: world.sessionResets }),
              },
            ],
      cost: { usd: 0 },
    },
  }))
  on('command.list', () => ({
    value: world.offered.map(name => ({ name, description: '', source: 'builtin' as const })),
  }))
  on('command.run', (_, e) => {
    world.commands.push(e.command)

    return {}
  })
  on('ui.toast', (_, e) => {
    world.toasts.push(e.text)

    return { value: undefined }
  })
  on('ui.status', (_, e) => {
    world.statuses.push(e.text)

    return { value: undefined }
  })
  on('ui.log', (_, e) => {
    world.logs.push(e.text)

    return { value: undefined }
  })
  on('ui.open', (_, e) => {
    world.opened.push(e.id)

    return { value: { isPlaced: true as const } }
  })
  // Claude Code refuses a stored value for the moment in which a row is being
  // drawn. A test asks for that refusal by count.
  on('state.set', (_, e, next) => {
    if (world.refusals > 0) {
      world.refusals -= 1

      return { deny: 'state.set: denied: it was made while ui.render is being dispatched' }
    }

    return next(e)
  })
  on('ui.render', async () => {
    if (world.slowDraw > 0) {
      await clock.sleep(world.slowDraw)
    }

    return world.beneath ?? ENGINE_DRAWING
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))

  return { world, clock }
}

// The session starts. Nobody has looked at it yet.
async function open($: Engine, { world, clock }: Kit): Promise<void> {
  await $.session.start({ cwd: world.folder, surface: 'terminal', isInteractive: true })
  await clock.settle()
}

function bandOn($: Engine, surface: Surface, columns = 160, hasSurvey = false) {
  return $.ui.mount({
    plugin: PLUGIN,
    surface,
    component: 'AbovePrompt',
    props: {
      hasSurvey,
      isWorking: false,
      maxRows: 12,
      bodyColumns: columns,
      scroll: { offset: 0, bodyRows: 12 },
      view: {},
    },
  })
}

// The session starts and the owner looks at the window: the row is asked for
// once, which is what sends the mod to git.
async function start($: Engine, kit: Kit): Promise<void> {
  await open($, kit)

  const glance = await bandOn($, 'terminal')

  await kit.clock.settle()
  await glance.unmount()
}

async function endTurn($: Engine, { clock }: Kit): Promise<void> {
  await $.turn.complete({
    answer: 'Done.',
    durationMs: 1200,
    isAborted: false,
    turnId: 'turn-1',
    reason: 'answer',
  })
  await clock.settle()
}

type Drawing = Awaited<ReturnType<typeof bandOn>>

// What the row says, read the same on both surfaces: where the desktop draws
// its check mark in place of "All committed", the words are put back where
// the terminal has them, at the head of the waiting words.
async function wordsOn(ui: Drawing): Promise<string> {
  // A card hidden until the pointer rests on a button or a figure says
  // nothing in the row.
  const hidden = (await ui.findAll({ type: 'Box' }))
    .filter(box => box.props.display === 'none')
    .map(box => box.text)
  const texts = (await ui.findAll({ type: 'Text' })).filter(text => {
    const at = hidden.indexOf(text.text)

    if (at < 0) {
      return true
    }

    hidden.splice(at, 1)

    return false
  })
  const said = texts.map(text => text.text)
  const hasCheck = (await ui.findAll({ type: 'Svg' })).some(svg => svg.props.alt === 'All committed')

  if (hasCheck) {
    const last = texts.length - 1

    if (last >= 0 && texts[last]?.props.wrap === 'truncate-end') {
      said[last] = `All committed \u00b7 ${said[last]}`
    } else {
      said.push('All committed')
    }
  }

  return said.join(' | ')
}

async function buttonsOn(ui: Drawing): Promise<string[]> {
  return (await ui.findAll({ type: 'Button' })).map(button => String(button.props.label))
}

// A yes pressed right after its question is taken for a double press, so a
// test waits a moment first, as a person reading the question does.
async function answerYes(kit: Kit, ui: Drawing, key: string): Promise<void> {
  await kit.clock.advance(1_000)
  await ui.press({ key })
}

function gitRuns(world: World, command: string): GitCall[] {
  return world.git.filter(call => call.args.find(arg => !arg.startsWith('-')) === command)
}

// The band's width that leaves `usable` cells for the row: the terminal keeps
// a few cells at the end for its own mark, the desktop a few at the start
// for the drawing before the name.
// The desktop's cells are a fifth narrower than the row's own letters, so
// the row takes a fifth more than the desktop reports (2026-11-04): a test
// that wants `usable` cells for the row reports fewer to the desktop.
function width(surface: Surface, usable: number): number {
  return surface === 'terminal' ? usable + MARK : Math.ceil((usable + MARK_CELLS) / 1.2)
}

// One test per surface, with the surface in its name.
function onEachSurface(
  name: string,
  body: ($: Engine, on: On, surface: Surface) => Promise<void>,
): void {
  for (const surface of SURFACES) {
    test(`${name} (${surface})`, ($, on) => body($, on, surface))
  }
}

// The label is the project's name, in plain text with no color behind it, in
// every window. The row first named the window's owner there, Personal or a
// client; the owner asked for the repository's name instead (2026-10-03).
describe('the label', () => {
  onEachSurface('names the repository in plain text', async ($, on, surface) => {
    const kit = install(on)

    await start($, kit)

    const ui = await bandOn($, surface)
    const label = await ui.find({ type: 'Text', text: 'site-web' })

    expect(label?.text).toBe('site-web')
    expect(label?.props.bold).toBe(true)
    expect(label?.props.backgroundColor).toBeUndefined()
    expect(label?.props.color).toBe('#B3B4BC')
    expect(await wordsOn(ui)).toBe('site-web | All committed')
    await ui.unmount()
  })

  // Whose window it is changes nothing in the row. A window opened for a
  // client, a personal one, and one whose profile is the home folder itself
  // all name the project, and none of them lists a folder to do it.
  const WINDOWS: [string, Record<string, string>][] = [
    ['a client', { CLAUDE_CONFIG_DIR: 'C:\\ClaudeConfigs\\Darrow', USERPROFILE: 'C:\\Users\\Dana' }],
    ['no profile', { USERPROFILE: 'C:\\Users\\Dana' }],
    ['the home folder', { CLAUDE_CONFIG_DIR: 'C:\\Users\\Dana\\.claude', USERPROFILE: 'C:\\Users\\Dana' }],
  ]

  for (const [who, env] of WINDOWS) {
    test(`is the same in a window of ${who}`, async ($, on) => {
      const kit = install(on, { env })

      await start($, kit)

      const ui = await bandOn($, 'desktop')

      expect(await wordsOn(ui)).toBe('site-web | All committed')
      expect(kit.world.listed).toEqual([])
      await ui.unmount()
    })
  }

  const ADDRESSES: [string, string][] = [
    ['https://github.com/rotem914/RotemE.git', 'RotemE'],
    ['https://github.com/rotem914/RotemE', 'RotemE'],
    ['https://github.com/rotem914/RotemE.git/', 'RotemE'],
    ['git@github.com:rotem914/RotemE.git', 'RotemE'],
    ['ssh://git@github.com/rotem914/Rotem-E.git', 'Rotem-E'],
    ['D:\\Repos\\Bare.git', 'Bare'],
  ]

  for (const [address, name] of ADDRESSES) {
    test(`reads the name from the online address: ${address}`, async ($, on) => {
      const kit = install(on, { origin: address })

      await start($, kit)

      const ui = await bandOn($, 'desktop')

      expect(await wordsOn(ui)).toBe(`${name} | All committed`)
      await ui.unmount()
    })
  }

  onEachSurface('a sign-in token in the address never reaches the row', async ($, on, surface) => {
    const kit = install(on, { origin: 'https://dana:ghp_secret123@github.com/example/site.git' })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site | All committed')
    await ui.unmount()
  })

  onEachSurface('a repository with No online copy is named by its top folder', async ($, on, surface) => {
    const kit = install(on, { origin: null, upstream: null })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('Site | All committed \u{b7} No online copy yet')
    await ui.unmount()
  })

  onEachSurface('outside a repository it is the folder\'s name, alone', async ($, on, surface) => {
    const kit = install(on, { top: null, folder: 'D:\\Work\\Notes' })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('Notes')
    expect(await buttonsOn(ui)).toEqual([])
    await ui.unmount()
  })

  // The desktop app's start screen: a conversation kept ready in a folder of
  // its own, before the first message moves it into the project.
  onEachSurface('in the app\'s waiting folder it shows no name and no button', async ($, on, surface) => {
    const kit = install(on, { top: null, folder: WAITING })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('')
    expect(await buttonsOn(ui)).toEqual([])
    await ui.unmount()
  })

  // The app says so as a start of its own, with the project's folder, while
  // the session still names the waiting folder.
  onEachSurface('once the app hands the conversation over, the row is the project\'s', async ($, on, surface) => {
    const kit = install(on, { top: null, folder: WAITING, changed: 3 })

    await start($, kit)
    kit.world.top = 'D:/Work/Site'
    await $.classic.SessionStart({ source: 'startup', cwd: 'D:\\Work\\Site' })
    await kit.clock.settle()

    const ui = await bandOn($, surface)

    // The project's name and counts, and no button that sends words: the
    // conversation has not started, and words sent now would never enter.
    expect(await wordsOn(ui)).toContain('site-web')
    expect(await buttonsOn(ui)).toEqual([])
    await ui.unmount()

    // His first message starts it, and the buttons come.
    await $.prompt.submit({ text: 'Hello', wait: false, origin: { kind: 'composer' } })
    await kit.clock.settle()

    const after = await bandOn($, surface)

    expect(await buttonsOn(after)).toContain('Go commit \u00b7 3')
    await after.unmount()
  })

  test('asks git for the name once, however many passes follow', async ($, on) => {
    const kit = install(on)
    const asksForName = () =>
      gitRuns(kit.world, 'remote').filter(
        call => !call.args.includes('--push') && plain(call.cwd) === plain('D:/Work/Site'),
      )

    await start($, kit)

    const ui = await bandOn($, 'terminal')

    await endTurn($, kit)
    await kit.clock.advance(3 * 60_000)
    expect(asksForName()).toHaveLength(1)
    expect(asksForName()[0]?.args).toEqual(['remote', 'get-url', 'origin'])
    await ui.unmount()
  })

  test('a name longer than the label is cut', async ($, on) => {
    const kit = install(on, {
      origin: 'https://github.com/example/a-very-long-repository-name-indeed.git',
    })

    await start($, kit)

    const ui = await bandOn($, 'desktop')

    expect(await wordsOn(ui)).toBe('a-very-long-repository-\u{2026} | All committed')
    await ui.unmount()
  })

  onEachSurface('a push waiting for its OK keeps the name in front', async ($, on, surface) => {
    const kit = install(on, { ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'push' })
    await kit.clock.settle()

    const label = await ui.find({ type: 'Text', text: 'site-web' })

    expect(label?.props.backgroundColor).toBeUndefined()
    expect(await wordsOn(ui)).toBe('site-web | All committed')
    expect(await buttonsOn(ui)).toEqual(['Approve', '\u22ee'])
    await ui.unmount()
  })
})

// The owner's folder holds the kit's files and his records, and the client's
// repository sits in a folder inside it, named by project-os/Code-folder.json.
// The row follows the client's repository, and reads the kit's files where
// they are.
describe('an external project', () => {
  const OWNER = 'D:/Work/Acme'
  const CLIENT = 'D:/Work/Acme/acme-app'
  const SETTING = `${OWNER}/project-os/Code-folder.json`

  // Git answers from the owner's folder with his own repository, and from
  // the client's folder with the client's.
  const external = (on: On, changes: Partial<World> = {}): Kit =>
    install(on, {
      folder: 'D:\\Work\\Acme',
      top: OWNER,
      tops: { [CLIENT]: CLIENT },
      // His own records repository: other counts and another name.
      repos: { [OWNER]: { ahead: 5, changed: 7, origin: 'https://github.com/example/acme-records.git' } },
      files: {
        [`${OWNER}/CLAUDE.md`]: KIT_HEADINGS,
        [SETTING]: JSON.stringify({ folder: 'acme-app' }),
      },
      present: [`${OWNER}/project-os/Hooks-settings.json`, `${CLIENT}/.git`],
      ...changes,
    })

  const places = (kit: Kit, command: string): string[] => [
    ...new Set(gitRuns(kit.world, command).map(call => plain(call.cwd))),
  ]

  onEachSurface('the counts and the push are the client\'s repository\'s', async ($, on, surface) => {
    const kit = external(on, { changed: 3, ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 3', 'Push \u00b7 2', '\u22ee'])
    // Every file was counted, and every branch read, in the client's folder.
    expect(places(kit, 'status')).toEqual([plain(CLIENT)])
    expect(places(kit, 'symbolic-ref')).toEqual([plain(CLIENT)])
    expect(places(kit, 'for-each-ref')).toEqual([plain(CLIENT)])
    await ui.unmount()
  })

  onEachSurface('the shortcuts and the kit\'s marker are the owner\'s folder\'s', async ($, on, surface) => {
    const kit = external(on, { changed: 1 })

    await start($, kit)

    const ui = await bandOn($, surface)

    // The client's repository carries no CLAUDE.md and no marker: both were
    // read in the folder above it. Compact and the kit's update stand for the
    // marker, the three before them for the rules file.
    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).toEqual([
      'Go backup',
      'Go audit',
      'Go code review',
      'Compact',
      'Update Kit \u00b7 1',
      'X',
    ])
    await ui.unmount()
  })

  test('the heavy list is run in the owner\'s folder, where the kit\'s script is', async ($, on) => {
    const kit = external(on, {
      files: {
        [`${OWNER}/CLAUDE.md`]: KIT_HEADINGS,
        [SETTING]: JSON.stringify({ folder: 'acme-app' }),
        [`${OWNER}/project-os/Find-heavy-files.mjs`]: '',
      },
    })

    await start($, kit)
    expect(kit.world.nodeRuns.map(plain)).toEqual([plain(OWNER)])
  })

  onEachSurface('a session opened deeper in the owner\'s folder finds the client\'s repository too', async ($, on, surface) => {
    const kit = external(on, { folder: 'D:\\Work\\Acme\\plans', changed: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toContain('Go commit \u00b7 2')
    expect(places(kit, 'status')).toEqual([plain(CLIENT)])
    await ui.unmount()
  })

  // A press on Push once read and pushed the owner's records and left the
  // client's commits waiting (review 2026-12-25).
  onEachSurface('a press on Push sends the client\'s commits, never the owner\'s', async ($, on, surface) => {
    const kit = external(on, { ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toContain('site-web')
    await ui.press({ key: 'push' })
    expect(await buttonsOn(ui)).toContain('Approve')
    await answerYes(kit, ui, 'confirm-push')
    await kit.clock.settle()
    expect(places(kit, 'push')).toEqual([plain(CLIENT)])
    expect(kit.world.toasts).toEqual(['Pushed 2 commits'])
    expect(kit.world.repos[OWNER]?.ahead).toBe(5)
    await ui.unmount()
  })

  for (const [what, changes] of [
    ['all online', { repos: { [OWNER]: { ahead: 0 } } }],
    ['never put online', { repos: { [OWNER]: { upstream: null } } }],
    ['no repository at all', { top: null }],
  ] as const) {
    onEachSurface(`with the owner's own folder ${what}, the row and its Push still work`, async ($, on, surface) => {
      const kit = external(on, { ahead: 2, changed: 1, ...changes })

      await start($, kit)

      const ui = await bandOn($, surface)

      expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 1', 'Push \u00b7 2', '\u22ee'])
      await ui.press({ key: 'push' })
      await answerYes(kit, ui, 'confirm-push')
      await kit.clock.settle()
      expect(kit.world.toasts).toEqual(['Pushed 2 commits'])
      expect(await buttonsOn(ui)).toContain('Go commit \u00b7 1')
      await ui.unmount()
    })
  }

  for (const [what, folder] of [
    ['on the client\'s folder itself', 'D:\\Work\\Acme\\acme-app'],
    ['deeper in the client\'s folder', 'D:\\Work\\Acme\\acme-app\\src'],
    ['in the owner\'s plans', 'D:\\Work\\Acme\\plans'],
  ] as const) {
    onEachSurface(`a session opened ${what} has the whole row`, async ($, on, surface) => {
      // Neither the owner's folder nor what holds it is a repository.
      const kit = external(on, { folder, top: null, changed: 1, ahead: 2 })

      await start($, kit)

      const ui = await bandOn($, surface)

      expect(await wordsOn(ui)).toContain('site-web')
      expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 1', 'Push \u00b7 2', '\u22ee'])
      await ui.unmount()
    })
  }

  // One look that failed used to turn the row into the owner's records: his
  // name, his count, his Push.
  onEachSurface('when git fails once in the client\'s folder the row keeps what it shows', async ($, on, surface) => {
    const kit = external(on, { changed: 3, ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)
    const words = await wordsOn(ui)
    const buttons = await buttonsOn(ui)

    kit.world.repos[CLIENT] = { broken: ['rev-parse'] }
    await endTurn($, kit)
    expect(await wordsOn(ui)).toBe(words)
    expect(await buttonsOn(ui)).toEqual(buttons)

    // A press meanwhile pushes nothing, and says it could not read.
    await ui.press({ key: 'push' })
    expect(kit.world.toasts).toEqual(['Could not read what is waiting to be pushed. Try again in a moment.'])
    expect(await buttonsOn(ui)).toEqual(buttons)
    expect(gitRuns(kit.world, 'push')).toHaveLength(0)

    delete kit.world.repos[CLIENT]
    await endTurn($, kit)
    expect(await buttonsOn(ui)).toEqual(buttons)
    await ui.unmount()
  })

  onEachSurface('when git never answers there the row is the client\'s folder\'s name, alone', async ($, on, surface) => {
    const kit = external(on, { repos: { [CLIENT]: { silent: ['rev-parse'] } }, changed: 3 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('acme-app')
    expect(await buttonsOn(ui)).toEqual([])
    await ui.unmount()
  })

  test('a client\'s folder that is a link is followed to its repository', async ($, on) => {
    const kit = external(on, { tops: { [CLIENT]: 'E:/Clones/acme-app' }, changed: 1 })

    await start($, kit)
    expect(places(kit, 'status')).toEqual([plain('E:/Clones/acme-app')])
  })

  onEachSurface('a press on the heavy words lists again in the owner\'s folder', async ($, on, surface) => {
    const kit = external(on, {
      files: {
        [`${OWNER}/CLAUDE.md`]: KIT_HEADINGS,
        [SETTING]: JSON.stringify({ folder: 'acme-app' }),
        [`${OWNER}/project-os/Find-heavy-files.mjs`]: '',
      },
      heavyOut: '   12.00 GB  leftover    old-render.mov',
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'more' })
    await ui.press({ key: 'heavy' })
    await kit.clock.settle()
    expect(kit.world.nodeRuns.map(plain)).toEqual([plain(OWNER), plain(OWNER)])
    await ui.unmount()
  })

  test('the backup, the kit\'s commit and the local address are read in the owner\'s folder', async ($, on) => {
    const kit = external(on, {
      folder: 'D:\\Work\\Acme\\plans',
      files: {
        [`${OWNER}/CLAUDE.md`]: `${KIT_HEADINGS}\nLocal app URL: \`http://localhost:4321\``,
        [SETTING]: JSON.stringify({ folder: 'acme-app' }),
        // The kit commit the plugin's copy knows as the newest: no update waits.
        [`${OWNER}/project-os/Kit-version.json`]: JSON.stringify({ commit: LOCAL_HEAD }),
      },
      backups: [{ name: 'Acme_2026-08-01_10-00.zip', daysOld: 60 }],
    })

    kit.world.plugin.onlineHead = LOCAL_HEAD
    await start($, kit)
    expect([...new Set(kit.world.listed.map(plain))]).toEqual([plain(`${OWNER}/backups`)])
    expect(kit.world.fetched).toContain('http://localhost:4321')

    const ui = await bandOn($, 'terminal')

    await ui.press({ key: 'more' })
    expect((await buttonsOn(ui)).some(label => label.startsWith('Update Kit'))).toBe(false)
    await ui.unmount()
  })

  onEachSurface('a folder that is no repository of its own leaves the row on the owner\'s', async ($, on, surface) => {
    // Asked from that folder, git answers with the repository above it.
    const kit = external(on, { tops: {}, repos: {}, changed: 4 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toContain('Go commit \u00b7 4')
    expect(places(kit, 'status')).toEqual([plain(OWNER)])
    await ui.unmount()
  })

  // A setting that names nothing a client's folder can be: the row stays on
  // the owner's repository, as in an internal project.
  for (const [what, setting] of [
    ['text that is not JSON', '{ folder: acme-app'],
    ['no folder', JSON.stringify({})],
    ['an empty name', JSON.stringify({ folder: '' })],
    ['a name that is not text', JSON.stringify({ folder: 7 })],
    ['a folder above the project', JSON.stringify({ folder: '../elsewhere' })],
    ['a path on a drive', JSON.stringify({ folder: 'D:/Work/Other' })],
    ['a path from the disk\'s root', JSON.stringify({ folder: '/srv/acme-app' })],
    ['the kit\'s own folder', JSON.stringify({ folder: 'project-os' })],
    ['the folder of feature docs', JSON.stringify({ folder: 'features' })],
    ['the kit\'s own folder in other letters', JSON.stringify({ folder: 'Project-OS' })],
    ['a path from the home folder', JSON.stringify({ folder: '~/acme-app' })],
    ['a folder that is not there', JSON.stringify({ folder: 'missing' })],
  ] as const) {
    test(`a setting that names ${what} leaves the row on the owner's repository`, async ($, on) => {
      const kit = external(on, {
        files: { [`${OWNER}/CLAUDE.md`]: KIT_HEADINGS, [SETTING]: setting },
        // Whatever folder it names, git would answer for it as a repository.
        tops: { [CLIENT]: CLIENT, [`${OWNER}/project-os`]: `${OWNER}/project-os`, [`${OWNER}/features`]: `${OWNER}/features`, [`${OWNER}/~/acme-app`]: `${OWNER}/~/acme-app` },
        present: ['project-os/Hooks-settings.json', 'acme-app/.git', 'project-os/.git', 'features/.git'].map(
          place => `${OWNER}/${place}`,
        ),
        changed: 1,
      })

      await start($, kit)
      expect(places(kit, 'status')).toEqual([plain(OWNER)])
    })
  }

  for (const [what, setting] of [
    ['a byte order mark', `\uFEFF${JSON.stringify({ folder: 'acme-app' })}`],
    ['a leading dot and a closing slash', JSON.stringify({ folder: './acme-app/' })],
    ['spaces around the name', JSON.stringify({ folder: ' acme-app ' })],
    ['a backslash', JSON.stringify({ folder: '.\\acme-app' })],
  ] as const) {
    test(`the setting is read when saved with ${what}`, async ($, on) => {
      const kit = external(on, {
        files: { [`${OWNER}/CLAUDE.md`]: KIT_HEADINGS, [SETTING]: setting },
        changed: 1,
      })

      await start($, kit)
      expect(places(kit, 'status')).toEqual([plain(CLIENT)])
    })
  }

  test('a client\'s folder one level down is followed', async ($, on) => {
    const nested = `${OWNER}/clients/acme-app`
    const kit = external(on, {
      files: { [`${OWNER}/CLAUDE.md`]: KIT_HEADINGS, [SETTING]: JSON.stringify({ folder: 'clients/acme-app' }) },
      present: [`${OWNER}/project-os/Hooks-settings.json`, `${nested}/.git`],
      tops: { [nested]: nested },
      changed: 1,
    })

    await start($, kit)
    expect(places(kit, 'status')).toEqual([plain(nested)])
  })

  test('with no setting the row reads one place, as it always did', async ($, on) => {
    const kit = install(on, { changed: 1 })

    await start($, kit)
    expect(places(kit, 'status')).toEqual([plain('D:/Work/Site')])
  })
})

describe('what is waiting', () => {
  onEachSurface('a folder with no git shows the label and nothing else', async ($, on, surface) => {
    const kit = install(on, { top: null })

    // An update is ready for the plugin copy, and the folder has a CLAUDE.md
    // with every shortcut: outside a repository neither is drawn.
    kit.world.plugin.onlineHead = ONLINE_HEAD
    kit.world.files['D:/Work/Site/CLAUDE.md'] = KIT_HEADINGS
    await start($, kit)

    const ui = await bandOn($, surface)

    // Outside a repository the name is the folder's own.
    expect(await wordsOn(ui)).toBe('Site')
    expect(await buttonsOn(ui)).toEqual([])
    expect(gitRuns(kit.world, 'status')).toHaveLength(0)
    expect(gitRuns(kit.world, 'ls-remote')).toHaveLength(0)
    await ui.unmount()
  })

  // The install makes no repository: the first Go commit does. The row of a
  // fresh install stood empty until then (owner, 2026-12-25).
  const FRESH = ['### `Go commit`', '### `FAST MODE` (also `FAST ON`)', '### `Go conversation`', '### `Go update kit`'].join('\n')
  const fresh = (on: On, changes: Partial<World> = {}): Kit =>
    install(on, {
      top: null,
      files: { 'D:/Work/Site/CLAUDE.md': FRESH },
      present: ['D:/Work/Site/project-os/Hooks-settings.json'],
      ...changes,
    })

  onEachSurface('a project with the kit and no repository yet has its buttons, with nothing counted', async ($, on, surface) => {
    const kit = fresh(on)

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('Site')
    expect(await buttonsOn(ui)).toEqual(['Go commit', 'Fast mode', '\u22ee'])
    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).toEqual(['Go conversation', 'Compact', 'X'])
    await ui.press({ key: 'cancel' })
    // Git is asked where the folder is, and nothing more.
    expect(gitRuns(kit.world, 'status')).toHaveLength(0)
    expect(gitRuns(kit.world, 'ls-remote')).toHaveLength(0)

    // The press sends the phrase, and the commit makes the repository.
    await ui.press({ key: 'go-commit' })
    await kit.clock.settle()
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['Go commit'])
    kit.world.top = 'D:/Work/Site'
    kit.world.changed = 3
    await endTurn($, kit)
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 3', 'Fast mode', '\u22ee'])
    kit.world.changed = 0
    await endTurn($, kit)
    expect(await buttonsOn(ui)).toEqual(['Fast mode', '\u22ee'])
    await ui.unmount()
  })

  onEachSurface('a kit installed in the middle of a conversation brings the buttons after that reply', async ($, on, surface) => {
    const kit = fresh(on, { files: {}, present: [] })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toEqual([])
    kit.world.files['D:/Work/Site/CLAUDE.md'] = FRESH
    kit.world.present.push('D:/Work/Site/project-os/Hooks-settings.json')
    await endTurn($, kit)
    expect(await buttonsOn(ui)).toEqual(['Go commit', 'Fast mode', '\u22ee'])
    await ui.unmount()
  })

  test('the modes work in a project with no repository yet', async ($, on) => {
    const kit = fresh(on)

    await start($, kit)

    const ui = await bandOn($, 'desktop')
    const say = async (text: string): Promise<string[]> => {
      await $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
      await kit.clock.settle()

      return buttonsOn(ui)
    }

    expect(await say('Go conversation')).toEqual(['Go commit', 'Conversations off', '\u22ee'])
    expect(await say('Conversations off')).toEqual(['Go commit', 'Fast mode', '\u22ee'])
    expect(await say('FAST ON')).toEqual(['Go commit', 'Fast Off', '\u22ee'])
    await ui.unmount()
  })

  test('opened deeper in a project with no repository yet, the kit above is found', async ($, on) => {
    const kit = fresh(on, { folder: 'D:\\Work\\Site\\notes' })

    await start($, kit)

    const ui = await bandOn($, 'desktop')

    expect(await buttonsOn(ui)).toEqual(['Go commit', 'Fast mode', '\u22ee'])
    await ui.unmount()
  })

  // Only git's own word that there is no repository makes a project new: one
  // git cannot read, or a git that does not answer, is not.
  const unread: Array<[string, Partial<World>]> = [
    ['git cannot read', { broken: ['rev-parse'] }],
    ['git gives no answer about', { silent: ['rev-parse'] }],
  ]

  for (const [what, changes] of unread) {
    test(`a project ${what} is not taken for a new one`, async ($, on) => {
      const kit = fresh(on, { top: 'D:/Work/Site', ...changes })

      await start($, kit)
      await kit.clock.advance(60_000)

      const ui = await bandOn($, 'desktop')

      expect(await buttonsOn(ui)).toEqual([])
      await ui.unmount()
    })
  }

  onEachSurface('counts uncommitted files and commits to push', async ($, on, surface) => {
    const kit = install(on, { changed: 3, ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site-web')
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 3', 'Push \u00b7 2', '\u22ee'])
    await ui.unmount()
  })

  onEachSurface('says one file and one commit in the singular', async ($, on, surface) => {
    const kit = install(on, { changed: 1, ahead: 1 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toContain('Push \u00b7 1')
    await ui.unmount()
  })

  onEachSurface('says All committed and nothing about pushing when nothing waits', async ($, on, surface) => {
    const kit = install(on, { changed: 0, ahead: 0 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site-web | All committed')
    expect(await buttonsOn(ui)).toEqual(['\u22ee'])
    await ui.unmount()
  })

  onEachSurface('counts what waits to be pushed on a branch that is also behind', async ($, on, surface) => {
    const kit = install(on, { ahead: 2, behind: 5 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site-web | All committed')

    // Only behind: nothing waits to be pushed.
    kit.world.ahead = 0
    await endTurn($, kit)
    expect(await wordsOn(ui)).toBe('site-web | All committed')
    expect(await buttonsOn(ui)).not.toContain('Push')
    await ui.unmount()
  })

  onEachSurface('says No online copy yet for a branch with no upstream', async ($, on, surface) => {
    const kit = install(on, { changed: 2, upstream: null, ahead: null })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site-web | No online copy yet')
    expect(await buttonsOn(ui)).not.toContain('Push')
    await ui.unmount()
  })

  onEachSurface('treats a branch that follows a local branch as not online', async ($, on, surface) => {
    const kit = install(on, { upstream: 'main', remote: '.', ahead: 4 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toContain('No online copy yet')
    expect(await wordsOn(ui)).not.toContain('to push')
    expect(await buttonsOn(ui)).not.toContain('Push')
    await ui.unmount()
  })

  onEachSurface('shows nothing about pushing when the upstream is gone or HEAD is detached', async ($, on, surface) => {
    const kit = install(on, { changed: 1, ahead: null })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site-web')

    kit.world.branch = null
    await endTurn($, kit)
    expect(await wordsOn(ui)).toBe('site-web')
    expect(await buttonsOn(ui)).not.toContain('Push')
    await ui.unmount()
  })

  onEachSurface('a failing git leaves its part empty, never an old number', async ($, on, surface) => {
    const kit = install(on, { changed: 3, ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toContain('Push \u00b7 2')

    // The count of files starts failing. The number it gave before must go;
    // the branch is read apart from the files, so its part stays.
    kit.world.broken = ['status']
    await endTurn($, kit)
    expect(await wordsOn(ui)).toBe('site-web')
    expect(await buttonsOn(ui)).toContain('Push \u00b7 2')

    // The branch cannot be read: files only, and no Push.
    kit.world.broken = ['symbolic-ref']
    await endTurn($, kit)
    expect(await wordsOn(ui)).toBe('site-web')
    expect(await buttonsOn(ui)).not.toContain('Push')

    // The same when its online copy cannot be read.
    kit.world.broken = ['for-each-ref']
    await endTurn($, kit)
    expect(await wordsOn(ui)).toBe('site-web')
    expect(await buttonsOn(ui)).not.toContain('Push')

    // The address cannot be read: the count is real, but no Push without it.
    kit.world.broken = ['remote']
    await endTurn($, kit)
    expect(await wordsOn(ui)).toContain('2 to push')
    expect(await buttonsOn(ui)).not.toContain('Push \u00b7 2')

    // Git cannot even say where the folder is: the name alone, and the same
    // name as before. A git that fails for a moment does not rename the row.
    kit.world.broken = ['rev-parse']
    await endTurn($, kit)
    expect(await wordsOn(ui)).toBe('site-web')
    expect(await buttonsOn(ui)).toEqual([])
    await ui.unmount()
  })

  onEachSurface('a list of files too long to read whole is not counted', async ($, on, surface) => {
    const kit = install(on, { changed: 3, ahead: 2, isStatusCut: true })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site-web')
    expect((await ui.find({ key: 'go-commit' }))?.props.variant).toBeUndefined()
    await ui.unmount()
  })

  onEachSurface('a git that never answers leaves its part empty too', async ($, on, surface) => {
    const kit = install(on, { changed: 3, ahead: 2, silent: ['status'] })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site-web')

    // Every git run is given a time limit, so a silent one cannot hang a pass.
    expect(kit.world.git.every(call => typeof call.timeoutMs === 'number' && call.timeoutMs <= 120_000)).toBe(true)
    await ui.unmount()
  })

  onEachSurface('the timer and the end of a turn pick up new values', async ($, on, surface) => {
    const kit = install(on, { changed: 0, ahead: 0 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toContain('All committed')

    kit.world.changed = 5
    await kit.clock.advance(60_000)
    expect(await buttonsOn(ui)).toContain('Go commit \u00b7 5')

    kit.world.changed = 6
    kit.world.ahead = 1
    await endTurn($, kit)
    expect(await buttonsOn(ui)).toContain('Push \u00b7 1')
    await ui.unmount()
  })

  test('a subagent finishing does not start a pass', async ($, on) => {
    const kit = install(on)

    await start($, kit)

    const before = kit.world.git.length

    await $.turn.complete({
      answer: 'Done.',
      durationMs: 5,
      isAborted: false,
      turnId: 'turn-2',
      reason: 'answer',
      agentId: 'agent-7',
    })
    await kit.clock.settle()
    expect(kit.world.git.length).toBe(before)
  })

  test('the count asks for every untracked file and takes no lock', async ($, on) => {
    const kit = install(on)

    await start($, kit)
    expect(gitRuns(kit.world, 'status')[0]?.args).toEqual([
      '--no-optional-locks',
      'status',
      '--porcelain=v2',
      '--untracked-files=all',
    ])
  })

  test('one look at the row costs one pass, not two', async ($, on) => {
    const kit = install(on)

    await start($, kit)
    expect(gitRuns(kit.world, 'rev-parse').filter(call => call.args.includes('--show-toplevel'))).toHaveLength(1)
    expect(gitRuns(kit.world, 'status')).toHaveLength(1)
  })

  // The desktop app asks for the row while the session is still starting, and
  // a drawing can take a moment when another mod draws beneath this one.
  for (const surface of SURFACES) {
    test(`a look that is still being drawn while the session starts costs one pass too (${surface})`, async ($, on) => {
      const kit = install(on, { changed: 3, ahead: 2, slowDraw: 50 })
      const looking = bandOn($, surface)

      // The row is being drawn. Nothing can be written meanwhile, so the
      // start of the session waits with the label, and no pass runs yet.
      await kit.clock.settle()
      await $.session.start({ cwd: kit.world.folder, surface: null, isInteractive: false })
      await kit.clock.settle()

      // The drawing ends, and later ones take no time.
      kit.world.slowDraw = 0
      await kit.clock.advance(50)

      const ui = await looking

      await kit.clock.settle()
      expect(await wordsOn(ui)).toBe('site-web')
      expect(gitRuns(kit.world, 'rev-parse').filter(call => call.args.includes('--show-toplevel'))).toHaveLength(1)
      expect(gitRuns(kit.world, 'status')).toHaveLength(1)

      // Nothing was refused on the way: every write waited for the drawing.
      expect(kit.world.logs.filter(line => line.includes('failed'))).toEqual(
        kit.world.logs.filter(line => line.includes('moving the keyboard')),
      )
      await ui.unmount()
    })

    test(`a pass sent off while the first look is still being drawn is not sent again (${surface})`, async ($, on) => {
      const kit = install(on, { changed: 3, ahead: 2 })

      await open($, kit)
      kit.world.slowDraw = 50

      const looking = bandOn($, surface)

      // A turn ends while the row is being drawn. Somebody is looking by
      // now, so the turn's end sends a pass off, and the look, as it ends,
      // must not send a second one.
      await kit.clock.settle()
      await endTurn($, kit)
      kit.world.slowDraw = 0
      await kit.clock.advance(50)

      const ui = await looking

      await kit.clock.settle()
      expect(await wordsOn(ui)).toBe('site-web')
      expect(gitRuns(kit.world, 'rev-parse').filter(call => call.args.includes('--show-toplevel'))).toHaveLength(1)
      expect(gitRuns(kit.world, 'status')).toHaveLength(1)
      await ui.unmount()
    })
  }
})

// Go commit counts apart the files this conversation did not change, with an
// "e" for elsewhere (owner, 2026-11-12). A file is the conversation's own
// when it was last written while one of its tools ran.
describe('whose the waiting files are', () => {
  // The file git names on each line of the world's status, by its number.
  const fileOf = (n: number): string =>
    `D:/Work/Site/${['src/page', 'new', 'clash', 'notes/new'][n % 4]} ${n}.txt`
  // Another chat wrote these an hour before this session started.
  const writtenBefore = (kit: Kit, count: number): void => {
    for (let n = 0; n < count; n += 1) {
      kit.world.written[fileOf(n)] = startOfTime - 3_600_000
    }
  }
  // One of this conversation's tools runs, and writes the paths named.
  const toolWrites = async ($: Engine, kit: Kit, paths: string[], tool = 'Bash'): Promise<void> => {
    kit.world.duringTool = now => {
      for (const path of paths) {
        kit.world.written[path] = now
      }
    }
    await $.tool.call({ tool, command: 'node build.mjs' } as never)
    kit.world.duringTool = null
  }
  // Another chat writes the paths named, a minute after whatever came before.
  const anotherChatWrites = async (kit: Kit, paths: string[]): Promise<void> => {
    await kit.clock.advance(60_000)

    const now = await kit.clock.now()

    for (const path of paths) {
      kit.world.written[path] = now
    }
  }
  const commitOn = async (ui: Drawing): Promise<string | undefined> =>
    (await buttonsOn(ui)).find(label => label.startsWith('Go commit'))

  onEachSurface('files this conversation never wrote are counted with an e', async ($, on, surface) => {
    const kit = install(on, { changed: 3 })

    writtenBefore(kit, 3)
    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 3e', '\u22ee'])
    await ui.unmount()
  })

  onEachSurface('a file one of its tools wrote is its own, and the two counts stand apart', async ($, on, surface) => {
    const kit = install(on, { changed: 3 })

    writtenBefore(kit, 3)
    await start($, kit)
    await kit.clock.advance(60_000)

    kit.world.changed = 4
    await toolWrites($, kit, [fileOf(3)])
    await endTurn($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 1 \u00b7 3e', '\u22ee'])
    await ui.unmount()
  })

  test('with every waiting file its own, the count reads as it always did', async ($, on) => {
    const kit = install(on)

    await start($, kit)
    await kit.clock.advance(60_000)

    kit.world.changed = 2
    await toolWrites($, kit, [fileOf(0), fileOf(1)])
    await endTurn($, kit)

    const ui = await bandOn($, 'desktop')

    expect(await commitOn(ui)).toBe('Go commit \u00b7 2')
    await ui.unmount()
  })

  test('a file another chat writes later joins the e, and one this conversation writes again leaves it', async ($, on) => {
    const kit = install(on, { changed: 3 })

    writtenBefore(kit, 3)
    await start($, kit)
    await kit.clock.advance(60_000)

    kit.world.changed = 4
    await toolWrites($, kit, [fileOf(3)])
    await endTurn($, kit)

    const ui = await bandOn($, 'desktop')

    await anotherChatWrites(kit, [fileOf(4)])
    kit.world.changed = 5
    await endTurn($, kit)
    expect(await commitOn(ui)).toBe('Go commit \u00b7 1 \u00b7 4e')

    // This conversation writes a file the other chat had changed: both
    // changed it now, and it is counted as this conversation's.
    await kit.clock.advance(60_000)
    await toolWrites($, kit, [fileOf(0)])
    await endTurn($, kit)
    expect(await commitOn(ui)).toBe('Go commit \u00b7 2 \u00b7 3e')

    // What the other chat writes again after that stays this conversation's too.
    await anotherChatWrites(kit, [fileOf(0)])
    await endTurn($, kit)
    expect(await commitOn(ui)).toBe('Go commit \u00b7 2 \u00b7 3e')

    // Committed files leave both counts.
    kit.world.changed = 0
    await endTurn($, kit)
    expect(await commitOn(ui)).toBeUndefined()
    await ui.unmount()
  })

  test('a conversation already at work when first met takes what waits as its own', async ($, on) => {
    const kit = install(on, { changed: 3, turns: 5 })

    writtenBefore(kit, 3)
    await start($, kit)

    const ui = await bandOn($, 'desktop')

    expect(await commitOn(ui)).toBe('Go commit \u00b7 3')

    // From here on it is followed like any other.
    await anotherChatWrites(kit, [fileOf(3)])
    kit.world.changed = 4
    await endTurn($, kit)
    expect(await commitOn(ui)).toBe('Go commit \u00b7 3 \u00b7 1e')
    await ui.unmount()
  })

  test('what the conversation changed is kept for a window closed and opened again', async ($, on) => {
    const kit = install(on, { changed: 3 })

    writtenBefore(kit, 3)
    await start($, kit)
    await kit.clock.advance(60_000)

    kit.world.changed = 4
    await toolWrites($, kit, [fileOf(3)])
    await endTurn($, kit)

    // The window opens again on the same conversation, which holds prompts
    // by now: the record decides, not a guess.
    kit.world.turns = 4
    await kit.clock.advance(600_000)
    await start($, kit)

    const ui = await bandOn($, 'desktop')

    expect(await commitOn(ui)).toBe('Go commit \u00b7 1 \u00b7 3e')
    await ui.unmount()
  })

  test('another conversation in the same window starts with nothing of its own', async ($, on) => {
    const kit = install(on)

    await start($, kit)
    await kit.clock.advance(60_000)

    kit.world.changed = 2
    await toolWrites($, kit, [fileOf(0), fileOf(1)])
    await endTurn($, kit)

    const ui = await bandOn($, 'desktop')

    expect(await commitOn(ui)).toBe('Go commit \u00b7 2')

    kit.world.chat = 'chat-2'
    await kit.clock.advance(60_000)
    await $.classic.SessionStart({ source: 'clear', cwd: kit.world.folder })
    await kit.clock.settle()
    expect(await commitOn(ui)).toBe('Go commit \u00b7 2e')
    await ui.unmount()
  })

  test('a file whose time cannot be read is never called another chat\'s', async ($, on) => {
    const kit = install(on, { changed: 3 })

    writtenBefore(kit, 1)
    await start($, kit)

    const ui = await bandOn($, 'desktop')

    expect(await commitOn(ui)).toBe('Go commit \u00b7 2 \u00b7 1e')
    await ui.unmount()
  })

  test('a deleted file is read by the folder it was in', async ($, on) => {
    const kit = install(on, { changed: 1 })

    kit.world.written['D:/Work/Site/src'] = startOfTime - 3_600_000
    await start($, kit)

    const ui = await bandOn($, 'desktop')

    expect(await commitOn(ui)).toBe('Go commit \u00b7 1e')

    // This conversation deletes another in the same folder: the folder is
    // written by its tool.
    await kit.clock.advance(60_000)
    await toolWrites($, kit, ['D:/Work/Site/src'])
    await endTurn($, kit)
    expect(await commitOn(ui)).toBe('Go commit \u00b7 1')
    await ui.unmount()
  })

  test('a tool that hands its work on gives no time of its own', async ($, on) => {
    const kit = install(on, { changed: 3 })

    writtenBefore(kit, 3)
    await start($, kit)
    await kit.clock.advance(60_000)

    // Another chat writes while this conversation's agent is at work.
    kit.world.changed = 4
    await toolWrites($, kit, [fileOf(3)], 'Agent')
    await endTurn($, kit)

    const ui = await bandOn($, 'desktop')

    expect(await commitOn(ui)).toBe('Go commit \u00b7 4e')
    await ui.unmount()
  })

  test('with too many files to ask about, nothing is said about whose they are', async ($, on) => {
    const kit = install(on, { changed: 301 })

    writtenBefore(kit, 301)
    await start($, kit)

    const ui = await bandOn($, 'desktop')

    expect(await commitOn(ui)).toBe('Go commit \u00b7 301')

    kit.world.changed = 300
    await endTurn($, kit)
    expect(await commitOn(ui)).toBe('Go commit \u00b7 300e')
    await ui.unmount()
  })

  test('a project where Claude Code names no conversation is followed all the same', async ($, on) => {
    const kit = install(on, { changed: 3, chat: '' })

    writtenBefore(kit, 3)
    await start($, kit)

    const ui = await bandOn($, 'desktop')

    expect(await commitOn(ui)).toBe('Go commit \u00b7 3e')
    await ui.unmount()
  })

  test('the name of each changed file is read from git\'s status', () => {
    const hash = 'c'.repeat(40)
    const out = [
      '# branch.head main',
      `1 .M N... 100644 100644 100644 ${hash} ${hash} src/a page.txt`,
      `2 R. N... 100644 100644 100644 ${hash} ${hash} R100 new name.txt\told name.txt`,
      `u UU N... 100644 100644 100644 100644 ${hash} ${hash} ${hash} clash.txt`,
      '? notes/new.txt',
      // Hebrew letters, the way git writes them, and a quote inside a name.
      '? "notes/\\327\\251\\327\\234\\327\\225\\327\\235.txt"',
      '? "a \\"b\\".txt"',
      // Lines that hold no name, or one that cannot be read.
      '1 .M N... 100644',
      '? "cut short',
      '',
    ].join('\n')

    expect(changedPathsIn(out)).toEqual([
      { name: 'src/a page.txt', onDisk: 'src/a page.txt' },
      { name: 'new name.txt', onDisk: 'new name.txt' },
      { name: 'clash.txt', onDisk: 'clash.txt' },
      { name: 'notes/new.txt', onDisk: 'notes/new.txt' },
      {
        name: '"notes/\\327\\251\\327\\234\\327\\225\\327\\235.txt"',
        onDisk: 'notes/\u05e9\u05dc\u05d5\u05dd.txt',
      },
      { name: '"a \\"b\\".txt"', onDisk: 'a "b".txt' },
      { name: '"cut short', onDisk: null },
    ])
  })

  test('a call refused, or held read-only by its tool, wrote nothing', () => {
    expect(wroteNothing({ deny: 'not allowed' })).toBe(true)
    expect(wroteNothing({ result: 'listing', isReadOnly: true } as never)).toBe(true)
    expect(wroteNothing({ result: 'done' } as never)).toBe(false)
    expect(wroteNothing({ result: 'failed', isError: true } as never)).toBe(false)
  })
})

describe('the reply time under the message box', () => {
  test('seconds under a minute, minutes and seconds from there', async ($, on) => {
    const kit = install(on)

    await start($, kit)

    for (const durationMs of [400, 5_000, 12_300, 59_400, 60_000, 156_000, 352_000]) {
      await $.turn.complete({
        answer: 'Done.',
        durationMs,
        isAborted: false,
        turnId: 'turn-1',
        reason: 'answer',
      })
    }

    await kit.clock.settle()
    expect(kit.world.statuses).toEqual(['0s', '5s', '12s', '59s', '1:00m', '2:36m', '5:52m'])
  })

  test('a turn of the main conversation pins its time', async ($, on) => {
    const kit = install(on)

    await start($, kit)
    await $.turn.complete({
      answer: 'Done.',
      durationMs: 156_000,
      isAborted: false,
      turnId: 'turn-1',
      reason: 'answer',
    })
    await kit.clock.settle()
    expect(kit.world.statuses).toEqual(['2:36m'])
  })

  test('a subagent finishing pins nothing', async ($, on) => {
    const kit = install(on)

    await start($, kit)
    await $.turn.complete({
      answer: 'Done.',
      durationMs: 5_000,
      isAborted: false,
      turnId: 'turn-2',
      reason: 'answer',
      agentId: 'agent-7',
    })
    await kit.clock.settle()
    expect(kit.world.statuses).toEqual([])
  })
})

describe('a session nobody looks at', () => {
  test('runs no git: not at the start, not after a turn, not on the timer', async ($, on) => {
    const kit = install(on, { changed: 3, ahead: 2 })

    kit.world.plugin.onlineHead = ONLINE_HEAD
    await open($, kit)
    await endTurn($, kit)
    await kit.clock.advance(5 * 60_000)
    expect(kit.world.git).toEqual([])

    // The first look is what starts it, and the row then fills in.
    const ui = await bandOn($, 'desktop')

    await kit.clock.settle()
    expect(await wordsOn(ui)).toBe('site-web')
    expect(await buttonsOn(ui)).toContain('Update plugin \u00b7 1')
    expect(gitRuns(kit.world, 'status')).toHaveLength(1)

    // From here on the timer and the turns keep it fresh.
    kit.world.changed = 4
    await kit.clock.advance(60_000)
    expect(await buttonsOn(ui)).toContain('Go commit \u00b7 4')
    await ui.unmount()
  })

  test('a row that yields to a survey still counts as a look', async ($, on) => {
    const kit = install(on, { changed: 2 })

    await open($, kit)

    const ui = await bandOn($, 'terminal', 160, true)

    await kit.clock.settle()
    expect(await ui.drawn()).toEqual({ type: 'engine', ref: 0 })
    expect(gitRuns(kit.world, 'status')).toHaveLength(1)
    await ui.unmount()
  })
})

describe('each part as soon as it is known', () => {
  onEachSurface('nothing is drawn until git has named the project, then the name before the counts', async ($, on, surface) => {
    const kit = install(on, {
      changed: 3,
      ahead: 2,
      slow: { 'rev-parse': 5_000, status: 4_000 },
    })

    await open($, kit)

    const ui = await bandOn($, surface)

    await kit.clock.settle()
    // Nothing to say yet: the engine's own drawing stands, not an empty row.
    expect(await ui.drawn()).toEqual({ type: 'engine', ref: 0 })

    // Git answers where the project is, and the name is there at once. The
    // count of files is still under way and holds nothing back.
    await kit.clock.advance(5_000)
    expect(await wordsOn(ui)).toBe('site-web')
    expect(await buttonsOn(ui)).toEqual([])

    await kit.clock.advance(1_500)
    expect(await wordsOn(ui)).toBe('site-web')

    await kit.clock.advance(2_500)
    expect(await wordsOn(ui)).toBe('site-web')
    await ui.unmount()
  })

  onEachSurface('a hanging online check of the plugin copy holds nothing else back', async ($, on, surface) => {
    // The check runs to its whole time limit before it answers.
    const kit = install(on, { changed: 3, ahead: 2, slow: { 'ls-remote': 15_000 } })

    kit.world.plugin.onlineHead = ONLINE_HEAD
    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site-web')
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 3', 'Push \u00b7 2', '\u22ee'])

    // A turn ends while the check still hangs: the new counts are not kept
    // waiting behind it, and no second check is sent after the first.
    kit.world.changed = 5
    await endTurn($, kit)
    expect(await wordsOn(ui)).toBe('site-web')
    expect(gitRuns(kit.world, 'ls-remote')).toHaveLength(1)

    await kit.clock.advance(15_000)
    expect(await buttonsOn(ui)).toContain('Update plugin \u00b7 1')
    await ui.unmount()
  })

  onEachSurface('a slow count of files holds the branch and the buttons back for a moment only', async ($, on, surface) => {
    const kit = install(on, { changed: 3, ahead: 2, slow: { status: 4_000 } })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site-web')

    await kit.clock.advance(1_500)
    expect(await wordsOn(ui)).toBe('site-web')
    expect(await buttonsOn(ui)).toEqual(['Push \u00b7 2', '\u22ee'])

    await kit.clock.advance(2_500)
    expect(await wordsOn(ui)).toBe('site-web')
    await ui.unmount()
  })

  onEachSurface('while a new count is under way the row keeps the number it shows', async ($, on, surface) => {
    const kit = install(on, { changed: 3, ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    kit.world.slow = { status: 4_000 }
    kit.world.changed = 9
    kit.world.ahead = 3
    await endTurn($, kit)
    await kit.clock.advance(1_500)
    expect(await wordsOn(ui)).toBe('site-web')

    await kit.clock.advance(2_500)
    expect(await wordsOn(ui)).toBe('site-web')
    await ui.unmount()
  })
})

describe('a count of files that runs out of time', () => {
  test('is not started again every minute', async ($, on) => {
    const kit = install(on, { changed: 3, ahead: 2, silent: ['status'] })

    await start($, kit)

    const ui = await bandOn($, 'terminal')

    // The first count ran out of time: no number, and the rest is there.
    expect(await wordsOn(ui)).toBe('site-web')
    expect(gitRuns(kit.world, 'status')).toHaveLength(1)

    // Ten minutes on. The next count waited two minutes, the one after it
    // four: two more, where every minute used to start one.
    await kit.clock.advance(10 * 60_000)
    expect(gitRuns(kit.world, 'status')).toHaveLength(3)
    expect(await wordsOn(ui)).toBe('site-web')

    // An hour more. The wait doubles up to a quarter of an hour and stays.
    await kit.clock.advance(60 * 60_000)
    expect(gitRuns(kit.world, 'status')).toHaveLength(7)

    // The branch was read on every pass all the while.
    expect(gitRuns(kit.world, 'symbolic-ref').length).toBeGreaterThan(60)
    await ui.unmount()
  })

  test('a finished turn does not start one either while the wait runs', async ($, on) => {
    const kit = install(on, { changed: 3, ahead: 2, silent: ['status'] })

    await start($, kit)
    await endTurn($, kit)
    await endTurn($, kit)
    await kit.clock.advance(60_000)
    expect(gitRuns(kit.world, 'status')).toHaveLength(1)
  })

  test('once a count answers in time the number is back and the waits are over', async ($, on) => {
    const kit = install(on, { changed: 3, ahead: 2, silent: ['status'] })

    await start($, kit)

    const ui = await bandOn($, 'desktop')

    kit.world.silent = []
    await kit.clock.advance(60_000)
    expect(await wordsOn(ui)).toBe('site-web')

    await kit.clock.advance(60_000)
    expect(await wordsOn(ui)).toBe('site-web')
    expect(gitRuns(kit.world, 'status')).toHaveLength(2)

    // Back to a count on every pass.
    await kit.clock.advance(3 * 60_000)
    expect(gitRuns(kit.world, 'status')).toHaveLength(5)
    await ui.unmount()
  })

  onEachSurface('Push does not wait for the count: the press asks at once', async ($, on, surface) => {
    const kit = install(on, { changed: 3, ahead: 2, silent: ['status'] })

    await start($, kit)

    const ui = await bandOn($, surface)
    const counts = gitRuns(kit.world, 'status').length

    await ui.press({ key: 'push' })
    expect(await buttonsOn(ui)).toContain('Approve')
    await answerYes(kit, ui, 'confirm-push')
    expect(kit.world.toasts).toEqual(['Pushed 2 commits'])

    // Neither the press nor the yes started a count of its own.
    expect(gitRuns(kit.world, 'status')).toHaveLength(counts)
    await ui.unmount()
  })
})

describe('the shortcut buttons', () => {
  onEachSurface('follow the headings in CLAUDE.md', async ($, on, surface) => {
    const kit = install(on, {
      changed: 1,
      files: {
        'D:/Work/Site/CLAUDE.md': [
          '### `Go commit`',
          '### `Go audit` runs the checks',
          // None of these is the kit's heading for a shortcut.
          '### `Go commit and backup now`',
          '#### `Go backup`',
          '### Go update kit',
          'Type `Go code review` to start a review.',
          '```',
          '### `Go code review`',
          '```',
        ].join('\n'),
      },
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 1', '\u22ee'])
    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).toEqual(['Go audit', 'X'])
    await ui.unmount()
  })

  // A fence closes only on its own mark, at least as long as the one that
  // opened it. One left open hides everything below it.
  const FENCES: [string, string, string[]][] = [
    ['a four tick fence that quotes a three tick one', '````\n```\n### `Go backup`\n```\n````\n### `Go commit`', []],
    ['a four tick fence holding one three tick line', '````\n```\n````\n### `Go commit`', []],
    ['a tilde fence holding backticks', '~~~\n```\n### `Go backup`\n~~~\n### `Go commit`', []],
    ['a backtick fence holding tildes', '```\n~~~\n```\n### `Go commit`', []],
    ['a fence with a language on it', '```md\n### `Go backup`\n```\n### `Go commit`', []],
    ['a closing fence with a word after it is no closing fence', '```\n``` not the end\n### `Go commit`\n```', []],
    ['a fence left open', '```\nsome code\n\n### `Go commit`', []],
    ['a tilde fence around the heading', '~~~\n### `Go commit`\n~~~', []],
    ['an indented fence', '  ```\n  ### `Go backup`\n  ```\n### `Go commit`', []],
  ]

  for (const [name, text, expected] of FENCES) {
    test(`a heading in a code fence is an example: ${name}`, async ($, on) => {
      const kit = install(on, { files: { 'D:/Work/Site/CLAUDE.md': text } })

      await start($, kit)

      const ui = await bandOn($, 'terminal')

      expect(await buttonsOn(ui)).toEqual(expected)
      await ui.unmount()
    })
  }

  onEachSurface('take the whole phrase: Go commit and backup is not Go commit', async ($, on, surface) => {
    const kit = install(on, {
      changed: 1,
      files: {
        'D:/Work/Site/CLAUDE.md': ['### `Go commit and backup`', '### `go BACKUP` (every Friday)'].join('\n'),
      },
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    // The heading may be written in any letter case; the button and the
    // prompt always carry the phrase the kit's way.
    expect(await buttonsOn(ui)).toEqual(['\u22ee'])
    await ui.press({ key: 'more' })
    // Go commit and backup has no button (owner, 2026-11-04), and its heading
    // is still not taken for Go commit.
    expect(await buttonsOn(ui)).toEqual(['Go backup', 'X'])
    await ui.press({ key: 'go-backup' })
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['Go backup'])
    await ui.unmount()
  })

  onEachSurface('are found in a CLAUDE.md saved with Windows line endings', async ($, on, surface) => {
    const kit = install(on, {
      files: { 'D:/Work/Site/CLAUDE.md': '# Rules\r\n\r\n### `Go commit`\r\nCommit.\r\n### `Go audit`\r\n' },
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toEqual(['\u22ee'])
    await ui.unmount()
  })

  onEachSurface('are absent in a project without the kit', async ($, on, surface) => {
    const kit = install(on, { changed: 2, files: {} })

    await start($, kit)

    const ui = await bandOn($, surface)

    // With no Go commit in the row, the count stays in the words.
    expect(await wordsOn(ui)).toContain('2 to commit')
    expect(await buttonsOn(ui)).toEqual([])
    await ui.unmount()
  })

  onEachSurface('read the session folder too when the project sits inside a larger repository', async ($, on, surface) => {
    const kit = install(on, {
      folder: 'D:\\Work\\Site\\Product',
      files: { 'D:/Work/Site/Product/CLAUDE.md': '### `Go backup`\n' },
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toEqual(['\u22ee'])
    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).toEqual(['Go backup', 'X'])
    await ui.unmount()
  })

  // Update rule, the owner's word for a change to a rule file (2026-10-15,
  // named Go rule until 2026-10-20), has no button of its own (owner,
  // 2026-11-05): it means something only right after a change is proposed,
  // and that reply asks for it, which the asked-word tests below cover.
  onEachSurface('Update rule stays out of More though the project carries it', async ($, on, surface) => {
    const kit = install(on, {
      folder: 'D:\\Work\\Site',
      files: { 'D:/Work/Site/CLAUDE.md': '### `Go commit`\n### `Go audit`\n### `Update rule`\n' },
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).toEqual(['Go audit', 'X'])
    await ui.unmount()
  })

  // A project whose CLAUDE.md still names the old word keeps its button until
  // its kit update brings the new name.
  onEachSurface('a project that still carries Go rule keeps that button', async ($, on, surface) => {
    const kit = install(on, {
      folder: 'D:\\Work\\Site',
      files: { 'D:/Work/Site/CLAUDE.md': '### `Go commit`\n### `Go rule`\n' },
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).toEqual(['Go rule', 'X'])
    await ui.unmount()
  })

  onEachSurface('Go commit submits exactly Go commit, as the owner', async ($, on, surface) => {
    const kit = install(on, { changed: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'go-commit' })
    expect(kit.world.prompts).toEqual([
      { text: 'Go commit', origin: { kind: 'plugin', name: PLUGIN, asUser: true } },
    ])

    // A double click is one press.
    await ui.press({ key: 'go-commit' })
    expect(kit.world.prompts).toHaveLength(1)

    // A later press is a new one.
    await kit.clock.advance(5_000)
    await ui.press({ key: 'go-commit' })
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['Go commit', 'Go commit'])
    await ui.unmount()
  })

  onEachSurface('a press the session cannot take says so instead of doing nothing', async ($, on, surface) => {
    const kit = install(on, { changed: 2, isPromptRefused: true })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'go-commit' })
    expect(kit.world.prompts).toEqual([])
    expect(kit.world.toasts).toEqual([
      'Could not send "Go commit". Type it in the message box instead.',
    ])
    await ui.unmount()
  })

  onEachSurface('Go commit is drawn as the other buttons, files waiting or not', async ($, on, surface) => {
    const kit = install(on, { changed: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect((await ui.find({ key: 'go-commit' }))?.props.variant).toBeUndefined()

    kit.world.changed = 0
    await endTurn($, kit)
    expect((await ui.find({ key: 'go-commit' }))?.props.variant).toBeUndefined()
    await ui.unmount()
  })

  onEachSurface('Fast sits right after Go commit and submits FAST ON', async ($, on, surface) => {
    const kit = install(on, {
      files: {
        'D:/Work/Site/CLAUDE.md': [
          '### `Go commit`',
          '### `FAST MODE` (also `FAST ON`)',
          '### `Go backup`',
        ].join('\n'),
      },
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toEqual(['Fast mode', '\u22ee'])
    await ui.press({ key: 'fast-mode' })
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['FAST ON'])

    // Fast is in the row, so More does not list it again.
    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).toEqual(['Go backup', 'X'])
    await ui.unmount()
  })

  const FAST_HEADINGS = [
    '### `Go commit`',
    '### `FAST MODE` (also `FAST ON`)',
    '### `Go backup`',
  ].join('\n')

  // What the owner types, as the engine hands it to the mods.
  const typed = (text: string) => ({ text, wait: false, origin: { kind: 'composer' as const } })

  onEachSurface('Fast reads Fast on while the mode is on, and a press switches it off', async ($, on, surface) => {
    const kit = install(on, { files: { 'D:/Work/Site/CLAUDE.md': FAST_HEADINGS } })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'fast-mode' })
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Fast Off', '\u22ee'])

    // A later press is a new one, and sends the words that end the mode.
    await kit.clock.advance(5_000)
    await ui.press({ key: 'fast-mode' })
    await kit.clock.settle()
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['FAST ON', 'FAST OFF'])
    expect(await buttonsOn(ui)).toEqual(['Fast mode', '\u22ee'])
    await ui.unmount()
  })

  onEachSurface('Fast follows the words the owner types', async ($, on, surface) => {
    const kit = install(on, { files: { 'D:/Work/Site/CLAUDE.md': FAST_HEADINGS } })

    await start($, kit)

    const ui = await bandOn($, surface)
    const after = async (text: string): Promise<string | undefined> => {
      await $.prompt.submit(typed(text))
      await kit.clock.settle()

      return (await buttonsOn(ui))[0]
    }

    // The mode's name in a sentence is talk about it, and switches nothing.
    expect(await after('is fast mode worth it here?')).toBe('Fast mode')
    expect(await after('fast on')).toBe('Fast Off')
    expect(await after('make the title bigger')).toBe('Fast Off')
    expect(await after('FAST OFF')).toBe('Fast mode')
    expect(await after('Fast mode')).toBe('Fast Off')
    expect(await after('ok, exit fast mode please')).toBe('Fast mode')
    expect(await after('FAST ON')).toBe('Fast Off')

    // Go commit ends the mode by itself.
    expect(await after('Go commit')).toBe('Fast mode')
    await ui.unmount()
  })

  test('a prompt the session refuses switches nothing', async ($, on) => {
    const kit = install(on, { files: { 'D:/Work/Site/CLAUDE.md': FAST_HEADINGS } })

    await start($, kit)

    const ui = await bandOn($, 'desktop')

    kit.world.isPromptRefused = true
    await ui.press({ key: 'fast-mode' })
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Fast mode', '\u22ee'])
    await ui.unmount()
  })

  test('a reply that ends on "Fast mode on" puts the button on the mode', async ($, on) => {
    const kit = install(on, { files: { 'D:/Work/Site/CLAUDE.md': FAST_HEADINGS } })

    await start($, kit)

    const ui = await bandOn($, 'desktop')
    const reply = (answer: string, extra: Partial<{ isAborted: boolean; agentId: string }> = {}) =>
      $.turn.complete({
        answer,
        durationMs: 1200,
        isAborted: false,
        turnId: 'turn-1',
        reason: 'answer',
        ...extra,
      })

    // A resume left the button at off while the conversation stayed in the mode.
    await $.classic.SessionStart({ source: 'resume', cwd: kit.world.folder })
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Fast mode', '\u22ee'])

    // The line inside a reply, a subagent's answer, or an interrupted turn: no change.
    await reply('I would say Fast mode on later.\n\nDone.')
    await reply('Done.\n\n----\n\nFast mode on', { agentId: 'helper-1' })
    await reply('Done.\n\n----\n\nFast mode on', { isAborted: true })
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Fast mode', '\u22ee'])

    // A reply that ends on it: the button follows, and Fast Off then switches it off.
    await reply('The title is bigger.\n\n----\n\nFast mode on\n')
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Fast Off', '\u22ee'])

    // A later reply without the line does not turn it off.
    await reply('One more is done.')
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Fast Off', '\u22ee'])
    await ui.press({ key: 'fast-mode' })
    await kit.clock.settle()
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['FAST OFF'])
    expect(await buttonsOn(ui)).toEqual(['Fast mode', '\u22ee'])
    await ui.unmount()
  })

  // A turn that ended before its reply did offers Continue first in the
  // row: the owner typed "continue" by hand after every Stop, every limit
  // and every reply cut off (owner, 2026-10-22). A press sends the word, and
  // any prompt takes it away.
  // When the words a reply asks for crowd the row, Fast mode is the first
  // button behind More and Go commit stays (owner, 2026-11-04, on a row with
  // three asked words at the left).
  onEachSurface('a crowded row folds Fast mode behind More before Go commit', async ($, on, surface) => {
    const kit = install(on, {
      changed: 3,
      files: { 'D:/Work/Site/CLAUDE.md': '### `Go commit`\n### `FAST MODE`\n' },
    })

    await start($, kit)

    const ui = await bandOn($, surface, width(surface, 70))

    // With room, both stay, and nothing waits behind More.
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 3', 'Fast mode'])
    await $.turn.complete({
      answer: 'Say `Alpha`, say `Beta` or say `Gamma`.',
      durationMs: 1200,
      isAborted: false,
      turnId: 'turn-1',
      reason: 'answer',
    })
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Alpha', 'Beta', 'Gamma', 'Go commit \u00b7 3', '\u22ee'])
    await ui.press({ key: 'more' })
    expect((await buttonsOn(ui))[0]).toBe('Fast mode')
    await ui.unmount()
  })

  // A reply in Hebrew asks the same way, with what each word does written
  // between the words (owner, 2026-12-13).
  onEachSurface('a Hebrew reply that asks for words offers them too', async ($, on, surface) => {
    const kit = install(on, {
      changed: 3,
      files: { 'D:/Work/Site/CLAUDE.md': '### `Go commit`\n### `FAST MODE`\n' },
    })

    await start($, kit)

    const ui = await bandOn($, surface, width(surface, 70))
    const asks = async (answer: string, turnId: string) => {
      await $.turn.complete({ answer, durationMs: 1200, isAborted: false, turnId, reason: 'answer' })
      await kit.clock.settle()
      return (await buttonsOn(ui)).slice(0, 3)
    }

    expect(await asks('תגיד `fix` ואתקן, `backlog` ואוסיף לרשימה, או `drop`.', 'turn-1')).toEqual([
      'fix',
      'backlog',
      'drop',
    ])
    expect((await asks('1) כתוב `Update rule` ואכתוב.\n\n2) תגיד GO ואתחיל.', 'turn-2')).slice(0, 2)).toEqual([
      'Update rule',
      'GO',
    ])
    // A word in the next sentence, or one no verb asks for, is no button.
    expect((await asks('תגיד `Alpha` ואתחיל. הקובץ `Beta` נשאר.', 'turn-3'))[0]).toBe('Alpha')
    expect(await asks('תגיד `Alpha` ואתחיל. הקובץ `Beta` נשאר.', 'turn-4')).not.toContain('Beta')
    expect(await asks('הקובץ `Beta` נשאר כמו שהוא.', 'turn-5')).not.toContain('Beta')
    await ui.unmount()
  })

  // A reply that asks for Go commit puts the word at the left, so the row's
  // own Go commit at the far end steps aside until the next message (owner,
  // 2026-11-06). It does not move behind More, and the asked button carries
  // its count, so the row reads the same with the button at the other end.
  onEachSurface('Go commit asked by name takes the place of its own button', async ($, on, surface) => {
    const kit = install(on, {
      changed: 3,
      files: { 'D:/Work/Site/CLAUDE.md': '### `Go commit`\n### `FAST MODE`\n### `Go audit`\n' },
    })

    await start($, kit)

    const ui = await bandOn($, surface, width(surface, 120))
    const reply = async (answer: string) => {
      await $.turn.complete({ answer, durationMs: 1200, isAborted: false, turnId: 'turn-1', reason: 'answer' })
      await kit.clock.settle()
    }
    const own = ['Go commit \u00b7 3', 'Fast mode', '\u22ee']

    expect(await buttonsOn(ui)).toEqual(own)
    await reply('It is done.\n\nSay `Go commit` and I commit it.')
    expect(await buttonsOn(ui)).toEqual(own)
    expect((await ui.find({ key: 'asked-0' }))?.props.label).toBe('Go commit \u00b7 3')
    expect(await ui.find({ key: 'go-commit' })).toBeFalsy()
    expect(await wordsOn(ui)).not.toContain('to commit')

    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).not.toContain('Go commit')
    await ui.press({ key: 'cancel' })

    // The next message takes the asked word away, and the button is back.
    await $.prompt.submit(typed('not yet'))
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(own)
    expect(await ui.find({ key: 'go-commit' })).toBeTruthy()

    // In capitals it is the same word.
    await reply('Say GO COMMIT and I commit it.')
    expect(await buttonsOn(ui)).toEqual(own)
    expect(await ui.find({ key: 'go-commit' })).toBeFalsy()
    await $.prompt.submit(typed('later'))
    await kit.clock.settle()

    // Any other asked word leaves the button where it is.
    await reply('Say `Approve` and I write it.')
    expect(await buttonsOn(ui)).toEqual(['Approve', ...own])
    await ui.unmount()
  })

  // Where the project has no Go commit of its own there is no button to step
  // aside, so the count stays in the words.
  onEachSurface('Go commit asked where the project has none keeps the count', async ($, on, surface) => {
    const kit = install(on, {
      changed: 3,
      files: { 'D:/Work/Site/CLAUDE.md': '### `FAST MODE`\n' },
    })

    await start($, kit)

    const ui = await bandOn($, surface, width(surface, 120))

    await $.turn.complete({
      answer: 'Say `Go commit` and I commit it.',
      durationMs: 1200,
      isAborted: false,
      turnId: 'turn-1',
      reason: 'answer',
    })
    await kit.clock.settle()
    expect((await buttonsOn(ui))[0]).toBe('Go commit')
    expect(await wordsOn(ui)).toContain('3 to commit')
    await ui.unmount()
  })

  // Each figure carries its name as a card, hidden until the pointer rests on
  // the figure (owner, 2026-11-04, through a side chat): the name and nothing
  // more. The desktop app floats it above the bar. The terminal has no pointer
  // and draws none.
  test('each figure carries its name as a card shown while the pointer rests on it', async ($, on) => {
    const kit = install(on, {
      files: { 'D:/Work/Site/CLAUDE.md': '### `Go commit`\nLocal app URL: `http://localhost:4321`\n' },
      fill: 23,
      session: 73.4,
    })

    await start($, kit)
    await kit.clock.settle()

    const ui = await bandOn($, 'desktop')
    // A hidden card is no element of its own in the drawing: it sits among
    // its group's children, its hover recorded beside its props.
    type Drawn = { props: Record<string, unknown>; hover?: { display?: string }; children?: Drawn[] }
    const groups = (await ui.findAll({ type: 'Box' })) as unknown as Drawn[]
    const cardOf = (key: string) =>
      groups.find(one => one.props.key === key)?.children?.find(child => child.hover?.display === 'flex')

    for (const [key, words] of [
      ['server-dot', 'Local server'],
      ['usage-limit', 'Usage limit'],
    ]) {
      const card = cardOf(String(key))

      expect(JSON.stringify(card)).toContain(words)
      expect(card?.props).toMatchObject({ display: 'none', position: 'absolute', top: 0 })
      expect(Number(card?.props.right)).toBeLessThan(0)
    }

    // These two and nothing else: no button carries a card (owner, 2026-11-05).
    expect(
      groups
        .filter(one => one.children?.some(child => child.hover?.display === 'flex'))
        .map(one => one.props.key),
    ).toEqual(['server-dot', 'usage-limit'])
    await ui.unmount()

    const terminal = await bandOn($, 'terminal')

    expect(JSON.stringify(await terminal.findAll({ type: 'Box' }))).not.toContain('"hover"')
    await terminal.unmount()
  })

  onEachSurface('Continue is offered after a turn that ended before its reply did', async ($, on, surface) => {
    const kit = install(on, { changed: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)
    const ended = (reason: 'answer' | 'aborted' | 'error', answer = 'Done.') =>
      $.turn.complete({ answer, durationMs: 1200, isAborted: reason === 'aborted', turnId: 'turn-1', reason })
    const stepped = async (stop: World['stop']) => {
      kit.world.stop = stop
      const stream = $.turn.step({ turnId: 'turn-1', index: 0, model: 'claude-test', messageCount: 1 })

      for await (const _chunk of stream) {
        // Nothing streams beneath: the step's stop is all it carries.
      }

      await stream.result
    }

    // Stopped by the owner: Continue, and a press sends it.
    await ended('aborted', '')
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Continue', 'Go commit \u00b7 2', '\u22ee'])
    await ui.press({ key: 'asked-0' })
    await kit.clock.settle()
    expect(kit.world.prompts.at(-1)?.text).toBe('Continue')
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])

    // Ended by an error (a usage limit, an overload): Continue, until a prompt.
    await ended('error', '')
    await kit.clock.settle()
    expect((await buttonsOn(ui))[0]).toBe('Continue')
    await $.prompt.submit(typed('what happened?'))
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])

    // A reply the model stopped at its output limit ends as an answer; the
    // step's stop tells it apart, even when the cut text asked for a word.
    await stepped('max_tokens')
    await ended('answer', 'Say `Round D` and I sta')
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Continue', 'Go commit \u00b7 2', '\u22ee'])
    await $.prompt.submit(typed('go on'))
    await kit.clock.settle()

    // A reply that ended whole offers no Continue, and a cut step of an
    // earlier turn does not carry over to it.
    await stepped('end_turn')
    await ended('answer', 'All done.')
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])
    await stepped('model_context_window_exceeded')
    await $.prompt.submit(typed('next'))
    await kit.clock.settle()
    await ended('answer', 'All done.')
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])
    await ui.unmount()
  })

  onEachSurface('the words a reply asks for are buttons until the next prompt', async ($, on, surface) => {
    const kit = install(on, { changed: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)
    const reply = (answer: string) =>
      $.turn.complete({ answer, durationMs: 1200, isAborted: false, turnId: 'turn-1', reason: 'answer' })

    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])

    // A reply that asks for Go kit: the button comes first in the row, right
    // after the name, with its own gap on the desktop (owner, 2026-10-11).
    await reply('This is kit work.\n\nSay `Go kit` and I change it.')
    await kit.clock.settle()
    expect((await buttonsOn(ui))[0]).toBe('Go kit')
    expect((await ui.findAll({ type: 'Svg' })).some(svg => svg.props.width === 32)).toBe(
      surface === 'desktop',
    )

    // A press sends the word, and the button goes with the prompt.
    await ui.press({ key: 'asked-0' })
    await kit.clock.settle()
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['Go kit'])
    expect(await buttonsOn(ui)).not.toContain('Go kit')

    // Any word, bare in capitals or in backticks, in the reply's order, three
    // at most; typing something else takes them away.
    await reply('Say GO and I start, or say `Approve all`, or say `Later`, or say `Never`, or say Go kit.')
    await kit.clock.settle()
    expect((await buttonsOn(ui)).slice(0, 4)).toEqual(['GO', 'Approve all', 'Later', 'Go commit \u00b7 2'])
    await $.prompt.submit(typed('not now'))
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])

    // Two or more fixes asked by name get Fix all first, and the row holds
    // one more than usual so no fix is lost (owner, 2026-10-16); one fix
    // alone gets no Fix all.
    await reply('1) Say `fix map` and I correct the names.\n2) Say `fix rows` and I write the rows.\n3) Say `fix dashes` and I sweep.')
    await kit.clock.settle()
    expect((await buttonsOn(ui)).slice(0, 4)).toEqual(['Fix all', 'fix map', 'fix rows', 'fix dashes'])
    await ui.press({ key: 'asked-0' })
    await kit.clock.settle()
    expect(kit.world.prompts.at(-1)?.text).toBe('Fix all')
    await reply('Say `fix map` and I correct the names.')
    await kit.clock.settle()
    expect((await buttonsOn(ui)).slice(0, 2)).toEqual(['fix map', 'Go commit \u00b7 2'])

    // A word chained to an asked one with "or" or a comma is asked too
    // (owner, 2026-10-17, after "Say `Only 1` or `Only 2`" gave one button).
    await reply('Say `Update rule` to write both.\nSay `Only 1` or `Only 2` for one of them.')
    await kit.clock.settle()
    expect((await buttonsOn(ui)).slice(0, 3)).toEqual(['Update rule', 'Only 1', 'Only 2'])
    await reply('Say `Fix`, `Drop` or `Backlog` on it.')
    await kit.clock.settle()
    expect((await buttonsOn(ui)).slice(0, 3)).toEqual(['Fix', 'Drop', 'Backlog'])
    await $.prompt.submit(typed('later'))
    await kit.clock.settle()

    // A list of verdicts offers each verdict for every item.
    await reply('Two findings wait for your verdict, fix / drop / backlog each.')
    await kit.clock.settle()
    expect((await buttonsOn(ui)).slice(0, 3)).toEqual(['Fix all', 'Drop all', 'Backlog all'])
    await $.prompt.submit(typed('1 fix, 2 drop'))
    await kit.clock.settle()

    // A question that names no word offers Approve and Approve all, the fast
    // mode footer set aside.
    // An open question offers nothing: Approve cannot answer it (owner,
    // 2026-10-14).
    await reply('Fast mode is on.\nWhat should I change first?\n\n----\n\nFast mode on')
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])
    await reply('Which of the two do you want, the left or the right one?')
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])

    await reply('The title is bigger.\n\nShall I do the same on the phone?\n\n----\n\nFast mode on')
    await kit.clock.settle()
    expect((await buttonsOn(ui)).slice(0, 2)).toEqual(['Approve', 'Approve all'])
    await ui.press({ key: 'asked-1' })
    await kit.clock.settle()
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual([
      'Go kit',
      'not now',
      'Fix all',
      'later',
      '1 fix, 2 drop',
      'Approve all',
    ])

    // A reply that asks nothing offers nothing, and a word with a button of
    // its own in the row is not offered twice.
    await reply('The kit commit is in. Say Go commit when you want it.')
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])
    await reply('Say `Fast mode` and I switch.')
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])

    // Go commit asked by name is offered beside the other asked words, its
    // own button at the far end having been missed (owner, 2026-10-20), and
    // that button steps aside (owner, 2026-11-06); the press sends the word
    // as the row's own button does.
    await reply('1) Say `Type tokens` to wire them.\n2) Say `Go commit` to commit everything.')
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Type tokens', 'Go commit \u00b7 2', '\u22ee'])
    await ui.press({ key: 'asked-1' })
    await kit.clock.settle()
    expect(kit.world.prompts.at(-1)?.text).toBe('Go commit')

    // A shortcut behind the three dots is still offered when asked for: the
    // owner cannot see it there (seen 2026-10-16 with Go rule).
    await reply('Say `Update rule` and I write the nine blocks.')
    await kit.clock.settle()
    expect((await buttonsOn(ui))[0]).toBe('Update rule')
    await ui.press({ key: 'asked-0' })
    await kit.clock.settle()
    expect(kit.world.prompts.at(-1)?.text).toBe('Update rule')

    // The words are read from the last block of the turn that asks, so a
    // note after the report keeps the buttons (owner, 2026-10-16); the next
    // prompt starts a new turn.
    const kept = (text: string) =>
      $.session
        .append({
          message: { type: 'assistant', role: 'assistant', content: [{ type: 'text', text }] },
          door: 'response',
          origin: { kind: 'model', model: 'claude-test' },
          uuid: `row-${text.length}`,
        })
        .catch(() => undefined)
    await kept('Say `Round C` and I start it.')
    await reply('Draft done, nothing more to say.')
    await kit.clock.settle()
    expect((await buttonsOn(ui))[0]).toBe('Round C')
    await $.prompt.submit(typed('later'))
    await kit.clock.settle()
    await reply('Draft done, nothing more to say.')
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])

    // The buttons come from the last reply alone, whatever sent the prompt:
    // a press on a row button skips the hook on prompts, and the reply
    // before must not leak its words into the next (owner, 2026-10-18, after
    // a Go commit press showed a word from the reply before).
    await kept('Say `Round D` and I start it.')
    await reply('Draft done, nothing more to say.')
    await kit.clock.settle()
    expect((await buttonsOn(ui))[0]).toBe('Round D')
    await ui.press({ key: 'asked-0' })
    await kit.clock.settle()
    expect(kit.world.prompts.at(-1)?.text).toBe('Round D')
    await reply('The commit is in.')
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])
    await ui.unmount()
  })

  onEachSurface('words that wait for the reply to end hold their button and say so', async ($, on, surface) => {
    const kit = install(on, {
      files: { 'D:/Work/Site/CLAUDE.md': FAST_HEADINGS },
      promptHoldMs: 20_000,
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    // A reply is running: the words are held, and the button shows it.
    await ui.press({ key: 'fast-mode' })
    expect(kit.world.prompts).toEqual([])
    expect(await buttonsOn(ui)).toEqual(['Fast mode...', '\u22ee'])
    expect(kit.world.toasts).toEqual([])
    await kit.clock.advance(400)
    expect(kit.world.toasts).toEqual(['FAST ON is waiting for the current reply to end.'])

    // A second press, past the double-click guard, queues nothing more.
    await kit.clock.advance(1_600)
    await ui.press({ key: 'fast-mode' })
    expect(kit.world.prompts).toEqual([])
    expect(kit.world.toasts).toEqual([
      'FAST ON is waiting for the current reply to end.',
      'FAST ON is waiting for the current reply to end.',
    ])

    // The reply ends: the words enter once, and the button follows them.
    await kit.clock.advance(18_000)
    await kit.clock.settle()
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['FAST ON'])
    expect(await buttonsOn(ui)).toEqual(['Fast Off', '\u22ee'])
    await ui.unmount()
  })

  onEachSurface('words that enter at once say nothing, and Go commit drops its count while it waits', async ($, on, surface) => {
    const kit = install(on, { changed: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    // Idle: the words enter at once, with no toast and no dots left behind.
    await ui.press({ key: 'go-commit' })
    await kit.clock.advance(400)
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['Go commit'])
    expect(kit.world.toasts).toEqual([])
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])

    // Held: the count goes behind the dots until the words enter.
    kit.world.promptHoldMs = 20_000
    await kit.clock.advance(2_000)
    await ui.press({ key: 'go-commit' })
    expect(await buttonsOn(ui)).toEqual(['Go commit...', '\u22ee'])
    await kit.clock.advance(20_000)
    await kit.clock.settle()
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['Go commit', 'Go commit'])
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])
    await ui.unmount()
  })

  test('the mode is kept through a compaction, and a cleared conversation starts without it', async ($, on) => {
    const kit = install(on, { files: { 'D:/Work/Site/CLAUDE.md': FAST_HEADINGS } })

    await start($, kit)

    const ui = await bandOn($, 'desktop')

    await $.prompt.submit(typed('FAST ON'))
    await kit.clock.settle()
    await $.classic.SessionStart({ source: 'compact', cwd: kit.world.folder })
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Fast Off', '\u22ee'])

    await $.classic.SessionStart({ source: 'clear', cwd: kit.world.folder })
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Fast mode', '\u22ee'])
    await ui.unmount()
  })

  // Go conversation (owner, 2026-11-12): its button waits behind the three
  // dots, and while the mode is on, the button that switches it off stands
  // where Fast mode does, in ordinary letters.
  const TALK_HEADINGS = `${FAST_HEADINGS}\n### \`Go conversation\`\n`

  onEachSurface('Go conversation waits behind More, and its off button stands where Fast mode does', async ($, on, surface) => {
    const kit = install(on, { files: { 'D:/Work/Site/CLAUDE.md': TALK_HEADINGS } })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toEqual(['Fast mode', '\u22ee'])
    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).toEqual(['Go conversation', 'Go backup', 'X'])
    await ui.press({ key: 'go-conversation' })
    await kit.clock.settle()
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['Go conversation'])

    // The mode is on: its off button took Fast mode's place, and the list
    // no longer offers the mode.
    expect(await buttonsOn(ui)).toEqual(['Conversations off', '\u22ee'])
    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).toEqual(['Go backup', 'X'])
    await ui.press({ key: 'cancel' })

    // A later press is a new one, and sends the words that end the mode.
    await kit.clock.advance(5_000)
    await ui.press({ key: 'go-conversation' })
    await kit.clock.settle()
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['Go conversation', 'Conversations off'])
    expect(await buttonsOn(ui)).toEqual(['Fast mode', '\u22ee'])
    await ui.unmount()
  })

  onEachSurface('Go conversation follows the words the owner types', async ($, on, surface) => {
    const kit = install(on, { files: { 'D:/Work/Site/CLAUDE.md': TALK_HEADINGS } })

    await start($, kit)

    const ui = await bandOn($, surface)
    const after = async (text: string): Promise<string | undefined> => {
      await $.prompt.submit(typed(text))
      await kit.clock.settle()

      return (await buttonsOn(ui))[0]
    }

    // The mode's name in a sentence is talk about it, and switches nothing.
    expect(await after('what does go conversation do?')).toBe('Fast mode')
    expect(await after('Go conversation')).toBe('Conversations off')
    expect(await after('so what do you think of the hero?')).toBe('Conversations off')
    expect(await after('Conversations off')).toBe('Fast mode')
    expect(await after('go conversation')).toBe('Conversations off')
    // The off word without its s ends the mode too.
    expect(await after('conversation off')).toBe('Fast mode')

    // Fast mode keeps its own state under the mode, and shows again after it.
    expect(await after('FAST ON')).toBe('Fast Off')
    expect(await after('Go conversation')).toBe('Conversations off')
    expect(await after('Conversations off')).toBe('Fast Off')
    await ui.unmount()
  })

  onEachSurface('a project with Go conversation and no fast mode still gets the off button in the row', async ($, on, surface) => {
    const kit = install(on, { files: { 'D:/Work/Site/CLAUDE.md': '### `Go conversation`\n### `Go backup`\n' } })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toEqual(['\u22ee'])
    await $.prompt.submit(typed('Go conversation'))
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Conversations off', '\u22ee'])
    await ui.unmount()
  })

  test('the mode switches nothing in a project that does not carry Go conversation', async ($, on) => {
    const kit = install(on, { files: { 'D:/Work/Site/CLAUDE.md': FAST_HEADINGS } })

    await start($, kit)

    const ui = await bandOn($, 'desktop')

    await $.prompt.submit(typed('Go conversation'))
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Fast mode', '\u22ee'])
    await ui.unmount()
  })

  test('a reply that ends on "Conversation mode on" puts the row on the mode', async ($, on) => {
    const kit = install(on, { files: { 'D:/Work/Site/CLAUDE.md': TALK_HEADINGS } })

    await start($, kit)

    const ui = await bandOn($, 'desktop')
    const reply = (answer: string, extra: Partial<{ isAborted: boolean; agentId: string }> = {}) =>
      $.turn.complete({
        answer,
        durationMs: 1200,
        isAborted: false,
        turnId: 'turn-1',
        reason: 'answer',
        ...extra,
      })

    // The line inside a reply, a subagent's answer, or an interrupted turn: no change.
    await reply('I would say Conversation mode on later.\n\nDone.')
    await reply('I would keep it.\n\nConversation mode on', { agentId: 'helper-1' })
    await reply('I would keep it.\n\nConversation mode on', { isAborted: true })
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Fast mode', '\u22ee'])

    // A reply that ends on it: the row follows.
    await reply('I would keep the hero as it is.\n\nConversation mode on\n')
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Conversations off', '\u22ee'])

    // A later reply without the line does not turn it off, and a press does.
    await reply('One more thought.')
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Conversations off', '\u22ee'])
    await ui.press({ key: 'go-conversation' })
    await kit.clock.settle()
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['Conversations off'])
    expect(await buttonsOn(ui)).toEqual(['Fast mode', '\u22ee'])

    // With fast mode on too, its footer still follows the mode's line.
    await reply('I would keep it.\n\nConversation mode on\n\n----\n\nFast mode on')
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Conversations off', '\u22ee'])
    await ui.unmount()
  })

  // The install's closing list says what each phrase does, and quotes the
  // words that end this mode. The row offered them as an answer in a
  // conversation that never entered it (owner, 2026-12-25).
  onEachSurface('a reply that only describes the mode puts no off button in the row', async ($, on, surface) => {
    const kit = install(on, { files: { 'D:/Work/Site/CLAUDE.md': TALK_HEADINGS } })

    await start($, kit)

    const ui = await bandOn($, surface)
    const reply = async (answer: string): Promise<string[]> => {
      await $.turn.complete({ answer, durationMs: 1200, isAborted: false, turnId: 'turn-1', reason: 'answer' })
      await kit.clock.settle()

      return buttonsOn(ui)
    }
    const listed =
      '**Go conversation**\nDrop the reply format and just talk, until you say `Conversations off`.\n\n' +
      '**Full report**\nLift the length limit.\n\n----\n# Next\n\nTry a few remarks.'

    expect(await reply(listed)).toEqual(['Fast mode', '\u22ee'])
    // A word the same reply does ask for keeps its button.
    expect(await reply(`${listed}\nSay \`Start\` and I begin.`)).toEqual(['Start', 'Fast mode', '\u22ee'])

    // With the mode on its own button is there, once, whatever a reply says.
    await $.prompt.submit(typed('Go conversation'))
    await kit.clock.settle()
    expect(await reply('Say `Conversations off` when you are done.\n\nConversation mode on')).toEqual([
      'Conversations off',
      '\u22ee',
    ])
    await ui.unmount()
  })

  test('Go conversation is kept through a compaction, and a cleared conversation starts without it', async ($, on) => {
    const kit = install(on, { files: { 'D:/Work/Site/CLAUDE.md': TALK_HEADINGS } })

    await start($, kit)

    const ui = await bandOn($, 'desktop')

    await $.prompt.submit(typed('Go conversation'))
    await kit.clock.settle()
    await $.classic.SessionStart({ source: 'compact', cwd: kit.world.folder })
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Conversations off', '\u22ee'])

    await $.classic.SessionStart({ source: 'clear', cwd: kit.world.folder })
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Fast mode', '\u22ee'])
    await ui.unmount()
  })

  // The row says nothing of the backup at any age, and Go backup waits
  // behind More (owner, 2026-11-04: not in the row at all, only in the menu).
  onEachSurface('the row says nothing of a backup at any age, and Go backup waits behind More', async ($, on, surface) => {
    const kit = install(on, {
      backups: [
        { name: 'Site_2026-08-01_10-00.zip', daysOld: 60 },
        { name: 'Site_2026-09-21_10-00.zip', daysOld: 12 },
        // Not a ZIP: whatever else sits in the folder says nothing.
        { name: 'notes.txt', daysOld: 0 },
      ],
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    // Before it is due the row says nothing about the backup.
    expect(await wordsOn(ui)).toBe('site-web | All committed')
    expect(await buttonsOn(ui)).toEqual(['\u22ee'])
    expect(await ui.find({ key: 'backup-age' })).toBeUndefined()
    expect(new Set(kit.world.listed).size).toBe(1)

    // The days pass, and on the thirtieth the button appears.
    kit.world.backups = [{ name: 'Site_2026-09-04_10-00.zip', daysOld: 29 }]
    await endTurn($, kit)
    expect(await buttonsOn(ui)).toEqual(['\u22ee'])
    kit.world.backups = [{ name: 'Site_2026-09-03_10-00.zip', daysOld: 30 }]
    await endTurn($, kit)
    expect(await wordsOn(ui)).toBe('site-web | All committed')
    expect(await buttonsOn(ui)).toEqual(['\u22ee'])

    // The button is behind More, and a press there sends the phrase.
    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).toEqual([
      'Go backup',
      'Go audit',
      'Go code review',
      'X',
    ])
    await ui.press({ key: 'go-backup' })
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['Go backup'])
    await ui.unmount()
  })

  onEachSurface('a backup made today says nothing', async ($, on, surface) => {
    const kit = install(on, { backups: [{ name: 'Site_2026-10-03_08-00.zip', daysOld: 0 }] })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toEqual(['\u22ee'])
    await ui.unmount()
  })

  onEachSurface('a due backup says nothing in a narrow row either', async ($, on, surface) => {
    const kit = install(on, {
      changed: 3,
      backups: [{ name: 'Site_2026-08-01_10-00.zip', daysOld: 45 }],
    })

    await start($, kit)

    const narrow = await bandOn($, surface, width(surface, 44))

    // Without a backup in the row, the row keeps Go commit and no age.
    expect(await wordsOn(narrow)).toBe('site-web')
    expect(await buttonsOn(narrow)).toEqual(['Go commit \u00b7 3', '\u22ee'])
    await narrow.press({ key: 'more' })
    expect(await buttonsOn(narrow)).toContain('Go backup')
    await narrow.unmount()
  })

  onEachSurface('no backup age without a ZIP, and none without the backup shortcut', async ($, on, surface) => {
    const empty = install(on, { backups: [{ name: 'readme.txt', daysOld: 3 }] })

    await start($, empty)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site-web | All committed')
    await ui.unmount()
  })

  onEachSurface('a project without the backup shortcut never has its backups folder read', async ($, on, surface) => {
    const kit = install(on, {
      files: { 'D:/Work/Site/CLAUDE.md': '### `Go commit`\n' },
      backups: [{ name: 'Site_2026-08-01_10-00.zip', daysOld: 45 }],
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site-web | All committed')
    expect(await buttonsOn(ui)).toEqual([])
    expect(kit.world.listed).toEqual([])
    await ui.unmount()
  })

  onEachSurface('GO visual qa is listed behind More and sent the kit\'s way', async ($, on, surface) => {
    const kit = install(on, {
      files: { 'D:/Work/Site/CLAUDE.md': '### `Go commit`\n### `GO visual qa`\n' },
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).toEqual(['Go visual QA', 'X'])
    await ui.press({ key: 'go-visual-qa' })
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['GO visual qa'])
    await ui.unmount()
  })

  // The number is words, never a button (owner, 2026-11-04): a button's own
  // padding pushed the picture away from it, and /compact is typed.
  // The desktop app draws its own meter beside the model's name, so the row
  // shows the figure in the terminal alone (owner, 2026-12-26).
  test('the desktop row shows no figure for the conversation, low or high', async ($, on) => {
    const kit = install(on, { changed: 2, fill: 42, session: 73.4 })

    await start($, kit)

    const ui = await bandOn($, 'desktop')

    for (const [fill, words] of [[42, '42%'], [92, '92%']] as const) {
      kit.world.fill = fill
      await endTurn($, kit)
      expect(await ui.find({ type: 'Text', text: words })).toBeFalsy()
      expect(await ui.find({ key: 'context-window' })).toBeFalsy()
      expect(await ui.find({ type: 'Text', text: '73%' })).toBeTruthy()
      expect((await ui.findAll({ type: 'Svg' })).map(one => one.props.alt)).not.toContain('Conversation')
    }
    await ui.unmount()
  })

  test('the fill is a percentage in words before the row\'s words, in the terminal', async ($, on) => {
    const surface = 'terminal'
    const kit = install(on, { changed: 2, fill: 42 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])
    expect(await ui.find({ key: 'fill' })).toBeFalsy()
    expect(await ui.find({ type: 'Text', text: '42%' })).toBeTruthy()
    expect(kit.world.commands).toEqual([])

    // After a compaction the session has no figure, and the row shows none.
    kit.world.fill = null
    await endTurn($, kit)
    expect(await ui.find({ type: 'Text', text: '42%' })).toBeFalsy()
    await ui.unmount()
  })

  // The app measures the conversation against the point where it is
  // compacted, which can be far below the model's whole window. The figures
  // are the owner's own (2026-12-25): the app said 81%, the row 32%.
  test('the fill is measured against where the conversation is compacted, in the terminal', async ($, on) => {
    const surface = 'terminal'
    const kit = install(on, { changed: 2, fill: 32, tokens: 323_300, compactsAt: 400_000 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await ui.find({ type: 'Text', text: '81%' })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: '32%' })).toBeFalsy()

    // A measurement the engine pushes between turns is read the same way.
    await $.session
      .measure({
        startedAt: 0,
        context: { window: 1_000_000, percent: 36, tokens: 360_000 },
        rateLimits: [],
        changed: ['context'],
      } as never)
      .catch((error: unknown) => {
        if (!String(error).includes('no implementation for session.measure')) throw error
      })
    await kit.clock.settle()
    expect(await ui.find({ type: 'Text', text: '90%' })).toBeTruthy()

    // Past that point it reads full, never over.
    kit.world.tokens = 430_000
    await endTurn($, kit)
    expect(await ui.find({ type: 'Text', text: '100%' })).toBeTruthy()
    await ui.unmount()
  })

  test('where that point cannot be read, the fill is the engine\'s own percentage, in the terminal', async ($, on) => {
    const surface = 'terminal'
    const kit = install(on, { changed: 2, fill: 32, tokens: 323_300 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await ui.find({ type: 'Text', text: '32%' })).toBeTruthy()
    await ui.unmount()
  })

  // The five-hour window, the app's "Session limit", sits before the fill
  // (owner, 2026-10-16): on the desktop behind a ring filled to its
  // percentage, with no fill beside it; the terminal writes S and C instead. Off a subscription the window is absent.
  onEachSurface('the session limit stands before the fill, behind a ring', async ($, on, surface) => {
    const kit = install(on, { changed: 2, fill: 23, session: 73.4 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])
    const drawn = await ui.findAll({})
    const session = drawn.findIndex(one => one.type === 'Text' && JSON.stringify(one).includes('73%'))
    const fill = drawn.findIndex(one => one.type === 'Text' && JSON.stringify(one).includes('23%'))
    expect(session).toBeGreaterThan(-1)
    if (surface === 'terminal') {
      expect(session).toBeLessThan(fill)
    } else {
      expect(fill).toBe(-1)
    }
    const pictures = (await ui.findAll({ type: 'Svg' })).map(one => one.props.alt)
    if (surface === 'desktop') {
      expect(pictures).toContain('Session limit')
      // 20 pixels between the groups: a 4-pixel spacer after the ring's
      // (owner, 2026-10-17).
      expect(pictures.filter(alt => alt === 'Gap')).toHaveLength(1)
      // Four pixels between the ring and its number: a spacer, with no cell
      // of gap (owner, 2026-12-26; six before that).
      expect((await ui.findAll({ type: 'Svg' })).filter(one => one.props.alt === 'Ring gap').map(one => one.props.width)).toEqual([4])
      const ring = (await ui.findAll({ type: 'Svg' })).find(one => one.props.alt === 'Session limit')
      expect(String(ring?.props.source)).toContain('<path d="M6 1.40A4.6 4.6 0 1 1')
      expect(ring?.props).toMatchObject({ width: 14, height: 14 })
    } else {
      expect(await ui.find({ type: 'Text', text: 'S:' })).toBeTruthy()
      expect(await ui.find({ type: 'Text', text: 'C:' })).toBeTruthy()
    }

    // The window is the account's: its last reading stays until a new one
    // lands, for as long as the window itself, since a stopped turn and a
    // fresh window report none (owner, 2026-11-04, "Keep last").
    kit.world.session = null
    await endTurn($, kit)
    expect(await ui.find({ type: 'Text', text: '73%' })).toBeTruthy()
    expect(Boolean(await ui.find({ type: 'Text', text: '23%' }))).toBe(surface === 'terminal')
    await kit.clock.advance(5 * 60 * 60_000)
    await endTurn($, kit)
    expect(await ui.find({ type: 'Text', text: '73%' })).toBeFalsy()

    // A measurement the engine pushes lands at once, between turns, and the
    // window's kind is read loosely (owner, 2026-10-17, after the ring stayed
    // hidden until the next pass).
    // The test kit keeps nothing beneath session.measure: the hooks run and
    // the call then rejects for want of a store, like session.append.
    await $.session
      .measure({
        startedAt: 0,
        context: { window: 200_000, percent: 23 },
        rateLimits: [{ kind: 'five_hour', percentUsed: 58.2 }],
        changed: ['rateLimits'],
      } as never)
      .catch((error: unknown) => {
        if (!String(error).includes('no implementation for session.measure')) throw error
      })
    await kit.clock.settle()
    expect(await ui.find({ type: 'Text', text: '58%' })).toBeTruthy()
    await ui.unmount()
  })

  // A new window starts with no reading of the account's window until a reply
  // finishes: the last reading any window kept shows at once.
  onEachSurface('a new window shows the last reading of the account\'s window', async ($, on, surface) => {
    const kit = install(on, {
      changed: 2,
      fill: 23,
      session: null,
      stored: { 'session-window': { percent: 41.6, at: startOfTime - 60_000 } },
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await ui.find({ type: 'Text', text: '42%' })).toBeTruthy()
    await ui.unmount()
  })

  onEachSurface('a reading older than the account\'s window is not shown', async ($, on, surface) => {
    const kit = install(on, {
      changed: 2,
      fill: 23,
      session: null,
      stored: { 'session-window': { percent: 41.6, at: startOfTime - 6 * 60 * 60_000 } },
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await ui.find({ type: 'Text', text: '42%' })).toBeFalsy()
    expect(Boolean(await ui.find({ type: 'Text', text: '23%' }))).toBe(surface === 'terminal')
    await ui.unmount()
  })

  // A reopened conversation starts with an empty row, so its last reply's
  // buttons are read back from the conversation (owner, 2026-10-22).
  test('the last reply\'s buttons are read back from the conversation', () => {
    const said = (role: 'user' | 'assistant', text: string, toolResults?: unknown[]) => ({ role, text, toolResults })
    const asked = [said('user', 'fix the share card'), said('assistant', 'Two ways.\n\n1) Say `Figma` and you export it.\n2) Say `Build it` and I make it.')]

    expect(buttonsOfConversation(asked)).toEqual(['Figma', 'Build it'])
    expect(buttonsOfConversation([])).toEqual([])
    expect(buttonsOfConversation([said('user', 'thanks')])).toEqual([])

    // A tool's answer is part of the turn; the owner's message ends it.
    expect(
      buttonsOfConversation([
        said('user', 'go'),
        said('assistant', 'Working on it.'),
        said('user', '', [{}]),
        said('assistant', 'Done.\n\nSay `Go commit` to lock it in.'),
      ]),
    ).toEqual(['Go commit'])
    expect(buttonsOfConversation([...asked, said('user', 'later')])).toEqual([])

    // Stopped, or ended by a limit or an error: Continue.
    expect(buttonsOfConversation([said('user', 'go'), said('assistant', 'Half a'), said('user', '[Request interrupted by user]')])).toEqual(['Continue'])
    expect(buttonsOfConversation([said('user', 'go'), said('user', '[Request interrupted by user for tool use]')])).toEqual(['Continue'])
    for (const failed of [
      "You've hit your session limit \u00b7 resets 9pm (Asia/Jerusalem)",
      "You've reached your Fable limit. Switch to another model, or wait.",
      "You're out of usage credits. Run /usage-credits to keep using Claude.",
      'API Error: 529 Overloaded. This is a server-side issue.',
    ]) {
      expect(buttonsOfConversation([said('user', 'go'), said('assistant', failed)])).toEqual(['Continue'])
    }

    // A stop the owner answered with a new message is over.
    expect(buttonsOfConversation([said('user', 'go'), said('user', '[Request interrupted by user]'), said('user', 'never mind')])).toEqual([])
  })

  onEachSurface('a reopened conversation gets its last reply\'s buttons back', async ($, on, surface) => {
    const kit = install(on, {
      changed: 2,
      messages: [
        { role: 'user', text: 'fix the share card', toolUses: [] },
        { role: 'assistant', text: '1) Say `Figma` and you export it.\n2) Say `Build it` and I make it.', toolUses: [] },
      ],
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toEqual(['Figma', 'Build it', 'Go commit \u00b7 2', '\u22ee'])
    await ui.unmount()
  })

  // The ring's card says when the window resets, as the owner wrote it:
  // "Usage limit \u00b7 Resets 1hr, 20m \u00b7 23:40", in this computer's clock.
  test('the ring\'s card says the time left and the clock time of the reset', () => {
    const now = Date.UTC(2026, 10, 4, 20, 0, 0)
    const clockOf = (at: number) => {
      const local = new Date(at)

      return `${String(local.getHours()).padStart(2, '0')}:${String(local.getMinutes()).padStart(2, '0')}`
    }
    const in80 = now + 80 * 60_000
    const in20 = now + 20 * 60_000

    expect(sessionTipOf(new Date(in80).toISOString(), now)).toBe(`Usage limit \u00b7 Resets 1hr, 20m \u00b7 ${clockOf(in80)}`)
    expect(sessionTipOf(new Date(in20).toISOString(), now)).toBe(`Usage limit \u00b7 Resets 20m \u00b7 ${clockOf(in20)}`)
    expect(sessionTipOf(new Date(now - 60_000).toISOString(), now)).toBe('Usage limit')
    expect(sessionTipOf(null, now)).toBe('Usage limit')
    expect(sessionTipOf('not a time', now)).toBe('Usage limit')
  })

  test('the time left is written in hours, and in minutes under an hour', () => {
    const now = Date.UTC(2026, 10, 4, 20, 0, 0)
    const left = (minutes: number) => sessionTimeOf(new Date(now + minutes * 60_000).toISOString(), now)

    expect([154, 24, 60, 65, 59, 300, 1, 0.2].map(left)).toEqual(['2:34h', '24m', '1:00h', '1:05h', '59m', '5:00h', '1m', '1m'])
    expect([left(0), left(-1)]).toEqual(['', ''])
    expect(sessionTimeOf(null, now)).toBe('')
    expect(sessionTimeOf('not a time', now)).toBe('')
    expect(sessionTimeOf(new Date(now + 60_000).toISOString(), null)).toBe('')
  })

  // The time stands right of the percentage and counts down by itself; at 100
  // it stands alone (owner, 2026-11-04 and 2026-12-26).
  onEachSurface('the time until the reset follows the percentage', async ($, on, surface) => {
    const kit = install(on, { changed: 2, session: 13 })

    kit.world.sessionResets = new Date(kit.clock.now() + 61 * 60_000).toISOString()
    await start($, kit)

    const ui = await bandOn($, surface)
    const figures = async () =>
      (await ui.findAll({ type: 'Text' })).map(one => String(one.text ?? '')).filter(text => /^\d+(%|m$|:\d\dh$)/.test(text))

    expect(await figures()).toEqual(['13%\u00a0\u00a0\u00b7\u00a0\u00a01:01h'])
    await kit.clock.advance(2 * 60_000)
    await kit.clock.settle()
    expect(await figures()).toEqual(['13%\u00a0\u00a0\u00b7\u00a0\u00a059m'])

    kit.world.session = 100
    await endTurn($, kit)
    expect(await figures()).toEqual(['59m'])

    // Past the reset the time is gone and the ring reads 0, with no reply
    // needed (owner, 2026-12-26).
    kit.world.session = 13
    await endTurn($, kit)
    await kit.clock.advance(60 * 60_000)
    await kit.clock.settle()
    expect(await figures()).toEqual(['0%'])

    // A reply in the new window brings its own reading.
    kit.world.session = 4
    kit.world.sessionResets = new Date(kit.clock.now() + 290 * 60_000).toISOString()
    await endTurn($, kit)
    expect(await figures()).toEqual(['4%\u00a0\u00a0\u00b7\u00a0\u00a04:50h'])
    await ui.unmount()
  })

  // The usage is the account's: a conversation left idle must not say 0 while
  // another one is already using the new window.
  onEachSurface('past the reset, a newer reading from another conversation comes first', async ($, on, surface) => {
    const kit = install(on, {
      changed: 2,
      session: 90,
      stored: {
        'session-window': { percent: 30, at: startOfTime - 60_000, resetsAt: new Date(startOfTime + 200 * 60_000).toISOString() },
      },
    })

    kit.world.sessionResets = new Date(kit.clock.now() - 60_000).toISOString()
    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await ui.find({ type: 'Text', text: '30%' })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: '90%' })).toBeFalsy()
    await ui.unmount()
  })

  onEachSurface('the ring\'s card carries the reset the engine reports', async ($, on, surface) => {
    const kit = install(on, { changed: 2, fill: 23, session: 73.4 })

    kit.world.sessionResets = new Date(kit.clock.now() + 80 * 60_000).toISOString()
    await start($, kit)

    const ui = await bandOn($, surface)

    if (surface === 'desktop') {
      const drawn = JSON.stringify(await ui.findAll({ type: 'Box' }))

      expect(drawn).toContain('Usage limit \u00b7 Resets 1hr, 20m \u00b7 ')
    }
    await ui.unmount()
  })

  // The desktop app spaces rows of buttons by itself, and a spacer above each
  // one pushed them below the name (owner, 2026-12-26).
  onEachSurface('nothing stands above More\'s buttons', async ($, on, surface) => {
    const kit = install(on, { changed: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'more' })

    expect((await buttonsOn(ui)).length).toBeGreaterThan(1)
    expect((await ui.findAll({ type: 'Svg' })).map(one => one.props.alt)).not.toContain('Row gap')
    // Six pixels more between the rows on the desktop, a whole cell elsewhere.
    expect((await ui.findAll({ type: 'Box' })).map(one => one.props.rowGap).filter(gap => gap !== undefined)).toContain(
      surface === 'desktop' ? 1.6 : 1,
    )
    await ui.unmount()
  })

  // However many rows the buttons wrap onto, the logo and the name stay at
  // the top (owner, 2026-11-05).
  onEachSurface('More keeps the logo and the name at the top', async ($, on, surface) => {
    const kit = install(on, { changed: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'more' })

    const boxes = await ui.findAll({ type: 'Box' })

    expect(boxes.some(one => one.props.alignItems === 'flex-start')).toBe(true)
    await ui.unmount()
  })

  test('the ring fills to the percentage: nothing, a short arc, a long arc, the whole ring', () => {
    expect(sessionRing(0)).not.toContain('<path')
    expect(sessionRing(25)).toContain('A4.6 4.6 0 0 1 10.60 6.00')
    expect(sessionRing(73.4)).toContain('A4.6 4.6 0 1 1')
    expect(sessionRing(100)).toContain('<circle cx="6" cy="6" r="4.6"/>')
    expect(sessionRing(140)).toContain('<circle cx="6" cy="6" r="4.6"/>')
  })

  test('from 80% the number is pastel orange, with no button, in the terminal', async ($, on) => {
    const surface = 'terminal'
    const kit = install(on, { changed: 2, fill: 79 })

    await start($, kit)

    const ui = await bandOn($, surface)

    // Below 80 the number is plain words.
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])
    expect((await ui.find({ type: 'Text', text: '79%' }))?.props.color).toBeUndefined()

    kit.world.fill = 80
    await endTurn($, kit)

    // From 80 the number is orange words, and no Compact button follows it
    // (owner, 2026-11-04).
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])
    expect(await ui.find({ key: 'compact' })).toBeFalsy()

    const number = await ui.find({ type: 'Text', text: '80%' })

    expect(number?.props.color).toBe('#F5BE8C')
    expect(kit.world.commands).toEqual([])
    await ui.unmount()
  })

  onEachSurface('heavy files show only while a leftover or a backup is that big', async ($, on, surface) => {
    const kit = install(on, {
      files: {
        'D:/Work/Site/CLAUDE.md': KIT_HEADINGS,
        'D:/Work/Site/project-os/Find-heavy-files.mjs': '',
      },
      // Dependencies and git's history are heavy in most projects: no mark.
      heavyOut: [
        'Find-heavy-files: D:/Work/Site, everything over 1.00 GB',
        '    3.10 GB  regenerable node_modules/',
        '    1.40 GB  git         .git/',
        'Find-heavy-files deletes nothing; the owner decides what goes.',
      ].join('\n'),
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    // The desktop draws the name's mark and the check mark.
    expect(await wordsOn(ui)).toBe('site-web | All committed')
    expect(await ui.findAll({ type: 'Svg' })).toHaveLength(surface === 'terminal' ? 0 : 2)

    kit.world.heavyOut = [
      '   12.00 GB  leftover    old-render.mov',
      '    2.50 GB  backups     backups/',
      '    3.10 GB  regenerable node_modules/',
    ].join('\n')
    await kit.clock.advance(31 * 60_000)
    await kit.clock.settle()

    // The count is words of its own, with no mark beside it. It waits behind
    // More, not in the row (owner, 2026-11-12), and can be pressed there.
    expect(await wordsOn(ui)).toBe('site-web | All committed')
    expect(await buttonsOn(ui)).not.toContain('2 heavy files')
    expect(await ui.findAll({ type: 'Svg' })).toHaveLength(surface === 'terminal' ? 0 : 2)
    await ui.press({ key: 'more' })
    expect((await buttonsOn(ui))[0]).toBe('2 heavy files')
    await ui.unmount()
  })

  onEachSurface('a press on the heavy words lists again at once', async ($, on, surface) => {
    const kit = install(on, {
      files: {
        'D:/Work/Site/CLAUDE.md': KIT_HEADINGS,
        'D:/Work/Site/project-os/Find-heavy-files.mjs': '',
      },
      heavyOut: '   12.00 GB  leftover    old-render.mov',
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).not.toContain('1 heavy file')
    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).toContain('1 heavy file')

    // Still there: the press says so, the list closes as it does for every
    // button in it, and the words still wait behind More.
    await ui.press({ key: 'heavy' })
    await kit.clock.settle()
    expect(kit.world.toasts).toEqual(['Checking for heavy files...', 'Still 1 heavy file.'])
    expect(await buttonsOn(ui)).not.toContain('X')
    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).toContain('1 heavy file')

    // The file is gone, minutes after the last listing: a press finds out now.
    kit.world.heavyOut = ''
    await kit.clock.advance(60_000)
    await ui.press({ key: 'heavy' })
    await kit.clock.settle()
    expect(kit.world.toasts.slice(2)).toEqual(['Checking for heavy files...', 'No heavy files any more.'])
    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).not.toContain('1 heavy file')
    await ui.unmount()
  })

  onEachSurface('the heavy words alone bring the three dots, where nothing else waits behind them', async ($, on, surface) => {
    const kit = install(on, {
      files: { 'D:/Work/Site/project-os/Find-heavy-files.mjs': '' },
      heavyOut: '   12.00 GB  leftover    old-render.mov',
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toEqual(['\u22ee'])
    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).toEqual(['1 heavy file', 'X'])
    await ui.unmount()
  })

  // All committed is a drawing on the desktop and words on the terminal.
  test('all committed is a check mark where Go commit would be, on the desktop', async ($, on) => {
    const kit = install(on)

    await start($, kit)

    const desktop = await bandOn($, 'desktop')
    const drawn = await desktop.findAll({})
    const check = drawn.findIndex(one => one.type === 'Svg' && one.props.alt === 'All committed')
    const first = drawn.findIndex(one => one.type === 'Button' && one.props.label === '\u22ee')

    expect(await wordsOn(desktop)).toBe('site-web | All committed')
    expect(drawn[check]?.props).toMatchObject({ width: 20, height: 20 })
    expect(check).toBeGreaterThan(-1)
    expect(check).toBeLessThan(first)
    // With nothing to commit there is no Go commit: the check stands there.
    expect(await buttonsOn(desktop)).toEqual(['\u22ee'])

    // A file changes: the check goes, and Go commit is back with its count.
    kit.world.changed = 1
    await endTurn($, kit)
    expect((await desktop.findAll({ type: 'Svg' })).some(svg => svg.props.alt === 'All committed')).toBe(false)
    expect(await buttonsOn(desktop)).toEqual(['Go commit \u00b7 1', '\u22ee'])

    // Nor is it drawn in the More list.
    kit.world.changed = 0
    await endTurn($, kit)
    await desktop.press({ key: 'more' })
    expect((await desktop.findAll({ type: 'Svg' })).some(svg => svg.props.alt === 'All committed')).toBe(false)
    await desktop.press({ key: 'cancel' })
    await desktop.unmount()

    const terminal = await bandOn($, 'terminal')

    expect((await terminal.findAll({ type: 'Text' })).map(text => text.text)).toEqual([
      'site-web',
      'All committed',
    ])
    await terminal.unmount()
  })
})

describe('Update Kit', () => {
  const STANDS_ON = {
    'D:/Work/Site/CLAUDE.md': KIT_HEADINGS,
    'D:/Work/Site/project-os/Kit-version.json': JSON.stringify({ commit: LOCAL_HEAD.slice(0, 7), date: '2026-10-02' }),
  }

  onEachSurface('is not offered while the project stands on the newest kit', async ($, on, surface) => {
    const kit = install(on, { files: STANDS_ON })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'more' })
    expect((await buttonsOn(ui)).some(label => label.startsWith('Update Kit'))).toBe(false)
    await ui.unmount()
  })

  onEachSurface('shows with its 1, last before the X, once the kit online is newer', async ($, on, surface) => {
    const kit = install(on, { files: STANDS_ON, offered: ['compact', 'deep-research'] })

    await start($, kit)

    const ui = await bandOn($, surface)

    // The kit moves on online, and the next check hears of it.
    kit.world.plugin.onlineHead = ONLINE_HEAD
    await kit.clock.advance(6 * 60_000)
    await endTurn($, kit)
    await ui.press({ key: 'more' })

    // After every shortcut and Deep Research: beside the X.
    expect((await buttonsOn(ui)).slice(-4)).toEqual([
      'Go code review',
      'Deep Research',
      'Update Kit \u00b7 1',
      'X',
    ])

    // The mark is on the label only: a press still sends the phrase.
    await ui.press({ key: 'go-update-kit' })
    await kit.clock.settle()
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['Go update kit'])
    await ui.unmount()
  })

  onEachSurface('an older install, kit but no phrase, is behind by definition, and a press sends the whole instruction', async ($, on, surface) => {
    const kit = install(on, {
      files: { 'D:/Work/Site/CLAUDE.md': '### `Go commit`\n' },
      present: ['D:/Work/Site/project-os/Hooks-settings.json'],
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).toEqual(['Compact', 'Update Kit \u00b7 1', 'X'])
    await ui.press({ key: 'go-update-kit' })
    await kit.clock.settle()
    expect(kit.world.prompts).toHaveLength(1)
    expect(kit.world.prompts[0]?.text).toContain('https://github.com/rotem914/ProjectOS')
    expect(kit.world.prompts[0]?.text).toContain('Go update kit')
    await ui.unmount()
  })

  onEachSurface('a project that carries the kit and records no version is offered the update', async ($, on, surface) => {
    const kit = install(on, { present: ['D:/Work/Site/project-os/Hooks-settings.json'] })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'more' })
    expect((await buttonsOn(ui)).slice(-2)).toEqual(['Update Kit \u00b7 1', 'X'])
    await ui.press({ key: 'go-update-kit' })
    await kit.clock.settle()
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['Go update kit'])
    await ui.unmount()
  })

  onEachSurface('the kit repository itself is never offered an update', async ($, on, surface) => {
    const kit = install(on, {
      present: [
        'D:/Work/Site/project-os/Hooks-settings.json',
        'D:/Work/Site/hooks/dispatch.mjs',
        'D:/Work/Site/.claude-plugin/plugin.json',
      ],
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'more' })
    expect((await buttonsOn(ui)).some(label => label.startsWith('Update Kit'))).toBe(false)
    await ui.unmount()
  })

  onEachSurface('the phrase alone, with no kit in the project, offers nothing', async ($, on, surface) => {
    const kit = install(on)

    kit.world.plugin.onlineHead = ONLINE_HEAD
    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'more' })
    expect((await buttonsOn(ui)).some(label => label.startsWith('Update Kit'))).toBe(false)
    await ui.unmount()
  })

  onEachSurface('a project without the kit and without the phrase gets no such button', async ($, on, surface) => {
    const kit = install(on, { files: { 'D:/Work/Site/CLAUDE.md': '### `Go commit`\n### `Go backup`\n' } })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'more' })
    expect((await buttonsOn(ui)).some(label => label.startsWith('Update Kit'))).toBe(false)
    await ui.unmount()
  })
})

describe('Deep Research', () => {
  onEachSurface('sits last in More where the command is offered, and a press runs it', async ($, on, surface) => {
    const kit = install(on, { offered: ['compact', 'deep-research'] })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'more' })

    const listed = await buttonsOn(ui)

    expect(listed.slice(-2)).toEqual(['Deep Research', 'X'])
    await ui.press({ key: '/deep-research' })
    await kit.clock.settle()
    expect(kit.world.commands).toEqual(['deep-research'])
    expect(kit.world.prompts).toEqual([])
    // The list has done its job and the row is back.
    expect(await buttonsOn(ui)).toContain('\u22ee')
    await ui.unmount()
  })

  onEachSurface('is not offered where Claude Code has no such command', async ($, on, surface) => {
    const kit = install(on)

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).not.toContain('Deep Research')
    await ui.unmount()
  })
})

describe('the order of the buttons', () => {
  onEachSurface('Push sits before Fast', async ($, on, surface) => {
    const kit = install(on, {
      changed: 1,
      ahead: 1,
      files: { 'D:/Work/Site/CLAUDE.md': `${KIT_HEADINGS}\n### \`FAST MODE\` (also \`FAST ON\`)\n` },
    })

    await start($, kit)

    const ui = await bandOn($, surface)
    const buttons = await buttonsOn(ui)

    expect(buttons).toContain('Fast mode')
    expect(buttons.indexOf('Push \u00b7 1')).toBe(buttons.indexOf('Fast mode') - 1)
    await ui.unmount()
  })
})

describe('the server light', () => {
  const WITH_ADDRESS = [
    KIT_HEADINGS,
    'Docs: http://localhost:9999/guide',
    'Local app URL: `http://localhost:4321` (editor at `/keystatic`).',
  ].join('\n')

  // The dot's color is all the drawing says, so it is read off the markup.
  async function dotsOn(ui: Drawing): Promise<string[]> {
    return (await ui.findAll({ type: 'Svg' }))
      .map(svg => String(svg.props.source))
      .filter(source => source.includes('r="4"'))
      .map(source => /fill="(#[0-9A-F]{6})"/.exec(source)?.[1] ?? '')
  }

  test('a project that names no local address shows no light and asks nothing', async ($, on) => {
    const kit = install(on)

    await start($, kit)

    const ui = await bandOn($, 'desktop')

    expect(await dotsOn(ui)).toEqual([])
    expect(kit.world.fetched).toEqual([])
    await ui.unmount()
  })

  test('grey while the address does not answer, green once it does', async ($, on) => {
    const kit = install(on, { files: { 'D:/Work/Site/CLAUDE.md': WITH_ADDRESS }, session: 73.4 })

    await start($, kit)

    const ui = await bandOn($, 'desktop')

    // The address the file calls the local app's, not the first one in it.
    expect(new Set(kit.world.fetched)).toEqual(new Set(['http://localhost:4321']))
    expect(await dotsOn(ui)).toEqual(['#646464'])

    // The owner starts the server himself. Any answer counts, even a 404.
    kit.world.isServerUp = true
    await endTurn($, kit)
    expect(await dotsOn(ui)).toEqual(['#2E9B24'])

    // The dot is 6 pixels and sits before the percentage.
    const drawn = await ui.findAll({})
    const dot = drawn.findIndex(one => one.type === 'Svg' && String(one.props.source).includes('r="4"'))
    const figure = drawn.findIndex(one => one.type === 'Text' && JSON.stringify(one).includes('73%'))

    expect(drawn[dot]?.props).toMatchObject({ width: 6, height: 6, alt: 'Local server is running' })
    expect(dot).toBeGreaterThan(-1)
    expect(dot).toBeLessThan(figure)

    kit.world.isServerUp = false
    await endTurn($, kit)
    expect(await dotsOn(ui)).toEqual(['#646464'])
    await ui.unmount()
  })

  test('the terminal draws no light', async ($, on) => {
    const kit = install(on, { files: { 'D:/Work/Site/CLAUDE.md': WITH_ADDRESS } })

    kit.world.isServerUp = true
    await start($, kit)

    const ui = await bandOn($, 'terminal')

    expect(await ui.findAll({ type: 'Svg' })).toHaveLength(0)
    await ui.unmount()
  })
})

describe('More', () => {
  onEachSurface('lists the other shortcuts in the row itself and submits the one pressed', async ($, on, surface) => {
    const kit = install(on)

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'more' })
    expect(await wordsOn(ui)).toBe('site-web')
    expect(await buttonsOn(ui)).toEqual([
      'Go backup',
      'Go audit',
      'Go code review',
      'X',
    ])

    // The list is drawn where the row is, so it needs no pane, and its
    // buttons wrap onto further rows in a narrow window.
    expect(kit.world.opened).toEqual([])
    // They sit at the far end of the row, after the name.
    expect(
      (await ui.findAll({ type: 'Box' })).some(
        box => box.props.flexWrap === 'wrap' && box.props.justifyContent === 'flex-end',
      ),
    ).toBe(true)

    await ui.press({ key: 'go-code-review' })
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['Go code review'])

    // The list has done its job: the row is back.
    expect(await buttonsOn(ui)).toEqual(['\u22ee'])
    await ui.unmount()
  })

  onEachSurface('Back submits nothing and brings the row back', async ($, on, surface) => {
    const kit = install(on, { changed: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).toContain('X')
    await ui.press({ key: 'cancel' })
    expect(kit.world.prompts).toEqual([])
    expect(await wordsOn(ui)).toBe('site-web')
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])
    await ui.unmount()
  })

  onEachSurface('opens at every width, where a pane would have stayed hidden', async ($, on, surface) => {
    const kit = install(on, { changed: 3, ahead: 2 })

    await start($, kit)

    // A terminal narrower than 144 columns never showed a pane opened this
    // way. The list is drawn in the row, so the width does not matter.
    for (const columns of [40, 60, 80, 100, 143, 144, 200]) {
      const ui = await bandOn($, surface, columns)

      await ui.press({ key: 'more' })
      expect((await buttonsOn(ui)).at(-1), `${columns} columns`).toBe('X')
      await ui.press({ key: 'cancel' })
      await ui.unmount()
    }

    expect(kit.world.opened).toEqual([])
    expect(kit.world.toasts).toEqual([])
  })

  onEachSurface('left open, it closes by itself after a while', async ($, on, surface) => {
    const kit = install(on, { changed: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'more' })
    await kit.clock.advance(60_000)
    expect(await buttonsOn(ui)).toContain('X')

    await kit.clock.advance(2 * 60_000)
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])
    await ui.unmount()
  })
})

describe('the Push button', () => {
  onEachSurface('is there only while commits wait on a branch with an upstream', async ($, on, surface) => {
    const kit = install(on, { ahead: 0 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).not.toContain('Push \u00b7 3')

    kit.world.ahead = 3
    await endTurn($, kit)
    expect(await buttonsOn(ui)).toContain('Push \u00b7 3')
    await ui.unmount()
  })

  onEachSurface('turns into OK in the row, and pushes nothing at the first press', async ($, on, surface) => {
    const kit = install(on, {
      ahead: 2,
      branch: 'feature/new-header',
      upstream: 'origin/feature/new-header',
      remoteRef: 'refs/heads/feature/new-header',
      // A sign-in token in the address must never reach the screen.
      pushUrl: 'https://dana:ghp_secret123@github.com/example/site.git',
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'push' })
    expect(gitRuns(kit.world, 'push')).toHaveLength(0)

    expect(await wordsOn(ui)).not.toContain('ghp_secret123')

    // The button itself turns into OK, with no second row to answer, and it
    // never asks for the keyboard, so a stray Enter never pushes.
    expect(await buttonsOn(ui)).toContain('Approve')
    expect(await buttonsOn(ui)).not.toContain('Cancel')
    expect((await ui.find({ key: 'confirm-push' }))?.props.autoFocus).toBeUndefined()
    expect((await ui.find({ key: 'confirm-push' }))?.props.variant).toBe('primary')

    // Asked in the row: no pane is opened for it.
    expect(kit.world.opened).toEqual([])
    await ui.unmount()
  })

  onEachSurface('turns into OK at every width', async ($, on, surface) => {
    const kit = install(on, { ahead: 2 })

    await start($, kit)

    for (const columns of [40, 60, 80, 100, 143, 144, 200]) {
      const ui = await bandOn($, surface, columns)

      await ui.press({ key: 'push' })
      expect(await buttonsOn(ui), `${columns} columns`).toContain('Approve')

      // Left alone, OK is Push again before the next width is tried.
      await kit.clock.advance(5_000)
      expect(await buttonsOn(ui), `${columns} columns`).not.toContain('Approve')
      await ui.unmount()
    }

    expect(kit.world.opened).toEqual([])
    expect(kit.world.toasts).toEqual([])
    expect(gitRuns(kit.world, 'push')).toHaveLength(0)
  })

  onEachSurface('an OK nobody presses is Push again after five seconds', async ($, on, surface) => {
    const kit = install(on, { ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'push' })
    await kit.clock.advance(4_000)
    expect(await buttonsOn(ui)).toEqual(['Approve', '\u22ee'])
    await kit.clock.advance(1_000)
    expect(gitRuns(kit.world, 'push')).toHaveLength(0)
    expect(kit.world.toasts).toEqual([])
    expect(await wordsOn(ui)).toBe('site-web | All committed')
    expect(await buttonsOn(ui)).toEqual(['Push \u00b7 2', '\u22ee'])
    await ui.unmount()
  })

  onEachSurface('a yes right after the question is a double press and pushes nothing', async ($, on, surface) => {
    const kit = install(on, { ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    // The question may be drawn right where the button was. The second half
    // of a double click must not answer it.
    await ui.press({ key: 'push' })
    await ui.press({ key: 'confirm-push' })
    await kit.clock.advance(500)
    await ui.press({ key: 'confirm-push' })
    expect(gitRuns(kit.world, 'push')).toHaveLength(0)
    expect(await buttonsOn(ui)).toEqual(['Approve', '\u22ee'])

    // A moment later the same press is an answer.
    await kit.clock.advance(100)
    await ui.press({ key: 'confirm-push' })
    expect(gitRuns(kit.world, 'push')).toHaveLength(1)
    expect(kit.world.toasts).toEqual(['Pushed 2 commits'])
    await ui.unmount()
  })

  onEachSurface('a click on Approve the moment it appears counts, after a slow git read', async ($, on, surface) => {
    const kit = install(on, { ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    // The read that names what waits takes 700 ms. The guard against a double
    // click counts from the press on Push, not from the moment Approve
    // appears, so the first click on Approve is an answer (owner, 2026-10-10).
    kit.world.slow = { 'for-each-ref': 700 }

    const pressed = ui.press({ key: 'push' })

    await kit.clock.advance(700)
    await pressed
    expect(await buttonsOn(ui)).toEqual(['Approve', '\u22ee'])

    // The push itself reads again; only the guard is on trial here.
    kit.world.slow = {}
    await ui.press({ key: 'confirm-push' })
    expect(gitRuns(kit.world, 'push')).toHaveLength(1)
    await ui.unmount()
  })

  onEachSurface('a question nobody answers is taken back, and nothing is pushed', async ($, on, surface) => {
    const kit = install(on, { ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'push' })
    await kit.clock.advance(3 * 60_000)
    expect(await buttonsOn(ui)).toEqual(['Push \u00b7 2', '\u22ee'])
    expect(gitRuns(kit.world, 'push')).toHaveLength(0)
    await ui.unmount()
  })

  onEachSurface('a confirmed push sends the branch to its upstream and says so', async ($, on, surface) => {
    const kit = install(on, { changed: 1, ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'push' })
    await answerYes(kit, ui, 'confirm-push')

    const pushes = gitRuns(kit.world, 'push')

    expect(pushes).toHaveLength(1)
    expect(pushes[0]?.args).toEqual([
      'push',
      '--no-follow-tags',
      'origin',
      'refs/heads/main:refs/heads/main',
    ])
    expect(pushes[0]?.cwd).toBe('D:/Work/Site')
    expect(pushes[0]?.env.GIT_TERMINAL_PROMPT).toBe('0')
    expect(pushes[0]?.timeoutMs).toBe(120_000)
    expect(pushes[0]?.args.some(arg => /force|tags$|^--all$|^--mirror$|^\+/.test(arg) && arg !== '--no-follow-tags')).toBe(false)
    expect(kit.world.toasts).toEqual(['Pushed 2 commits'])

    // The row follows: nothing left to push, so no Push button.
    expect(await wordsOn(ui)).toBe('site-web')
    expect(await buttonsOn(ui)).not.toContain('Push')
    await ui.unmount()
  })

  onEachSurface('a push of one commit says one commit', async ($, on, surface) => {
    const kit = install(on, { ahead: 1 })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'push' })
    await answerYes(kit, ui, 'confirm-push')
    expect(kit.world.toasts).toEqual(['Pushed 1 commit'])
    await ui.unmount()
  })

  onEachSurface('a push that fails says why in plain words', async ($, on, surface) => {
    const kit = install(on, {
      ahead: 2,
      push: {
        code: 128,
        err: "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
        delayMs: 0,
      },
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'push' })
    await answerYes(kit, ui, 'confirm-push')
    expect(kit.world.toasts).toEqual([
      'Push did not go through: sign-in is missing. Nothing changed.',
    ])

    // Still waiting, and Push can be tried again.
    expect(await buttonsOn(ui)).toContain('Push \u00b7 2')
    expect(await buttonsOn(ui)).toContain('Push \u00b7 2')
    await ui.unmount()
  })

  onEachSurface('a push the online copy refuses says it has newer work', async ($, on, surface) => {
    const kit = install(on, {
      ahead: 1,
      push: {
        code: 1,
        err: [
          'To https://github.com/example/site.git',
          ' ! [rejected]        main -> main (fetch first)',
          "error: failed to push some refs to 'https://github.com/example/site.git'",
        ].join('\n'),
        delayMs: 0,
      },
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'push' })
    await answerYes(kit, ui, 'confirm-push')
    expect(kit.world.toasts).toEqual([
      'Push did not go through: the online copy has newer work. Nothing changed.',
    ])
    await ui.unmount()
  })

  onEachSurface('a push that runs out of time does not claim nothing changed', async ($, on, surface) => {
    const kit = install(on, { ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'push' })
    kit.world.silent = ['push']
    await answerYes(kit, ui, 'confirm-push')
    expect(kit.world.toasts).toEqual([
      'Push did not go through: it took too long. Check the online copy before pushing again.',
    ])
    await ui.unmount()
  })

  onEachSurface('a second press while a push runs does nothing', async ($, on, surface) => {
    const kit = install(on, { ahead: 2, push: { code: 0, err: '', delayMs: 30_000 } })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'push' })

    // The push stays in flight until the clock moves.
    await answerYes(kit, ui, 'confirm-push')
    expect(gitRuns(kit.world, 'push')).toHaveLength(1)
    expect(kit.world.toasts).toEqual([])
    expect((await ui.find({ key: 'push' }))?.props.label).toBe('Pushing...')

    await ui.press({ key: 'push' })
    await ui.press({ key: 'push' })
    expect(await buttonsOn(ui)).not.toContain('Cancel')
    expect(gitRuns(kit.world, 'push')).toHaveLength(1)

    await kit.clock.advance(30_000)
    expect(kit.world.toasts).toEqual(['Pushed 2 commits'])
    expect(gitRuns(kit.world, 'push')).toHaveLength(1)
    expect(await buttonsOn(ui)).not.toContain('Pushing...')
    await ui.unmount()
  })

  onEachSurface('the yes pressed twice pushes once', async ($, on, surface) => {
    const kit = install(on, { ahead: 2, push: { code: 0, err: '', delayMs: 3_000 } })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'push' })
    await kit.clock.advance(1_000)

    const one = ui.press({ key: 'confirm-push' })
    const two = ui.press({ key: 'confirm-push' })

    await kit.clock.advance(5_000)
    await Promise.all([one, two])
    expect(gitRuns(kit.world, 'push')).toHaveLength(1)
    expect(kit.world.toasts).toEqual(['Pushed 2 commits'])
    await ui.unmount()
  })

  onEachSurface('a push is called off when the branch changed after the question', async ($, on, surface) => {
    const kit = install(on, { ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'push' })
    kit.world.branch = 'other'
    kit.world.upstream = 'origin/other'
    kit.world.remoteRef = 'refs/heads/other'
    await answerYes(kit, ui, 'confirm-push')
    expect(gitRuns(kit.world, 'push')).toHaveLength(0)
    expect(kit.world.toasts).toEqual([
      'Push did not go through: the branch changed since you asked. Nothing was pushed.',
    ])
    await ui.unmount()
  })

  onEachSurface('a push is called off when the address changed after the question', async ($, on, surface) => {
    const kit = install(on, { ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'push' })
    kit.world.pushUrl = 'https://github.com/someone-else/site.git'
    await answerYes(kit, ui, 'confirm-push')
    expect(gitRuns(kit.world, 'push')).toHaveLength(0)
    expect(kit.world.toasts).toEqual([
      'Push did not go through: the branch changed since you asked. Nothing was pushed.',
    ])
    await ui.unmount()
  })

  onEachSurface('a push is called off when more commits arrived after the question', async ($, on, surface) => {
    const kit = install(on, { ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'push' })

    // The owner said yes to two commits. Three is a different push.
    kit.world.ahead = 3
    await answerYes(kit, ui, 'confirm-push')
    expect(gitRuns(kit.world, 'push')).toHaveLength(0)
    expect(kit.world.toasts).toEqual([
      'Push did not go through: the branch changed since you asked. Nothing was pushed.',
    ])

    // The row now shows three, and a new press is about three.
    expect(await buttonsOn(ui)).toContain('Push \u00b7 3')
    await ui.press({ key: 'push' })
    await answerYes(kit, ui, 'confirm-push')
    expect(gitRuns(kit.world, 'push')).toHaveLength(1)
    await ui.unmount()
  })

  onEachSurface('a push that is no longer needed says so', async ($, on, surface) => {
    const kit = install(on, { ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'push' })

    // Pushed from another program while the question was open.
    kit.world.ahead = 0
    await answerYes(kit, ui, 'confirm-push')
    expect(gitRuns(kit.world, 'push')).toHaveLength(0)
    expect(kit.world.toasts).toEqual(['Nothing to push. Everything is already online.'])
    expect(await buttonsOn(ui)).not.toContain('Push')
    await ui.unmount()
  })

  onEachSurface('a press after everything went online says so and asks nothing', async ($, on, surface) => {
    const kit = install(on, { ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    // Pushed from another program since the row was drawn.
    kit.world.ahead = 0
    await ui.press({ key: 'push' })
    expect(kit.world.toasts).toEqual(['Nothing to push. Everything is already online.'])
    expect(await buttonsOn(ui)).toEqual(['\u22ee'])
    await ui.unmount()
  })

  onEachSurface('a press while git cannot answer does not claim there is nothing to push', async ($, on, surface) => {
    const kit = install(on, { ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    kit.world.broken = ['for-each-ref']
    await ui.press({ key: 'push' })
    expect(gitRuns(kit.world, 'push')).toHaveLength(0)
    expect(kit.world.toasts).toEqual([
      'Could not read what is waiting to be pushed. Try again in a moment.',
    ])
    expect(await buttonsOn(ui)).not.toContain('Cancel')
    await ui.unmount()
  })

  onEachSurface('turns into OK and pushes without moving the keyboard', async ($, on, surface) => {
    const kit = install(on, { ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    // OK takes the place of Push and the keyboard's ring is left where it
    // is: nothing is asked of it between the two presses.
    await ui.press({ key: 'push' })
    expect(kit.world.logs.some(line => line.includes('moving the keyboard to a button failed'))).toBe(false)
    expect(await buttonsOn(ui)).toEqual(['Approve', '\u22ee'])
    await answerYes(kit, ui, 'confirm-push')
    expect(kit.world.toasts).toEqual(['Pushed 2 commits'])
    await ui.unmount()
  })
})

describe('a project with a push step of its own', () => {
  // Claude Code runs a plugin's git with the project's hooks switched off. A
  // push from the row would skip a project's own push hook: its checks, or
  // the upload of its large files, and would still say Pushed.
  onEachSurface('gets no Push, and the words say where to push from', async ($, on, surface) => {
    const kit = install(on, {
      changed: 1,
      ahead: 2,
      present: ['D:/Work/Site/.git/hooks/pre-push'],
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe(
      'site-web | 2 to push from your git app',
    )
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 1', '\u22ee'])

    // The words are not dimmed: something is waiting.
    expect((await ui.find({ type: 'Text', text: 'to push' }))?.props.dimColor).toBe(false)
    await ui.unmount()
  })

  onEachSurface('the sample hook git ships is no push step', async ($, on, surface) => {
    const kit = install(on, { ahead: 2, present: ['D:/Work/Site/.git/hooks/pre-push.sample'] })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site-web | All committed')
    expect(await buttonsOn(ui)).toContain('Push \u00b7 2')
    await ui.unmount()
  })

  onEachSurface('the hooks folder the project names is the one that counts', async ($, on, surface) => {
    const kit = install(on, {
      ahead: 2,
      hooksPath: '.githooks',
      // Git ignores its own hooks folder once the project names another.
      present: ['D:/Work/Site/.git/hooks/pre-push'],
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toContain('Push \u00b7 2')

    kit.world.present = ['D:/Work/Site/.githooks/pre-push']
    await endTurn($, kit)
    expect(await buttonsOn(ui)).not.toContain('Push')
    expect(await wordsOn(ui)).toContain('2 to push from your git app')
    await ui.unmount()
  })

  onEachSurface('a hooks folder named in full, or under the home folder, is found too', async ($, on, surface) => {
    const kit = install(on, {
      ahead: 2,
      hooksPath: 'E:/Shared/hooks',
      present: ['E:/Shared/hooks/pre-push'],
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).not.toContain('Push \u00b7 2')

    kit.world.hooksPath = '~/git-hooks'
    kit.world.present = ['C:/Users/Dana/git-hooks/pre-push']
    await endTurn($, kit)
    expect(await buttonsOn(ui)).not.toContain('Push \u00b7 2')

    kit.world.present = []
    await endTurn($, kit)
    expect(await buttonsOn(ui)).toContain('Push \u00b7 2')
    await ui.unmount()
  })

  onEachSurface('husky\u2019s own stand-in is no push step until the project writes one', async ($, on, surface) => {
    const kit = install(on, {
      ahead: 2,
      hooksPath: '.husky/_',
      // Husky keeps a stand-in for every hook in its own folder.
      present: ['D:/Work/Site/.husky/_/pre-push'],
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toContain('Push \u00b7 2')

    // The project's own push hook, one folder up, is what the stand-in runs.
    kit.world.present = ['D:/Work/Site/.husky/_/pre-push', 'D:/Work/Site/.husky/pre-push']
    await endTurn($, kit)
    expect(await buttonsOn(ui)).not.toContain('Push')
    await ui.unmount()
  })

  onEachSurface('when git cannot say, no Push is offered', async ($, on, surface) => {
    const kit = install(on, { ahead: 2, broken: ['config'] })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site-web | All committed \u00b7 2 to push from your git app')
    expect(await buttonsOn(ui)).not.toContain('Push')
    await ui.unmount()
  })

  onEachSurface('a hook that turned up after the row was drawn stops the press', async ($, on, surface) => {
    const kit = install(on, { ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    kit.world.present = ['D:/Work/Site/.git/hooks/pre-push']
    await ui.press({ key: 'push' })
    expect(kit.world.toasts).toEqual([
      'This project has push steps of its own. Push it from your git app.',
    ])
    expect(gitRuns(kit.world, 'push')).toHaveLength(0)
    expect(await buttonsOn(ui)).toEqual(['\u22ee'])
    await ui.unmount()
  })

  onEachSurface('a hook that turned up after the question stops the yes', async ($, on, surface) => {
    const kit = install(on, { ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'push' })
    kit.world.present = ['D:/Work/Site/.git/hooks/pre-push']
    await answerYes(kit, ui, 'confirm-push')
    expect(gitRuns(kit.world, 'push')).toHaveLength(0)
    expect(kit.world.toasts).toHaveLength(1)
    await ui.unmount()
  })

  test('a hook is found from a subfolder of the project too', async ($, on) => {
    const kit = install(on, {
      ahead: 2,
      folder: 'D:\\Work\\Site\\Product',
      // Git names its own folder from where it was asked: one level up here.
      gitDir: '../.git',
      present: ['D:/Work/Site/.git/hooks/pre-push'],
    })

    await start($, kit)

    const ui = await bandOn($, 'terminal')

    expect(await buttonsOn(ui)).not.toContain('Push')
    await ui.unmount()
  })

  test('in a worktree the hooks are looked for in the folder every worktree shares', async ($, on) => {
    const kit = install(on, {
      ahead: 2,
      folder: 'D:\\Work\\Site-fix',
      top: 'D:/Work/Site-fix',
      files: { 'D:/Work/Site-fix/CLAUDE.md': KIT_HEADINGS },
      // A worktree's own git folder holds no hooks: git names the shared one.
      gitDir: 'D:/Work/Site/.git',
      present: ['D:/Work/Site/.git/hooks/pre-push'],
    })

    await start($, kit)

    const ui = await bandOn($, 'terminal')

    expect(await buttonsOn(ui)).toEqual(['\u22ee'])

    kit.world.present = ['D:/Work/Site-fix/.git/hooks/pre-push']
    await endTurn($, kit)
    expect(await buttonsOn(ui)).toEqual(['Push \u00b7 2', '\u22ee'])
    await ui.unmount()
  })
})

describe('the plugin copy of the kit', () => {
  onEachSurface('says nothing when it is up to date', async ($, on, surface) => {
    const kit = install(on)

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site-web | All committed')
    expect(await buttonsOn(ui)).not.toContain('Update plugin')

    // It did ask, in the plugin folder, and quietly.
    const asked = gitRuns(kit.world, 'ls-remote')

    expect(asked).toHaveLength(1)
    expect(asked[0]?.args).toEqual(['ls-remote', 'origin', 'refs/heads/main'])
    expect(asked[0]?.cwd).toBe('C:\\ClaudeConfigs\\Darrow\\skills\\projectos')
    expect(asked[0]?.env.GIT_TERMINAL_PROMPT).toBe('0')
    await ui.unmount()
  })

  onEachSurface('offers Update plugin, with its count, when the online copy moved on', async ($, on, surface) => {
    const kit = install(on)

    kit.world.plugin.onlineHead = ONLINE_HEAD
    kit.world.plugin.behind = 3
    await start($, kit)

    const ui = await bandOn($, surface)

    // The button alone says an update waits: no words beside it (owner,
    // 2026-10-08), and the count is what git counts once the online commit
    // was fetched into this copy's history.
    expect(await wordsOn(ui)).toBe('site-web | All committed')
    expect(await buttonsOn(ui)).toEqual(['Update plugin \u00b7 3', '\u22ee'])
    expect(gitRuns(kit.world, 'fetch')).toHaveLength(1)
    expect(gitRuns(kit.world, 'fetch')[0]?.args).toEqual(['fetch', 'origin', 'main'])
    expect(gitRuns(kit.world, 'rev-list')[0]?.args).toEqual(['rev-list', '--count', `HEAD..${ONLINE_HEAD}`])

    // The next look counts again without fetching again.
    await endTurn($, kit)
    expect(gitRuns(kit.world, 'fetch')).toHaveLength(1)
    expect(gitRuns(kit.world, 'rev-list').length).toBeGreaterThan(1)
    await ui.unmount()
  })

  onEachSurface('Update plugin carries no count when git cannot count', async ($, on, surface) => {
    const kit = install(on, { broken: ['fetch'] })

    kit.world.plugin.onlineHead = ONLINE_HEAD
    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toEqual(['Update plugin', '\u22ee'])
    expect(gitRuns(kit.world, 'rev-list')).toHaveLength(0)
    await ui.unmount()
  })

  onEachSurface('reads the personal profile from the home folder', async ($, on, surface) => {
    const kit = install(on, { env: { USERPROFILE: 'C:\\Users\\Dana' } })

    kit.world.plugin.dir = 'C:\\Users\\Dana\\.claude\\skills\\projectos'
    kit.world.plugin.onlineHead = ONLINE_HEAD
    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toContain('Update plugin \u00b7 1')
    expect(gitRuns(kit.world, 'ls-remote')[0]?.cwd).toBe('C:\\Users\\Dana\\.claude\\skills\\projectos')
    await ui.unmount()
  })

  onEachSurface('works the same on a Mac or Linux computer', async ($, on, surface) => {
    const kit = install(on, {
      env: { CLAUDE_CONFIG_DIR: '/Users/dana/claude-configs/Darrow', HOME: '/Users/dana' },
      folder: '/Users/dana/work/site',
      top: '/Users/dana/work/site',
      files: { '/Users/dana/work/site/CLAUDE.md': KIT_HEADINGS },
      changed: 2,
      ahead: 1,
    })

    kit.world.plugin.dir = '/Users/dana/claude-configs/Darrow/skills/projectos'
    kit.world.plugin.onlineHead = ONLINE_HEAD
    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site-web')
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', 'Push \u00b7 1', 'Update plugin \u00b7 1', '\u22ee'])
    expect(gitRuns(kit.world, 'ls-remote')[0]?.cwd).toBe('/Users/dana/claude-configs/Darrow/skills/projectos')
    expect(kit.world.listed).toEqual([])

    // A push hook is found there too.
    kit.world.present = ['/Users/dana/work/site/.git/hooks/pre-push']
    await endTurn($, kit)
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', 'Update plugin \u00b7 1', '\u22ee'])
    await ui.unmount()
  })

  onEachSurface('says nothing when this copy is ahead of the online one', async ($, on, surface) => {
    const kit = install(on)

    kit.world.plugin.onlineHead = ONLINE_HEAD
    kit.world.plugin.isHeld = true
    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site-web | All committed')
    await ui.unmount()
  })

  onEachSurface('says nothing when the folder is missing or is not a clone', async ($, on, surface) => {
    const kit = install(on)

    kit.world.plugin.isClone = false
    kit.world.plugin.onlineHead = ONLINE_HEAD
    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site-web | All committed')
    expect(gitRuns(kit.world, 'ls-remote')).toHaveLength(0)
    expect(kit.world.git.every(call => plain(call.cwd) !== plain(kit.world.plugin.dir))).toBe(true)
    await ui.unmount()
  })

  onEachSurface('says nothing when the network does not answer', async ($, on, surface) => {
    const kit = install(on, { silent: ['ls-remote'] })

    kit.world.plugin.onlineHead = ONLINE_HEAD
    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('site-web | All committed')

    // And it is not asked again on every pass.
    await endTurn($, kit)
    await kit.clock.advance(60_000)
    expect(gitRuns(kit.world, 'ls-remote')).toHaveLength(1)
    await ui.unmount()
  })

  test('asks online at most once per five minutes', async ($, on) => {
    const kit = install(on)

    await start($, kit)
    await endTurn($, kit)
    await endTurn($, kit)
    await kit.clock.advance(4 * 60_000)
    expect(gitRuns(kit.world, 'ls-remote')).toHaveLength(1)

    await kit.clock.advance(2 * 60_000)
    expect(gitRuns(kit.world, 'ls-remote')).toHaveLength(2)
  })

  onEachSurface('uses the answer another window stored, without asking again', async ($, on, surface) => {
    const dir = 'C:\\ClaudeConfigs\\Darrow\\skills\\projectos'
    const kit = install(on, {
      stored: {
        'band.pluginCheck': { dir, checkedAt: startOfTime + 3_600_000 - 2 * 60_000, remoteHead: ONLINE_HEAD },
      },
    })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await buttonsOn(ui)).toContain('Update plugin \u00b7 1')
    expect(gitRuns(kit.world, 'ls-remote')).toHaveLength(0)
    await ui.unmount()
  })

  onEachSurface('Update plugin asks first, then pulls and the notice goes', async ($, on, surface) => {
    const kit = install(on)

    kit.world.plugin.onlineHead = ONLINE_HEAD
    kit.world.plugin.origin = 'https://dana:token@github.com/example/kit'
    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'update-plugin' })
    expect(gitRuns(kit.world, 'pull')).toHaveLength(0)

    const words = await wordsOn(ui)

    expect(words).toBe(
      'site-web | Update the ProjectOS plugin in C:\\ClaudeConfigs\\Darrow\\skills\\projectos from https://github.com/example/kit?',
    )
    expect(words).not.toContain('token')
    expect(await buttonsOn(ui)).toEqual(['Cancel', 'Update'])
    expect((await ui.find({ key: 'cancel' }))?.props.autoFocus).toBe(true)
    expect(kit.world.opened).toEqual([])

    // Cancel first: nothing is pulled.
    await ui.press({ key: 'cancel' })
    expect(gitRuns(kit.world, 'pull')).toHaveLength(0)
    expect(await buttonsOn(ui)).toEqual(['Update plugin \u00b7 1', '\u22ee'])

    await ui.press({ key: 'update-plugin' })

    // A yes that comes at once is a double press here too.
    await ui.press({ key: 'confirm-update' })
    expect(gitRuns(kit.world, 'pull')).toHaveLength(0)
    await answerYes(kit, ui, 'confirm-update')

    const pulls = gitRuns(kit.world, 'pull')

    expect(pulls).toHaveLength(1)
    expect(pulls[0]?.args).toEqual(['pull', '--ff-only'])
    expect(pulls[0]?.cwd).toBe('C:\\ClaudeConfigs\\Darrow\\skills\\projectos')
    expect(pulls[0]?.env.GIT_TERMINAL_PROMPT).toBe('0')
    expect(kit.world.toasts).toEqual(['Plugin updated'])
    expect(await wordsOn(ui)).toBe('site-web | All committed')
    expect(await buttonsOn(ui)).not.toContain('Update plugin')
    await ui.unmount()
  })

  onEachSurface('the question names the folder alone when git cannot name the address', async ($, on, surface) => {
    const kit = install(on)

    kit.world.plugin.onlineHead = ONLINE_HEAD
    await start($, kit)

    const ui = await bandOn($, surface)

    kit.world.broken = ['remote']
    await ui.press({ key: 'update-plugin' })
    expect(await wordsOn(ui)).toBe(
      'site-web | Update the ProjectOS plugin in C:\\ClaudeConfigs\\Darrow\\skills\\projectos?',
    )
    await ui.unmount()
  })

  onEachSurface('a second press while an update runs does nothing', async ($, on, surface) => {
    const kit = install(on, {
      pull: { code: 0, out: 'Updating aaaaaaa..bbbbbbb\nFast-forward\n', err: '', delayMs: 20_000 },
    })

    kit.world.plugin.onlineHead = ONLINE_HEAD
    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'update-plugin' })

    // The update stays in flight until the clock moves.
    await answerYes(kit, ui, 'confirm-update')
    expect((await ui.find({ key: 'update-plugin' }))?.props.label).toBe('Updating...')

    await ui.press({ key: 'update-plugin' })
    expect(await buttonsOn(ui)).not.toContain('Cancel')
    expect(gitRuns(kit.world, 'pull')).toHaveLength(1)

    await kit.clock.advance(20_000)
    expect(kit.world.toasts).toEqual(['Plugin updated'])
    expect(gitRuns(kit.world, 'pull')).toHaveLength(1)
    await ui.unmount()
  })

  onEachSurface('an update that runs out of time says so, and can be tried again', async ($, on, surface) => {
    const kit = install(on)

    kit.world.plugin.onlineHead = ONLINE_HEAD
    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'update-plugin' })
    kit.world.silent = ['pull']
    await answerYes(kit, ui, 'confirm-update')
    expect(kit.world.toasts).toEqual([
      'Update did not go through: it took too long. Try again in a moment.',
    ])
    expect(gitRuns(kit.world, 'pull')[0]?.timeoutMs).toBe(120_000)
    expect(await buttonsOn(ui)).toContain('Update plugin \u00b7 1')
    await ui.unmount()
  })

  onEachSurface('an update that fails says why and changes nothing', async ($, on, surface) => {
    const kit = install(on, {
      pull: { code: 128, out: '', err: 'fatal: Not possible to fast-forward, aborting.', delayMs: 0 },
    })

    kit.world.plugin.onlineHead = ONLINE_HEAD
    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'update-plugin' })
    await answerYes(kit, ui, 'confirm-update')
    expect(kit.world.toasts).toEqual([
      'Update did not go through: this copy has changes of its own. Nothing changed.',
    ])
    expect(await buttonsOn(ui)).toContain('Update plugin \u00b7 1')
    await ui.unmount()
  })
})

describe('a narrow row', () => {
  // The label is 8 cells. With 3 files, 2 commits and every shortcut the row
  // needs 45 cells with the counts in Go commit and Push, and 39 with Go
  // commit behind More, where its count goes back into the words.
  onEachSurface('shortens the words first, then folds Go commit into More', async ($, on, surface) => {
    const kit = install(on, { changed: 3, ahead: 2 })

    await start($, kit)

    const wide = await bandOn($, surface, width(surface, 47))

    expect(await wordsOn(wide)).toBe('site-web')
    expect(await buttonsOn(wide)).toEqual(['Go commit \u00b7 3', 'Push \u00b7 2', '\u22ee'])
    await wide.unmount()

    const narrower = await bandOn($, surface, width(surface, 46))

    expect(await wordsOn(narrower)).toBe('site-web')
    expect(await buttonsOn(narrower)).toEqual(['Go commit \u00b7 3', 'Push \u00b7 2', '\u22ee'])
    await narrower.redraw({
      hasSurvey: false,
      isWorking: false,
      maxRows: 12,
      bodyColumns: width(surface, 45),
      scroll: { offset: 0, bodyRows: 12 },
      view: {},
    })
    expect(await buttonsOn(narrower)).toEqual(['Go commit \u00b7 3', 'Push \u00b7 2', '\u22ee'])
    await narrower.unmount()

    const narrow = await bandOn($, surface, width(surface, 44))

    expect(await wordsOn(narrow)).toBe('site-web | 3 to commit')
    expect(await buttonsOn(narrow)).toEqual(['Push \u00b7 2', '\u22ee'])

    // Go commit did not vanish: it leads More, drawn as the buttons beside it.
    await narrow.press({ key: 'more' })
    expect(await buttonsOn(narrow)).toEqual([
      'Go commit',
      'Go backup',
      'Go audit',
      'Go code review',
      'X',
    ])
    expect((await narrow.find({ key: 'go-commit' }))?.props.variant).toBeUndefined()
    await narrow.press({ key: 'go-commit' })
    expect(kit.world.prompts.map(prompt => prompt.text)).toEqual(['Go commit'])
    await narrow.unmount()
  })

  // The terminal draws its own collapse mark over the last cells of the band.
  test('on the terminal the row keeps clear of the collapse mark', async ($, on) => {
    const kit = install(on, { changed: 3, ahead: 2 })

    await start($, kit)

    // 72 cells are what the full row needs. On the terminal four of the 74
    // stay free for the mark, and the row is planned for the 70 that are left.
    const terminal = await bandOn($, 'terminal', 74)

    expect(await terminal.drawn()).toMatchObject({ type: 'Box', props: { paddingRight: 4 } })
    expect(await wordsOn(terminal)).toBe('site-web')
    await terminal.unmount()

    const roomy = await bandOn($, 'terminal', 76)

    expect(await wordsOn(roomy)).toBe('site-web')
    await roomy.unmount()

    // The desktop draws no such mark at the end. It keeps cells at the start
    // instead, for the drawing before the name.
    const desktop = await bandOn($, 'desktop', 76)

    expect(await desktop.drawn()).toMatchObject({ type: 'Box', props: { paddingRight: 0 } })
    expect(await wordsOn(desktop)).toBe('site-web')
    await desktop.unmount()

    // A push waiting for its OK and More keep clear of the mark too.
    const asking = await bandOn($, 'terminal', 84)

    await asking.press({ key: 'push' })
    expect(await asking.drawn()).toMatchObject({ type: 'Box', props: { paddingRight: 4 } })
    await kit.clock.advance(5_000)
    await asking.press({ key: 'more' })
    expect(await asking.drawn()).toMatchObject({ type: 'Box', props: { paddingRight: 4 } })
    await asking.unmount()
  })

  // The drawing before the name is for a surface that can show one.
  test('the mark is drawn before the name on the desktop and not on the terminal', async ($, on) => {
    const kit = install(on, { changed: 1 })

    await start($, kit)

    const desktop = await bandOn($, 'desktop')
    const marks = await desktop.findAll({ type: 'Svg' })

    expect(marks).toHaveLength(1)
    expect(marks[0]?.props).toMatchObject({ alt: 'Rotem E', width: 25, height: 25 })
    await desktop.press({ key: 'more' })
    // More's row spacers are pictures too; the mark is still the one picture
    // that shows.
    expect((await desktop.findAll({ type: 'Svg' })).filter(one => one.props.alt !== 'Row gap')).toHaveLength(1)
    await desktop.unmount()

    const terminal = await bandOn($, 'terminal')

    expect(await terminal.findAll({ type: 'Svg' })).toHaveLength(0)
    await terminal.unmount()
  })

  onEachSurface('keeps the label and Push at any width', async ($, on, surface) => {
    const kit = install(on, { changed: 3, ahead: 2 })

    kit.world.plugin.onlineHead = ONLINE_HEAD
    await start($, kit)

    for (const columns of [200, 120, 100, 80, 60, 40]) {
      const ui = await bandOn($, surface, columns)

      expect((await ui.find({ type: 'Text', text: 'site-web' }))?.text, `${columns} columns`).toBe('site-web')
      expect(await buttonsOn(ui)).toContain('Push \u00b7 2')
      await ui.unmount()
    }

    // Narrower than the label and the buttons together: the name is cut, and
    // the label and Push are both still there.
    for (const columns of [20, 8, 1]) {
      const ui = await bandOn($, surface, columns)

      expect((await ui.findAll({ type: 'Text' }))[0]?.text, `${columns} columns`).toBe('s\u2026')
      expect(await buttonsOn(ui)).toContain('Push \u00b7 2')
      await ui.unmount()
    }
  })

  // The name is 24 letters at the most. With Push and More beside it the
  // label then needs 43 cells, more than a narrow window has.
  onEachSurface('a long name gives way before Push does', async ($, on, surface) => {
    const kit = install(on, {
      changed: 3,
      ahead: 2,
      origin: 'https://github.com/example/Northwind-Traders-Europe-Holdings.git',
    })

    await start($, kit)

    const wide = await bandOn($, surface, 160)

    expect((await wide.findAll({ type: 'Text' }))[0]?.text).toBe('Northwind-Traders-Europ\u{2026}')
    await wide.unmount()

    for (const usable of [43, 42, 30, 26]) {
      const ui = await bandOn($, surface, width(surface, usable))
      const label = (await ui.findAll({ type: 'Text' }))[0]?.text ?? ''
      const buttons = await buttonsOn(ui)

      expect(buttons, `${usable} cells`).toEqual(['Push \u00b7 2', '\u22ee'])
      expect(label.startsWith('N'), `${usable} cells`).toBe(true)

      // The name and the buttons fit the cells there are, and no words are
      // squeezed in between them; a card hidden over a button says nothing.
      expect(await wordsOn(ui)).toBe(label)
      expect(label.length + buttons.reduce((sum, text) => sum + 1 + text.length + 4, 0)).toBeLessThanOrEqual(usable)
      await ui.unmount()
    }

    const tight = await bandOn($, surface, width(surface, 30))

    expect((await tight.findAll({ type: 'Text' }))[0]?.text).toBe('Northwind-\u{2026}')
    await tight.unmount()
  })

  // With an update ready the row has Go commit in it at 67 cells. It needs
  // 61 once Go commit is behind More, and less with Update plugin there too.
  onEachSurface('folds Update plugin into More last, and it still asks first', async ($, on, surface) => {
    const kit = install(on, { changed: 3, ahead: 2 })

    kit.world.plugin.onlineHead = ONLINE_HEAD
    await start($, kit)

    const roomy = await bandOn($, surface, width(surface, 67))

    expect(await buttonsOn(roomy)).toEqual(['Go commit \u00b7 3', 'Push \u00b7 2', 'Update plugin \u00b7 1', '\u22ee'])
    await roomy.unmount()

    const tighter = await bandOn($, surface, width(surface, 61))

    expect(await buttonsOn(tighter)).toEqual(['Push \u00b7 2', 'Update plugin \u00b7 1', '\u22ee'])
    await tighter.unmount()

    const ui = await bandOn($, surface, width(surface, 60))

    expect(await wordsOn(ui)).toBe('site-web | 3 to commit')
    expect(await buttonsOn(ui)).toEqual(['Push \u00b7 2', '\u22ee'])
    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).toContain('Update plugin \u00b7 1')
    await ui.press({ key: 'update-plugin' })
    expect(gitRuns(kit.world, 'pull')).toHaveLength(0)
    expect(await buttonsOn(ui)).toEqual(['Cancel', 'Update'])
    await ui.unmount()
  })

  onEachSurface('lets the words be cut before anything else gives way', async ($, on, surface) => {
    const kit = install(on, { changed: 3, ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface, width(surface, 40))
    const words = await ui.find({ type: 'Text', text: '3 to commit' })

    expect(words?.props.wrap).toBe('truncate-end')
    await ui.unmount()
  })

  // The row is planned in cells and drawn in pixels, so the surface may find
  // it wider than the plan said: the answers were once drawn under the dot
  // and the ring (owner, 2026-11-16). The far end drops onto a second line
  // then, and the surface decides that, not the plan.
  onEachSurface('breaks onto a second line where the surface finds it too wide', async ($, on, surface) => {
    const kit = install(on, { changed: 3, ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await ui.drawn()).toMatchObject({ type: 'Box', props: { flexWrap: 'wrap' } })
    await ui.unmount()
  })

  // Wrapping comes before shrinking: a row that wrapped would never cut its
  // words. So the row whose words the layout is cutting stays on one line.
  onEachSurface('stays on one line while the layout cuts its words', async ($, on, surface) => {
    const kit = install(on, { changed: 3, ahead: 2 })

    await start($, kit)

    const cut = await bandOn($, surface, width(surface, 36))

    expect(await wordsOn(cut)).toBe('site-web | 3 to commit')
    expect(await cut.drawn()).toMatchObject({ type: 'Box', props: { flexWrap: 'nowrap' } })
    await cut.unmount()

    // One cell fewer and the words are left out: nothing is being cut, and
    // the row may break again.
    const none = await bandOn($, surface, width(surface, 35))

    expect(await wordsOn(none)).toBe('site-web')
    expect(await none.drawn()).toMatchObject({ type: 'Box', props: { flexWrap: 'wrap' } })
    await none.unmount()
  })

  // The label is 8 cells and Push and More take 19. Beside them the words
  // need their own cell of space and at least 8 cells to say anything.
  onEachSurface('leaves the words out when too few cells are left to read them in', async ($, on, surface) => {
    const kit = install(on, { changed: 3, ahead: 2 })

    await start($, kit)

    const enough = await bandOn($, surface, width(surface, 36))

    expect(await wordsOn(enough)).toBe('site-web | 3 to commit')
    await enough.unmount()

    const tooFew = await bandOn($, surface, width(surface, 35))

    expect(await wordsOn(tooFew)).toBe('site-web')
    expect(await buttonsOn(tooFew)).toEqual(['Push \u00b7 2', '\u22ee'])
    await tooFew.unmount()
  })
})

describe('a new conversation in the same window', () => {
  // /clear, a resume, a compaction or a fork puts another conversation in the
  // window with no session start, and the window's values start empty. The
  // row must not wait for the timer or the next finished turn.
  for (const source of ['clear', 'resume', 'compact', 'fork'] as const) {
    test(`after ${source} the row is gathered again at once`, async ($, on) => {
      const kit = install(on, { changed: 3, ahead: 2 })

      await start($, kit)

      const ui = await bandOn($, 'terminal')

      kit.world.changed = 7
      await $.classic.SessionStart({ source, cwd: kit.world.folder })
      await kit.clock.settle()

      // No turn ended and the clock did not move: the hook alone did it.
      expect(await wordsOn(ui)).toBe('site-web')
      await ui.unmount()
    })
  }

  test('the start of the process itself adds no pass of its own', async ($, on) => {
    const kit = install(on, { changed: 3 })

    await start($, kit)

    const before = kit.world.git.length

    await $.classic.SessionStart({ source: 'startup', cwd: kit.world.folder })
    await kit.clock.settle()
    expect(kit.world.git.length).toBe(before)
  })

  test('in a window nobody looked at it still runs no git', async ($, on) => {
    const kit = install(on, { changed: 3 })

    await open($, kit)
    await $.classic.SessionStart({ source: 'clear', cwd: kit.world.folder })
    await kit.clock.settle()
    expect(kit.world.git).toEqual([])
  })

  test('a push waiting for its OK is not taken away by a compaction', async ($, on) => {
    const kit = install(on, { ahead: 2 })

    await start($, kit)

    const ui = await bandOn($, 'desktop')

    await ui.press({ key: 'push' })
    await $.classic.SessionStart({ source: 'compact', cwd: kit.world.folder })
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toEqual(['Approve', '\u22ee'])
    await ui.unmount()
  })

  // The event above may never reach the plugin: one with more authority can
  // send it on past (owner's picture, 2026-11-22, an account whose security
  // plugin did, as the engine said in the transcript). A look at the row
  // then finds the other conversation by itself.
  const LOOK = {
    hasSurvey: false,
    isWorking: false,
    maxRows: 12,
    bodyColumns: 160,
    scroll: { offset: 0, bodyRows: 12 },
    view: {},
  }
  // A project whose rules carry a mode, and the words that switch it on.
  const MODES = ['### `Go commit`', '### `FAST MODE` (also `FAST ON`)', '### `Go conversation`'].join('\n')
  const said = (text: string) => ({ text, wait: false, origin: { kind: 'composer' as const } })

  test('another conversation nobody announced is found by the next look', async ($, on) => {
    const kit = install(on, { files: { 'D:/Work/Site/CLAUDE.md': MODES }, changed: 3 })

    await start($, kit)

    const ui = await bandOn($, 'desktop')

    await $.prompt.submit(said('Go conversation'))
    await kit.clock.settle()
    expect(await buttonsOn(ui)).toContain('Conversations off')

    // Another conversation takes the window, and no event says so.
    kit.world.chat = 'chat-2'
    kit.world.changed = 7
    await ui.redraw(LOOK)
    await kit.clock.settle()

    // No turn ended and the clock did not move: the look alone did it. The
    // files are counted again, and the last conversation's mode stayed behind.
    const buttons = await buttonsOn(ui)

    expect(buttons.some(label => label.startsWith('Go commit \u00b7 7'))).toBe(true)
    expect(buttons).toContain('Fast mode')
    expect(buttons).not.toContain('Conversations off')
    await ui.unmount()
  })

  test('a look at the same conversation begins nothing again', async ($, on) => {
    const kit = install(on, { files: { 'D:/Work/Site/CLAUDE.md': MODES }, changed: 3 })

    await start($, kit)

    const ui = await bandOn($, 'desktop')

    await $.prompt.submit(said('Go conversation'))
    await kit.clock.settle()

    const before = kit.world.git.length

    await ui.redraw(LOOK)
    await kit.clock.settle()
    expect(kit.world.git.length).toBe(before)
    expect(await buttonsOn(ui)).toContain('Conversations off')
    await ui.unmount()
  })

  test('the other conversation is found once, however often the row is looked at', async ($, on) => {
    const kit = install(on, { changed: 3 })

    await start($, kit)

    const ui = await bandOn($, 'desktop')

    kit.world.chat = 'chat-2'
    await ui.redraw(LOOK)
    await kit.clock.settle()

    const after = kit.world.git.length

    await ui.redraw(LOOK)
    await ui.redraw(LOOK)
    await kit.clock.settle()
    expect(kit.world.git.length).toBe(after)
    await ui.unmount()
  })
})

describe('a write Claude Code refuses for a moment', () => {
  // A stored value cannot be written in the moment in which a row is being
  // drawn. The band waits a little and tries again.
  onEachSurface('is tried again and lands', async ($, on, surface) => {
    const kit = install(on, { changed: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    kit.world.refusals = 2

    const pressing = ui.press({ key: 'more' })

    await kit.clock.advance(30)
    await kit.clock.advance(30)
    await pressing
    expect(await buttonsOn(ui)).toContain('X')
    expect(kit.world.refusals).toBe(0)
    await ui.unmount()
  })

  onEachSurface('is given up after a few tries, and the next press works again', async ($, on, surface) => {
    const kit = install(on, { changed: 2 })

    await start($, kit)

    const ui = await bandOn($, surface)

    kit.world.refusals = 5

    const pressing = ui.press({ key: 'more' })

    await kit.clock.advance(200)
    await pressing
    expect(await buttonsOn(ui)).toEqual(['Go commit \u00b7 2', '\u22ee'])
    expect(kit.world.logs.some(line => line.includes('opening More failed'))).toBe(true)

    await ui.press({ key: 'more' })
    expect(await buttonsOn(ui)).toContain('X')
    await ui.unmount()
  })

  onEachSurface('a busy mark that could not be cleared is put right by the next pass', async ($, on, surface) => {
    const kit = install(on, { ahead: 2, push: { code: 0, err: '', delayMs: 1_000 } })

    await start($, kit)

    const ui = await bandOn($, surface)

    await ui.press({ key: 'push' })
    await answerYes(kit, ui, 'confirm-push')
    expect((await ui.find({ key: 'push' }))?.props.label).toBe('Pushing...')

    // The push ends, and every try to clear its mark is refused.
    kit.world.refusals = 5
    await kit.clock.advance(1_000)
    await kit.clock.advance(200)
    expect(kit.world.toasts).toEqual(['Pushed 2 commits'])
    expect(kit.world.logs.some(line => line.includes('clearing the busy mark failed'))).toBe(true)

    // The pass that follows a push writes what is really running: nothing.
    expect(await buttonsOn(ui)).toEqual(['\u22ee'])
    await ui.unmount()
  })

  test('a pass whose write was refused lands on the retry', async ($, on) => {
    const kit = install(on, { changed: 2 })

    await start($, kit)

    const ui = await bandOn($, 'terminal')

    kit.world.changed = 4
    kit.world.refusals = 1
    await endTurn($, kit)
    expect(await buttonsOn(ui)).toContain('Go commit \u00b7 2')

    await kit.clock.advance(30)
    expect(await buttonsOn(ui)).toContain('Go commit \u00b7 4')
    await ui.unmount()
  })
})

describe('good manners', () => {
  onEachSurface('yields the band to a survey', async ($, on, surface) => {
    const kit = install(on, { changed: 3 })

    await start($, kit)

    const ui = await bandOn($, surface, 160, true)

    expect(await ui.drawn()).toEqual({ type: 'engine', ref: 0 })
    await ui.unmount()
  })

  onEachSurface('keeps what another mod draws in the band, above its own row', async ($, on, surface) => {
    const kit = install(on, { changed: 3, beneath: { type: 'Text', children: ['another mod'] } })

    await start($, kit)

    const ui = await bandOn($, surface)

    expect(await wordsOn(ui)).toBe('another mod | site-web')
    await ui.unmount()
  })

  onEachSurface('draws nothing before the session has started', async ($, on, surface) => {
    const kit = install(on)

    const ui = await bandOn($, surface)

    expect(await ui.drawn()).toEqual({ type: 'engine', ref: 0 })

    // The look came first and the start after it: the row still fills in.
    await open($, kit)
    expect(await wordsOn(ui)).toBe('site-web | All committed')
    await ui.unmount()
  })

  test('the session starts and a turn ends unchanged even when everything fails', async ($, on) => {
    const kit = install(on, {
      silent: ['rev-parse', 'status', 'ls-remote', 'symbolic-ref', 'config'],
      files: {},
    })

    expect(await $.session.start({ cwd: kit.world.folder, surface: 'terminal', isInteractive: true })).toEqual({
      cwd: kit.world.folder,
    })
    await kit.clock.settle()
    expect(
      await $.turn.complete({
        answer: 'Done.',
        durationMs: 10,
        isAborted: false,
        turnId: 'turn-9',
        reason: 'answer',
      }),
    ).toMatchObject({ text: 'Done.' })
    expect(await $.classic.SessionStart({ source: 'clear', cwd: kit.world.folder })).toEqual({})
    await kit.clock.settle()

    const ui = await bandOn($, 'terminal')

    await kit.clock.settle()
    // With git silent the row still names the folder, and nothing else.
    expect(await wordsOn(ui)).toBe('Site')
    await ui.unmount()
  })

  onEachSurface('writes no long dash anywhere on screen', async ($, on, surface) => {
    const kit = install(on, {
      changed: 3,
      ahead: 2,
      push: { code: 1, err: 'error: something odd happened', delayMs: 0 },
    })

    kit.world.plugin.onlineHead = ONLINE_HEAD
    await start($, kit)

    const seen: string[] = []

    for (const columns of [200, 70, 30]) {
      const ui = await bandOn($, surface, columns)

      seen.push(await wordsOn(ui), ...(await buttonsOn(ui)))
      await ui.unmount()
    }

    const ui = await bandOn($, surface)

    await ui.press({ key: 'push' })
    seen.push(await wordsOn(ui), ...(await buttonsOn(ui)))
    await answerYes(kit, ui, 'confirm-push')
    await ui.press({ key: 'update-plugin' })
    seen.push(await wordsOn(ui), ...(await buttonsOn(ui)))
    await ui.press({ key: 'cancel' })
    await ui.press({ key: 'more' })
    seen.push(await wordsOn(ui), ...(await buttonsOn(ui)))
    await ui.press({ key: 'cancel' })

    // The words for a project that is pushed from the git app, and its toast.
    kit.world.present = ['D:/Work/Site/.git/hooks/pre-push']
    await ui.press({ key: 'push' })
    await endTurn($, kit)
    seen.push(await wordsOn(ui))
    seen.push(...kit.world.toasts)
    expect(kit.world.toasts).toEqual([
      'Push did not go through: git reported a problem. Nothing changed.',
      'This project has push steps of its own. Push it from your git app.',
    ])

    for (const text of seen) {
      expect(text).not.toMatch(/[\u2012\u2013\u2014\u2015]|--/)
    }

    await ui.unmount()
  })
})
