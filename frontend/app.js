/**
 * Smart Parking Lot – Frontend JavaScript
 *
 * DSA Concepts:
 *  - HashMap  → JS object  (O(1) vehicle lookup)
 *  - Min Heap → MinHeap class (O(log n) nearest-slot allocation)
 *  - TreeMap  → sorted floors (floor-wise ordered display)
 *
 * Payment Gateway:
 *   - UPI: REAL payment via QR code + deep link → money goes to anuraganand8522@oksbi
 *   - Card / Net Banking / Wallet: Simulated (demo mode)
 */

// ============================================================
// UPI CONFIG – edit this to change merchant UPI details
// ============================================================
const UPI_ID = 'anuraganand8522@oksbi';
const UPI_NAME = 'SmartPark Parking';
const UPI_NOTE = 'Parking Fee';

// ============================================================
// MIN HEAP (simulates Java PriorityQueue<ParkingSlot>)
// ============================================================
class MinHeap {
  constructor() { this._data = []; }

  _cmp(a, b) {
    if (a.floor !== b.floor) return a.floor - b.floor;
    return a.slot - b.slot;
  }

  offer(item) { this._data.push(item); this._bubbleUp(this._data.length - 1); }

  poll() {
    if (this.isEmpty()) return null;
    const top = this._data[0];
    const last = this._data.pop();
    if (this._data.length > 0) { this._data[0] = last; this._siftDown(0); }
    return top;
  }

  isEmpty() { return this._data.length === 0; }

  _bubbleUp(i) {
    while (i > 0) {
      const p = Math.floor((i - 1) / 2);
      if (this._cmp(this._data[i], this._data[p]) < 0) {
        [this._data[i], this._data[p]] = [this._data[p], this._data[i]]; i = p;
      } else break;
    }
  }

  _siftDown(i) {
    const n = this._data.length;
    while (true) {
      let s = i, l = 2 * i + 1, r = 2 * i + 2;
      if (l < n && this._cmp(this._data[l], this._data[s]) < 0) s = l;
      if (r < n && this._cmp(this._data[r], this._data[s]) < 0) s = r;
      if (s !== i) { [this._data[i], this._data[s]] = [this._data[s], this._data[i]]; i = s; }
      else break;
    }
  }
}

// ============================================================
// PARKING LOT STATE
// ============================================================
const NUM_FLOORS = 3;
const SLOTS_PER_FLOOR = 6;
const RATES = { BIKE: 20, CAR: 50, TRUCK: 100 }; // ₹ per hour

const vehicleMap = {};                                           // HashMap
const heaps = { BIKE: new MinHeap(), CAR: new MinHeap(), TRUCK: new MinHeap() }; // Min Heaps
const floorsData = {};                                           // TreeMap equivalent
let totalRevenue = 0;

// Pending removal data (held until payment completes)
let pendingRemoval = null;

function slotType(slotNum) {
  const mod = slotNum % 6;
  if (mod === 1) return 'TRUCK';
  if (mod === 2 || mod === 3) return 'BIKE';
  return 'CAR';
}

function initParkingLot() {
  for (let f = 1; f <= NUM_FLOORS; f++) {
    floorsData[f] = {};
    for (let s = 1; s <= SLOTS_PER_FLOOR; s++) {
      const type = slotType(s);
      const slotObj = { floor: f, slot: s, type, occupied: false, vehicleNumber: null, entryTime: null };
      floorsData[f][s] = slotObj;
      heaps[type].offer(slotObj);
    }
  }
  updateHeaderStats();
  renderGrid();
  addLog('info', 'System initialised', `<strong>${NUM_FLOORS} floors</strong>, <strong>${NUM_FLOORS * SLOTS_PER_FLOOR} slots</strong> ready. HashMap + MinHeap + TreeMap active.`);
}

// ============================================================
// PARK VEHICLE
// ============================================================
let selectedType = 'CAR';

function selectType(type) {
  selectedType = type;
  document.querySelectorAll('.type-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('type-' + type.toLowerCase()).classList.add('active');
}

function parkVehicle() {
  const num = document.getElementById('vehicle-number').value.trim().toUpperCase();
  if (!num) { showToast('Enter a vehicle number first.', 'error'); return; }

  if (vehicleMap[num]) {
    showToast('Vehicle already parked!', 'error');
    addLog('error', 'Double-park blocked', `<strong>${num}</strong> already at Floor ${vehicleMap[num].floor}, Slot ${vehicleMap[num].slot}.`);
    return;
  }

  const heap = heaps[selectedType];
  if (heap.isEmpty()) {
    showToast('Parking full for ' + selectedType + 's!', 'error');
    addLog('error', 'Parking full', `No slot available for <strong>${selectedType}</strong>.`);
    return;
  }

  const slot = heap.poll();         // O(log n) — Min Heap allocation
  slot.occupied = true;
  slot.vehicleNumber = num;
  slot.entryTime = new Date();
  vehicleMap[num] = slot;           // O(1) — HashMap insert

  document.getElementById('vehicle-number').value = '';
  updateHeaderStats();
  renderGrid();
  showToast(`Parked at Floor ${slot.floor}, Slot ${slot.slot} ✓`, 'success');
  addLog('success', 'Vehicle parked', `<strong>${num}</strong> (${selectedType}) → Floor <strong>${slot.floor}</strong>, Slot <strong>${slot.slot}</strong>`);
}

// ============================================================
// REMOVE VEHICLE → triggers Payment Gateway
// ============================================================
function removeVehicle() {
  const num = document.getElementById('remove-number').value.trim().toUpperCase();
  if (!num) { showToast('Enter a vehicle number first.', 'error'); return; }

  if (!vehicleMap[num]) {           // O(1) — HashMap lookup
    showToast('Vehicle not found in system.', 'error');
    addLog('error', 'Not found', `Vehicle <strong>${num}</strong> is not in the parking lot.`);
    return;
  }

  const slot = vehicleMap[num];
  const exitTime = new Date();
  const durationMs = Math.max(1000, exitTime - slot.entryTime);
  const durationMins = Math.ceil(durationMs / 60000);
  const hours = Math.max(1, Math.ceil(durationMins / 60));
  const bill = hours * RATES[slot.type];

  // Hold removal until payment confirmed
  pendingRemoval = { num, slot, durationMins, hours, bill, exitTime };

  document.getElementById('remove-number').value = '';
  openPaymentModal(pendingRemoval);
}

// ============================================================
// PAYMENT GATEWAY
// ============================================================
let selectedPayMethod = 'upi';
let selectedUpiAppName = 'gpay';
let selectedBankName = 'SBI';
let selectedWalletName = 'Paytm';

function openPaymentModal(data) {
  const { num, slot, durationMins, hours, bill } = data;
  const typeIcons = { BIKE: '🛵', CAR: '🚗', TRUCK: '🚛' };
  const typeColors = { BIKE: 'rgba(168,85,247,0.3)', CAR: 'rgba(79,142,247,0.3)', TRUCK: 'rgba(245,158,11,0.3)' };

  // Populate bill summary strip
  document.getElementById('ps-vehicle').textContent = num;
  const badge = document.getElementById('ps-type-badge');
  badge.textContent = typeIcons[slot.type] + ' ' + slot.type;
  badge.style.background = typeColors[slot.type];

  document.getElementById('ps-amount').textContent = '₹' + bill.toFixed(2);
  document.getElementById('ps-duration').textContent = `⏱ ${durationMins} min (${hours} hr charged)`;
  document.getElementById('ps-slot').textContent = `📍 Floor ${slot.floor}, Slot ${slot.slot}`;
  document.getElementById('pay-btn-amount').textContent = '₹' + bill.toFixed(2);

  // Show merchant amount in UPI form
  document.getElementById('upi-merchant-amount').textContent = '₹' + bill.toFixed(2);
  document.getElementById('upi-merchant-id').textContent = UPI_ID;

  // Generate real UPI QR Code for this transaction
  generateUpiQR(bill, num);

  // Set UPI deep link (tapping on mobile opens UPI apps with pre-filled details)
  const upiUrl = `upi://pay?pa=${encodeURIComponent(UPI_ID)}&pn=${encodeURIComponent(UPI_NAME)}&am=${bill.toFixed(2)}&cu=INR&tn=${encodeURIComponent(UPI_NOTE + ' - ' + num)}`;
  document.getElementById('upi-deep-link').href = upiUrl;

  // Reset
  showPayStep(1);
  selectPayMethod('upi');
  document.getElementById('payment-modal').classList.add('open');
}

/**
 * generateUpiQR — builds a UPI payment QR code using qrcodejs.
 * The QR encodes the standard upi:// deep link so any Indian UPI app can scan it.
 */
function generateUpiQR(bill, vehicleNum) {
  const container = document.getElementById('upi-qr-code');
  container.innerHTML = ''; // clear old QR

  const upiString = `upi://pay?pa=${encodeURIComponent(UPI_ID)}&pn=${encodeURIComponent(UPI_NAME)}&am=${bill.toFixed(2)}&cu=INR&tn=${encodeURIComponent(UPI_NOTE + ' - ' + vehicleNum)}`;

  try {
    new QRCode(container, {
      text: upiString,
      width: 180,
      height: 180,
      colorDark: '#000000',
      colorLight: '#ffffff',
      correctLevel: QRCode.CorrectLevel.M
    });
  } catch (e) {
    // Fallback: show the UPI string as text if lib fails
    container.innerHTML = `<div style="font-size:9px;word-break:break-all;padding:8px;color:#333;max-width:180px">${upiString}</div>`;
  }
}

/** Copy UPI ID to clipboard */
function copyUpiId() {
  navigator.clipboard.writeText(UPI_ID).then(() => {
    showToast('UPI ID copied! ' + UPI_ID, 'success');
  }).catch(() => {
    // Fallback for file:// protocol
    const el = document.createElement('textarea');
    el.value = UPI_ID;
    document.body.appendChild(el);
    el.select();
    document.execCommand('copy');
    document.body.removeChild(el);
    showToast('UPI ID copied: ' + UPI_ID, 'success');
  });
}

/** Open UPI deep link — works on mobile browsers to launch UPI apps */
function openUpiApp(e) {
  // On desktop this will fail gracefully; on mobile it opens GPay/PhonePe etc.
  showToast('Opening UPI app… (works on mobile)', 'info');
  // Allow the default anchor href to fire
}

function closePaymentModal() {
  document.getElementById('payment-modal').classList.remove('open');
  pendingRemoval = null;
}

function selectPayMethod(method) {
  selectedPayMethod = method;
  document.querySelectorAll('.pay-method-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('pm-' + method).classList.add('active');
  document.querySelectorAll('.pay-form').forEach(f => f.classList.remove('active'));
  document.getElementById('form-' + method).classList.add('active');

  // Update Pay Now button label based on method
  const payBtn = document.getElementById('pay-now-btn');
  const lbl = document.getElementById('pay-btn-label');
  if (method === 'upi') {
    lbl.textContent = "I've Paid ✓";
    payBtn.style.background = 'linear-gradient(135deg, #4285f4, #6c47ff)';
    payBtn.style.boxShadow = '0 6px 24px rgba(66,133,244,0.35)';
  } else {
    lbl.textContent = 'Pay Now';
    payBtn.style.background = 'linear-gradient(135deg, #22c55e, #16a34a)';
    payBtn.style.boxShadow = '0 6px 24px rgba(34,197,94,0.35)';
  }
}

function selectUpiApp(btn, name) {
  selectedUpiAppName = name;
  document.querySelectorAll('.upi-app-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
}

// UPI uses self-confirmation ("I've Paid" button = Pay Now on UPI tab)
// The Pay Now button text changes to "I've Paid ✓" for UPI

function selectBank(btn) {
  selectedBankName = btn.textContent;
  document.querySelectorAll('.bank-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
}

function selectWallet(btn) {
  selectedWalletName = btn.querySelector('span:last-child').textContent;
  document.querySelectorAll('.wallet-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
}

function formatCard(el) {
  let v = el.value.replace(/\D/g, '').substring(0, 16);
  el.value = v.replace(/(.{4})/g, '$1 ').trim();
}

function formatExpiry(el) {
  let v = el.value.replace(/\D/g, '').substring(0, 4);
  if (v.length >= 2) v = v.substring(0, 2) + '/' + v.substring(2);
  el.value = v;
}

// Validate inputs before paying
function validatePaymentForm() {
  // UPI: No input needed from user — they scan QR / use deep link and self-confirm
  if (selectedPayMethod === 'upi') {
    return true; // Payer scanned QR, pressed "I've Paid"
  }
  if (selectedPayMethod === 'card') {
    const num = document.getElementById('card-num').value.replace(/\s/g, '');
    const exp = document.getElementById('card-exp').value.trim();
    const cvv = document.getElementById('card-cvv').value.trim();
    const name = document.getElementById('card-name').value.trim();
    if (num.length < 16) { showToast('Enter a valid 16-digit card number', 'error'); return false; }
    if (exp.length < 5) { showToast('Enter a valid expiry (MM/YY)', 'error'); return false; }
    if (cvv.length < 3) { showToast('Enter a valid 3-digit CVV', 'error'); return false; }
    if (!name) { showToast('Enter the name on card', 'error'); return false; }
  }
  if (selectedPayMethod === 'wallet') {
    const mob = document.getElementById('wallet-mobile').value.trim();
    if (mob.length < 10) { showToast('Enter a valid 10-digit mobile number', 'error'); return false; }
  }
  return true;
}

function initiatePayment() {
  if (!validatePaymentForm()) return;
  showPayStep(2);
  simulateProcessing();
}

// Simulate payment processing with step-by-step animation
function simulateProcessing() {
  const steps = ['pstep-1', 'pstep-2', 'pstep-3', 'pstep-4'];
  const msgs = ['Connecting to your bank…', 'Verifying details…', 'Awaiting bank authorization…', 'Confirming payment…'];
  const procIcons = { upi: '📱', card: '💳', netbanking: '🏦', wallet: '👛' };

  document.getElementById('proc-icon').textContent = procIcons[selectedPayMethod] || '💳';

  let i = 0;
  steps.forEach(id => {
    const el = document.getElementById(id);
    el.className = 'proc-step';
  });

  function advanceStep() {
    if (i > 0) {
      const prev = document.getElementById(steps[i - 1]);
      prev.className = 'proc-step done';
      prev.querySelector('.proc-dot').style.animation = 'none';
    }
    if (i < steps.length) {
      document.getElementById(steps[i]).className = 'proc-step active';
      document.getElementById('proc-msg').textContent = msgs[i];
      i++;
      setTimeout(advanceStep, 900 + Math.random() * 400);
    } else {
      // All steps done → success
      setTimeout(showSuccess, 600);
    }
  }
  advanceStep();
}

function showSuccess() {
  if (!pendingRemoval) return;

  // Now actually free the slot
  const { num, slot, durationMins, hours, bill, exitTime } = pendingRemoval;
  totalRevenue += bill;

  slot.occupied = false;
  slot.vehicleNumber = null;
  slot.entryTime = null;
  heaps[slot.type].offer(slot);   // O(log n) — reinsert into Min Heap
  delete vehicleMap[num];         // O(1) — remove from HashMap

  updateHeaderStats();
  renderGrid();
  document.getElementById('revenue-display').textContent = '₹' + totalRevenue.toFixed(0);

  addLog('bill', 'Payment received', `<strong>${num}</strong> paid <strong>₹${bill.toFixed(2)}</strong> via ${methodLabel()} · Slot freed.`);

  // Build receipt
  const txnId = 'TXN' + Date.now().toString(36).toUpperCase();
  const now = exitTime.toLocaleString('en-IN', { hour12: true });
  const typeIcons = { BIKE: '🛵', CAR: '🚗', TRUCK: '🚛' };

  // Show UPI note on success screen
  const upiNote = document.getElementById('success-upi-note');
  if (selectedPayMethod === 'upi') {
    upiNote.innerHTML = `₹${bill.toFixed(2)} sent to <strong style="color:#06b6d4">${UPI_ID}</strong>`;
  } else {
    upiNote.textContent = 'Your parking fee has been paid.';
  }

  document.getElementById('receipt-content').innerHTML = `
    <div class="receipt-row"><span class="rk">Vehicle</span><span class="rv">${num}</span></div>
    <div class="receipt-row"><span class="rk">Type</span><span class="rv">${typeIcons[slot.type]} ${slot.type}</span></div>
    <div class="receipt-row"><span class="rk">Floor / Slot</span><span class="rv">Floor ${slot.floor} → Slot ${slot.slot}</span></div>
    <div class="receipt-row"><span class="rk">Duration</span><span class="rv">${durationMins} min (${hours} hr)</span></div>
    <div class="receipt-row"><span class="rk">Rate</span><span class="rv">₹${RATES[slot.type]}/hr</span></div>
    <div class="receipt-row"><span class="rk">Paid to UPI</span><span class="rv" style="color:#06b6d4;font-size:11px">${selectedPayMethod === 'upi' ? UPI_ID : 'Demo'}</span></div>
    <div class="receipt-row"><span class="rk">Method</span><span class="rv">${methodLabel()}</span></div>
    <div class="receipt-total-row"><span class="rk">Total Paid</span><span class="rv">₹${bill.toFixed(2)}</span></div>
    <div class="txn-id">TXN ID: ${txnId} · ${now}</div>
  `;

  // Store for download
  window._lastReceipt = { num, slot, durationMins, hours, bill, txnId, now, type: slot.type };

  showPayStep(3);
  showToast('Payment of ₹' + bill.toFixed(2) + ' confirmed! 🎉', 'success');
  pendingRemoval = null;
}

function methodLabel() {
  const labels = {
    upi: `UPI – ${UPI_ID}`,
    card: 'Debit/Credit Card (demo)',
    netbanking: `Net Banking – ${selectedBankName} (demo)`,
    wallet: `Wallet – ${selectedWalletName} (demo)`,
  };
  return labels[selectedPayMethod] || 'Online';
}

function showPayStep(n) {
  for (let i = 1; i <= 3; i++) {
    const el = document.getElementById('pay-step-' + i);
    el.style.display = i === n ? 'block' : 'none';
  }
}

// Download receipt as a simple text file
function downloadReceipt() {
  const r = window._lastReceipt;
  if (!r) return;
  const content = [
    '============================',
    '    SMARTPARK PAY RECEIPT   ',
    '============================',
    `Vehicle     : ${r.num}`,
    `Type        : ${r.type}`,
    `Floor/Slot  : Floor ${r.slot.floor}, Slot ${r.slot.slot}`,
    `Duration    : ${r.durationMins} min (${r.hours} hr charged)`,
    `Rate        : ₹${RATES[r.type]}/hr`,
    `Paid Via    : ${methodLabel()}`,
    `Amount Paid : ₹${r.bill.toFixed(2)}`,
    `TXN ID      : ${r.txnId}`,
    `Date/Time   : ${r.now}`,
    '============================',
    '  Thank you for using SmartPark!',
  ].join('\n');

  const blob = new Blob([content], { type: 'text/plain' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `SmartPark_Receipt_${r.txnId}.txt`;
  a.click();
}

// ============================================================
// RENDER
// ============================================================
function renderGrid() {
  const container = document.getElementById('parking-grid');
  container.innerHTML = '';

  const sortedFloors = Object.keys(floorsData).map(Number).sort((a, b) => a - b);
  sortedFloors.forEach(f => {
    const floor = floorsData[f];
    const slots = Object.keys(floor).map(Number).sort((a, b) => a - b);
    const freeCount = slots.filter(s => !floor[s].occupied).length;

    const block = document.createElement('div');
    block.className = 'floor-block';

    const label = document.createElement('div');
    label.className = 'floor-label';
    label.innerHTML = `Floor ${f} <span class="floor-progress">${freeCount}/${slots.length} free</span>`;
    block.appendChild(label);

    const row = document.createElement('div');
    row.className = 'slots-row';

    slots.forEach(s => {
      const slotObj = floor[s];
      const stateClass = slotObj.occupied ? `occupied-${slotObj.type}` : `free-${slotObj.type}`;
      const card = document.createElement('div');
      card.className = `slot-card ${stateClass}`;
      card.title = slotObj.occupied ? `${slotObj.vehicleNumber} (${slotObj.type})` : `Available – ${slotObj.type}`;
      const icon = { BIKE: '🛵', CAR: '🚗', TRUCK: '🚛' };

      card.innerHTML = `
        <span class="slot-number">F${f}-S${s}</span>
        <span class="slot-status-dot ${slotObj.occupied ? 'status-occ' : 'status-free'}"></span>
        <span class="slot-icon">${slotObj.occupied ? icon[slotObj.type] : '🅿️'}</span>
        <span class="slot-vehicle">${slotObj.occupied ? slotObj.vehicleNumber : slotObj.type}</span>
        <span class="slot-type-chip chip-${slotObj.type}">${slotObj.type}</span>
      `;
      row.appendChild(card);
    });

    block.appendChild(row);
    container.appendChild(block);
  });
}

function updateHeaderStats() {
  const total = NUM_FLOORS * SLOTS_PER_FLOOR;
  const occupied = Object.keys(vehicleMap).length;
  document.getElementById('total-slots').textContent = total;
  document.getElementById('free-slots').textContent = total - occupied;
  document.getElementById('revenue-display').textContent = '₹' + totalRevenue.toFixed(0);
}

// ============================================================
// ACTIVITY LOG
// ============================================================
function addLog(type, title, msg) {
  const feed = document.getElementById('activity-log');
  const now = new Date().toLocaleTimeString();
  const entry = document.createElement('div');
  entry.className = `log-entry log-${type}`;
  entry.innerHTML = `<div class="log-time">${now}</div><div class="log-msg"><strong>${title}:</strong> ${msg}</div>`;
  feed.prepend(entry);
}

function clearLog() { document.getElementById('activity-log').innerHTML = ''; }

// ============================================================
// TOAST
// ============================================================
let _toastTimer;
function showToast(msg, type = 'info') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast toast-${type} show`;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => { el.className = 'toast'; }, 3200);
}

// ============================================================
// KEYBOARD
// ============================================================
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closePaymentModal();
  if (e.key === 'Enter') {
    const id = document.activeElement.id;
    if (id === 'vehicle-number') parkVehicle();
    if (id === 'remove-number') removeVehicle();
  }
});

// ============================================================
// BOOT
// ============================================================
initParkingLot();
