// Bootstrap: tunggu Firebase Auth selesai cek sesi, lalu jalankan router.

// Rute yang boleh dibuka tanpa login (mode tamu read-only).
const PUBLIC_ROUTE_NAMES = ["login", "register", "broadcast"];

// Tampilkan layar loading selagi Firebase mengecek sesi — mencegah kilatan ke halaman login.
(function showAuthLoader() {
  const view = document.getElementById("view");
  if (view) {
    view.innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;
                  min-height:100vh;gap:16px;font-family:Inter,sans-serif">
        <span style="font-size:48px;color:#d62839;display:inline-flex">${window.iconSVG ? window.iconSVG("blood") : ""}</span>
        <p style="color:#888;font-size:14px;margin:0">Memuat…</p>
      </div>`;
  }
})();

// Flag: apakah onAuthStateChanged sudah dipanggil minimal sekali.
// Dipakai oleh runRoute() di core.js untuk menahan redirect sebelum auth siap.
window._authResolved = false;

auth.onAuthStateChanged((user) => {
  window._authResolved = true;
  console.log("[Auth]", user ? "Login sebagai: " + user.uid : "Tidak ada sesi");

  if (user) {
    // User sudah login — muat profil dulu baru render halaman.
    // bindProfile akan memanggil runRoute() setelah profil siap dari Firebase.
    App.user = user;
    bindProfile(user.uid);
  } else {
    // Tidak ada sesi aktif — bersihkan state dan arahkan ke login,
    // kecuali user memang sedang di halaman publik (broadcast, dll.).
    App.user = null;
    App.profile = null;
    if (App.profileRef) {
      App.profileRef.off("value", App.profileListener);
      App.profileRef = null;
      App.profileListener = null;
    }
    const current = parseHash();
    if (!PUBLIC_ROUTE_NAMES.includes(current.name)) {
      navigate("#/login", true);
    } else {
      runRoute();
    }
  }
});

// Fallback keamanan: jika onAuthStateChanged tidak terpanggil dalam 8 detik
// (Firebase gagal init / koneksi putus), jalankan router apa adanya
// supaya halaman tidak stuck di loading selamanya.
setTimeout(() => {
  if (!window._authResolved) {
    window._authResolved = true;
    runRoute();
  }
}, 8000);
