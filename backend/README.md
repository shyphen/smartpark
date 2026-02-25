# 🅿️ SmartPark – Backend API

Node.js + Express + SQLite REST API for the SmartPark Parking Lot Management System.

---

## ⚡ Quick Start

### 1. Install dependencies
```bash
cd SmartParkingLot/backend
npm install
```

### 2. Start the server
```bash
# Production
npm start

# Development (auto-reload on file change)
npm run dev
```

Server runs at → **http://localhost:4000**

---

## 🗂️ Folder Structure
```
backend/
├── server.js          ← Express entry point
├── db.js              ← SQLite setup + schema + seed data
├── .env               ← Port, JWT secret, admin credentials
├── middleware/
│   └── auth.js        ← JWT requireAuth / requireAdmin guards
└── routes/
    ├── auth.js        ← /api/auth/*
    ├── parking.js     ← /api/parking/*
    └── admin.js       ← /api/admin/*
```

---

## 🔌 API Reference

### Auth
| Method | Route | Body | Auth |
|--------|-------|------|------|
| POST | `/api/auth/register` | `{ name, email?, phone?, password }` | ❌ |
| POST | `/api/auth/login` | `{ email?, phone?, password, role? }` | ❌ |
| GET | `/api/auth/me` | — | ✅ |
| POST | `/api/auth/logout` | — | ✅ |

**Admin login:**
```json
{ "email": "admin", "password": "smartpark@2024", "role": "admin" }
```

### Parking (User)
| Method | Route | Body | Auth |
|--------|-------|------|------|
| GET | `/api/parking/slots` | — | ❌ |
| GET | `/api/parking/stats` | — | ❌ |
| GET | `/api/parking/my-vehicle` | — | ✅ |
| POST | `/api/parking/park` | `{ vehicleNumber, vehicleType }` | ✅ |
| POST | `/api/parking/exit` | `{ vehicleNumber }` | ✅ |
| POST | `/api/parking/confirm-exit` | `{ vehicleNumber, method, txnId? }` | ✅ |
| GET | `/api/parking/my-history` | — | ✅ |

### Admin (Admin JWT required)
| Method | Route | Notes |
|--------|-------|-------|
| GET | `/api/admin/stats` | KPI dashboard |
| GET | `/api/admin/vehicles` | Live parked vehicles |
| GET | `/api/admin/transactions` | Full ledger |
| GET | `/api/admin/users` | All users |
| GET | `/api/admin/logs` | Activity log |
| DELETE | `/api/admin/logs` | Clear logs |
| POST | `/api/admin/park` | Quick-park |
| POST | `/api/admin/force-exit/:num` | Force remove |
| PUT | `/api/admin/settings/rates` | `{ BIKE, CAR, TRUCK }` |
| PUT | `/api/admin/settings/upi` | `{ upi_id, upi_name }` |
| GET | `/api/admin/settings` | Current settings |
| DELETE | `/api/admin/clear-data` | ⚠️ Wipes all data |

---

## 🔐 Authentication Flow

```
POST /api/auth/register → { token, user }
POST /api/auth/login    → { token, user }

# Use token in all protected routes:
Authorization: Bearer <token>
```

---

## 🌐 Frontend Integration

The `frontend/api-client.js` file is a drop-in bridge.  
Add it to your HTML **before** `parking-core.js`:

```html
<script src="api-client.js"></script>
<script src="parking-core.js"></script>
```

Then use:
```js
// Login
const res = await SmartParkAPI.auth.login({ email, password });

// Park
const res = await SmartParkAPI.parking.park({ vehicleNumber: 'KA01AB1234', vehicleType: 'CAR' });

// Admin stats
const res = await SmartParkAPI.admin.getStats();
```

The API client **automatically falls back** to localStorage if the backend is offline.

---

## 🗄️ Database

SQLite file: `backend/smartpark.db` (auto-created on first run)

Tables:
- **users** — registered users (id, name, email, phone, password hash, role)
- **slots** — 18 parking slots (3 floors × 6 slots, type: BIKE/CAR/TRUCK)
- **transactions** — payment records with full receipt data
- **logs** — activity log (park, exit, auth events)
- **settings** — key-value store (rates, UPI ID)

Default admin: `email=admin | password=smartpark@2024`

---

## ⚙️ Environment Variables

Edit `backend/.env`:
```
PORT=4000
JWT_SECRET=your_secret_key_here
JWT_EXPIRES_IN=7d
ADMIN_PASS=smartpark@2024
DB_PATH=./smartpark.db
```

---

## 🚀 Running Both Frontend + Backend

**Terminal 1 – Backend:**
```bash
cd SmartParkingLot/backend
npm install && npm start
```

**Terminal 2 – Frontend:**
```bash
cd SmartParkingLot/frontend
npm start
# Opens at http://localhost:3000
```

> The frontend auto-detects the backend and shows a green "Backend connected" message in the console.
