/**
 * SmartPark – Parking Routes (User-facing)
 * =========================================
 * GET  /api/parking/slots        → all 18 slot states
 * GET  /api/parking/stats        → total / occupied / free counts
 * GET  /api/parking/my-vehicle   → currently parked slot for logged-in user
 * POST /api/parking/park         → park a vehicle (requires auth)
 * POST /api/parking/exit         → calculate bill + free slot (requires auth)
 * POST /api/parking/confirm-exit → record payment, finalize exit (requires auth)
 *
 * Slot allocation uses a MinHeap (lowest floor + lowest slot first).
 */

const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { db, getRates, getSetting, addLog } = require('../db');
const { requireAuth } = require('../middleware/auth');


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
    peek() { return this._d[0] || null; }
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

// Rebuild heaps from current DB state (free slots only)
function buildHeaps() {
    const heaps = { BIKE: new MinHeap(), CAR: new MinHeap(), TRUCK: new MinHeap() };
    const free = db.prepare('SELECT * FROM slots WHERE occupied = 0').all();
    free.forEach(s => heaps[s.type].offer(s));
    return heaps;
}

// ── Billing helper ────────────────────────────────────────────────────────────
function calcBill(entryTime, vehicleType) {
    const rates = getRates();
    const ms = Math.max(0, Date.now() - entryTime);
    const mins = Math.ceil(ms / 60000);
    const hours = Math.max(1, Math.ceil(mins / 60));
    const amount = hours * (rates[vehicleType] || 50);
    return { mins, hours, amount, rate: rates[vehicleType] };
}


// ── GET /api/parking/slots ────────────────────────────────────────────────────
router.get('/slots', (req, res) => {
    const slots = db.prepare('SELECT * FROM slots ORDER BY floor, slot').all();
    return res.json({ ok: true, slots });
});


// ── GET /api/parking/stats ────────────────────────────────────────────────────
router.get('/stats', (req, res) => {
    const total = db.prepare('SELECT COUNT(*) as c FROM slots').get().c;
    const occupied = db.prepare('SELECT COUNT(*) as c FROM slots WHERE occupied = 1').get().c;
    return res.json({ ok: true, stats: { total, occupied, free: total - occupied } });
});


// ── GET /api/parking/my-vehicle ───────────────────────────────────────────────
router.get('/my-vehicle', requireAuth, (req, res) => {
    const slot = db.prepare('SELECT * FROM slots WHERE user_id = ? AND occupied = 1').get(req.user.id);
    if (!slot) return res.json({ ok: true, slot: null });

    const { mins, hours, amount } = calcBill(slot.entry_time, slot.type);
    return res.json({ ok: true, slot, billing: { mins, hours, amount } });
});


// ── POST /api/parking/park ────────────────────────────────────────────────────
/**
 * Body: { vehicleNumber, vehicleType }
 * Allocates the best available slot using MinHeap.
 */
router.post('/park', requireAuth, (req, res) => {
    try {
        const { vehicleNumber, vehicleType } = req.body;
        if (!vehicleNumber) return res.status(400).json({ ok: false, msg: 'Vehicle number required.' });
        if (!['BIKE', 'CAR', 'TRUCK'].includes(vehicleType))
            return res.status(400).json({ ok: false, msg: 'Invalid vehicle type.' });

        // Check for duplicate
        const already = db.prepare("SELECT id FROM slots WHERE vehicle_num = ? AND occupied = 1").get(vehicleNumber.toUpperCase());
        if (already) return res.status(409).json({ ok: false, msg: 'Vehicle is already parked.' });

        // Check user doesn't already have a vehicle parked
        const mySlot = db.prepare("SELECT id FROM slots WHERE user_id = ? AND occupied = 1").get(req.user.id);
        if (mySlot && req.user.role !== 'admin')
            return res.status(409).json({ ok: false, msg: 'You already have a vehicle parked.' });

        // Allocate via MinHeap
        const heaps = buildHeaps();
        const slot = heaps[vehicleType].poll();
        if (!slot) return res.status(400).json({ ok: false, msg: `No ${vehicleType} slots available.` });

        const entryTime = Date.now();
        db.prepare(`
      UPDATE slots
      SET occupied = 1, vehicle_num = ?, user_id = ?, entry_time = ?
      WHERE id = ?
    `).run(vehicleNumber.toUpperCase(), req.user.id, entryTime, slot.id);

        const updated = db.prepare('SELECT * FROM slots WHERE id = ?').get(slot.id);

        addLog('park', `${vehicleNumber.toUpperCase()} (${vehicleType}) → F${slot.floor}·S${slot.slot}`, req.user.id);

        return res.status(201).json({
            ok: true,
            msg: `Parked at Floor ${slot.floor}, Slot ${slot.slot}`,
            slot: updated,
        });
    } catch (err) {
        console.error('[park]', err);
        return res.status(500).json({ ok: false, msg: 'Server error while parking.' });
    }
});


// ── POST /api/parking/exit ────────────────────────────────────────────────────
/**
 * Body: { vehicleNumber }
 * Calculates the bill — does NOT free the slot yet.
 * Frontend shows payment UI → then calls /confirm-exit.
 */
router.post('/exit', requireAuth, (req, res) => {
    try {
        const { vehicleNumber } = req.body;
        if (!vehicleNumber) return res.status(400).json({ ok: false, msg: 'Vehicle number required.' });

        const slot = db.prepare("SELECT * FROM slots WHERE vehicle_num = ? AND occupied = 1").get(vehicleNumber.toUpperCase());
        if (!slot) return res.status(404).json({ ok: false, msg: 'Vehicle not found in parking lot.' });

        // Users can only exit their own vehicle (admin can exit any)
        if (req.user.role !== 'admin' && slot.user_id !== req.user.id)
            return res.status(403).json({ ok: false, msg: 'You can only exit your own vehicle.' });

        const billing = calcBill(slot.entry_time, slot.type);

        return res.json({ ok: true, slot, billing });
    } catch (err) {
        console.error('[exit]', err);
        return res.status(500).json({ ok: false, msg: 'Server error during exit check.' });
    }
});


// ── POST /api/parking/confirm-exit ───────────────────────────────────────────
/**
 * Body: { vehicleNumber, method, txnId? }
 * Called after payment UI completes. Frees the slot and records transaction.
 */
router.post('/confirm-exit', requireAuth, (req, res) => {
    try {
        const { vehicleNumber, method = 'upi', txnId: clientTxnId } = req.body;
        if (!vehicleNumber) return res.status(400).json({ ok: false, msg: 'Vehicle number required.' });

        const slot = db.prepare("SELECT * FROM slots WHERE vehicle_num = ? AND occupied = 1").get(vehicleNumber.toUpperCase());
        if (!slot) return res.status(404).json({ ok: false, msg: 'Vehicle not found.' });

        if (req.user.role !== 'admin' && slot.user_id !== req.user.id)
            return res.status(403).json({ ok: false, msg: 'You can only exit your own vehicle.' });

        const { mins, hours, amount, rate } = calcBill(slot.entry_time, slot.type);
        const txnId = clientTxnId || ('SP' + Date.now().toString(36).toUpperCase());
        const user = db.prepare('SELECT name FROM users WHERE id = ?').get(slot.user_id);
        // Record transaction
        db.prepare(`
      INSERT INTO transactions
        (txn_id, user_id, user_name, vehicle_num, vehicle_type, floor, slot_num, mins, hours, amount, method, upi_id, ts)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
    `).run(
            txnId, slot.user_id, user?.name || 'Unknown',
            slot.vehicle_num, slot.type, slot.floor, slot.slot,
            mins, hours, amount, method,
            method.includes('upi') ? getSetting('upi_id') : null,
            Date.now()
        );

        // Free the slot
        db.prepare(`
      UPDATE slots SET occupied = 0, vehicle_num = NULL, user_id = NULL, entry_time = NULL
      WHERE id = ?
    `).run(slot.id);

        addLog('exit', `${slot.vehicle_num} exited · ₹${amount.toFixed(2)} via ${method}`, slot.user_id);

        return res.json({
            ok: true,
            txnId,
            receipt: {
                vehicleNumber: slot.vehicle_num,
                vehicleType: slot.type,
                floor: slot.floor,
                slotNum: slot.slot,
                mins, hours, amount, rate, method, txnId,
                ts: Date.now(),
            },
        });
    } catch (err) {
        console.error('[confirm-exit]', err);
        return res.status(500).json({ ok: false, msg: 'Server error during exit confirmation.' });
    }
});


// ── GET /api/parking/my-history ──────────────────────────────────────────────
router.get('/my-history', requireAuth, (req, res) => {
    const txns = db.prepare(
        'SELECT * FROM transactions WHERE user_id = ? ORDER BY ts DESC LIMIT 50'
    ).all(req.user.id);
    return res.json({ ok: true, transactions: txns });
});


module.exports = router;
