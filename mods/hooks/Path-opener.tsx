// Path-opener.tsx: buttons under a reply that gives a path, that open the file
// and its folder.
//
// WHY. A web address in a reply gets a link under its copy box, and the
// desktop app sends it to the browser. A path does not: the app sends only
// web links out, and a link to a file opens its own panel (tried live
// 2026-12-08, read in the app's code 2026-12-26). So the owner copied each
// path and pasted it into the browser or into a window of files, and for a
// program he wants the folder it sits in without running it (owner,
// 2026-12-26, two asks).
//
// WHAT IT DOES. Where a reply holds a copy box with one path to something
// that is on this disk, its buttons stand under the reply: a page opens in the
// browser, a file in its own program, a program runs, a folder opens, and
// every file has its folder beside it. A folder the reply gives a box of its
// own is not offered twice. With more than one file, each row says its name.
//
// WHY UNDER THE REPLY AND NOT UNDER THE BOX. They stood right under the box
// at first, with the reply cut there and each piece drawn by Claude Code. The
// desktop app drew the first piece alone, so every word after the first box
// was gone from the screen, in every project, for half a day (owner,
// 2026-12-26). The documentation shows Claude Code's drawing placed once,
// with a mod's elements before or after it, and nothing more. So the reply is
// drawn whole, exactly as it came, and nothing here may cut or rewrite it.
//
// WHAT IT LEAVES ALONE. A box of several lines (code, a list), a path in a
// sentence, a path that is not there, and a path to another computer
// (\\server\share): asking for one of those sends this computer's sign-in to
// that server. A script gets its folder alone: opening one can run it, which
// is not what its button would say. Anything that fails draws the reply as it
// came.

import type { EngineInterface, On } from 'claude-code'

const OPEN_MS = 15_000
const LONG_TOAST_MS = 8_000

// The gap between the reply and its buttons (owner, 2026-12-26: 10 pixels, they
// stood stuck together). A margin comes in whole cells and an empty drawing
// is drawn with no size, so it is one transparent rectangle, as the row above
// the message box does it. The terminal has no pictures and keeps none.
const GAP_PIXELS = 10
const GAP_SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="${GAP_PIXELS}" viewBox="0 0 8 ${GAP_PIXELS}">` +
  `<rect width="8" height="${GAP_PIXELS}" fill="#000000" fill-opacity="0"/>` +
  '</svg>'

const PAGE = /\.html?$/i
const PROGRAM = /\.(?:exe|msi)$/i
const SCRIPT =
  /\.(?:appref-ms|application|bat|chm|cmd|com|command|cpl|desktop|hta|jar|jse?|lnk|msc|pif|ps1|psm1|pyw?|reg|scr|sh|url|vb[es]?|ws[cfh]?)$/i

// A path on a disk of this computer: a drive or a root, and no character a
// name cannot hold.
const PATH = /^(?:[A-Za-z]:[\\/]|\/(?!\/))[^\u0000-\u001f"<>|?*]*$/
const WINDOWS_PATH = /^[A-Za-z]:/
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})([^`]*)$/
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})\s*$/

/** The paths a reply gives, each alone in a copy box, in order and once. */
export function pathsIn(text: string): string[] {
  const paths: string[] = []
  let held: string[] = []
  let mark: string | null = null

  for (const line of text.split(/\r?\n/)) {
    if (mark === null) {
      mark = FENCE_OPEN.exec(line)?.[1] ?? null
      held = []
      continue
    }

    const closing = FENCE_CLOSE.exec(line)?.[1]

    if (closing === undefined || closing[0] !== mark[0] || closing.length < mark.length) {
      held.push(line.trim())
      continue
    }

    const [path = '', ...others] = held.filter(one => one !== '')

    mark = null

    if (others.length === 0 && PATH.test(path) && !paths.some(one => plain(one) === plain(path))) {
      paths.push(path)
    }
  }

  return paths
}

/** The folder a path sits in, a drive or a root kept whole. */
export function folderOf(path: string): string {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  const folder = path.slice(0, cut)

  return folder === '' || /^[A-Za-z]:$/.test(folder) ? path.slice(0, cut + 1) : folder
}

// One spelling for one place, to tell whether two boxes name the same folder.
const plain = (path: string): string => {
  const one = path.replace(/\\/g, '/').replace(/(.)\/+$/, '$1')

  return WINDOWS_PATH.test(path) ? one.toLowerCase() : one
}

type Opening = { label: string; path: string }

/** What a press can open for one path, `kind` as the disk names it. */
export function openingsOf(path: string, kind: string): Opening[] {
  if (kind === 'dir') {
    return [{ label: 'Open the folder', path }]
  }

  const folder = folderOf(path)
  const label = SCRIPT.test(path)
    ? null
    : PAGE.test(path)
      ? 'Open in the browser'
      : PROGRAM.test(path)
        ? 'Run the file'
        : 'Open the file'

  return [
    ...(label === null ? [] : [{ label, path }]),
    { label: 'Open the folder', path: folder },
  ]
}

type Opener = { argv: string[]; env?: Record<string, string> }

// On Windows, Explorer opens everything: a page in the default browser, a
// file in its program, a folder in a window. What it opens belongs to Windows
// and not to Claude, so it outlives this app. It is started through
// PowerShell because a mod's programs start hidden, and an Explorer started
// hidden opens its folder in a window nobody can see (the owner's first five
// presses, 2026-12-26); Start-Process asks for a normal window. The path
// travels beside the command and not in it, so nothing in a name is read as
// something else. Tried live and dropped: rundll32 opened nothing for a name
// with %, # or Hebrew letters and reported success, and Invoke-Item started a
// program inside Claude's own surroundings. Explorer reads backslashes alone,
// and says nothing about a missing path, so it is looked for just before.
function openersOf(path: string): Opener[] {
  return WINDOWS_PATH.test(path)
    ? [
        {
          argv: [
            'powershell.exe',
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            "Start-Process -FilePath explorer.exe -ArgumentList ('\"' + $env:PATH_TO_OPEN + '\"') -ErrorAction Stop",
          ],
          env: { PATH_TO_OPEN: path.replace(/\//g, '\\') },
        },
      ]
    : [{ argv: ['xdg-open', path] }, { argv: ['open', path] }]
}

async function openPath($: EngineInterface, path: string): Promise<void> {
  if (await $.fs.exists(path).catch(() => false)) {
    for (const { argv, env } of openersOf(path)) {
      try {
        const { exitCode } = await $.process.run(argv, { timeoutMs: OPEN_MS, ...(env === undefined ? {} : { env }) })

        if (exitCode === 0) {
          return
        }
      } catch {
        // Not on this computer: the next one is tried.
      }
    }
  }

  $.ui.toast('Could not open it. Copy the path from the box instead.', { timeoutMs: LONG_TOAST_MS })
}

const nameOf = (path: string): string => path.split(/[\\/]/).filter(one => one !== '').at(-1) ?? path

export function registerPathOpener(on: On): void {
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const reply = await next(e)
    const paths = pathsIn(e.props.text)

    if (paths.length === 0) {
      return reply
    }

    const found = (
      await Promise.all(
        paths.map(path => $.fs.stat(path).then(({ kind }) => ({ path, kind: kind as string }), () => null)),
      )
    ).filter(one => one !== null)
    // A folder is a row of its own only when no file's row opens it already.
    const beside = new Set(found.filter(one => one.kind !== 'dir').map(one => plain(folderOf(one.path))))
    const rows = found.filter(one => one.kind !== 'dir' || !beside.has(plain(one.path)))

    if (rows.length === 0) {
      return reply
    }

    const table = $.ui.resolve(e)
    const { Box, Button, Text } = table
    const Svg = e.surface !== 'terminal' && 'Svg' in table ? table.Svg : undefined

    return (
      <Box flexDirection="column">
        {reply}
        {rows.flatMap(({ path, kind }, at) => [
          ...(Svg === undefined ? [] : [<Svg source={GAP_SVG} alt="Gap" width={8} height={GAP_PIXELS} />]),
          <Box flexDirection="row" flexWrap="wrap" alignItems="center" gap={1}>
            {openingsOf(path, kind).map((opening, one) => (
              <Button
                key={`open-${at}-${one}`}
                label={opening.label}
                onPress={() => {
                  void openPath($, opening.path)
                }}
              />
            ))}
            {rows.length > 1 && <Text>{nameOf(path)}</Text>}
          </Box>,
        ])}
      </Box>
    )
  })
}
