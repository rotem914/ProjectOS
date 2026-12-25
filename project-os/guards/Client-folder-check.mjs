// Client-folder-check.mjs - in an external project, looks at what is IN the
// client's repository when a turn ends, and sends the assistant back when a
// file of ProjectOS's or Claude's own is there on its way to the client.
//
// WHY. The folder guard (Path-guard.mjs, THE CLIENT'S FOLDER) refuses the
// writes it recognises, and it reads commands. A command can be spelled in
// more ways than any reader knows: a review on 2026-12-25 landed a CLAUDE.md
// through a variable, a pipeline, a script that listed a folder. This does
// not read commands. It asks git what is there, so it does not matter how a
// file got in, and it runs before the owner can push, which only the owner
// does.
//
// WHAT COUNTS. A name of ours (ourPart in the folder guard) that the client's
// own history does not carry, in one of two places:
//   waiting  a new or changed file git would commit. A file git ignores
//            cannot reach the client and is left out.
//   in a commit that is not on any remote yet. Moving the file away does not
//            take it out of that commit, so this one is the owner's to hear
//            about before a push.
// With no remote at all there is nothing to compare commits with, and only
// waiting files are looked at.
//
// WHO RUNS IT. The ProjectOS plugin, from its own copy, on Stop and at session
// start (hooks/dispatch.mjs). It hands over, through the environment:
//   CLAUDE_PROJECT_DIR        the project
//   CLIENT_CHECK_STATE        a file outside the project, for what was said
// With the word `list` it prints one line per file found and exits 0.
//
// SAID ONCE. The same list is sent back once, so a file the assistant cannot
// move never traps the turn. Session start says it again while it is there.
//
// FAIL OPEN. No client's folder, no git, no answer in time: exit 0.
//
// Proven by tests/Client-folder-check-tests.mjs in the kit.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clientGitEnv, codeFolderOf, ourNamesAt, ourPart } from './Path-guard.mjs';

const ALLOW = 0;
const SEND_BACK = 2;
const GIT_MS = 10_000;
const SHOWN = 20;

function git(cwd, args) {
  const ran = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    timeout: GIT_MS,
    maxBuffer: 256 * 1024 * 1024,
    windowsHide: true,
    env: clientGitEnv(),
  });

  return ran.status === 0 && typeof ran.stdout === 'string' ? ran.stdout : null;
}

/** The newest commit the client already has, or null with no remote. */
function clientsCommit(cwd) {
  for (const ref of ['@{upstream}', 'origin/HEAD']) {
    const base = git(cwd, ['merge-base', 'HEAD', ref]);

    if (base !== null && base.trim() !== '') return base.trim();
  }

  // A branch that was never put online, in a clone that names no main branch:
  // the last commit any remote has.
  const newest = git(cwd, ['log', '-1', '--format=%H', '--remotes']);

  return newest !== null && newest.trim() !== '' ? newest.trim() : null;
}

/**
 * The files of ours on their way to the client from the repository at `cwd`:
 * `waiting` to be committed, and `committed` in what is not online yet.
 */
export function strayFiles(cwd) {
  const online = clientsCommit(cwd);
  const theirs = ourNamesAt(cwd, online ?? 'HEAD');
  const isOurs = (file) => {
    const ours = file ? ourPart(file) : null;

    return ours !== null && !theirs.has(ours);
  };

  // `XY path`, each ended by a NUL; without renames every path is its own.
  const status = git(cwd, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames']) ?? '';
  const waiting = status
    .split('\0')
    .filter((row) => row.length > 3 && !/^(?:D | D|DD)/.test(row))
    .map((row) => row.slice(3))
    .filter(isOurs);

  const log =
    online === null
      ? ''
      : (git(cwd, ['log', 'HEAD', '--not', '--remotes', '--no-renames', '--diff-filter=AM', '--name-only', '--format=', '-z']) ?? '');
  const committed = log
    .split('\0')
    .map((name) => name.replace(/^\n+/, ''))
    .filter(isOurs);

  return { waiting: [...new Set(waiting)], committed: [...new Set(committed)] };
}

function shown(files) {
  const rows = files.slice(0, SHOWN).map((file) => `  ${file}`);

  return files.length > SHOWN ? [...rows, `  and ${files.length - SHOWN} more`] : rows;
}

function wasSaid(list) {
  const state = process.env.CLIENT_CHECK_STATE || '';

  if (state === '') return false;

  try {
    if (fs.readFileSync(state, 'utf8') === list) return true;
  } catch {
    // Nothing said yet.
  }

  try {
    fs.mkdirSync(path.dirname(state), { recursive: true });
    fs.writeFileSync(state, list);
  } catch {
    // Not kept: it is said again next time.
  }

  return false;
}

function main() {
  const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const client = codeFolderOf(root);

  if (client === null) return ALLOW;

  const { waiting, committed } = strayFiles(client.full);

  if (process.argv[2] === 'list') {
    for (const file of [...waiting, ...committed]) process.stdout.write(`${file}\n`);

    return ALLOW;
  }

  // An empty list is kept too, so the same file coming back is said again.
  if (wasSaid(JSON.stringify([waiting, committed])) || waiting.length + committed.length === 0) return ALLOW;

  const folder = client.full.replace(/\\/g, '/');

  process.stderr.write(
    [
      `THE CLIENT'S REPOSITORY HOLDS FILES OF OURS, in ${folder}. The client must never receive them.`,
      ...(waiting.length > 0 ? ['Waiting to be committed:', ...shown(waiting)] : []),
      ...(committed.length > 0 ? ['Already in a commit that is not online yet:', ...shown(committed)] : []),
      'The owner has already read your reply. Do not repeat it.',
      ...(waiting.length > 0
        ? ["Move each waiting file out, into the project's own .tmp/ folder (a move, never a delete), and unstage it if it was staged."]
        : []),
      ...(committed.length > 0
        ? ['A commit keeps the file even after it is moved. Do not rewrite the history on your own: tell the owner NOT to push yet, and ask.']
        : []),
      'Then add ONE short reply that says which files were there and where they are now. This list is reported once.',
      '',
    ].join('\n'),
  );

  return SEND_BACK;
}

const isRunDirectly =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isRunDirectly) {
  let code = ALLOW;

  try {
    code = main();
  } catch {
    code = ALLOW;
  }

  process.exit(code);
}
