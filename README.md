# Donor Darah & Obat Langka — Versi Website

Konversi aplikasi Android (Java) menjadi web app single-page. Memakai **project Firebase yang sama**
(`blooddonorsss`) sehingga data Android ↔ web tersinkronisasi real-time.

## Menjalankan

Web app murni statis (HTML + CSS + JS, CDN). Cukup jalankan server lokal:

```powershell
cd web
python -m http.server 8080
# atau: npx serve .
```

lalu buka `http://localhost:8080`.

> Firebase Auth hanya mengizinkan domain terdaftar. `localhost` sudah otomatis diizinkan.
> Untuk hosting publik, daftarkan domain di **Firebase Console → Authentication → Settings → Authorized domains**,
> lalu deploy (mis. `firebase hosting` / GitHub Pages).

## Struktur

```
web/
  index.html      # shell SPA (hash router)
  landing.html    # landing page lama (showcase project)
  css/style.css   # seluruh styling
  css/landing.css # styling khusus landing.html
  js/landing.js   # interaksi landing (menu mobile, navbar scroll)
  js/
    config.js         # kredensial Firebase (dari google-services.json)
    chat-crypto.js    # AES-128-CBC — kompatibel dengan ChatCrypto.java
    helpers.js        # kompatibilitas darah, kelayakan donor, QR, OSRM, util
    core.js           # router, state, shell, toast, modal
    main.js           # bootstrap auth
    views-auth.js     # login + registrasi donor/RS (3 tahap)
    views-donor.js    # feed, detail, tiket QR, proses donor, riwayat, profil, KYC
    views-hospital.js # dashboard stok, buat siaran, pelamar, scan, checkup
    views-chat.js     # daftar & ruang chat terenkripsi, peta
    views-admin.js    # dashboard admin, verifikasi KYC, peta cakupan
```

## Pemetaan Activity Android → Halaman Web

| Android | Web (hash) |
|---|---|
| LoginActivity | `#/login` |
| RegisterChoice/Step1-3 (donor) | `#/register/donor/1..3` |
| RegisterHospital/Step2-3 | `#/register/hospital/1..3` |
| MainActivity (feed donor) | `#/home` |
| RequestDetailActivity | `#/request/:id` |
| WaitingApprovalActivity | `#/waiting/:id` |
| TicketActivity | `#/ticket/:id` |
| Checkin/CheckupActivity (donor) | `#/checkin` |
| DonationResultActivity | `#/result/:id` |
| HistoryActivity | `#/history` |
| Profile/ProfileDetails | `#/profile` |
| VerificationStatusActivity | `#/verify` |
| HospitalHomeActivity | `#/hospital` |
| CreateRequestActivity | `#/hospital/create` |
| DonorApplicantsActivity | `#/hospital/applicants/:id` |
| ScanDonorActivity | `#/hospital/scan` |
| CheckupInputActivity | `#/hospital/checkup/:uid` |
| ChatListActivity / ChatRoomActivity | `#/chat`, `#/chat/:roomId` |
| DonorMapActivity | `#/map?hospital=:uid` |
| AdminHomeActivity | `#/admin` |
| AdminKycActivity | `#/admin/kyc` |
| AdminMapActivity | `#/admin/map` |
| Broadcast publik (guest/read-only) | `#/broadcast/:kind/:id` (`kind` = `emergency` atau `stock`) |

## Kompatibilitas data (skema sama persis)

- `/Users/{uid}` — `isVerified` tetap **string** (`"true"/"false"/"rejected"`).
- `/emergency_requests`, `/applicants`, `/checkins`, `/checkupResults`, `/donorHistory`,
  `/chats` (pesan terenkripsi AES-128-CBC, pesan otomatis RS plaintext), `/available_donors`,
  `/normal_broadcasts`, `/broadcast_notifications`.
- QR tiket pendonor = raw UID; QR penyelesaian RS = `BDAPP_HOSPITAL_COMPLETE:{hospitalUid}`.
- Kunci chat: `SHA-256(roomId + "BDApp_S3cur3_K3y!")` → key 16 byte + IV 16 byte.
- Admin: buat akun lewat Firebase Console, lalu set `Users/{uid}/role = "ADMIN"`.
  Tidak ada email/password admin yang disimpan di client.

## Pengganti teknologi Android

| Android | Web |
|---|---|
| Firebase Android SDK | Firebase JS SDK (compat) |
| osmdroid | Leaflet + tile OpenStreetMap |
| OSRM (FreeRoutingHelper) | `router.project-osrm.org` (sama) |
| ZXing | qrcodejs (generate) + jsQR (scan kamera) |
| LocationTrackingService | `navigator.geolocation` |
| CameraX / foto KTP | `<input type="file">` + canvas (resize 480px, JPEG q70, Base64) |
