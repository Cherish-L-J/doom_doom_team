// Bootstrap: pantau status autentikasi, lalu jalankan router.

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
    navigate("#/login", true);
  }
});

// rute awal
runRoute();
