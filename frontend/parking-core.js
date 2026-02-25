/**
 * SmartPark – Shared Parking Core
 * DSA: HashMap (O(1)), MinHeap (O(log n)), TreeMap (sorted floors)
 * State is persisted to localStorage so User & Admin share data.
 */

// ============================================================
// MIN HEAP
// ============================================================
class MinHeap {
    constructor() { this._d = []; }
    _c(a, b) { return a.floor !== b.floor ? a.floor - b.floor : a.slot - b.slot; }
    offer(x) { this._d.push(x); this._up(this._d.length - 1); }
    poll() {
        if (!this._d.length) return null;
        const t = this._d[0], l = this._d.pop();
        if (this._d.length) { this._d[0] = l; this._dn(0); }
        return t;
    }
    peek() { return this._d[0] || null; }
    isEmpty() { return !this._d.length; }
    size() { return this._d.length; }
    _up(i) {
        while (i > 0) {
            const p = (i - 1) >> 1;
            if (this._c(this._d[i], this._d[p]) < 0) { [this._d[i], this._d[p]] = [this._d[p], this._d[i]]; i = p; }
            else break;
        }
    }
    _dn(i) {
        const n = this._d.length;
        while (true) {
            let s = i, l = 2 * i + 1, r = 2 * i + 2;
            if (l < n && this._c(this._d[l], this._d[s]) < 0) s = l;
            if (r < n && this._c(this._d[r], this._d[s]) < 0) s = r;
            if (s !== i) { [this._d[i], this._d[s]] = [this._d[s], this._d[i]]; i = s; } else break;
        }
    }
}

// ============================================================
// CONSTANTS
// ============================================================
const SP = {
    NUM_FLOORS: 3,
    SLOTS_PER_FLOOR: 6,
    RATES: { BIKE: 20, CAR: 50, TRUCK: 100 },
    UPI_ID: 'anuraganand8522@oksbi',
    UPI_NAME: 'SmartPark Parking',
    ADMIN_ID: 'admin',
    ADMIN_PASS: 'smartpark@2024',
};

// ============================================================
// SLOT TYPE ASSIGNMENT
// ============================================================
function slotType(s) {
    const m = s % SP.SLOTS_PER_FLOOR;
    if (m === 1) return 'TRUCK';
    if (m === 2 || m === 3) return 'BIKE';
    return 'CAR';
}

// ============================================================
// PARKING LOT STATE (localStorage-backed)
// ============================================================
class ParkingCore {
    constructor() {
        this.floors = {};   // TreeMap: floor→{slot→slotObj}
        this.heaps = { BIKE: new MinHeap(), CAR: new MinHeap(), TRUCK: new MinHeap() };
        this.vehicles = {};   // HashMap: vehicleNum→slotObj
        this._load();
    }

    /* ---------- Init ---------- */
    _load() {
        const saved = SP_store('sp_parking_slots');
        for (let f = 1; f <= SP.NUM_FLOORS; f++) {
            this.floors[f] = {};
            for (let s = 1; s <= SP.SLOTS_PER_FLOOR; s++) {
                const key = `${f}-${s}`;
                const sData = saved && saved[key];
                const slotObj = {
                    floor: f, slot: s,
                    type: slotType(s),
                    occupied: sData ? sData.occupied : false,
                    vehicleNumber: sData ? sData.vehicleNumber : null,
                    userId: sData ? sData.userId : null,
                    entryTime: sData ? sData.entryTime : null,
                };
                this.floors[f][s] = slotObj;
                if (!slotObj.occupied) this.heaps[slotObj.type].offer(slotObj);
                else this.vehicles[slotObj.vehicleNumber] = slotObj;
            }
        }
    }

    _save() {
        const map = {};
        for (let f = 1; f <= SP.NUM_FLOORS; f++)
            for (let s = 1; s <= SP.SLOTS_PER_FLOOR; s++) {
                const o = this.floors[f][s];
                map[`${f}-${s}`] = { occupied: o.occupied, vehicleNumber: o.vehicleNumber, userId: o.userId, entryTime: o.entryTime };
            }
        SP_store('sp_parking_slots', map);
    }

    /* ---------- Operations ---------- */
    park(vehicleNum, type, userId) {
        if (this.vehicles[vehicleNum]) return { ok: false, msg: 'Vehicle already parked.' };
        const heap = this.heaps[type];
        if (heap.isEmpty()) return { ok: false, msg: `No ${type} slots available.` };
        const slot = heap.poll();
        slot.occupied = true; slot.vehicleNumber = vehicleNum;
        slot.userId = userId; slot.entryTime = Date.now();
        this.vehicles[vehicleNum] = slot;
        this._save();
        SP_log('park', `${vehicleNum} (${type}) → F${slot.floor} S${slot.slot}`, userId);
        return { ok: true, slot };
    }

    vacate(vehicleNum) {
        const slot = this.vehicles[vehicleNum];
        if (!slot) return { ok: false, msg: 'Vehicle not found.' };
        const duration = Math.max(0, Date.now() - slot.entryTime);
        const mins = Math.ceil(duration / 60000);
        const hours = Math.max(1, Math.ceil(mins / 60));
        const bill = hours * SP.RATES[slot.type];
        const info = { vehicleNum, slot: { ...slot }, duration, mins, hours, bill };
        slot.occupied = false; slot.vehicleNumber = null;
        slot.userId = null; slot.entryTime = null;
        this.heaps[slot.type].offer(slot);
        delete this.vehicles[vehicleNum];
        this._save();
        return { ok: true, ...info };
    }

    getSlot(vehicleNum) { return this.vehicles[vehicleNum] || null; }

    stats() {
        const total = SP.NUM_FLOORS * SP.SLOTS_PER_FLOOR;
        const occ = Object.keys(this.vehicles).length;
        return { total, occupied: occ, free: total - occ };
    }

    allSlots() { return this.floors; }
}

// ============================================================
// SHARED STORAGE HELPERS
// ============================================================
function SP_store(key, val) {
    if (val === undefined) {
        try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
    }
    localStorage.setItem(key, JSON.stringify(val));
}

function SP_log(type, msg, userId = null) {
    const logs = SP_store('sp_logs') || [];
    logs.unshift({ type, msg, userId, ts: Date.now() });
    if (logs.length > 200) logs.pop();
    SP_store('sp_logs', logs);
}

function SP_addTxn(txn) {
    const txns = SP_store('sp_transactions') || [];
    txns.unshift(txn);
    SP_store('sp_transactions', txns);
}

function SP_getAuth() { return SP_store('sp_auth'); }
function SP_setAuth(data) { SP_store('sp_auth', data); }
function SP_clearAuth() { localStorage.removeItem('sp_auth'); }

function SP_getUser(id) {
    const users = SP_store('sp_users') || [];
    return users.find(u => u.id === id) || null;
}

function SP_getUserByEmail(email) {
    const users = SP_store('sp_users') || [];
    return users.find(u => u.email === email.toLowerCase());
}

function SP_getUserByPhone(phone) {
    const users = SP_store('sp_users') || [];
    return users.find(u => u.phone === phone);
}

function SP_addUser(user) {
    const users = SP_store('sp_users') || [];
    users.push(user);
    SP_store('sp_users', users);
}

function SP_totalRevenue() {
    const txns = SP_store('sp_transactions') || [];
    return txns.reduce((s, t) => s + (t.amount || 0), 0);
}

function SP_todayRevenue() {
    const txns = SP_store('sp_transactions') || [];
    const today = new Date().toDateString();
    return txns.filter(t => new Date(t.ts).toDateString() === today).reduce((s, t) => s + (t.amount || 0), 0);
}

function SP_fmt(ts) {
    return new Date(ts).toLocaleString('en-IN', { hour12: true, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// Shared parking instance exposed globally
window.ParkingCore = ParkingCore;
window.SP = SP;
window.SP_store = SP_store;
window.SP_log = SP_log;
window.SP_addTxn = SP_addTxn;
window.SP_getAuth = SP_getAuth;
window.SP_setAuth = SP_setAuth;
window.SP_clearAuth = SP_clearAuth;
window.SP_getUser = SP_getUser;
window.SP_getUserByEmail = SP_getUserByEmail;
window.SP_getUserByPhone = SP_getUserByPhone;
window.SP_addUser = SP_addUser;
window.SP_totalRevenue = SP_totalRevenue;
window.SP_todayRevenue = SP_todayRevenue;
window.SP_fmt = SP_fmt;
window.slotType = slotType;
