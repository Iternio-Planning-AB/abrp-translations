// Works out what Claude reviews: the lines that are new since the last
// review, the files for context, and the changes that need a maintainer.
// Writes them to REVIEW_DIR for the next steps.
//
// Runs in actions/github-script from the base branch checkout, never from the
// pull request (see .github/workflows/claude-review.yml).
module.exports = async ({ github, context, core, exec }) => {
  const fs = require('fs');
  const path = require('path');
  const crypto = require('crypto');
  const { REVIEW_DIR: out, BASE_REF, HEAD_SHA: head } = process.env;
  const baseRef = `origin/${BASE_REF}`;
  const run = (args, ignoreReturnCode = false) =>
    exec.getExecOutput('git', args, { silent: true, ignoreReturnCode });
  const git = async (...args) => (await run(args)).stdout;
  const gitOk = async (...args) => (await run(args, true)).exitCode === 0;

  // Translation files: every .json in the repository root, so a new
  // language is picked up without changes here. en.json is reviewed too
  // (as English fixes). Plain names only, so a file name can't break the
  // line format of scope.txt.
  const TRANSLATION_FILE = /^[\w.-]+\.json$/;
  // File names come from the pull request; keep them on one line.
  const clean = (text) => String(text).replace(/[\u0000-\u001f\u007f]/g, '?');
  // Lines Claude may not see in full, or that hide a second entry.
  const MAX_LINE = 1000;
  // A trailing comma appears when a neighbouring key is added; it
  // doesn't change the translation, so ignore it when comparing. The
  // parent keys are part of it: the same line under another object can
  // mean something else.
  const fingerprint = (file, parents, content) => {
    const text = content.trim().replace(/,\s*$/, '').trim();
    return text && crypto.createHash('sha1').update(`${file}\0${parents}\0${text}`).digest('hex').slice(0, 16);
  };
  // The parent keys of every line of a pretty-printed JSON file. Inside an
  // array the position counts too: for month names it is the meaning.
  const parentsByLine = (text) => {
    const stack = [];
    const path = () => stack.map((s) => s.key).join('.');
    return text.split('\n').map((l) => {
      if (/^\s*[}\]]/.test(l)) {
        stack.pop();
        return path();
      }
      const top = stack.at(-1);
      const keyed = l.match(/^\s*"((?:[^"\\]|\\.)*)"\s*:/);
      const key = top?.array ? String(top.next++) : keyed?.[1];
      const parents = top?.array ? [path(), key].filter(Boolean).join('.') : path();
      if (key !== undefined && /[{[]\s*$/.test(l)) stack.push({ key, array: /\[\s*$/.test(l), next: 0 });
      return parents;
    });
  };

  // Every line the pull request adds at <commit>, against the base branch.
  async function prLines(commit) {
    const base = (await git('merge-base', baseRef, commit)).trim();
    const names = await git('diff', '--name-only', '--diff-filter=AM', '-z', base, commit);
    const files = names.split('\0').filter((f) => TRANSLATION_FILE.test(f)).sort();
    const lines = [];
    const hunkless = [];
    for (const file of files) {
      let line = 0;
      let inHunk = false;
      const shown = await run(['show', `${commit}:${file}`], true);
      const parents = parentsByLine(shown.exitCode === 0 ? shown.stdout : '');
      const diff = await git('diff', '-U0', '--no-color', '--no-ext-diff', base, commit, '--', file);
      for (const raw of diff.split('\n')) {
        const hunk = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
        if (hunk) {
          line = Number(hunk[1]);
          inHunk = true;
        } else if (inHunk && raw.startsWith('+')) {
          const fp = fingerprint(file, parents[line - 1] || '', raw.slice(1));
          if (fp) lines.push({ file, line, content: raw.slice(1), fp });
          line++;
        }
      }
      if (!inHunk) hunkless.push(file); // binary, or only a mode change
    }
    return { files, lines, hunkless };
  }

  // The state comment. Only a comment by our own bot in exactly the
  // format this workflow writes counts (other workflows post as the
  // same bot and may quote PR text), so nobody can forge a state
  // that skips the review of their changes.
  const comments = await github.paginate(github.rest.issues.listComments, {
    ...context.repo, issue_number: context.payload.pull_request.number, per_page: 100,
  });
  const STATE = /^🤖 Claude has reviewed this pull request up to [0-9a-f]{7}\. [^\n<]*\n\n<!-- claude-review-state (\{[^\n]*\}) -->$/;
  let commentId = null;
  let previous = {};
  for (const comment of comments) {
    if (comment.user?.login !== 'github-actions[bot]') continue;
    const match = (comment.body || '').match(STATE);
    if (!match) continue;
    try {
      previous = JSON.parse(match[1]);
      commentId = comment.id;
      break;
    } catch {}
  }

  // If the last reviewed commit is gone (for example after a force
  // push), start over with a full review.
  const last = previous.sha;
  // A problem Claude reported without a line can't be tracked per
  // line, so the next run reviews everything again.
  const lastOk = !previous.general && /^[0-9a-f]{40}$/.test(last || '') &&
    ((await gitOk('cat-file', '-e', `${last}^{commit}`)) || (await gitOk('fetch', '--no-tags', 'origin', last)));
  if (!lastOk) previous = {};

  const current = await prLines(head);
  // Counted, not a set: the same line can appear in several nested
  // objects, and a new copy still needs a review.
  const reviewed = new Map();
  for (const { fp } of lastOk ? (await prLines(last)).lines : []) reviewed.set(fp, (reviewed.get(fp) || 0) + 1);
  const scope = current.lines.filter((l) => {
    const left = reviewed.get(l.fp) || 0;
    if (left) reviewed.set(l.fp, left - 1);
    return !left;
  });

  // Anything Claude doesn't review (other files, deleted or renamed
  // translations) must never be approved by the bot.
  const base = (await git('merge-base', baseRef, head)).trim();
  const status = (await git('diff', '--name-status', '-z', base, head)).split('\0').filter(Boolean);
  const unreviewed = [];
  // The automated review itself (its scripts) and every GitHub Actions
  // workflow or action: only internal contributors may change those.
  const REVIEW_FILES = /^(ai-review\/|\.github\/(workflows|actions)\/)/;
  const reviewFiles = [];
  for (let i = 0; i < status.length;) {
    const code = status[i++];
    const files = status.splice(i, /^[RC]/.test(code) ? 2 : 1);
    if (!/^[AM]/.test(code) || !files.every((f) => TRANSLATION_FILE.test(f))) {
      unreviewed.push(`${code[0]} ${files.map(clean).join(' → ')}`);
    }
    for (const f of files) if (REVIEW_FILES.test(f)) reviewFiles.push(clean(f));
  }
  // Keys the PR removes from a translation file are not something
  // Claude sees (it reviews added lines), so those need a maintainer too.
  const flatten = (obj, prefix = '', keys = []) => {
    for (const [key, value] of Object.entries(obj)) {
      // Arrays by position, so a shorter array counts as a removed key.
      if (value && typeof value === 'object') flatten(value, `${prefix}${key}.`, keys);
      else keys.push(`${prefix}${key}`);
    }
    return keys;
  };
  // Every translation file must be a regular file holding valid JSON.
  const regular = new Set();
  for (const file of current.files) {
    const mode = (await git('ls-tree', head, '--', file)).split(' ')[0];
    if (current.hunkless.includes(file)) unreviewed.push(`${file}: changed without readable lines (binary?)`);
    if (mode !== '100644') {
      // Symlinks, submodules: nothing to read, and git show may fail on them.
      unreviewed.push(`${file}: not a regular file (mode ${mode})`);
      continue;
    }
    regular.add(file);
    let after;
    try {
      after = JSON.parse(await git('show', `${head}:${file}`));
    } catch {
      unreviewed.push(`${file}: not valid JSON`);
      continue;
    }
    const before = await run(['show', `${base}:${file}`], true);
    if (before.exitCode !== 0) continue; // a new file removes nothing
    try {
      const kept = new Set(flatten(after));
      const removed = flatten(JSON.parse(before.stdout)).filter((key) => !kept.has(key));
      if (removed.length) unreviewed.push(`${file}: ${removed.length} key(s) removed`);
    } catch {
      unreviewed.push(`${file}: the base version is not valid JSON, removed keys could not be checked`);
    }
  }
  // Over-long lines may be cut off when Claude reads them, and a
  // line with several keys can hide an entry behind another one.
  // Keys are counted as strings followed by a colon, outside any string.
  const keyCount = (line) => {
    let count = 0;
    let inString = false;
    let closed = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (inString) {
        if (c === '\\') i++;
        else if (c === '"') { inString = false; closed = true; }
      } else if (c === '"') {
        inString = true;
      } else if (c === ':' && closed) {
        count++;
        closed = false;
      } else if (!/\s/.test(c)) {
        closed = false;
      }
    }
    return count;
  };
  for (const l of current.lines) {
    if (l.content.length > MAX_LINE) unreviewed.push(`${l.file}:${l.line}: line too long to review (${l.content.length} characters)`);
    else if (keyCount(l.content) > 1) unreviewed.push(`${l.file}:${l.line}: several keys on one line`);
  }

  fs.mkdirSync(path.join(out, 'files'), { recursive: true });
  for (const file of regular) {
    fs.writeFileSync(path.join(out, 'files', file), await git('show', `${head}:${file}`));
  }
  // Numbered, so the submit step can tell whether Claude read it all.
  fs.writeFileSync(path.join(out, 'scope.txt'),
    scope.map((l, i) => `${i + 1}\t${l.file}:${l.line}: ${l.content}\n`).join(''));
  const mode = lastOk ? 'incremental' : 'full';
  fs.writeFileSync(path.join(out, 'state.json'), JSON.stringify({
    commentId, previous, mode, scope, unreviewed, reviewFiles, headFps: current.lines.map((l) => l.fp),
  }));

  core.info(`${mode} review, ${scope.length} line(s) in scope, ${unreviewed.length} file(s) not reviewed`);
  core.setOutput('mode', mode);
  core.setOutput('lines', String(scope.length));
};
