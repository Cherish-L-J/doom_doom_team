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
  qrStop: null,        // fungsi stop scanner QR yang sedang aktif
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
  // Jangan pasang listener ganda untuk uid yang sama (mis. main.js + views-auth).
  if (App.profileRef && App.profileRef.key === uid) return;
  if (App.profileRef) { App.profileRef.off("value", App.profileListener); }
  App.profileRef = db.ref("Users/" + uid);
  App.profileListener = App.profileRef.on("value", snap => {
    App.profile = snap.val();
    if (!App.profile) return;
    // Admin punya alur navigasi sendiri (dipicu oleh runRoute setelah profil siap).
    if (App.profile.role === "ADMIN") return;
    document.dispatchEvent(new CustomEvent("profile-updated"));
    const current = parseHash();
    if (["login", "register"].includes(current.name)) runRoute();
  });

  // Registrasi menulis profil tak lama setelah akun Auth dibuat. Beri beberapa
  // kesempatan sebelum menyimpulkan profil benar-benar tidak ada, agar tidak
  // ter-logout karena race condition.
  const MAX_PROFILE_RETRIES = 10;
  const RETRY_DELAY_MS = 300;
  const loadProfile = (attempt) => {
    App.profileRef.once("value").then(snap => {
      if (!App.user || App.user.uid !== uid) return; // sudah logout / ganti akun
      App.profile = snap.val();
      if (App.profile) {
        const cur = parseHash();
        if (cur.name === "login" || cur.name === "register") runRoute();
        else if (!["map", "chat"].includes(cur.name)) runRoute();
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
      ${items.map(i => {
        const active = "#" + location.hash.split("?")[0].slice(1);
        const isActive = active === i.route || active.startsWith(i.route + "/");
        return `<a href="${i.route}" class="bottomnav-item ${isActive ? "active" : ""}"><span>${i.icon}</span><small>${i.label}</small></a>`;
      }).join("")}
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
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 300); }, 3200);
}

function modal({ title, body, actions, wide = false, onClose }) {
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
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (!overlay.isConnected) { document.removeEventListener("keydown", onKey); return; }
      close(null);
    };
    const close = (val) => {
      document.removeEventListener("keydown", onKey);
      if (onClose) { try { onClose(val); } catch (e) {} }
      overlay.remove();
      resolve(val);
    };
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

let promptSeq = 0;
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
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}
