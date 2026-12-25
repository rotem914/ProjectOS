// Tests for the check of what is in a client's repository when a turn ends:
// project-os/guards/Client-folder-check.mjs, alone and through the plugin's
// `stop` and `session` words (hooks/dispatch.mjs).
// Run from the kit root: node tests/Client-folder-check-tests.mjs
// Self-contained: each case builds an owner's folder with a client's clone in
// it, and the client's own "online" repository beside them, in the OS temp
// folder. Exit 0 = the turn may end, 2 = the assistant is sent back.
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KIT = fileURLToPath(new URL('..', import.meta.url));
const CHECK = path.join(KIT, 'project-os', 'guards', 'Client-folder-check.mjs');
const DISPATCH = path.join(KIT, 'hooks', 'dispatch.mjs');
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'client-check-')));

process.on('exit', () => {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // best-effort cleanup, never mask a test failure
  }
});

// This computer's own git settings and ignore list stay out of the cases:
// Claude Code adds its settings.local.json to the ignore list of every
// repository on the computers it runs on.
process.env.XDG_CONFIG_HOME = dir;
process.env.GIT_CONFIG_GLOBAL = path.join(dir, 'no-settings');
fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, '');

let seq = 0;
let cases = 0;

function git(cwd, ...args) {
  const ran = spawnSync('git', args, { cwd, encoding: 'utf8' });

  assert.equal(ran.status, 0, `git ${args.join(' ')}: ${ran.stderr}`);
}

function put(root, rel, text = 'x\n') {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
}

/** An owner's folder with a client's clone in it. */
function project({ tracked = {}, online = true } = {}) {
  const base = path.join(dir, `case-${seq++}`);
  const root = path.join(base, 'owner');
  const code = path.join(root, 'acme-app');
  const far = path.join(base, 'online.git');

  put(root, 'project-os/Hooks-settings.json', '{ "hooks": {} }\n');
  put(root, 'project-os/Code-folder.json', JSON.stringify({ folder: 'acme-app' }));
  put(code, 'src/app.js');
  for (const [rel, text] of Object.entries(tracked)) put(code, rel, text);
  git(code, 'init', '-q', '-b', 'main');
  git(code, 'config', 'user.email', 'test@example.com');
  git(code, 'config', 'user.name', 'Test');
  git(code, 'add', '-A');
  git(code, 'commit', '-q', '-m', 'first');
  if (online) {
    git(base, 'init', '-q', '--bare', far);
    git(code, 'remote', 'add', 'origin', far);
    git(code, 'push', '-q', '-u', 'origin', 'main');
  }

  return { root, code, state: path.join(base, 'said.json') };
}

function check({ root, state }, ...words) {
  const ran = spawnSync('node', [CHECK, ...words], {
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: root, CLIENT_CHECK_STATE: state },
  });

  return { code: ran.status, out: ran.stdout, err: ran.stderr };
}

function plugin(word, { root }) {
  const temp = path.join(root, '..', 'temp');

  fs.mkdirSync(temp, { recursive: true });

  const ran = spawnSync('node', [DISPATCH, word], {
    cwd: root,
    encoding: 'utf8',
    input: '{}',
    env: {
      ...process.env,
      TEMP: temp,
      TMP: temp,
      TMPDIR: temp,
      CLAUDE_PROJECT_DIR: root,
      PROJECTOS_APPROVED_FILE: path.join(temp, 'approved.json'),
    },
  });

  return { code: ran.status, out: ran.stdout, err: ran.stderr };
}

function test(name, body) {
  cases += 1;

  try {
    body();
  } catch (error) {
    console.error(`FAILED: ${name}`);
    throw error;
  }
}

test('the client\'s own changes let the turn end', () => {
  const one = project();

  put(one.code, 'src/app.js', 'y\n');
  put(one.code, 'src/new.js');
  assert.equal(check(one).code, 0);
});

for (const file of ['CLAUDE.md', 'src/CLAUDE.md', 'claude.local.md', '.mcp.json', '.claude/settings.local.json', 'project-os/History.md', 'web/.claude/launch.json', '.tmp/probe.js']) {
  test(`${file} in the client's folder sends the assistant back, by name`, () => {
    const one = project();

    put(one.code, file);

    const ran = check(one);

    assert.equal(ran.code, 2);
    assert.equal(ran.err.includes(`  ${file}\n`), true, ran.err);
    assert.match(ran.err, /Waiting to be committed/);
    assert.doesNotMatch(ran.err, /tell the owner NOT to push/);
  });
}

test('a staged file counts, and so does one staged and changed since', () => {
  const one = project();

  put(one.code, 'CLAUDE.md');
  git(one.code, 'add', 'CLAUDE.md');
  assert.equal(check(one).code, 2);
  put(one.code, 'CLAUDE.md', 'again\n');
  assert.equal(check({ ...one, state: `${one.state}2` }).code, 2);
});

test('the same list is sent back once, and a new one again', () => {
  const one = project();

  put(one.code, 'CLAUDE.md');
  assert.equal(check(one).code, 2);
  assert.equal(check(one).code, 0);
  put(one.code, '.mcp.json');
  assert.equal(check(one).code, 2);
  // Gone, and back: said again.
  fs.rmSync(path.join(one.code, 'CLAUDE.md'));
  fs.rmSync(path.join(one.code, '.mcp.json'));
  assert.equal(check(one).code, 0);
  put(one.code, 'CLAUDE.md');
  assert.equal(check(one).code, 2);
});

test('a file git ignores cannot reach the client, and is left out', () => {
  const one = project({ tracked: { '.gitignore': '.claude/\nnode_modules/\n' } });

  put(one.code, '.claude/settings.local.json');
  put(one.code, 'node_modules/pkg/CLAUDE.md');
  assert.equal(check(one).code, 0);
});

test('what the client\'s history carries is theirs', () => {
  const one = project({ tracked: { 'CLAUDE.md': 'theirs\n', '.claude/commands/go.md': 'go\n' } });

  put(one.code, 'CLAUDE.md', 'theirs, edited\n');
  put(one.code, '.claude/commands/new.md');
  assert.equal(check(one).code, 0);
  put(one.code, 'web/CLAUDE.md');
  assert.equal(check(one).code, 2);
});

test('a file in a commit that is not online yet is said, with the push to hold', () => {
  const one = project();

  put(one.code, 'CLAUDE.md');
  git(one.code, 'add', '-A');
  git(one.code, 'commit', '-q', '-m', 'slip');

  const ran = check(one);

  assert.equal(ran.code, 2);
  assert.match(ran.err, /Already in a commit that is not online yet:\n {2}CLAUDE\.md/);
  assert.match(ran.err, /tell the owner NOT to push/);
});

test('and it is still said when a later commit removed the file', () => {
  const one = project();

  put(one.code, 'CLAUDE.md');
  git(one.code, 'add', '-A');
  git(one.code, 'commit', '-q', '-m', 'slip');
  git(one.code, 'rm', '-q', 'CLAUDE.md');
  git(one.code, 'commit', '-q', '-m', 'out again');
  assert.equal(check(one).code, 2);
});

test('on a branch that was never put online the same holds', () => {
  const one = project();

  git(one.code, 'switch', '-q', '-c', 'header');
  put(one.code, 'src/header.js');
  git(one.code, 'add', '-A');
  git(one.code, 'commit', '-q', '-m', 'header');
  assert.equal(check(one).code, 0);
  put(one.code, 'CLAUDE.md');
  git(one.code, 'add', '-A');
  git(one.code, 'commit', '-q', '-m', 'slip');
  assert.equal(check(one).code, 2);
});

test('with no remote, waiting files are looked at and commits are not', () => {
  const one = project({ online: false, tracked: { 'CLAUDE.md': 'theirs\n' } });

  assert.equal(check(one).code, 0);
  put(one.code, '.mcp.json');
  assert.equal(check(one).code, 2);
});

test('an internal project, and a setting that names nothing, are never looked at', () => {
  const one = project();

  put(one.code, 'CLAUDE.md');
  put(one.root, 'project-os/Code-folder.json', JSON.stringify({ folder: 'missing' }));
  assert.equal(check(one).code, 0);
  fs.rmSync(path.join(one.root, 'project-os', 'Code-folder.json'));
  assert.equal(check(one).code, 0);
});

test('list prints the files, one a line, and always exits 0', () => {
  const one = project();

  put(one.code, 'CLAUDE.md');
  put(one.code, '.claude/a.json');

  const ran = check(one, 'list');

  assert.equal(ran.code, 0);
  assert.deepEqual(ran.out.trim().split('\n').sort(), ['.claude/a.json', 'CLAUDE.md']);
});

test('the plugin sends the turn back, once, and says it at the next session start', () => {
  const one = project();

  assert.equal(plugin('stop', one).code, 0);
  put(one.code, 'CLAUDE.md');

  const ran = plugin('stop', one);

  assert.equal(ran.code, 2);
  assert.match(ran.err, /HOLDS FILES OF OURS/);
  assert.equal(plugin('stop', one).code, 0);
  assert.match(plugin('session', one).out, /holds a file of ours: CLAUDE\.md\. Tell the owner before they push/);
  fs.rmSync(path.join(one.code, 'CLAUDE.md'));
  assert.doesNotMatch(plugin('session', one).out, /of ours:/);
});

console.log(`Client-folder-check-tests.mjs: all ${cases} cases passed`);
