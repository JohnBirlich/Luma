import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const stableVersion = /^([1-9]\d*)\.(\d+)\.(\d+)$/;

export function readElectronPin(manifest, lock) {
  const pinned = manifest?.devDependencies?.electron;
  if (typeof pinned !== 'string' || !stableVersion.test(pinned) ||
      lock?.packages?.['']?.devDependencies?.electron !== pinned ||
      lock?.packages?.['node_modules/electron']?.version !== pinned) {
    throw new Error('Electron must have one matching exact stable version in package.json and package-lock.json.');
  }
  return pinned;
}

export function checkElectronReport(pinned, report, distTags) {
  const major = Number(stableVersion.exec(pinned)?.[1]);
  const advisoryMetadata = report?.metadata?.vulnerabilities;
  const findings = report?.vulnerabilities;
  if (report?.error || report?.auditReportVersion !== 2 ||
      !findings || typeof findings !== 'object' || Array.isArray(findings) ||
      !Number.isInteger(advisoryMetadata?.total) || advisoryMetadata.total < 0 ||
      !Number.isFinite(major)) {
    throw new Error('A complete npm audit report is required; retry the Electron advisory check.');
  }
  if (Object.hasOwn(findings, 'electron')) {
    const level = findings.electron?.severity ?? 'unknown severity';
    throw new Error(`The advisory feed reports a finding for shipped Electron ${pinned} (${level}). Upgrade and rerun the desktop tests.`);
  }

  // Electron's own npm advisories do not include every patch to the embedded Chromium/Node.
  // Gate a release on the current stable patch of its supported Electron major as well.
  const current = distTags?.[`${major}-x-y`];
  const newest = distTags?.latest;
  const currentMajor = Number(typeof current === 'string' ? stableVersion.exec(current)?.[1] : undefined);
  const newestMajor = Number(typeof newest === 'string' ? stableVersion.exec(newest)?.[1] : undefined);
  if (currentMajor !== major || !Number.isFinite(newestMajor) || newestMajor < major) {
    throw new Error('The npm registry did not return valid Electron release tags; retry the check.');
  }
  if (newestMajor - major >= 3) {
    throw new Error(`Shipped Electron ${pinned} is outside the three supported stable major versions.`);
  }
  if (current !== pinned) {
    throw new Error(`Shipped Electron ${pinned} is not the current patch on its line (${current}). Upgrade and rerun the desktop tests.`);
  }
}

function npmJson(args, allowedStatuses) {
  const cli = process.env.npm_execpath;
  if (!cli) throw new Error('Use npm run audit:electron.');
  const result = spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    timeout: 90_000,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.error || !allowedStatuses.includes(result.status)) {
    throw new Error(`Could not complete npm ${args[0]} for the Electron advisory check.`);
  }
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new Error(`npm ${args[0]} returned no valid JSON for the Electron advisory check.`);
  }
}

function run() {
  const read = (file) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
  const pinned = readElectronPin(read('package.json'), read('package-lock.json'));
  // An audit exits 1 for unrelated development findings as well; only Electron is
  // checked here. A missing, malformed or failed audit never counts as a pass.
  const report = npmJson(['audit', '--include=dev', '--json', '--audit-level=low'], [0, 1]);
  const tags = npmJson(['view', 'electron', 'dist-tags', '--json', '--prefer-online'], [0]);
  checkElectronReport(pinned, report, tags);
  console.log(`Shipped Electron ${pinned} is current on its supported line and has no npm advisory findings.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    run();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
