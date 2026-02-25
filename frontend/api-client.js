/**
 * SmartPark – Frontend API Client
 * =================================
 * ┌─────────────────────────────────────────────────────────────┐
 * │  🔧  UPDATE THIS AFTER DEPLOYING BACKEND TO RENDER         │
 * │                                                             │
 * │  1. Deploy backend to render.com                           │
 * │  2. Copy your Render service URL                           │
 * │  3. Paste it below (replace the placeholder)               │
 * │  Example: https://smartpark-api.onrender.com               │
 * └─────────────────────────────────────────────────────────────┘
 *
 * AUTO-DETECTION:
 *  • localhost / file://  → talks to http://localhost:4000/api
 *  • Netlify / any other  → talks to RENDER_BACKEND_URL/api
 *
 * FALLBACK: If backend is unreachable, the app uses localStorage
 * (same as before — fully functional offline).
 */

const RENDER_BACKEND_URL = 'https://smartpark-g1mg.onrender.com'; // ← PASTE YOUR RENDER URL

(function () {
    'use strict';

    // ── Environment detection ────────────────────────────────────────────────
    const isLocalhost = (
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1' ||
        window.location.protocol === 'file:'
    );

    const BASE_URL = isLocalhost
        ? 'http://localhost:4000/api'
        : RENDER_BACKEND_URL + '/api';

    const TOKEN_KEY = 'sp_jwt_token';

    function getToken() { return localStorage.getItem(TOKEN_KEY); }
    function setToken(t) { localStorage.setItem(TOKEN_KEY, t); }
    function clearToken() { localStorage.removeItem(TOKEN_KEY); }

    // ── Backend status ───────────────────────────────────────────────────────
    window.SP_BACKEND_ONLINE = false;

    async function checkBackend() {
        try {
            const res = await Promise.race([
                fetch(BASE_URL + '/health'),
                new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000)),
            ]);
            if (res.ok) {
                window.SP_BACKEND_ONLINE = true;
                console.log('%c[SmartPark] ✅ Backend online – ' + BASE_URL, 'color:#22c55e;font-weight:bold');
            } else {
                throw new Error('not ok');
            }
        } catch {
            window.SP_BACKEND_ONLINE = false;
            console.log('%c[SmartPark] 📦 Offline mode – localStorage only', 'color:#f59e0b;font-weight:bold');
        }
        return window.SP_BACKEND_ONLINE;
    }

    // ── HTTP helpers ─────────────────────────────────────────────────────────
    async function request(method, urlPath, body, useAuth) {
        const headers = { 'Content-Type': 'application/json' };
        if (useAuth !== false) {
            const t = getToken();
            if (t) headers['Authorization'] = 'Bearer ' + t;
        }
        const opts = { method, headers };
        if (body) opts.body = JSON.stringify(body);
        try {
            const res = await fetch(BASE_URL + urlPath, opts);
            const data = await res.json();
            return { status: res.status, ...data };
        } catch {
            return { ok: false, offline: true, msg: 'Backend offline.' };
        }
    }

    const api_get = (p) => request('GET', p, null, true);
    const api_post = (p, b, a) => request('POST', p, b, a);
    const api_put = (p, b) => request('PUT', p, b, true);
    const api_del = (p) => request('DELETE', p, null, true);

    // ══════════════════════════════════════════════════════════════════════════
    // AUTH
    // ══════════════════════════════════════════════════════════════════════════
    const auth = {

        async register(data) {
            if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true };
            const res = await api_post('/auth/register', data, false);
            if (res.ok && res.token) {
                setToken(res.token);
                SP_setAuth({ loggedIn: true, userId: res.user.id, role: res.user.role, name: res.user.name });
                _upsertUser(res.user);
            }
            return res;
        },

        async login(data) {
            if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true };
            const res = await api_post('/auth/login', data, false);
            if (res.ok && res.token) {
                setToken(res.token);
                SP_setAuth({ loggedIn: true, userId: res.user.id, role: res.user.role, name: res.user.name });
                _upsertUser(res.user);
            }
            return res;
        },

        async me() {
            if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true };
            return api_get('/auth/me');
        },

        async logout() {
            clearToken();
            SP_clearAuth();
            return { ok: true };
        },
    };

    // ══════════════════════════════════════════════════════════════════════════
    // PARKING
    // ══════════════════════════════════════════════════════════════════════════
    const parking = {

        async getSlots() {
            if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true };
            const res = await api_get('/parking/slots');
            if (res.ok) _syncSlots(res.slots);
            return res;
        },

        async getStats() {
            if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true };
            return api_get('/parking/stats');
        },

        async getMyVehicle() {
            if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true };
            return api_get('/parking/my-vehicle');
        },

        async park(data) {
            if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true };
            const res = await api_post('/parking/park', data);
            if (res.ok) await this.getSlots();
            return res;
        },

        async exit(data) {
            if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true };
            return api_post('/parking/exit', data);
        },

        async confirmExit(data) {
            if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true };
            const res = await api_post('/parking/confirm-exit', data);
            if (res.ok) {
                await this.getSlots();
                if (res.receipt) SP_addTxn(_mapReceipt(res.receipt));
            }
            return res;
        },

        async myHistory() {
            if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true };
            return api_get('/parking/my-history');
        },
    };

    // ══════════════════════════════════════════════════════════════════════════
    // ADMIN
    // ══════════════════════════════════════════════════════════════════════════
    const admin = {
        async getStats() { if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true }; return api_get('/admin/stats'); },
        async getSlots() { if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true }; return api_get('/admin/slots'); },
        async getVehicles(s = '') { if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true }; return api_get('/admin/vehicles' + (s ? '?search=' + encodeURIComponent(s) : '')); },
        async getTransactions(s = '') { if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true }; return api_get('/admin/transactions' + (s ? '?search=' + encodeURIComponent(s) : '')); },
        async getUsers() { if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true }; return api_get('/admin/users'); },
        async getLogs(type = '') { if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true }; return api_get('/admin/logs' + (type ? '?type=' + type : '')); },
        async clearLogs() { if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true }; return api_del('/admin/logs'); },
        async park(data) { if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true }; return api_post('/admin/park', data); },
        async forceExit(num) { if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true }; return api_post('/admin/force-exit/' + num, {}); },
        async updateRates(rates) { if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true }; return api_put('/admin/settings/rates', rates); },
        async updateUpi(data) { if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true }; return api_put('/admin/settings/upi', data); },
        async getSettings() { if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true }; return api_get('/admin/settings'); },
        async clearData() { if (!window.SP_BACKEND_ONLINE) return { ok: false, offline: true }; return api_del('/admin/clear-data'); },
    };

    // ══════════════════════════════════════════════════════════════════════════
    // LOCALSTORAGE SYNC HELPERS (keep parking-core.js in sync)
    // ══════════════════════════════════════════════════════════════════════════
    function _syncSlots(slots) {
        if (!slots) return;
        const map = {};
        slots.forEach(s => {
            map[`${s.floor}-${s.slot}`] = {
                occupied: !!s.occupied,
                vehicleNumber: s.vehicle_num || null,
                userId: s.user_id || null,
                entryTime: s.entry_time || null,
            };
        });
        SP_store('sp_parking_slots', map);
    }

    function _upsertUser(u) {
        if (!u) return;
        const users = SP_store('sp_users') || [];
        const idx = users.findIndex(x => x.id === u.id);
        const mapped = {
            id: u.id,
            name: u.name,
            email: u.email || null,
            phone: u.phone || null,
            avatar: u.avatar || (u.name && u.name[0]) || '?',
            provider: u.provider || 'email',
            joinDate: u.join_date || Date.now(),
        };
        if (idx >= 0) users[idx] = mapped; else users.push(mapped);
        SP_store('sp_users', users);
    }

    function _mapReceipt(r) {
        const a = SP_getAuth();
        return {
            txnId: r.txnId,
            userId: r.userId || (a && a.userId),
            userName: r.userName || (a && a.name),
            vehicleNumber: r.vehicleNumber,
            vehicleType: r.vehicleType,
            floor: r.floor,
            slotNum: r.slotNum,
            mins: r.mins,
            hours: r.hours,
            amount: r.amount,
            method: r.method,
            ts: r.ts || Date.now(),
        };
    }

    // ── Expose globally ──────────────────────────────────────────────────────
    window.SmartParkAPI = { auth, parking, admin, checkBackend, getToken, clearToken };

    // Check backend on page load
    document.addEventListener('DOMContentLoaded', function () {
        SmartParkAPI.checkBackend();
    });

})();
