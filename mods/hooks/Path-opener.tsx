// Path-opener.tsx: buttons under a path, that open the file and its folder.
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
// that is on this disk, its buttons stand right under that box: a page opens
// in the browser, a file in its own program, a program runs, a folder opens,
// and every file has its folder beside it. When the reply gives that folder a
// box of its own, the folder's button stands there and not twice. The reply
// is split after the box and each piece is drawn by Claude Code itself, so it
// looks as it always did, and the stored message is not touched.
//
// WHAT IT LEAVES ALONE. A box of several lines (code, a list), a path in a
// sentence, a path that is not there, and a path to another computer
// (\\server\share): asking for one of those sends this computer's sign-in to
// that server. A script gets its folder alone: opening one can run it, which
// is not what its button would say. Anything that fails draws the reply as it
// came.

import type { EngineInterface, On, RenderElement } from 'claude-code'

const OPEN_MS = 15_000
const LONG_TOAST_MS = 8_000

// The gap between the box and its buttons (owner, 2026-12-26: 10 pixels, they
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

/** A piece of a reply, and the path its closing copy box holds. */
export type ReplyPiece = { text: string; path: string | null }

/** The reply cut after each copy box that holds one path and nothing else. */
export function piecesOf(text: string): ReplyPiece[] {
  const lines = text.split('\n')
  const pieces: ReplyPiece[] = []
  let from = 0
  let open: { mark: string; at: number } | null = null

  for (let at = 0; at < lines.length; at += 1) {
    const line = (lines[at] ?? '').replace(/\r$/, '')

    if (open === null) {
      const mark = FENCE_OPEN.exec(line)?.[1]

      if (mark !== undefined) {
        open = { mark, at }
      }

      continue
    }

    const closing = FENCE_CLOSE.exec(line)?.[1]

    if (closing === undefined || closing[0] !== open.mark[0] || closing.length < open.mark.length) {
      continue
    }

    const held = lines.slice(open.at + 1, at).map(one => one.trim()).filter(one => one !== '')
    const path = held.length === 1 ? (held[0] ?? '') : ''

    open = null

    if (PATH.test(path)) {
      pieces.push({ text: lines.slice(from, at + 1).join('\n'), path })
      from = at + 1
    }
  }

  const rest = lines.slice(from).join('\n')

  if (rest.trim() !== '' || pieces.length === 0) {
    pieces.push({ text: rest, path: null })
  }

  return pieces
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
export function openingsOf(path: string, kind: string, boxed: ReadonlySet<string>): Opening[] {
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
    ...(boxed.has(plain(folder)) ? [] : [{ label: 'Open the folder', path: folder }]),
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

export function registerPathOpener(on: On): void {
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const pieces = piecesOf(e.props.text)

    if (pieces.every(piece => piece.path === null)) {
      return next(e)
    }

    const kinds = await Promise.all(
      pieces.map(({ path }) =>
        path === null ? null : $.fs.stat(path).then(({ kind }) => kind as string, () => null),
      ),
    )
    const boxed = new Set(pieces.flatMap(({ path }, at) => (path !== null && kinds[at] === 'dir' ? [plain(path)] : [])))
    const table = $.ui.resolve(e)
    const { Box, Button } = table
    const Svg = e.surface !== 'terminal' && 'Svg' in table ? table.Svg : undefined
    const drawn: RenderElement[] = []
    let waiting: string | null = null
    let hasButtons = false

    // A piece with nothing to open is drawn with what follows it.
    for (const [at, piece] of pieces.entries()) {
      const kind = kinds[at] ?? null
      const openings = piece.path === null || kind === null ? [] : openingsOf(piece.path, kind, boxed)

      waiting = waiting === null ? piece.text : `${waiting}\n${piece.text}`

      if (openings.length === 0 && at < pieces.length - 1) {
        continue
      }

      drawn.push(
        await next({
          ...e,
          props: { ...e.props, text: waiting, isFirstOfReply: drawn.length === 0 && e.props.isFirstOfReply },
        }),
      )
      waiting = null

      if (openings.length > 0) {
        hasButtons = true
        if (Svg !== undefined) {
          drawn.push(<Svg source={GAP_SVG} alt="Gap" width={8} height={GAP_PIXELS} />)
        }
        drawn.push(
          <Box flexDirection="row" flexWrap="wrap" gap={1}>
            {openings.map(({ label, path }, one) => (
              <Button
                key={`open-${at}-${one}`}
                label={label}
                onPress={() => {
                  void openPath($, path)
                }}
              />
            ))}
          </Box>,
        )
      }
    }

    return hasButtons ? <Box flexDirection="column">{drawn}</Box> : next(e)
  })
}
