// Posts the review as one comment, so one notification per run: inline fix
// suggestions on the lines with problems, and a summary that is either ✅
// (the reviewed lines look fine) or ⚠️ (something else needs a maintainer).
// The bot never approves or requests changes. The review state is kept
// hidden at the end of the bot's latest review.
//
// Runs in actions/github-script from the base branch checkout, never from the
// pull request (see .github/workflows/claude-review.yml).
module.exports = async ({ github, context, core, exec }) => {
  const fs = require('fs');
  const path = require('path');
  const crypto = require('crypto');
  const head = process.env.HEAD_SHA;
  const out = path.join(process.env.RUNNER_TEMP, 'review');
  const pull = { ...context.repo, pull_number: context.payload.pull_request.number };

  // A re-run, or a run that waited in the queue, must not comment on a
  // commit that is no longer the pull request's head.
  const live = (await github.rest.pulls.get(pull)).data;
  if (live.head.sha !== head) {
    return core.info(`${head.slice(0, 7)} is no longer the head (${live.head.sha.slice(0, 7)}); the run for that commit reviews it.`);
  }

  const state = JSON.parse(fs.readFileSync(path.join(out, 'state.json'), 'utf8'));
  const { previous, mode } = state;
  const scope = new Map(state.scope.map((l) => [`${l.file}:${l.line}`, l]));
  // check-output.js made sure there is a verdict when lines were reviewed.
  const result = scope.size ? JSON.parse(fs.readFileSync(path.join(out, 'result.json'), 'utf8')) : {};

  // Text from the pull request (file names, and Claude's words, which
  // translations can steer) must not ping people or link other issues
  // through the bot, so it is all escaped. The one exception is a
  // ```suggestion block in an inline comment, which must stay exactly as
  // written (GitHub doesn't notify from inside it): only a plain fence at
  // the start of a line, and not next to HTML that starts a line, which
  // could stop GitHub from showing it as code.
  const SUGGESTION = /(^```suggestion[ \t]*\n[\s\S]*?\n {0,3}`{3,}[ \t]*$)/gm;
  const lf = (text) => String(text).replace(/\r\n?|\u2028|\u2029/g, '\n');
  const neutral = (text) => lf(text)
    .replace(/@(?=[\w-])|#(?=\d)|\bGH(?=-\d)|github\.com(?=\/)/gi, '$&\u200b')
    .replace(/&(?=#?\w+;)/g, '&amp;');
  const safeInline = (text) => {
    const parts = lf(text).split(SUGGESTION);
    const html = parts.some((part, i) => i % 2 === 0 && /(^|\n) {0,3}<[A-Za-z!\/?]/.test(part));
    return parts.map((part, i) => (i % 2 ? (html ? '_(suggested fix left out)_' : part) : neutral(part))).join('');
  };
  const code = (text) => `\`${neutral(String(text).replace(/[\u0000-\u001f\u007f]/g, '?').replace(/`/g, "'"))}\``;
  const list = (items, max = 30) => items.slice(0, max).join('\n') +
    (items.length > max ? `\n- … and ${items.length - max} more` : '');

  // Inline comments only on lines in scope; remarks on other lines go in the
  // summary, so lines reviewed earlier don't get a second opinion.
  const comments = [];
  const listed = []; // the same, for the summary if GitHub rejects inline comments
  const notes = [];
  for (const item of result.comments || []) {
    const body = String(item.body || '').trim();
    if (!body) continue;
    const key = `${item.path}:${item.line}`;
    if (scope.has(key) && comments.length < 50) {
      comments.push({ path: item.path, line: item.line, side: 'RIGHT', body: safeInline(body) });
      listed.push(`- ${code(key)}: ${neutral(body)}`);
    } else {
      notes.push(`- ${code(key)}: ${neutral(body)}`);
    }
  }
  const flagged = (result.comments || []).map((c) => scope.get(`${c.path}:${c.line}`)?.fp).filter(Boolean);
  // Problems flagged earlier stay open until their line changes.
  const headFps = new Set(state.headFps);
  const stillOpen = (previous.flagged || []).filter((fp) => headFps.has(fp));

  // Claude must have read every line it was given. If it didn't, or found a
  // problem it couldn't put on a line, these lines are reviewed again next time.
  const incomplete = scope.size && !(result.entries_read >= scope.size);
  const again = !!(incomplete || result.unlocated_problems || (result.verdict === 'request_changes' && !flagged.length));

  const warnings = [...state.unreviewed];
  if (incomplete) warnings.push(`Claude reviewed only ${Number(result.entries_read) || 0} of ${scope.size} line(s); the next push reviews them again`);
  // Changes to the AI review or GitHub Actions from outside the team.
  const internal = ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(context.payload.pull_request.author_association);
  const outsideReviewFiles = internal ? [] : state.reviewFiles;

  const problems = comments.length || notes.length || stillOpen.length ||
    result.verdict === 'request_changes' || result.unlocated_problems;
  const ok = !problems && !warnings.length && !outsideReviewFiles.length;

  const parts = [`**Claude translation review** (${mode}, ${scope.size} line(s) reviewed)`];
  if (result.summary) parts.push(neutral(result.summary).trim());
  if (notes.length) parts.push(`More remarks:\n${list(notes)}`);
  if (stillOpen.length) parts.push(`${stillOpen.length} problem(s) from an earlier review are not fixed yet.`);
  if (outsideReviewFiles.length) {
    parts.push('⚠️ **Changes to the AI review and to GitHub Actions are only allowed for internal contributors.** ' +
      `Please take these out of this pull request:\n${list(outsideReviewFiles.map((f) => `- ${code(f)}`))}`);
  }
  if (warnings.length) {
    parts.push('⚠️ This pull request also has changes that are not reviewed automatically; ' +
      `a maintainer needs to look at them:\n${list(warnings.map((f) => `- ${code(f)}`))}`);
  }
  if (ok) parts.push('✅ No problems found.');

  // Line numbers are left out of the comparison, so lines that only moved
  // don't count as a change.
  const reason = crypto.createHash('sha1').update(JSON.stringify({
    ok, outsideReviewFiles, open: new Set([...flagged, ...stillOpen]).size,
    warnings: warnings.map((w) => w.replace(/^([^:\s]+):\d+:/, '$1:')),
  })).digest('hex').slice(0, 16);
  const saved = {
    sha: again ? previous.sha || null : head,
    reason,
    flagged: [...new Set([...flagged, ...stillOpen])],
  };
  const marker = `<!-- claude-review-state ${JSON.stringify(saved)} -->`;

  // One review per run, and none when nothing changed since the last one;
  // then only the hidden state in the last review is updated (edits don't
  // send notifications).
  const nothingToSay = ok && !scope.size && !state.stateReview;
  const unchanged = !comments.length && !notes.length && reason === previous.reason;
  if (nothingToSay) return core.info('No translation lines to review.');
  if (unchanged && state.stateReview) {
    core.info('Nothing new since the last review.');
    const body = state.stateReview.body.replace(/<!-- claude-review-state \{[^\n]*\} -->$/, marker);
    return github.rest.pulls.updateReview({ ...pull, review_id: state.stateReview.id, body });
  }
  const review = { ...pull, commit_id: head, event: 'COMMENT', body: `${parts.join('\n\n')}\n\n${marker}`, comments };
  try {
    await github.rest.pulls.createReview(review);
  } catch (error) {
    // GitHub rejects the whole review if one inline comment can't be
    // placed; list them in the summary instead.
    if (!comments.length) throw error;
    core.warning(`Posting inline comments failed (${error.status}); listing them in the summary.`);
    await github.rest.pulls.createReview({ ...review, comments: [],
      body: `${parts.join('\n\n')}\n\nProblems:\n${list(listed, 50)}\n\n${marker}` });
  }
};
