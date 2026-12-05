/**
 * Open staging phpMyAdmin in the default browser.
 */
const { exec } = require('child_process');
const path = require('path');
const { loadEnvFile } = require('../../utils/helpers');

loadEnvFile(path.join(__dirname, '..', '..', '.env'));

const url = (
  process.env.PMA_BASE_URL ||
  'https://stagelearn.classmonitor.com/stage_db'
).replace(/\/$/, '');

const openCmd =
  process.platform === 'win32'
    ? `start "" "${url}/"`
    : process.platform === 'darwin'
      ? `open "${url}/"`
      : `xdg-open "${url}/"`;

console.log('[db:stage:open]', url);
exec(openCmd);
