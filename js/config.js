// Konfigurasi Firebase untuk versi web (proyek yang sama dengan aplikasi Android).
// Sumber: app/google-services.json (project blooddonorsss).
// Catatan: domain hosting web harus didaftarkan di Firebase Console →
// Authentication → Settings → Authorized domains (localhost sudah otomatis).
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyBcFvjSZkHluFgrfRu8BxD2SxTkgz-LxNc",
  authDomain: "blooddonorsss.firebaseapp.com",
  databaseURL: "https://blooddonorsss-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "blooddonorsss",
  storageBucket: "blooddonorsss.firebasestorage.app",
  appId: "1:78766876485:web:bdapp-web-client"
};

window.DB_URL = FIREBASE_CONFIG.databaseURL;

// Kredensial admin (sama dengan LoginActivity di aplikasi Android).
window.ADMIN_EMAIL = "admin@blooddonor.id";
window.ADMIN_PASSWORD = "Admin123!";

// Secret derivasi kunci chat (sama dengan ChatCrypto.java).
window.CHAT_APP_SECRET = "BDApp_S3cur3_K3y!";

window.HOSPITAL_QR_PREFIX = "BDAPP_HOSPITAL_COMPLETE:";

window.BLOOD_TYPES = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
