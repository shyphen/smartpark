/**
 * SmartPark – Auth Logic
 * Supports:
 *   LIVE mode  (Firebase configured) → real Google OAuth + real SMS OTP
 *   DEMO mode  (no Firebase config)  → simulated Google + simulated OTP
 * Admin login always uses local credentials — no Firebase needed.
 */

'use strict';

// ─── 1. REDIRECT IF ALREADY LOGGED IN ─────────────────────────────────────
(function () {
    const a = SP_getAuth();
    if (a && a.loggedIn) {
        location.href = a.role === 'admin' ? 'admin.html' : 'user.html';
    }
})();

// ─── 2. FIREBASE INIT ─────────────────────────────────────────────────────
let fbAuth = null;
let firebaseReady = false;

(function initFirebase() {
    if (!window.FIREBASE_READY) {
        showFirebaseStatus(false);
        return;
    }
    try {
        firebase.initializeApp(window.FIREBASE_CONFIG);
        fbAuth = firebase.auth();
        firebaseReady = true;
        showFirebaseStatus(true);
        console.log('[SmartPark] Firebase Auth: LIVE ✓');
    } catch (e) {
        console.warn('[SmartPark] Firebase init failed:', e.message);
        showFirebaseStatus(false);
    }
})();

function showFirebaseStatus(live) {
    const banner = document.getElementById('firebase-status');
    const dot = document.getElementById('fb-hero-dot');
    const txt = document.getElementById('fb-hero-txt');
    if (!banner) return;

    if (live) {
        banner.textContent = '✓ Firebase connected — Google & Phone OTP are LIVE';
        banner.style.display = 'block';
        banner.classList.add('live');
        if (dot) { dot.classList.add('live'); }
        if (txt) { txt.textContent = 'Google & Phone OTP — Live (Firebase)'; }
        // update button labels
        const gt = document.getElementById('google-btn-txt');
        const pt = document.getElementById('phone-btn-txt');
        if (gt) gt.textContent = 'Continue with Google (Live)';
        if (pt) pt.textContent = 'Continue with Phone OTP (Live SMS)';
    } else {
        banner.innerHTML = '⚠ Firebase not configured — running in demo mode. <a href="firebase-config.js">Set up Firebase</a> for real Google & OTP login.';
        banner.style.display = 'block';
        if (dot) { dot.style.background = 'var(--amber)'; }
        if (txt) { txt.textContent = 'Demo mode (Firebase not connected)'; }
    }
}

// ─── 3. STATE ─────────────────────────────────────────────────────────────
let currentRole = 'user';
let currentTab = 'login';
let _recaptchaVerifier = null;
let _confirmationResult = null;
let _demoOtp = '';
let _demoPhone = '';

// ─── 4. ROLE / TAB SWITCHING ──────────────────────────────────────────────
function switchRole(r) {
    currentRole = r;
    document.getElementById('role-user').classList.toggle('active', r === 'user');
    document.getElementById('role-admin').classList.toggle('active', r === 'admin');
    document.getElementById('user-auth-panel').classList.toggle('hidden', r !== 'user');
    document.getElementById('admin-auth-panel').classList.toggle('hidden', r !== 'admin');
}

function switchTab(t) {
    currentTab = t;
    document.getElementById('tab-login').classList.toggle('active', t === 'login');
    document.getElementById('tab-register').classList.toggle('active', t === 'register');
    document.getElementById('form-login').classList.toggle('hidden', t !== 'login');
    document.getElementById('form-register').classList.toggle('hidden', t !== 'register');
    document.querySelector('.auth-title').textContent =
        t === 'login' ? 'Welcome back 👋' : 'Create account ✨';
    document.querySelector('.auth-subtitle').textContent =
        t === 'login'
            ? 'Sign in to access your parking dashboard'
            : 'Register to start parking with SmartPark';
}

// ─── 5. GOOGLE LOGIN ──────────────────────────────────────────────────────
async function googleLogin() {
    if (firebaseReady && fbAuth) {
        await _googleLoginLive();
    } else {
        _googleLoginDemo();
    }
}

async function _googleLoginLive() {
    setBtnLoading('btn-google', 'google-btn-txt', 'Connecting…');
    try {
        const provider = new firebase.auth.GoogleAuthProvider();
        provider.addScope('email');
        provider.addScope('profile');
        const result = await fbAuth.signInWithPopup(provider);
        const fbUser = result.user;
        const user = _upsertUser({
            id: 'g_' + fbUser.uid,
            name: fbUser.displayName || 'Google User',
            email: fbUser.email || '',
            phone: fbUser.phoneNumber || '',
            avatar: (fbUser.displayName || 'G').charAt(0).toUpperCase(),
            provider: 'google',
            joinDate: Date.now(),
        });
        SP_log('auth', `Google login (live): ${fbUser.email}`);
        showToast('Google sign-in successful! 🎉', 'success');
        setTimeout(() => _finish(user), 400);
    } catch (e) {
        console.error(e);
        if (e.code === 'auth/popup-closed-by-user') {
            showToast('Sign-in cancelled', 'info');
        } else if (e.code === 'auth/popup-blocked') {
            showToast('Pop-up blocked by browser — allow pop-ups for this site', 'error');
        } else {
            showToast('Google sign-in failed: ' + e.message, 'error');
        }
    } finally {
        resetBtn('btn-google', 'google-btn-txt', 'Continue with Google (Live)');
    }
}

function _googleLoginDemo() {
    // Simulated Google login (when Firebase is not configured)
    const name = prompt('Demo mode — enter your name:');
    const email = prompt('Demo mode — enter your Gmail:');
    if (!name || !email) return;
    const user = _upsertUser({
        id: 'g_demo_' + Date.now(),
        name, email: email.toLowerCase(),
        phone: '', avatar: name.charAt(0).toUpperCase(),
        provider: 'google', joinDate: Date.now(),
    });
    SP_log('auth', `Google login (demo): ${email}`);
    showToast('Demo Google login!', 'info');
    setTimeout(() => _finish(user), 400);
}

// ─── 6. PHONE OTP ─────────────────────────────────────────────────────────
function showPhoneAuth() {
    const up = document.getElementById('user-auth-panel');
    up.querySelector('.auth-tabs').classList.add('hidden');
    document.getElementById('form-login').classList.add('hidden');
    document.getElementById('form-register').classList.add('hidden');
    document.querySelectorAll('.social-btn').forEach(b => b.classList.add('hidden'));
    document.getElementById('or-divider')?.classList.add('hidden');
    document.getElementById('phone-panel').classList.remove('hidden');

    // Init invisible reCAPTCHA only when using live Firebase
    if (firebaseReady && fbAuth && !_recaptchaVerifier) {
        _initRecaptcha();
    }
}

function hidePhoneAuth() {
    document.getElementById('phone-panel').classList.add('hidden');
    document.getElementById('user-auth-panel').querySelector('.auth-tabs').classList.remove('hidden');
    document.getElementById('or-divider')?.classList.remove('hidden');
    document.querySelectorAll('.social-btn').forEach(b => b.classList.remove('hidden'));
    document.getElementById('phone-step-1').classList.remove('hidden');
    document.getElementById('phone-step-2').classList.add('hidden');
    document.getElementById('otp-phone').value = '';
    _clearOtpInputs();
    switchTab(currentTab);
}

function _initRecaptcha() {
    try {
        _recaptchaVerifier = new firebase.auth.RecaptchaVerifier('recaptcha-container', {
            size: 'invisible',
            callback: () => { },
            'expired-callback': () => {
                _recaptchaVerifier = null; // force re-init on next attempt
            },
        });
        _recaptchaVerifier.render();
    } catch (e) {
        console.warn('reCAPTCHA init error:', e.message);
    }
}

async function sendOtp() {
    const phone = document.getElementById('otp-phone').value.trim();
    if (!/^\d{10}$/.test(phone)) {
        showToast('Enter a valid 10-digit number', 'error'); return;
    }

    if (firebaseReady && fbAuth) {
        await _sendOtpLive(phone);
    } else {
        _sendOtpDemo(phone);
    }
}

async function _sendOtpLive(phone) {
    setBtnLoading('send-otp-btn', 'send-otp-txt', 'Sending…');
    try {
        if (!_recaptchaVerifier) _initRecaptcha();
        const phoneNumber = '+91' + phone;
        _confirmationResult = await fbAuth.signInWithPhoneNumber(phoneNumber, _recaptchaVerifier);
        document.getElementById('otp-sent-to').textContent = '+91 ' + phone;
        document.getElementById('otp-sim-hint').textContent = 'Check your SMS — enter the 6-digit OTP.';
        document.getElementById('phone-step-1').classList.add('hidden');
        document.getElementById('phone-step-2').classList.remove('hidden');
        showToast('OTP sent via SMS to +91' + phone, 'success');
    } catch (e) {
        console.error(e);
        // reCAPTCHA may need reset
        if (_recaptchaVerifier) {
            try { _recaptchaVerifier.clear(); } catch { }
            _recaptchaVerifier = null;
        }
        if (e.code === 'auth/too-many-requests') {
            showToast('Too many attempts. Try again later.', 'error');
        } else if (e.code === 'auth/invalid-phone-number') {
            showToast('Invalid phone number format', 'error');
        } else {
            showToast('Failed to send OTP: ' + e.message, 'error');
        }
    } finally {
        resetBtn('send-otp-btn', 'send-otp-txt', 'Send OTP via SMS');
    }
}

function _sendOtpDemo(phone) {
    _demoPhone = phone;
    _demoOtp = String(Math.floor(100000 + Math.random() * 900000));
    document.getElementById('otp-sent-to').textContent = '+91 ' + phone;
    document.getElementById('otp-sim-hint').innerHTML =
        `Demo mode — your OTP is: <strong style="color:var(--blue);font-family:monospace;font-size:15px">${_demoOtp}</strong>`;
    document.getElementById('phone-step-1').classList.add('hidden');
    document.getElementById('phone-step-2').classList.remove('hidden');
    showToast('Demo OTP shown below', 'info');
}

async function verifyOtp() {
    const inputs = document.querySelectorAll('.otp-input');
    const entered = Array.from(inputs).map(i => i.value).join('').trim();
    if (entered.length < 6) { showToast('Enter all 6 digits', 'error'); return; }

    if (firebaseReady && fbAuth && _confirmationResult) {
        await _verifyOtpLive(entered);
    } else {
        _verifyOtpDemo(entered);
    }
}

async function _verifyOtpLive(code) {
    setBtnLoading('verify-otp-btn', 'verify-otp-txt', 'Verifying…');
    try {
        const result = await _confirmationResult.confirm(code);
        const fbUser = result.user;
        const user = _upsertUser({
            id: 'ph_' + fbUser.uid,
            name: fbUser.displayName || 'User ' + fbUser.phoneNumber?.slice(-4),
            email: fbUser.email || '',
            phone: fbUser.phoneNumber?.replace('+91', '') || '',
            avatar: '📱',
            provider: 'phone',
            joinDate: Date.now(),
        });
        SP_log('auth', `Phone login (live): ${fbUser.phoneNumber}`);
        showToast('Phone verified! Signing in…', 'success');
        setTimeout(() => _finish(user), 400);
    } catch (e) {
        console.error(e);
        if (e.code === 'auth/invalid-verification-code') {
            showToast('Wrong OTP — please try again', 'error');
        } else if (e.code === 'auth/code-expired') {
            showToast('OTP expired — please resend', 'error');
        } else {
            showToast('Verification failed: ' + e.message, 'error');
        }
        _clearOtpInputs();
    } finally {
        resetBtn('verify-otp-btn', 'verify-otp-txt', 'Verify OTP');
    }
}

function _verifyOtpDemo(code) {
    if (code !== _demoOtp) { showToast('Wrong OTP — check demo code above', 'error'); return; }
    const user = _upsertUser({
        id: 'ph_demo_' + Date.now(),
        name: 'User ' + _demoPhone.slice(-4),
        email: '', phone: _demoPhone,
        avatar: '📱', provider: 'phone', joinDate: Date.now(),
    });
    SP_log('auth', `Phone login (demo): +91${_demoPhone}`);
    showToast('Phone verified!', 'success');
    setTimeout(() => _finish(user), 400);
}

async function resendOtp() {
    document.getElementById('phone-step-2').classList.add('hidden');
    document.getElementById('phone-step-1').classList.remove('hidden');
    _clearOtpInputs();
    // Re-render recaptcha for live mode
    if (_recaptchaVerifier) {
        try { _recaptchaVerifier.clear(); } catch { }
        _recaptchaVerifier = null;
    }
    if (firebaseReady && fbAuth) _initRecaptcha();
}

// ─── 7. EMAIL LOGIN / REGISTER ────────────────────────────────────────────
function emailLogin() {
    const email = document.getElementById('login-email').value.trim();
    const pass = document.getElementById('login-pass').value;
    if (!email || !pass) { showToast('Fill in all fields', 'error'); return; }

    const user = SP_getUserByEmail(email);
    if (!user) { showToast('No account found — please register', 'error'); return; }
    if (user.password !== btoa(pass)) { showToast('Incorrect password', 'error'); return; }

    SP_log('auth', `Email login: ${email}`);
    _finish(user);
}

function emailRegister() {
    const name = document.getElementById('reg-name').value.trim();
    const email = document.getElementById('reg-email').value.trim().toLowerCase();
    const phone = document.getElementById('reg-phone').value.trim();
    const pass = document.getElementById('reg-pass').value;

    if (!name || !email || !phone || !pass) { showToast('Fill in all fields', 'error'); return; }
    if (!/^\d{10}$/.test(phone)) { showToast('Enter a valid 10-digit phone', 'error'); return; }
    if (pass.length < 8) { showToast('Password must be ≥ 8 characters', 'error'); return; }
    if (SP_getUserByEmail(email)) { showToast('Email already registered', 'error'); return; }

    const user = {
        id: 'u_' + Date.now(), name, email, phone,
        password: btoa(pass),
        avatar: name.charAt(0).toUpperCase(),
        provider: 'email', joinDate: Date.now(),
    };
    SP_addUser(user);
    SP_log('auth', `New registration: ${name} (${email})`);
    showToast('Account created! Signing in…', 'success');
    setTimeout(() => _finish(user), 500);
}

// ─── 8. ADMIN LOGIN ───────────────────────────────────────────────────────
function adminLogin() {
    const id = document.getElementById('admin-id').value.trim();
    const pass = document.getElementById('admin-pass').value;
    if (id === SP.ADMIN_ID && pass === SP.ADMIN_PASS) {
        SP_setAuth({ loggedIn: true, role: 'admin', userId: 'admin' });
        SP_log('auth', 'Admin logged in');
        showToast('Admin access granted!', 'success');
        setTimeout(() => location.href = 'admin.html', 500);
    } else {
        showToast('Invalid admin credentials', 'error');
        // Shake animation
        document.getElementById('admin-pass').style.borderColor = 'var(--red)';
        setTimeout(() => document.getElementById('admin-pass').style.borderColor = '', 1500);
    }
}

// ─── 9. HELPERS ───────────────────────────────────────────────────────────
function _upsertUser(newUser) {
    let existing = SP_getUserByEmail(newUser.email) || SP_getUserByPhone(newUser.phone);
    if (!existing) {
        SP_addUser(newUser);
        return newUser;
    }
    return existing;
}

function _finish(user) {
    SP_setAuth({ loggedIn: true, role: 'user', userId: user.id });
    location.href = 'user.html';
}

function togglePass(id, btn) {
    const el = document.getElementById(id);
    el.type = el.type === 'password' ? 'text' : 'password';
    btn.textContent = el.type === 'password' ? '👁' : '🙈';
}

function otpMove(el, idx) {
    el.value = el.value.replace(/\D/, '');
    if (el.value && idx < 5) {
        document.querySelectorAll('.otp-input')[idx + 1].focus();
    }
    // Auto-submit when all 6 filled
    const vals = Array.from(document.querySelectorAll('.otp-input')).map(i => i.value);
    if (vals.every(v => v) && vals.join('').length === 6) {
        verifyOtp();
    }
}

function otpBack(el, idx, e) {
    if (e.key === 'Backspace' && !el.value && idx > 0) {
        document.querySelectorAll('.otp-input')[idx - 1].focus();
    }
}

function _clearOtpInputs() {
    document.querySelectorAll('.otp-input').forEach(i => { i.value = ''; });
    const first = document.querySelectorAll('.otp-input')[0];
    if (first) first.focus();
}

function setBtnLoading(btnId, txtId, text) {
    const btn = document.getElementById(btnId);
    const txt = document.getElementById(txtId);
    if (btn) btn.disabled = true;
    if (txt) txt.innerHTML = `<span class="spinner" style="display:inline-block;width:14px;height:14px;border-width:2px;margin-right:6px"></span>${text}`;
}

function resetBtn(btnId, txtId, label) {
    const btn = document.getElementById(btnId);
    const txt = document.getElementById(txtId);
    if (btn) btn.disabled = false;
    if (txt) txt.textContent = label;
}

let _toastTimer;
function showToast(msg, type = 'info') {
    const el = document.getElementById('sp-toast');
    el.textContent = msg;
    el.className = 'show t-' + type;
    clearTimeout(_toastTimer);
    _toastTimer = setTimeout(() => { el.className = ''; }, 3400);
}
