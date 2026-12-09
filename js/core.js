<<<<<<< HEAD
// Inti aplikasi: inisialisasi Firebase, state global, router hash, shell UI, toast & modal.

firebase.initializeApp(FIREBASE_CONFIG);
const auth = firebase.auth();
const db = firebase.database();

// Inisialisasi Mode Gelap tersimpan
if (localStorage.getItem("bd_dark_mode") === "1") {
  document.documentElement.classList.add("dark");
}
function isDarkMode() {
  return document.documentElement.classList.contains("dark");
}
function setDarkMode(enabled) {
  document.documentElement.classList.toggle("dark", !!enabled);
  localStorage.setItem("bd_dark_mode", enabled ? "1" : "0");
}

const App = {
  user: null,          // Firebase Auth user
  profile: null,       // /Users/{uid}
  profileRef: null,    // listener aktif profil
  route: null,         // { name, params, query }
  cleanup: [],         // fungsi cleanup listener rute aktif
};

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

// ---------------------------------------------------------------- Navigasi
function navigate(hash, replace = false) {
  if (replace) location.replace(hash);
  else location.hash = hash;
}

const ROUTES = {};
function registerRoute(name, fn) { ROUTES[name] = fn; }

function parseHash() {
  const raw = (location.hash || "#/login").replace(/^#\/?/, "");
  const [path, qs] = raw.split("?");
  const parts = path.split("/").filter(Boolean);
  const query = {};
  if (qs) new URLSearchParams(qs).forEach((v, k) => { query[k] = v; });
  return { name: parts[0] || "login", params: parts.slice(1), query, path: parts.join("/") };
}

function runRoute() {
  // bersihkan listener rute sebelumnya
  App.cleanup.forEach(fn => { try { fn(); } catch (e) {} });
  App.cleanup = [];

  const { name, params, query, path } = parseHash();
  App.route = { name, params, query };
  const view = document.getElementById("view");

  const publicRoutes = ["login", "register"];
  if (!App.user && !publicRoutes.includes(name)) {
    navigate("#/login", true);
    return;
  }
  if (App.user && (name === "login" || (name === "register" && !params[0]))) {
    navigate(defaultRouteForRole(App.profile && App.profile.role), true);
    return;
  }

  // guard peran
  const role = (App.profile && App.profile.role) || "DONOR";
  const adminOnly = ["admin"];
  const hospitalOnly = ["hospital"];
  if (adminOnly.includes(name) && role !== "ADMIN") { navigate(defaultRouteForRole(role), true); return; }
  if (hospitalOnly.includes(name) && role !== "HOSPITAL" && role !== "ADMIN") { navigate(defaultRouteForRole(role), true); return; }

  const fn = ROUTES[path] || ROUTES[name] || ROUTES["home"];
  window.scrollTo(0, 0);
  fn(view, params, query);
}

function defaultRouteForRole(role) {
  if (role === "ADMIN") return "#/admin";
  if (role === "HOSPITAL") return "#/hospital";
  return "#/home";
}

window.addEventListener("hashchange", runRoute);

// ---------------------------------------------------------------- Profil realtime
function bindProfile(uid) {
  if (App.profileRef) { App.profileRef.off("value", App.profileListener); }
  App.profileRef = db.ref("Users/" + uid);
  App.profileListener = App.profileRef.on("value", snap => {
    App.profile = snap.val();
    if (!App.profile) return;
    // auto-provision admin
    if (App.profile && App.profile.role === "ADMIN") return;
    document.dispatchEvent(new CustomEvent("profile-updated"));
    const current = parseHash();
    if (current.name === "login" || (current.name === "register" && !current.params[0])) runRoute();
  });
  App.profileListenerOnce = App.profileRef.once("value").then(snap => {
    App.profile = snap.val();
    if (!App.profile) {
      // data user tidak ditemukan
      if (App.user && App.user.email &&
          App.user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
        ensureAdminProfile(App.user.uid).then(() => runRoute());
      } else {
        auth.signOut();
        toast("Data user tidak ditemukan", "error");
      }
      return;
    }
    const cur = parseHash();
    if (cur.name === "login" || (cur.name === "register" && !cur.params[0])) runRoute();
    else if (!["map", "chat"].includes(cur.name)) runRoute();
    if (App.profile && App.profile.role === "DONOR") startDonorLocationService();
    else stopDonorLocationService();
  });
}

async function ensureAdminProfile(uid) {
  await db.ref("Users/" + uid).update({
    name: "Admin Pusat", email: ADMIN_EMAIL, role: "ADMIN", phone: "-", isVerified: "true"
  });
  App.profile = (await db.ref("Users/" + uid).once("value")).val();
}

// ---------------------------------------------------------------- Pelacakan Lokasi Berkala Pendonor
App.donorTracker = { timer: null, watchId: null, lastSent: 0 };

function pushDonorLocation(pos) {
  if (!App.user || !App.profile || App.profile.role !== "DONOR") return;
  const now = Date.now();
  if (now - App.donorTracker.lastSent < 15000) return;
  App.donorTracker.lastSent = now;
  App.lastPos = pos;
  db.ref("available_donors/" + App.user.uid).update({
    name: App.profile.name || "Pendonor",
    bloodType: App.profile.bloodType || "-",
    lat: pos.lat,
    lng: pos.lng,
    updatedAt: now,
  }).catch(() => {});
}

function startDonorLocationService() {
  if (App.donorTracker.timer || !navigator.geolocation) return;
  const poll = () => {
    getCurrentPosition().then(pushDonorLocation).catch(() => {});
  };
  poll();
  App.donorTracker.timer = setInterval(poll, 30000);
  try {
    App.donorTracker.watchId = navigator.geolocation.watchPosition(
      p => pushDonorLocation({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => {},
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 15000 }
    );
  } catch (e) {}
}

function stopDonorLocationService() {
  if (App.donorTracker.timer) { clearInterval(App.donorTracker.timer); App.donorTracker.timer = null; }
  if (App.donorTracker.watchId != null && navigator.geolocation) {
    navigator.geolocation.clearWatch(App.donorTracker.watchId);
    App.donorTracker.watchId = null;
  }
}

async function logoutUser() {
  stopDonorLocationService();
  if (App.profileRef && App.profileListener) App.profileRef.off("value", App.profileListener);
  await auth.signOut();
  App.user = null;
  App.profile = null;
  navigate("#/login", true);
}

// ---------------------------------------------------------------- UI shell
function isNavActive(navRoute, curPath) {
  const target = navRoute.replace(/^#\/?/, "");
  if (curPath === target) return true;
  if (target === "home" && ["request", "waiting", "ticket", "checkin", "result"].some(p => curPath.startsWith(p))) return true;
  if (target === "chat" && (curPath.startsWith("chat/") || curPath.startsWith("chatroom"))) return true;
  if (target === "profile" && (curPath === "history" || curPath === "verify")) return true;
  if (target === "hospital/requests" && ["hospital/create", "hospital/applicants", "hospital/scan", "hospital/checkup"].some(p => curPath.startsWith(p))) return true;
  if (target === "admin" && curPath.startsWith("admin/kyc")) return true;
  return false;
}

function renderShell(view, opts) {
  const role = App.profile && App.profile.role;
  const name = App.profile ? (App.profile.name || "") : "";
  const navItems = {
    DONOR: [
      { route: "#/home", icon: "🏠", label: "Beranda" },
      { route: "#/map", icon: "🗺️", label: "Peta" },
      { route: "#/chat", icon: "💬", label: "Pesan" },
      { route: "#/profile", icon: "👤", label: "Profil" },
    ],
    HOSPITAL: [
      { route: "#/hospital", icon: "🏠", label: "Beranda" },
      { route: "#/hospital/requests", icon: "🚨", label: "Siaran" },
      { route: "#/map", icon: "🗺️", label: "Peta" },
      { route: "#/chat", icon: "💬", label: "Pesan" },
      { route: "#/profile", icon: "👤", label: "Profil" },
    ],
    ADMIN: [
      { route: "#/admin", icon: "🏠", label: "Beranda" },
      { route: "#/admin/map", icon: "🗺️", label: "Peta" },
      { route: "#/chat", icon: "💬", label: "Pesan" },
      { route: "#/profile", icon: "👤", label: "Profil" },
    ],
  };
  const items = navItems[role] || navItems.DONOR;
  const curPath = parseHash().path;
  view.innerHTML = `
    <header class="topbar">
      <div class="topbar-inner">
        <a class="brand" href="${defaultRouteForRole(role)}"><span class="brand-drop">🩸</span> Donor Darah <small>&amp; Obat Langka</small></a>
        <div class="topbar-right">
          <span class="chip">${roleLabel(role)}</span>
          <a href="#/profile" class="avatar" title="${esc(name)}">${esc(initials(name))}</a>
        </div>
      </div>
    </header>
    <main class="page" id="page"></main>
    <nav class="bottomnav">
      <div class="bottomnav-inner">
        ${items.map(i => `<a href="${i.route}" class="bottomnav-item ${isNavActive(i.route, curPath) ? "active" : ""}"><span>${i.icon}</span><small>${i.label}</small></a>`).join("")}
      </div>
    </nav>
  `;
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
function toast(msg, type = "info") {
  const host = document.getElementById("toasts");
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 300); }, 3200);
}

function modal({ title, body, actions, wide = false }) {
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
    const close = (val) => { overlay.remove(); resolve(val); };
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
    body: `<p class="muted">${message}</p>`,
    actions: [{ label: "Batal", value: false }, { label: okLabel, primary: true, danger: true, value: true }]
  });
}

function promptDialog(title, message, placeholder = "") {
  return modal({
    title,
    body: `<p class="muted">${message}</p><input class="input" id="dlg-prompt" placeholder="${esc(placeholder)}">`,
    actions: [
      { label: "Batal", value: null },
      { label: "Kirim", primary: true, onClick: (close) => close(document.getElementById("dlg-prompt").value) }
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
function statusBadge(status) {
  const map = {
    PENDING: ["Menunggu Persetujuan", "badge-mid"],
    APPROVED: ["Disetujui — Menuju RS", "badge-info"],
    ARRIVED: ["Sudah Tiba di RS", "badge-info"],
    DONATING: ["Sedang Proses Donor", "badge-urgent"],
    COMPLETED: ["Selesai", "badge-ok"],
    NOT_ELIGIBLE: ["Tidak Layak", "badge-urgent"],
    CANCELLED: ["Dibatalkan", "badge-low"],
    REJECTED: ["Ditolak", "badge-urgent"],
    ACTIVE: ["Aktif", "badge-urgent"],
    FULFILLED: ["Tercukupi", "badge-ok"],
    BERHASIL: ["Berhasil", "badge-ok"],
    GAGAL: ["Gagal", "badge-urgent"],
    DIBATALKAN: ["Dibatalkan", "badge-low"],
  };
  const [label, cls] = map[status] || [status || "-", "badge-low"];
  return `<span class="badge ${cls}">${label}</span>`;
}
=======
// Inti aplikasi: inisialisasi Firebase, state global, router hash, shell UI, toast & modal.

firebase.initializeApp(FIREBASE_CONFIG);
const auth = firebase.auth();
const db = firebase.database();

const App = {
  user: null,          // Firebase Auth user
  profile: null,       // /Users/{uid}
  profileRef: null,    // listener aktif profil
  route: null,         // { name, params, query }
  cleanup: [],         // fungsi cleanup listener rute aktif
};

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

// ---------------------------------------------------------------- Navigasi
function navigate(hash, replace = false) {
  if (replace) location.replace(hash);
  else location.hash = hash;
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
  // coba prefix terpanjang dulu: /hospital/applicants/ID → "hospital/applicants" + params [ID]
  for (let i = parts.length; i >= 1; i--) {
    const key = parts.slice(0, i).join("/");
    if (ROUTES[key]) return { key, params: parts.slice(i) };
  }
  return { key: "home", params: [] };
}

function runRoute() {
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

  const publicRoutes = ["login", "register"];
  if (!App.user && !publicRoutes.includes(name)) {
    navigate("#/login", true);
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
  fn(view, params, query);
}

function defaultRouteForRole(role) {
  if (role === "ADMIN") return "#/admin";
  if (role === "HOSPITAL") return "#/hospital";
  return "#/home";
}

window.addEventListener("hashchange", runRoute);

// ---------------------------------------------------------------- Profil realtime
function bindProfile(uid) {
  if (App.profileRef) { App.profileRef.off("value", App.profileListener); }
  App.profileRef = db.ref("Users/" + uid);
  App.profileListener = App.profileRef.on("value", snap => {
    App.profile = snap.val();
    if (!App.profile) return;
    // auto-provision admin
    if (App.profile && App.profile.role === "ADMIN") return;
    document.dispatchEvent(new CustomEvent("profile-updated"));
    const current = parseHash();
    if (["login", "register"].includes(current.name)) runRoute();
  });
  App.profileListenerOnce = App.profileRef.once("value").then(snap => {
    App.profile = snap.val();
    if (!App.profile) {
      // data user tidak ditemukan
      if (App.user && App.user.email &&
          App.user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
        ensureAdminProfile(App.user.uid).then(() => runRoute());
      } else {
        auth.signOut();
        toast("Data user tidak ditemukan", "error");
      }
      return;
    }
    const cur = parseHash();
    if (cur.name === "login" || cur.name === "register") runRoute();
    else if (!["map", "chat"].includes(cur.name)) runRoute();
  });
}

async function ensureAdminProfile(uid) {
  await db.ref("Users/" + uid).update({
    name: "Admin Pusat", email: ADMIN_EMAIL, role: "ADMIN", phone: "-", isVerified: "true"
  });
  App.profile = (await db.ref("Users/" + uid).once("value")).val();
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
  view.innerHTML = `
    <header class="topbar">
      <div class="topbar-inner">
        <a class="brand" href="${defaultRouteForRole(role)}"><span class="brand-drop">🩸</span> Donor Darah <small>&amp; Obat Langka</small></a>
        <div class="topbar-right">
          <span class="chip">${roleLabel(role)}</span>
          <a href="#/profile" class="avatar" title="${esc(name)}">${esc(initials(name))}</a>
        </div>
      </div>
    </header>
    <main class="page" id="page"></main>
    <nav class="bottomnav">
      ${items.map(i => `<a href="${i.route}" class="bottomnav-item ${i.route === "#" + location.hash.split("?")[0].slice(1) ? "active" : ""}"><span>${i.icon}</span><small>${i.label}</small></a>`).join("")}
    </nav>
  `;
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
function toast(msg, type = "info") {
  const host = document.getElementById("toasts");
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 300); }, 3200);
}

function modal({ title, body, actions, wide = false }) {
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
    const close = (val) => { overlay.remove(); resolve(val); };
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
    body: `<p class="muted">${message}</p>`,
    actions: [{ label: "Batal", value: false }, { label: okLabel, primary: true, danger: true, value: true }]
  });
}

function promptDialog(title, message, placeholder = "", initialValue = "") {
  return modal({
    title,
    body: `<p class="muted">${message}</p><input class="input" id="dlg-prompt" placeholder="${esc(placeholder)}" value="${esc(initialValue)}">`,
    actions: [
      { label: "Batal", value: null },
      { label: "Kirim", primary: true, onClick: (close) => close(document.getElementById("dlg-prompt").value) }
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
function statusBadge(status) {
  const map = {
    PENDING: ["Menunggu Persetujuan", "badge-mid"],
    APPROVED: ["Disetujui — Menuju RS", "badge-info"],
    ARRIVED: ["Sudah Tiba di RS", "badge-info"],
    DONATING: ["Sedang Proses Donor", "badge-urgent"],
    COMPLETED: ["Selesai", "badge-ok"],
    NOT_ELIGIBLE: ["Tidak Layak", "badge-urgent"],
    CANCELLED: ["Dibatalkan", "badge-low"],
    REJECTED: ["Ditolak", "badge-urgent"],
    ACTIVE: ["Aktif", "badge-urgent"],
    FULFILLED: ["Tercukupi", "badge-ok"],
    BERHASIL: ["Berhasil", "badge-ok"],
    GAGAL: ["Gagal", "badge-urgent"],
    DIBATALKAN: ["Dibatalkan", "badge-low"],
  };
  const [label, cls] = map[status] || [status || "-", "badge-low"];
  return `<span class="badge ${cls}">${label}</span>`;
}
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
