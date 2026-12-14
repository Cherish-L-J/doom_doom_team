// Inti aplikasi: inisialisasi Firebase, state global, router hash, shell UI, toast & modal.

firebase.initializeApp(FIREBASE_CONFIG);
const auth = firebase.auth();
const firebaseDb = firebase.database();

// Facade database: Mode Tamu memakai penyimpanan lokal in-memory (lihat
// js/guest-mode.js) sehingga tidak ada aksi tulis yang menyentuh Firebase.
// Saat tidak berada di Mode Tamu, seluruh operasi tetap memakai Firebase asli.
const db = {
  ref(path) {
    if (window.App && window.App.isGuest && window.GuestDB) return window.GuestDB.ref(path);
    return firebaseDb.ref(path);
  },
};

// Pastikan sesi login tersimpan di localStorage (bertahan setelah reload/tutup tab).
// Ini mencegah Firebase kehilangan sesi saat halaman di-reload.
auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(() => {});

const App = {
  user: null,          // Firebase Auth user (atau user simulasi Mode Tamu)
  profile: null,       // /Users/{uid}
  profileRef: null,    // listener aktif profil
  route: null,         // { name, params, query }
  cleanup: [],         // fungsi cleanup listener rute aktif
  qrStop: null,        // fungsi stop scanner QR yang sedang aktif
  isGuest: false,      // true bila sesi Mode Tamu read-only aktif (tidak menyentuh Firebase)
};
// Ekspos state inti untuk debugging & integrasi Mode Tamu (bukan data sensitif).
window.App = App;

function addRouteCleanup(fn) { App.cleanup.push(fn); }
function onValue(ref, cb, errCb) {
  const l = ref.on("value", cb, errCb || (() => {}));
  addRouteCleanup(() => ref.off("value", l));
  return l;
}
function onChildAdded(ref, cb) {
  const l = ref.on("child_added", cb);
  addRouteCleanup(() => ref.off("child_added", l));
}

// Dengarkan beberapa sub-node (bukan root "/") lalu gabungkan menjadi satu
// objek agar view tidak perlu membaca seluruh database.
function onNodes(spec, cb, errCb) {
  const state = {};
  spec.forEach(({ key, path }) => {
    const ref = db.ref(path);
    onValue(ref, (snap) => {
      let target = state;
      for (let i = 0; i < key.length - 1; i++) {
        if (!target[key[i]] || typeof target[key[i]] !== "object") target[key[i]] = {};
        target = target[key[i]];
      }
      target[key[key.length - 1]] = snap.val();
      cb(state);
    }, errCb);
  });
}

// Versi sekali-baca dari onNodes (untuk validasi sebelum menulis).
async function readNodes(spec) {
  const state = {};
  await Promise.all(spec.map(async ({ key, path }) => {
    const snap = await db.ref(path).once("value");
    let target = state;
    for (let i = 0; i < key.length - 1; i++) {
      if (!target[key[i]] || typeof target[key[i]] !== "object") target[key[i]] = {};
      target = target[key[i]];
    }
    target[key[key.length - 1]] = snap.val();
  }));
  return state;
}

// Foto KYC tidak boleh berada di /Users karena node itu dapat dibaca semua
// pengguna terautentikasi. Pindahkan ke /PrivateUsers (hanya pemilik & admin).
const KYC_PHOTO_FIELDS = ["ktpPhotoBase64", "selfiePhotoBase64", "licensePhotoBase64"];
async function migrateKycPhotos(uid, profile) {
  if (!uid || !profile) return;
  const present = KYC_PHOTO_FIELDS.filter(f => profile[f]);
  if (!present.length) return;
  const photos = {}, clear = {};
  present.forEach(f => { photos[f] = profile[f]; clear[f] = null; });
  try {
    await db.ref("PrivateUsers/" + uid).update(photos);
    await db.ref("Users/" + uid).update(clear);
  } catch (e) { /* biarkan alur utama berjalan bila rules lama melarang */ }
}

// ---------------------------------------------------------------- Navigasi
function navigate(hash, replace = false) {
  if (replace) location.replace(hash);
  else location.hash = hash;
}

// Lacak perpindahan halaman internal agar tombol "← Kembali" aman dipakai:
// bila halaman dibuka langsung (bookmark/tautan luar) tanpa riwayat internal,
// tombol memakai rute fallback alih-alih history.back() yang bisa keluar aplikasi.
let _lastRenderedHash = null;
let _hasInAppHistory = false;
function noteRouteVisit() {
  const current = location.hash || "#/";
  if (_lastRenderedHash !== null && _lastRenderedHash !== current) _hasInAppHistory = true;
  _lastRenderedHash = current;
}
function goBack(fallbackHash) {
  if (_hasInAppHistory) window.history.back();
  else navigate(fallbackHash || "#/", true);
}
// Tombol kembali standar (gaya outline sekunder) untuk header/action bar halaman.
function backButtonHTML(fallbackHash, opts = {}) {
  const label = opts.label || "← Kembali";
  const cls = opts.className || "btn btn-outline btn-sm";
  return `<button type="button" class="${cls}" data-back="${esc(fallbackHash || "#/")}" aria-label="Kembali ke halaman sebelumnya">${esc(label)}</button>`;
}
document.addEventListener("click", (e) => {
  const btn = e.target && e.target.closest ? e.target.closest("[data-back]") : null;
  if (!btn) return;
  e.preventDefault();
  goBack(btn.getAttribute("data-back") || "#/");
});

// Keluar dari sesi tamu sebelum membuka login/daftar. Tanpa ini, guard rute
// tamu akan mengembalikan pengguna ke feed sebelum form auth sempat tampil.
function gotoAuthentication(hash) {
  if (window.GuestMode && GuestMode.isActive()) {
    GuestMode.stop({ skipNavigate: true, silent: true });
  }
  navigate(hash);
}

const ROUTES = {};
function registerRoute(name, fn) { ROUTES[name] = fn; }

function parseHash() {
  const raw = (location.hash || "#/login").replace(/^#\/?/, "");
  const [path, qs] = raw.split("?");
  const parts = path.split("/").filter(Boolean);
  const query = {};
  if (qs) new URLSearchParams(qs).forEach((v, k) => { query[k] = v; });
  return { name: parts[0] || "login", parts, params: parts.slice(1), query, path: parts.join("/") };
}

function matchRoute(parts) {
  // "dashboard" adalah istilah lama untuk beranda pendonor; perlakukan sebagai home.
  const normalized = parts[0] === "dashboard" ? ["home", ...parts.slice(1)] : parts;
  // coba prefix terpanjang dulu: /hospital/applicants/ID → "hospital/applicants" + params [ID]
  for (let i = normalized.length; i >= 1; i--) {
    const key = normalized.slice(0, i).join("/");
    if (ROUTES[key]) return { key, params: normalized.slice(i) };
  }
  return { key: "home", params: [] };
}

function runRoute() {
  // Jika auth Firebase belum selesai dicek, tahan — jangan redirect ke login dulu.
  // window._authResolved di-set oleh main.js saat onAuthStateChanged pertama kali dipanggil.
  if (window._authResolved === false) return;

  // hentikan kamera scanner dari rute sebelumnya (hindari kamera menyala terus)
  if (App.qrStop) { try { App.qrStop(); } catch (e) {} App.qrStop = null; }
  // bersihkan listener rute sebelumnya
  App.cleanup.forEach(fn => { try { fn(); } catch (e) {} });
  App.cleanup = [];

  const parsed = parseHash();
  const name = parsed.name;
  const query = parsed.query;
  const matched = matchRoute(parsed.parts);
  const params = matched.params;
  App.route = { name, params, query, key: matched.key };
  const view = document.getElementById("view");

  const publicRoutes = ["login", "register", "broadcast"];
  if (!App.user && !publicRoutes.includes(name)) {
    navigate("#/login", true);
    return;
  }
  // Tamu hanya boleh berada di feed/siaran publik. Semua rute transaksional
  // (donor, RS, admin, chat, peta, profil) diarahkan kembali ke feed.
  if (App.isGuest && name !== "broadcast") {
    navigate("#/broadcast", true);
    return;
  }
  if (App.user && (name === "login" || (name === "register" && parsed.parts.length < 2))) {
    navigate(defaultRouteForRole(App.profile && App.profile.role), true);
    return;
  }

  // guard peran
  const role = (App.profile && App.profile.role) || "DONOR";
  const adminOnly = ["admin"];
  const hospitalOnly = ["hospital"];
  if (adminOnly.includes(name) && role !== "ADMIN") { navigate(defaultRouteForRole(role), true); return; }
  if (hospitalOnly.includes(name) && role !== "HOSPITAL" && role !== "ADMIN") { navigate(defaultRouteForRole(role), true); return; }

  const fn = ROUTES[matched.key];
  window.scrollTo(0, 0);
  noteRouteVisit();
  fn(view, params, query);
}

function defaultRouteForRole(role) {
  if (role === "GUEST") return "#/broadcast";
  if (role === "ADMIN") return "#/admin";
  if (role === "HOSPITAL") return "#/hospital";
  return "#/home";
}

window.addEventListener("hashchange", runRoute);

// ---------------------------------------------------------------- Tema (Mode Gelap)
function isDarkMode() {
  try { return localStorage.getItem("bd_dark_mode") === "1"; } catch (e) { return false; }
}
function applyDarkMode(on) {
  document.documentElement.classList.toggle("dark", !!on);
  document.documentElement.style.colorScheme = on ? "dark" : "light";
  if (document.body) document.body.classList.toggle("dark", !!on);
}
function setDarkMode(on) {
  try { localStorage.setItem("bd_dark_mode", on ? "1" : "0"); } catch (e) {}
  applyDarkMode(on);
}
applyDarkMode(isDarkMode());
window.addEventListener("storage", (e) => {
  if (e.key === "bd_dark_mode") applyDarkMode(e.newValue === "1");
});

// ---------------------------------------------------------------- Profil realtime
function bindProfile(uid) {
  // Jangan pasang listener ganda untuk uid yang sama.
  if (App.profileRef && App.profileRef.key === uid) return;
  if (App.profileRef) { App.profileRef.off("value", App.profileListener); }

  App.profileRef = db.ref("Users/" + uid);

  // Listener realtime: update App.profile setiap ada perubahan.
  // Hanya re-render halaman jika user masih di halaman publik (login/register)
  // karena view lain punya listener Firebase sendiri dan reaktif sendiri.
  App.profileListener = App.profileRef.on("value", snap => {
    const updated = snap.val();
    if (!updated) return;
    App.profile = updated;
    // Migrasi otomatis foto KYC lama dari /Users ke /PrivateUsers.
    migrateKycPhotos(uid, updated);
    document.dispatchEvent(new CustomEvent("profile-updated"));
    const current = parseHash();
    // Jangan render ulang langkah registrasi yang sedang diisi: setiap update
    // profil (mis. simpan alamat) akan menghapus input yang belum dikirim.
    if (current.name === "login" || (current.name === "register" && !current.params.length)) runRoute();
  });

  // One-time load saat pertama kali: tunggu profil lalu jalankan router.
  // Ini yang menentukan halaman apa yang dirender setelah reload.
  const MAX_PROFILE_RETRIES = 10;
  const RETRY_DELAY_MS = 300;
  const loadProfile = (attempt) => {
    App.profileRef.once("value").then(snap => {
      if (!App.user || App.user.uid !== uid) return; // sudah logout / ganti akun
      App.profile = snap.val();
      if (App.profile) {
        const cur = parseHash();
        if (cur.name === "login" || (cur.name === "register" && !cur.params.length)) runRoute();
        else if (!["map", "chat", "register"].includes(cur.name)) runRoute();
        return;
      }
      if (attempt < MAX_PROFILE_RETRIES) {
        setTimeout(() => loadProfile(attempt + 1), RETRY_DELAY_MS);
        return;
      }
      auth.signOut();
      toast("Data user tidak ditemukan", "error");
    });
  };
  loadProfile(0);
}

// ---------------------------------------------------------------- UI shell
function renderShell(view, opts) {
  const role = App.profile && App.profile.role;
  const name = App.profile ? (App.profile.name || "") : "";
  const navItems = {
    DONOR: [
      { route: "#/home", icon: "🏠", label: "Beranda" },
      { route: "#/map", icon: "🗺️", label: "Peta" },
      { route: "#/chat", icon: "💬", label: "Chat" },
      { route: "#/profile", icon: "👤", label: "Profil" },
    ],
    HOSPITAL: [
      { route: "#/hospital", icon: "🏠", label: "Beranda" },
      { route: "#/map", icon: "🗺️", label: "Peta" },
      { route: "#/chat", icon: "💬", label: "Chat" },
      { route: "#/profile", icon: "👤", label: "Profil" },
    ],
    ADMIN: [
      { route: "#/admin", icon: "🏠", label: "Beranda" },
      { route: "#/admin/map", icon: "🗺️", label: "Peta" },
      { route: "#/chat", icon: "💬", label: "Chat" },
      { route: "#/profile", icon: "👤", label: "Profil" },
    ],
  };
  const items = navItems[role] || navItems.DONOR;
  const pageClass = (opts && opts.pageClass) ? ` ${opts.pageClass}` : "";
  // Tombol Customer Service hanya untuk pengguna nyata dengan peran pendonor/RS.
  const showCsButton = !App.isGuest && (role === "DONOR" || role === "HOSPITAL");
  view.innerHTML = `
    <header class="topbar${App.isGuest ? " guest-mode" : ""}">
      <div class="topbar-inner">
        <a class="brand" href="${defaultRouteForRole(role)}"><span class="brand-drop">🩸</span> Donor Darah <small>&amp; Obat Langka</small></a>
        <div class="topbar-right">
          ${App.isGuest ? `<span class="chip chip-warn guest-chip" title="Anda menjelajahi siaran publik dalam mode read-only">👁️ Mode Tamu</span>` : ""}
          ${showCsButton ? `<button type="button" class="btn btn-sm btn-outline cs-btn" id="cs-btn" title="Hubungi Customer Service (Admin)" aria-label="Hubungi Customer Service">🎧 <span class="cs-btn-label">CS</span></button>` : ""}
          <span class="chip">${roleLabel(role)}</span>
          ${App.isGuest ? `<button type="button" class="btn btn-sm btn-outline guest-exit" id="guest-exit" title="Keluar dari Mode Tamu">Keluar / Daftar</button>` : ""}
          <a href="#/profile" class="avatar" title="${esc(name)}">${esc(initials(name))}</a>
        </div>
      </div>
    </header>
    <main class="page${pageClass}" id="page"></main>
    <nav class="bottomnav">
      ${items.map(i => {
        const active = "#" + location.hash.split("?")[0].slice(1);
        const isActive = active === i.route || active.startsWith(i.route + "/");
        return `<a href="${i.route}" class="bottomnav-item ${isActive ? "active" : ""}"><span>${i.icon}</span><small>${i.label}</small></a>`;
      }).join("")}
    </nav>
  `;
  if (App.isGuest) {
    const exitBtn = view.querySelector("#guest-exit");
    if (exitBtn) {
      exitBtn.onclick = async () => {
        const ok = await confirmDialog(
          "Keluar dari Mode Tamu?",
          "Sesi tamu akan dihapus dan Anda kembali ke halaman login untuk masuk atau mendaftar akun.",
          "Ya, Keluar"
        );
        if (!ok) return;
        GuestMode.stop();
        toast("Sesi tamu berakhir. Silakan masuk atau daftar akun.", "success");
      };
    }
  }
  const csBtn = view.querySelector("#cs-btn");
  if (csBtn) {
    csBtn.onclick = () => {
      if (typeof openCustomerServiceChat === "function") openCustomerServiceChat();
      else toast("Fitur Customer Service belum tersedia.", "error");
    };
  }
  return view.querySelector("#page");
}

function roleLabel(role) {
  if (role === "ADMIN") return "Admin";
  if (role === "HOSPITAL") return "Rumah Sakit";
  return "Pendonor";
}
function initials(name) {
  if (!name) return "?";
  return name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase();
}

// ---------------------------------------------------------------- Toast & modal
// Toast yang sama (teks + tipe) dalam jendela singkat akan memperbarui toast aktif,
// bukan menumpuk. Jumlah toast yang terlihat juga dibatasi agar aksi beruntun
// (mis. klik "Lokasi Saya" berkali-kali) tidak membanjiri layar.
const TOAST_TTL = 3200;
const TOAST_DEDUPE_MS = 4500;
const TOAST_MAX_VISIBLE = 3;
const _toastActive = new Map();

function _removeToast(key, immediate = false) {
  const entry = _toastActive.get(key);
  if (!entry) return;
  _toastActive.delete(key);
  if (entry.timer) clearTimeout(entry.timer);
  const el = entry.el;
  if (!el || !el.parentNode) return;
  if (immediate) { el.remove(); return; }
  el.classList.add("out");
  setTimeout(() => el.remove(), 300);
}

function toast(msg, type = "info") {
  const host = document.getElementById("toasts");
  if (!host) return;
  const text = String(msg == null ? "" : msg);
  const key = `${type}|${text}`;
  const now = Date.now();
  const prev = _toastActive.get(key);

  // Perbarui toast identik yang masih aktif dan belum kedaluwarsa.
  if (prev && prev.el && prev.el.isConnected && (now - prev.at) < TOAST_DEDUPE_MS) {
    prev.at = now;
    prev.el.classList.remove("out");
    if (prev.timer) clearTimeout(prev.timer);
    prev.timer = setTimeout(() => _removeToast(key), TOAST_TTL);
    return prev.el;
  }

  // Batasi jumlah toast di layar: singkirkan yang paling lama.
  while (host.children.length >= TOAST_MAX_VISIBLE) {
    const oldest = host.firstElementChild;
    if (!oldest) break;
    for (const [k, entry] of _toastActive) {
      if (entry.el === oldest) { _removeToast(k, true); break; }
    }
    if (oldest.parentNode) oldest.remove();
  }

  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.textContent = text;
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  el.dataset.toastKey = key;
  host.appendChild(el);

  const entry = { el, at: now, timer: null };
  entry.timer = setTimeout(() => _removeToast(key), TOAST_TTL);
  _toastActive.set(key, entry);
  return el;
}

function modal({ title, body, actions, wide = false, onClose = null }) {
  return new Promise(resolve => {
    const overlay = document.createElement("div");
    overlay.className = "overlay";
    overlay.innerHTML = `
      <div class="modal ${wide ? "modal-wide" : ""}">
        <div class="modal-head"><h3>${esc(title)}</h3><button class="modal-x">×</button></div>
        <div class="modal-body"></div>
        <div class="modal-foot"></div>
      </div>`;
    document.body.appendChild(overlay);
    let closed = false;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (!overlay.isConnected) { document.removeEventListener("keydown", onKey); return; }
      close(null);
    };
    const close = (val) => {
      if (closed) return;
      closed = true;
      document.removeEventListener("keydown", onKey);
      try { if (typeof onClose === "function") onClose(val); } catch (err) { console.warn("modal onClose:", err); }
      overlay.remove();
      resolve(val);
    };
    overlay.__close = close;
    document.addEventListener("keydown", onKey);
    overlay.querySelector(".modal-x").onclick = () => close(null);
    overlay.addEventListener("click", e => { if (e.target === overlay) close(null); });
    const bodyEl = overlay.querySelector(".modal-body");
    if (typeof body === "string") bodyEl.innerHTML = body;
    else bodyEl.appendChild(body);
    const foot = overlay.querySelector(".modal-foot");
    (actions || [{ label: "Tutup", value: null }]).forEach(a => {
      const b = document.createElement("button");
      b.className = `btn ${a.danger ? "btn-danger" : a.primary ? "btn-primary" : "btn-ghost"}`;
      b.textContent = a.label;
      b.onclick = async () => {
        if (a.onClick) { const keep = await a.onClick(close, overlay); if (keep === false) return; }
        else close(a.value);
      };
      foot.appendChild(b);
    });
  });
}

function confirmDialog(title, message, okLabel = "Ya, Lanjutkan") {
  return modal({
    title,
    body: `<p class="muted" style="white-space:pre-line">${esc(message)}</p>`,
    actions: [{ label: "Batal", value: false }, { label: okLabel, primary: true, danger: true, value: true }]
  });
}

// Dialog alasan wajib (pembatalan pendonor / penutupan dini oleh RS).
// Mengembalikan string alasan minimal `minLen` karakter, atau null bila batal.
function reasonDialog({
  title,
  message = "",
  options = [],
  placeholder = "Tulis alasan…",
  okLabel = "Konfirmasi",
  danger = true,
  minLen = 5,
}) {
  return new Promise(resolve => {
    const overlay = document.createElement("div");
    overlay.className = "overlay";
    const opts = options.map((o, i) => `
      <label class="reason-option">
        <input type="radio" name="rd-reason" value="${esc(o)}" id="rd-opt-${i}">
        <span>${esc(o)}</span>
      </label>`).join("");
    const btnClass = danger ? "btn-danger" : "btn-primary";
    overlay.innerHTML = `
      <div class="modal modal-wide">
        <div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="modal-x">×</button></div>
        <div class="modal-body">
          ${message ? `<p class="muted" style="white-space:pre-line">${esc(message)}</p>` : ""}
          ${options.length ? `<div class="reason-options">${opts}</div>` : ""}
          <label class="field"><span>${options.length ? "Atau tulis alasan manual" : "Alasan"}</span>
            <textarea class="input" id="rd-reason-text" rows="3" maxlength="300" placeholder="${esc(placeholder)}"></textarea>
          </label>
          <p class="reason-hint muted small" id="rd-reason-hint">Alasan wajib diisi minimal ${minLen} karakter.</p>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-ghost" id="rd-reason-cancel">Batal</button>
          <button type="button" class="btn ${btnClass}" id="rd-reason-ok" disabled>${esc(okLabel)}</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    const textEl = overlay.querySelector("#rd-reason-text");
    const hint = overlay.querySelector("#rd-reason-hint");
    const okBtn = overlay.querySelector("#rd-reason-ok");
    let closed = false;

    const readReason = () => {
      const manual = textEl.value.trim();
      const picked = overlay.querySelector('input[name="rd-reason"]:checked');
      return manual.length >= minLen ? manual : (picked ? picked.value : "");
    };
    const refresh = () => {
      const reason = readReason();
      const ready = reason.length >= minLen;
      okBtn.disabled = !ready;
      hint.textContent = ready ? "Alasan siap disimpan." : `Alasan wajib diisi minimal ${minLen} karakter.`;
      hint.classList.toggle("ok", ready);
    };
    const finish = (val) => {
      if (closed) return;
      closed = true;
      document.removeEventListener("keydown", onKey);
      overlay.remove();
      resolve(val);
    };
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (!overlay.isConnected) { document.removeEventListener("keydown", onKey); return; }
      finish(null);
    };
    document.addEventListener("keydown", onKey);
    overlay.querySelector(".modal-x").onclick = () => finish(null);
    overlay.querySelector("#rd-reason-cancel").onclick = () => finish(null);
    overlay.addEventListener("click", e => { if (e.target === overlay) finish(null); });
    textEl.addEventListener("input", refresh);
    overlay.querySelectorAll('input[name="rd-reason"]').forEach(r => r.addEventListener("change", () => {
      // Pilihan cepat menimpa teks manual agar alasan yang disimpan jelas.
      if (r.checked) textEl.value = "";
      refresh();
    }));
    okBtn.onclick = () => {
      const reason = readReason();
      if (reason.length < minLen) return;
      finish(reason);
    };
    refresh();
    setTimeout(() => { try { textEl.focus(); } catch (e) {} }, 30);
  });
}

let promptSeq = 0;

// Pintu masuk terkendali untuk tamu (guest mode read-only). Tidak pernah
// mengeksekusi aksi tulis; hanya mengarahkan ke login / daftar.
function promptGuestLogin(featureLabel = "fitur ini") {
  return modal({
    title: "Masuk Diperlukan",
    body: `<p class="muted">Mode tamu hanya dapat melihat informasi siaran secara read-only.
      Untuk mengakses ${esc(featureLabel)}, silakan masuk atau daftar terlebih dahulu.</p>
      <div class="banner info small">🔒 Data dan peran terproteksi tidak ditampilkan di mode tamu.</div>`,
    actions: [
      { label: "Nanti", value: null },
      { label: "Daftar", onClick: (close) => { close(); gotoAuthentication("#/register"); } },
      { label: "Masuk", primary: true, onClick: (close) => { close(); gotoAuthentication("#/login"); } },
    ],
  });
}

function promptDialog(title, message, placeholder = "", initialValue = "") {
  const id = "dlg-prompt-" + (++promptSeq);
  return modal({
    title,
    body: `<p class="muted">${esc(message)}</p><input class="input" id="${id}" placeholder="${esc(placeholder)}" value="${esc(initialValue)}">`,
    actions: [
      { label: "Batal", value: null },
      { label: "Kirim", primary: true, onClick: (close, overlay) => close(overlay.querySelector("#" + id).value) }
    ]
  });
}

// ---------------------------------------------------------------- Badge util
function urgencyBadge(urg) {
  const map = {
    HIGH: ["🔴 Sangat Urgent", "badge-urgent"],
    MID: ["🟡 Urgent Biasa", "badge-mid"],
    LOW: ["🟢 Kebutuhan Biasa", "badge-low"],
  };
  const [label, cls] = map[urg] || map.LOW;
  return `<span class="badge ${cls}">${label}</span>`;
}
const STATUS_META = {
  PENDING: ["Menunggu Persetujuan", "badge-mid"],
  APPROVED: ["Disetujui — Menuju RS", "badge-info"],
  ARRIVED: ["Sudah Tiba di RS", "badge-info"],
  DONATING: ["Sedang Proses Donor", "badge-urgent"],
  COMPLETED: ["Berhasil", "badge-ok"],
  NOT_ELIGIBLE: ["Tidak Layak", "badge-urgent"],
  CANCELLED: ["Dibatalkan", "badge-low"],
  REJECTED: ["Ditolak", "badge-urgent"],
  ACTIVE: ["Aktif", "badge-urgent"],
  FULFILLED: ["Berhasil", "badge-ok"],
  BERHASIL: ["Berhasil", "badge-ok"],
  GAGAL: ["Tidak Layak / Gagal", "badge-urgent"],
  DIBATALKAN: ["Dibatalkan", "badge-low"],
  DITOLAK: ["Ditolak", "badge-urgent"],
  VERIFIED: ["Terverifikasi", "badge-ok"],
  EXPIRED: ["Kedaluwarsa", "badge-low"],
  INACTIVE: ["Tidak Aktif", "badge-low"],
};

function statusLabel(status) {
  const key = String(status == null ? "" : status).toUpperCase();
  return (STATUS_META[key] || [status || "-"])[0];
}

function statusBadge(status) {
  const key = String(status == null ? "" : status).toUpperCase();
  const [label, cls] = STATUS_META[key] || [status || "-", "badge-low"];
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}
