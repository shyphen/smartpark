/**
 * SmartPark – Auth Routes
 * =======================
 * POST /api/auth/register   → create new user account
 * POST /api/auth/login      → login for users AND admin
 * GET  /api/auth/me         → return current user profile (token required)
 * POST /api/auth/logout     → client-side token drop (stateless; just confirmation)
 */

const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { db, addLog } = require('../db');
const { signToken, requireAuth } = require('../middleware/auth');
const crypto = require('crypto');


// ── Helpers ──────────────────────────────────────────────────────────────────

function uid() {
    return 'u_' + crypto.randomBytes(6).toString('hex');
}

function sanitizeUser(u) {
    const { password, ...safe } = u;
    return safe;
}


// ── POST /api/auth/register ───────────────────────────────────────────────────
/**
 * Body: { name, email?, phone?, password, provider? }
 * Creates a user account; returns JWT + user profile.
 */
router.post('/register', (req, res) => {
    try {
        const { name, email, phone, password, provider = 'email', avatar = '' } = req.body;

        if (!name) return res.status(400).json({ ok: false, msg: 'Name is required.' });
        if (!password) return res.status(400).json({ ok: false, msg: 'Password is required.' });
        if (!email && !phone) return res.status(400).json({ ok: false, msg: 'Provide email or phone.' });

        // Duplicate check
        if (email) {
            const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email.toLowerCase());
            if (exists) return res.status(409).json({ ok: false, msg: 'Email already registered.' });
        }
        if (phone) {
            const exists = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone);
            if (exists) return res.status(409).json({ ok: false, msg: 'Phone already registered.' });
        }

        const hash = bcrypt.hashSync(password, 10);
        const id = uid();

        db.prepare(`
      INSERT INTO users (id, name, email, phone, password, provider, avatar, role, join_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'user', ?)
    `).run(id, name.trim(), email?.toLowerCase() || null, phone || null, hash, provider, avatar, Date.now());

        const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
        const token = signToken({ id: user.id, role: user.role, name: user.name });

        addLog('auth', `New user registered: ${name} (${email || phone})`, id);

        return res.status(201).json({
            ok: true,
            token,
            user: sanitizeUser(user),
        });
    } catch (err) {
        console.error('[register]', err);
        return res.status(500).json({ ok: false, msg: 'Server error during registration.' });
    }
});


// ── POST /api/auth/login ──────────────────────────────────────────────────────
/**
 * Body: { email?, phone?, password, role? }
 * Handles both user (email/phone) and admin (email=admin@smartpark.local) login.
 */
router.post('/login', (req, res) => {
    try {
        const { email, phone, password, role } = req.body;
        if (!password) return res.status(400).json({ ok: false, msg: 'Password is required.' });

        let user;

        // Admin shortcut – login with id="admin"
        if (role === 'admin' || email === 'admin') {
            user = db.prepare("SELECT * FROM users WHERE role = 'admin'").get();
            if (!user) return res.status(401).json({ ok: false, msg: 'Admin account not found.' });
        } else if (email) {
            user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase());
        } else if (phone) {
            user = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
        } else {
            return res.status(400).json({ ok: false, msg: 'Provide email or phone.' });
        }

        if (!user) return res.status(401).json({ ok: false, msg: 'Account not found.' });

        const match = bcrypt.compareSync(password, user.password);
        if (!match) return res.status(401).json({ ok: false, msg: 'Incorrect password.' });

        const token = signToken({ id: user.id, role: user.role, name: user.name });

        addLog('auth', `Login: ${user.name} (${user.role})`, user.id);

        return res.json({
            ok: true,
            token,
            user: sanitizeUser(user),
        });
    } catch (err) {
        console.error('[login]', err);
        return res.status(500).json({ ok: false, msg: 'Server error during login.' });
    }
});


// ── GET /api/auth/me ──────────────────────────────────────────────────────────
router.get('/me', requireAuth, (req, res) => {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!user) return res.status(404).json({ ok: false, msg: 'User not found.' });
    return res.json({ ok: true, user: sanitizeUser(user) });
});


// ── POST /api/auth/logout ─────────────────────────────────────────────────────
// JWT is stateless — we just confirm the logout for the client to drop its token.
router.post('/logout', requireAuth, (req, res) => {
    addLog('auth', `Logout: ${req.user.name}`, req.user.id);
    return res.json({ ok: true, msg: 'Logged out.' });
});


module.exports = router;
