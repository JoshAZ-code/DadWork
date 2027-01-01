'use strict';

const crypto = require('crypto');
const admin = require('firebase-admin');
const { onRequest } = require('firebase-functions/v2/https');

if (!admin.apps.length) {
  admin.initializeApp();
}

const db = admin.firestore();

const FAMILY_CODE_RE = /^DAD-[A-Z0-9]{4,8}$/;
const PIN_RE = /^\d{4}$/;
const STUDENT_ID_RE = /^(student_es|student_ms|student_hs|stu_[a-z0-9]{4,16})$/;
const RESERVED_DEMO_CODES = new Set(['DAD-2026']);

const MAX_STUDENTS = 4;
const DUMMY_SALT = '0'.repeat(32);
const DUMMY_HASH_HEX = '0'.repeat(64);

const CODE_FAIL_LIMIT = 5;
const IP_FAIL_LIMIT = 20;
const WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;
const TTL_MS = 24 * 60 * 60 * 1000;

function getClientIpHash(req) {
  // On Cloud Run / Functions v2, Google's frontend appends the true client IP at the rightmost position.
  const xff = req.headers['x-forwarded-for'];
  const xffStr = Array.isArray(xff) ? xff.join(',') : String(xff || '');
  const parts = xffStr.split(',').map(s => s.trim()).filter(Boolean);
  const rawIp = (parts.length > 0 ? parts[parts.length - 1] : '') || req.ip || 'unknown';
  const salt = process.env.IP_HASH_SALT || process.env.GCLOUD_PROJECT || 'dadwork-ip-salt';
  return crypto.createHash('sha256').update(`${salt}:${rawIp}`, 'utf8').digest('hex').slice(0, 24);
}

function timingSafeHexEqual(expectedHex, actualHex) {
  if (typeof expectedHex !== 'string' || typeof actualHex !== 'string') return false;
  const aBuf = Buffer.from(expectedHex.toLowerCase(), 'utf8');
  const bBuf = Buffer.from(actualHex.toLowerCase(), 'utf8');
  if (aBuf.byteLength === 0 || aBuf.byteLength !== bBuf.byteLength) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function computeRemainingSeconds(lockedUntilMs, nowMs) {
  return Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 1000));
}

function normalizeLevel(entry, studentId) {
  if (entry && (entry.level === 'elementary' || entry.level === 'middle' || entry.level === 'high')) {
    return entry.level;
  }
  const gb = String(entry?.gradeBand || '').toLowerCase();
  if (gb.includes('high') || studentId === 'student_hs') return 'high';
  if (gb.includes('middle') || studentId === 'student_ms') return 'middle';
  return 'elementary';
}

function defaultGradeBandForLevel(level) {
  if (level === 'high') return 'High School';
  if (level === 'middle') return 'Middle School';
  return 'Elementary School';
}

async function reserveAttemptSlot(codeBucketRef, ipBucketRef, nowMs) {
  const expiresAt = admin.firestore.Timestamp.fromMillis(nowMs + TTL_MS);
  return db.runTransaction(async (tx) => {
    const [codeSnap, ipSnap] = await Promise.all([tx.get(codeBucketRef), tx.get(ipBucketRef)]);
    const c = codeSnap.exists ? codeSnap.data() : {};
    const ip = ipSnap.exists ? ipSnap.data() : {};

    if (Number(c.lockedUntilMs || 0) > nowMs) {
      return { locked: true, retryAfterSeconds: computeRemainingSeconds(c.lockedUntilMs, nowMs) };
    }
    if (Number(ip.lockedUntilMs || 0) > nowMs) {
      return { locked: true, retryAfterSeconds: computeRemainingSeconds(ip.lockedUntilMs, nowMs) };
    }

    const cWindowStart = (c.windowStartMs && nowMs - c.windowStartMs <= WINDOW_MS) ? c.windowStartMs : nowMs;
    const cCount = (cWindowStart === c.windowStartMs ? Number(c.count || 0) : 0) + 1;
    const cLockedUntil = cCount > CODE_FAIL_LIMIT ? nowMs + LOCK_MS : 0;

    const ipWindowStart = (ip.windowStartMs && nowMs - ip.windowStartMs <= WINDOW_MS) ? ip.windowStartMs : nowMs;
    const ipCount = (ipWindowStart === ip.windowStartMs ? Number(ip.count || 0) : 0) + 1;
    const ipLockedUntil = ipCount > IP_FAIL_LIMIT ? nowMs + LOCK_MS : 0;

    tx.set(codeBucketRef, {
      count: cCount,
      windowStartMs: cWindowStart,
      lockedUntilMs: cLockedUntil,
      expiresAt
    });
    tx.set(ipBucketRef, {
      count: ipCount,
      windowStartMs: ipWindowStart,
      lockedUntilMs: ipLockedUntil,
      expiresAt
    });

    const maxLock = Math.max(cLockedUntil, ipLockedUntil);
    if (maxLock > nowMs) {
      return { locked: true, retryAfterSeconds: computeRemainingSeconds(maxLock, nowMs) };
    }
    return { locked: false };
  });
}

async function releaseSuccessSlot(codeBucketRef, ipBucketRef) {
  await db.runTransaction(async (tx) => {
    const ipSnap = await tx.get(ipBucketRef);
    tx.delete(codeBucketRef);
    if (ipSnap.exists) {
      const ipData = ipSnap.data() || {};
      const nextCount = Math.max(0, Number(ipData.count || 0) - 1);
      tx.update(ipBucketRef, { count: nextCount });
    }
  }).catch(() => {});
}

exports.verifyStudentPin = onRequest(
  {
    region: 'us-central1',
    invoker: 'public',
    maxInstances: 10,
    memory: '256MiB',
    timeoutSeconds: 15,
    cors: [
      'https://joshaz-code.github.io',
      /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/
    ]
  },
  async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.set('Vary', 'Origin');

    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed.' });
      return;
    }

    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    if (typeof body.familyCode !== 'string' || typeof body.pin !== 'string') {
      res.status(400).json({ error: 'Enter a valid Family Code and 4-digit PIN.' });
      return;
    }

    const familyCode = body.familyCode.trim().toUpperCase();
    const pin = body.pin.trim();

    if (!FAMILY_CODE_RE.test(familyCode) || !PIN_RE.test(pin)) {
      res.status(400).json({ error: 'Enter a valid Family Code and 4-digit PIN.' });
      return;
    }

    if (RESERVED_DEMO_CODES.has(familyCode)) {
      res.status(401).json({ error: 'Invalid family code or PIN.' });
      return;
    }

    const nowMs = Date.now();
    const codeBucketRef = db.collection('authRateLimits').doc(familyCode);
    const ipBucketRef = db.collection('authRateLimits').doc(`ip_${getClientIpHash(req)}`);

    try {
      const slot = await reserveAttemptSlot(codeBucketRef, ipBucketRef, nowMs);
      if (slot.locked) {
        const mins = Math.max(1, Math.ceil(slot.retryAfterSeconds / 60));
        res.set('Retry-After', String(slot.retryAfterSeconds));
        res.status(429).json({
          error: `Too many failed attempts. Please wait ${mins} minute(s) and try again.`,
          retryAfterSeconds: slot.retryAfterSeconds
        });
        return;
      }

      const famSnap = await db.collection('families').doc(familyCode).get();
      const famData = famSnap.exists ? famSnap.data() : null;
      const salt = (famData && typeof famData.salt === 'string' && famData.salt) ? famData.salt : DUMMY_SALT;
      const actualHex = crypto.createHash('sha256').update(`${salt}:${pin}`, 'utf8').digest('hex');

      const rawEntries = (famData && famData.students && typeof famData.students === 'object')
        ? Object.entries(famData.students)
            .filter(([sid, v]) => STUDENT_ID_RE.test(sid) && v && typeof v === 'object')
            .slice(0, MAX_STUDENTS)
        : [];

      let matchCount = 0;
      let matchedStudentId = '';
      let matchedEntry = null;

      // Fixed 4-iteration constant-time scan across all slots (no early exit)
      for (let i = 0; i < MAX_STUDENTS; i++) {
        const pair = rawEntries[i];
        const sid = pair ? pair[0] : '';
        const entry = pair ? pair[1] : null;
        const candidateHex = (entry && typeof entry.pinHash === 'string' && /^[0-9a-f]{64}$/i.test(entry.pinHash))
          ? entry.pinHash
          : DUMMY_HASH_HEX;
        const hasValidEntry = Boolean(
          famData && typeof famData.salt === 'string' && sid && entry &&
          typeof entry.pinHash === 'string' && /^[0-9a-f]{64}$/i.test(entry.pinHash)
        );
        const hit = timingSafeHexEqual(candidateHex, actualHex);
        if (hasValidEntry && hit) {
          matchCount += 1;
          matchedStudentId = sid;
          matchedEntry = entry;
        }
      }

      if (matchCount !== 1 || !matchedStudentId || !matchedEntry) {
        res.status(401).json({ error: 'Invalid family code or PIN.' });
        return;
      }

      await releaseSuccessSlot(codeBucketRef, ipBucketRef);

      const uid = `stu:${familyCode}:${matchedStudentId}`;
      const customToken = await admin.auth().createCustomToken(uid, {
        familyCode,
        role: 'student',
        studentId: matchedStudentId
      });

      const stripCtrl = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim() : '');
      const level = normalizeLevel(matchedEntry, matchedStudentId);
      const gradeBand = (stripCtrl(matchedEntry.gradeBand) || defaultGradeBandForLevel(level)).slice(0, 40);
      const nickname = stripCtrl(matchedEntry.nickname).slice(0, 24);
      const avatarEmoji = stripCtrl(matchedEntry.avatarEmoji).slice(0, 16);
      const interests = Array.isArray(matchedEntry.interests)
        ? matchedEntry.interests.slice(0, 5).map(t => stripCtrl(t).slice(0, 32)).filter(Boolean)
        : [];

      res.status(200).json({
        customToken,
        familyCode,
        studentId: matchedStudentId,
        gradeBand,
        level,
        nickname,
        avatarEmoji,
        interests
      });
    } catch (err) {
      console.error('verifyStudentPin internal error:', err?.code || err?.name || 'unknown');
      res.status(500).json({ error: 'Authentication service temporarily unavailable.' });
    }
  }
);
