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
// box of its own, the folder's button stands there and not twice.
//
// HOW A REPLY IS CUT. The desktop app has one place in a drawing for its own
// piece of a reply and fills it with the first it meets: a second one, and
// all its words, are never drawn (read in its code 2026-12-26, after half a
// day of replies ending at their first box). So exactly one piece is the
// app's own and the others are Markdown elements, which the app draws in the
// same type and sizes. A Markdown piece cannot open a link to a place in the
// app, holds 10,000 characters at most, and starts at the edge where a
// reply's words sit 4 pixels in. So the app's place goes to the piece that
// needs it, the 4 pixels are added, and a reply that cannot be cut without a
// loss is drawn whole, its buttons after it, as on every other surface.
//
// WHAT CUTTING COSTS. The app takes its own piece for the reply's text, so
// its copy button and its search see that piece alone.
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
// The app's own gaps between the parts of a reply, at its 15-pixel type: 11
// before a paragraph or a box, 23 before a divider or a heading.
const FLOW_PIXELS = 11
const BREAK_PIXELS = 23
const INDENT_PIXELS = 4
const spacer = (width: number, height: number): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
  `<rect width="${width}" height="${height}" fill="#000000" fill-opacity="0"/>` +
  '</svg>'

const MARKDOWN_MAX = 10_000
// What a Markdown piece would lose: a link to a place in the app, a diagram.
const APP_LINK = /\]\((?!https?:)[^)\s]+/g
const APP_DRAWING = /^ {0,3}(?:`{3,}|~{3,})\s*mermaid\b/m
// A path in backticks, which the app's own piece makes pressable.
const PATH_WORD = /`(?:[A-Za-z]:[\\/]|[\w.-]+\/)[^`\n]*`/g
const OPENS_ON_BREAK = /^\s*(?:-{3,}|\*{3,}|#{1,6}\s)/
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/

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

/** A piece of a reply: its words, then the copy box that closes it. */
export type ReplyPiece = { words: string; box: string; path: string | null }

/** The reply cut after each copy box that holds one path and nothing else. */
export function piecesOf(text: string): ReplyPiece[] {
  const lines = text.split(/\r?\n/)
  const pieces: ReplyPiece[] = []
  let from = 0
  let open: { mark: string; at: number } | null = null

  for (const [at, line] of lines.entries()) {
    if (open === null) {
      const mark = FENCE_OPEN.exec(line)?.[1]

      open = mark === undefined ? null : { mark, at }
      continue
    }

    const closing = FENCE_CLOSE.exec(line)?.[1]

    if (closing === undefined || closing[0] !== open.mark[0] || closing.length < open.mark.length) {
      continue
    }

    const [path = '', ...others] = lines
      .slice(open.at + 1, at)
      .map(one => one.trim())
      .filter(one => one !== '')

    if (others.length === 0 && PATH.test(path)) {
      pieces.push({
        words: lines.slice(from, open.at).join('\n'),
        box: lines.slice(open.at, at + 1).join('\n'),
        path,
      })
      from = at + 1
    }

    open = null
  }

  const rest = lines.slice(from).join('\n')

  if (rest.trim() !== '' || pieces.length === 0) {
    pieces.push({ words: rest, box: '', path: null })
  }

  return pieces
}

const textOf = ({ words, box }: ReplyPiece): string => [words, box].filter(one => one !== '').join('\n')

/**
 * Which piece the app itself draws, or null when the reply cannot be cut: the
 * one a Markdown piece would harm, else the one with the most paths in its
 * words, else the longest.
 */
export function appPieceOf(pieces: readonly ReplyPiece[]): number | null {
  const texts = pieces.map(textOf)
  const inWords = texts.map(text => text.replace(/^ {0,3}(`{3,}|~{3,})[\s\S]*?^ {0,3}\1.*$/gm, ''))
  const bound = texts.flatMap((text, at) =>
    text.length > MARKDOWN_MAX ||
    CONTROL.test(text) ||
    APP_DRAWING.test(text) ||
    ((inWords[at] ?? '').replace(/`[^`\n]*`/g, '').match(APP_LINK) ?? []).length > 0
      ? [at]
      : [],
  )

  if (bound.length > 1) {
    return null
  }

  const weight = (at: number): number =>
    ((inWords[at] ?? '').match(PATH_WORD) ?? []).length * MARKDOWN_MAX * 10 + (texts[at] ?? '').length

  return bound[0] ?? texts.reduce((best, _text, at) => (weight(at) > weight(best) ? at : best), 0)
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
    const cut = piecesOf(e.props.text)

    if (cut.every(piece => piece.path === null)) {
      return next(e)
    }

    const kinds = new Map<string, string>()

    await Promise.all(
      cut.map(({ path }) =>
        path === null
          ? null
          : $.fs.stat(path).then(
              ({ kind }) => void kinds.set(path, kind),
              () => null,
            ),
      ),
    )

    if (kinds.size === 0) {
      return next(e)
    }

    const table = $.ui.resolve(e)
    const { Box, Button, Text } = table
    const buttonsOf = (openings: Opening[], at: number, name = ''): RenderElement => (
      <Box flexDirection="row" flexWrap="wrap" alignItems="center" gap={1}>
        {openings.map(({ label, path }, one) => (
          <Button
            key={`open-${at}-${one}`}
            label={label}
            onPress={() => {
              void openPath($, path)
            }}
          />
        ))}
        {name !== '' && <Text>{name}</Text>}
      </Box>
    )

    if (e.surface === 'desktop') {
      const { Markdown, Svg } = $.ui.resolve(e)
      // A box whose path is not there is joined to what follows it.
      const pieces: ReplyPiece[] = []
      let waiting = ''

      for (const piece of cut) {
        const words = [waiting, piece.words].filter(one => one !== '').join('\n')

        if (piece.path !== null && !kinds.has(piece.path)) {
          waiting = textOf({ ...piece, words })
          continue
        }

        pieces.push({ ...piece, words })
        waiting = ''
      }

      if (waiting !== '') {
        pieces.push({ words: waiting, box: '', path: null })
      }

      const app = appPieceOf(pieces)

      if (app !== null) {
        const boxed = new Set([...kinds].flatMap(([path, kind]) => (kind === 'dir' ? [plain(path)] : [])))
        const gap = (height: number): RenderElement => (
          <Svg source={spacer(8, height)} alt="Gap" width={8} height={height} />
        )
        const drawn: RenderElement[] = []

        for (const [at, piece] of pieces.entries()) {
          if (at > 0) {
            drawn.push(gap(OPENS_ON_BREAK.test(textOf(piece)) ? BREAK_PIXELS : FLOW_PIXELS))
          }

          if (at === app) {
            drawn.push(await next({ ...e, props: { ...e.props, text: textOf(piece) } }))
          } else {
            const hasWords = piece.words.trim() !== ''

            if (hasWords) {
              drawn.push(
                <Box flexDirection="row">
                  <Svg source={spacer(INDENT_PIXELS, 8)} alt="Indent" width={INDENT_PIXELS} height={8} />
                  <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
                    <Markdown text={piece.words} />
                  </Box>
                </Box>,
              )
            }

            if (piece.box !== '') {
              if (hasWords) {
                drawn.push(gap(FLOW_PIXELS))
              }

              drawn.push(<Markdown text={piece.box} />)
            }
          }

          if (piece.path !== null) {
            const openings = openingsOf(piece.path, kinds.get(piece.path) ?? '').filter(
              ({ path }) => path === piece.path || !boxed.has(plain(path)),
            )

            if (openings.length > 0) {
              drawn.push(gap(GAP_PIXELS), buttonsOf(openings, at))
            }
          }
        }

        return <Box flexDirection="column">{drawn}</Box>
      }
    }

    // The reply whole, and a row for each file after it, named when there are
    // several. A folder already beside its file is no row of its own.
    const found = [...kinds]
    const beside = new Set(found.flatMap(([path, kind]) => (kind === 'dir' ? [] : [plain(folderOf(path))])))
    const rows = found.filter(([path, kind]) => kind !== 'dir' || !beside.has(plain(path)))

    return (
      <Box flexDirection="column">
        {await next(e)}
        {rows.flatMap(([path, kind], at) => [
          ...(e.surface !== 'terminal' && 'Svg' in table
            ? [<table.Svg source={spacer(8, GAP_PIXELS)} alt="Gap" width={8} height={GAP_PIXELS} />]
            : []),
          buttonsOf(openingsOf(path, kind), at, rows.length > 1 ? nameOf(path) : ''),
        ])}
      </Box>
    )
  })
}
