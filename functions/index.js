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
const VALID_STUDENT_IDS = new Set(['student_es', 'student_ms']);
const RESERVED_DEMO_CODES = new Set(['DAD-2026']);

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
    if (typeof body.familyCode !== 'string' || typeof body.studentId !== 'string' || typeof body.pin !== 'string') {
      res.status(400).json({ error: 'Enter a valid Family Code, student profile, and 4-digit PIN.' });
      return;
    }

    const familyCode = body.familyCode.trim().toUpperCase();
    const studentId = body.studentId.trim();
    const pin = body.pin.trim();

    if (!FAMILY_CODE_RE.test(familyCode) || !VALID_STUDENT_IDS.has(studentId) || !PIN_RE.test(pin)) {
      res.status(400).json({ error: 'Enter a valid Family Code, student profile, and 4-digit PIN.' });
      return;
    }

    if (RESERVED_DEMO_CODES.has(familyCode)) {
      res.status(401).json({ error: 'Invalid family code or PIN.' });
      return;
    }

    const nowMs = Date.now();
    const codeBucketRef = db.collection('authRateLimits').doc(`${familyCode}_${studentId}`);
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
      const studentEntry = famData && famData.students ? famData.students[studentId] : null;
      const salt = famData && typeof famData.salt === 'string' ? famData.salt : '';
      const expectedHex = studentEntry && typeof studentEntry.pinHash === 'string' ? studentEntry.pinHash : '';

      let isValid = false;
      if (salt && expectedHex) {
        const actualHex = crypto.createHash('sha256').update(`${salt}:${pin}`, 'utf8').digest('hex');
        isValid = timingSafeHexEqual(expectedHex, actualHex);
      }

      if (!isValid) {
        res.status(401).json({ error: 'Invalid family code or PIN.' });
        return;
      }

      await releaseSuccessSlot(codeBucketRef, ipBucketRef);

      const uid = `stu:${familyCode}:${studentId}`;
      const customToken = await admin.auth().createCustomToken(uid, {
        familyCode,
        role: 'student',
        studentId
      });

      res.status(200).json({
        customToken,
        familyCode,
        studentId,
        gradeBand: String(studentEntry.gradeBand || (studentId === 'student_ms' ? 'Middle School' : 'Elementary School'))
      });
    } catch (err) {
      console.error('verifyStudentPin internal error:', err?.code || err?.name || 'unknown');
      res.status(500).json({ error: 'Authentication service temporarily unavailable.' });
    }
  }
);
