// Bootstrap: pantau status autentikasi, lalu jalankan router.

// Rute yang boleh dibuka tanpa login (mode tamu read-only).
const PUBLIC_ROUTE_NAMES = ["login", "register", "broadcast"];

auth.onAuthStateChanged((user) => {
  if (user) {
    App.user = user;
    bindProfile(user.uid);
    // jika masih di halaman publik, tunggu profil lalu redirect (bindProfile memicu runRoute)
  } else {
    App.user = null;
    App.profile = null;
    if (App.profileRef) App.profileRef.off("value", App.profileListener);
    App.profileRef = null;
    App.profileListener = null;
    const current = parseHash();
    // Jangan tendang tamu dari tautan siaran publik — tetap tampilkan read-only.
    if (!PUBLIC_ROUTE_NAMES.includes(current.name)) {
      navigate("#/login", true);
    } else {
      runRoute();
    }
  }
});

// rute awal
runRoute();
