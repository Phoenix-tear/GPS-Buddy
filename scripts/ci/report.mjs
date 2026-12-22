// Writes status.json and log.txt for one build. GitHub already masks secrets in the job logs read here.
import fs from 'node:fs';
import path from 'node:path';

const { GH_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, GITHUB_RUN_NUMBER, GITHUB_SHA, GITHUB_REF_NAME, NEEDS } = process.env;
const outDir = process.argv[2];
const needs = JSON.parse(NEEDS);
const api = `https://api.github.com/repos/${GITHUB_REPOSITORY}/actions`;
const headers = { Authorization: `Bearer ${GH_TOKEN}`, Accept: 'application/vnd.github+json' };

async function get(url) {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return res;
}

async function failedLog(job, step) {
  const lines = (await (await get(`${api}/jobs/${job.id}/logs`)).text()).split('\n');
  if (!step?.started_at) return lines.slice(-400);
  // Step times have whole seconds, log lines have fractions, so allow one extra second at the end.
  const from = Date.parse(step.started_at);
  const to = Date.parse(step.completed_at) + 1000;
  const own = lines.filter((l) => {
    const t = Date.parse(l.slice(0, 28).trim());
    return Number.isNaN(t) || (t >= from && t <= to);
  });
  return own.slice(-400);
}

const blocking = ['checks', 'android', ...(GITHUB_REF_NAME === 'main' ? ['release'] : [])];
const ok = blocking.every((n) => needs[n].result === 'success');
const status = {
  sha: GITHUB_SHA,
  branch: GITHUB_REF_NAME,
  run: Number(GITHUB_RUN_NUMBER),
  attempt: Number(GITHUB_RUN_ATTEMPT),
  result: ok ? 'success' : 'failure',
  failedStep: null,
  jobs: Object.fromEntries(Object.entries(needs).map(([k, v]) => [k, v.result])),
  emulator: needs.emulator.result,
  signedWithRealKey: needs.android.outputs?.signed === 'true',
  release: needs.release.outputs?.link ?? null,
};

let log = ['No failed step.'];
try {
  const { jobs } = await (await get(`${api}/runs/${GITHUB_RUN_ID}/attempts/${GITHUB_RUN_ATTEMPT}/jobs?per_page=100`)).json();
  const failed = jobs.filter((j) => ['failure', 'cancelled', 'timed_out'].includes(j.conclusion));
  // A blocking failure matters more than an emulator failure.
  failed.sort((a, b) => Number(a.name.startsWith('Emulator')) - Number(b.name.startsWith('Emulator')));
  const job = failed[0];
  if (job) {
    const step = job.steps?.find((s) => ['failure', 'cancelled', 'timed_out'].includes(s.conclusion));
    status.failedStep = `${job.name} > ${step?.name ?? 'unknown step'}`;
    log = await failedLog(job, step);
  }
} catch (e) {
  log = [`The log could not be read: ${e.message}`];
}

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'status.json'), JSON.stringify(status, null, 2) + '\n');
fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n').trimEnd() + '\n');
console.log(JSON.stringify(status, null, 2));
