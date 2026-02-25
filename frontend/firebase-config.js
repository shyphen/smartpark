/**
 * SmartPark – Firebase Configuration
 * ====================================
 * SETUP INSTRUCTIONS:
 *
 * 1. Go to https://console.firebase.google.com
 * 2. Create a new project (or select existing)
 * 3. Authentication → Sign-in method → Enable:
 *      ✅ Google
 *      ✅ Phone
 * 4. Project Settings (gear icon) → Your apps → Add web app
 * 5. Copy the firebaseConfig object and REPLACE the values below
 * 6. Authentication → Settings → Authorized domains → Add: localhost
 *
 * Then serve from localhost:
 *   cd "SmartParkingLot/frontend" && python3 -m http.server 3000
 *   Open: http://localhost:3000
 */

const FIREBASE_CONFIG = {
    apiKey: "PASTE_YOUR_API_KEY_HERE",
    authDomain: "YOUR_PROJECT.firebaseapp.com",
    projectId: "YOUR_PROJECT_ID",
    storageBucket: "YOUR_PROJECT.appspot.com",
    messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
    appId: "YOUR_APP_ID",
};

// ─── DO NOT EDIT BELOW THIS LINE ───────────────────────────────────────────

// Detect whether a real config has been pasted in
window.FIREBASE_READY = (
    FIREBASE_CONFIG.apiKey &&
    !FIREBASE_CONFIG.apiKey.includes('PASTE_YOUR') &&
    !FIREBASE_CONFIG.apiKey.includes('YOUR_')
);

window.FIREBASE_CONFIG = FIREBASE_CONFIG;
