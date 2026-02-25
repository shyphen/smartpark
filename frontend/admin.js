/**
 * SmartPark – Admin Dashboard JS
 */

// ---- Auth guard ----
const auth = SP_getAuth();
if (!auth || !auth.loggedIn || auth.role !== 'admin') {
    window.location.href = 'index.html';
}

const park = new ParkingCore();
let logFilter = '';
let currentSection = 'overview';

function adminLogout() {
    SP_clearAuth();
    window.location.href = 'index.html';
}

// ---- Section navigation ----
function gotoSection(id) {
    currentSection = id;
    document.querySelectorAll('.admin-section').forEach(s => s.classList.remove('active'));
    document.querySelectorAll('.sidebar-link').forEach(l => l.classList.remove('active'));
    document.getElementById('sec-' + id).classList.add('active');
    document.getElementById('sl-' + id).classList.add('active');
    renderSection(id);
}

function renderSection(id) {
    const renders = {
        overview: renderOverview,
        parking: renderAdminGrid,
        vehicles: renderVehicles,
        transactions: renderTransactions,
        users: renderUsers,
        logs: renderLogs,
        settings: renderSettings,
    };
    renders[id]?.();
}

function refreshAll() {
    renderSection(currentSection);
    showToast('Data refreshed', 'info');
}

// ---- Overview ----
function renderOverview() {
    const txns = SP_store('sp_transactions') || [];
    const users = SP_store('sp_users') || [];
    const stats = park.stats();

    // KPIs
    const totalRev = txns.reduce((s, t) => s + (t.amount || 0), 0);
    const today = new Date().toDateString();
    const todayTxns = txns.filter(t => new Date(t.ts).toDateString() === today);
    const todayRev = todayTxns.reduce((s, t) => s + (t.amount || 0), 0);
    const occ = Math.round((stats.occupied / stats.total) * 100);

    document.getElementById('kpi-rev').textContent = '₹' + totalRev.toFixed(0);
    document.getElementById('kpi-rev-txns').textContent = txns.length + ' transactions';
    document.getElementById('kpi-today').textContent = '₹' + todayRev.toFixed(0);
    document.getElementById('kpi-today-txns').textContent = todayTxns.length + ' today';
    document.getElementById('kpi-occ').textContent = occ + '%';
    document.getElementById('kpi-occ-detail').textContent = `${stats.occupied}/${stats.total} slots used`;
    document.getElementById('kpi-users').textContent = users.length;

    // Slot by type
    const typeData = { BIKE: 0, CAR: 0, TRUCK: 0 };
    const typeOcc = { BIKE: 0, CAR: 0, TRUCK: 0 };
    const floors = park.allSlots();
    for (let f = 1; f <= 3; f++) for (let s = 1; s <= 6; s++) {
        const sl = floors[f][s];
        typeData[sl.type]++;
        if (sl.occupied) typeOcc[sl.type]++;
    }
    const typeColors = { BIKE: 'var(--purple)', CAR: 'var(--blue)', TRUCK: 'var(--amber)' };
    const typeIcons = { BIKE: '🛵', CAR: '🚗', TRUCK: '🚛' };
    document.getElementById('slot-by-type').innerHTML = ['BIKE', 'CAR', 'TRUCK'].map(t => {
        const pct = Math.round((typeOcc[t] / typeData[t]) * 100);
        return `<div>
      <div class="flex justify-between" style="font-size:12px;margin-bottom:4px">
        <span>${typeIcons[t]} ${t}</span><span style="color:var(--text-2)">${typeOcc[t]}/${typeData[t]} (${pct}%)</span>
      </div>
      <div style="height:6px;background:rgba(255,255,255,.06);border-radius:3px">
        <div style="height:100%;border-radius:3px;background:${typeColors[t]};width:${pct}%"></div>
      </div>
    </div>`;
    }).join('');

    // Revenue by type
    const revByType = { BIKE: 0, CAR: 0, TRUCK: 0 };
    txns.forEach(t => { if (t.vehicleType) revByType[t.vehicleType] = (revByType[t.vehicleType] || 0) + (t.amount || 0); });
    const maxRev = Math.max(...Object.values(revByType), 1);
    document.getElementById('rev-by-type').innerHTML = ['BIKE', 'CAR', 'TRUCK'].map(t => {
        const pct = Math.round((revByType[t] / maxRev) * 100);
        return `<div>
      <div class="flex justify-between" style="font-size:12px;margin-bottom:4px">
        <span>${typeIcons[t]} ${t}</span><span style="color:var(--green)">₹${revByType[t].toFixed(0)}</span>
      </div>
      <div style="height:6px;background:rgba(255,255,255,.06);border-radius:3px">
        <div style="height:100%;border-radius:3px;background:${typeColors[t]};width:${pct}%"></div>
      </div>
    </div>`;
    }).join('');

    // Recent activity
    renderLogFeed('ovw-log', 15);
}

// ---- Admin Parking Grid ----
function renderAdminGrid() {
    const floors = park.allSlots();
    const container = document.getElementById('admin-grid-container');
    container.innerHTML = '';
    const typeIcon = { BIKE: '🛵', CAR: '🚗', TRUCK: '🚛' };

    [1, 2, 3].forEach(f => {
        const fSlots = floors[f];
        const freeCount = Object.values(fSlots).filter(s => !s.occupied).length;
        const sec = document.createElement('div');
        sec.style.marginBottom = '24px';
        sec.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">
        <span style="font-size:13px;font-weight:700;color:var(--text-2);text-transform:uppercase;letter-spacing:.6px">Floor ${f}</span>
        <span style="font-size:12px;color:var(--text-3)">${freeCount}/${SP.SLOTS_PER_FLOOR} free</span>
      </div>
      <div class="admin-slots-grid" id="ag-f${f}"></div>`;
        container.appendChild(sec);

        const grid = sec.querySelector(`#ag-f${f}`);
        for (let s = 1; s <= SP.SLOTS_PER_FLOOR; s++) {
            const so = fSlots[s];
            const tile = document.createElement('div');
            tile.className = `admin-slot ${so.occupied ? 'occ-' : 'free-'}${so.type}`;
            tile.title = so.occupied ? `${so.vehicleNumber} – click to manage` : `Free ${so.type} slot`;
            tile.innerHTML = `
        <span style="font-size:18px">${so.occupied ? typeIcon[so.type] : '🅿️'}</span>
        <span class="a-plate">${so.occupied ? so.vehicleNumber : so.type}</span>
        <span class="a-num">F${f}·S${s}</span>
      `;
            if (so.occupied) tile.onclick = () => openSlotModal(so);
            grid.appendChild(tile);
        }
    });
}

// ---- Admin Quick Park ----
function adminPark() {
    const num = document.getElementById('qp-num').value.trim().toUpperCase();
    const type = document.getElementById('qp-type').value;
    const uid = document.getElementById('qp-user').value.trim() || 'admin';
    if (!num) { showToast('Enter vehicle number', 'error'); return; }
    const result = park.park(num, type, uid);
    if (!result.ok) { showToast(result.msg, 'error'); return; }
    document.getElementById('qp-num').value = '';
    showToast(`${num} parked at F${result.slot.floor}·S${result.slot.slot}`, 'success');
    renderAdminGrid();
}

// ---- Slot Modal ----
function openSlotModal(slot) {
    const ms = Math.max(0, Date.now() - slot.entryTime);
    const mins = Math.ceil(ms / 60000);
    const hrs = Math.max(1, Math.ceil(mins / 60));
    const bill = hrs * SP.RATES[slot.type];
    const user = slot.userId ? SP_getUser(slot.userId) : null;

    document.getElementById('slot-modal-body').innerHTML = `
    <div class="flex col gap-12">
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <div style="background:rgba(255,255,255,.04);border:1px solid var(--bg-border);border-radius:var(--r-sm);padding:12px">
          <div style="font-size:10px;color:var(--text-3);margin-bottom:4px">VEHICLE</div>
          <div style="font-size:16px;font-weight:800;font-family:monospace">${slot.vehicleNumber}</div>
          <div class="badge badge-${slot.type === 'BIKE' ? 'purple' : slot.type === 'CAR' ? 'blue' : 'amber'}" style="margin-top:6px">
            ${slot.type === 'BIKE' ? '🛵' : '🚗'} ${slot.type}
          </div>
        </div>
        <div style="background:rgba(255,255,255,.04);border:1px solid var(--bg-border);border-radius:var(--r-sm);padding:12px">
          <div style="font-size:10px;color:var(--text-3);margin-bottom:4px">SLOT</div>
          <div style="font-size:22px;font-weight:800;color:var(--blue)">F${slot.floor}·S${slot.slot}</div>
          <div style="font-size:11px;color:var(--text-2);margin-top:4px">${SP_fmt(slot.entryTime)}</div>
        </div>
      </div>
      <div style="background:rgba(255,255,255,.04);border:1px solid var(--bg-border);border-radius:var(--r-sm);padding:14px">
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;text-align:center">
          <div><div style="font-size:10px;color:var(--text-3)">DURATION</div><div style="font-size:16px;font-weight:700;font-family:monospace">${mins} min</div></div>
          <div><div style="font-size:10px;color:var(--text-3)">BILLED</div><div style="font-size:16px;font-weight:700;font-family:monospace">${hrs} hr</div></div>
          <div><div style="font-size:10px;color:var(--text-3)">AMOUNT</div><div style="font-size:16px;font-weight:700;color:var(--green);font-family:monospace">₹${bill.toFixed(2)}</div></div>
        </div>
      </div>
      ${user ? `<div style="font-size:12px;color:var(--text-2);padding:8px 12px;background:rgba(255,255,255,.03);border-radius:var(--r-sm)">
        👤 ${user.name} · ${user.email || user.phone || ''}
      </div>` : ''}
      <div style="display:flex;gap:10px;margin-top:4px">
        <button class="btn btn-red btn-full" onclick="adminForceExit('${slot.vehicleNumber}')">
          🚪 Force Exit (No Payment)
        </button>
        <button class="btn btn-ghost btn-sm" onclick="closeSlotModal()">Cancel</button>
      </div>
    </div>
  `;
    document.getElementById('slot-modal').classList.add('open');
}

function closeSlotModal() {
    document.getElementById('slot-modal').classList.remove('open');
}

function adminForceExit(vehicleNum) {
    const result = park.vacate(vehicleNum);
    if (!result.ok) { showToast(result.msg, 'error'); return; }
    SP_log('exit', `Admin force-exit: ${vehicleNum}`, 'admin');
    showToast(`${vehicleNum} removed from lot`, 'success');
    closeSlotModal();
    renderAdminGrid();
    renderVehicles();
}

// ---- Vehicles Table ----
function renderVehicles() {
    const search = (document.getElementById('veh-search')?.value || '').toLowerCase();
    const vMap = park.vehicles;
    const rows = Object.values(vMap).filter(s => !search || s.vehicleNumber.toLowerCase().includes(search));
    const typeIcon = { BIKE: '🛵', CAR: '🚗', TRUCK: '🚛' };

    document.getElementById('veh-count').textContent = rows.length + ' vehicles';
    const now = Date.now();
    document.getElementById('vehicles-tbody').innerHTML = rows.length === 0
        ? `<tr><td colspan="7" style="text-align:center;color:var(--text-3);padding:32px">No vehicles currently parked</td></tr>`
        : rows.map(s => {
            const ms = Math.max(0, now - s.entryTime);
            const mins = Math.ceil(ms / 60000);
            const hrs = Math.max(1, Math.ceil(mins / 60));
            const bill = hrs * SP.RATES[s.type];
            return `<tr>
        <td><span class="mono" style="font-weight:700">${s.vehicleNumber}</span></td>
        <td>${typeIcon[s.type]} ${s.type}</td>
        <td><span class="badge badge-gray">F${s.floor}·S${s.slot}</span></td>
        <td style="color:var(--text-2)">${SP_fmt(s.entryTime)}</td>
        <td class="mono">${mins} min</td>
        <td style="color:var(--green);font-weight:700;font-family:monospace">₹${bill.toFixed(2)}</td>
        <td>
          <button class="btn btn-ghost btn-sm" onclick="openSlotModal(${JSON.stringify(s).replace(/"/g, '&quot;')})">Manage</button>
        </td>
      </tr>`;
        }).join('');
}

// ---- Transactions Table ----
function renderTransactions() {
    const search = (document.getElementById('txn-search')?.value || '').toLowerCase();
    const txns = (SP_store('sp_transactions') || []).filter(t =>
        !search || t.txnId?.toLowerCase().includes(search) || t.vehicleNumber?.toLowerCase().includes(search) || t.userName?.toLowerCase().includes(search)
    );
    const total = txns.reduce((s, t) => s + (t.amount || 0), 0);
    document.getElementById('txn-revenue-total').textContent = `Total: ₹${total.toFixed(2)}`;

    document.getElementById('txn-tbody').innerHTML = txns.length === 0
        ? `<tr><td colspan="7" style="text-align:center;color:var(--text-3);padding:32px">No transactions yet</td></tr>`
        : txns.map(t => `<tr>
        <td class="mono" style="font-size:11px;color:var(--cyan)">${t.txnId}</td>
        <td><span class="mono" style="font-weight:700">${t.vehicleNumber}</span></td>
        <td style="color:var(--text-2)">${t.userName || '—'}</td>
        <td style="color:var(--green);font-weight:700;font-family:monospace">₹${(t.amount || 0).toFixed(2)}</td>
        <td style="font-size:11px;color:var(--text-2)">${t.method || '—'}</td>
        <td class="mono">${t.mins || 0} min</td>
        <td style="color:var(--text-3);font-size:11px">${SP_fmt(t.ts)}</td>
      </tr>`).join('');
}

// ---- Users Table ----
function renderUsers() {
    const users = SP_store('sp_users') || [];
    const txns = SP_store('sp_transactions') || [];
    document.getElementById('users-tbody').innerHTML = users.length === 0
        ? `<tr><td colspan="6" style="text-align:center;color:var(--text-3);padding:32px">No users registered yet</td></tr>`
        : users.map(u => {
            const uTxns = txns.filter(t => t.userId === u.id);
            const provider = u.provider || 'email';
            const providerBadge = {
                google: '<span class="badge badge-blue">🌐 Google</span>',
                phone: '<span class="badge badge-green">📱 Phone</span>',
                email: '<span class="badge badge-gray">✉️ Email</span>',
            };
            return `<tr>
        <td>
          <div style="display:flex;align-items:center;gap:8px">
            <div class="user-avatar-sm">${u.avatar || u.name[0]}</div>
            <div>
              <div style="font-weight:600;font-size:13px">${u.name}</div>
              <div style="font-size:10px;color:var(--text-3)">ID: ${u.id}</div>
            </div>
          </div>
        </td>
        <td style="font-size:12px;color:var(--text-2)">${u.email || '—'}</td>
        <td style="font-size:12px;color:var(--text-2)">${u.phone ? '+91 ' + u.phone : '—'}</td>
        <td>${providerBadge[provider] || providerBadge.email}</td>
        <td style="font-size:11px;color:var(--text-3)">${SP_fmt(u.joinDate)}</td>
        <td style="font-weight:700;color:var(--green)">${uTxns.length} <span style="color:var(--text-3);font-size:10px">(₹${uTxns.reduce((s, t) => s + (t.amount || 0), 0).toFixed(0)})</span></td>
      </tr>`;
        }).join('');
}

// ---- Logs ----
function setLogFilter(type) {
    logFilter = type;
    document.querySelectorAll('[id^="log-filter-"]').forEach(b => b.classList.remove('btn-primary'));
    const active = document.getElementById('log-filter-' + (type || 'all'));
    if (active) active.classList.add('btn-primary');
    renderLogs();
}

function renderLogs() {
    renderLogFeed('full-log', 200);
}

function renderLogFeed(containerId, limit) {
    const all = (SP_store('sp_logs') || []).filter(l => !logFilter || l.type === logFilter).slice(0, limit);
    const feed = document.getElementById(containerId);
    if (!feed) return;

    const typeIcon = { park: '🅿️', exit: '💳', auth: '🔐', error: '❌' };
    feed.innerHTML = all.length === 0
        ? `<div style="text-align:center;color:var(--text-3);padding:32px">No logs yet</div>`
        : all.map(l => `
      <div class="log-entry type-${l.type}">
        <div class="log-dot"></div>
        <div class="log-msg">${typeIcon[l.type] || 'ℹ️'} ${l.msg}</div>
        <div class="log-time">${SP_fmt(l.ts)}</div>
      </div>`).join('');
}

function clearLogs() {
    if (!confirm('Clear all activity logs?')) return;
    SP_store('sp_logs', []);
    renderLogs();
    showToast('Logs cleared', 'info');
}

// ---- Settings ----
function renderSettings() {
    // Load saved rates
    const savedRates = SP_store('sp_rates') || {};
    document.getElementById('rate-bike').value = savedRates.BIKE || SP.RATES.BIKE;
    document.getElementById('rate-car').value = savedRates.CAR || SP.RATES.CAR;
    document.getElementById('rate-truck').value = savedRates.TRUCK || SP.RATES.TRUCK;
}

function saveRates() {
    const rates = {
        BIKE: parseFloat(document.getElementById('rate-bike').value) || 20,
        CAR: parseFloat(document.getElementById('rate-car').value) || 50,
        TRUCK: parseFloat(document.getElementById('rate-truck').value) || 100,
    };
    SP_store('sp_rates', rates);
    Object.assign(SP.RATES, rates);
    showToast('Rates updated!', 'success');
    SP_log('auth', `Rates updated: Bike ₹${rates.BIKE}/hr, Car ₹${rates.CAR}/hr, Truck ₹${rates.TRUCK}/hr`, 'admin');
}

function saveUpi() {
    const upi = document.getElementById('set-upi').value.trim();
    const name = document.getElementById('set-upi-name').value.trim();
    if (!upi || !upi.includes('@')) { showToast('Enter a valid UPI ID', 'error'); return; }
    SP_store('sp_upi', { id: upi, name });
    SP.UPI_ID = upi;
    SP.UPI_NAME = name;
    showToast('UPI settings saved!', 'success');
    SP_log('auth', `UPI updated: ${upi}`, 'admin');
}

function clearAllData() {
    if (!confirm('This will clear ALL parking data, slots, and transactions. Are you sure?')) return;
    ['sp_parking_slots', 'sp_transactions', 'sp_logs'].forEach(k => localStorage.removeItem(k));
    location.reload();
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

// Load saved rates/UPI on boot
(function () {
    const savedRates = SP_store('sp_rates');
    if (savedRates) Object.assign(SP.RATES, savedRates);
    const savedUpi = SP_store('sp_upi');
    if (savedUpi) { SP.UPI_ID = savedUpi.id; SP.UPI_NAME = savedUpi.name; }
})();

// Auto-refresh every 10s
renderSection('overview');
setInterval(() => renderSection(currentSection), 10000);
