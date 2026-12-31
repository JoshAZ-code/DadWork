// DadWork App - Complete Self-Contained Bundle
// Includes: Multi-Page Packet Tray, Video Scans, Visual Biological Diagram Labeling Engine & Cross-Device Sharing

(function() {
  'use strict';

  // ==========================================
  // 0. SECURITY, SANITIZATION & PROFILE HELPERS (ADR-001 / ADR-002)
  // ==========================================
  const STORAGE_KEY_PROFILE_NAMES = 'dadwork_profile_names';
  const DEFAULT_PROFILE_NAMES = {
    student_ms: 'Middle School Student',
    student_es: 'Elementary Student'
  };

  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/`/g, '&#96;');
  }

  function sanitizeImageSrc(uri) {
    if (!uri || typeof uri !== 'string') return '';
    const trimmed = uri.trim();
    if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
      return trimmed;
    }
    if (/^(?:\.\/)?[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.(?:png|jpg|jpeg|webp|gif)$/i.test(trimmed)) {
      return trimmed;
    }
    return '';
  }

  function sanitizeDownloadUri(uri) {
    if (!uri || typeof uri !== 'string') return '';
    const trimmed = uri.trim();
    if (/^blob:(https?:\/\/[A-Za-z0-9.-]+(?::\d+)?|null)\/[A-Za-z0-9-]+$/i.test(trimmed)) return trimmed;
    if (/^data:(application\/pdf|video\/(mp4|webm|quicktime)|text\/plain);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
      return trimmed;
    }
    return '';
  }

  function sanitizeErrorMessage(msg) {
    const raw = msg ? String(msg) : 'Unexpected error occurred.';
    return raw
      .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
      .replace(/([?&](?:key|apiKey|id_token|refresh_token|idToken|refreshToken|customToken|token|pin)=)[^&\s]+/gi, '$1[REDACTED]')
      .replace(/\b((?:id_token|refresh_token|idToken|refreshToken|customToken|pin)\s*=\s*)[^&\s"']+/gi, '$1[REDACTED]')
      .replace(/(Bearer\s+)[A-Za-z0-9._+/=-]+/gi, '$1[REDACTED_TOKEN]')
      .replace(/(["']?(?:idToken|refreshToken|customToken|id_token|refresh_token|pin)["']?\s*:\s*["']?)[^"',}\s]+(["']?)/gi, '$1[REDACTED]$2')
      .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/g, '[REDACTED_JWT]')
      .slice(0, 240);
  }

  function sanitizePiiText(text) {
    if (!text || typeof text !== 'string') return '';
    return text
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL]')
      .replace(/\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g, '[PHONE]')
      .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[REDACTED_ID]');
  }

  function normalizeStudentId(id) {
    if (id === 'student_ms') return 'student_ms';
    if (id === 'student_es') return 'student_es';
    return 'student_es';
  }

  function getProfileDisplayName(studentId) {
    const norm = normalizeStudentId(studentId);
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_PROFILE_NAMES) || '{}');
      const custom = saved && typeof saved[norm] === 'string' ? saved[norm].trim() : '';
      if (custom) return custom.slice(0, 24);
    } catch (e) {}
    return DEFAULT_PROFILE_NAMES[norm];
  }

  function setProfileDisplayName(studentId, name) {
    const norm = normalizeStudentId(studentId);
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_PROFILE_NAMES) || '{}');
      const clean = (name || '').trim().slice(0, 24);
      if (clean) {
        saved[norm] = clean;
      } else {
        delete saved[norm];
      }
      localStorage.setItem(STORAGE_KEY_PROFILE_NAMES, JSON.stringify(saved));
    } catch (e) {}
  }

  function sanitizeAttemptsList(rawAttempts) {
    if (!Array.isArray(rawAttempts)) return [];
    return rawAttempts.slice(0, 50).map((att, idx) => ({
      attemptNumber: Number(att?.attemptNumber) || (idx + 1),
      timestamp: String(att?.timestamp || new Date().toISOString()),
      score: Number(att?.score) || 0,
      total: Number(att?.total) || 1,
      percentage: Math.min(100, Math.max(0, Number(att?.percentage) || 0)),
      timeSeconds: Math.max(0, Number(att?.timeSeconds) || 0),
      pacingVerdict: ['thoughtful', 'tooFast', 'steady'].includes(att?.pacingVerdict) ? att.pacingVerdict : 'steady',
      dadFeedback: String(att?.dadFeedback || '')
    }));
  }

  function sanitizeUnitObject(raw, fallbackStudentId = 'student_es', stripMedia = false) {
    if (!raw || typeof raw !== 'object') return null;
    const studentId = normalizeStudentId(raw.studentId || fallbackStudentId);
    const rawId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `unit_${studentId}_${Date.now()}`;
    const safeId = rawId
      .replace(/[^A-Za-z0-9_-]/g, '_')
      .slice(0, 120);

    const diagramType = (raw.diagramType === 'insect' || raw.diagramType === 'flower') ? raw.diagramType : null;
    const sg = raw.studyGuide && typeof raw.studyGuide === 'object' ? raw.studyGuide : {};
    const keyRules = Array.isArray(sg.keyRules) ? sg.keyRules.slice(0, 12).map(r => String(r || '')) : [];

    const memorizationItems = Array.isArray(raw.memorizationItems)
      ? raw.memorizationItems.slice(0, 20).map(item => ({
          term: String(item?.term || ''),
          definition: String(item?.definition || ''),
          type: item?.type === 'spelling' ? 'spelling' : 'flashcard'
        }))
      : [];

    const quizQuestions = Array.isArray(raw.quizQuestions)
      ? raw.quizQuestions.slice(0, 10).map((q, idx) => ({
          id: String(q?.id || `q${idx + 1}`).replace(/[^A-Za-z0-9_-]/g, ''),
          type: q?.type === 'text' ? 'text' : 'multiple-choice',
          diagramType: (q?.diagramType === 'insect' || q?.diagramType === 'flower') ? q.diagramType : undefined,
          activeMarker: typeof q?.activeMarker === 'string' ? q.activeMarker.replace(/[^A-E]/g, '').slice(0, 1) : undefined,
          question: String(q?.question || ''),
          options: Array.isArray(q?.options) ? q.options.slice(0, 6).map(o => String(o || '')) : [],
          correctIndex: Number.isInteger(q?.correctIndex) ? q.correctIndex : 0,
          wordToSpell: q?.wordToSpell ? String(q.wordToSpell) : undefined,
          explanation: String(q?.explanation || '')
        }))
      : [];

    const attempts = sanitizeAttemptsList(raw.attempts);

    let sourcePages = [];
    let sourcePhotoUrl = null;
    if (!stripMedia && Array.isArray(raw.sourcePages)) {
      sourcePages = raw.sourcePages.slice(0, 15).map((p, idx) => {
        if (typeof p === 'string') {
          const safe = sanitizeImageSrc(p);
          return safe || null;
        }
        if (p && typeof p === 'object') {
          const safeImg = sanitizeImageSrc(p.data || '');
          const opaqueLabel = p.isPdf ? `PDF Document ${idx + 1}` : p.isDocx || p.isDoc ? `Word Document ${idx + 1}` : p.isVideo ? `Video Scan ${idx + 1}` : p.isTxt ? `Text File ${idx + 1}` : `Page ${idx + 1}`;
          return {
            data: safeImg,
            name: opaqueLabel,
            mimeType: safeImg ? 'image/jpeg' : String(p.mimeType || ''),
            sizeFormatted: String(p.sizeFormatted || ''),
            isPdf: !!p.isPdf,
            isDocx: !!p.isDocx,
            isDoc: !!p.isDoc,
            isTxt: !!p.isTxt,
            isVideo: !!p.isVideo,
            textPreview: sanitizePiiText(String(p.textPreview || '')).slice(0, 180)
          };
        }
        return null;
      }).filter(Boolean);
      sourcePhotoUrl = sanitizeImageSrc(raw.sourcePhotoUrl || '') || (sourcePages[0]?.data || (typeof sourcePages[0] === 'string' ? sourcePages[0] : null)) || null;
    }

    return {
      id: safeId,
      studentId,
      title: sanitizePiiText(String(raw.title || 'Study Unit')).trim().slice(0, 140) || 'Study Unit',
      subject: String(raw.subject || 'General Studies').slice(0, 60),
      gradeLevel: sanitizePiiText(String(raw.gradeLevel || '')).trim().slice(0, 40),
      status: (raw.status === undefined || raw.status === null || raw.status === '')
        ? 'published'
        : (raw.status === 'published' ? 'published' : 'draft'),
      notes: String(raw.notes || '').slice(0, 500),
      diagramType,
      dateAdded: String(raw.dateAdded || new Date().toISOString().split('T')[0]).slice(0, 20),
      sourcePhotoUrl,
      sourcePages,
      studyGuide: {
        summary: String(sg.summary || ''),
        keyRules,
        dadExample: String(sg.dadExample || '')
      },
      memorizationItems,
      quizQuestions,
      attempts
    };
  }

  // Global error safety shield
  window.addEventListener('error', function(e) {
    console.error('DadWork Runtime Error:', sanitizeErrorMessage(e?.message || 'Error'));
    const main = document.getElementById('app-main');
    if (main && !main.innerHTML.trim()) {
      main.innerHTML = `
        <div style="max-width: 500px; margin: 40px auto; padding: 24px; background: #fff1f2; border: 2px solid #fecdd3; border-radius: 16px; font-family: sans-serif; text-align: center;">
          <h3 style="color: #9f1239; margin-bottom: 8px;">DadWork App Notice</h3>
          <p style="color: #4c0519; font-size: 14px; margin-bottom: 16px;">${escapeHtml(sanitizeErrorMessage(e?.message || 'Error initializing app'))}</p>
          <button type="button" data-action="reset-reload" style="padding: 8px 16px; background: #e11d48; color: white; border: none; border-radius: 8px; font-weight: bold; cursor: pointer;">
            Reset Local Data &amp; Reload
          </button>
        </div>
      `;
    }
  });

  // ==========================================
  // 0B. AUTH ADAPTER & CRYPTO HELPERS (ADR-003)
  // ==========================================
  const STORAGE_KEY_SESSION = 'dadwork_auth_session_v1';
  const STORAGE_KEY_FAMILY = 'dadwork_family_account_v1';
  const STORAGE_KEY_FIREBASE_TOKENS = 'dadwork_firebase_tokens_v1';
  const STORAGE_KEY_THROTTLE = 'dadwork_auth_throttle_v1';
  const STORAGE_KEY_DEEP_LINK = 'dadwork_pending_deep_link_unit_v1';

  function generateRandomHex(byteLen = 16) {
    if (!window.crypto || !window.crypto.getRandomValues) {
      throw new Error('Secure Web Crypto API is required.');
    }
    const bytes = new Uint8Array(byteLen);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  }

  function generateFamilyCode() {
    if (!window.crypto || !window.crypto.getRandomValues) {
      throw new Error('Secure Web Crypto API is required.');
    }
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = new Uint8Array(6);
    window.crypto.getRandomValues(bytes);
    const suffix = Array.from(bytes, b => chars[b % chars.length]).join('');
    return `DAD-${suffix}`;
  }

  async function sha256SaltedHex(salt, secret) {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error('Web Crypto subtle digest is unavailable in this browser context.');
    }
    const encoder = new TextEncoder();
    const data = encoder.encode(`${salt}:${secret}`);
    const digest = await window.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  }

  function constantTimeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
      diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return diff === 0;
  }

  function maskEmail(email) {
    const clean = String(email || '').trim();
    const parts = clean.split('@');
    if (parts.length !== 2) return 'parent@family';
    const local = parts[0];
    const shown = local.length > 2 ? `${local.slice(0, 2)}***` : `${local.slice(0, 1)}***`;
    return `${shown}@${parts[1]}`;
  }

  function checkAuthThrottle(key) {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY_THROTTLE) || '{}');
      const rec = raw[key];
      if (rec && rec.lockedUntil && Date.now() < rec.lockedUntil) {
        const secs = Math.ceil((rec.lockedUntil - Date.now()) / 1000);
        throw new Error(`Too many failed attempts. Please wait ${secs}s and try again.`);
      }
    } catch (e) {
      if (e.message && e.message.startsWith('Too many failed attempts')) throw e;
    }
  }

  function recordAuthFailure(key) {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY_THROTTLE) || '{}');
      const rec = raw[key] || { count: 0, lockedUntil: 0 };
      rec.count += 1;
      if (rec.count >= 5) {
        rec.lockedUntil = Date.now() + 30000;
        rec.count = 0;
      }
      raw[key] = rec;
      localStorage.setItem(STORAGE_KEY_THROTTLE, JSON.stringify(raw));
    } catch (e) {}
  }

  function clearAuthFailure(key) {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY_THROTTLE) || '{}');
      delete raw[key];
      localStorage.setItem(STORAGE_KEY_THROTTLE, JSON.stringify(raw));
    } catch (e) {}
  }

  const FirebaseAuthAdapter = {
    _refreshPromise: null,

    getConfig() {
      const cfg = window.DADWORK_FIREBASE_CONFIG;
      if (!cfg || typeof cfg !== 'object') return null;
      if (cfg.private_key || cfg.privateKey || cfg.client_email || cfg.private_key_id || cfg.type === 'service_account') {
        return null;
      }
      const apiKey = typeof cfg.apiKey === 'string' ? cfg.apiKey.trim() : '';
      const projectId = typeof cfg.projectId === 'string' ? cfg.projectId.trim() : '';
      if (!apiKey || !projectId) return null;
      if (/REPLACE_ME|^<[^>]+>$/i.test(apiKey) || /REPLACE_ME|^<[^>]+>$/i.test(projectId)) return null;
      const authDomain = String(cfg.authDomain || `${projectId}.firebaseapp.com`).trim();
      const appId = String(cfg.appId || '').trim();
      const rawStrings = [apiKey, projectId, authDomain, appId];
      if (rawStrings.some(v => /BEGIN\s+(?:RSA\s+)?PRIVATE\s+KEY|"private_key"|"client_email"|"service_account"|gserviceaccount\.com/i.test(v))) {
        return null;
      }
      const verifyStudentPinUrl = typeof cfg.verifyStudentPinUrl === 'string' ? cfg.verifyStudentPinUrl.trim() : '';
      return { apiKey, authDomain, projectId, appId, verifyStudentPinUrl };
    },

    getVerifyStudentPinUrl() {
      const cfg = this.getConfig();
      if (!cfg) throw new Error('Firebase config not set.');
      if (cfg.verifyStudentPinUrl) {
        try {
          const parsed = new URL(cfg.verifyStudentPinUrl);
          if (
            parsed.protocol === 'https:' &&
            !parsed.username &&
            !parsed.password &&
            !parsed.search &&
            !parsed.hash &&
            /\.(cloudfunctions\.net|run\.app)$/i.test(parsed.hostname)
          ) {
            return parsed.toString();
          }
        } catch (e) {}
      }
      return `https://us-central1-${encodeURIComponent(cfg.projectId)}.cloudfunctions.net/verifyStudentPin`;
    },

    getTokens() {
      try {
        const raw = JSON.parse(sessionStorage.getItem(STORAGE_KEY_FIREBASE_TOKENS) || 'null');
        if (raw && typeof raw.idToken === 'string' && typeof raw.refreshToken === 'string' && raw.refreshToken) {
          return raw;
        }
      } catch (e) {}
      return null;
    },

    saveTokens({ uid, idToken, refreshToken, expiresIn }) {
      const ttlMs = (Number(expiresIn) || 3600) * 1000;
      const tokens = {
        uid: String(uid || ''),
        idToken: String(idToken || ''),
        refreshToken: String(refreshToken || ''),
        expiresAt: Date.now() + ttlMs - 60000
      };
      try {
        sessionStorage.setItem(STORAGE_KEY_FIREBASE_TOKENS, JSON.stringify(tokens));
      } catch (e) {}
      return tokens;
    },

    clearTokens() {
      try {
        sessionStorage.removeItem(STORAGE_KEY_FIREBASE_TOKENS);
      } catch (e) {}
    },

    async signUpParent(email, password) {
      const cfg = this.getConfig();
      if (!cfg) throw new Error('Firebase config not set.');
      const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(cfg.apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(sanitizeErrorMessage(data?.error?.message || 'Firebase Sign Up failed.'));
      this.saveTokens({
        uid: data.localId,
        idToken: data.idToken,
        refreshToken: data.refreshToken,
        expiresIn: data.expiresIn
      });
      return {
        uid: data.localId,
        email: data.email || email,
        idToken: data.idToken,
        refreshToken: data.refreshToken,
        expiresIn: data.expiresIn
      };
    },

    async signInParent(email, password) {
      const cfg = this.getConfig();
      if (!cfg) throw new Error('Firebase config not set.');
      const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(cfg.apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(sanitizeErrorMessage(data?.error?.message || 'Firebase Sign In failed.'));
      this.saveTokens({
        uid: data.localId,
        idToken: data.idToken,
        refreshToken: data.refreshToken,
        expiresIn: data.expiresIn
      });
      return {
        uid: data.localId,
        email: data.email || email,
        idToken: data.idToken,
        refreshToken: data.refreshToken,
        expiresIn: data.expiresIn
      };
    },

    async signInStudentWithCloudFunction({ familyCode, studentId, pin }) {
      const cfg = this.getConfig();
      if (!cfg) throw new Error('Firebase config not set.');
      const fnRes = await fetch(this.getVerifyStudentPinUrl(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ familyCode, studentId, pin })
      });
      const fnData = await fnRes.json().catch(() => ({}));
      if (!fnRes.ok || !fnData.customToken) {
        throw new Error(sanitizeErrorMessage(fnData?.error || 'Invalid family code or PIN.'));
      }

      const authRes = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(cfg.apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: fnData.customToken, returnSecureToken: true })
      });
      const authData = await authRes.json().catch(() => ({}));
      if (!authRes.ok || !authData.idToken || !authData.refreshToken) {
        throw new Error(sanitizeErrorMessage(authData?.error?.message || 'Student sign-in failed.'));
      }

      this.saveTokens({
        uid: authData.localId || `stu:${familyCode}:${studentId}`,
        idToken: authData.idToken,
        refreshToken: authData.refreshToken,
        expiresIn: authData.expiresIn
      });

      return {
        uid: authData.localId || `stu:${familyCode}:${studentId}`,
        familyCode: fnData.familyCode || familyCode,
        studentId: fnData.studentId || studentId,
        idToken: authData.idToken,
        refreshToken: authData.refreshToken,
        expiresIn: authData.expiresIn
      };
    },

    async refreshIdToken() {
      if (this._refreshPromise) return this._refreshPromise;
      this._refreshPromise = (async () => {
        const cfg = this.getConfig();
        const tokens = this.getTokens();
        if (!cfg || !tokens?.refreshToken) {
          throw new Error('Session expired. Please sign in again.');
        }
        const body = `grant_type=refresh_token&refresh_token=${encodeURIComponent(tokens.refreshToken)}`;
        const res = await fetch(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(cfg.apiKey)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.id_token) {
          if (res.status === 400 || res.status === 401) {
            this.clearTokens();
            localStorage.removeItem(STORAGE_KEY_SESSION);
          }
          throw new Error('Session expired. Please sign in again.');
        }
        const updated = this.saveTokens({
          uid: data.user_id || tokens.uid,
          idToken: data.id_token,
          refreshToken: data.refresh_token || tokens.refreshToken,
          expiresIn: data.expires_in
        });
        return updated.idToken;
      })();
      try {
        return await this._refreshPromise;
      } finally {
        this._refreshPromise = null;
      }
    },

    async getValidIdToken() {
      const tokens = this.getTokens();
      if (!tokens) throw new Error('Session expired. Please sign in again.');
      if (tokens.idToken && Date.now() < Number(tokens.expiresAt || 0)) {
        return tokens.idToken;
      }
      return this.refreshIdToken();
    }
  };

  const FirestoreSyncClient = {
    getBaseUrl(cfg) {
      return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/(default)/documents`;
    },

    toFirestoreValue(val) {
      if (val === null || val === undefined) return { nullValue: null };
      if (typeof val === 'boolean') return { booleanValue: val };
      if (typeof val === 'number') {
        if (!Number.isFinite(val)) return { nullValue: null };
        if (Number.isInteger(val) && Math.abs(val) <= 9007199254740991) {
          return { integerValue: String(val) };
        }
        return { doubleValue: val };
      }
      if (typeof val === 'string') return { stringValue: val };
      if (Array.isArray(val)) {
        return { arrayValue: { values: val.map(item => this.toFirestoreValue(item)) } };
      }
      if (typeof val === 'object') {
        return { mapValue: { fields: this.toFirestoreFields(val) } };
      }
      return { stringValue: String(val) };
    },

    toFirestoreFields(obj) {
      const fields = {};
      if (!obj || typeof obj !== 'object') return fields;
      Object.keys(obj).forEach((k) => {
        if (obj[k] !== undefined) {
          fields[k] = this.toFirestoreValue(obj[k]);
        }
      });
      return fields;
    },

    fromFirestoreValue(field) {
      if (!field || typeof field !== 'object') return null;
      if ('nullValue' in field) return null;
      if ('booleanValue' in field) return !!field.booleanValue;
      if ('integerValue' in field) return Number(field.integerValue);
      if ('doubleValue' in field) return Number(field.doubleValue);
      if ('stringValue' in field) return String(field.stringValue);
      if ('timestampValue' in field) return String(field.timestampValue);
      if ('arrayValue' in field) {
        const vals = Array.isArray(field.arrayValue?.values) ? field.arrayValue.values : [];
        return vals.map(v => this.fromFirestoreValue(v));
      }
      if ('mapValue' in field) {
        const out = {};
        const f = field.mapValue?.fields || {};
        Object.keys(f).forEach((k) => {
          out[k] = this.fromFirestoreValue(f[k]);
        });
        return out;
      }
      return null;
    },

    fromFirestoreDoc(doc) {
      if (!doc || !doc.fields) return null;
      const out = {};
      Object.keys(doc.fields).forEach((k) => {
        out[k] = this.fromFirestoreValue(doc.fields[k]);
      });
      if (!out.id && typeof doc.name === 'string') {
        out.id = doc.name.split('/').pop();
      }
      return out;
    },

    async request(path, options = {}, idToken = null) {
      const cfg = FirebaseAuthAdapter.getConfig();
      if (!cfg) throw new Error('Firebase config unavailable.');
      if (!idToken || typeof idToken !== 'string') {
        throw new Error('Session expired. Please sign in again.');
      }
      const headers = {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
        'Authorization': `Bearer ${idToken}`
      };
      const url = `${this.getBaseUrl(cfg)}${path}`;
      const res = await fetch(url, { ...options, headers });
      return res;
    },

    prepareUnitForFirestore(unit) {
      const normStudent = normalizeStudentId(unit?.studentId);
      let prepared = sanitizeUnitObject(unit, normStudent, false);
      if (!prepared) return null;
      try {
        const byteLen = new TextEncoder().encode(JSON.stringify(prepared)).length;
        if (byteLen > 204800) {
          prepared = sanitizeUnitObject(unit, normStudent, true);
        }
      } catch (e) {
        prepared = sanitizeUnitObject(unit, normStudent, true);
      }
      if (!prepared) return null;
      prepared.updatedAt = new Date().toISOString();
      return prepared;
    },

    async getFamily(familyCode, idToken) {
      const cleanCode = String(familyCode || '').trim().toUpperCase();
      if (!/^DAD-[A-Z0-9]{4,8}$/.test(cleanCode)) return null;
      const res = await this.request(`/families/${encodeURIComponent(cleanCode)}`, { method: 'GET' }, idToken);
      if (res.status === 404) return null;
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(sanitizeErrorMessage(data?.error?.message || 'Failed to look up Family Code.'));
      return this.fromFirestoreDoc(data);
    },

    async findFamilyByOwnerUid(uid, idToken) {
      if (!uid || !idToken) return null;
      const res = await this.request(':runQuery', {
        method: 'POST',
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'families' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'ownerUid' },
                op: 'EQUAL',
                value: { stringValue: String(uid) }
              }
            },
            limit: 1
          }
        })
      }, idToken);
      const rows = await res.json().catch(() => []);
      if (!res.ok) throw new Error(sanitizeErrorMessage(rows?.error?.message || 'Failed to query family record.'));
      if (!Array.isArray(rows)) return null;
      const hit = rows.find(r => r && r.document);
      return hit ? this.fromFirestoreDoc(hit.document) : null;
    },

    async createFamily(familyDoc, idToken) {
      const res = await this.request(
        `/families/${encodeURIComponent(familyDoc.familyCode)}?currentDocument.exists=false`,
        {
          method: 'PATCH',
          body: JSON.stringify({ fields: this.toFirestoreFields(familyDoc) })
        },
        idToken
      );
      if (res.status === 409) {
        const err = new Error('Family code collision');
        err.status = 409;
        throw err;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(sanitizeErrorMessage(data?.error?.message || 'Failed to create cloud family record.'));
      return this.fromFirestoreDoc(data);
    },

    async updateFamilyStudents(familyCode, students, idToken) {
      const res = await this.request(
        `/families/${encodeURIComponent(familyCode)}?updateMask.fieldPaths=students&updateMask.fieldPaths=updatedAt`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            fields: this.toFirestoreFields({
              students,
              updatedAt: new Date().toISOString()
            })
          })
        },
        idToken
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(sanitizeErrorMessage(data?.error?.message || 'Failed to update student PINs in cloud.'));
      return true;
    },

    async fetchAllUnits(familyCode, idToken) {
      const res = await this.request(
        `/families/${encodeURIComponent(familyCode)}/units?pageSize=100`,
        { method: 'GET' },
        idToken
      );
      if (res.status === 404) return [];
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(sanitizeErrorMessage(data?.error?.message || 'Failed to fetch family units.'));
      const docs = Array.isArray(data.documents) ? data.documents : [];
      return docs
        .map(d => this.fromFirestoreDoc(d))
        .filter(Boolean)
        .map(u => sanitizeUnitObject(u, normalizeStudentId(u.studentId), false))
        .filter(Boolean);
    },

    async fetchUnitsForStudent(familyCode, studentId, idToken) {
      const normId = normalizeStudentId(studentId);
      const res = await this.request(
        `/families/${encodeURIComponent(familyCode)}:runQuery`,
        {
          method: 'POST',
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId: 'units' }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'studentId' },
                  op: 'EQUAL',
                  value: { stringValue: normId }
                }
              },
              limit: 100
            }
          })
        },
        idToken
      );
      if (res.status === 404) return [];
      const rows = await res.json().catch(() => []);
      if (!res.ok) throw new Error(sanitizeErrorMessage(rows?.error?.message || 'Failed to fetch student units.'));
      if (!Array.isArray(rows)) return [];
      return rows
        .filter(r => r && r.document)
        .map(r => this.fromFirestoreDoc(r.document))
        .filter(Boolean)
        .map(u => sanitizeUnitObject(u, normId, false))
        .filter(u => u && u.studentId === normId);
    },

    async upsertUnit(familyCode, unit, idToken) {
      const prepared = this.prepareUnitForFirestore(unit);
      if (!prepared) return null;
      const res = await this.request(
        `/families/${encodeURIComponent(familyCode)}/units/${encodeURIComponent(prepared.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ fields: this.toFirestoreFields(prepared) })
        },
        idToken
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(sanitizeErrorMessage(data?.error?.message || 'Failed to save unit to cloud.'));
      return this.fromFirestoreDoc(data);
    },

    async deleteUnit(familyCode, unitId, idToken) {
      const res = await this.request(
        `/families/${encodeURIComponent(familyCode)}/units/${encodeURIComponent(unitId)}`,
        { method: 'DELETE' },
        idToken
      );
      if (res.status === 404) return true;
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(sanitizeErrorMessage(data?.error?.message || 'Failed to delete unit from cloud.'));
      }
      return true;
    },

    mergeAttempts(localAttempts, remoteAttempts) {
      const combined = [];
      const seen = new Set();
      [...sanitizeAttemptsList(remoteAttempts), ...sanitizeAttemptsList(localAttempts)]
        .forEach((att) => {
          if (!att || typeof att !== 'object') return;
          const key = `${att.timestamp || ''}|${att.attemptNumber ?? ''}|${att.score ?? ''}`;
          if (seen.has(key)) return;
          seen.add(key);
          combined.push(att);
        });
      combined.sort((a, b) => {
        const ta = Date.parse(a.timestamp || '') || 0;
        const tb = Date.parse(b.timestamp || '') || 0;
        if (ta !== tb) return ta - tb;
        return Number(a.attemptNumber || 0) - Number(b.attemptNumber || 0);
      });
      return combined.slice(-50);
    },

    async syncUnitAttempts(familyCode, unit, idToken = null) {
      if (!familyCode || !unit?.id) return { ok: false, skipped: true };
      const getRes = await this.request(
        `/families/${encodeURIComponent(familyCode)}/units/${encodeURIComponent(unit.id)}`,
        { method: 'GET' },
        idToken
      );
      if (getRes.status === 404) return { ok: false, skipped: true };
      let remoteAttempts = [];
      if (getRes.ok) {
        const rawRemoteDoc = this.fromFirestoreDoc(await getRes.json().catch(() => ({})));
        const sanitizedRemote = rawRemoteDoc
          ? sanitizeUnitObject(rawRemoteDoc, normalizeStudentId(rawRemoteDoc.studentId || unit.studentId), true)
          : null;
        remoteAttempts = Array.isArray(sanitizedRemote?.attempts) ? sanitizedRemote.attempts : [];
      }
      const mergedAttempts = this.mergeAttempts(unit.attempts, remoteAttempts);
      const patchRes = await this.request(
        `/families/${encodeURIComponent(familyCode)}/units/${encodeURIComponent(unit.id)}?updateMask.fieldPaths=attempts&updateMask.fieldPaths=updatedAt`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            fields: this.toFirestoreFields({
              attempts: mergedAttempts,
              updatedAt: new Date().toISOString()
            })
          })
        },
        idToken
      );
      if (!patchRes.ok) {
        const data = await patchRes.json().catch(() => ({}));
        throw new Error(sanitizeErrorMessage(data?.error?.message || 'Failed to sync quiz attempt.'));
      }
      return { ok: true, attempts: mergedAttempts };
    }
  };

  const LocalDemoAuthProvider = {
    getFamilyAccount() {
      try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEY_FAMILY) || 'null');
        if (raw && raw.familyCode && raw.students) return raw;
      } catch (e) {}
      return null;
    },

    saveFamilyAccount(acct) {
      localStorage.setItem(STORAGE_KEY_FAMILY, JSON.stringify(acct));
    },

    async signUpParent({ email, password, confirmAdult, esName, msName, esPin, msPin }) {
      if (!confirmAdult) throw new Error('Please confirm you are a parent or legal guardian (18+).');
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        throw new Error('Please enter a valid parent email address.');
      }
      if (!password || String(password).length < 8) {
        throw new Error('Parent password must be at least 8 characters.');
      }
      const cleanEsPin = String(esPin || '1111').trim();
      const cleanMsPin = String(msPin || '2222').trim();
      if (!/^\d{4}$/.test(cleanEsPin) || !/^\d{4}$/.test(cleanMsPin)) {
        throw new Error('Student PINs must each be exactly 4 digits.');
      }

      const salt = generateRandomHex(16);
      const esPinHash = await sha256SaltedHex(salt, cleanEsPin);
      const msPinHash = await sha256SaltedHex(salt, cleanMsPin);
      let familyCode = generateFamilyCode();

      const fbConfig = FirebaseAuthAdapter.getConfig();
      let provider = 'local';
      let uid = '';
      const nowIso = new Date().toISOString();
      const studentsMap = {
        student_es: { pinHash: esPinHash, gradeBand: 'Elementary School' },
        student_ms: { pinHash: msPinHash, gradeBand: 'Middle School' }
      };

      if (fbConfig) {
        const fbRes = await FirebaseAuthAdapter.signUpParent(cleanEmail, password);
        provider = 'firebase';
        uid = fbRes.uid || '';
        let created = false;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            await FirestoreSyncClient.createFamily({
              ownerUid: uid,
              familyCode,
              salt,
              emailMasked: maskEmail(cleanEmail),
              students: studentsMap,
              createdAt: nowIso,
              updatedAt: nowIso
            }, fbRes.idToken);
            created = true;
            break;
          } catch (err) {
            if (err?.status === 409 && attempt < 2) {
              familyCode = generateFamilyCode();
              continue;
            }
            throw err;
          }
        }
        if (created) {
          await Promise.allSettled(
            INITIAL_UNITS.map(u => FirestoreSyncClient.upsertUnit(familyCode, u, fbRes.idToken))
          );
        }
      }

      const family = {
        familyCode,
        salt,
        emailMasked: maskEmail(cleanEmail),
        provider,
        students: studentsMap,
        createdAt: nowIso
      };
      if (provider === 'local') {
        family.emailHash = await sha256SaltedHex(salt, cleanEmail);
        family.passwordHash = await sha256SaltedHex(salt, password);
      }
      this.saveFamilyAccount(family);

      if (esName && esName.trim()) setProfileDisplayName('student_es', esName.trim());
      if (msName && msName.trim()) setProfileDisplayName('student_ms', msName.trim());

      const session = {
        version: 1,
        role: 'parent',
        studentId: 'student_es',
        familyCode,
        provider,
        uid,
        emailMasked: family.emailMasked,
        createdAt: nowIso
      };
      localStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(session));
      return session;
    },

    async signInParent({ email, password }) {
      checkAuthThrottle('parent');
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!cleanEmail || !password) {
        throw new Error('Please enter your parent email and password.');
      }

      const fbConfig = FirebaseAuthAdapter.getConfig();
      const localFamily = this.getFamilyAccount();

      if (localFamily && localFamily.provider === 'local' && localFamily.familyCode === 'DAD-2026' && cleanEmail === 'parent@dadwork.test') {
        const emailHash = await sha256SaltedHex(localFamily.salt, cleanEmail);
        const passwordHash = await sha256SaltedHex(localFamily.salt, password);
        if (!constantTimeEqual(emailHash, localFamily.emailHash) || !constantTimeEqual(passwordHash, localFamily.passwordHash)) {
          recordAuthFailure('parent');
          throw new Error('Invalid parent email or password.');
        }
        clearAuthFailure('parent');
        const session = {
          version: 1,
          role: 'parent',
          studentId: 'student_es',
          familyCode: localFamily.familyCode,
          provider: 'local',
          uid: '',
          emailMasked: localFamily.emailMasked,
          createdAt: new Date().toISOString()
        };
        localStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(session));
        return session;
      }

      if (fbConfig) {
        try {
          const fbRes = await FirebaseAuthAdapter.signInParent(cleanEmail, password);
          clearAuthFailure('parent');
          let remoteFamily = await FirestoreSyncClient.findFamilyByOwnerUid(fbRes.uid, fbRes.idToken).catch(() => null);
          const nowIso = new Date().toISOString();

          if (!remoteFamily) {
            const salt = localFamily?.salt || generateRandomHex(16);
            const studentsMap = localFamily?.students || {
              student_es: { pinHash: await sha256SaltedHex(salt, '1111'), gradeBand: 'Elementary School' },
              student_ms: { pinHash: await sha256SaltedHex(salt, '2222'), gradeBand: 'Middle School' }
            };
            let familyCode = (localFamily?.familyCode && /^DAD-[A-Z0-9]{4,8}$/.test(localFamily.familyCode) && localFamily.familyCode !== 'DAD-2026')
              ? localFamily.familyCode
              : generateFamilyCode();

            for (let attempt = 0; attempt < 3; attempt++) {
              try {
                remoteFamily = await FirestoreSyncClient.createFamily({
                  ownerUid: fbRes.uid,
                  familyCode,
                  salt,
                  emailMasked: maskEmail(fbRes.email),
                  students: studentsMap,
                  createdAt: nowIso,
                  updatedAt: nowIso
                }, fbRes.idToken);
                await Promise.allSettled(
                  INITIAL_UNITS.map(u => FirestoreSyncClient.upsertUnit(familyCode, u, fbRes.idToken))
                );
                break;
              } catch (err) {
                if (err?.status === 409 && attempt < 2) {
                  familyCode = generateFamilyCode();
                  continue;
                }
                throw err;
              }
            }
          }

          const familyCode = remoteFamily?.familyCode || localFamily?.familyCode || generateFamilyCode();
          if (remoteFamily) {
            this.saveFamilyAccount({
              familyCode,
              salt: remoteFamily.salt,
              emailMasked: remoteFamily.emailMasked || maskEmail(fbRes.email),
              provider: 'firebase',
              students: remoteFamily.students,
              createdAt: remoteFamily.createdAt || nowIso
            });
          }

          const session = {
            version: 1,
            role: 'parent',
            studentId: 'student_es',
            familyCode,
            provider: 'firebase',
            uid: fbRes.uid || '',
            emailMasked: maskEmail(fbRes.email),
            createdAt: nowIso
          };
          localStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(session));
          return session;
        } catch (err) {
          recordAuthFailure('parent');
          throw err;
        }
      }

      if (!localFamily) {
        throw new Error('No parent account found on this device yet. Create an account or click "Create Test Family Accounts".');
      }

      const emailHash = await sha256SaltedHex(localFamily.salt, cleanEmail);
      const passwordHash = await sha256SaltedHex(localFamily.salt, password);
      if (!constantTimeEqual(emailHash, localFamily.emailHash) || !constantTimeEqual(passwordHash, localFamily.passwordHash)) {
        recordAuthFailure('parent');
        throw new Error('Invalid parent email or password.');
      }

      clearAuthFailure('parent');
      const session = {
        version: 1,
        role: 'parent',
        studentId: 'student_es',
        familyCode: localFamily.familyCode,
        provider: 'local',
        uid: '',
        emailMasked: localFamily.emailMasked,
        createdAt: new Date().toISOString()
      };
      localStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(session));
      return session;
    },

    async signInStudent({ familyCode, studentId, pin }) {
      checkAuthThrottle('student');
      const normId = normalizeStudentId(studentId);
      const cleanCode = String(familyCode || '').trim().toUpperCase();
      const cleanPin = String(pin || '').trim();
      if (!/^DAD-[A-Z0-9]{4,8}$/.test(cleanCode) || !/^\d{4}$/.test(cleanPin)) {
        throw new Error('Enter a valid Family Code (e.g. DAD-7K9P2M) and 4-digit PIN.');
      }

      const localFamily = this.getFamilyAccount();
      const isLocalDemo = localFamily && localFamily.provider === 'local' && localFamily.familyCode === cleanCode;
      const fbConfig = FirebaseAuthAdapter.getConfig();

      if (isLocalDemo) {
        const stu = localFamily.students?.[normId];
        if (!stu) {
          recordAuthFailure('student');
          throw new Error('Student profile not found.');
        }
        const pinHash = await sha256SaltedHex(localFamily.salt, cleanPin);
        if (!constantTimeEqual(pinHash, stu.pinHash)) {
          recordAuthFailure('student');
          throw new Error('Incorrect 4-digit PIN.');
        }
        clearAuthFailure('student');
        const session = {
          version: 1,
          role: 'student',
          studentId: normId,
          familyCode: localFamily.familyCode,
          provider: 'local',
          uid: '',
          createdAt: new Date().toISOString()
        };
        localStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(session));
        return session;
      }

      if (cleanCode === 'DAD-2026' && !isLocalDemo) {
        recordAuthFailure('student');
        throw new Error('Click "Create Test Parent + Student Accounts" on the Parent page first to use demo code DAD-2026.');
      }

      if (fbConfig) {
        try {
          const authRes = await FirebaseAuthAdapter.signInStudentWithCloudFunction({
            familyCode: cleanCode,
            studentId: normId,
            pin: cleanPin
          });
          clearAuthFailure('student');
          const session = {
            version: 1,
            role: 'student',
            studentId: normId,
            familyCode: authRes.familyCode,
            provider: 'firebase',
            uid: authRes.uid,
            emailMasked: '',
            createdAt: new Date().toISOString()
          };
          localStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(session));
          return session;
        } catch (err) {
          recordAuthFailure('student');
          throw err;
        }
      }

      if (!localFamily || localFamily.familyCode !== cleanCode) {
        recordAuthFailure('student');
        throw new Error('Family Code not found. Check the code with your parent and try again.');
      }

      const stu = localFamily.students?.[normId];
      if (!stu) {
        recordAuthFailure('student');
        throw new Error('Student profile not found.');
      }

      const pinHash = await sha256SaltedHex(localFamily.salt, cleanPin);
      if (!constantTimeEqual(pinHash, stu.pinHash)) {
        recordAuthFailure('student');
        throw new Error('Incorrect 4-digit PIN.');
      }

      clearAuthFailure('student');
      const session = {
        version: 1,
        role: 'student',
        studentId: normId,
        familyCode: localFamily.familyCode,
        provider: localFamily.provider || 'local',
        uid: '',
        createdAt: new Date().toISOString()
      };
      localStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(session));
      return session;
    },

    async createTestFamilyAccounts() {
      const salt = generateRandomHex(16);
      const emailHash = await sha256SaltedHex(salt, 'parent@dadwork.test');
      const passwordHash = await sha256SaltedHex(salt, 'DadWorkTest123!');
      const esPinHash = await sha256SaltedHex(salt, '1111');
      const msPinHash = await sha256SaltedHex(salt, '2222');
      const familyCode = 'DAD-2026';

      const family = {
        familyCode,
        salt,
        emailHash,
        emailMasked: maskEmail('parent@dadwork.test'),
        passwordHash,
        provider: 'local',
        students: {
          student_es: { pinHash: esPinHash, gradeBand: 'Elementary School' },
          student_ms: { pinHash: msPinHash, gradeBand: 'Middle School' }
        },
        createdAt: new Date().toISOString()
      };
      this.saveFamilyAccount(family);
      setProfileDisplayName('student_es', 'Elementary Test');
      setProfileDisplayName('student_ms', 'Middle School Test');

      const session = {
        version: 1,
        role: 'parent',
        studentId: 'student_es',
        familyCode,
        provider: 'local',
        uid: '',
        emailMasked: family.emailMasked,
        createdAt: new Date().toISOString()
      };
      localStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(session));
      return { session, familyCode };
    },

    async updateStudentPin(studentId, newPin) {
      const normId = normalizeStudentId(studentId);
      const cleanPin = String(newPin || '').trim();
      if (!/^\d{4}$/.test(cleanPin)) {
        throw new Error('PIN must be exactly 4 digits.');
      }
      const family = this.getFamilyAccount();
      if (!family) throw new Error('No family account found.');
      family.students[normId] = family.students[normId] || { gradeBand: normId === 'student_ms' ? 'Middle School' : 'Elementary School' };
      family.students[normId].pinHash = await sha256SaltedHex(family.salt, cleanPin);
      this.saveFamilyAccount(family);

      const session = DadWorkAuth.getSession();
      if (FirebaseAuthAdapter.getConfig() && session?.provider === 'firebase' && session.role === 'parent') {
        const idToken = await FirebaseAuthAdapter.getValidIdToken();
        await FirestoreSyncClient.updateFamilyStudents(family.familyCode, family.students, idToken);
      }
      return true;
    }
  };

  const DadWorkAuth = {
    getProviderName() {
      return FirebaseAuthAdapter.getConfig() ? 'firebase' : 'local';
    },
    getSession() {
      try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEY_SESSION) || 'null');
        if (raw && (raw.role === 'parent' || raw.role === 'student')) {
          const provider = raw.provider === 'firebase' ? 'firebase' : 'local';
          const isLockedHandoff = raw.lockedHandoff === true && raw.role === 'student';
          if (provider === 'firebase' && !isLockedHandoff) {
            const tokens = FirebaseAuthAdapter.getTokens();
            if (!tokens?.refreshToken) {
              return null;
            }
          }
          const rawHandoffCode = isLockedHandoff ? String(raw.handoffFamilyCode || '').trim().toUpperCase() : '';
          return {
            version: 1,
            role: raw.role,
            studentId: normalizeStudentId(raw.studentId),
            familyCode: String(raw.familyCode || ''),
            provider,
            uid: String(raw.uid || ''),
            emailMasked: String(raw.emailMasked || ''),
            createdAt: String(raw.createdAt || ''),
            lockedHandoff: isLockedHandoff,
            handoffParentEmailMasked: isLockedHandoff ? String(raw.handoffParentEmailMasked || '').slice(0, 80) : '',
            handoffProvider: isLockedHandoff ? (raw.handoffProvider === 'firebase' ? 'firebase' : 'local') : '',
            handoffFamilyCode: /^DAD-[A-Z0-9]{4,8}$/.test(rawHandoffCode) ? rawHandoffCode : ''
          };
        }
      } catch (e) {}
      return null;
    },
    getAccountSummary() {
      const family = LocalDemoAuthProvider.getFamilyAccount();
      return {
        provider: this.getProviderName(),
        familyCode: family?.familyCode || '',
        emailMasked: family?.emailMasked || '',
        firebaseConfig: FirebaseAuthAdapter.getConfig()
      };
    },
    signUpParent: (payload) => LocalDemoAuthProvider.signUpParent(payload),
    signInParent: (payload) => LocalDemoAuthProvider.signInParent(payload),
    signInStudent: (payload) => LocalDemoAuthProvider.signInStudent(payload),
    createTestFamilyAccounts: () => LocalDemoAuthProvider.createTestFamilyAccounts(),
    updateStudentPin: (studentId, pin) => LocalDemoAuthProvider.updateStudentPin(studentId, pin),
    enterStudentHandoff(studentId, parentSession) {
      if (!parentSession || parentSession.role !== 'parent' || parentSession.lockedHandoff) {
        throw new Error('Parent session required to hand device to student.');
      }
      const normStudentId = normalizeStudentId(studentId);
      const handoffProvider = parentSession.provider === 'firebase' ? 'firebase' : 'local';
      if (handoffProvider === 'firebase') {
        FirebaseAuthAdapter.clearTokens();
        localStorage.removeItem(STORAGE_KEY_FAMILY);
      }
      const rawMasked = String(parentSession.emailMasked || '').trim().slice(0, 80);
      const lockedSession = {
        version: 1,
        role: 'student',
        studentId: normStudentId,
        familyCode: String(parentSession.familyCode || ''),
        provider: handoffProvider,
        uid: '',
        emailMasked: '',
        createdAt: new Date().toISOString(),
        lockedHandoff: true,
        handoffParentEmailMasked: rawMasked ? (rawMasked.includes('*') ? rawMasked : maskEmail(rawMasked)) : '',
        handoffProvider,
        handoffFamilyCode: String(parentSession.familyCode || '')
      };
      localStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(lockedSession));
      return lockedSession;
    },
    async unlockParentFromHandoff({ email, password }) {
      const lockedSession = this.getSession();
      if (!lockedSession || !lockedSession.lockedHandoff) {
        throw new Error('No locked student handoff session active.');
      }
      checkAuthThrottle('parent');
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!cleanEmail || !password) {
        throw new Error('Please enter your parent email and password.');
      }

      if (lockedSession.handoffProvider === 'firebase') {
        const previousSnapshot = JSON.stringify(lockedSession);
        if (!/^DAD-[A-Z0-9]{4,8}$/.test(lockedSession.handoffFamilyCode || '')) {
          recordAuthFailure('parent');
          throw new Error('Locked handoff session is missing a valid family record.');
        }
        let authSucceeded = false;
        try {
          const fbRes = await FirebaseAuthAdapter.signInParent(cleanEmail, password);
          authSucceeded = true;
          const remoteFamily = await FirestoreSyncClient.findFamilyByOwnerUid(fbRes.uid, fbRes.idToken);
          if (!remoteFamily?.familyCode || remoteFamily.familyCode !== lockedSession.handoffFamilyCode) {
            throw new Error('That parent account does not match the family that started this handoff.');
          }
          clearAuthFailure('parent');
          const familyCode = remoteFamily.familyCode;
          LocalDemoAuthProvider.saveFamilyAccount({
            familyCode,
            salt: remoteFamily.salt,
            emailMasked: remoteFamily.emailMasked || maskEmail(fbRes.email),
            provider: 'firebase',
            students: remoteFamily.students,
            createdAt: remoteFamily.createdAt || new Date().toISOString()
          });
          const parentSession = {
            version: 1,
            role: 'parent',
            studentId: lockedSession.studentId || 'student_es',
            familyCode,
            provider: 'firebase',
            uid: fbRes.uid || '',
            emailMasked: maskEmail(fbRes.email),
            createdAt: new Date().toISOString()
          };
          localStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(parentSession));
          return parentSession;
        } catch (err) {
          if (authSucceeded) {
            FirebaseAuthAdapter.clearTokens();
            localStorage.setItem(STORAGE_KEY_SESSION, previousSnapshot);
          }
          recordAuthFailure('parent');
          throw err;
        }
      }

      const localFamily = LocalDemoAuthProvider.getFamilyAccount();
      if (
        !localFamily ||
        localFamily.provider !== 'local' ||
        localFamily.familyCode !== lockedSession.handoffFamilyCode ||
        typeof localFamily.emailHash !== 'string' ||
        typeof localFamily.passwordHash !== 'string'
      ) {
        recordAuthFailure('parent');
        throw new Error('Local family record not found.');
      }
      const emailHash = await sha256SaltedHex(localFamily.salt, cleanEmail);
      const passwordHash = await sha256SaltedHex(localFamily.salt, password);
      if (!constantTimeEqual(emailHash, localFamily.emailHash) || !constantTimeEqual(passwordHash, localFamily.passwordHash)) {
        recordAuthFailure('parent');
        throw new Error('Invalid parent email or password.');
      }
      clearAuthFailure('parent');
      const parentSession = {
        version: 1,
        role: 'parent',
        studentId: lockedSession.studentId || 'student_es',
        familyCode: localFamily.familyCode,
        provider: 'local',
        uid: '',
        emailMasked: localFamily.emailMasked,
        createdAt: new Date().toISOString()
      };
      localStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(parentSession));
      return parentSession;
    },
    forceExitHandoff() {
      let isFb = false;
      try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEY_SESSION) || 'null');
        isFb = raw?.provider === 'firebase' || raw?.handoffProvider === 'firebase';
      } catch (e) {}
      localStorage.removeItem(STORAGE_KEY_SESSION);
      FirebaseAuthAdapter.clearTokens();
      if (isFb) {
        localStorage.removeItem(STORAGE_KEY_FAMILY);
        localStorage.removeItem(STORAGE_KEY_UNITS);
      }
    },
    signOut() {
      let wasFirebase = false;
      try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEY_SESSION) || 'null');
        wasFirebase = raw?.provider === 'firebase';
      } catch (e) {}
      localStorage.removeItem(STORAGE_KEY_SESSION);
      FirebaseAuthAdapter.clearTokens();
      if (wasFirebase) {
        localStorage.removeItem(STORAGE_KEY_FAMILY);
        localStorage.removeItem(STORAGE_KEY_UNITS);
      }
    }
  };

  // ==========================================
  // 1. PROFILES & TAILORED DAD HUMOR DATA
  // ==========================================
  const STUDENTS = {
    student_ms: {
      id: 'student_ms',
      get name() { return getProfileDisplayName('student_ms'); },
      gradeLevel: 'Middle School',
      theme: {
        primary: '#2563eb',
        secondary: '#0f172a',
        accent: '#f59e0b',
        badgeBg: 'bg-blue-100 text-blue-800 border-blue-300',
        gradient: 'from-blue-600 via-indigo-700 to-slate-900',
        avatarEmoji: '⚡',
        favoriteTag: 'Marvel & Sports Champ'
      },
      interests: [
        'Marvel Movies (Avengers, Spider-Man, Iron Man, Thor)',
        'Soccer & FIFA',
        'NBA Basketball & Buzzer Beaters',
        'NFL Football & Touchdowns',
        'WWE Wrestling & WrestleMania Hype',
        'Video Games: Fortnite, Rocket League & FIFA'
      ],
      dadTone: 'Sarcastic-affectionate sports coach dad who loves gaming and superhero banter',
      dialogue: {
        welcome: [
          "What's good, Champ! Ready to drop a 40-point game on this homework packet?",
          "Suit up, Avenger! Today's mission: conquering this study guide.",
          "Fortnite lobby is closed until this unit is 100% complete, captain!",
          "Time for the main event! In this corner: Middle School homework. In the other: The Champ!"
        ],
        lessonIntro: [
          "Alright, gather round the kitchen table. Let's break this down like game film.",
          "Here's the tactical playbook. Read through this before you go rushing onto the field.",
          "Tony Stark didn't build the Iron Man suit in 5 minutes. Check out how this works first."
        ],
        pacingEncouragement: {
          thoughtful: [
            "🎯 Masterful clock management! You took your time on every play, just like Mahomes in the 2-minute drill. Accuracy paid off!",
            "🏀 That was pure patience and court vision! You didn't rush your shots, and the scoreboard shows it!",
            "🛡️ Solid tactical pacing! Iron Man runs diagnostics before firing repulsors. Taking your time got you this top score!"
          ],
          tooFast: [
            "⚡ Whoa there, Speedy! You dashed through that like you were outrunning the Fortnite storm! Slow down, read each question twice, and protect the ball!",
            "🚨 Fumble! You fired off answers faster than a Rocket League kickoff without checking your mirrors. Take your time on the next attempt!",
            "⚠️ Timeout called! Middle school tests love tricky wording. Slow down your turbo boost and check your work!"
          ],
          steady: [
            "⚽ Smooth, steady ball control! You kept a great rhythm and worked through the tough questions with grit."
          ]
        },
        milestoneQuotes: [
          "🏆 VICTORY ROYALE! You just wiped the squad and claimed the #1 Victory Umbrella!",
          "🔥 BUZZER BEATER FROM HALF COURT! Steph Curry just gave a slow nod of respect!",
          "💥 STONE COLD STUNNER! Can Dad get a 'HELL YEAH' for this test score?!",
          "⚽ GOOOOOOOAL! Top corner, off the post and in! World Cup level performance!",
          "🚀 CALCULATED! What a save, what a shot, what an aerial goal in Rocket League!",
          "🦸 Thanos couldn't even snap away this grade. Spectacular job, son!"
        ],
        incorrectHint: [
          "Hey, even Michael Jordan missed 9,000 shots in his career. Dust it off and try this hint:",
          "Blocked at the rim! But you get the rebound. Look at the problem this way:",
          "Shield took a hit, but Captain America can do this all day. Let's rethink this:"
        ]
      },
      dadJokes: [
        { id: 'c1', setup: "Why does Spider-Man always get 100% on his spelling tests?", punchline: "Because he has great Web-sight!", unlocked: true },
        { id: 'c2', setup: "Why was the soccer stadium so hot after the game?", punchline: "All the fans left!", unlocked: true },
        { id: 'c3', setup: "Why did the basketball player visit the bank?", punchline: "Because he was dropping so many dimes!", unlocked: false },
        { id: 'c4', setup: "What is Thor's favorite day of the week?", punchline: "Thors-day... but only after he finishes his chores!", unlocked: false },
        { id: 'c5', setup: "Why can't you play soccer in the jungle?", punchline: "Too many cheetahs!", unlocked: false },
        { id: 'c6', setup: "What do you call a wrestler who does his homework in the ring?", punchline: "The Undertaker... of high grades!", unlocked: false }
      ]
    },

    student_es: {
      id: 'student_es',
      get name() { return getProfileDisplayName('student_es'); },
      gradeLevel: 'Elementary School',
      theme: {
        primary: '#f59e0b',
        secondary: '#dc2626',
        accent: '#10b981',
        badgeBg: 'bg-amber-100 text-amber-900 border-amber-300',
        gradient: 'from-amber-400 via-rose-500 to-indigo-600',
        avatarEmoji: '🦸‍♂️',
        favoriteTag: 'Super Hero & Cartoon Master'
      },
      interests: [
        'Henry Danger (Captain Man, Kid Danger, Man Cave)',
        "Dandy's World (Roblox Toons, Ichor, Twisteds)",
        'Minions & Despicable Me (Bananas, Gru, Silly Laughs)',
        'Peppa Pig (Daddy Pig, Muddy Puddles, George)',
        'Dog Man (Dav Pilkey, Bark Knight, Petey the Cat)',
        'Diary of a Wimpy Kid (Zoo-Wee Mama!, Greg Heffley)'
      ],
      dadTone: 'Goofy, big-hearted cartoon dad who loves silly sound effects, superhero sidekick banter, and high energy',
      dialogue: {
        welcome: [
          "Zoo-Wee Mama! Look who entered the study cave today!",
          "Captain Man and Kid Danger need your super brain to crack this homework packet!",
          "BEE-DOO BEE-DOO! Homework alert! Get your banana snack and let's roll!",
          "Bark Knight reporting for duty! Sniffing out 100% scores today!"
        ],
        lessonIntro: [
          "Alright little dude, Dad's pulling up a chair! Let's solve this packet like a Dog Man comic strip.",
          "Captain Man says heroes always read the instructions first before pressing the big red button!",
          "Even Daddy Pig knows how to do this one (and you know how silly his tummy is!). Check this out:"
        ],
        pacingEncouragement: {
          thoughtful: [
            "🌟 ZOO-WEE MAMA! Dad watched you take your time, read every single word, and think before clicking! That is how true heroes win!",
            "🦸‍♂️ Super Hero Focus! You didn't rush into battle like a silly Minion; you planned your moves like Kid Danger! Perfect score!",
            "🐶 Bark Knight level detective work! You sniffed out all the sneaky trap answers by taking your sweet time!"
          ],
          tooFast: [
            "🍌 BEE-DOO BEE-DOO! Speed alarm! You zoomed through like a Minion chasing a flying banana! Take a deep breath, slow down, and read carefully with Dad!",
            "🐷 Snort! Slow down, little piggie! You splashed right past three questions without checking your work! Let's take our time on attempt #2!",
            "🧀 Careful! Rushing gives you the 'Cheese Touch' on your quiz score! Slow and steady wins the race!"
          ],
          steady: [
            "🎉 Beautiful pace, buddy! Not too fast, not too slow—just right, like a warm plate of cookies!"
          ]
        },
        milestoneQuotes: [
          "🎉 ZOO-WEE MAMA! That was an incredible score! Rowley is cheering for you!",
          "🍌 BANANAAA! Stuart, Kevin, and Bob are doing backflips in the kitchen right now!",
          "🦸‍♂️ SWELLVIEW IS SAVED! Captain Man just awarded you the Official Super Kid Trophy!",
          "🐶 BARK KNIGHT HIGH PAW! 10 out of 10 paws up! You are a certified Supa Buddy!",
          "🌧️ Splish, Splash, Splosh! Better than jumping up and down in the biggest muddy puddle ever!",
          "⭐ Dad is doing the goofy victory dance right now! (Don't laugh at my moves, buddy!)"
        ],
        incorrectHint: [
          "Don't worry, buddy! Even Captain Man gets stuck in silly traps. Here's a secret Man-Cave clue:",
          "Ruff! Bark Knight smells a hint nearby. Let's look at it like this:",
          "Oops! A little slip on a banana peel. No big deal, try looking at this part again:"
        ]
      },
      dadJokes: [
        { id: 'ch1', setup: "What do Minions say when they make a 100 on their test?", punchline: "BA-NA-NA-TASTIC!", unlocked: true },
        { id: 'ch2', setup: "Why does Daddy Pig love doing math homework?", punchline: "Because he loves counting his snorts and muddy puddles!", unlocked: true },
        { id: 'ch3', setup: "What is Dog Man's favorite subject in school?", punchline: "Bark-itecture and His-tree!", unlocked: false },
        { id: 'ch4', setup: "What did Captain Man say to the messy bedroom?", punchline: "I am OKAY... but this room is a disaster area!", unlocked: false },
        { id: 'ch5', setup: "Why did the banana go to the doctor?", punchline: "Because it wasn't peeling well!", unlocked: false },
        { id: 'ch6', setup: "Why did Greg Heffley eat his homework?", punchline: "Because the teacher said it was a piece of cake! Zoo-Wee Mama!", unlocked: false }
      ]
    }
  };

  // ==========================================
  // 2. BIOLOGICAL DIAGRAM ENGINES & DATA
  // ==========================================
  const BIOLOGICAL_DIAGRAMS = {
    insect: {
      id: 'insect',
      title: "Insect & Bug Anatomy (3 Main Body Regions)",
      description: "Every true insect has 3 main body segments, 2 antennae, and 6 jointed legs attached to the middle thorax!",
      parts: [
        { id: 'A', name: 'Antennae (Feelers)', role: 'Sensory feelers used for smelling, touching, and sensing vibrations/danger', msDadTip: "Like Spider-Man's Spidey-Sense or a FIFA radar tracking defenders!", esDadTip: "Like Captain Man's super radar in the Man Cave sniffing out danger! BEE-DOO!" },
        { id: 'B', name: 'Head', role: 'Front body segment containing compound eyes, mouthparts, and the insect brain', msDadTip: "The command center where Tony Stark's HUD interface sits!", esDadTip: "Where the bug wears its Minion goggles to look for sweet bananas!" },
        { id: 'C', name: 'Thorax (Middle Section)', role: 'The muscular engine segment! ALL 6 legs and wings are attached right here', msDadTip: "The turbo engine of a Rocket League Octane car! All 6 wheels/legs plug in here.", esDadTip: "Kid Danger's jetpack zone! Holds all 6 legs so the bug can zoom!" },
        { id: 'D', name: 'Abdomen (Rear Segment)', role: 'The largest rear section containing the stomach, heart, and sting/defense', msDadTip: "The fuel tank where the bug digests snacks—like drinking a Fortnite chug jug!", esDadTip: "The bug's big tummy! Just like Daddy Pig's muddy puddle tummy!" },
        { id: 'E', name: '6 Jointed Legs', role: '3 pairs of jointed legs attached exclusively to the thorax for climbing and running', msDadTip: "6 legs for maximum agility—even Messi couldn't dribble past that defense!", esDadTip: "Dog Man counted: 1, 2, 3, 4, 5, 6 paws! Twice as many as Bark Knight!" }
      ]
    },
    flower: {
      id: 'flower',
      title: "Parts of a Flower & Plant Reproduction",
      description: "Flowers have specialized organs for attracting pollinators, creating pollen, and growing seeds!",
      parts: [
        { id: 'A', name: 'Petal', role: 'Brightly colored, scented leaf that attracts bees, butterflies, and pollinators', msDadTip: "Like the flashy neon skins in Fortnite or vibrant team kits in soccer!", esDadTip: "Bright and colorful like a giant bunch of Minion bananas! Zoo-Wee Mama!" },
        { id: 'B', name: 'Stamen (Anther & Filament)', role: 'The male reproductive organ that creates yellow powdery pollen', msDadTip: "The striker on the pitch firing off pollen shots toward the goal!", esDadTip: "The yellow pollen powder shakers! Rowley would sneeze if he smelled it!" },
        { id: 'C', name: 'Pistil / Carpel (Stigma & Ovary)', role: 'The sticky center tube that catches pollen to fertilize baby seeds', msDadTip: "The goalkeeper catching the cross! Keeps the seeds safe inside the ovary.", esDadTip: "Sticky like chewed bubble gum from Swellview! Catches pollen like a net!" },
        { id: 'D', name: 'Sepal', role: 'Small green leaf-like structures that protected the young flower bud before opening', msDadTip: "Captain America's vibranium shield protecting the baby flower!", esDadTip: "The cozy green pajamas the flower wore when it was just a tiny baby bud!" },
        { id: 'E', name: 'Stem', role: 'Strong support stalk that carries water and nutrients up from the roots', msDadTip: "The supply drop elevator carrying water all the way to the top!", esDadTip: "A giant green drinking straw slurping up muddy puddle water from the ground!" }
      ]
    }
  };

  /**
   * Renders an interactive SVG biological diagram with labeled pins A, B, C, D, E
   */
  function renderBiologicalDiagram(type, activeMarkerId = null, isInteractive = false) {
    if (type === 'insect') {
      return `
        <div class="relative w-full max-w-md mx-auto select-none">
          <svg viewBox="0 0 520 280" class="w-full h-auto drop-shadow-md">
            <!-- Background glow -->
            <rect width="520" height="280" rx="16" fill="#f8fafc" stroke="#e2e8f0" stroke-width="2"/>
            
            <!-- 6 Jointed Legs (attached to thorax at center x: 230-290, y: 140) -->
            <!-- Top 3 legs -->
            <path d="M 230 130 Q 210 70 170 50" fill="none" stroke="#334155" stroke-width="5" stroke-linecap="round"/>
            <path d="M 260 125 Q 260 60 250 40" fill="none" stroke="#334155" stroke-width="5" stroke-linecap="round"/>
            <path d="M 290 130 Q 320 65 350 50" fill="none" stroke="#334155" stroke-width="5" stroke-linecap="round"/>
            <!-- Bottom 3 legs -->
            <path d="M 230 155 Q 210 215 170 235" fill="none" stroke="#334155" stroke-width="5" stroke-linecap="round"/>
            <path d="M 260 160 Q 260 225 250 245" fill="none" stroke="#334155" stroke-width="5" stroke-linecap="round"/>
            <path d="M 290 155 Q 320 220 350 235" fill="none" stroke="#334155" stroke-width="5" stroke-linecap="round"/>

            <!-- Antennae (from head) -->
            <path d="M 125 130 Q 80 100 50 85" fill="none" stroke="#1e293b" stroke-width="3.5" stroke-linecap="round"/>
            <circle cx="50" cy="85" r="4" fill="#1e293b"/>
            <path d="M 125 155 Q 80 185 50 200" fill="none" stroke="#1e293b" stroke-width="3.5" stroke-linecap="round"/>
            <circle cx="50" cy="200" r="4" fill="#1e293b"/>

            <!-- Body Segment 1: Head (x: 140, y: 142) -->
            <ellipse cx="145" cy="142" rx="32" ry="28" fill="#e2e8f0" stroke="#0f172a" stroke-width="3.5"/>
            <!-- Compound Eyes -->
            <ellipse cx="132" cy="126" rx="8" ry="6" fill="#0f172a"/>
            <ellipse cx="132" cy="158" rx="8" ry="6" fill="#0f172a"/>

            <!-- Body Segment 2: Thorax (Center, x: 260, y: 142) -->
            <ellipse cx="260" cy="142" rx="55" ry="42" fill="#fed7aa" stroke="#c2410c" stroke-width="3.5"/>
            <!-- Wings overlay -->
            <path d="M 250 130 Q 340 70 410 95 Q 350 145 270 140 Z" fill="rgba(147, 197, 253, 0.45)" stroke="#3b82f6" stroke-width="2"/>
            <path d="M 250 155 Q 340 215 410 190 Q 350 140 270 145 Z" fill="rgba(147, 197, 253, 0.45)" stroke="#3b82f6" stroke-width="2"/>

            <!-- Body Segment 3: Abdomen (Rear, x: 395, y: 142) -->
            <ellipse cx="395" cy="142" rx="68" ry="38" fill="#fef08a" stroke="#ca8a04" stroke-width="3.5"/>
            <!-- Abdomen Segment Stripes -->
            <line x1="365" y1="108" x2="365" y2="176" stroke="#a16207" stroke-width="3"/>
            <line x1="395" y1="105" x2="395" y2="179" stroke="#a16207" stroke-width="3"/>
            <line x1="425" y1="108" x2="425" y2="176" stroke="#a16207" stroke-width="3"/>

            <!-- PIN A: Antennae Pointer -->
            <line x1="55" y1="65" x2="80" y2="90" stroke="#ef4444" stroke-width="2" stroke-dasharray="3 2"/>
            ${renderPinBadge(55, 65, 'A', activeMarkerId === 'A', isInteractive, 'insect')}

            <!-- PIN B: Head Pointer -->
            <line x1="145" y1="75" x2="145" y2="110" stroke="#ef4444" stroke-width="2" stroke-dasharray="3 2"/>
            ${renderPinBadge(145, 65, 'B', activeMarkerId === 'B', isInteractive, 'insect')}

            <!-- PIN C: Thorax Pointer -->
            <line x1="260" y1="20" x2="260" y2="95" stroke="#ef4444" stroke-width="2" stroke-dasharray="3 2"/>
            ${renderPinBadge(260, 20, 'C', activeMarkerId === 'C', isInteractive, 'insect')}

            <!-- PIN D: Abdomen Pointer -->
            <line x1="395" y1="65" x2="395" y2="100" stroke="#ef4444" stroke-width="2" stroke-dasharray="3 2"/>
            ${renderPinBadge(395, 55, 'D', activeMarkerId === 'D', isInteractive, 'insect')}

            <!-- PIN E: 6 Jointed Legs Pointer -->
            <line x1="180" y1="255" x2="200" y2="225" stroke="#ef4444" stroke-width="2" stroke-dasharray="3 2"/>
            ${renderPinBadge(180, 255, 'E', activeMarkerId === 'E', isInteractive, 'insect')}
          </svg>
        </div>
      `;
    } else if (type === 'flower') {
      return `
        <div class="relative w-full max-w-md mx-auto select-none">
          <svg viewBox="0 0 520 300" class="w-full h-auto drop-shadow-md">
            <rect width="520" height="300" rx="16" fill="#f8fafc" stroke="#e2e8f0" stroke-width="2"/>
            
            <!-- Stem -->
            <path d="M 260 170 Q 260 230 250 280" fill="none" stroke="#16a34a" stroke-width="12" stroke-linecap="round"/>
            <!-- Stem Leaf -->
            <path d="M 255 230 Q 200 220 185 240 Q 225 255 253 238" fill="#22c55e" stroke="#15803d" stroke-width="2.5"/>

            <!-- Sepal (green base leaves) -->
            <path d="M 225 175 Q 260 200 295 175 Q 260 160 225 175 Z" fill="#15803d" stroke="#14532d" stroke-width="2"/>
            <path d="M 215 185 Q 200 160 225 170" fill="#22c55e" stroke="#15803d" stroke-width="3"/>
            <path d="M 305 185 Q 320 160 295 170" fill="#22c55e" stroke="#15803d" stroke-width="3"/>

            <!-- Petals (Red/Pink/Amber) -->
            <ellipse cx="260" cy="75" rx="34" ry="46" fill="#f43f5e" stroke="#be123c" stroke-width="3"/>
            <ellipse cx="205" cy="115" rx="46" ry="34" fill="#fb7185" stroke="#be123c" stroke-width="3"/>
            <ellipse cx="315" cy="115" rx="46" ry="34" fill="#fb7185" stroke="#be123c" stroke-width="3"/>
            <ellipse cx="225" cy="160" rx="42" ry="32" fill="#f43f5e" stroke="#be123c" stroke-width="3"/>
            <ellipse cx="295" cy="160" rx="42" ry="32" fill="#f43f5e" stroke="#be123c" stroke-width="3"/>

            <!-- Stamens (Male Anthers with Pollen) -->
            <path d="M 250 145 Q 220 110 215 85" fill="none" stroke="#ca8a04" stroke-width="3"/>
            <ellipse cx="215" cy="85" rx="7" ry="5" fill="#facc15" stroke="#a16207" stroke-width="2"/>
            <path d="M 270 145 Q 300 110 305 85" fill="none" stroke="#ca8a04" stroke-width="3"/>
            <ellipse cx="305" cy="85" rx="7" ry="5" fill="#facc15" stroke="#a16207" stroke-width="2"/>

            <!-- Center Pistil / Carpel (Female) -->
            <path d="M 255 155 Q 255 110 255 85 Q 260 75 265 85 Q 265 110 265 155 Z" fill="#86efac" stroke="#16a34a" stroke-width="2.5"/>
            <!-- Stigma knob -->
            <ellipse cx="260" cy="78" rx="8" ry="6" fill="#4ade80" stroke="#15803d" stroke-width="2"/>
            <!-- Ovary base -->
            <ellipse cx="260" cy="155" rx="18" ry="16" fill="#bbf7d0" stroke="#16a34a" stroke-width="2"/>

            <!-- PIN A: Petal Pointer -->
            <line x1="120" y1="90" x2="175" y2="105" stroke="#ef4444" stroke-width="2" stroke-dasharray="3 2"/>
            ${renderPinBadge(120, 90, 'A', activeMarkerId === 'A', isInteractive, 'flower')}

            <!-- PIN B: Stamen / Anther Pointer -->
            <line x1="395" y1="75" x2="315" y2="85" stroke="#ef4444" stroke-width="2" stroke-dasharray="3 2"/>
            ${renderPinBadge(395, 75, 'B', activeMarkerId === 'B', isInteractive, 'flower')}

            <!-- PIN C: Pistil / Stigma Center Pointer -->
            <line x1="260" y1="35" x2="260" y2="70" stroke="#ef4444" stroke-width="2" stroke-dasharray="3 2"/>
            ${renderPinBadge(260, 35, 'C', activeMarkerId === 'C', isInteractive, 'flower')}

            <!-- PIN D: Sepal Pointer -->
            <line x1="150" y1="185" x2="215" y2="180" stroke="#ef4444" stroke-width="2" stroke-dasharray="3 2"/>
            ${renderPinBadge(150, 185, 'D', activeMarkerId === 'D', isInteractive, 'flower')}

            <!-- PIN E: Stem Pointer -->
            <line x1="365" y1="245" x2="265" y2="245" stroke="#ef4444" stroke-width="2" stroke-dasharray="3 2"/>
            ${renderPinBadge(365, 245, 'E', activeMarkerId === 'E', isInteractive, 'flower')}
          </svg>
        </div>
      `;
    }
    return '';
  }

  function renderPinBadge(cx, cy, letter, isActive, isInteractive, diagramType) {
    const bg = isActive ? '#ef4444' : '#1e293b';
    const border = isActive ? '#ffffff' : '#f8fafc';
    const scale = isActive ? 'scale(1.25)' : 'scale(1)';
    const cursor = isInteractive ? 'cursor-pointer' : 'pointer-events-none';
    const dataAttrs = isInteractive ? `data-action="select-diagram-part" data-diagram-type="${escapeHtml(diagramType)}" data-part-id="${escapeHtml(letter)}"` : '';

    return `
      <g class="${cursor} transition-transform" style="transform-origin: ${cx}px ${cy}px; transform: ${scale};" ${dataAttrs}>
        <circle cx="${cx}" cy="${cy}" r="17" fill="${bg}" stroke="${border}" stroke-width="3" filter="drop-shadow(0 2px 4px rgba(0,0,0,0.2))"/>
        <text x="${cx}" y="${cy + 5}" fill="#ffffff" font-size="13" font-weight="900" text-anchor="middle" font-family="sans-serif">
          ${letter}
        </text>
      </g>
    `;
  }

  // Pre-loaded units including interactive visual biology units!
  const INITIAL_UNITS = [
    {
      id: 'unit_es_science_1',
      studentId: 'student_es',
      title: 'Insect Anatomy: 3 Body Parts & Bug Identification',
      subject: 'Science',
      diagramType: 'insect',
      dateAdded: '2026-10-17',
      notes: 'Elementary Biology: Identifying the head, thorax, abdomen, antennae, and 6 jointed legs of an insect.',
      studyGuide: {
        summary: "Every insect in the world has 3 main body segments, 2 feelers, and 6 legs—just like an army of Minions building gadgets!",
        keyRules: [
          "Head (Pin B): Holds the compound eyes, mouth, and antenna feelers.",
          "Thorax (Pin C): The middle engine! ALL 6 legs and wings connect exclusively to the thorax.",
          "Abdomen (Pin D): The rear section containing the stomach, heart, and stinger.",
          "All insects have exactly 6 legs (3 pairs) and 2 antennae!"
        ],
        dadExample: "If you see a spider with 8 legs, it's NOT an insect! A real insect has 6 legs attached to its thorax and a big abdomen like Daddy Pig's tummy!"
      },
      memorizationItems: [
        { term: "Head", definition: "Front segment with eyes, mouth, and antennae", type: "flashcard" },
        { term: "Thorax", definition: "Middle body section where all 6 legs and wings attach", type: "flashcard" },
        { term: "Abdomen", definition: "Rear segment with digestive organs and stinger", type: "flashcard" },
        { term: "6 Legs", definition: "The exact number of jointed legs every insect has", type: "flashcard" },
        { term: "Antennae", definition: "Sensory organs used to feel, smell, and detect danger", type: "flashcard" }
      ],
      quizQuestions: [
        {
          id: 'ins_q1',
          type: 'multiple-choice',
          diagramType: 'insect',
          activeMarker: 'C',
          question: "Look at the insect diagram: Which letter points to the THORAX (the middle engine section where all 6 legs attach)?",
          options: ["Letter B (Front)", "Letter C (Middle section)", "Letter D (Rear)", "Letter A (Top feelers)"],
          correctIndex: 1,
          explanation: "Letter C is the Thorax! That's the engine room holding all 6 legs and wings!"
        },
        {
          id: 'ins_q2',
          type: 'multiple-choice',
          diagramType: 'insect',
          activeMarker: 'D',
          question: "Look at Pin D on the rear section of the bug. What is this part called?",
          options: ["The Abdomen (Tummy & Organs)", "The Head", "The Thorax", "The Wing"],
          correctIndex: 0,
          explanation: "Letter D is the Abdomen—the bug's tummy and digestion section!"
        },
        {
          id: 'ins_q3',
          type: 'multiple-choice',
          diagramType: 'insect',
          activeMarker: 'A',
          question: "Which letter on the diagram points to the insect's ANTENNAE (used to smell and feel)?",
          options: ["Pin E", "Pin C", "Pin A (Top feelers)", "Pin D"],
          correctIndex: 2,
          explanation: "Pin A points to the antennae! They sniff out food and sense danger like Captain Man!"
        },
        {
          id: 'ins_q4',
          type: 'multiple-choice',
          diagramType: 'insect',
          activeMarker: 'E',
          question: "How many jointed legs (indicated by Pin E) does every true insect have?",
          options: ["4 legs", "6 legs (3 pairs)", "8 legs", "10 legs"],
          correctIndex: 1,
          explanation: "Every insect has exactly 6 legs attached to the thorax! Spiders have 8, so spiders aren't insects!"
        },
        {
          id: 'ins_q5',
          type: 'multiple-choice',
          diagramType: 'insect',
          activeMarker: 'B',
          question: "Which letter points to the HEAD containing the compound eyes and mouthparts?",
          options: ["Pin B", "Pin C", "Pin E", "Pin D"],
          correctIndex: 0,
          explanation: "Pin B is the Head! Where the bug wears its Minion goggles!"
        }
      ],
      attempts: []
    },

    {
      id: 'unit_ms_biology_1',
      studentId: 'student_ms',
      title: 'Plant Biology: Flower Anatomy & Reproduction',
      subject: 'Science',
      diagramType: 'flower',
      dateAdded: '2026-10-17',
      notes: '7th Grade Biology: Labeling petals, stamens, anthers, pistil, sepal, and stem.',
      studyGuide: {
        summary: "Plant anatomy is just like an NFL offensive line: every part has a distinct blocking or scoring assignment to produce seeds!",
        keyRules: [
          "Petal (Pin A): Bright colorful leaves that attract pollinators like bees and hummingbirds.",
          "Stamen (Pin B): The male organ (anther + filament) that manufactures pollen dust.",
          "Pistil (Pin C): The sticky female organ (stigma, style, ovary) that catches pollen to grow seeds.",
          "Sepal (Pin D): Green protective leaves at the base that shielded the baby bud.",
          "Stem (Pin E): The highway that carries water and nutrients up from the soil."
        ],
        dadExample: "Think of pollen like a soccer ball: the Stamen kicks it, the bee acts as the midfielder carrying it, and the sticky Pistil catches it for a goal! Boom!"
      },
      memorizationItems: [
        { term: "Petal", definition: "Colorful leaf designed to attract insect pollinators", type: "flashcard" },
        { term: "Stamen", definition: "The male flower part consisting of the anther and filament", type: "flashcard" },
        { term: "Pistil / Carpel", definition: "The female flower part consisting of stigma, style, and ovary", type: "flashcard" },
        { term: "Sepal", definition: "Protective outer green leaves supporting the petals", type: "flashcard" },
        { term: "Stem", definition: "Structural support stalk transporting water from roots", type: "flashcard" }
      ],
      quizQuestions: [
        {
          id: 'flw_q1',
          type: 'multiple-choice',
          diagramType: 'flower',
          activeMarker: 'A',
          question: "Look at the flower diagram: Which letter points to the PETAL (attracts pollinators)?",
          options: ["Letter B", "Letter A", "Letter D", "Letter E"],
          correctIndex: 1,
          explanation: "Letter A points to the Petal! Flashy like team colors in FIFA!"
        },
        {
          id: 'flw_q2',
          type: 'multiple-choice',
          diagramType: 'flower',
          activeMarker: 'B',
          question: "Which letter indicates the STAMEN (the male organ producing pollen)?",
          options: ["Letter B", "Letter C", "Letter E", "Letter A"],
          correctIndex: 0,
          explanation: "Letter B is the Stamen (with the yellow anther making pollen)!"
        },
        {
          id: 'flw_q3',
          type: 'multiple-choice',
          diagramType: 'flower',
          activeMarker: 'C',
          question: "Pin C points to the sticky center tube that receives pollen. What is this organ called?",
          options: ["The Stem", "The Petal", "The Pistil (or Carpel)", "The Sepal"],
          correctIndex: 2,
          explanation: "Pin C is the Pistil! Its sticky stigma catches pollen to fertilize seeds in the ovary."
        },
        {
          id: 'flw_q4',
          type: 'multiple-choice',
          diagramType: 'flower',
          activeMarker: 'D',
          question: "Which letter points to the SEPAL (the green leaves protecting the young bud)?",
          options: ["Pin A", "Pin B", "Pin D", "Pin E"],
          correctIndex: 2,
          explanation: "Pin D is the Sepal! Nature's Captain America shield for the baby flower bud!"
        },
        {
          id: 'flw_q5',
          type: 'multiple-choice',
          diagramType: 'flower',
          activeMarker: 'E',
          question: "What is the primary function of the STEM (indicated by Pin E)?",
          options: ["To produce seeds", "To attract bees with sweet nectar", "To support the flower and transport water from the roots", "To catch pollen"],
          correctIndex: 2,
          explanation: "The Stem provides structural support and pumps water from the soil up to the flower!"
        }
      ],
      attempts: []
    },

    {
      id: 'unit_es_math_1',
      studentId: 'student_es',
      title: 'Adding 2-Digit Numbers with Regrouping',
      subject: 'Math',
      dateAdded: '2026-10-14',
      notes: 'Elementary worksheet: 2-digit addition carrying the tens place.',
      studyGuide: {
        summary: "Adding bigger numbers is like grouping Toons in Dandy's World or packing Minion gadgets!",
        keyRules: [
          "Always start on the RIGHT side (the Ones place).",
          "If the Ones add up to 10 or more, write down the Ones and carry the 1 Ten up to the attic!",
          "Then add the Tens place column, including the 1 you carried up."
        ],
        dadExample: "If you have 28 bananas and Kevin gives you 15 more: First add 8 + 5 = 13. Put down the 3, carry the 1. Now add 1 + 2 + 1 = 4. Total: 43 bananas! Zoo-Wee Mama!"
      },
      memorizationItems: [
        { term: "8 + 7", definition: "15 (Carry the 1, keep the 5)", type: "flashcard" },
        { term: "9 + 6", definition: "15 (Carry the 1, keep the 5)", type: "flashcard" },
        { term: "7 + 5", definition: "12 (Carry the 1, keep the 2)", type: "flashcard" },
        { term: "9 + 8", definition: "17 (Carry the 1, keep the 7)", type: "flashcard" }
      ],
      quizQuestions: [
        {
          id: 'q1',
          type: 'multiple-choice',
          question: "What is 27 + 15? (Remember: add 7 + 5 first!)",
          options: ["32", "42", "41", "35"],
          correctIndex: 1,
          explanation: "7 + 5 = 12 (write 2, carry 1). Then 1 + 2 + 1 = 4. That makes 42!"
        },
        {
          id: 'q2',
          type: 'multiple-choice',
          question: "When you add 38 + 24, which column do you add first?",
          options: ["The Hundreds column", "The Tens column", "The Ones column (on the right)", "Whichever column you feel like!"],
          correctIndex: 2,
          explanation: "Always start with the Ones column on the right side!"
        },
        {
          id: 'q3',
          type: 'multiple-choice',
          question: "Calculate 46 + 39. What is the sum?",
          options: ["85", "75", "84", "79"],
          correctIndex: 0,
          explanation: "6 + 9 = 15 (carry 1). 1 + 4 + 3 = 8. Answer is 85! Supa Buddy work!"
        },
        {
          id: 'q4',
          type: 'multiple-choice',
          question: "Kid Danger collected 19 gadgets and Captain Man brought 26 gadgets. How many in total?",
          options: ["35", "45", "43", "55"],
          correctIndex: 1,
          explanation: "19 + 26 = 45 gadgets inside the Man Cave!"
        },
        {
          id: 'q5',
          type: 'multiple-choice',
          question: "What happens when the Ones column adds up to 9 or less?",
          options: ["You must carry a 1", "You do NOT need to carry anything", "You ask Daddy Pig for help", "You erase everything"],
          correctIndex: 1,
          explanation: "If it is 9 or less, you don't carry any tens over!"
        }
      ],
      attempts: [
        {
          attemptNumber: 1,
          timestamp: '2026-10-14T16:30:00Z',
          score: 3,
          total: 5,
          percentage: 60,
          timeSeconds: 78,
          pacingVerdict: 'tooFast',
          dadFeedback: "You rushed through like a Minion chasing a cookie! Missed carrying the 1 on problem #3. Slow down next time!"
        },
        {
          attemptNumber: 2,
          timestamp: '2026-10-15T17:15:00Z',
          score: 4,
          total: 5,
          percentage: 80,
          timeSeconds: 154,
          pacingVerdict: 'thoughtful',
          dadFeedback: "Big improvement! Our Elementary Hero took his time, double checked the Ones column, and scored an 80%! One more to 100%!"
        },
        {
          attemptNumber: 3,
          timestamp: '2026-10-16T18:00:00Z',
          score: 5,
          total: 5,
          percentage: 100,
          timeSeconds: 195,
          pacingVerdict: 'thoughtful',
          dadFeedback: "🌟 ZOO-WEE MAMA! 100% PERFECT! Taking your time made all the difference! Dog Man is howling with pride!"
        }
      ]
    },

    {
      id: 'unit_ms_math_1',
      studentId: 'student_ms',
      title: 'Pre-Algebra: Solving One-Step Equations',
      subject: 'Math',
      dateAdded: '2026-10-13',
      notes: 'Middle school pre-algebra: inverse operations (x + 7 = 15, 3x = 24).',
      studyGuide: {
        summary: "Balancing an equation is just like balancing a soccer team or managing your Fortnite inventory.",
        keyRules: [
          "What you do to one side of the equal sign (=), you MUST do to the other side.",
          "To get rid of addition, use subtraction (and vice versa).",
          "To get rid of multiplication, divide both sides."
        ],
        dadExample: "If x + 7 = 15, subtract 7 from both sides: x = 15 - 7 -> x = 8. Smooth as an aerial goal in Rocket League!"
      },
      memorizationItems: [
        { term: "Inverse of Addition (+)", definition: "Subtraction (-)", type: "flashcard" },
        { term: "Inverse of Subtraction (-)", definition: "Addition (+)", type: "flashcard" },
        { term: "Inverse of Multiplication (×)", definition: "Division (÷)", type: "flashcard" },
        { term: "Inverse of Division (÷)", definition: "Multiplication (×)", type: "flashcard" }
      ],
      quizQuestions: [
        {
          id: 'cq1',
          type: 'multiple-choice',
          question: "Solve for x: x + 9 = 23",
          options: ["x = 32", "x = 14", "x = 12", "x = 16"],
          correctIndex: 1,
          explanation: "Subtract 9 from both sides: 23 - 9 = 14. Clean play!"
        },
        {
          id: 'cq2',
          type: 'multiple-choice',
          question: "Solve for y: 4y = 36",
          options: ["y = 9", "y = 8", "y = 40", "y = 32"],
          correctIndex: 0,
          explanation: "Divide both sides by 4: 36 / 4 = 9. Right on target!"
        },
        {
          id: 'cq3',
          type: 'multiple-choice',
          question: "Solve for m: m - 12 = 18",
          options: ["m = 6", "m = 30", "m = 28", "m = 15"],
          correctIndex: 1,
          explanation: "Add 12 to both sides: 18 + 12 = 30. Touchdown!"
        },
        {
          id: 'cq4',
          type: 'multiple-choice',
          question: "In FIFA, Our striker scored 3 times as many goals as his opponent (3g). If he scored 6 goals (3g = 6), how many did his opponent score?",
          options: ["g = 2", "g = 3", "g = 18", "g = 9"],
          correctIndex: 0,
          explanation: "3g = 6 -> divide by 3 -> g = 2 goals!"
        },
        {
          id: 'cq5',
          type: 'multiple-choice',
          question: "Solve for k: k / 5 = 7",
          options: ["k = 12", "k = 2", "k = 35", "k = 25"],
          correctIndex: 2,
          explanation: "Multiply both sides by 5: 7 × 5 = 35. Calculated!"
        }
      ],
      attempts: [
        {
          attemptNumber: 1,
          timestamp: '2026-10-13T17:00:00Z',
          score: 3,
          total: 5,
          percentage: 60,
          timeSeconds: 95,
          pacingVerdict: 'tooFast',
          dadFeedback: "Fumbled on problem #3 because you subtracted instead of adding inverse! Slow down your turbo boost!"
        },
        {
          attemptNumber: 2,
          timestamp: '2026-10-14T17:45:00Z',
          score: 4,
          total: 5,
          percentage: 80,
          timeSeconds: 180,
          pacingVerdict: 'thoughtful',
          dadFeedback: "Much better pace! Nice pacing! Isolated the variables with confidence. One small math slip on problem 5."
        },
        {
          attemptNumber: 3,
          timestamp: '2026-10-16T16:15:00Z',
          score: 5,
          total: 5,
          percentage: 100,
          timeSeconds: 210,
          pacingVerdict: 'thoughtful',
          dadFeedback: "🔥 100% PERFECT! Like a buzzer-beater 3-pointer! Outstanding focus and discipline!"
        }
      ]
    }
  ];

  // ==========================================
  // 3. PROGRESSION ENGINE (SVG GRAPH)
  // ==========================================
  function renderUnitProgression(unit, student, isStudent = false) {
    const attempts = unit.attempts || [];
    if (attempts.length === 0) {
      return `
        <div class="empty-attempts-card text-center p-6 bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl">
          <div class="text-4xl mb-2">🎯</div>
          <h4 class="font-bold text-slate-800 text-lg">No Quiz Attempts Yet</h4>
          <p class="text-slate-500 text-sm max-w-sm mx-auto mb-4">
            ${isStudent
              ? `Once you complete the quiz for this unit, you'll see a progression graph showing how your score and pacing improve across Attempt 1, 2, 3, and beyond!`
              : `Once ${escapeHtml(student.name)} completes the quiz for this unit, you'll see a complete progression graph showing how their score and pacing improve across Attempt 1, 2, 3, and beyond!`}
          </p>
          ${isStudent ? `
            <button type="button" data-action="start-quiz" data-unit-id="${escapeHtml(unit.id)}" class="px-5 py-2.5 rounded-xl font-bold text-white bg-blue-600 hover:bg-blue-700 shadow-md transition-all active:scale-95">
              Take First Quiz Attempt
            </button>
          ` : ''}
        </div>
      `;
    }

    const latestAttempt = attempts[attempts.length - 1];
    const firstAttempt = attempts[0];
    const bestAttempt = [...attempts].sort((a, b) => b.percentage - a.percentage)[0];
    const scoreDelta = latestAttempt.percentage - firstAttempt.percentage;
    const hasMultipleAttempts = attempts.length > 1;

    const svgChart = generateProgressionSVG(attempts, student);

    return `
      <div class="progression-view-container space-y-6">
        <div class="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div class="flex items-center gap-2 mb-1">
              <span class="text-xs font-black uppercase tracking-wider px-2.5 py-1 rounded-full ${unit.subject === 'Math' ? 'bg-indigo-100 text-indigo-700' : unit.subject === 'Spelling' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}">
                ${escapeHtml(unit.subject)}
              </span>
              <span class="text-xs text-slate-500 font-medium">${escapeHtml(unit.dateAdded)}</span>
            </div>
            <h3 class="text-xl font-extrabold text-slate-900">${escapeHtml(unit.title)}</h3>
            <p class="text-sm text-slate-600 mt-0.5">${escapeHtml(unit.notes || 'Interactive study unit with quizzes and memorization exercises.')}</p>
          </div>

          <div class="flex items-center gap-3">
            <div class="text-center px-4 py-2 bg-slate-50 rounded-xl border border-slate-200">
              <div class="text-xs text-slate-500 uppercase font-semibold">Attempts</div>
              <div class="text-2xl font-black text-slate-800">${attempts.length}</div>
            </div>
            <div class="text-center px-4 py-2 rounded-xl border ${latestAttempt.percentage >= 80 ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'}">
              <div class="text-xs uppercase font-semibold">Latest Score</div>
              <div class="text-2xl font-black">${Number(latestAttempt.percentage)}% <span class="text-xs font-normal">(${Number(latestAttempt.score)}/${Number(latestAttempt.total)})</span></div>
            </div>
            <button type="button" data-action="start-quiz" data-unit-id="${escapeHtml(unit.id)}" class="px-4 py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl shadow-md transition-all active:scale-95 flex items-center gap-2 text-sm">
              <span>📝 Retake (Attempt #${attempts.length + 1})</span>
            </button>
          </div>
        </div>

        <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between mb-4 pb-3 border-b border-slate-100 gap-2">
            <div>
              <h4 class="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <span>📈</span>
                <span>Attempt-by-Attempt Score & Pacing Curve</span>
              </h4>
              <p class="text-xs text-slate-500">
                ${isStudent
                  ? 'Tracking your performance progression across each attempt'
                  : `Tracking ${escapeHtml(student.name)}'s performance progression across each attempt`}
              </p>
            </div>
            <div class="flex items-center gap-2">
              ${hasMultipleAttempts ? `
                <span class="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full ${scoreDelta > 0 ? 'bg-emerald-100 text-emerald-800' : scoreDelta === 0 ? 'bg-blue-100 text-blue-800' : 'bg-rose-100 text-rose-800'}">
                  ${scoreDelta > 0 ? `▲ +${scoreDelta}% Growth` : scoreDelta === 0 ? '✦ Score Maintained' : `▼ ${scoreDelta}% Change`}
                </span>
              ` : `
                <span class="text-xs text-slate-400 italic">Complete another attempt to see score growth</span>
              `}
            </div>
          </div>

          <div class="w-full overflow-x-auto pb-2">
            ${svgChart}
          </div>

          <div class="mt-5 p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-3">
            <div class="text-2xl">💡</div>
            <div class="text-xs text-amber-900 leading-relaxed">
              <strong class="font-bold text-amber-950">Dad's Pacing Rule of Thumb:</strong> 
              Notice how higher scores consistently align with spending thoughtful seconds per question. 
              ${latestAttempt.pacingVerdict === 'thoughtful' 
                ? `<span class="font-bold text-emerald-800">${isStudent ? `You took your time (${formatSeconds(latestAttempt.timeSeconds)}) and showed true mastery!` : `${escapeHtml(student.name)} took their time (${formatSeconds(latestAttempt.timeSeconds)}) and showed true mastery!`}</span>`
                : latestAttempt.pacingVerdict === 'tooFast'
                  ? `<span class="font-bold text-rose-800">${isStudent ? `You moved pretty fast (${formatSeconds(latestAttempt.timeSeconds)}). Slow down and double-check your answers on the next attempt!` : `${escapeHtml(student.name)} zoomed quickly (${formatSeconds(latestAttempt.timeSeconds)}). Encourage them to slow down and check their answers on the next attempt!`}</span>`
                  : `<span class="font-bold text-blue-800">${isStudent ? `You kept a steady pace (${formatSeconds(latestAttempt.timeSeconds)}). Take a few extra seconds on tricky questions to push for 100%!` : `${escapeHtml(student.name)} kept a steady pace (${formatSeconds(latestAttempt.timeSeconds)}). Encourage them to double-check tricky questions!`}</span>`
              }
            </div>
          </div>
        </div>

        <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
          <h4 class="text-base font-extrabold text-slate-900 mb-4 flex items-center gap-2">
            <span>📋</span>
            <span>Detailed Breakdown of Each Attempt</span>
          </h4>

          <div class="space-y-3">
            ${attempts.slice().reverse().map((att, idx) => {
              const attemptIdx = attempts.length - idx;
              const isLatest = idx === 0;
              const isBest = att.percentage === bestAttempt.percentage;
              
              return `
                <div class="p-4 rounded-xl border ${isLatest ? 'border-indigo-300 bg-indigo-50/40' : 'border-slate-200 bg-white'} hover:shadow-sm transition-all">
                  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div class="flex items-center gap-3">
                      <div class="w-10 h-10 rounded-full flex items-center justify-center font-black text-sm ${att.percentage >= 80 ? 'bg-emerald-100 text-emerald-700' : att.percentage >= 60 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-700'}">
                        #${Number(att.attemptNumber) || attemptIdx}
                      </div>
                      <div>
                        <div class="flex items-center gap-2">
                          <span class="font-bold text-slate-900">Attempt #${Number(att.attemptNumber) || attemptIdx}</span>
                          ${isLatest ? '<span class="text-[10px] uppercase font-black bg-indigo-600 text-white px-2 py-0.5 rounded-full">Most Recent</span>' : ''}
                          ${isBest ? '<span class="text-[10px] uppercase font-black bg-amber-500 text-white px-2 py-0.5 rounded-full">Top Score 🏆</span>' : ''}
                        </div>
                        <div class="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                          <span>📅 ${formatDate(att.timestamp)}</span>
                          <span>•</span>
                          <span>⏱️ Duration: <strong>${formatSeconds(att.timeSeconds)}</strong></span>
                        </div>
                      </div>
                    </div>

                    <div class="flex items-center gap-4">
                      <div class="text-right">
                        <div class="text-xl font-black ${att.percentage >= 80 ? 'text-emerald-600' : att.percentage >= 60 ? 'text-amber-600' : 'text-rose-600'}">
                          ${Number(att.percentage) || 0}%
                        </div>
                        <div class="text-xs text-slate-500 font-medium">
                          ${Number(att.score) || 0} of ${Number(att.total) || 0} correct
                        </div>
                      </div>
                      <div class="px-2.5 py-1 rounded-lg text-xs font-semibold ${att.pacingVerdict === 'thoughtful' ? 'bg-emerald-100 text-emerald-800' : att.pacingVerdict === 'tooFast' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'}">
                        ${att.pacingVerdict === 'thoughtful' ? '🎯 Thoughtful Focus' : att.pacingVerdict === 'tooFast' ? '⚡ Rushed Pacing' : '⏱️ Steady Rhythm'}
                      </div>
                    </div>
                  </div>

                  ${att.dadFeedback ? `
                    <div class="mt-3 pt-3 border-t border-slate-100 flex items-start gap-2.5 text-xs text-slate-700">
                      <span class="text-base select-none">💬</span>
                      <div>
                        <strong class="font-bold text-slate-900">Dad's Commentary:</strong>
                        <span class="italic text-slate-600">"${escapeHtml(att.dadFeedback)}"</span>
                      </div>
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    `;
  }

  function generateProgressionSVG(attempts, student) {
    const width = 640;
    const height = 220;
    const paddingLeft = 50;
    const paddingRight = 40;
    const paddingTop = 30;
    const paddingBottom = 40;

    const chartWidth = width - paddingLeft - paddingRight;
    const chartHeight = height - paddingTop - paddingBottom;
    const yLevels = [0, 20, 40, 60, 80, 100];

    const points = attempts.map((att, i) => {
      const x = attempts.length === 1 
        ? paddingLeft + chartWidth / 2 
        : paddingLeft + (i / (attempts.length - 1)) * chartWidth;
      const y = paddingTop + chartHeight - (att.percentage / 100) * chartHeight;
      return { x, y, ...att, index: i };
    });

    let pathD = '';
    let areaD = '';
    if (points.length === 1) {
      pathD = `M ${points[0].x - 30} ${points[0].y} L ${points[0].x + 30} ${points[0].y}`;
    } else {
      pathD = points.reduce((acc, p, i) => {
        return i === 0 ? `M ${p.x} ${p.y}` : `${acc} L ${p.x} ${p.y}`;
      }, '');
      areaD = `${pathD} L ${points[points.length - 1].x} ${paddingTop + chartHeight} L ${points[0].x} ${paddingTop + chartHeight} Z`;
    }

    const primaryColor = student.id === 'student_ms' ? '#2563eb' : '#f59e0b';

    return `
      <svg viewBox="0 0 ${width} ${height}" class="w-full max-w-[640px] mx-auto overflow-visible select-none" style="min-width: 320px;">
        <defs>
          <linearGradient id="grad-${student.id}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${primaryColor}" stop-opacity="0.3" />
            <stop offset="100%" stop-color="${primaryColor}" stop-opacity="0.0" />
          </linearGradient>
        </defs>

        ${yLevels.map(pct => {
          const y = paddingTop + chartHeight - (pct / 100) * chartHeight;
          const isTarget = pct === 80;
          return `
            <line x1="${paddingLeft}" y1="${y}" x2="${width - paddingRight}" y2="${y}" 
                  stroke="${isTarget ? '#10b981' : '#e2e8f0'}" 
                  stroke-width="${isTarget ? '1.5' : '1'}" 
                  stroke-dasharray="${isTarget ? '4 3' : 'none'}" />
            <text x="${paddingLeft - 8}" y="${y + 4}" fill="${isTarget ? '#059669' : '#94a3b8'}" 
                  font-size="10" font-weight="${isTarget ? 'bold' : 'normal'}" text-anchor="end">
              ${pct}%
            </text>
          `;
        }).join('')}

        <text x="${width - paddingRight}" y="${paddingTop + chartHeight - (80 / 100) * chartHeight - 6}" 
              fill="#059669" font-size="9" font-weight="bold" text-anchor="end">
          Target Mastery (80%)
        </text>

        ${areaD ? `<path d="${areaD}" fill="url(#grad-${student.id})" />` : ''}

        <path d="${pathD}" fill="none" stroke="${primaryColor}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />

        ${points.map((p, i) => {
          const isMastered = p.percentage >= 80;
          const nodeColor = isMastered ? '#10b981' : p.percentage >= 60 ? '#f59e0b' : '#ef4444';
          const labelY = p.y < 50 ? p.y + 22 : p.y - 12;

          return `
            <g class="cursor-pointer">
              <circle cx="${p.x}" cy="${p.y}" r="8" fill="${nodeColor}" fill-opacity="0.2" />
              <circle cx="${p.x}" cy="${p.y}" r="5" fill="${nodeColor}" stroke="#ffffff" stroke-width="2" />
              <rect x="${p.x - 22}" y="${labelY - 10}" width="44" height="18" rx="6" fill="#1e293b" />
              <text x="${p.x}" y="${labelY + 2}" fill="#ffffff" font-size="10" font-weight="bold" text-anchor="middle">
                ${Number(p.percentage) || 0}%
              </text>
              <text x="${p.x}" y="${paddingTop + chartHeight + 16}" fill="#334155" font-size="11" font-weight="bold" text-anchor="middle">
                Attempt #${Number(p.attemptNumber) || (i + 1)}
              </text>
              <text x="${p.x}" y="${paddingTop + chartHeight + 28}" fill="#64748b" font-size="9" text-anchor="middle">
                ⏱️ ${formatSeconds(p.timeSeconds)}
              </text>
            </g>
          `;
        }).join('')}
      </svg>
    `;
  }

  function formatSeconds(secs) {
    if (!secs && secs !== 0) return '0s';
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}m ${s < 10 ? '0' : ''}${s}s`;
  }

  function formatDate(isoString) {
    if (!isoString) return 'Recent';
    try {
      const d = new Date(isoString);
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return 'Recent';
    }
  }

  // ==========================================
  // 4. GEMINI API & SMART VISION ENGINE (MULTI-PAGE & VIDEO & DIAGRAMS)
  // ==========================================
  const GEMINI_API_STORAGE_KEY = 'dadwork_gemini_api_key';

  function getGeminiApiKey() {
    return localStorage.getItem(GEMINI_API_STORAGE_KEY) || '';
  }

  function setGeminiApiKey(key) {
    if (!key) {
      localStorage.removeItem(GEMINI_API_STORAGE_KEY);
    } else {
      localStorage.setItem(GEMINI_API_STORAGE_KEY, key.trim());
    }
  }

  async function extractDocxTextFallback(arrayBuffer) {
    if (!arrayBuffer) return '';
    try {
      const decoder = new TextDecoder('utf-8', { fatal: false });
      const str = decoder.decode(arrayBuffer);
      const matches = str.match(/<w:t[^>]*>([^<]+)<\/w:t>/g);
      if (matches && matches.length > 0) {
        return matches.map(m => m.replace(/<[^>]+>/g, '')).join(' ').trim();
      }
    } catch (e) {
      console.warn('Fallback docx parsing error:', sanitizeErrorMessage(e?.message));
    }
    return '';
  }

  async function extractPdfText(dataUrlOrArrayBuffer) {
    if (!dataUrlOrArrayBuffer) return '';
    try {
      if (window.pdfjsLib) {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        const loadingTask = window.pdfjsLib.getDocument(dataUrlOrArrayBuffer);
        const pdf = await loadingTask.promise;
        let textParts = [];
        const pagesToRead = Math.min(pdf.numPages, 10);
        for (let i = 1; i <= pagesToRead; i++) {
          const page = await pdf.getPage(i);
          const content = await page.getTextContent();
          const pageStr = content.items.map(it => it.str).join(' ').trim();
          if (pageStr) textParts.push(`[Page ${i}]: ${pageStr}`);
        }
        return textParts.join('\n');
      }
    } catch (e) {
      console.warn('PDF text extraction error:', sanitizeErrorMessage(e?.message));
    }
    return '';
  }

  function compressImageFile(file, maxDim = 1400, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          let w = img.width;
          let h = img.height;
          if (!w || !h) {
            reject(new Error('Image has invalid dimensions and could not be processed safely.'));
            return;
          }
          if (w > maxDim || h > maxDim) {
            if (w > h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas context unavailable for EXIF metadata stripping.'));
            return;
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = () => reject(new Error('Unsupported or unreadable image format (e.g., HEIC). Please upload JPEG, PNG, or WEBP.'));
        img.src = e.target.result;
      };
      reader.onerror = () => reject(new Error('Could not read image file.'));
      reader.readAsDataURL(file);
    });
  }

  async function testGeminiApiKey(key) {
    if (!key || !key.trim()) return { ok: false, message: 'Please enter a Gemini API Key.' };
    try {
      const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key.trim()
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: "Hello! Reply with the single word 'READY'." }] }]
        })
      });
      if (!response.ok) {
        let errMsg = response.statusText;
        try {
          const errData = await response.json();
          errMsg = errData.error?.message || errMsg;
        } catch(je) {}
        return { ok: false, message: `Google Gemini API Error (${response.status}): ${sanitizeErrorMessage(errMsg)}` };
      }
      return { ok: true, message: 'Connection verified! Gemini 1.5 Flash Vision is active and ready to read your homework packets.' };
    } catch (e) {
      return { ok: false, message: sanitizeErrorMessage(e?.message || 'Network connection failed') };
    }
  }

  async function analyzeWorksheetPacket(pages, preferredStudentId) {
    const apiKey = getGeminiApiKey();
    if (!apiKey) {
      throw new Error("NO_API_KEY");
    }

    const normStudentId = normalizeStudentId(preferredStudentId);
    const isMiddleSchool = normStudentId === 'student_ms';
    const pageCount = pages ? pages.length : 1;
    const promptText = `
You are the AI engine for "DadWork", an interactive homework app for two student profiles:
- "student_ms" (Middle School). Interests: Marvel movies (Avengers, Spider-Man, Iron Man), Soccer & FIFA, WWE wrestling, NBA basketball, NFL football, video games (Fortnite, Rocket League).
- "student_es" (Elementary School). Interests: TV shows (Henry Danger / Captain Man), Roblox games (Dandy's World), Minions movies (bananas, silly laughs), Peppa Pig (Daddy Pig muddy puddles), books (Dog Man by Dav Pilkey, Diary of a Wimpy Kid "Zoo-Wee Mama!").

PRIVACY RULE: Do NOT extract, repeat, or include any student full names, first/last names, school names, teacher names, home addresses, phone numbers, emails, or birthdates anywhere in the JSON output.

ANALYZE THIS MULTI-PAGE HOMEWORK PACKET / STUDY GUIDE / ATTACHED FILES (Containing ${pageCount} file(s)/page(s)):
1. Review all pages, documents, photos, and attached materials in order.
2. Check if the homework is a BIOLOGICAL or SCIENTIFIC DIAGRAM to label (e.g., insect/bug parts, flower parts, plant/tree, cell, or human organ).
   If so, set "diagramType" to "insect" or "flower". If not, set "diagramType" to null.
3. Assign "studentId" to "${normStudentId}" unless grade-level difficulty clearly indicates "${isMiddleSchool ? 'student_es' : 'student_ms'}".
4. Identify School Subject ("Math", "Spelling", "Vocabulary", "Science", "Social Studies", "Reading", etc.).
5. Determine a clear, accurate Unit Title summarizing the actual topic of the homework (without personal names).
6. Synthesize the whole packet / document:
   a) A unified study guide / kitchen table lesson explaining how to perform all exercises across the packet/document. Use dad humor tailored to ${isMiddleSchool ? "Middle School interests (Marvel, FIFA, Fortnite)" : "Elementary School interests (Minions, Dog Man, Henry Danger)"}.
   b) 4 to 8 key memorization items / flashcards / vocabulary rules directly extracted from the homework.
   c) A comprehensive quiz with between 5 and 10 questions (never more than 10) directly testing the exact exercises and problems from the packet. If it is a biological diagram, include diagram identification questions with "diagramType" and "activeMarker" (A, B, C, D, E).

Return strict raw JSON with:
{
  "studentId": "student_ms" | "student_es",
  "subject": "Math" | "Spelling" | "Science" | "Social Studies" | "Reading" | "...",
  "diagramType": "insect" | "flower" | null,
  "title": "Title",
  "notes": "Extracted summary of what was covered across the ${pageCount} file(s)",
  "studyGuide": {
    "summary": "...",
    "keyRules": ["Rule 1", "Rule 2", "Rule 3"],
    "dadExample": "..."
  },
  "memorizationItems": [
    { "term": "...", "definition": "...", "type": "flashcard" | "spelling" }
  ],
  "quizQuestions": [
    {
      "id": "q1",
      "type": "multiple-choice",
      "diagramType": "insect" | "flower" | null,
      "activeMarker": "A" | "B" | "C" | "D" | "E" | null,
      "question": "...",
      "options": ["A", "B", "C", "D"],
      "correctIndex": 0,
      "explanation": "..."
    }
  ]
}
`;

    const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent';

    const parts = [{ text: promptText }];
    pages.forEach((p, idx) => {
      const safeDocLabel = `Document ${idx + 1}`;
      if (p.extractedText && (p.isDocx || p.isDoc || p.isTxt)) {
        parts.push({
          text: `\n\n=== ATTACHED HOMEWORK ${safeDocLabel} ===\n${sanitizePiiText(p.extractedText)}\n=== END DOCUMENT ===\n`
        });
      } else if (p.isPdf) {
        if (p.extractedText) {
          parts.push({
            text: `\n\n=== EXTRACTED PDF TEXT (${safeDocLabel}) ===\n${sanitizePiiText(p.extractedText)}\n=== END PDF TEXT ===\n`
          });
        }
        const pdfPayload = p.transientData || p.data || '';
        if (pdfPayload) {
          const base64Clean = pdfPayload.includes('base64,') ? pdfPayload.split('base64,')[1] : pdfPayload;
          parts.push({
            inlineData: {
              mimeType: 'application/pdf',
              data: base64Clean
            }
          });
        }
      } else {
        const mediaPayload = p.transientData || p.data || '';
        if (mediaPayload) {
          const base64Clean = mediaPayload.includes('base64,') ? mediaPayload.split('base64,')[1] : mediaPayload;
          parts.push({
            inlineData: {
              mimeType: p.mimeType || (p.isVideo ? 'video/mp4' : 'image/jpeg'),
              data: base64Clean
            }
          });
        }
      }
    });

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { temperature: 0.3, maxOutputTokens: 3000, responseMimeType: "application/json" }
      })
    });

    if (!response.ok) {
      let errDetails = response.statusText;
      try {
        const errJson = await response.json();
        errDetails = errJson.error?.message || errDetails;
      } catch(je) {}
      throw new Error(`Google Gemini Error (${response.status}): ${sanitizeErrorMessage(errDetails)}`);
    }
    const data = await response.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      throw new Error("Gemini returned an empty response candidate.");
    }
    const clean = text.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    const parsed = JSON.parse(clean);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Gemini returned an invalid study unit structure.');
    }
    return sanitizeUnitObject(parsed, normStudentId, true);
  }

  function simulateMultiPageAnalysis(pages, preferredStudentId) {
    const isMiddleSchool = normalizeStudentId(preferredStudentId) === 'student_ms';
    const pageCount = pages ? pages.length : 1;
    const allText = (pages || []).map(p => sanitizePiiText(p.extractedText || '').toLowerCase()).join(' ');
    const combined = allText;

    const firstDocName = isMiddleSchool ? "Middle School Study Packet" : "Elementary Study Packet";

    // Math Detection
    if (combined.includes('math') || combined.includes('fraction') || combined.includes('multiply') || combined.includes('algebra') || combined.includes('division')) {
      if (isMiddleSchool) {
        return {
          studentId: 'student_ms',
          subject: 'Math',
          diagramType: null,
          title: `Fractions & Proportions (${firstDocName})`,
          notes: `Parsed ${pageCount} document(s) on fractions, ratios, and problem solving.`,
          studyGuide: {
            summary: "Math is all about tactical gameplans—treat fractions like splitting up FIFA tournament brackets!",
            keyRules: [
              "Finding Common Denominators: Like aligning your squad before kickoff.",
              "Cross-Multiplication: The ultimate striker pass across the field.",
              "Simplify: Always reduce your final answer to lowest terms for clean points."
            ],
            dadExample: "If you have 3/4 of a pizza and your brother eats 1/2, convert 1/2 to 2/4. 3/4 - 2/4 = 1/4 pizza left for Dad! High IQ move!"
          },
          memorizationItems: [
            { term: "Numerator", definition: "Top number showing how many parts we have", type: "flashcard" },
            { term: "Denominator", definition: "Bottom number showing total parts in the whole", type: "flashcard" },
            { term: "Reciprocal", definition: "Flipping a fraction upside down (e.g., 3/4 becomes 4/3)", type: "flashcard" },
            { term: "Improper Fraction", definition: "A fraction where the numerator is greater than or equal to the denominator", type: "flashcard" }
          ],
          quizQuestions: [
            {
              id: 'q1',
              type: 'multiple-choice',
              question: "What is 3/4 + 1/8 in simplest form?",
              options: ["4/12", "7/8", "1/2", "5/8"],
              correctIndex: 1,
              explanation: "Convert 3/4 into 6/8. Then 6/8 + 1/8 = 7/8! Top shelf snipe!"
            },
            {
              id: 'q2',
              type: 'multiple-choice',
              question: "When dividing two fractions, what step do you take with the second fraction?",
              options: ["Square it", "Add 1 to the denominator", "Find its reciprocal (flip it) and multiply", "Subtract from 1"],
              correctIndex: 2,
              explanation: "Keep, Change, Flip! Flip the second fraction and multiply like a Rocket League aerial redirect!"
            }
          ]
        };
      } else {
        return {
          studentId: 'student_es',
          subject: 'Math',
          diagramType: null,
          title: `Math Super Mission: ${firstDocName}`,
          notes: `Parsed ${pageCount} document(s) for Elementary math adventures.`,
          studyGuide: {
            summary: "Captain Man and Kid Danger are cracking super addition and multiplication codes today!",
            keyRules: [
              "Line up numbers neatly in columns.",
              "Carry the 1 when your column reaches 10 or more.",
              "Double check your work like Bark Knight sniffing for clues!"
            ],
            dadExample: "If Minions have 5 bananas and Bob steals 2, you have 3 bananas. Zoo-Wee Mama, that was easy!"
          },
          memorizationItems: [
            { term: "Sum", definition: "The answer when you add numbers together", type: "flashcard" },
            { term: "Difference", definition: "The answer when you subtract numbers", type: "flashcard" },
            { term: "Product", definition: "The result of multiplying numbers", type: "flashcard" }
          ],
          quizQuestions: [
            {
              id: 'q1',
              type: 'multiple-choice',
              question: "What is 24 + 38?",
              options: ["52", "62", "58", "60"],
              correctIndex: 1,
              explanation: "4 + 8 = 12 (write 2, carry 1). 1 + 2 + 3 = 6. Answer is 62! Super brain power!"
            }
          ]
        };
      }
    }

    // Spelling / Vocab Detection
    if (combined.includes('spell') || combined.includes('vocab') || combined.includes('word') || combined.includes('definition')) {
      return {
        studentId: isMiddleSchool ? 'student_ms' : 'student_es',
        subject: 'Spelling',
        diagramType: null,
        title: `${firstDocName} (Spelling & Vocab Master)`,
        notes: `Extracted vocabulary lists and spelling rules from ${pageCount} document(s).`,
        studyGuide: {
          summary: isMiddleSchool ? "Unlock advanced vocabulary to sound like Tony Stark in the lab!" : "Dog Man and Captain Man spelling mission! Sound it out loud!",
          keyRules: [
            "Break words down into syllables.",
            "Watch out for silent letters and vowel pairs.",
            "Say each syllable slowly before writing."
          ],
          dadExample: isMiddleSchool ? "Vocabulary is like assembling the Infinity Gauntlet—each word is another power stone." : "Zoo-Wee Mama! Spelling words right gets you extra dad jokes at dinner!"
        },
        memorizationItems: [
          { term: "Perseverance", definition: "Continuing through difficulty without giving up", type: "spelling" },
          { term: "Magnificent", definition: "Extremely beautiful, elaborate, or impressive", type: "spelling" },
          { term: "Curiosity", definition: "A strong desire to learn or know something", type: "spelling" }
        ],
        quizQuestions: [
          {
            id: 'q1',
            type: 'multiple-choice',
            question: "Which spelling is correct for the word meaning 'not giving up'?",
            options: ["Perseverence", "Perseverance", "Purseverance", "Preseverance"],
            correctIndex: 1,
            explanation: "Perseverance! Notice the 'a' near the end. Pure championship grit!"
          }
        ]
      };
    }

    // Geography / Social Studies Detection
    const isGeography = /geograph|continent|country|countries|capital|state|states|map|border|river|mountain|ocean|equator|latitude|longitude|hemisphere|compass|landform|region|climate|atlas|globe|social studies|world|america|europe|asia|africa/i.test(combined);
    if (isGeography) {
      if (isMiddleSchool) {
        return {
          studentId: 'student_ms',
          subject: 'Social Studies',
          diagramType: null,
          title: `World Geography & Global Studies (${firstDocName})`,
          notes: `Parsed ${pageCount} document(s) on geography, continents, world regions, and map skills.`,
          studyGuide: {
            summary: "Geography is the ultimate world tournament map! Like planning an international FIFA tour or an Avengers global mission across all 7 continents.",
            keyRules: [
              "The 7 Continents: Asia (largest), Africa, North America, South America, Antarctica, Europe, Australia/Oceania.",
              "The 5 Oceans: Pacific (largest & deepest), Atlantic, Indian, Southern, Arctic (smallest/coldest).",
              "Lines of Navigation: The Equator divides North & South Hemispheres (0° Latitude); Prime Meridian divides East & West (0° Longitude).",
              "Compass Rose: Cardinal directions are North, South, East, West (Never Eat Soggy Waffles!)."
            ],
            dadExample: "If you're flying from the FIFA stadium in London to Buenos Aires, you're crossing the Prime Meridian and the Equator from the Northern to the Southern Hemisphere! Pure tactical navigation!"
          },
          memorizationItems: [
            { term: "Equator", definition: "Imaginary line at 0° latitude dividing the Northern and Southern Hemispheres", type: "flashcard" },
            { term: "Prime Meridian", definition: "Imaginary line at 0° longitude running through Greenwich, England dividing East and West", type: "flashcard" },
            { term: "Continent", definition: "One of the seven massive continuous expanses of land on Earth", type: "flashcard" },
            { term: "Latitude & Longitude", definition: "Grid coordinates: Latitude lines run flat (East-West); Longitude lines run tall (North-South)", type: "flashcard" },
            { term: "Pacific Ocean", definition: "The largest and deepest of the world's five oceans", type: "flashcard" }
          ],
          quizQuestions: [
            {
              id: 'q1',
              type: 'multiple-choice',
              question: "Which imaginary line sits at 0° Latitude and divides Earth into the Northern and Southern Hemispheres?",
              options: ["The Prime Meridian", "The Tropic of Cancer", "The Equator", "The International Date Line"],
              correctIndex: 2,
              explanation: "The Equator! It's the central belt around Earth at 0° Latitude."
            },
            {
              id: 'q2',
              type: 'multiple-choice',
              question: "What is the largest continent on Earth by both land area and population?",
              options: ["Africa", "North America", "Europe", "Asia"],
              correctIndex: 3,
              explanation: "Asia is the largest continent in both area and population!"
            },
            {
              id: 'q3',
              type: 'multiple-choice',
              question: "Which of the following is the largest and deepest ocean on our planet?",
              options: ["Atlantic Ocean", "Pacific Ocean", "Indian Ocean", "Arctic Ocean"],
              correctIndex: 1,
              explanation: "The Pacific Ocean covers more than 30% of the Earth's surface!"
            },
            {
              id: 'q4',
              type: 'multiple-choice',
              question: "Lines of latitude measure distance north or south of what reference line?",
              options: ["The Equator", "The Prime Meridian", "The South Pole", "The North Star"],
              correctIndex: 0,
              explanation: "Latitude lines run parallel to the Equator (think: Latitude is 'Lat' like 'Ladder' steps)!"
            },
            {
              id: 'q5',
              type: 'multiple-choice',
              question: "How many continents exist on Planet Earth?",
              options: ["5", "6", "7", "8"],
              correctIndex: 2,
              explanation: "7 Continents: Asia, Africa, North America, South America, Antarctica, Europe, and Australia!"
            }
          ]
        };
      } else {
        return {
          studentId: 'student_es',
          subject: 'Social Studies',
          diagramType: null,
          title: `Geography Explorer Mission: ${firstDocName}`,
          notes: `Parsed ${pageCount} document(s) on continents, oceans, and map adventures for our Elementary Hero.`,
          studyGuide: {
            summary: "Captain Man and Kid Danger need your map skills to track villains across all 7 continents and 5 oceans!",
            keyRules: [
              "There are 7 Continents on Earth (huge land masses where people and animals live).",
              "There are 5 Big Oceans (Pacific, Atlantic, Indian, Southern, Arctic).",
              "The Compass Rose shows: North (up), South (down), East (right), West (left). Remember: Never Eat Soggy Waffles!",
              "A Map Legend or Key unlocks what symbols, colors, and roads mean on a map."
            ],
            dadExample: "If the Minions run away looking for bananas in Antarctica, they better pack warm coats because it's at the icy bottom of the world! Zoo-Wee Mama!"
          },
          memorizationItems: [
            { term: "Continent", definition: "A giant piece of land on Earth (there are 7 in total!)", type: "flashcard" },
            { term: "Ocean", definition: "A huge body of salt water covering most of the Earth", type: "flashcard" },
            { term: "Compass Rose", definition: "The map tool showing North, South, East, and West directions", type: "flashcard" },
            { term: "Map Key (Legend)", definition: "The box on a map that explains what colors and symbols stand for", type: "flashcard" },
            { term: "Equator", definition: "The warm middle belt around the center of the Earth", type: "flashcard" }
          ],
          quizQuestions: [
            {
              id: 'q1',
              type: 'multiple-choice',
              question: "How many continents are there on our Earth?",
              options: ["4 continents", "7 continents", "10 continents", "12 continents"],
              correctIndex: 1,
              explanation: "There are 7 continents! Asia, Africa, North America, South America, Antarctica, Europe, and Australia!"
            },
            {
              id: 'q2',
              type: 'multiple-choice',
              question: "On a compass rose, what direction does the top arrow usually point towards?",
              options: ["East", "South", "North", "West"],
              correctIndex: 2,
              explanation: "North points straight up! Never Eat Soggy Waffles: North, East, South, West!"
            },
            {
              id: 'q3',
              type: 'multiple-choice',
              question: "Which of these is the largest ocean on the entire planet?",
              options: ["Pacific Ocean", "Atlantic Ocean", "Arctic Ocean", "Indian Ocean"],
              correctIndex: 0,
              explanation: "The Pacific Ocean is the biggest ocean in the world!"
            },
            {
              id: 'q4',
              type: 'multiple-choice',
              question: "What is the name of the icy continent at the very bottom (South Pole) of the globe?",
              options: ["Africa", "Australia", "Antarctica", "Europe"],
              correctIndex: 2,
              explanation: "Antarctica! Brrr! Home to penguins and freezing ice sheets!"
            },
            {
              id: 'q5',
              type: 'multiple-choice',
              question: "What part of a map explains what all the symbols and colors mean?",
              options: ["The Map Key (or Legend)", "The Ruler", "The Compass", "The Title"],
              correctIndex: 0,
              explanation: "The Map Key (Legend) unlocks the secret code of map symbols! Good detective work!"
            }
          ]
        };
      }
    }

    // Only assign flower diagram if explicitly about flower or plant botany
    const isFlowerDiagram = /flower|petal|stamen|pistil|sepal|pollin|botany/i.test(combined);
    if (isFlowerDiagram) {
      return {
        studentId: isMiddleSchool ? 'student_ms' : 'student_es',
        subject: 'Science',
        diagramType: 'flower',
        title: `Biology & Plant Reproduction (${firstDocName})`,
        notes: `Combined science packet spanning ${pageCount} pages on flower anatomy, pollination, and photosynthesis.`,
        studyGuide: {
          summary: "Plant anatomy is just like a championship team: every part has a distinct blocking or scoring assignment to produce seeds!",
          keyRules: [
            "Petal (Pin A): Bright colorful leaves that attract pollinators like bees and hummingbirds.",
            "Stamen (Pin B): The male organ (anther + filament) that manufactures pollen dust.",
            "Pistil (Pin C): The sticky female organ (stigma, style, ovary) that catches pollen to grow seeds.",
            "Sepal (Pin D): Green protective leaves at the base that shielded the baby bud."
          ],
          dadExample: "Think of pollen like a soccer ball: the Stamen kicks it, the bee carries it, and the sticky Pistil catches it for a goal! Boom!"
        },
        memorizationItems: [
          { term: "Petal", definition: "Colorful leaf designed to attract insect pollinators", type: "flashcard" },
          { term: "Stamen", definition: "The male flower part consisting of anther and filament", type: "flashcard" },
          { term: "Pistil / Carpel", definition: "The female flower part consisting of stigma, style, and ovary", type: "flashcard" },
          { term: "Sepal", definition: "Protective outer green leaves supporting the petals", type: "flashcard" }
        ],
        quizQuestions: [
          {
            id: 'q1',
            type: 'multiple-choice',
            diagramType: 'flower',
            activeMarker: 'A',
            question: "Look at the flower diagram: Which letter points to the PETAL (attracts pollinators)?",
            options: ["Letter B", "Letter A", "Letter D", "Letter E"],
            correctIndex: 1,
            explanation: "Letter A points to the Petal! Flashy like team colors!"
          },
          {
            id: 'q2',
            type: 'multiple-choice',
            diagramType: 'flower',
            activeMarker: 'B',
            question: "Which letter indicates the STAMEN (the male organ producing pollen)?",
            options: ["Letter B", "Letter C", "Letter E", "Letter A"],
            correctIndex: 0,
            explanation: "Letter B is the Stamen (with the yellow anther making pollen)!"
          },
          {
            id: 'q3',
            type: 'multiple-choice',
            diagramType: 'flower',
            activeMarker: 'C',
            question: "Pin C points to the sticky center tube that receives pollen. What is this organ called?",
            options: ["The Stem", "The Petal", "The Pistil (or Carpel)", "The Sepal"],
            correctIndex: 2,
            explanation: "Pin C is the Pistil! Its sticky stigma catches pollen to fertilize seeds in the ovary."
          },
          {
            id: 'q4',
            type: 'multiple-choice',
            diagramType: 'flower',
            activeMarker: 'D',
            question: "Which letter points to the SEPAL (the green leaves protecting the young bud)?",
            options: ["Pin A", "Pin B", "Pin D", "Pin E"],
            correctIndex: 2,
            explanation: "Pin D is the Sepal! Nature's shield for the baby flower bud!"
          },
          {
            id: 'q5',
            type: 'multiple-choice',
            diagramType: 'flower',
            activeMarker: 'E',
            question: "What is the primary function of the STEM (indicated by Pin E)?",
            options: ["To produce seeds", "To attract bees with sweet nectar", "To support the flower and transport water from the roots", "To catch pollen"],
            correctIndex: 2,
            explanation: "The Stem provides structural support and pumps water from the soil up to the flower!"
          }
        ]
      };
    }

    // Only assign insect diagram if explicitly about insects or bugs
    const isInsectDiagram = /insect|bug|thorax|abdomen|antennae|jointed legs|exoskeleton/i.test(combined);
    if (isInsectDiagram) {
      return {
        studentId: isMiddleSchool ? 'student_ms' : 'student_es',
        subject: 'Science',
        diagramType: 'insect',
        title: `Insect Anatomy: Bug Identification (${firstDocName})`,
        notes: `Science packet spanning ${pageCount} pages on identifying insect body parts.`,
        studyGuide: {
          summary: "Every insect in the world has 3 main body segments, 2 feelers, and 6 legs!",
          keyRules: [
            "Head (Pin B): Holds the compound eyes, mouth, and antenna feelers.",
            "Thorax (Pin C): The middle engine! ALL 6 legs and wings connect exclusively to the thorax.",
            "Abdomen (Pin D): The rear section containing the stomach, heart, and stinger.",
            "All insects have exactly 6 legs (3 pairs) and 2 antennae!"
          ],
          dadExample: "A real insect has 6 legs attached to its thorax and a big abdomen like Daddy Pig's tummy! Zoo-Wee Mama!"
        },
        memorizationItems: [
          { term: "Head", definition: "Front segment with eyes, mouth, and antennae", type: "flashcard" },
          { term: "Thorax", definition: "Middle body section where all 6 legs and wings attach", type: "flashcard" },
          { term: "Abdomen", definition: "Rear segment with digestive organs and stinger", type: "flashcard" },
          { term: "6 Legs", definition: "The exact number of jointed legs every insect has", type: "flashcard" }
        ],
        quizQuestions: [
          {
            id: 'q1',
            type: 'multiple-choice',
            diagramType: 'insect',
            activeMarker: 'C',
            question: "Look at the insect diagram: Which letter points to the THORAX (the middle section where all 6 legs attach)?",
            options: ["Letter B", "Letter C (Middle section)", "Letter D", "Letter A"],
            correctIndex: 1,
            explanation: "Letter C is the Thorax! That's the engine room holding all 6 legs and wings!"
          },
          {
            id: 'q2',
            type: 'multiple-choice',
            diagramType: 'insect',
            activeMarker: 'D',
            question: "Look at Pin D on the rear section of the bug. What is this part called?",
            options: ["The Abdomen (Tummy & Organs)", "The Head", "The Thorax", "The Wing"],
            correctIndex: 0,
            explanation: "Letter D is the Abdomen—the bug's tummy and digestion section!"
          },
          {
            id: 'q3',
            type: 'multiple-choice',
            diagramType: 'insect',
            activeMarker: 'A',
            question: "Which letter on the diagram points to the insect's ANTENNAE (used to smell and feel)?",
            options: ["Pin E", "Pin C", "Pin A (Top feelers)", "Pin D"],
            correctIndex: 2,
            explanation: "Pin A points to the antennae! They sniff out food and sense danger like Captain Man!"
          },
          {
            id: 'q4',
            type: 'multiple-choice',
            diagramType: 'insect',
            activeMarker: 'E',
            question: "How many jointed legs (indicated by Pin E) does every true insect have?",
            options: ["4 legs", "6 legs (3 pairs)", "8 legs", "10 legs"],
            correctIndex: 1,
            explanation: "Every insect has exactly 6 legs attached to the thorax!"
          },
          {
            id: 'q5',
            type: 'multiple-choice',
            diagramType: 'insect',
            activeMarker: 'B',
            question: "Which letter points to the HEAD containing the compound eyes and mouthparts?",
            options: ["Pin B", "Pin C", "Pin E", "Pin D"],
            correctIndex: 0,
            explanation: "Pin B is the Head! Where the bug wears its Minion goggles!"
          }
        ]
      };
    }

    // Check if filename is generic (e.g. image.jpg, photo.jpg, IMG_001)
    const isGenericDoc = /^(image|img|photo|camera|dsc|screenshot|pic|picture|scan|frame|file|\d+|download)$/i.test((firstDocName || '').trim());
    const effectiveTopic = isGenericDoc ? (isMiddleSchool ? "STEM Logic & Science Analysis" : "Science & Nature Exploration") : firstDocName;
    const effectiveSubject = isGenericDoc ? 'Science' : 'General Studies';

    return buildSmartStudyUnit(isMiddleSchool ? 'student_ms' : 'student_es', effectiveSubject, effectiveTopic, `Synthesized ${pageCount} document(s) on ${effectiveTopic}.`);
  }

  function buildSmartStudyUnit(studentId, subject, topicTitle, customNotes = '', diagramType = null) {
    const isMiddleSchool = studentId === 'student_ms';
    const cleanTopic = (topicTitle && topicTitle.trim()) ? topicTitle.trim() : (isMiddleSchool ? "Middle School Challenge" : "Elementary Learning Mission");
    const sub = subject || 'General Studies';

    // 1. Math
    if (sub === 'Math' || /math|fraction|division|multiply|addition|subtract|geometry|algebra|number/i.test(cleanTopic)) {
      if (isMiddleSchool) {
        return {
          studentId: 'student_ms',
          subject: 'Math',
          diagramType: null,
          title: `Middle School Math: ${cleanTopic}`,
          notes: customNotes || `Focused math problem solving and equations for Middle School on ${cleanTopic}.`,
          studyGuide: {
            summary: "Tactical math gameplan! Like mapping out a fast break in NBA 2K or an Avengers tactical squad formation.",
            keyRules: [
              "Always balance both sides of an equation.",
              "Look for common factors to reduce fractions or simplify terms.",
              "Take your time to re-check calculation steps before locking in your answer."
            ],
            dadExample: "If the Avengers field 12 heroes and 3/4 of them are flying, 12 × (3/4) = 9 heroes in the air! High IQ math move!"
          },
          memorizationItems: [
            { term: "Variable", definition: "A symbol (usually a letter like x) representing an unknown value", type: "flashcard" },
            { term: "Equation", definition: "A mathematical statement showing that two expressions are equal", type: "flashcard" },
            { term: "Denominator", definition: "The bottom part of a fraction indicating the total units", type: "flashcard" },
            { term: "Product", definition: "The result of multiplying numbers together", type: "flashcard" }
          ],
          quizQuestions: [
            {
              id: 'q1',
              type: 'multiple-choice',
              question: "If 4x + 8 = 28, what is the value of x?",
              options: ["x = 5", "x = 4", "x = 7", "x = 6"],
              correctIndex: 0,
              explanation: "Subtract 8 from both sides: 4x = 20. Divide by 4: x = 5! Pure sharpshooter accuracy!"
            },
            {
              id: 'q2',
              type: 'multiple-choice',
              question: "What is 3/5 expressed as a percentage?",
              options: ["35%", "50%", "60%", "75%"],
              correctIndex: 2,
              explanation: "3/5 = 6/10 = 0.60 = 60%! Clean swish from downtown!"
            },
            {
              id: 'q3',
              type: 'multiple-choice',
              question: "A soccer team won 15 matches and lost 5 matches. What ratio represents wins to total games?",
              options: ["15 to 5", "3 to 4", "1 to 3", "2 to 5"],
              correctIndex: 1,
              explanation: "Total games = 20. 15/20 reduces to 3/4! Elite tournament stats!"
            },
            {
              id: 'q4',
              type: 'multiple-choice',
              question: "What is the perimeter of a rectangle with length 12 cm and width 8 cm?",
              options: ["20 cm", "96 cm", "40 cm", "48 cm"],
              correctIndex: 2,
              explanation: "Perimeter = 2(L + W) = 2(12 + 8) = 2(20) = 40 cm! Locked down defense!"
            },
            {
              id: 'q5',
              type: 'multiple-choice',
              question: "Evaluate: (-3) × 4 + 18",
              options: ["6", "-6", "30", "12"],
              correctIndex: 0,
              explanation: "(-3) × 4 = -12. Then -12 + 18 = 6! Rocket League aerial goal!"
            }
          ]
        };
      } else {
        return {
          studentId: 'student_es',
          subject: 'Math',
          diagramType: null,
          title: `Elementary Math Mission: ${cleanTopic}`,
          notes: customNotes || `Arithmetic and problem solving unit for Elementary on ${cleanTopic}.`,
          studyGuide: {
            summary: "Captain Man and Kid Danger are cracking super addition, subtraction, and multiplication codes today!",
            keyRules: [
              "Line up numbers carefully by tens and ones.",
              "Carry the 1 when numbers add up to 10 or more.",
              "Double check your work like Bark Knight sniffing for clues!"
            ],
            dadExample: "If you get 15 bananas and Gru's Minions steal 6, you still have 9 bananas left! Zoo-Wee Mama!"
          },
          memorizationItems: [
            { term: "Sum", definition: "The total answer when you add numbers together", type: "flashcard" },
            { term: "Difference", definition: "The answer when you subtract one number from another", type: "flashcard" },
            { term: "Product", definition: "The total when you multiply numbers", type: "flashcard" },
            { term: "Even Number", definition: "A number that ends in 0, 2, 4, 6, or 8 and can be split into two equal halves", type: "flashcard" }
          ],
          quizQuestions: [
            {
              id: 'q1',
              type: 'multiple-choice',
              question: "What is 47 + 28?",
              options: ["65", "75", "73", "85"],
              correctIndex: 1,
              explanation: "7 + 8 = 15 (write 5, carry 1). 1 + 4 + 2 = 7. Total is 75! Super brain power!"
            },
            {
              id: 'q2',
              type: 'multiple-choice',
              question: "What is 8 × 4?",
              options: ["28", "32", "36", "24"],
              correctIndex: 1,
              explanation: "8 × 4 = 32! Faster than Captain Man sliding down the Man-Copter tube!"
            },
            {
              id: 'q3',
              type: 'multiple-choice',
              question: "If you have 60 Dandy's World tokens and buys an item for 25 tokens, how many tokens are left?",
              options: ["35 tokens", "45 tokens", "30 tokens", "25 tokens"],
              correctIndex: 0,
              explanation: "60 - 25 = 35 tokens! You're dominating the Dandy's World elevators!"
            },
            {
              id: 'q4',
              type: 'multiple-choice',
              question: "Which of the following is an EVEN number?",
              options: ["17", "23", "38", "41"],
              correctIndex: 2,
              explanation: "38 ends in 8, so it is an even number! Zoo-Wee Mama!"
            },
            {
              id: 'q5',
              type: 'multiple-choice',
              question: "What is 54 ÷ 6?",
              options: ["8", "7", "9", "6"],
              correctIndex: 2,
              explanation: "9 × 6 = 54, so 54 ÷ 6 = 9! High five from Daddy Pig!"
            }
          ]
        };
      }
    }

    // 2. Science
    if (sub === 'Science' || /science|bio|animal|plant|insect|flower|body|cell|habitat|weather|solar|space/i.test(cleanTopic)) {
      if (isMiddleSchool) {
        return {
          studentId: 'student_ms',
          subject: 'Science',
          diagramType: diagramType,
          title: `Life Science & Ecology: ${cleanTopic}`,
          notes: customNotes || `Scientific analysis and lab concepts for Middle School on ${cleanTopic}.`,
          studyGuide: {
            summary: "Stark Industries lab briefing: nature operates on precise physical laws and ecological energy transfers!",
            keyRules: [
              "Producers (plants) create energy from sunlight via photosynthesis.",
              "Consumers eat other organisms to gain calories and nutrients.",
              "Decomposers recycle dead matter back into the soil cycle."
            ],
            dadExample: "Think of an ecosystem like the FIFA pitch: plants are the midfielders setting up plays, herbivores are the forwards, and decomposers sweep the ball back to start again!"
          },
          memorizationItems: [
            { term: "Photosynthesis", definition: "The process plants use to convert sunlight into glucose and oxygen", type: "flashcard" },
            { term: "Ecosystem", definition: "A biological community of interacting organisms and their physical environment", type: "flashcard" },
            { term: "Adaptation", definition: "A genetic trait that helps an organism survive in its environment", type: "flashcard" },
            { term: "Organelle", definition: "A specialized subunit within a cell that has a specific function", type: "flashcard" }
          ],
          quizQuestions: [
            {
              id: 'q1',
              type: 'multiple-choice',
              question: "What gas do green plants absorb from the air during photosynthesis?",
              options: ["Oxygen", "Carbon Dioxide", "Nitrogen", "Helium"],
              correctIndex: 1,
              explanation: "Plants take in Carbon Dioxide (CO2) and release Oxygen! Tony Stark approved!"
            },
            {
              id: 'q2',
              type: 'multiple-choice',
              question: "Which organelle is considered the 'powerhouse of the cell'?",
              options: ["Nucleus", "Mitochondria", "Ribosome", "Cell Wall"],
              correctIndex: 1,
              explanation: "Mitochondria produce ATP cellular energy! Like an Arc Reactor for the cell!"
            },
            {
              id: 'q3',
              type: 'multiple-choice',
              question: "In an ecosystem food chain, what role do green plants occupy?",
              options: ["Primary Consumers", "Apex Predators", "Primary Producers", "Decomposers"],
              correctIndex: 2,
              explanation: "Plants are primary producers because they generate their own food from sunlight!"
            },
            {
              id: 'q4',
              type: 'multiple-choice',
              question: "Which of the following is an example of an abiotic (non-living) factor in an ecosystem?",
              options: ["Sunlight and Temperature", "Bacteria", "Oak Trees", "Earthworms"],
              correctIndex: 0,
              explanation: "Sunlight, water, soil, and temperature are abiotic factors!"
            },
            {
              id: 'q5',
              type: 'multiple-choice',
              question: "What type of symbiotic relationship benefits both organisms involved?",
              options: ["Parasitism", "Commensalism", "Mutualism", "Competition"],
              correctIndex: 2,
              explanation: "Mutualism = Win/Win teamwork! Like Spider-Man and Iron Man teaming up!"
            }
          ]
        };
      } else {
        return {
          studentId: 'student_es',
          subject: 'Science',
          diagramType: diagramType,
          title: `Super Science Mission: ${cleanTopic}`,
          notes: customNotes || `Elementary science concepts and nature discoveries for Elementary on ${cleanTopic}.`,
          studyGuide: {
            summary: "Captain Man and Kid Danger are investigating the wonders of science! Put on your safety goggles!",
            keyRules: [
              "Living things need food, water, air, and shelter to survive.",
              "Observe details carefully using your five senses.",
              "Ask questions and test your predictions like Dog Man on the case!"
            ],
            dadExample: "Minions love bananas because bananas give them energy to build silly contraptions! Zoo-Wee Mama!"
          },
          memorizationItems: [
            { term: "Habitat", definition: "The natural home or environment where an animal or plant lives", type: "flashcard" },
            { term: "Herbivore", definition: "An animal that only eats plants and leaves", type: "flashcard" },
            { term: "Carnivore", definition: "An animal that eats meat and other animals", type: "flashcard" },
            { term: "Metamorphosis", definition: "The big change an animal goes through as it grows (like caterpillar to butterfly)", type: "flashcard" }
          ],
          quizQuestions: [
            {
              id: 'q1',
              type: 'multiple-choice',
              question: "What do all living animals need to survive?",
              options: ["Water, food, and air", "Candy and soda", "A smartphone", "Toy lasers"],
              correctIndex: 0,
              explanation: "All animals need food, water, air, and safe shelter to live and grow!"
            },
            {
              id: 'q2',
              type: 'multiple-choice',
              question: "What is an animal that eats ONLY plants called?",
              options: ["Carnivore", "Herbivore", "Omnivore", "Insectivore"],
              correctIndex: 1,
              explanation: "An herbivore eats delicious greens, plants, and bananas! Like Bob the Minion!"
            },
            {
              id: 'q3',
              type: 'multiple-choice',
              question: "What baby creature hatches from an egg before turning into a butterfly?",
              options: ["Tadpole", "Caterpillar", "Puppy", "Bird"],
              correctIndex: 1,
              explanation: "A caterpillar hatches, munches on leaves, makes a chrysalis, and becomes a butterfly!"
            },
            {
              id: 'q4',
              type: 'multiple-choice',
              question: "Which habitat is very cold, icy, and home to emperor penguins?",
              options: ["Tropical Rainforest", "Desert", "Polar Region / Antarctica", "Ocean Coral Reef"],
              correctIndex: 2,
              explanation: "Polar regions like Antarctica are freezing cold! Brrr! Put on a coat!"
            },
            {
              id: 'q5',
              type: 'multiple-choice',
              question: "What part of a tree acts like a sponge to drink water from the soil?",
              options: ["The leaves", "The bark", "The roots", "The branches"],
              correctIndex: 2,
              explanation: "The roots anchor the tree and soak up cool water and minerals from the ground!"
            }
          ]
        };
      }
    }

    // 3. Social Studies / Geography
    if (sub === 'Social Studies' || /geograph|continent|map|history|country|state|capital/i.test(cleanTopic)) {
      if (isMiddleSchool) {
        return {
          studentId: 'student_ms',
          subject: 'Social Studies',
          diagramType: null,
          title: `World Geography & Global Studies: ${cleanTopic}`,
          notes: customNotes || `Global navigation and history studies for Middle School on ${cleanTopic}.`,
          studyGuide: {
            summary: "Tactical map briefing: understand the globe like the Avengers planning an international mission across all 7 continents!",
            keyRules: [
              "Continents: Asia, Africa, North America, South America, Antarctica, Europe, Australia/Oceania.",
              "Oceans: Pacific, Atlantic, Indian, Southern, Arctic.",
              "Lines of Navigation: The Equator (0° Latitude) and Prime Meridian (0° Longitude)."
            ],
            dadExample: "If you're flying to a FIFA tournament in London, you're crossing the Prime Meridian into the Eastern Hemisphere!"
          },
          memorizationItems: [
            { term: "Equator", definition: "0° Latitude dividing Northern and Southern Hemispheres", type: "flashcard" },
            { term: "Prime Meridian", definition: "0° Longitude running through Greenwich, England", type: "flashcard" },
            { term: "Continent", definition: "One of the 7 massive landmasses on Earth", type: "flashcard" }
          ],
          quizQuestions: [
            {
              id: 'q1',
              type: 'multiple-choice',
              question: "Which line of latitude circles the exact middle of the globe at 0 degrees?",
              options: ["Prime Meridian", "Equator", "Tropic of Cancer", "Arctic Circle"],
              correctIndex: 1,
              explanation: "The Equator sits right at 0° latitude!"
            },
            {
              id: 'q2',
              type: 'multiple-choice',
              question: "Which continent is the largest both by land area and human population?",
              options: ["Africa", "North America", "Asia", "Europe"],
              correctIndex: 2,
              explanation: "Asia is the largest continent in the world!"
            },
            {
              id: 'q3',
              type: 'multiple-choice',
              question: "Which of the five world oceans is the largest and deepest?",
              options: ["Atlantic Ocean", "Indian Ocean", "Pacific Ocean", "Arctic Ocean"],
              correctIndex: 2,
              explanation: "The Pacific Ocean covers more area than all the Earth's land combined!"
            }
          ]
        };
      } else {
        return {
          studentId: 'student_es',
          subject: 'Social Studies',
          diagramType: null,
          title: `Geography Explorer Mission: ${cleanTopic}`,
          notes: customNotes || `Continents, oceans, and map reading adventures for Elementary on ${cleanTopic}.`,
          studyGuide: {
            summary: "Captain Man and Kid Danger need your map skills to track villains across all 7 continents!",
            keyRules: [
              "There are 7 Continents on Earth where people and animals live.",
              "There are 5 Big Oceans (Pacific, Atlantic, Indian, Southern, Arctic).",
              "Never Eat Soggy Waffles: North (up), East (right), South (down), West (left)!"
            ],
            dadExample: "If Minions go looking for bananas in Antarctica, they better pack heavy parkas because it's at the icy bottom of the world! Zoo-Wee Mama!"
          },
          memorizationItems: [
            { term: "Continent", definition: "A giant piece of land on Earth (there are 7!)", type: "flashcard" },
            { term: "Ocean", definition: "A huge body of salt water covering most of the Earth", type: "flashcard" },
            { term: "Compass Rose", definition: "The tool on a map showing North, South, East, and West", type: "flashcard" }
          ],
          quizQuestions: [
            {
              id: 'q1',
              type: 'multiple-choice',
              question: "How many continents are there on Earth?",
              options: ["5 continents", "7 continents", "9 continents", "12 continents"],
              correctIndex: 1,
              explanation: "There are 7 continents! Asia, Africa, North America, South America, Antarctica, Europe, and Australia!"
            },
            {
              id: 'q2',
              type: 'multiple-choice',
              question: "On a map compass rose, what direction does the top arrow point to?",
              options: ["South", "East", "North", "West"],
              correctIndex: 2,
              explanation: "North points straight up! Never Eat Soggy Waffles!"
            },
            {
              id: 'q3',
              type: 'multiple-choice',
              question: "What is the name of the icy continent at the South Pole where penguins live?",
              options: ["Australia", "Antarctica", "Africa", "Europe"],
              correctIndex: 1,
              explanation: "Antarctica is the freezing icy continent at the bottom of the world!"
            }
          ]
        };
      }
    }

    // 4. General Studies / Reading Default
    return {
      studentId: isMiddleSchool ? 'student_ms' : 'student_es',
      subject: 'Reading',
      diagramType: null,
      title: `${cleanTopic} (Mastery Unit)`,
      notes: customNotes || `Curated reading and critical thinking unit on ${cleanTopic}.`,
      studyGuide: {
        summary: isMiddleSchool 
          ? `Tactical study breakdown for ${cleanTopic}. Master the key facts and dominate the quiz!` 
          : `Super Brain adventure with ${cleanTopic}! Captain Man says read carefully and conquer the quiz!`,
        keyRules: [
          "Carefully review the main ideas in each section before answering.",
          "Identify key terms and definitions.",
          "Take your time to re-read each question before selecting your choice."
        ],
        dadExample: isMiddleSchool 
          ? "Think like Tony Stark analyzing data: break complex questions into simple components." 
          : "Kid Danger rule: take your time and read the full question! Zoo-Wee Mama!"
      },
      memorizationItems: [
        { term: "Main Idea", definition: "The central point or most important thought in a passage", type: "flashcard" },
        { term: "Context Clue", definition: "Hints found within a sentence or paragraph that help explain an unfamiliar word", type: "flashcard" },
        { term: "Fact vs. Opinion", definition: "A fact can be proven true; an opinion is a personal belief or feeling", type: "flashcard" }
      ],
      quizQuestions: [
        {
          id: 'q1',
          type: 'multiple-choice',
          question: `What is the most effective way to identify the 'main idea' of a reading passage?`,
          options: [
            "Look for the topic sentence and repeated keywords across the paragraphs",
            "Read only the very last word of the story",
            "Pick the longest word on the page",
            "Guess randomly without reading"
          ],
          correctIndex: 0,
          explanation: "The main idea is supported by topic sentences and repeated key concepts throughout the text!"
        },
        {
          id: 'q2',
          type: 'multiple-choice',
          question: "Which of the following is a FACT rather than an opinion?",
          options: [
            "Pizza is the most delicious dinner in the universe",
            "Water boils at 212 degrees Fahrenheit (100°C) at sea level",
            "Soccer is more fun to watch than basketball",
            "Fortnite is the best video game ever created"
          ],
          correctIndex: 1,
          explanation: "Water boiling at 212°F is a scientifically proven fact! High IQ deduction!"
        },
        {
          id: 'q3',
          type: 'multiple-choice',
          question: "When you encounter an unfamiliar vocabulary word while reading, what should you do first?",
          options: [
            "Skip the entire chapter and close the book",
            "Use context clues from the surrounding sentences to deduce its meaning",
            "Erase the word from the paper",
            "Assume the author made a spelling mistake"
          ],
          correctIndex: 1,
          explanation: "Context clues in neighboring sentences reveal the meaning of unknown words!"
        }
      ]
    };
  }

  // ==========================================
  // 5. QUIZ RUNNER CLASS (WITH VISUAL DIAGRAM SUPPORT)
  // ==========================================
  class QuizRunner {
    constructor(unit, student, onComplete, options = {}) {
      this.unit = unit;
      this.student = student;
      this.onComplete = onComplete;
      this.allowShareToDad = options.allowShareToDad !== false;
      this.allowViewProgression = options.allowViewProgression !== false;
      this.role = options.role || 'student';
      this.lockedHandoff = !!options.lockedHandoff;
      this.questions = (unit.quizQuestions || []).slice(0, 10);
      this.currentIndex = 0;
      this.score = 0;
      this.answers = [];
      this.startTime = null;
      this.timerInterval = null;
      this.elapsedSeconds = 0;
      this.answeredCurrent = false;
    }

    start() {
      this.startTime = Date.now();
      this.startTimer();
      this.render();
    }

    startTimer() {
      this.timerInterval = setInterval(() => {
        this.elapsedSeconds = Math.floor((Date.now() - this.startTime) / 1000);
        const timerEl = document.getElementById('quiz-live-timer');
        if (timerEl) {
          timerEl.textContent = this.formatTime(this.elapsedSeconds);
        }
      }, 1000);
    }

    stopTimer() {
      if (this.timerInterval) {
        clearInterval(this.timerInterval);
        this.timerInterval = null;
      }
    }

    formatTime(secs) {
      const m = Math.floor(secs / 60);
      const s = secs % 60;
      return `${m}:${s < 10 ? '0' : ''}${s}`;
    }

    render() {
      const container = document.getElementById('quiz-container');
      if (!container) return;

      if (this.currentIndex >= this.questions.length) {
        this.finishQuiz();
        return;
      }

      const q = this.questions[this.currentIndex];
      const progressPercent = Math.round(((this.currentIndex) / this.questions.length) * 100);
      this.answeredCurrent = false;

      // Check if this question has an associated biological diagram
      const diagramType = q.diagramType || this.unit.diagramType || null;
      const activeMarker = q.activeMarker || null;

      container.innerHTML = `
        <div class="quiz-active-card max-w-2xl mx-auto space-y-6">
          <div class="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm flex items-center justify-between gap-3">
            <div class="flex items-center gap-2">
              <span class="text-xl">${this.student.id === 'student_ms' ? '⚡' : '🦸‍♂️'}</span>
              <div>
                <div class="text-xs font-bold text-slate-800">${escapeHtml(this.student.name)}'s Quiz</div>
                <div class="text-[11px] text-slate-500">${escapeHtml(this.unit.title)}</div>
              </div>
            </div>

            <div class="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-700">
              <span class="text-xs">⏱️</span>
              <span id="quiz-live-timer" class="font-mono font-bold text-sm text-slate-900">${this.formatTime(this.elapsedSeconds)}</span>
            </div>

            <div class="text-right">
              <span class="text-xs font-black uppercase text-indigo-600">Question ${this.currentIndex + 1} of ${this.questions.length}</span>
              <div class="w-24 h-2 bg-slate-100 rounded-full overflow-hidden mt-1">
                <div class="h-full bg-indigo-600 transition-all duration-300" style="width: ${progressPercent}%;"></div>
              </div>
            </div>
          </div>

          <div class="bg-white rounded-2xl p-6 sm:p-8 border border-slate-200 shadow-sm space-y-6">
            <div class="space-y-2">
              <span class="text-xs font-black uppercase tracking-wider text-slate-400">Question #${this.currentIndex + 1}</span>
              <h3 class="text-lg sm:text-xl font-black text-slate-900 leading-snug">${escapeHtml(q.question)}</h3>
            </div>

            <!-- VISUAL DIAGRAM DISPLAY (IF APPLICABLE) -->
            ${diagramType ? `
              <div class="p-4 bg-slate-50 rounded-2xl border border-slate-200 text-center space-y-2">
                <div class="flex items-center justify-between text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  <span>🔬 Biological Diagram Reference</span>
                  ${activeMarker ? `<span class="text-rose-600 font-black">Target Pin: [${escapeHtml(activeMarker)}]</span>` : ''}
                </div>
                ${renderBiologicalDiagram(diagramType, activeMarker, false)}
              </div>
            ` : ''}

            <div id="question-interaction-zone" class="space-y-3">
              ${q.type === 'multiple-choice' ? this.renderMultipleChoice(q) : this.renderTextInput(q)}
            </div>

            <div id="quiz-dad-reaction-box" class="hidden p-4 rounded-xl border space-y-2"></div>

            <div id="quiz-action-zone" class="pt-2 flex items-center justify-between border-t border-slate-100">
              <div class="text-xs text-slate-400 italic">
                Dad says: "Take your time! Accuracy over speed every time."
              </div>
              <button type="button" id="quiz-next-btn" data-action="next-quiz-question" class="hidden px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-md transition-all active:scale-95 flex items-center gap-2">
                <span>Next Question</span>
                <span>→</span>
              </button>
            </div>
          </div>
        </div>
      `;
    }

    renderMultipleChoice(q) {
      return q.options.map((opt, idx) => `
        <button type="button" 
                data-action="submit-quiz-answer"
                data-option-index="${idx}"
                class="quiz-option-btn w-full text-left p-4 rounded-xl border-2 border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/40 text-sm sm:text-base font-semibold text-slate-800 transition-all active:scale-[0.99] flex items-center gap-3"
                id="opt-btn-${idx}">
          <span class="w-7 h-7 rounded-lg bg-slate-100 text-slate-600 font-black text-xs flex items-center justify-center flex-shrink-0">
            ${String.fromCharCode(65 + idx)}
          </span>
          <span class="flex-1">${escapeHtml(opt)}</span>
        </button>
      `).join('');
    }

    renderTextInput(q) {
      return `
        <div class="space-y-3">
          <div class="flex gap-2">
            <input id="quiz-text-answer-input" type="text" placeholder="Type your answer here..." 
                   class="flex-1 px-4 py-3 rounded-xl border-2 border-slate-200 text-base font-bold text-slate-800 focus:outline-none focus:border-indigo-500 uppercase tracking-wider" />
            <button type="button" data-action="submit-quiz-text" class="px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-md transition-all active:scale-95">
              Submit
            </button>
          </div>
          ${q.wordToSpell ? `
            <button type="button" data-action="speak-word" data-quiz-word="true" class="text-xs font-bold text-indigo-600 hover:underline flex items-center gap-1">
              <span>🔊</span> Listen to word read aloud
            </button>
          ` : ''}
        </div>
      `;
    }

    handleAnswer(selectedIdx, textValue = '') {
      if (this.answeredCurrent) return;
      this.answeredCurrent = true;

      const q = this.questions[this.currentIndex];
      let isCorrect = false;

      if (q.type === 'multiple-choice') {
        isCorrect = selectedIdx === q.correctIndex;
        q.options.forEach((_, idx) => {
          const btn = document.getElementById(`opt-btn-${idx}`);
          if (btn) {
            btn.disabled = true;
            if (idx === q.correctIndex) {
              btn.className = "w-full text-left p-4 rounded-xl border-2 border-emerald-500 bg-emerald-50 text-sm sm:text-base font-bold text-emerald-950 flex items-center gap-3";
            } else if (idx === selectedIdx) {
              btn.className = "w-full text-left p-4 rounded-xl border-2 border-rose-400 bg-rose-50 text-sm sm:text-base font-semibold text-rose-950 flex items-center gap-3";
            } else {
              btn.className = "w-full text-left p-4 rounded-xl border border-slate-200 opacity-50 text-sm flex items-center gap-3";
            }
          }
        });
      } else {
        const cleanInput = textValue.trim().toLowerCase();
        const target = (q.wordToSpell || '').trim().toLowerCase();
        isCorrect = cleanInput === target;
        const inputEl = document.getElementById('quiz-text-answer-input');
        if (inputEl) {
          inputEl.disabled = true;
          inputEl.className += isCorrect ? ' border-emerald-500 bg-emerald-50 text-emerald-900' : ' border-rose-400 bg-rose-50 text-rose-900';
        }
      }

      if (isCorrect) {
        this.score += 1;
        this.playAudio('correct');
      } else {
        this.playAudio('incorrect');
      }

      this.answers.push({
        questionIndex: this.currentIndex,
        question: q.question,
        isCorrect,
        explanation: q.explanation || ''
      });

      this.showDadReaction(isCorrect, q);

      const nextBtn = document.getElementById('quiz-next-btn');
      if (nextBtn) {
        nextBtn.classList.remove('hidden');
        nextBtn.focus();
      }
    }

    showDadReaction(isCorrect, q) {
      const box = document.getElementById('quiz-dad-reaction-box');
      if (!box) return;

      box.classList.remove('hidden');
      const quotes = isCorrect ? this.student.dialogue.milestoneQuotes : this.student.dialogue.incorrectHint;
      const randomQuote = quotes[Math.floor(Math.random() * quotes.length)];

      if (isCorrect) {
        box.className = "p-4 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-900 space-y-1";
        box.innerHTML = `
          <div class="flex items-center gap-2 font-black text-xs uppercase tracking-wider text-emerald-800">
            <span>🎉</span>
            <span>Dad's Live Reaction</span>
          </div>
          <div class="text-sm font-bold">${escapeHtml(randomQuote)}</div>
          ${q.explanation ? `<div class="text-xs text-emerald-700 mt-1">${escapeHtml(q.explanation)}</div>` : ''}
        `;
      } else {
        box.className = "p-4 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 space-y-1";
        box.innerHTML = `
          <div class="flex items-center gap-2 font-black text-xs uppercase tracking-wider text-amber-800">
            <span>💡</span>
            <span>Dad's Coaching Hint</span>
          </div>
          <div class="text-sm font-bold">${escapeHtml(randomQuote)}</div>
          <div class="text-xs text-amber-800 mt-1 font-medium">${escapeHtml(q.explanation || 'Review the diagram before the next attempt!')}</div>
        `;
      }
    }

    nextQuestion() {
      this.currentIndex += 1;
      this.render();
    }

    finishQuiz() {
      this.stopTimer();
      const totalQuestions = this.questions.length;
      const percentage = Math.round((this.score / totalQuestions) * 100);
      const avgSecondsPerQ = Math.round(this.elapsedSeconds / (totalQuestions || 1));

      let pacingVerdict = 'steady';
      let pacingComment = '';

      if (avgSecondsPerQ < 10 && percentage < 80) {
        pacingVerdict = 'tooFast';
        const fastQuotes = this.student.dialogue.pacingEncouragement.tooFast;
        pacingComment = fastQuotes[Math.floor(Math.random() * fastQuotes.length)];
      } else if (avgSecondsPerQ >= 15 && percentage >= 80) {
        pacingVerdict = 'thoughtful';
        const goodQuotes = this.student.dialogue.pacingEncouragement.thoughtful;
        pacingComment = goodQuotes[Math.floor(Math.random() * goodQuotes.length)];
      } else {
        pacingVerdict = 'steady';
        pacingComment = `Good steady work! Finished in ${this.formatTime(this.elapsedSeconds)} with ${percentage}% accuracy.`;
      }

      const attemptRecord = {
        attemptNumber: (this.unit.attempts?.length || 0) + 1,
        timestamp: new Date().toISOString(),
        score: this.score,
        total: totalQuestions,
        percentage: percentage,
        timeSeconds: this.elapsedSeconds,
        pacingVerdict: pacingVerdict,
        dadFeedback: pacingComment
      };

      if (percentage >= 80) {
        this.playAudio('fanfare');
        if (window.confetti) {
          window.confetti({ particleCount: 120, spread: 70, origin: { y: 0.6 } });
        }
      }

      this.onComplete(attemptRecord);
      this.renderSummary(attemptRecord);
    }

    renderSummary(att) {
      const container = document.getElementById('quiz-container');
      if (!container) return;

      const isMastery = att.percentage >= 80;

      container.innerHTML = `
        <div class="quiz-summary-card max-w-2xl mx-auto bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-xl space-y-6 text-center animate-fade-in">
          <div class="text-6xl mb-1">${isMastery ? '🏆' : '💪'}</div>

          <div>
            <span class="text-xs font-black uppercase tracking-wider text-slate-400">Attempt #${att.attemptNumber} Complete</span>
            <h2 class="text-3xl font-black text-slate-900 mt-1">
              ${isMastery ? 'Outstanding Job, Champ!' : 'Great Effort! Keep Building!'}
            </h2>
            <p class="text-sm text-slate-500 mt-1">${escapeHtml(this.unit.title)}</p>
          </div>

          <div class="grid grid-cols-3 gap-3 p-4 bg-slate-50 rounded-2xl border border-slate-200">
            <div>
              <div class="text-xs text-slate-400 uppercase font-semibold">Final Score</div>
              <div class="text-2xl sm:text-3xl font-black ${isMastery ? 'text-emerald-600' : 'text-amber-600'}">
                ${att.percentage}%
              </div>
              <div class="text-[11px] text-slate-500">${att.score}/${att.total} Correct</div>
            </div>

            <div>
              <div class="text-xs text-slate-400 uppercase font-semibold">Time Taken</div>
              <div class="text-2xl sm:text-3xl font-black text-slate-800">
                ${this.formatTime(att.timeSeconds)}
              </div>
              <div class="text-[11px] text-slate-500">${Math.round(att.timeSeconds / att.total)}s / question</div>
            </div>

            <div>
              <div class="text-xs text-slate-400 uppercase font-semibold">Pacing Style</div>
              <div class="text-lg sm:text-xl font-black ${att.pacingVerdict === 'thoughtful' ? 'text-emerald-600' : att.pacingVerdict === 'tooFast' ? 'text-rose-600' : 'text-blue-600'} mt-1">
                ${att.pacingVerdict === 'thoughtful' ? '🎯 Thoughtful' : att.pacingVerdict === 'tooFast' ? '⚡ Rushed' : '⏱️ Steady'}
              </div>
              <div class="text-[10px] text-slate-400">${att.pacingVerdict === 'thoughtful' ? 'Mastery focus!' : 'Check your work!'}</div>
            </div>
          </div>

          <div class="p-5 rounded-2xl ${isMastery ? 'bg-emerald-50 border border-emerald-200 text-emerald-950' : 'bg-amber-50 border border-amber-200 text-amber-950'} text-left space-y-2">
            <div class="flex items-center gap-2 font-black text-xs uppercase tracking-wider ${isMastery ? 'text-emerald-800' : 'text-amber-800'}">
              <span>👨‍👦</span>
              <span>${this.role === 'parent' ? 'Parent Preview — Sample Feedback' : "Dad's Post-Quiz Report Card"}</span>
            </div>
            <div class="text-sm font-bold leading-relaxed">"${escapeHtml(att.dadFeedback)}"</div>
          </div>

          ${this.role === 'parent' ? `
            <div class="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-xs font-bold text-indigo-800">
              👀 Parent Preview Mode — This test run was not saved to ${escapeHtml(this.student.name)}'s score history.
            </div>
          ` : ''}

          <div class="flex flex-col sm:flex-row items-center justify-center gap-3 pt-3">
            ${this.allowViewProgression ? `
              <button type="button" data-action="view-progression" data-unit-id="${escapeHtml(this.unit.id)}" class="w-full sm:w-auto px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-md transition-all active:scale-95 flex items-center justify-center gap-2">
                <span>📈</span>
                <span>View Unit Progression Graph</span>
              </button>
            ` : ''}

            ${this.allowShareToDad ? `
              <button type="button" data-action="share-result-dad" data-unit-id="${escapeHtml(this.unit.id)}" data-attempt-number="${Number(att.attemptNumber)}" class="w-full sm:w-auto px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-md transition-all active:scale-95 flex items-center justify-center gap-2">
                <span>💬</span>
                <span>Share Result with Parent</span>
              </button>
            ` : ''}

            <button type="button" data-action="start-quiz" data-unit-id="${escapeHtml(this.unit.id)}" class="w-full sm:w-auto px-5 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm border border-slate-200 transition-all active:scale-95 flex items-center justify-center gap-2">
              <span>🔄 ${this.role === 'parent' ? 'Retake Preview' : 'Retake Quiz'}</span>
            </button>

            <button type="button" data-action="navigate" data-view="${this.role === 'guest' ? 'sample-study' : 'units'}" class="w-full sm:w-auto px-5 py-3 rounded-xl bg-white hover:bg-slate-50 text-slate-700 font-bold text-sm border border-slate-200 transition-all active:scale-95 flex items-center justify-center gap-2">
              <span>${this.role === 'guest' ? '← Back to Sample Lesson' : this.role === 'parent' ? '← Back to Units' : '← Back to Practice Area'}</span>
            </button>
          </div>
        </div>
      `;
    }

    playAudio(type) {
      try {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        const ctx = new AudioContext();

        if (type === 'correct') {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(523.25, ctx.currentTime);
          osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.1);
          gain.gain.setValueAtTime(0.2, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
          osc.start();
          osc.stop(ctx.currentTime + 0.3);
        } else if (type === 'incorrect') {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(220, ctx.currentTime);
          osc.frequency.exponentialRampToValueAtTime(160, ctx.currentTime + 0.25);
          gain.gain.setValueAtTime(0.15, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
          osc.start();
          osc.stop(ctx.currentTime + 0.3);
        } else if (type === 'fanfare') {
          [523.25, 659.25, 783.99, 1046.50].forEach((freq, i) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.1);
            gain.gain.setValueAtTime(0.2, ctx.currentTime + i * 0.1);
            gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + i * 0.1 + 0.3);
            osc.start(ctx.currentTime + i * 0.1);
            osc.stop(ctx.currentTime + i * 0.1 + 0.35);
          });
        }
      } catch (e) {}
    }
  }

  // ==========================================
  // 6. STUDY VIEW RENDERER (WITH DIAGRAM EXPLORER & PACKET VIEWER)
  // ==========================================
  function renderStudyView(unit, student, session = null) {
    const guide = unit.studyGuide || {
      summary: "Welcome to this study unit!",
      keyRules: ["Read through carefully", "Take notes", "Practice before the quiz"],
      dadExample: "Work through step by step."
    };
    const memorizationItems = unit.memorizationItems || [];
    const isSpelling = unit.subject === 'Spelling';
    const isMath = unit.subject === 'Math';
    const diagramType = unit.diagramType || null;
    const packetPages = unit.sourcePages || (unit.sourcePhotoUrl ? [unit.sourcePhotoUrl] : []);

    const isParentSession = session?.role === 'parent';
    const backLabel = !session ? 'Back to Home' : (isParentSession ? 'Back to Units' : 'Back to Practice Area');
    const isDraftUnit = unit.status === 'draft';

    return `
      <div class="study-session-container space-y-6 max-w-4xl mx-auto">
        ${isParentSession ? `
          <div class="no-print p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div class="font-bold text-indigo-900">
              👀 Parent Review Mode — Previewing how ${escapeHtml(student.name)} sees this unit.
            </div>
            <span class="px-2.5 py-0.5 rounded-full font-black text-[10px] uppercase ${isDraftUnit ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-800'}">
              ${isDraftUnit ? '📝 Draft (Hidden from Student)' : '✓ Published'}
            </span>
          </div>
        ` : !session ? `
          <div class="no-print p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div class="font-bold text-amber-900">
              👀 Sample Lesson Preview — Try the study guide, flashcards &amp; quiz (progress is not saved).
            </div>
            <button type="button" data-action="navigate" data-view="parent-auth" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-[11px] shadow-sm">
              Sign Up Free →
            </button>
          </div>
        ` : ''}

        <div class="flex items-center justify-between">
          <button type="button" data-action="navigate" data-view="${session ? 'units' : 'home'}" class="inline-flex items-center gap-2 text-sm font-bold text-slate-600 hover:text-slate-900 bg-white px-3.5 py-2 rounded-xl border border-slate-200 shadow-sm transition-all active:scale-95">
            <span>←</span> ${backLabel}
          </button>
          <div class="flex flex-wrap items-center gap-2">
            ${packetPages.length > 0 ? `
              <button type="button" data-action="toggle-packet-viewer" class="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm">
                <span>📄</span>
                <span>Original Packet (${packetPages.length} Pages)</span>
              </button>
            ` : ''}
            <button type="button" data-action="print-unit" class="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-all flex items-center gap-1 shadow-sm">
              <span>🖨️</span>
              <span>Print / PDF</span>
            </button>
            ${isParentSession ? `
              <button type="button" data-action="toggle-unit-status" data-unit-id="${escapeHtml(unit.id)}" class="px-3 py-1.5 rounded-xl border ${isDraftUnit ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100' : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'} text-xs font-bold transition-all flex items-center gap-1 shadow-sm">
                <span>${isDraftUnit ? '📝 Draft (Click to Publish)' : '✓ Published'}</span>
              </button>
              <button type="button" data-action="edit-unit" data-unit-id="${escapeHtml(unit.id)}" class="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-all flex items-center gap-1 shadow-sm">
                <span>✏️</span>
                <span>Edit</span>
              </button>
              <button type="button" data-action="delete-unit" data-unit-id="${escapeHtml(unit.id)}" class="px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition-all flex items-center gap-1 shadow-sm">
                <span>🗑️</span>
                <span>Delete</span>
              </button>
              <button type="button" data-action="copy-share-link" data-unit-id="${escapeHtml(unit.id)}" class="px-3 py-1.5 rounded-xl border ${isDraftUnit ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed' : 'border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700'} text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm" title="${isDraftUnit ? 'Publish unit first to share link' : `Share link with ${escapeHtml(student.name)}`}">
                <span>📤</span>
                <span>Share to ${escapeHtml(student.name)}</span>
              </button>
            ` : ''}
          </div>
        </div>

        <!-- Original Packet Modal / Drawer -->
        <div id="packet-original-viewer" class="hidden bg-white p-5 rounded-3xl border border-slate-200 shadow-xl space-y-4">
          <div class="flex items-center justify-between pb-2 border-b border-slate-100">
            <h4 class="font-black text-slate-900 text-sm flex items-center gap-2">
              <span>📄</span>
              <span>Original Scanned Packet Pages (${packetPages.length})</span>
            </h4>
            <button type="button" data-action="toggle-packet-viewer" class="text-xs font-bold text-slate-400 hover:text-slate-700">Close ✕</button>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 max-h-80 overflow-y-auto p-1">
            ${packetPages.map((src, i) => {
              const p = typeof src === 'string' ? {
                data: src,
                name: `Item ${i + 1}`,
                isPdf: src.startsWith('data:application/pdf') || src.includes('.pdf'),
                isVideo: src.startsWith('data:video/'),
                isDocx: src.includes('.docx') || src.startsWith('data:application/vnd.openxmlformats'),
                isDoc: src.includes('.doc')
              } : src;
              const safeName = escapeHtml(p.name || `Item ${i + 1}`);
              const safeDownload = sanitizeDownloadUri(p.data || '');
              const safeImg = sanitizeImageSrc(p.data || (typeof src === 'string' ? src : ''));

              if (p.isPdf) {
                return `
                  <div class="rounded-xl border border-rose-200 p-3 bg-rose-50/40 flex flex-col items-center justify-between text-center h-36">
                    <span class="text-3xl mt-1">📄</span>
                    <span class="text-[10px] font-black text-rose-700 uppercase">PDF Document</span>
                    <span class="text-[10px] font-bold text-slate-700 truncate max-w-[120px]" title="${safeName}">${safeName}</span>
                    ${safeDownload ? `<a href="${escapeHtml(safeDownload)}" target="_blank" rel="noopener noreferrer" download="${safeName}" class="text-[10px] font-bold text-rose-700 bg-white border border-rose-200 px-2 py-1 rounded-lg hover:bg-rose-50 shadow-xs">Open PDF ↗</a>` : `<span class="text-[9px] text-slate-400">Text extracted</span>`}
                  </div>
                `;
              }
              if (p.isDocx || p.isDoc || p.isTxt) {
                return `
                  <div class="rounded-xl border border-blue-200 p-3 bg-blue-50/40 flex flex-col items-center justify-between text-center h-36">
                    <span class="text-3xl mt-1">${p.isDocx ? '📝' : '📃'}</span>
                    <span class="text-[10px] font-black text-blue-700 uppercase">${p.isDocx ? 'Word DOCX' : 'Document'}</span>
                    <span class="text-[10px] font-bold text-slate-700 truncate max-w-[120px]" title="${safeName}">${safeName}</span>
                    ${safeDownload ? `<a href="${escapeHtml(safeDownload)}" rel="noopener noreferrer" download="${safeName}" class="text-[10px] font-bold text-blue-700 bg-white border border-blue-200 px-2 py-1 rounded-lg hover:bg-blue-50 shadow-xs">Download ↗</a>` : `<span class="text-[9px] text-slate-400">Text extracted</span>`}
                  </div>
                `;
              }
              if (p.isVideo) {
                return `
                  <div class="rounded-xl border border-amber-200 p-3 bg-amber-50/40 flex flex-col items-center justify-between text-center h-36">
                    <span class="text-3xl mt-1">🎥</span>
                    <span class="text-[10px] font-black text-amber-700 uppercase">Video Scan</span>
                    <span class="text-[10px] font-bold text-slate-700 truncate max-w-[120px]" title="${safeName}">${safeName}</span>
                    ${safeDownload ? `<a href="${escapeHtml(safeDownload)}" target="_blank" rel="noopener noreferrer" download="${safeName}" class="text-[10px] font-bold text-amber-700 bg-white border border-amber-200 px-2 py-1 rounded-lg hover:bg-amber-50 shadow-xs">View Video ↗</a>` : `<span class="text-[9px] text-slate-400">Video processed</span>`}
                  </div>
                `;
              }
              return `
                <div class="rounded-xl border border-slate-200 overflow-hidden bg-slate-50 text-center">
                  ${safeImg ? `<img src="${safeImg}" alt="${safeName}" class="w-full h-28 object-contain bg-slate-900/5 cursor-pointer" data-action="open-image-preview" data-page-index="${i}" title="Click to view full size" />` : `<div class="w-full h-28 flex items-center justify-center text-xs text-slate-400">Image unavailable</div>`}
                  <div class="text-[10px] font-bold text-slate-600 py-1 bg-white border-t border-slate-100 truncate px-1">${safeName}</div>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <div class="p-6 rounded-2xl bg-gradient-to-r ${student.theme.gradient} text-white shadow-lg relative overflow-hidden">
          <div class="relative z-10">
            <div class="text-xs uppercase tracking-widest font-black opacity-80 mb-1">Interactive Study Unit</div>
            <h2 class="text-2xl sm:text-3xl font-black mb-2">${escapeHtml(unit.title)}</h2>
            <p class="text-sm sm:text-base opacity-95 max-w-2xl">${escapeHtml(guide.summary)}</p>
          </div>
          <div class="absolute -right-4 -bottom-4 text-8xl opacity-15 select-none pointer-events-none">
            ${student.id === 'student_ms' ? '⚽' : '🦸‍♂️'}
          </div>
        </div>

        <!-- Navigation Tabs -->
        <div class="flex flex-wrap gap-2 p-1.5 bg-slate-100 rounded-2xl border border-slate-200">
          <button type="button" id="tab-btn-lesson" data-action="switch-study-tab" data-tab="lesson" class="study-tab-btn flex-1 min-w-[120px] py-2.5 px-4 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 bg-white text-slate-900 shadow-sm">
            <span>📖</span>
            <span>1. Kitchen Table Lesson</span>
          </button>
          <button type="button" id="tab-btn-memory" data-action="switch-study-tab" data-tab="memory" class="study-tab-btn flex-1 min-w-[120px] py-2.5 px-4 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 text-slate-600 hover:text-slate-900">
            <span>🧠</span>
            <span>2. Memorization (${memorizationItems.length})</span>
          </button>
          ${diagramType ? `
            <button type="button" id="tab-btn-diagram" data-action="switch-study-tab" data-tab="diagram" class="study-tab-btn flex-1 min-w-[120px] py-2.5 px-4 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 text-slate-600 hover:text-slate-900 bg-emerald-50/50">
              <span>🔬</span>
              <span>3. Interactive Diagram Explorer</span>
            </button>
          ` : ''}
          ${isMath ? `
            <button type="button" id="tab-btn-scratchpad" data-action="switch-study-tab" data-tab="scratchpad" class="study-tab-btn flex-1 min-w-[120px] py-2.5 px-4 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 text-slate-600 hover:text-slate-900">
              <span>✏️</span>
              <span>4. Math Scratchpad</span>
            </button>
          ` : ''}
          <button type="button" data-action="start-quiz" data-unit-id="${escapeHtml(unit.id)}" class="flex-1 min-w-[120px] py-2.5 px-4 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white shadow-md active:scale-95">
            <span>🎯</span>
            <span>${isParentSession ? 'Preview Quiz' : 'Take Unit Quiz'}</span>
          </button>
        </div>

        <!-- TAB 1: Kitchen Table Lesson -->
        <div id="study-panel-lesson" class="study-panel space-y-6">
          <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-5">
            <div class="flex items-start gap-4">
              <div class="w-12 h-12 rounded-2xl bg-amber-100 text-2xl flex items-center justify-center flex-shrink-0 shadow-inner">
                👨‍👦
              </div>
              <div>
                <h3 class="text-lg font-black text-slate-900">Dad's Kitchen Table Walkthrough</h3>
                <p class="text-xs text-slate-500">
                  ${student.id === 'student_ms' 
                    ? 'Breaking this down like game film before the big kickoff.' 
                    : 'Pulling up a chair with silly cartoons and super-hero hints!'}
                </p>
              </div>
            </div>

            <div class="space-y-3">
              <h4 class="text-xs font-black uppercase tracking-wider text-slate-400">Tactical Rules To Remember</h4>
              <div class="grid grid-cols-1 gap-2.5">
                ${guide.keyRules.map((rule, idx) => `
                  <div class="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <span class="w-6 h-6 rounded-full bg-slate-800 text-white font-black text-xs flex items-center justify-center flex-shrink-0 mt-0.5">
                      ${idx + 1}
                    </span>
                    <p class="text-sm text-slate-700 font-medium leading-relaxed">${escapeHtml(rule)}</p>
                  </div>
                `).join('')}
              </div>
            </div>

            <div class="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-2">
              <div class="flex items-center gap-2 text-xs font-black text-blue-900 uppercase tracking-wider">
                <span>💡</span>
                <span>Dad's Real-Life Example &amp; Analogy</span>
              </div>
              <p class="text-sm text-blue-950 font-medium leading-relaxed">
                ${escapeHtml(guide.dadExample)}
              </p>
            </div>

            <div class="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100">
              <div class="text-xs text-slate-500 italic">
                "Understand the rules first, then crush the practice!" - Dad
              </div>
              <button type="button" data-action="switch-study-tab" data-tab="memory" class="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold shadow-md transition-all active:scale-95 flex items-center gap-2">
                <span>Next: Memorization Practice</span>
                <span>→</span>
              </button>
            </div>
          </div>
        </div>

        <!-- TAB 2: Memorization -->
        <div id="study-panel-memory" class="study-panel space-y-6 hidden">
          <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-5">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 class="text-lg font-black text-slate-900 flex items-center gap-2">
                  <span>🧠</span>
                  <span>Active Memorization & Review</span>
                </h3>
                <p class="text-xs text-slate-500">Tap cards to flip them. Master all ${memorizationItems.length} concepts!</p>
              </div>
              ${isSpelling ? `
                <div class="flex items-center gap-2 text-xs font-bold text-amber-800 bg-amber-50 px-3 py-1.5 rounded-lg border border-amber-200">
                  <span>🔊</span>
                  <span>Spelling Audio Bee Enabled</span>
                </div>
              ` : ''}
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              ${memorizationItems.map((item, idx) => `
                <div class="memory-card relative cursor-pointer select-none h-44 rounded-2xl border-2 border-slate-200 bg-slate-50 hover:border-blue-400 hover:shadow-md transition-all p-5 flex flex-col justify-between"
                     data-action="toggle-card-flip">
                  <div class="card-front flex-1 flex flex-col justify-between">
                    <div class="flex items-center justify-between">
                      <span class="text-[10px] font-black uppercase tracking-wider text-slate-400">Card #${idx + 1}</span>
                      ${isSpelling ? `
                        <button type="button" data-action="speak-word" data-word-index="${idx}" class="p-1.5 rounded-lg bg-blue-100 hover:bg-blue-200 text-blue-700 transition-all text-xs" title="Listen to word">
                          🔊 Read Aloud
                        </button>
                      ` : '<span class="text-xs text-slate-400">Tap to Flip ↻</span>'}
                    </div>
                    <div class="my-auto text-center">
                      <div class="text-lg sm:text-xl font-black text-slate-900">${escapeHtml(item.term)}</div>
                    </div>
                    <div class="text-[11px] text-center text-slate-400 italic">Click card to reveal definition/answer</div>
                  </div>

                  <div class="card-back hidden flex-1 flex flex-col justify-between">
                    <div class="flex items-center justify-between">
                      <span class="text-[10px] font-black uppercase tracking-wider text-emerald-600">Answer / Key</span>
                      <span class="text-xs text-slate-400">Tap to Flip ↻</span>
                    </div>
                    <div class="my-auto text-center">
                      <div class="text-sm sm:text-base font-bold text-slate-800 leading-snug">${escapeHtml(item.definition)}</div>
                    </div>
                    <div class="text-[11px] text-center text-emerald-600 font-bold">✓ Got it!</div>
                  </div>
                </div>
              `).join('')}
            </div>

            ${isSpelling ? `
              <div class="mt-6 p-5 rounded-2xl bg-amber-50 border border-amber-200 space-y-3">
                <h4 class="text-sm font-black text-amber-900 flex items-center gap-2">
                  <span>🎤</span>
                  <span>Dad's Audio Spelling Bee Challenge</span>
                </h4>
                <p class="text-xs text-amber-800">
                  Click "Speak Word", listen carefully to Dad's dictation, type it in, and check if you got it right!
                </p>
                <div class="flex flex-col sm:flex-row gap-2 max-w-lg">
                  <input id="spelling-test-input" type="text" placeholder="Type what you hear..." class="flex-1 px-4 py-2.5 rounded-xl border border-amber-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 font-bold uppercase tracking-wider" />
                  <button type="button" data-action="check-spelling" class="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-xs sm:text-sm transition-all active:scale-95">
                    Check Spelling
                  </button>
                </div>
                <div id="spelling-test-feedback" class="text-xs font-bold min-h-[1.5rem]"></div>
              </div>
            ` : ''}

            <div class="pt-4 flex items-center justify-between border-t border-slate-100">
              <span class="text-xs text-slate-500">Feeling confident? Test what you learned!</span>
              <button type="button" data-action="start-quiz" data-unit-id="${escapeHtml(unit.id)}" class="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-md transition-all active:scale-95 flex items-center gap-2">
                <span>Ready for the Quiz!</span>
                <span>🎯</span>
              </button>
            </div>
          </div>
        </div>

        <!-- TAB 3: Interactive Biological Diagram Explorer -->
        ${diagramType ? `
          <div id="study-panel-diagram" class="study-panel space-y-6 hidden">
            <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-5">
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <h3 class="text-lg font-black text-slate-900 flex items-center gap-2">
                    <span>🔬</span>
                    <span>Interactive Diagram Explorer: ${BIOLOGICAL_DIAGRAMS[diagramType]?.title || 'Biology Parts'}</span>
                  </h3>
                  <p class="text-xs text-slate-500">Tap any glowing letter badge on the diagram to see what that body part does and hear Dad's analogy!</p>
                </div>
                <div class="text-xs font-bold text-emerald-800 bg-emerald-50 px-3 py-1.5 rounded-xl border border-emerald-200">
                  <span>💡 Tap pins to explore</span>
                </div>
              </div>

              <!-- Interactive Diagram SVG -->
              <div class="p-4 bg-slate-50 rounded-2xl border border-slate-200 text-center">
                ${renderBiologicalDiagram(diagramType, null, true)}
              </div>

              <!-- Selected Part Details Card (Dynamic) -->
              <div id="diagram-part-detail-box" class="p-5 rounded-2xl bg-indigo-50 border border-indigo-200 text-slate-900 space-y-2">
                <div class="flex items-center gap-2">
                  <span class="w-6 h-6 rounded-full bg-indigo-600 text-white font-black text-xs flex items-center justify-center">?</span>
                  <h4 class="font-extrabold text-sm text-indigo-950" id="diagram-part-name">Tap on Pin A, B, C, D, or E above to explore!</h4>
                </div>
                <p class="text-xs text-indigo-900 font-medium" id="diagram-part-role">Each pin points to an essential part of the biological organism.</p>
                <div class="pt-2 border-t border-indigo-200/60 text-xs italic text-indigo-800" id="diagram-part-dad-tip">
                  Dad's Tip: Tap a pin to hear how it works!
                </div>
              </div>

              <!-- All Parts Reference Grid -->
              <div class="space-y-3 pt-2">
                <h4 class="text-xs font-black uppercase tracking-wider text-slate-400">All Labeled Parts at a Glance</h4>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  ${(BIOLOGICAL_DIAGRAMS[diagramType]?.parts || []).map(p => `
                    <div class="p-3.5 rounded-xl border border-slate-200 bg-white hover:border-indigo-300 transition-all flex items-start gap-3 cursor-pointer"
                         data-action="select-diagram-part" data-diagram-type="${escapeHtml(diagramType)}" data-part-id="${escapeHtml(p.id)}">
                      <span class="w-7 h-7 rounded-lg bg-slate-900 text-white font-black text-xs flex items-center justify-center flex-shrink-0 mt-0.5">
                        ${escapeHtml(p.id)}
                      </span>
                      <div class="space-y-0.5">
                        <div class="font-bold text-slate-900 text-sm">${escapeHtml(p.name)}</div>
                        <div class="text-xs text-slate-500">${escapeHtml(p.role)}</div>
                      </div>
                    </div>
                  `).join('')}
                </div>
              </div>

              <div class="pt-4 flex items-center justify-between border-t border-slate-100">
                <span class="text-xs text-slate-500">${isParentSession ? 'Preview how the diagram quiz works:' : 'Know your diagram parts? Take the quiz!'}</span>
                <button type="button" data-action="start-quiz" data-unit-id="${escapeHtml(unit.id)}" class="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-md transition-all active:scale-95 flex items-center gap-2">
                  <span>${isParentSession ? 'Preview Diagram Quiz' : 'Take Diagram Quiz!'}</span>
                  <span>🎯</span>
                </button>
              </div>
            </div>
          </div>
        ` : ''}

        <!-- TAB 4: Scratchpad (if math) -->
        ${isMath ? `
          <div id="study-panel-scratchpad" class="study-panel space-y-6 hidden">
            <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 class="text-lg font-black text-slate-900 flex items-center gap-2">
                    <span>✏️</span>
                    <span>Interactive Kitchen Table Scratchpad</span>
                  </h3>
                  <p class="text-xs text-slate-500">Show your math work step by step, carry digits, or sketch shapes!</p>
                </div>
                <div class="flex items-center gap-2">
                  <button type="button" data-action="clear-scratchpad" class="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 text-xs font-bold transition-all">
                    Clear Canvas
                  </button>
                </div>
              </div>

              <div class="border-2 border-slate-200 rounded-2xl overflow-hidden bg-[#fafafa] relative shadow-inner">
                <canvas id="math-scratchpad-canvas" width="760" height="340" class="w-full touch-none cursor-crosshair block"></canvas>
              </div>

              <div class="flex items-center justify-between text-xs text-slate-500">
                <div class="flex items-center gap-2">
                  <span class="w-3 h-3 rounded-full bg-blue-600 inline-block"></span>
                  <span>Dad's Rule: Showing your work helps prevent silly math errors!</span>
                </div>
              </div>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  // ==========================================
  // 7. MAIN DADWORK APPLICATION COORDINATOR
  // ==========================================
  const STORAGE_KEY_UNITS = 'dadwork_study_units_v1';
  const STORAGE_KEY_STUDENT = 'dadwork_selected_student';

  class DadWorkApp {
    constructor() {
      this.migrateLegacyProfiles();
      this.session = DadWorkAuth.getSession();
      this.parentAuthTab = 'signin';
      this.isSamplePreview = false;

      if (this.session) {
        this.currentStudentId = this.session.role === 'student'
          ? normalizeStudentId(this.session.studentId)
          : normalizeStudentId(localStorage.getItem(STORAGE_KEY_STUDENT) || this.session.studentId || 'student_es');
        this.currentView = this.session.role === 'student' ? 'units' : 'dashboard';
      } else {
        this.currentStudentId = 'student_es';
        this.currentView = 'home';
      }
      localStorage.setItem(STORAGE_KEY_STUDENT, this.currentStudentId);

      this.activeUnitId = null;
      this.activeQuizRunner = null;
      this.selectedSubjectFilter = 'ALL';

      this.packetPages = [];
      this.units = this.loadUnits();
      this.scratchpadCtx = null;
      this._delegatedBound = false;
      this.syncStatus = 'idle';

      this.checkForSharedUrlUnit();
      this.init();
    }

    isViewAllowed(viewName) {
      if (!this.session) {
        if (this.isSamplePreview && viewName === 'quiz') return true;
        return ['home', 'parent-auth', 'student-auth', 'sample-study'].includes(viewName);
      }
      if (this.session.role === 'student') {
        return ['dashboard', 'units', 'study', 'quiz', 'progression', 'jokes'].includes(viewName);
      }
      return ['home', 'dashboard', 'units', 'study', 'quiz', 'progression', 'upload', 'jokes', 'settings'].includes(viewName);
    }

    migrateLegacyProfiles() {
      try {
        const rawStudent = localStorage.getItem(STORAGE_KEY_STUDENT);
        if (rawStudent && rawStudent !== 'student_ms' && rawStudent !== 'student_es') {
          localStorage.setItem(STORAGE_KEY_STUDENT, normalizeStudentId(rawStudent));
        }
      } catch (e) {
        console.warn('Profile normalization notice:', sanitizeErrorMessage(e?.message));
      }
    }

    loadUnits() {
      try {
        const saved = localStorage.getItem(STORAGE_KEY_UNITS);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            let changed = false;
            const migrated = parsed.map(u => {
              const normStudent = normalizeStudentId(u?.studentId);
              if (u?.studentId !== normStudent) {
                changed = true;
              }
              return sanitizeUnitObject(u, normStudent, false);
            }).filter(Boolean);
            if (migrated.length > 0) {
              if (changed) {
                try { localStorage.setItem(STORAGE_KEY_UNITS, JSON.stringify(migrated)); } catch (e) {}
              }
              return migrated;
            }
          }
        }
      } catch (e) {
        console.warn('Error loading units, resetting defaults:', sanitizeErrorMessage(e?.message));
      }
      try {
        localStorage.setItem(STORAGE_KEY_UNITS, JSON.stringify(INITIAL_UNITS));
      } catch (e) {}
      return JSON.parse(JSON.stringify(INITIAL_UNITS));
    }

    saveUnits() {
      try {
        localStorage.setItem(STORAGE_KEY_UNITS, JSON.stringify(this.units));
      } catch (e) {
        console.warn('Failed to save units to localStorage:', sanitizeErrorMessage(e?.message));
        alert('Storage limit reached on this device. Consider removing older units or exporting a backup.');
      }
    }

    mergeRemoteUnits(remoteUnits, { studentOnlyId = null } = {}) {
      const localById = new Map((this.units || []).map(u => [u.id, u]));
      const unitsWithLocalOnlyAttempts = [];
      const merged = (remoteUnits || [])
        .filter(u => !studentOnlyId || u.studentId === studentOnlyId)
        .map((remoteUnit) => {
          const rawLocal = localById.get(remoteUnit.id);
          const localUnit = rawLocal && rawLocal.studentId === remoteUnit.studentId ? rawLocal : null;
          const remoteKeys = new Set(
            (Array.isArray(remoteUnit.attempts) ? remoteUnit.attempts : [])
              .map(a => `${a?.timestamp || ''}|${a?.attemptNumber ?? ''}|${a?.score ?? ''}`)
          );
          const mergedAttempts = FirestoreSyncClient.mergeAttempts(localUnit?.attempts, remoteUnit.attempts);
          const hasLocalOnly = mergedAttempts.some(a => !remoteKeys.has(`${a?.timestamp || ''}|${a?.attemptNumber ?? ''}|${a?.score ?? ''}`));
          const preservePages = (!remoteUnit.sourcePages || remoteUnit.sourcePages.length === 0) && localUnit?.sourcePages?.length > 0;
          const finalUnit = {
            ...remoteUnit,
            attempts: mergedAttempts,
            sourcePages: preservePages ? localUnit.sourcePages : remoteUnit.sourcePages,
            sourcePhotoUrl: (!remoteUnit.sourcePhotoUrl && localUnit?.sourcePhotoUrl) ? localUnit.sourcePhotoUrl : remoteUnit.sourcePhotoUrl
          };
          if (hasLocalOnly) {
            unitsWithLocalOnlyAttempts.push(finalUnit);
          }
          return finalUnit;
        });
      if (studentOnlyId) {
        this.units = merged;
      } else if (merged.length > 0) {
        this.units = merged;
      }
      this.saveUnits();
      return unitsWithLocalOnlyAttempts;
    }

    async syncWithCloud({ silent = false } = {}) {
      if (!this.session || this.session.provider !== 'firebase' || !this.session.familyCode || this.session.lockedHandoff) return;
      this.syncStatus = 'syncing';
      if (!silent && this.currentView === 'settings') this.renderCurrentView();
      try {
        if (this.session.role === 'parent') {
          const idToken = await FirebaseAuthAdapter.getValidIdToken();
          const remoteUnits = await FirestoreSyncClient.fetchAllUnits(this.session.familyCode, idToken);
          if (remoteUnits.length === 0 && this.units.length > 0) {
            await Promise.allSettled(
              this.units.map(u => FirestoreSyncClient.upsertUnit(this.session.familyCode, u, idToken))
            );
          } else {
            const unitsNeedingAttemptPush = this.mergeRemoteUnits(remoteUnits);
            if (unitsNeedingAttemptPush.length > 0) {
              await Promise.allSettled(
                unitsNeedingAttemptPush.map(u => FirestoreSyncClient.syncUnitAttempts(this.session.familyCode, u, idToken))
              );
            }
          }
        } else if (this.session.role === 'student') {
          const normId = normalizeStudentId(this.session.studentId);
          const idToken = await FirebaseAuthAdapter.getValidIdToken();
          const remoteUnits = await FirestoreSyncClient.fetchUnitsForStudent(this.session.familyCode, normId, idToken);
          this.mergeRemoteUnits(remoteUnits, { studentOnlyId: normId });
        }
        this.syncStatus = 'synced';
        const resolvedDeepLink = this.resolvePendingDeepLink();
        if (!resolvedDeepLink && this.currentView !== 'quiz') {
          this.renderHeader();
          this.renderCurrentView();
        }
        if (!silent) {
          alert('Cloud Sync complete! Units and quiz progress are up to date.');
        }
        return resolvedDeepLink;
      } catch (err) {
        this.syncStatus = 'offline';
        console.warn('Cloud sync notice:', sanitizeErrorMessage(err?.message));
        const resolvedDeepLink = this.resolvePendingDeepLink();
        if (!silent) {
          alert(`Cloud sync paused: ${sanitizeErrorMessage(err?.message)}`);
          this.renderCurrentView();
        }
        return resolvedDeepLink;
      }
    }

    getStudent() {
      if (!this.session && this.isSamplePreview) {
        const base = STUDENTS[this.currentStudentId] || STUDENTS.student_es;
        return { ...base, name: DEFAULT_PROFILE_NAMES[base.id] || 'Sample Student' };
      }
      if (this.session?.role === 'student') {
        return STUDENTS[normalizeStudentId(this.session.studentId)] || STUDENTS.student_es;
      }
      return STUDENTS[this.currentStudentId] || STUDENTS.student_es;
    }

    getStudentUnits(studentId = null) {
      if (!this.session && this.isSamplePreview) {
        return INITIAL_UNITS.filter(u => u.studentId === this.currentStudentId);
      }
      const isStudent = this.session?.role === 'student';
      const sId = isStudent
        ? normalizeStudentId(this.session.studentId)
        : normalizeStudentId(studentId || this.currentStudentId);
      return this.units.filter(u => u.studentId === sId && (!isStudent || u.status !== 'draft'));
    }

    getActiveUnit() {
      if (!this.session && this.isSamplePreview) {
        return INITIAL_UNITS.find(u => u.id === this.activeUnitId) || INITIAL_UNITS[0] || null;
      }
      const isStudent = this.session?.role === 'student';
      const scopedId = isStudent
        ? normalizeStudentId(this.session.studentId)
        : this.currentStudentId;
      return this.units.find(u => u.id === this.activeUnitId && u.studentId === scopedId && (!isStudent || u.status !== 'draft')) || null;
    }

    init() {
      window.DadApp = this;
      this.bindDelegatedEvents();
      this.renderHeader();
      this.renderCurrentView();
      if (this.session?.provider === 'firebase' && !this.session.lockedHandoff) {
        this.syncWithCloud({ silent: true });
      } else if (this.session) {
        this.resolvePendingDeepLink();
      }
    }

    bindDelegatedEvents() {
      if (this._delegatedBound) return;
      this._delegatedBound = true;

      document.addEventListener('click', (e) => {
        const target = e.target.closest('[data-action]');
        if (!target) return;
        const action = target.dataset.action;

        switch (action) {
          case 'reset-reload':
            localStorage.clear();
            location.reload();
            break;
          case 'navigate':
            this.navigate(target.dataset.view || 'dashboard', target.dataset.unitId || null);
            break;
          case 'switch-student':
            this.switchStudent(target.dataset.studentId);
            if (target.dataset.reopenModal === 'topic-assistant') {
              this.openTopicAssistantModal();
            }
            break;
          case 'set-upload-target-student':
            if (!this.session || this.session.role !== 'parent') return;
            this.currentStudentId = normalizeStudentId(target.dataset.studentId);
            try { localStorage.setItem(STORAGE_KEY_STUDENT, this.currentStudentId); } catch (err) {}
            this.renderHeader();
            this.renderCurrentView();
            if (target.dataset.reopenModal === 'topic-assistant') {
              this.openTopicAssistantModal();
            }
            break;
          case 'open-study':
            this.openStudyUnit(target.dataset.unitId);
            break;
          case 'start-quiz':
            this.startQuiz(target.dataset.unitId);
            break;
          case 'view-progression':
            this.viewUnitProgression(target.dataset.unitId);
            break;
          case 'copy-share-link':
            this.copyUnitShareLink(target.dataset.unitId);
            break;
          case 'share-result-dad':
            this.shareResultToDad(target.dataset.unitId, Number(target.dataset.attemptNumber || 1));
            break;
          case 'set-subject-filter':
            this.setSubjectFilter(target.dataset.subject || 'ALL');
            break;
          case 'toggle-packet-viewer':
            this.togglePacketViewer();
            break;
          case 'open-image-preview':
            this.openImagePreviewModal(Number(target.dataset.pageIndex || 0));
            break;
          case 'switch-study-tab':
            this.switchStudyTab(target.dataset.tab);
            break;
          case 'toggle-card-flip':
            this.toggleCardFlip(target);
            break;
          case 'speak-word': {
            e.stopPropagation();
            let word = target.dataset.word || '';
            if (!word && target.dataset.wordIndex !== undefined) {
              const unit = this.getActiveUnit();
              word = unit?.memorizationItems?.[Number(target.dataset.wordIndex)]?.term || '';
            }
            if (!word && target.dataset.quizWord !== undefined && this.activeQuizRunner) {
              const q = this.activeQuizRunner.questions[this.activeQuizRunner.currentIndex];
              word = q?.wordToSpell || '';
            }
            if (word) this.speakWord(word);
            break;
          }
          case 'check-spelling': {
            const unit = this.getActiveUnit();
            const targetWord = unit?.memorizationItems?.[0]?.term || '';
            this.checkSpellingInput(targetWord);
            break;
          }
          case 'select-diagram-part':
            this.selectDiagramPart(target.dataset.diagramType, target.dataset.partId);
            break;
          case 'clear-scratchpad':
            this.clearScratchpad();
            break;
          case 'submit-quiz-answer':
            this.submitQuizAnswer(Number(target.dataset.optionIndex));
            break;
          case 'submit-quiz-text':
            this.submitQuizTextAnswer();
            break;
          case 'next-quiz-question':
            this.nextQuizQuestion();
            break;
          case 'clear-packet-pages':
            this.clearPacketPages();
            break;
          case 'remove-packet-page':
            this.removePacketPage(Number(target.dataset.pageIndex));
            break;
          case 'start-packet-analysis':
            this.startPacketAnalysis();
            break;
          case 'confirm-save-unit':
            this.confirmAndSavePendingUnit(target.dataset.status || 'published');
            break;
          case 'test-api-key':
            this.testApiKey();
            break;
          case 'open-api-key-modal':
            this.openApiKeyModal();
            break;
          case 'save-modal-api-key':
            this.saveModalApiKey();
            break;
          case 'save-quick-api-key':
            this.saveQuickApiKeyAndRun();
            break;
          case 'open-topic-assistant':
            this.openTopicAssistantModal();
            break;
          case 'generate-quick-topic':
            this.generateFromQuickTopic();
            break;
          case 'build-topic-assistant':
            this.buildFromTopicAssistant();
            break;
          case 'open-no-api-modal':
            this.closeModal();
            this.showNoApiKeyModal();
            break;
          case 'close-modal':
            this.closeModal();
            break;
          case 'save-api-key':
            this.saveApiKey();
            break;
          case 'clear-api-key':
            this.clearApiKey();
            if (target.dataset.closeModal === 'true') this.closeModal();
            break;
          case 'save-profile-names':
            this.saveProfileNames();
            break;
          case 'export-data':
            this.exportData();
            break;
          case 'reset-defaults':
            this.resetDefaults();
            break;
          case 'open-sample-study':
            this.openSampleStudy();
            break;
          case 'set-parent-auth-tab':
            this.parentAuthTab = target.dataset.tab === 'signup' ? 'signup' : 'signin';
            this.renderCurrentView();
            break;
          case 'create-test-accounts':
            this.handleCreateTestAccounts();
            break;
          case 'sign-out':
            this.signOut();
            break;
          case 'open-privacy-modal':
            this.openPrivacyModal();
            break;
          case 'save-student-pins':
            this.handleSaveStudentPins();
            break;
          case 'sync-now':
            this.syncWithCloud({ silent: false });
            break;
          case 'edit-unit':
            this.openEditUnitModal(target.dataset.unitId);
            break;
          case 'delete-unit':
            this.openDeleteUnitModal(target.dataset.unitId);
            break;
          case 'confirm-delete-unit':
            this.deleteUnit(target.dataset.unitId);
            break;
          case 'toggle-unit-status':
            this.toggleUnitStatus(target.dataset.unitId);
            break;
          case 'print-unit':
            window.print();
            break;
          case 'handoff-to-student':
            this.handoffToStudent(target.dataset.studentId);
            break;
          case 'open-parent-unlock':
            this.openParentUnlockModal();
            break;
          case 'force-exit-handoff':
            this.forceExitHandoff();
            break;
        }
      });

      document.addEventListener('submit', (e) => {
        const form = e.target;
        const action = form?.dataset?.submitAction;
        if (!action) return;
        e.preventDefault();
        if (action === 'parent-signin') this.handleParentSignIn();
        if (action === 'parent-signup') this.handleParentSignUp();
        if (action === 'student-signin') this.handleStudentSignIn();
        if (action === 'edit-unit-form') this.saveEditedUnit(form.dataset.unitId);
        if (action === 'parent-unlock-form') this.handleParentUnlock();
      });

      document.addEventListener('change', (e) => {
        const target = e.target;
        const action = target?.dataset?.changeAction;
        if (!action) return;
        switch (action) {
          case 'packet-file-input': {
            const wipe = target.dataset.wipe === 'true';
            this.handlePacketFileInput(e, wipe);
            break;
          }
          case 'pending-student':
            if (window._pendingNewUnit) {
              window._pendingNewUnit.studentId = normalizeStudentId(target.value);
            }
            break;
          case 'pending-subject':
            if (window._pendingNewUnit) {
              window._pendingNewUnit.subject = target.value;
            }
            break;
          case 'pending-title':
            if (window._pendingNewUnit) {
              window._pendingNewUnit.title = target.value;
            }
            break;
        }
      });

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target?.id === 'quiz-text-answer-input') {
          this.submitQuizTextAnswer();
        }
      });

      document.addEventListener('dragover', (e) => {
        if (e.target.closest('[data-drop-zone="packet"]')) {
          e.preventDefault();
        }
      });

      document.addEventListener('drop', (e) => {
        if (e.target.closest('[data-drop-zone="packet"]')) {
          this.handlePacketDrop(e);
        }
      });
    }

    checkForSharedUrlUnit() {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const hash = window.location.hash;

        const paramUnitId = urlParams.get('unit');
        if (paramUnitId && /^[A-Za-z0-9_-]{1,120}$/.test(paramUnitId)) {
          try {
            sessionStorage.setItem(STORAGE_KEY_DEEP_LINK, paramUnitId);
          } catch (e) {}
          if (!this.session) {
            this.currentView = 'student-auth';
          }
          history.replaceState(null, '', window.location.pathname);
          return;
        }

        if (hash && hash.includes('unit_data=')) {
          history.replaceState(null, '', window.location.pathname);
          setTimeout(() => {
            alert('Legacy link format is no longer supported for security. Ask your parent to share a fresh DadWork link or sign in with your Family Code.');
          }, 150);
        }
      } catch (e) {
        console.warn('Could not parse shared unit from URL:', sanitizeErrorMessage(e?.message));
      }
    }

    resolvePendingDeepLink() {
      if (!this.session) return false;
      let targetUnitId = '';
      try {
        targetUnitId = sessionStorage.getItem(STORAGE_KEY_DEEP_LINK) || '';
        if (!targetUnitId) return false;
        sessionStorage.removeItem(STORAGE_KEY_DEEP_LINK);
      } catch (e) {
        return false;
      }

      if (!/^[A-Za-z0-9_-]{1,120}$/.test(targetUnitId)) return false;

      const isStudent = this.session.role === 'student';
      const match = isStudent
        ? this.units.find(u => u.id === targetUnitId && u.studentId === normalizeStudentId(this.session.studentId) && u.status !== 'draft')
        : this.units.find(u => u.id === targetUnitId);

      if (match) {
        if (!isStudent && match.studentId !== this.currentStudentId) {
          this.currentStudentId = match.studentId;
          try { localStorage.setItem(STORAGE_KEY_STUDENT, match.studentId); } catch (e) {}
        }
        this.activeUnitId = match.id;
        this.currentView = 'study';
        this.renderHeader();
        this.renderCurrentView();
        return true;
      }

      setTimeout(() => {
        alert('That study unit is not available in your current profile. Check your Practice Area or ask your parent.');
      }, 150);
      return false;
    }

    switchStudent(studentId) {
      if (!this.session || this.session.role !== 'parent') return;
      const norm = normalizeStudentId(studentId);
      if (!STUDENTS[norm]) return;
      if (this.activeQuizRunner) {
        this.activeQuizRunner.stopTimer();
        this.activeQuizRunner = null;
      }
      this.currentStudentId = norm;
      this.activeUnitId = null;
      this.packetPages = [];
      window._pendingNewUnit = null;
      if (['study', 'quiz', 'progression'].includes(this.currentView)) {
        this.currentView = 'dashboard';
      }
      try { localStorage.setItem(STORAGE_KEY_STUDENT, norm); } catch (e) {}
      this.renderHeader();
      this.renderCurrentView();
    }

    signOut() {
      if (this.session?.lockedHandoff) {
        this.openParentUnlockModal();
        return;
      }
      const wasFirebase = this.session?.provider === 'firebase';
      if (this.activeQuizRunner) {
        this.activeQuizRunner.stopTimer();
        this.activeQuizRunner = null;
      }
      DadWorkAuth.signOut();
      this.session = null;
      this.isSamplePreview = false;
      this.activeUnitId = null;
      this.packetPages = [];
      window._pendingNewUnit = null;
      if (wasFirebase) {
        this.units = [];
      }
      this.currentView = 'home';
      this.renderHeader();
      this.renderCurrentView();
    }

    async handoffToStudent(targetStudentId = null) {
      if (!this.session || this.session.role !== 'parent') return;
      const sId = normalizeStudentId(targetStudentId || this.currentStudentId);
      if (this.session.provider === 'firebase') {
        await this.syncWithCloud({ silent: true }).catch(() => {});
      }
      this.session = DadWorkAuth.enterStudentHandoff(sId, this.session);
      this.currentStudentId = sId;
      this.selectedSubjectFilter = 'ALL';
      this.activeUnitId = null;
      this.packetPages = [];
      window._pendingNewUnit = null;
      if (this.activeQuizRunner) {
        this.activeQuizRunner.stopTimer();
        this.activeQuizRunner = null;
      }
      this.currentView = 'units';
      this.renderHeader();
      this.renderCurrentView();
    }

    openParentUnlockModal() {
      if (!this.session?.lockedHandoff) return;
      const masked = this.session.handoffParentEmailMasked || '';
      const isLocalDemo = this.session.handoffProvider === 'local' && this.session.handoffFamilyCode === 'DAD-2026';

      this.openModal(`
        <form data-submit-action="parent-unlock-form" class="space-y-4">
          <div class="flex items-center gap-2.5">
            <span class="text-2xl">🔒</span>
            <div>
              <h3 class="text-lg font-black text-slate-900">Hand Back to Parent</h3>
              <p class="text-xs text-slate-500">Enter your parent email and password to unlock Parent Controls.</p>
            </div>
          </div>

          ${masked ? `
            <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
              Locked by parent: <span class="font-mono font-bold text-slate-800">${escapeHtml(masked)}</span>
            </div>
          ` : ''}

          <div id="parent-unlock-error" class="hidden p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800"></div>

          <div>
            <label class="block text-xs font-bold text-slate-700 mb-1">Parent Email</label>
            <input type="email" id="unlock-parent-email" required value="${isLocalDemo ? 'parent@dadwork.test' : ''}" placeholder="parent@example.com"
                   class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>

          <div>
            <label class="block text-xs font-bold text-slate-700 mb-1">Parent Password</label>
            <input type="password" id="unlock-parent-password" required placeholder="••••••••"
                   class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button type="button" data-action="force-exit-handoff" class="text-[11px] font-bold text-slate-400 hover:text-rose-600">
              Forgot password? Full Sign Out
            </button>
            <div class="flex items-center gap-2">
              <button type="button" data-action="close-modal" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50">
                Stay in Student Mode
              </button>
              <button type="submit" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-sm">
                Unlock Parent Mode
              </button>
            </div>
          </div>
        </form>
      `);
    }

    async handleParentUnlock() {
      const errBox = document.getElementById('parent-unlock-error');
      try {
        const email = document.getElementById('unlock-parent-email')?.value || '';
        const password = document.getElementById('unlock-parent-password')?.value || '';
        this.session = await DadWorkAuth.unlockParentFromHandoff({ email, password });
        this.closeModal();
        if (this.session.provider === 'firebase') {
          await this.syncWithCloud({ silent: true });
        }
        this.navigate('dashboard');
      } catch (err) {
        if (errBox) {
          errBox.textContent = sanitizeErrorMessage(err?.message);
          errBox.classList.remove('hidden');
        }
      }
    }

    forceExitHandoff() {
      if (!confirm('Sign out completely and return to the Home page? Any unsynced Firebase changes on this device will be cleared.')) {
        return;
      }
      if (this.activeQuizRunner) {
        this.activeQuizRunner.stopTimer();
        this.activeQuizRunner = null;
      }
      DadWorkAuth.forceExitHandoff();
      this.session = null;
      this.units = [];
      this.activeUnitId = null;
      this.closeModal();
      this.currentView = 'home';
      this.renderHeader();
      this.renderCurrentView();
    }

    openSampleStudy() {
      this.isSamplePreview = true;
      this.activeUnitId = INITIAL_UNITS[0].id;
      this.currentStudentId = INITIAL_UNITS[0].studentId;
      this.navigate('sample-study', INITIAL_UNITS[0].id);
    }

    navigate(viewName, unitId = null) {
      if (this.activeQuizRunner && viewName !== 'quiz') {
        this.activeQuizRunner.stopTimer();
        this.activeQuizRunner = null;
      }
      if (!this.isViewAllowed(viewName)) {
        viewName = this.session ? (this.session.role === 'student' ? 'units' : 'dashboard') : 'home';
      }
      if (viewName !== 'sample-study' && viewName !== 'quiz') {
        this.isSamplePreview = false;
      }
      this.currentView = viewName;
      if (viewName === 'upload') {
        this.packetPages = [];
        window._pendingNewUnit = null;
      }
      if (unitId) {
        this.activeUnitId = unitId;
      }
      this.renderHeader();
      this.renderCurrentView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    renderHeader() {
      const headerContainer = document.getElementById('app-header');
      if (!headerContainer) return;

      if (!this.session) {
        headerContainer.innerHTML = `
          <div class="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-3 cursor-pointer" data-action="navigate" data-view="home">
              <div class="w-10 h-10 rounded-2xl bg-gradient-to-tr from-indigo-600 to-blue-500 text-white flex items-center justify-center font-black text-xl shadow-md">
                👨‍👦
              </div>
              <div>
                <div class="flex items-center gap-2">
                  <span class="text-lg font-black tracking-tight text-slate-900">DadWork</span>
                  <span class="text-[10px] uppercase font-black px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">Family Study Platform</span>
                </div>
                <div class="text-[11px] text-slate-500 font-medium">Homework Guides, Diagrams &amp; Paced Quizzes</div>
              </div>
            </div>

            <div class="flex items-center gap-2">
              <button type="button" data-action="open-sample-study" class="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-all">
                👀 Try Sample
              </button>
              <button type="button" data-action="navigate" data-view="student-auth" class="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow-sm transition-all active:scale-95">
                🎒 Student Login
              </button>
              <button type="button" data-action="navigate" data-view="parent-auth" class="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md transition-all active:scale-95">
                👨‍👩‍👧‍👦 Parent Sign In
              </button>
            </div>
          </div>
        `;
        return;
      }

      const student = this.getStudent();
      const isParent = this.session.role === 'parent';
      const otherStudentId = student.id === 'student_ms' ? 'student_es' : 'student_ms';
      const otherStudent = STUDENTS[otherStudentId];

      headerContainer.innerHTML = `
        <div class="max-w-6xl mx-auto px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div class="flex items-center gap-3 cursor-pointer" data-action="navigate" data-view="${isParent ? 'dashboard' : 'units'}">
            <div class="w-10 h-10 rounded-2xl bg-gradient-to-tr from-indigo-600 to-blue-500 text-white flex items-center justify-center font-black text-xl shadow-md">
              👨‍👦
            </div>
            <div>
              <div class="flex items-center gap-2">
                <span class="text-lg font-black tracking-tight text-slate-900">DadWork</span>
                <span class="text-[10px] uppercase font-black px-2 py-0.5 rounded-full ${isParent ? 'bg-indigo-100 text-indigo-700' : 'bg-amber-100 text-amber-800'}">
                  ${isParent ? 'Parent Portal' : 'Student Portal'}
                </span>
              </div>
              <div class="text-[11px] text-slate-500 font-medium">${isParent ? 'Multi-Page Packets, Diagrams &amp; Progress' : 'Study Guides, Diagrams &amp; Paced Quizzes'}</div>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-center gap-2">
            ${isParent ? `
              <button type="button" data-action="switch-student" data-student-id="${escapeHtml(otherStudentId)}"
                      class="flex items-center gap-2.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 shadow-sm transition-all text-xs font-bold text-slate-800"
                      title="Switch to ${escapeHtml(otherStudent.name)}">
                <span class="text-base">${student.theme.avatarEmoji}</span>
                <div class="text-left">
                  <div class="text-[10px] text-slate-400 font-semibold uppercase leading-tight">Viewing:</div>
                  <div class="text-xs font-black text-indigo-600">${escapeHtml(student.name)} (${escapeHtml(student.gradeLevel)})</div>
                </div>
                <span class="text-slate-400 text-[10px]">⇄ Switch</span>
              </button>

              <button type="button" data-action="navigate" data-view="upload"
                      class="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md transition-all active:scale-95 flex items-center gap-1.5">
                <span>📷</span>
                <span>Add Homework Packet</span>
              </button>

              <button type="button" data-action="handoff-to-student" data-student-id="${escapeHtml(student.id)}"
                      class="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow-md transition-all active:scale-95 flex items-center gap-1.5"
                      title="Lock parent controls and hand device to ${escapeHtml(student.name)}">
                <span>📱</span>
                <span>Hand to Child</span>
              </button>
            ` : `
              <div class="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50 text-xs font-bold text-amber-900">
                <span class="text-base">${student.theme.avatarEmoji}</span>
                <span>${escapeHtml(student.name)} (${escapeHtml(student.gradeLevel)})</span>
              </div>
            `}

            ${this.session.lockedHandoff ? `
              <button type="button" data-action="open-parent-unlock" class="px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-black transition-all flex items-center gap-1.5">
                <span>🔒</span>
                <span>Hand Back to Parent</span>
              </button>
            ` : `
              <button type="button" data-action="sign-out" class="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 text-slate-600 text-xs font-bold transition-all">
                Sign Out
              </button>
            `}
          </div>
        </div>

        <div class="border-t border-slate-200/80 bg-white">
          <div class="max-w-6xl mx-auto px-4 flex items-center justify-between overflow-x-auto text-xs font-bold">
            <div class="flex items-center gap-1 py-1">
              ${isParent ? `
                <button type="button" data-action="navigate" data-view="dashboard" class="nav-tab px-3 py-2 rounded-lg transition-all ${this.currentView === 'dashboard' ? 'text-indigo-600 bg-indigo-50 font-black' : 'text-slate-600 hover:text-slate-900'}">
                  📊 Dashboard
                </button>
                <button type="button" data-action="navigate" data-view="units" class="nav-tab px-3 py-2 rounded-lg transition-all ${this.currentView === 'units' || this.currentView === 'study' ? 'text-indigo-600 bg-indigo-50 font-black' : 'text-slate-600 hover:text-slate-900'}">
                  📚 ${escapeHtml(student.name)}'s Units
                </button>
                <button type="button" data-action="navigate" data-view="jokes" class="nav-tab px-3 py-2 rounded-lg transition-all ${this.currentView === 'jokes' ? 'text-indigo-600 bg-indigo-50 font-black' : 'text-slate-600 hover:text-slate-900'}">
                  😂 Rewards Preview
                </button>
              ` : `
                <button type="button" data-action="navigate" data-view="units" class="nav-tab px-3 py-2 rounded-lg transition-all ${this.currentView === 'units' || this.currentView === 'study' ? 'text-indigo-600 bg-indigo-50 font-black' : 'text-slate-600 hover:text-slate-900'}">
                  🎯 Practice Area
                </button>
                <button type="button" data-action="navigate" data-view="dashboard" class="nav-tab px-3 py-2 rounded-lg transition-all ${this.currentView === 'dashboard' ? 'text-indigo-600 bg-indigo-50 font-black' : 'text-slate-600 hover:text-slate-900'}">
                  📊 My Progress
                </button>
                <button type="button" data-action="navigate" data-view="jokes" class="nav-tab px-3 py-2 rounded-lg transition-all ${this.currentView === 'jokes' ? 'text-indigo-600 bg-indigo-50 font-black' : 'text-slate-600 hover:text-slate-900'}">
                  😂 Dad Joke Locker
                </button>
              `}
            </div>

            ${isParent ? `
              <div class="flex items-center gap-2">
                ${this.session.familyCode ? `<span class="hidden sm:inline-block px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-mono text-[10px]">Family: ${escapeHtml(this.session.familyCode)}</span>` : ''}
                <button type="button" data-action="navigate" data-view="settings" class="px-2.5 py-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition-all flex items-center gap-1 text-[11px]">
                  <span>⚙️</span>
                  <span>Settings</span>
                </button>
              </div>
            ` : ''}
          </div>
        </div>
      `;
    }

    renderCurrentView() {
      const main = document.getElementById('app-main');
      if (!main) return;

      if (!this.isViewAllowed(this.currentView)) {
        this.currentView = this.session ? 'dashboard' : 'home';
      }

      switch (this.currentView) {
        case 'home':
          main.innerHTML = this.renderHomeView();
          break;
        case 'parent-auth':
          main.innerHTML = this.renderParentAuthView();
          break;
        case 'student-auth':
          main.innerHTML = this.renderStudentAuthView();
          break;
        case 'sample-study':
        case 'study':
          this.renderStudy();
          break;
        case 'dashboard':
          main.innerHTML = this.renderDashboard();
          break;
        case 'units':
          main.innerHTML = this.renderUnitsList();
          break;
        case 'quiz':
          this.renderQuizContainer();
          break;
        case 'progression':
          this.renderProgressionView();
          break;
        case 'upload':
          main.innerHTML = this.renderUploadView();
          break;
        case 'jokes':
          main.innerHTML = this.renderDadJokeLocker();
          break;
        case 'settings':
          main.innerHTML = this.renderSettingsView();
          break;
        default:
          main.innerHTML = this.session ? this.renderDashboard() : this.renderHomeView();
      }
    }

    renderHomeView() {
      const summary = DadWorkAuth.getAccountSummary();
      const hasDemoFamily = !!summary.familyCode;

      return `
        <div class="max-w-5xl mx-auto space-y-12 pb-8 animate-fade-in">
          <!-- Hero Section -->
          <section class="rounded-3xl bg-gradient-to-br from-indigo-700 via-blue-700 to-slate-900 text-white p-8 sm:p-12 shadow-2xl relative overflow-hidden">
            <div class="relative z-10 max-w-3xl space-y-5">
              <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 backdrop-blur-md text-xs font-extrabold uppercase tracking-wider">
                <span>🛡️</span>
                <span>COPPA-Aligned • Zero Ads • Parent-Led</span>
              </div>

              <h1 class="text-3xl sm:text-5xl font-black tracking-tight leading-tight">
                Turn Any Homework Packet into a Paced, Fun Study Mission.
              </h1>

              <p class="text-sm sm:text-base text-indigo-100 leading-relaxed max-w-2xl">
                Snap photos of worksheets, upload PDFs or Word docs, and let DadWork build step-by-step Kitchen Table Lessons, flashcards, interactive biology diagrams, and thoughtful quizzes—with separate portals for Parents and Students.
              </p>

              <div class="flex flex-wrap items-center gap-3 pt-2">
                <button type="button" data-action="navigate" data-view="parent-auth" class="px-6 py-3.5 rounded-2xl bg-white text-indigo-900 hover:bg-indigo-50 font-black text-sm shadow-lg transition-all active:scale-95 flex items-center gap-2">
                  <span>👨‍👩‍👧‍👦</span>
                  <span>Parent Sign Up / Sign In</span>
                </button>

                <button type="button" data-action="navigate" data-view="student-auth" class="px-6 py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-sm shadow-lg transition-all active:scale-95 flex items-center gap-2">
                  <span>🎒</span>
                  <span>Student Login</span>
                </button>

                <button type="button" data-action="open-sample-study" class="px-5 py-3.5 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/25 text-white font-bold text-sm transition-all active:scale-95 flex items-center gap-2">
                  <span>👀</span>
                  <span>Try Sample Lesson</span>
                </button>
              </div>

              ${this.session?.role === 'parent' ? `
                <div class="text-xs text-indigo-200 pt-1">
                  ✓ Signed in as Parent${hasDemoFamily ? ` (Family Code: <span class="font-mono font-bold text-white">${escapeHtml(summary.familyCode)}</span>)` : ''} — <button type="button" data-action="navigate" data-view="dashboard" class="underline font-bold text-white hover:text-indigo-100">Go to Dashboard →</button>
                </div>
              ` : ''}
            </div>
          </section>

          <!-- How It Works (3 Steps) -->
          <section class="space-y-5">
            <div class="text-center space-y-1">
              <h2 class="text-2xl font-black text-slate-900">How DadWork Works</h2>
              <p class="text-xs sm:text-sm text-slate-500">Designed for busy parents and elementary / middle school learners.</p>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-3">
                <div class="w-11 h-11 rounded-2xl bg-indigo-100 text-indigo-700 flex items-center justify-center text-2xl">📸</div>
                <h3 class="font-black text-slate-900 text-base">1. Snap or Upload Homework</h3>
                <p class="text-xs text-slate-600 leading-relaxed">
                  Parents upload multi-page worksheet photos, PDFs, or Word (.docx) packets. Images are automatically compressed and stripped of EXIF/GPS metadata on-device.
                </p>
              </div>

              <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-3">
                <div class="w-11 h-11 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center text-2xl">🧠</div>
                <h3 class="font-black text-slate-900 text-base">2. Study Guides &amp; Diagrams</h3>
                <p class="text-xs text-slate-600 leading-relaxed">
                  Each packet becomes an age-tailored Kitchen Table Lesson with flashcards, audio spelling practice, math scratchpad, and interactive SVG diagrams.
                </p>
              </div>

              <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-3">
                <div class="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-800 flex items-center justify-center text-2xl">📈</div>
                <h3 class="font-black text-slate-900 text-base">3. Paced Quizzes &amp; Growth</h3>
                <p class="text-xs text-slate-600 leading-relaxed">
                  Students take quizzes in their own kid-safe portal. DadWork rewards thoughtful pacing over rushing and tracks score growth across attempts.
                </p>
              </div>
            </div>
          </section>

          <!-- Privacy & Safety Section -->
          <section class="bg-white rounded-3xl p-7 sm:p-8 border border-slate-200 shadow-sm grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            <div class="space-y-3">
              <div class="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200">
                <span>🔒</span>
                <span>Privacy &amp; Kid-Safety First</span>
              </div>
              <h2 class="text-2xl font-black text-slate-900">Built for Families, Not Data Brokers</h2>
              <p class="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Children never create accounts on their own and never enter emails, phone numbers, or real full names. Parents control the family account, generate 4-digit student PINs, and manage every study unit.
              </p>
              <button type="button" data-action="open-privacy-modal" class="text-xs font-extrabold text-indigo-600 hover:underline">
                Read Privacy &amp; COPPA Safety Summary →
              </button>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                <div class="font-black text-slate-900">✓ Parent-Led Accounts</div>
                <div class="text-slate-500">18+ guardian setup with separate Student PIN login.</div>
              </div>
              <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                <div class="font-black text-slate-900">✓ EXIF/GPS Stripping</div>
                <div class="text-slate-500">Canvas re-encoding removes photo metadata before upload.</div>
              </div>
              <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                <div class="font-black text-slate-900">✓ Role-Isolated Portal</div>
                <div class="text-slate-500">Students cannot access uploads, settings, or sibling data.</div>
              </div>
              <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                <div class="font-black text-slate-900">✓ Cloud Sync Across Devices</div>
                <div class="text-slate-500">Sync study units and quiz growth securely between parent and student devices.</div>
              </div>
            </div>
          </section>
        </div>
      `;
    }

    renderParentAuthView() {
      const summary = DadWorkAuth.getAccountSummary();
      const isSignUp = this.parentAuthTab === 'signup';

      return `
        <div class="max-w-md mx-auto space-y-5 animate-fade-in">
          <button type="button" data-action="navigate" data-view="home" class="text-xs font-bold text-slate-500 hover:text-slate-900 flex items-center gap-1">
            <span>← Back to Home</span>
          </button>

          <div class="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-xl space-y-5">
            <div class="text-center space-y-1">
              <div class="text-3xl">👨‍👩‍👧‍👦</div>
              <h1 class="text-xl font-black text-slate-900">Parent / Guardian Portal</h1>
              <p class="text-xs text-slate-500">
                Status: <span class="font-bold text-indigo-600">${summary.provider === 'firebase' ? '☁️ Cloud Sync Active' : 'Local Demo Mode'}</span>
              </p>
            </div>

            <div class="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
              <button type="button" data-action="set-parent-auth-tab" data-tab="signin" class="py-2 rounded-lg text-xs font-black transition-all ${!isSignUp ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'}">
                Sign In
              </button>
              <button type="button" data-action="set-parent-auth-tab" data-tab="signup" class="py-2 rounded-lg text-xs font-black transition-all ${isSignUp ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'}">
                Create Account
              </button>
            </div>

            <div id="parent-auth-error" class="hidden p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800"></div>

            ${!isSignUp ? `
              <form data-submit-action="parent-signin" class="space-y-4">
                <div>
                  <label class="block text-xs font-bold text-slate-700 mb-1">Parent Email</label>
                  <input type="email" id="parent-signin-email" required placeholder="parent@example.com"
                         class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
                </div>
                <div>
                  <label class="block text-xs font-bold text-slate-700 mb-1">Password</label>
                  <input type="password" id="parent-signin-password" required placeholder="••••••••"
                         class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
                </div>
                <button type="submit" class="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-sm shadow-md transition-all active:scale-95">
                  Sign In to Parent Dashboard →
                </button>
              </form>
            ` : `
              <form data-submit-action="parent-signup" class="space-y-3.5">
                <div>
                  <label class="block text-xs font-bold text-slate-700 mb-1">Parent Email</label>
                  <input type="email" id="parent-signup-email" required placeholder="parent@example.com"
                         class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
                </div>
                <div>
                  <label class="block text-xs font-bold text-slate-700 mb-1">Password (8+ characters)</label>
                  <input type="password" id="parent-signup-password" required minlength="8" placeholder="Create a strong password"
                         class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
                </div>

                <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <div class="text-[11px] font-black uppercase tracking-wider text-slate-500">Child Profiles (Nicknames &amp; 4-Digit PINs Only)</div>
                  <div class="grid grid-cols-3 gap-2">
                    <input type="text" id="signup-es-name" maxlength="24" placeholder="Elementary Nickname" class="col-span-2 px-3 py-2 rounded-lg border border-slate-200 text-xs font-bold" />
                    <input type="password" id="signup-es-pin" maxlength="4" pattern="[0-9]{4}" value="1111" placeholder="PIN" class="px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono text-center" />
                  </div>
                  <div class="grid grid-cols-3 gap-2">
                    <input type="text" id="signup-ms-name" maxlength="24" placeholder="Middle School Nickname" class="col-span-2 px-3 py-2 rounded-lg border border-slate-200 text-xs font-bold" />
                    <input type="password" id="signup-ms-pin" maxlength="4" pattern="[0-9]{4}" value="2222" placeholder="PIN" class="px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono text-center" />
                  </div>
                </div>

                <label class="flex items-start gap-2 text-xs text-slate-600 cursor-pointer">
                  <input type="checkbox" id="parent-signup-adult" required class="mt-0.5" />
                  <span>I confirm I am a parent or legal guardian (18+) creating this family account.</span>
                </label>

                <button type="submit" class="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-sm shadow-md transition-all active:scale-95">
                  Create Family Account →
                </button>
              </form>
            `}

            <div class="pt-4 border-t border-slate-100 space-y-2 text-center">
              <div class="text-[11px] text-slate-400 font-bold uppercase tracking-wider">Quick Testing</div>
              <button type="button" data-action="create-test-accounts" class="w-full py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 font-bold text-xs transition-all">
                ⚡ Create Test Parent + Student Accounts (Code: DAD-2026)
              </button>
            </div>
          </div>
        </div>
      `;
    }

    renderStudentAuthView() {
      const summary = DadWorkAuth.getAccountSummary();
      const esName = DEFAULT_PROFILE_NAMES.student_es;
      const msName = DEFAULT_PROFILE_NAMES.student_ms;

      return `
        <div class="max-w-md mx-auto space-y-5 animate-fade-in">
          <button type="button" data-action="navigate" data-view="home" class="text-xs font-bold text-slate-500 hover:text-slate-900 flex items-center gap-1">
            <span>← Back to Home</span>
          </button>

          <div class="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-xl space-y-5">
            <div class="text-center space-y-1">
              <div class="text-4xl">🎒</div>
              <h1 class="text-xl font-black text-slate-900">Student Study Login</h1>
              <p class="text-xs text-slate-500">Enter your Family Code and 4-digit PIN from your parent.</p>
            </div>

            <div id="student-auth-error" class="hidden p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800"></div>

            <form data-submit-action="student-signin" class="space-y-4">
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">Family Code</label>
                <input type="text" id="student-login-code" required value="" placeholder="e.g. DAD-7K9P2M"
                       class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-amber-500" />
              </div>

              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">Select Your Profile</label>
                <div class="grid grid-cols-2 gap-2.5">
                  <label class="cursor-pointer p-3 rounded-xl border border-slate-200 bg-slate-50 has-[:checked]:border-amber-500 has-[:checked]:bg-amber-50 text-center space-y-1">
                    <input type="radio" name="student-login-profile" value="student_es" checked class="hidden" />
                    <div class="text-2xl">🦸‍♂️</div>
                    <div class="text-xs font-black text-slate-900">${escapeHtml(esName)}</div>
                    <div class="text-[10px] text-slate-500">Elementary</div>
                  </label>
                  <label class="cursor-pointer p-3 rounded-xl border border-slate-200 bg-slate-50 has-[:checked]:border-blue-600 has-[:checked]:bg-blue-50 text-center space-y-1">
                    <input type="radio" name="student-login-profile" value="student_ms" class="hidden" />
                    <div class="text-2xl">⚡</div>
                    <div class="text-xs font-black text-slate-900">${escapeHtml(msName)}</div>
                    <div class="text-[10px] text-slate-500">Middle School</div>
                  </label>
                </div>
              </div>

              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">4-Digit PIN</label>
                <input type="password" id="student-login-pin" required maxlength="4" pattern="[0-9]{4}" inputmode="numeric" placeholder="••••"
                       class="w-full px-3.5 py-3 rounded-xl border border-slate-200 text-lg font-mono text-center tracking-[0.5em] focus:outline-none focus:ring-2 focus:ring-amber-500" />
              </div>

              <button type="submit" class="w-full py-3.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black text-sm shadow-md transition-all active:scale-95">
                Start Studying! 🚀
              </button>
            </form>

            ${!summary.familyCode ? `
              <div class="p-3 rounded-xl ${summary.provider === 'firebase' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'} border text-[11px] text-center">
                ${summary.provider === 'firebase'
                  ? '☁️ Cloud Sync Active — Enter the Family Code and 4-digit PIN from your parent to load your study units on this device.'
                  : 'No family account on this device yet. Have a parent sign up (or create test accounts) first!'}
              </div>
            ` : ''}
          </div>
        </div>
      `;
    }

    async handleParentSignIn() {
      const errBox = document.getElementById('parent-auth-error');
      try {
        const email = document.getElementById('parent-signin-email')?.value || '';
        const password = document.getElementById('parent-signin-password')?.value || '';
        this.session = await DadWorkAuth.signInParent({ email, password });
        this.currentStudentId = normalizeStudentId(localStorage.getItem(STORAGE_KEY_STUDENT) || 'student_es');
        let resolved = false;
        if (this.session?.provider === 'firebase') {
          resolved = !!(await this.syncWithCloud({ silent: true }));
        }
        if (!resolved && !this.resolvePendingDeepLink()) {
          this.navigate('dashboard');
        }
      } catch (err) {
        if (errBox) {
          errBox.textContent = sanitizeErrorMessage(err?.message);
          errBox.classList.remove('hidden');
        }
      }
    }

    async handleParentSignUp() {
      const errBox = document.getElementById('parent-auth-error');
      try {
        const email = document.getElementById('parent-signup-email')?.value || '';
        const password = document.getElementById('parent-signup-password')?.value || '';
        const confirmAdult = !!document.getElementById('parent-signup-adult')?.checked;
        const esName = document.getElementById('signup-es-name')?.value || '';
        const msName = document.getElementById('signup-ms-name')?.value || '';
        const esPin = document.getElementById('signup-es-pin')?.value || '1111';
        const msPin = document.getElementById('signup-ms-pin')?.value || '2222';
        this.session = await DadWorkAuth.signUpParent({ email, password, confirmAdult, esName, msName, esPin, msPin });
        this.currentStudentId = 'student_es';
        localStorage.setItem(STORAGE_KEY_STUDENT, this.currentStudentId);
        if (this.session?.provider === 'firebase') {
          this.syncStatus = 'synced';
        }
        if (!this.resolvePendingDeepLink()) {
          this.navigate('dashboard');
        }
      } catch (err) {
        if (errBox) {
          errBox.textContent = sanitizeErrorMessage(err?.message);
          errBox.classList.remove('hidden');
        }
      }
    }

    async handleStudentSignIn() {
      const errBox = document.getElementById('student-auth-error');
      try {
        const familyCode = document.getElementById('student-login-code')?.value || '';
        const studentId = document.querySelector('input[name="student-login-profile"]:checked')?.value || 'student_es';
        const pin = document.getElementById('student-login-pin')?.value || '';
        this.session = await DadWorkAuth.signInStudent({ familyCode, studentId, pin });
        this.currentStudentId = this.session.studentId;
        localStorage.setItem(STORAGE_KEY_STUDENT, this.currentStudentId);
        let resolved = false;
        if (this.session?.provider === 'firebase') {
          resolved = !!(await this.syncWithCloud({ silent: true }));
        }
        if (!resolved && !this.resolvePendingDeepLink()) {
          this.navigate('units');
        }
      } catch (err) {
        if (errBox) {
          errBox.textContent = sanitizeErrorMessage(err?.message);
          errBox.classList.remove('hidden');
        }
      }
    }

    async handleCreateTestAccounts() {
      try {
        const res = await DadWorkAuth.createTestFamilyAccounts();
        this.session = res.session;
        this.currentStudentId = 'student_es';
        localStorage.setItem(STORAGE_KEY_STUDENT, this.currentStudentId);
        alert(`Test Family Created!\n\nParent: parent@dadwork.test / DadWorkTest123!\nFamily Code: ${res.familyCode}\nElementary PIN: 1111 | Middle School PIN: 2222`);
        this.navigate('dashboard');
      } catch (err) {
        alert(sanitizeErrorMessage(err?.message));
      }
    }

    openPrivacyModal() {
      this.openModal(`
        <div class="space-y-4 text-left">
          <div class="flex items-center gap-3">
            <span class="text-3xl">🛡️</span>
            <div>
              <h2 class="text-lg font-black text-slate-900">Privacy, COPPA &amp; Kid-Safety Summary</h2>
              <p class="text-xs text-slate-500">How DadWork protects student and family data.</p>
            </div>
          </div>
          <ul class="space-y-2 text-xs text-slate-700 list-disc pl-5 leading-relaxed">
            <li><strong>Parent-Led Accounts:</strong> Only parents/guardians (18+) create accounts. Children log in using a parent-issued Family Code and 4-digit PIN—no child email, phone, or real full name is required.</li>
            <li><strong>Photo EXIF Stripping:</strong> Uploaded homework photos are re-encoded on-device via HTML5 Canvas to strip GPS coordinates, timestamps, and camera identifiers.</li>
            <li><strong>Strict Role Isolation:</strong> Student sessions are locked to their own grade profile and cannot access homework uploads, Settings, API keys, or sibling profiles.</li>
            <li><strong>Zero Ads or Tracking:</strong> No third-party ad networks, no behavioral profiling, and no selling of student data.</li>
          </ul>
        </div>
      `);
    }

    renderDashboard() {
      const student = this.getStudent();
      const units = this.getStudentUnits();
      
      let totalAttempts = 0;
      let completedUnits = 0;
      let totalScoreSum = 0;
      let scoredAttemptsCount = 0;

      units.forEach(u => {
        const atts = u.attempts || [];
        totalAttempts += atts.length;
        if (atts.length > 0) {
          completedUnits += 1;
          const latest = atts[atts.length - 1];
          totalScoreSum += latest.percentage;
          scoredAttemptsCount += 1;
        }
      });

      const avgScore = scoredAttemptsCount > 0 ? Math.round(totalScoreSum / scoredAttemptsCount) : 0;
      const isParent = this.session?.role === 'parent';
      const randomWelcome = student.dialogue.welcome[Math.floor(Math.random() * student.dialogue.welcome.length)];

      return `
        <div class="space-y-6 max-w-6xl mx-auto">
          <div class="rounded-3xl p-6 sm:p-8 bg-gradient-to-r ${student.theme.gradient} text-white shadow-xl relative overflow-hidden">
            <div class="relative z-10 max-w-2xl space-y-2">
              <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/20 backdrop-blur-md text-xs font-black uppercase tracking-wider">
                <span>${student.theme.avatarEmoji}</span>
                <span>${isParent ? `Parent Overview • ${escapeHtml(student.name)} (${escapeHtml(student.gradeLevel)})` : `${escapeHtml(student.name)} • ${escapeHtml(student.theme.favoriteTag)}`}</span>
              </div>
              <h1 class="text-2xl sm:text-3xl font-black tracking-tight leading-tight">
                ${isParent ? `Managing ${escapeHtml(student.name)}'s Study Units &amp; Progress` : randomWelcome}
              </h1>
              <p class="text-xs sm:text-sm text-white/90 leading-relaxed pt-1">
                ${isParent
                  ? 'Upload new homework packets, review or publish draft units, track quiz pacing, or hand off this device.'
                  : 'Dad is in your corner! Explore diagrams, practice flashcards, and take quizzes without rushing to unlock new dad jokes!'}
              </p>
            </div>
            <div class="absolute -right-4 -bottom-6 text-9xl opacity-20 select-none pointer-events-none">
              ${student.id === 'student_ms' ? '⚽' : '🍌'}
            </div>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div class="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-sm">
              <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Homework Units</div>
              <div class="text-2xl sm:text-3xl font-black text-slate-900 mt-1">${units.length}</div>
              <div class="text-xs text-slate-500 mt-0.5">${completedUnits} completed</div>
            </div>

            <div class="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-sm">
              <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Average Mastery</div>
              <div class="text-2xl sm:text-3xl font-black ${avgScore >= 80 ? 'text-emerald-600' : 'text-amber-600'} mt-1">
                ${avgScore}%
              </div>
              <div class="text-xs text-slate-500 mt-0.5">Latest score per unit</div>
            </div>

            <div class="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-sm">
              <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Total Quiz Tries</div>
              <div class="text-2xl sm:text-3xl font-black text-indigo-600 mt-1">${totalAttempts}</div>
              <div class="text-xs text-slate-500 mt-0.5">Progression history</div>
            </div>

            <div class="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-sm">
              <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Dad Joke Vault</div>
              <div class="text-2xl sm:text-3xl font-black text-amber-500 mt-1">
                ${student.dadJokes.filter(j => j.unlocked).length} / ${student.dadJokes.length}
              </div>
              <div class="text-xs text-slate-500 mt-0.5">${isParent ? 'Unlocked by 80%+ quiz scores' : 'Score 80%+ to unlock'}</div>
            </div>
          </div>

          <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 class="text-lg font-black text-slate-900 flex items-center gap-2">
                  <span>📚</span>
                  <span>Active Units &amp; Progression Graphs</span>
                </h2>
                <p class="text-xs text-slate-500">Includes visual biology diagrams, math equations, and spelling units.</p>
              </div>
              ${isParent ? `
                <button type="button" data-action="navigate" data-view="upload" class="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition-all active:scale-95 flex items-center gap-1.5 self-start sm:self-auto">
                  <span>+</span>
                  <span>Snap / Upload Multi-Page Packet</span>
                </button>
              ` : ''}
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              ${units.map(unit => this.renderUnitCardHtml(unit, isParent)).join('')}
            </div>
          </div>
        </div>
      `;
    }

    classifyPracticeBucket(unit) {
      const atts = Array.isArray(unit?.attempts) ? unit.attempts : [];
      if (atts.length === 0) return 'new';
      const bestPct = Math.max(...atts.map(a => Math.min(100, Math.max(0, Number(a?.percentage) || 0))));
      return bestPct >= 80 ? 'mastered' : 'in_progress';
    }

    renderUnitCardHtml(unit, isParent) {
      const atts = unit.attempts || [];
      const latest = atts[atts.length - 1];
      const safeUnitId = escapeHtml(unit.id);
      const isDraft = unit.status === 'draft';

      return `
        <div class="bg-white rounded-2xl p-5 border ${isDraft ? 'border-amber-300 bg-amber-50/20' : 'border-slate-200'} hover:border-indigo-400 hover:shadow-md transition-all flex flex-col justify-between space-y-4">
          <div>
            <div class="flex items-center justify-between mb-2">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full ${unit.subject === 'Math' ? 'bg-indigo-100 text-indigo-700' : unit.subject === 'Spelling' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}">
                  ${escapeHtml(unit.subject)}
                </span>
                ${unit.diagramType ? `<span class="text-[10px] font-black uppercase bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full">🔬 Diagram</span>` : ''}
                ${isParent ? `
                  <button type="button" data-action="toggle-unit-status" data-unit-id="${safeUnitId}" class="text-[10px] font-black uppercase px-2 py-0.5 rounded-full border transition-all ${isDraft ? 'bg-amber-100 border-amber-300 text-amber-900 hover:bg-amber-200' : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'}" title="Click to toggle Draft / Published">
                    ${isDraft ? '📝 Draft' : '✓ Published'}
                  </button>
                ` : ''}
              </div>
              <span class="text-[11px] text-slate-400 font-medium">${escapeHtml(unit.dateAdded)}</span>
            </div>
            <h3 class="font-extrabold text-slate-900 text-base leading-snug cursor-pointer hover:text-indigo-600" data-action="open-study" data-unit-id="${safeUnitId}">
              ${escapeHtml(unit.title)}
            </h3>
            <p class="text-xs text-slate-500 line-clamp-2 mt-1.5">${escapeHtml(unit.studyGuide?.summary || unit.notes || 'Homework unit')}</p>
          </div>

          <div class="pt-3 border-t border-slate-100 flex items-center justify-between">
            <div class="text-xs">
              ${latest ? `
                <span class="font-black ${latest.percentage >= 80 ? 'text-emerald-600' : 'text-amber-600'}">${Number(latest.percentage)}%</span>
                <span class="text-slate-400 text-[11px]">(${atts.length} ${atts.length === 1 ? 'try' : 'tries'})</span>
              ` : '<span class="text-slate-400 italic">Not taken yet</span>'}
            </div>

            <div class="flex items-center gap-1.5">
              ${isParent ? `
                <button type="button" data-action="edit-unit" data-unit-id="${safeUnitId}" class="px-2 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 transition-all" title="Edit unit details">
                  ✏️
                </button>
                <button type="button" data-action="delete-unit" data-unit-id="${safeUnitId}" class="px-2 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-bold text-rose-700 transition-all" title="Delete unit">
                  🗑️
                </button>
                <button type="button" data-action="copy-share-link" data-unit-id="${safeUnitId}" class="px-2.5 py-1.5 rounded-lg border ${isDraft ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed' : 'border-slate-200 hover:bg-slate-50 text-slate-700'} text-xs font-bold transition-all" title="${isDraft ? 'Publish unit first to share link' : 'Share link with student'}" aria-label="Share unit link">
                  📤
                </button>
              ` : ''}
              ${atts.length > 0 ? `
                <button type="button" data-action="view-progression" data-unit-id="${safeUnitId}" class="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 transition-all" title="View progression curve">
                  📈
                </button>
              ` : ''}
              <button type="button" data-action="open-study" data-unit-id="${safeUnitId}" class="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition-all">
                ${isParent ? '👁️ Preview →' : 'Study →'}
              </button>
            </div>
          </div>
        </div>
      `;
    }

    renderUnitsList() {
      const student = this.getStudent();
      const units = this.getStudentUnits();
      const isParent = this.session?.role === 'parent';
      const subjects = ['ALL', 'Math', 'Spelling', 'Vocabulary', 'Science', 'Social Studies', 'Reading', 'Writing', 'General Studies'];

      const filtered = this.selectedSubjectFilter === 'ALL'
        ? units
        : units.filter(u => u.subject.toLowerCase() === this.selectedSubjectFilter.toLowerCase());

      if (!isParent) {
        const newUnits = filtered.filter(u => this.classifyPracticeBucket(u) === 'new');
        const inProgressUnits = filtered.filter(u => this.classifyPracticeBucket(u) === 'in_progress');
        const masteredUnits = filtered.filter(u => this.classifyPracticeBucket(u) === 'mastered');

        const renderBucket = (title, emoji, badgeClass, items, emptyText) => `
          <section class="space-y-3">
            <div class="flex items-center justify-between">
              <h2 class="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2">
                <span>${emoji}</span>
                <span>${title}</span>
                <span class="px-2 py-0.5 rounded-full text-[11px] font-black ${badgeClass}">${items.length}</span>
              </h2>
            </div>
            ${items.length > 0 ? `
              <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                ${items.map(u => this.renderUnitCardHtml(u, false)).join('')}
              </div>
            ` : `
              <div class="p-4 rounded-2xl border border-dashed border-slate-200 bg-white/60 text-xs text-slate-400 text-center">
                ${emptyText}
              </div>
            `}
          </section>
        `;

        return `
          <div class="space-y-6 max-w-6xl mx-auto">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 class="text-2xl font-black text-slate-900">🎯 ${escapeHtml(student.name)}'s Practice Area</h1>
                <p class="text-xs text-slate-500">Pick a unit to study, practice flashcards, or take a quiz. Score 80%+ to master it!</p>
              </div>
              ${this.session?.lockedHandoff ? `
                <div class="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900">
                  📱 Study Mode — Hand this device back to your parent when you're done!
                </div>
              ` : ''}
            </div>

            <div class="flex items-center gap-2 overflow-x-auto pb-1">
              ${subjects.map(s => `
                <button type="button" data-action="set-subject-filter" data-subject="${escapeHtml(s)}" class="px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${this.selectedSubjectFilter === s ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'}">
                  ${escapeHtml(s)}
                </button>
              `).join('')}
            </div>

            ${renderBucket('New / To Do', '🆕', 'bg-indigo-100 text-indigo-800', newUnits, 'No new units waiting right now.')}
            ${renderBucket('In Progress', '📝', 'bg-amber-100 text-amber-800', inProgressUnits, 'No units in progress yet—start any unit above!')}
            ${renderBucket('Mastered (80%+)', '🏆', 'bg-emerald-100 text-emerald-800', masteredUnits, 'Score 80% or higher on a quiz to move units here!')}
          </div>
        `;
      }

      return `
        <div class="space-y-6 max-w-6xl mx-auto">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 class="text-2xl font-black text-slate-900">${escapeHtml(student.name)}'s Homework Units</h1>
              <p class="text-xs text-slate-500">Captured study guides, memorization decks, and quizzes. Toggle Draft vs. Published anytime.</p>
            </div>
            <button type="button" data-action="navigate" data-view="upload" class="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md transition-all active:scale-95 flex items-center gap-2 self-start sm:self-auto">
              <span>📷</span>
              <span>Snap / Upload Multi-Page Packet</span>
            </button>
          </div>

          <div class="flex items-center gap-2 overflow-x-auto pb-1">
            ${subjects.map(s => `
              <button type="button" data-action="set-subject-filter" data-subject="${escapeHtml(s)}" class="px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${this.selectedSubjectFilter === s ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'}">
                ${escapeHtml(s)}
              </button>
            `).join('')}
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            ${filtered.length > 0
              ? filtered.map(unit => this.renderUnitCardHtml(unit, true)).join('')
              : `<div class="col-span-full p-6 rounded-2xl border border-dashed border-slate-200 bg-white/60 text-xs text-slate-400 text-center">No units match the "${escapeHtml(this.selectedSubjectFilter)}" filter yet.</div>`}
          </div>
        </div>
      `;
    }

    setSubjectFilter(s) {
      this.selectedSubjectFilter = s;
      this.renderCurrentView();
    }

    openStudyUnit(unitId) {
      this.activeUnitId = unitId;
      this.navigate('study', unitId);
    }

    togglePacketViewer() {
      const viewer = document.getElementById('packet-original-viewer');
      if (viewer) {
        viewer.classList.toggle('hidden');
      }
    }

    selectDiagramPart(diagramType, partId) {
      const diagram = BIOLOGICAL_DIAGRAMS[diagramType];
      if (!diagram) return;
      const part = diagram.parts.find(p => p.id === partId);
      if (!part) return;

      const student = this.getStudent();
      const tip = student.id === 'student_ms' ? part.msDadTip : part.esDadTip;

      const nameEl = document.getElementById('diagram-part-name');
      const roleEl = document.getElementById('diagram-part-role');
      const tipEl = document.getElementById('diagram-part-dad-tip');

      if (nameEl) nameEl.textContent = `Pin ${part.id}: ${part.name}`;
      if (roleEl) roleEl.textContent = part.role;
      if (tipEl) tipEl.textContent = `Dad says: "${tip}"`;

      // Read name aloud
      this.speakWord(part.name);
    }

    renderStudy() {
      const main = document.getElementById('app-main');
      if (!main) return;
      const unit = this.getActiveUnit();
      if (!unit) {
        this.navigate('units');
        return;
      }
      const student = this.getStudent();
      main.innerHTML = renderStudyView(unit, student, this.session);
      this.initScratchpad();
    }

    switchStudyTab(tabName) {
      ['lesson', 'memory', 'diagram', 'scratchpad'].forEach(t => {
        const el = document.getElementById(`study-panel-${t}`);
        const btn = document.getElementById(`tab-btn-${t}`);
        if (el) {
          if (t === tabName) el.classList.remove('hidden');
          else el.classList.add('hidden');
        }
        if (btn) {
          if (t === tabName) {
            btn.className = "study-tab-btn flex-1 min-w-[120px] py-2.5 px-4 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 bg-white text-slate-900 shadow-sm";
          } else {
            btn.className = "study-tab-btn flex-1 min-w-[120px] py-2.5 px-4 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 text-slate-600 hover:text-slate-900";
          }
        }
      });
      if (tabName === 'scratchpad') {
        setTimeout(() => this.initScratchpad(), 50);
      }
    }

    toggleCardFlip(cardElement) {
      const front = cardElement.querySelector('.card-front');
      const back = cardElement.querySelector('.card-back');
      if (front && back) {
        front.classList.toggle('hidden');
        back.classList.toggle('hidden');
      }
    }

    speakWord(word) {
      if (!word) return;
      try {
        if ('speechSynthesis' in window) {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(word);
          utterance.rate = 0.85;
          utterance.pitch = 1.0;
          window.speechSynthesis.speak(utterance);
        }
      } catch (e) {
        console.warn('Speech synthesis unavailable:', e);
      }
    }

    checkSpellingInput(targetWord) {
      const input = document.getElementById('spelling-test-input');
      const feedback = document.getElementById('spelling-test-feedback');
      if (!input || !feedback) return;

      const value = input.value.trim().toLowerCase();
      const cleanTarget = (targetWord || '').trim().toLowerCase();

      if (value === cleanTarget) {
        feedback.className = "text-xs font-bold text-emerald-700";
        feedback.textContent = `🎉 YES! "${targetWord.toUpperCase()}" is 100% correct! Super Hero level spelling!`;
      } else {
        feedback.className = "text-xs font-bold text-rose-700";
        feedback.textContent = `❌ Close! Check the spelling: ${cleanTarget.split('').join('-').toUpperCase()}. Try typing it again!`;
      }
    }

    initScratchpad() {
      const canvas = document.getElementById('math-scratchpad-canvas');
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      this.scratchpadCtx = ctx;

      let drawing = false;
      const getPos = (e) => {
        const rect = canvas.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        return {
          x: (clientX - rect.left) * (canvas.width / rect.width),
          y: (clientY - rect.top) * (canvas.height / rect.height)
        };
      };

      canvas.onmousedown = canvas.ontouchstart = (e) => {
        e.preventDefault();
        drawing = true;
        const pos = getPos(e);
        ctx.beginPath();
        ctx.moveTo(pos.x, pos.y);
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
      };

      canvas.onmousemove = canvas.ontouchmove = (e) => {
        if (!drawing) return;
        e.preventDefault();
        const pos = getPos(e);
        ctx.lineTo(pos.x, pos.y);
        ctx.stroke();
      };

      window.onmouseup = window.ontouchend = () => {
        drawing = false;
      };
    }

    clearScratchpad() {
      const canvas = document.getElementById('math-scratchpad-canvas');
      if (!canvas || !this.scratchpadCtx) return;
      this.scratchpadCtx.clearRect(0, 0, canvas.width, canvas.height);
    }

    startQuiz(unitId) {
      this.activeUnitId = unitId;
      this.navigate('quiz', unitId);
    }

    renderQuizContainer() {
      const main = document.getElementById('app-main');
      if (!main) return;
      const unit = this.getActiveUnit();
      if (!unit) {
        this.navigate('units');
        return;
      }
      const student = this.getStudent();

      const role = this.session?.role || 'guest';
      main.innerHTML = `
        ${role === 'parent' ? `
          <div class="max-w-2xl mx-auto mt-2 p-3 rounded-2xl bg-indigo-50 border border-indigo-200 text-xs font-bold text-indigo-900 text-center">
            👀 Parent Quiz Preview — Your answers will not be saved to ${escapeHtml(student.name)}'s score history.
          </div>
        ` : ''}
        <div id="quiz-container" class="py-4"></div>
      `;

      this.activeQuizRunner = new QuizRunner(unit, student, (attemptRecord) => {
        if (!this.session || this.session.role === 'parent') return;
        if (!unit.attempts) unit.attempts = [];
        unit.attempts.push(attemptRecord);
        this.saveUnits();

        if (this.session?.provider === 'firebase' && this.session.familyCode && !this.session.lockedHandoff) {
          FirebaseAuthAdapter.getValidIdToken()
            .then(tok => FirestoreSyncClient.syncUnitAttempts(this.session.familyCode, unit, tok))
            .then(res => {
              if (res?.ok && Array.isArray(res.attempts)) {
                unit.attempts = res.attempts;
                this.saveUnits();
              }
            })
            .catch(err => console.warn('Attempt cloud sync notice:', sanitizeErrorMessage(err?.message)));
        }

        if (attemptRecord.percentage >= 80) {
          const lockedJokes = student.dadJokes.filter(j => !j.unlocked);
          if (lockedJokes.length > 0) {
            lockedJokes[0].unlocked = true;
          }
        }
      }, {
        allowShareToDad: role === 'student' && !this.session?.lockedHandoff,
        allowViewProgression: !!this.session,
        role,
        lockedHandoff: !!this.session?.lockedHandoff
      });

      this.activeQuizRunner.start();
    }

    submitQuizAnswer(selectedIdx) {
      if (this.activeQuizRunner) {
        this.activeQuizRunner.handleAnswer(selectedIdx);
      }
    }

    submitQuizTextAnswer() {
      const input = document.getElementById('quiz-text-answer-input');
      if (this.activeQuizRunner && input) {
        this.activeQuizRunner.handleAnswer(null, input.value);
      }
    }

    nextQuizQuestion() {
      if (this.activeQuizRunner) {
        this.activeQuizRunner.nextQuestion();
      }
    }

    viewUnitProgression(unitId) {
      this.activeUnitId = unitId;
      this.navigate('progression', unitId);
    }

    renderProgressionView() {
      const main = document.getElementById('app-main');
      if (!main) return;
      const unit = this.getActiveUnit();
      if (!unit) {
        this.navigate('units');
        return;
      }
      const student = this.getStudent();

      const isStudent = this.session?.role === 'student';

      main.innerHTML = `
        <div class="max-w-4xl mx-auto space-y-6">
          <div class="flex items-center justify-between">
            <button type="button" data-action="navigate" data-view="units" class="inline-flex items-center gap-2 text-sm font-bold text-slate-600 hover:text-slate-900 bg-white px-3.5 py-2 rounded-xl border border-slate-200 shadow-sm transition-all active:scale-95">
              <span>←</span> ${isStudent ? 'Back to Practice Area' : 'Back to Units'}
            </button>
            <div class="flex items-center gap-2">
              ${!isStudent ? `
                <button type="button" data-action="copy-share-link" data-unit-id="${escapeHtml(unit.id)}" class="px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm">
                  <span>📤</span>
                  <span>Share to ${escapeHtml(student.name)}</span>
                </button>
              ` : ''}
              <button type="button" data-action="open-study" data-unit-id="${escapeHtml(unit.id)}" class="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-all shadow-sm">
                ${isStudent ? 'Open Study Guide →' : 'Preview Study Guide →'}
              </button>
            </div>
          </div>

          ${renderUnitProgression(unit, student, isStudent)}
        </div>
      `;
    }

    // ==========================================
    // MULTI-PAGE PACKET INTAKE SYSTEM
    // ==========================================
    renderUploadView() {
      if (!this.session || this.session.role !== 'parent') return '';
      const student = this.getStudent();
      const pageCount = this.packetPages.length;
      const hasApiKey = !!getGeminiApiKey();

      return `
        <div class="max-w-3xl mx-auto space-y-6">
          <div class="text-center space-y-2">
            <div class="text-4xl mb-1">📸 ➔ 📑 ➔ 📁</div>
            <h1 class="text-2xl sm:text-3xl font-black text-slate-900">Upload Homework, Worksheets & Study Files</h1>
            <p class="text-xs sm:text-sm text-slate-500 max-w-lg mx-auto">
              Snap pages with camera, choose from photo library, record a video scan, or upload documents directly (PDFs, Word DOCX, and docs)! DadWork combines everything into a single tailored study unit.
            </p>
          </div>

          <!-- GEMINI VISION AI STATUS BANNER -->
          ${hasApiKey ? `
            <div class="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div class="flex items-center gap-2.5">
                <span class="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse flex-shrink-0"></span>
                <div>
                  <span class="font-extrabold text-emerald-950">Gemini 1.5 Flash Vision AI: Connected</span>
                  <p class="text-emerald-700 text-[11px]">Smartphone camera photos, handwriting, and diagrams will be visually read by AI.</p>
                </div>
              </div>
              <div class="flex items-center gap-2 self-end sm:self-auto flex-shrink-0">
                <button type="button" data-action="test-api-key" class="px-3 py-1.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold transition-all flex items-center gap-1">
                  <span>⚡</span> Test AI Connection
                </button>
                <button type="button" data-action="open-api-key-modal" class="px-2.5 py-1.5 rounded-lg bg-white border border-emerald-200 hover:bg-emerald-100 text-emerald-800 font-bold transition-all">
                  ⚙️ Key
                </button>
              </div>
            </div>
          ` : `
            <div class="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-2.5 text-xs text-amber-950">
              <div class="flex items-start justify-between gap-2">
                <div class="flex items-start gap-2">
                  <span class="text-lg">💡</span>
                  <div>
                    <span class="font-extrabold text-amber-900">Visual Photo Reading Needs Free Gemini Key:</span>
                    <p class="text-[11px] text-amber-800 mt-0.5 leading-relaxed">
                      To read handwriting and math problems directly from camera photos, DadWork connects to Google Gemini 1.5 Flash (100% free with no credit card). Without an API key, you can use the <strong>Topic Assistant</strong> to build tailored units instantly!
                    </p>
                  </div>
                </div>
              </div>
              <div class="flex flex-wrap items-center gap-2 pt-1">
                <button type="button" data-action="open-api-key-modal" class="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold transition-all shadow-xs flex items-center gap-1.5">
                  <span>🔑</span> Enter Free Gemini Key
                </button>
                <button type="button" data-action="open-topic-assistant" class="px-3 py-1.5 rounded-xl bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 font-bold transition-all flex items-center gap-1.5">
                  <span>📝</span> Quick Topic Assistant
                </button>
                <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" class="text-[11px] text-amber-700 underline font-semibold hover:text-amber-900 ml-1">
                  Get Free Key at Google AI Studio ↗
                </a>
              </div>
            </div>
          `}

          <div class="bg-white rounded-3xl p-5 sm:p-7 border border-slate-200 shadow-sm space-y-5">
            <div class="flex items-center justify-between pb-3 border-b border-slate-100">
              <div class="flex items-center gap-2">
                <span class="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 font-black text-xs flex items-center justify-center">
                  ${pageCount}
                </span>
                <span class="text-sm font-black text-slate-900">
                  ${pageCount === 0 ? 'No Materials Captured Yet' : `${pageCount} File${pageCount > 1 ? 's' : ''}/Page${pageCount > 1 ? 's' : ''} in this Packet`}
                </span>
              </div>

              ${pageCount > 0 ? `
                <button type="button" data-action="clear-packet-pages" class="text-xs font-bold text-rose-600 hover:text-rose-800 transition-all flex items-center gap-1">
                  <span>🗑️</span>
                  <span>Clear All</span>
                </button>
              ` : ''}
            </div>

            ${pageCount > 0 ? `
              <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                ${this.packetPages.map((p, idx) => {
                  const safeName = escapeHtml(p.name || 'Item');
                  const safeImg = sanitizeImageSrc(p.data || '');
                  return `
                  <div class="relative group rounded-2xl border-2 border-indigo-200 bg-slate-50 overflow-hidden shadow-sm flex flex-col justify-between">
                    <div class="relative bg-slate-900/5 h-36 flex items-center justify-center overflow-hidden">
                      ${p.isVideo ? `
                        <div class="text-center p-3">
                          <span class="text-3xl">🎥</span>
                          <div class="text-[10px] font-bold text-slate-600 mt-1 truncate max-w-[100px]">${safeName}</div>
                          <div class="text-[9px] text-slate-400 font-mono">${escapeHtml(p.sizeFormatted || '')}</div>
                        </div>
                      ` : p.isPdf ? `
                        <div class="text-center p-3 flex flex-col items-center">
                          <span class="text-3xl">📄</span>
                          <span class="text-[10px] font-extrabold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full mt-1">PDF DOCUMENT</span>
                          <div class="text-[10px] font-bold text-slate-700 mt-1 truncate max-w-[110px]" title="${safeName}">${safeName}</div>
                          <div class="text-[9px] text-slate-400 font-mono">${escapeHtml(p.sizeFormatted || '')}</div>
                        </div>
                      ` : p.isDocx || p.isDoc ? `
                        <div class="text-center p-3 flex flex-col items-center">
                          <span class="text-3xl">📝</span>
                          <span class="text-[10px] font-extrabold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full mt-1">WORD DOCX</span>
                          <div class="text-[10px] font-bold text-slate-700 mt-1 truncate max-w-[110px]" title="${safeName}">${safeName}</div>
                          <div class="text-[9px] text-slate-400 font-mono">${escapeHtml(p.sizeFormatted || '')}</div>
                        </div>
                      ` : p.isTxt ? `
                        <div class="text-center p-3 flex flex-col items-center">
                          <span class="text-3xl">📃</span>
                          <span class="text-[10px] font-extrabold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full mt-1">TEXT FILE</span>
                          <div class="text-[10px] font-bold text-slate-700 mt-1 truncate max-w-[110px]" title="${safeName}">${safeName}</div>
                          <div class="text-[9px] text-slate-400 font-mono">${escapeHtml(p.sizeFormatted || '')}</div>
                        </div>
                      ` : `
                        ${safeImg ? `<img src="${safeImg}" alt="${safeName}" class="w-full h-full object-cover" />` : `<div class="text-xs text-slate-400">Image</div>`}
                      `}
                      <button type="button" data-action="remove-packet-page" data-page-index="${idx}" class="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-rose-600 text-white font-black text-xs flex items-center justify-center shadow-md hover:bg-rose-700 transition-all" title="Remove this page">
                        ✕
                      </button>
                    </div>
                    <div class="p-2 bg-white text-center border-t border-slate-100 flex items-center justify-between text-xs">
                      <span class="font-bold text-slate-800">Item ${idx + 1}</span>
                      <span class="text-[10px] text-slate-400 font-mono font-bold">${p.isPdf ? 'PDF' : p.isDocx ? 'DOCX' : p.isVideo ? 'VIDEO' : p.isTxt ? 'TXT' : 'IMAGE'}</span>
                    </div>
                  </div>
                `;
                }).join('')}

                <label class="cursor-pointer border-2 border-dashed border-indigo-300 hover:border-indigo-500 rounded-2xl p-4 flex flex-col items-center justify-center text-center gap-1 bg-indigo-50/20 hover:bg-indigo-50/50 transition-all h-44">
                  <span class="text-2xl text-indigo-600">+</span>
                  <span class="text-xs font-bold text-indigo-700">Add Next Page</span>
                  <span class="text-[10px] text-indigo-400">Appends to packet</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/bmp,video/*,.pdf,.docx,.txt,.rtf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/*" multiple class="hidden" data-change-action="packet-file-input" data-wipe="false" />
                </label>
              </div>
            ` : `
              <div class="border-2 border-dashed border-slate-300 rounded-2xl p-6 text-center space-y-3" data-drop-zone="packet">
                <div class="text-4xl">📚</div>
                <div class="text-sm font-bold text-slate-700">Add homework: Photos, Videos, PDFs, or Word Documents (.docx)</div>
                <div class="text-xs text-slate-400">Snap pages with camera, choose from photo library, record a video scan, or upload PDF / DOCX study guides!</div>
              </div>
            `}

            <div class="flex items-center justify-between p-3.5 bg-blue-50/70 rounded-2xl border border-blue-200 text-xs text-blue-900">
              <div class="flex items-center gap-2">
                <span class="text-base">📄</span>
                <span><strong>Fresh Upload:</strong> Selecting any document or PDF automatically clears old files to analyze just your new upload.</span>
              </div>
              ${pageCount > 0 ? `
                <button type="button" data-action="clear-packet-pages" class="px-3 py-1 rounded-xl bg-white border border-blue-200 font-bold hover:bg-blue-100 text-blue-800 shadow-xs transition-all">
                  Reset / Clear All ✕
                </button>
              ` : ''}
            </div>

            <div class="flex flex-wrap items-center justify-center gap-3 pt-2">
              <label class="cursor-pointer px-4 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm shadow-md transition-all active:scale-95 flex items-center gap-2">
                <span>📸</span>
                <span>${pageCount === 0 ? 'Snap Page 1' : 'Snap Next Page'}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" class="hidden" data-change-action="packet-file-input" data-wipe="${pageCount === 0 ? 'true' : 'false'}" />
              </label>

              <label class="cursor-pointer px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs sm:text-sm border border-slate-200 transition-all active:scale-95 flex items-center gap-2">
                <span>🖼️</span>
                <span>Choose Photos</span>
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/bmp" multiple class="hidden" data-change-action="packet-file-input" data-wipe="${pageCount === 0 ? 'true' : 'false'}" />
              </label>

              <label class="cursor-pointer px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm shadow-md transition-all active:scale-95 flex items-center gap-2" title="Select files such as PDFs, Word DOCX, or text worksheets (starts fresh)">
                <span>📁</span>
                <span>Upload Files (PDF, Word DOCX)</span>
                <input type="file" accept=".pdf,.docx,.txt,.rtf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/*" multiple class="hidden" data-change-action="packet-file-input" data-wipe="true" />
              </label>

              <label class="cursor-pointer px-4 py-3 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold text-xs sm:text-sm border border-amber-200 transition-all active:scale-95 flex items-center gap-2" title="Record or upload a quick video flipping through the pages">
                <span>🎥</span>
                <span>Record Video Scan</span>
                <input type="file" accept="video/*" capture="environment" class="hidden" data-change-action="packet-file-input" data-wipe="${pageCount === 0 ? 'true' : 'false'}" />
              </label>

              <button type="button" data-action="open-topic-assistant" class="px-4 py-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-900 font-bold text-xs sm:text-sm border border-indigo-200 transition-all active:scale-95 flex items-center gap-2" title="Create a customized lesson &amp; quiz directly by subject &amp; topic">
                <span>📝</span>
                <span>Topic Assistant (Quick Builder)</span>
              </button>
            </div>
          </div>

          <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div class="flex items-center gap-3">
              <span class="text-xs font-bold text-slate-500 uppercase">Assigned To:</span>
              <div class="flex items-center gap-1.5">
                <button type="button" data-action="set-upload-target-student" data-student-id="student_es" class="px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${this.currentStudentId === 'student_es' ? 'bg-amber-500 text-white shadow-sm' : 'bg-slate-100 text-slate-600'}">
                  ${escapeHtml(STUDENTS.student_es.name)} (Elementary) 🦸‍♂️
                </button>
                <button type="button" data-action="set-upload-target-student" data-student-id="student_ms" class="px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${this.currentStudentId === 'student_ms' ? 'bg-blue-600 text-white shadow-sm' : 'bg-slate-100 text-slate-600'}">
                  ${escapeHtml(STUDENTS.student_ms.name)} (Middle School) ⚡
                </button>
              </div>
            </div>

            ${pageCount > 0 ? `
              <button type="button" data-action="start-packet-analysis" class="px-6 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm shadow-lg transition-all active:scale-95 flex items-center justify-center gap-2">
                <span>🚀 Analyze Whole Packet (${pageCount} Items) →</span>
              </button>
            ` : `
              <div class="text-xs text-slate-400 italic">Add at least 1 page or document to start analysis</div>
            `}
          </div>

          <div id="upload-analyzing-spinner" class="hidden bg-white rounded-3xl p-8 border border-slate-200 shadow-xl text-center space-y-4">
            <div class="inline-block animate-spin text-5xl">⚙️</div>
            <h3 class="text-lg font-black text-slate-900" id="analyzing-status-title">DadWork AI is Analyzing the Entire Packet...</h3>
            <p class="text-xs text-slate-500 max-w-sm mx-auto" id="analyzing-status-sub">
              Reading all pages and documents, detecting biological diagrams and exercises, building customized Kitchen Table analogies, and assembling the comprehensive quiz!
            </p>
          </div>

          <div id="upload-confirmation-modal" class="hidden bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-xl space-y-5"></div>
        </div>
      `;
    }

    handlePacketFileInput(e, wipePrevious = true) {
      if (!this.session || this.session.role !== 'parent') return;
      if (e.target && e.target.files && e.target.files.length > 0) {
        this.addFilesToPacket(Array.from(e.target.files), wipePrevious);
        e.target.value = '';
      }
    }

    handlePacketDrop(e) {
      e.preventDefault();
      if (!this.session || this.session.role !== 'parent') return;
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        this.addFilesToPacket(Array.from(e.dataTransfer.files), true);
      }
    }

    async addFilesToPacket(files, wipePrevious = true) {
      if (wipePrevious) {
        this.packetPages = [];
        window._pendingNewUnit = null;
      }

      const formatBytes = (bytes) => {
        if (!bytes) return '';
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
      };

      const readFileAsDataURL = (file) => {
        return new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = (e) => resolve(e.target.result || '');
          reader.onerror = () => resolve('');
          reader.readAsDataURL(file);
        });
      };

      const readFileAsText = (file) => {
        return new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = (e) => resolve(e.target.result || '');
          reader.onerror = () => resolve('');
          reader.readAsText(file);
        });
      };

      const readFileAsArrayBuffer = (file) => {
        return new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = (e) => resolve(e.target.result);
          reader.onerror = () => resolve(null);
          reader.readAsArrayBuffer(file);
        });
      };

      for (const file of files) {
        const fileName = file.name || 'document';
        const lowerName = fileName.toLowerCase();
        const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(lowerName);
        const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');
        const isDocx = lowerName.endsWith('.docx') || file.type.includes('wordprocessingml');
        const isDoc = false;
        const isTxt = file.type.startsWith('text/') || /\.(txt|md|csv|rtf|json)$/i.test(lowerName);
        const isAllowedImage = (!file.type || /^image\/(jpeg|jpg|png|webp|bmp|gif)$/i.test(file.type)) && /\.(jpg|jpeg|png|webp|bmp|gif)$/i.test(lowerName);

        let dataUrl = '';
        let transientData = '';
        let extractedText = '';
        let mimeType = file.type;

        if (isDocx) {
          mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
          const buffer = await readFileAsArrayBuffer(file);
          if (buffer) {
            try {
              if (window.mammoth) {
                const res = await window.mammoth.extractRawText({ arrayBuffer: buffer });
                extractedText = (res && res.value) ? res.value.trim() : '';
              } else {
                extractedText = await extractDocxTextFallback(buffer);
              }
            } catch (err) {
              console.warn('Docx extraction error, trying fallback:', sanitizeErrorMessage(err?.message));
              extractedText = await extractDocxTextFallback(buffer);
            }
          }
        } else if (isTxt) {
          mimeType = file.type || 'text/plain';
          extractedText = await readFileAsText(file);
        } else if (isPdf) {
          mimeType = 'application/pdf';
          transientData = await readFileAsDataURL(file);
          try {
            const buffer = await readFileAsArrayBuffer(file);
            extractedText = await extractPdfText(buffer);
          } catch (err) {
            console.warn('PDF extraction error:', sanitizeErrorMessage(err?.message));
          }
        } else if (isAllowedImage) {
          mimeType = 'image/jpeg';
          try {
            dataUrl = await compressImageFile(file, 1400, 0.82);
          } catch (ie) {
            alert(`Skipped "${fileName}": ${ie?.message || 'Image could not be safely processed.'}`);
            continue;
          }
        } else if (isVideo) {
          mimeType = file.type || 'video/mp4';
          transientData = await readFileAsDataURL(file);
        } else {
          alert(`Unsupported file type "${fileName}". Please upload JPEG/PNG/WEBP images, PDF, DOCX, TXT, or MP4/WEBM video.`);
          continue;
        }

        const itemNum = this.packetPages.length + 1;
        const opaqueName = isPdf ? `PDF Document ${itemNum}`
          : isDocx ? `Word Document ${itemNum}`
          : isVideo ? `Video Scan ${itemNum}`
          : isTxt ? `Text File ${itemNum}`
          : `Page ${itemNum}`;
        const safePreview = extractedText ? sanitizePiiText(extractedText).slice(0, 180).trim() : '';

        this.packetPages.push({
          data: dataUrl,
          transientData: transientData,
          mimeType: mimeType || (isPdf ? 'application/pdf' : isVideo ? 'video/mp4' : isDocx ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'image/jpeg'),
          name: opaqueName,
          size: file.size,
          sizeFormatted: formatBytes(file.size),
          isVideo: isVideo,
          isPdf: isPdf,
          isDocx: isDocx,
          isDoc: isDoc || isDocx || isTxt,
          isTxt: isTxt,
          extractedText: extractedText,
          textPreview: safePreview
        });
      }

      this.renderCurrentView();
    }

    removePacketPage(index) {
      this.packetPages.splice(index, 1);
      this.renderCurrentView();
    }

    clearPacketPages() {
      this.packetPages = [];
      this.renderCurrentView();
    }

    async startPacketAnalysis() {
      if (!this.session || this.session.role !== 'parent') return;
      if (this.packetPages.length === 0) return;

      const apiKey = getGeminiApiKey();
      const hasTextExtraction = this.packetPages.some(p => p.extractedText && p.extractedText.trim().length > 20);

      // If Dad uploaded camera photos without text extraction and without a Gemini API key:
      if (!apiKey && !hasTextExtraction) {
        this.showNoApiKeyModal();
        return;
      }

      const spinner = document.getElementById('upload-analyzing-spinner');
      const confirmBox = document.getElementById('upload-confirmation-modal');

      if (spinner) spinner.classList.remove('hidden');

      try {
        let result;
        if (apiKey) {
          result = await analyzeWorksheetPacket(this.packetPages, this.currentStudentId);
        } else {
          result = simulateMultiPageAnalysis(this.packetPages, this.currentStudentId);
        }

        if (spinner) spinner.classList.add('hidden');
        if (confirmBox) {
          confirmBox.classList.remove('hidden');
          this.renderUploadConfirmation(result);
        }
      } catch (err) {
        if (spinner) spinner.classList.add('hidden');
        console.error('Packet analysis error:', sanitizeErrorMessage(err?.message));
        if (err.message === 'NO_API_KEY') {
          this.showNoApiKeyModal();
        } else {
          this.showAnalysisErrorModal(err.message);
        }
      }
    }

    renderUploadConfirmation(parsedData) {
      const confirmBox = document.getElementById('upload-confirmation-modal');
      if (!confirmBox) return;

      const pageThumbnails = this.packetPages.map(p => ({
        data: p.data,
        name: p.name,
        mimeType: p.mimeType,
        sizeFormatted: p.sizeFormatted,
        isPdf: p.isPdf,
        isDocx: p.isDocx,
        isDoc: p.isDoc,
        isTxt: p.isTxt,
        isVideo: p.isVideo,
        textPreview: p.textPreview
      }));

      window._pendingNewUnit = {
        id: `unit_${parsedData.studentId}_${Date.now()}`,
        studentId: parsedData.studentId || this.currentStudentId,
        subject: parsedData.subject || 'Math',
        diagramType: parsedData.diagramType || null,
        title: parsedData.title || 'New Study Unit',
        notes: parsedData.notes || `Homework material (${this.packetPages.length} file(s)/page(s))`,
        dateAdded: new Date().toISOString().split('T')[0],
        sourcePhotoUrl: pageThumbnails[0] ? pageThumbnails[0].data : null,
        sourcePages: pageThumbnails,
        studyGuide: parsedData.studyGuide,
        memorizationItems: parsedData.memorizationItems || [],
        quizQuestions: parsedData.quizQuestions || [],
        attempts: []
      };

      confirmBox.innerHTML = `
        <div class="space-y-4 text-left">
          <div class="flex items-center justify-between pb-3 border-b border-slate-100">
            <div class="flex items-center gap-2">
              <span class="text-2xl">✅</span>
              <div>
                <h3 class="text-lg font-black text-slate-900">Homework Materials Analyzed! Does this look right?</h3>
                <p class="text-xs text-slate-500">Synthesized ${this.packetPages.length} item(s) into one cohesive unit</p>
              </div>
            </div>
          </div>

          <div class="p-3 bg-slate-50 rounded-2xl border border-slate-200">
            <div class="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2">Attached Materials (${this.packetPages.length})</div>
            <div class="flex items-center gap-2 overflow-x-auto pb-1">
              ${this.packetPages.map((p, idx) => {
                const safeImg = sanitizeImageSrc(p.data || '');
                return `
                <div class="w-16 h-16 rounded-xl border border-slate-300 overflow-hidden flex-shrink-0 bg-white flex flex-col items-center justify-center p-1 text-center">
                  ${p.isVideo ? '<span class="text-xl">🎥</span><span class="text-[8px] font-bold text-amber-700">VIDEO</span>'
                    : p.isPdf ? '<span class="text-xl">📄</span><span class="text-[8px] font-bold text-rose-700">PDF</span>'
                    : p.isDocx || p.isDoc ? '<span class="text-xl">📝</span><span class="text-[8px] font-bold text-blue-700">DOCX</span>'
                    : p.isTxt ? '<span class="text-xl">📃</span><span class="text-[8px] font-bold text-slate-600">TXT</span>'
                    : (safeImg ? `<img src="${safeImg}" alt="${escapeHtml(p.name || 'Page')}" class="w-full h-full object-cover" />` : '<span class="text-xs text-slate-400">IMG</span>')}
                </div>
              `;
              }).join('')}
            </div>
          </div>

          <div class="space-y-3">
            <div>
              <label class="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">Assigned Student</label>
              <div class="flex items-center gap-3">
                <label class="flex items-center gap-2 cursor-pointer p-3 rounded-xl border border-slate-200 bg-slate-50 has-[:checked]:border-indigo-600 has-[:checked]:bg-indigo-50/50">
                  <input type="radio" name="confirm-student" value="student_es" ${window._pendingNewUnit.studentId === 'student_es' ? 'checked' : ''} data-change-action="pending-student" />
                  <span class="text-sm font-bold">${escapeHtml(STUDENTS.student_es.name)} (Elementary) 🦸‍♂️</span>
                </label>
                <label class="flex items-center gap-2 cursor-pointer p-3 rounded-xl border border-slate-200 bg-slate-50 has-[:checked]:border-indigo-600 has-[:checked]:bg-indigo-50/50">
                  <input type="radio" name="confirm-student" value="student_ms" ${window._pendingNewUnit.studentId === 'student_ms' ? 'checked' : ''} data-change-action="pending-student" />
                  <span class="text-sm font-bold">${escapeHtml(STUDENTS.student_ms.name)} (Middle School) ⚡</span>
                </label>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">Subject</label>
                <input type="text" id="confirm-subject-input" value="${escapeHtml(window._pendingNewUnit.subject)}" 
                       class="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500" 
                       data-change-action="pending-subject" />
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">Unit Title</label>
                <input type="text" id="confirm-title-input" value="${escapeHtml(window._pendingNewUnit.title)}" 
                       class="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500" 
                       data-change-action="pending-title" />
              </div>
            </div>

            ${window._pendingNewUnit.diagramType ? `
              <div class="p-3 rounded-xl bg-purple-50 border border-purple-200 text-xs text-purple-900 font-bold flex items-center gap-2">
                <span>🔬</span>
                <span>Detected Biological Diagram: [${escapeHtml(String(window._pendingNewUnit.diagramType).toUpperCase())}] with visual labeling quiz questions enabled!</span>
              </div>
            ` : ''}

            <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
              <div><strong>Summary:</strong> ${escapeHtml(window._pendingNewUnit.studyGuide?.summary || '')}</div>
              <div class="text-slate-500">✨ Generated: ${window._pendingNewUnit.memorizationItems.length} memorization cards &amp; ${window._pendingNewUnit.quizQuestions.length} quiz questions covering the full packet.</div>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <button type="button" data-action="navigate" data-view="upload" class="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-800 transition-all">
              Cancel
            </button>
            <button type="button" data-action="confirm-save-unit" data-status="draft" class="px-4 py-2.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs sm:text-sm font-bold transition-all active:scale-95">
              📝 Save as Draft
            </button>
            <button type="button" data-action="confirm-save-unit" data-status="published" class="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-md transition-all active:scale-95 flex items-center gap-2">
              <span>✓ Publish &amp; Preview</span>
            </button>
          </div>
        </div>
      `;
    }

    confirmAndSavePendingUnit(status = 'published') {
      if (!this.session || this.session.role !== 'parent') return;
      if (!window._pendingNewUnit) return;
      window._pendingNewUnit.status = status === 'draft' ? 'draft' : 'published';
      const unit = sanitizeUnitObject(window._pendingNewUnit, this.currentStudentId, false);
      window._pendingNewUnit = null;
      if (!unit) return;

      this.units.unshift(unit);
      this.saveUnits();

      if (this.session?.provider === 'firebase' && this.session.familyCode) {
        FirebaseAuthAdapter.getValidIdToken()
          .then(tok => FirestoreSyncClient.upsertUnit(this.session.familyCode, unit, tok))
          .catch(err => console.warn('Unit cloud save notice:', sanitizeErrorMessage(err?.message)));
      }

      this.packetPages = [];

      if (unit.studentId !== this.currentStudentId) {
        this.switchStudent(unit.studentId);
      }

      if (unit.status === 'draft') {
        alert('Saved as Draft! This unit is hidden from your student until you click Publish.');
      }

      this.openStudyUnit(unit.id);
    }

    copyUnitShareLink(unitId) {
      if (!this.session || this.session.role !== 'parent') return;
      const unit = this.units.find(u => u.id === unitId && u.studentId === this.currentStudentId);
      if (!unit) return;
      if (unit.status === 'draft') {
        alert('This unit is currently a Draft. Publish it first so your student can open it from their Practice Area or link.');
        return;
      }

      const student = STUDENTS[unit.studentId] || this.getStudent();
      const shareUrl = `${window.location.origin}${window.location.pathname}?unit=${encodeURIComponent(unit.id)}`;

      if (navigator.share) {
        navigator.share({
          title: 'DadWork Study Guide',
          text: 'New study unit ready in DadWork! Open and sign in with your PIN.',
          url: shareUrl
        }).catch(() => {});
        return;
      }

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(shareUrl).then(() => {
          alert(`Secure link copied for ${student.name}!\n\nWhen they open it and sign in with their PIN, it will jump straight to this unit.`);
        }).catch(() => {
          prompt(`Copy this link to send to ${student.name}:`, shareUrl);
        });
      } else {
        prompt(`Copy this link to send to ${student.name}:`, shareUrl);
      }
    }

    async toggleUnitStatus(unitId) {
      if (this.session?.role !== 'parent') return;
      const unit = this.units.find(u => u.id === unitId);
      if (!unit) return;
      unit.status = unit.status === 'draft' ? 'published' : 'draft';
      unit.updatedAt = new Date().toISOString();
      this.saveUnits();
      this.renderCurrentView();
      if (this.session.provider === 'firebase' && this.session.familyCode) {
        try {
          const idToken = await FirebaseAuthAdapter.getValidIdToken();
          await FirestoreSyncClient.upsertUnit(this.session.familyCode, unit, idToken);
        } catch (err) {
          alert(`Updated locally, but cloud sync failed: ${sanitizeErrorMessage(err?.message)}`);
        }
      }
    }

    shareResultToDad(unitId, attemptNumber) {
      if (!this.session) return;
      const isStudent = this.session.role === 'student';
      const scopedId = isStudent
        ? normalizeStudentId(this.session.studentId)
        : this.currentStudentId;
      const unit = this.units.find(u => u.id === unitId && u.studentId === scopedId && (!isStudent || (u.status || 'published') === 'published'));
      if (!unit) return;
      const att = unit.attempts?.[attemptNumber - 1] || unit.attempts?.[unit.attempts.length - 1];
      if (!att) return;

      const student = this.getStudent();
      const message = `Hi! ${student.name} just finished "${unit.title}" in DadWork!\nScore: ${att.percentage}% (${att.score}/${att.total})\nTime: ${Math.floor(att.timeSeconds / 60)}m ${att.timeSeconds % 60}s\nPacing: ${att.pacingVerdict}\nFeedback: "${att.dadFeedback}"`;

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(message).then(() => {
          alert(`Copied quiz result to clipboard!\n\nYou can now text or message this to your parent.`);
        }).catch(() => {
          prompt('Copy this message to share with your parent:', message);
        });
      } else {
        prompt('Copy this message to text Dad:', message);
      }
    }

    openImagePreviewModal(pageIndex) {
      const unit = this.getActiveUnit();
      if (!unit) return;
      const packetPages = unit.sourcePages || (unit.sourcePhotoUrl ? [unit.sourcePhotoUrl] : []);
      const raw = packetPages[pageIndex];
      const rawSrc = typeof raw === 'string' ? raw : (raw?.data || '');
      const safeSrc = sanitizeImageSrc(rawSrc);
      const title = typeof raw === 'object' && raw?.name ? raw.name : `Page ${pageIndex + 1}`;
      if (!safeSrc) return;

      this.openModal(`
        <div class="space-y-3 text-center">
          <h3 class="text-sm font-black text-slate-900">${escapeHtml(title)}</h3>
          <div class="rounded-2xl overflow-hidden border border-slate-200 bg-slate-50">
            <img src="${safeSrc}" alt="${escapeHtml(title)}" class="w-full max-h-[65vh] object-contain mx-auto" />
          </div>
        </div>
      `);
    }

    renderDadJokeLocker() {
      const student = this.getStudent();
      const jokes = student.dadJokes;

      return `
        <div class="max-w-4xl mx-auto space-y-6">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 class="text-2xl font-black text-slate-900 flex items-center gap-2">
                <span>😂</span>
                <span>${escapeHtml(student.name)}'s Dad Joke Locker</span>
              </h1>
              <p class="text-xs text-slate-500">
                Corny dad jokes, puns, and goofy lines unlocked every time ${escapeHtml(student.name)} scores 80%+ on a quiz!
              </p>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            ${jokes.map((j, idx) => `
              <div class="p-5 rounded-2xl border ${j.unlocked ? 'bg-amber-50/50 border-amber-200 shadow-sm' : 'bg-slate-50 border-slate-200 opacity-60'} transition-all space-y-3">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-black uppercase tracking-wider ${j.unlocked ? 'text-amber-800' : 'text-slate-400'}">
                    Joke #${idx + 1}
                  </span>
                  <span class="text-xs px-2 py-0.5 rounded-md font-bold ${j.unlocked ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}">
                    ${j.unlocked ? '🔓 Unlocked' : '🔒 Locked (Score 80%+)'}
                  </span>
                </div>

                ${j.unlocked ? `
                  <div class="text-sm font-bold text-slate-900 leading-snug">
                    "${j.setup}"
                  </div>
                  <div class="text-sm font-extrabold text-amber-900 pt-1 border-t border-amber-200/60">
                    👉 "${j.punchline}"
                  </div>
                ` : `
                  <div class="text-xs text-slate-400 italic">
                    ${this.session?.role === 'parent'
                      ? `${escapeHtml(student.name)} unlocks this joke by scoring 80%+ on a quiz unit.`
                      : 'Complete a quiz unit with 80% or better to reveal this groan-worthy Dad Joke!'}
                  </div>
                `}
              </div>
            `).join('')}
          </div>
        </div>
      `;
    }

    renderSettingsView() {
      if (!this.session || this.session.role !== 'parent') return '';
      const hasKey = !!getGeminiApiKey();
      const esName = getProfileDisplayName('student_es');
      const msName = getProfileDisplayName('student_ms');
      const activeStudent = this.getStudent();
      const summary = DadWorkAuth.getAccountSummary();
      const isCloudActive = this.session.provider === 'firebase';

      return `
        <div class="max-w-xl mx-auto space-y-6">
          <div class="space-y-1">
            <h1 class="text-2xl font-black text-slate-900">DadWork Parent Settings</h1>
            <p class="text-xs text-slate-500">Manage family pairing, student PINs, Cloud Sync, Gemini Vision AI, and backups.</p>
          </div>

          <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="flex items-center gap-3">
                <span class="text-2xl">🔐</span>
                <div>
                  <h3 class="font-bold text-slate-900 text-sm">Family Pairing &amp; Student PINs</h3>
                  <p class="text-xs text-slate-500">Students use this Family Code + their 4-digit PIN on the Student Login page.</p>
                </div>
              </div>
              <div class="flex items-center gap-2">
                <span class="px-2.5 py-1 rounded-lg text-[10px] font-black uppercase ${isCloudActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}">
                  ${isCloudActive ? '☁️ Cloud Sync Active' : 'Local Demo Mode'}
                </span>
                ${summary.familyCode ? `<span class="px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-800 font-mono font-black text-xs">${escapeHtml(summary.familyCode)}</span>` : ''}
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">Elementary PIN (4 digits)</label>
                <input type="password" id="setting-pin-es" maxlength="4" pattern="[0-9]{4}" inputmode="numeric" placeholder="New 4-digit PIN"
                       class="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">Middle School PIN (4 digits)</label>
                <input type="password" id="setting-pin-ms" maxlength="4" pattern="[0-9]{4}" inputmode="numeric" placeholder="New 4-digit PIN"
                       class="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <button type="button" data-action="save-student-pins" class="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs shadow-sm transition-all">
                Update Student PINs
              </button>
              ${isCloudActive ? `
                <button type="button" data-action="sync-now" class="px-4 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs transition-all">
                  ${this.syncStatus === 'syncing' ? 'Syncing...' : 'Sync Now'}
                </button>
              ` : ''}
            </div>
          </div>

          <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
            <div class="flex items-center gap-3">
              <span class="text-2xl">🤖</span>
              <div>
                <h3 class="font-bold text-slate-900 text-sm">Google Gemini Vision API Key</h3>
                <p class="text-xs text-slate-500">Optional. Enter your key for custom multi-page photo &amp; video analysis.</p>
              </div>
            </div>

            ${hasKey ? `
              <div class="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">
                ✓ A Gemini API key is currently saved on this device. Paste a new key below to replace it.
              </div>
            ` : ''}

            <div class="space-y-2">
              <input type="password" id="gemini-key-input" value="" placeholder="${hasKey ? 'Key saved on this device (paste new key to replace)' : 'AIzaSy...'}" 
                     class="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              <div class="text-[11px] text-slate-400">
                Stored strictly on your device in browser localStorage.
              </div>
            </div>

            <div class="flex items-center gap-2 pt-1">
              <button type="button" data-action="save-api-key" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md transition-all active:scale-95">
                Save API Key
              </button>
              ${hasKey ? `
                <button type="button" data-action="clear-api-key" class="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs transition-all">
                  Remove Key
                </button>
              ` : ''}
            </div>
          </div>

          <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
            <div class="flex items-center gap-3">
              <span class="text-2xl">👨‍👦</span>
              <div>
                <h3 class="font-bold text-slate-900 text-sm">Local Student Display Nicknames</h3>
                <p class="text-xs text-slate-500">Stored strictly on this device; never sent to AI or embedded in share links.</p>
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">Elementary Profile Name</label>
                <input type="text" id="profile-name-es" maxlength="24" value="${escapeHtml(esName)}" placeholder="Elementary Student"
                       class="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">Middle School Profile Name</label>
                <input type="text" id="profile-name-ms" maxlength="24" value="${escapeHtml(msName)}" placeholder="Middle School Student"
                       class="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              </div>
            </div>

            <button type="button" data-action="save-profile-names" class="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs shadow-sm transition-all">
              Save Display Names
            </button>
          </div>

          <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
            <div class="flex items-center gap-3">
              <span class="text-2xl">💾</span>
              <div>
                <h3 class="font-bold text-slate-900 text-sm">Homework Units &amp; Quiz History (${escapeHtml(activeStudent.name)})</h3>
                <p class="text-xs text-slate-500">Export or backup the active student profile's units and score history (excludes API keys &amp; raw media).</p>
              </div>
            </div>

            <div class="flex items-center gap-3 pt-1">
              <button type="button" data-action="export-data" class="px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs transition-all">
                Export Active Profile (JSON)
              </button>
              <button type="button" data-action="reset-defaults" class="px-4 py-2 rounded-xl text-rose-600 hover:bg-rose-50 font-bold text-xs transition-all">
                Reset All Sample Data
              </button>
            </div>
          </div>
        </div>
      `;
    }

    closeModal() {
      const modal = document.getElementById('dadwork-global-modal');
      if (modal) {
        modal.classList.add('hidden');
        modal.innerHTML = '';
      }
    }

    openModal(htmlContent) {
      let modal = document.getElementById('dadwork-global-modal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'dadwork-global-modal';
        document.body.appendChild(modal);
      }
      modal.className = "fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto animate-fade-in";
      modal.innerHTML = `
        <div class="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden my-6 max-h-[90vh] flex flex-col">
          <button type="button" data-action="close-modal" class="absolute top-4 right-4 z-10 w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-900 flex items-center justify-center font-bold text-sm transition-all" title="Close">
            ✕
          </button>
          <div class="p-6 sm:p-8 overflow-y-auto space-y-5">
            ${htmlContent}
          </div>
        </div>
      `;
    }

    async testApiKey() {
      if (!this.session || this.session.role !== 'parent') return;
      const key = getGeminiApiKey();
      if (!key) {
        this.openApiKeyModal();
        return;
      }
      const res = await testGeminiApiKey(key);
      alert(res.message);
    }

    openApiKeyModal(customNotice = '') {
      if (!this.session || this.session.role !== 'parent') return;
      const hasKey = !!getGeminiApiKey();
      this.openModal(`
        <div class="space-y-4 text-left">
          <div class="flex items-center gap-3">
            <span class="text-3xl">🔑</span>
            <div>
              <h2 class="text-lg font-black text-slate-900">Google Gemini Vision API Key</h2>
              <p class="text-xs text-slate-500">Enable AI vision to read homework handwriting &amp; photos.</p>
            </div>
          </div>

          ${customNotice ? `
            <div class="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900 font-semibold">
              ${escapeHtml(customNotice)}
            </div>
          ` : ''}

          <div class="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 text-xs text-slate-600 space-y-2">
            <p><strong>Why is this needed?</strong> Phone camera photos and handwriting require Google Gemini 1.5 Flash Vision to read the text. Google provides this <strong>100% free</strong> with generous limits and no credit card required.</p>
            <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 text-indigo-600 font-bold hover:underline">
              <span>👉 Get your free key at Google AI Studio</span>
              <span>↗</span>
            </a>
          </div>

          <div class="space-y-2">
            <label class="text-xs font-bold text-slate-700">Paste Gemini API Key:</label>
            <input type="password" id="modal-gemini-key-input" value="" placeholder="${hasKey ? 'Key saved on this device (paste new key to replace)' : 'AIzaSy...'}" 
                   class="w-full px-4 py-3 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            <div id="modal-key-status-msg" class="text-xs font-bold hidden"></div>
          </div>

          <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            ${hasKey ? `
              <button type="button" data-action="clear-api-key" data-close-modal="true" class="px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs transition-all">
                Remove Key
              </button>
            ` : ''}
            <button type="button" data-action="save-modal-api-key" class="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md transition-all active:scale-95 flex items-center gap-1.5">
              <span>⚡ Save &amp; Test Key</span>
            </button>
          </div>
        </div>
      `);
    }

    async saveModalApiKey() {
      if (!this.session || this.session.role !== 'parent') return;
      const input = document.getElementById('modal-gemini-key-input');
      const statusMsg = document.getElementById('modal-key-status-msg');
      if (!input) return;
      const keyVal = input.value.trim();
      if (!keyVal) {
        if (statusMsg) {
          statusMsg.className = "text-xs font-bold text-rose-600";
          statusMsg.textContent = "Please enter an API key.";
          statusMsg.classList.remove('hidden');
        }
        return;
      }

      if (statusMsg) {
        statusMsg.className = "text-xs font-bold text-indigo-600";
        statusMsg.textContent = "Testing connection to Google Gemini...";
        statusMsg.classList.remove('hidden');
      }

      const check = await testGeminiApiKey(keyVal);
      if (!check.ok) {
        if (statusMsg) {
          statusMsg.className = "text-xs font-bold text-rose-600";
          statusMsg.textContent = check.message;
          statusMsg.classList.remove('hidden');
        }
        return;
      }

      setGeminiApiKey(keyVal);
      alert('API Key verified & saved! Gemini 1.5 Flash Vision is ready.');
      this.closeModal();
      this.renderCurrentView();

      if (this.packetPages.length > 0) {
        this.startPacketAnalysis();
      }
    }

    showNoApiKeyModal() {
      const student = this.getStudent();
      const pageCount = this.packetPages.length;

      this.openModal(`
        <div class="space-y-5 text-left">
          <div class="flex items-center gap-3">
            <span class="text-3xl">📸</span>
            <div>
              <h2 class="text-lg font-black text-slate-900">${pageCount} Photo${pageCount > 1 ? 's' : ''} Ready for ${escapeHtml(student.name)}!</h2>
              <p class="text-xs text-slate-500">Choose how DadWork should build this homework module.</p>
            </div>
          </div>

          <div class="p-4 bg-indigo-50/70 rounded-2xl border border-indigo-200 text-xs text-indigo-950 space-y-2">
            <div class="font-extrabold flex items-center gap-1.5">
              <span>Option A: Connect Free Gemini AI (Recommended)</span>
            </div>
            <p class="text-[11px] text-indigo-800 leading-relaxed">
              Enables Gemini 1.5 Flash Vision to visually read all handwriting, math formulas, and questions directly from your ${pageCount} photo(s).
            </p>
            <div class="flex items-center gap-2 pt-1">
              <input type="password" id="prompt-quick-api-key" placeholder="Paste free API key (AIzaSy...)" 
                     class="flex-1 px-3 py-2 rounded-xl border border-indigo-200 text-xs font-mono bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              <button type="button" data-action="save-quick-api-key" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-sm transition-all active:scale-95 flex-shrink-0">
                Save &amp; Run 🚀
              </button>
            </div>
            <div class="pt-0.5">
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" class="text-[11px] text-indigo-600 font-bold hover:underline">
                Get free key from Google AI Studio (takes 30 seconds) ↗
              </a>
            </div>
          </div>

          <div class="relative flex py-1 items-center">
            <div class="flex-grow border-t border-slate-200"></div>
            <span class="flex-shrink mx-3 text-xs font-extrabold text-slate-400 uppercase tracking-wider">OR</span>
            <div class="flex-grow border-t border-slate-200"></div>
          </div>

          <div class="p-4 bg-amber-50/70 rounded-2xl border border-amber-200 text-xs text-amber-950 space-y-3">
            <div class="font-extrabold flex items-center gap-1.5">
              <span>Option B: Topic Assistant (No Key Needed)</span>
            </div>
            <p class="text-[11px] text-amber-800 leading-relaxed">
              Tell DadWork what this packet is about (e.g. Science, Long Division, Animal Habitats). DadWork will craft a complete tailored study guide and quiz for ${escapeHtml(student.name)} with Dad humor, keeping your photos attached!
            </p>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <div>
                <label class="block text-[11px] font-bold text-amber-900 mb-1">Subject:</label>
                <select id="quick-topic-subject" class="w-full px-3 py-2 rounded-xl border border-amber-200 bg-white text-xs font-bold text-slate-800 focus:outline-none">
                  <option value="Science" selected>Science / Biology</option>
                  <option value="Math">Math</option>
                  <option value="Social Studies">Social Studies / Geography</option>
                  <option value="Spelling">Spelling &amp; Vocabulary</option>
                  <option value="Reading">Reading Comprehension</option>
                </select>
              </div>
              <div>
                <label class="block text-[11px] font-bold text-amber-900 mb-1">Topic / Title:</label>
                <input type="text" id="quick-topic-title" placeholder="e.g. Insect Body Parts or Fractions" 
                       class="w-full px-3 py-2 rounded-xl border border-amber-200 bg-white text-xs font-bold text-slate-800 focus:outline-none" />
              </div>
            </div>

            <div>
              <label class="block text-[11px] font-bold text-amber-900 mb-1">Optional notes or questions from worksheet:</label>
              <textarea id="quick-topic-notes" rows="2" placeholder="e.g. Identify insect head, thorax, abdomen..." 
                        class="w-full px-3 py-2 rounded-xl border border-amber-200 bg-white text-xs text-slate-800 focus:outline-none"></textarea>
            </div>

            <button type="button" data-action="generate-quick-topic" class="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs shadow-md transition-all active:scale-95 flex items-center justify-center gap-1.5">
              <span>⚡ Generate Study Unit for ${escapeHtml(student.name)}</span>
            </button>
          </div>
        </div>
      `);
    }

    async saveQuickApiKeyAndRun() {
      if (!this.session || this.session.role !== 'parent') return;
      const input = document.getElementById('prompt-quick-api-key');
      if (!input || !input.value.trim()) {
        alert("Please paste your Gemini API key.");
        return;
      }
      const keyVal = input.value.trim();
      const check = await testGeminiApiKey(keyVal);
      if (!check.ok) {
        alert(check.message);
        return;
      }
      setGeminiApiKey(keyVal);
      this.closeModal();
      this.renderCurrentView();
      this.startPacketAnalysis();
    }

    generateFromQuickTopic() {
      if (!this.session || this.session.role !== 'parent') return;
      const studentId = this.currentStudentId;
      const sub = document.getElementById('quick-topic-subject')?.value || 'Science';
      const title = document.getElementById('quick-topic-title')?.value || (sub === 'Science' ? 'Science Explorer' : 'Homework Study Unit');
      const notes = document.getElementById('quick-topic-notes')?.value || '';

      const isInsect = /insect|bug|thorax/i.test(title + ' ' + notes);
      const isFlower = /flower|petal|plant/i.test(title + ' ' + notes);
      const diagramType = isInsect ? 'insect' : (isFlower ? 'flower' : null);

      const generatedResult = buildSmartStudyUnit(studentId, sub, title, notes, diagramType);
      this.closeModal();

      const confirmBox = document.getElementById('upload-confirmation-modal');
      if (confirmBox) {
        confirmBox.classList.remove('hidden');
        this.renderUploadConfirmation(generatedResult);
      }
    }

    openTopicAssistantModal() {
      if (!this.session || this.session.role !== 'parent') return;
      const student = this.getStudent();
      this.openModal(`
        <div class="space-y-4 text-left">
          <div class="flex items-center gap-3">
            <span class="text-3xl">📝</span>
            <div>
              <h2 class="text-lg font-black text-slate-900">Topic Assistant: Instant Study Unit Builder</h2>
              <p class="text-xs text-slate-500">Build a tailored study guide &amp; quiz for ${escapeHtml(student.name)} on any subject.</p>
            </div>
          </div>

          <div class="space-y-3">
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">Student:</label>
              <div class="flex gap-2">
                <button type="button" data-action="set-upload-target-student" data-student-id="student_es" data-reopen-modal="topic-assistant"
                        class="flex-1 py-2 px-3 rounded-xl border text-xs font-bold transition-all ${this.currentStudentId === 'student_es' ? 'bg-amber-500 border-amber-600 text-white shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-700'}">
                  ${escapeHtml(STUDENTS.student_es.name)} (Elementary) 🦸‍♂️
                </button>
                <button type="button" data-action="set-upload-target-student" data-student-id="student_ms" data-reopen-modal="topic-assistant"
                        class="flex-1 py-2 px-3 rounded-xl border text-xs font-bold transition-all ${this.currentStudentId === 'student_ms' ? 'bg-blue-600 border-blue-700 text-white shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-700'}">
                  ${escapeHtml(STUDENTS.student_ms.name)} (Middle School) ⚡
                </button>
              </div>
            </div>

            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">School Subject:</label>
              <select id="assistant-subject" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500">
                <option value="Science">Science &amp; Biology</option>
                <option value="Math">Math &amp; Numbers</option>
                <option value="Social Studies">Social Studies &amp; Geography</option>
                <option value="Spelling">Spelling &amp; Vocabulary</option>
                <option value="Reading">Reading &amp; Literature</option>
                <option value="General Studies">General Studies</option>
              </select>
            </div>

            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">Topic or Lesson Title:</label>
              <input type="text" id="assistant-title" placeholder="e.g. Insect Anatomy, Fractions Addition, Continents &amp; Oceans" 
                     class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            </div>

            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">Homework Notes or Specific Questions (Optional):</label>
              <textarea id="assistant-notes" rows="3" placeholder="Paste or type any problems or definitions from the packet..." 
                        class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"></textarea>
            </div>
          </div>

          <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" data-action="close-modal" class="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-800">
              Cancel
            </button>
            <button type="button" data-action="build-topic-assistant" class="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md transition-all active:scale-95 flex items-center gap-1.5">
              <span>🚀 Generate Unit &amp; Quiz</span>
            </button>
          </div>
        </div>
      `);
    }

    buildFromTopicAssistant() {
      if (!this.session || this.session.role !== 'parent') return;
      const studentId = this.currentStudentId;
      const sub = document.getElementById('assistant-subject')?.value || 'General Studies';
      const title = document.getElementById('assistant-title')?.value || (sub + ' Exploration');
      const notes = document.getElementById('assistant-notes')?.value || '';

      const isInsect = /insect|bug|thorax/i.test(title + ' ' + notes);
      const isFlower = /flower|petal|plant/i.test(title + ' ' + notes);
      const diagramType = isInsect ? 'insect' : (isFlower ? 'flower' : null);

      const generatedResult = buildSmartStudyUnit(studentId, sub, title, notes, diagramType);
      this.closeModal();

      if (this.currentView !== 'upload') {
        this.navigate('upload');
      }

      const confirmBox = document.getElementById('upload-confirmation-modal');
      if (confirmBox) {
        confirmBox.classList.remove('hidden');
        this.renderUploadConfirmation(generatedResult);
      }
    }

    showAnalysisErrorModal(errMsg) {
      const safeErr = escapeHtml(sanitizeErrorMessage(errMsg));
      this.openModal(`
        <div class="space-y-4 text-left">
          <div class="flex items-center gap-3">
            <span class="text-3xl">⚠️</span>
            <div>
              <h2 class="text-lg font-black text-rose-600">Packet Analysis Notice</h2>
              <p class="text-xs text-slate-500">Google Gemini encountered an issue processing the files.</p>
            </div>
          </div>

          <div class="p-4 bg-rose-50 rounded-2xl border border-rose-200 text-xs text-rose-900 font-mono space-y-1">
            <strong>Error Details:</strong>
            <p class="text-[11px] break-words">${safeErr}</p>
          </div>

          <p class="text-xs text-slate-600">
            You can verify your Gemini API key, or immediately build this unit using the <strong>Topic Assistant</strong> without needing to re-upload.
          </p>

          <div class="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" data-action="open-api-key-modal" class="px-4 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-700 transition-all">
              🔑 Update API Key
            </button>
            <button type="button" data-action="open-no-api-modal" class="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-md transition-all">
              📝 Use Topic Assistant
            </button>
          </div>
        </div>
      `);
    }

    saveProfileNames() {
      if (!this.session || this.session.role !== 'parent') return;
      const esInput = document.getElementById('profile-name-es');
      const msInput = document.getElementById('profile-name-ms');
      if (esInput) setProfileDisplayName('student_es', esInput.value);
      if (msInput) setProfileDisplayName('student_ms', msInput.value);
      alert('Display names saved locally on this device.');
      this.renderHeader();
      this.renderCurrentView();
    }

    saveApiKey() {
      if (!this.session || this.session.role !== 'parent') return;
      const input = document.getElementById('gemini-key-input');
      if (input && input.value.trim()) {
        setGeminiApiKey(input.value);
        alert('Gemini API Key saved successfully!');
        this.renderCurrentView();
      } else {
        alert('Please paste a Gemini API Key first.');
      }
    }

    clearApiKey() {
      if (!this.session || this.session.role !== 'parent') return;
      setGeminiApiKey('');
      alert('API Key removed. DadWork will now use smart simulation.');
      this.renderCurrentView();
    }

    async handleSaveStudentPins() {
      if (!this.session || this.session.role !== 'parent') return;
      const esPin = document.getElementById('setting-pin-es')?.value?.trim();
      const msPin = document.getElementById('setting-pin-ms')?.value?.trim();
      try {
        if (esPin) await DadWorkAuth.updateStudentPin('student_es', esPin);
        if (msPin) await DadWorkAuth.updateStudentPin('student_ms', msPin);
        if (!esPin && !msPin) {
          alert('Enter a 4-digit PIN for one or both student profiles.');
          return;
        }
        alert('Student PIN(s) updated securely.');
        this.renderCurrentView();
      } catch (err) {
        alert(sanitizeErrorMessage(err?.message));
      }
    }

    openEditUnitModal(unitId) {
      if (this.session?.role !== 'parent') return;
      const unit = this.units.find(u => u.id === unitId);
      if (!unit) return;

      const subjects = ['Math', 'Spelling', 'Vocabulary', 'Science', 'Social Studies', 'Reading', 'Writing', 'General Studies'];
      if (unit.subject && !subjects.includes(unit.subject)) {
        subjects.unshift(unit.subject);
      }
      const gradeOptions = [
        { value: '', label: 'Student Profile Default' },
        { value: 'K-2', label: 'K-2' },
        { value: 'Grades 3-5', label: 'Grades 3-5' },
        { value: 'Elementary School', label: 'Elementary School' },
        { value: 'Grades 6-8', label: 'Grades 6-8' },
        { value: 'Middle School', label: 'Middle School' }
      ];
      if (unit.gradeLevel && !gradeOptions.some(g => g.value === unit.gradeLevel)) {
        gradeOptions.push({ value: unit.gradeLevel, label: unit.gradeLevel });
      }

      this.openModal(`
        <form data-submit-action="edit-unit-form" data-unit-id="${escapeHtml(unit.id)}" class="space-y-4">
          <div class="flex items-center gap-2.5">
            <span class="text-2xl">✏️</span>
            <div>
              <h3 class="text-lg font-black text-slate-900">Edit Study Unit</h3>
              <p class="text-xs text-slate-500">Update the unit title, subject, or grade level.</p>
            </div>
          </div>

          <div id="edit-unit-error" class="hidden p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800"></div>

          <div>
            <label class="block text-xs font-bold text-slate-700 mb-1">Unit Title</label>
            <input type="text" id="edit-unit-title" maxlength="140" required value="${escapeHtml(unit.title || '')}"
                   class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">Subject</label>
              <select id="edit-unit-subject" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                ${subjects.map(s => `<option value="${escapeHtml(s)}" ${s === unit.subject ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">Grade Level</label>
              <select id="edit-unit-grade" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                ${gradeOptions.map(g => `<option value="${escapeHtml(g.value)}" ${g.value === (unit.gradeLevel || '') ? 'selected' : ''}>${escapeHtml(g.label)}</option>`).join('')}
              </select>
            </div>
          </div>

          <div>
            <label class="block text-xs font-bold text-slate-700 mb-1">Visibility Status</label>
            <select id="edit-unit-status" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
              <option value="published" ${unit.status !== 'draft' ? 'selected' : ''}>✓ Published (Visible in Student Practice Area)</option>
              <option value="draft" ${unit.status === 'draft' ? 'selected' : ''}>📝 Draft (Parent Only)</option>
            </select>
          </div>

          <div class="flex items-center justify-end gap-2 pt-2">
            <button type="button" data-action="close-modal" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50">
              Cancel
            </button>
            <button type="submit" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-sm">
              Save Changes
            </button>
          </div>
        </form>
      `);
    }

    async saveEditedUnit(unitId) {
      if (this.session?.role !== 'parent') return;
      const unit = this.units.find(u => u.id === unitId);
      if (!unit) return;

      const titleInput = document.getElementById('edit-unit-title');
      const subjectInput = document.getElementById('edit-unit-subject');
      const gradeInput = document.getElementById('edit-unit-grade');
      const statusInput = document.getElementById('edit-unit-status');
      const errBox = document.getElementById('edit-unit-error');

      const cleanTitle = sanitizePiiText(String(titleInput?.value || '')).trim().slice(0, 140);
      if (!cleanTitle) {
        if (errBox) {
          errBox.textContent = 'Unit title cannot be blank.';
          errBox.classList.remove('hidden');
        }
        return;
      }

      const cleanSubject = sanitizePiiText(String(subjectInput?.value || 'General Studies')).trim().slice(0, 60) || 'General Studies';
      const cleanGrade = sanitizePiiText(String(gradeInput?.value || '')).trim().slice(0, 40);
      const cleanStatus = statusInput?.value === 'draft' ? 'draft' : 'published';

      unit.title = cleanTitle;
      unit.subject = cleanSubject;
      unit.gradeLevel = cleanGrade;
      unit.status = cleanStatus;
      unit.updatedAt = new Date().toISOString();

      this.saveUnits();
      this.closeModal();
      this.renderCurrentView();

      if (this.session.provider === 'firebase' && this.session.familyCode) {
        try {
          const idToken = await FirebaseAuthAdapter.getValidIdToken();
          await FirestoreSyncClient.upsertUnit(this.session.familyCode, unit, idToken);
        } catch (err) {
          alert(`Saved locally, but cloud sync failed: ${sanitizeErrorMessage(err?.message)}`);
        }
      }
    }

    openDeleteUnitModal(unitId) {
      if (this.session?.role !== 'parent') return;
      const unit = this.units.find(u => u.id === unitId);
      if (!unit) return;

      this.openModal(`
        <div class="space-y-4">
          <div class="flex items-center gap-2.5">
            <span class="text-2xl">🗑️</span>
            <div>
              <h3 class="text-lg font-black text-slate-900">Delete Study Unit?</h3>
              <p class="text-xs text-slate-500">This removes the unit and its quiz attempts from this family.</p>
            </div>
          </div>

          <div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-900">
            Unit: <span id="delete-unit-modal-title"></span>
          </div>

          <div id="delete-unit-error" class="hidden p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900"></div>

          <div class="flex items-center justify-end gap-2 pt-2">
            <button type="button" data-action="close-modal" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50">
              Cancel
            </button>
            <button type="button" data-action="confirm-delete-unit" data-unit-id="${escapeHtml(unit.id)}" class="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-sm">
              Delete Unit
            </button>
          </div>
        </div>
      `);
      const titleEl = document.getElementById('delete-unit-modal-title');
      if (titleEl) titleEl.textContent = unit.title || 'Study Unit';
    }

    async deleteUnit(unitId) {
      if (this.session?.role !== 'parent') return;
      const idx = this.units.findIndex(u => u.id === unitId);
      if (idx === -1) return;

      if (this.session.provider === 'firebase' && this.session.familyCode) {
        try {
          const idToken = await FirebaseAuthAdapter.getValidIdToken();
          await FirestoreSyncClient.deleteUnit(this.session.familyCode, unitId, idToken);
        } catch (err) {
          const errBox = document.getElementById('delete-unit-error');
          const msg = `Could not delete from cloud: ${sanitizeErrorMessage(err?.message)}`;
          if (errBox) {
            errBox.textContent = msg;
            errBox.classList.remove('hidden');
          } else {
            alert(msg);
          }
          return;
        }
      }

      this.units.splice(idx, 1);
      if (this.activeUnitId === unitId) {
        this.activeUnitId = null;
      }
      this.saveUnits();
      this.closeModal();
      if (this.currentView === 'study' || this.currentView === 'progression') {
        this.navigate('units');
      } else {
        this.renderCurrentView();
      }
    }

    exportData() {
      if (!this.session || this.session.role !== 'parent') return;
      const activeUnits = this.getStudentUnits(this.currentStudentId).map(u =>
        sanitizeUnitObject(u, this.currentStudentId, true)
      ).filter(Boolean);
      const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(activeUnits, null, 2));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute("href", dataStr);
      downloadAnchor.setAttribute("download", `dadwork_backup_${this.currentStudentId}_${new Date().toISOString().split('T')[0]}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
    }

    async resetDefaults() {
      if (!this.session || this.session.role !== 'parent') return;
      if (confirm("Reset homework units back to default sample units?")) {
        const previousIds = (this.units || []).map(u => u.id).filter(Boolean);
        localStorage.removeItem(STORAGE_KEY_UNITS);
        this.units = JSON.parse(JSON.stringify(INITIAL_UNITS));
        this.saveUnits();
        if (this.session.provider === 'firebase' && this.session.familyCode) {
          try {
            const idToken = await FirebaseAuthAdapter.getValidIdToken();
            const defaultIds = new Set(this.units.map(u => u.id));
            await Promise.allSettled(
              previousIds
                .filter(id => !defaultIds.has(id))
                .map(id => FirestoreSyncClient.deleteUnit(this.session.familyCode, id, idToken))
            );
            await Promise.allSettled(
              this.units.map(u => FirestoreSyncClient.upsertUnit(this.session.familyCode, u, idToken))
            );
          } catch (err) {
            console.warn('Cloud reset notice:', sanitizeErrorMessage(err?.message));
          }
        }
        this.renderCurrentView();
      }
    }
  }

  // Auto-boot DadWorkApp
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => new DadWorkApp());
  } else {
    new DadWorkApp();
  }

})();
