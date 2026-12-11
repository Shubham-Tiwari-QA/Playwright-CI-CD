/**
 * Load Teacher Success demo data from stage MySQL via phpMyAdmin client.
 * Read-only. Cached in memory (default 5 min).
 */
const path = require('path');
const { loadEnvFile } = require('../../utils/helpers');
const { query: pmaQuery } = require('../stage-db/pma-client');

loadEnvFile(path.join(__dirname, '..', '..', '.env'));

// Stage TLS leaf often fails local Node verification (corporate/proxy CA).
if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === undefined) {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
}

const CACHE_MS = Number(process.env.TEACHER_SUCCESS_CACHE_MS || 5 * 60 * 1000);

/** @type {{ at: number, payload: any } | null} */
let cache = null;

const BADGE_MAP = {
  demo_expert: 'Demo Expert',
  demo: 'Demo Expert',
  international_expert: 'International Expert',
  international: 'International Expert',
  realignment_expert: 'Realignment Expert',
  realignment: 'Realignment Expert',
  group_batch_expert: 'Group Batch Expert',
  group_batch: 'Group Batch Expert',
};

function num(v, fallback = null) {
  if (v === undefined || v === null || v === '' || String(v).toUpperCase() === 'NULL') {
    return fallback;
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function parseJsonField(raw) {
  if (raw == null || raw === '' || String(raw).toUpperCase() === 'NULL') return [];
  let text = String(raw).trim();
  try {
    let parsed = JSON.parse(text);
    // Handle double-encoded JSON strings
    if (typeof parsed === 'string') {
      parsed = JSON.parse(parsed);
    }
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function categoryFromScore(score) {
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 50) return 'C';
  return 'D';
}

/**
 * PRD: missing data must not become zero. Weighted avg over available pillars.
 */
function combineScore(pillars) {
  const weights = {
    quality: 0.3,
    parent: 0.2,
    reliability: 0.15,
    course: 0.15,
    capability: 0.1,
    productivity: 0.1,
  };
  let sum = 0;
  let w = 0;
  for (const [key, weight] of Object.entries(weights)) {
    const v = pillars[key];
    if (v == null || Number.isNaN(v)) continue;
    sum += v * weight;
    w += weight;
  }
  if (w <= 0) return null;
  return Math.round(sum / w);
}

function mapBadges(tags) {
  const out = [];
  const seen = new Set();
  for (const tag of tags) {
    const key = String(tag || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_');
    const label = BADGE_MAP[key];
    if (label && !seen.has(label)) {
      seen.add(label);
      out.push(label);
    }
  }
  return out;
}

function subjectLabel(ids, subjectMap) {
  const names = ids
    .map((id) => subjectMap[String(id)] || subjectMap[Number(id)])
    .filter(Boolean);
  if (!names.length) return 'Unassigned';
  // Prefer first mapped subject for table column
  return names[0];
}

async function runSelect(sql) {
  const result = await pmaQuery(sql);
  if (!result.success) {
    const err =
      result.parsed?.errors ||
      result.parsed?.error ||
      result.parsed ||
      'query failed';
    throw new Error(
      typeof err === 'string' ? err : JSON.stringify(err).slice(0, 500)
    );
  }
  return result.rows || [];
}

async function fetchStagePayload() {
  const periodRows = await runSelect(
    'SELECT MAX(period_month) AS period_month FROM teacher_rankings'
  );
  const period =
    periodRows[0]?.period_month &&
    String(periodRows[0].period_month).toUpperCase() !== 'NULL'
      ? String(periodRows[0].period_month).slice(0, 10)
      : '2026-06-01';

  const [subjects, teachers, batches, reviews] = await Promise.all([
    runSelect('SELECT id AS sid, name AS sname FROM learning_subjects LIMIT 100'),
    runSelect(`
      SELECT
        t.id AS tid,
        t.name AS tname,
        t.rating_star AS stars,
        JSON_UNQUOTE(JSON_EXTRACT(t.subjects, '$[0]')) AS subj0,
        JSON_UNQUOTE(JSON_EXTRACT(t.subjects, '$[1]')) AS subj1,
        JSON_UNQUOTE(JSON_EXTRACT(t.tags, '$[0]')) AS tag0,
        JSON_UNQUOTE(JSON_EXTRACT(t.tags, '$[1]')) AS tag1,
        JSON_UNQUOTE(JSON_EXTRACT(t.tags, '$[2]')) AS tag2,
        JSON_UNQUOTE(JSON_EXTRACT(t.tags, '$[3]')) AS tag3,
        DATE(t.created_at) AS doj,
        tr.session_score AS sess,
        tr.attendance_score AS attend,
        tr.retention_score AS retain,
        tr.professionalism_score AS prof,
        tr.dedication_score AS dedic,
        tr.demo_conversion_score AS demo,
        tr.satisfaction_score AS sat,
        tr.total_score AS total,
        tr.rank_position AS rpos,
        tr.rank_tier AS tier,
        tr.period_month AS period_month
      FROM tbl_learning_teachers t
      LEFT JOIN teacher_rankings tr
        ON tr.teacher_id = t.id
       AND tr.period_month = '${period.replace(/'/g, '')}'
      WHERE t.status = 'ACTIVE'
      ORDER BY COALESCE(tr.total_score, 0) DESC, t.id DESC
      LIMIT 500
    `),
    runSelect(`
      SELECT assigned_to AS tid, COUNT(*) AS active_batches
      FROM tbl_learning_batches
      WHERE batch_running_status = 'ACTIVE'
        AND assigned_to IS NOT NULL
      GROUP BY assigned_to
      LIMIT 500
    `),
    runSelect(`
      SELECT
        teacher_id AS tid,
        ROUND(AVG(CAST(rating AS DECIMAL(4,2))), 2) AS avg_rating,
        COUNT(*) AS review_count
      FROM user_session_reviews
      WHERE teacher_id IS NOT NULL
        AND rating REGEXP '^[0-9]+(\\.[0-9]+)?$'
      GROUP BY teacher_id
      LIMIT 500
    `),
  ]);

  const subjectMap = {};
  for (const row of subjects) {
    if (row.sid != null && row.sname) subjectMap[String(row.sid)] = row.sname;
  }

  const batchMap = {};
  let maxBatches = 1;
  for (const row of batches) {
    const tid = String(row.tid);
    const n = num(row.active_batches, 0) || 0;
    batchMap[tid] = n;
    if (n > maxBatches) maxBatches = n;
  }

  const reviewMap = {};
  for (const row of reviews) {
    reviewMap[String(row.tid)] = {
      avg: num(row.avg_rating, null),
      count: num(row.review_count, 0) || 0,
    };
  }

  const mapped = teachers.map((row) => {
    const id = String(row.tid);
    const subjectIds = [row.subj0, row.subj1]
      .map((v) => (v && String(v).toUpperCase() !== 'NULL' ? String(v) : null))
      .filter(Boolean);
    const tags = [row.tag0, row.tag1, row.tag2, row.tag3]
      .map((v) => (v && String(v).toUpperCase() !== 'NULL' ? String(v) : null))
      .filter(Boolean);
    const badges = mapBadges(tags);
    const activeBatches = batchMap[id] || 0;
    const util = Math.min(100, Math.round((activeBatches / maxBatches) * 100));
    const review = reviewMap[id] || { avg: null, count: 0 };

    // Map stage ranking columns → PRD pillars (null when missing/zero-unreliable)
    const pillars = {
      quality: num(row.sess),
      parent:
        num(row.sat) ??
        (review.avg != null ? Math.round((review.avg / 5) * 100) : null),
      reliability: num(row.attend) ?? num(row.prof),
      course: num(row.retain),
      capability: num(row.demo),
      productivity: num(row.dedic) ?? (activeBatches > 0 ? util : null),
    };

    // Treat explicit 0 as "no data yet" for sparse stage rankings (many zeros)
    for (const key of Object.keys(pillars)) {
      if (pillars[key] === 0) pillars[key] = null;
    }
    if (num(row.prof) != null && num(row.prof) > 0 && pillars.reliability == null) {
      pillars.reliability = num(row.prof);
    }
    if (num(row.retain) != null && num(row.retain) > 0) {
      pillars.course = num(row.retain);
    }

    const availablePillars = Object.values(pillars).filter((v) => v != null).length;
    const total = num(row.total);
    // Stage total_score is currently sparse (~0–25). Prefer it when few pillars filled.
    let score;
    if (availablePillars >= 3) {
      score = combineScore(pillars);
    } else if (total != null) {
      score = Math.min(100, Math.round(total * 4));
    } else {
      score = combineScore(pillars) ?? 0;
    }

    const stars = num(row.stars, 5);
    const parentAvg =
      review.avg != null
        ? review.avg.toFixed(1)
        : stars != null
          ? Number(stars).toFixed(1)
          : '—';

    return {
      id: `TCH-${id}`,
      teacherId: Number(id),
      name: row.tname || `Teacher ${id}`,
      subject: subjectLabel(subjectIds, subjectMap),
      subjects: subjectIds.map((sid) => subjectMap[String(sid)]).filter(Boolean),
      score,
      cat: categoryFromScore(score),
      pillars: {
        quality: pillars.quality ?? 0,
        parent: pillars.parent ?? 0,
        reliability: pillars.reliability ?? 0,
        course: pillars.course ?? 0,
        capability: pillars.capability ?? 0,
        productivity: pillars.productivity ?? 0,
      },
      pillarMeta: pillars,
      util,
      parentAvg,
      demoConv: num(row.demo, 0) || 0,
      badges,
      doj: String(row.doj || '').slice(0, 10),
      activeBatches,
      activeStudents: activeBatches, // stage proxy until student join is wired
      totalStudents: activeBatches,
      classes7d: activeBatches,
      reviews: review.count,
      negativeReviews: 0,
      rankPosition: num(row.rpos),
      rankTier: row.tier && String(row.tier) !== 'NULL' ? row.tier : null,
      stageTotal: num(row.total),
      history: [], // single period in stage currently
      trend: 0,
      source: 'stage',
    };
  });

  mapped.sort((a, b) => b.score - a.score);

  const cats = { A: 0, B: 0, C: 0, D: 0 };
  mapped.forEach((t) => {
    cats[t.cat] += 1;
  });
  const avg = mapped.length
    ? Math.round(mapped.reduce((s, t) => s + t.score, 0) / mapped.length)
    : 0;
  const lowUtil = mapped.filter((t) => t.util < 55).length;

  return {
    source: 'stage',
    database: process.env.PMA_DATABASE || 'learning_platform',
    period,
    fetchedAt: new Date().toISOString(),
    kpis: {
      activeTeachers: mapped.length,
      avgScore: avg,
      starA: cats.A,
      needIntervention: cats.C + cats.D,
      lowUtilization: lowUtil,
      categories: cats,
    },
    teachers: mapped,
    subjects: Object.values(subjectMap),
  };
}

async function getStageData({ force = false } = {}) {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) {
    return { ...cache.payload, cached: true };
  }
  const payload = await fetchStagePayload();
  cache = { at: Date.now(), payload };
  return { ...payload, cached: false };
}

function clearCache() {
  cache = null;
}

module.exports = {
  getStageData,
  clearCache,
  fetchStagePayload,
};
