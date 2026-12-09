// Bootstrap: pantau status autentikasi, lalu jalankan router.

auth.onAuthStateChanged((user) => {
  if (user) {
    App.user = user;
    bindProfile(user.uid);
    // jika masih di halaman publik, tunggu profil lalu redirect (bindProfile memicu runRoute)
  } else {
<<<<<<< HEAD
    stopDonorLocationService();
=======
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
    App.user = null;
    App.profile = null;
    if (App.profileRef) App.profileRef.off("value", App.profileListener);
    navigate("#/login", true);
  }
});

// rute awal
runRoute();
