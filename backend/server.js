/**
 * SmartPark – Express Server (Entry Point)
 * =========================================
 * Local dev:  node server.js   (http://localhost:4000)
 * Production: deployed on Render.com
 *
 * API base: /api
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');

// Boot database (creates tables + seeds data on first run)
require('./db');

const authRouter = require('./routes/auth');
const parkingRouter = require('./routes/parking');
const adminRouter = require('./routes/admin');

const app = express();
const PORT = process.env.PORT || 4000;

// ── CORS ──────────────────────────────────────────────────────────────────────
// Allow any Netlify app + localhost for dev.
// To restrict: set ALLOWED_ORIGIN in Render environment variables.
const allowedOrigins = [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:5500',
    'http://127.0.0.1:5500',
    'null', // file:// protocol
];

// Add ALLOWED_ORIGIN from env (set this in Render dashboard to your Netlify URL)
if (process.env.ALLOWED_ORIGIN) {
    process.env.ALLOWED_ORIGIN.split(',').forEach(o => allowedOrigins.push(o.trim()));
}

app.use(cors({
    origin: function (origin, callback) {
        // Allow requests with no origin (mobile apps, curl, Postman)
        if (!origin) return callback(null, true);
        // Allow all netlify.app domains
        if (origin.endsWith('.netlify.app') || origin.endsWith('.netlify.com')) {
            return callback(null, true);
        }
        if (allowedOrigins.includes(origin)) return callback(null, true);
        // In development/demo mode — allow everything
        if (process.env.NODE_ENV !== 'production') return callback(null, true);
        callback(new Error(`CORS: origin ${origin} not allowed`));
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
}));

app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// ── Request logger ────────────────────────────────────────────────────────────
app.use((req, _res, next) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
    next();
});

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/api/auth', authRouter);
app.use('/api/parking', parkingRouter);
app.use('/api/admin', adminRouter);

// ── Health check ──────────────────────────────────────────────────────────────
app.get('/api/health', (_req, res) => {
    res.json({
        ok: true,
        service: 'SmartPark API',
        version: '1.0.0',
        time: new Date().toISOString(),
        node: process.version,
    });
});

// ── Root ──────────────────────────────────────────────────────────────────────
app.get('/', (_req, res) => {
    res.json({
        ok: true,
        message: '🅿️ SmartPark API is running!',
        docs: '/api/health',
    });
});

// ── 404 ───────────────────────────────────────────────────────────────────────
app.use((_req, res) => res.status(404).json({ ok: false, msg: 'Route not found.' }));

// ── Global error handler ──────────────────────────────────────────────────────
app.use((err, _req, res, _next) => {
    console.error('[ERROR]', err.message);
    res.status(500).json({ ok: false, msg: err.message || 'Internal server error.' });
});

// ── Start ─────────────────────────────────────────────────────────────────────
app.listen(PORT, '0.0.0.0', () => {
    console.log('');
    console.log('  ╔═══════════════════════════════════════════╗');
    console.log('  ║   🅿️  SmartPark API  –  Running!           ║');
    console.log(`  ║   http://0.0.0.0:${PORT}/api               ║`);
    console.log(`  ║   Node: ${process.version}                        ║`);
    console.log('  ╚═══════════════════════════════════════════╝');
    console.log('');
});
