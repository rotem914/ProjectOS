// Path-opener.test.ts - tests for the buttons under a path
// (hooks/Path-opener.tsx).
//
// Run with the engine itself, from anywhere:
//
//   claude plugin test <the plugin folder>
//
// Two layers: reading a reply and a path is pure and called directly, then
// the buttons are drawn and pressed through the engine, with a disk and the
// computer's programs standing in beneath the plugin.
import type { On, RenderElement } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { folderOf, openingsOf, pathsIn } from '../hooks/Path-opener'

const PAGE = 'J:\\Projects\\Lasso Master\\wave-test\\index.html'
const FOLDER = 'J:\\Projects\\Lasso Master\\wave-test'
const APP = 'C:\\2\\rotem.exe'
const box = (...lines: string[]): string => ['```', ...lines, '```'].join('\n')
const REPLY = `Twenty animations are ready.\n\n${box(PAGE)}\n\nMine is 19.\n\n1) Say the number you like.`

describe('the paths a reply gives', () => {
  test('each box with one path counts, in order and once', () => {
    expect(pathsIn(REPLY)).toEqual([PAGE])
    expect(pathsIn(`${box(APP)}\n\nand\n\n${box('/Users/dana/site')}\n\n${box('c:/2/ROTEM.exe')}`)).toEqual([APP, '/Users/dana/site'])
  })

  test('a named box, a tilde box and Windows line ends are read too', () => {
    expect(pathsIn(`\`\`\`text\n${PAGE}\n\`\`\``)).toEqual([PAGE])
    expect(pathsIn(`~~~\n${PAGE}\n~~~`)).toEqual([PAGE])
    expect(pathsIn(REPLY.replace(/\n/g, '\r\n'))).toEqual([PAGE])
  })

  for (const [what, text] of [
    ['a path in a sentence', `Open ${PAGE} now.`],
    ['a box of several lines', box(PAGE, PAGE)],
    ['a web address', box('https://example.com/index.html')],
    ['another computer', box('\\\\server\\share\\index.html')],
    ['another computer, with slashes', box('//server/share/index.html')],
    ['a path from the project', box('wave-test/index.html')],
    ['a command', box(`start "" "${PAGE}"`)],
    ['a box still being written', `\`\`\`\n${PAGE}`],
    ['a path inside a longer box', `\`\`\`\`\n\`\`\`\n${PAGE}\n\`\`\`\n\`\`\`\``],
  ] as const) {
    test(`${what} is left alone`, () => {
      expect(pathsIn(text)).toEqual([])
    })
  }
})

describe('what a press can open', () => {
  const labels = (path: string, kind = 'file') => openingsOf(path, kind).map(one => one.label)

  test('the folder of a path, a drive and a root kept whole', () => {
    expect(folderOf(PAGE)).toBe(FOLDER)
    expect(folderOf(APP)).toBe('C:\\2')
    expect(folderOf('C:\\a.exe')).toBe('C:\\')
    expect(folderOf('/a.txt')).toBe('/')
    expect(folderOf('/Users/dana/a.txt')).toBe('/Users/dana')
  })

  test('each kind is named by what the press does', () => {
    expect(labels(PAGE)).toEqual(['Open in the browser', 'Open the folder'])
    expect(labels(APP)).toEqual(['Run the file', 'Open the folder'])
    expect(labels('C:\\notes.md')).toEqual(['Open the file', 'Open the folder'])
    expect(labels(FOLDER, 'dir')).toEqual(['Open the folder'])
  })

  test('a script offers its folder alone, since opening one can run it', () => {
    for (const name of ['a.bat', 'a.CMD', 'a.js', 'a.vbs', 'a.ps1', 'a.py', 'a.reg', 'a.lnk', 'a.sh']) {
      expect(labels(`C:\\${name}`), name).toEqual(['Open the folder'])
    }
    expect(labels('C:\\a.json')).toEqual(['Open the file', 'Open the folder'])
  })
})

type Disk = Record<string, 'file' | 'dir'>

const world = (on: On, disk: Disk, code: (program: string) => number | null = () => 0) => {
  // The program, and the path handed to it beside its command.
  const runs: Array<{ argv: readonly string[]; path: string | undefined }> = []
  const toasts: string[] = []
  const texts: Array<{ text: string; isFirst: boolean }> = []
  // The engine resolves a path for the computer it runs on.
  const spell = (path: string): string => path.replace(/\\/g, '/').replace(/^[A-Za-z]:(?=\/Users)/, '')
  const at = (path: string) => Object.entries(disk).find(([one]) => spell(one) === spell(path))?.[1]

  mock.clock(on)
  on('fs.exists', (_, e) => ({ value: at(e.path) !== undefined }))
  on('fs.stat', (_, e) => {
    const kind = at(e.path)

    return kind === undefined ? { deny: 'not there' } : { value: { kind, size: 1, mtimeMs: 0, isLink: false } }
  })
  on('process.run', (_, e) => {
    runs.push({ argv: e.argv, path: e.init?.env?.PATH_TO_OPEN })
    const exitCode = code(e.argv[0] ?? '')

    return exitCode === null
      ? { deny: 'no such program' }
      : { value: { exitCode, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('ui.toast', (_, e) => {
    toasts.push(e.text)

    return { value: undefined }
  })
  // What Claude Code draws itself: a number for each piece it was handed.
  on('ui.render', { component: 'AssistantMessage' }, (_, e): RenderElement => {
    texts.push({ text: e.props.text, isFirst: e.props.isFirstOfReply })

    return { type: 'engine', ref: texts.length }
  })

  return { runs, toasts, texts }
}

const SURFACES = ['terminal', 'desktop'] as const
type Surface = (typeof SURFACES)[number]

const replyOn = ($: Engine, surface: Surface, text: string) =>
  $.ui.mount({ plugin: 'project-os', surface, component: 'AssistantMessage', props: { text, isFirstOfReply: true } })

const buttonsOn = async (ui: Awaited<ReturnType<typeof replyOn>>) =>
  (await ui.findAll({ type: 'Button' })).map(one => String(one.props.label))

const onEachSurface = (name: string, body: ($: Engine, on: On, surface: Surface) => Promise<void>): void => {
  for (const surface of SURFACES) test(`${name}, on ${surface}`, ($, on) => body($, on, surface))
}

describe('the buttons, through the engine', () => {
  // The desktop app draws Claude Code's own drawing of a reply once. A second
  // one in the same tree was dropped, and the reply's words with it (owner,
  // 2026-12-26), so the reply is one drawing, whole, whatever it holds.
  onEachSurface('a reply is drawn whole and once, however many boxes it holds', async ($, on, surface) => {
    const { texts } = world(on, { [PAGE]: 'file', [APP]: 'file', [FOLDER]: 'dir' })
    const text = `One.\n\n${box(PAGE)}\n\nTwo.\n\n${box(FOLDER)}\n\nThree.\n\n${box(APP)}\n\n1) Say \`Update rule\` and I write it.`
    const ui = await replyOn($, surface, text)
    const drawn = JSON.stringify(await ui.drawn())

    expect(texts).toEqual([{ text, isFirst: true }])
    expect(drawn.split('"engine"')).toHaveLength(2)
    // One row for each file, named; the folder is already beside its page.
    expect(await buttonsOn(ui)).toEqual(['Open in the browser', 'Open the folder', 'Run the file', 'Open the folder'])
    expect(drawn).toContain('index.html')
    expect(drawn).toContain('rotem.exe')
    await ui.unmount()
  })

  onEachSurface('stand under the reply, and open the page and its folder', async ($, on, surface) => {
    const { runs, toasts, texts } = world(on, { [PAGE]: 'file', [FOLDER]: 'dir' })
    const ui = await replyOn($, surface, REPLY)

    expect(await ui.drawn()).toMatchObject({
      type: 'Box',
      children: [
        { type: 'engine', ref: 1 },
        // Ten pixels between the reply and its buttons, where pictures draw.
        ...(surface === 'desktop' ? [{ type: 'Svg', props: { height: 10 } }] : []),
        { type: 'Box', children: [{ type: 'Button' }, { type: 'Button' }] },
      ],
    })
    expect(texts).toEqual([{ text: REPLY, isFirst: true }])
    expect(await buttonsOn(ui)).toEqual(['Open in the browser', 'Open the folder'])

    await ui.press({ key: 'open-0-0' })
    await ui.press({ key: 'open-0-1' })
    expect(runs.map(run => [run.argv[0], run.path])).toEqual([['powershell.exe', PAGE], ['powershell.exe', FOLDER]])
    // Asks for a window of its own: a mod's programs start hidden. The path
    // is never inside the command.
    expect(runs[1]?.argv.at(-1)).toStartWith('Start-Process -FilePath explorer.exe ')
    expect(runs[1]?.argv.join(' ')).not.toContain('Lasso')
    expect(toasts).toEqual([])
    await ui.unmount()
  })

  onEachSurface('a file and its folder in two boxes make one row', async ($, on, surface) => {
    const { runs } = world(on, { [APP]: 'file', 'C:\\2': 'dir' })
    const ui = await replyOn($, surface, `${box(APP)}\n\n${box('C:/2/')}`)

    expect(await buttonsOn(ui)).toEqual(['Run the file', 'Open the folder'])
    await ui.press({ key: 'open-0-1' })
    expect(runs.map(run => run.path)).toEqual(['C:\\2'])
    await ui.unmount()
  })

  onEachSurface('a reply with no path, or one that is not there, is the app\'s own drawing', async ($, on, surface) => {
    const { runs } = world(on, {})

    for (const text of ['Done.', REPLY]) {
      const ui = await replyOn($, surface, text)

      expect(await ui.drawn()).toMatchObject({ type: 'engine' })
      await ui.unmount()
    }
    expect(runs).toEqual([])
  })

  onEachSurface('of two paths, the one that is there gets its buttons', async ($, on, surface) => {
    const { texts } = world(on, { [PAGE]: 'file' })
    const text = `${box('J:\\gone.html')}\n\nand\n\n${box(PAGE)}`
    const ui = await replyOn($, surface, text)

    expect((await ui.findAll({ type: 'Button' })).map(one => one.key)).toEqual(['open-0-0', 'open-0-1'])
    expect(texts.map(one => one.text)).toEqual([text])
    await ui.unmount()
  })

  test('a file deleted since the reply is said, and nothing is run', async ($, on) => {
    const disk: Disk = { [APP]: 'file' }
    const { runs, toasts } = world(on, disk)
    const ui = await replyOn($, 'desktop', box(APP))

    delete disk[APP]
    await ui.press({ key: 'open-0-0' })
    expect(runs).toEqual([])
    expect(toasts).toEqual(['Could not open it. Copy the path from the box instead.'])
    await ui.unmount()
  })

  test('off Windows the next program is tried, and a failure is said', async ($, on) => {
    const page = '/Users/dana/site/index.html'
    let isBroken = false
    const { runs, toasts } = world(on, { [page]: 'file' }, program => (program === 'xdg-open' ? null : isBroken ? 1 : 0))
    const ui = await replyOn($, 'desktop', box(page))

    await ui.press({ key: 'open-0-0' })
    expect(runs.map(run => run.argv[0])).toEqual(['xdg-open', 'open'])
    expect(toasts).toEqual([])
    isBroken = true
    await ui.press({ key: 'open-0-0' })
    expect(toasts).toHaveLength(1)
    await ui.unmount()
  })
})
