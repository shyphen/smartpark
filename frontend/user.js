/**
 * SmartPark – User Dashboard JS
 */

// ---- Auth guard ----
const auth = SP_getAuth();
if (!auth || !auth.loggedIn || auth.role !== 'user') {
    window.location.href = 'index.html';
}

const park = new ParkingCore();
const user = SP_getUser(auth.userId);

// ---- Navbar ----
document.getElementById('nav-name').textContent = user ? user.name : 'Guest';
document.getElementById('nav-avatar').textContent = user ? (user.avatar || user.name[0]) : '?';

function logout() {
    SP_clearAuth();
    window.location.href = 'index.html';
}

// ---- State ----
let selectedVType = 'CAR';
let pendingBill = null;
let payMethod = 'upi';
let selectedBank = 'SBI';
let selectedWalletName = 'Paytm';
let timerInterval = null;

// ---- Vehicle type selection ----
function selectVType(t) {
    selectedVType = t;
    ['BIKE', 'CAR', 'TRUCK'].forEach(x => {
        document.getElementById('t-' + x).classList.toggle('active-type', x === t);
        document.getElementById('t-' + x).style.borderColor = x === t ? 'var(--blue)' : '';
        document.getElementById('t-' + x).style.color = x === t ? 'var(--blue)' : '';
    });
}

// ---- Park Vehicle ----
function parkVehicle() {
    const num = document.getElementById('park-num').value.trim().toUpperCase();
    if (!num) { showToast('Enter a vehicle number', 'error'); return; }

    // Check if user already has a parked vehicle
    const mySlot = findMySlot();
    if (mySlot) { showToast('You already have a vehicle parked', 'error'); return; }

    const result = park.park(num, selectedVType, auth.userId);
    if (!result.ok) { showToast(result.msg, 'error'); return; }

    document.getElementById('park-num').value = '';
    document.getElementById('slot-assigned-msg').textContent =
        `${num} parked at Floor ${result.slot.floor}, Slot ${result.slot.slot}`;
    document.getElementById('slot-assigned-display').textContent =
        `F${result.slot.floor} · S${result.slot.slot}`;
    document.getElementById('park-success-modal').classList.add('open');
    showToast(`✓ Parked at Floor ${result.slot.floor}, Slot ${result.slot.slot}`, 'success');
    render();
}

function closeParkModal() {
    document.getElementById('park-success-modal').classList.remove('open');
}

// ---- Find current user's slot ----
function findMySlot() {
    const vMap = park.vehicles;
    for (const vNum in vMap) {
        if (vMap[vNum].userId === auth.userId) return vMap[vNum];
    }
    return null;
}

// ---- Billing ---- (real-time per minute)
function calcBill(slot) {
    if (!slot || !slot.entryTime) return { mins: 0, hours: 0, bill: 0 };
    const ms = Math.max(0, Date.now() - slot.entryTime);
    const mins = Math.ceil(ms / 60000);
    const hours = Math.max(1, Math.ceil(mins / 60));
    const bill = hours * SP.RATES[slot.type];
    return { mins, hours, bill };
}

// ---- Live timer ----
function startTimer() {
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(() => {
        const slot = findMySlot();
        if (!slot) { clearInterval(timerInterval); return; }
        const ms = Math.max(0, Date.now() - slot.entryTime);
        const m = Math.floor(ms / 60000);
        const s = Math.floor((ms % 60000) / 1000);
        document.getElementById('mv-timer').textContent = String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
        const { bill } = calcBill(slot);
        document.getElementById('mv-amount').textContent = '₹' + bill.toFixed(2);
    }, 1000);
}

// ---- Render ----
function render() {
    const slot = findMySlot();
    const stats = park.stats();
    document.getElementById('map-stats').textContent = `${stats.free} of ${stats.total} slots available`;

    // My vehicle card
    if (slot) {
        document.getElementById('my-vehicle-card').classList.remove('hidden');
        document.getElementById('no-vehicle-card').classList.add('hidden');
        document.getElementById('mv-plate').textContent = slot.vehicleNumber;
        document.getElementById('mv-slot-info').textContent =
            `Floor ${slot.floor} · Slot ${slot.slot} · ${slot.type}`;
        const { bill } = calcBill(slot);
        document.getElementById('mv-amount').textContent = '₹' + bill.toFixed(2);
        startTimer();
    } else {
        document.getElementById('my-vehicle-card').classList.add('hidden');
        document.getElementById('no-vehicle-card').classList.remove('hidden');
        if (timerInterval) clearInterval(timerInterval);
    }

    renderMap();
}

function renderMap() {
    const slot = findMySlot();
    const floors = park.allSlots();
    const container = document.getElementById('parking-map');
    container.innerHTML = '';

    const typeIcon = { BIKE: '🛵', CAR: '🚗', TRUCK: '🚛' };

    [1, 2, 3].forEach(f => {
        const floorSlots = floors[f];
        const freeCount = Object.values(floorSlots).filter(s => !s.occupied).length;
        const sec = document.createElement('div');
        sec.className = 'floor-section';
        sec.innerHTML = `<div class="floor-header">
      <span class="floor-title">Floor ${f}</span>
      <span class="floor-avail">${freeCount}/${SP.SLOTS_PER_FLOOR} free</span>
    </div>
    <div class="slots-grid" id="floor-${f}-grid"></div>`;
        container.appendChild(sec);

        const grid = sec.querySelector(`#floor-${f}-grid`);
        for (let s = 1; s <= SP.SLOTS_PER_FLOOR; s++) {
            const so = floorSlots[s];
            const isMe = slot && so.vehicleNumber === slot?.vehicleNumber;
            const tile = document.createElement('div');
            const cls = so.occupied ? `occ-${so.type}` : `free-${so.type}`;
            tile.className = `slot-tile ${cls}${isMe ? ' user-slot' : ''}`;
            tile.title = so.occupied
                ? (isMe ? `Your vehicle: ${so.vehicleNumber}` : `Occupied`)
                : `Available – ${so.type}`;
            tile.innerHTML = `
        <span class="slot-icon-sm">${so.occupied ? typeIcon[so.type] : '🅿️'}</span>
        <span class="slot-num">F${f}·S${s}</span>
      `;
            grid.appendChild(tile);
        }
    });
}

// ---- Payment ----
function openPayModal() {
    const slot = findMySlot();
    if (!slot) { showToast('No active parking found', 'error'); return; }

    const { mins, hours, bill } = calcBill(slot);
    pendingBill = { slot: { ...slot }, mins, hours, bill, exitTime: Date.now() };

    // Populate bill strip
    document.getElementById('pb-plate').textContent = slot.vehicleNumber;
    const typeBadgeColors = { BIKE: 'badge-purple', CAR: 'badge-blue', TRUCK: 'badge-amber' };
    const typeIcons = { BIKE: '🛵', CAR: '🚗', TRUCK: '🚛' };
    const badge = document.getElementById('pb-badge');
    badge.textContent = typeIcons[slot.type] + ' ' + slot.type;
    badge.className = 'badge ' + typeBadgeColors[slot.type];
    document.getElementById('pb-amount').textContent = '₹' + bill.toFixed(2);
    document.getElementById('pb-duration').textContent = `⏱ ${mins} min (${hours} hr billed)`;
    document.getElementById('pb-slot').textContent = `📍 Floor ${slot.floor}, Slot ${slot.slot}`;
    document.getElementById('pay-btn-amt').textContent = '₹' + bill.toFixed(2);

    // UPI
    document.getElementById('m-upi-id').textContent = SP.UPI_ID;
    document.getElementById('m-upi-amt').textContent = '₹' + bill.toFixed(2);
    generateQR(bill, slot.vehicleNumber);
    const upiStr = `upi://pay?pa=${encodeURIComponent(SP.UPI_ID)}&pn=${encodeURIComponent(SP.UPI_NAME)}&am=${bill.toFixed(2)}&cu=INR&tn=${encodeURIComponent('Parking - ' + slot.vehicleNumber)}`;
    document.getElementById('upi-dl').href = upiStr;

    selMethod('upi');
    showStep(1);
    document.getElementById('pay-modal').classList.add('open');
}

function closePayModal() {
    document.getElementById('pay-modal').classList.remove('open');
    pendingBill = null;
}

function generateQR(bill, vNum) {
    const container = document.getElementById('the-qr');
    container.innerHTML = '';
    const upiStr = `upi://pay?pa=${encodeURIComponent(SP.UPI_ID)}&pn=${encodeURIComponent(SP.UPI_NAME)}&am=${bill.toFixed(2)}&cu=INR&tn=${encodeURIComponent('Parking - ' + vNum)}`;
    try {
        new QRCode(container, { text: upiStr, width: 160, height: 160, colorDark: '#000', colorLight: '#fff', correctLevel: QRCode.CorrectLevel.M });
    } catch (e) {
        container.innerHTML = `<div style="font-size:8px;word-break:break-all;padding:8px;color:#333;max-width:160px">${upiStr}</div>`;
    }
}

function selMethod(m) {
    payMethod = m;
    document.querySelectorAll('.pay-method-btn').forEach(b => b.classList.remove('active'));
    document.getElementById('pmbtn-' + m).classList.add('active');
    document.querySelectorAll('.pay-form').forEach(f => f.classList.remove('active'));
    document.getElementById('pf-' + m).classList.add('active');

    const btn = document.getElementById('pay-btn');
    const lbl = document.getElementById('pay-btn-lbl');
    if (m === 'upi') {
        lbl.textContent = "I've Paid ✓";
        btn.style.background = 'linear-gradient(135deg,#4285f4,var(--purple))';
        btn.style.boxShadow = '0 6px 24px rgba(66,133,244,.35)';
    } else {
        lbl.textContent = 'Pay Now';
        btn.style.background = 'linear-gradient(135deg,var(--green),#16a34a)';
        btn.style.boxShadow = '0 6px 24px rgba(34,197,94,.35)';
    }
}

function selBank(btn) {
    selectedBank = btn.textContent;
    document.querySelectorAll('.bank-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
}
function selWallet(btn, name) {
    selectedWalletName = name;
    document.querySelectorAll('.wallet-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
}

function fmtCard(el) {
    let v = el.value.replace(/\D/g, '').substring(0, 16);
    el.value = v.replace(/(.{4})/g, '$1 ').trim();
}
function fmtExp(el) {
    let v = el.value.replace(/\D/g, '').substring(0, 4);
    if (v.length >= 2) v = v.slice(0, 2) + '/' + v.slice(2);
    el.value = v;
}

function validatePay() {
    if (payMethod === 'card') {
        const n = (document.getElementById('cn')?.value || '').replace(/\s/g, '');
        const e = document.getElementById('cexp')?.value || '';
        const c = document.getElementById('ccvv')?.value || '';
        const nm = document.getElementById('cname')?.value || '';
        if (n.length < 16) { showToast('Enter a valid 16-digit card number', 'error'); return false; }
        if (e.length < 5) { showToast('Enter a valid expiry MM/YY', 'error'); return false; }
        if (c.length < 3) { showToast('Enter CVV', 'error'); return false; }
        if (!nm.trim()) { showToast('Enter name on card', 'error'); return false; }
    }
    if (payMethod === 'wallet') {
        const mob = document.getElementById('w-mob')?.value || '';
        if (mob.length < 10) { showToast('Enter a valid mobile number', 'error'); return false; }
    }
    return true;
}

function submitPayment() {
    if (!validatePay()) return;
    showStep(2);
    runProcessing();
}

function runProcessing() {
    const steps = ['ps1', 'ps2', 'ps3', 'ps4'];
    const msgs = ['Initiating payment…', 'Verifying transaction…', 'Checking with bank…', 'Confirming receipt…'];
    const icons = { upi: '📱', card: '💳', netbanking: '🏦', wallet: '👛' };
    document.getElementById('proc-icon').textContent = icons[payMethod] || '💳';
    let i = 0;
    steps.forEach(id => document.getElementById(id).className = 'proc-step');

    function next() {
        if (i > 0) document.getElementById(steps[i - 1]).className = 'proc-step done';
        if (i < steps.length) {
            document.getElementById(steps[i]).className = 'proc-step active';
            document.getElementById('proc-msg').textContent = msgs[i];
            i++;
            setTimeout(next, 800 + Math.random() * 400);
        } else setTimeout(confirmSuccess, 500);
    }
    next();
}

function methodLabel() {
    const labels = {
        upi: `UPI – ${SP.UPI_ID}`,
        card: 'Credit/Debit Card (demo)',
        netbanking: `Net Banking – ${selectedBank} (demo)`,
        wallet: `Wallet – ${selectedWalletName} (demo)`,
    };
    return labels[payMethod] || 'Online';
}

function confirmSuccess() {
    if (!pendingBill) return;
    const { slot, mins, hours, bill, exitTime } = pendingBill;

    // Free the slot
    const result = park.vacate(slot.vehicleNumber);
    if (!result.ok) { showToast('Error processing exit', 'error'); return; }

    // Record transaction
    const txnId = 'SP' + Date.now().toString(36).toUpperCase();
    const txn = {
        txnId, userId: auth.userId, userName: user?.name || 'User',
        vehicleNumber: slot.vehicleNumber, vehicleType: slot.type,
        floor: slot.floor, slotNum: slot.slot,
        mins, hours, amount: bill, method: methodLabel(),
        ts: exitTime, upiId: payMethod === 'upi' ? SP.UPI_ID : null,
    };
    SP_addTxn(txn);
    SP_log('exit', `${slot.vehicleNumber} exited · ₹${bill.toFixed(2)} via ${methodLabel()}`, auth.userId);

    // Build receipt
    const typeIcons = { BIKE: '🛵', CAR: '🚗', TRUCK: '🚛' };
    const now = SP_fmt(exitTime);
    document.getElementById('succ-sub').innerHTML =
        payMethod === 'upi'
            ? `₹${bill.toFixed(2)} received to <strong style="color:var(--cyan)">${SP.UPI_ID}</strong>`
            : `₹${bill.toFixed(2)} payment confirmed`;

    document.getElementById('receipt-content').innerHTML = `
    <div class="receipt-row"><span class="rk">Vehicle</span><span class="rv">${slot.vehicleNumber}</span></div>
    <div class="receipt-row"><span class="rk">Type</span><span class="rv">${typeIcons[slot.type]} ${slot.type}</span></div>
    <div class="receipt-row"><span class="rk">Slot</span><span class="rv">F${slot.floor} → S${slot.slot}</span></div>
    <div class="receipt-row"><span class="rk">Duration</span><span class="rv">${mins} min (${hours} hr)</span></div>
    <div class="receipt-row"><span class="rk">Rate</span><span class="rv">₹${SP.RATES[slot.type]}/hr</span></div>
    <div class="receipt-row"><span class="rk">Paid via</span><span class="rv">${methodLabel()}</span></div>
    <div class="receipt-total"><span class="rk">Total Paid</span><span class="rv">₹${bill.toFixed(2)}</span></div>
    <div class="txn-id">${txnId} · ${now}</div>
  `;

    window._lastReceipt = { ...txn, txnId, now, typeIcon: typeIcons[slot.type] };
    showStep(3);
    showToast('Payment confirmed! Slot freed ✓', 'success');
    pendingBill = null;
    render();
}

function showStep(n) {
    ['pay-s1', 'pay-s2', 'pay-s3'].forEach((id, i) => {
        document.getElementById(id).classList.toggle('hidden', i + 1 !== n);
    });
}

function copyUpi() {
    const fallback = () => {
        const el = document.createElement('textarea');
        el.value = SP.UPI_ID;
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
    };
    if (navigator.clipboard) navigator.clipboard.writeText(SP.UPI_ID).catch(fallback);
    else fallback();
    showToast('UPI ID copied: ' + SP.UPI_ID, 'success');
}

function clickUpiOpen() { showToast('Open UPI app link sent (works on mobile)', 'info'); }

function downloadReceipt() {
    const r = window._lastReceipt;
    if (!r) return;
    const txt = [
        '=== SMARTPARK RECEIPT ===',
        `Vehicle    : ${r.vehicleNumber}`,
        `Type       : ${r.vehicleType}`,
        `Slot       : Floor ${r.floor}, Slot ${r.slotNum}`,
        `Duration   : ${r.mins} min (${r.hours} hr)`,
        `Rate       : ₹${SP.RATES[r.vehicleType]}/hr`,
        `Paid Via   : ${r.method}`,
        `Amount     : ₹${r.amount.toFixed(2)}`,
        `TXN ID     : ${r.txnId}`,
        `Date/Time  : ${r.now}`,
        '========================',
        'Thank you for using SmartPark!',
    ].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' }));
    a.download = `SmartPark_${r.txnId}.txt`;
    a.click();
}

// ---- Toast ----
let _t;
function showToast(msg, type = 'info') {
    const el = document.getElementById('sp-toast');
    el.textContent = msg;
    el.className = 'show t-' + type;
    clearTimeout(_t);
    _t = setTimeout(() => el.className = '', 3200);
}

// CSS for active type button
const style = document.createElement('style');
style.textContent = `.active-type { border-color: var(--blue) !important; color: var(--blue) !important; background: rgba(59,130,246,0.1) !important; }`;
document.head.appendChild(style);

// Poll and render every 5s (to pick up admin changes)
render();
setInterval(render, 5000);
