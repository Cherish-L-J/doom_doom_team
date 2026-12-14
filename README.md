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
    views-broadcast.js # halaman siaran publik (mode tamu/read-only)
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
| Status Pendonor (admin) | `#/admin/donors` |
| Riwayat Broadcast & Donasi (admin) | `#/admin/history` |
| Feed siaran publik (guest/read-only) | `#/broadcast` |
| Broadcast publik (guest/read-only) | `#/broadcast/:kind/:id` (`kind` = `emergency` atau `stock`) |

## Kompatibilitas data (skema sama persis)

- `/Users/{uid}` — `isVerified` tetap **string** (`"true"/"false"/"rejected"`).
- `/emergency_requests`, `/applicants`, `/checkins`, `/checkupResults`, `/donorHistory`,
  `/chats` (pesan terenkripsi AES-128-CBC, pesan otomatis RS plaintext), `/available_donors`,
  `/normal_broadcasts`, `/broadcast_notifications`, `/userChats` (index daftar chat),
  `/PrivateUsers` (foto KYC), `/admins` (penanda admin untuk rules).
- QR tiket pendonor = raw UID; QR penyelesaian RS = `BDAPP_HOSPITAL_COMPLETE:{hospitalUid}`.
- Kunci chat: `SHA-256(roomId + "BDApp_S3cur3_K3y!")` → key 16 byte + IV 16 byte.
- Admin: buat akun lewat Firebase Console, lalu set `Users/{uid}/role = "ADMIN"`.
  Tidak ada email/password admin yang disimpan di client.

## Keamanan & Firebase Rules

Rules ada di `../firebase_rules.json` (root repo Android/web). Ringkasannya:

- **Root `/` tidak bisa dibaca/ditulis** (`.read`/`.write` = `false`). Web tidak lagi
  memakai `db.ref("/")`; setiap halaman membaca node yang dibutuhkan saja
  (helper `onNodes`/`readNodes` di `core.js`).
- **Foto KYC dipisah ke `/PrivateUsers/{uid}`** (`ktpPhotoBase64`, `selfiePhotoBase64`,
  `licensePhotoBase64`). Hanya pemilik dan admin yang boleh membaca/menulis.
  Field foto di `/Users` diblokir lewat `.validate: false`; data lama dimigrasikan
  otomatis oleh web saat pemilik login (dan oleh dashboard admin).
- **Chat** hanya bisa dibaca/ditulis oleh dua peserta room (`$chatId` mengandung `auth.uid`),
  atau admin. Daftar chat memakai index `/userChats/{uid}/{chatId}` sehingga tidak perlu
  membaca seluruh `/chats`.
- Chat lama yang belum punya index tidak muncul di daftar setelah rules baru dipasang.
  Migrasi sekali lewat **Realtime Database → Data**: untuk setiap room di `/chats`,
  buat `userChats/{uidPeserta}/{chatId} = true`. Pesan baru juga otomatis membuat index.
- **Admin** ditentukan lewat node `/admins/{uid} = true` (bukan hardcode UID di rules).
  Node ini tidak bisa dibaca client dan hanya bisa diubah oleh admin yang sudah ada.
- `/Users` tetap dapat dibaca pengguna terautentikasi karena halaman "Mulai Chat" dan
  pencarian pengguna membutuhkannya. Karena itu data sensitif (foto KTP/selfie/izin)
  **wajib** berada di `/PrivateUsers`, bukan `/Users`.

### Langkah deploy (sekali saja)

1. Buat akun admin di **Firebase Console → Authentication**, salin UID-nya.
2. Di **Realtime Database → Data**, buat node `admins/{UID_ADMIN}` bernilai `true`.
   (Langkah ini lewat Console karena rules belum mengizinkan client menulis `admins`.)
3. Set `Users/{UID_ADMIN}/role = "ADMIN"` dan `isVerified = "true"`.
4. Salin isi `firebase_rules.json` ke **Realtime Database → Rules**, lalu **Publish**.
5. Buka web, login sebagai pengguna lama. Foto KYC lama akan otomatis dipindahkan
   dari `/Users` ke `/PrivateUsers`. Setelah semua pengguna pernah login (atau admin
   membuka dashboard), field foto di `/Users` akan kosong.

### Catatan kompatibilitas Android

- Android masih membaca `/Users` secara langsung; field publik tetap tersedia.
- Agar daftar chat Android tetap sinkron, aplikasi Android sebaiknya juga menulis
  `/userChats/{uid}/{chatId} = true` saat mengirim pesan (web sudah melakukannya).
- Jika Android masih menulis foto KTP ke `/Users`, penulisan itu akan ditolak rules
  setelah deploy. Pindahkan penulisan foto Android ke `/PrivateUsers/{uid}`.
- Sampai migrasi selesai, foto lama di `/Users` masih dapat dibaca pengguna
  terautentikasi. Jalankan langkah 5 untuk membersihkannya.

## Pengganti teknologi Android

| Android | Web |
|---|---|
| Firebase Android SDK | Firebase JS SDK (compat) |
| osmdroid | Leaflet + tile OpenStreetMap |
| OSRM (FreeRoutingHelper) | `router.project-osrm.org` (sama) |
| ZXing | qrcodejs (generate) + jsQR (scan kamera) |
| LocationTrackingService | `navigator.geolocation` |
| CameraX / foto KTP | `<input type="file">` + canvas (resize 480px, JPEG q70, Base64) |
