// Checks Claude's result before it leaves the job Claude ran in: it must
// hold a verdict, and no secret. Saves it for the submit job.
//
// Runs in actions/github-script from the base branch checkout, never from the
// pull request (see .github/workflows/claude-review.yml).
module.exports = async ({ github, context, core, exec }) => {
  const fs = require('fs');
  const path = require('path');
  const out = process.env.REVIEW_DIR;
  const raw = process.env.CLAUDE_OUTPUT || '{}';

  // Backstop: Claude has no tool that reaches the secrets, but never pass on
  // anything that looks like one.
  const secrets = [process.env.SECRET_ANTHROPIC, process.env.SECRET_GITHUB].filter((s) => s && s.length >= 16);
  if (secrets.some((s) => raw.includes(s)) || /sk-ant-|gh[opsur]_[A-Za-z0-9]{20}/.test(raw)) {
    return core.setFailed('Claude output contains what looks like a secret; no review submitted.');
  }

  // With lines to review, a result without a verdict fails this job, so
  // the submit job withdraws an approval instead of leaving it.
  const { scope } = JSON.parse(fs.readFileSync(path.join(out, 'state.json'), 'utf8'));
  if (scope.length) {
    let result;
    try {
      result = JSON.parse(raw);
    } catch {}
    if (!['approve', 'request_changes'].includes(result?.verdict)) {
      return core.setFailed('Claude returned no verdict; no review submitted.');
    }
  }
  fs.writeFileSync(path.join(out, 'result.json'), raw);
  core.setOutput('ready', 'true');
};
