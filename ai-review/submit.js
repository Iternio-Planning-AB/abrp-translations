// Posts one review (approve, or comment with inline comments; request changes
// only when an outside contributor changes the review itself), withdraws an
// earlier verdict that no longer holds, and saves the review state.
//
// Runs in actions/github-script from the base branch checkout, never from the
// pull request (see .github/workflows/claude-review.yml).
module.exports = async ({ github, context, core, exec }) => {
  const fs = require('fs');
  const path = require('path');
  const head = process.env.HEAD_SHA;
  const out = path.join(process.env.RUNNER_TEMP, 'review');
  const pull = { ...context.repo, pull_number: context.payload.pull_request.number };

  // A re-run, or a run that waited in the queue, must not review (or
  // approve) a commit that is no longer the pull request's head.
  const live = (await github.rest.pulls.get(pull)).data;
  if (live.head.sha !== head) {
    return core.info(`${head.slice(0, 7)} is no longer the head (${live.head.sha.slice(0, 7)}); the run for that commit reviews it.`);
  }

  const reviews = await github.paginate(github.rest.pulls.listReviews, { ...pull, per_page: 100 });
  const decisive = reviews.filter((r) => r.user?.login === 'github-actions[bot]' &&
    ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state));
  const standing = decisive.at(-1)?.state === 'APPROVED' ? decisive.at(-1) : null;
  const blocking = decisive.at(-1)?.state === 'CHANGES_REQUESTED' ? decisive.at(-1) : null;

  // The review job failed (Claude error, a possible leak, a crash), so the
  // new commits were not reviewed: an approval of the bot's own must not
  // stay on them. Nothing else changes; the next run reviews again.
  if (process.env.REVIEW_FAILED === 'true') {
    if (standing) {
      await github.rest.pulls.dismissReview({ ...pull, review_id: standing.id,
        message: 'Withdrawn by Claude review: the review of the latest changes failed, so they are not reviewed yet.' });
    }
    return core.warning(`The review job failed; ${standing ? 'the earlier approval is withdrawn' : 'nothing to withdraw'}.`);
  }

  const state = JSON.parse(fs.readFileSync(path.join(out, 'state.json'), 'utf8'));
  const { previous, mode } = state;
  const scope = new Map(state.scope.map((l) => [`${l.file}:${l.line}`, l]));

  let result = {};
  if (scope.size) {
    result = JSON.parse(fs.readFileSync(path.join(out, 'result.json'), 'utf8'));
    if (!result.verdict) return core.setFailed('Claude returned no verdict; no review submitted.');
  }
  // Claude must have read every line it was given.
  const incomplete = scope.size && !(result.entries_read >= scope.size);
  const unreviewed = [...state.unreviewed];
  if (incomplete) unreviewed.push(`Claude reviewed only ${Number(result.entries_read) || 0} of ${scope.size} line(s); the next run reviews everything again`);

  // Text from the pull request (file names, and Claude's words, which
  // translations can steer) must not ping people or link other
  // issues through the bot. Everything is escaped, code included. The
  // only exception is a ```suggestion block in an inline comment, which
  // must stay byte-exact (GitHub doesn't notify from inside it): only a
  // plain fence at the start of a line, and never next to HTML, which can
  // stop GitHub from rendering it as code.
  const SUGGESTION = /(^```suggestion[ \t]*\n[\s\S]*?\n {0,3}`{3,}[ \t]*$)/gm;
  // One kind of line break, so the regexes see lines as GitHub does.
  const lf = (text) => String(text).replace(/\r\n?|\u2028|\u2029/g, '\n');
  const neutral = (text) => lf(text)
    .replace(/@(?=[\w-])|#(?=\d)|\bGH(?=-\d)|github\.com(?=\/)/gi, '$&\u200b')
    .replace(/&(?=#?\w+;)/g, '&amp;');
  const safeInline = (text) => {
    const parts = lf(text).split(SUGGESTION);
    // HTML around a suggestion can stop GitHub showing it as code; then
    // leave the suggestion out rather than change what it would commit.
    // Only HTML that starts a line can open an HTML block; `<url>` in a
    // sentence can't.
    const html = parts.some((part, i) => i % 2 === 0 && /(^|\n) {0,3}<[A-Za-z!\/?]/.test(part));
    return parts.map((part, i) => (i % 2 ? (html ? '_(suggested fix left out)_' : part) : neutral(part))).join('');
  };
  const code = (text) => `\`${neutral(String(text).replace(/[\u0000-\u001f\u007f]/g, '?').replace(/`/g, "'"))}\``;
  const list = (items, max = 30) => items.slice(0, max).join('\n') +
    (items.length > max ? `\n- … and ${items.length - max} more` : '');

  // Inline comments only on lines that were in scope. Remarks on
  // other lines are listed in the body but don't count as problems,
  // so lines that were already reviewed don't get a second verdict.
  const comments = [];
  const overflow = [];
  const notes = [];
  // Bodies listed in the review text are escaped in full: there a
  // suggestion block no longer starts a line.
  const listed = [];
  for (const item of result.comments || []) {
    const raw = String(item.body || '').trim();
    if (!raw) continue;
    const key = `${item.path}:${item.line}`;
    if (!scope.has(key)) notes.push(`- ${code(key)}: ${neutral(raw)}`);
    else if (comments.length < 50) {
      comments.push({ path: item.path, line: item.line, side: 'RIGHT', body: safeInline(raw) });
      listed.push(`- ${code(key)}: ${neutral(raw)}`);
    } else overflow.push(`- ${code(key)}: ${neutral(raw)}`);
  }
  const flagged = (result.comments || []).map((c) => scope.get(`${c.path}:${c.line}`)?.fp).filter(Boolean);
  // A problem that isn't tied to a line in scope can't be tracked, so
  // it is always posted and the next run reviews everything again.
  const general = !!(scope.size && (incomplete || result.unlocated_problems ||
    (result.verdict === 'request_changes' && (!flagged.length || notes.length))));
  // Problems flagged earlier stay open until their line changes.
  const headFps = new Set(state.headFps);
  const stillOpen = (previous.flagged || []).filter((fp) => headFps.has(fp));

  // The bot approves or comments. It only requests changes when someone
  // without write access changes the review itself (ai-review/ or its
  // workflow). A verdict of its own that no longer holds is withdrawn
  // (dismissed) until a later run gives a new one.

  let sendBack = false;
  if (state.reviewFiles?.length) {
    const username = context.payload.pull_request.user.login;
    try {
      const { data } = await github.rest.repos.getCollaboratorPermissionLevel({ ...context.repo, username });
      sendBack = !(['admin', 'maintain', 'write'].includes(data.role_name) || ['admin', 'write'].includes(data.permission));
    } catch (error) {
      const association = context.payload.pull_request.author_association;
      core.warning(`Could not check ${username}'s access (${error.status}); going by their association (${association}).`);
      sendBack = !['OWNER', 'MEMBER', 'COLLABORATOR'].includes(association);
    }
  }
  // A verdict of the bot a maintainer dismissed (not a push, not the bot):
  // an approval is only given again after new lines were reviewed, and a
  // request for changes is not repeated for the same reason.
  let maintainerDismissed = false;
  let maintainerLifted = false;
  if (decisive.at(-1)?.state === 'DISMISSED') {
    const events = await github.paginate(github.rest.issues.listEvents, {
      ...context.repo, issue_number: pull.pull_number, per_page: 100 });
    const dismissal = events.filter((e) => e.event === 'review_dismissed' &&
      e.dismissed_review?.review_id === decisive.at(-1).id).at(-1);
    const byMaintainer = !!dismissal && dismissal.actor?.login !== 'github-actions[bot]' &&
      !dismissal.dismissed_review?.dismissal_commit_id;
    maintainerDismissed = byMaintainer && dismissal.dismissed_review?.state === 'approved';
    maintainerLifted = byMaintainer && dismissal.dismissed_review?.state === 'changes_requested';
  }

  // A maintainer dismissed an approval: hold off approving until new lines
  // are reviewed, also across other verdicts in between.
  const held = !scope.size && (maintainerDismissed || !!previous.hold);
  const problems = comments.length || overflow.length || stillOpen.length ||
    result.verdict === 'request_changes' || result.unlocated_problems;
  // A request for changes a maintainer dismissed is not made again; the
  // files stay listed for a maintainer.
  const requestChanges = sendBack && !maintainerLifted;
  const event = requestChanges ? 'REQUEST_CHANGES' : problems || unreviewed.length ? 'COMMENT' : 'APPROVE';
  // Line numbers left out, so lines that only moved don't count as a change.
  const reasons = unreviewed.map((u) => u.replace(/^([^:\s]+):\d+:/, '$1:'));
  const reason = require('crypto').createHash('sha1')
    .update(JSON.stringify({ reasons, requestChanges, open: new Set([...flagged, ...stillOpen]).size })).digest('hex').slice(0, 16);

  const parts = [`**Claude translation review** (${mode}, ${scope.size} line(s) reviewed)`];
  if (result.summary) parts.push(neutral(result.summary).trim());
  if (result.unlocated_problems && !comments.length) parts.push('Claude found a problem it could not put on a line; see the summary.');
  if (overflow.length) parts.push(`More problems:\n${list(overflow)}`);
  if (stillOpen.length) parts.push(`${stillOpen.length} problem(s) from an earlier review are not fixed yet.`);
  if (notes.length) parts.push(`Notes on lines outside this review (not counted as problems):\n${list(notes)}`);
  if (unreviewed.length) {
    parts.push('This pull request also has changes that are not reviewed automatically, ' +
      `so a maintainer needs to look at it:\n${list(unreviewed.map((f) => `- ${code(f)}`))}`);
  }
  if (requestChanges) {
    parts.push('**Changes requested:** changes to the AI review and to GitHub Actions are only allowed for internal contributors. ' +
      `Please take these changes out of this pull request:\n${list(state.reviewFiles.map((f) => `- ${code(f)}`))}`);
  }
  const withdraw = event === 'COMMENT' && standing;
  // An earlier request for changes is lifted once the review files are out.
  const release = event !== 'REQUEST_CHANGES' && blocking;
  if (withdraw) parts.push('The earlier approval is withdrawn until this is sorted out.');

  // One review (one notification) per run, and none when there is
  // nothing to review or nothing has changed since the last one.
  // For approvals, compare with what stands on GitHub, so one that a
  // new push dismissed is posted again.
  const nothingToReview = !scope.size && !problems && !unreviewed.length && !previous.verdict && !standing && !blocking;
  // After a failed approval (Actions may not approve here) try again
  // whenever new lines were reviewed, in case the setting changed.
  const stands = event === 'REQUEST_CHANGES' ? !!blocking || maintainerLifted
    : event === 'COMMENT' ? previous.verdict === 'COMMENT' && !standing && !blocking
    : !!standing || (!scope.size && (held || (previous.verdict === 'APPROVE' && previous.approvalFallback)));
  const unchanged = !general && !comments.length && !overflow.length && !notes.length && stands && reason === previous.reason;
  // After a maintainer dismissed the approval, approve again only once new
  // lines were reviewed, whatever else changed in between.
  const holdApproval = event === 'APPROVE' && held;
  let approvalFallback = false;
  if (nothingToReview || unchanged || holdApproval) {
    core.info(nothingToReview ? 'No translation lines to review.'
      : holdApproval ? 'Not approving: a maintainer dismissed the approval, and no new lines were reviewed since.'
      : `The last review (${event}) still stands.`);
    approvalFallback = !!previous.approvalFallback;
  } else {
    const review = { ...pull, commit_id: head, event, body: parts.join('\n\n'), comments };
    let posted;
    try {
      try {
        posted = (await github.rest.pulls.createReview(review)).data;
      } catch (error) {
        if (event === 'APPROVE' && error.status === 422 && /approve/i.test(error.message)) {
          // GitHub Actions may not be allowed to approve pull requests
          // (repository setting); leave the result as a comment instead.
          // Other errors fail the run, so the next one tries again.
          core.warning(`Approving failed (${error.status}); posting as a comment.`);
          posted = (await github.rest.pulls.createReview({ ...review, event: 'COMMENT', body: `${review.body}\n\n✅ No problems found.` })).data;
          approvalFallback = true;
        } else {
          // GitHub rejects the whole review if one inline comment can't be
          // placed; post them in the body instead.
          if (!comments.length) throw error;
          core.warning(`Posting inline comments failed (${error.status}); listing them in the body.`);
          const inline = listed;
          posted = (await github.rest.pulls.createReview({ ...review, comments: [],
            body: `${review.body}\n\nProblems:\n${list(inline, 50)}` })).data;
        }
      }
    } catch (error) {
      // Nothing could be posted: an approval must not stay on these commits.
      if (standing && event !== 'APPROVE') {
        await github.rest.pulls.dismissReview({ ...pull, review_id: standing.id,
          message: 'Withdrawn by Claude review: the review of the latest changes could not be posted.' }).catch(() => {});
      }
      throw error;
    }
    // Withdraw the earlier approval only once the review explaining
    // why is up.
    if (withdraw) {
      try {
        await github.rest.pulls.dismissReview({ ...pull, review_id: standing.id,
          message: 'Withdrawn by Claude review: new changes need another look.' });
      } catch (error) {
        core.warning(`Could not withdraw the earlier approval (${error.status}).`);
        try {
          await github.rest.pulls.updateReview({ ...pull, review_id: posted.id, body: posted.body
            .replace('The earlier approval is withdrawn until this is sorted out.',
              '⚠️ The earlier approval could not be withdrawn automatically; a maintainer needs to dismiss it.') });
        } catch (updateError) {
          core.warning(`Could not update the review either (${updateError.status}); a maintainer needs to dismiss the approval.`);
        }
      }
    }
    if (release) {
      try {
        await github.rest.pulls.dismissReview({ ...pull, review_id: blocking.id,
          message: 'Lifted by Claude review: the review files are no longer changed.' });
      } catch (error) {
        core.warning(`Could not lift the earlier request for changes (${error.status}); a maintainer needs to dismiss it.`);
      }
    }
  }

  const saved = {
    sha: head, verdict: nothingToReview ? null : event, reason, approvalFallback,
    flagged: [...new Set([...flagged, ...stillOpen])],
    general,
    hold: held,
  };
  const text = `🤖 Claude has reviewed this pull request up to ${head.slice(0, 7)}. ` +
    'Later pushes get a review of the new or changed lines only. ' +
    'Delete this comment to get a full review on the next push.' +
    `\n\n<!-- claude-review-state ${JSON.stringify(saved)} -->`;
  if (state.commentId) {
    await github.rest.issues.updateComment({ ...context.repo, comment_id: state.commentId, body: text });
  } else {
    await github.rest.issues.createComment({ ...context.repo, issue_number: pull.pull_number, body: text });
  }
};
