#!/usr/bin/env node
/**
 * Publishes an over-the-air update, one platform after the other, and only if an installed build
 * can receive it.
 *
 * The runtime version is a fingerprint of the native project (app config, native modules,
 * package.json scripts…). An update made after a native change targets a runtime no installed
 * build has: EAS accepts it, and it never reaches a device. This script resolves the runtime the
 * update would have, asks EAS for a finished build of that runtime on the channel, and refuses to
 * publish when there is none: a native build is needed first.
 *
 *   node scripts/publish-update.mjs --message "…" [--channel preprod] [--environment preview]
 *                                   [--platform ios|android|all] [--allow-new-runtime]
 *   node scripts/publish-update.mjs --check     (only says whether an update would reach a build)
 *
 * Each platform is published on its own: `--platform all` would also export the web, which fails.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const isWindows = process.platform === 'win32';

function parseArgs(argv) {
  const args = { channel: 'preprod', environment: 'preview', platform: 'all', message: null, allowNewRuntime: false, check: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === '--channel') args.channel = value();
    else if (a === '--environment') args.environment = value();
    else if (a === '--platform') args.platform = value();
    else if (a === '--message' || a === '-m') args.message = value();
    else if (a === '--allow-new-runtime') args.allowNewRuntime = true;
    else if (a === '--check') args.check = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!args.message && !args.check) throw new Error('--message is required');
  if (!['ios', 'android', 'all'].includes(args.platform)) throw new Error('--platform must be ios, android or all');
  return args;
}

/** On Windows npx is a .cmd, which Node only runs through the shell: quote each argument for cmd. */
const quote = s => (/[\s"&|<>^]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

function run(command, args, { capture = false } = {}) {
  const result = spawnSync(isWindows ? [command, ...args].map(quote).join(' ') : command, isWindows ? [] : args, {
    cwd: root,
    shell: isWindows,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} exited with ${result.status}`);
  return result.stdout ?? '';
}

/** The runtime an update made now would target. */
function localRuntime(platform) {
  const out = run('node', [join('node_modules', 'expo-updates', 'bin', 'cli.js'), 'runtimeversion:resolve', '--platform', platform], { capture: true });
  const json = JSON.parse(out.slice(out.indexOf('{')));
  if (!json.runtimeVersion) throw new Error(`No runtime version resolved for ${platform}`);
  return json.runtimeVersion;
}

/** Finished builds of this runtime on the channel: the ones that can receive the update. */
function buildsFor(platform, channel, runtime) {
  const out = run('npx', [
    'eas-cli@latest', 'build:list', '--platform', platform, '--channel', channel, '--runtime-version', runtime,
    '--status', 'finished', '--limit', '5', '--json', '--non-interactive',
  ], { capture: true });
  const start = out.indexOf('[');
  return start === -1 ? [] : JSON.parse(out.slice(start));
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const platforms = args.platform === 'all' ? ['ios', 'android'] : [args.platform];

  // Every platform is checked before anything is published: never half an update
  const plan = platforms.map(platform => {
    const runtime = localRuntime(platform);
    const builds = buildsFor(platform, args.channel, runtime);
    const label = builds.map(b => b.appBuildVersion).filter(Boolean).join(', ');
    console.log(`${platform}: runtime ${runtime.slice(0, 7)} — ${builds.length ? `builds ${label}` : 'no installed build'}`);
    return { platform, runtime, ok: builds.length > 0 };
  });

  const missing = plan.filter(p => !p.ok);
  if (missing.length && !args.allowNewRuntime) {
    console.error(
      `\nNo finished "${args.channel}" build has the runtime of ${missing.map(p => p.platform).join(' and ')}.\n` +
      'Something native changed since the last build (app.json, a native module, package.json scripts…):\n' +
      'an update now would reach no device. Make a new build first, or pass --allow-new-runtime\n' +
      'if the update is meant for a build still to come.',
    );
    process.exit(1);
  }
  if (args.check) return;

  for (const { platform } of plan) {
    run('npx', [
      'eas-cli@latest', 'update', '--channel', args.channel, '--environment', args.environment,
      '--platform', platform, '--message', args.message, '--non-interactive',
    ]);
  }
}

try {
  main();
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
