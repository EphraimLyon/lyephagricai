// Applies every migration to the TEST database only.
const { spawnSync } = require('node:child_process');
const path = require('node:path');

try {
  process.loadEnvFile(path.join(__dirname, '../../../apps/api/.env.test'));
} catch {
  // handled below
}

const url = process.env.TEST_DATABASE_URL;
if (!url) {
  console.error('TEST_DATABASE_URL is missing. Create apps/api/.env.test first.');
  process.exit(1);
}

const dbName = new URL(url).pathname.replace('/', '');
if (!dbName.endsWith('_test')) {
  console.error(`Refusing to continue: database "${dbName}" does not end in "_test".`);
  process.exit(1);
}

const result = spawnSync('pnpm exec prisma migrate deploy', {
  cwd: path.join(__dirname, '..'),
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
});

process.exit(result.status ?? 1);