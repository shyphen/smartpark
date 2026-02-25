/**
 * SmartPark – Admin Routes
 * =========================
 * All routes require   requireAdmin   middleware (JWT + role=admin).
 *
 * GET  /api/admin/stats            → dashboard KPIs
 * GET  /api/admin/slots            → all slots with full details
 * GET  /api/admin/vehicles         → currently parked vehicles
 * GET  /api/admin/transactions     → full transaction ledger
 * GET  /api/admin/users            → all registered users
 * GET  /api/admin/logs             → activity log
 * DELETE /api/admin/logs           → clear activity log
 * POST /api/admin/park             → quick-park (admin only)
 * POST /api/admin/force-exit/:num  → force remove vehicle (no payment)
 * PUT  /api/admin/settings/rates   → update hourly rates
 * PUT  /api/admin/settings/upi     → update UPI details
 * DELETE /api/admin/clear-data     → wipe slots + transactions for fresh start
 */

const express = require('express');
const router = express.Router();
const { db, getRates, setSetting, addLog } = require('../db');
const { requireAdmin } = require('../middleware/auth');

// Apply admin guard to every route in this file
router.use(requireAdmin);

// ── MinHeap for slot allocation ───────────────────────────────────────────────
class MinHeap {
    constructor() { this._d = []; }
    _cmp(a, b) { return a.floor !== b.floor ? a.floor - b.floor : a.slot - b.slot; }
    offer(x) { this._d.push(x); this._up(this._d.length - 1); }
    poll() {
        if (!this._d.length) return null;
        const top = this._d[0], last = this._d.pop();
        if (this._d.length) { this._d[0] = last; this._dn(0); }
        return top;
    }
    isEmpty() { return !this._d.length; }
    _up(i) {
        while (i > 0) {
            const p = (i - 1) >> 1;
            if (this._cmp(this._d[i], this._d[p]) < 0) { [this._d[i], this._d[p]] = [this._d[p], this._d[i]]; i = p; }
            else break;
        }
    }
    _dn(i) {
        const n = this._d.length;
        while (true) {
            let s = i, l = 2 * i + 1, r = 2 * i + 2;
            if (l < n && this._cmp(this._d[l], this._d[s]) < 0) s = l;
            if (r < n && this._cmp(this._d[r], this._d[s]) < 0) s = r;
            if (s !== i) { [this._d[i], this._d[s]] = [this._d[s], this._d[i]]; i = s; } else break;
        }
    }
}

function buildHeaps() {
    const heaps = { BIKE: new MinHeap(), CAR: new MinHeap(), TRUCK: new MinHeap() };
    db.prepare('SELECT * FROM slots WHERE occupied = 0').all().forEach(s => heaps[s.type].offer(s));
    return heaps;
}


// ── GET /api/admin/stats ──────────────────────────────────────────────────────
router.get('/stats', (req, res) => {
    const total = db.prepare('SELECT COUNT(*) as c FROM slots').get().c;
    const occupied = db.prepare('SELECT COUNT(*) as c FROM slots WHERE occupied = 1').get().c;
    const users = db.prepare('SELECT COUNT(*) as c FROM users WHERE role = "user"').get().c;

    const txns = db.prepare('SELECT amount FROM transactions').all();
    const totalRev = txns.reduce((s, t) => s + t.amount, 0);

    const today = new Date().toDateString();
    const todayTxns = db.prepare('SELECT amount, ts FROM transactions').all()
        .filter(t => new Date(t.ts).toDateString() === today);
    const todayRev = todayTxns.reduce((s, t) => s + t.amount, 0);

    const occupancy = total > 0 ? Math.round((occupied / total) * 100) : 0;

    // Slots by type
    const typeStats = {};
    ['BIKE', 'CAR', 'TRUCK'].forEach(t => {
        const tot = db.prepare('SELECT COUNT(*) as c FROM slots WHERE type = ?').get(t).c;
        const occ = db.prepare('SELECT COUNT(*) as c FROM slots WHERE type = ? AND occupied = 1').get(t).c;
        typeStats[t] = { total: tot, occupied: occ, free: tot - occ };
    });

    // Revenue by type
    const revByType = {};
    ['BIKE', 'CAR', 'TRUCK'].forEach(t => {
        const r = db.prepare('SELECT SUM(amount) as s FROM transactions WHERE vehicle_type = ?').get(t);
        revByType[t] = r.s || 0;
    });

    return res.json({
        ok: true,
        stats: {
            total, occupied, free: total - occupied, occupancy,
            users, totalRev, todayRev,
            todayTxnCount: todayTxns.length,
            totalTxnCount: txns.length,
            typeStats, revByType,
        },
    });
});


// ── GET /api/admin/slots ──────────────────────────────────────────────────────
router.get('/slots', (req, res) => {
    const slots = db.prepare('SELECT * FROM slots ORDER BY floor, slot').all();
    return res.json({ ok: true, slots });
});


// ── GET /api/admin/vehicles ───────────────────────────────────────────────────
router.get('/vehicles', (req, res) => {
    const { search = '' } = req.query;
    const rates = getRates();

    let slots = db.prepare('SELECT * FROM slots WHERE occupied = 1 ORDER BY entry_time DESC').all();

    if (search) {
        const q = search.toLowerCase();
        slots = slots.filter(s => s.vehicle_num?.toLowerCase().includes(q));
    }

    const now = Date.now();
    const vehicles = slots.map(s => {
        const ms = Math.max(0, now - s.entry_time);
        const mins = Math.ceil(ms / 60000);
        const hours = Math.max(1, Math.ceil(mins / 60));
        const bill = hours * (rates[s.type] || 50);
        return { ...s, mins, hours, currentBill: bill };
    });

    return res.json({ ok: true, vehicles });
});


// ── GET /api/admin/transactions ───────────────────────────────────────────────
router.get('/transactions', (req, res) => {
    const { search = '', limit = 200 } = req.query;
    let txns = db.prepare('SELECT * FROM transactions ORDER BY ts DESC LIMIT ?').all(Number(limit));

    if (search) {
        const q = search.toLowerCase();
        txns = txns.filter(t =>
            t.txn_id?.toLowerCase().includes(q) ||
            t.vehicle_num?.toLowerCase().includes(q) ||
            t.user_name?.toLowerCase().includes(q)
        );
    }

    const total = txns.reduce((s, t) => s + t.amount, 0);
    return res.json({ ok: true, transactions: txns, total });
});


// ── GET /api/admin/users ──────────────────────────────────────────────────────
router.get('/users', (req, res) => {
    const users = db.prepare("SELECT * FROM users WHERE role = 'user' ORDER BY join_date DESC").all();

    const withStats = users.map(u => {
        const txns = db.prepare('SELECT amount FROM transactions WHERE user_id = ?').all(u.id);
        const revenue = txns.reduce((s, t) => s + t.amount, 0);
        const { password, ...safe } = u;
        return { ...safe, txnCount: txns.length, revenue };
    });

    return res.json({ ok: true, users: withStats });
});


// ── GET /api/admin/logs ───────────────────────────────────────────────────────
router.get('/logs', (req, res) => {
    const { type = '', limit = 200 } = req.query;
    let query = 'SELECT * FROM logs';
    const params = [];

    if (type) { query += ' WHERE type = ?'; params.push(type); }
    query += ' ORDER BY ts DESC LIMIT ?';
    params.push(Number(limit));

    const logs = db.prepare(query).all(...params);
    return res.json({ ok: true, logs });
});


// ── DELETE /api/admin/logs ────────────────────────────────────────────────────
router.delete('/logs', (req, res) => {
    db.prepare('DELETE FROM logs').run();
    addLog('auth', 'Activity log cleared by admin', 'admin');
    return res.json({ ok: true, msg: 'Logs cleared.' });
});


// ── POST /api/admin/park ──────────────────────────────────────────────────────
/**
 * Body: { vehicleNumber, vehicleType, userId? }
 */
router.post('/park', (req, res) => {
    try {
        const { vehicleNumber, vehicleType, userId = 'admin' } = req.body;
        if (!vehicleNumber) return res.status(400).json({ ok: false, msg: 'Vehicle number required.' });
        if (!['BIKE', 'CAR', 'TRUCK'].includes(vehicleType))
            return res.status(400).json({ ok: false, msg: 'Invalid vehicle type.' });

        const already = db.prepare("SELECT id FROM slots WHERE vehicle_num = ? AND occupied = 1").get(vehicleNumber.toUpperCase());
        if (already) return res.status(409).json({ ok: false, msg: 'Vehicle already parked.' });

        // Allocate best free slot via MinHeap
        const heaps = buildHeaps();
        const slot = heaps[vehicleType].poll();
        if (!slot) return res.status(400).json({ ok: false, msg: `No ${vehicleType} slots available.` });

        db.prepare(`UPDATE slots SET occupied=1, vehicle_num=?, user_id=?, entry_time=? WHERE id=?`)
            .run(vehicleNumber.toUpperCase(), userId, Date.now(), slot.id);

        addLog('park', `Admin parked ${vehicleNumber.toUpperCase()} (${vehicleType}) → F${slot.floor}·S${slot.slot}`, 'admin');

        const updated = db.prepare('SELECT * FROM slots WHERE id = ?').get(slot.id);
        return res.status(201).json({ ok: true, slot: updated });
    } catch (err) {
        console.error('[admin/park]', err);
        return res.status(500).json({ ok: false, msg: 'Server error.' });
    }
});


// ── POST /api/admin/force-exit/:vehicleNum ────────────────────────────────────
router.post('/force-exit/:vehicleNum', (req, res) => {
    try {
        const vNum = req.params.vehicleNum.toUpperCase();
        const slot = db.prepare("SELECT * FROM slots WHERE vehicle_num = ? AND occupied = 1").get(vNum);
        if (!slot) return res.status(404).json({ ok: false, msg: 'Vehicle not found.' });

        db.prepare(`UPDATE slots SET occupied=0, vehicle_num=NULL, user_id=NULL, entry_time=NULL WHERE id=?`).run(slot.id);
        addLog('exit', `Admin force-exit: ${vNum} from F${slot.floor}·S${slot.slot}`, 'admin');

        return res.json({ ok: true, msg: `${vNum} force-removed from F${slot.floor}·S${slot.slot}` });
    } catch (err) {
        console.error('[force-exit]', err);
        return res.status(500).json({ ok: false, msg: 'Server error.' });
    }
});


// ── PUT /api/admin/settings/rates ────────────────────────────────────────────
/**
 * Body: { BIKE, CAR, TRUCK }  (₹/hour)
 */
router.put('/settings/rates', (req, res) => {
    const { BIKE, CAR, TRUCK } = req.body;
    if (BIKE) setSetting('rate_BIKE', BIKE);
    if (CAR) setSetting('rate_CAR', CAR);
    if (TRUCK) setSetting('rate_TRUCK', TRUCK);

    addLog('auth', `Rates updated → Bike ₹${BIKE}/hr, Car ₹${CAR}/hr, Truck ₹${TRUCK}/hr`, 'admin');
    return res.json({ ok: true, rates: getRates() });
});


// ── PUT /api/admin/settings/upi ───────────────────────────────────────────────
/**
 * Body: { upi_id, upi_name }
 */
router.put('/settings/upi', (req, res) => {
    const { upi_id, upi_name } = req.body;
    if (!upi_id || !upi_id.includes('@'))
        return res.status(400).json({ ok: false, msg: 'Invalid UPI ID.' });

    setSetting('upi_id', upi_id);
    setSetting('upi_name', upi_name || 'SmartPark Parking');

    addLog('auth', `UPI updated to ${upi_id}`, 'admin');
    return res.json({ ok: true, msg: 'UPI settings saved.' });
});


// ── GET /api/admin/settings ───────────────────────────────────────────────────
router.get('/settings', (req, res) => {
    const rates = getRates();
    const upi_id = db.prepare("SELECT value FROM settings WHERE key = 'upi_id'").get()?.value;
    const upi_name = db.prepare("SELECT value FROM settings WHERE key = 'upi_name'").get()?.value;
    return res.json({ ok: true, rates, upi_id, upi_name });
});


// ── DELETE /api/admin/clear-data ─────────────────────────────────────────────
router.delete('/clear-data', (req, res) => {
    db.prepare('UPDATE slots SET occupied=0, vehicle_num=NULL, user_id=NULL, entry_time=NULL').run();
    db.prepare('DELETE FROM transactions').run();
    db.prepare('DELETE FROM logs').run();
    addLog('auth', 'All parking data cleared by admin', 'admin');
    return res.json({ ok: true, msg: 'All data cleared. Slots reset to free.' });
});


module.exports = router;
