// Publishes an over-the-air update after the checks pass.
//   npm run update:preview -- "What changed"
//   npm run update:production -- "What changed" [--rollout-percentage 20]
// The preview build has its own package name (app.config.js), so its runtime fingerprint differs from
// production's. Each channel is therefore published from the same source with its own config, not
// republished from the other channel.
import { spawnSync } from 'node:child_process';

const [channel, message, ...rest] = process.argv.slice(2);
if (!['preview', 'production'].includes(channel) || !message) {
  console.error('Usage: node scripts/ota.mjs <preview|production> "What changed" [extra eas update flags]');
  process.exit(1);
}

const run = (command, args, env = {}) => {
  console.log(`\n> ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...env } });
  if (result.status !== 0) process.exit(result.status ?? 1);
};

for (const check of ['typecheck', 'lint', 'test']) run('npm', ['run', check]);

const env = { APP_VARIANT: channel === 'preview' ? 'preview' : '' };
run('npx', ['eas-cli@latest', 'update', '--channel', channel, '--environment', channel, '--platform', 'android', '--message', process.platform === 'win32' ? JSON.stringify(message) : message, ...rest], env);
