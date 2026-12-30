const startAllBtn = document.getElementById('startAll');
const countEl = document.getElementById('count');
const barEl = document.getElementById('bar');
const messageEl = document.getElementById('message');

let servers = [];
let bulk = false;
let version = 0;
const local = new Set();
const buttons = new Map();

const LABEL = {
  off: ['Stopped', 'Start'],
  starting: ['Starting…', ''],
  on: ['Running', 'Open ↗'],
  error: ['Failed', 'Retry'],
  missing: ['Unavailable', ''],
};

function say(text, bad = false) {
  messageEl.textContent = text;
  messageEl.classList.toggle('bad', bad);
}

async function api(url, method = 'GET') {
  const res = await fetch(url, { method });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function makeButton(s) {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.id = s.id;
  b.innerHTML = '<span class="name"></span><span class="desc"></span><span class="foot"><span class="state"></span><span class="act"></span></span>';
  b.addEventListener('click', () => onService(s.id));
  document.getElementById(s.group).appendChild(b);
  buttons.set(s.id, b);
  return b;
}

function statusFor(s) {
  return local.has(s.id) && s.status !== 'on' && s.status !== 'missing' ? 'starting' : s.status;
}

function render() {
  let on = 0;
  let starting = 0;
  for (const s of servers) {
    const status = statusFor(s);
    if (status === 'on') on++;
    if (status === 'starting') starting++;
    const b = buttons.get(s.id) || makeButton(s);
    const [label, act] = LABEL[status];
    b.className = `svc ${status}`;
    b.disabled = status === 'starting' || status === 'missing';
    b.title = `${s.file} · port ${s.port}`;
    b.querySelector('.name').textContent = s.name;
    b.querySelector('.desc').textContent = (status !== 'starting' && s.error) || s.desc;
    b.querySelector('.state').textContent = `${label} · ${s.port}`;
    b.querySelector('.act').textContent = status === 'on' && s.api ? 'Show API' : act;
  }
  const total = servers.length;
  const allOn = total > 0 && on === total;
  countEl.textContent = `${on} of ${total} services running`;
  barEl.style.width = `${total ? (on / total) * 100 : 0}%`;
  startAllBtn.disabled = bulk || allOn || !total;
  startAllBtn.classList.toggle('done', allOn);
  startAllBtn.textContent = allOn ? '✓ All Services Running' : bulk || starting > 1 ? 'Starting Services…' : 'Start All Services';
}

async function refresh() {
  const mine = version;
  try {
    const data = await api('/api/servers');
    if (mine !== version) return;
    if (messageEl.dataset.offline) { delete messageEl.dataset.offline; say(''); }
    const stopped = data.servers.find((s) => s.status === 'off' && servers.some((o) => o.id === s.id && o.status === 'on'));
    if (stopped) say(`${stopped.name} has stopped.`);
    servers = data.servers;
    render();
  } catch {
    messageEl.dataset.offline = '1';
    startAllBtn.disabled = true;
    say('Cannot reach the control panel. Run Start-All-Local-Servers.bat again.', true);
  }
}

function merge(list) {
  version++;
  const byId = new Map(list.map((s) => [s.id, s]));
  servers = servers.map((s) => byId.get(s.id) || s);
}

async function onService(id) {
  const s = servers.find((x) => x.id === id);
  if (!s) return;
  if (s.status === 'on') {
    if (s.api) say(`${s.name} is an API service: ${s.api}`);
    else window.open(s.url, '_blank', 'noopener');
    return;
  }
  local.add(id);
  say(`Starting ${s.name}…`);
  render();
  try {
    const r = await api(`/api/start/${encodeURIComponent(id)}`, 'POST');
    merge([r]);
    if (r.ok) say(`${s.name} is running. Click it again to ${s.api ? 'see its API' : 'open it'}.`);
    else say(`${s.name} could not start: ${r.error || 'unknown error'}`, true);
  } catch (err) {
    say(`${s.name} could not start: ${err.message}`, true);
  } finally {
    local.delete(id);
    render();
  }
}

startAllBtn.addEventListener('click', async () => {
  bulk = true;
  const ids = servers.filter((s) => s.status !== 'on').map((s) => s.id);
  ids.forEach((id) => local.add(id));
  say('Starting all services…');
  render();
  try {
    const r = await api('/api/start-all', 'POST');
    merge(r.results);
    const failed = r.results.filter((s) => s.status !== 'on');
    if (failed.length) say(`Could not start: ${failed.map((s) => s.name).join(', ')}`, true);
    else say('Every service is running. Click a service name to open it.');
  } catch (err) {
    say(`Could not start services: ${err.message}`, true);
  } finally {
    bulk = false;
    ids.forEach((id) => local.delete(id));
    render();
  }
});

(async function poll() {
  await refresh();
  setTimeout(poll, bulk || local.size ? 700 : 3000);
})();
