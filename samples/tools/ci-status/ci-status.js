// ╔══════════════════════════════════════════════════════════════════════╗
// ║  CI STATUS: are your GitHub Actions builds green?                    ║
// ║  A DevHub script tool that runs on a schedule and fills a Home slot. ║
// ║                                                                      ║
// ║  List repositories, one per line, as owner/repo or owner/repo@branch.║
// ║  The tool reads each one's latest workflow runs from the GitHub API  ║
// ║  and shows one line per repository. DevHub runs it again every 5     ║
// ║  minutes while it's open and Online, and the Home slot shows the     ║
// ║  latest result.                                                      ║
// ╚══════════════════════════════════════════════════════════════════════╝
const API = 'https://api.github.com';
const MAX_REPOS = 20; // GitHub allows 60 requests an hour without a token, 5,000 with one

const repos = String(input || '')
  .split('\n')
  .map(l => l.replace(/#.*/, '').trim())
  .filter(Boolean)
  .map(l => {
    const m = /^(?:https:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:@([^\s]+))?$/.exec(l);
    return m ? { owner: m[1], repo: m[2], branch: m[3] || '', line: l } : { bad: l };
  });
if (!repos.length) return { error: 'List repositories, one per line, as owner/repo or owner/repo@branch' };

const ago = iso => {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 90) return 'just now';
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};

// One line per repository, from its newest run per workflow on the branch.
function summarize(r, runs) {
  const name = `${r.owner}/${r.repo}${r.branch ? '@' + r.branch : ''}`;
  if (!runs.length) return { level: 'info', msg: `${name}: no workflow runs${r.branch ? ' on ' + r.branch : ''}` };
  const latest = new Map();
  for (const run of runs) if (!latest.has(run.workflow_id)) latest.set(run.workflow_id, run);
  const newest = [...latest.values()];
  const failed = newest.filter(x => x.status === 'completed' && /failure|timed_out|startup_failure/.test(x.conclusion));
  const running = newest.filter(x => x.status !== 'completed');
  const when = ago(newest[0].updated_at || newest[0].created_at);
  if (failed.length) {
    return { level: 'err', msg: `${name}: ${failed.map(x => x.name).join(', ')} failed · ${when}` };
  }
  if (running.length) {
    return { level: 'warn', msg: `${name}: ${running.map(x => x.name).join(', ')} running · ${when}` };
  }
  return {
    level: 'ok',
    msg: `${name}: ${newest.length === 1 ? newest[0].name : newest.length + ' workflows'} passed · ${when}`,
  };
}

async function run() {
  // A saved github-token (optional) raises GitHub's rate limit and reaches private repositories.
  // DevHub adds it to the request; the script only ever sees the {{secret:...}} placeholder.
  const useToken = await helpers.secrets.has('github-token');
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (useToken) headers.Authorization = 'Bearer {{secret:github-token}}';

  const findings = [];
  for (const r of repos.slice(0, MAX_REPOS)) {
    if (r.bad) {
      findings.push({ level: 'warn', msg: `Skipped "${r.bad}": write it as owner/repo or owner/repo@branch` });
      continue;
    }
    const q = `per_page=20${r.branch ? '&branch=' + encodeURIComponent(r.branch) : ''}`;
    const url = `${API}/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.repo)}/actions/runs?${q}`;
    let res;
    try {
      res = await helpers.net.get(url, { headers, responseType: 'json' });
    } catch (e) {
      return { error: e.message };
    }
    if (res.ok) {
      findings.push(summarize(r, (res.body && res.body.workflow_runs) || []));
    } else if (res.status === 404) {
      findings.push({
        level: 'warn',
        msg: `${r.line}: not found${useToken ? '' : ' (a private repository needs a saved github-token)'}`,
      });
    } else if (res.status === 403 || res.status === 429) {
      findings.push({ level: 'warn', msg: `GitHub's rate limit was reached. Save a github-token to raise it.` });
      break;
    } else {
      findings.push({ level: 'warn', msg: `${r.line}: GitHub answered HTTP ${res.status}` });
    }
  }
  if (repos.length > MAX_REPOS) findings.push({ level: 'info', msg: `Checked the first ${MAX_REPOS} repositories.` });
  // Failures first, then running, then passing.
  const rank = { err: 0, warn: 1, info: 2, ok: 3 };
  return { findings: findings.sort((a, b) => rank[a.level] - rank[b.level]) };
}
return run();
