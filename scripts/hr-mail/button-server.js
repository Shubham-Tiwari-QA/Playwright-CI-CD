/**
 * HR Mail Composer
 * Start: node scripts/hr-mail/button-server.js
 * Open:  http://127.0.0.1:5054
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

// 5060 is blocked by Chrome as an unsafe port. 5054 avoids the Session Flow port (5058).
const PORT = Number(process.env.HR_MAIL_BUTTON_PORT || 5054);
const pagePath = path.join(__dirname, 'public', 'index.html');

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 20_000) req.destroy();
    });
    req.on('end', () => {
      try { resolve(JSON.parse(body || '{}')); } catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

function localDraft(data) {
  const role = data.role || 'the advertised role';
  const company = data.company ? ` at ${data.company}` : '';
  const name = data.name || '[Your Name]';
  const resume = data.resume || '[Resume Link]';
  const highlights = data.highlights || 'my relevant skills and experience';
  const detail = data.jobDetails ? ` I was especially interested in ${data.jobDetails}.` : '';
  const choices = [
    [`Interest in ${role}${company} – ${name}`, `I would like to be considered for the ${role} opportunity${company}. My background in ${highlights} is relevant to the role.${detail}`],
    [`Application: ${role}${company} – ${name}`, `I am pleased to submit my application for the ${role} position${company}. I believe my experience with ${highlights} would allow me to contribute effectively.${detail}`],
    [`${role} opportunity${company} – ${name}`, `I am reaching out regarding the ${role} opening${company}. I am interested because my experience in ${highlights} aligns with the opportunity.${detail}`],
  ];
  const pick = choices[Math.floor(Math.random() * choices.length)];
  return {
    subject: pick[0],
    body: `Dear Hiring Team,\n\n${pick[1]}\n\nMy resume is available here: ${resume}\n\nThank you for considering my application.`,
    source: 'personalized local draft',
  };
}

function outputText(response) {
  if (typeof response.output_text === 'string') return response.output_text;
  return (response.output || []).flatMap((item) => item.content || [])
    .filter((item) => item.type === 'output_text')
    .map((item) => item.text || '').join('\n');
}

async function aiDraft(data) {
  if (!process.env.OPENAI_API_KEY) return localDraft(data);
  const prompt = `Create one truthful, concise, professional job-application email. Return JSON only with string keys "subject" and "body". Do not invent achievements, employers, qualifications, referrals, or personal details. Do not mention spam filters or attempts to evade them. Use the details below and write fresh natural phrasing.\n\nRole: ${data.role || ''}\nCompany: ${data.company || ''}\nApplicant name: ${data.name || ''}\nApplicant email: ${data.email || ''}\nPhone: ${data.phone || ''}\nResume link: ${data.resume || ''}\nCandidate-provided skills/experience: ${data.highlights || ''}\nJob description or notes: ${data.jobDetails || ''}`;
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: JSON.stringify({ model: 'gpt-6-luna', input: prompt, max_output_tokens: 500 }),
  });
  if (!response.ok) throw new Error(`AI draft request failed (${response.status})`);
  const raw = outputText(await response.json()).trim().replace(/^```json\s*|\s*```$/g, '');
  const draft = JSON.parse(raw);
  if (!draft.subject || !draft.body) throw new Error('AI returned an incomplete draft');
  return { subject: String(draft.subject), body: String(draft.body), source: 'AI-tailored draft' };
}

function send(res, status, contentType, body) {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    try {
      return send(res, 200, 'text/html; charset=utf-8', fs.readFileSync(pagePath, 'utf8'));
    } catch (error) {
      return send(res, 500, 'text/plain; charset=utf-8', `Unable to load page: ${error.message}`);
    }
  }
  if (req.method === 'GET' && url.pathname === '/health') {
    return send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ ok: true }));
  }
  if (req.method === 'POST' && url.pathname === '/api/draft') {
    return readJson(req).then(aiDraft).then((draft) =>
      send(res, 200, 'application/json; charset=utf-8', JSON.stringify(draft))
    ).catch((error) =>
      send(res, 500, 'application/json; charset=utf-8', JSON.stringify({ error: error.message || 'Unable to create draft' }))
    );
  }
  return send(res, 404, 'text/plain; charset=utf-8', 'Not found');
}).listen(PORT, '0.0.0.0', () => {
  console.log(`HR Mail Composer is ready on this computer at port ${PORT}`);
});
