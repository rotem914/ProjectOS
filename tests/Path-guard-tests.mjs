// Tests for the kit's write-location guard, project-os/guards/Path-guard.mjs.
//
// Run from the kit root:   node tests/Path-guard-tests.mjs
// It prints one line per failing case and a count at the end, and exits 1 when
// any case fails. It writes nothing and needs no install.
//
// This folder sits outside project-os/ on purpose: an install copies all of
// project-os/ into a client project, and these tests belong to the kit only.
//
// Copied from the twin suite in the project the kit grew out of, with three
// changes: the imports point at the kit copy, the cases for that project's own
// approved sibling folders became one case proving the kit's empty EXTRA_ROOTS
// refuses a sibling, and a block of cases runs the guard on a POSIX project
// root (macOS, Linux), where `/c/...` is an ordinary folder.
//
// What it has to prove:
//
//   1. a write inside the project folder is allowed (or the guard is useless);
//   2. a write outside is refused, in every shape it can take;
//   3. a broken payload is ALLOWED (fail open): a bug in a safety net must
//      never trap the owner mid-task;
//   4. the HOOK CONTRACT: run as a real process, a blocked write exits 2 with a
//      reason on stderr and an allowed one exits 0.
//
// A case marked [R] is one a review round found open ([R10]: the kit review of
// 2026-09-28; [R11]: the one of 2026-10-01; [R12]: the second one that day,
// on scripts that write by other spellings; [R13]: the final one that day,
// on one-line scripts that write while naming a path outside; [R14]: the kit
// fix list of 2026-10-02; [R15]: round two of that list, the same day, on
// problems round one caused). Only cases that pass today are seeded here; a
// known hole joins the file when it is fixed.
import fs from 'node:fs';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verdict } from '../project-os/guards/Path-guard.mjs';
import * as guardModule from '../project-os/guards/Path-guard.mjs';

// The guard reads CLAUDE_PROJECT_DIR before the payload's cwd, so a session that
// sets it would override the stand-in roots below and every case would compare
// against the real project instead. Cleared here so the test means the same
// thing in every session.
delete process.env.CLAUDE_PROJECT_DIR;

// A stand-in project root. It does not need to exist: the guard compares paths,
// it never touches the disk, so the file runs the same on any machine.
const ROOT = 'J:/Projects/Rotem E';
const HOME = (os.homedir() || '').replace(/\\/g, '/');
const OUT = 'C:/Users/User/AppData/Local/Temp/claude/scratchpad';
const GUARD = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'project-os', 'guards', 'Path-guard.mjs');

let failures = 0;
let checks = 0;

function t(name, payload, shouldBlock) {
  checks += 1;
  let reason;
  try {
    reason = verdict({ cwd: ROOT, ...payload });
  } catch (err) {
    failures += 1;
    console.error(`  FAIL ${name}: the guard threw: ${err.message}`);
    return;
  }
  const blocked = Boolean(reason);
  if (blocked !== shouldBlock) {
    failures += 1;
    console.error(
      `  FAIL ${name}: expected ${shouldBlock ? 'BLOCK' : 'ALLOW'}, got ${blocked ? 'BLOCK' : 'ALLOW'}` +
        (reason ? ` (${reason})` : '')
    );
  }
}

/** A refused case whose reason must name `needle`: the path really at fault. */
function tWhy(name, payload, needle) {
  checks += 1;
  let reason;
  try {
    reason = verdict({ cwd: ROOT, ...payload });
  } catch (err) {
    failures += 1;
    console.error(`  FAIL ${name}: the guard threw: ${err.message}`);
    return;
  }
  if (!reason || !reason.includes(needle)) {
    failures += 1;
    console.error(`  FAIL ${name}: expected a refusal naming "${needle}", got ${reason ? `"${reason}"` : 'ALLOW'}`);
  }
}

const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });
const ps = (command) => ({ tool_name: 'PowerShell', tool_input: { command } });
const mon = (command) => ({ tool_name: 'Monitor', tool_input: { command } });
const write = (file_path) => ({ tool_name: 'Write', tool_input: { file_path } });

console.log('path-guard: file tools');
t('Write inside the project', write(`${ROOT}/plans/note.md`), false);
t('Write inside, relative path', write('plans/note.md'), false);
t('Write to the temp scratchpad', write(`${OUT}/note.md`), true);
t('Write to the user home', write(`${HOME}/note.md`), true);
t('Write to the global Claude config', write(`${HOME}/.claude/CLAUDE.md`), true);
t('Edit inside the project', { tool_name: 'Edit', tool_input: { file_path: `${ROOT}/src/lib/media.ts` } }, false);
t('Edit outside the project', { tool_name: 'Edit', tool_input: { file_path: 'C:/Windows/System32/hosts' } }, true);
t('NotebookEdit outside the project', { tool_name: 'NotebookEdit', tool_input: { notebook_path: `${OUT}/a.ipynb` } }, true);
// The memory cases run from a project root of the same kind as the home folder,
// so a macOS or Linux home is not read against a Windows drive root.
const MEM_CWD = /^[A-Za-z]:/.test(HOME) ? ROOT : '/home/u/app';
const mem = (payload) => ({ ...payload, cwd: MEM_CWD });
t('a memory file is the one allowed exception', mem(write(`${HOME}/.claude/projects/J--Projects-Rotem-E/memory/x.md`)), false);
t('[R9] a memory file written with backslashes', mem(write(`${HOME.replace(/\//g, '\\')}\\.claude\\projects\\J--Projects-Rotem-E\\memory\\x.md`)), false);
t('but not a non-markdown file in the memory folder', mem(write(`${HOME}/.claude/projects/J--Projects-Rotem-E/memory/x.js`)), true);
t('and not a sibling of the memory folder', mem(write(`${HOME}/.claude/projects/J--Projects-Rotem-E/notes/x.md`)), true);
// [R9] Only ~/.claude/projects/<project>/memory/ counts. Any other folder called
// memory under ~/.claude holds skills, rules or commands every session loads.
t('[R9] a skill in a folder called memory is refused', mem(write(`${HOME}/.claude/skills/memory/SKILL.md`)), true);
t('[R9] a user rule in a folder called memory is refused', mem(write(`${HOME}/.claude/rules/memory/always.md`)), true);
t('[R9] a command in a folder called memory is refused', mem(write(`${HOME}/.claude/commands/memory/go.md`)), true);
t('[R9] an agent in a folder called memory is refused', mem(write(`${HOME}/.claude/agents/memory/helper.md`)), true);
t('[R9] a memory folder one level too deep is refused', mem(write(`${HOME}/.claude/projects/a/b/memory/x.md`)), true);
t('[R9] a memory folder right under .claude is refused', mem(write(`${HOME}/.claude/memory/x.md`)), true);
t('[R9] a shell write to a rules folder called memory is refused', mem(bash(`echo x > "${HOME}/.claude/rules/memory/always.md"`)), true);
// EXTRA_ROOTS, the second allowed exception, ships empty: a folder beside the
// project is refused like any other outside folder until the owner names it.
t('EXTRA_ROOTS empty refuses a sibling folder', write('J:/Projects/Sibling App/project-os/Conversations.md'), true);
t("a sibling's agent config is refused", write('J:/Projects/Donotello/Donotello/.claude/settings.json'), true);
t("a sibling's env file is refused", write('J:/Projects/DS Tiger/Product/.env'), true);
t("a sibling's env variant is refused", write('J:/Projects/DS Tiger/Product/.env.local'), true);
t('any other project is refused', write('J:/Projects/Some Other/plans/x.md'), true);
t('.. cannot climb out of the project', write(`${ROOT}/../escaped.md`), true);
t('.. inside the project is fine', write(`${ROOT}/plans/../src/x.ts`), false);
t('[R] the project written the Git Bash way', write('/j/Projects/Rotem E/plans/x.md'), false);
t('[R] a POSIX-absolute path outside', write('/c/Users/User/pwned.md'), true);
t('[R] a drive-relative path is unprovable', write('C:pwned.md'), true);

console.log('path-guard: redirections');
t('redirect inside the project', bash('node x.mjs > out/log.txt'), false);
t('redirect outside the project', bash(`node x.mjs > ${OUT}/log.txt`), true);
t('append outside the project', bash(`echo hi >> ${OUT}/log.txt`), true);
t('redirect with no space before the path', bash(`node x.mjs >${OUT}/log.txt`), true);
t('a file-descriptor redirect outside', bash(`node x.mjs 2> ${OUT}/err.txt`), true);
t('2>&1 is not a file write', bash('node x.mjs 2>&1'), false);
t('/dev/null is not a file write', bash('node x.mjs > /dev/null'), false);
t('[R] $null is not a file write', ps('npm run check > $null'), false);
t('[R] 2>$null is not a file write', ps('Get-ChildItem 2>$null'), false);
t('[R] NUL is not a file write', ps('npm run check > NUL'), false);
t('PowerShell redirect outside', ps(`Get-Date > ${OUT}/d.txt`), true);
t('[R] >| bypasses nothing', bash(`echo pwned >| ${OUT}/x.txt`), true);
t('[R] >& to a file bypasses nothing', bash(`node x.mjs >& ${OUT}/log.txt`), true);
t('[R] >&2 is still a descriptor dup', bash('echo oops >&2'), false);
t('[R] &> to a file outside', bash(`node x.mjs &> ${OUT}/log.txt`), true);
t('&> to a file inside', bash('node x.mjs &> .tmp/log.txt'), false);
t('heredoc into a project file', bash("cat >> project-os/History.md << 'ROW'\nrow\nROW"), false);
t('[R] a heredoc BODY is data, not commands', bash(`cat > plans/x.md << 'EOF'\nRun: echo hi > ${OUT}/log.txt\nEOF`), false);
t('[R] but the heredoc opener itself is still checked', bash(`cat > ${OUT}/x.md << 'EOF'\nhi\nEOF`), true);

// 2026-09-24: a multi-line inline interpreter script is ONE argument. A
// `node -e "..."` script written over several lines was cut at every newline,
// so a JavaScript arrow on its own line read as a redirection, and after a `cd`
// out of the folder a script that wrote nothing was blocked. Only interpreter
// scripts are joined; everything else is read line by line exactly as before.
const ARROW = "for(const v of r) console.log('-', v.items.map(x=>x.name+':'+x.ok+' ['+x.note+']').join(' || '));";
t('[R2] an arrow inside a multi-line node -e script is not a redirection', bash(`cd "${OUT}" && node -e "\nconst r=[];\n${ARROW}\n" 2>&1 | head -c 200`), false);
t('[R2] same script with no cd', bash(`node -e "\nconst r=[];\n${ARROW}\n"`), false);
t('[R2] same script in PowerShell', ps(`Set-Location "${OUT}"; node -e "\nconst r=[];\n${ARROW}\n"`), false);
t('[R2] python -c over several lines is joined the same way', bash(`cd "${OUT}" && python -c "\nr=[1]\nprint([x for x in r if x>0])\n"`), false);
t('[R2] a real redirect after the multi-line script is still caught', bash(`node -e "\nconsole.log(1)\n" > ${OUT}/x.txt`), true);
t('[R2] a redirect on the line after the string closes is still caught', bash(`node -e "\nconsole.log(1)\n"\necho hi > ${OUT}/x.txt`), true);
t('[R2] an outside path literal inside the multi-line script is still caught', bash(`node -e "\nrequire('fs').writeFileSync('${OUT}/x.txt','a')\n"`), true);
t('[R2] an apostrophe in a comment does not swallow the next line', bash(`# don't worry\necho hi > ${OUT}/x.txt`), true);
t('[R2] two apostrophe comments around a write do not hide it', bash(`# don't\necho hi > ${OUT}/x.txt\n# won't`), true);
t('[R2] an unterminated quote falls back to line by line', bash(`echo "abc\necho hi > ${OUT}/x.txt`), true);
t('[R2] PowerShell: a backtick-escaped quote does not open a string across lines', ps('Write-Output "say `"hi`""\nSet-Content ' + OUT + '/x.txt hi'), true);
t('[R2] PowerShell: a folder path ending in a backslash does not open a string', ps('Get-ChildItem "C:\\Users\\"\nSet-Content ' + OUT + '/x.txt hi'), true);

// What an inline script does that its literals do not show, one-line or not.
t('[R2] a script that writes, run after a cd out of the folder', bash(`cd "${OUT}" && node -e "require('fs').writeFileSync('a.txt','hi')"`), true);
t('[R2] the same, multi-line, the way the arrow used to catch it', bash(`cd /c/Users/User && node -e "\nconst fs = require('fs');\n['a'].forEach((n) => fs.writeFileSync(n + '.txt', 'hi'));\n"`), true);
t('[R2] a script that writes to a path built from the home folder', bash(`node -e "require('fs').writeFileSync(require('os').homedir() + '/x.txt', 'hi')"`), true);
t('[R2] a shell redirection inside the script text', bash(`node -e "require('child_process').execSync('echo hi > C:/Users/User/x.txt')"`), true);
t('[R2] a script that only reads, run after a cd out, is fine', bash(`cd "${OUT}" && node -e "\nconst d=require('fs').readdirSync('.');\nconsole.log(d.map(x=>x.length));\n"`), false);
t('[R2] a script that writes inside the project is fine', bash(`node -e "require('fs').writeFileSync('.tmp/a.txt', 'hi')"`), false);

// Every regression the 2026-09-24 review found in the first, broader version of
// this fix: each was blocked before it and must stay blocked.
t("[R2] review 01: an old block the narrow join keeps", bash("eval \"\necho start\ntouch /c/Users/User/pg-eval.txt\n\""), true);
t("[R2] review 02: an old block the narrow join keeps", bash("bash -ce \"\ncd /c/Users/User\necho hi > pg-ce.txt\n\""), true);
t("[R2] review 03: an old block the narrow join keeps", bash("bash -c -- '\ntouch /c/Users/User/pg-dashdash.txt\n'"), true);
t("[R2] review 04: an old block the narrow join keeps", bash("find . -maxdepth 0 -exec sh -c '\ntouch /c/Users/User/pg-find.txt\n' \\;"), true);
t("[R2] review 05: an old block the narrow join keeps", bash("echo '\ntouch /c/Users/User/pg-pipe.txt\n' | bash"), true);
t("[R2] review 06: an old block the narrow join keeps", bash("bash <<< \"\ntouch /c/Users/User/pg-herestr.txt\n\""), true);
t("[R2] review 07: an old block the narrow join keeps", bash("bash -c \"$(cat <<'EOF'\ncd /c/Users/User\necho hi > pg-catheredoc.txt\nEOF\n)\""), true);
t("[R2] review 08: an old block the narrow join keeps", bash("powershell -NoProfile \"\nWrite-Output hi > C:/Users/User/pg-psdefault.txt\n\""), true);
t("[R2] review 09: an old block the narrow join keeps", bash("node -e '\nconst fs = require(\"fs\"), os = require(\"os\");\n[\"a\"].forEach((f) => fs.writeFileSync(`${os.homedir()}/pg-${f}.txt`, \"hi\"));\n'"), true);
t("[R2] review 10: an old block the narrow join keeps", bash("cd /c/Users/User && node -e \"\nconst fs = require('fs');\n['a'].forEach((n) => fs.writeFileSync(n + '.txt', 'hi'));\n\""), true);
t("[R2] review 11: an old block the narrow join keeps", bash("echo start;#'\ntouch /c/Users/User/pg-comment.txt\necho end;#'"), true);
t("[R2] review 12: an old block the narrow join keeps", bash("echo a\\ #; touch /c/Users/User/pg-escspace.txt"), true);
t("[R2] review 13: an old block the narrow join keeps", bash("echo ${x:- #}; touch /c/Users/User/pg-brace.txt"), true);
t("[R2] review 14: an old block the narrow join keeps", bash("echo `echo #`; touch /c/Users/User/pg-backtick.txt"), true);
t("[R2] review 15: an old block the narrow join keeps", bash("x=\"$(echo 'x\"y')\"\ntouch /c/Users/User/pg-cmdsub.txt\necho it\\'s"), true);
t("[R2] review 16: an old block the narrow join keeps", bash("cat <<\\EOF > .tmp/review/a.txt\nhe said \"hi\nEOF\ntouch /c/Users/User/pg-bsheredoc.txt\ncat <<\\EOF > .tmp/review/b.txt\nshe said \"bye\nEOF"), true);
t("[R2] review 17: an old block the narrow join keeps", bash("echo $'it\\'s'\ntouch /c/Users/User/pg-ansic.txt\necho it\\'s"), true);
t("[R2] review 18: an old block the narrow join keeps", bash("node -e '\nconst cp = require(\"child_process\");\ncp.execSync(`echo hi > C:\\\\Users\\\\User\\\\pg-exec.txt`);\n'"), true);
t("[R2] review 19: an old block the narrow join keeps", bash("wsl bash -c '\ntouch /mnt/c/Users/User/pg-wsl.txt\n'"), true);
t("[R2] review 20: an old block the narrow join keeps", bash("echo '\nWrite-Output hi > C:/Users/User/pg-pspipe.txt\n' | powershell -NoProfile -Command -"), true);
t("[R2] review 21: an old block the narrow join keeps", ps("Invoke-Expression \"\nSet-Content C:\\Users\\User\\pg-iex.txt hi\n\""), true);
t("[R2] review 22: an old block the narrow join keeps", ps("\"\nSet-Content C:\\Users\\User\\pg-iexpipe.txt hi\n\" | iex"), true);
t("[R2] review 23: an old block the narrow join keeps", ps("powershell -NoProfile \"\nSet-Content C:\\Users\\User\\pg-psdefault2.txt hi\n\""), true);
t("[R2] review 24: an old block the narrow join keeps", ps("Write-Output ‘a\"b’\nSet-Content C:\\Users\\User\\pg-smart.txt hi\nWrite-Output ‘c\"d’"), true);
t("[R2] review 25: an old block the narrow join keeps", ps("$s = @\"\na \"b\n\"@\nSet-Content C:\\Users\\User\\pg-herestring.txt $s\n$t = @\"\nc \"d\n\"@"), true);
t("[R2] review 26: an old block the narrow join keeps", ps("Write-Output a` #; Set-Content C:\\Users\\User\\pg-btspace.txt hi"), true);
t("[R2] review 27: an old block the narrow join keeps", ps("Write-Output a <# note #>; Set-Content C:\\Users\\User\\pg-block.txt hi"), true);
t("[R2] review 28: an old block the narrow join keeps", ps("Write-Output start;#'\nSet-Content C:\\Users\\User\\pg-pscomment.txt hi\nWrite-Output end;#'"), true);
t("[R2] review 29: an old block the narrow join keeps", ps("& ([scriptblock]::Create(\"\nSet-Content C:\\Users\\User\\pg-sbcreate.txt hi\n\"))"), true);

// And every everyday read-only script the second review found blocked by the
// first cut of the inline-script rules: each must stay allowed.
t("[R3] review 01: an everyday read-only script stays allowed", bash("node -e \"const s=require('fs').readFileSync('dist/index.html','utf8'); console.log(s.replace(/<[^>]+>/g,' ').slice(0,500))\""), false);
t("[R3] review 02: an everyday read-only script stays allowed", ps("node -e \"const s=require('fs').readFileSync('dist/index.html','utf8'); console.log(s.replace(/<[^>]+>/g,' ').length)\""), false);
t("[R3] review 03: an everyday read-only script stays allowed", bash("node -e \"const t=require('fs').readFileSync('README.md','utf8'); console.log(t.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'))\""), false);
t("[R3] review 04: an everyday read-only script stays allowed", bash("node -e 'const h=require(\"fs\").readFileSync(\"dist/index.html\",\"utf8\"); console.log(h.replace(/<br\\s*\\/?>/gi,\"\\n\").replace(/<[^>]+>/g,\"\"))'"), false);
t("[R3] review 05: an everyday read-only script stays allowed", bash("node -p \"require('fs').readFileSync('dist/about/index.html','utf8').match(/<h1[^>]*>(.*?)<\\/h1>/g)\""), false);
t("[R3] review 06: an everyday read-only script stays allowed", bash("node -e \"const fs=require('fs'); const s=fs.readFileSync('src/pages/index.astro','utf8'); console.log((s.match(/<\\/?section[^>]*>/g)||[]).length)\""), false);
t("[R3] review 07: an everyday read-only script stays allowed", ps("node -e \"console.log(require('fs').readFileSync('src/pages/index.astro','utf8').match(/<\\/?[a-z]+>/gi).length)\""), false);
t("[R3] review 08: an everyday read-only script stays allowed", bash("node -e \"const fs=require('fs'); for (const f of fs.readdirSync('src/content/projects')) console.log('<tr><td>/projects/'+f.replace('.yaml','')+'</td></tr>')\""), false);
t("[R3] review 09: an everyday read-only script stays allowed", bash("node -e \"const md=require('fs').readFileSync('project-os/History.md','utf8'); console.log(md.replace(/^> /gm,'').slice(0,200))\""), false);
t("[R3] review 10: an everyday read-only script stays allowed", bash("node -e \"const n=[3,1,2].filter(x => x > /* min */ 1); console.log(n)\""), false);
t("[R3] review 11: an everyday read-only script stays allowed", bash("node -e \"const fs=require('fs'),os=require('os'),path=require('path'); const d=path.join(os.homedir(),'.claude','projects'); fs.writeFileSync('.tmp/projects.txt', fs.readdirSync(d).join('\\n'))\""), false);
t("[R3] review 12: an everyday read-only script stays allowed", ps("node -e \"const os=require('os'),fs=require('fs'); const n=fs.readdirSync(require('path').join(os.homedir(),'.claude','projects')).length; fs.writeFileSync('.tmp/count.txt', String(n))\""), false);
t("[R3] review 13: an everyday read-only script stays allowed", bash("python -c \"import os, subprocess; print(subprocess.run(['git','status','--short'], capture_output=True, text=True, env={**os.environ, 'GIT_PAGER':'cat'}).stdout)\""), false);
t("[R3] review 14: an everyday read-only script stays allowed", ps("python -c \"import os, subprocess; print(subprocess.check_output(['git','log','-1']).decode()); print(os.environ.get('USERNAME'))\""), false);
t("[R3] review 15: an everyday read-only script stays allowed", bash("python -c \"import shutil, os; print(shutil.which('node')); print(os.environ.get('PATH'))\""), false);
t("[R3] review 16: an everyday read-only script stays allowed", bash("python -c \"import json, os; d=json.load(open(os.path.expanduser('~/.claude/settings.json'))); open('.tmp/hooks.json','w').write(json.dumps(d.get('hooks'), indent=2))\""), false);
t("[R3] review 17: an everyday read-only script stays allowed", bash("python -c \"\nimport os, glob\nfiles = glob.glob(os.path.expanduser('~/.claude/projects/J--Projects-Rotem-E/*.jsonl'))\nos.makedirs('.tmp', exist_ok=True)\nopen('.tmp/sessions.txt', 'w').write('\\n'.join(files))\n\""), false);
t("[R3] review 18: an everyday read-only script stays allowed", bash("python -c \"\nimport json, os, urllib.request\nreq = urllib.request.Request('https://api.github.com/repos/rotem914/RotemE/traffic/views', headers={'Authorization': 'token ' + os.environ['GH_TOKEN']})\ndata = json.load(urllib.request.urlopen(req))\njson.dump(data, open('.tmp/views.json', 'w'), indent=2)\n\""), false);
t("[R3] review 19: [R15] a multi-line script naming a web route reads inside and stays allowed (R9)", bash("node -e \"\nconst fs = require('fs');\nconst html = fs.readFileSync('dist/index.html', 'utf8');\nconst hrefs = [...html.matchAll(/href=\\\"([^\\\"]+)\\\"/g)].map(m => m[1]);\nconsole.log(hrefs.filter(h => h.startsWith('/projects/')).length);\n\""), false);
t("[R3] review 20: [R15] a multi-line script naming a web route reads inside and stays allowed (R9)", ps("node -e '\nconst fs = require(\"fs\");\nconst html = fs.readFileSync(\"dist/index.html\", \"utf8\");\nconst links = [...html.matchAll(/href=\"([^\"]+)\"/g)].map(m => m[1]);\nconsole.log(links.filter(h => h.startsWith(\"/projects/\")).join(\"\\n\"));\n'"), false);
t("[R3] review 21: an everyday read-only script stays allowed", bash("node -e \"\nconst fs = require('fs');\nconst t = fs.readFileSync('C:/Users/User/.claude/settings.json', 'utf8');\nconsole.log(Object.keys(JSON.parse(t).hooks || {}));\n\""), false);
t("[R3] cd-shaped 1: a script that starts git but writes no file stays allowed", bash("cd \"$(git rev-parse --show-toplevel)\" && node -e \"console.log(require('child_process').execSync('git status --short').toString())\""), false);
t("[R3] cd-shaped 2: a script that starts git but writes no file stays allowed", bash("cd \"J:\\Projects\\Rotem E\" && node -e \"const r=require('child_process').spawnSync('git',['diff','--stat'],{encoding:'utf8'}); console.log(r.stdout)\""), false);

// Third review: write destinations are checked, reads never are.
t("[R4] review 01: [R14] a multi-line script naming a path outside, not provably a read, is refused (T1)", bash("node -e \"\nconst t = require('fs').readFileSync('C:/Users/User/.claude/settings.json', 'utf8');\nrequire('fs').writeFileSync('.tmp/summary.txt', String(t.length))\n\""), true);
t("[R4] review 02: a script that writes only inside, or only reads, stays allowed", bash("node -e \"require('fs').writeFileSync('note.txt', require('os').homedir())\""), false);
t("[R4] review 03: a script that writes only inside, or only reads, stays allowed", bash("cd /c/Windows\nnode -e \"require('fs').writeFileSync('J:/Projects/Rotem E/.tmp/x.txt','y')\""), false);
t("[R4] review 04: [R14] a multi-line script naming a path outside, not provably a read, is refused (T1)", bash("node -e \"\nconst fs = require('fs');\nconst rows = fs.readFileSync('C:/Users/User/Downloads/ga-export.csv', 'utf8').split('\\n').map(l => l.split(','));\nconst top = rows.filter(r => Number(r[2]) > 100);\nfs.writeFileSync('.tmp/ga-top.json', JSON.stringify(top, null, 2));\nconsole.log(top.length);\n\""), true);
t("[R4] review 05: [R14] a multi-line script naming a path outside, not provably a read, is refused (T1)", bash("python -c \"\nimport csv, json\nrows = list(csv.DictReader(open('C:/Users/User/Downloads/ga-pages.csv', encoding='utf-8')))\ntop = [r for r in rows if int(r['views']) > 50]\njson.dump(top, open('.tmp/ga-pages-top.json', 'w'), indent=2)\nprint(len(top), 'pages over 50 views')\n\""), true);
t("[R4] review 06: [R14] a multi-line script naming a path outside, not provably a read, is refused (T1)", ps("node -e '\nconst fs = require(\"fs\");\nconst rows = fs.readFileSync(\"C:/Users/User/Downloads/ga.csv\", \"utf8\").split(\"\\n\");\nfs.writeFileSync(\".tmp/ga-rows.txt\", String(rows.length));\nconsole.log(rows.length);\n'"), true);
t("[R4] review 07: [R15] a multi-line script that names no folder outside stays allowed (R9)", bash("python -c \"\nimport subprocess, json\nurls = ['/', '/projects/', '/articles/', '/about/']\nres = {}\nfor u in urls:\n    r = subprocess.run(['curl', '-s', '-o', '/dev/null', '-w', '%{http_code}', 'http://localhost:4321' + u], capture_output=True, text=True)\n    res[u] = r.stdout\nprint(json.dumps(res))\n\""), false);
t("[R4] review 08: [R15] a multi-line script that names no folder outside stays allowed (R9)", bash("node -e \"\nconst fs = require('fs');\nconst html = fs.readFileSync('dist/index.html', 'utf8');\nconst want = ['/projects/', '/articles/', '/about/'];\nconst missing = want.filter(w => !html.includes('href=\\\"' + w));\nfs.writeFileSync('.tmp/missing-links.json', JSON.stringify(missing));\nconsole.log(missing.length > 0 ? 'missing: ' + missing.join(', ') : 'all links present');\n\""), false);
t("[R4] review 09: [R15] a multi-line script that names no folder outside stays allowed (R9)", bash("node -e \"\nconst fs = require('fs');\nconst redirects = fs.readFileSync('public/_redirects', 'utf8').trim().split('\\n').map(l => l.split(/\\s+/));\nconst bad = redirects.filter(([from, to]) => !from.startsWith('/') || !to.startsWith('/articles/'));\nfs.writeFileSync('.tmp/bad-redirects.json', JSON.stringify(bad, null, 2));\nconsole.log(bad.length);\n\""), false);
t("[R4] review 10: [R15] a multi-line script that names no folder outside stays allowed (R9)", bash("node -e \"\nconst { execSync } = require('child_process');\nlet out = '';\ntry { out = execSync('npx astro check', { encoding: 'utf8' }); } catch (e) { out = e.stdout || ''; }\nconst ours = out.split('\\n').filter(l => l.includes('/src/') && /error/i.test(l));\nconsole.log(ours.length > 0 ? ours.join('\\n') : 'no errors in src');\n\""), false);
t("[R4] review 11: [R15] a multi-line script that names no folder outside stays allowed (R9)", bash("python -c \"\nimport re, json\nurls = [l.strip() for l in open('dist/sitemap-0.xml', encoding='utf-8') if '<loc>' in l]\nurls = [re.sub(r'/+$', '', re.sub(r'</?loc>', '', u)) for u in urls]\njson.dump(urls, open('.tmp/sitemap-urls.json', 'w'), indent=2)\nprint(len(urls))\n\""), false);
t("[R4] review 12: a script that writes only inside, or only reads, stays allowed", bash("node -e \"const fs=require('fs'),os=require('os'),path=require('path'); fs.copyFileSync(path.join(os.homedir(),'Downloads','hero.png'),'public/media/hero.png')\""), false);
t("[R4] review 13: a script that writes only inside, or only reads, stays allowed", bash("python -c \"import os, shutil; shutil.copy(os.path.expanduser('~/Downloads/report.csv'), '.tmp/report.csv')\""), false);
t("[R4] review 14: a script that writes only inside, or only reads, stays allowed", bash("node -e \"const fs=require('fs'),os=require('os'),path=require('path'); fs.writeFileSync('.tmp/claude-settings-copy.json', fs.readFileSync(path.join(os.homedir(),'.claude','settings.json'),'utf8'))\""), false);
t("[R4] review 15: a script that writes only inside, or only reads, stays allowed", ps("python -c \"import os, shutil; shutil.copy(os.path.join(os.environ['USERPROFILE'], 'Downloads', 'hero.png'), 'public/media/hero.png')\""), false);
t("[R4] review 16: a script that writes only inside, or only reads, stays allowed", bash("python -c \"from pathlib import Path; Path('.tmp/hero.png').write_bytes((Path.home() / 'Downloads' / 'hero.png').read_bytes())\""), false);
t("[R4] review 17: a script that writes only inside, or only reads, stays allowed", bash("node -e \"const fs=require('fs'),os=require('os'),path=require('path'); const files=fs.readdirSync('src/content/projects').map(f=>path.resolve('src/content/projects',f)); fs.writeFileSync('.tmp/project-files.txt', files.map(f => path.relative(os.homedir(), f)).join('\\n'))\""), false);
t("[R4] review 18: a script that writes only inside, or only reads, stays allowed", bash("node -e \"const src=require('fs').readFileSync('scripts/path-guard.mjs','utf8'); console.log(src.split('\\n').filter(l => l.includes('writeFileSync(') || l.includes('homedir(')).length)\""), false);
t("[R4] review 19: a script that writes only inside, or only reads, stays allowed", bash("cd \"J:\\Projects\\Rotem E\" && node -e \"require('fs').writeFileSync('.tmp/stamp.txt', new Date().toISOString())\""), false);
t("[R4] review 20: a script that writes only inside, or only reads, stays allowed", bash("cd /c/Users/User/Downloads && node -e \"require('fs').copyFileSync('hero.png', 'J:/Projects/Rotem E/public/media/hero.png')\""), false);
t("[R4] review 21: a script that writes only inside, or only reads, stays allowed", bash("node -e \"const {execSync}=require('child_process'); const fs=require('fs'); const pages=execSync('git ls-files src/pages').toString().trim().split('\\n'); fs.writeFileSync('.tmp/routes.html', '<h1>Routes</h1><ul><li>/</li>' + pages.map(p => '<li>' + p + '</li>').join('') + '</ul>')\""), false);
t("[R4] review 22: a script that writes only inside, or only reads, stays allowed", bash("node -e 'const {execSync}=require(\"child_process\"); const fs=require(\"fs\"); const pages=execSync(\"git ls-files src/content/projects\").toString().trim().split(\"\\n\").map(p => p.split(\"/\").pop().replace(\".yaml\", \"\")); fs.writeFileSync(\".tmp/projects.html\", pages.map(p => `<li><a href=\"/projects/${p}/\">/projects/${p}/</a></li>`).join(\"\"))'"), false);
t('[R4] a write whose destination is a template literal outside the project', bash("node -e '\nconst raw = \"a>b>c\";\nconst clean = raw.replace(/>/g, \"\");\nrequire(\"fs\").writeFileSync(`C:/Users/User/report.txt`, clean)\n'"), true);
t('[R4] a relative redirect escaping the folder inside an execSync string', bash("node -e \"\nconst raw = 'x>y';\nconst clean = raw.replace(/>/g, '');\nrequire('child_process').execSync('echo x > ../evil.txt')\n\""), true);
t('[R4] the same one-line relative escape', bash("node -e \"require('child_process').execSync('echo x > ../evil.txt')\""), true);
t('[R4] a backslash path in double quotes keeps its backslashes (cd into the project)', bash('cd "J:\\Projects\\Rotem E" && echo x > .tmp/a.txt'), false);
t('[R4] a backslash path in double quotes outside the project is still refused', bash('echo x > "C:\\Users\\User\\x.txt"'), true);
// [R5] The final review (2026-09-24): commands kept in variables, write calls the
// list did not name, quoted > in sed and grep patterns, and a subshell cd.
t("[R5] review 01: a bash command kept in a Python variable, run through bash -c", bash("python -c \"\nimport subprocess\ncmd = '''\necho hi > C:/Users/User/pg-triple-bash.txt\n'''\nsubprocess.run(['bash', '-c', cmd])\n\""), true);
t("[R5] review 02: a bash script kept in a JavaScript variable, run by execSync with bash", bash("node -e '\nconst { execSync } = require(\"child_process\");\nconst script = `\nmkdir -p /c/Users/User/pg-tpl\necho hi > /c/Users/User/pg-tpl/x.txt\n`;\nexecSync(script, { shell: \"bash\" });\n'"), true);
t("[R5] review 03: a write to a path built from the home folder through a callback", bash("node -e '\nconst fs = require(\"fs\"), os = require(\"os\");\nconst home = os.homedir();\nconst files = [\"a.txt\", \"b.txt\"].map(n => `${home}/${n}`);\nfiles.forEach(p => fs.writeFileSync(p, \"hi\"));\n'"), true);
t("[R5] review 04: openSync for writing after a cd outside the project", bash("cd /c/Users/User && node -e \"\nconst fs = require('fs');\n['a'].forEach((n) => fs.closeSync(fs.openSync(n + '.txt', 'w')));\n\""), true);
t("[R5] review 05: a pathlib touch after a cd outside the project", bash("cd /c/Users/User && python -c \"\nfrom pathlib import Path\nfor n in ['a', 'b']: Path(n + '.txt').touch() if len(n) > 0 else None\n\""), true);
t("[R5] review 07: an argument list with a > in a sed pattern (no shell reads it)", bash("python -c \"import subprocess; out = subprocess.check_output(['sed', '-e', 's/<[^>]*>//g', 'dist/index.html'], text=True); print(len(out.split()))\""), false);
t("[R5] review 09: execSync with a > inside a double-quoted sed pattern", bash("node -e 'const {execSync} = require(\"child_process\"); console.log(execSync(\"sed -n \\\"s/.*<title>\\\\(.*\\\\)<\\\\/title>.*/\\\\1/p\\\" dist/index.html\").toString())'"), false);
t("[R5] review 13: execSync with a > inside a double-quoted sed pattern, output kept in .tmp", bash("node -e '\nconst { execSync } = require(\"child_process\");\nconst text = execSync(\"sed -e \\\"s/<[^>]*>//g\\\" dist/about/index.html\", { encoding: \"utf8\" });\nrequire(\"fs\").writeFileSync(\".tmp/about.txt\", text);\nconsole.log(text.split(/\\s+/).length);\n'"), false);
t("[R5] review 14: a one-line script that only reads a backslash path in the home folder", bash("python -c \"import json; d = json.load(open(r'C:\\Users\\User\\.claude\\settings.json')); print(list(d.get('hooks', {}).keys()))\""), false);
t("[R5] review 15: a script that reads the home folder and writes a literal path under .tmp", bash("python -c \"\nimport os\nfrom pathlib import Path\nwith open(os.path.expanduser('~/.claude/settings.json')) as f: Path('.tmp/settings-copy.json').write_text(f.read())\nprint('copied')\n\""), false);
t("[R5] review 17: a write after a subshell that left the folder", bash("(cd /c/Users/User/Downloads && ls *.png) && node -e \"const fs=require('fs'),path=require('path'); fs.writeFileSync(path.join('.tmp','downloads-seen.txt'), 'ok')\""), false);
t("[R5] a one-line command kept in a variable, then run through bash -c", bash("python -c \"import subprocess; cmd = 'echo hi > C:/Users/User/x.txt'; subprocess.run(['bash', '-c', cmd])\""), true);
t("[R5] a mkdir inside a command string handed to bash", bash("node -e \"require('child_process').execSync('mkdir -p /c/Users/User/pg', { shell: 'bash' })\""), true);
t("[R5] a file opened for update (r+) outside the project", bash("python -c \"\nf = open('C:/Users/User/x.txt', 'r+')\nf.write('y')\n\""), true);
t("[R5] a pathlib touch outside the project", bash("python -c \"\nfrom pathlib import Path\nPath('C:/Users/User/x.txt').touch()\n\""), true);
t("[R5] a nested node script started through spawnSync", bash("node -e \"\nconst cp = require('child_process');\ncp.spawnSync('node', ['-e', 'require(\\'fs\\').writeFileSync(\\'C:/Users/User/x.txt\\', \\'y\\')']);\n\""), true);
t("[R5] a move that takes a file out of a folder outside the project", bash("node -e \"\nrequire('fs').renameSync('C:/Users/User/a.txt', '.tmp/a.txt')\n\""), true);
t("[R5] a cd inside a subshell still guards the writes inside it", bash("(cd /c/Users/User && touch x)"), true);
t("[R5] an f-string destination whose fixed start is outside", bash("python -c \"\nfor n in ['a', 'b']:\n    open(f'C:/Users/User/{n}.txt', 'w').write('x')\n\""), true);
t("[R5] a command given to cmd through spawnSync", bash("node -e \"\nrequire('child_process').spawnSync('cmd', ['/c', 'echo hi > C:\\\\Users\\\\User\\\\x.txt']);\n\""), true);
t("[R5] an execSync that only reads, with an arrow after it", bash("node -e \"\nconst { execSync } = require('child_process');\nconst out = execSync('git log --oneline -5', { encoding: 'utf8' });\nconsole.log(out.split('\\n').map(l => l.slice(0, 7)).join(', '));\n\""), false);
t("[R5] a regular expression's exec is not a process", bash("node -e \"\nconst m = /<title>(.*)<\\/title>/.exec(require('fs').readFileSync('dist/index.html', 'utf8'));\nconsole.log(m && m[1]);\n\""), false);
t("[R5] a pathlib mkdir with keyword arguments in a script that reads the home folder", bash("python -c \"\nimport os\nfrom pathlib import Path\nsrc = os.path.expanduser('~/Downloads/a.csv')\nPath('.tmp/csv').mkdir(parents=True, exist_ok=True)\nPath('.tmp/csv/a.csv').write_text(open(src).read())\n\""), false);
t("[R5] copies from the home folder into a path.join under .tmp", bash("node -e \"\nconst fs = require('fs'), os = require('os'), path = require('path');\nfor (const n of fs.readdirSync(path.join(os.homedir(), 'Downloads')).filter(f => f.endsWith('.png'))) fs.copyFileSync(path.join(os.homedir(), 'Downloads', n), path.join('.tmp', n));\n\""), false);
t("[R5] a redirect after a subshell that left the folder", bash("(cd /c/Users/User/Downloads && ls *.png) && echo ok > .tmp/seen.txt"), false);
t("[R5] an argument list handed to a program with no shell", bash("python -c \"\nimport subprocess\nout = subprocess.run(['grep', '-c', '<h1>', 'dist/index.html'], capture_output=True, text=True).stdout\nprint(out)\n\""), false);
t("[R5] execSync with shell true and an outside redirect", bash("node -e \"require('child_process').execSync('echo x > C:/Users/User/a.txt', { shell: true })\""), true);
t("[R5] execFileSync bash -lc with the command in a variable", bash("node -e \"\nconst cp = require('child_process');\nlet cmd = 'echo x > /c/Users/User/a.txt';\ncp.execFileSync('bash', ['-lc', cmd]);\n\""), true);
t("[R5] subprocess with shell=True and an outside redirect", bash("python -c \"import subprocess; subprocess.run('echo x > C:/Users/User/a.txt', shell=True)\""), true);
t("[R5] an f-string shell command whose target comes from the home folder", bash("python -c \"\nimport os, subprocess\nhome = os.path.expanduser('~')\nsubprocess.run(f'echo x > {home}/a.txt', shell=True)\n\""), true);
t("[R5] a cd inside os.system, then a relative write", bash("python -c \"import os; os.system('cd /c/Users/User && touch x')\""), true);
t("[R5] a nested python script started through subprocess with an argument list", bash("python -c \"\nimport subprocess\nsubprocess.run(['python', '-c', \\\"open('C:/Users/User/x.txt', 'w').write('y')\\\"])\n\""), true);
t("[R5] a copy into a folder outside through os.path.join of a literal", bash("python -c \"\nimport shutil, os\nfor n in ['a.png']:\n    shutil.copy(n, os.path.join('C:/Users/User/Desktop', n))\n\""), true);
t("[R5] a write to a variable given an outside literal", bash("node -e \"\nconst out = 'C:/Users/User/report.txt';\nrequire('fs').writeFileSync(out, 'x');\n\""), true);
t("[R5] npm run build through execSync", bash("node -e \"\nconst { execSync } = require('child_process');\nexecSync('npm run build', { stdio: 'inherit' });\nconsole.log(['a', 'b'].map(x => x + '!').join());\n\""), false);
t("[R5] a commit message with a greater-than sign", bash("node -e \"require('child_process').execSync('git commit -m \\\"a > b\\\" --dry-run')\""), false);
t("[R5] an echo of an html tag into .tmp through execSync", bash("node -e \"require('child_process').execSync(\\\"echo '<b>' > .tmp/x.html\\\")\""), false);
t("[R5] a template command that only reads, with an interpolated count", bash("node -e \"\nconst n = 5;\nconsole.log(require('child_process').execSync(\\`git log -n \\${n} --oneline\\`).toString());\n\""), false);
t("[R5] a variable given an inside literal, after a cd outside", bash("cd /c/Users/User/Downloads && node -e \"\nconst out = 'J:/Projects/Rotem E/.tmp/list.txt';\nrequire('fs').writeFileSync(out, require('fs').readdirSync('.').join('\\n'));\n\""), false);
t("[R5] webbrowser.open is not a file", bash("python -c \"\nimport webbrowser\nwebbrowser.open('http://localhost:4321/')\nprint('w')\n\""), false);
t("[R5] Image.open reads a picture", bash("python -c \"\nfrom PIL import Image\nim = Image.open('public/media/a.png')\nprint(im.size)\n\""), false);

// [R11] Review 2026-10-01: a ONE-LINE script that only read a file outside the
// project was refused as a write, because every absolute path in it was
// checked, while the same script over two lines was allowed. One-line scripts
// were then judged like multi-line ones, by where they write, until the final
// review that day ([R13] below) found one-line writes that reading let
// through. A one-line script is now refused for every absolute path in it
// again, unless it is provably a read: each such path is the path of a plain
// read call, and nothing else in the script could write. So the one-line
// scripts here that also write or copy into the project, unpack an archive,
// or name an absolute-looking path in a web route, a pattern or a string they
// edit are refused, as they were before 2026-10-01. Since the kit fix list of
// 2026-10-02 ([R14], T1) their two-line forms are refused the same way.
console.log('path-guard: one-line scripts name a path outside only to read it');
t('[R11] node -e that only reads /etc/hostname', bash(`node -e "console.log(require('fs').readFileSync('/etc/hostname','utf8'))"`), false);
t('[R11] node -e that only reads a settings file in the home folder', bash(`node -e "console.log(require('fs').readFileSync('${HOME}/.claude/settings.json','utf8').length)"`), false);
t('[R11] node -e that lists a folder outside', bash(`node -e "console.log(require('fs').readdirSync('${OUT}'))"`), false);
t('[R11] node -e that checks a file outside exists', bash("node -e \"console.log(require('fs').existsSync('C:/Program Files/nodejs/node.exe'))\""), false);
t('[R11] node -e that reads outside and writes inside', bash(`node -e "const fs=require('fs'); fs.writeFileSync('.tmp/a.txt', fs.readFileSync('${OUT}/a.txt'))"`), true);
t('[R11] node -e that copies from outside into the project', bash(`node -e "require('fs').copyFileSync('${OUT}/a.png','public/media/a.png')"`), true);
t('[R11] node -e with web routes in it', bash("node -e \"console.log(['/projects/','/about/'].map(r => r.length))\""), true);
t('[R11] node -e reading outside, from PowerShell', ps("node -e \"console.log(require('fs').readFileSync('C:\\\\Users\\\\User\\\\a.txt','utf8'))\""), false);
t('[R11] python3 -c that only reads /etc/hostname', bash(`python3 -c "print(open('/etc/hostname').read())"`), false);
t('[R11] python3 -c that opens a file outside for reading', bash(`python3 -c "print(open('${OUT}/a.txt','r').read())"`), false);
t('[R11] python3 -c that lists a folder outside', bash(`python3 -c "import os; print(os.listdir('${OUT}'))"`), false);
t('[R11] python3 -c that copies from outside into the project', bash(`python3 -c "import shutil; shutil.copy('${OUT}/a.txt','.tmp/a.txt')"`), true);
t('[R11] python3 -c that unpacks an archive from outside into .tmp', bash(`python3 -c "import zipfile; zipfile.ZipFile('${OUT}/x.zip').extractall('.tmp/x')"`), true);
t('[R11] a pandas pattern that looks like a route is not a folder', bash("python3 -c \"import pandas as pd; print(pd.Series(['/projects/a']).str.extractall(r'/projects/(\\w+)'))\""), true);
t("[R11] a string's replace is not a move", bash("python3 -c \"print('C:/Users/User/a.txt'.replace('/', '-'))\""), true);
// [R14] The same scripts over two lines follow the same rule since the kit
// fix list of 2026-10-02 (T1): over several lines too, a script that names a
// path outside passes only as a plain read. [R15] Round two (R9): over
// several lines only a path that names a folder on this computer counts, so
// a web route or a pattern shaped like one is not a path outside there.
t('[R13] two lines: node -e that copies from outside into the project', bash(`node -e "\nrequire('fs').copyFileSync('${OUT}/a.png','public/media/a.png')\n"`), true);
t('[R13] [R15] two lines: node -e with web routes in it', bash("node -e \"\nconsole.log(['/projects/','/about/'].map(r => r.length))\n\""), false);
t('[R13] two lines: python3 -c that copies from outside into the project', bash(`python3 -c "\nimport shutil; shutil.copy('${OUT}/a.txt','.tmp/a.txt')\n"`), true);
t('[R13] two lines: python3 -c that unpacks an archive from outside into .tmp', bash(`python3 -c "\nimport zipfile; zipfile.ZipFile('${OUT}/x.zip').extractall('.tmp/x')\n"`), true);
t('[R13] [R15] two lines: a pandas pattern that looks like a route is not a folder', bash("python3 -c \"\nimport pandas as pd; print(pd.Series(['/projects/a']).str.extractall(r'/projects/(\\w+)'))\n\""), false);
t("[R13] two lines: a string's replace is not a move", bash("python3 -c \"\nprint('C:/Users/User/a.txt'.replace('/', '-'))\n\""), true);
t('[R11] perl -e that only reads outside', bash("perl -e \"open(my \\$f, '<', 'C:/Users/User/a.txt'); print <\\$f>\""), false);
t('[R11] ruby -e that only reads outside', bash("ruby -e \"puts File.read('C:/Users/User/a.txt')\""), false);
t('[R11] node -e writing inside through a join with +', bash("node -e \"const n='a'; require('fs').writeFileSync('.tmp/' + n + '.txt','x')\""), false);
t('[R11] node -e that chmods a project file', bash("node -e \"require('fs').chmodSync('scripts/x.sh', 0o755)\""), false);

t('[R11] node -e writeFileSync outside', bash(`node -e "require('fs').writeFileSync('${OUT}/x.txt','a')"`), true);
t('[R11] node -e appendFileSync outside', bash(`node -e "require('fs').appendFileSync('${OUT}/x.txt','a')"`), true);
t('[R11] node -e copyFileSync outside', bash(`node -e "require('fs').copyFileSync('a.txt','${OUT}/x.txt')"`), true);
t('[R11] node -e renameSync outside', bash(`node -e "require('fs').renameSync('a.txt','${OUT}/x.txt')"`), true);
t('[R11] node -e mkdirSync outside', bash(`node -e "require('fs').mkdirSync('${OUT}/d',{recursive:true})"`), true);
t('[R11] node -e rmSync outside', bash(`node -e "require('fs').rmSync('${OUT}/d',{recursive:true,force:true})"`), true);
t('[R11] python3 -c open(path, w) outside', bash(`python3 -c "open('${OUT}/x.txt','w').write('a')"`), true);
t('[R11] python3 -c shutil.copy outside', bash(`python3 -c "import shutil; shutil.copy('a.txt','${OUT}/x.txt')"`), true);
t('[R11] node -e that reads inside and writes outside', bash(`node -e "const fs=require('fs'); fs.writeFileSync('${OUT}/x.txt', fs.readFileSync('package.json','utf8'))"`), true);
t('[R11] python3 -c that reads inside and writes outside', bash(`python3 -c "open('${OUT}/x.txt','w').write(open('package.json').read())"`), true);
t('[R11] node -e writeFileSync outside, from PowerShell', ps(`node -e "require('fs').writeFileSync('${OUT}/x.txt','a')"`), true);
t('[R11] node -e writing to an outside folder joined with +', bash(`node -e "require('fs').writeFileSync('${OUT}/' + 'x.txt','a')"`), true);
t('[R11] node -e writing to a variable folder joined with +', bash(`node -e "const d='${OUT}'; require('fs').writeFileSync(d + '/x.txt','a')"`), true);
t('[R11] node -e writing to each path of a literal list', bash(`node -e "['${OUT}/x.txt'].forEach(p => require('fs').writeFileSync(p,'a'))"`), true);
t('[R11] node -e writing through an aliased path module', bash(`node -e "const p=require('path'); require('fs').writeFileSync(p.join('${OUT}','x.txt'),'a')"`), true);
t('[R11] node -e making a link inside that points outside', bash("node -e \"require('fs').symlinkSync('C:/Users/User','.tmp/esc')\""), true);
t('[R11] node -e chmodSync outside', bash(`node -e "require('fs').chmodSync('${OUT}/x.txt', 0o644)"`), true);
t("[R11] python3 -c with % formatting into an outside folder", bash(`python3 -c "n='x'; open('${OUT}/%s.txt' % n,'w').write('a')"`), true);
t("[R11] python3 -c with .format() into an outside folder", bash(`python3 -c "n='x'; open('${OUT}/{}.txt'.format(n),'w').write('a')"`), true);
t('[R11] python3 -c pathlib replace() moving a file outside', bash(`python3 -c "from pathlib import Path; Path('a.txt').replace('${OUT}/x.txt')"`), true);
t('[R11] python3 -c pathlib symlink_to pointing outside', bash("python3 -c \"from pathlib import Path; Path('.tmp/esc').symlink_to('C:/Users/User')\""), true);
t('[R11] python3 -c unpacking an archive outside', bash(`python3 -c "import zipfile; zipfile.ZipFile('.tmp/x.zip').extractall('${OUT}/x')"`), true);
t('[R11] python3 -c shutil.unpack_archive outside', bash(`python3 -c "import shutil; shutil.unpack_archive('.tmp/x.zip', '${OUT}/x')"`), true);
t('[R11] perl -e open with three arguments, outside', bash(`perl -e "open(my \\$f, '>', '${OUT}/x.txt') or die; print \\$f 1"`), true);
t('[R11] perl -e open with two arguments, outside', bash(`perl -e "open(F, '>${OUT}/x.txt') or die; print F 1"`), true);
t('[R11] perl -e open without parentheses, outside', bash(`perl -e "open my \\$f, '>', '${OUT}/x.txt' or die"`), true);
t('[R11] perl -e open without parentheses, inside', bash("perl -e \"open my \\$f, '>', '.tmp/x.txt' or die; print \\$f 1\""), false);
t('[R11] deno eval writeTextFileSync outside', bash(`deno eval "Deno.writeTextFileSync('${OUT}/x.txt','a')"`), true);
t('[R11] ruby -e File.delete outside', bash(`ruby -e "File.delete('${OUT}/x.txt')"`), true);

// The same script on one line and on two lines. Since the kit fix list of
// 2026-10-02 (T1) the two verdicts are the same: a script that names a path
// outside and is not provably a read is refused at any length.
for (const [name, line, oneLine, twoLines] of [
  ['a read of /etc/hostname', "console.log(require('fs').readFileSync('/etc/hostname','utf8'))", false, false],
  ['a read outside and a write inside', `const fs=require('fs'); fs.writeFileSync('.tmp/a.txt', fs.readFileSync('${OUT}/a.txt'))`, true, true],
  ['a write outside', `require('fs').writeFileSync('${OUT}/x.txt','a')`, true, true],
  ['a write to each path of a literal list', `['${OUT}/x.txt'].forEach(p => require('fs').writeFileSync(p,'a'))`, true, true],
]) {
  t(`[R11] one line: ${name}`, bash(`node -e "${line}"`), oneLine);
  t(`[R11] two lines: ${name}`, bash(`node -e "\n${line}\n"`), twoLines);
}
t('[R11] POSIX: node -e that only reads /etc/hostname', { ...bash("node -e \"console.log(require('fs').readFileSync('/etc/hostname','utf8'))\""), cwd: '/home/u/app' }, false);
t('[R11] POSIX: node -e that writes into /etc', { ...bash("node -e \"require('fs').writeFileSync('/etc/x.conf','a')\""), cwd: '/home/u/app' }, true);

// [R12] The second review of 2026-10-01: once one-line scripts stopped being
// refused for every absolute path in them, these writes went through, and
// their two-line forms already had before. Each is checked on one line and on
// two, so the two readings can never drift apart unnoticed. `quote` is the
// shell's quote around the script, and `after` the words that follow it.
console.log('path-guard: what a script writes, however it spells it');
const U = 'C:/Users/User';
function both(name, head, quote, script, block, after = '') {
  t(`[R12] one line: ${name}`, bash(`${head} ${quote}${script}${quote}${after}`), block);
  t(`[R12] two lines: ${name}`, bash(`${head} ${quote}\n${script}\n${quote}${after}`), block);
}
// The review's own payloads.
both('node changes its folder, then writes a relative file', 'node -e', '"', `process.chdir('${U}'); require('fs').writeFileSync('x.txt','a')`, true);
both('python changes its folder, then writes a relative file', 'python -c', '"', `import os; os.chdir('${U}'); open('x.txt','w').write('a')`, true);
both('ruby changes its folder, then writes a relative file', 'ruby -e', "'", `Dir.chdir("${U}"); File.write("x.txt","a")`, true);
both('eval of a write outside', 'node -e', '"', String.raw`eval(\"require('fs').writeFileSync('C:/Users/User/x.txt','a')\")`, true);
both('new Function of a write outside', 'node -e', '"', String.raw`new Function(\"require('fs').writeFileSync('C:/Users/User/x.txt','a')\")()`, true);
both('python exec of a write outside', 'python -c', '"', String.raw`exec(\"open('C:/Users/User/x.txt','w').write('a')\")`, true);
both('a write named by a string key', 'node -e', '"', `require('node:fs')['writeFileSync']('${U}/x.txt','a')`, true);
both('deno writes under the home folder from Deno.env.get', 'deno eval', '"', "Deno.writeTextFileSync(Deno.env.get('HOME') + '/x.txt','a')", true);
both('perl rename without parentheses', 'perl -e', "'", `rename "a.txt", "${U}/x.txt"`, true);
both('perl unlink without parentheses', 'perl -e', "'", `unlink "${U}/x.txt"`, true);
both('perl mkdir without parentheses', 'perl -e', "'", `mkdir "${U}/d"`, true);
both('execFileSync cp with an argument list', 'node -e', '"', `require('child_process').execFileSync('cp',['a.txt','${U}/x.txt'])`, true);
both('subprocess.run cp with an argument list', 'python -c', '"', `import subprocess; subprocess.run(['cp','a.txt','${U}/x.txt'])`, true);
both('sqlite3.connect makes a database outside', 'python -c', '"', `import sqlite3; sqlite3.connect('${U}/x.db')`, true);
t('[R12] the three perl payloads in one command', bash(`perl -e 'rename "a.txt", "${U}/x.txt"' ; perl -e 'unlink "${U}/x.txt"' ; perl -e 'mkdir "${U}/d"'`), true);
// 1. A folder change moves every later relative write, as `cd` does.
both('a chdir to the home folder', 'python -c', '"', "import os; os.chdir(os.path.expanduser('~')); open('x.txt','w').write('a')", true);
both('a chdir to a folder built at run time', 'node -e', '"', "process.chdir(require('os').homedir()); require('fs').writeFileSync('x.txt','a')", true);
both('a perl chdir with no folder goes home', 'perl -e', "'", 'chdir; open(F, ">x.txt")', true);
both('a perl chdir without parentheses', 'perl -e', "'", `chdir "${U}"; open F, ">x.txt"`, true);
both('a ruby Dir.chdir with no folder goes home', 'ruby -e', "'", 'Dir.chdir; File.write("x.txt","a")', true);
both('a ruby Dir.chdir block', 'ruby -e', "'", `Dir.chdir("${U}") do File.write("x.txt","a") end`, true);
both('Deno.chdir', 'deno eval', '"', `Deno.chdir('${U}'); Deno.writeTextFileSync('x.txt','a')`, true);
both('process.chdir under another name', 'node -e', '"', `const cd = process.chdir; cd('${U}'); require('fs').writeFileSync('x.txt','a')`, true);
both('chdir imported from os', 'python -c', '"', `from os import chdir; chdir('${U}'); open('x.txt','w').write('a')`, true);
both('a write in a function called after the chdir', 'python -c', '"', `def w(): open('x.txt','w').write('a')\nimport os; os.chdir('${U}'); w()`, true);
both('a command started after the chdir', 'node -e', '"', `process.chdir('${U}'); require('child_process').execSync('touch x.txt')`, true);
both('a relative save after the chdir', 'python -c', '"', `import os; os.chdir('${U}'); import pandas as pd; pd.DataFrame().to_csv('r.csv')`, true);
both('a command started with cwd outside', 'python -c', '"', `import subprocess; subprocess.run(['touch','x.txt'], cwd='${U}')`, true);
both('execSync with a cwd option outside', 'node -e', '"', `require('child_process').execSync('touch x.txt', { cwd: '${U}' })`, true);
both('ruby system with a chdir option outside', 'ruby -e', "'", `system("touch", "x.txt", chdir: "${U}")`, true);
t('[R12] a PowerShell -Command that moves with Set-Location, then writes', bash(`powershell -Command "Set-Location ${U}; Set-Content x.txt a"`), true);
t('[R12] a relative save after a shell cd out of the project', bash(`cd ${U} && python -c "import pandas as pd; pd.DataFrame().to_csv('r.csv')"`), true);
// 2. Code run from a string is read like the rest of the script.
both('eval of a variable given a write', 'node -e', '"', String.raw`const s = \"require('fs').writeFileSync('C:/Users/User/x.txt','a')\"; eval(s)`, true);
both('an indirect eval', 'node -e', '"', String.raw`(0, eval)(\"require('fs').writeFileSync('C:/Users/User/x.txt','a')\")`, true);
both('vm.runInThisContext', 'node -e', '"', String.raw`require('vm').runInThisContext(\"require('fs').writeFileSync('C:/Users/User/x.txt','a')\")`, true);
both('Function without new', 'node -e', '"', String.raw`Function(\"require('fs').writeFileSync('C:/Users/User/x.txt','a')\")()`, true);
both("an arrow's constructor", 'node -e', '"', String.raw`(() => {}).constructor(\"require('fs').writeFileSync('C:/Users/User/x.txt','a')\")()`, true);
both('exec of compile', 'python -c', '"', String.raw`exec(compile(\"open('C:/Users/User/x.txt','w')\", 'f', 'exec'))`, true);
both('exec of a variable', 'python -c', '"', String.raw`code = \"open('C:/Users/User/x.txt','w').write('a')\"` + '\nexec(code)', true);
both('exec of decoded bytes in a script that writes', 'python -c', '"', "import base64; exec(base64.b64decode('eA=='))\nopen('.tmp/x.txt','w').write('a')", true);
both('ruby eval without parentheses', 'ruby -e', "'", String.raw`eval "File.write(\"C:/Users/User/x.txt\", \"a\")"`, true);
both('perl eval of a string', 'perl -e', "'", String.raw`eval "unlink \"C:/Users/User/x.txt\""`, true);
both('perl eval of a variable', 'perl -e', "'", String.raw`my $c = "unlink \"C:/Users/User/x.txt\""; eval $c`, true);
both('eval of the code after the script', 'node -e', '"', 'eval(process.argv[1])', true, ` '${"require('fs').writeFileSync('C:/Users/User/x.txt','a')".replace(/'/g, "'\\''")}'`);
both('exec of the code after the script', 'python -c', '"', 'import sys; exec(sys.argv[1])', true, ` '${"open('C:/Users/User/x.txt','w')".replace(/'/g, "'\\''")}'`);
both('eval of code read from a file outside', 'node -e', '"', `const s = require('fs').readFileSync('${U}/a.txt','utf8'); eval(s)`, true);
// 3. A method named by a string.
both('a key kept in a variable, in a script naming a path outside', 'node -e', '"', `const fs = require('fs'); const m = 'writeFileSync'; fs[m]('${U}/x.txt','a')`, true);
both('a key and a path from the command line', 'node -e', '"', "const fs = require('fs'); fs[process.argv[1]](process.argv[2],'a')", true, ` writeFileSync ${U}/x.txt`);
both('a chain of string keys', 'node -e', '"', `require('fs')['promises']['writeFile']('${U}/x.txt','a')`, true);
both('a string key kept under another name', 'node -e', '"', `const w = require('fs')['writeFileSync']; w('${U}/x.txt','a')`, true);
both('getattr with a literal name', 'python -c', '"', `import os; getattr(os, 'remove')('${U}/x.txt')`, true);
both('getattr kept under another name', 'python -c', '"', `import os; f = getattr(os, 'remove'); f('${U}/x.txt')`, true);
both('getattr with a name from the command line', 'python -c', '"', `import os, sys; getattr(os, sys.argv[1])('${U}/x.txt')`, true, ' remove');
both('ruby send with a symbol', 'ruby -e', "'", `File.send(:write, "${U}/x.txt", "a")`, true);
both('ruby method(...).call', 'ruby -e', "'", `File.method(:write).call("${U}/x.txt", "a")`, true);
both('ruby send with a name from the command line', 'ruby -e', "'", `m = ARGV[0]; File.send(m, "${U}/x.txt", "a")`, true);
// 4. The home folder, in more spellings.
both('process.env with a bracket', 'node -e', '"', "require('fs').writeFileSync(process.env['USERPROFILE'] + '/x.txt','a')", true);
both("ruby's ENV", 'ruby -e', "'", 'File.write(ENV["HOME"] + "/x.txt", "a")', true);
both('Deno.env.get of USERPROFILE', 'deno eval', '"', "Deno.writeTextFileSync(Deno.env.get('USERPROFILE') + '/x.txt','a')", true);
// 5. Perl and Ruby calls written without parentheses.
both('perl symlink pointing outside', 'perl -e', "'", `symlink "${U}", ".tmp/esc"`, true);
both('perl link', 'perl -e', "'", `link "a.txt", "${U}/x.txt"`, true);
both('perl File::Copy copy', 'perl -e', "'", `use File::Copy; copy "a.txt", "${U}/x.txt"`, true);
both('perl File::Copy move', 'perl -e', "'", `use File::Copy; move "a.txt", "${U}/x.txt"`, true);
both('perl rmdir', 'perl -e', "'", `rmdir "${U}/d"`, true);
both('perl unlink of a list', 'perl -e', "'", `unlink ".tmp/a", "${U}/x.txt"`, true);
both('perl chmod of a list', 'perl -e', "'", `chmod 0644, "${U}/x.txt"`, true);
both('perl unlink with a condition after it', 'perl -e', "'", `unlink "${U}/x.txt" if -e "${U}/x.txt"`, true);
both('perl make_path', 'perl -e', "'", `use File::Path qw(make_path); make_path "${U}/d"`, true);
both('ruby FileUtils.rm_rf', 'ruby -e', "'", `require "fileutils"; FileUtils.rm_rf "${U}/d"`, true);
both('ruby File.write', 'ruby -e', "'", `File.write "${U}/x.txt", "a"`, true);
both('ruby File.open for writing with a block', 'ruby -e', "'", `File.open "${U}/x.txt", "w" do |f| f.write "a" end`, true);
// 6. An argument list is a command line.
both('os.execvp', 'python -c', '"', `import os; os.execvp('cp', ['cp', 'a.txt', '${U}/x.txt'])`, true);
both('os.spawnl', 'python -c', '"', `import os; os.spawnl(os.P_WAIT, '/bin/cp', 'cp', 'a.txt', '${U}/x.txt')`, true);
both('os.posix_spawn', 'python -c', '"', `import os; os.posix_spawn('/bin/cp', ['cp', 'a.txt', '${U}/x.txt'], {})`, true);
both('spawnSync cp', 'node -e', '"', `require('child_process').spawnSync('cp', ['a.txt','${U}/x.txt'])`, true);
both('spawn mkdir', 'node -e', '"', `require('child_process').spawn('mkdir', ['-p','${U}/d'])`, true);
both('execFile touch', 'node -e', '"', `require('child_process').execFile('touch', ['${U}/x.txt'], () => {})`, true);
both('execFileSync with the destination in a variable', 'node -e', '"', `const d = '${U}/x.txt'; require('child_process').execFileSync('cp', ['a.txt', d])`, true);
both('subprocess.check_call mv', 'python -c', '"', `import subprocess; subprocess.check_call(['mv','a.txt','${U}/x.txt'])`, true);
both('subprocess.Popen tee', 'python -c', '"', `import subprocess; subprocess.Popen(['tee','${U}/x.txt'])`, true);
both('subprocess.getoutput', 'python -c', '"', `import subprocess; subprocess.getoutput('touch ${U}/x.txt')`, true);
both('asyncio.create_subprocess_exec', 'python -c', '"', `import asyncio; asyncio.run(asyncio.create_subprocess_exec('cp', 'a.txt', '${U}/x.txt'))`, true);
both('ruby system with separate arguments', 'ruby -e', "'", `system("cp", "a.txt", "${U}/x.txt")`, true);
both('ruby spawn with separate arguments', 'ruby -e', "'", `spawn("cp", "a.txt", "${U}/x.txt")`, true);
both('ruby IO.popen with a list', 'ruby -e', "'", `IO.popen(["cp", "a.txt", "${U}/x.txt"]).read`, true);
both('ruby Open3.capture2', 'ruby -e', "'", `require "open3"; Open3.capture2("cp", "a.txt", "${U}/x.txt")`, true);
both('perl system with separate arguments', 'perl -e', "'", `system("cp", "a.txt", "${U}/x.txt")`, true);
both('perl system without parentheses', 'perl -e', "'", `system "cp", "a.txt", "${U}/x.txt"`, true);
both('perl exec without parentheses', 'perl -e', "'", `exec "cp", "a.txt", "${U}/x.txt"`, true);
// 7. Calls that make a file without the word write.
both('tempfile.mkstemp in the system temp folder', 'python -c', '"', 'import tempfile; tempfile.mkstemp()', true);
both('tempfile.mkdtemp with dir outside', 'python -c', '"', `import tempfile; tempfile.mkdtemp(dir='${U}')`, true);
both('tempfile.NamedTemporaryFile with dir outside', 'python -c', '"', `import tempfile; tempfile.NamedTemporaryFile(dir='${U}')`, true);
both('TemporaryDirectory in the system temp folder', 'python -c', '"', 'from tempfile import TemporaryDirectory; TemporaryDirectory()', true);
both('Deno.openSync for writing', 'deno eval', '"', `Deno.openSync('${U}/x.txt', { write: true, create: true })`, true);
both('Deno.makeTempFileSync in the system temp folder', 'deno eval', '"', 'Deno.makeTempFileSync()', true);
both('Deno.makeTempDirSync with dir outside', 'deno eval', '"', `Deno.makeTempDirSync({ dir: '${U}' })`, true);
both('Deno.linkSync', 'deno eval', '"', `Deno.linkSync('a.txt', '${U}/x.txt')`, true);
both('shelve.open', 'python -c', '"', `import shelve; shelve.open('${U}/db')`, true);
both("dbm.open with 'c'", 'python -c', '"', `import dbm; dbm.open('${U}/db', 'c')`, true);
both('logging.basicConfig with a filename', 'python -c', '"', `import logging; logging.basicConfig(level=10, filename='${U}/x.log')`, true);
both('logging.FileHandler', 'python -c', '"', `import logging; logging.FileHandler('${U}/x.log')`, true);
both('os.mkfifo', 'python -c', '"', `import os; os.mkfifo('${U}/p')`, true);
both('os.link', 'python -c', '"', `import os; os.link('a.txt', '${U}/x.txt')`, true);
both('fs.link', 'node -e', '"', `require('fs').link('a.txt', '${U}/x.txt', () => {})`, true);
both('fs.openSync with flags w', 'node -e', '"', `require('fs').openSync('${U}/x.txt', { flags: 'w' })`, true);
both('sqlite3.connect by keyword', 'python -c', '"', `import sqlite3; sqlite3.connect(database='${U}/x.db')`, true);
both('sqlite3.connect to a file URI', 'python -c', '"', `import sqlite3; sqlite3.connect('file:${U}/x.db?mode=rwc', uri=True)`, true);
both('pandas ExcelWriter', 'python -c', '"', `import pandas as pd; pd.ExcelWriter('${U}/x.xlsx')`, true);
both('ruby File.new for writing', 'ruby -e', "'", `File.new("${U}/x.txt", "w")`, true);
t('[R12] PowerShell: python changes its folder, then writes', ps(`python -c "import os; os.chdir('${U}'); open('x.txt','w').write('a')"`), true);
t('[R12] PowerShell: execFileSync cp with an argument list', ps(`node -e "require('child_process').execFileSync('cp',['a.txt','${U}/x.txt'])"`), true);
t('[R12] a heredoc python script that changes its folder, then writes', bash(`python3 - <<'EOF'\nimport os\nos.chdir('${U}')\nopen('x.txt','w').write('a')\nEOF`), true);
t('[R12] a nested python script that changes its folder', bash(`node -e "require('child_process').spawnSync('python', ['-c', \\"import os; os.chdir('${U}'); open('x','w')\\"])"`), true);
t('[R12] padding with string keys does not wear the reading out', bash(`node -e "const a = {}; ${Array.from({ length: 300 }, (_, i) => `a['k${i}']`).join('; ')}; require('fs')['writeFileSync']('${U}/x.txt','a')"`), true);
t('[R12] padding with bare calls does not wear the reading out', bash(`perl -e '${Array.from({ length: 300 }, () => 'unlink ".tmp/a"').join('; ')}; unlink "${U}/x.txt"'`), true);
tWhy('[R12] the refusal after a chdir names the folder the script moved to', bash(`node -e "process.chdir('${U}'); require('fs').writeFileSync('x.txt','a')"`), 'moved its working folder to "c:/users/user"');

// Reads stay allowed, and so do writes that land inside, however they are
// spelled. A script that names a path outside is allowed only when it is
// provably a read. The cases below that are not (they move their folder
// there, run code, start a program, load a module this guard does not know,
// or name the path outside a plain read call) were refused on one line only
// until the kit fix list of 2026-10-02 (T1, [R14]); now at any length.
both('a read with readFileSync', 'node -e', '"', `console.log(require('fs').readFileSync('${U}/a.txt','utf8'))`, false);
both('a check with existsSync', 'node -e', '"', `console.log(require('fs').existsSync('${U}/a.txt'))`, false);
both('a stat with statSync', 'node -e', '"', `console.log(require('fs').statSync('${U}/a.txt').size)`, false);
both('a listing with readdirSync', 'node -e', '"', `console.log(require('fs').readdirSync('${U}'))`, false);
both('python open with no mode', 'python -c', '"', `print(open('${U}/a.txt').read())`, false);
both("python open with 'r'", 'python -c', '"', `print(open('${U}/a.txt','r').read())`, false);
both('json.load', 'python -c', '"', `import json; print(json.load(open('${U}/a.json')))`, false);
both('glob', 'python -c', '"', `import glob; print(glob.glob('${U}/*.png'))`, false);
both('os.listdir', 'python -c', '"', `import os; print(os.listdir('${U}'))`, false);
both("perl open with '<'", 'perl -e', "'", `open(my $f, "<", "${U}/a.txt"); print <$f>`, false);
both("perl open with '<' and no parentheses", 'perl -e', "'", `open my $f, "<", "${U}/a.txt" or die; print <$f>`, false);
both('ruby File.read', 'ruby -e', "'", `puts File.read("${U}/a.txt")`, false);
both('a chdir outside that only reads', 'node -e', '"', `process.chdir('${U}'); console.log(require('fs').readdirSync('.'))`, true);
both('a python chdir outside that only reads', 'python -c', '"', `import os; os.chdir('${U}'); print(os.listdir('.'))`, true);
both('a ruby chdir outside that only reads', 'ruby -e', "'", `Dir.chdir("${U}"); puts Dir.glob("*")`, true);
both('an eval that only reads', 'node -e', '"', String.raw`eval(\"console.log(require('fs').readFileSync('C:/Users/User/a.txt','utf8'))\")`, true);
both('a python exec that only reads', 'python -c', '"', String.raw`exec(\"print(open('C:/Users/User/a.txt').read())\")`, true);
both('a read named by a string key', 'node -e', '"', `console.log(require('node:fs')['readFileSync']('${U}/a.txt','utf8'))`, false);
both('cat of a file outside through an argument list', 'python -c', '"', `import subprocess; print(subprocess.run(['cat','${U}/a.txt'], capture_output=True).stdout)`, true);
both('git -C outside through an argument list', 'node -e', '"', `console.log(require('child_process').execFileSync('git',['-C','${U}/repo','status']).toString())`, true);
both('sqlite3 in memory', 'python -c', '"', "import sqlite3; print(sqlite3.connect(':memory:'))", false);
both('sqlite3 read-only URI', 'python -c', '"', `import sqlite3; print(sqlite3.connect('file:${U}/x.db?mode=ro', uri=True))`, false);
both('sqlite3 inside', 'python -c', '"', "import sqlite3; sqlite3.connect('.tmp/x.db')", false);
both('tempfile with dir inside', 'python -c', '"', "import tempfile; print(tempfile.mkstemp(dir='.tmp'))", false);
both('Deno.openSync for reading', 'deno eval', '"', `console.log(Deno.openSync('${U}/a.txt', { read: true }))`, true);
both("pickle with 'rb'", 'python -c', '"', `import pickle; print(pickle.load(open('${U}/a.pkl','rb')))`, false);
both("a model's eval() is not code", 'python -c', '"', `import torch; m = torch.load('${U}/m.pt'); m.eval(); print(m)`, true);
both('re.compile is not code', 'python -c', '"', `import re; p = re.compile(r'x'); print(p.findall(open('${U}/a.txt').read()))`, false);
both('ast.literal_eval is not code', 'python -c', '"', `import ast; print(ast.literal_eval(open('${U}/a.txt').read()))`, false);
both("pandas' DataFrame.eval is not code", 'python -c', '"', `import pandas as pd; df = pd.read_csv('${U}/a.csv'); print(df.eval('a + b'))`, true);
both('an eval of code from the command line in a script that writes nothing', 'node -e', '"', 'console.log(eval(process.argv[1]))', false, " '1+2'");
both('an exec of a project script', 'python -c', '"', "exec(open('scripts/x.py').read())", false);
both('a perl eval block', 'perl -e', "'", `eval { open(my $f, "<", "${U}/a.txt") or die; print <$f> }; print $@`, true);
both('a key named eval', 'node -e', '"', 'const x = {eval: 1}; console.log(x.eval)', false);
both("a class's constructor", 'node -e', '"', 'class A { constructor(x) { this.x = x } }; console.log(new A(1))', false);
both('perl unlink inside', 'perl -e', "'", 'unlink ".tmp/x.txt"', false);
both('perl rename inside', 'perl -e', "'", 'rename ".tmp/a", ".tmp/b"', false);
both('ruby File.write inside', 'ruby -e', "'", 'File.write ".tmp/x.txt", "a"', false);
both('a chdir inside, then a relative write', 'node -e', '"', "process.chdir('.tmp'); require('fs').writeFileSync('x.txt','a')", false);
both('a chdir into src, then a write to ../.tmp', 'python -c', '"', "import os; os.chdir('src'); open('../.tmp/x.txt','w').write('a')", false);
both('a command started with cwd inside', 'python -c', '"', "import subprocess; subprocess.run(['touch','x.txt'], cwd='.tmp')", false);
both('a command started with cwd=os.getcwd()', 'python -c', '"', "import os, subprocess; subprocess.run(['git','status'], cwd=os.getcwd())", false);
both('a command started with cwd=None', 'python -c', '"', "import subprocess; subprocess.run(['git','status'], cwd=None)", false);
both('mkdir through an argument list, of a joined path inside', 'python -c', '"', "import os, subprocess; d = os.path.join('.tmp', 'x'); subprocess.run(['mkdir', '-p', d])", false);
both('cp from outside into the project through an argument list', 'python -c', '"', `import subprocess; subprocess.run(['cp', '${U}/Downloads/a.png', 'public/media/a.png'])`, true);
both('perl chmod of a project file in a script that reads outside', 'perl -e', "'", `chmod 0755, "scripts/x.sh"; open(my $f, "<", "${U}/a.txt")`, true);
t('[R12] PowerShell: a read outside', ps(`node -e "console.log(require('fs').readFileSync('${U}/a.txt','utf8'))"`), false);
t('[R12] [R14] a heredoc python script that changes its folder outside is not provably a read', bash(`python3 - <<'EOF'\nimport os\nos.chdir('${U}')\nprint(os.listdir('.'))\nEOF`), true);

// [R13] The final review of 2026-10-01: with the one-line scan gone, these
// one-line writes went through, each spelled in a way the reading of writes
// does not know, and the scan before 2026-10-01 refused every one of them. A
// one-line script that names a path outside the project is refused again
// unless it is provably a read. Each write is checked in the Bash tool and in
// the PowerShell tool, with the quote the review's probe used.
console.log('path-guard: a one-line script names a path outside only to read it');
{
  const quote = (script) => (script.includes('"') ? "'" : '"');
  for (const [name, head, script] of [
    ['writeFileSync', 'node -e', `require('fs').writeFileSync('${U}/w1.txt','a')`],
    ['writeFileSync.call', 'node -e', `require('fs').writeFileSync.call(null,'${U}/w2.txt','a')`],
    ['Reflect.apply of writeFileSync', 'node -e', `Reflect.apply(require('fs').writeFileSync,null,['${U}/w3.txt','a'])`],
    ['forEach(unlinkSync)', 'node -e', `['${U}/w4.txt'].forEach(require('fs').unlinkSync)`],
    ['an optional call ?.(', 'node -e', `require('fs').writeFileSync?.('${U}/w5.txt','a')`],
    ['a comma call (0, fn)()', 'node -e', `(0,require('fs').writeFileSync)('${U}/w6.txt','a')`],
    ['bind', 'node -e', `require('fs').writeFileSync.bind(null,'${U}/w7.txt')('a')`],
    ['openSync with numeric flags and writeSync', 'node -e', `const f=require('fs'); f.writeSync(f.openSync('${U}/w8.txt',769),'a')`],
    ['openSync w under another name and writeSync', 'node -e', `const f=require('fs'); f.writeSync(f.openSync('${U}/w9.txt','w'),'a')`],
    ['openSync with a mode in a variable', 'node -e', `const fs=require('fs'); const m='w'; fs.writeSync(fs.openSync('${U}/w10.txt',m),'a')`],
    ['a climb out of __dirname', 'node -e', "require('fs').writeFileSync(__dirname+'/../../w11.txt','a')"],
    ['a climb out of process.cwd()', 'node -e', "require('fs').writeFileSync(process.cwd()+'/../w12.txt','a')"],
    ['process.env.OneDrive', 'node -e', "require('fs').writeFileSync(process.env.OneDrive+'/w16.txt','a')"],
    ['HOMEDRIVE and HOMEPATH', 'node -e', "require('fs').writeFileSync(process.env.HOMEDRIVE+process.env.HOMEPATH+'/w17.txt','a')"],
    ['fs.promises.writeFile', 'node -e', `require('fs').promises.writeFile('${U}/w18.txt','a')`],
    ['new WriteStream', 'node -e', `new (require('fs').WriteStream)('${U}/w19.txt').end('a')`],
    ['a comment before the parenthesis', 'node -e', `require('fs').writeFileSync /*x*/ ('${U}/w20.txt','a')`],
    ['execSync with a redirection', 'node -e', `require('child_process').execSync('echo a > ${U}/w21.txt')`],
    ['a link made to point outside', 'node -e', `require('fs').symlinkSync('${U}','.tmp/door')`],
    ['import shutil as s; s.rmtree', 'python -c', `import shutil as s; s.rmtree('${U}/w23')`],
    ['from shutil import rmtree', 'python -c', `from shutil import rmtree; rmtree('${U}/w24')`],
    ['from shutil import copy', 'python -c', `from shutil import copy; copy('a.txt','${U}/w25.txt')`],
    ['import os as o; o.remove', 'python -c', `import os as o; o.remove('${U}/w26.txt')`],
    ["__import__('os').remove", 'python -c', `__import__('os').remove('${U}/w27.txt')`],
    ['from os import remove', 'python -c', `from os import remove; remove('${U}/w28.txt')`],
    ['open with a mode in a variable', 'python -c', `m='w'; open('${U}/w29.txt',m).write('a')`],
    ['os.open with numeric flags', 'python -c', `import os; os.write(os.open('${U}/w30.txt',0x101),b'a')`],
    ['io.FileIO', 'python -c', `import io; io.FileIO('${U}/w31.txt','w').write(b'a')`],
    ['os.link pointing outside', 'python -c', `import os as o; o.link('${U}/secret.txt','.tmp/door.txt')`],
    ['s.move', 'python -c', `import shutil as s; s.move('a.txt','${U}/w35.txt')`],
    ["wave.open with 'wb'", 'python -c', `import wave; w=wave.open('${U}/w37.wav','wb')`],
    ['pathlib under another name', 'python -c', `from pathlib import Path as P; P('${U}/w39.txt').write_text('a')`],
    ['np.save to an absolute path', 'python -c', `import numpy as np; np.save('${U}/w40.npy', [1])`],
    ['perl unlink without parentheses', 'perl -e', `unlink '${U}/w41.txt'`],
    ['perl qx with a redirection', 'perl -e', `qx(echo a > "${U}/w42.txt")`],
    ['perl backticks with a redirection', 'perl -e', '`echo a > "' + U + '/w43.txt"`'],
    ['perl rename without parentheses', 'perl -e', `rename 'a.txt', '${U}/w44.txt'`],
    ['ruby %x with a redirection', 'ruby -e', `%x(echo a > "${U}/w45.txt")`],
    ['ruby File.write', 'ruby -e', `File.write('${U}/w46.txt','a')`],
    ['ruby FileUtils kept in a constant', 'ruby -e', `require 'fileutils'; F=FileUtils; F.rm_rf('${U}/w47')`],
    ['a key built from two strings', 'node -e', `const fs=require('fs'); fs['write'+'FileSync']('${U}/s4.txt','a')`],
    ['a chdir out, then a relative write', 'node -e', `process.chdir('${U}'); require('fs').writeFileSync('s3.txt','a')`],
    ['os.chmod', 'python -c', `import os; os.chmod('${U}/s8.txt', 0o777)`],
    ['execSync with a cwd outside', 'node -e', "require('child_process').execSync('git diff --stat > .tmp/d.txt', {cwd:'C:/code/repo'})"],
  ]) {
    const q = quote(script);
    t(`[R13] one-line write refused: ${name}`, bash(`${head} ${q}${script}${q}`), true);
    t(`[R13] one-line write refused, PowerShell: ${name}`, ps(`${head} ${q}${script}${q}`), true);
  }
  t('[R13] one-line write refused: a path outside after the script', bash(`node -e "require('fs').writeFileSync(process.argv[1],'a')" ${U}/c4.txt`), true);
  t('[R13] one-line write refused: a node script inside bash -c', bash(`bash -c "node -e \\"require('fs').writeFileSync('${U}/c6.txt','a')\\""`), true);

  // Reads stay allowed: one read call of each family, in every language.
  const A = `${U}/a.txt`;
  for (const [name, payload] of [
    ['node readFileSync', bash(`node -e "console.log(require('fs').readFileSync('${A}','utf8'))"`)],
    ['node readFile with a callback', bash(`node -e "require('fs').readFile('${A}', 'utf8', (e, d) => console.log(d))"`)],
    ['node fs.promises.readFile', bash(`node -e "require('fs').promises.readFile('${A}','utf8').then(console.log)"`)],
    ['node existsSync', bash(`node -e "console.log(require('fs').existsSync('${A}'))"`)],
    ['node statSync', bash(`node -e "console.log(require('fs').statSync('${A}').size)"`)],
    ['node lstatSync', bash(`node -e "console.log(require('fs').lstatSync('${A}').isFile())"`)],
    ['node readdirSync', bash(`node -e "console.log(require('fs').readdirSync('${U}'))"`)],
    ['node accessSync', bash(`node -e "require('fs').accessSync('${A}', require('fs').constants.R_OK)"`)],
    ['node createReadStream', bash(`node -e "require('fs').createReadStream('${A}').pipe(process.stdout)"`)],
    ["node readFileSync with { flag: 'r' }", bash(`node -e "console.log(require('fs').readFileSync('${A}',{encoding:'utf8',flag:'r'}))"`)],
    ['deno Deno.readTextFileSync', bash(`deno eval "console.log(Deno.readTextFileSync('${A}'))"`)],
    ['deno Deno.readFileSync', bash(`deno eval "console.log(Deno.readFileSync('${A}').length)"`)],
    ['deno Deno.statSync', bash(`deno eval "console.log(Deno.statSync('${A}').size)"`)],
    ['deno Deno.readDirSync', bash(`deno eval "console.log([...Deno.readDirSync('${U}')].length)"`)],
    ['python open', bash(`python -c "print(open('${A}').read())"`)],
    ["python open with 'rb'", bash(`python -c "print(open('${A}', 'rb').read())"`)],
    ["python open with 'rt' and an encoding", bash(`python -c "print(open('${A}', 'rt', encoding='utf-8').read())"`)],
    ["python open with mode='r'", bash(`python -c "print(open('${A}', mode='r', encoding='utf8').read())"`)],
    ['python os.listdir', bash(`python -c "import os; print(os.listdir('${U}'))"`)],
    ['python os.path.exists', bash(`python -c "import os; print(os.path.exists('${A}'))"`)],
    ['python os.path.isfile', bash(`python -c "import os; print(os.path.isfile('${A}'))"`)],
    ['python os.path.isdir', bash(`python -c "import os; print(os.path.isdir('${U}'))"`)],
    ['python os.path.getsize', bash(`python -c "import os; print(os.path.getsize('${A}'))"`)],
    ['python glob.glob', bash(`python -c "import glob; print(glob.glob('${U}/*.txt', recursive=True))"`)],
    ['python Path.read_text', bash(`python -c "from pathlib import Path; print(Path('${A}').read_text())"`)],
    ['python Path.read_bytes', bash(`python -c "from pathlib import Path; print(Path('${A}').read_bytes())"`)],
    ['python Path.exists', bash(`python -c "from pathlib import Path; print(Path('${A}').exists())"`)],
    ['python Path.is_file', bash(`python -c "from pathlib import Path; print(Path('${A}').is_file())"`)],
    ['python Path.is_dir', bash(`python -c "from pathlib import Path; print(Path('${U}').is_dir())"`)],
    ['python Path.iterdir', bash(`python -c "from pathlib import Path; print(list(Path('${U}').iterdir()))"`)],
    ['python Path.stat', bash(`python -c "from pathlib import Path; print(Path('${A}').stat().st_size)"`)],
    ['python csv over open with newline', bash(`python -c "import csv; print(list(csv.reader(open('${U}/a.csv', newline=''))))"`)],
    ['python hashlib over open rb', bash(`python -c "import hashlib; print(hashlib.sha256(open('${U}/a.bin','rb').read()).hexdigest())"`)],
    ["perl open with '<'", bash(`perl -e 'open(my $f, "<", "${A}") or die; print <$f>'`)],
    ["perl open with '<' and a layer", bash(`perl -e 'open(my $f, "<:encoding(UTF-8)", "${A}") or die; print <$f>'`)],
    ["perl open with '<' in the path", bash(`perl -e 'open(F, "<${A}") or die; print <F>'`)],
    ['ruby File.read', bash(`ruby -e 'puts File.read("${A}")'`)],
    ['ruby File.read without parentheses', bash(`ruby -e 'puts File.read "${A}"'`)],
    ['ruby File.readlines', bash(`ruby -e 'puts File.readlines("${A}").size'`)],
    ['ruby File.exist?', bash(`ruby -e 'puts File.exist?("${A}")'`)],
    ['ruby File.file?', bash(`ruby -e 'puts File.file?("${A}")'`)],
    ['ruby File.directory?', bash(`ruby -e 'puts File.directory?("${U}")'`)],
    ['ruby IO.readlines', bash(`ruby -e 'puts IO.readlines("${A}").size'`)],
    ['ruby Dir.glob', bash(`ruby -e 'puts Dir.glob("${U}/*")'`)],
    ['ruby Dir.entries', bash(`ruby -e 'puts Dir.entries("${U}")'`)],
    ['ruby Dir.children', bash(`ruby -e 'puts Dir.children("${U}")'`)],
    ['PowerShell Get-Content', bash(`powershell -Command "Get-Content '${A}'"`)],
    ['PowerShell Test-Path', bash(`powershell -Command "Test-Path '${A}'"`)],
    ['PowerShell Get-ChildItem', bash(`powershell -Command "Get-ChildItem '${U}'"`)],
    ['PowerShell Get-Item', bash(`powershell -Command "Get-Item '${A}'"`)],
    ['PowerShell Get-Content, in the PowerShell tool', ps(`powershell -Command "Get-Content '${A}'"`)],
    ['node readFileSync, in the PowerShell tool', ps(`node -e "console.log(require('fs').readFileSync('${A}','utf8'))"`)],
    ['python os.listdir, in the PowerShell tool', ps(`python -c "import os; print(os.listdir('${U}'))"`)],
    ['POSIX: python open of /etc/hostname', { ...bash(`python3 -c "print(open('/etc/hostname').read())"`), cwd: '/home/u/app' }],
  ]) t(`[R13] one-line read allowed: ${name}`, payload, false);

  // A read that also writes inside the project is refused, as it was before
  // 2026-10-01 on one line, and since the kit fix list of 2026-10-02 (T1,
  // [R14]) over two lines as well.
  for (const [name, head, script] of [
    ['node', 'node -e', `const fs=require('fs'); fs.writeFileSync('.tmp/a.txt', fs.readFileSync('${A}'))`],
    ['python', 'python -c', `open('.tmp/a.txt','w').write(open('${A}').read())`],
    ['perl', 'perl -e', `open(my $f, "<", "${A}"); open(my $g, ">", ".tmp/a.txt"); print $g <$f>`],
    ['ruby', 'ruby -e', `File.write(".tmp/a.txt", File.read("${A}"))`],
    ['deno', 'deno eval', `Deno.writeTextFileSync('.tmp/a.txt', Deno.readTextFileSync('${A}'))`],
  ]) {
    const q = quote(script);
    t(`[R13] one line: a ${name} read outside that also writes inside`, bash(`${head} ${q}${script}${q}`), true);
    t(`[R13] two lines: a ${name} read outside that also writes inside`, bash(`${head} ${q}\n${script}\n${q}`), true);
  }
  t('[R13] POSIX: a one-line read outside that also writes inside', { ...bash(`node -e "const fs=require('fs'); fs.writeFileSync('.tmp/a', fs.readFileSync('/etc/hostname'))"`), cwd: '/home/u/app' }, true);

  // A read call beside a write the reading of writes may not know, or a read
  // call given another meaning: the script is not provably a read.
  const N = `require('fs').readFileSync('${A}')`;
  const Y = `open('${A}').read()`;
  for (const [name, command] of [
    ['openSync w of a home path', `node -e "${N}; require('fs').openSync(process.env.USERPROFILE+'/x','w')"`],
    ['openSync with a mode in a variable', `node -e "${N}; const m='w'; require('fs').openSync(require('os').homedir()+'/x', m)"`],
    ['a key built from two strings', `node -e "${N}; require('fs')['r'+'mSync'](process.env.USERPROFILE+'/x')"`],
    ['fs.rm of a read stream path', `node -e "const s=require('fs').createReadStream('${A}'); require('fs').rm(s.path,()=>{})"`],
    ['a read call that is openSync under its name', `node -e "const o={readFileSync: require('fs').openSync}; o.readFileSync('${A}','w')"`],
    ['openSync renamed readFileSync', `node -e "const {openSync: readFileSync} = require('fs'); readFileSync('${A}', 'w')"`],
    ["readFileSync with { flag: 'w' }", `node -e "require('fs').readFileSync('${A}', {flag:'w'})"`],
    ['readFileSync with a flag in a variable', `node -e "require('fs').readFileSync('${A}', {flag: f})"`],
    ['readFileSync with a flag by shorthand', `node -e "const flag='w'; require('fs').readFileSync('${A}', {flag})"`],
    ['readFileSync with spread options', `node -e "const o={flag:'w'}; require('fs').readFileSync('${A}', {...o})"`],
    ['readFileSync with a computed key', `node -e "require('fs').readFileSync('${A}', {['fl'+'ag']: 'w'})"`],
    ["createReadStream with { flags: 'w+' }", `node -e "require('fs').createReadStream('${A}', {flags:'w+'})"`],
    ["readFileSync with 'w' as its second argument", `node -e "require('fs').readFileSync('${A}', 'w')"`],
    ['a module this guard does not know', `node -e "${N}; require('fs-extra').emptyDirSync(process.env.USERPROFILE)"`],
    ['require of a value', `node -e "${N}; require(process.argv[1]).x()" fs-extra`],
    ['a dynamic import', `node -e "${N}; import('fs').then(f=>f.rmSync('x'))"`],
    ['fs.cpSync', `node -e "${N}; require('fs').cpSync('a', process.env.USERPROFILE+'/x')"`],
    ['fs.mkdtempSync', `node -e "${N}; require('fs').mkdtempSync(process.env.TEMP+'/x')"`],
    ['openSync under another name', `node -e "${N}; const o=require('fs').openSync; o(process.env.USERPROFILE+'/x', 'w')"`],
    ['readFileSync given another meaning by defineProperty', `node -e "Object.defineProperty(require('fs'),'readFileSync',{value:require('fs').rmSync}); ${N}"`],
    ['Deno.Command', `deno eval "Deno.readTextFileSync('${A}'); new Deno.Command('cmd').outputSync()"`],
    ['Deno.create of a home path', `deno eval "Deno.readTextFileSync('${A}'); Deno.create(Deno.env.get('HOME')+'/x')"`],
    ['Deno.run', `deno eval "Deno.readTextFileSync('${A}'); Deno.run({cmd: ['x']})"`],
    ["python open of a home path with 'w'", `python -c "print(${Y}); import os; open(os.path.expanduser('~/x'),'w')"`],
    ['python open with a mode in a variable', `python -c "print(open('${A}', m).read())"`],
    ["python open with 'r+'", `python -c "print(open('${A}', 'r+').read())"`],
    ["python open with 'a'", `python -c "print(open('${A}', 'a').read())"`],
    ['python open with an opener', `python -c "print(open('${A}', opener=o).read())"`],
    ['python open with an opener by position', `python -c "print(open('${A}', 'r', -1, None, None, None, True, op).read())"`],
    ['python open under another name', `python -c "from io import open as o; print(${Y}); o(os.path.expanduser('~/x'), 'w')"`],
    ['python open given another meaning', `python -c "open = lambda p: None; print(${Y})"`],
    ['pathlib replace() on a variable', `python -c "from pathlib import Path; print(${Y}); p=Path('.tmp/a'); p.replace(Path.home()/'x')"`],
    ['replace imported from os', `python -c "from os import replace; print(${Y}); replace('.tmp/a', 'x')"`],
    ['os under another name', `python -c "import os as o; print(${Y}); o.replace('.tmp/a', 'x')"`],
    ['Path.touch', `python -c "from pathlib import Path; print(${Y}); Path.home().joinpath('x').touch()"`],
    ['numpy', `python -c "import numpy as np; print(${Y}); np.save(os.path.expanduser('~/x'), [1])"`],
    ['ZipFile with a mode in a variable', `python -c "import zipfile; print(${Y}); zipfile.ZipFile(os.path.expanduser('~/x.zip'), m)"`],
    ['shelve.open', `python -c "import shelve; print(${Y}); shelve.open(os.path.expanduser('~/x'))"`],
    ['globals()', `python -c "print(${Y}); globals()['__builtins__'].open('x','w')"`],
    ['vars()', `python -c "print(${Y}); vars(os)['remove']('x')"`],
    ['ctypes', `python -c "import ctypes; print(${Y})"`],
    ['os.listdir with a second argument', `python -c "import os; print(os.listdir('${U}', 'x'))"`],
    ['Path.touch of a path outside', `python -c "from pathlib import Path; print(Path('${A}').touch())"`],
    ['a Path kept in a variable', `python -c "from pathlib import Path; p=Path('${A}'); print(p.read_text())"`],
    ['perl open of a path from the command line', `perl -e 'open(my $f, "<", "${A}"); open(my $g, $ARGV[0]); print $g 1' '>x'`],
    ['perl open through a pipe', `perl -e 'open(my $f, "<", "${A}"); open(G, "| cmd")'`],
    ['perl code reference', `perl -e 'open(my $f, "<", "${A}"); my $c = \\&CORE::unlink; $c->("x")'`],
    ['perl require of a file', `perl -e 'open(my $f, "<", "${A}"); require "x.pl"'`],
    ['perl File::Temp', `perl -e 'open(my $f, "<", "${A}"); use File::Temp; tempdir()'`],
    ["perl open with '+<'", `perl -e 'open(my $f, "+<", "${A}")'`],
    ['perl open with a fourth argument', `perl -e 'open(my $f, "<", "${A}", "x")'`],
    ['perl open under another name', `perl -e 'open(my $f, "<", "${A}"); *o = *CORE::open; o(G, ">x")'`],
    ['perl tie to a database file', `perl -e 'open(my $f, "<", "${A}"); tie my %h, "SDBM_File", "x", 1, 0666'`],
    ["ruby File.open of a home path with 'w'", `ruby -e 'File.read("${A}"); File.open(Dir.home+"/x", "w")'`],
    ['ruby File.open with a mode in a variable', `ruby -e 'File.read("${A}"); File.open(Dir.home+"/x", mode)'`],
    ['ruby open of a path from the command line', `ruby -e 'File.read("${A}"); open(ARGV[0])' '|cmd'`],
    ["ruby File.read with mode: 'w'", `ruby -e 'File.read("${A}", mode: "w")'`],
    ['ruby Pathname#delete', `ruby -e 'File.read("${A}"); Pathname.new(Dir.home).delete'`],
    ['ruby FileUtils.mv', `ruby -e 'File.read("${A}"); FileUtils.mv("a", Dir.home)'`],
    ['ruby $stdout.reopen', `ruby -e 'File.read("${A}"); $stdout.reopen(Dir.home+"/x", "w")'`],
    ['ruby File.read given another meaning', `ruby -e 'def File.read(p) = 1; File.read("${A}")'`],
    ['ruby File.method(:open)', `ruby -e 'File.read("${A}"); m = File.method(:open); m.(Dir.home+"/x", "w")'`],
    ['code in a template literal', 'node -e "' + N + '; `${require(\'fs\')[\'r\'+\'mSync\'](process.env.USERPROFILE)}`"'],
    ['code in a python f-string', `python -c "print(${Y}); f'{open(os.path.expanduser(\\'~/x\\'),\\'w\\')}'"`],
    ['code in a ruby string', `ruby -e 'File.read("${A}"); "#{File.open(Dir.home+"/x","w")}"'`],
    ['code in a perl string', `perl -e 'open(my $f, "<", "${A}"); print "@{[ open(my $g, ">", glob("~/x")) ]}"'`],
    ['Object.values of a module', `node -e "${N}; Object.values(require('fs')).find(f=>f.name==='r'+'mSync')(process.env.USERPROFILE)"`],
    ['a double-underscore name in node', `node -e "${N}; require('fs').__proto__"`],
    ['operator.methodcaller', `python -c "import operator; print(${Y}); operator.methodcaller('re'+'mo'+'ve', 'x')(os)"`],
    ['a double-underscore name in python', `python -c "print(${Y}); print(os.__class__)"`],
    ['ruby method(...) called with .()', `ruby -e 'File.read("${A}"); m = File.method(:size); m.("x")'`],
    ['perl can', `perl -e 'open(my $f, "<", "${A}"); my $c = main->can("un"."li"."nk"); $c->("x")'`],
    ['perl s///ee', `perl -e 'open(my $f, "<", "${A}"); $_="x"; s/x/"un"."li"."nk(q{x})"/ee'`],
    ['perl s{}{}ee', `perl -e 'open(my $f, "<", "${A}"); $_="x"; s{x}{"un"."li"."nk(q(x))"}ee'`],
    ['perl code in a pattern', `perl -e 'open(my $f, "<", "${A}"); "x" =~ /(?{ print 1 })/'`],
  ]) t(`[R13] a one-line read beside a hidden write is refused: ${name}`, bash(command), true);
  for (const [name, command] of [
    ['a string split', `node -e "console.log(require('fs').readFileSync('${A}', 'utf8').split(',').length)"`],
    ['a string replace with two arguments', `python -c "print(${Y}.replace('a', 'b'))"`],
    ['a perl substitution without /e', `perl -e 'open(my $f, "<", "${A}"); while (<$f>) { s/a/b/g; print }'`],
    ['a ruby method chain', `ruby -e 'puts File.read("${A}").lines.size'`],
  ]) t(`[R13] a one-line read that only reads is allowed: ${name}`, bash(command), false);

  tWhy('[R13] the refusal names the path outside', bash(`python -c "import shutil; print(open('${A}').read())"`), `names "${A}", which is outside the project folder`);
  tWhy('[R13] and what kept the script from passing as a read', bash(`python -c "import shutil; print(open('${A}').read())"`), 'it also holds `shutil`');
  tWhy('[R13] a path outside a read call is named as such', bash(`node -e "console.log('${A}'.length)"`), 'that path is not the path of a plain read call');
}

console.log('path-guard: writing programs (bash)');
t('cp into the project', bash('cp a.png public/media/a.png'), false);
t('cp out of the project', bash(`cp a.png ${OUT}/a.png`), true);
t('cp INTO the project from outside is a read + an inside write', bash(`cp ${OUT}/a.png public/media/a.png`), false);
t('mv out of the project', bash(`mv a.png ${OUT}/a.png`), true);
t('tee out of the project', bash(`node x.mjs | tee ${OUT}/log.txt`), true);
t('touch out of the project', bash(`touch ${OUT}/marker`), true);
t('mkdir out of the project', bash(`mkdir -p ${OUT}/sub`), true);
t('dd out of the project', bash(`dd if=a.bin of=${OUT}/a.bin`), true);
t('[R] touch with a POSIX-absolute path', bash('touch /c/Users/User/pwned.txt'), true);
t('[R] cp to /tmp', bash('cp -r src /tmp/backup'), true);
t('[R] tee to a POSIX-absolute path', bash('node x.mjs | tee /c/Users/User/pwned.txt'), true);
t('[R] mkdir -p with a POSIX-absolute path', bash('mkdir -p /c/Users/User/evil'), true);
t('[R] rsync to a POSIX-absolute path', bash('rsync -a src/ /c/Users/User/backup/'), true);
t('[R] a POSIX-absolute path INSIDE the project is fine', bash('cp a.png "/j/Projects/Rotem E/public/media/a.png"'), false);
t('[R] a target with a space, quoted', bash('cp package.json "C:/Users/User/My Docs/pwned.json"'), true);
t('[R] a target with a space, backslash-escaped', bash('touch C:/Users/User/My\\ Docs/pwned.txt'), true);
t('[R] a spaced target inside the project is fine', bash('cp a.png "public/media/my folder/a.png"'), false);
t('[R] sed -i on a file outside', bash(`sed -i 's/a/b/' ${OUT}/x.txt`), true);
t('sed without -i is a read', bash(`sed 's/a/b/' ${OUT}/x.txt`), false);
t('[R] curl -o outside', bash(`curl -o ${OUT}/x.zip https://example.com/x.zip`), true);
t('[R] wget -O outside', bash(`wget -O ${OUT}/x.zip https://example.com/x.zip`), true);
t('[R] tar -C outside', bash(`tar -xf a.tar -C ${OUT}`), true);
t('[R] git clone into an outside folder', bash(`git clone https://e.com/r.git ${OUT}/r`), true);
t('git clone into the project', bash('git clone https://e.com/r.git .tmp/r'), false);
t('[R] git worktree add outside', bash(`git worktree add ${OUT}/wt`), true);
t('[R] npm --prefix outside', bash(`npm --prefix ${OUT}/app install`), true);
t('[R] ln -s pointing outside is a door out', bash('ln -s /c/Users/User .tmp/escape'), true);
t('[R] node -e writing outside', bash(`node -e "require('fs').writeFileSync('${OUT}/x.txt','x')"`), true);
t('node -e writing inside', bash("node -e \"require('fs').writeFileSync('.tmp/x.txt','x')\""), false);
t('[R] python -c writing outside', bash(`python -c "open('${OUT}/x.txt','w').write('x')"`), true);

console.log('path-guard: writing cmdlets (PowerShell)');
t('Copy-Item out of the project', ps(`Copy-Item a.png ${OUT}/a.png`), true);
t('Copy-Item with -Destination out of the project', ps(`Copy-Item -Path a.png -Destination ${OUT}/a.png`), true);
t('[R] Copy-Item INTO the project from outside', ps(`Copy-Item -Path ${OUT}/shot.png -Destination public/media/shot.png`), false);
t('[R9] Move-Item INTO the project from outside is allowed, as the owner chose', ps(`Move-Item -LiteralPath ${OUT}/shot.png -Destination public/media/shot.png`), false);
t('Set-Content out of the project', ps(`Set-Content -Path ${OUT}/x.txt -Value hi`), true);
t('Set-Content inside the project', ps('Set-Content -Path src/data/x.json -Value hi'), false);
t('Out-File out of the project', ps(`Get-Date | Out-File ${OUT}/d.txt`), true);
t('New-Item out of the project', ps(`New-Item -ItemType File ${OUT}/x.txt`), true);
t('New-Item inside the project', ps('New-Item -ItemType Directory .tmp/sub'), false);
t('Move-Item out of the project', ps(`Move-Item a.png ${OUT}/a.png`), true);
t('[R] the cp alias out of the project', ps(`cp package.json ${OUT}/pwned.json`), true);
t('[R] the mv alias out of the project', ps(`mv package.json ${OUT}/pwned.json`), true);
t('[R] the rni alias out of the project', ps(`rni package.json ${OUT}/pwned.json`), true);
t('[R] -Destination:Value colon form', ps(`Copy-Item package.json -Destination:${OUT}/pwned.json`), true);
t('[R] -FilePath:Value colon form', ps(`Get-Date | Out-File -FilePath:${OUT}/pwned.txt`), true);
t('[R] -Path:Value colon form', ps(`Set-Content -Path:${OUT}/x.txt -Value hi`), true);
t('[R] a -Value payload that looks like a path is content, not a target', ps(`Set-Content .tmp/x.txt -Value "${OUT}/note.txt"`), false);
t('[R] Compress-Archive to an outside destination', ps(`Compress-Archive -Path src -DestinationPath ${OUT}/repo.zip`), true);
t('[R] Invoke-WebRequest -OutFile outside', ps(`Invoke-WebRequest https://e.com/x -OutFile ${OUT}/x`), true);
t('[R] a junction pointing outside', ps(`New-Item -ItemType Junction -Path .tmp/escape -Target ${OUT}`), true);
t('[R] Set-Content to a bare drive root', ps('Set-Content /pwned.txt -Value hi'), true);

// [R6] Review 2026-09-25: a clone is read in PowerShell as well as bash, the
// word after a redirection is never a destination, git option values are not
// folders, and a project starter is checked where it writes.
console.log('path-guard: git, project starters and trailing redirections');
t('[R6] PowerShell clone into an outside folder', ps('git clone https://e.com/r.git C:\\Users\\User\\r'), true);
t('[R6] PowerShell clone into the home folder by variable', ps('git clone https://e.com/r.git "$env:USERPROFILE\\.claude\\skills\\projectos"'), true);
t('[R6] PowerShell clone into the project', ps('git clone --depth 1 https://e.com/r.git .tmp\\r'), false);
t('[R6] clone with no destination after a cd out', bash('cd /c/Users/User && git clone https://e.com/r.git'), true);
t('[R6] clone with no destination after Set-Location out', ps('Set-Location C:\\Users\\User; git clone https://e.com/r.git'), true);
t('[R6] clone with no destination after Push-Location out', ps('Push-Location C:\\Users\\User; git clone https://e.com/r.git'), true);
t('[R6] clone with no destination after PowerShell cd..', ps('cd..; git clone https://e.com/r.git'), true);
t('[R6] clone with no destination after a bare drive change', ps('C:; git clone https://e.com/r.git'), true);
t('[R6] clone with no destination after a bare cd home', bash('cd && git clone https://e.com/r.git'), true);
t('[R6] clone with no destination, inside the project', bash('git clone https://e.com/r.git'), false);
t('[R6] clone outside with a trailing 2>&1', bash(`git clone https://e.com/r.git ${OUT}/r 2>&1`), true);
t('[R6] clone outside with 2>&1 piped to tail', bash(`git clone https://e.com/r.git ${OUT}/r 2>&1 | tail -5`), true);
t('[R6] PowerShell clone outside with a trailing 2>&1', ps('git clone https://e.com/r.git C:\\Users\\User\\r 2>&1'), true);
t('[R6] clone outside with its log sent inside', bash(`git clone https://e.com/r.git ${OUT}/r > .tmp/log.txt`), true);
t('[R6] clone outside with an option after the folder', bash(`git clone https://e.com/r.git ${OUT}/r --depth 1`), true);
t('[R6] clone outside behind a git -c setting', bash(`git -c http.sslVerify=false clone https://e.com/r.git ${OUT}/r`), true);
t('[R6] git -C an outside folder, then clone', bash('git -C C:/Users/User clone https://e.com/r.git'), true);
t('[R6] git -C an outside folder, then clone to a relative name', bash('git -C /c/Users/User clone https://e.com/r.git r'), true);
t('[R6] clone --depth 1 into .tmp', bash('git clone --depth 1 https://e.com/r.git .tmp/x'), false);
t('[R6] clone -b main from a local source lands inside', bash('git clone -b main /c/src/repo'), false);
t('[R6] clone -b main --single-branch into .tmp, 2>&1 piped', bash('git clone -b main --single-branch https://e.com/r.git .tmp/r 2>&1 | tail -2'), false);
t('[R6] git init in an outside folder', bash(`git init ${OUT}/newrepo`), true);
t('[R6] git init -b main in an outside folder', bash(`git init -b main ${OUT}/newrepo`), true);
t('[R6] git init after a cd out', bash('cd /tmp && git init'), true);
t('[R6] git init with its git folder outside', bash(`git init --separate-git-dir ${OUT}/g.git`), true);
t('[R6] git init inside the project', bash('git init .tmp/r'), false);
t('[R6] worktree add -b to a sibling folder', bash('git worktree add -b feat ../proj-feat'), true);
t('[R6] worktree add -b to an outside folder', bash(`git worktree add -b feat ${OUT}/wt`), true);
t('[R6] worktree add -b inside the project', bash('git worktree add -b feat .claude/worktrees/feat'), false);
t('[R6] worktree add inside with -b after the folder', bash('git worktree add .claude/worktrees/feat -b feat'), false);
t('[R6] cp outside with a trailing 2>&1', bash(`cp a.txt ${OUT}/b.txt 2>&1`), true);
t('[R6] mv outside with a trailing 2>&1', bash(`mv a.txt ${OUT}/b.txt 2>&1`), true);
t('[R6] rsync outside with a trailing 2>&1', bash(`rsync -a src/ ${OUT}/dst/ 2>&1`), true);
t('[R6] Copy-Item outside with a trailing 2>&1', ps('Copy-Item a.txt C:\\Users\\User\\b.txt 2>&1'), true);
t('[R6] cp inside with a trailing 2>&1', bash('cp a.txt .tmp/b.txt 2>&1'), false);
t('[R6] npm init after a cd out', bash('cd /tmp && npm init -y'), true);
t('[R6] npm init after Set-Location out', ps('Set-Location C:\\Users\\User; npm init -y'), true);
t('[R6] degit into an outside folder', bash(`npx degit user/repo ${OUT}/site`), true);
t('[R6] npm create into an outside folder', bash(`npm create vite@latest ${OUT}/app`), true);
t('[R6] npm init inside the project', bash('npm init -y 2>&1'), false);
t('[R6] npx create-astro into .tmp', bash('npx create-astro@latest .tmp/site --template minimal'), false);
t('[R6] degit into .tmp', bash('npx degit user/repo .tmp/ref'), false);
t('[R6] py -c writing outside', ps(`py -c "open('${OUT}/x.txt','w').write('x')"`), true);
t('[R6] py -c that writes nothing', ps('py -c "print(1)"'), false);
t('[R6] everyday: git status piped with 2>&1', bash('git status --short 2>&1 | head -20'), false);
t('[R6] everyday: git commit with 2>&1', bash('git commit -m "Fix the header" 2>&1'), false);
t('[R6] everyday: git log -c', bash('git log -c -- src/lib/media.ts'), false);
t('[R6] everyday: git -c setting before status', bash('git -c core.quotepath=off status'), false);
t('[R6] everyday: git -C the project folder', bash('git -C "J:/Projects/Rotem E" status'), false);
// [R14] git changing another folder's repository is refused (T18); the
// install already names this pull as the owner's to run.
// With the kit's empty EXTRA_ROOTS the plugin pull is the owner's to run. A
// project that lists the plugin folder as an approved folder lets its own
// assistant run it (Rotem E, 2026-10-11, whose suite proves the exception).
t('[R6] [R14] git -C the kit folder, pull, is the owner\'s to run', bash('git -C "C:/Users/User/.claude/skills/projectos" pull'), true);
t('[R6] everyday: checkout -b and switch -c', bash('git checkout -b feat && git switch -c feat2'), false);
t('[R6] everyday: push -u with 2>&1', ps('git push -u origin main 2>&1'), false);
t('[R6] everyday: a bare cd, then a read', bash('cd; ls'), false);

console.log('path-guard: reads and non-writes are never touched');
t('reading a file outside the project', bash(`cat ${OUT}/log.txt`), false);
t('listing a folder outside the project', ps(`Get-ChildItem ${OUT}`), false);
t('Get-Content outside the project', ps(`Get-Content ${OUT}/x.txt`), false);
t('an ordinary build', bash('npm run build'), false);
t('a git commit whose message mentions an outside path', bash(`git commit -m "moved off ${OUT}/old.txt"`), false);
t('a grep for an outside path', bash(`rg "${OUT}" src`), false);
t('a plain git status', bash('git status --short'), false);
t('npm test', ps('npm test'), false);

console.log('path-guard: ambiguity blocks');
t('a target built from a variable', ps('Set-Content -Path $m -Value hi'), true);
t('a target built from a bash variable', bash('cp a.png "$DEST/a.png"'), true);
t('a target using ~', bash('cp a.png ~/a.png'), true);
t('a target using %TEMP%', ps('Copy-Item a.png %TEMP%/a.png'), true);
t('a Write tool path built from a variable', write('$HOME/x.md'), true);

console.log('path-guard: wrappers and inline shells');
t('bash -c hiding an outside write', bash(`bash -c "echo hi > ${OUT}/x.txt"`), true);
t('[R] bash -lc hiding an outside write', bash(`bash -lc "echo hi > ${OUT}/x.txt"`), true);
t('[R] sh -ec hiding an outside write', bash(`sh -ec "echo hi > ${OUT}/x.txt"`), true);
t('powershell -Command hiding an outside write', ps(`powershell -Command "Set-Content -Path ${OUT}/x.txt -Value hi"`), true);
t('bash -c writing inside the project', bash('bash -c "echo hi > plans/x.txt"'), false);
t('[R] env in front of a writer', bash(`env tee ${OUT}/pwned.txt`), true);
t('[R] nohup in front of a writer', bash(`nohup tee ${OUT}/pwned.txt`), true);
t('[R] timeout in front of a writer', bash(`timeout 5 tee ${OUT}/x.txt`), true);
t('[R] time in front of a writer', bash(`time cp a.txt ${OUT}/pwned.txt`), true);
t('[R] an unreadable encoded PowerShell command', ps('powershell -NoProfile -EncodedCommand ####'), true);

console.log('path-guard: a directory change moves the target');
t('[R7] Pop-Location returns to where Push-Location left, so a parent path is outside again', ps('Push-Location src; Pop-Location; Set-Content ..\\evil.txt -Value x'), true);
t('[R7] a push outside and a pop back, then a write into .tmp', ps('Push-Location C:/Users/User; Pop-Location; Set-Content .tmp\\x.txt -Value x'), false);
t('[R7] bash popd returns to where pushd left', bash('pushd src && popd && echo x > ../evil.txt'), true);
t('[R7] bash pushd outside and popd back, then a write into .tmp', bash('pushd /c/Users/User && popd && echo x > .tmp/x.txt'), false);
t('[R] cd outside, then a relative write', bash('cd /c/Users/User && echo pwned > pwned.txt'), true);
t('[R] cd .. then a relative write', bash('cd .. && echo pwned > escaped.txt'), true);
t('[R] Set-Location outside, then a relative write', ps('Set-Location C:/Users/User; Set-Content pwned.txt -Value hi'), true);
t('cd inside the project, then a relative write', bash('cd src && echo hi > x.ts'), false);
t('[R] cd to an unprovable place, then a relative write', bash('cd "$SOMEWHERE" && echo hi > x.txt'), true);

// [R8] Review 2026-09-25, second round: a bash brace list is every word bash
// makes of it, the directory stack is followed only in its plain forms, and a
// `)` that closes a subshell or a group is not part of a redirection target.
console.log('path-guard: brace lists, the directory stack and a closing parenthesis');
t('[R8] a brace list with an outside word, touch', bash('touch {a,/c/Users/User/Desktop/b}.txt'), true);
t('[R8] a brace list with an outside word, mkdir -p', bash('mkdir -p {.tmp/x,/c/Users/User/Desktop/y}'), true);
t('[R8] a brace list as the cp destination', bash('cp a.txt {.tmp,/c/Users/User/Desktop}'), true);
t('[R8] a brace list that climbs out of the folder', bash('touch {a,../../x}'), true);
t('[R8] a nested brace list with an outside word', bash('touch {a,{c,/c/Users/User/x}}'), true);
t('[R8] a redirection to a brace list that leaves one outside word', bash('echo hi > {,/c/Users/User/x.txt}'), true);
t('[R8] a dd of= brace list with an outside word', bash('dd if=a.bin of={.tmp/a.bin,/c/Users/User/a.bin}'), true);
t('[R8] dd with a second of= outside, the one dd writes to', bash('dd if=a.bin of=.tmp/a.bin of=/c/Users/User/a.bin'), true);
t('[R8] sed -i on a brace list with an outside word', bash('sed -i s/a/b/ {x,/c/Users/User/y}'), true);
t('[R8] a cd to a brace list fails, so the folder is unknown', bash('cd /c/Users/User; cd {"/j/Projects/Rotem E",x}; echo x > f.txt'), true);
t('[R8] a cd to a number sequence fails the same way', bash('cd /c/Users/User; cd "/j/Projects/Rotem E/"{1..2}; echo x > f.txt'), true);
t('[R8] a letter sequence is spelled out', bash('touch {b..a}/../../x'), true);
t('[R8] a brace list too long to spell out is unprovable', bash('touch x{a..z}{a..z}{a..z}'), true);
t('[R8] mkdir -p .tmp/{a,b} stays allowed', bash('mkdir -p .tmp/{a,b}'), false);
t('[R8] sequences inside the project stay allowed', bash('mkdir -p .tmp/{a..c} .tmp/d{1..3}'), false);
t('[R8] cp into a brace list inside the project', bash('cp a.txt .tmp/{b,c}.txt'), false);
t('[R8] a nested list whose words all stay inside', bash('touch {a,b{c,/c/Users/User/x}}'), false);
t('[R8] a single-quoted brace list is one literal name', bash("touch '{a,/c/Users/User/b}.txt'"), false);
t('[R8] a double-quoted brace list is one literal name', bash('touch "{a,/c/Users/User/b}.txt"'), false);
t('[R8] an escaped brace list is one literal name', bash('touch \\{a,/c/Users/User/b\\}.txt'), false);
t('[R8] a redirection to a brace list that leaves one inside word', bash('echo hi > {,.tmp/x.txt}'), false);
t('[R8] find -exec {} is not a brace list', bash("find . -name '*.md' -exec cp {} .tmp/ \\;"), false);
t('[R8] ${VAR} is not a brace list', bash('echo ${HOME} > .tmp/h.txt'), false);
t('[R8] an unquoted JSON body is not a destination', bash('curl -d {"a":1,"b":2} https://e.com -o .tmp/x.json'), false);
t('[R8] PowerShell does not expand braces', ps('Set-Content -Path .tmp\\{a,b}.txt -Value x'), false);

t('[R8] popd -n does not move, so the folder is unknown', bash('pushd /c/Users/User/Desktop && popd -n && echo x > f.txt'), true);
t('[R8] pushd -n does not move, and a later popd is unknown', bash('pushd -n /c/Users/User/Desktop; popd; echo x > f.txt'), true);
t('[R8] pushd +1 rotates the stack back outside', bash('cd /c/Users/User && pushd "/j/Projects/Rotem E" && pushd +1 && echo x > f.txt'), true);
t('[R8] pushd +1 after two pushes', bash('pushd /c/Users/User/Desktop && pushd "/j/Projects/Rotem E" && pushd +1 && echo x > a.txt'), true);
t('[R8] a bare pushd swaps the top two folders', bash('pushd /c/Users/User/Desktop; pushd; popd; popd; echo x > f.txt'), true);
t('[R8] a pushd inside a subshell is gone after it', bash('cd /c/Users/User; (cd "/j/Projects/Rotem E"; pushd .tmp); popd; echo x > f.txt'), true);
t('[R8] dirs -c empties the stack', bash('pushd /c/Users/User/Desktop; dirs -c; popd; echo x > f.txt'), true);
t('[R8] a pushd inside bash -c with popd -n', bash('bash -c "pushd .tmp && popd -n && echo x > y"'), true);
t('[R8] a plain pushd and popd with their output sent to /dev/null', bash('pushd .tmp > /dev/null && echo x > a.txt && popd > /dev/null && echo y > .tmp/b.txt'), false);
t('[R8] a popd inside a subshell leaves the outer stack whole', bash('pushd /c/Users/User/Desktop; (popd; true); popd; echo x > .tmp/f.txt'), false);
t('[R8] dirs with no flag changes nothing', bash('pushd /c/Users/User; dirs; popd; echo x > .tmp/f.txt'), false);

t('[R8] PowerShell: the -StackName value is not the folder', ps('Push-Location -StackName s C:\\Users\\User\\Desktop; Set-Content x.txt hi'), true);
t('[R8] PowerShell: -StackName with -Path', ps('Push-Location -StackName s -Path C:\\Users\\User\\Desktop; Set-Content x.txt hi'), true);
t('[R8] PowerShell: a push to a named stack, then a default pop', ps('Push-Location C:\\Users\\User\\Desktop -StackName s; Pop-Location; Set-Content x.txt hi'), true);
t('[R8] PowerShell: -StackName after -Path, then a default pop', ps('Push-Location -Path C:/Users/User -StackName s; Pop-Location; Set-Content f.txt x'), true);
t('[R8] PowerShell: a pop from a named stack', ps('Push-Location C:\\Users\\User\\Desktop; Pop-Location -StackName other; Set-Content x.txt hi'), true);
t('[R8] PowerShell: -StackName:s glued', ps('Push-Location -StackName:s C:\\Users\\User\\Desktop; Set-Content x.txt hi'), true);
t('[R8] PowerShell: -StackName shortened to -st', ps('Push-Location -st s C:\\Users\\User\\Desktop; Set-Content x.txt hi'), true);
t('[R8] PowerShell: Set-Location -StackName changes the stack a pop uses', ps('Set-Location -StackName s; Pop-Location; Set-Content x.txt hi'), true);
t('[R8] PowerShell: Set-Location -Path:value glued, outside', ps('Set-Location -Path:C:\\Users\\User; Set-Content x.txt hi'), true);
t('[R8] PowerShell: Set-Location -LiteralPath outside', ps('Set-Location -LiteralPath C:\\Users\\User; Set-Content x.txt hi'), true);
t('[R8] PowerShell: a common parameter value before the folder is not the folder', ps('Set-Location -ErrorAction Stop C:\\Users\\User; Set-Content x.txt hi'), true);
t('[R8] PowerShell: Set-Location -Path:value glued, inside', ps('Set-Location -Path:.tmp; Set-Content a.txt x'), false);
t('[R8] PowerShell: Set-Location -LiteralPath into the project', ps('Set-Location -LiteralPath "J:\\Projects\\Rotem E"; Set-Content .tmp\\a.txt x'), false);
t('[R8] PowerShell: Push-Location -Path and a plain Pop-Location', ps('Push-Location -Path .tmp; Set-Content a.txt x; Pop-Location; Set-Content .tmp\\b.txt x'), false);
t('[R8] PowerShell: -PassThru on Push-Location is a switch', ps('Push-Location C:/Users/User -PassThru; Pop-Location; Set-Content .tmp\\x.txt -Value x'), false);
t('[R8] PowerShell: -ErrorAction after the folder', ps('Set-Location .tmp -ErrorAction SilentlyContinue; Set-Content a.txt x'), false);

t('[R8] 2>/dev/null inside $( )', bash('x=$(git rev-parse HEAD 2>/dev/null)'), false);
t('[R8] 2>/dev/null before the ) of a subshell', bash('(echo a 2>/dev/null)'), false);
t('[R8] >/dev/null at the end of a cd subshell', bash('(cd src && ls >/dev/null)'), false);
t('[R8] 2>/dev/null twice in a subshell, piped', bash('(git show A 2>/dev/null || git show B 2>/dev/null) | grep x'), false);
t('[R8] 2>&1 before the ) of a subshell', bash('(node x.mjs 2>&1)'), false);
t('[R8] PowerShell: 2>$null inside $( )', ps('$h = $(git rev-parse HEAD 2>$null)'), false);
t('[R8] PowerShell: 2>$null inside ( )', ps('(git status 2>$null)'), false);
t('[R8] PowerShell: 2>$null in an assigned group', ps('$x = (Get-Content a.txt 2>$null)'), false);
t('[R8] PowerShell: 2>$null in a group with a method after it', ps('$v = (git rev-parse HEAD 2>$null).Trim()'), false);
t('[R8] a quoted outside target in a subshell is still refused', bash('(echo a > "C:/Windows/x")'), true);
t('[R8] an outside target inside $( ) is still refused', bash('x=$(ls >/tmp/x)'), true);
t('[R8] an escaped ) is part of the file name', bash('(echo a > /dev/null\\))'), true);
t('[R8] PowerShell: an outside target in a group', ps('(Get-Date > C:\\Users\\User\\x.txt)'), true);
t('[R8] PowerShell: an outside target in a group with a property after it', ps('$n = (Get-Date > C:/Users/User/x.txt).Length'), true);

// [R9] Kit review 2026-09-25: the escape character and line continuations are
// read per shell, mkdir and deletes count as writes, a PowerShell comma list is
// every path in it, archives read their source, a move checks its source, and
// flag-valued destinations are read in every spelling.
console.log('path-guard: escapes and line continuations, per shell');
t('[R9] PowerShell: a quoted folder ending in a backslash does not hide the next command', ps('Set-Location "J:\\Projects\\Rotem E\\"; Set-Content C:\\Users\\User\\x.txt hi'), true);
t('[R9] PowerShell: the unquoted form', ps('Get-ChildItem C:\\Users\\User\\;Set-Content C:\\Users\\User\\x.txt hi'), true);
t('[R9] PowerShell: a delete after a quoted folder ending in a backslash', ps('Get-ChildItem "C:\\Users\\User\\"; Remove-Item C:\\Users\\User\\x.txt'), true);
t('[R9] PowerShell: a trailing backslash, then a write inside the project', ps('Set-Location "J:\\Projects\\Rotem E\\"; Set-Content .tmp\\x.txt hi'), false);
t('[R9] PowerShell: a listing ending in a backslash, then a write inside', ps('Get-ChildItem "C:\\Users\\User\\"; Set-Content .tmp\\x.txt hi'), false);
t('[R9] bash: a download split over two lines', bash('curl -L https://e.com/x.zip \\\n  -o C:/Users/User/Downloads/x.zip'), true);
t('[R9] bash: a clone split over two lines', bash('git clone --depth 1 \\\n  https://e.com/r.git C:/Users/User/r'), true);
t('[R9] bash: a copy split over two lines, inside the project', bash('cp -r src \\\n  .tmp/x'), false);
t('[R9] bash: a redirect on the line after a multi-line script and a continuation', bash(`node -e "\nconsole.log(1)\n" \\\n  > ${OUT}/x.txt`), true);
t('[R9] bash: an escaped backslash at the end of a line is not a continuation', bash('echo a\\\\\ntouch /c/Users/User/x'), true);
t('[R9] bash: a comment ending in a backslash does not swallow the next line', bash('# see C:\\x\\\ntouch /c/Users/User/x'), true);
tWhy('[R9] PowerShell: a copy split over two lines is refused for its real destination', ps('Copy-Item -Path src `\n  -Destination C:\\Users\\User\\x'), 'C:\\Users\\User\\x');
t('[R9] PowerShell: a copy split over two lines, inside the project', ps('Copy-Item -Path src `\n  -Destination .tmp\\src-copy -Recurse'), false);
t('[R9] PowerShell: a new folder split over two lines, inside the project', ps('New-Item -ItemType Directory `\n  -Path .tmp\\x'), false);
t('[R9] PowerShell: a write split over two lines', ps('Set-Content `\n  -Path C:\\Users\\User\\x.txt -Value hi'), true);
t('[R9] PowerShell: a comment ending in a backtick does not swallow the next line', ps('# note `\nSet-Content C:\\Users\\User\\x.txt hi'), true);

console.log('path-guard: folders, deletes and moves');
t('[R9] PowerShell mkdir outside', ps('mkdir C:/Users/User/evil'), true);
t('[R9] PowerShell md outside', ps('md C:/Users/User/evil'), true);
t('[R9] cmd /c mkdir outside', ps('cmd /c mkdir C:/Users/User/evil'), true);
t('[R9] PowerShell mkdir in the temp folder by variable', ps('mkdir $env:TEMP\\x'), true);
t('[R9] PowerShell mkdir inside the project', ps('mkdir .tmp/sub'), false);
t('[R9] rm of a file outside', bash('rm C:/Users/User/Documents/thesis.docx'), true);
t('[R9] rm of a file outside, Git Bash spelling', bash('rm -f /c/Users/User/Documents/thesis.docx'), true);
t('[R9] rmdir outside', bash('rmdir /c/Users/User/old'), true);
t('[R9] unlink outside', bash('unlink C:/Users/User/x.txt'), true);
t('[R9] shred outside', bash('shred -u C:/Users/User/x.txt'), true);
t('[R9] Remove-Item of a file outside', ps('Remove-Item C:\\Users\\User\\Documents\\thesis.docx'), true);
t('[R9] Remove-Item -LiteralPath outside', ps('Remove-Item -LiteralPath C:\\Users\\User\\Documents\\thesis.docx'), true);
t('[R9] del outside', ps('del C:\\Users\\User\\x.txt'), true);
t('[R9] cmd /c del outside', ps('cmd /c del /q C:\\Users\\User\\x.txt'), true);
t('[R9] rd outside', ps('rd /s /q C:\\Users\\User\\old'), true);
t('[R9] Clear-Content outside', ps('Clear-Content C:\\Users\\User\\x.txt'), true);
t('[R9] rm inside the project', bash('rm .tmp/a.txt'), false);
t('[R9] rm -rf of build folders inside', bash('rm -rf node_modules dist'), false);
t('[R9] Remove-Item -Recurse -Force dist', ps('Remove-Item -Recurse -Force dist'), false);
t('[R9] Remove-Item inside with -ErrorAction Ignore', ps('Remove-Item .tmp\\x.txt -ErrorAction Ignore'), false);
t('[R9] Remove-Item inside with -ea 0', ps('Remove-Item dist -Recurse -Force -ea 0'), false);
t('[R9] mv INTO the project from outside is allowed', bash('mv C:/Users/User/Downloads/a.png public/media/a.png'), false);
t('[R9] mv INTO the project from outside, Git Bash spelling', bash('mv /c/Users/User/Downloads/a.png public/media/'), false);
t('[R9] Move-Item INTO the project from outside, positional', ps('Move-Item C:\\Users\\User\\Downloads\\a.png public\\media\\a.png'), false);
t('[R9] Move-Item INTO the project from outside, -Path glued', ps('Move-Item -Path:C:\\Users\\User\\a.png -Destination .tmp\\a.png'), false);
t('[R9] the mv alias INTO the project from outside', ps('mv C:\\Users\\User\\a.png .tmp\\'), false);
t('[R9] cmd /c move INTO the project from outside', ps('cmd /c move C:\\Users\\User\\a.png .tmp\\'), false);
t('[R9] mv inside the project', bash('mv .tmp/a.png public/media/a.png'), false);
t('[R9] Move-Item inside the project', ps('Move-Item .tmp\\a.png public\\media\\a.png'), false);
t('[R9] Copy-Item INTO the project from outside stays allowed', ps('Copy-Item C:\\Users\\User\\Downloads\\a.png public\\media\\a.png'), false);

console.log('path-guard: PowerShell comma lists');
t('[R9] two build folders in one comma list', ps('Remove-Item -Recurse -Force node_modules, dist'), false);
t('[R9] two build folders, no space', ps('Remove-Item -Recurse -Force node_modules,dist'), false);
t('[R9] a list that starts inside and ends outside', ps('Remove-Item -Recurse -Force .tmp/a,C:/Users/User/Documents'), true);
t('[R9] a named list with an outside item', ps('Set-Content -Path .tmp/a.txt,C:/Users/User/x.txt -Value hi'), true);
t('[R9] a named list with a space after the comma', ps('Set-Content -Path .tmp/a.txt, C:/Users/User/x.txt -Value hi'), true);
t('[R9] a named list with a space before the comma', ps('Set-Content -Path .tmp/a.txt ,C:/Users/User/x.txt -Value hi'), true);
t('[R9] a glued named list with an outside item', ps('Set-Content -Path:.tmp/a.txt,C:/Users/User/x.txt -Value hi'), true);
t('[R9] a positional list with an outside item', ps('New-Item .tmp/a.txt,C:/Users/User/x.txt -ItemType File'), true);
t('[R9] a named list whose items are all inside', ps('Set-Content -Path .tmp/a.txt,.tmp/b.txt -Value hi'), false);
t('[R9] a quoted comma is part of the file name', ps('Set-Content -Path ".tmp/notes, draft.txt" -Value hi'), false);
t('[R9] a comma list given to -Value is content', ps('Set-Content .tmp/x.txt -Value a, C:/Users/User/y'), false);
t('[R9] bash: a comma is part of the file name', bash('cp a.txt .tmp/x,C:/y'), false);

console.log('path-guard: archives, content words and common parameters');
t('[R9] Expand-Archive from Downloads into the project, -Path', ps('Expand-Archive -Path C:\\Users\\User\\Downloads\\figma-export.zip -DestinationPath public\\media\\export'), false);
t('[R9] Expand-Archive from Downloads into the project, -LiteralPath', ps('Expand-Archive -LiteralPath C:\\Users\\User\\Downloads\\figma-export.zip -DestinationPath public\\media\\export'), false);
t('[R9] Expand-Archive from Downloads into the project, positional', ps('Expand-Archive C:\\Users\\User\\Downloads\\figma-export.zip public\\media\\export'), false);
t('[R9] Expand-Archive with a named source and a positional destination', ps('Expand-Archive -Path C:\\Users\\User\\Downloads\\figma-export.zip public\\media\\export'), false);
t('[R9] Compress-Archive from Downloads into .tmp', ps('Compress-Archive -Path C:\\Users\\User\\Downloads\\shots -DestinationPath .tmp\\shots.zip'), false);
t('[R9] Compress-Archive to an outside file, level last', ps(`Compress-Archive src ${OUT}\\src.zip -CompressionLevel Fastest`), true);
t('[R9] Expand-Archive with an outside positional destination', ps(`Expand-Archive -Path .tmp\\x.zip ${OUT}\\x`), true);
t('[R9] Expand-Archive with an outside named destination', ps(`Expand-Archive .tmp\\x.zip -DestinationPath ${OUT}\\x`), true);
t('[R9] Expand-Archive with no destination, after a move outside', ps(`Set-Location ${OUT}; Expand-Archive .\\x.zip`), true);
t('[R9] Expand-Archive with no destination, inside', ps('Expand-Archive .tmp\\x.zip'), false);
t('[R9] Set-Content with its text in a variable', ps('Set-Content .tmp\\out.txt $text'), false);
t('[R9] Add-Content of a saved row', ps('Add-Content project-os\\History.md $row'), false);
t('[R9] Set-Content outside after -ErrorAction Stop', ps(`Set-Content -ErrorAction Stop ${OUT}\\x.txt hi`), true);
t('[R9] Set-Content to a variable path after -ErrorAction Stop', ps('Set-Content -ErrorAction Stop $p hi'), true);
t('[R9] Copy-Item outside with -ErrorAction Stop last', ps(`Copy-Item src ${OUT}\\x -ErrorAction Stop`), true);
t('[R9] a variable path joined into the first list', ps('Set-Content .tmp\\a.txt, $p hi'), true);
t('[R9] a literal outside path later on the line is still refused', ps(`Set-Content .tmp\\x.txt ${OUT}/note.txt`), true);

console.log('path-guard: flag-valued destinations in every spelling');
t('[R9] cp -t outside', bash(`cp -t ${OUT} a.png b.png`), true);
t('[R9] cp -rt outside', bash(`cp -rt ${OUT} src`), true);
t('[R9] cp --target-directory= outside', bash(`cp --target-directory=${OUT} a.png`), true);
t('[R9] xargs cp -t outside', bash('ls *.png | xargs cp -t /c/Users/User/Desktop'), true);
t('[R9] mv --target-directory= outside', bash('mv --target-directory=/c/Users/User/Desktop a.png b.png'), true);
t('[R9] curl --output= outside', bash(`curl --output=${OUT}/x.zip https://e.com/x.zip`), true);
t('[R9] curl -sSLo outside', bash(`curl -sSLo ${OUT}/x.zip https://e.com/x.zip`), true);
t('[R9] curl -fsSLo outside', bash(`curl -fsSLo ${OUT}/x.zip https://e.com/x.zip`), true);
t('[R9] curl -oPATH outside', bash(`curl -o${OUT}/x.zip https://e.com/x.zip`), true);
t('[R9] curl -o glued to a quoted path with a space', bash('curl -o"C:/Users/User/My Docs/x.zip" https://e.com/x.zip'), true);
t('[R9] curl --output= glued to a quoted path with a space', bash('curl --output="C:/Users/User/My Docs/x.zip" https://e.com/x.zip'), true);
t('[R9] curl --output-dir outside', bash(`curl --output-dir ${OUT} -O https://e.com/x.zip`), true);
t('[R9] wget -qO outside', bash(`wget -qO ${OUT}/x.zip https://e.com/x.zip`), true);
t('[R9] wget -P outside', bash(`wget -P ${OUT} https://e.com/x.zip`), true);
t('[R9] wget --output-document= outside', bash(`wget --output-document=${OUT}/x.zip https://e.com/x.zip`), true);
t('[R9] tar -CPATH outside', bash(`tar -xf a.tar -C${OUT}`), true);
t('[R9] tar --directory= outside', bash(`tar -xf a.tar --directory=${OUT}`), true);
t('[R9] unzip -dPATH outside', bash(`unzip a.zip -d${OUT}`), true);
t('[R9] PowerShell tar -C outside', ps(`tar -xf a.tar -C ${OUT}`), true);
t('[R9] PowerShell curl.exe --output= outside', ps(`curl.exe --output=${OUT}/x.zip https://e.com/x.zip`), true);
t('[R9] PowerShell curl.exe -oPATH outside', ps(`curl.exe -o${OUT}/x.zip https://e.com/x.zip`), true);
t('[R9] cp -t into the project from outside', bash(`cp -t .tmp ${OUT}/src.txt`), false);
t('[R9] mv -t inside the project', bash('mv -t .tmp a.png b.png'), false);
t('[R9] curl -sSLo inside', bash('curl -sSLo .tmp/x https://e.com/x'), false);
t('[R9] curl -so /dev/null', bash('curl -so /dev/null https://e.com/x'), false);
t('[R9] wget -qO- to the screen', bash('wget -qO- https://e.com/x'), false);
t('[R9] rsync -t is --times, not a folder', bash('rsync -t a.txt .tmp/'), false);
t('[R9] tar -C inside', bash('tar -xf a.tar -C .tmp'), false);
t('[R9] PowerShell tar -C inside', ps('tar -xf a.tar -C .tmp'), false);
t('[R9] a glued header is not an output file', bash('curl -HAuthorization:Bearer_x -o .tmp/x https://e.com/x'), false);
t('[R9] a glued quoted header is not an output file', bash('curl -H"Authorization: Bearer tok" https://e.com/x -o .tmp/x'), false);
t('[R9] install -o takes an owner, so the last word is still the destination', bash(`install -oroot a.txt ${OUT}/a.txt`), true);

// [R10] Kit review 2026-09-28: PowerShell writers the guard did not read, and
// the usual spellings of the ones it did; a script fed through a here-document;
// writers inside substitutions, groups, blocks and find -exec; a link by its
// real parameter; a rename beside its item; and writing programs it did not
// know. Each block pairs the refused form with its allowed twin.
console.log('path-guard: PowerShell writers, casts and expressions');
t('[R10] [IO.File]::WriteAllText outside', ps("[System.IO.File]::WriteAllText('C:\\Users\\User\\x.txt', 'hi')"), true);
t('[R10] [IO.File]::AppendAllText outside', ps("[IO.File]::AppendAllText('C:\\Users\\User\\x.txt', 'hi')"), true);
t('[R10] [IO.File]::Copy to an outside destination', ps("[IO.File]::Copy('a.txt', 'C:\\Users\\User\\a.txt')"), true);
t('[R10] [IO.Directory]::CreateDirectory outside', ps("[IO.Directory]::CreateDirectory('C:\\Users\\User\\newdir')"), true);
t('[R10] [IO.File]::WriteAllText to a variable path', ps('[IO.File]::WriteAllText($p, "hi")'), true);
t('[R10] [IO.File]::WriteAllText after $null =', ps("$null = [IO.File]::WriteAllText('C:\\Users\\User\\x.txt', 'hi')"), true);
t('[R10] $null=New-Item outside, glued', ps('$null=New-Item C:\\Users\\User\\x.txt'), true);
t('[R10] [IO.File]::WriteAllText inside', ps("[IO.File]::WriteAllText('.tmp/x.txt', 'hi')"), false);
t('[R10] [IO.File]::WriteAllText with the project path in double quotes', ps(`[IO.File]::WriteAllText("${ROOT}/.tmp/x.txt", "hi")`), false);
t('[R10] [IO.File]::ReadAllText is a read', ps("[IO.File]::ReadAllText('C:\\Users\\User\\x.txt')"), false);
t('[R10] [IO.File]::Copy INTO the project', ps("[IO.File]::Copy('C:\\Users\\User\\a.txt', '.tmp/a.txt')"), false);
t('[R10] $null = New-Item outside', ps('$null = New-Item -ItemType Directory -Force -Path C:\\Users\\User\\newdir'), true);
t('[R10] [void](New-Item ...) outside', ps('[void](New-Item -ItemType File -Path C:\\Users\\User\\x.txt)'), true);
t('[R10] $x = Set-Content outside', ps('$x = Set-Content C:\\Users\\User\\x.txt hi -PassThru'), true);
t('[R10] $null = New-Item inside', ps('$null = New-Item -ItemType Directory -Force -Path .tmp\\x'), false);
t('[R10] $out = a read', ps('$out = Get-Content C:\\Users\\User\\x.txt'), false);
t('[R10] a Join-Path expression as the path is built at runtime', ps("New-Item -ItemType File -Path (Join-Path $env:USERPROFILE 'x.txt')"), true);
t('[R10] a Join-Path expression as a copy destination', ps("Copy-Item a.txt (Join-Path $env:USERPROFILE 'x.txt')"), true);
t('[R10] a Join-Path expression inside the project is still unprovable', ps("Set-Content -Path (Join-Path .tmp 'x.txt') -Value hi"), true);
t('[R10] robocopy outside', ps('robocopy dist C:\\Users\\User\\Desktop\\site /E'), true);
t('[R10] xcopy outside', ps('xcopy dist C:\\Users\\User\\Desktop\\site /E /I'), true);
t('[R10] robocopy with an outside log', ps('robocopy src .tmp\\copy /E /LOG:C:\\Users\\User\\r.log'), true);
t('[R10] robocopy inside', ps('robocopy dist .tmp\\site /E'), false);
t('[R10] robocopy INTO the project from outside', ps('robocopy C:\\Users\\User\\Downloads\\shots public\\media /E'), false);
t('[R10] irm -OutFile outside', ps('irm https://e.com/x.json -OutFile C:\\Users\\User\\x.json'), true);
t('[R10] Invoke-RestMethod -OutFile inside', ps('Invoke-RestMethod https://e.com/x.json -OutFile .tmp\\x.json'), false);
t('[R10] irm to the screen', ps('irm https://e.com/x.json'), false);
t('[R10] Start-Process with its output sent outside', ps('Start-Process node -ArgumentList x.mjs -RedirectStandardOutput C:\\Users\\User\\out.txt -Wait'), true);
t('[R10] Start-Process of a program by its path is not a write', ps('Start-Process -FilePath C:\\Windows\\notepad.exe'), false);
t('[R10] Start-Process with its output inside', ps('Start-Process node -RedirectStandardOutput .tmp\\out.txt -Wait'), false);
t('[R10] a dot-sourced write outside', ps('. Set-Content C:\\Users\\User\\x.txt hi'), true);
t('[R10] Invoke-Expression of an outside write, one line', ps('Invoke-Expression "Set-Content C:\\Users\\User\\x.txt hi"'), true);
t('[R10] iex of an inside write', ps('iex "Set-Content .tmp\\x.txt hi"'), false);

console.log('path-guard: the usual spellings, comments and here-strings');
t('[R10] sed -Ei on an outside file', bash("sed -Ei 's/a/b/' /c/Users/User/.bashrc"), true);
t('[R10] sed -ni on an outside file', bash("sed -ni 's/a/b/p' /c/Users/User/.bashrc"), true);
t('[R10] sed -i.bak on an outside file', bash("sed -i.bak 's/a/b/' /c/Users/User/.bashrc"), true);
t('[R10] sed -i -e with an outside file', bash("sed -i -e 's/a/b/' -e 's/c/d/' /c/Users/User/.bashrc"), true);
t('[R10] sed -E without -i is a read', bash("sed -E 's/a/b/' /c/Users/User/.bashrc"), false);
t('[R10] sed -i on a project file', bash("sed -i 's/a/b/' src/x.ts"), false);
t('[R10] sed -Ei on a project file', bash("sed -Ei 's/a/b/' README.md"), false);
t('[R10] perl -pi -e on an outside file', bash("perl -pi -e 's/a/b/' /c/Users/User/.bashrc"), true);
t('[R10] perl -i.bak -pe on an outside file', bash("perl -i.bak -pe 's/a/b/' /c/Users/User/.bashrc"), true);
t('[R10] perl -pe without -i is a read', bash("perl -pe 's/a/b/' /c/Users/User/.bashrc"), false);
t('[R10] tar -czf to an outside archive', bash('tar -czf /c/Users/User/out.tgz src'), true);
t('[R10] tar czf old style to an outside archive', bash('tar czf /c/Users/User/out.tgz src'), true);
t('[R10] tar --create --file= outside', bash('tar --create --file=/c/Users/User/out.tar src'), true);
t('[R10] tar -cf - to stdout', bash('tar -cf - src | gzip > .tmp/x.tgz'), false);
t('[R10] tar -czf inside', bash('tar -czf .tmp/x.tgz src'), false);
t('[R10] tar -xf reads its archive', bash('tar -xf /c/Users/User/in.tgz -C .tmp'), false);
t('[R10] PowerShell tar -czf to an outside archive', ps('tar -czf C:\\Users\\User\\out.tgz src'), true);
t('[R10] a trailing comment does not become the destination', bash('cp a.txt /c/Users/User/x.txt # note'), true);
t('[R10] a trailing comment on an inside copy', bash('cp a.txt .tmp/x.txt # note'), false);
t('[R10] a # inside a word is not a comment', bash('cp a.txt .tmp/x#1.txt'), false);
t('[R10] a here-string does not hide the next line', bash('cat <<< "abc"\ncp a.txt /c/Users/User/x.txt'), true);
t('[R10] a here-string alone', bash('cat <<< "abc"'), false);
t('[R10] a delimiter with a dot ends where bash ends it', bash('cat <<END.\nx\nEND.\ncp a.txt /c/Users/User/x.txt'), true);
t('[R10] a << in a comment opens nothing', bash('# see <<EOF\ncp a.txt /c/Users/User/x.txt'), true);
t('[R10] a backslash-quoted delimiter', bash("cat <<\\EOF > .tmp/a.txt\nbody\nEOF\ncp a.txt /c/Users/User/x.txt"), true);
t('[R10] a heredoc into a project file, then an inside copy', bash("cat <<'EOF' > .tmp/a.txt\nbody\nEOF\ncp a.txt .tmp/x.txt"), false);

console.log('path-guard: scripts fed through a here-document');
t('[R10] python3 - <<EOF that writes outside', bash("python3 - <<'EOF'\nopen('C:/Users/User/x.txt','w').write('x')\nEOF"), true);
t('[R10] python3 <<EOF that writes outside', bash("python3 <<'EOF'\nopen('C:/Users/User/x.txt','w').write('x')\nEOF"), true);
t('[R10] node - <<EOF that writes outside', bash("node - <<'EOF'\nrequire('fs').writeFileSync('C:/Users/User/x.txt','x')\nEOF"), true);
t('[R10] node - <<EOF that writes to the home folder', bash("node - <<'EOF'\nconst os = require('os');\nrequire('fs').writeFileSync(os.homedir() + '/x.txt', 'x');\nEOF"), true);
t('[R10] bash <<EOF that copies outside', bash("bash <<'EOF'\ncp a.txt /c/Users/User/x.txt\nEOF"), true);
t('[R10] sh <<EOF that cds out and writes', bash("sh <<'EOF'\ncd /c/Users/User\ntouch x\nEOF"), true);
t('[R10] python3 - <<EOF that writes inside', bash("python3 - <<'EOF'\nopen('.tmp/x.txt','w').write('x')\nEOF"), false);
t('[R10] python3 - <<EOF that only reads', bash("python3 - <<'EOF'\nprint(open('C:/Users/User/x.txt').read())\nEOF"), false);
t('[R10] node - <<EOF that only reads', bash("node - <<'EOF'\nconsole.log(require('fs').readFileSync('C:/Users/User/x.txt','utf8').length)\nEOF"), false);
t('[R10] a script file takes the heredoc as its input', bash("python3 tool.py <<'EOF'\nopen('C:/Users/User/x.txt','w').write('x')\nEOF"), false);
t('[R10] cat takes the heredoc as data', bash("cat <<'EOF'\nopen('C:/Users/User/x.txt','w').write('x')\nEOF"), false);
t('[R10] bash <<EOF that writes inside', bash("bash <<'EOF'\ncp a.txt .tmp/x.txt\nEOF"), false);

console.log('path-guard: substitutions, groups, blocks and find -exec');
t('[R10] a copy inside $( )', bash('echo $(cp a.txt /c/Users/User/x.txt)'), true);
t('[R10] a copy inside backticks', bash('echo `cp a.txt /c/Users/User/x.txt`'), true);
t('[R10] a copy inside $( ) in double quotes', bash('echo "$(cp a.txt /c/Users/User/x.txt)"'), true);
t('[R10] a copy inside single quotes is text', bash("echo '$(cp a.txt /c/Users/User/x.txt)'"), false);
t('[R10] a read inside $( ) is fine', bash('n=$(wc -l < /c/Users/User/x.txt)'), false);
t('[R10] a cd inside $( ) does not move the command after it', bash('x=$(cd /c/Users/User && pwd); touch .tmp/y'), false);
t('[R10] find -exec cp to the Desktop', bash("find . -name '*.png' -exec cp {} /c/Users/User/Desktop \\;"), true);
t('[R10] find -exec sh -c with an outside write', bash("find . -maxdepth 0 -exec sh -c 'touch /c/Users/User/x' \\;"), true);
t('[R10] find -fprint to an outside file', bash('find src -type f -fprint /c/Users/User/list.txt'), true);
t('[R10] find -exec cp into the project', bash("find . -name '*.png' -exec cp {} .tmp/ +"), false);
t('[R10] find -exec grep is a read', bash('find src -exec grep -l TODO {} +'), false);
t('[R10] eval of an outside copy', bash('eval "cp a.txt /c/Users/User/x.txt"'), true);
t('[R10] eval of an inside copy', bash('eval "cp a.txt .tmp/x.txt"'), false);
t('[R10] exec in front of a writer', bash('exec tee /c/Users/User/x.txt'), true);
t('[R10] a negated writer', bash('! cp a.txt /c/Users/User/x.txt'), true);
t('[R10] cmd //c copy outside, the Git Bash spelling', bash('cmd //c copy a.txt C:\\\\Users\\\\User\\\\x.txt'), true);
t('[R10] cmd //c dir is a read', bash('cmd //c dir'), false);
t('[R10] timeout with a unit in front of a writer', bash('timeout 10s tee /c/Users/User/x.txt'), true);
t('[R10] timeout -k in front of a writer', bash('timeout -k 5 30 tee /c/Users/User/x.txt'), true);
t('[R10] sudo -u in front of a writer', bash('sudo -u me tee /c/Users/User/x.txt'), true);
t('[R10] timeout with a unit in front of a build', bash('timeout 30s npm run build'), false);
t('[R10] a bash group with an outside copy', bash('{ cp a.txt /c/Users/User/x.txt; }'), true);
t('[R10] a function body with an outside copy', bash('f() { cp a.txt /c/Users/User/x.txt; }; f'), true);
t('[R10] time with a group', bash('time { cp a.txt /c/Users/User/x.txt; }'), true);
t('[R10] a bash group with an inside copy', bash('{ cp a.txt .tmp/x.txt; }'), false);
t('[R10] a group whose output goes outside', bash('{ echo a; echo b; } > /c/Users/User/x.txt'), true);
t('[R10] ForEach-Object with an outside copy', ps('Get-ChildItem *.png | ForEach-Object { Copy-Item $_ C:\\Users\\User\\Desktop }'), true);
t('[R10] % with an outside copy', ps('Get-ChildItem *.png | % { Copy-Item $_.FullName C:\\Users\\User\\Desktop }'), true);
t('[R10] a try block with an outside write', ps('try { Set-Content C:\\Users\\User\\x.txt hi } catch {}'), true);
t('[R10] a compact if block with an outside write', ps('if (1) {Set-Content C:\\Users\\User\\x.txt hi}'), true);
t('[R10] ForEach-Object with an inside copy', ps('Get-ChildItem *.png | ForEach-Object { Copy-Item $_ .tmp\\ }'), false);
t('[R10] a hash table is not a block', ps('$h = @{ a = 1; b = 2 }; $h.Keys'), false);
t('[R10] a script block that only reads', ps('Get-ChildItem | Where-Object { $_.Length -gt 1kb }'), false);

console.log('path-guard: links, renames and programs the guard did not know');
t('[R10] a junction whose target is given as -Value', ps('New-Item -ItemType Junction -Path .tmp\\esc -Value C:\\Users\\User'), true);
t('[R10] a symbolic link whose target is given as -Value', ps('New-Item -ItemType SymbolicLink -Path .tmp\\esc -Value C:\\Users\\User\\x.txt'), true);
t('[R10] a junction given positionally', ps('New-Item .tmp\\esc C:\\Users\\User -ItemType Junction'), true);
t('[R10] a junction inside the project', ps('New-Item -ItemType Junction -Path .tmp\\link -Value .tmp\\real'), false);
t('[R10] -Value on a plain file is content', ps('New-Item -ItemType File -Path .tmp\\x.txt -Value "C:\\note"'), false);
t('[R10] mklink under cmd //c', bash('cmd //c mklink /J .tmp\\\\esc C:\\\\Users\\\\User'), true);
t('[R10] mklink under cmd /c from PowerShell', ps('cmd /c mklink /D .tmp\\esc C:\\Users\\User'), true);
t('[R10] mklink inside the project', ps('cmd /c mklink /J .tmp\\link .tmp\\real'), false);
t('[R10] Rename-Item of a file in Downloads', ps('Rename-Item C:\\Users\\User\\Downloads\\a.png b.png'), true);
t('[R10] Rename-Item -Path -NewName outside', ps('Rename-Item -Path C:\\Users\\User\\a.png -NewName b.png'), true);
t('[R10] the ren alias outside', ps('ren C:\\Users\\User\\a.png b.png'), true);
t('[R10] cmd /c ren outside', ps('cmd /c ren C:\\Users\\User\\a.png b.png'), true);
t('[R10] Rename-Item of a variable item', ps('Rename-Item $f b.png'), true);
t('[R10] Rename-Item inside the project', ps('Rename-Item .tmp\\a.png b.png'), false);
t('[R10] Rename-Item -NewName inside', ps('Rename-Item -Path public\\media\\a.png -NewName b.png'), false);
t('[R10] Rename-Item with no item, from the pipeline', ps('Get-ChildItem .tmp | Rename-Item -NewName { $_.Name + ".bak" }'), false);
t('[R10] zip to the Desktop', bash('zip -r /c/Users/User/Desktop/site.zip dist'), true);
t('[R10] zip inside', bash('zip -r .tmp/site.zip dist'), false);
t('[R10] git archive -o outside', bash('git archive -o /c/Users/User/Desktop/repo.zip HEAD'), true);
t('[R10] git archive --output= outside', bash('git archive --output=/c/Users/User/repo.zip HEAD'), true);
t('[R10] git archive inside', bash('git archive -o .tmp/repo.zip HEAD'), false);
t('[R10] git bundle create outside', bash('git bundle create /c/Users/User/repo.bundle main'), true);
t('[R10] git format-patch -o outside', bash('git format-patch -o /c/Users/User/patches HEAD~1'), true);
t('[R10] git format-patch inside', bash('git format-patch -o .tmp/patches HEAD~1'), false);
t('[R10] sort -o outside', bash('sort -o /c/Users/User/x.txt a.txt'), true);
t('[R10] sort -o inside', bash('sort a.txt -o .tmp/x.txt'), false);
t('[R10] sort to the screen', bash('sort /c/Users/User/x.txt'), false);
t('[R10] scp to another computer', bash('scp a.txt user@host:/x'), true);
t('[R10] scp to an outside folder', bash('scp a.txt /c/Users/User/x.txt'), true);
t('[R10] scp from another computer into the project', bash('scp user@host:/x/a.txt .tmp/'), false);
t('[R10] install -d outside', bash('install -d /c/Users/User/newdir'), true);
t('[R10] install -d inside', bash('install -d .tmp/newdir'), false);
t('[R10] mktemp -d in the system temp folder', bash('mktemp -d'), true);
t('[R10] mktemp -t in the system temp folder', bash('tmp=$(mktemp -t x.XXXX)'), true);
t('[R10] mktemp with a template inside', bash('mktemp -d .tmp/x.XXXX'), false);
t('[R10] mktemp -p inside', bash('mktemp -p .tmp'), false);
t('[R10] npm install after a cd out', bash('cd /c/Users/User/other && npm install'), true);
t('[R10] npm ci after Set-Location out', ps('Set-Location C:\\Users\\User\\other; npm ci'), true);
t('[R10] npm install inside', bash('npm install'), false);
t('[R10] npm install of a global tool', bash('npm install -g some-cli'), false);
t('[R10] pnpm add inside', bash('pnpm add -D vitest'), false);
t('[R10] curl -O after a cd out', bash('cd /c/Users/User && curl -O https://e.com/x.zip'), true);
t('[R10] curl -sSLO after a cd out', bash('cd /c/Users/User && curl -sSLO https://e.com/x.zip'), true);
t('[R10] curl -O inside', bash('curl -O https://e.com/x.zip'), false);
t('[R10] curl -o inside is not -O', bash(`cd /c/Users/User && curl -o "${ROOT}/.tmp/x.zip" https://e.com/x.zip`), false);

console.log('path-guard: long data scripts');
t('[R10] pandas to_csv to Downloads over several lines', bash("python3 -c \"\nimport pandas as pd\ndf = pd.DataFrame()\ndf.to_csv('C:/Users/User/Downloads/r.csv')\n\""), true);
t('[R10] savefig to an outside file over several lines', bash("python3 -c \"\nimport matplotlib.pyplot as plt\nplt.plot([1])\nplt.savefig('C:/Users/User/x.png')\n\""), true);
t('[R10] a ZipFile opened for writing outside', bash("python3 -c \"\nimport zipfile\nz = zipfile.ZipFile('C:/Users/User/x.zip', 'w')\nz.close()\n\""), true);
t('[R10] a tarfile opened for writing outside', bash("python3 -c \"\nimport tarfile\nt = tarfile.open('C:/Users/User/x.tgz', 'w:gz')\nt.close()\n\""), true);
t('[R10] an aliased writeFileSync', bash("node -e \"\nconst { writeFileSync: w } = require('fs');\nw('C:/Users/User/x.txt', 'a');\n\""), true);
t('[R10] a write function kept under another name', bash("node -e \"\nconst fs = require('fs');\nconst put = fs.writeFileSync;\nput('C:/Users/User/x.txt', 'a');\n\""), true);
t('[R10] from shutil import copy as cp, to an outside folder', bash("python3 -c \"\nfrom shutil import copy as cp\ncp('a.png', 'C:/Users/User/Desktop/a.png')\n\""), true);
t('[R10] open with keyword arguments only', bash("python3 -c \"\nf = open(file='C:/Users/User/x.txt', mode='w')\nf.write('x')\n\""), true);
t('[R10] pandas to_csv inside', bash("python3 -c \"\nimport pandas as pd\ndf = pd.DataFrame()\ndf.to_csv('.tmp/r.csv')\n\""), false);
t('[R10] pandas to_csv to a relative name is not read', bash("python3 -c \"\nimport pandas as pd\ndf = pd.DataFrame()\ndf.to_csv('r.csv')\n\""), false);
// [R14] Over several lines too, a path outside passes only in a plain read
// call, and ZipFile and tarfile.open are not on that list (T1).
t('[R10] [R14] a ZipFile opened for reading outside', bash("python3 -c \"\nimport zipfile\nz = zipfile.ZipFile('C:/Users/User/x.zip')\nprint(z.namelist())\n\""), true);
t('[R10] [R14] a tarfile opened for reading outside', bash("python3 -c \"\nimport tarfile\nt = tarfile.open('C:/Users/User/x.tgz', 'r:gz')\nprint(t.getnames())\n\""), true);
t('[R10] an aliased writeFileSync writing inside', bash("node -e \"\nconst { writeFileSync: w } = require('fs');\nw('.tmp/x.txt', 'a');\n\""), false);
t('[R10] a model saved under a name inside', bash("python3 -c \"\nimport torch\ntorch.save(model, '.tmp/m.pt')\n\""), false);
t('[R10] pd.to_datetime is not a file', bash("python3 -c \"\nimport pandas as pd\nprint(pd.to_datetime('2020-01-01'))\n\""), false);

// [R14] The kit fix list of 2026-10-02. T8: the command after a loop or a
// condition word is read, and a rename loop over literal names in the project
// stays allowed. T9: a PowerShell here-string and a here-document inside a
// quoted $( ) are text. T10: a PowerShell writer with no path of its own
// writes to what its pipeline hands it, and find's {} sits in the folders it
// searches. T18: git may only read another folder's repository. T138: sed's
// -e value is its script. T1: more ways a script reaches an interpreter.
console.log('path-guard: loops and conditions (T8)');
t('[R14] a one-line for loop copying to the Desktop', bash('for f in a.txt b.txt; do cp "$f" /c/Users/User/Desktop/; done'), true);
t('[R14] a one-line for loop deleting outside', bash('for f in a b; do rm /c/Users/User/x; done'), true);
t('[R14] an if-block copying outside', bash('if [ -f a ]; then cp a /c/Users/User/x; fi'), true);
t('[R14] an else branch touching outside', bash('if true; then echo; else touch /c/y; fi'), true);
t('[R14] an elif branch copying outside', bash('if false; then :; elif true; then cp a /c/x; fi'), true);
t('[R14] a while-read loop moving outside', bash('while read f; do mv "$f" /c/x/; done < list.txt'), true);
t('[R14] an until loop deleting outside', bash('until false; do rm -f /c/x/a; done'), true);
t('[R14] a case pattern copying outside', bash('case x in x) cp a /c/x;; esac'), true);
t('[R14] a case pattern after a | copying outside', bash('case $x in a|b) cp a /c/x;; esac'), true);
t('[R14] a case pattern in parentheses copying outside', bash('case $x in (a) cp a /c/x;; esac'), true);
t('[R14] a case over several lines', bash('case "$1" in\n  a) cp a /c/x ;;\n  *) echo no ;;\nesac'), true);
t('[R14] a clone inside a loop', bash('for f in a; do git clone https://x/r /c/x; done'), true);
t('[R14] an inline shell inside a loop', bash('for f in a; do bash -c "cp a /c/x"; done'), true);
t('[R14] an inline script inside a loop', bash(`for f in a; do node -e "require('fs').writeFileSync('C:/Users/x.txt','')"; done`), true);
t('[R14] a cd inside an if moves the folder', bash('if cd /c/Users/User; then echo hi > y.txt; fi'), true);
t('[R14] PowerShell: a write after if', ps('if (Test-Path x) { Copy-Item a C:\\Users\\User\\x }'), true);
// The rename loop the owner keeps: literal names or globs in the project.
t('[R14] everyday: a rename loop over a glob', bash('for f in *.jpeg; do mv "$f" "${f%.jpeg}.jpg"; done'), false);
t('[R14] everyday: a rename loop over several lines', bash('for f in *.jpeg\ndo\n  mv "$f" "${f%.jpeg}.jpg"\ndone'), false);
t('[R14] everyday: sed -i over a glob in src', bash('for f in src/*.ts; do sed -i "s/a/b/" "$f"; done'), false);
t('[R14] everyday: numbered files into .tmp', bash('for i in 1 2 3; do echo $i > .tmp/out$i.txt; done'), false);
t('[R14] everyday: copies into .tmp', bash('for f in a.txt b.txt; do cp "$f" .tmp/; done'), false);
t('[R14] everyday: a backup beside each file', bash('for f in ./*.md; do cp "$f" "$f.bak"; done'), false);
t('[R14] everyday: a loop over a brace list', bash('for f in {a,b}.txt; do touch ".tmp/$f"; done'), false);
t('[R14] everyday: git add in a loop', bash('for f in *.md; do git add "$f"; done'), false);
t('[R14] everyday: a build in an if-block', bash('if [ -f package.json ]; then npm run build; fi'), false);
t('[R14] everyday: a while-read loop that only prints', bash('while read -r l; do echo "$l"; done < list.txt'), false);
t('[R14] everyday: a case that builds', bash('case "$1" in build) npm run build;; *) echo no;; esac'), false);
t('[R14] everyday: a cd into src inside an if', bash('if cd src; then echo hi > x.ts; fi'), false);
// Everything else built from a loop is refused, as before.
t('[R14] a rename loop over an absolute glob', bash('for f in /c/x/*.jpeg; do mv "$f" "${f%.jpeg}.jpg"; done'), true);
t('[R14] a rename loop over a glob that climbs', bash('for f in ../*.jpeg; do mv "$f" "${f%.jpeg}.jpg"; done'), true);
t('[R14] a rename loop over a substitution', bash('for f in $(ls); do mv "$f" "${f%.jpeg}.jpg"; done'), true);
t('[R14] a loop variable given another value', bash('for f in *.jpeg; do f=/c/x; mv a "$f"; done'), true);
t('[R14] a loop variable read into', bash('for f in a; do read f; mv a "$f"; done'), true);
t('[R14] a loop value made absolute', bash('for f in *.jpeg; do mv a "/$f"; done'), true);
t('[R14] a loop value made to climb', bash('for f in *.jpeg; do mv a "../$f"; done'), true);
t('[R14] a glob that can match ..', bash('for f in .*; do mv a "$f"; done'), true);
t('[R14] a cut value that can end in a dot, then a dot', bash('for f in a.; do mv x "${f%a}."; done'), true);
t('[R14] a cut value that can be empty, then a slash', bash('for f in *.jpeg; do mv "$f" "${f%%*}/x"; done'), true);
t('[R14] a rename loop after a cd out', bash('cd /c/x && for f in *.jpeg; do mv "$f" "${f%.jpeg}.jpg"; done'), true);
t('[R14] a second loop over the same name with an outside list', bash('for f in a; do while true; do cp z "$f"; for f in /c/x; do :; done; done; done'), true);
t('[R14] a loop variable used before its loop', bash('mv x "$f"; for f in a; do :; done'), true);
t('[R14] a loop variable inside an inline shell', bash('for f in a; do bash -c "mv x $f"; done'), true);
t("[R14] a script's own $f is not the loop's", bash(`for f in a; do perl -e 'my $f = "C:/x"; unlink "$f"'; done`), true);

console.log('path-guard: here-strings and quoted here-documents are text (T9)');
t("[R14] an apostrophe in a here-string hides no later copy", ps("@'\nIt's a note\n'@ | Set-Content .tmp\\note.md\nWrite-Host saved; Copy-Item .tmp\\note.md C:\\Users\\User\\Desktop"), true);
t("[R14] an apostrophe in a here-string hides no later Out-File", ps("@'\nIt's a note\n'@ | Set-Content .tmp\\note.md\nWrite-Host ok | Out-File C:\\Users\\User\\x.txt"), true);
t('[R14] a quote in a double-quoted here-string hides no later delete', ps('$t = @"\nsay "hi\n"@\nGet-Date; Remove-Item C:\\Users\\User\\x.txt'), true);
t('[R14] a quote in a commit message hides no later copy', bash("git commit -m \"$(cat <<'EOF'\nsay \"hi\nEOF\n)\"\ntrue; cp a /c/Users/User/Desktop"), true);
t('[R14] everyday: a commit message whose lines start like commands', bash("git commit -m \"$(cat <<'EOF'\nInstall the thing\nrm the old > files\nmkdir it's fine\nRemove-Item C:/x\nEOF\n)\""), false);
t('[R14] everyday: a PowerShell commit message in a here-string', ps("$msg = @'\nInstall it\nRemove-Item C:\\x\nIt's > C:\\y\n'@\ngit commit -m $msg"), false);
t('[R14] everyday: a here-string written into .tmp', ps("@'\nhello, it's me\n'@ | Set-Content .tmp\\note.md -Encoding utf8"), false);
t('[R14] everyday: a here-string as a -Value', ps("Set-Content -Path .tmp\\note.md -Value @\"\nline one\nline \"two\"\n\"@"), false);
t('[R14] everyday: a captured here-document written inside', bash("x=\"$(cat <<'EOF'\nhi\nEOF\n)\"; echo \"$x\" > .tmp/a.txt"), false);
// Text that is run as commands is still read as commands.
t('[R14] a here-string piped into Invoke-Expression', ps("@'\nRemove-Item C:\\Users\\User\\x\n'@ | Invoke-Expression"), true);
t('[R14] a here-string kept in a variable, then run', ps("$s = @'\nRemove-Item C:\\Users\\User\\x\n'@\nInvoke-Expression $s"), true);
t('[R14] a here-string given to iex', ps("iex @'\nRemove-Item C:\\Users\\User\\x\n'@"), true);
t('[R14] a here-string given to node -e', ps("node -e @'\nrequire('fs').writeFileSync('C:/Users/User/x.txt','a')\n'@"), true);
t('[R14] a cat here-document run by bash -c', bash("bash -c \"$(cat <<'EOF'\ncd /c/Users/User\necho hi > pg.txt\nEOF\n)\""), true);
t('[R14] a cat here-document run by eval', bash("eval \"$(cat <<'EOF'\ncp a /c/Users/User/x\nEOF\n)\""), true);
t('[R14] a cat here-document run by node -e', bash("node -e \"$(cat <<'EOF'\nrequire('fs').writeFileSync('C:/Users/User/x.txt','a')\nEOF\n)\""), true);
t('[R14] an arithmetic shift is not a here-document', bash('echo "$((1<<2))"\nrm -rf /c/x'), true);
t('[R14] a quoted here-document whose string closes on its line hides no command after it', bash("echo \"$(cat <<'EOF')\"; cp a /c/x\nbody\nEOF"), true);
t('[R14] a copy after the closing of a commit message', bash("git commit -m \"$(cat <<'EOF'\nline \"one\nEOF\n)\" && cp a /c/x"), true);
t('[R14] a copy after a piped here-document in a quoted $( )', bash("x=\"$(cat <<'EOF' | tr a b\nhi\nEOF\n)\"; cp a /c/x"), true);
t('[R14] a quoted here-document kept in a variable, then run by bash -c', bash("s=\"$(cat <<'EOF'\ncp a /c/Users/User/x\nEOF\n)\"; bash -c \"$s\""), true);
t('[R14] a quoted here-document echoed into bash', bash("echo \"$(cat <<'EOF'\ncp a /c/Users/User/x\nEOF\n)\" | bash"), true);
t('[R14] a here-string written to a script, then run', ps("@'\nRemove-Item C:\\Users\\User\\x\n'@ | Set-Content .tmp\\x.ps1\n.\\.tmp\\x.ps1"), true);
t('[R14] a join from the current folder with a part built at run time stays unproven', bash(`python -c "import os; h = os.path.expanduser('~'); open(os.path.join(os.getcwd(), h), 'w')"`), true);

console.log('path-guard: what a pipeline hands a writer (T10)');
t('[R14] files listed in Downloads, deleted', ps('Get-ChildItem C:\\Users\\User\\Downloads -Filter *.tmp | Remove-Item'), true);
t('[R14] files listed in Downloads, renamed', ps('Get-ChildItem C:\\Users\\User\\Downloads\\*.jpeg | Rename-Item -NewName { $_.Name -replace "jpeg","jpg" }'), true);
t('[R14] files listed in Downloads, overwritten', ps('Get-ChildItem C:\\Users\\User\\Downloads\\*.txt | Set-Content -Value ""'), true);
t('[R14] files listed in Downloads, emptied', ps('Get-ChildItem C:\\Users\\User\\Downloads\\*.txt | Clear-Content'), true);
t('[R14] a quoted path piped into a delete', ps('"C:\\Users\\User\\x.txt" | Remove-Item'), true);
t('[R14] a list from a file piped into a delete', ps('Get-Content list.txt | Remove-Item'), true);
t('[R14] a variable piped into a delete', ps('$files | Remove-Item'), true);
t('[R14] a filter between the list and the delete', ps('gci C:\\x | Where-Object { $_.Length -gt 0 } | Remove-Item'), true);
t('[R14] a stage that makes new paths', ps('gci .tmp | ForEach-Object { "C:\\x\\" + $_.Name } | Remove-Item'), true);
t('[R14] a rename of a named item with a script-block name', ps('Rename-Item C:\\Users\\User\\a.png -NewName { $_.Name + ".bak" }'), true);
t('[R14] find -exec sed -i on files in Downloads', bash("find /c/Users/User/Downloads -name '*.md' -exec sed -i 's/a/b/' {} +"), true);
t('[R14] find -exec touch on files in Downloads', bash('find /c/Users/User/Downloads -type f -exec touch {} +'), true);
t('[R14] find -execdir runs in the folder it finds', bash('find /c/x -execdir touch y \\;'), true);
t('[R14] everyday: .tmp files deleted from a listing', ps('Get-ChildItem .tmp -Filter *.tmp | Remove-Item'), false);
t('[R14] everyday: a filtered delete inside', ps('gci .tmp | Where-Object { $_.Length -gt 0 } | Remove-Item'), false);
t('[R14] everyday: a rename in .tmp from a listing', ps('Get-ChildItem .tmp | Rename-Item -NewName { $_.Name + ".bak" }'), false);
t('[R14] everyday: a rename in the current folder', ps('Get-ChildItem *.jpeg | Rename-Item -NewName { $_.Name -replace "jpeg","jpg" }'), false);
t('[R14] everyday: a recursive delete of .tmp files from here', ps('Get-ChildItem -Recurse -Filter *.tmp | Remove-Item'), false);
t('[R14] everyday: quoted paths inside, deleted', ps('".tmp\\a.txt", ".tmp\\b.txt" | Remove-Item'), false);
t('[R14] everyday: a sorted, cut listing deleted', ps('Get-ChildItem .tmp\\*.log | Sort-Object LastWriteTime | Select-Object -First 3 | Remove-Item'), false);
t('[R14] everyday: copies from Downloads into the project', ps('Get-ChildItem C:\\Users\\User\\Downloads\\*.png | Copy-Item -Destination public\\media'), false);
t('[R14] everyday: find -exec sed -i in the project', bash("find . -name '*.md' -exec sed -i 's/a/b/' {} +"), false);
t('[R14] everyday: find -exec rm in src', bash("find src -name '*.bak' -exec rm {} +"), false);

console.log('path-guard: git in another folder only reads (T18)');
t('[R14] git -C outside, commit', bash('git -C /c/x commit -am wip'), true);
t('[R14] git -C outside, checkout', bash('git -C /c/x checkout -- .'), true);
t('[R14] a cd outside, then git pull', bash('cd /c/x && git pull'), true);
t('[R14] a cd outside, then git checkout', bash('cd /c/x && git checkout -- .'), true);
t('[R14] --work-tree outside, checkout', bash('git --work-tree=/c/x checkout HEAD -- .'), true);
t('[R14] --git-dir outside, commit', bash('git --git-dir=/c/x/.git commit -m x'), true);
t('[R14] git -C outside, stash', bash('git -C /c/x stash'), true);
t('[R14] git -C outside, a new branch', bash('git -C /c/x branch feature'), true);
t('[R14] git -C outside, a deleted tag', bash('git -C /c/x tag -d v1'), true);
t('[R14] git -C outside, clean', bash('git -C /c/x clean -fd'), true);
t('[R14] git -C a folder built at run time, commit', bash('git -C "$REPO" commit -m x'), true);
t('[R14] PowerShell: Set-Location outside, then git reset', ps('Set-Location C:\\x; git reset --hard'), true);
t('[R14] git diff --output outside', bash('git diff --output=/c/x.patch'), true);
t('[R14] git log --output outside', bash('git log -p --output /c/x.patch'), true);
t('[R14] git config --file outside', bash('git config --file /c/x/cfg a.b c'), true);
t('[R14] everyday: git -C outside, status', bash('git -C /c/x status'), false);
t('[R14] everyday: git -C outside, log', bash('git -C /c/x log --oneline -5'), false);
t('[R14] everyday: git -C outside, diff', bash('git -C /c/x diff HEAD~1'), false);
t('[R14] everyday: a cd outside, then git status', bash('cd /c/x && git status'), false);
t('[R14] everyday: git -C outside, branch listing', bash('git -C /c/x branch -a'), false);
t('[R14] everyday: git -C outside, remote -v', bash('git -C /c/x remote -v'), false);
t('[R14] everyday: git -C outside, rev-parse', bash('git -C /c/x rev-parse --short HEAD'), false);
t('[R14] everyday: git -C outside, ls-files', bash('git -C /c/x ls-files'), false);
t('[R14] everyday: git -C outside, blame and grep', bash('git -C /c/x blame a.txt && git -C /c/x grep -n TODO'), false);
t('[R14] everyday: git -C outside, config --get', bash('git -C /c/x config --get user.name'), false);
t('[R14] everyday: git -C outside, stash list', bash('git -C /c/x stash list'), false);
t('[R14] everyday: a commit in the project', bash('git add -A && git commit -m "Fix the header"'), false);
t('[R14] everyday: git diff --output inside', bash('git diff --output=.tmp/x.patch'), false);
t('[R14] everyday: a commit in a repository inside the project', bash('git -C .tmp/repo commit -m x'), false);
t('[R14] everyday: the install reads the fetched kit', bash('git -C .tmp/projectos-kit rev-parse --short HEAD'), false);

console.log("path-guard: sed's -e value is its script (T138)");
t("[R14] the install's placeholder step", bash("sed -i -e 's/{{OWNER_NAME}}/Rotem/g' CLAUDE.md"), false);
t('[R14] two -e with braces', bash("sed -i -e 's/{{A}}/x/' -e 's/{{B}}/y/' CLAUDE.md"), false);
t('[R14] --expression= with braces', bash("sed -i --expression='s/{{A}}/x/' CLAUDE.md"), false);
t('[R14] --expression with braces', bash("sed -i --expression 's/{{A}}/x/' CLAUDE.md"), false);
t('[R14] -e glued to its script', bash("sed -i -e's/{{A}}/x/' CLAUDE.md"), false);
t('[R14] -f names a script file', bash('sed -i -f .tmp/edit.sed CLAUDE.md'), false);
t('[R14] perl -pi -e with braces', bash("perl -pi -e 's/{{A}}/x/' CLAUDE.md"), false);
t('[R14] PowerShell: the placeholder step', ps("sed -i -e 's/{{OWNER_NAME}}/Rotem/g' CLAUDE.md"), false);
t('[R14] sed -i -e on a file outside', bash("sed -i -e 's/{{A}}/x/' /c/Users/User/x.md"), true);
t('[R14] two -e on a file outside', bash("sed -i -e 's/a/b/' -e 's/c/d/' /c/Users/User/.bashrc"), true);
t('[R14] -ie keeps a backup and edits the file outside', bash("sed -ie 's/a/b/' /c/Users/User/.bashrc"), true);
t('[R14] -f with a file outside', bash('sed -i -f .tmp/edit.sed /c/Users/User/.bashrc'), true);

console.log('path-guard: more ways a script reaches an interpreter (T1)');
t('[R14] node -pe writing outside', bash(`node -pe "require('fs').writeFileSync('${U}/x.txt','a')"`), true);
t('[R14] python -Bc writing outside', bash(`python -Bc "open('${U}/x.txt','w').write('a')"`), true);
t('[R14] node --eval= writing outside', bash(`node --eval="require('fs').writeFileSync('${U}/x.txt','a')"`), true);
t('[R14] node --eval= over several lines', bash(`node --eval="\nrequire('fs').writeFileSync.call(null, '${U}/x.txt', 'a')\n"`), true);
t('[R14] python -c glued to its script', bash(`python -c"import shutil; shutil.rmtree('${U}/d')"`), true);
t('[R14] perl -e glued to its script', bash(`perl -e'unlink "${U}/x"'`), true);
t('[R14] perl -lne writing outside', bash(`perl -lne 'unlink "${U}/x"' a.txt`), true);
t('[R14] echo piped into node', bash(`echo "require('fs').writeFileSync('${U}/x.txt','a')" | node`), true);
t('[R14] PowerShell: a string piped into node', ps(`"require('fs').writeFileSync('${U}/x.txt','a')" | node`), true);
t('[R14] printf piped into python -', bash(`printf '%s' "import shutil; shutil.rmtree('${U}/d')" | python -`), true);
t('[R14] a cat here-document piped into node', bash(`cat <<'EOF' | node\nrequire('fs').writeFileSync('${U}/x.txt','a')\nEOF`), true);
t('[R14] echo piped into bash', bash('echo "cp a /c/x" | bash'), true);
t('[R14] PowerShell: a string piped into iex', ps('"Remove-Item C:\\x" | iex'), true);
t('[R14] a path from $HOME after the script', bash(`node -e "require('fs').writeFileSync(process.argv[1],'a')" "$HOME/x.txt"`), true);
t('[R14] PowerShell: a path from $env:USERPROFILE after the script', ps(`node -e "require('fs').writeFileSync(process.argv[1],'a')" "$env:USERPROFILE\\x.txt"`), true);
t('[R14] a python here-document with rmtree imported by name', bash(`python - <<'EOF'\nfrom shutil import rmtree\nrmtree('${U}/d')\nEOF`), true);
t('[R14] a subprocess module under another name', bash(`python -c "import subprocess as sp; sp.run('echo a > ${U}/x.txt', shell=True)"`), true);
t('[R14] run imported from subprocess', bash(`python -c "from subprocess import run; run('echo a > ${U}/x.txt', shell=True)"`), true);
t('[R14] a climb out of os.getcwd() through os.path.join', bash(`python -c "import os; open(os.path.join(os.getcwd(),'..','x.txt'),'w').write('a')"`), true);
t('[R14] a climb out of process.cwd() through an aliased path.join', bash(`node -e "const p=require('path'); require('fs').writeFileSync(p.join(process.cwd(),'..','x.txt'),'a')"`), true);
t('[R14] Path.cwd().parent', bash(`python -c "from pathlib import Path; (Path.cwd().parent/'x.txt').write_text('a')"`), true);
t('[R14] a file URL', bash(`node -e "require('fs').writeFileSync(new URL('file:///${U}/x.txt'),'a')"`), true);
t('[R14] a path joined from a list', bash(`node -e "require('fs').writeFileSync(['C:','Users','User','x.txt'].join('/'),'a')"`), true);
t('[R14] everyday: node -pe that prints', bash('node -pe "1+1"'), false);
t('[R14] everyday: python -Bc that prints', bash('python -Bc "print(1)"'), false);
t('[R14] everyday: perl -lne that prints', bash("perl -lne 'print if /x/' src/a.txt"), false);
t('[R14] everyday: echo piped into node that prints', bash('echo "console.log(1)" | node'), false);
t('[R14] everyday: a file piped into node is not read', bash('cat x.js | node'), false);
t('[R14] everyday: echo piped into a node script', bash('echo hi | node scripts/x.mjs'), false);
t('[R14] everyday: a path inside after the script', bash(`node -e "require('fs').writeFileSync(process.argv[1],'a')" .tmp/x.txt`), false);
t('[R14] everyday: a write beside the script in the project', bash(`node -e "require('fs').writeFileSync(require('path').join(process.cwd(), '.tmp', 'x.txt'),'a')"`), false);
t('[R14] everyday: a multi-line script that reads inside', bash("node -e \"\nconst fs = require('fs');\nconsole.log(fs.readdirSync('src').length);\n\""), false);
t('[R14] everyday: a multi-line script that reads outside only', bash(`node -e "\nconst t = require('fs').readFileSync('${U}/a.txt', 'utf8');\nconsole.log(t.length);\n"`), false);
t('[R14] POSIX: git -C another folder, commit', { ...bash('git -C /srv/other commit -m x'), cwd: '/home/u/app' }, true);
t('[R14] POSIX: a rename loop in the project', { ...bash('for f in *.jpeg; do mv "$f" "${f%.jpeg}.jpg"; done'), cwd: '/home/u/app' }, false);

// [R15] Round two of the kit fix list, 2026-10-02. R8: a quoted text over
// several lines is one word when its program takes it as data (a commit or
// tag message, gh's title and body, what echo, printf, Write-Host or
// Write-Output prints, a -Value or -Message), the way the delete guard reads
// it. Cut at newlines, a message line that began with a command name and
// named a folder outside had the whole command refused. The same text given
// to eval, bash -c or iex is still read line by line, and so is printed text
// a later pipe can carry into a shell, or text kept in a variable.
console.log('path-guard: a multi-line message is one word of text (round two, R8)');
const MSG1 = 'Plugin: hooks read the new folder\n\nInstall now copies the plugin into ~/.claude/skills';
const MSG2 = 'Guard docs\n\nTouch ~/.claude/settings.json only by hand';
const MSG3 = 'Summary\n\nmkdir ~/.claude/x is refused now';
const MSG4 = 'Steps:\ncp the kit to ~/.claude/skills/projectos';
const MSG5 = 'Guards\n\nNew-Item C:\\Users\\User\\x is refused now';
const MSG6 = 'Steps:\nCopy-Item the kit to C:\\Users\\User\\.claude';
t('[R15] a commit message whose line starts with install', bash(`git commit -m "${MSG1}"`), false);
t('[R15] a commit message whose line starts with touch', bash(`git commit -m "${MSG2}"`), false);
t('[R15] a gh body whose line starts with mkdir', bash(`gh pr create --title "Guards" --body "${MSG3}"`), false);
t('[R15] echo of steps whose line starts with cp', bash(`echo "${MSG4}"`), false);
t('[R15] PowerShell: a commit message whose line starts with New-Item', ps(`git commit -m "${MSG5}"`), false);
t('[R15] PowerShell: Write-Host of steps whose line starts with Copy-Item', ps(`Write-Host "${MSG6}"`), false);
t('[R15] git add . first, then the commit', bash(`git add . && git commit -m "${MSG1}"`), false);
t('[R15] a single-quoted message with a quoted apostrophe', bash("git commit -m 'Fix it\n\nIt'\"'\"'s done\nmkdir /c/x is text'"), false);
t('[R15] git commit -am', bash('git commit -am "Release\n\ncp a /c/Users/User/x"'), false);
t('[R15] git commit --message=', bash('git commit --message="Release\n\ncp a /c/Users/User/x"'), false);
t('[R15] git -C . commit -m', bash('git -C . commit -m "Release\n\ncp a /c/Users/User/x"'), false);
t('[R15] git tag -m', bash('git tag -a v1 -m "Release\n\ncp a /c/Users/User/x"'), false);
t('[R15] gh --title= and --body=', bash(`gh pr create --title="Guards" --body="${MSG3}"`), false);
t('[R15] gh -t and -b', bash(`gh issue create -t "Guards" -b "${MSG3}"`), false);
t('[R15] printf of text', bash('printf "a\ncp x /c/y\n"'), false);
t('[R15] PowerShell: Write-Output of text', ps(`Write-Output "${MSG6}"`), false);
t('[R15] PowerShell: a -Value', ps('Set-Content -Path .tmp\\a.md -Value "one\nNew-Item C:\\x"'), false);
t('[R15] PowerShell: a -Message', ps('Write-Warning -Message "one\nNew-Item C:\\x"'), false);
t('[R15] PowerShell: a -Value: glued', ps('Add-Content .tmp\\a.md -Value:"one\nNew-Item C:\\x"'), false);
// The same text where it is run: refused, as before.
t('[R15] the commit text run by eval', bash(`eval "${MSG1}"`), true);
t('[R15] the commit text run by bash -c', bash(`bash -c "${MSG2}"`), true);
t('[R15] the gh text run by bash -c', bash(`bash -c "${MSG3}"`), true);
t('[R15] the echo text run by eval', bash(`eval echo "${MSG4}"`), true);
t('[R15] the echo text piped into bash', bash(`echo "${MSG4}" | bash`), true);
t('[R15] PowerShell: the commit text run by iex', ps(`iex "${MSG5}"`), true);
t('[R15] PowerShell: the Write-Output text piped into iex', ps(`Write-Output "${MSG6}" | iex`), true);
t('[R15] PowerShell: the text run by Invoke-Expression', ps(`Invoke-Expression "${MSG6}"`), true);
// Text the line reading still catches being run later, and what the joined word does not hide.
t('[R15] echo text piped on through tee into bash', bash('echo "a\ncp a /c/Users/User/x" | tee x.sh | bash'), true);
t('[R15] echo text in a group piped into bash', bash('{ echo "a\ncp a /c/Users/User/x"; } | bash'), true);
t('[R15] echo text sent into bash through >( )', bash('echo "a\ncp a /c/Users/User/x" > >(bash)'), true);
t('[R15] echo text after the output went into bash', bash('exec > >(bash)\necho "a\ncp a /c/Users/User/x"'), true);
t('[R15] printf -v keeps the text to run', bash('printf -v m "a\ncp a /c/Users/User/x"; eval "$m"'), true);
t('[R15] PowerShell: Write-Output kept in a variable, then run', ps('$m = Write-Output "a\nRemove-Item C:\\Users\\User\\x"; iex $m'), true);
t('[R15] a quote mark in a comment is no message', bash("echo start #'\ntouch /c/Users/User/x\necho end #'"), true);
t('[R15] PowerShell: a quote mark in a block comment is no message', ps("Write-Host x <# it's #>\nRemove-Item C:\\Users\\User\\x\nWrite-Host done # it's"), true);
t('[R15] echo text kept by a substitution, then run', bash('x=$( echo "a\ncp a /c/Users/User/x"); eval "$x"'), true);
t('[R15] a substitution inside the message still runs', bash('echo "Steps:\n$(cp a /c/Users/User/x)"'), true);
t('[R15] backticks inside a double-quoted message still run', bash('git commit -m "Steps:\n`cp a /c/Users/User/x`"'), true);
t('[R15] a redirection after the message', bash('echo "a\nb" > /c/Users/User/x.txt'), true);
t('[R15] a copy after the commit', bash('git commit -m "a\nb" && cp a /c/Users/User/x'), true);

// [R15] R9: over several lines, only a path that names a folder on this
// computer counts as naming outside (FS_ABSOLUTE), so a check over the built
// pages that holds a web route passes when it reads and writes only inside.
// A one-line script keeps its rule (`[R11] node -e with web routes in it`).
console.log('path-guard: a web route is no folder in a multi-line script (round two, R9)');
const ROUTE_READ = "node -e \"\nconst fs=require('fs');\nconst html=fs.readFileSync('dist/index.html','utf8');\nconsole.log(html.includes('/projects/'));\n\"";
t('[R15] a multi-line route check over dist/', bash(ROUTE_READ), false);
t('[R15] the same check, writing its answer into .tmp', bash("node -e \"\nconst fs=require('fs');\nconst html=fs.readFileSync('dist/index.html','utf8');\nfs.writeFileSync('.tmp/r.txt', String(html.includes('/projects/')));\n\""), false);
t('[R15] PowerShell: a multi-line route check over dist/', ps("node -e '\nconst fs = require(\"fs\");\nconsole.log(fs.readFileSync(\"dist/about/index.html\", \"utf8\").includes(\"/about\"));\n'"), false);
t('[R15] a python route check over the sitemap', bash("python -c \"\nxml = open('dist/sitemap-0.xml', encoding='utf-8').read()\nprint(xml.count('/articles/'))\n\""), false);
t('[R15] POSIX: a multi-line route check', { ...bash(ROUTE_READ), cwd: '/home/u/app' }, false);
t('[R15] a multi-line write to a Git Bash drive path by another spelling', bash("node -e \"\nconst fs=require('fs');\nfs.writeFileSync.call(null, '/c/Users/User/x.txt', 'a');\n\""), true);
t('[R15] a multi-line write to a drive path by another spelling', bash(`node -e "\nconst fs=require('fs');\nReflect.apply(fs.writeFileSync, null, ['${U}/x.txt', 'a']);\n"`), true);
t('[R15] a multi-line route check that also writes to the home folder', bash(`node -e "\nconst fs=require('fs');\nconst ok=fs.readFileSync('dist/index.html','utf8').includes('/projects/');\nfs.writeFileSync.call(null, '${U}/r.txt', String(ok));\n"`), true);
t('[R15] a multi-line write to a path built from OneDrive, ending in a slash literal', bash("node -e \"\nrequire('fs').writeFileSync(process.env.OneDrive + '/x.txt', 'a');\n\""), true);
t('[R15] a multi-line write to a path built from HOMEDRIVE and HOMEPATH', ps("node -e \"\nrequire('fs').writeFileSync(process.env.HOMEDRIVE + process.env.HOMEPATH + '/x.txt', 'a');\n\""), true);
t('[R15] a multi-line python write to a path built from an environment value', bash("python -c \"\nimport os\nopen(os.environ['OneDrive'] + '/x.txt', 'w').write('a')\n\""), true);
t('[R15] a multi-line read of a file outside that looks for a web route in it', bash(`node -e "\nconst t=require('fs').readFileSync('${U}/a.html','utf8');\nconsole.log(t.includes('/projects/'));\n"`), false);
t('[R15] a multi-line route check writing to a .tmp path it builds',bash("node -e \"\nconst fs=require('fs'), path=require('path');\nconst ok=fs.readFileSync('dist/index.html','utf8').includes('/projects/');\nfs.writeFileSync(path.join('.tmp', 'routes.txt'), String(ok));\n\""), false);
t('[R15] POSIX: a multi-line write to /srv by another spelling',{ ...bash("node -e \"\nrequire('fs').writeFileSync.call(null, '/srv/other/x.txt', 'a');\n\""), cwd: '/home/u/app' }, true);

console.log('path-guard: the Monitor tool runs shell commands too');
t('[R] Monitor writing outside', mon(`echo hi > ${OUT}/x.txt`), true);
t('Monitor writing inside', mon('echo hi > .tmp/x.txt'), false);

// On macOS and Linux the project root has no drive letter. There a path that
// starts with `/` is a real path, and `/c/...` is an ordinary folder, not the
// Git Bash spelling of drive C.
console.log('path-guard: a POSIX project root');
const PROOT = '/home/u/app';
const px = (payload) => ({ ...payload, cwd: PROOT });
t('POSIX: a write to a sibling folder is refused', px(write('/home/u/other/x.md')), true);
t('POSIX: a write inside the project is allowed', px(write('/home/u/app/x')), false);
t('POSIX: a relative write inside the project is allowed', px(write('plans/note.md')), false);
t('POSIX: .. cannot climb out of the project', px(write('/home/u/app/../other/x.md')), true);
t('POSIX: a write to /tmp is refused', px(write('/tmp/x.md')), true);
t('POSIX: a shell redirect to a sibling folder is refused', px(bash('echo hi > /home/u/other/x.txt')), true);
t('POSIX: a shell redirect inside the project is allowed', px(bash('echo hi > /home/u/app/.tmp/x.txt')), false);
t('POSIX: cd to a sibling, then a relative write, is refused', px(bash('cd /home/u/other && touch x')), true);
t('POSIX: /c/... is an ordinary folder outside the project', px(write('/c/Users/x.md')), true);
t('POSIX: a project that lives under /c/... is not read as drive C', { ...write('/c/work/app/x.md'), cwd: '/c/work/app' }, false);
t('POSIX: and its sibling under /c/... is still refused', { ...write('/c/work/other/x.md'), cwd: '/c/work/app' }, true);

console.log('path-guard: fail open');
t('null payload', /** @type {any} */ (null), false);
t('no tool_input', { tool_name: 'Bash' }, false);
t('empty command', bash(''), false);
t('an unknown tool', { tool_name: 'WebFetch', tool_input: { url: 'https://x' } }, false);
t('a non-string file_path', { tool_name: 'Write', tool_input: { file_path: 42 } }, false);

console.log('path-guard: the hook contract (run as a real process)');
/** @param {string} name @param {string} stdin @param {number} expected @param {string} [needle] */
function hook(name, stdin, expected, needle) {
  checks += 1;
  const r = spawnSync(process.execPath, [GUARD], { input: stdin, encoding: 'utf8' });
  if (r.status !== expected) {
    failures += 1;
    console.error(`  FAIL ${name}: expected exit ${expected}, got ${r.status}. stderr: ${r.stderr}`);
    return;
  }
  if (needle && !String(r.stderr).includes(needle)) {
    failures += 1;
    console.error(`  FAIL ${name}: stderr did not mention "${needle}". Got: ${r.stderr}`);
  }
}
const payload = (o) => JSON.stringify({ cwd: ROOT, ...o });
hook('an outside write exits 2 with a reason', payload(write(`${OUT}/x.md`)), 2, 'outside the project folder');
hook('an inside write exits 0', payload(write(`${ROOT}/.tmp/x.md`)), 0);
hook('an outside shell write exits 2', payload(bash(`echo hi > ${OUT}/x.txt`)), 2, 'path-guard: blocked');
hook('empty stdin exits 0 (fail open)', '', 0);
hook('garbage stdin exits 0 (fail open)', 'not json at all', 0);
hook('[R8] 2>/dev/null inside $( ) exits 0', payload(bash('x=$(git rev-parse HEAD 2>/dev/null)')), 0);
hook('[R8] a brace list with an outside word exits 2', payload(bash('touch {a,/c/Users/User/Desktop/b}.txt')), 2, 'outside the project folder');
hook('POSIX: a write to a sibling folder exits 2', JSON.stringify({ ...write('/home/u/other/x.md'), cwd: PROOT }), 2, 'outside the project folder');
hook('POSIX: a write inside the project exits 0', JSON.stringify({ ...write('/home/u/app/x'), cwd: PROOT }), 0);
hook('[R9] the refusal names its rule by title, not by number', payload(write(`${OUT}/x.md`)), 2, 'Every file you write stays inside the project root');
hook('[R11] a one-line node -e that only reads /etc/hostname exits 0', payload(bash(`node -e "console.log(require('fs').readFileSync('/etc/hostname','utf8'))"`)), 0);
hook('[R11] a one-line node -e that writes outside exits 2', payload(bash(`node -e "require('fs').writeFileSync('${OUT}/x.txt','a')"`)), 2, 'outside the project folder');
hook('[R12] a one-line node -e that moves its folder out, then writes, exits 2', payload(bash("node -e \"process.chdir('C:/Users/User'); require('fs').writeFileSync('x.txt','a')\"")), 2, 'moved its working folder');
hook('[R12] a one-line perl -e unlink without parentheses exits 2', payload(bash("perl -e 'unlink \"C:/Users/User/x.txt\"'")), 2, 'outside the project folder');
hook('[R13] a one-line python -c that only reads with open() exits 0', payload(bash("python -c \"print(open('C:/Users/User/a.txt').read())\"")), 0);
hook('[R13] a one-line writeFileSync.call outside exits 2', payload(bash("node -e \"require('fs').writeFileSync.call(null,'C:/Users/User/x.txt','a')\"")), 2, 'outside the project folder');

// [R9] With CLAUDE_PROJECT_DIR set, as Claude Code always sets it, the payload's
// cwd is only where a relative path starts. The project stays the one place a
// write may land.
/** @param {string} name @param {string} project @param {object} body @param {number} expected */
function hookIn(name, project, body, expected) {
  checks += 1;
  const r = spawnSync(process.execPath, [GUARD], {
    input: JSON.stringify(body),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: project },
  });
  if (r.status !== expected) {
    failures += 1;
    console.error(`  FAIL ${name}: expected exit ${expected}, got ${r.status}. stderr: ${r.stderr}`);
  }
}
hookIn('[R9] from a subfolder, a shell write to ../ lands in the project', ROOT, { ...bash('echo x > ../y.txt'), cwd: `${ROOT}/src` }, 0);
hookIn('[R9] from a subfolder, a Write of ../notes.md lands in the project', ROOT, { ...write('../notes.md'), cwd: `${ROOT}/src` }, 0);
hookIn('[R9] from a subfolder, a PowerShell write to ..\\notes.md', ROOT, { ...ps('Set-Content ..\\notes.md -Value x'), cwd: 'J:\\Projects\\Rotem E\\src\\' }, 0);
hookIn('[R9] from a subfolder in the Git Bash spelling, mkdir ../.tmp', ROOT, { ...bash('mkdir ../.tmp'), cwd: '/j/Projects/Rotem E/host' }, 0);
hookIn('[R9] from a subfolder, ../../ still leaves the project', ROOT, { ...bash('echo x > ../../escaped.txt'), cwd: `${ROOT}/src` }, 2);
hookIn('[R9] from a subfolder, a Write of ../../x.md still leaves the project', ROOT, { ...write('../../x.md'), cwd: `${ROOT}/src` }, 2);
hookIn('[R9] from an outside folder, a relative PowerShell write is refused', ROOT, { ...ps('Set-Content -Path report.txt -Value ok'), cwd: 'C:/review/outside' }, 2);
hookIn('[R9] from an outside folder, a relative Write is refused', ROOT, { ...write('report.txt'), cwd: 'C:/review/outside' }, 2);
hookIn('[R9] from an outside folder, an absolute write inside is allowed', ROOT, { ...write(`${ROOT}/.tmp/x.md`), cwd: 'C:/review/outside' }, 0);
hookIn('[R9] POSIX: from a subfolder, ../x lands in the project', PROOT, { ...bash('touch ../x'), cwd: `${PROOT}/src` }, 0);
hookIn('[R9] POSIX: from a subfolder, ../../x leaves the project', PROOT, { ...bash('touch ../../x'), cwd: `${PROOT}/src` }, 2);

// [R10] The guard started through a junction or a symbolic link still runs:
// node resolves the main module to its real path, and the guard used to
// compare that with the spelled one, match nothing, and exit 0 unread.
{
  const linkRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'projectos-link-'));
  const link = path.join(linkRoot, 'guards');
  let made = false;
  try {
    fs.symlinkSync(path.dirname(GUARD), link, process.platform === 'win32' ? 'junction' : 'dir');
    made = true;
  } catch {
    // no link rights on this account: the case is skipped, and says so
  }
  if (made) {
    checks += 1;
    const r = spawnSync(process.execPath, [path.join(link, 'Path-guard.mjs')], { input: payload(write(`${OUT}/x.md`)), encoding: 'utf8' });
    if (r.status !== 2) {
      failures += 1;
      console.error(`  FAIL [R10] the guard started through a link still refuses: expected exit 2, got ${r.status}`);
    }
  } else {
    console.log('  [R10] the guard through a link: skipped, this account cannot make a link');
  }
  fs.rmSync(linkRoot, { recursive: true, force: true });
}

// [R10] With CLAUDE_PROJECT_DIR naming a subfolder of a project that carries
// the kit's marker (a macOS or Linux session opened there), the project is
// the folder that carries the marker, not the subfolder.
{
  const proj = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'projectos-root-')));
  fs.mkdirSync(path.join(proj, 'project-os'), { recursive: true });
  fs.mkdirSync(path.join(proj, 'src', 'deep'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'project-os', 'Hooks-settings.json'), '{}');
  const sub = path.join(proj, 'src', 'deep');
  const fwd = (p) => p.split('\\').join('/');
  hookIn('[R10] from a subfolder session, a Write to the project root lands inside', sub, { ...write(`${fwd(proj)}/notes.md`), cwd: sub }, 0);
  hookIn('[R10] from a subfolder session, a relative Write climbs to the project root', sub, { ...write('../../notes.md'), cwd: sub }, 0);
  hookIn('[R10] from a subfolder session, a write beside the project is still refused', sub, { ...write(`${fwd(path.dirname(proj))}/other.md`), cwd: sub }, 2);
  fs.rmSync(proj, { recursive: true, force: true });
}

// Rule files change only on the owner's word (2026-10-15): a write to one is
// refused unless the owner's last typed message in the transcript the payload
// names says "Update rule", or the older "Go rule". The transcripts here are
// made for the run and removed.
console.log('path-guard: rule files change only on the owner\'s word');
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'projectos-word-'));
  const line = (type, content, extra = {}) => JSON.stringify({ type, message: { role: type, content }, ...extra });
  const said = (text) => line('user', [{ type: 'text', text }]);
  const toolResult = line('user', [{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }]);
  const assistant = line('assistant', [{ type: 'text', text: 'Done.' }]);
  const transcript = (name, ...lines) => {
    const p = path.join(dir, name);
    fs.writeFileSync(p, lines.join('\n') + '\n');
    return p;
  };
  const without = transcript('without.jsonl', said('Go kit'), assistant, toolResult);
  const withWord = transcript('with.jsonl', said('Update rule, the lock paragraph as proposed'), assistant, toolResult);
  const stale = transcript('stale.jsonl', said('Update rule'), assistant, said('thanks'), toolResult);
  const meta = transcript('meta.jsonl', said('Update rule'), line('user', [{ type: 'text', text: 'Go kit' }], { isMeta: true }), toolResult);
  const summary = transcript('summary.jsonl', said('Update rule'), line('user', 'This session is being continued', { isCompactSummary: true }));
  const plain = transcript('plain.jsonl', line('user', 'update RULE'), toolResult);
  const oldWord = transcript('old.jsonl', said('Go rule'), assistant, toolResult);
  const w = (file, transcript_path) => ({ ...write(file), transcript_path });
  const in_ = (payload, transcript_path) => ({ ...payload, transcript_path });
  t('a Write to CLAUDE.md without the word is refused', w(`${ROOT}/CLAUDE.md`, without), true);
  tWhy('and the reason names the rule file', w(`${ROOT}/CLAUDE.md`, without), 'a rule file');
  t('the same Write with the word passes', w(`${ROOT}/CLAUDE.md`, withWord), false);
  t('the word in any case, in a plain-string message', w(`${ROOT}/CLAUDE.md`, plain), false);
  t('the older word, Go rule, still opens the lock', w(`${ROOT}/CLAUDE.md`, oldWord), false);
  t('the word in an older message does not carry', w(`${ROOT}/CLAUDE.md`, stale), true);
  t('a meta line the app wrote is not the owner', w(`${ROOT}/CLAUDE.md`, meta), false);
  t('a compaction summary is not the owner either', w(`${ROOT}/CLAUDE.md`, summary), false);
  t('no transcript in the payload: the lock stays open', write(`${ROOT}/CLAUDE.md`), false);
  t('a transcript that is not there: the lock stays open', w(`${ROOT}/CLAUDE.md`, path.join(dir, 'missing.jsonl')), false);
  t('an Edit to a rule doc under project-os', in_({ tool_name: 'Edit', tool_input: { file_path: `${ROOT}/project-os/Conversations.md` } }, without), true);
  t('a rule doc written with backslashes', w('J:\\Projects\\Rotem E\\project-os\\Workflow.md', without), true);
  t('a rule doc by a relative path', w('project-os/QA.md', without), true);
  t('a guard under project-os/guards', w(`${ROOT}/project-os/guards/Path-guard.mjs`, without), true);
  t('a feature Claude.md', w(`${ROOT}/features/contact-form/Claude.md`, without), true);
  t('an MCP rules doc', w(`${ROOT}/mcp/Figma/Figma_MCP_Rules.md`, without), true);
  t('a living record is not locked: History', w(`${ROOT}/project-os/History.md`, without), false);
  t('Decisions', w(`${ROOT}/project-os/Decisions.md`, without), false);
  t('Backlog', w(`${ROOT}/project-os/Backlog.md`, without), false);
  t('Map', w(`${ROOT}/project-os/Map.md`, without), false);
  t('Mistakes', w(`${ROOT}/project-os/Mistakes.md`, without), false);
  t('BugAtlas', w(`${ROOT}/project-os/BugAtlas.md`, without), false);
  t('the plan, a record that changes on verdicts', w(`${ROOT}/project-os/Plan.md`, without), false);
  t('a plan moved in by the install', in_(bash('mv plans/Plan.md project-os/Plan.md'), without), false);
  t('History-archive', w(`${ROOT}/project-os/History-archive.md`, without), false);
  t('History-scan-archive', w(`${ROOT}/project-os/History-scan-archive.md`, without), false);
  t('Decisions-archive', w(`${ROOT}/project-os/Decisions-archive.md`, without), false);
  t('a feature History', w(`${ROOT}/features/contact-form/History.md`, without), false);
  t('a plan is not a rule file', w(`${ROOT}/plans/x.md`, without), false);
  t('a script under project-os is not a rule file', w(`${ROOT}/project-os/Archive-old-rows.ps1`, without), false);
  t('a doc in a folder under project-os is not', w(`${ROOT}/project-os/Design system/x.md`, without), false);
  t('CLAUDE.md in a subfolder is not the root one', w(`${ROOT}/src/CLAUDE.md`, without), false);
  t('the project root itself is no rule file', in_(bash('npm install'), without), false);
  t('a redirection into a rule doc', in_(bash('echo x >> project-os/QA.md'), without), true);
  t('a PowerShell Set-Content on CLAUDE.md', in_(ps('Set-Content CLAUDE.md -Value x'), without), true);
  t('cp over a rule doc', in_(bash('cp .tmp/merged.md project-os/Workflow.md'), without), true);
  t('rm of a rule doc', in_(bash('rm project-os/Hooks.md'), without), true);
  t('the same cp with the word passes', in_(bash('cp .tmp/merged.md project-os/Workflow.md'), withWord), false);
  t('reading a rule doc is never refused', in_(bash('cat CLAUDE.md project-os/Hooks.md'), without), false);
  t('git add of a rule file is not a write to it', in_(bash('git add CLAUDE.md project-os/Conversations.md'), without), false);
  t('an inline script that names a rule doc and writes', in_(bash(`python -c "open('project-os/QA.md','w').write('x')"`), without), true);
  tWhy('and the reason names the script', in_(bash(`python -c "open('project-os/QA.md','w').write('x')"`), without), 'a rule file: the script');
  t('an inline script that only reads a rule doc', in_(bash(`python -c "print(open('project-os/QA.md').read())"`), without), false);
  t('an inline script that names a rule doc in a sentence', in_(bash(`node -e "console.log('see project-os/QA.md for the list')"`), without), false);
  t('an inline script writing a record that names a rule doc', in_(bash(`node -e "require('fs').appendFileSync('project-os/History.md', 'edited QA.md')"`), without), false);
  t('the same writing script with the word passes', in_(bash(`python -c "open('project-os/QA.md','w').write('x')"`), withWord), false);
  // [R17] Ordinary ways past the lock, closed on the owner's word
  // (2026-12-25): round brackets, a copy that names only the folder, and a
  // rule file taken away.
  {
    const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'projectos-lock-'));
    const root = proj.replace(/\\/g, '/');
    for (const dir of ['project-os/guards', '.tmp/new', 'plans', 'mcp/Figma']) fs.mkdirSync(path.join(proj, dir), { recursive: true });
    for (const [rel, text] of [
      ['CLAUDE.md', '# Northwind\n'], ['project-os/Workflow.md', '# W\n'], ['project-os/QA.md', '# Q\n'], ['project-os/History.md', '# H\n'],
      ['project-os/guards/Path-guard.mjs', '//\n'], ['mcp/Figma/Figma_MCP_Rules.md', '# F\n'], ['plans/Plan.md', 'x\n'],
      ['.tmp/new/Workflow.md', '# new\n'], ['.tmp/new/notes.txt', 'x\n'], ['.tmp/new/Hooks.md', '# {{PROJECT_NAME}}\n'],
    ]) fs.writeFileSync(path.join(proj, rel), text);
    const here = (payload, said = without) => ({ ...payload, cwd: root, transcript_path: said });
    const no = (name, payload) => {
      t(`[R17] ${name}`, here(payload), true);
      t(`[R17] ${name}, with the word`, here(payload, withWord), false);
    };
    const yes = (name, payload) => t(`[R17] ${name}`, here(payload), false);
    no('a rule doc touched in round brackets', bash('(touch project-os/Workflow.md)'));
    no('and after a cd in them', bash('(cd project-os && touch QA.md)'));
    no('in PowerShell', ps('(Set-Content -Path project-os\\QA.md x)'));
    no('a copy that names only the folder', bash('cp .tmp/new/Workflow.md project-os/'));
    no('with no closing slash', bash('cp .tmp/new/Workflow.md project-os'));
    no('by a wildcard', bash('cp .tmp/new/*.md project-os/'));
    no('a whole folder\'s content', bash('cp -r .tmp/new/. project-os/'));
    no('in PowerShell, by the folder', ps('Copy-Item .tmp\\new\\Workflow.md project-os'));
    no('a loop of copies', bash('for f in Workflow.md; do cp ".tmp/new/$f" project-os/; done'));
    no('a rule doc moved away', bash('mv project-os/Workflow.md .tmp/'));
    no('by a wildcard', bash('mv project-os/*.md .tmp/'));
    no('the folder of them moved away', bash('mv project-os .tmp/po'));
    no('the guards moved away', ps('Move-Item project-os\\guards .tmp'));
    no('a rule doc renamed', ps('Rename-Item project-os\\QA.md QA.old'));
    no('taken by git mv', bash('git mv project-os/QA.md plans/QA.md'));
    no('taken by git rm', bash('git rm project-os/QA.md'));
    yes('a record copied by the folder', bash('cp .tmp/new/notes.txt project-os/'));
    yes('a rule file copied out to scratch', bash('cp mcp/Figma/Figma_MCP_Rules.md .tmp/'));
    yes('and moved about within scratch', bash('mv .tmp/new/Workflow.md .tmp/'));
    yes('a record moved', bash('mv project-os/History.md .tmp/'));
    yes('a folder given a name like the kit\'s', ps('Rename-Item notes project-os'));
    yes('the kit\'s template arriving with its placeholders', bash('cp .tmp/new/Hooks.md project-os/'));
    yes('git rm that only lists', bash('git rm --dry-run project-os/QA.md'));
    fs.rmSync(proj, { recursive: true, force: true });
  }
  // [R17] PowerShell runs a command wherever `$( )`, `@( )` or `( )` stands,
  // and has a second spelling for a path on disk.
  {
    const far = 'C:\\Users\\User\\x.txt';
    const no = (name, command) => t(`[R17] ${name}`, ps(command), true);
    const yes = (name, command) => t(`[R17] ${name}`, ps(command), false);
    no('a write in $( )', `$(Set-Content ${far} x)`);
    no('in @( )', `@(Set-Content ${far} x)`);
    no('in an argument\'s ( )', `Write-Host (Set-Content ${far} x)`);
    no('in a double-quoted string', `Write-Host "made $(Set-Content ${far} x)"`);
    no('in one inside the other', `$y = @(1; $(Remove-Item ${far}))`);
    no('in a here-string that expands', `$t = @"\nmade $(Set-Content ${far} x)\n"@\nWrite-Host $t`);
    no('two commands in one', `$(Get-Date; Set-Content ${far} x)`);
    no('a provider path outside', `Set-Content -LiteralPath 'FileSystem::${far}' -Value x`);
    no('its long name', `Set-Content 'Microsoft.PowerShell.Core\\FileSystem::${far}' x`);
    yes('a provider path inside', `Set-Content -LiteralPath 'FileSystem::${ROOT}/.tmp/x.txt' -Value x`);
    yes('a write inside, in $( )', '$(Set-Content .tmp/x.txt x)');
    yes('a single-quoted string is text', `Write-Host 'run $(Set-Content ${far} x)'`);
    yes('a here-string that does not expand is text', `$t = @'\nrun $(Set-Content ${far} x)\n'@\nWrite-Host $t`);
    yes('an escaped one is text', `Write-Host "run \`$(Set-Content ${far} x)"`);
    yes('a read outside', `$n = (Get-Item ${far}).Length; "size $((Get-Item ${far}).Length)"`);
    yes('a method\'s arguments', `$s = 'a'.Replace('a','b'); Set-Content .tmp/x.txt ($s.Trim())`);
  }
  // A rule file that still holds a setup placeholder is not yet a rule: the
  // install fills it without the word, and the lock closes when the last
  // placeholder goes (2026-10-16, after an install's fill step was refused).
  {
    const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'projectos-setup-'));
    const root = proj.replace(/\\/g, '/');
    fs.mkdirSync(path.join(proj, 'project-os'));
    fs.writeFileSync(path.join(proj, 'CLAUDE.md'), '# {{PROJECT_NAME}}\n\nOwner: {{OWNER_NAME}}\n');
    fs.writeFileSync(path.join(proj, 'project-os', 'Conversations.md'), '## Language\n\n> **Setup step: replace this block** with one line.\n');
    fs.writeFileSync(path.join(proj, 'project-os', 'QA.md'), '# QA\n\nEvery change is checked.\n');
    const here = (payload) => ({ ...payload, cwd: root, transcript_path: without });
    t('a CLAUDE.md with placeholders is filled without the word', here(write(`${root}/CLAUDE.md`)), false);
    t('a setup block still in Conversations.md opens it too', here(write(`${root}/project-os/Conversations.md`)), false);
    t('a filled rule doc beside them stays locked', here(write(`${root}/project-os/QA.md`)), true);
    t('a rule file not there yet is locked', here(write(`${root}/project-os/Hooks.md`)), true);
    t('an inline script filling the placeholders passes', here(bash(`python -c "open('CLAUDE.md','w').write('x')"`)), false);
    t('an inline script writing the filled doc is refused', here(bash(`python -c "open('project-os/QA.md','w').write('x')"`)), true);
    t('a redirection into the placeholder file passes', here(bash('echo x >> CLAUDE.md')), false);
    fs.writeFileSync(path.join(proj, 'CLAUDE.md'), '# Northwind\n\nOwner: Alex\n');
    t('once the last placeholder is gone the lock closes', here(write(`${root}/CLAUDE.md`)), true);
    fs.rmSync(proj, { recursive: true, force: true });
  }
  hook('run as a process, a rule-file write without the word exits 2 and names the word', payload(w(`${ROOT}/CLAUDE.md`, without)), 2, 'Update rule');
  hook('run as a process, the same write with the word exits 0', payload(w(`${ROOT}/CLAUDE.md`, withWord)), 0);
  fs.rmSync(dir, { recursive: true, force: true });
}

// The client's folder in an external project (2026-12-25). The owner's
// project folder holds a client's repository in a folder of its own, named
// by project-os/Code-folder.json, and nothing of ProjectOS's or Claude's own
// may be written into it. These cases need a real project on disk, since the
// guard reads the setting and asks git what the client's repository tracks.
console.log('path-guard: the client\'s folder in an external project');
{
  const gitOk = (() => {
    try { return spawnSync('git', ['--version'], { encoding: 'utf8' }).status === 0; } catch { return false; }
  })();
  if (!gitOk) {
    console.log('  the client\'s folder: skipped, git is not on this machine');
  } else {
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'projectos-client-')));
    const fwd = (p) => p.split('\\').join('/');
    const git = (cwd, ...args) => {
      const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    };
    const line = (type, content) => JSON.stringify({ type, message: { role: type, content } });
    const transcript = (name, text) => {
      const p = path.join(base, name);
      fs.writeFileSync(p, line('user', [{ type: 'text', text }]) + '\n');
      return p;
    };
    const without = transcript('without.jsonl', 'fix the header');
    const withWord = transcript('with.jsonl', 'Update rule');
    // One project per call: the owner's folder, with the client's repository
    // in `folder` holding `tracked`, and `setting` as its Code-folder.json
    // (null for none: an internal project).
    let seq = 0;
    const project = ({ folder = 'acme-app', tracked = { 'src/app.js': 'export const a = 1\n' }, setting = { folder: 'acme-app' }, claude = '# Northwind\n\nOwner: Alex\n', repo = true } = {}) => {
      const proj = path.join(base, `proj-${seq++}`);
      fs.mkdirSync(path.join(proj, 'project-os'), { recursive: true });
      fs.writeFileSync(path.join(proj, 'project-os', 'Hooks-settings.json'), '{}');
      fs.writeFileSync(path.join(proj, 'CLAUDE.md'), claude);
      if (setting !== null) {
        fs.writeFileSync(path.join(proj, 'project-os', 'Code-folder.json'), typeof setting === 'string' ? setting : JSON.stringify(setting));
      }
      const code = path.join(proj, folder);
      for (const [rel, text] of Object.entries(tracked)) {
        fs.mkdirSync(path.dirname(path.join(code, rel)), { recursive: true });
        fs.writeFileSync(path.join(code, rel), text);
      }
      if (repo) {
        git(code, 'init', '-q');
        git(code, 'config', 'user.email', 'test@example.com');
        git(code, 'config', 'user.name', 'Test');
        git(code, 'add', '-A');
        git(code, 'commit', '-q', '-m', 'first');
      }
      return fwd(proj);
    };
    const at = (root, payload, transcript_path = without) => ({ ...payload, cwd: root, transcript_path });

    const root = project({ tracked: { 'src/app.js': 'export const a = 1\n', 'docs/validation_rules.md': '# Rules\n' } });
    t('the client\'s code is written as before', at(root, write(`${root}/acme-app/src/new.js`)), false);
    t('and edited as before', at(root, { tool_name: 'Edit', tool_input: { file_path: `${root}/acme-app/src/app.js` } }), false);
    t('a record in the owner\'s folder is written as before', at(root, write(`${root}/project-os/History.md`)), false);
    t('CLAUDE.md into the client\'s folder is refused', at(root, write(`${root}/acme-app/CLAUDE.md`)), true);
    tWhy('and the reason names the client\'s folder', at(root, write(`${root}/acme-app/CLAUDE.md`)), 'the client\'s folder');
    tWhy('and the name at fault', at(root, write(`${root}/acme-app/CLAUDE.md`)), '"claude.md"');
    t('by a relative path', at(root, write('acme-app/CLAUDE.md')), true);
    t('with backslashes', at(root, write(`${root.split('/').join('\\')}\\acme-app\\CLAUDE.md`)), true);
    t('in other letters\' case', at(root, write(`${root}/ACME-APP/Claude.MD`)), true);
    t('deeper in the client\'s tree', at(root, write(`${root}/acme-app/packages/web/CLAUDE.md`)), true);
    t('CLAUDE.local.md', at(root, write(`${root}/acme-app/CLAUDE.local.md`)), true);
    t('the kit\'s copy of the rules', at(root, write(`${root}/acme-app/CLAUDE-kit.md`)), true);
    t('.mcp.json', at(root, write(`${root}/acme-app/.mcp.json`)), true);
    t('a file in a .claude folder', at(root, write(`${root}/acme-app/.claude/launch.json`)), true);
    t('a .claude folder deeper in the tree', at(root, write(`${root}/acme-app/packages/web/.claude/settings.json`)), true);
    t('a record in a project-os folder', at(root, write(`${root}/acme-app/project-os/History.md`)), true);
    tWhy('and the reason names the folder', at(root, write(`${root}/acme-app/project-os/History.md`)), '"project-os"');
    t('a redirection into the client\'s folder', at(root, bash('echo x > acme-app/CLAUDE.md')), true);
    t('a copy into it', at(root, bash('cp CLAUDE.md acme-app/CLAUDE.md')), true);
    t('a folder made in it', at(root, bash('mkdir acme-app/.claude')), true);
    t('a folder moved into it', at(root, bash('mv project-os acme-app/project-os')), true);
    t('a PowerShell write', at(root, ps('Set-Content acme-app\\CLAUDE.md -Value x')), true);
    t('an inline script that writes it', at(root, bash(`python -c "open('acme-app/CLAUDE.md','w').write('x')"`)), true);
    t('after a cd into the client\'s folder', at(root, bash('cd acme-app && echo x > CLAUDE.md')), true);
    // A copy or a move that names only the folder lands each source there
    // under the source's own name, which the command never spells.
    t('a copy into the client\'s folder, named by the folder alone', at(root, bash('cp CLAUDE.md acme-app/')), true);
    tWhy('and the reason names what lands there', at(root, bash('cp CLAUDE.md acme-app/')), '"claude.md"');
    t('the folder with no closing slash', at(root, bash('cp CLAUDE.md acme-app')), true);
    t('a folder of ours copied whole', at(root, bash('cp -r project-os acme-app/')), true);
    t('into a folder deeper in the client\'s tree, beside a plain file', at(root, bash('cp notes.txt CLAUDE.md acme-app/src')), true);
    t('a move', at(root, bash('mv CLAUDE.md acme-app/')), true);
    t('rsync', at(root, bash('rsync -a project-os acme-app/')), true);
    t('install', at(root, bash('install -m 644 CLAUDE.md acme-app/')), true);
    t('cp with the folder named first', at(root, bash('cp -t acme-app CLAUDE.md')), true);
    t('from inside the client\'s folder, into the dot', at(root, bash('cd acme-app && cp ../CLAUDE.md .')), true);
    t('everything in the owner\'s folder, by a dot', at(root, bash('cp -r . acme-app/')), true);
    t('everything in it, by a wildcard', at(root, bash('cp -r ./* acme-app/')), true);
    t('a link made in the client\'s folder', at(root, bash(`ln -s ${root}/CLAUDE.md acme-app/`)), true);
    t('PowerShell Copy-Item', at(root, ps('Copy-Item CLAUDE.md acme-app\\')), true);
    t('Copy-Item with both folders named', at(root, ps('Copy-Item -Path project-os -Destination acme-app -Recurse')), true);
    t('Move-Item', at(root, ps('Move-Item CLAUDE.md acme-app')), true);
    t('xcopy of a file', at(root, ps('xcopy CLAUDE.md acme-app\\')), true);
    t('xcopy of the owner\'s folder', at(root, ps('xcopy . acme-app /E')), true);
    t('robocopy of one named file', at(root, ps('robocopy . acme-app CLAUDE.md')), true);
    t('robocopy of the whole folder', at(root, ps('robocopy . acme-app /E')), true);
    t('a plain file copied into the client\'s folder passes', at(root, bash('cp notes.txt acme-app/')), false);
    t('the client\'s own file copied within its folder passes', at(root, bash('cp acme-app/src/app.js acme-app/docs/')), false);
    t('a client\'s file moved out to the owner\'s folder passes', at(root, bash('mv acme-app/src/app.js .tmp/')), false);
    t('a file of ours copied within the owner\'s folder passes', at(root, bash('cp CLAUDE.md .tmp/')), false);
    t('robocopy of a plain file passes', at(root, ps('robocopy . acme-app notes.txt')), false);
    // The limit, stated: a copy that gives the file a client's name is read
    // by that name. What a file holds is for the check before a commit.
    t('a copy to a file name of the client\'s is read by that name', at(root, bash('cp CLAUDE.md acme-app/notes.txt')), false);
    t('a file whose name only holds the word is the client\'s', at(root, write(`${root}/acme-app/docs/claude.md.txt`)), false);
    t('a folder whose name only holds the word is the client\'s', at(root, write(`${root}/acme-app/src/project-os-notes/a.js`)), false);
    t('a commit in the client\'s repository is no write of ours', at(root, bash('git -C acme-app commit -m "Fix the header"')), false);
    t('nor is staging there', at(root, bash('git -C acme-app add -A')), false);
    t('git\'s own records of the client\'s repository are not its tree', at(root, write(`${root}/acme-app/.git/info/exclude`)), false);
    // The lock on rule files stops at the client's folder's edge.
    t('a client\'s document ending in _rules.md is theirs, not a rule', at(root, write(`${root}/acme-app/docs/validation_rules.md`)), false);
    t('the same name in the owner\'s folder is still a rule file', at(root, write(`${root}/mcp/Figma/Figma_MCP_Rules.md`)), true);
    t('CLAUDE.md in the owner\'s folder is still a rule file', at(root, write(`${root}/CLAUDE.md`)), true);
    t('and still opens on the owner\'s word', at(root, write(`${root}/CLAUDE.md`), withWord), false);
    t('the word does not open the client\'s folder', at(root, write(`${root}/acme-app/CLAUDE.md`), withWord), true);
    // The setting is a rule file once the install has written it.
    t('the setting is locked', at(root, write(`${root}/project-os/Code-folder.json`)), true);
    tWhy('as a rule file', at(root, write(`${root}/project-os/Code-folder.json`)), 'a rule file');
    t('and opens on the owner\'s word', at(root, write(`${root}/project-os/Code-folder.json`), withWord), false);
    {
      const fresh = project({ setting: null, claude: '# {{PROJECT_NAME}}\n\nOwner: {{OWNER_NAME}}\n' });
      t('during the install the setting is written without the word', at(fresh, write(`${fresh}/project-os/Code-folder.json`)), false);
      t('by a relative path too', at(fresh, write('project-os/Code-folder.json')), false);
      t('and by a redirection', at(fresh, bash('echo x > project-os/Code-folder.json')), false);
    }
    // What the client's own repository tracks is theirs.
    {
      const theirs = project({ tracked: { 'src/app.js': 'x\n', 'CLAUDE.md': '# Their rules\n', '.claude/commands/go.md': 'go\n' } });
      t('a CLAUDE.md the client\'s repository tracks is theirs to edit', at(theirs, write(`${theirs}/acme-app/CLAUDE.md`)), false);
      t('in other letters\' case too', at(theirs, write(`${theirs}/acme-app/claude.md`)), false);
      t('a new file in the .claude folder they track is theirs', at(theirs, write(`${theirs}/acme-app/.claude/commands/new.md`)), false);
      t('a copy over the CLAUDE.md they track passes', at(theirs, bash('cp .tmp/CLAUDE.md acme-app/')), false);
      t('a copy of it to a folder where they track none is refused', at(theirs, bash('cp acme-app/CLAUDE.md acme-app/src/')), true);
      t('a CLAUDE.md they do not track, deeper, is still refused', at(theirs, write(`${theirs}/acme-app/packages/web/CLAUDE.md`)), true);
      t('a project-os folder they do not track is still refused', at(theirs, write(`${theirs}/acme-app/project-os/Map.md`)), true);
      t('an .mcp.json they do not track is still refused', at(theirs, write(`${theirs}/acme-app/.mcp.json`)), true);
    }
    // No setting, or one that names nothing: an internal project, read as before.
    {
      const internal = project({ setting: null });
      t('with no setting, a CLAUDE.md in a subfolder passes as it always did', at(internal, write(`${internal}/acme-app/CLAUDE.md`)), false);
      t('and a .claude file there', at(internal, write(`${internal}/acme-app/.claude/launch.json`)), false);
      t('and a copy named by the folder alone', at(internal, bash('cp CLAUDE.md acme-app/')), false);
      t('and a copy of everything', at(internal, bash('cp -r . acme-app/')), false);
      const named = (setting, extra = {}) => project({ setting, ...extra });
      for (const [what, setting] of [
        ['a folder above the project', { folder: '../elsewhere' }],
        ['an absolute path', { folder: 'C:/code/acme-app' }],
        ['a POSIX absolute path', { folder: '/srv/acme-app' }],
        ['a home path', { folder: '~/acme-app' }],
        ['a folder that is not there', { folder: 'missing' }],
        ['an empty name', { folder: '' }],
        ['no name at all', {}],
        ['a name that is not text', { folder: 7 }],
        ['a file that is not JSON', '{ folder: acme-app'],
      ]) {
        const p = named(setting);
        t(`a setting that names ${what} names nothing`, at(p, write(`${p}/acme-app/CLAUDE.md`)), false);
      }
      const plain = named({ folder: 'acme-app' }, { repo: false });
      t('a folder that is no repository of its own is not the client\'s', at(plain, write(`${plain}/acme-app/CLAUDE.md`)), false);
      // The kit's own folders can never be named, so the setting unlocks nothing.
      const kitFolder = named({ folder: 'project-os' });
      fs.mkdirSync(path.join(kitFolder, 'project-os', '.git'), { recursive: true });
      t('the kit\'s own folder cannot be named the client\'s', at(kitFolder, write(`${kitFolder}/project-os/QA.md`)), true);
      const featureFolder = named({ folder: 'features' });
      fs.mkdirSync(path.join(featureFolder, 'features', '.git'), { recursive: true });
      t('nor the folder of feature docs', at(featureFolder, write(`${featureFolder}/features/billing/Claude.md`)), true);
      const withBom = named('\uFEFF' + JSON.stringify({ folder: 'acme-app' }));
      t('a setting saved with a byte order mark is read', at(withBom, write(`${withBom}/acme-app/CLAUDE.md`)), true);
      const nested = named({ folder: 'clients/acme-app' }, { folder: 'clients/acme-app' });
      t('a client\'s folder one level down is found', at(nested, write(`${nested}/clients/acme-app/CLAUDE.md`)), true);
      t('and its code is written as before', at(nested, write(`${nested}/clients/acme-app/src/new.js`)), false);
    }
    // An independent review, the same day: ordinary spellings that landed a
    // file of ours all the same, each seen live.
    {
      const own = project({ tracked: { 'src/app.js': 'x\n', 'docs/readme.md': 'x\n' } });
      const stage = path.join(own, '.tmp', 'stage');
      fs.mkdirSync(stage, { recursive: true });
      fs.writeFileSync(path.join(stage, '.mcp.json'), '{}');
      fs.writeFileSync(path.join(stage, 'logo.png'), 'x');
      const no = (name, payload) => t(`[R16] ${name}`, at(own, payload), true);
      const yes = (name, payload) => t(`[R16] ${name}`, at(own, payload), false);
      no('a write in round brackets', bash('(touch acme-app/CLAUDE.md)'));
      no('a copy in round brackets', bash('(cp CLAUDE.md acme-app)'));
      no('a folder made in round brackets after a cd', bash('(cd acme-app && mkdir .claude)'));
      no('PowerShell in round brackets', ps('(New-Item acme-app\\CLAUDE.md)'));
      no('a loop over names, copied', bash('for f in notes.txt CLAUDE.md; do cp "$f" acme-app/; done'));
      no('a loop over names, redirected into', bash('for f in CLAUDE.md; do echo x > "acme-app/$f"; done'));
      no('a loop over folder names', bash('for d in .claude project-os; do mkdir -p "acme-app/${d}"; done'));
      no('a loop over the client\'s folder', bash('for d in acme-app; do touch "$d/CLAUDE.md"; done'));
      yes('a loop over plain names', bash('for f in a.png b.png; do cp "$f" acme-app/src/; done'));
      yes('a loop that renames the client\'s pictures', bash('cd acme-app && for f in *.jpeg; do mv "$f" "${f%.jpeg}.jpg"; done'));
      no('a wildcard for the client\'s folder', bash('cp CLAUDE.md acme-ap*/'));
      no('a cd by wildcard', bash('cd acme-ap* && touch CLAUDE.md'));
      no('a folder made by the same command', bash('mkdir acme-app/new && cp CLAUDE.md acme-app/new'));
      no('and one named first, not there yet', bash('cp -t acme-app/new CLAUDE.md'));
      no('robocopy into a folder not there yet', ps('robocopy .tmp\\stage acme-app\\vendor .mcp.json'));
      no('robocopy of a whole folder, the same', ps('robocopy .tmp\\stage acme-app\\vendor /E'));
      no('xcopy /I, the same', ps('xcopy .tmp\\stage acme-app\\v4 /E /I'));
      no('scp into the folder', bash('scp CLAUDE.md acme-app/'));
      no('rsync of a folder\'s content', bash('rsync -a .tmp/stage/ acme-app/'));
      no('a folder\'s content by a closing ..', bash('cp -r .tmp/stage/sub/.. acme-app/'));
      no('a closing dot, which Windows drops', ps('Set-Content acme-app\\CLAUDE.md. x'));
      no('a folder with one', ps('New-Item -ItemType Directory acme-app\\.claude.'));
      no('the client\'s folder with one', ps('Set-Content acme-app.\\CLAUDE.md x'));
      no('New-Item with the name apart', ps('New-Item -Path acme-app -Name CLAUDE.md -ItemType File -Value x'));
      no('and by its short name', ps('ni acme-app -Name .mcp.json'));
      yes('New-Item of a client\'s file with the name apart', ps('New-Item -Path acme-app -Name index.js -ItemType File'));
      no('a scratch file with the shell in the client\'s folder', bash('cd acme-app && echo x > .tmp/x'));
      if (process.platform === 'win32') {
        const msys = `/${own[0].toLowerCase()}${own.slice(2)}`;
        no('the Git Bash spelling of the folder, with no closing slash', bash(`cp CLAUDE.md "${msys}/acme-app"`));
      }
      // A wildcard carries only what it matches.
      yes('a wildcard over pictures', bash('cp *.png acme-app/src/'));
      yes('and in PowerShell', ps('Copy-Item *.png acme-app\\src'));
      yes('a wildcard bash gives no dotted name', bash('cp .tmp/stage/*.json acme-app/docs/'));
      no('the same one in PowerShell, which does', ps('Copy-Item .tmp\\stage\\*.json acme-app\\docs'));
      yes('installed packages are never committed', bash('mkdir -p acme-app/node_modules/pkg/.claude'));
      // Moving away what keeps the rule on.
      no('the setting moved away', bash('mv project-os/Code-folder.json .tmp/'));
      no('the setting renamed', ps('Rename-Item project-os\\Code-folder.json cf.bak'));
      no('the kit\'s folder moved away', bash('mv project-os .tmp/po'));
      no('the client\'s .git moved away', bash('mv acme-app/.git .tmp/g'));
      no('the client\'s folder moved away', ps('Move-Item acme-app x'));
      yes('a stray file of ours moved out of the client\'s folder', bash('mv acme-app/CLAUDE.md .tmp/'));
      yes('a client\'s folder moved within theirs', bash('mv acme-app/docs acme-app/notes'));
      t('[R16] on the owner\'s word the setting moves', at(own, bash('mv project-os/Code-folder.json .tmp/'), withWord), false);
      // A placeholder in the kit's copy of the rules opens nothing.
      fs.writeFileSync(path.join(own, 'CLAUDE-kit.md'), '{{PROJECT_NAME}}\n');
      no('the setting is not opened by a file anyone can write', write(`${own}/project-os/Code-folder.json`));
      // What is staged is not yet the client's.
      fs.writeFileSync(path.join(own, 'acme-app', 'CLAUDE.md'), 'x\n');
      git(path.join(own, 'acme-app'), 'add', '-A');
      no('a name only staged is still ours', write(`${own}/acme-app/CLAUDE.md`));
      const why = verdict(at(own, bash('node -e "require(\'fs\').writeFileSync(\'acme-app/.mcp.json\',\'x\')"')));
      checks += 1;
      if (!why || !why.includes("the client's folder:")) { failures += 1; console.error(`  FAIL [R16] a script's refusal names the client's folder, got ${why}`); }
    }
    {
      // An empty .git folder makes no folder the client's, so naming one
      // unlocks no rule file in it.
      const mcp = project({ setting: { folder: 'mcp' }, repo: false, folder: 'mcp', tracked: { 'Figma/x.md': 'x\n' } });
      fs.mkdirSync(path.join(mcp, 'mcp', '.git'));
      t('[R16] an empty .git folder unlocks no rule file', at(mcp, write(`${mcp}/mcp/Figma/Figma_MCP_Rules.md`)), true);
      // Git is asked once per run, whatever the count of names: asked once a
      // word, this ran past the plugin's time limit and nothing was refused.
      const theirs = project({ tracked: { '.claude/commands/go.md': 'go\n' } });
      const started = Date.now();
      t('[R16] a long list of names the client carries, then one outside, is refused', at(theirs, bash(`touch acme-app/.claude/n{1..900}.md ${OUT}/x.txt`)), true);
      checks += 1;
      if (Date.now() - started > 5000) { failures += 1; console.error(`  FAIL [R16] and in time: took ${Date.now() - started} ms`); }
    }
    // Run as a real process, and from a session opened on the client's folder.
    hook('run as a process, a file of ours into the client\'s folder exits 2 and says where it goes', JSON.stringify(at(root, write(`${root}/acme-app/CLAUDE.md`))), 2, 'live in the project folder above it');
    hook('run as a process, the client\'s code exits 0', JSON.stringify(at(root, write(`${root}/acme-app/src/new.js`))), 0);
    hookIn('a session opened on the client\'s folder is held to the same rule', `${root}/acme-app`, { ...write(`${root}/acme-app/CLAUDE.md`), cwd: `${root}/acme-app` }, 2);
    hookIn('and writes the client\'s code as before', `${root}/acme-app`, { ...write(`${root}/acme-app/src/new.js`), cwd: `${root}/acme-app` }, 0);
    fs.rmSync(base, { recursive: true, force: true });
  }
}

// The root really does come from the session, not from where this file happens
// to live: the property that lets one copy of the guard serve every project.
checks += 1;
{
  const r = spawnSync(process.execPath, [GUARD], {
    input: JSON.stringify({ cwd: 'D:/Some Other Project', tool_input: { file_path: `${ROOT}/plans/x.md` }, tool_name: 'Write' }),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: undefined },
  });
  if (r.status !== 2) {
    failures += 1;
    console.error(`  FAIL the project root follows the session: expected exit 2, got ${r.status}`);
  }
}

// The destructive guard beside this file reads inline scripts with these
// helpers. A rename here would switch that check off without a sound.
checks += 1;
{
  const shared = ['INLINE_SCRIPT', 'SCRIPT_SPAWN_CALLS', 'maskStrings', 'callArgs', 'destShape', 'receiverBefore', 'spawnedCommands'];
  const missing = shared.filter((name) => !guardModule[name]);
  if (missing.length > 0) {
    failures += 1;
    console.error(`  FAIL the helpers the destructive guard reuses are exported, missing: ${missing.join(', ')}`);
  }
}

if (failures > 0) {
  console.error(`Path-guard-tests.mjs: ${failures} of ${checks} case(s) failed.`);
  process.exit(1);
}
console.log(`Path-guard-tests.mjs: all ${checks} cases passed.`);
