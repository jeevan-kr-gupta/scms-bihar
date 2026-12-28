// SCMS-Bihar (Children Teaching Centre) - Cloud PWA
// Uses Firebase v10 modular SDK with persistent offline cache & strict per-account isolation.

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, signOut, sendPasswordResetEmail
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  onSnapshot, query, writeBatch, serverTimestamp, increment, orderBy, limit
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

// Register Service Worker for offline shell caching
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// PWA Install App prompt handler
let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  document.querySelectorAll('.install-app-btn').forEach((btn) => {
    btn.classList.remove('hidden');
  });
});
window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  toast('SCMS-Bihar app installed successfully!');
});
window.installScmsApp = async () => {
  if (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true) {
    return toast('SCMS-Bihar app pehle se installed hai!');
  }
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    if (outcome === 'accepted') {
      toast('Installing SCMS-Bihar...');
    }
    deferredInstallPrompt = null;
    return;
  }
  showModal(`<h3>Install SCMS-Bihar App</h3>
    <div style="font-size:13.5px;line-height:1.6;color:#334155;">
      <p style="margin-top:0;"><b>Android Phone (Chrome):</b><br>1. Upar right side mein <b>⋮ (3 dots)</b> dabayein.<br>2. <b>Add to Home screen</b> ya <b>Install app</b> par tap karein.</p>
      <p><b>iPhone (Safari):</b><br>1. Neeche <b>Share</b> button dabayein.<br>2. <b>Add to Home Screen</b> tap karein.</p>
      <p style="margin-bottom:0;"><b>Laptop / PC (Chrome or Edge):</b><br>Address bar ke right side mein <b>Install icon</b> dabayein (ya Menu → <b>Save and share → Install SCMS-Bihar</b>).</p>
    </div>
    <div class="row" style="justify-content:flex-end;margin-top:14px;">
      <button class="btn btn-sm" onclick="closeModal()">Got It</button>
    </div>`);
};

// Check if Firebase config has been filled
const cfg = window.SCMS_FIREBASE_CONFIG || {};
const configReady = cfg.apiKey && !String(cfg.apiKey).startsWith('PASTE_');
if (!configReady) {
  document.getElementById('configWarning')?.classList.remove('hidden');
}

let app, auth, db;
if (configReady) {
  app = initializeApp(cfg);
  auth = getAuth(app);
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
  });
}

// Live in-memory synced state (populated by Firestore onSnapshot per logged-in UID)
const STATE = {
  user: null,
  profile: null,
  tab: 'dashboard',
  settings: defaultSettings(),
  classes: [],
  students: [],
  fees: [],
  payments: [],
  attendance: [],
  exams: [],
  results: [],
  notifications: [],
  unsubs: [],
  // UI filters
  feeSubTab: 'ledger',
  attSubTab: 'mark',
  attDate: todayIso(),
  attClassFilter: 'ALL',
  attDraft: {}, // studentId -> { status, remarks }
  attReportMonth: currentYm(),
  attReportClass: 'ALL',
  attReportView: 'register',
  examSelectedId: null,
  examSubTab: 'class',
  alertSubTab: 'compose',
  alertLang: 'HINDI',
  alertCategory: 'FEE_REMINDER',
  alertStudentId: '',
  alertRefKey: '',
  alertPreview: '',
  alertInitialized: false,
  alertLastFeeId: null,
  alertLastResultId: null,
  reportType: 'daily_collection',
  reportMonth: currentYm(),
  classFeeClassId: 'ALL',
  feeFilterMonth: 'ALL',
  feeFilterStatus: 'ALL',
  feeFilterQ: '',
  stuFilterClass: 'ALL',
  stuFilterQ: ''
};

function defaultSettings(centreName = 'My Coaching Centre', phone = '', ownerName = '') {
  const safeOwner = ownerName || 'Teacher';
  return {
    instituteName: centreName,
    ownerName: safeOwner,
    address: '',
    phone: phone || '',
    email: '',
    upiId: '',
    upiPayeeName: centreName,
    goodThreshold: 60,
    satisfactoryThreshold: 35,
    feeDueDay: 10,
    reminderCooldownDays: 3,
    receiptFooter: `Thank you for trusting ${centreName}! | By ${safeOwner}`
  };
}

function getOwnerName() {
  return (STATE.settings.ownerName || STATE.profile?.fullName || STATE.settings.instituteName || 'Teacher').trim();
}
function getCentreName() {
  return (STATE.settings.instituteName || STATE.profile?.centreName || 'Coaching Centre').trim();
}
function getReceiptFooterText() {
  const custom = (STATE.settings.receiptFooter || '').trim();
  const owner = getOwnerName();
  const centre = getCentreName();
  // Avoid leaking default creator name onto another user's receipt if they never edited footer
  if (!custom || (custom.includes('Jeevan Kr. Gupta') && !owner.toLowerCase().includes('jeevan'))) {
    return `Thank you for trusting ${centre}! | By ${owner}`;
  }
  return custom;
}

// ---------- Helpers ----------
function todayIso() { return new Date().toISOString().slice(0, 10); }
function currentYm() { return todayIso().slice(0, 7); }
function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function money(n) { return 'Rs. ' + Number(n || 0).toFixed(2); }
function cleanDigits(m) { return String(m || '').replace(/[^0-9]/g, ''); }
function dispPhone(m) {
  const d = cleanDigits(m);
  return (d.length === 12 && d.startsWith('91')) ? d.slice(2) : d;
}
function validPhone(m) {
  const d = cleanDigits(m);
  return d.length === 10 || (d.length === 12 && d.startsWith('91'));
}
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}
function addMonthsYm(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}
function daysInYm(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}
function fmtDateShort(iso) {
  if (!iso || iso.length < 10) return iso || '-';
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const [y, m, d] = iso.split('-').map(Number);
  return String(d).padStart(2, '0') + ' ' + (months[m - 1] || '') + ' ' + y;
}
function fmtDayMonthShort(iso) {
  if (!iso || iso.length < 10) return iso || '-';
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const [, m, d] = iso.split('-').map(Number);
  return String(d).padStart(2, '0') + ' ' + (months[m - 1] || '');
}
function cycleDateForYm(ym, anchorDay) {
  const safeDay = Math.min(Math.max(1, Number(anchorDay) || 1), daysInYm(ym));
  return `${ym}-${String(safeDay).padStart(2, '0')}`;
}
function getAdmissionParts(admissionDate, fallbackYm) {
  const raw = String(admissionDate || '').trim();
  const mFull = raw.match(/^(\d{4}-\d{2})-(\d{2})$/);
  if (mFull) {
    const ym = mFull[1];
    const day = Math.min(31, Math.max(1, Number(mFull[2]) || 1));
    return { ym, day };
  }
  const mYm = raw.match(/^(\d{4}-\d{2})$/);
  if (mYm) {
    return { ym: mYm[1], day: 1 };
  }
  return { ym: fallbackYm, day: 1 };
}
function previewCycleText(admDate) {
  if (!admDate || !/^\d{4}-\d{2}-\d{2}$/.test(admDate)) return 'Billing cycle admission date se start hoga.';
  const { ym, day } = getAdmissionParts(admDate, currentYm());
  const pStart = cycleDateForYm(ym, day);
  const pEnd = cycleDateForYm(addMonthsYm(ym, 1), day);
  return `First fee cycle: ${fmtDateShort(pStart)} to ${fmtDateShort(pEnd)} (har mahine ${day} tarikh ko)`;
}
function calcDuration(startIso, endIso) {
  if (!startIso || !endIso) return '-';
  const s = new Date(startIso + 'T00:00:00');
  const e = new Date(endIso + 'T00:00:00');
  if (isNaN(s) || isNaN(e) || e < s) return 'Invalid';
  let months = (e.getFullYear() - s.getFullYear()) * 12 + (e.getMonth() - s.getMonth());
  let anchor = new Date(s.getFullYear(), s.getMonth() + months, s.getDate());
  if (anchor > e) {
    months--;
    anchor = new Date(s.getFullYear(), s.getMonth() + months, s.getDate());
  }
  const extraDays = Math.round((e - anchor) / 86400000);
  if (months === 0 && extraDays === 0) return '1 Day';
  const parts = [];
  if (months > 0) parts.push(months + (months === 1 ? ' Month' : ' Months'));
  if (extraDays > 0) parts.push(extraDays + (extraDays === 1 ? ' Day' : ' Days'));
  return parts.join(' ');
}
function feePeriodText(f) {
  const s = f.periodStart || (f.feeMonth && /^\d{4}-\d{2}$/.test(f.feeMonth) ? f.feeMonth + '-01' : '');
  const e = f.periodEnd || (f.feeMonth && /^\d{4}-\d{2}$/.test(f.feeMonth) ? addMonthsYm(f.feeMonth, 1) + '-01' : '');
  return (s && e) ? `${fmtDateShort(s)} to ${fmtDateShort(e)}` : (f.feeMonth || '-');
}
function feeDuration(f) {
  const s = f.periodStart || (f.feeMonth && /^\d{4}-\d{2}$/.test(f.feeMonth) ? f.feeMonth + '-01' : '');
  const e = f.periodEnd || (f.feeMonth && /^\d{4}-\d{2}$/.test(f.feeMonth) ? addMonthsYm(f.feeMonth, 1) + '-01' : '');
  return calcDuration(s, e);
}
function classifyPerf(pct) {
  if (pct >= Number(STATE.settings.goodThreshold || 60)) return 'Good performance';
  if (pct >= Number(STATE.settings.satisfactoryThreshold || 35)) return 'Satisfactory performance';
  return 'Needs improvement';
}
function statusBadge(st) {
  const s = String(st || '').toUpperCase();
  const c = (s === 'PAID' || s === 'PRESENT' || s.startsWith('GOOD')) ? 'b-paid'
    : (s === 'PARTIAL' || s.startsWith('SATISFACTORY') || s.startsWith('AVERAGE')) ? 'b-partial' : 'b-pending';
  return `<span class="badge ${c}">${esc(st)}</span>`;
}
function userCol(name) { return collection(db, 'users', STATE.user.uid, name); }
function userDoc(name, id) { return doc(db, 'users', STATE.user.uid, name, id); }
function buildUpiUri(amount, note) {
  const pa = encodeURIComponent(STATE.settings.upiId || '');
  const pn = encodeURIComponent(STATE.settings.upiPayeeName || STATE.settings.instituteName);
  const am = amount > 0 ? `&am=${Number(amount).toFixed(2)}` : '';
  const tn = note ? `&tn=${encodeURIComponent(note)}` : '';
  return `upi://pay?pa=${pa}&pn=${pn}${am}&cu=INR${tn}`;
}
function waUrl(mobile, text) {
  let d = cleanDigits(mobile);
  if (d.length === 10) d = '91' + d;
  return `https://wa.me/${d}?text=${encodeURIComponent(text || '')}`;
}
function smsUrl(mobile, text) {
  let d = cleanDigits(mobile);
  if (d.length === 10) d = '91' + d;
  return `sms:+${d}?body=${encodeURIComponent(text || '')}`;
}
function downloadCsv(filename, headers, rows) {
  const escCsv = (v) => {
    const s = String(v == null ? '' : v).replace(/"/g, '""');
    return /[",\n\r]/.test(s) ? `"${s}"` : s;
  };
  let csv = '\uFEFF' + headers.map(escCsv).join(',') + '\n';
  rows.forEach((r) => { csv += r.map(escCsv).join(',') + '\n'; });
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
  toast('CSV downloaded! Open in Excel / OpenOffice Calc.');
}

// Network status pill
function updateNetBadge() {
  const el = document.getElementById('netBadge');
  if (!el) return;
  if (navigator.onLine) {
    el.textContent = '● Online Sync';
    el.className = 'pill online';
  } else {
    el.textContent = '● Offline (Auto-sync later)';
    el.className = 'pill offline';
  }
}
window.addEventListener('online', updateNetBadge);
window.addEventListener('offline', updateNetBadge);

// ---------- Auth UI ----------
window.setAuthMode = (mode) => {
  document.getElementById('loginForm').classList.toggle('hidden', mode !== 'login');
  document.getElementById('signupForm').classList.toggle('hidden', mode !== 'signup');
  document.getElementById('tabLoginBtn').className = mode === 'login' ? 'btn btn-sm' : 'btn btn-sm btn-outline';
  document.getElementById('tabSignupBtn').className = mode === 'signup' ? 'btn btn-sm' : 'btn btn-sm btn-outline';
};

window.handleLogin = async (e) => {
  e.preventDefault();
  if (!configReady) return toast('Add Firebase config in public/firebase-config.js first.');
  try {
    await signInWithEmailAndPassword(auth,
      document.getElementById('loginEmail').value.trim(),
      document.getElementById('loginPass').value);
    toast('Signed in!');
  } catch (err) { toast(err.message); }
};

window.handleSignup = async (e) => {
  e.preventDefault();
  if (!configReady) return toast('Add Firebase config in public/firebase-config.js first.');
  const fullName = document.getElementById('suName').value.trim();
  const centreName = document.getElementById('suCentre').value.trim() || 'My Coaching Centre';
  const mobile = document.getElementById('suMobile').value.trim();
  const email = document.getElementById('suEmail').value.trim();
  const pass = document.getElementById('suPass').value;
  if (mobile && !validPhone(mobile)) return toast('Valid 10-digit mobile number daalein.');
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, pass);
    const uid = cred.user.uid;
    await setDoc(doc(db, 'users', uid), {
      fullName, centreName, mobile: dispPhone(mobile), email, createdAt: new Date().toISOString()
    });
    await setDoc(doc(db, 'users', uid, 'settings', 'main'), defaultSettings(centreName, dispPhone(mobile), fullName));
    toast('Private coaching account created!');
  } catch (err) { toast(err.message); }
};

window.handleForgotPassword = async () => {
  if (!configReady) return;
  const email = document.getElementById('loginEmail').value.trim();
  if (!email) return toast('Pehle apna email address box mein type karein.');
  try {
    await sendPasswordResetEmail(auth, email);
    toast('Password reset link sent to ' + email);
  } catch (err) { toast(err.message); }
};

window.handleLogout = async () => {
  if (!confirm('Logout from SCMS-Bihar?')) return;
  clearListeners();
  await signOut(auth);
};

function clearListeners() {
  STATE.unsubs.forEach((u) => { try { u(); } catch (_) {} });
  STATE.unsubs = [];
}

if (configReady) {
  onAuthStateChanged(auth, async (user) => {
    clearListeners();
    if (!user) {
      STATE.user = null;
      document.getElementById('authPage').classList.remove('hidden');
      document.getElementById('appShell').classList.add('hidden');
      return;
    }
    STATE.user = user;
    document.getElementById('authPage').classList.add('hidden');
    document.getElementById('appShell').classList.remove('hidden');
    updateNetBadge();
    await loadUserProfileAndListeners(user);
  });
}

async function loadUserProfileAndListeners(user) {
  try {
    const profSnap = await getDoc(doc(db, 'users', user.uid));
    STATE.profile = profSnap.exists() ? profSnap.data() : { fullName: user.email, centreName: 'Children Teaching Centre', email: user.email };
  } catch (_) {
    STATE.profile = { fullName: user.email, centreName: 'Children Teaching Centre', email: user.email };
  }
  document.getElementById('userPill').textContent = STATE.profile.fullName || user.email;

  // Subscribe to all private collections under users/{uid}
  const bind = (colName, key, after) => {
    const unsub = onSnapshot(query(userCol(colName)), (snap) => {
      STATE[key] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (after) after();
      renderCurrent();
    });
    STATE.unsubs.push(unsub);
  };

  STATE.unsubs.push(onSnapshot(doc(db, 'users', user.uid, 'settings', 'main'), (snap) => {
    if (snap.exists()) {
      STATE.settings = { ...defaultSettings(), ...snap.data() };
    }
    document.getElementById('sideBrand').textContent = STATE.settings.instituteName || 'Children Teaching';
    renderCurrent();
  }));

  bind('classes', 'classes');
  bind('students', 'students', () => scheduleAutoFeeCheck());
  bind('fees', 'fees');
  bind('fee_payments', 'payments');
  bind('attendance', 'attendance');
  bind('exams', 'exams');
  bind('results', 'results');
  bind('notifications', 'notifications');
}

// ---------- Automatic Monthly Fee Carry-Forward ----------
let autoFeeBusy = false;
function scheduleAutoFeeCheck() {
  clearTimeout(window.__autoFeeTimer);
  window.__autoFeeTimer = setTimeout(runAutoMonthlyFees, 900);
}
async function runAutoMonthlyFees() {
  if (!STATE.user || autoFeeBusy || !STATE.students.length) return;
  autoFeeBusy = true;
  try {
    const today = todayIso();
    const upTo = currentYm();
    const feeByKey = new Map();
    STATE.fees.forEach((f) => {
      if (f.studentId && f.feeMonth) {
        feeByKey.set(`${f.studentId}__${f.feeMonth}`, f);
      }
    });
    const batch = writeBatch(db);
    let created = 0;
    let adjusted = 0;
    const isAutoUntouched = (f) =>
      f &&
      f.status === 'PENDING' &&
      Number(f.amountPaid || 0) === 0 &&
      (f.remarks === 'Auto-added monthly fee' || f.remarks === 'Auto-generated monthly fee');

    for (const s of STATE.students) {
      if (s.active === false) continue;
      const { ym: rawStartYm, day: admDay } = getAdmissionParts(s.admissionDate, upTo);
      const minYm = addMonthsYm(upTo, -23);
      const startYm = rawStartYm < minYm ? minYm : rawStartYm;
      if (startYm > upTo) {
        // Future admission: remove any prematurely auto-created untouched pending fees
        STATE.fees.forEach((f) => {
          if (f.studentId === s.id && isAutoUntouched(f) && /^\d{4}-\d{2}$/.test(f.feeMonth || '') && (created + adjusted) < 400) {
            batch.delete(userDoc('fees', f.id));
            adjusted++;
          }
        });
        continue;
      }

      let cur = startYm;
      const feeAmt = Math.max(0, Number(s.monthlyFee || 0));
      while (cur <= upTo && (created + adjusted) < 400) {
        const pStart = cycleDateForYm(cur, admDay);
        const pEnd = cycleDateForYm(addMonthsYm(cur, 1), admDay);
        const key = `${s.id}__${cur}`;
        const existing = feeByKey.get(key);

        if (pStart > today) {
          // Cycle hasn't started yet under custom admission day
          if (isAutoUntouched(existing)) {
            batch.delete(userDoc('fees', existing.id));
            adjusted++;
          }
          cur = addMonthsYm(cur, 1);
          continue;
        }

        if (!existing) {
          batch.set(userDoc('fees', key), {
            studentId: s.id,
            studentCode: s.studentCode || '',
            studentName: s.name || '',
            parentName: s.parentName || '',
            mobile: dispPhone(s.mobile || ''),
            mobile2: dispPhone(s.mobile2 || ''),
            className: s.className || '',
            feeMonth: cur,
            periodStart: pStart,
            periodEnd: pEnd,
            amountDue: feeAmt,
            amountPaid: 0,
            status: feeAmt === 0 ? 'PAID' : 'PENDING',
            dueDate: pStart,
            remarks: 'Auto-added monthly fee',
            createdAt: new Date().toISOString()
          });
          feeByKey.set(key, { id: key, studentId: s.id, feeMonth: cur, periodStart: pStart, periodEnd: pEnd });
          created++;
        } else if (isAutoUntouched(existing) && (existing.periodStart !== pStart || existing.periodEnd !== pEnd || existing.dueDate !== pStart)) {
          // Safely realign untouched pending auto-fee to student's custom admission day
          batch.update(userDoc('fees', existing.id), {
            periodStart: pStart,
            periodEnd: pEnd,
            dueDate: pStart,
            updatedAt: new Date().toISOString()
          });
          adjusted++;
        }
        cur = addMonthsYm(cur, 1);
      }
    }
    if (created > 0 || adjusted > 0) {
      await batch.commit();
      if (created > 0 && adjusted > 0) {
        toast(`${created} fee added, ${adjusted} cycle date updated!`);
      } else if (created > 0) {
        toast(`${created} auto monthly fee record(s) added!`);
      } else {
        toast(`${adjusted} pending fee cycle(s) aligned to admission date!`);
      }
    }
  } catch (err) {
    console.warn('Auto fee check skipped:', err);
  } finally {
    autoFeeBusy = false;
  }
}

// ---------- Messages (Dynamic Account Owner & Coaching Name!) ----------
function buildFeeMsg(f, lang = 'HINDI') {
  const parent = f.parentName || 'Parent';
  const centre = getCentreName();
  const owner = getOwnerName();
  const addr = STATE.settings.address ? `, ${STATE.settings.address}` : '';
  const upi = STATE.settings.upiId ? `\nUPI ID: ${STATE.settings.upiId} (${STATE.settings.upiPayeeName || centre})` : '';
  const bal = Math.max(0, Number(f.amountDue || 0) - Number(f.amountPaid || 0));
  const hiMix = `नमस्ते ${parent} जी,\nविनम्र निवेदन है कि ${f.studentName} (${f.studentCode}, ${f.className}) की कोचिंग फीस बाकी है।\nफीस अवधि (Period): ${feePeriodText(f)} (${feeDuration(f)})\nकुल फीस: ${money(f.amountDue)}\nजमा राशि: ${money(f.amountPaid)}\nबाकी राशि (Pending): ${money(bal)}\nअंतिम तिथि (Due Date): ${f.dueDate || '-'}${upi}\n\nकृपया अपनी सुविधा अनुसार फीस जमा करा दें। धन्यवाद!\n- ${centre}${addr}\nBy ${owner}`;
  const hiOnly = `नमस्ते ${parent} जी,\nविनम्र निवेदन है कि ${f.studentName} (${f.className}) की कोचिंग फीस बाकी है।\nफीस अवधि: ${feePeriodText(f)} (${feeDuration(f)})\nकुल फीस: ₹${Number(f.amountDue || 0).toFixed(2)}\nजमा राशि: ₹${Number(f.amountPaid || 0).toFixed(2)}\nबाकी राशि: ₹${bal.toFixed(2)}\nअंतिम तिथि: ${f.dueDate || '-'}${STATE.settings.upiId ? `\nऑनलाइन भुगतान: ${STATE.settings.upiId}` : ''}\n\nकृपया समय पर फीस जमा करा दें। धन्यवाद!\n- ${centre}${addr}\nद्वारा: ${owner}`;
  const en = `Namaste ${parent} ji,\nThis is a gentle reminder that the coaching fee for ${f.studentName} (${f.studentCode}, ${f.className}) is pending.\nFee Period: ${feePeriodText(f)} (${feeDuration(f)})\nTotal Fee: ${money(f.amountDue)}\nAmount Paid: ${money(f.amountPaid)}\nPending Amount: ${money(bal)}\nDue Date: ${f.dueDate || '-'}${upi}\n\nPlease clear the pending amount at your convenience. Thank you!\n- ${centre}${addr}\nBy ${owner}`;
  return lang === 'ENGLISH' ? en : lang === 'ONLY_HINDI' ? hiOnly : lang === 'BOTH' ? hiMix + '\n\n----------------------------\n\n' + en : hiMix;
}
function buildResultMsg(r, parentName, lang = 'HINDI') {
  const parent = parentName || 'Parent';
  const centre = getCentreName();
  const owner = getOwnerName();
  const pct = Number(r.percentage || 0);
  const gT = Number(STATE.settings.goodThreshold || 60);
  const sT = Number(STATE.settings.satisfactoryThreshold || 35);
  const catHiMix = pct >= gT ? 'अच्छा प्रदर्शन (Good performance)' : pct >= sT ? 'संतोषजनक प्रदर्शन (Satisfactory performance)' : 'सुधार की आवश्यकता (Needs improvement)';
  const catHiOnly = pct >= gT ? 'अच्छा प्रदर्शन' : pct >= sT ? 'संतोषजनक प्रदर्शन' : 'सुधार की आवश्यकता';
  const encHi = pct >= gT ? `बहुत बढ़िया! ${r.studentName} ने बहुत अच्छा प्रदर्शन किया है।` : pct >= sT ? 'प्रदर्शन संतोषजनक है। थोड़े और अभ्यास से और बेहतर अंक आ सकते हैं।' : 'अभी और ध्यान देने की जरूरत है। कृपया घर पर नियमित पढ़ाई में सहयोग करें।';
  const encEn = pct >= gT ? `Well done! ${r.studentName} performed very well.` : pct >= sT ? 'Satisfactory performance. Keep practicing regularly.' : 'Needs more attention. Please support regular revision at home.';
  const hiMix = `नमस्ते ${parent} जी,\n${centre} से ${r.studentName} (${r.className}) का टेस्ट रिजल्ट:\nटेस्ट का नाम: ${r.examTitle} (${r.subject})\nतारीख: ${r.examDate}\nप्राप्तांक (Marks): ${r.marksObtained} / ${r.totalMarks}\nप्रतिशत: ${pct.toFixed(2)}%\nप्रदर्शन: ${catHiMix}\n${encHi}\n\nधन्यवाद!\n- ${centre}\nBy ${owner}`;
  const hiOnly = `नमस्ते ${parent} जी,\n${centre} से ${r.studentName} (${r.className}) का परीक्षा परिणाम:\nपरीक्षा: ${r.examTitle} (${r.subject})\nदिनांक: ${r.examDate}\nप्राप्तांक: ${r.marksObtained} / ${r.totalMarks}\nप्रतिशत: ${pct.toFixed(2)}%\nप्रदर्शन: ${catHiOnly}\n${encHi}\n\nधन्यवाद!\n- ${centre}\nद्वारा: ${owner}`;
  const en = `Namaste ${parent} ji,\nTest result from ${centre} for ${r.studentName} (${r.className}):\nTest: ${r.examTitle} (${r.subject})\nDate: ${r.examDate}\nMarks: ${r.marksObtained} / ${r.totalMarks}\nPercentage: ${pct.toFixed(2)}%\nPerformance: ${classifyPerf(pct)}\n${encEn}\n\nThank you!\n- ${centre}\nBy ${owner}`;
  return lang === 'ENGLISH' ? en : lang === 'ONLY_HINDI' ? hiOnly : lang === 'BOTH' ? hiMix + '\n\n----------------------------\n\n' + en : hiMix;
}
function buildAttMsg(s, date, status, lang = 'HINDI') {
  const centre = getCentreName();
  const owner = getOwnerName();
  const absent = status === 'ABSENT';
  const hiMix = absent
    ? `नमस्ते ${s.parentName || 'Parent'} जी,\nआपको सूचित किया जाता है कि आपका बच्चा ${s.name} (${s.className}) आज दिनांक ${date} को कोचिंग क्लास में नहीं आए हैं (ABSENT)।\nकृपया अगले दिन (Next Day) से नियमित रूप से क्लास में जरूर भेजें। संपर्क: ${STATE.settings.phone}\n\nधन्यवाद!\n- ${centre}\nBy ${owner}`
    : `नमस्ते ${s.parentName || 'Parent'} जी,\nआपको सूचित किया जाता है कि ${s.name} (${s.className}) आज दिनांक ${date} को कोचिंग क्लास में उपस्थित (PRESENT) हैं।\nसंपर्क: ${STATE.settings.phone}\n\nधन्यवाद!\n- ${centre}\nBy ${owner}`;
  const hiOnly = absent
    ? `नमस्ते ${s.parentName || 'Parent'} जी,\nआपको सूचित किया जाता है कि आपका बच्चा ${s.name} (${s.className}) आज दिनांक ${date} को कोचिंग क्लास में अनुपस्थित रहे हैं।\nकृपया कल से नियमित रूप से क्लास में जरूर भेजें। संपर्क: ${STATE.settings.phone}\n\nधन्यवाद!\n- ${centre}\nद्वारा: ${owner}`
    : `नमस्ते ${s.parentName || 'Parent'} जी,\nआपको सूचित किया जाता है कि ${s.name} (${s.className}) आज दिनांक ${date} को कोचिंग क्लास में उपस्थित रहे हैं।\nसंपर्क: ${STATE.settings.phone}\n\nधन्यवाद!\n- ${centre}\nद्वारा: ${owner}`;
  const en = absent
    ? `Namaste ${s.parentName || 'Parent'} ji,\nThis is to inform you that your ward ${s.name} (${s.className}) was ABSENT today (${date}) in coaching class.\nPlease make sure to send them regularly from the next day. Contact: ${STATE.settings.phone}\n\nThank you!\n- ${centre}\nBy ${owner}`
    : `Namaste ${s.parentName || 'Parent'} ji,\nThis is to inform you that ${s.name} (${s.className}) was marked PRESENT on ${date}.\nContact: ${STATE.settings.phone}\n\nThank you!\n- ${centre}\nBy ${owner}`;
  return lang === 'ENGLISH' ? en : lang === 'ONLY_HINDI' ? hiOnly : lang === 'BOTH' ? hiMix + '\n\n----------------------------\n\n' + en : hiMix;
}
function buildGeneralMsg(s, lang = 'HINDI') {
  const centre = getCentreName();
  const owner = getOwnerName();
  const p = s?.parentName || 'Parent';
  const nm = s?.name || '';
  const hiMix = `नमस्ते ${p} जी${nm ? ` (Student: ${nm})` : ''},\nकल सुबह 8:00 बजे अतिरिक्त रिवीजन क्लास रखी गई है। कृपया समय पर भेजें।\n\nधन्यवाद!\n- ${centre}\nBy ${owner}`;
  const hiOnly = `नमस्ते ${p} जी${nm ? ` (छात्र: ${nm})` : ''},\nकल सुबह 8:00 बजे अतिरिक्त रिवीजन क्लास रखी गई है। कृपया समय पर भेजें।\n\nधन्यवाद!\n- ${centre}\nद्वारा: ${owner}`;
  const en = `Namaste ${p} ji${nm ? ` (Student: ${nm})` : ''},\nAn extra revision class is scheduled tomorrow at 8:00 AM. Please send your ward on time.\n\nThank you!\n- ${centre}\nBy ${owner}`;
  return lang === 'ENGLISH' ? en : lang === 'ONLY_HINDI' ? hiOnly : lang === 'BOTH' ? hiMix + '\n\n----------------------------\n\n' + en : hiMix;
}

// ---------- Navigation ----------
const TITLES = {
  dashboard: 'Dashboard Overview',
  students: 'Student Management',
  classes: 'Class Management',
  fees: 'Monthly Fee Management & Receipts',
  attendance: 'Student Attendance Management',
  exams: 'Offline Quizzes, Tests & Results',
  alerts: 'Parent Alerts (Hindi / English)',
  reports: 'Reports & Daily Collection',
  settings: 'Settings & Data Backup'
};

window.navigate = (tab) => {
  STATE.tab = tab;
  document.getElementById('pageTitle').textContent = TITLES[tab] || 'SCMS-Bihar';
  document.querySelectorAll('.nav-btn, .bottom-nav button').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  renderCurrent();
};

window.openMoreMenu = () => {
  showModal(`<h3>More Modules</h3>
    <div style="display:grid;gap:8px;">
      <button class="btn btn-outline full-w" onclick="closeModal();navigate('classes')">Classes &amp; Batches</button>
      <button class="btn btn-outline full-w" onclick="closeModal();navigate('exams')">Quizzes, Tests &amp; Marks</button>
      <button class="btn btn-outline full-w" onclick="closeModal();navigate('alerts')">Parent Alerts (Hindi/English)</button>
      <button class="btn btn-outline full-w" onclick="closeModal();navigate('reports')">Reports &amp; Daily Collection</button>
      <button class="btn btn-outline full-w" onclick="closeModal();navigate('settings')">Settings &amp; Backup</button>
      <button class="btn btn-green full-w install-app-btn" onclick="closeModal();installScmsApp()">⬇ Install App</button>
      <button class="btn full-w" onclick="openDevInfo()">Developer Info — Jeevan Kr. Gupta</button>
      <button class="btn btn-amber full-w" onclick="openDonateModal()">❤ Support / Donate</button>
      <button class="btn btn-red full-w" onclick="closeModal();handleLogout()">Logout</button>
    </div>`);
};

function renderCurrent() {
  if (!STATE.user) return;
  const el = document.getElementById('content');
  if (!el) return;
  switch (STATE.tab) {
    case 'dashboard': el.innerHTML = renderDashboard(); break;
    case 'students': el.innerHTML = renderStudents(); break;
    case 'classes': el.innerHTML = renderClasses(); break;
    case 'fees': el.innerHTML = renderFees(); break;
    case 'attendance': el.innerHTML = renderAttendance(); break;
    case 'exams': el.innerHTML = renderExams(); break;
    case 'alerts': el.innerHTML = renderAlerts(); break;
    case 'reports': el.innerHTML = renderReports(); break;
    case 'settings': el.innerHTML = renderSettings(); break;
  }
}

// ---------- 1. DASHBOARD ----------
function renderDashboard() {
  const today = todayIso();
  const ym = currentYm();
  const activeStudents = STATE.students.filter((s) => s.active !== false);
  const attToday = STATE.attendance.filter((a) => a.attendanceDate === today);
  const pToday = attToday.filter((a) => a.status === 'PRESENT').length;
  const aToday = attToday.filter((a) => a.status === 'ABSENT').length;
  const todayColl = STATE.payments.filter((p) => p.paymentDate === today).reduce((s, p) => s + Number(p.amount || 0), 0);
  const monthColl = STATE.payments.filter((p) => String(p.paymentDate || '').startsWith(ym)).reduce((s, p) => s + Number(p.amount || 0), 0);
  const pendingTotal = STATE.fees.filter((f) => f.status !== 'PAID').reduce((s, f) => s + Math.max(0, Number(f.amountDue || 0) - Number(f.amountPaid || 0)), 0);

  const upcoming = STATE.fees.filter((f) => f.status !== 'PAID' && (f.amountDue - f.amountPaid) > 0)
    .sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || ''))).slice(0, 12);
  const latestRes = [...STATE.results].sort((a, b) => String(b.examDate || '').localeCompare(String(a.examDate || ''))).slice(0, 12);

  return `
    <div class="kpi-grid">
      <div class="kpi"><div class="lbl">Total Students</div><div class="val">${activeStudents.length}</div><div class="sub">Active enrolled</div></div>
      <div class="kpi green"><div class="lbl">Today Attendance</div><div class="val">${pToday} P / ${aToday} A</div><div class="sub">${today}</div></div>
      <div class="kpi green"><div class="lbl">Today Collection</div><div class="val">${money(todayColl)}</div><div class="sub">${today}</div></div>
      <div class="kpi teal"><div class="lbl">Month Collection</div><div class="val">${money(monthColl)}</div><div class="sub">${ym}</div></div>
      <div class="kpi red"><div class="lbl">Pending Fees</div><div class="val">${money(pendingTotal)}</div><div class="sub">All unpaid / partial</div></div>
    </div>
    <div class="card">
      <div class="row">
        <b class="muted">Quick Actions:</b>
        <button class="btn btn-green btn-sm" onclick="STATE.reportType='daily_collection';STATE.reportMonth=currentYm();navigate('reports')">Today's Collection</button>
        <button class="btn btn-sm" onclick="openStudentModal()">+ Add Student</button>
        <button class="btn btn-outline btn-sm" onclick="navigate('fees')">Fees</button>
        <button class="btn btn-outline btn-sm" onclick="navigate('attendance')">Attendance</button>
        <button class="btn btn-outline btn-sm" onclick="navigate('exams')">Offline Tests</button>
        <button class="btn btn-outline btn-sm" onclick="exportFullBackup()">Backup JSON</button>
      </div>
    </div>
    <div class="grid-2">
      <div class="card">
        <h3>Upcoming Fee Reminders</h3>
        <div class="tbl-wrap"><table><thead><tr><th>Student</th><th>Period</th><th>Balance</th><th>Action</th></tr></thead><tbody>
        ${upcoming.length ? upcoming.map((f) => {
          const bal = Math.max(0, f.amountDue - f.amountPaid);
          return `<tr><td><b>${esc(f.studentName)}</b><br><span class="muted">${esc(f.className)}</span></td>
            <td>${esc(feePeriodText(f))}</td><td style="color:#dc2626;font-weight:700">${money(bal)}</td>
            <td><button class="btn btn-amber btn-sm" onclick="preloadFeeAlert('${esc(f.id)}')">Notify</button></td></tr>`;
        }).join('') : '<tr><td colspan="4" class="muted">Sabhi fees clear hain!</td></tr>'}
        </tbody></table></div>
      </div>
      <div class="card">
        <h3>Latest Test Results</h3>
        <div class="tbl-wrap"><table><thead><tr><th>Test</th><th>Student</th><th>Marks</th><th>Category</th></tr></thead><tbody>
        ${latestRes.length ? latestRes.map((r) =>
          `<tr><td>${esc(r.examTitle)}</td><td><b>${esc(r.studentName)}</b></td>
            <td>${esc(r.marksObtained)}/${esc(r.totalMarks)} (${Number(r.percentage || 0).toFixed(1)}%)</td>
            <td>${statusBadge(r.category)}</td></tr>`
        ).join('') : '<tr><td colspan="4" class="muted">Abhi koi test result nahi hai.</td></tr>'}
        </tbody></table></div>
      </div>
    </div>`;
}

// ---------- 2. STUDENTS ----------
function renderStudents() {
  const q = STATE.stuFilterQ.toLowerCase();
  const list = STATE.students.filter((s) => {
    if (s.active === false) return false;
    if (STATE.stuFilterClass !== 'ALL' && s.classId !== STATE.stuFilterClass) return false;
    if (q && !`${s.studentCode} ${s.name} ${s.parentName} ${s.mobile} ${s.className}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

  return `
    <div class="card">
      <div class="row">
        <input style="min-width:200px" placeholder="Search name, parent, mobile..." value="${esc(STATE.stuFilterQ)}" oninput="STATE.stuFilterQ=this.value;renderCurrent()">
        <select onchange="STATE.stuFilterClass=this.value;renderCurrent()">
          <option value="ALL">All Classes</option>
          ${STATE.classes.map((c) => `<option value="${esc(c.id)}" ${STATE.stuFilterClass === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select>
        <button class="btn btn-sm" onclick="openStudentModal()">+ Add Student</button>
      </div>
    </div>
    <div class="card">
      <div class="desktop-only"><div class="tbl-wrap"><table>
        <thead><tr><th>ID</th><th>Student Name</th><th>Parent</th><th>Mobile</th><th>Class</th><th>Monthly Fee</th><th>Pending</th><th>Actions</th></tr></thead>
        <tbody>
        ${list.length ? list.map((s) => {
          const pend = STATE.fees.filter((f) => f.studentId === s.id && f.status !== 'PAID').reduce((sum, f) => sum + Math.max(0, f.amountDue - f.amountPaid), 0);
          return `<tr><td><b>${esc(s.studentCode)}</b></td><td>${esc(s.name)}<br><span class="muted">Adm: ${esc(fmtDateShort(s.admissionDate))}</span></td><td>${esc(s.parentName)}</td>
            <td>${esc(dispPhone(s.mobile))}</td><td>${esc(s.className)}</td><td>${money(s.monthlyFee)}</td>
            <td style="font-weight:700;color:${pend > 0 ? '#dc2626' : '#16a34a'}">${money(pend)}</td>
            <td style="white-space:nowrap">
              <button class="btn btn-outline btn-sm" onclick="openStudentView('${esc(s.id)}')">View</button>
              <button class="btn btn-outline btn-sm" onclick="openStudentModal('${esc(s.id)}')">Edit</button>
              <button class="btn btn-red btn-sm" onclick="deleteStudent('${esc(s.id)}')">Del</button>
            </td></tr>`;
        }).join('') : '<tr><td colspan="8" class="muted">No students yet. Click + Add Student!</td></tr>'}
        </tbody></table></div></div>
      <div class="mobile-only">
        ${list.length ? list.map((s) => {
          const pend = STATE.fees.filter((f) => f.studentId === s.id && f.status !== 'PAID').reduce((sum, f) => sum + Math.max(0, f.amountDue - f.amountPaid), 0);
          return `<div class="m-card">
            <div class="m-card-top"><div><b>${esc(s.name)}</b> <span class="badge b-blue">${esc(s.studentCode)}</span></div><b style="font-size:12.5px;color:${pend > 0 ? '#dc2626' : '#16a34a'}">${money(pend)}</b></div>
            <div class="m-card-meta">${esc(s.className)} • Parent: ${esc(s.parentName)}<br>Adm: <b>${esc(fmtDateShort(s.admissionDate))}</b> • Fee: ${money(s.monthlyFee)}/mo<br>Mobile: ${esc(dispPhone(s.mobile))}</div>
            <div class="m-card-actions">
              <button class="btn btn-sm" onclick="openStudentView('${esc(s.id)}')">View</button>
              <button class="btn btn-outline btn-sm" onclick="openStudentModal('${esc(s.id)}')">Edit</button>
              <a class="btn btn-green btn-sm" href="tel:${esc(dispPhone(s.mobile))}">Call</a>
              <button class="btn btn-red btn-sm" onclick="deleteStudent('${esc(s.id)}')">Del</button>
            </div></div>`;
        }).join('') : '<div class="muted">No students yet. Tap + Add Student!</div>'}
      </div>
    </div>`;
}

function nextStudentCode() {
  let max = 0;
  STATE.students.forEach((s) => {
    const m = String(s.studentCode || '').match(/^CTC-(\d+)$/);
    if (m) max = Math.max(max, Number(m[1]));
  });
  return 'CTC-' + String(max + 1).padStart(4, '0');
}

window.openStudentModal = (id) => {
  if (!STATE.classes.length) {
    toast('Pehle Classes mein kam se kam ek class banayein!');
    navigate('classes');
    openClassModal();
    return;
  }
  const s = id ? STATE.students.find((x) => x.id === id) : null;
  showModal(`<h3>${s ? 'Edit Student' : 'Register New Student'}</h3>
    <form onsubmit="saveStudent(event,'${s ? esc(s.id) : ''}')">
      <div class="form-grid">
        <div class="field"><label>Student ID *</label><input id="stCode" required value="${esc(s ? s.studentCode : nextStudentCode())}"></div>
        <div class="field"><label>Student Name *</label><input id="stName" required value="${esc(s ? s.name : '')}"></div>
        <div class="field"><label>Father's / Mother's Name *</label><input id="stParent" required value="${esc(s ? s.parentName : '')}"></div>
        <div class="field"><label>Parent Mobile 1 (Papa / Primary) *</label><input id="stMobile" required placeholder="10-digit mobile" value="${esc(s ? dispPhone(s.mobile) : '')}"></div>
        <div class="field"><label>Parent Mobile 2 (Mummy / Optional)</label><input id="stMobile2" placeholder="Optional 2nd number" value="${esc(s ? dispPhone(s.mobile2 || '') : '')}"></div>
        <div class="field"><label>Class *</label><select id="stClass" onchange="if(!'${s ? 1 : ''}'){const c=STATE.classes.find(x=>x.id===this.value);if(c)document.getElementById('stFee').value=c.defaultMonthlyFee;}">
          ${STATE.classes.map((c) => `<option value="${esc(c.id)}" ${s && s.classId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select></div>
        <div class="field"><label>Admission Date (Billing Start Date) *</label><input id="stAdm" type="date" required value="${esc(s ? s.admissionDate : todayIso())}" oninput="const el=document.getElementById('stAdmHint');if(el)el.textContent=previewCycleHint(this.value)"><small id="stAdmHint" class="muted" style="color:#1565c0;font-weight:600;display:block;margin-top:3px;">${esc(previewCycleText(s ? s.admissionDate : todayIso()))}</small></div>
        <div class="field"><label>Monthly Fee (Rs.) *</label><input id="stFee" type="number" min="0" step="0.01" required value="${s ? s.monthlyFee : (STATE.classes[0]?.defaultMonthlyFee || 0)}"></div>
        <div class="field"><label>Parent Alerts Consent</label><select id="stConsent"><option value="true" ${!s || s.parentConsent !== false ? 'selected' : ''}>YES (Allowed)</option><option value="false" ${s && s.parentConsent === false ? 'selected' : ''}>NO (Opted Out)</option></select></div>
        <div class="field field-full"><label>Address</label><input id="stAddr" value="${esc(s ? s.address || '' : '')}"></div>
      </div>
      <div class="row" style="justify-content:flex-end;margin-top:14px;">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-green">Save Student</button>
      </div>
    </form>`);
};

window.saveStudent = async (e, id) => {
  e.preventDefault();
  const mobile = document.getElementById('stMobile').value.trim();
  const mobile2 = document.getElementById('stMobile2').value.trim();
  if (!validPhone(mobile)) return toast('Valid 10-digit Mobile 1 enter karein.');
  if (mobile2 && !validPhone(mobile2)) return toast('Valid 10-digit Mobile 2 enter karein (ya khali chhodein).');
  const classId = document.getElementById('stClass').value;
  const cls = STATE.classes.find((c) => c.id === classId);
  const data = {
    studentCode: document.getElementById('stCode').value.trim(),
    name: document.getElementById('stName').value.trim(),
    parentName: document.getElementById('stParent').value.trim(),
    mobile: dispPhone(mobile),
    mobile2: mobile2 ? dispPhone(mobile2) : '',
    classId,
    className: cls ? cls.name : '',
    admissionDate: document.getElementById('stAdm').value,
    monthlyFee: Number(document.getElementById('stFee').value || 0),
    parentConsent: document.getElementById('stConsent').value === 'true',
    address: document.getElementById('stAddr').value.trim(),
    active: true
  };
  try {
    if (id) {
      await updateDoc(userDoc('students', id), data);
      toast('Student updated! Fee cycle admission date se sync ho raha hai.');
    } else {
      data.createdAt = new Date().toISOString();
      await addDoc(userCol('students'), data);
      toast('Student saved & monthly fee auto-scheduled from admission date!');
    }
    scheduleAutoFeeCheck();
    closeModal();
  } catch (err) { toast(err.message); }
};

window.deleteStudent = async (id) => {
  const s = STATE.students.find((x) => x.id === id);
  if (!s || !confirm(`Delete ${s.name} (${s.studentCode}) and all their fees, attendance & results?`)) return;
  try {
    const batch = writeBatch(db);
    batch.delete(userDoc('students', id));
    STATE.fees.filter((x) => x.studentId === id).forEach((x) => batch.delete(userDoc('fees', x.id)));
    STATE.payments.filter((x) => x.studentId === id).forEach((x) => batch.delete(userDoc('fee_payments', x.id)));
    STATE.attendance.filter((x) => x.studentId === id).forEach((x) => batch.delete(userDoc('attendance', x.id)));
    STATE.results.filter((x) => x.studentId === id).forEach((x) => batch.delete(userDoc('results', x.id)));
    await batch.commit();
    toast('Student deleted.');
  } catch (err) { toast(err.message); }
};

window.openStudentView = (id) => {
  const s = STATE.students.find((x) => x.id === id);
  if (!s) return;
  const fees = STATE.fees.filter((f) => f.studentId === id).sort((a, b) => String(b.periodStart || b.feeMonth).localeCompare(String(a.periodStart || a.feeMonth)));
  const pendList = fees.filter((f) => f.status !== 'PAID' && (f.amountDue - f.amountPaid) > 0);
  const pend = pendList.reduce((sum, f) => sum + Math.max(0, f.amountDue - f.amountPaid), 0);
  const att = STATE.attendance.filter((a) => a.studentId === id);
  const pDays = att.filter((a) => a.status === 'PRESENT').length;
  const aDays = att.filter((a) => a.status === 'ABSENT').length;
  const res = STATE.results.filter((r) => r.studentId === id);

  showModal(`<h3>${esc(s.name)} (${esc(s.studentCode)})</h3>
    <div class="muted" style="line-height:1.8;margin-bottom:10px;">
      <b>Parent:</b> ${esc(s.parentName)} &nbsp;|&nbsp; <b>Mobile 1:</b> ${esc(dispPhone(s.mobile))}${s.mobile2 ? ` &nbsp;|&nbsp; <b>Mobile 2:</b> ${esc(dispPhone(s.mobile2))}` : ''}<br>
      <b>Class:</b> ${esc(s.className)} &nbsp;|&nbsp; <b>Monthly Fee:</b> ${money(s.monthlyFee)}<br>
      <b>Admission / Billing Date:</b> ${esc(fmtDateShort(s.admissionDate))} (${esc(previewCycleText(s.admissionDate))})<br>
      <b>Address:</b> ${esc(s.address || '-')}<br>
      <b>Total Pending (All Cycles):</b> <b style="color:${pend > 0 ? '#dc2626' : '#16a34a'}">${money(pend)}</b> &nbsp;|&nbsp;
      <b>Attendance:</b> ${pDays} P / ${aDays} A
      ${pendList.length ? `<br><b>Pending Periods:</b> <span style="color:#dc2626">${pendList.map((f) => `${esc(feePeriodText(f))} (${money(Math.max(0, f.amountDue - f.amountPaid))})`).join(' • ')}</span>` : ''}
    </div>
    <div class="row" style="margin-bottom:10px;">
      <a class="btn btn-green btn-sm" href="tel:${esc(dispPhone(s.mobile))}">Call 1</a>
      <a class="btn btn-sm" href="${smsUrl(s.mobile, `Namaste ${s.parentName || 'Parent'} ji, ${s.name} (${s.studentCode}) - ${getCentreName()}\nBy ${getOwnerName()}`)}">SMS 1</a>
      ${s.mobile2 ? `<a class="btn btn-green btn-sm" href="tel:${esc(dispPhone(s.mobile2))}">Call 2</a>
      <a class="btn btn-sm" href="${smsUrl(s.mobile2, `Namaste ${s.parentName || 'Parent'} ji, ${s.name} (${s.studentCode}) - ${getCentreName()}\nBy ${getOwnerName()}`)}">SMS 2</a>` : ''}
      <button class="btn btn-outline btn-sm" onclick="closeModal();openStudentModal('${esc(s.id)}')">Edit</button>
    </div>
    <b>Fee Records</b>
    <div class="tbl-wrap" style="margin:6px 0 12px;"><table><thead><tr><th>Period</th><th>Total</th><th>Paid</th><th>Status</th></tr></thead><tbody>
      ${fees.map((f) => `<tr><td>${esc(feePeriodText(f))}</td><td>${money(f.amountDue)}</td><td>${money(f.amountPaid)}</td><td>${statusBadge(f.status)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No fees yet.</td></tr>'}
    </tbody></table></div>
    <b>Test Results</b>
    <div class="tbl-wrap" style="margin:6px 0 12px;"><table><thead><tr><th>Test</th><th>Marks</th><th>%</th><th>Category</th></tr></thead><tbody>
      ${res.map((r) => `<tr><td>${esc(r.examTitle)}</td><td>${r.marksObtained}/${r.totalMarks}</td><td>${Number(r.percentage).toFixed(1)}%</td><td>${statusBadge(r.category)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No results yet.</td></tr>'}
    </tbody></table></div>
    <div class="row" style="justify-content:flex-end;"><button class="btn" onclick="closeModal()">Close</button></div>`);
};

// ---------- 3. CLASSES ----------
function renderClasses() {
  return `
    <div class="card"><div class="row" style="justify-content:space-between;">
      <h3 style="margin:0">Classes &amp; Batches</h3>
      <button class="btn btn-sm" onclick="openClassModal()">+ Add Class</button>
    </div></div>
    <div class="card"><div class="tbl-wrap"><table>
      <thead><tr><th>Class Name</th><th>Description</th><th>Default Monthly Fee</th><th>Active Students</th><th>Actions</th></tr></thead><tbody>
      ${STATE.classes.length ? STATE.classes.map((c) => {
        const cnt = STATE.students.filter((s) => s.classId === c.id && s.active !== false).length;
        return `<tr><td><b>${esc(c.name)}</b></td><td>${esc(c.description || '-')}</td><td>${money(c.defaultMonthlyFee)}</td><td>${cnt}</td>
          <td><button class="btn btn-outline btn-sm" onclick="openClassModal('${esc(c.id)}')">Edit</button>
          <button class="btn btn-red btn-sm" onclick="deleteClass('${esc(c.id)}',${cnt})">Delete</button></td></tr>`;
      }).join('') : '<tr><td colspan="5" class="muted">No classes yet. Click + Add Class!</td></tr>'}
      </tbody></table></div></div>`;
}
window.openClassModal = (id) => {
  const c = id ? STATE.classes.find((x) => x.id === id) : null;
  showModal(`<h3>${c ? 'Edit Class' : 'Add New Class'}</h3>
    <form onsubmit="saveClass(event,'${c ? esc(c.id) : ''}')">
      <div class="field" style="margin-bottom:10px;"><label>Class Name *</label><input id="clName" required value="${esc(c ? c.name : '')}" placeholder="e.g. Class 10"></div>
      <div class="field" style="margin-bottom:10px;"><label>Default Monthly Fee (Rs.) *</label><input id="clFee" type="number" min="0" required value="${c ? c.defaultMonthlyFee : 300}"></div>
      <div class="field" style="margin-bottom:14px;"><label>Description</label><input id="clDesc" value="${esc(c ? c.description || '' : '')}"></div>
      <div class="row" style="justify-content:flex-end;">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-green">Save Class</button>
      </div>
    </form>`);
};
window.saveClass = async (e, id) => {
  e.preventDefault();
  const data = {
    name: document.getElementById('clName').value.trim(),
    defaultMonthlyFee: Number(document.getElementById('clFee').value || 0),
    description: document.getElementById('clDesc').value.trim()
  };
  try {
    if (id) await updateDoc(userDoc('classes', id), data);
    else await addDoc(userCol('classes'), { ...data, createdAt: new Date().toISOString() });
    closeModal();
    toast('Class saved!');
  } catch (err) { toast(err.message); }
};
window.deleteClass = async (id, count) => {
  if (count > 0) return toast('Is class mein active students hain. Pehle unki class badlein.');
  if (!confirm('Delete this class?')) return;
  await deleteDoc(userDoc('classes', id));
  toast('Class deleted.');
};

// ---------- 4. FEES ----------
function renderFees() {
  const months = [...new Set([currentYm(), ...STATE.fees.map((f) => f.feeMonth)])].sort().reverse();
  const q = STATE.feeFilterQ.toLowerCase();
  const fees = STATE.fees.filter((f) => {
    if (STATE.feeFilterMonth !== 'ALL' && f.feeMonth !== STATE.feeFilterMonth) return false;
    if (STATE.feeFilterStatus !== 'ALL' && f.status !== STATE.feeFilterStatus) return false;
    if (q && !`${f.studentCode} ${f.studentName} ${f.className} ${f.mobile}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, b) => String(b.periodStart || b.feeMonth).localeCompare(String(a.periodStart || a.feeMonth)));

  return `
    <div class="subtabs">
      <button class="subtab ${STATE.feeSubTab === 'ledger' ? 'active' : ''}" onclick="STATE.feeSubTab='ledger';renderCurrent()">Fee Ledger</button>
      <button class="subtab ${STATE.feeSubTab === 'class_history' ? 'active' : ''}" onclick="STATE.feeSubTab='class_history';renderCurrent()">Class-Wise History</button>
      <button class="subtab ${STATE.feeSubTab === 'history' ? 'active' : ''}" onclick="STATE.feeSubTab='history';renderCurrent()">Payments</button>
    </div>
    ${STATE.feeSubTab === 'class_history' ? renderClassFeeHistoryBlock() : STATE.feeSubTab === 'ledger' ? `
    <div class="card">
      <div class="row">
        <select onchange="STATE.feeFilterMonth=this.value;renderCurrent()"><option value="ALL">All Months</option>${months.map((m) => `<option value="${esc(m)}" ${STATE.feeFilterMonth === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
        <select onchange="STATE.feeFilterStatus=this.value;renderCurrent()">
          ${['ALL','PENDING','PARTIAL','PAID'].map((st) => `<option value="${st}" ${STATE.feeFilterStatus === st ? 'selected' : ''}>${st}</option>`).join('')}
        </select>
        <input placeholder="Search student..." value="${esc(STATE.feeFilterQ)}" oninput="STATE.feeFilterQ=this.value;renderCurrent()">
      </div>
      <div class="row">
        <button class="btn btn-sm" onclick="openCustomPeriodFee()">+ Custom Period Fee</button>
        <button class="btn btn-outline btn-sm" onclick="runAutoMonthlyFees()">Sync Monthly Fees</button>
        <button class="btn btn-outline btn-sm" onclick="exportFeesCsv()">Export Excel/Calc (CSV)</button>
      </div>
      <div class="muted">Custom Admission Date Billing ON: Har student ki monthly fee uski exact <b>Admission Date</b> ke hisaab se (e.g. 12 tarikh → 12 Oct se 12 Nov, 12 Nov se 12 Dec) apne-aap add hoti hai.</div>
    </div>
    <div class="card">
      <div class="desktop-only"><div class="tbl-wrap"><table>
        <thead><tr><th>Student</th><th>Class</th><th>Fee Period (From - To)</th><th>Duration</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th><th>Actions</th></tr></thead><tbody>
        ${fees.length ? fees.map((f) => {
          const bal = Math.max(0, Number(f.amountDue || 0) - Number(f.amountPaid || 0));
          return `<tr><td><b>${esc(f.studentName)}</b><br><span class="muted">${esc(f.studentCode)}</span></td>
            <td>${esc(f.className)}</td><td>${esc(feePeriodText(f))}</td><td>${esc(feeDuration(f))}</td>
            <td>${money(f.amountDue)}</td><td style="color:#16a34a;font-weight:700">${money(f.amountPaid)}</td>
            <td style="color:${bal > 0 ? '#dc2626' : '#16a34a'};font-weight:700">${money(bal)}</td>
            <td>${statusBadge(f.status)}</td>
            <td style="white-space:nowrap">
              ${bal > 0 ? `<button class="btn btn-green btn-sm" onclick="openPayModal('${esc(f.id)}')">Pay</button>` : ''}
              <button class="btn btn-sm" onclick="openReceiptModal('${esc(f.id)}')">Receipt/QR</button>
              <button class="btn btn-outline btn-sm" onclick="openEditFeeModal('${esc(f.id)}')">Edit</button>
              <button class="btn btn-amber btn-sm" onclick="preloadFeeAlert('${esc(f.id)}')">Alert</button>
            </td></tr>`;
        }).join('') : '<tr><td colspan="9" class="muted">No matching fee records.</td></tr>'}
        </tbody></table></div></div>
      <div class="mobile-only">
        ${fees.length ? fees.map((f) => {
          const bal = Math.max(0, Number(f.amountDue || 0) - Number(f.amountPaid || 0));
          const smsTxt = buildFeeMsg(f, STATE.alertLang);
          return `<div class="m-card">
            <div class="m-card-top"><div><b>${esc(f.studentName)}</b><br><span class="muted">${esc(f.className)} • ${esc(f.studentCode)}</span></div>${statusBadge(f.status)}</div>
            <div class="m-card-meta">Period: <b>${esc(feePeriodText(f))}</b> (${esc(feeDuration(f))})<br>Total: ${money(f.amountDue)} | Paid: <b style="color:#16a34a">${money(f.amountPaid)}</b> | Bal: <b style="color:${bal > 0 ? '#dc2626' : '#16a34a'}">${money(bal)}</b></div>
            <div class="m-card-actions">
              ${bal > 0 ? `<button class="btn btn-green btn-sm" onclick="openPayModal('${esc(f.id)}')">Pay</button>` : ''}
              <button class="btn btn-sm" onclick="openReceiptModal('${esc(f.id)}')">Receipt/QR</button>
              ${bal > 0 ? `<a class="btn btn-outline btn-sm" href="${smsUrl(f.mobile, smsTxt)}">SMS</a>` : ''}
              <button class="btn btn-amber btn-sm" onclick="preloadFeeAlert('${esc(f.id)}')">Alert</button>
            </div></div>`;
        }).join('') : '<div class="muted">No matching fee records.</div>'}
      </div>
    </div>`
    : `<div class="card"><div class="row" style="justify-content:space-between;"><h3 style="margin:0">Fee Payment History</h3>
      <button class="btn btn-outline btn-sm" onclick="exportPaymentsCsv()">Export Excel/Calc (CSV)</button></div>
      <div class="tbl-wrap" style="margin-top:10px;"><table>
        <thead><tr><th>Receipt No</th><th>Date</th><th>Student</th><th>Class</th><th>Period</th><th>Mode</th><th>Confirmed By</th><th>Amount</th></tr></thead><tbody>
        ${[...STATE.payments].sort((a, b) => String(b.paymentDate).localeCompare(String(a.paymentDate))).map((p) =>
          `<tr><td><b>${esc(p.receiptNo)}</b></td><td>${esc(p.paymentDate)}</td><td>${esc(p.studentName)}</td>
            <td>${esc(p.className)}</td><td>${esc(p.feeMonth)}</td><td>${esc(p.paymentMode)}</td>
            <td>${esc(p.confirmedBy)}</td><td style="font-weight:700;color:#16a34a">${money(p.amount)}</td></tr>`
        ).join('') || '<tr><td colspan="8" class="muted">No payments yet.</td></tr>'}
      </tbody></table></div></div>`}`;
}

window.openCustomPeriodFee = () => {
  if (!STATE.students.length) return toast('Pehle ek student add karein.');
  const s0 = STATE.students[0];
  const st = currentYm() + '-01';
  const en = addMonthsYm(currentYm(), 2) + '-01';
  showModal(`<h3>Add Custom Period Fee (From - To)</h3>
    <form onsubmit="saveCustomPeriodFee(event)">
      <div class="form-grid">
        <div class="field field-full"><label>Student *</label><select id="cpStu" onchange="calcCustomFee()">
          ${STATE.students.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} (${esc(s.studentCode)} - ${money(s.monthlyFee)}/mo)</option>`).join('')}
        </select></div>
        <div class="field"><label>Start Date *</label><input id="cpStart" type="date" value="${st}" onchange="calcCustomFee()"></div>
        <div class="field"><label>End Date *</label><input id="cpEnd" type="date" value="${en}" onchange="calcCustomFee()"></div>
        <div class="field field-full"><b id="cpDur" style="color:#1565c0">Duration: ${calcDuration(st, en)}</b></div>
        <div class="field"><label>Total Fee (Rs.) *</label><input id="cpAmt" type="number" min="0" step="0.01" value="${(s0.monthlyFee || 0) * 2}"></div>
        <div class="field"><label>Due Date</label><input id="cpDue" type="date" value="${currentYm()}-10"></div>
        <div class="field field-full"><label>Remarks</label><input id="cpRem"></div>
      </div>
      <div class="row" style="justify-content:flex-end;margin-top:14px;">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-green">Add Period Fee</button>
      </div>
    </form>`);
};
window.calcCustomFee = () => {
  const s = document.getElementById('cpStart').value;
  const e = document.getElementById('cpEnd').value;
  document.getElementById('cpDur').textContent = 'Duration: ' + calcDuration(s, e);
  const stu = STATE.students.find((x) => x.id === document.getElementById('cpStu').value);
  if (stu && s && e && e >= s) {
    const ms = Math.max(1, (new Date(e).getFullYear() - new Date(s).getFullYear()) * 12 + (new Date(e).getMonth() - new Date(s).getMonth()));
    document.getElementById('cpAmt').value = (Number(stu.monthlyFee || 0) * ms).toFixed(2);
  }
};
window.saveCustomPeriodFee = async (e) => {
  e.preventDefault();
  const stu = STATE.students.find((x) => x.id === document.getElementById('cpStu').value);
  const ps = document.getElementById('cpStart').value;
  const pe = document.getElementById('cpEnd').value;
  if (!stu || !ps || !pe || pe < ps) return toast('Valid Start aur End date enter karein.');
  const amt = Number(document.getElementById('cpAmt').value || 0);
  await addDoc(userCol('fees'), {
    studentId: stu.id, studentCode: stu.studentCode, studentName: stu.name,
    parentName: stu.parentName, mobile: dispPhone(stu.mobile), mobile2: dispPhone(stu.mobile2 || ''), className: stu.className,
    feeMonth: ps.slice(0, 7) + ' to ' + pe.slice(0, 7),
    periodStart: ps, periodEnd: pe, amountDue: amt, amountPaid: 0,
    status: amt === 0 ? 'PAID' : 'PENDING',
    dueDate: document.getElementById('cpDue').value || pe,
    remarks: document.getElementById('cpRem').value.trim(),
    createdAt: new Date().toISOString()
  });
  closeModal();
  toast('Custom period fee added!');
};

window.openEditFeeModal = (feeId) => {
  const f = STATE.fees.find((x) => x.id === feeId);
  if (!f) return;
  showModal(`<h3>Edit Fee Due &amp; Period — ${esc(f.studentName)}</h3>
    <form onsubmit="saveEditFee(event,'${esc(feeId)}')">
      <div class="form-grid">
        <div class="field"><label>Start Date *</label><input id="efStart" type="date" value="${esc(f.periodStart || f.feeMonth + '-01')}" onchange="document.getElementById('efDur').textContent='Duration: '+calcDuration(this.value,document.getElementById('efEnd').value)"></div>
        <div class="field"><label>End Date *</label><input id="efEnd" type="date" value="${esc(f.periodEnd || addMonthsYm(currentYm(),1)+'-01')}" onchange="document.getElementById('efDur').textContent='Duration: '+calcDuration(document.getElementById('efStart').value,this.value)"></div>
        <div class="field field-full"><b id="efDur" style="color:#1565c0">Duration: ${esc(feeDuration(f))}</b></div>
        <div class="field"><label>Total Fee Due *</label><input id="efAmt" type="number" step="0.01" value="${f.amountDue}"></div>
        <div class="field"><label>Due Date</label><input id="efDue" type="date" value="${esc(f.dueDate || todayIso())}"></div>
        <div class="field field-full"><label>Remarks</label><input id="efRem" value="${esc(f.remarks || '')}"></div>
      </div>
      <div class="row" style="justify-content:flex-end;margin-top:14px;">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn">Save Changes</button>
      </div>
    </form>`);
};
window.saveEditFee = async (e, feeId) => {
  e.preventDefault();
  const f = STATE.fees.find((x) => x.id === feeId);
  const due = Number(document.getElementById('efAmt').value || 0);
  if (due < Number(f.amountPaid || 0)) return toast('Fee due already paid amount se kam nahi ho sakta.');
  const ps = document.getElementById('efStart').value;
  const pe = document.getElementById('efEnd').value;
  if (pe < ps) return toast('End date cannot be before start date.');
  const st = (Number(f.amountPaid || 0) + 0.01 >= due) ? 'PAID' : (Number(f.amountPaid || 0) > 0 ? 'PARTIAL' : 'PENDING');
  await updateDoc(userDoc('fees', feeId), {
    amountDue: due, periodStart: ps, periodEnd: pe, dueDate: document.getElementById('efDue').value,
    remarks: document.getElementById('efRem').value.trim(), status: st
  });
  closeModal();
  toast('Fee updated!');
};

window.openPayModal = (feeId) => {
  const f = STATE.fees.find((x) => x.id === feeId);
  if (!f) return;
  const bal = Math.max(0, f.amountDue - f.amountPaid);
  showModal(`<h3>Record Payment — ${esc(f.studentName)}</h3>
    <div class="muted" style="margin-bottom:10px;">Period: <b>${esc(feePeriodText(f))}</b><br>Balance Due: <b style="color:#dc2626">${money(bal)}</b></div>
    <form onsubmit="submitPayment(event,'${esc(feeId)}')">
      <div class="form-grid">
        <div class="field"><label>Amount Received (Rs.) *</label><input id="pyAmt" type="number" step="0.01" min="0.01" max="${bal.toFixed(2)}" value="${bal.toFixed(2)}" required></div>
        <div class="field"><label>Mode *</label><select id="pyMode"><option>Cash</option><option>UPI (Manually Confirmed)</option><option>Bank Transfer</option><option>Cheque</option></select></div>
        <div class="field"><label>Payment Date *</label><input id="pyDate" type="date" value="${todayIso()}" required></div>
        <div class="field"><label>UTR / Ref No</label><input id="pyRef"></div>
      </div>
      <label style="display:flex;gap:8px;align-items:center;margin:10px 0;color:#0d47a1;">
        <input id="pyConf" type="checkbox" style="width:auto"> I confirm that this payment has been received.
      </label>
      <div class="row" style="justify-content:flex-end;">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-green">Confirm &amp; Save</button>
      </div>
    </form>`);
};
window.submitPayment = async (e, feeId) => {
  e.preventDefault();
  if (!document.getElementById('pyConf').checked) return toast('Please tick confirmation checkbox.');
  const f = STATE.fees.find((x) => x.id === feeId);
  const amt = Number(document.getElementById('pyAmt').value || 0);
  const bal = Math.max(0, f.amountDue - f.amountPaid);
  if (amt <= 0 || amt > bal + 0.01) return toast('Valid amount enter karein (<= balance).');
  const receiptNo = 'RCP-' + todayIso().replace(/-/g, '') + '-' + String(STATE.payments.length + 1).padStart(4, '0');
  const newPaid = Math.min(f.amountDue, Number(f.amountPaid || 0) + amt);
  const newStatus = newPaid + 0.01 >= f.amountDue ? 'PAID' : 'PARTIAL';
  const batch = writeBatch(db);
  batch.set(doc(userCol('fee_payments')), {
    feeId, studentId: f.studentId, studentCode: f.studentCode, studentName: f.studentName,
    className: f.className, feeMonth: f.feeMonth, receiptNo, amount: amt,
    paymentMode: document.getElementById('pyMode').value,
    paymentDate: document.getElementById('pyDate').value,
    confirmedBy: STATE.profile.fullName || STATE.user.email,
    referenceNo: document.getElementById('pyRef').value.trim(),
    notes: '', createdAt: new Date().toISOString()
  });
  batch.update(userDoc('fees', feeId), { amountPaid: newPaid, status: newStatus });
  await batch.commit();
  closeModal();
  toast('Payment saved! Receipt: ' + receiptNo);
};

window.openReceiptModal = (feeId) => {
  const f = STATE.fees.find((x) => x.id === feeId);
  if (!f) return;
  const bal = Math.max(0, f.amountDue - f.amountPaid);
  const pays = STATE.payments.filter((p) => p.feeId === feeId);
  showModal(`<div class="receipt-box">
    <div class="receipt-hdr">
      <div><h2 style="margin:0;font-size:19px;">${esc(STATE.settings.instituteName)}</h2>
        <div style="font-size:12px;color:#dbeafe">${esc(STATE.settings.address)} | ${esc(STATE.settings.phone)}</div></div>
      <div style="background:#fff;color:#1565c0;padding:5px 10px;border-radius:6px;font-weight:800;font-size:12px;">FEE RECEIPT</div>
    </div>
    <div class="receipt-body">
      <div class="receipt-grid">
        <div><b>Student:</b> ${esc(f.studentName)} (${esc(f.studentCode)})</div><div><b>Class:</b> ${esc(f.className)}</div>
        <div><b>Parent:</b> ${esc(f.parentName)}</div><div><b>Mobile:</b> ${esc(dispPhone(f.mobile))}</div>
        <div><b>Period:</b> ${esc(feePeriodText(f))}</div><div><b>Duration:</b> ${esc(feeDuration(f))}</div>
        <div><b>Due Date:</b> ${esc(f.dueDate || '-')}</div><div><b>Status:</b> ${statusBadge(f.status)}</div>
      </div>
      <table><thead><tr><th>Particulars</th><th style="text-align:right">Amount</th></tr></thead><tbody>
        <tr><td>Tuition Fee (${esc(feePeriodText(f))} - ${esc(feeDuration(f))})</td><td style="text-align:right">${money(f.amountDue)}</td></tr>
        <tr><td>Total Paid</td><td style="text-align:right;color:#16a34a;font-weight:700">${money(f.amountPaid)}</td></tr>
        <tr style="background:#ebf3fd"><td><b>Balance Due</b></td><td style="text-align:right;color:${bal > 0 ? '#dc2626' : '#16a34a'};font-weight:800">${money(bal)}</td></tr>
      </tbody></table>
      ${pays.length ? `<div style="margin-top:10px;font-size:12px;"><b>Payment History:</b> ${pays.map((p) => `${esc(p.receiptNo)} (${esc(p.paymentDate)}, ${esc(p.paymentMode)}: ${money(p.amount)})`).join(' • ')}</div>` : ''}
      <div class="qr-row">
        <div id="rcpQr" style="padding:6px;background:#fff;border:1px solid #d6e1f0;border-radius:6px;"></div>
        <div style="flex:1;font-size:12.5px;color:#334155;">
          <b>Scan &amp; Pay via UPI</b><br>UPI ID: <b style="color:#1565c0">${esc(STATE.settings.upiId)}</b><br>
          Payee: ${esc(STATE.settings.upiPayeeName || STATE.settings.instituteName)}<br>
          Scan using PhonePe, Google Pay, Paytm, or BHIM.
        </div>
      </div>
      <div style="text-align:center;font-size:11.5px;color:#64748b;margin-top:12px;border-top:1px solid #e6eef8;padding-top:8px;">
        ${esc(getReceiptFooterText())}
      </div>
    </div>
  </div>
  <div class="row no-print" style="justify-content:flex-end;margin-top:12px;">
    <button class="btn btn-outline" onclick="closeModal()">Close</button>
    <button class="btn" onclick="window.print()">Print / Save PDF</button>
  </div>`);
  if (window.QRCode) {
    new QRCode(document.getElementById('rcpQr'), {
      text: buildUpiUri(bal > 0 ? bal : 0, `Fee ${f.studentCode} ${f.feeMonth}`),
      width: 112, height: 112
    });
  }
};

window.exportFeesCsv = () => downloadCsv(`fees_${todayIso()}.csv`,
  ['Student ID','Student','Class','Month','Period','Duration','Total','Paid','Balance','Due Date','Status'],
  STATE.fees.map((f) => [f.studentCode, f.studentName, f.className, f.feeMonth, feePeriodText(f), feeDuration(f), f.amountDue, f.amountPaid, Math.max(0, f.amountDue - f.amountPaid), f.dueDate, f.status]));
window.exportPaymentsCsv = () => downloadCsv(`fee_payments_${todayIso()}.csv`,
  ['Receipt No','Date','Student ID','Student','Class','Month','Mode','Confirmed By','Amount'],
  STATE.payments.map((p) => [p.receiptNo, p.paymentDate, p.studentCode, p.studentName, p.className, p.feeMonth, p.paymentMode, p.confirmedBy, p.amount]));

// ---------- 5. ATTENDANCE (Green P / Red A + 1-31 Register) ----------
function getMarkStudents() {
  return STATE.students.filter((s) => s.active !== false && (STATE.attClassFilter === 'ALL' || s.classId === STATE.attClassFilter))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}
function ensureAttDraft() {
  const map = {};
  STATE.attendance.filter((a) => a.attendanceDate === STATE.attDate).forEach((a) => { map[a.studentId] = a; });
  getMarkStudents().forEach((s) => {
    if (!STATE.attDraft[s.id]) {
      STATE.attDraft[s.id] = { status: map[s.id]?.status || 'PRESENT', remarks: map[s.id]?.remarks || '' };
    }
  });
}
function renderAttendance() {
  const sub = STATE.attSubTab;
  let body = '';
  if (sub === 'mark') {
    ensureAttDraft();
    const list = getMarkStudents();
    const pCnt = list.filter((s) => (STATE.attDraft[s.id]?.status || 'PRESENT') === 'PRESENT').length;
    const aCnt = list.length - pCnt;
    body = `<div class="card">
      <div class="row">
        <input type="date" value="${esc(STATE.attDate)}" onchange="STATE.attDate=this.value;STATE.attDraft={};renderCurrent()">
        <select onchange="STATE.attClassFilter=this.value;STATE.attDraft={};renderCurrent()">
          <option value="ALL">All Classes</option>
          ${STATE.classes.map((c) => `<option value="${esc(c.id)}" ${STATE.attClassFilter === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select>
        <button class="btn btn-outline btn-sm" onclick="markAllDraft('PRESENT')">All Present</button>
        <button class="btn btn-outline btn-sm" onclick="markAllDraft('ABSENT')">All Absent</button>
        <button class="btn btn-green btn-sm" onclick="saveAttendance()">Save Attendance</button>
        <b style="color:#0d47a1;font-size:13px;">Present: ${pCnt} | Absent: ${aCnt}</b>
      </div>
    </div>
    <div class="card" style="padding:0;overflow:hidden;">
      ${list.length ? list.map((s) => {
        const d = STATE.attDraft[s.id] || { status: 'PRESENT', remarks: '' };
        const isAbs = d.status === 'ABSENT';
        const absMsg = buildAttMsg(s, STATE.attDate, 'ABSENT', STATE.alertLang);
        return `<div class="att-row">
          <div><b>${esc(s.name)}</b> <span class="muted">(${esc(s.studentCode)} • ${esc(s.className)})</span></div>
          <div class="att-btns">
            <button class="att-p ${!isAbs ? 'sel' : ''}" onclick="setDraftAtt('${esc(s.id)}','PRESENT')">P - Present</button>
            <button class="att-a ${isAbs ? 'sel' : ''}" onclick="setDraftAtt('${esc(s.id)}','ABSENT')">A - Absent</button>
            ${isAbs ? `<button class="btn btn-amber btn-sm" onclick="quickAbsentAlert('${esc(s.id)}','WA')">WA Alert</button>
            <button class="btn btn-sm" onclick="quickAbsentAlert('${esc(s.id)}','SMS')">SMS Alert</button>` : ''}
          </div>
        </div>`;
      }).join('') : '<div class="muted" style="padding:16px;">No students in this class.</div>'}
    </div>`;
  } else {
    const ym = STATE.attReportMonth;
    const days = daysInYm(ym);
    const students = STATE.students.filter((s) => s.active !== false && (STATE.attReportClass === 'ALL' || s.classId === STATE.attReportClass));
    const dayMap = {};
    STATE.attendance.filter((a) => String(a.attendanceDate || '').startsWith(ym)).forEach((a) => {
      dayMap[a.studentId] = dayMap[a.studentId] || {};
      dayMap[a.studentId][Number(a.attendanceDate.slice(8, 10))] = a.status === 'ABSENT' ? 'A' : 'P';
    });
    const isReg = STATE.attReportView === 'register';
    const headers = isReg
      ? ['Student ID', 'Student Name', 'Class', ...Array.from({ length: days }, (_, i) => String(i + 1).padStart(2, '0')), 'P', 'A', 'Marked', '%', 'Status']
      : ['Student ID', 'Student Name', 'Class', 'Present Days', 'Absent Days', 'Total Days', 'Attendance %', 'Status'];
    const rows = students.map((s) => {
      const dm = dayMap[s.id] || {};
      let p = 0, a = 0;
      const dCells = [];
      for (let d = 1; d <= days; d++) {
        const m = dm[d] || '-';
        if (m === 'P') p++; else if (m === 'A') a++;
        dCells.push(m);
      }
      const tot = p + a;
      const pct = tot ? ((p * 100) / tot) : 0;
      const st = tot === 0 ? 'No Data' : pct >= 75 ? 'Good (>=75%)' : pct >= 50 ? 'Average (50-74%)' : 'Low (<50%)';
      return isReg ? [s.studentCode, s.name, s.className, ...dCells, p, a, tot, pct.toFixed(2) + '%', st]
        : [s.studentCode, s.name, s.className, p, a, tot, pct.toFixed(2) + '%', st];
    });
    window.__lastAttExport = { headers, rows, ym };

    body = `<div class="card">
      <div class="row">
        <input type="month" value="${esc(ym)}" onchange="STATE.attReportMonth=this.value;renderCurrent()">
        <select onchange="STATE.attReportClass=this.value;renderCurrent()"><option value="ALL">All Classes</option>
          ${STATE.classes.map((c) => `<option value="${esc(c.id)}" ${STATE.attReportClass === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select>
        <select onchange="STATE.attReportView=this.value;renderCurrent()">
          <option value="register" ${isReg ? 'selected' : ''}>Day-by-Day Register (1-${days})</option>
          <option value="summary" ${!isReg ? 'selected' : ''}>Summary Report</option>
        </select>
        <button class="btn btn-outline btn-sm" onclick="downloadCsv('attendance_${ym}.csv',window.__lastAttExport.headers,window.__lastAttExport.rows)">Export Excel/Calc (CSV)</button>
      </div>
    </div>
    <div class="card"><div class="tbl-wrap"><table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>
      ${rows.length ? rows.map((r) => `<tr>${r.map((cell) => {
        const style = cell === 'P' ? 'color:#16a34a;font-weight:700' : cell === 'A' ? 'color:#dc2626;font-weight:700' : '';
        return `<td style="${style}">${esc(cell)}</td>`;
      }).join('')}</tr>`).join('') : `<tr><td colspan="${headers.length}" class="muted">No attendance records yet.</td></tr>`}
    </tbody></table></div></div>`;
  }
  return `<div class="subtabs">
    <button class="subtab ${sub === 'mark' ? 'active' : ''}" onclick="STATE.attSubTab='mark';renderCurrent()">Mark Daily Attendance</button>
    <button class="subtab ${sub === 'report' ? 'active' : ''}" onclick="STATE.attSubTab='report';renderCurrent()">Monthly Register (1–31)</button>
  </div>${body}`;
}
window.setDraftAtt = (sid, st) => { STATE.attDraft[sid] = { status: st, remarks: '' }; renderCurrent(); };
window.quickAbsentAlert = (sid, channel) => {
  const s = STATE.students.find((x) => x.id === sid);
  if (!s) return;
  const msg = buildAttMsg(s, STATE.attDate, 'ABSENT', STATE.alertLang);
  STATE.alertStudentId = sid;
  STATE.alertCategory = 'ATTENDANCE';
  STATE.alertRefKey = 'ATT:' + STATE.attDate;
  STATE.alertPreview = msg;
  STATE.alertSubTab = 'compose';
  // If student has 2 numbers, let teacher pick which number right in modal!
  if (s.mobile2) {
    showModal(`<h3>Absent Alert — ${esc(s.name)}</h3>
      <div class="muted" style="margin-bottom:8px;">Parent ke kis number par <b>${channel}</b> bhejna hai?</div>
      <div class="row" style="margin-bottom:10px;">
        <button class="btn ${channel === 'WA' ? 'btn-green' : ''} btn-sm" onclick="dispatchQuickAbsent('${esc(sid)}','${esc(dispPhone(s.mobile))}','${channel}')">${channel} → Number 1 (${esc(dispPhone(s.mobile))})</button>
        <button class="btn ${channel === 'WA' ? 'btn-green' : ''} btn-sm" onclick="dispatchQuickAbsent('${esc(sid)}','${esc(dispPhone(s.mobile2))}','${channel}')">${channel} → Number 2 (${esc(dispPhone(s.mobile2))})</button>
      </div>
      <textarea rows="6" readonly style="width:100%">${esc(msg)}</textarea>
      <div class="row" style="justify-content:flex-end;margin-top:10px;"><button class="btn btn-outline btn-sm" onclick="closeModal()">Close</button></div>`);
    return;
  }
  dispatchQuickAbsent(sid, dispPhone(s.mobile), channel);
};
window.dispatchQuickAbsent = async (sid, mob, channel) => {
  const s = STATE.students.find((x) => x.id === sid);
  if (!s || !validPhone(mob)) return toast('Valid mobile number nahi mila.');
  if (s.parentConsent === false) return toast('Blocked: Parent opted out of alerts.');
  const msg = buildAttMsg(s, STATE.attDate, 'ABSENT', STATE.alertLang);
  closeModal();
  if (channel === 'WA') {
    window.open(waUrl(mob, msg), '_blank');
  } else {
    window.location.href = smsUrl(mob, msg);
  }
  await addDoc(userCol('notifications'), {
    studentId: s.id, studentCode: s.studentCode || '-', studentName: s.name || '',
    mobile: dispPhone(mob), channel: channel === 'WA' ? 'WHATSAPP' : 'SMS',
    category: 'ATTENDANCE', referenceKey: 'ATT:' + STATE.attDate,
    messageText: msg,
    status: channel === 'WA' ? 'OPENED_FOR_REVIEW' : 'OPENED_IN_SMS_APP',
    consentVerified: true, sentAt: new Date().toISOString()
  });
  toast(`${channel === 'WA' ? 'WhatsApp' : 'SMS App'} opened with absent notice!`);
};
window.markAllDraft = (st) => { getMarkStudents().forEach((s) => { STATE.attDraft[s.id] = { status: st, remarks: '' }; }); renderCurrent(); };
window.saveAttendance = async () => {
  const list = getMarkStudents();
  if (!list.length) return toast('No students to mark.');
  const batch = writeBatch(db);
  list.forEach((s) => {
    const docId = `${s.id}__${STATE.attDate}`;
    const prev = STATE.attendance.find((a) => a.id === docId);
    const st = STATE.attDraft[s.id]?.status || 'PRESENT';
    batch.set(userDoc('attendance', docId), {
      studentId: s.id, studentCode: s.studentCode, studentName: s.name, className: s.className,
      attendanceDate: STATE.attDate, status: st, remarks: '',
      createdAt: prev?.createdAt || new Date().toISOString()
    });
  });
  await batch.commit();
  toast(`Attendance saved for ${STATE.attDate}!`);
};

// ---------- 6. OFFLINE EXAMS & RESULTS ----------
function renderExams() {
  const exams = [...STATE.exams].sort((a, b) => String(b.examDate).localeCompare(String(a.examDate)));
  if (!STATE.examSelectedId && exams.length) STATE.examSelectedId = exams[0].id;
  const sel = exams.find((x) => x.id === STATE.examSelectedId);
  const res = sel ? STATE.results.filter((r) => r.examId === sel.id).sort((a, b) => b.percentage - a.percentage) : [];

  return `
    <div class="card"><div class="row" style="justify-content:space-between;">
      <div><h3 style="margin:0">Offline Quizzes &amp; Examinations</h3><div class="muted">Offline test lekar marks yahan enter karein — percentage &amp; category auto-calculate hote hain.</div></div>
      <button class="btn btn-sm" onclick="openExamModal()">+ Create Test / Quiz</button>
    </div>
    <div class="tbl-wrap" style="margin-top:10px;"><table><thead><tr><th>Test Name</th><th>Subject</th><th>Class</th><th>Date</th><th>Max Marks</th><th>Actions</th></tr></thead><tbody>
      ${exams.length ? exams.map((ex) => `<tr style="${sel && sel.id === ex.id ? 'background:#dbeafe' : ''}">
        <td><b>${esc(ex.title)}</b></td><td>${esc(ex.subject)}</td><td>${esc(ex.className || 'All Classes')}</td>
        <td>${esc(ex.examDate)}</td><td>${ex.totalMarks}</td>
        <td><button class="btn btn-outline btn-sm" onclick="STATE.examSelectedId='${esc(ex.id)}';renderCurrent()">Results</button>
          <button class="btn btn-red btn-sm" onclick="deleteExam('${esc(ex.id)}')">Del</button></td></tr>`).join('')
        : '<tr><td colspan="6" class="muted">No tests created yet.</td></tr>'}
    </tbody></table></div></div>
    ${sel ? `<div class="card"><div class="row" style="justify-content:space-between;">
      <h3 style="margin:0">Results: ${esc(sel.title)} (${esc(sel.subject)}, Max: ${sel.totalMarks})</h3>
      <button class="btn btn-green btn-sm" onclick="openMarksModal('${esc(sel.id)}')">+ Add / Edit Marks</button>
    </div>
    <div class="tbl-wrap" style="margin-top:10px;"><table><thead><tr><th>Student</th><th>Class</th><th>Marks</th><th>%</th><th>Category</th><th>Alert</th></tr></thead><tbody>
      ${res.length ? res.map((r) => `<tr><td><b>${esc(r.studentName)}</b></td><td>${esc(r.className)}</td>
        <td>${r.marksObtained}/${r.totalMarks}</td><td>${Number(r.percentage).toFixed(2)}%</td>
        <td>${statusBadge(r.category)}</td><td><button class="btn btn-amber btn-sm" onclick="preloadResultAlert('${esc(r.id)}')">Notify</button></td></tr>`).join('')
        : '<tr><td colspan="6" class="muted">No marks entered yet. Click + Add / Edit Marks!</td></tr>'}
    </tbody></table></div></div>` : ''}`;
}
window.openExamModal = () => {
  showModal(`<h3>Create Offline Quiz / Test</h3>
    <form onsubmit="saveExam(event)">
      <div class="form-grid">
        <div class="field"><label>Test Name *</label><input id="exTitle" required placeholder="Weekly Unit Test 1"></div>
        <div class="field"><label>Subject *</label><input id="exSub" required placeholder="Mathematics"></div>
        <div class="field"><label>Class</label><select id="exCls"><option value="">All Classes</option>${STATE.classes.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></div>
        <div class="field"><label>Date *</label><input id="exDate" type="date" value="${todayIso()}" required></div>
        <div class="field"><label>Total Marks *</label><input id="exMax" type="number" min="1" value="100" required></div>
        <div class="field"><label>Notes</label><input id="exNotes"></div>
      </div>
      <div class="row" style="justify-content:flex-end;margin-top:14px;">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-green">Create Test</button>
      </div>
    </form>`);
};
window.saveExam = async (e) => {
  e.preventDefault();
  const cid = document.getElementById('exCls').value;
  const cls = STATE.classes.find((c) => c.id === cid);
  const ref = await addDoc(userCol('exams'), {
    title: document.getElementById('exTitle').value.trim(),
    subject: document.getElementById('exSub').value.trim(),
    classId: cid, className: cls ? cls.name : 'All Classes',
    examDate: document.getElementById('exDate').value,
    totalMarks: Number(document.getElementById('exMax').value || 100),
    notes: document.getElementById('exNotes').value.trim(),
    createdAt: new Date().toISOString()
  });
  STATE.examSelectedId = ref.id;
  closeModal();
  toast('Test created!');
};
window.deleteExam = async (id) => {
  if (!confirm('Delete test and its results?')) return;
  const batch = writeBatch(db);
  batch.delete(userDoc('exams', id));
  STATE.results.filter((r) => r.examId === id).forEach((r) => batch.delete(userDoc('results', r.id)));
  await batch.commit();
  if (STATE.examSelectedId === id) STATE.examSelectedId = null;
  toast('Test deleted.');
};
window.openMarksModal = (examId) => {
  const ex = STATE.exams.find((x) => x.id === examId);
  if (!ex) return;
  const list = STATE.students.filter((s) => s.active !== false && (!ex.classId || s.classId === ex.classId));
  if (!list.length) return toast('No students in this class.');
  showModal(`<h3>Enter Marks — ${esc(ex.title)}</h3>
    <form onsubmit="saveMarks(event,'${esc(examId)}')">
      <div class="field" style="margin-bottom:10px;"><label>Student *</label><select id="mkStu">
        ${list.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} (${esc(s.studentCode)})</option>`).join('')}
      </select></div>
      <div class="field" style="margin-bottom:10px;"><label>Marks Obtained (Max ${ex.totalMarks}) *</label>
        <input id="mkVal" type="number" step="0.5" min="0" max="${ex.totalMarks}" required></div>
      <div class="field" style="margin-bottom:14px;"><label>Remarks</label><input id="mkRem"></div>
      <div class="row" style="justify-content:flex-end;">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-green">Save Marks</button>
      </div>
    </form>`);
};
window.saveMarks = async (e, examId) => {
  e.preventDefault();
  const ex = STATE.exams.find((x) => x.id === examId);
  const stu = STATE.students.find((x) => x.id === document.getElementById('mkStu').value);
  const marks = Number(document.getElementById('mkVal').value);
  const pct = Math.round((marks * 10000) / ex.totalMarks) / 100;
  const docId = `${examId}__${stu.id}`;
  const prev = STATE.results.find((r) => r.id === docId);
  await setDoc(userDoc('results', docId), {
    examId, examTitle: ex.title, subject: ex.subject, examDate: ex.examDate, totalMarks: ex.totalMarks,
    studentId: stu.id, studentCode: stu.studentCode, studentName: stu.name, mobile: dispPhone(stu.mobile), mobile2: dispPhone(stu.mobile2 || ''),
    className: stu.className, marksObtained: marks, percentage: pct, category: classifyPerf(pct),
    remarks: document.getElementById('mkRem').value.trim(),
    createdAt: prev?.createdAt || new Date().toISOString()
  });
  closeModal();
  toast('Marks saved!');
};

// ---------- 7. PARENT ALERTS (Hindi Default, Names in English, By Jeevan Kr. Gupta) ----------
function renderAlerts() {
  if ((!STATE.alertStudentId || !STATE.students.some((s) => s.id === STATE.alertStudentId)) && STATE.students.length) {
    STATE.alertStudentId = STATE.students[0].id;
  }
  // Auto-populate preview when opening Parent Alerts tab for the first time
  if (!STATE.alertInitialized && !STATE.alertPreview && STATE.students.length) {
    STATE.alertInitialized = true;
    STATE.alertPreview = computeAlertMessageSilent();
  }
  const stu = STATE.students.find((s) => s.id === STATE.alertStudentId);
  return `
    <div class="subtabs">
      <button class="subtab ${STATE.alertSubTab === 'compose' ? 'active' : ''}" onclick="STATE.alertSubTab='compose';renderCurrent()">Compose &amp; Preview</button>
      <button class="subtab ${STATE.alertSubTab === 'history' ? 'active' : ''}" onclick="STATE.alertSubTab='history';renderCurrent()">Notification History</button>
    </div>
    ${STATE.alertSubTab === 'compose' ? `<div class="card">
      <div class="form-grid">
        <div class="field"><label>Student *</label><select onchange="STATE.alertStudentId=this.value;STATE.alertLastFeeId=null;STATE.alertLastResultId=null;autoBuildAlert()">
          ${STATE.students.map((s) => `<option value="${esc(s.id)}" ${STATE.alertStudentId === s.id ? 'selected' : ''}>${esc(s.name)} (${esc(s.studentCode)})</option>`).join('')}
        </select></div>
        <div class="field"><label>Message Type *</label><select onchange="STATE.alertCategory=this.value;autoBuildAlert()">
          ${['FEE_REMINDER','EXAM_RESULT','ATTENDANCE','GENERAL'].map((c) => `<option value="${c}" ${STATE.alertCategory === c ? 'selected' : ''}>${c}</option>`).join('')}
        </select></div>
        <div class="field"><label>Language *</label><select onchange="STATE.alertLang=this.value;autoBuildAlert()">
          <option value="HINDI" ${STATE.alertLang === 'HINDI' ? 'selected' : ''}>Hindi (Parent/Student Name in English)</option>
          <option value="ONLY_HINDI" ${STATE.alertLang === 'ONLY_HINDI' ? 'selected' : ''}>Only Hindi (Shuddh Hindi)</option>
          <option value="BOTH" ${STATE.alertLang === 'BOTH' ? 'selected' : ''}>Both (Hindi + English)</option>
          <option value="ENGLISH" ${STATE.alertLang === 'ENGLISH' ? 'selected' : ''}>English</option>
        </select></div>
        <div class="field"><label>Parent Mobile (pick 1 or 2, or edit)</label>
          <input id="alMobile" value="${esc(stu ? dispPhone(stu.mobile) : '')}">
          ${stu && stu.mobile2 ? `<div class="phone-choice">
            <button type="button" class="phone-chip" onclick="document.getElementById('alMobile').value='${esc(dispPhone(stu.mobile))}'">Papa / No.1: ${esc(dispPhone(stu.mobile))}</button>
            <button type="button" class="phone-chip" onclick="document.getElementById('alMobile').value='${esc(dispPhone(stu.mobile2))}'">Mummy / No.2: ${esc(dispPhone(stu.mobile2))}</button>
          </div>` : ''}
        </div>
        <div class="field field-full"><label>Live Message Preview (editable)</label>
          <textarea id="alMsg" rows="9" oninput="STATE.alertPreview=this.value">${esc(STATE.alertPreview)}</textarea>
        </div>
      </div>
      <div class="row" style="justify-content:space-between;margin-top:10px;">
        <button class="btn btn-outline btn-sm" onclick="autoBuildAlert()">Auto-Build Message</button>
        <div class="row" style="margin:0;">
          <button class="btn btn-outline btn-sm" onclick="navigator.clipboard?.writeText(document.getElementById('alMsg').value);toast('Copied!')">Copy</button>
          <button class="btn btn-sm" onclick="sendSmsAlert()">Open SMS App &amp; Log</button>
          <button class="btn btn-green btn-sm" onclick="sendWhatsAppAlert()">Open WhatsApp &amp; Log</button>
        </div>
      </div>
    </div>` : `<div class="card"><div class="tbl-wrap"><table>
      <thead><tr><th>Date/Time</th><th>Student</th><th>Mobile</th><th>Channel</th><th>Category</th><th>Status</th><th>Message</th></tr></thead><tbody>
      ${[...STATE.notifications].sort((a, b) => String(b.sentAt).localeCompare(String(a.sentAt))).map((n) =>
        `<tr><td>${esc((n.sentAt || '').slice(0, 16))}</td><td>${esc(n.studentName)}</td><td>${esc(n.mobile)}</td>
          <td>${esc(n.channel)}</td><td>${esc(n.category)}</td><td>${esc(n.status)}</td>
          <td style="max-width:260px">${esc((n.messageText || '').slice(0, 75))}...</td></tr>`
      ).join('') || '<tr><td colspan="7" class="muted">No notifications logged yet.</td></tr>'}
    </tbody></table></div></div>`}`;
}

function computeAlertMessageSilent() {
  const s = STATE.students.find((x) => x.id === STATE.alertStudentId);
  if (!s) return '';
  if (STATE.alertCategory === 'FEE_REMINDER') {
    const f = (STATE.alertLastFeeId && STATE.fees.find((x) => x.id === STATE.alertLastFeeId))
      || STATE.fees.find((x) => x.studentId === s.id && x.status !== 'PAID')
      || null;
    if (f) { STATE.alertRefKey = 'FEE:' + f.feeMonth; return buildFeeMsg(f, STATE.alertLang); }
    return buildGeneralMsg(s, STATE.alertLang);
  }
  if (STATE.alertCategory === 'EXAM_RESULT') {
    const r = (STATE.alertLastResultId && STATE.results.find((x) => x.id === STATE.alertLastResultId))
      || [...STATE.results].filter((x) => x.studentId === s.id).sort((a, b) => String(b.examDate).localeCompare(String(a.examDate)))[0]
      || null;
    if (r) { STATE.alertRefKey = 'EXAM:' + r.examId; return buildResultMsg(r, s.parentName, STATE.alertLang); }
    return buildGeneralMsg(s, STATE.alertLang);
  }
  if (STATE.alertCategory === 'ATTENDANCE') {
    STATE.alertRefKey = 'ATT:' + (STATE.attDate || todayIso());
    return buildAttMsg(s, STATE.attDate || todayIso(), 'ABSENT', STATE.alertLang);
  }
  STATE.alertRefKey = 'GEN:' + todayIso();
  return buildGeneralMsg(s, STATE.alertLang);
}

window.autoBuildAlert = () => {
  const s = STATE.students.find((x) => x.id === STATE.alertStudentId);
  if (!s) return toast('Pehle student select karein.');
  if (STATE.alertCategory === 'FEE_REMINDER') {
    const f = (STATE.alertLastFeeId && STATE.fees.find((x) => x.id === STATE.alertLastFeeId && x.studentId === s.id))
      || STATE.fees.find((x) => x.studentId === s.id && x.status !== 'PAID');
    if (!f) {
      STATE.alertPreview = '';
      renderCurrent();
      return toast(s.name + ' ki koi pending fee nahi mili.');
    }
    STATE.alertLastFeeId = f.id;
    STATE.alertPreview = buildFeeMsg(f, STATE.alertLang);
    STATE.alertRefKey = 'FEE:' + f.feeMonth;
  } else if (STATE.alertCategory === 'EXAM_RESULT') {
    const r = (STATE.alertLastResultId && STATE.results.find((x) => x.id === STATE.alertLastResultId && x.studentId === s.id))
      || [...STATE.results].filter((x) => x.studentId === s.id).sort((a, b) => String(b.examDate).localeCompare(String(a.examDate)))[0];
    if (!r) {
      STATE.alertPreview = '';
      renderCurrent();
      return toast(s.name + ' ka koi test result nahi mila.');
    }
    STATE.alertLastResultId = r.id;
    STATE.alertPreview = buildResultMsg(r, s.parentName, STATE.alertLang);
    STATE.alertRefKey = 'EXAM:' + r.examId;
  } else if (STATE.alertCategory === 'ATTENDANCE') {
    STATE.alertPreview = buildAttMsg(s, STATE.attDate || todayIso(), 'ABSENT', STATE.alertLang);
    STATE.alertRefKey = 'ATT:' + (STATE.attDate || todayIso());
  } else {
    STATE.alertPreview = buildGeneralMsg(s, STATE.alertLang);
    STATE.alertRefKey = 'GEN:' + todayIso();
  }
  renderCurrent();
};

window.preloadFeeAlert = (feeId) => {
  const f = STATE.fees.find((x) => x.id === feeId);
  if (!f) return;
  STATE.alertStudentId = f.studentId;
  STATE.alertLastFeeId = f.id;
  STATE.alertLastResultId = null;
  STATE.alertCategory = 'FEE_REMINDER';
  STATE.alertRefKey = 'FEE:' + f.feeMonth;
  STATE.alertPreview = buildFeeMsg(f, STATE.alertLang);
  STATE.alertSubTab = 'compose';
  navigate('alerts');
};
window.preloadResultAlert = (resId) => {
  const r = STATE.results.find((x) => x.id === resId);
  if (!r) return;
  const s = STATE.students.find((x) => x.id === r.studentId);
  STATE.alertStudentId = r.studentId;
  STATE.alertLastResultId = r.id;
  STATE.alertLastFeeId = null;
  STATE.alertCategory = 'EXAM_RESULT';
  STATE.alertRefKey = 'EXAM:' + r.examId;
  STATE.alertPreview = buildResultMsg(r, s?.parentName || 'Parent', STATE.alertLang);
  STATE.alertSubTab = 'compose';
  navigate('alerts');
};
window.sendWhatsAppAlert = async () => {
  const s = STATE.students.find((x) => x.id === STATE.alertStudentId);
  const mob = document.getElementById('alMobile').value.trim();
  const msg = document.getElementById('alMsg').value.trim();
  if (!validPhone(mob) || !msg) return toast('Valid mobile aur message zaroori hai.');
  if (s && s.parentConsent === false) return toast('Blocked: Parent opted out of alerts.');
  window.open(waUrl(mob, msg), '_blank');
  await addDoc(userCol('notifications'), {
    studentId: s?.id || '', studentCode: s?.studentCode || '-', studentName: s?.name || 'Parent',
    mobile: dispPhone(mob), channel: 'WHATSAPP', category: STATE.alertCategory,
    referenceKey: STATE.alertRefKey || '', messageText: msg,
    status: 'OPENED_FOR_REVIEW', consentVerified: true, sentAt: new Date().toISOString()
  });
  toast('WhatsApp opened & logged!');
};
window.sendSmsAlert = async () => {
  const s = STATE.students.find((x) => x.id === STATE.alertStudentId);
  const mob = document.getElementById('alMobile').value.trim();
  const msg = document.getElementById('alMsg').value.trim();
  if (!validPhone(mob) || !msg) return toast('Valid mobile aur message zaroori hai.');
  if (s && s.parentConsent === false) return toast('Blocked: Parent opted out of alerts.');
  window.location.href = smsUrl(mob, msg);
  await addDoc(userCol('notifications'), {
    studentId: s?.id || '', studentCode: s?.studentCode || '-', studentName: s?.name || 'Parent',
    mobile: dispPhone(mob), channel: 'SMS', category: STATE.alertCategory,
    referenceKey: STATE.alertRefKey || '', messageText: msg,
    status: 'OPENED_IN_SMS_APP', consentVerified: true, sentAt: new Date().toISOString()
  });
  toast('SMS app opened & logged!');
};

// ---------- 4B. CLASS-WISE FULL FEE HISTORY (Month-by-Month up to Present Month) ----------
function renderClassFeeHistoryBlock() {
  const curMonth = currentYm();
  const selClass = STATE.classFeeClassId || 'ALL';
  const students = STATE.students
    .filter((s) => s.active !== false && (selClass === 'ALL' || s.classId === selClass))
    .sort((a, b) => String(a.className || '').localeCompare(String(b.className || '')) || String(a.name || '').localeCompare(String(b.name || '')));

  // Collect all monthly YYYY-MM columns present (up to current month)
  const monthSet = new Set([curMonth]);
  STATE.fees.forEach((f) => {
    if (f.feeMonth && /^\d{4}-\d{2}$/.test(f.feeMonth) && f.feeMonth <= curMonth) {
      monthSet.add(f.feeMonth);
    }
  });
  const months = [...monthSet].sort();

  const feeByStuMonth = {};
  const extraPendingByStu = {};
  const extraPaidByStu = {};
  STATE.fees.forEach((f) => {
    if (f.feeMonth && /^\d{4}-\d{2}$/.test(f.feeMonth)) {
      feeByStuMonth[`${f.studentId}__${f.feeMonth}`] = f;
    } else {
      extraPaidByStu[f.studentId] = (extraPaidByStu[f.studentId] || 0) + Number(f.amountPaid || 0);
      extraPendingByStu[f.studentId] = (extraPendingByStu[f.studentId] || 0) + Math.max(0, Number(f.amountDue || 0) - Number(f.amountPaid || 0));
    }
  });

  const headers = ['Student ID', 'Student', 'Class', ...months, 'Total Paid', 'Total Pending'];
  let grandPaid = 0, grandPending = 0;
  const exportRows = [];
  const tbodyRows = students.map((s) => {
    let sPaid = extraPaidByStu[s.id] || 0;
    let sPend = extraPendingByStu[s.id] || 0;
    const csvCells = [];
    const htmlCells = months.map((m) => {
      const f = feeByStuMonth[`${s.id}__${m}`];
      if (!f) { csvCells.push('-'); return '<td class="muted">-</td>'; }
      const paid = Number(f.amountPaid || 0);
      const due = Number(f.amountDue || 0);
      const bal = Math.max(0, due - paid);
      sPaid += paid;
      sPend += bal;
      const fullPeriod = feePeriodText(f);
      const compactRange = (f.periodStart && f.periodEnd)
        ? `${fmtDayMonthShort(f.periodStart)}–${fmtDayMonthShort(f.periodEnd)}`
        : fullPeriod;
      if (f.status === 'PAID') {
        csvCells.push(`PAID ${paid} (${fullPeriod})`);
        return `<td title="${esc(fullPeriod)}" style="color:#16a34a;font-weight:700;white-space:nowrap">Paid ₹${paid}<br><span class="muted" style="font-weight:500;font-size:10.5px">${esc(compactRange)}</span></td>`;
      } else if (f.status === 'PARTIAL') {
        csvCells.push(`PART ${paid}/${due} (${fullPeriod})`);
        return `<td title="${esc(fullPeriod)}" style="color:#d97706;font-weight:700;white-space:nowrap">₹${paid}/${due}<br><span class="muted" style="font-weight:500;font-size:10.5px">${esc(compactRange)}</span></td>`;
      } else {
        csvCells.push(`DUE ${bal} (${fullPeriod})`);
        return `<td title="${esc(fullPeriod)}" style="color:#dc2626;font-weight:700;white-space:nowrap">Due ₹${bal}<br><span class="muted" style="font-weight:500;font-size:10.5px">${esc(compactRange)}</span></td>`;
      }
    }).join('');
    grandPaid += sPaid;
    grandPending += sPend;
    exportRows.push([s.studentCode, s.name, s.className, ...csvCells, sPaid, sPend]);
    return `<tr><td><b>${esc(s.studentCode)}</b></td><td>${esc(s.name)}</td><td>${esc(s.className)}</td>${htmlCells}
      <td style="color:#16a34a;font-weight:800;white-space:nowrap">${money(sPaid)}</td>
      <td style="color:${sPend > 0 ? '#dc2626' : '#16a34a'};font-weight:800;white-space:nowrap">${money(sPend)}</td></tr>`;
  }).join('');
  window.__classFeeExport = { headers, rows: exportRows, name: `class_fee_history_${selClass}_${todayIso()}.csv` };

  return `<div class="card">
    <div class="row">
      <select onchange="STATE.classFeeClassId=this.value;renderCurrent()">
        <option value="ALL">All Classes</option>
        ${STATE.classes.map((c) => `<option value="${esc(c.id)}" ${selClass === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
      </select>
      <button class="btn btn-outline btn-sm" onclick="downloadCsv(window.__classFeeExport.name,window.__classFeeExport.headers,window.__classFeeExport.rows)">Export Excel/Calc (CSV)</button>
      <button class="btn btn-sm" onclick="window.print()">Print / PDF</button>
    </div>
    <div style="font-weight:700;color:#0d47a1;margin-top:6px;">
      Students: ${students.length} &nbsp;|&nbsp; Total Paid: <span style="color:#16a34a">${money(grandPaid)}</span> &nbsp;|&nbsp; Total Pending (till ${curMonth}): <span style="color:#dc2626">${money(grandPending)}</span>
    </div>
  </div>
  <div class="card"><div class="tbl-wrap"><table>
    <thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${tbodyRows || `<tr><td colspan="${headers.length}" class="muted">No students in this class.</td></tr>`}</tbody>
  </table></div></div>`;
}

// ---------- 8. REPORTS (Month-Wise + Daily Collection + Class Fee History) ----------
function renderReports() {
  const ym = STATE.reportMonth;
  let headers = [], rows = [], summary = '', bodyHtml = '';
  if (STATE.reportType === 'month_collection') {
    const mMap = {};
    STATE.payments.forEach((p) => {
      const m = String(p.paymentDate || '').slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(m)) return;
      if (!mMap[m]) mMap[m] = { cnt: 0, cash: 0, other: 0, total: 0 };
      mMap[m].cnt++;
      const amt = Number(p.amount || 0);
      if (String(p.paymentMode).toLowerCase() === 'cash') mMap[m].cash += amt;
      else mMap[m].other += amt;
      mMap[m].total += amt;
    });
    const mKeys = Object.keys(mMap).sort().reverse();
    let tCnt = 0, tCash = 0, tOther = 0, tAll = 0;
    headers = ['Month', 'Payments Count', 'Cash Received', 'UPI / Other', 'Total Collection', 'Details'];
    rows = mKeys.map((m) => {
      const x = mMap[m];
      tCnt += x.cnt; tCash += x.cash; tOther += x.other; tAll += x.total;
      return [m, x.cnt, money(x.cash), money(x.other), money(x.total), ''];
    });
    summary = `Total Months: ${mKeys.length} | Payments: ${tCnt} | Cash: ${money(tCash)} | UPI/Other: ${money(tOther)} | Grand Total: ${money(tAll)}`;
    bodyHtml = mKeys.length
      ? mKeys.map((m) => {
          const x = mMap[m];
          return `<tr><td><b>${esc(m)}</b></td><td>${x.cnt}</td><td>${money(x.cash)}</td><td>${money(x.other)}</td>
            <td style="color:#16a34a;font-weight:800">${money(x.total)}</td>
            <td><button class="btn btn-outline btn-sm" onclick="STATE.reportType='daily_collection';STATE.reportMonth='${m}';renderCurrent()">View Days →</button></td></tr>`;
        }).join('')
      : `<tr><td colspan="6" class="muted">No payment history yet.</td></tr>`;
  } else if (STATE.reportType === 'daily_collection') {
    headers = ['Date', 'Payments Count', 'Cash Received', 'UPI / Other', 'Total Collection'];
    const days = daysInYm(ym);
    let tCnt = 0, tCash = 0, tOther = 0, tAll = 0;
    for (let d = 1; d <= days; d++) {
      const dt = `${ym}-${String(d).padStart(2, '0')}`;
      const ps = STATE.payments.filter((p) => p.paymentDate === dt);
      const cash = ps.filter((p) => String(p.paymentMode).toLowerCase() === 'cash').reduce((s, p) => s + Number(p.amount || 0), 0);
      const other = ps.filter((p) => String(p.paymentMode).toLowerCase() !== 'cash').reduce((s, p) => s + Number(p.amount || 0), 0);
      const tot = cash + other;
      tCnt += ps.length; tCash += cash; tOther += other; tAll += tot;
      rows.push([dt, ps.length, money(cash), money(other), money(tot)]);
    }
    summary = `Month: ${ym} | Payments: ${tCnt} | Cash: ${money(tCash)} | UPI/Other: ${money(tOther)} | Total: ${money(tAll)}`;
    bodyHtml = rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('');
  } else if (STATE.reportType === 'class_fee_history') {
    return `<div class="card">
      <div class="row">
        <select onchange="STATE.reportType=this.value;renderCurrent()">
          <option value="month_collection">Month-Wise Collection History</option>
          <option value="daily_collection">Daily Collection Report (Day-wise)</option>
          <option value="class_fee_history" selected>Class-Wise Fee History</option>
          <option value="pending_fees">Pending Fee Dues Report</option>
          <option value="students">Active Student Directory</option>
        </select>
      </div>
    </div>${renderClassFeeHistoryBlock()}`;
  } else if (STATE.reportType === 'pending_fees') {
    headers = ['Student ID', 'Student', 'Parent', 'Mobile', 'Class', 'Period', 'Total', 'Paid', 'Balance', 'Status'];
    const list = STATE.fees.filter((f) => f.status !== 'PAID');
    const balSum = list.reduce((s, f) => s + Math.max(0, f.amountDue - f.amountPaid), 0);
    rows = list.map((f) => [f.studentCode, f.studentName, f.parentName, dispPhone(f.mobile), f.className, feePeriodText(f), money(f.amountDue), money(f.amountPaid), money(Math.max(0, f.amountDue - f.amountPaid)), f.status]);
    summary = `Pending Records: ${list.length} | Total Pending: ${money(balSum)}`;
    bodyHtml = rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('');
  } else {
    headers = ['Student ID', 'Name', 'Parent', 'Mobile 1', 'Mobile 2', 'Class', 'Admission Date', 'Monthly Fee', 'Address'];
    rows = STATE.students.map((s) => [s.studentCode, s.name, s.parentName, dispPhone(s.mobile), dispPhone(s.mobile2 || ''), s.className, s.admissionDate, money(s.monthlyFee), s.address || '']);
    summary = `Total Students: ${rows.length}`;
    bodyHtml = rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('');
  }
  window.__lastReport = { headers: headers.filter((h) => h !== 'Details'), rows: rows.map((r) => r.slice(0, headers.filter((h) => h !== 'Details').length)), name: STATE.reportType + '_' + ym };
  return `
    <div class="card">
      <div class="row">
        <select onchange="STATE.reportType=this.value;renderCurrent()">
          <option value="month_collection" ${STATE.reportType === 'month_collection' ? 'selected' : ''}>Month-Wise Collection History</option>
          <option value="daily_collection" ${STATE.reportType === 'daily_collection' ? 'selected' : ''}>Daily Collection Report (Day-wise)</option>
          <option value="class_fee_history" ${STATE.reportType === 'class_fee_history' ? 'selected' : ''}>Class-Wise Fee History</option>
          <option value="pending_fees" ${STATE.reportType === 'pending_fees' ? 'selected' : ''}>Pending Fee Dues Report</option>
          <option value="students" ${STATE.reportType === 'students' ? 'selected' : ''}>Active Student Directory</option>
        </select>
        ${STATE.reportType === 'daily_collection' ? `<input type="month" value="${esc(ym)}" onchange="STATE.reportMonth=this.value;renderCurrent()">` : ''}
        <button class="btn btn-outline btn-sm" onclick="downloadCsv(window.__lastReport.name+'.csv',window.__lastReport.headers,window.__lastReport.rows)">Export Excel/Calc (CSV)</button>
        <button class="btn btn-sm" onclick="window.print()">Print / PDF</button>
      </div>
      <div class="row" style="margin-top:6px;">
        <button class="btn btn-sm ${STATE.reportType === 'month_collection' ? '' : 'btn-outline'}" onclick="STATE.reportType='month_collection';renderCurrent()">Month-Wise History</button>
        <button class="btn btn-sm ${STATE.reportType === 'daily_collection' ? '' : 'btn-outline'}" onclick="STATE.reportType='daily_collection';renderCurrent()">Day-Wise Collection</button>
        <button class="btn btn-sm ${STATE.reportType === 'class_fee_history' ? '' : 'btn-outline'}" onclick="STATE.reportType='class_fee_history';renderCurrent()">Class-Wise Fee Report</button>
      </div>
      <div style="font-weight:700;color:#0d47a1;margin-top:6px;">${esc(summary)}</div>
    </div>
    <div class="card"><div class="tbl-wrap"><table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>
      ${bodyHtml}
    </tbody></table></div></div>`;
}

// ---------- 9. SETTINGS & BACKUP ----------
function renderSettings() {
  const s = STATE.settings;
  return `
    <div class="card">
      <h3>Institute, UPI QR &amp; Performance Settings</h3>
      <form onsubmit="saveSettings(event)">
        <div class="form-grid">
          <div class="field"><label>Institute / Coaching Name</label><input id="setName" value="${esc(s.instituteName)}"></div>
          <div class="field"><label>Owner / Teacher Name (Alerts &amp; Receipts)</label><input id="setOwner" value="${esc(getOwnerName())}"></div>
          <div class="field"><label>Address</label><input id="setAddr" value="${esc(s.address)}"></div>
          <div class="field"><label>Phone</label><input id="setPhone" value="${esc(s.phone)}"></div>
          <div class="field"><label>Email</label><input id="setEmail" value="${esc(s.email || '')}"></div>
          <div class="field"><label>UPI ID (Auto QR Code)</label><input id="setUpi" value="${esc(s.upiId)}"></div>
          <div class="field"><label>UPI Payee Name</label><input id="setPayee" value="${esc(s.upiPayeeName)}"></div>
          <div class="field"><label>Good Perf. Min %</label><input id="setGood" type="number" value="${s.goodThreshold}"></div>
          <div class="field"><label>Satisfactory Min %</label><input id="setSat" type="number" value="${s.satisfactoryThreshold}"></div>
          <div class="field"><label>Monthly Fee Due Day (1–28)</label><input id="setDueDay" type="number" min="1" max="28" value="${s.feeDueDay}"></div>
          <div class="field"><label>Reminder Cooldown (days)</label><input id="setCool" type="number" min="0" value="${s.reminderCooldownDays}"></div>
          <div class="field field-full"><label>Receipt Footer</label><input id="setFooter" value="${esc(getReceiptFooterText())}"></div>
        </div>
        <div class="row" style="justify-content:flex-end;margin-top:12px;">
          <button type="button" class="btn btn-outline btn-sm" onclick="previewSettingsQr()">Preview UPI QR</button>
          <button type="submit" class="btn btn-green">Save All Settings</button>
        </div>
      </form>
    </div>
    <div class="card">
      <h3>Cloud Account Backup &amp; Support</h3>
      <div class="muted" style="margin-bottom:10px;">Account: <b>${esc(STATE.user.email)}</b> &nbsp;|&nbsp; All data is automatically backed up in Google Firebase Cloud (24×7 synced &amp; offline cached).<br>Need help? Contact Support: <a href="mailto:scmsbihar.support@gmail.com?subject=SCMS-Bihar%20Support" style="color:#1565c0;font-weight:700;text-decoration:none;">scmsbihar.support@gmail.com</a></div>
      <div class="row">
        <button class="btn btn-sm" onclick="exportFullBackup()">Download Full JSON Backup</button>
        <a class="btn btn-outline btn-sm" href="mailto:scmsbihar.support@gmail.com?subject=SCMS-Bihar%20Support">Email Support</a>
        <button class="btn btn-outline btn-sm" onclick="openDevInfo()">Developer Info</button>
      </div>
    </div>`;
}
window.saveSettings = async (e) => {
  e.preventDefault();
  const data = {
    instituteName: document.getElementById('setName').value.trim(),
    ownerName: document.getElementById('setOwner').value.trim(),
    address: document.getElementById('setAddr').value.trim(),
    phone: document.getElementById('setPhone').value.trim(),
    email: document.getElementById('setEmail').value.trim(),
    upiId: document.getElementById('setUpi').value.trim(),
    upiPayeeName: document.getElementById('setPayee').value.trim(),
    goodThreshold: Number(document.getElementById('setGood').value || 60),
    satisfactoryThreshold: Number(document.getElementById('setSat').value || 35),
    feeDueDay: Math.min(28, Math.max(1, Number(document.getElementById('setDueDay').value || 10))),
    reminderCooldownDays: Number(document.getElementById('setCool').value || 3),
    receiptFooter: document.getElementById('setFooter').value.trim()
  };
  await setDoc(doc(db, 'users', STATE.user.uid, 'settings', 'main'), data, { merge: true });
  toast('Settings saved to Cloud!');
};
window.previewSettingsQr = () => {
  showModal(`<h3>UPI QR Code Preview</h3>
    <div style="text-align:center;">
      <div id="setQrBox" style="display:inline-block;padding:10px;background:#fff;border:1px solid #d6e1f0;border-radius:8px;"></div>
      <div style="margin-top:8px;font-weight:700;color:#1565c0">${esc(STATE.settings.upiId)}</div>
      <div class="muted">${esc(STATE.settings.upiPayeeName)}</div>
    </div>
    <div class="row" style="justify-content:flex-end;margin-top:12px;"><button class="btn" onclick="closeModal()">Close</button></div>`);
  if (window.QRCode) new QRCode(document.getElementById('setQrBox'), { text: buildUpiUri(0, 'Fee Payment'), width: 190, height: 190 });
};
window.exportFullBackup = () => {
  const payload = {
    exportedAt: new Date().toISOString(),
    account: STATE.user.email,
    settings: STATE.settings,
    classes: STATE.classes,
    students: STATE.students,
    fees: STATE.fees,
    payments: STATE.payments,
    attendance: STATE.attendance,
    exams: STATE.exams,
    results: STATE.results,
    notifications: STATE.notifications
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `SCMS_Bihar_Backup_${todayIso()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast('Full JSON backup downloaded!');
};

// ---------- PERMANENT DEVELOPER INFO (EXACT ORIGINAL PHOTO + SOCIAL LOGOS + DONATE) ----------
window.openDevInfo = () => {
  showModal(`<div style="text-align:center;">
    <h3 style="margin-bottom:14px;">Founder &amp; Developer</h3>
    <img src="/assets/developer_photo.jpg" alt="Jeevan Kr. Gupta" class="dev-photo-raw">
    <div style="font-size:21px;font-weight:800;color:#0f172a;">Jeevan Kr. Gupta</div>
    <div style="font-size:14px;font-weight:700;color:#1565c0;margin-top:4px;">B.Tech CSE (AI &amp; ML) &nbsp;|&nbsp; Batch: 2025–2029</div>
    <div style="font-size:13px;color:#0d47a1;margin-top:2px;margin-bottom:10px;">From BEU Patna &bull; at GEC Jamui</div>
    <div class="card" style="background:#ebf3fd;text-align:center;margin-bottom:10px;">
      <div style="font-size:11.5px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.5px;">Project Name</div>
      <div style="font-size:15px;font-weight:800;color:#0d47a1;margin-top:3px;">Smart Coaching Management System - Bihar</div>
      <div class="muted" style="margin-top:2px;">(SCMS-Bihar)</div>
    </div>
    <div style="background:#f8fafc;border:1px solid #d6e1f0;border-radius:9px;padding:8px 12px;margin-bottom:10px;font-size:12.5px;">
      <b>Support Email:</b> <a href="mailto:scmsbihar.support@gmail.com?subject=SCMS-Bihar%20Support" style="color:#1565c0;font-weight:700;text-decoration:none;">scmsbihar.support@gmail.com</a>
      <button type="button" class="btn btn-outline btn-sm" style="margin-left:6px;padding:3px 8px;font-size:11px;" onclick="navigator.clipboard?.writeText('scmsbihar.support@gmail.com');toast('Support email copied!')">Copy</button>
    </div>
    <div class="social-row">
      <a class="social-btn social-li" href="https://www.linkedin.com/in/jeevan-kumar76?utm_source=share_via&utm_content=profile&utm_medium=member_android" target="_blank" rel="noopener noreferrer">
        <svg viewBox="0 0 24 24"><path d="M19 3A2 2 0 0 1 21 5V19A2 2 0 0 1 19 21H5A2 2 0 0 1 3 19V5A2 2 0 0 1 5 3H19M18.5 18.5V13.2A3.26 3.26 0 0 0 15.24 9.94C14.39 9.94 13.4 10.46 12.92 11.24V10.13H10.13V18.5H12.92V13.57C12.92 12.8 13.54 12.17 14.31 12.17A1.4 1.4 0 0 1 15.71 13.57V18.5H18.5M6.88 8.56A1.68 1.68 0 0 0 8.56 6.88C8.56 5.95 7.81 5.19 6.88 5.19A1.69 1.69 0 0 0 5.19 6.88C5.19 7.81 5.95 8.56 6.88 8.56M8.27 18.5V10.13H5.5V18.5H8.27Z"/></svg>
        LinkedIn
      </a>
      <a class="social-btn social-ig" href="https://www.instagram.com/jeevan_kr_gupta?dmpr=aXJkbzF6cmE0dDM5" target="_blank" rel="noopener noreferrer">
        <svg viewBox="0 0 24 24"><path d="M7.8 2H16.2C19.4 2 22 4.6 22 7.8V16.2A5.8 5.8 0 0 1 16.2 22H7.8C4.6 22 2 19.4 2 16.2V7.8A5.8 5.8 0 0 1 7.8 2M7.6 4A3.6 3.6 0 0 0 4 7.6V16.4C4 18.39 5.61 20 7.6 20H16.4A3.6 3.6 0 0 0 20 16.4V7.6C20 5.61 18.39 4 16.4 4H7.6M17.25 5.5A1.25 1.25 0 0 1 18.5 6.75A1.25 1.25 0 0 1 17.25 8A1.25 1.25 0 0 1 16 6.75A1.25 1.25 0 0 1 17.25 5.5M12 7A5 5 0 0 1 17 12A5 5 0 0 1 12 17A5 5 0 0 1 7 12A5 5 0 0 1 12 7M12 9A3 3 0 0 0 9 12A3 3 0 0 0 12 15A3 3 0 0 0 15 12A3 3 0 0 0 12 9Z"/></svg>
        Instagram
      </a>
      <a class="social-btn social-fb" href="https://www.facebook.com/share/1AK5b5sg31/" target="_blank" rel="noopener noreferrer">
        <svg viewBox="0 0 24 24"><path d="M12 2.04C6.5 2.04 2 6.53 2 12.06C2 17.06 5.66 21.21 10.44 21.96V14.96H7.9V12.06H10.44V9.85C10.44 7.34 11.93 5.96 14.22 5.96C15.31 5.96 16.45 6.15 16.45 6.15V8.62H15.19C13.95 8.62 13.56 9.39 13.56 10.18V12.06H16.34L15.89 14.96H13.56V21.96A10 10 0 0 0 22 12.06C22 6.53 17.5 2.04 12 2.04Z"/></svg>
        Facebook
      </a>
    </div>
    <div class="row" style="justify-content:center;gap:10px;">
      <button class="btn btn-amber" onclick="openDonateModal()">❤ Support / Donate</button>
      <button class="btn" onclick="closeModal()">Close</button>
    </div>
  </div>`);
};

// ---------- OPTIONAL SUPPORT / DONATE MODAL (Shown to ALL Users) ----------
window.openDonateModal = () => {
  showModal(`<div style="text-align:center;">
    <h3 style="margin-bottom:6px;color:#b45309;">❤ Support / Donate SCMS-Bihar</h3>
    <div class="muted" style="margin-bottom:12px;line-height:1.6;">
      <b>Smart Coaching Management System - Bihar</b> sabhi ke liye bilkul free hai.<br>
      Agar aapko yeh app pasand aaya aur kaam aaya, toh apni ichha anusar support/donate kar sakte hain (100% optional).
    </div>
    <img src="/assets/donate_qr.jpg" alt="PhonePe QR - scmsbihar@ybl" class="donate-qr-img">
    <div style="font-size:15px;font-weight:800;color:#0f172a;">JEEVAN KUMAR</div>
    <div style="font-size:14px;font-weight:700;color:#1565c0;margin:4px 0 8px;">UPI ID: scmsbihar@ybl</div>
    <div class="muted" style="font-size:12px;margin-bottom:12px;">Support / Query: <a href="mailto:scmsbihar.support@gmail.com?subject=SCMS-Bihar%20Support" style="color:#1565c0;font-weight:700;text-decoration:none;">scmsbihar.support@gmail.com</a></div>
    <div class="row" style="justify-content:center;gap:8px;">
      <button class="btn btn-outline btn-sm" onclick="navigator.clipboard?.writeText('scmsbihar@ybl');toast('UPI ID copied: scmsbihar@ybl')">Copy UPI ID</button>
      <a class="btn btn-green btn-sm" href="upi://pay?pa=scmsbihar@ybl&pn=JEEVAN%20KUMAR&cu=INR&tn=Support%20SCMS-Bihar">Pay via UPI App</a>
      <button class="btn btn-sm" onclick="closeModal()">Close</button>
    </div>
  </div>`);
};

window.previewCycleHint = (d) => previewCycleText(d);

// ---------- Modal Helpers ----------
window.showModal = (html) => {
  document.getElementById('modalBox').innerHTML = html;
  document.getElementById('modalBg').classList.remove('hidden');
};
window.closeModal = () => document.getElementById('modalBg').classList.add('hidden');

// ---------- PUBLIC REVIEWS, STAR RATING & VOTING (Home Page, Firestore) ----------
const RATING_LABELS = {
  1: '1 / 5 Needs Improvement',
  2: '2 / 5 Fair',
  3: '3 / 5 Good',
  4: '4 / 5 Very Good',
  5: '5 / 5 Excellent'
};
let PUBLIC_REVIEWS = [];
let reviewsUnsub = null;

function getVotedReviewIds() {
  try {
    const raw = localStorage.getItem('scms_voted_reviews');
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (_) {
    return [];
  }
}
function markReviewVoted(id) {
  try {
    const set = new Set(getVotedReviewIds());
    set.add(id);
    localStorage.setItem('scms_voted_reviews', JSON.stringify([...set]));
  } catch (_) {}
}
function formatReviewDate(ts) {
  if (!ts) return 'Just now';
  try {
    const d = typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
    if (isNaN(d.getTime())) return 'Recent';
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch (_) {
    return 'Recent';
  }
}
function starsText(n) {
  const full = Math.max(0, Math.min(5, Math.round(Number(n) || 0)));
  return '★'.repeat(full) + '☆'.repeat(5 - full);
}

window.setReviewRating = (val) => {
  const v = Math.max(1, Math.min(5, parseInt(val, 10) || 5));
  const hidden = document.getElementById('revRatingVal');
  if (hidden) hidden.value = String(v);
  document.querySelectorAll('#starPicker .star-btn').forEach((btn) => {
    const bVal = Number(btn.dataset.val || 0);
    btn.classList.toggle('active', bVal <= v);
  });
  const lbl = document.getElementById('starPickerLabel');
  if (lbl) lbl.textContent = RATING_LABELS[v] || `${v} / 5`;
};

window.renderPublicReviews = () => {
  const listEl = document.getElementById('publicReviewsList');
  const avgEl = document.getElementById('revAvgScore');
  const starsEl = document.getElementById('revAvgStars');
  const totalEl = document.getElementById('revTotalCount');
  const distEl = document.getElementById('revDistBars');
  const headEl = document.getElementById('revListHeading');
  const sortEl = document.getElementById('revSortSelect');
  if (!listEl) return;

  const total = PUBLIC_REVIEWS.length;
  const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;
  PUBLIC_REVIEWS.forEach((r) => {
    const rt = Math.max(1, Math.min(5, Math.round(Number(r.rating) || 0)));
    counts[rt]++;
    sum += rt;
  });
  const avg = total > 0 ? sum / total : 0;

  if (avgEl) avgEl.textContent = total > 0 ? avg.toFixed(1) : '0.0';
  if (starsEl) starsEl.textContent = starsText(avg);
  if (totalEl) totalEl.textContent = total === 1 ? '1 review' : `${total} reviews`;
  if (headEl) headEl.textContent = total > 0 ? `All Reviews (${total})` : 'All Reviews';

  if (distEl) {
    distEl.innerHTML = [5, 4, 3, 2, 1].map((st) => {
      const pct = total > 0 ? Math.round((counts[st] * 100) / total) : 0;
      return `<div class="rev-dist-row">
        <span style="min-width:24px;">${st}★</span>
        <div class="rev-dist-bar"><div class="rev-dist-fill" style="width:${pct}%"></div></div>
        <span style="min-width:22px;text-align:right;">${counts[st]}</span>
      </div>`;
    }).join('');
  }

  if (!total) {
    listEl.innerHTML = `<div class="card" style="text-align:center;padding:28px 18px;">
      <div style="font-size:28px;margin-bottom:6px;">★</div>
      <div style="font-weight:700;font-size:15px;margin-bottom:4px;">Abhi koi user review nahi hai</div>
      <div class="muted">Pehle user banein jo apna real experience share karein! Left side (ya upar) ke form se star rating aur remark post karein.</div>
    </div>`;
    return;
  }

  const sortMode = sortEl ? sortEl.value : 'newest';
  const sorted = [...PUBLIC_REVIEWS].sort((a, b) => {
    if (sortMode === 'highest') {
      return (Number(b.rating) - Number(a.rating)) || ((Number(b.helpfulCount) || 0) - (Number(a.helpfulCount) || 0));
    }
    if (sortMode === 'helpful') {
      return ((Number(b.helpfulCount) || 0) - (Number(a.helpfulCount) || 0)) || (Number(b.rating) - Number(a.rating));
    }
    const ta = a.createdAt && typeof a.createdAt.toMillis === 'function' ? a.createdAt.toMillis() : 0;
    const tb = b.createdAt && typeof b.createdAt.toMillis === 'function' ? b.createdAt.toMillis() : 0;
    return tb - ta;
  });

  const voted = new Set(getVotedReviewIds());
  listEl.innerHTML = sorted.map((r) => {
    const isVoted = voted.has(r.id);
    const helpCnt = Number(r.helpfulCount) || 0;
    const roleStr = r.role ? `${esc(r.role)} • ` : '';
    return `<article class="rev-card">
      <div class="rev-card-top">
        <div>
          <div class="rev-author">${esc(r.name || 'User')}</div>
          <div class="rev-meta">${roleStr}${esc(formatReviewDate(r.createdAt))}</div>
        </div>
        <div class="rev-card-stars" aria-label="${Number(r.rating) || 0} out of 5 stars">${starsText(r.rating)}</div>
      </div>
      <p class="rev-comment">${esc(r.comment || '')}</p>
      <div class="rev-actions">
        <button type="button" class="rev-helpful-btn" ${isVoted ? 'disabled' : ''} onclick="voteReviewHelpful('${esc(r.id)}')">
          ${isVoted ? '✓ Helpful' : '👍 Helpful'} (${helpCnt})
        </button>
      </div>
    </article>`;
  }).join('');
};

window.submitPublicReview = async (e) => {
  e.preventDefault();
  if (!configReady || !db) return toast('Database abhi connected nahi hai.');
  const nameEl = document.getElementById('revName');
  const roleEl = document.getElementById('revRole');
  const commentEl = document.getElementById('revComment');
  const ratingEl = document.getElementById('revRatingVal');
  const btn = document.getElementById('revSubmitBtn');

  const name = (nameEl?.value || '').trim();
  const role = (roleEl?.value || '').trim();
  const comment = (commentEl?.value || '').trim();
  const rating = Math.max(1, Math.min(5, parseInt(ratingEl?.value || '5', 10) || 5));

  if (name.length < 2 || name.length > 60) return toast('Name 2 se 60 characters ka hona chahiye.');
  if (comment.length < 5 || comment.length > 600) return toast('Review kam se kam 5 characters ka likhein.');

  if (btn) { btn.disabled = true; btn.textContent = 'Posting...'; }
  try {
    await addDoc(collection(db, 'public_reviews'), {
      name,
      role,
      rating,
      comment,
      helpfulCount: 0,
      createdAt: serverTimestamp()
    });
    if (nameEl) nameEl.value = '';
    if (roleEl) roleEl.value = '';
    if (commentEl) commentEl.value = '';
    window.setReviewRating(5);
    toast('Dhanyavaad! Aapka review live save ho gaya.');
  } catch (err) {
    console.error('Review submit failed:', err);
    toast('Review save nahi ho paya — ensure latest deploy.bat (rules) run hua hai.');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Post Review'; }
  }
};

window.voteReviewHelpful = async (reviewId) => {
  if (!configReady || !db || !reviewId) return;
  if (getVotedReviewIds().includes(reviewId)) return;
  try {
    await updateDoc(doc(db, 'public_reviews', reviewId), {
      helpfulCount: increment(1)
    });
    markReviewVoted(reviewId);
    window.renderPublicReviews();
    toast('Vote recorded!');
  } catch (err) {
    console.warn('Helpful vote error:', err);
    toast('Vote abhi save nahi ho paya.');
  }
};

function startPublicReviewsListener() {
  if (!configReady || !db || reviewsUnsub) return;
  try {
    const q = query(collection(db, 'public_reviews'), orderBy('createdAt', 'desc'), limit(100));
    reviewsUnsub = onSnapshot(q, (snap) => {
      PUBLIC_REVIEWS = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      window.renderPublicReviews();
    }, (err) => {
      console.warn('Public reviews listener error:', err);
      const listEl = document.getElementById('publicReviewsList');
      if (listEl) {
        listEl.innerHTML = `<div class="card muted" style="text-align:center;padding:22px;">
          Reviews load karne ke liye ek baar <b>deploy.bat</b> chala kar Firestore rules update karein.
        </div>`;
      }
    });
  } catch (err) {
    console.warn('Public reviews setup failed:', err);
  }
}

startPublicReviewsListener();
