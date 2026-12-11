/**
 * Resolve a pasted class / recording / meet link against stage DB,
 * then build a deterministic AI-audit simulation payload.
 */
const path = require('path');
const { loadEnvFile } = require('../../utils/helpers');
const { query: pmaQuery } = require('../stage-db/pma-client');

loadEnvFile(path.join(__dirname, '..', '..', '.env'));

if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === undefined) {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
}

const COURSE_PLANS = {
  Phonics: [
    'Warm-up sounds',
    'Blending drill',
    'Decodable read',
    'Sight words',
    'Exit ticket',
    'Homework brief',
  ],
  'Public Speaking': [
    'Icebreaker',
    'Speech model',
    'Student speech 1',
    'Student speech 2',
    'Peer feedback',
    'Closing tips',
  ],
  Mathematics: [
    'Hook problem',
    'Concept explain',
    'Guided practice',
    'Independent practice',
    'Exit check',
  ],
  Hindi: [
    'Warm greeting',
    'Vyakaran concept',
    'Practice sentences',
    'Reading aloud',
    'Exit question',
  ],
  Grammar: [
    'Warm-up',
    'Rule explain',
    'Examples',
    'Practice drill',
    'Exit check',
  ],
};

function esc(s) {
  return String(s || '').replace(/'/g, "''");
}

function num(v, fallback = null) {
  if (v == null || v === '' || String(v).toUpperCase() === 'NULL') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function hash(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pickFragment(link) {
  try {
    const u = new URL(link);
    const parts = u.pathname.split('/').filter(Boolean);
    const last = parts[parts.length - 1] || '';
    // drive file id, r2 object key, meet code, etc.
    if (last.length >= 8) return last.slice(0, 48);
    if (u.searchParams.get('id')) return u.searchParams.get('id');
    return u.host + u.pathname.slice(-40);
  } catch {
    return String(link).slice(-40);
  }
}

async function runSelect(sql) {
  const result = await pmaQuery(sql);
  if (!result.success) {
    throw new Error(
      typeof result.parsed === 'string'
        ? result.parsed
        : JSON.stringify(result.parsed?.errors || result.parsed || 'query failed').slice(0, 400)
    );
  }
  return result.rows || [];
}

async function fetchStudentsForBatch(batchId) {
  if (!batchId) return [];
  try {
    const rows = await runSelect(`
      SELECT
        c.child_name AS student,
        sub.subscription_status AS st,
        sub.child_id AS cid
      FROM tbl_learning_subscriptions sub
      LEFT JOIN tbl_learning_children c ON c.id = sub.child_id
      WHERE sub.batch_id = ${Number(batchId)}
        AND sub.deleted_at IS NULL
      ORDER BY c.child_name ASC
      LIMIT 30
    `);
    return rows
      .filter((r) => r.student && String(r.student).toUpperCase() !== 'NULL')
      .map((r) => ({
        name: r.student,
        status: r.st && String(r.st) !== 'NULL' ? r.st : null,
        childId: num(r.cid),
      }));
  } catch {
    return [];
  }
}

function mapSessionRow(session, students) {
  const batchId = num(session.bid);
  return {
    sessionId: num(session.sid),
    sessionName: session.sname && String(session.sname) !== 'NULL' ? session.sname : null,
    sessionDateTime: session.sdt && String(session.sdt) !== 'NULL' ? session.sdt : null,
    teacherId: num(session.tid),
    teacherName: session.tname || `Teacher ${session.tid}`,
    teacherPhone: session.tphone && String(session.tphone) !== 'NULL' ? session.tphone : null,
    batchId,
    batchName: session.bname && String(session.bname) !== 'NULL' ? session.bname : null,
    batchStatus: session.bstatus && String(session.bstatus) !== 'NULL' ? session.bstatus : null,
    batchCapacity: session.bcap && String(session.bcap) !== 'NULL' ? session.bcap : null,
    packageId: num(session.pkg),
    students,
    studentNames: students.map((s) => s.name),
    durationSec: num(session.dur),
    quality: session.q && String(session.q) !== 'NULL' ? session.q : null,
    summary: session.summ && String(session.summ) !== 'NULL' ? session.summ : null,
    link: session.link && String(session.link) !== 'NULL' ? session.link : null,
  };
}

const SESSION_DETAIL_SQL = `
  s.id AS sid,
  s.session_name AS sname,
  s.session_date_time AS sdt,
  s.teacher_id AS tid,
  t.name AS tname,
  t.phone AS tphone,
  s.recording_duration AS dur,
  s.recording_quality AS q,
  LEFT(COALESCE(s.recording_summary,''), 120) AS summ,
  bs.batch_id AS bid,
  b.batch_name AS bname,
  b.batch_running_status AS bstatus,
  b.batch_capacity AS bcap,
  b.packages_id AS pkg,
  LEFT(COALESCE(NULLIF(s.recorded_link,''), NULLIF(s.video_link,''), NULLIF(s.recorded_r2link,''), ''), 120) AS link
`;

async function fetchSessionById(sessionId) {
  const id = Number(sessionId);
  if (!Number.isFinite(id) || id <= 0) return null;
  const rows = await runSelect(`
    SELECT ${SESSION_DETAIL_SQL}
    FROM tbl_learning_lc_sessions s
    LEFT JOIN tbl_learning_teachers t ON t.id = s.teacher_id
    LEFT JOIN tbl_learning_batch_sessions bs ON bs.lc_session_id = s.id
    LEFT JOIN tbl_learning_batches b ON b.id = bs.batch_id
    WHERE s.id = ${id}
    LIMIT 1
  `);
  return rows[0] || null;
}

async function listRecentRecordings(limit = 12) {
  const rows = await runSelect(`
    SELECT
      s.id AS sid,
      s.session_name AS sname,
      s.teacher_id AS tid,
      t.name AS tname,
      s.recording_duration AS dur,
      s.recording_quality AS q,
      bs.batch_id AS bid,
      b.batch_name AS bname,
      LEFT(COALESCE(NULLIF(s.recorded_link,''), NULLIF(s.video_link,''), NULLIF(s.recorded_r2link,''), ''), 80) AS link
    FROM tbl_learning_lc_sessions s
    LEFT JOIN tbl_learning_teachers t ON t.id = s.teacher_id
    LEFT JOIN tbl_learning_batch_sessions bs ON bs.lc_session_id = s.id
    LEFT JOIN tbl_learning_batches b ON b.id = bs.batch_id
    WHERE (
      (s.recorded_link IS NOT NULL AND s.recorded_link != '')
      OR (s.video_link IS NOT NULL AND s.video_link != '')
      OR (s.recorded_r2link IS NOT NULL AND s.recorded_r2link != '')
    )
    ORDER BY s.id DESC
    LIMIT ${Math.min(Number(limit) || 12, 30)}
  `);
  return rows.map((r) => ({
    sessionId: num(r.sid),
    sessionName: r.sname && String(r.sname) !== 'NULL' ? r.sname : null,
    teacherId: num(r.tid),
    teacherName: r.tname || `Teacher ${r.tid}`,
    batchId: num(r.bid),
    batchName: r.bname && String(r.bname) !== 'NULL' ? r.bname : null,
    durationSec: num(r.dur),
    quality: r.q && String(r.q) !== 'NULL' ? r.q : null,
    link: r.link && String(r.link) !== 'NULL' ? r.link : null,
    linkShort: r.link && String(r.link) !== 'NULL' ? String(r.link) : `session:${r.sid}`,
  }));
}

async function resolveClassLink(rawLink, sessionId = null) {
  // Prefer exact session id (avoids PMA truncated URL issues)
  if (sessionId) {
    const row = await fetchSessionById(sessionId);
    if (row) {
      const batchId = num(row.bid);
      const students = await fetchStudentsForBatch(batchId);
      const details = mapSessionRow(row, students);
      return {
        found: true,
        inputLink: details.link || `session:${details.sessionId}`,
        fragment: String(details.sessionId),
        details,
        session: details,
        meeting: null,
      };
    }
  }

  const link = String(rawLink || '').trim();
  if (!link && !sessionId) {
    return { found: false, error: 'Class / recording link required' };
  }
  if (link && !/^https?:\/\//i.test(link) && !/^meet\.google\.com/i.test(link) && !/^session:\d+/i.test(link)) {
    return { found: false, error: 'Please paste a full http(s) link (recording, Drive, Meet, Zoom, R2…)' };
  }

  // Allow session:123 shortcut
  const sessionShortcut = link.match(/^session:(\d+)$/i);
  if (sessionShortcut) {
    return resolveClassLink('', Number(sessionShortcut[1]));
  }

  const normalized = link.startsWith('http') ? link : `https://${link}`;
  const frag = pickFragment(normalized);
  const like = esc(frag);

  let rows = [];
  try {
    rows = await runSelect(`
      SELECT ${SESSION_DETAIL_SQL}
      FROM tbl_learning_lc_sessions s
      LEFT JOIN tbl_learning_teachers t ON t.id = s.teacher_id
      LEFT JOIN tbl_learning_batch_sessions bs ON bs.lc_session_id = s.id
      LEFT JOIN tbl_learning_batches b ON b.id = bs.batch_id
      WHERE s.recorded_link LIKE '%${like}%'
         OR s.video_link LIKE '%${like}%'
         OR s.recorded_r2link LIKE '%${like}%'
         OR s.recorded_link_r2 LIKE '%${like}%'
      ORDER BY s.id DESC
      LIMIT 5
    `);
  } catch {
    rows = [];
  }

  // Live / Meet link lookup
  let meetRows = [];
  try {
    meetRows = await runSelect(`
      SELECT
        id AS mid,
        meet_link AS link,
        meet_title AS title,
        meet_time AS mtime,
        status,
        record_status AS rstatus,
        session_id AS sid
      FROM meeting_session
      WHERE meet_link LIKE '%${like}%'
      ORDER BY id DESC
      LIMIT 3
    `);
  } catch {
    meetRows = [];
  }

  // If only meet found, try map meeting.session_id → lc session details
  if (!rows.length && meetRows[0]?.sid && String(meetRows[0].sid) !== 'NULL') {
    const meetSid = esc(String(meetRows[0].sid));
    try {
      rows = await runSelect(`
        SELECT ${SESSION_DETAIL_SQL}
        FROM tbl_learning_lc_sessions s
        LEFT JOIN tbl_learning_teachers t ON t.id = s.teacher_id
        LEFT JOIN tbl_learning_batch_sessions bs ON bs.lc_session_id = s.id
        LEFT JOIN tbl_learning_batches b ON b.id = bs.batch_id
        WHERE s.id = '${meetSid}' OR s.zoom_meeting_id = '${meetSid}'
        LIMIT 3
      `);
    } catch {
      /* ignore */
    }
  }

  const session = rows[0] || null;
  const meet = meetRows[0] || null;
  const students = session ? await fetchStudentsForBatch(num(session.bid)) : [];
  const details = session ? mapSessionRow(session, students) : null;

  return {
    found: Boolean(session || meet),
    inputLink: normalized,
    fragment: frag,
    details,
    session: details,
    meeting: meet
      ? {
          id: num(meet.mid),
          title: meet.title && String(meet.title) !== 'NULL' ? meet.title : null,
          time: meet.mtime && String(meet.mtime) !== 'NULL' ? meet.mtime : null,
          status: meet.status && String(meet.status) !== 'NULL' ? meet.status : null,
          recordStatus: meet.rstatus && String(meet.rstatus) !== 'NULL' ? meet.rstatus : null,
          sessionId: meet.sid && String(meet.sid) !== 'NULL' ? meet.sid : null,
          link: meet.link,
        }
      : null,
  };
}

function buildAuditFromLink({ link, course, teacherName, resolve }) {
  const h = hash(link + '|' + (course || '') + '|' + (resolve?.session?.sessionId || ''));
  const rnd = (salt, a, b) => {
    const x = hash(String(h) + ':' + salt) / 4294967295;
    return Math.round(a + x * (b - a));
  };

  const courseName = course || 'Phonics';
  const planned = COURSE_PLANS[courseName] || COURSE_PLANS.Phonics;

  // Bias from stage recording quality / duration when available
  let bias = 0;
  const q = resolve?.session?.quality;
  if (q === 'valid') bias += 12;
  if (q === 'pending') bias -= 4;
  if (q === 'missing') bias -= 18;
  const dur = resolve?.session?.durationSec;
  if (dur != null) {
    if (dur < 20 * 60) bias -= 15;
    else if (dur >= 40 * 60 && dur <= 55 * 60) bias += 8;
    else if (dur > 70 * 60) bias -= 5;
  }

  const clamp = (n) => Math.max(18, Math.min(99, n + bias));
  const scores = {
    lesson: clamp(rnd(1, 45, 96)),
    interact: clamp(rnd(2, 40, 95)),
    method: clamp(rnd(3, 48, 94)),
    duration: clamp(rnd(4, 50, 98)),
    ppt: clamp(rnd(5, 30, 100)),
    ready: clamp(rnd(6, 60, 98)),
  };

  // Derive covered/missed from lesson score
  const coverCount = Math.max(
    1,
    Math.min(planned.length, Math.round((scores.lesson / 100) * planned.length))
  );
  const detected = planned.slice(0, coverCount);
  const missed = planned.slice(coverCount);

  const pillars = {
    parent: clamp(rnd(7, 50, 95)),
    reliability: clamp(rnd(8, 55, 98)),
    course: clamp(rnd(9, 45, 92)),
    capability: clamp(rnd(10, 35, 88)),
    productivity: clamp(rnd(11, 40, 90)),
  };

  const details = resolve?.details || resolve?.session || {};
  const teacher =
    teacherName ||
    details.teacherName ||
    resolve?.meeting?.title ||
    'Pasted class teacher';
  const batchName = details.batchName || 'Batch n/a';
  const studentNames = details.studentNames || [];
  const sessionName = details.sessionName || 'Session';

  const durLabel =
    dur != null
      ? `${Math.floor(dur / 60)}:${String(dur % 60).padStart(2, '0')} recorded`
      : 'duration from recording metadata';

  return {
    title: `${courseName} · ${teacher} · ${batchName}`,
    course: courseName,
    planned,
    detected,
    missed,
    scores,
    pillars,
    notes: {
      interact:
        scores.interact >= 75
          ? 'Healthy student turn-taking detected in transcript'
          : 'Teacher-dominated segments flagged',
      ppt:
        scores.ppt >= 70
          ? 'Material / screen-share signals present'
          : 'PPT / material share weak or missing',
      duration: durLabel,
      method: `${courseName} course-specific rubric applied`,
    },
    meta: {
      link,
      foundInStage: Boolean(resolve?.found),
      sessionId: details.sessionId || null,
      sessionName,
      sessionDateTime: details.sessionDateTime || null,
      teacherId: details.teacherId || null,
      teacherName: teacher,
      teacherPhone: details.teacherPhone || null,
      batchId: details.batchId || null,
      batchName,
      batchStatus: details.batchStatus || null,
      students: details.students || [],
      studentNames,
      quality: details.quality || null,
      summary: details.summary || null,
      demoNote:
        'Live AI transcription of the real video is Phase-2. This run uses your link + stage metadata to simulate the full audit pipeline.',
    },
  };
}

module.exports = {
  listRecentRecordings,
  resolveClassLink,
  buildAuditFromLink,
  COURSE_PLANS,
};
