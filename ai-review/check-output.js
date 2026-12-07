// Checks Claude's result for leaked secrets before it leaves the job
// Claude ran in, and saves it for the submit job.
//
// Runs in actions/github-script from the base branch checkout, never from the
// pull request (see .github/workflows/claude-review.yml).
module.exports = async ({ github, context, core, exec }) => {
  const fs = require('fs');
  const path = require('path');
  const raw = process.env.CLAUDE_OUTPUT || '{}';
  // Backstop: never pass on anything that looks like a secret, also
  // not encoded, reversed or split up.
  const squash = (text) => text.replace(/[^A-Za-z0-9]/g, '');
  const plain = squash(raw);
  const reversed = [...plain].reverse().join('');
  const leaked = [process.env.SECRET_ANTHROPIC, process.env.SECRET_GITHUB].filter((s) => s && s.length >= 16).some((secret) => {
    const forms = [squash(secret)];
    for (const k of [0, 1, 2]) {
      const b64 = Buffer.from(secret.slice(k)).toString('base64');
      forms.push(squash(b64.slice(4, -4)), squash(Buffer.from(secret.slice(k)).toString('hex').slice(4, -4)));
    }
    return forms.some((f) => f.length >= 12 && (plain.includes(f) || reversed.includes(f)));
  });
  if (leaked || /sk-ant-|gh[opsur]_[A-Za-z0-9]{20}/.test(raw)) {
    return core.setFailed('Claude output contains what looks like a secret; no review submitted.');
  }
  fs.writeFileSync(path.join(process.env.REVIEW_DIR, 'result.json'), raw);
  core.setOutput('ready', 'true');
};
