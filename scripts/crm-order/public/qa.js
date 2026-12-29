function shell(active) {
  document.querySelectorAll('.nav a').forEach((a) => {
    if (a.getAttribute('href') === active) a.classList.add('active');
  });
}
function pill(ok, text) {
  const cls = ok === true ? 'pass' : ok === false ? 'fail' : 'wait';
  return `<span class="pill ${cls}">${text}</span>`;
}
function fmt(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
}
