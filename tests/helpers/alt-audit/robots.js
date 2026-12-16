/**
 * Minimal robots.txt parser for ClassMonitor public crawl.
 * Respects User-agent: * Disallow/Allow rules used by the site.
 */

function parseRobots(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  /** @type {{userAgent: string, disallow: string[], allow: string[]}[]} */
  const groups = [];
  let current = null;

  for (const line of lines) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();

    if (key === 'user-agent') {
      if (!current || current.disallow.length || current.allow.length) {
        current = { userAgent: value.toLowerCase(), disallow: [], allow: [] };
        groups.push(current);
      } else {
        // Multiple UAs sharing rules — keep last UA for matching simplicity
        current.userAgent = value.toLowerCase();
      }
    } else if (key === 'disallow' && current) {
      current.disallow.push(value);
    } else if (key === 'allow' && current) {
      current.allow.push(value);
    } else if (key === 'sitemap') {
      // handled by caller if needed
    }
  }

  const star = groups.filter((g) => g.userAgent === '*');
  return star.length ? star[star.length - 1] : { userAgent: '*', disallow: [], allow: [] };
}

/**
 * Convert robots path pattern to RegExp.
 * Supports * wildcard and trailing $ end anchor as used on ClassMonitor.
 */
function patternToRegex(pattern) {
  let p = pattern;
  let end = false;
  if (p.endsWith('$')) {
    end = true;
    p = p.slice(0, -1);
  }
  const escaped = p
    .replace(/[.+?^{}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  return new RegExp('^' + escaped + (end ? '$' : ''));
}

function pathAndQuery(urlString) {
  const u = new URL(urlString);
  return u.pathname + (u.search || '');
}

/**
 * Longest matching Allow/Disallow wins (robots convention).
 */
function pathMatchesRule(path, rule) {
  if (!rule) return false;
  if (rule.includes('*') || rule.endsWith('$')) {
    return patternToRegex(rule).test(path);
  }
  if (path.startsWith(rule)) return true;
  // Disallow:/login/ should also cover /login (no trailing slash)
  if (rule.endsWith('/') && path === rule.slice(0, -1)) return true;
  return false;
}

function isAllowed(urlString, rules) {
  const path = pathAndQuery(urlString);
  let best = { type: 'allow', length: -1 };

  for (const d of rules.disallow || []) {
    if (!d) continue; // empty Disallow = allow all
    if (pathMatchesRule(path, d)) {
      if (d.length >= best.length) best = { type: 'disallow', length: d.length };
    }
  }
  for (const a of rules.allow || []) {
    if (!a) continue;
    if (pathMatchesRule(path, a)) {
      if (a.length >= best.length) best = { type: 'allow', length: a.length };
    }
  }

  if (best.length < 0) return true;
  return best.type === 'allow';
}

module.exports = {
  parseRobots,
  isAllowed,
  pathAndQuery,
};
