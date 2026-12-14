// Chat: daftar percakapan, ruang chat terenkripsi AES-128-CBC (dokumen, galeri, kamera,
// voice note + waveform, speech-to-text, video message melingkar, TTS), dan peta radar.

const MAX_MEDIA_BYTES = 2 * 1024 * 1024; // batas aman untuk Firebase Realtime Database

// Cache daftar percakapan per akun agar perpindahan rute bolak-balik tidak
// menampilkan keadaan kosong sesaat sebelum snapshot Firebase tiba.
let chatListCache = { uid: null, html: "", at: 0 };

// Chat pendonor hanya tersedia setelah KYC disetujui admin.
function donorChatGateReason(profile) {
  if (!profile || profile.role !== "DONOR") return "";
  const kyc = kycStateOf(profile);
  if (kyc === "VERIFIED") return "";
  return kyc === "REJECTED"
    ? "Verifikasi KYC akun pendonor Anda ditolak. Percakapan dibuka kembali setelah dokumen diperbaiki dan disetujui admin."
    : "Percakapan hanya tersedia untuk pendonor yang sudah terverifikasi KYC. Selesaikan verifikasi terlebih dahulu.";
}

function renderChatKycGate(view, reason) {
  const page = renderShell(view);
  page.innerHTML = `
    <div class="card"><div class="card-inner center">
      <h3>Chat Terkunci</h3>
      <p class="muted">${esc(reason)}</p>
      <div class="banner warn small">Chat dimulai dari tombol pada siaran darurat atau hasil pemindaian peta/radar setelah akun terverifikasi.</div>
      <div class="action-row" style="justify-content:center">
        <a class="btn btn-outline" href="#/home">Kembali</a>
        <a class="btn btn-primary" href="#/verify">Verifikasi KYC</a>
      </div>
    </div></div>`;
}

// ---------------------------------------------------------------- CUSTOMER SERVICE
// Pesan pembuka otomatis ketika sesi CS baru dimulai (belum ada pesan sama sekali).
const CS_GREETING_TEXT = "Terima kasih telah menghubungi Customer Service. Jika ada saran, masukan, atau kendala darurat, silakan sampaikan di sini.";

let _adminUidPromise = null;

// Cari akun admin Customer Service dari /Users. Utamakan email resmi
// admin@blooddonor.id, lalu fallback ke pengguna pertama dengan role ADMIN.
async function resolveAdminUid(force = false) {
  if (!force && _adminUidPromise) return _adminUidPromise;
  _adminUidPromise = (async () => {
    const snap = await db.ref("Users").once("value");
    const users = snap.val() || {};
    const entries = Object.entries(users).filter(([, u]) => u && typeof u === "object");
    const byEmail = entries.find(([, u]) => String(u.email || "").trim().toLowerCase() === "admin@blooddonor.id");
    const byRole = entries.find(([, u]) => u.role === "ADMIN");
    return (byEmail || byRole || [])[0] || "";
  })().catch(() => "");
  const uid = await _adminUidPromise;
  if (!uid) _adminUidPromise = null; // izinkan percobaan ulang bila admin belum tersedia
  return uid;
}

// Seed pesan pembuka dari Admin hanya bila thread belum memiliki pesan apa pun.
// Transaksi pada node messages mencegah dua tab membuat greeting ganda.
async function ensureCustomerServiceGreeting(roomId, adminUid, userUid) {
  const myRole = App.profile && App.profile.role;
  if (myRole !== "DONOR" && myRole !== "HOSPITAL") return false;
  if (!roomId || !adminUid || !userUid || adminUid === userUid) return false;

  const now = Date.now();
  const msgRef = db.ref("chats/" + roomId + "/messages");
  try {
    const snap = await msgRef.once("value");
    const existing = snap.val();
    if (existing && Object.keys(existing).length) return false;

    const cipher = await ChatCrypto.encrypt(CS_GREETING_TEXT, roomId);
    // Kunci numerik agar urutan pesan tetap benar (pesan lain memakai timestamp).
    const msgKey = String(now);
    const message = {
      senderId: adminUid,
      recipientId: userUid,
      timestamp: now,
      read: false,
      edited: false,
      type: "text",
      text: cipher,
    };

    const result = await msgRef.transaction((current) => {
      if (current && Object.keys(current).length) return; // sudah ada pesan: batalkan
      return { [msgKey]: message };
    });
    if (!result || !result.committed) return false;

    await db.ref("chats/" + roomId).update({
      lastMessage: cipher,
      lastTime: now,
      participants: { [userUid]: true, [adminUid]: true },
    });
    await Promise.all([
      db.ref("userChats/" + userUid + "/" + roomId).set(true),
      db.ref("userChats/" + adminUid + "/" + roomId).set(true),
    ]);
    return true;
  } catch (err) {
    console.warn("Gagal menyiapkan pesan Customer Service:", err);
    return false;
  }
}

// Tombol CS di header: buka room 1-on-1 dengan akun Admin.
async function openCustomerServiceChat() {
  if (!App.user || App.isGuest) return;
  const role = App.profile && App.profile.role;
  if (role !== "DONOR" && role !== "HOSPITAL") return;

  const btn = document.getElementById("cs-btn");
  const originalHTML = btn ? btn.innerHTML : "";
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<span class="cs-loading" aria-hidden="true">…</span> <span class="cs-btn-label">CS</span>`;
  }
  try {
    const adminUid = await resolveAdminUid();
    if (!adminUid || adminUid === App.user.uid) {
      toast("Akun admin Customer Service belum tersedia.", "error");
      return;
    }
    const roomId = roomIdFor(App.user.uid, adminUid);
    await ensureCustomerServiceGreeting(roomId, adminUid, App.user.uid);
    navigate(`#/chat/${roomId}?cs=1`);
  } catch (err) {
    toast("Gagal membuka chat Customer Service: " + (err.message || err), "error");
  } finally {
    if (btn && btn.isConnected) {
      btn.disabled = false;
      btn.innerHTML = originalHTML;
    }
  }
}

// Admin mengakhiri sesi: hapus room + seluruh pesan + index daftar chat
// untuk kedua pihak. Pengguna dapat memulai sesi baru (dengan greeting) nanti.
let _endChatBusy = false;
async function endChatSession(roomId, opts = {}) {
  const me = App.user && App.user.uid;
  if (!me || !App.profile || App.profile.role !== "ADMIN") {
    toast("Hanya admin yang dapat mengakhiri sesi chat.", "error");
    return false;
  }
  // Cegah dialog ganda dari long-press + contextmenu pada perangkat sentuh.
  if (!roomId || _endChatBusy) return false;

  const meta = opts.meta || {};
  const participants = new Set(Object.keys(meta.participants || {}));
  roomId.split("_").forEach((part) => { if (part) participants.add(part); });
  participants.add(me);

  _endChatBusy = true;
  try {
    const ok = await confirmDialog(
      "Akhiri & Hapus Sesi Chat?",
      "Sesi chat ini beserta seluruh pesannya akan dihapus permanen dari Firebase untuk admin dan pengguna. " +
      "Pengguna dapat memulai sesi baru kapan saja; sesi baru akan dimulai dengan pesan pembuka dari Customer Service.",
      "Ya, Akhiri & Hapus"
    );
    if (!ok) return false;

    await db.ref("chats/" + roomId).remove();
    await Promise.all([...participants].map((uid) =>
      db.ref("userChats/" + uid + "/" + roomId).remove().catch((err) => {
        console.warn("Gagal menghapus index chat:", err);
      })
    ));
    // Cache daftar chat tidak boleh menampilkan sesi yang sudah dihapus.
    chatListCache = { uid: null, html: "", at: 0 };
    toast("Sesi chat diakhiri dan dihapus.", "success");
    return true;
  } catch (err) {
    toast("Gagal menghapus sesi chat: " + (err.message || err), "error");
    return false;
  } finally {
    _endChatBusy = false;
  }
}

function fmtDuration(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function fmtBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// Urutan MIME yang paling kompatibel untuk MediaRecorder. Firefox/Chrome di
// Linux umumnya menghasilkan WebM VP8, sedangkan Safari/iOS memakai MP4.
const VIDEO_MIME_CANDIDATES = [
  "video/webm;codecs=vp8,opus",
  "video/webm",
  "video/mp4",
];

function pickVideoMimeType() {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return "";
  return VIDEO_MIME_CANDIDATES.find(type => {
    try { return MediaRecorder.isTypeSupported(type); } catch (e) { return false; }
  }) || "";
}

function normalizeVideoMime(mime) {
  const value = String(mime || "").trim();
  return /^video\//i.test(value) ? value : "";
}

// Untuk atribut <source type> dan prefix Data URL, pakai nama kontainer saja
// (mis. "video/webm"), tanpa parameter codecs. Parameter codecs yang mengandung
// koma dapat membuat parser Data URL memotong payload base64 pada koma pertama
// sehingga video dianggap rusak/tidak didukung.
function videoContainerMime(mime) {
  const value = normalizeVideoMime(mime);
  if (!value) return "";
  const container = value.split(";")[0].trim().toLowerCase();
  return /^video\//.test(container) ? container : "";
}

function videoMimeFromSrc(src) {
  const value = String(src || "");
  if (!/^data:/i.test(value)) return "";
  // Cari pemisah ";base64," dari kanan marker, bukan koma di parameter codecs.
  const marker = value.toLowerCase().indexOf(";base64,");
  if (marker === -1) return "";
  return videoContainerMime(value.slice(5, marker));
}

// Bersihkan Data URL lama yang mungkin menyimpan codecs di dalam MIME
// ("data:video/webm;codecs=vp8,opus;base64,...") agar payload base64 utuh.
function sanitizeVideoDataUrl(src, mimeType = "") {
  const value = String(src || "");
  if (!/^data:/i.test(value)) return value;
  const marker = value.toLowerCase().indexOf(";base64,");
  if (marker === -1) return value;
  const mime = videoMimeFromSrc(value) || videoContainerMime(mimeType);
  if (!mime) return value;
  return `data:${mime};base64,${value.slice(marker + 8)}`;
}

// Normalisasi semua bentuk sumber video: Data URL, URL http/blob, atau base64
// mentah dari data lama/Android. Payload base64 tidak boleh dipotong/diubah.
function normalizeVideoSrc(src, mimeType = "") {
  const value = String(src == null ? "" : src).trim();
  if (!value) return "";
  if (/^data:/i.test(value)) return sanitizeVideoDataUrl(value, mimeType);
  if (/^(https?:|blob:)/i.test(value)) return value;
  if (/^[A-Za-z0-9+/=\s]+$/.test(value) && value.length > 100) {
    const mime = videoContainerMime(mimeType) || "video/webm";
    return `data:${mime};base64,${value.replace(/\s+/g, "")}`;
  }
  return value;
}

function resolveVideoMime(src, mime) {
  return videoContainerMime(mime) || videoMimeFromSrc(src) || "";
}

function videoMimeFromFileName(name) {
  const value = String(name || "").toLowerCase();
  if (/\.webm$/.test(value)) return "video/webm";
  if (/\.mp4$/.test(value)) return "video/mp4";
  if (/\.(mov|qt)$/.test(value)) return "video/quicktime";
  if (/\.(ogv|ogg)$/.test(value)) return "video/ogg";
  return "";
}

async function videoFileToPayload(file) {
  const mime = videoContainerMime(file && file.type) || videoMimeFromFileName(file && file.name) || "video/webm";
  const source = (file && file.type === mime) ? file : file.slice(0, file.size, mime);
  const dataUrl = sanitizeVideoDataUrl(await blobToDataUrl(source), mime);
  return { videoData: dataUrl, mimeType: resolveVideoMime(dataUrl, mime) || mime };
}

// Pemutar video message penuh. Data video disimpan sebagai data URL (persisten
// di Firebase), sehingga tidak bergantung pada blob URL sementara yang bisa
// kedaluwarsa setelah render ulang / reload.
function openVideoMessageModal(src, label = "Video Message", mimeType = "") {
  const safeSrc = normalizeVideoSrc(src, mimeType);
  if (!safeSrc) return toast("Video tidak tersedia", "error");
  const body = document.createElement("div");
  body.innerHTML = `
    <div class="video-modal-stage">
      <video class="video-modal-player" src="${esc(safeSrc)}" controls autoplay playsinline preload="metadata"></video>
    </div>
    <p class="muted small center">${esc(label)}</p>
    <p class="video-modal-fallback muted small center" hidden>
      Format rekaman video ini tidak didukung browser Anda. Minta pengirim merekam ulang video,
      atau buka percakapan ini di browser lain (Chrome/Firefox terbaru).
    </p>`;
  const video = body.querySelector("video");
  const fallback = body.querySelector(".video-modal-fallback");
  let errored = false;
  const showFallback = () => {
    if (errored) return;
    errored = true;
    if (fallback) fallback.hidden = false;
    toast("Video tidak dapat dimuat di browser ini.", "error");
  };
  video.addEventListener("error", showFallback);
  try { video.load(); } catch (e) {}
  modal({
    title: "🎥 Video Message",
    body,
    wide: true,
    onClose: () => {
      try { video.pause(); } catch (e) {}
      try {
        video.removeAttribute("src");
        video.load();
      } catch (e) {}
    },
    actions: [{ label: "Tutup", primary: true }],
  });
  const p = video.play();
  if (p && p.catch) p.catch(() => { /* kontrol manual tetap tersedia */ });
}

function waveformHeights(seedStr, count = 20) {
  let h = 2166136261;
  const s = String(seedStr || "voice");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const bars = [];
  for (let i = 0; i < count; i++) {
    h ^= (h << 13); h ^= (h >>> 7); h ^= (h << 17);
    const pct = 24 + (Math.abs(h) % 72);
    bars.push(pct);
  }
  return bars;
}

// ---------------------------------------------------------------- DAFTAR CHAT
registerRoute("chat", (view, params, query) => {
  const isCsEntry = !!(query && query.cs === "1");
  // Room CS (dengan Admin) tetap dapat dibuka pendonor yang belum terverifikasi
  // KYC karena tombol CS adalah jalur bantuan resmi.
  if (params[0]) return renderChatRoom(view, params[0], { bypassGate: isCsEntry });
  const chatGate = donorChatGateReason(App.profile);
  if (chatGate) return renderChatKycGate(view, chatGate);
  const page = renderShell(view);
  const uid = App.user.uid;
  const role = App.profile.role;
  page.innerHTML = `
    <div class="section-head">
      <div>
        <h3>💬 Pesan</h3>
        <small class="muted">Percakapan terenkripsi end-to-end AES-128</small>
      </div>
      ${role === "HOSPITAL"
        ? `<span class="badge badge-low" title="Chat RS dimulai dari siaran darurat, pengajuan pendonor, atau hasil pemindaian">🩸 Hubungi pendonor via siaran/radar</span>`
        : role === "DONOR"
        ? `<span class="badge badge-low" title="Chat pendonor dimulai dari siaran darurat atau hasil pemindaian peta/radar">🩸 Chat via siaran/peta</span>`
        : role === "ADMIN"
        ? `<button class="btn btn-sm btn-primary" id="chat-new">+ Mulai Chat</button>`
        : ""}
    </div>
    <div id="chat-list" class="feed"></div>`;

  const listHost = page.querySelector("#chat-list");
  // Tampilkan cache akun ini lebih dulu supaya daftar tidak "kosong mendadak".
  if (chatListCache.uid === uid && chatListCache.html) {
    listHost.innerHTML = chatListCache.html;
  } else {
    listHost.innerHTML = `<div class="card"><div class="card-inner loading">Memuat percakapan…</div></div>`;
  }

  const chatsData = {};
  const attached = new Set();
  let users = {};
  bindAdminThreadActions();

  // Aksi admin: tombol hapus pada tiap thread + long-press/klik kanan.
  async function requestEndChatFromList(id, btn) {
    if (role !== "ADMIN" || !id) return;
    if (btn) btn.disabled = true;
    const done = await endChatSession(id, { meta: chatsData[id] || {} });
    if (done) {
      delete chatsData[id];
      renderList();
    } else if (btn && btn.isConnected) {
      btn.disabled = false;
    }
  }

  function bindAdminThreadActions() {
    if (role !== "ADMIN") return;
    listHost.querySelectorAll("[data-end-chat]").forEach((btn) => {
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        requestEndChatFromList(btn.dataset.endChat, btn);
      };
    });
    listHost.querySelectorAll("[data-end-chat-item]").forEach((link) => {
      let pressTimer = null;
      let longPressed = false;
      const clearTimer = () => {
        if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
      };
      link.addEventListener("touchstart", () => {
        longPressed = false;
        clearTimer();
        pressTimer = setTimeout(() => {
          pressTimer = null;
          longPressed = true;
          try { if (navigator.vibrate) navigator.vibrate(30); } catch (e) {}
          requestEndChatFromList(link.dataset.endChatItem);
        }, 650);
      }, { passive: true });
      link.addEventListener("touchend", (e) => {
        clearTimer();
        if (!longPressed) return;
        e.preventDefault();
        e.stopPropagation();
        longPressed = false;
      });
      link.addEventListener("touchmove", clearTimer, { passive: true });
      link.addEventListener("touchcancel", clearTimer, { passive: true });
      link.addEventListener("click", (e) => {
        if (!longPressed) return;
        e.preventDefault();
        e.stopPropagation();
        longPressed = false;
      });
      link.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        requestEndChatFromList(link.dataset.endChatItem);
      });
    });
  }

  function renderList() {
    const mine = Object.entries(chatsData)
      .filter(([id]) => role === "ADMIN" || id.split("_").includes(uid));

    const items = mine
      .sort((a, b) => (b[1].lastTime || 0) - (a[1].lastTime || 0))
      .map(([id, c]) => {
        const parts = id.split("_");
        const partnerUid = parts.find(p => p !== uid) || parts[0];
        const partner = users[partnerUid] || {};
        const pRole = partner.role;
        const roleIcon = pRole === "HOSPITAL" ? "🏥" : pRole === "ADMIN" ? "🛡️" : "🩸";
        const roleTag = pRole === "HOSPITAL" ? "RS" : pRole === "ADMIN" ? "Admin" : "Pendonor";
        const unread = c.unread && c.unread[uid] ? '<span class="dot" title="Pesan belum dibaca"></span>' : "";
        const canEndSession = role === "ADMIN";
        const anchor = `
          <a class="chat-item" href="#/chat/${id}"${canEndSession
            ? ` data-end-chat-item="${esc(id)}" title="Tahan lama atau klik kanan untuk mengakhiri sesi chat"`
            : ""}>
            <span class="avatar">${esc(initials(partner.name || partnerUid))}</span>
            <div class="chat-main">
              <div class="chat-row-top">
                <strong>${roleIcon} ${esc(partner.name || c.hospitalName || c.donorName || "Pengguna")} ${unread}</strong>
                <small class="muted">${c.lastTime ? fmtAgo(c.lastTime) : ""}</small>
              </div>
              <div class="chat-row-sub">
                <span class="badge badge-low">${roleTag}</span>
                <span class="chat-preview" id="prev-${id.replace(/[^\w]/g, "")}">…</span>
              </div>
            </div>
          </a>`;
        return { id, c,
        html: canEndSession
          ? `<div class="chat-item-wrap">${anchor}<button type="button" class="chat-end-btn" data-end-chat="${esc(id)}" title="Akhiri & Hapus Sesi Chat" aria-label="Akhiri & Hapus Sesi Chat">🗑️</button></div>`
          : anchor };
      });

    listHost.innerHTML = items.length ? items.map(x => x.html).join("")
      : `<div class="empty">Belum ada percakapan. ${role === "HOSPITAL"
        ? "Mulai chat dari siaran darurat, pengajuan pendonor, atau hasil pemindaian radar."
        : role === "DONOR"
        ? "Chat dimulai dari tombol pada siaran darurat atau hasil pemindaian peta/radar."
        : "Tekan <b>+ Mulai Chat</b> untuk memulai percakapan baru."}</div>`;
    bindAdminThreadActions();

    // Simpan cache dasar segera, lalu perbarui lagi setelah preview terdekripsi.
    chatListCache = { uid, html: listHost.innerHTML, at: Date.now() };

    const previewJobs = items.map(({ id, c }) => {
      const el = listHost.querySelector(`#prev-${id.replace(/[^\w]/g, "")}`);
      if (!el) return Promise.resolve();
      if (!c.lastMessage) {
        el.textContent = "Mulai percakapan";
        return Promise.resolve();
      }
      return ChatCrypto.decrypt(c.lastMessage, id).then(txt => {
        if (el.isConnected) el.textContent = (txt || "").slice(0, 48);
      }).catch(() => {
        if (el.isConnected) el.textContent = "Pesan terenkripsi";
      });
    });

    Promise.all(previewJobs).then(() => {
      if (chatListCache.uid === uid && listHost.isConnected) {
        chatListCache = { uid, html: listHost.innerHTML, at: Date.now() };
      }
    });
  }

  function attachChat(id) {
    if (!id || attached.has(id)) return;
    attached.add(id);
    onValue(db.ref("chats/" + id), (snap) => {
      const c = snap.val();
      if (c) chatsData[id] = c; else delete chatsData[id];
      renderList();
    });
  }

  // Profil untuk nama/ikon lawan bicara.
  db.ref("Users").once("value").then(snap => {
    users = snap.val() || {};
    renderList();
  }).catch(() => {});

  // Daftar chat dari index /userChats (admin melihat semua index).
  const indexRef = role === "ADMIN" ? db.ref("userChats") : db.ref("userChats/" + uid);
  onValue(indexRef, (snap) => {
    const val = snap.val() || {};
    if (role === "ADMIN") {
      Object.keys(val).forEach(u => Object.keys(val[u] || {}).forEach(attachChat));
    } else {
      Object.keys(val).forEach(attachChat);
    }
    renderList();
  }, () => {
    // Jangan hapus cache saat snapshot gagal: tampilkan pesan di bawah daftar lama.
    if (!chatListCache.html || chatListCache.uid !== uid) {
      listHost.innerHTML = `<div class="card"><div class="card-inner center">
        <strong>⚠️ Gagal memuat percakapan</strong>
        <small class="muted">Periksa koneksi, lalu buka ulang halaman ini.</small>
      </div></div>`;
    }
    toast("Gagal memuat daftar percakapan.", "error");
  });

  // Kompatibilitas data lama: percakapan yang belum punya index tetap tampil
  // bila rules mengizinkan pembacaan /chats.
  db.ref("chats").once("value").then(snap => {
    Object.entries(snap.val() || {}).forEach(([id]) => {
      if (role === "ADMIN" || id.split("_").includes(uid)) attachChat(id);
    });
    renderList();
  }).catch(() => {});

  // Mulai Chat baru (khusus Admin; Pendonor & RS memulai dari Peta/siaran).
  const newBtn = page.querySelector("#chat-new");
  if (newBtn) newBtn.onclick = async () => {
    const snap = await db.ref("Users").once("value");
    const users = snap.val() || {};
    const allTargets = Object.entries(users).filter(([id, u]) => {
      if (id === uid) return false;
      if (role === "ADMIN") return u.role === "DONOR" || u.role === "HOSPITAL";
      if (role === "HOSPITAL") return u.role === "DONOR" || u.role === "ADMIN";
      return u.role === "HOSPITAL" || u.role === "ADMIN";
    });

    const body = document.createElement("div");
    body.innerHTML = `
      <input class="input" id="chat-user-search" placeholder="Cari nama, golongan darah, atau kota..." autocomplete="off">
      <div class="chip-row" id="chat-role-tabs">
        <button type="button" class="chip chip-active" data-r="ALL">Semua</button>
        <button type="button" class="chip" data-r="DONOR">[Pendonor]</button>
        <button type="button" class="chip" data-r="HOSPITAL">[RS]</button>
      </div>
      <div id="chat-target-list" class="chat-target-list"></div>`;

    let roleFilter = "ALL";
    const renderTargets = () => {
      const q = (body.querySelector("#chat-user-search").value || "").trim().toLowerCase();
      const filtered = allTargets.filter(([, u]) => {
        if (roleFilter !== "ALL" && u.role !== roleFilter) return false;
        if (!q) return true;
        const hay = [
          u.name, u.bloodType, u.addressCity, u.addressDistrict, u.email,
          u.role === "HOSPITAL" ? "rs rumah sakit" : u.role === "DONOR" ? "pendonor" : "admin"
        ].filter(Boolean).join(" ").toLowerCase();
        return hay.includes(q);
      });

      const listEl = body.querySelector("#chat-target-list");
      listEl.innerHTML = filtered.length ? filtered.map(([id, u]) => {
        const isHosp = u.role === "HOSPITAL";
        const tag = isHosp ? "[RS]" : u.role === "ADMIN" ? "[Admin]" : "[Pendonor]";
        const city = u.addressCity && u.addressCity !== "Kota belum diatur" ? u.addressCity : (u.addressDistrict || "");
        return `
          <button type="button" class="chat-item as-btn" data-uid="${id}">
            <span class="avatar">${esc(initials(u.name || id))}</span>
            <div class="chat-main">
              <strong>
                <span class="badge ${isHosp ? "badge-info" : "badge-urgent"}">${tag}</span>
                ${esc(u.name || id)}
                ${!isHosp && u.bloodType ? `<span class="blood-pill sm ${String(u.bloodType).replace("+","pos").replace("-","neg")}">${esc(u.bloodType)}</span>` : ""}
              </strong>
              <small class="muted">${city ? "📍 " + esc(city) + " · " : ""}${esc(u.email || "")}</small>
            </div>
          </button>`;
      }).join("") : `<div class="empty">Tidak ada pengguna yang cocok dengan pencarian.</div>`;

      listEl.querySelectorAll("[data-uid]").forEach(b => {
        b.onclick = () => {
          const ov = body.closest(".overlay");
          if (ov) { if (typeof ov.__close === "function") ov.__close(); else ov.remove(); }
          navigate("#/chat/" + roomIdFor(uid, b.dataset.uid));
        };
      });
    };

    body.querySelector("#chat-user-search").addEventListener("input", renderTargets);
    body.querySelectorAll("#chat-role-tabs .chip").forEach(ch => {
      ch.onclick = () => {
        roleFilter = ch.dataset.r;
        body.querySelectorAll("#chat-role-tabs .chip").forEach(x => x.classList.toggle("chip-active", x === ch));
        renderTargets();
      };
    });
    renderTargets();
    modal({ title: "Mulai Percakapan Baru", body, wide: true, actions: [{ label: "Tutup" }] });
  };
});

// ---------------------------------------------------------------- RUANG CHAT
function renderChatRoom(view, roomIdParam, opts = {}) {
  const chatGate = donorChatGateReason(App.profile);
  if (chatGate && !opts.bypassGate) return renderChatKycGate(view, chatGate);
  const page = renderShell(view, { pageClass: "page-chat" });
  const uid = App.user.uid;
  const roomId = roomIdParam;
  const partnerUid = roomId.split("_").find(p => p !== uid);

  // Cegah membuka room yang bukan milik pengguna (mis. menebak ID room lain).
  if (!roomId.split("_").includes(uid) || !partnerUid) {
    page.innerHTML = `<div class="card"><div class="card-inner center">
      <h3>Percakapan tidak ditemukan</h3>
      <p class="muted">Anda bukan bagian dari percakapan ini.</p>
      <a class="btn btn-outline" href="#/chat">Kembali ke daftar chat</a>
    </div></div>`;
    return;
  }

  page.innerHTML = `
    <div class="chat-room">
      <div class="chat-head" id="chat-head"><span class="muted">Memuat…</span></div>
      <div class="chat-body" id="chat-body"></div>

      <div class="chat-foot-wrap">
        <div class="attach-menu" id="attach-menu" hidden>
          <button type="button" class="attach-opt" id="att-doc"><span>📄</span><small>Dokumen</small></button>
          <button type="button" class="attach-opt" id="att-gallery"><span>🖼️</span><small>Galeri</small></button>
          <button type="button" class="attach-opt" id="att-cam"><span>📷</span><small>Kamera</small></button>
        </div>

        <div class="mic-mode-menu" id="mic-mode-menu" hidden>
          <button type="button" class="mic-mode-btn" id="mode-voice">🎙️ Rekam Voice Note</button>
          <button type="button" class="mic-mode-btn" id="mode-stt">🗣️ Speech-to-Text</button>
          <button type="button" class="mic-mode-btn" id="mode-video">🎥 Video Message</button>
        </div>

        <div class="stt-bar" id="stt-bar" hidden>
          <span class="rec-dot"></span>
          <span class="stt-label" id="stt-label">Mendengarkan ucapan Anda…</span>
          <button type="button" class="btn btn-sm btn-danger" id="stt-stop">⏹️ Selesai</button>
        </div>

        <div class="voice-rec-bar" id="voice-rec-bar" hidden>
          <div class="rec-status">
            <span class="rec-dot" id="rec-dot"></span>
            <strong id="rec-timer">00:00</strong>
            <small class="muted" id="rec-state">Merekam suara…</small>
          </div>
          <div class="rec-actions">
            <button type="button" class="btn btn-sm btn-ghost" id="rec-cancel" title="Hapus / Batal">🗑️ Batal</button>
            <button type="button" class="btn btn-sm btn-outline" id="rec-pause" title="Jeda / Lanjut">⏸️ Jeda</button>
            <button type="button" class="btn btn-sm btn-primary" id="rec-send" title="Kirim Voice Note">➤ Kirim</button>
          </div>
        </div>

        <form class="chat-foot" id="chat-form">
          <button type="button" class="chat-icon-btn" id="btn-attach" title="Lampirkan file / media" aria-label="Lampiran">＋</button>
          <input class="input" id="msg-input" placeholder="Tulis pesan terenkripsi..." autocomplete="off">
          <button type="button" class="chat-icon-btn" id="btn-cam" title="Kamera Foto / Video" aria-label="Kamera">📷</button>
          <button type="button" class="chat-icon-btn" id="btn-mic" title="Voice Note / Speech-to-Text / Video" aria-label="Mikrofon">🎤</button>
          <button class="btn btn-primary btn-round" type="submit" title="Kirim pesan">➤</button>
        </form>

        <input type="file" id="file-doc" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,application/*,text/*" hidden>
        <input type="file" id="file-gallery" accept="image/*,video/*" hidden>
      </div>
    </div>`;

  const bodyEl = page.querySelector("#chat-body");
  const attachMenu = page.querySelector("#attach-menu");
  const micMenu = page.querySelector("#mic-mode-menu");
  const msgInput = page.querySelector("#msg-input");

  let partnerData = {};
  db.ref("Users/" + partnerUid).once("value").then(s => {
    partnerData = s.val() || {};
    const pRole = partnerData.role;
    const headEl = page.querySelector("#chat-head");
    if (!headEl) return;
    headEl.innerHTML = `
      <a href="#/chat" class="btn btn-ghost btn-sm" aria-label="Kembali">‹</a>
      <span class="avatar">${esc(initials(partnerData.name || "?"))}</span>
      <div class="chat-head-info">
        <strong>${esc(partnerData.name || "Pengguna")}</strong>
        <small class="muted">${pRole === "HOSPITAL" ? "🏥 Rumah Sakit" : pRole === "ADMIN" ? "🛡️ Customer Service" : "🩸 Pendonor"} · 🔒 AES-128</small>
      </div>`;
    // Admin dapat mengakhiri sesi langsung dari header ruang chat.
    if (App.profile && App.profile.role === "ADMIN") {
      const endBtn = document.createElement("button");
      endBtn.type = "button";
      endBtn.className = "btn btn-sm btn-danger chat-end-head-btn";
      endBtn.title = "Akhiri & Hapus Sesi Chat";
      endBtn.setAttribute("aria-label", "Akhiri & Hapus Sesi Chat");
      endBtn.innerHTML = `🗑️ <span>Akhiri</span>`;
      endBtn.onclick = async () => {
        endBtn.disabled = true;
        const done = await endChatSession(roomId);
        if (done) navigate("#/chat");
        else if (endBtn.isConnected) endBtn.disabled = false;
      };
      headEl.appendChild(endBtn);
    }
    // Sesi CS baru (termasuk setelah sesi lama dihapus admin) diberi greeting Admin.
    if (pRole === "ADMIN") {
      ensureCustomerServiceGreeting(roomId, partnerUid, uid).catch(() => {});
    }
  });

  // Helper kirim payload ke Firebase RTDB + update metadata room
  async function sendPayload(payload, plainPreview) {
    // Cegah pengiriman bila status verifikasi pendonor berubah saat ruang
    // chat masih terbuka (mis. KYC baru saja ditolak admin). Chat CS dengan
    // Admin tetap terbuka sebagai jalur bantuan resmi.
    const gateReason = partnerData.role === "ADMIN" ? "" : donorChatGateReason(App.profile);
    if (gateReason) {
      toast("Chat terkunci: " + gateReason, "error");
      return false;
    }
    // Bila sesi CS lama sudah diakhiri admin tetapi halaman masih terbuka,
    // pastikan sesi baru dimulai dengan greeting Admin sebelum pesan pertama.
    if (partnerData.role === "ADMIN") {
      await ensureCustomerServiceGreeting(roomId, partnerUid, uid).catch(() => false);
    }
    try {
      const now = Date.now();
      const key = String(now + Math.floor(Math.random() * 1000));
      const previewCipher = await ChatCrypto.encrypt(plainPreview, roomId);
      const roomUpdate = {
        lastMessage: previewCipher,
        lastTime: now,
        ["unread/" + partnerUid]: true,
      };
      // Tulis donorId dan hospitalId ke metadata room sesuai peran masing-masing.
      // Admin tidak dianggap sebagai RS/pendonor: hanya isi field milik partner.
      const myRole = App.profile.role;
      const partnerRole = partnerData.role;
      if (myRole === "DONOR") {
        roomUpdate.donorId = uid;
        if (partnerRole === "HOSPITAL") roomUpdate.hospitalId = partnerUid;
      } else if (myRole === "HOSPITAL") {
        roomUpdate.hospitalId = uid;
        if (partnerRole === "DONOR") roomUpdate.donorId = partnerUid;
      } else {
        if (partnerRole === "DONOR") roomUpdate.donorId = partnerUid;
        else if (partnerRole === "HOSPITAL") roomUpdate.hospitalId = partnerUid;
      }
      // Pastikan kedua peran tetap tersimpan, termasuk saat RS yang memulai chat
      // dari halaman Peta (alur yang sebelumnya tidak menulis index percakapan).
      if (myRole === "DONOR" || partnerRole === "DONOR") {
        roomUpdate.donorId = myRole === "DONOR" ? uid : partnerUid;
      }
      if (myRole === "HOSPITAL" || partnerRole === "HOSPITAL") {
        roomUpdate.hospitalId = myRole === "HOSPITAL" ? uid : partnerUid;
      }
      roomUpdate.participants = { [uid]: true, [partnerUid]: true };
      // Media video disimpan sebagai string utuh. Jangan pernah mengenkripsi
      // videoData/mediaUrl karena AES hanya untuk label teks, dan jangan
      // memotong prefix "data:video/...;base64," saat menulis ke database.
      const outgoing = { ...payload };
      const videoSource = (typeof outgoing.videoData === "string" && outgoing.videoData)
        ? outgoing.videoData
        : (typeof outgoing.mediaUrl === "string" ? outgoing.mediaUrl : "");
      if (videoSource) {
        const normalizedSrc = normalizeVideoSrc(videoSource, outgoing.mimeType);
        if (outgoing.videoData) outgoing.videoData = normalizedSrc;
        else outgoing.mediaUrl = normalizedSrc;
        const normalizedMime = resolveVideoMime(normalizedSrc, outgoing.mimeType);
        if (normalizedMime) outgoing.mimeType = normalizedMime;
      }
      await db.ref("chats/" + roomId + "/messages/" + key).set({
        senderId: uid,
        recipientId: partnerUid,
        timestamp: now,
        read: false,
        edited: false,
        ...outgoing,
      });
      await db.ref("chats/" + roomId).update(roomUpdate);
      // Index percakapan agar daftar chat (termasuk chat dari Peta) langsung
      // memuat room ini tanpa perlu membaca seluruh /chats.
      await Promise.all([
        db.ref("userChats/" + uid + "/" + roomId).set(true),
        db.ref("userChats/" + partnerUid + "/" + roomId).set(true),
      ]);
      return true;
    } catch (err) {
      toast("Gagal mengirim: " + (err.message || err), "error");
      return false;
    }
  }

  // Audio player state & TTS cleanup
  let activeAudio = null;
  let activeAudioBtn = null;
  let activeSpeechBtn = null;

  function stopActiveAudio() {
    if (activeAudio) {
      try { activeAudio.pause(); } catch (e) {}
      activeAudio = null;
    }
    if (activeAudioBtn) {
      activeAudioBtn.textContent = "▶️";
      activeAudioBtn = null;
    }
  }

  function stopTts() {
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }
    if (activeSpeechBtn) {
      activeSpeechBtn.textContent = "🔊";
      activeSpeechBtn.classList.remove("speaking");
      activeSpeechBtn = null;
    }
  }

  // Render daftar pesan
  const msgRef = db.ref("chats/" + roomId + "/messages");
  const listener = msgRef.on("value", async (snap) => {
    const msgs = snap.val() || {};
    const keys = Object.keys(msgs).sort((a, b) => +a - +b);
    const html = [];
    const unreadKeys = [];

    for (const k of keys) {
      const m = msgs[k];
      let text = m.text || "";
      if (text) {
        // Semua pesan (termasuk pesan otomatis RS) sekarang dienkripsi.
        // Fallback graceful: jika gagal dekripsi (pesan lama plaintext), pakai teks apa adanya.
        text = await ChatCrypto.decrypt(text, roomId);
      }
      if (m.senderId === partnerUid && !m.read) unreadKeys.push(k);
      const mine = m.senderId === uid;
      const mType = m.type || "text";
      const meta = `${m.timeStr || fmtTime(m.timestamp || +k)}${m.edited ? " · diedit" : ""}${mine && !m.senderRole ? (m.read ? " · ✓✓ dibaca" : " · ✓ terkirim") : ""}`;

      let contentHTML = "";
      if (mType === "image" && (m.mediaData || m.imageBase64)) {
        const src = m.mediaData || `data:image/jpeg;base64,${m.imageBase64}`;
        contentHTML = `
          <div class="media-msg">
            <img src="${src}" class="chat-img-preview" data-zoom-img="${esc(src)}" alt="Foto">
            ${text && text !== "📷 Foto" ? `<div class="media-caption">${esc(text)}</div>` : ""}
          </div>`;
      } else if (mType === "document" && m.fileData) {
        contentHTML = `
          <a class="doc-msg-card" href="${esc(m.fileData)}" download="${esc(m.fileName || "dokumen")}">
            <span class="doc-msg-icon">📄</span>
            <div class="doc-msg-info">
              <strong>${esc(m.fileName || "Dokumen")}</strong>
              <small>${fmtBytes(m.fileSize)} · Unduh</small>
            </div>
          </a>`;
      } else if (mType === "voice" && m.audioData) {
        const bars = waveformHeights(k, 18);
        const durLabel = m.durationStr || fmtDuration(m.duration || 0);
        contentHTML = `
          <div class="voice-msg" data-audio="${esc(m.audioData)}" data-dur="${m.duration || 0}">
            <button type="button" class="voice-play-btn" title="Putar Voice Note">▶️</button>
            <div class="voice-wave">
              ${bars.map(h => `<span class="wave-bar" style="height:${h}%"></span>`).join("")}
            </div>
            <span class="voice-dur">${esc(durLabel)}</span>
          </div>`;
      } else if (mType === "video") {
        const durLabel = m.durationStr || fmtDuration(m.duration || 0);
        const rawVideoSrc = (typeof m.videoData === "string" && m.videoData)
          ? m.videoData
          : (typeof m.mediaUrl === "string" ? m.mediaUrl : "");
        const cleanVideoSrc = rawVideoSrc ? normalizeVideoSrc(rawVideoSrc, m.mimeType) : "";
        const videoSrc = cleanVideoSrc ? esc(cleanVideoSrc) : "";
        const videoMime = cleanVideoSrc ? resolveVideoMime(cleanVideoSrc, m.mimeType) : "";
        contentHTML = `
          <div class="video-msg-wrap">
            <div class="video-bubble-circle ${videoSrc ? "" : "video-unavailable"}" data-video-label="${esc("Video Message " + durLabel)}" data-video-mime="${esc(videoMime)}" ${videoSrc ? `data-video-src="${videoSrc}"` : ""}>
              ${videoSrc ? `<video src="${videoSrc}" playsinline preload="metadata" muted aria-label="Pratinjau video message"></video>` : ""}
              <div class="video-bubble-fallback" aria-hidden="false">
                <span>🎥</span>
                <small>${videoSrc ? "Ketuk untuk memutar" : "Video tidak tersedia"}</small>
              </div>
              ${videoSrc ? `<button type="button" class="video-play-overlay" title="Putar Video">▶️</button>` : ""}
              <span class="video-dur-badge">🎥 ${esc(durLabel)}</span>
            </div>
          </div>`;
      } else {
        contentHTML = `<div class="msg-text-body">${esc(text)}</div>`;
      }

      const showTts = mType === "text" && text;
      html.push(`
        <div class="msg ${mine ? "mine" : ""} ${m.senderRole === "HOSPITAL" ? "auto" : ""}" data-k="${k}">
          <div class="bubble ${mType === "video" ? "bubble-video" : ""}">
            ${m.senderRole === "HOSPITAL" ? '<small class="sys-tag">PESAN OTOMATIS RS</small>' : ""}
            ${contentHTML}
            <div class="msg-foot-row">
              <small class="msg-meta">${meta}</small>
              ${showTts ? `<button type="button" class="tts-btn" data-tts="${esc(text)}" title="Bacakan pesan (TTS)">🔊</button>` : ""}
            </div>
            ${mine && !m.senderRole ? `<span class="msg-tools">${mType === "text" ? `<button type="button" class="msg-edit" title="Edit pesan">✏️</button>` : ""}<button type="button" class="msg-del" title="Hapus pesan">🗑️</button></span>` : ""}
          </div>
        </div>`);
    }

    // Lepaskan resource media lama sebelum mengganti isi daftar pesan.
    bodyEl.querySelectorAll("video").forEach(v => {
      try { v.pause(); v.removeAttribute("src"); v.load(); } catch (e) {}
    });
    bodyEl.innerHTML = html.join("") || `<div class="empty">Belum ada pesan. Mulailah percakapan terenkripsi di sini.</div>`;
    bodyEl.scrollTop = bodyEl.scrollHeight;

    if (unreadKeys.length) {
      unreadKeys.forEach(k => msgRef.child(k + "/read").set(true));
      db.ref("chats/" + roomId + "/unread/" + uid).remove();
    }

    // Zoom gambar
    bodyEl.querySelectorAll("[data-zoom-img]").forEach(img => {
      img.onclick = () => modal({
        title: "Pratinjau Gambar",
        wide: true,
        body: `<div class="center"><img src="${img.dataset.zoomImg}" class="doc-zoom-full" alt="Foto"></div>`,
        actions: [{ label: "Tutup", primary: true }],
      });
    });

    // Putar Voice Note + animasi progres waveform
    bodyEl.querySelectorAll(".voice-msg").forEach(vm => {
      const btn = vm.querySelector(".voice-play-btn");
      const bars = Array.from(vm.querySelectorAll(".wave-bar"));
      const durEl = vm.querySelector(".voice-dur");
      const totalSec = +vm.dataset.dur || 0;

      btn.onclick = () => {
        if (activeAudio && activeAudioBtn === btn) {
          stopActiveAudio();
          bars.forEach(b => b.classList.remove("played"));
          durEl.textContent = fmtDuration(totalSec);
          return;
        }
        stopActiveAudio();
        const audio = new Audio(vm.dataset.audio);
        activeAudio = audio;
        activeAudioBtn = btn;
        btn.textContent = "⏸️";
        audio.ontimeupdate = () => {
          const dur = (audio.duration && isFinite(audio.duration)) ? audio.duration : (totalSec || 1);
          const ratio = Math.min(1, audio.currentTime / dur);
          const activeCount = Math.round(ratio * bars.length);
          bars.forEach((b, idx) => b.classList.toggle("played", idx < activeCount));
          durEl.textContent = fmtDuration(audio.currentTime);
        };
        audio.onended = () => {
          btn.textContent = "▶️";
          bars.forEach(b => b.classList.remove("played"));
          durEl.textContent = fmtDuration(totalSec);
          activeAudio = null;
          activeAudioBtn = null;
        };
        audio.onerror = () => {
          toast("Audio tidak dapat diputar di browser ini", "error");
          stopActiveAudio();
        };
        audio.play().catch(() => {
          toast("Gagal memutar voice note", "error");
          stopActiveAudio();
        });
      };
    });

    // Video Message: pratinjau inline, pemutaran penuh lewat modal berkontrol.
    bodyEl.querySelectorAll(".video-bubble-circle").forEach(wrap => {
      const vid = wrap.querySelector("video");
      const overlayBtn = wrap.querySelector(".video-play-overlay");
      const fallback = wrap.querySelector(".video-bubble-fallback");
      const videoSrc = wrap.dataset.videoSrc || "";

      if (vid) {
        vid.onloadeddata = () => {
          wrap.classList.add("has-frame");
          if (fallback) fallback.setAttribute("aria-hidden", "true");
        };
        vid.onerror = () => {
          wrap.classList.add("video-unavailable");
          if (fallback) {
            fallback.setAttribute("aria-hidden", "false");
            const label = fallback.querySelector("small");
            if (label) label.textContent = "Video tidak dapat dimuat";
          }
        };
      }

      const openPlayer = (e) => {
        if (e) e.preventDefault();
        if (!videoSrc) return toast("Video tidak tersedia", "error");
        openVideoMessageModal(
          videoSrc,
          wrap.dataset.videoLabel || "Video Message",
          wrap.dataset.videoMime || ""
        );
      };
      if (overlayBtn) overlayBtn.onclick = openPlayer;
      wrap.onclick = (e) => {
        // Hindari dobel saat klik tepat pada tombol overlay.
        if (e.target.closest(".video-play-overlay")) return;
        openPlayer(e);
      };
    });

    // TTS (Text-to-Speech)
    bodyEl.querySelectorAll(".tts-btn").forEach(btn => {
      btn.onclick = () => {
        if (!("speechSynthesis" in window)) {
          return toast("Browser Anda tidak mendukung fitur Text-to-Speech", "error");
        }
        if (activeSpeechBtn === btn) {
          stopTts();
          return;
        }
        stopTts();
        const utter = new SpeechSynthesisUtterance(btn.dataset.tts);
        utter.lang = "id-ID";
        activeSpeechBtn = btn;
        btn.textContent = "⏹️";
        btn.classList.add("speaking");
        utter.onend = () => stopTts();
        utter.onerror = () => stopTts();
        window.speechSynthesis.speak(utter);
      };
    });

    // Edit & hapus pesan sendiri
    bodyEl.querySelectorAll(".msg-edit").forEach(btn => btn.onclick = async () => {
      const k = btn.closest(".msg").dataset.k;
      const cur = (await msgRef.child(k + "/text").once("value")).val();
      const curText = await ChatCrypto.decrypt(cur, roomId);
      const edited = await promptDialog("Edit Pesan", "Perbaiki pesan Anda:", "", curText || "");
      if (edited == null || !edited.trim()) return;
      const cipher = await ChatCrypto.encrypt(edited.trim(), roomId);
      await msgRef.child(k).update({ text: cipher, edited: true });
      toast("Pesan diperbarui", "success");
    });
    bodyEl.querySelectorAll(".msg-del").forEach(btn => btn.onclick = async () => {
      const k = btn.closest(".msg").dataset.k;
      if (!await confirmDialog("Hapus pesan?", "Pesan akan dihapus dari percakapan.", "Ya, Hapus")) return;
      await msgRef.child(k).remove();
      toast("Pesan dihapus");
    });
  });

  // ------------------------------------------------ Kirim teks
  page.querySelector("#chat-form").onsubmit = async (e) => {
    e.preventDefault();
    const text = msgInput.value.trim();
    if (!text) return;
    msgInput.value = "";
    attachMenu.hidden = true;
    micMenu.hidden = true;
    const cipher = await ChatCrypto.encrypt(text, roomId);
    await sendPayload({ type: "text", text: cipher }, text);
  };

  // ------------------------------------------------ Lampiran (+): Dokumen, Galeri, Kamera
  page.querySelector("#btn-attach").onclick = () => {
    micMenu.hidden = true;
    attachMenu.hidden = !attachMenu.hidden;
  };
  page.querySelector("#att-doc").onclick = () => {
    attachMenu.hidden = true;
    page.querySelector("#file-doc").click();
  };
  page.querySelector("#att-gallery").onclick = () => {
    attachMenu.hidden = true;
    page.querySelector("#file-gallery").click();
  };
  page.querySelector("#att-cam").onclick = () => {
    attachMenu.hidden = true;
    openCameraCaptureModal("photo");
  };
  page.querySelector("#btn-cam").onclick = () => {
    attachMenu.hidden = true;
    micMenu.hidden = true;
    openCameraCaptureModal("photo");
  };

  page.querySelector("#file-doc").onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_MEDIA_BYTES) return toast("Ukuran dokumen maksimal 2 MB", "error");
    try {
      const dataUrl = await blobToDataUrl(file);
      const cipherLabel = await ChatCrypto.encrypt("📄 " + file.name, roomId);
      await sendPayload({
        type: "document",
        text: cipherLabel,
        fileData: dataUrl,
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.type || "application/octet-stream",
      }, "📄 " + file.name);
      toast("Dokumen terkirim", "success");
    } catch (err) {
      toast("Gagal membaca dokumen", "error");
    }
  };

  page.querySelector("#file-gallery").onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    if (file.type.startsWith("video/")) {
      if (file.size > MAX_MEDIA_BYTES) return toast("Ukuran video maksimal 2 MB", "error");
      const video = await videoFileToPayload(file);
      const cipherLabel = await ChatCrypto.encrypt("🎥 Video Message", roomId);
      const sent = await sendPayload({
        type: "video", text: cipherLabel, videoData: video.videoData,
        duration: 0, durationStr: "Video", mimeType: video.mimeType,
      }, "🎥 Video Message");
      if (sent) toast("Video terkirim", "success");
      return;
    }
    try {
      const b64 = await fileToScaledBase64(file, 720);
      const cipherLabel = await ChatCrypto.encrypt("📷 Foto", roomId);
      await sendPayload({ type: "image", text: cipherLabel, mediaData: `data:image/jpeg;base64,${b64}` }, "📷 Foto");
      toast("Foto terkirim", "success");
    } catch (err) {
      toast("Gagal mengolah gambar", "error");
    }
  };

  // ------------------------------------------------ Voice Note + Speech-to-Text + Video Message
  const voiceBar = page.querySelector("#voice-rec-bar");
  const sttBar = page.querySelector("#stt-bar");
  const chatFormEl = page.querySelector("#chat-form");

  let mediaRec = null, voiceStream = null, recChunks = [], recSec = 0, recInt = null, recPaused = false, recAborted = false;
  let recognition = null;

  function stopVoiceResources() {
    if (recInt) { clearInterval(recInt); recInt = null; }
    if (mediaRec && mediaRec.state !== "inactive") {
      try { mediaRec.stop(); } catch (e) {}
    }
    if (voiceStream) {
      voiceStream.getTracks().forEach(t => t.stop());
      voiceStream = null;
    }
    mediaRec = null;
    voiceBar.hidden = true;
    chatFormEl.hidden = false;
  }

  function stopStt() {
    const rec = recognition;
    recognition = null;
    if (rec) {
      // Lepas handler agar onend/onerror dari sesi lama tidak menimpa sesi baru.
      try { rec.onend = null; rec.onerror = null; } catch (e) {}
      try { rec.stop(); } catch (e) {}
    }
    sttBar.hidden = true;
  }

  page.querySelector("#btn-mic").onclick = () => {
    attachMenu.hidden = true;
    micMenu.hidden = !micMenu.hidden;
  };

  // Mode 1: Rekam Voice Note
  page.querySelector("#mode-voice").onclick = async () => {
    micMenu.hidden = true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
      return toast("Perekaman suara tidak didukung browser ini", "error");
    }
    try {
      voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      return toast("Izin mikrofon ditolak atau perangkat audio tidak tersedia", "error");
    }

    recChunks = [];
    recSec = 0;
    recPaused = false;
    recAborted = false;
    page.querySelector("#rec-timer").textContent = "00:00";
    page.querySelector("#rec-state").textContent = "Merekam suara…";
    page.querySelector("#rec-pause").textContent = "⏸️ Jeda";
    page.querySelector("#rec-dot").classList.remove("paused");
    chatFormEl.hidden = true;
    voiceBar.hidden = false;

    const preferredMime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]
      .find(t => { try { return MediaRecorder.isTypeSupported(t); } catch (e) { return false; } });
    mediaRec = preferredMime ? new MediaRecorder(voiceStream, { mimeType: preferredMime }) : new MediaRecorder(voiceStream);
    mediaRec.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) recChunks.push(ev.data); };
    mediaRec.onstop = async () => {
      const duration = recSec;
      const chunks = recChunks.slice();
      const aborted = recAborted;
      // Simpan MIME sebelum stopVoiceResources() mengosongkan mediaRec.
      const mimeType = (mediaRec && mediaRec.mimeType) || "audio/webm";
      stopVoiceResources();
      if (aborted || !chunks.length) return;
      const blob = new Blob(chunks, { type: mimeType });
      if (blob.size > MAX_MEDIA_BYTES) return toast("Durasi rekaman terlalu besar (> 2 MB)", "error");
      const dataUrl = await blobToDataUrl(blob);
      const durStr = fmtDuration(duration);
      const cipherLabel = await ChatCrypto.encrypt(`🎤 Voice Note (${durStr})`, roomId);
      await sendPayload({
        type: "voice",
        text: cipherLabel,
        audioData: dataUrl,
        duration,
        durationStr: durStr,
      }, `🎤 Voice Note (${durStr})`);
      toast("Voice Note terkirim", "success");
    };

    mediaRec.start(250);
    recInt = setInterval(() => {
      if (!recPaused) {
        recSec++;
        const m = String(Math.floor(recSec / 60)).padStart(2, "0");
        const s = String(recSec % 60).padStart(2, "0");
        const el = page.querySelector("#rec-timer");
        if (el) el.textContent = `${m}:${s}`;
      }
    }, 1000);
  };

  page.querySelector("#rec-pause").onclick = () => {
    if (!mediaRec) return;
    if (!recPaused && mediaRec.state === "recording") {
      if (mediaRec.pause) mediaRec.pause();
      recPaused = true;
      page.querySelector("#rec-pause").textContent = "▶️ Lanjut";
      page.querySelector("#rec-state").textContent = "Dijeda";
      page.querySelector("#rec-dot").classList.add("paused");
    } else if (recPaused) {
      if (mediaRec.resume) mediaRec.resume();
      recPaused = false;
      page.querySelector("#rec-pause").textContent = "⏸️ Jeda";
      page.querySelector("#rec-state").textContent = "Merekam suara…";
      page.querySelector("#rec-dot").classList.remove("paused");
    }
  };
  page.querySelector("#rec-cancel").onclick = () => {
    recAborted = true;
    stopVoiceResources();
    toast("Rekaman suara dibatalkan");
  };
  page.querySelector("#rec-send").onclick = () => {
    recAborted = false;
    if (mediaRec && mediaRec.state !== "inactive") mediaRec.stop();
  };

  // Mode 2: Speech-to-Text
  page.querySelector("#mode-stt").onclick = async () => {
    micMenu.hidden = true;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      return toast("Browser ini tidak mendukung Speech-to-Text. Gunakan Chrome/Edge terbaru atau ketik pesan secara manual.", "error");
    }
    if (recognition) {
      return toast("Speech-to-Text sedang berjalan. Tekan Selesai untuk menghentikannya.", "info");
    }

    // Minta izin mikrofon lebih dulu agar kegagalan izin mendapat pesan jelas,
    // bukan error konsol dari Web Speech API.
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const permissionStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        permissionStream.getTracks().forEach(t => { try { t.stop(); } catch (e) {} });
      } catch (err) {
        return toast("Izin mikrofon ditolak atau mikrofon tidak tersedia. Aktifkan izin mikrofon lalu coba lagi.", "error");
      }
    }

    const rec = new SR();
    recognition = rec;
    rec.lang = "id-ID";
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 1;
    const baseText = msgInput.value ? msgInput.value.trim() + " " : "";
    sttBar.hidden = false;

    rec.onresult = (event) => {
      if (recognition !== rec) return;
      let transcript = "";
      for (let i = 0; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      msgInput.value = (baseText + transcript).trim();
    };
    rec.onerror = (ev) => {
      if (recognition !== rec) return;
      recognition = null;
      sttBar.hidden = true;
      const code = ev && ev.error ? ev.error : "unknown";
      if (code === "aborted") return;
      const msg = code === "not-allowed" || code === "service-not-allowed"
        ? "Izin mikrofon ditolak. Aktifkan izin mikrofon di pengaturan browser."
        : code === "no-speech"
        ? "Tidak ada suara yang terdeteksi. Coba bicara lebih dekat ke mikrofon."
        : code === "audio-capture"
        ? "Mikrofon tidak ditemukan atau sedang dipakai aplikasi lain."
        : code === "network"
        ? "Layanan Speech-to-Text tidak dapat dijangkau. Periksa koneksi internet."
        : "Speech-to-Text gagal: " + code;
      toast(msg, "error");
    };
    rec.onend = () => {
      sttBar.hidden = true;
      if (recognition === rec) recognition = null;
    };
    try {
      rec.start();
    } catch (err) {
      recognition = null;
      sttBar.hidden = true;
      toast("Gagal memulai Speech-to-Text. Coba muat ulang halaman.", "error");
    }
  };
  page.querySelector("#stt-stop").onclick = () => stopStt();

  // Mode 3: Video Message / Kamera
  page.querySelector("#mode-video").onclick = () => {
    micMenu.hidden = true;
    openCameraCaptureModal("video");
  };

  function openCameraCaptureModal(initialTab = "photo") {
    let camStream = null, vidRec = null, vidChunks = [], vidSec = 0, vidInt = null, vidPaused = false, activeTab = initialTab;
    let recordedBlob = null;
    let recordedMime = "";
    let discardCurrentRecording = false;
    let playbackUrl = null;
    let disposed = false;
    let previewToken = 0;

    const body = document.createElement("div");
    body.innerHTML = `
      <div class="chip-row" id="cam-tabs">
        <button type="button" class="chip ${activeTab === "photo" ? "chip-active" : ""}" data-tab="photo">📷 Ambil Foto</button>
        <button type="button" class="chip ${activeTab === "video" ? "chip-active" : ""}" data-tab="video">🎥 Video Message</button>
      </div>
      <div id="cam-stage" class="cam-stage">
        <div class="cam-preview-wrap ${activeTab === "video" ? "circle-mode" : ""}" id="cam-wrap">
          <video id="cam-video" class="cam-video" autoplay playsinline muted></video>
          <div class="cam-placeholder" id="cam-placeholder" hidden>
            <span class="cam-placeholder-icon">📷</span>
            <strong>Kamera belum aktif</strong>
            <small>Izinkan akses kamera atau pilih file dari perangkat.</small>
          </div>
          <span class="cam-timer-badge" id="cam-timer" hidden>00:00</span>
        </div>
        <video id="cam-playback" class="cam-video" controls playsinline preload="metadata" hidden></video>
        <p class="muted small center" id="cam-fallback-msg" hidden></p>
      </div>
      <div class="action-row wrap center" id="cam-controls"></div>
      <input type="file" id="cam-file-fallback" accept="image/*,video/*" capture="environment" hidden>`;

    const videoEl = body.querySelector("#cam-video");
    const wrapEl = body.querySelector("#cam-wrap");
    const playbackEl = body.querySelector("#cam-playback");
    const timerEl = body.querySelector("#cam-timer");
    const ctrlEl = body.querySelector("#cam-controls");
    const fallbackMsg = body.querySelector("#cam-fallback-msg");
    const placeholderEl = body.querySelector("#cam-placeholder");

    function closeOverlay() {
      const ov = body.closest(".overlay");
      if (ov) { if (typeof ov.__close === "function") ov.__close(); else ov.remove(); }
    }

    // Selalu hentikan track kamera + recorder + URL pratinjau. previewToken
    // membatalkan getUserMedia yang masih berjalan agar stream lama tidak
    // "nyangkut" saat modal dibuka ulang atau tab kamera diganti.
    function stopCam(discard = true) {
      previewToken++;
      if (vidInt) { clearInterval(vidInt); vidInt = null; }
      if (discard) {
        discardCurrentRecording = true;
        vidChunks = [];
      }
      const rec = vidRec;
      vidRec = null;
      if (rec && rec.state !== "inactive") {
        try { rec.stop(); } catch (e) {}
      }
      if (camStream) {
        camStream.getTracks().forEach(t => { try { t.stop(); } catch (e) {} });
        camStream = null;
      }
      try { videoEl.pause(); } catch (e) {}
      try { videoEl.srcObject = null; } catch (e) {}
      try { playbackEl.pause(); playbackEl.removeAttribute("src"); playbackEl.load(); } catch (e) {}
      if (timerEl) timerEl.hidden = true;
      if (playbackUrl) {
        try { URL.revokeObjectURL(playbackUrl); } catch (e) {}
        playbackUrl = null;
      }
    }

    function closeCamModal() {
      disposed = true;
      stopCam(true);
      closeOverlay();
    }

    modal({
      title: "Kamera & Video Message",
      body,
      wide: true,
      onClose: () => { disposed = true; stopCam(true); },
      actions: [{ label: "Tutup" }],
    });

    // Pastikan kamera & recorder berhenti bila pengguna berpindah rute saat modal masih terbuka.
    addRouteCleanup(() => {
      disposed = true;
      stopCam(true);
      closeOverlay();
    });

    function showCameraPlaceholder(message) {
      if (placeholderEl) {
        placeholderEl.hidden = false;
        const small = placeholderEl.querySelector("small");
        if (small && message) small.textContent = message;
      }
    }

    async function startPreview() {
      if (disposed) return;
      stopCam(true);
      const token = previewToken;
      discardCurrentRecording = false;
      recordedBlob = null;
      recordedMime = "";
      playbackEl.hidden = true;
      wrapEl.hidden = false;
      wrapEl.classList.toggle("circle-mode", activeTab === "video");
      fallbackMsg.hidden = true;
      if (placeholderEl) {
        placeholderEl.hidden = false;
        const small = placeholderEl.querySelector("small");
        if (small) small.textContent = "Menyalakan kamera…";
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        fallbackMsg.hidden = false;
        fallbackMsg.textContent = "Kamera browser tidak tersedia. Gunakan unggah foto/video dari perangkat.";
        showCameraPlaceholder("Kamera browser tidak tersedia. Pilih file dari perangkat.");
        renderControls(false);
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia(
          activeTab === "video" ? { video: { facingMode: "user" }, audio: true } : { video: { facingMode: "environment" } }
        );
        // Hasil getUserMedia yang sudah tidak relevan harus langsung dimatikan.
        if (disposed || token !== previewToken) {
          stream.getTracks().forEach(t => { try { t.stop(); } catch (e) {} });
          return;
        }
        camStream = stream;
        videoEl.srcObject = stream;
        if (placeholderEl) placeholderEl.hidden = true;
        const playPromise = videoEl.play();
        if (playPromise && playPromise.catch) playPromise.catch(() => {});
        renderControls(true);
      } catch (err) {
        if (disposed || token !== previewToken) return;
        fallbackMsg.hidden = false;
        fallbackMsg.textContent = "Kamera tidak dapat diakses. Anda tetap dapat mengunggah foto/video dari galeri/kamera perangkat.";
        showCameraPlaceholder("Kamera tidak dapat diakses. Pilih file dari perangkat.");
        renderControls(false);
      }
    }

    function renderControls(hasCam) {
      if (!hasCam) {
        ctrlEl.innerHTML = `<button type="button" class="btn btn-primary" id="cam-pick-file">📁 Pilih / Ambil via Perangkat</button>`;
        ctrlEl.querySelector("#cam-pick-file").onclick = () => body.querySelector("#cam-file-fallback").click();
        return;
      }
      if (activeTab === "photo") {
        ctrlEl.innerHTML = `<button type="button" class="btn btn-primary" id="cam-snap">📸 Jepret & Kirim Foto</button>`;
        ctrlEl.querySelector("#cam-snap").onclick = async () => {
          if (!videoEl.videoWidth) return toast("Kamera belum siap — tunggu sebentar lalu coba lagi.", "info");
          const canvas = document.createElement("canvas");
          const w = Math.min(720, videoEl.videoWidth || 640);
          const h = Math.round((videoEl.videoHeight || 480) * (w / (videoEl.videoWidth || 640)));
          canvas.width = w; canvas.height = h;
          canvas.getContext("2d").drawImage(videoEl, 0, 0, w, h);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
          closeCamModal();
          const cipherLabel = await ChatCrypto.encrypt("📷 Foto", roomId);
          await sendPayload({ type: "image", text: cipherLabel, mediaData: dataUrl }, "📷 Foto");
          toast("Foto kamera terkirim", "success");
        };
      } else {
        ctrlEl.innerHTML = `<button type="button" class="btn btn-danger" id="vid-start">🔴 Mulai Rekam Video</button>`;
        ctrlEl.querySelector("#vid-start").onclick = beginVideoRec;
      }
    }

    function beginVideoRec() {
      if (disposed) return;
      if (!camStream || typeof MediaRecorder === "undefined") {
        return toast("Perekaman video tidak didukung browser ini", "error");
      }
      if (vidRec && vidRec.state !== "inactive") return;

      vidChunks = []; vidSec = 0; vidPaused = false; discardCurrentRecording = false;
      timerEl.hidden = false; timerEl.textContent = "00:00";

      let opts = { videoBitsPerSecond: 600000, audioBitsPerSecond: 48000 };
      const preferredMime = pickVideoMimeType();
      if (preferredMime) opts.mimeType = preferredMime;

      let rec;
      try {
        rec = new MediaRecorder(camStream, opts);
      } catch (err) {
        // Sebagian browser menolak opsi bitrate/mimeType: coba recorder default
        // agar perekaman tetap berjalan dengan format yang didukung perangkat.
        try {
          rec = new MediaRecorder(camStream);
        } catch (err2) {
          return toast("Format perekaman video tidak didukung browser ini.", "error");
        }
      }
      vidRec = rec;
      const actualMime = normalizeVideoMime(rec.mimeType) || preferredMime || "video/webm";
      recordedMime = videoContainerMime(actualMime) || "video/webm";
      rec.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) vidChunks.push(ev.data); };
      rec.onerror = (ev) => {
        if (!disposed) toast("Perekaman video terhenti: " + ((ev && ev.error && ev.error.message) || "kesalahan recorder"), "error");
      };
      rec.onstop = () => {
        if (disposed || rec !== vidRec) return;
        if (vidInt) { clearInterval(vidInt); vidInt = null; }
        timerEl.hidden = true;
        if (discardCurrentRecording) {
          discardCurrentRecording = false;
          vidChunks = [];
          return;
        }
        if (!vidChunks.length) return toast("Rekaman video kosong. Coba rekam ulang.", "error");
        recordedMime = videoContainerMime(rec.mimeType) || recordedMime || "video/webm";
        recordedBlob = new Blob(vidChunks, { type: recordedMime });
        wrapEl.hidden = true;
        if (playbackUrl) { try { URL.revokeObjectURL(playbackUrl); } catch (e) {} }
        playbackUrl = URL.createObjectURL(recordedBlob);
        playbackEl.src = playbackUrl;
        playbackEl.hidden = false;
        try { playbackEl.load(); } catch (e) {}
        ctrlEl.innerHTML = `
          <button type="button" class="btn btn-ghost" id="vid-retry">🔄 Ulangi</button>
          <button type="button" class="btn btn-primary" id="vid-send">➤ Kirim Video (${fmtDuration(vidSec)})</button>`;
        ctrlEl.querySelector("#vid-retry").onclick = () => startPreview();
        ctrlEl.querySelector("#vid-send").onclick = async () => {
          if (!recordedBlob) return toast("Rekaman video belum siap.", "error");
          if (recordedBlob.size > MAX_MEDIA_BYTES) return toast("Video melebihi batas 2 MB, rekam lebih singkat", "error");
          // Blob sudah memakai MIME kontainer bersih, sehingga Data URL tidak
          // mengandung koma codecs yang bisa merusak payload base64.
          const dataUrl = sanitizeVideoDataUrl(await blobToDataUrl(recordedBlob));
          const mimeType = resolveVideoMime(dataUrl, recordedMime) || recordedMime || "video/webm";
          const durStr = fmtDuration(vidSec);
          const dur = vidSec;
          closeCamModal();
          const cipherLabel = await ChatCrypto.encrypt(`🎥 Video Message (${durStr})`, roomId);
          const sent = await sendPayload({
            type: "video", text: cipherLabel, videoData: dataUrl, duration: dur, durationStr: durStr,
            mimeType,
          }, `🎥 Video Message (${durStr})`);
          if (sent) toast("Video Message terkirim", "success");
        };
      };

      try {
        rec.start(250);
      } catch (err) {
        vidRec = null;
        timerEl.hidden = true;
        return toast("Gagal memulai perekaman video.", "error");
      }
      vidInt = setInterval(() => {
        if (!vidPaused && vidRec && vidRec.state === "recording") {
          vidSec++;
          timerEl.textContent = fmtDuration(vidSec);
          if (vidSec >= 30) vidRec.stop();
        }
      }, 1000);

      ctrlEl.innerHTML = `
        <button type="button" class="btn btn-outline" id="vid-pause">⏸️ Jeda</button>
        <button type="button" class="btn btn-ghost" id="vid-cancel">✕ Batal</button>
        <button type="button" class="btn btn-primary" id="vid-stop">⏹️ Selesai</button>`;
      ctrlEl.querySelector("#vid-pause").onclick = (ev) => {
        if (!vidRec) return;
        if (!vidPaused && vidRec.state === "recording") {
          if (vidRec.pause) vidRec.pause();
          vidPaused = true; ev.currentTarget.textContent = "▶️ Lanjut";
        } else if (vidPaused) {
          if (vidRec.resume) vidRec.resume();
          vidPaused = false; ev.currentTarget.textContent = "⏸️ Jeda";
        }
      };
      ctrlEl.querySelector("#vid-cancel").onclick = () => {
        vidChunks = [];
        startPreview();
      };
      ctrlEl.querySelector("#vid-stop").onclick = () => {
        if (vidRec && vidRec.state !== "inactive") vidRec.stop();
      };
    }

    body.querySelectorAll("#cam-tabs .chip").forEach(btn => {
      btn.onclick = () => {
        if (disposed) return;
        activeTab = btn.dataset.tab;
        body.querySelectorAll("#cam-tabs .chip").forEach(x => x.classList.toggle("chip-active", x === btn));
        startPreview();
      };
    });

    body.querySelector("#cam-file-fallback").onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (file.type.startsWith("video/")) {
        if (file.size > MAX_MEDIA_BYTES) return toast("Ukuran video maksimal 2 MB", "error");
        const video = await videoFileToPayload(file);
        closeCamModal();
        const cipherLabel = await ChatCrypto.encrypt("🎥 Video Message", roomId);
        const sent = await sendPayload({
          type: "video", text: cipherLabel, videoData: video.videoData,
          duration: 0, durationStr: "Video", mimeType: video.mimeType,
        }, "🎥 Video Message");
        if (sent) toast("Video terkirim", "success");
      } else {
        try {
          const b64 = await fileToScaledBase64(file, 720);
          closeCamModal();
          const cipherLabel = await ChatCrypto.encrypt("📷 Foto", roomId);
          await sendPayload({ type: "image", text: cipherLabel, mediaData: `data:image/jpeg;base64,${b64}` }, "📷 Foto");
          toast("Foto terkirim", "success");
        } catch (err) {
          toast("Gagal mengolah gambar", "error");
        }
      }
    };

    startPreview();
  }

  addRouteCleanup(() => {
    msgRef.off("value", listener);
    stopActiveAudio();
    stopTts();
    recAborted = true;
    stopVoiceResources();
    stopStt();
    bodyEl.querySelectorAll("video").forEach(v => {
      try { v.pause(); v.removeAttribute("src"); v.load(); } catch (e) {}
    });
  });
}

registerRoute("chatroom", (view, params, query) => renderChatRoom(view, params[0], { bypassGate: !!(query && query.cs === "1") }));

// ---------------------------------------------------------------- PETA RADAR TERPADU (dipakai Admin & Pendonor/RS)
function mountRadarMap(page, opts = {}) {
  const role = opts.role || (App.profile && App.profile.role) || "DONOR";
  const isHospital = role === "HOSPITAL";
  const isDonor = role === "DONOR";
  const fallbackRestricted = !isVerifiedAccount(App.profile)
    ? (isHospital
      ? "Akun rumah sakit Anda belum terverifikasi KYC. Pemindaian radar pendonor baru aktif setelah disetujui admin."
      : isDonor
      ? "Akun pendonor Anda belum terverifikasi KYC. Pemindaian peta/radar baru aktif setelah disetujui admin."
      : "")
    : "";
  const restrictedReason = opts.restrictedReason || fallbackRestricted;
  const donorBlood = (isDonor && App.profile && BLOOD_TYPES.includes(App.profile.bloodType)) ? App.profile.bloodType : "";
  const missingDonorBlood = isDonor && !donorBlood;
  const restricted = !!restrictedReason;
  const canScan = !restricted && !missingDonorBlood;
  // Status KYC dapat berubah saat halaman peta masih terbuka. Guard ini
  // memastikan pemindaian & pembagian lokasi langsung berhenti bila akun
  // pendonor tidak lagi terverifikasi.
  const donorLockedNow = () => isDonor && kycStateOf(App.profile) !== "VERIFIED";
  const scanLabel = isHospital
    ? "📡 Pindai Pendonor Sekitar"
    : isDonor
    ? "📡 Pindai RS yang Relevan"
    : "📡 Pindai RS & Pendonor Sekitar";
  const defaultBlood = isDonor ? (donorBlood || "A+") : "A+";
  let selectedBlood = defaultBlood;
  const rsLat = App.profile ? Number(App.profile.lat) : NaN;
  const rsLng = App.profile ? Number(App.profile.lng) : NaN;
  const hasRsCoords = Number.isFinite(rsLat) && Number.isFinite(rsLng) && (rsLat !== 0 || rsLng !== 0);
  let userLocation = (isHospital && hasRsCoords)
    ? { lat: rsLat, lng: rsLng, isGps: false, source: "rs" }
    : { lat: -6.2, lng: 106.8, isGps: false, source: "default" };
  let routeLine = null;
  let focusHospital = opts.focusHospital || null;

  page.innerHTML = `
    <div class="section-head">
      <div>
        <h3>${opts.title || "🗺️ Peta & Radar Sekitar"}</h3>
        <small class="muted">Pemindaian mencakup seluruh jarak tanpa batas radius</small>
      </div>
      ${opts.extraHeaderHTML || ""}
    </div>

    <div class="map-loc-panel">
      <div class="loc-status">
        <span class="loc-dot detecting" id="loc-dot"></span>
        <div>
          <strong id="loc-title">Mendeteksi lokasi GPS…</strong>
          <small class="muted" id="loc-coords">Menunggu izin geolokasi browser</small>
        </div>
      </div>
      <button type="button" class="btn btn-sm btn-outline" id="mc-locate">📍 ${isHospital ? "Lokasi RS / Saya" : "Lokasi Saya"}</button>
    </div>

    <div class="map-layout">
      <div class="map-main">
        <div class="map-stage">
          <div id="map" class="map-box tall"></div>
          <div class="radar-status-pill" id="radar-status-pill" hidden>${isHospital ? "📡 Memindai pendonor sekitar…" : isDonor ? "📡 Memindai RS yang relevan…" : "📡 Memindai RS &amp; pendonor sekitar…"}</div>
        </div>
        <div id="map-side"></div>
      </div>

      <aside class="map-aside">
        <div class="card map-control-card">
          <div class="card-inner">
            <div class="map-ctrl-head">
              <strong>${isDonor ? "Golongan Darah Anda" : "Filter Golongan Darah"}</strong>
              <small class="muted">${isHospital
                ? "Pilih golongan darah pendonor yang ingin dipindai"
                : isDonor
                ? "Pemindaian otomatis memakai golongan darah akun Anda"
                : "Pilih golongan darah target pemindaian"}</small>
            </div>
            ${restricted ? `<div class="banner warn small" id="radar-restricted-note">
              🔒 ${esc(restrictedReason)}
              <a href="#/verify">Verifikasi KYC</a>
            </div>` : ""}
            ${missingDonorBlood ? `<div class="banner warn small">
              ⚠️ Golongan darah akun Anda belum diatur, sehingga pemindaian RS belum dapat dijalankan.
            </div>` : ""}
            ${isDonor
              ? `<div class="banner info small">
                  <span class="blood-pill sm ${String(donorBlood || "").replace("+", "pos").replace("-", "neg")}">${esc(donorBlood || "-")}</span>
                  Menampilkan rumah sakit yang membutuhkan golongan darah yang kompatibel dengan darah Anda atau memiliki siaran darurat aktif.
                </div>`
              : `<div class="blood-filter-grid" id="radar-blood-filter">
                  ${BLOOD_TYPES.map(b => `<button type="button" class="blood-chip ${b === selectedBlood ? "active" : ""}" data-b="${b}">${b}</button>`).join("")}
                </div>`}
            <button type="button" class="btn btn-primary btn-block btn-lg" id="mc-radar-scan" ${canScan ? "" : 'aria-disabled="true"'}>${restricted
              ? (isDonor ? "🔒 Pindai Peta (Butuh KYC)" : "🔒 Pindai Pendonor (Butuh KYC)")
              : missingDonorBlood
              ? "🔒 Golongan Darah Belum Diatur"
              : scanLabel}</button>
            ${role === "DONOR" ? `
              <div class="map-donor-extras">
                <span class="muted small live-track-note">${restricted ? "🔒 Lokasi real-time nonaktif sampai KYC disetujui" : "📍 Lokasi real-time aktif otomatis"}</span>
                ${restricted ? "" : `<button type="button" class="btn btn-sm btn-ghost" id="mc-reload">🔄 Muat Ulang</button>`}
              </div>` : ""}
          </div>
        </div>
      </aside>
    </div>

    <div id="radar-results"></div>`;

  const map = L.map(page.querySelector("#map")).setView([userLocation.lat, userLocation.lng], 11);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors"
  }).addTo(map);

  let markerLayer = L.layerGroup().addTo(map);
  let userPin = null;
  let radarLayer = null;
  let scanTimeout = null;
  let lastRoot = null;
  let disposed = false;
  let locating = false;
  let lastUserLocateAt = 0;
  const locateBtn = page.querySelector("#mc-locate");

  function promptRadarRestricted() {
    modal({
      title: "Pemindaian Radar Terkunci",
      body: `<p class="muted">${esc(restrictedReason || "Akun Anda belum terverifikasi KYC.")}</p>
        <div class="banner warn small">Pemindaian peta/radar aktif kembali setelah admin menyetujui verifikasi KYC.</div>`,
      actions: [
        { label: "Tutup", value: null },
        { label: "Buka Status Verifikasi", primary: true, onClick: (close) => { close(); navigate("#/verify"); } },
      ],
    });
  }

  function setUserLocation(lat, lng, isGps, pan = true, accuracy = null, sourceNote = "", label = "") {
    if (disposed) return;
    userLocation = { lat, lng, isGps };
    if (userPin) map.removeLayer(userPin);
    userPin = L.marker([lat, lng], {
      icon: L.divIcon({
        className: "user-loc-pin",
        html: '<span class="user-loc-dot"></span>',
        iconSize: [20, 20],
        iconAnchor: [10, 10],
      })
    }).addTo(map).bindPopup(label || (isGps ? "📍 Lokasi GPS Anda" : "📍 Pusat Peta (fallback)"));
    if (pan) map.setView([lat, lng], isGps ? 13 : 11);

    const dot = page.querySelector("#loc-dot");
    const title = page.querySelector("#loc-title");
    const coords = page.querySelector("#loc-coords");
    if (dot) dot.className = `loc-dot ${isGps ? "ok" : "fallback"}`;
    if (title) title.textContent = label || (isGps ? "Lokasi GPS Terdeteksi" : "Lokasi Default (Pusat Peta)");

    const accuracyText = (isGps && accuracy != null && isFinite(accuracy))
      ? ` · akurasi ±${Math.round(accuracy)} m`
      : "";
    const noteText = sourceNote ? ` · ${sourceNote}` : "";
    if (coords) coords.textContent = `${lat.toFixed(4)}, ${lng.toFixed(4)}${accuracyText}${noteText}`;
  }

  function detectLocation(showToast = false) {
    if (disposed) return;
    const now = Date.now();

    // Satu permintaan GPS pada satu waktu. Klik beruntun tidak membuat toast baru.
    if (locating) {
      if (showToast) toast("Sedang mendeteksi lokasi GPS…", "info");
      return;
    }
    if (showToast && now - lastUserLocateAt < 2000) {
      toast("Lokasi baru saja diperbarui.", "info");
      return;
    }
    if (showToast) lastUserLocateAt = now;
    locating = true;
    if (locateBtn) {
      locateBtn.disabled = true;
      locateBtn.textContent = "📍 Mendeteksi…";
    }

    const finish = () => {
      locating = false;
      if (!disposed && locateBtn) {
        locateBtn.disabled = false;
        locateBtn.textContent = isHospital ? "📍 Lokasi RS / Saya" : "📍 Lokasi Saya";
      }
    };

    getCurrentPosition().then(pos => {
      if (disposed) return;
      setUserLocation(pos.lat, pos.lng, true, true, pos.accuracy);
      if (role === "DONOR" && App.user && App.profile && !donorLockedNow()) {
        db.ref("available_donors/" + App.user.uid).update({
          name: App.profile.name, bloodType: App.profile.bloodType,
          lat: pos.lat, lng: pos.lng, updatedAt: Date.now(),
        }).catch(() => {});
      } else if (role === "HOSPITAL" && App.user) {
        // Simpan lokasi RS agar marker rumah sakit & rute tetap akurat.
        db.ref("Users/" + App.user.uid).update({ lat: pos.lat, lng: pos.lng }).then(() => {
          if (disposed) return;
          App.profile = { ...(App.profile || {}), lat: pos.lat, lng: pos.lng };
          readMapRoot().then(root => {
            if (!disposed) renderDataOnMap(root, false);
          }).catch(() => {});
        }).catch(() => {});
      }
      if (showToast) toast("Lokasi GPS berhasil diperbarui", "success");
    }).catch((err) => {
      if (disposed) return;
      // Fallback selalu memakai pusat peta saat ini, bukan koordinat lama yang mungkin
      // sudah tidak relevan. UI menandainya sebagai fallback, bukan GPS.
      const center = map.getCenter();
      const denied = err && (err.code === 1 || /denied|permission/i.test(String(err.message || "")));
      setUserLocation(center.lat, center.lng, false, false, null, denied ? "izin GPS ditolak" : "GPS tidak tersedia");
      if (showToast) {
        toast(denied
          ? "Izin GPS tidak aktif — memakai pusat peta sebagai fallback."
          : "GPS tidak tersedia — memakai pusat peta sebagai fallback.", "info");
      }
    }).finally(finish);
  }

  function showRadarPulse(lat, lng) {
    if (disposed) return;
    if (radarLayer) map.removeLayer(radarLayer);
    radarLayer = L.marker([lat, lng], {
      interactive: false,
      icon: L.divIcon({
        className: "radar-overlay-pin",
        html: `
          <div class="radar-wave-box">
            <span class="radar-ring r1"></span>
            <span class="radar-ring r2"></span>
            <span class="radar-ring r3"></span>
            <span class="radar-sweep"></span>
          </div>`,
        iconSize: [240, 240],
        iconAnchor: [120, 120],
      })
    }).addTo(map);
  }

  async function drawRouteTo(lat, lng, label, chatUid = "") {
    if (disposed) return;
    try {
      const rt = await fetchRoute(userLocation.lat, userLocation.lng, lat, lng);
      if (disposed) return;
      if (routeLine) map.removeLayer(routeLine);
      routeLine = L.polyline(rt.coords, { color: "#D32F2F", weight: 4 }).addTo(map);
      map.fitBounds(routeLine.getBounds(), { padding: [40, 40] });
      const side = page.querySelector("#map-side");
      if (side) side.innerHTML = `<div class="card"><div class="card-inner">
        <h4>🧭 Rute ke ${esc(label)}</h4>
        <p class="muted">Dari ${isHospital ? "lokasi rumah sakit" : "lokasi Anda"} · jarak tempuh
          <strong>${(rt.meters / 1000).toFixed(1)} km</strong> · estimasi <strong>${fmtEta(rt.seconds)}</strong></p>
        ${chatUid ? `<a class="btn btn-sm btn-outline" href="#/chat/${roomIdFor(App.user.uid, chatUid)}">💬 Hubungi</a>` : ""}
      </div></div>`;
    } catch (e) {
      if (!disposed) toast("Rute tidak dapat dihitung saat ini.", "error");
    }
  }

  async function renderDataOnMap(root, showSummary = true) {
    if (disposed) return;
    if (isDonor && (restricted || donorLockedNow())) {
      markerLayer.clearLayers();
      const resEl = page.querySelector("#radar-results");
      if (resEl) resEl.innerHTML = `
        <div class="card"><div class="card-inner center">
          <h3>Pemindaian Terkunci</h3>
          <p class="muted">${esc(restrictedReason || "Akun pendonor Anda belum terverifikasi KYC. Pemindaian peta/radar baru aktif setelah disetujui admin.")}</p>
          <div class="action-row" style="justify-content:center">
            <a class="btn btn-primary" href="#/verify">Verifikasi KYC</a>
          </div>
        </div></div>`;
      return;
    }
    lastRoot = root || {};
    const users = root.Users || {};
    const donors = root.available_donors || {};
    markerLayer.clearLayers();

    const foundHosp = [];
    const foundDonors = [];

    // Kebutuhan RS dapat berasal dari siaran stok rutin dan siaran darurat aktif.
    const hospitalNeeds = {};
    const hospitalEmergency = {};
    Object.entries(root.normal_broadcasts || {}).forEach(([hid, b]) => {
      if (!b || b.status !== "ACTIVE") return;
      const set = new Set(Object.keys(b.needs || {}).filter(t => b.needs[t]));
      if (set.size) hospitalNeeds[hid] = set;
    });
    Object.entries(root.emergency_requests || {}).forEach(([, r]) => {
      if (!r || r.status !== "ACTIVE" || !r.hospitalId || !r.bloodType) return;
      if (!hospitalEmergency[r.hospitalId]) hospitalEmergency[r.hospitalId] = new Set();
      hospitalEmergency[r.hospitalId].add(r.bloodType);
    });

    Object.entries(users).forEach(([id, u]) => {
      if (!u || u.role !== "HOSPITAL" || !u.lat || !u.lng) return;
      const distKm = haversineKm(userLocation.lat, userLocation.lng, +u.lat, +u.lng);
      const needSet = hospitalNeeds[id] || new Set();
      const emergencySet = hospitalEmergency[id] || new Set();

      const stockValRaw = (u.stock || {})[selectedBlood];
      const stockVal = (stockValRaw != null && stockValRaw !== "") ? stockValRaw : null;
      const minVal = +(((u.stock_min || {})[selectedBlood]) || 0);
      const stockFlag = !!(u.stock_status && u.stock_status[selectedBlood]);
      const hasStockInfo =
        !!(u.stock && Object.prototype.hasOwnProperty.call(u.stock, selectedBlood)) ||
        !!(u.stock_status && Object.prototype.hasOwnProperty.call(u.stock_status, selectedBlood)) ||
        !!(u.stock_min && Object.prototype.hasOwnProperty.call(u.stock_min, selectedBlood)) ||
        !!(u.stock_max && Object.prototype.hasOwnProperty.call(u.stock_max, selectedBlood));
      const lowStock = stockVal != null && minVal > 0 && Number(stockVal) < minVal;

      // Relevansi terhadap golongan yang dicari: prioritas siaran darurat,
      // lalu kebutuhan stok rutin / status "butuh donor" / stok di bawah minimum.
      let relevance = "unknown";
      let relevanceLabel = `Belum ada data ${selectedBlood}`;
      if (isDonor) {
        // Pendonor tidak memilih golongan darah: tampilkan RS yang membutuhkan
        // golongan yang kompatibel dengan darahnya atau punya siaran darurat.
        const compatibleNeeds = [...needSet].filter(t => BloodCompatibility.canDonateTo(donorBlood, t));
        if (emergencySet.size > 0) {
          relevance = "urgent";
          relevanceLabel = "Siaran darurat aktif";
        } else if (compatibleNeeds.length) {
          relevance = "need";
          relevanceLabel = `Butuh ${compatibleNeeds.join(", ")}`;
        } else if (stockFlag) {
          relevance = "need";
          relevanceLabel = `Stok ${selectedBlood} perlu donor`;
        } else if (lowStock) {
          relevance = "need";
          relevanceLabel = `Stok ${selectedBlood} di bawah minimum`;
        } else if (hasStockInfo) {
          relevance = "available";
          relevanceLabel = `Stok ${selectedBlood} tercatat`;
        }
      } else if (emergencySet.has(selectedBlood)) {
        relevance = "urgent";
        relevanceLabel = `Siaran darurat ${selectedBlood}`;
      } else if (needSet.has(selectedBlood)) {
        relevance = "need";
        relevanceLabel = `Butuh ${selectedBlood}`;
      } else if (stockFlag) {
        relevance = "need";
        relevanceLabel = `Stok ${selectedBlood} perlu donor`;
      } else if (lowStock) {
        relevance = "need";
        relevanceLabel = `Stok ${selectedBlood} di bawah minimum`;
      } else if (hasStockInfo) {
        relevance = "available";
        relevanceLabel = `Stok ${selectedBlood} tercatat`;
      }

      const verified = String(u.isVerified).toLowerCase() === "true";
      foundHosp.push({
        id, u, distKm, stockVal, stockValRaw, minVal, stockFlag, lowStock,
        hasStockInfo, relevance, relevanceLabel, needSet, emergencySet, verified,
        isRelevant: relevance === "urgent" || relevance === "need",
      });
    });

    Object.entries(donors).forEach(([id, d]) => {
      // Pemindaian pendonor hanya menampilkan rumah sakit; pendonor lain tidak
      // ditampilkan agar data lokasi sesama pendonor tetap privat.
      if (restricted || isDonor) return;
      if (!d || !d.lat || !d.lng) return;
      // Hasil scan RS hanya menampilkan pendonor yang benar-benar layak donor
      // dan bergolongan sama dengan golongan yang dicari (cari A+ → hanya A+).
      if (!BLOOD_TYPES.includes(d.bloodType) || d.bloodType !== selectedBlood) return;
      const full = users[id];
      if (!full || full.role !== "DONOR") return;
      if (String(full.isVerified).toLowerCase() !== "true") return;
      const eligibility = DonorEligibility.evaluate(users, root.donorHistory || {}, id);
      if (!eligibility.eligible) return;
      const merged = { ...full, ...d, name: d.name || full.name, bloodType: d.bloodType };
      const distKm = haversineKm(userLocation.lat, userLocation.lng, +d.lat, +d.lng);
      foundDonors.push({
        id, d: merged, distKm,
        exact: true,
        eligibility,
      });
    });

    // Rumah sakit memindai pendonor di sekitar lokasi RS; daftar RS lain tidak
    // ditampilkan agar fokus alur mobile tetap ke pendonor + lokasi RS sendiri.
    const candidateHosp = isHospital
      ? foundHosp.filter(h => h.id === (App.user && App.user.uid))
      : foundHosp;
    const relevantHosp = candidateHosp.filter(h => h.isRelevant);
    const hasAnyRelevanceData = candidateHosp.some(h => h.hasStockInfo || h.needSet.size || h.emergencySet.size);
    const hospitalFiltered = hasAnyRelevanceData && relevantHosp.length > 0;
    // Pendonor hanya melihat RS yang benar-benar relevan dengan darahnya atau
    // yang memiliki siaran darurat aktif. RS/Admin memakai fallback informatif.
    const displayedHosp = (isDonor || hospitalFiltered ? relevantHosp : candidateHosp).slice();
    const rank = { urgent: 0, need: 1, available: 2, unknown: 3 };
    displayedHosp.sort((a, b) =>
      (rank[a.relevance] - rank[b.relevance]) || (a.distKm - b.distKm)
    );

    // Pendonor: cocok persis (A+ → A+) selalu di atas rekan kompatibel (A- / O+ / O-).
    foundDonors.sort((a, b) =>
      (a.exact === b.exact ? 0 : a.exact ? -1 : 1) || (a.distKm - b.distKm)
    );

    // Marker hanya menampilkan RS hasil filter (bila data relevansi tersedia).
    displayedHosp.forEach(h => {
      const u = h.u;
      const stockText = h.stockVal != null ? `${h.stockVal} kantong` : "belum diisi";
      const popupHtml = `
        <b>🏥 ${esc(u.name || "Rumah Sakit")}</b><br>
        ${h.verified ? "✓ Terverifikasi" : "⏳ Menunggu KYC"} · ${h.distKm.toFixed(1)} km<br>
        <span class="popup-rel">${esc(h.relevanceLabel)}</span><br>
        Stok ${esc(selectedBlood)}: <b>${esc(stockText)}</b>${h.minVal ? ` (min ${h.minVal})` : ""}<br>
        ${h.id !== App.user.uid ? `<a href="#/chat/${roomIdFor(App.user.uid, h.id)}">💬 Chat RS</a>` : "🏥 Lokasi rumah sakit Anda"}
        ${role === "DONOR" ? ` · <a href="#" onclick="window.__routeToUid('${h.id}');return false;">🧭 Rute</a>` : ""}`;

      markerLayer.addLayer(
        L.marker([u.lat, u.lng], { icon: L.divIcon({ className: "hosp-pin", html: "🏥", iconSize: [30, 30] }) })
          .bindPopup(popupHtml)
      );
    });

    foundDonors.forEach(item => {
      const d = item.d;
      const popupHtml = `
        <b>🩸 ${esc(d.name || "Pendonor")}</b><br>
        Gol. <b>${esc(d.bloodType || "-")}</b> · Layak donor<br>
        Jarak: ${item.distKm.toFixed(1)} km · ${d.updatedAt ? fmtAgo(d.updatedAt) : "-"}
        ${item.id !== App.user.uid ? `<br><a href="#/chat/${roomIdFor(App.user.uid, item.id)}">💬 Chat Pendonor</a>` : ""}`;

      markerLayer.addLayer(
        L.marker([d.lat, d.lng], { icon: L.divIcon({ className: "donor-pin", html: "🩸", iconSize: [26, 26] }) })
          .bindPopup(popupHtml)
      );
    });

    if (showSummary) {
      const hospitalNote = isHospital
        ? `Posisi RS Anda menjadi titik acuan peta. Menampilkan ${foundDonors.length} pendonor layak bergolongan ${selectedBlood} di sekitar lokasi RS.`
        : isDonor
        ? (displayedHosp.length
          ? `Menampilkan ${displayedHosp.length} RS yang membutuhkan golongan darah kompatibel dengan ${selectedBlood} atau memiliki siaran darurat aktif.`
          : `Belum ada RS yang membutuhkan golongan darah kompatibel dengan ${selectedBlood} atau sedang memiliki siaran darurat aktif.`)
        : hospitalFiltered
        ? `Menampilkan ${displayedHosp.length} RS yang relevan dengan kebutuhan/stok ${selectedBlood}.`
        : hasAnyRelevanceData
        ? `Tidak ada RS yang secara eksplisit membutuhkan ${selectedBlood}. Menampilkan semua RS berkoordinat sebagai fallback informatif.`
        : `Data kebutuhan per golongan belum tersedia. Menampilkan semua RS berkoordinat.`;

      const resEl = page.querySelector("#radar-results");
      resEl.innerHTML = `
        <div class="card radar-summary-card">
          <div class="card-inner">
            <div class="radar-sum-head">
              <div>
                <h4>📡 Hasil Pemindaian (${esc(selectedBlood)})</h4>
                <small class="muted">${isHospital
                  ? "Hanya pendonor layak dengan golongan darah yang dipilih yang ditampilkan."
                  : isDonor
                  ? "Hanya RS yang relevan dengan golongan darah Anda atau siaran darurat aktif yang ditampilkan."
                  : "Pendonor cocok persis diurutkan lebih dulu, lalu donor kompatibel."}</small>
              </div>
              <div class="radar-sum-counts">
                ${isHospital
                  ? `<span class="badge badge-info">🏥 Titik acuan RS</span>`
                  : `<span class="badge badge-info">🏥 ${displayedHosp.length} RS</span>`}
                ${isDonor ? "" : `<span class="badge badge-urgent">🩸 ${foundDonors.length} Pendonor</span>`}
              </div>
            </div>

            <div class="radar-relevance-note ${isHospital || hospitalFiltered || (isDonor && displayedHosp.length) ? "ok" : "warn"}">${esc(hospitalNote)}</div>

            ${isHospital
              ? `<h4 class="form-sub">🏥 Posisi Rumah Sakit (titik acuan)</h4>
                 <p class="muted small">Lokasi <b>${esc((App.profile && App.profile.name) || "rumah sakit Anda")}</b> hanya dipakai sebagai pusat/titik acuan pemindaian di peta dan tidak dihitung sebagai hasil pendonor.</p>`
              : `<h4 class="form-sub">Rumah Sakit (${displayedHosp.length})</h4>
                 ${displayedHosp.length ? `
                   <div class="radar-list">
                     ${displayedHosp.map(h => {
                       const stockText = h.stockVal != null ? `${h.stockVal} kantong` : "belum diisi";
                       const relClass = h.relevance === "urgent" ? "badge-urgent" : h.isRelevant ? "badge-mid" : "badge-low";
                       return `
                       <div class="radar-item">
                         <div class="radar-item-main">
                           <strong>🏥 ${esc(h.u.name || "Rumah Sakit")}
                             <span class="badge ${relClass}">${esc(h.relevanceLabel)}</span>
                           </strong>
                           <small class="muted">📍 ${h.distKm.toFixed(1)} km · ${h.verified ? "✓ Terverifikasi" : "⏳ KYC"} ·
                             Stok ${esc(selectedBlood)}: <b>${esc(stockText)}</b>${h.minVal ? ` (min ${h.minVal})` : ""}</small>
                         </div>
                         <div class="radar-item-actions">
                           <button type="button" class="btn btn-sm btn-ghost" data-pan="${h.u.lat},${h.u.lng}">Peta</button>
                           ${h.id !== (App.user && App.user.uid)
                             ? `<a class="btn btn-sm btn-outline" href="#/chat/${roomIdFor(App.user.uid, h.id)}">💬 Chat</a>`
                             : `<span class="badge badge-ok">Lokasi RS Anda</span>`}
                           ${role === "DONOR" ? `<a class="btn btn-sm btn-primary" href="#/map?hospital=${esc(h.id)}">🧭 Rute</a>` : ""}
                         </div>
                       </div>`;
                     }).join("")}
                   </div>` : `<p class="muted small">${isDonor
                      ? "Belum ada RS yang membutuhkan golongan darah kompatibel dengan darah Anda atau memiliki siaran darurat aktif."
                      : "Belum ada rumah sakit dengan koordinat lokasi."}</p>`}`}

            ${isDonor ? "" : `<h4 class="form-sub">Pendonor Layak ${esc(selectedBlood)} (${foundDonors.length})</h4>
            <p class="muted small radar-donor-rule">
              Hanya pendonor bergolongan <span class="blood-pill sm ${selectedBlood.replace("+", "pos").replace("-", "neg")}">${esc(selectedBlood)}</span>
              yang lolos kriteria kelayakan donor yang ditampilkan.
            </p>
            ${foundDonors.length ? `
              <div class="radar-list">
                ${foundDonors.map(item => `
                  <div class="radar-item donor-exact">
                    <div class="radar-item-main">
                      <strong>🩸 ${esc(item.d.name || "Pendonor")}
                        <span class="blood-pill sm ${String(item.d.bloodType || "").replace("+", "pos").replace("-", "neg")}">${esc(item.d.bloodType || "-")}</span>
                        <span class="badge badge-ok">Layak donor</span>
                      </strong>
                      <small class="muted">📍 ${item.distKm.toFixed(1)} km · update ${item.d.updatedAt ? fmtAgo(item.d.updatedAt) : "-"}
                        · golongan sama dengan target</small>
                    </div>
                    <div class="radar-item-actions">
                      <button type="button" class="btn btn-sm btn-ghost" data-pan="${item.d.lat},${item.d.lng}">Peta</button>
                      ${role !== "DONOR" ? `<button type="button" class="btn btn-sm btn-primary" data-route-donor="${item.id}">🧭 Rute</button>` : ""}
                      ${item.id !== App.user.uid ? `<a class="btn btn-sm btn-outline" href="#/chat/${roomIdFor(App.user.uid, item.id)}">💬 ${isHospital ? "Hubungi" : "Chat"}</a>` : ""}
                    </div>
                  </div>`).join("")}
              </div>` : `<p class="muted small">Belum ada pendonor layak bergolongan ${esc(selectedBlood)} di sekitar lokasi ini.</p>`}`}
          </div>
        </div>`;

      resEl.querySelectorAll("[data-pan]").forEach(btn => {
        btn.onclick = () => {
          const [lat, lng] = btn.dataset.pan.split(",").map(Number);
          map.setView([lat, lng], 15, { animate: true });
          page.querySelector("#map").scrollIntoView({ behavior: "smooth", block: "center" });
        };
      });
      resEl.querySelectorAll("[data-route-donor]").forEach(btn => {
        btn.onclick = () => {
          const item = foundDonors.find(x => x.id === btn.dataset.routeDonor);
          if (!item) return;
          drawRouteTo(+item.d.lat, +item.d.lng, item.d.name || "Pendonor", item.id);
        };
      });
    }

    if (focusHospital && users[focusHospital] && users[focusHospital].lat) {
      const h = users[focusHospital];
      focusHospital = null;
      map.setView([h.lat, h.lng], 14);
      getCurrentPosition().then(async pos => {
        if (disposed) return;
        const rt = await fetchRoute(pos.lat, pos.lng, h.lat, h.lng);
        if (disposed) return;
        if (routeLine) map.removeLayer(routeLine);
        routeLine = L.polyline(rt.coords, { color: "#D32F2F", weight: 4 }).addTo(map);
        map.fitBounds(routeLine.getBounds(), { padding: [40, 40] });
        page.querySelector("#map-side").innerHTML = `<div class="card"><div class="card-inner">
          <h4>🧭 Rute ke ${esc(h.name || "Rumah Sakit")}</h4>
          <p class="muted">Jarak tempuh <strong>${(rt.meters / 1000).toFixed(1)} km</strong> · estimasi <strong>${fmtEta(rt.seconds)}</strong></p>
        </div></div>`;
      }).catch(() => toast("Izinkan akses lokasi untuk menghitung rute", "error"));
    }
  }

  // Baca hanya node peta yang dibutuhkan (bukan root "/").
  // donorHistory dibaca terpisah & opsional agar kriteria "maks 5x donor/tahun"
  // pada DonorEligibility tetap dapat dievaluasi bila rules mengizinkan.
  const readMapRoot = async () => {
    const nodes = [
      { key: ["Users"], path: "Users" },
      { key: ["normal_broadcasts"], path: "normal_broadcasts" },
      { key: ["emergency_requests"], path: "emergency_requests" },
    ];
    // Pendonor hanya memindai rumah sakit, jadi data lokasi pendonor lain
    // tidak perlu diambil sama sekali.
    if (!isDonor) nodes.push({ key: ["available_donors"], path: "available_donors" });
    const root = await readNodes(nodes);
    if (!isDonor) {
      try {
        const snap = await db.ref("donorHistory").once("value");
        root.donorHistory = snap.val() || {};
      } catch (e) {
        root.donorHistory = {};
      }
    } else {
      root.donorHistory = {};
    }
    return root;
  };

  async function runRadarScan() {
    if (disposed) return;
    if (restricted || donorLockedNow()) { promptRadarRestricted(); return; }
    if (missingDonorBlood) {
      return toast("Golongan darah akun Anda belum diatur sehingga pemindaian belum dapat dijalankan.", "error");
    }
    const btn = page.querySelector("#mc-radar-scan");
    const pill = page.querySelector("#radar-status-pill");
    // RS selalu memindai dari koordinat rumah sakit; pendonor memakai GPS atau pusat peta.
    const center = isHospital
      ? userLocation
      : (userLocation.isGps ? userLocation : { lat: map.getCenter().lat, lng: map.getCenter().lng });
    userLocation = { ...userLocation, lat: center.lat, lng: center.lng };

    btn.disabled = true;
    btn.textContent = "📡 Memindai area sekitar…";
    pill.hidden = false;
    map.panTo([center.lat, center.lng], { animate: true });
    showRadarPulse(center.lat, center.lng);

    let root = null;
    try {
      root = await readMapRoot();
    } catch (err) {
      if (!disposed) {
        btn.disabled = false;
        btn.textContent = scanLabel;
        pill.hidden = true;
        toast("Gagal memindai data peta. Periksa koneksi Anda.", "error");
      }
      return;
    }
    if (disposed) return;
    if (scanTimeout) clearTimeout(scanTimeout);
    scanTimeout = setTimeout(() => {
      if (disposed) return;
      if (radarLayer) { map.removeLayer(radarLayer); radarLayer = null; }
      pill.hidden = true;
      btn.disabled = false;
      btn.textContent = scanLabel;
      renderDataOnMap(root || {}, true);
      toast(`Pemindaian selesai (${selectedBlood})`, "success");
    }, 1300);
  }

  page.querySelectorAll("#radar-blood-filter .blood-chip").forEach(chip => {
    chip.onclick = () => {
      selectedBlood = chip.dataset.b;
      page.querySelectorAll("#radar-blood-filter .blood-chip").forEach(c => c.classList.toggle("active", c === chip));
      if (lastRoot) renderDataOnMap(lastRoot, true);
    };
  });

  page.querySelector("#mc-locate").onclick = () => detectLocation(true);
  page.querySelector("#mc-radar-scan").onclick = runRadarScan;

  // Inisialisasi awal: RS memakai koordinat rumah sakit bila tersedia; pendonor
  // mendeteksi GPS. Marker awal tetap dimuat agar peta tidak kosong.
  setUserLocation(
    userLocation.lat, userLocation.lng, false, false,
    null,
    isHospital && hasRsCoords ? "koordinat rumah sakit" : "",
    isHospital && hasRsCoords ? "🏥 Lokasi Rumah Sakit Anda" : ""
  );
  if (!(isHospital && hasRsCoords)) detectLocation(false);
  // Pendonor belum terverifikasi tidak boleh membaca data peta sama sekali;
  // panel hasil langsung menampilkan status terkunci.
  if (isDonor && (restricted || donorLockedNow())) {
    renderDataOnMap({}, false);
  } else {
    readMapRoot().then(root => {
      if (!disposed) renderDataOnMap(root, false);
    }).catch(() => {
      if (!disposed) toast("Data peta belum dapat dimuat. Periksa koneksi Firebase.", "error");
    });
  }

  // Donor live tracking & reload
  let watcher = null;
  let lastLiveRefresh = 0;
  let liveFixSeen = false;
  const reloadBtn = page.querySelector("#mc-reload");
  if (reloadBtn) reloadBtn.onclick = () => readMapRoot().then(root => {
    if (disposed) return;
    renderDataOnMap(root, true);
    toast("Data peta dimuat ulang");
  });

  // Lokasi pendonor dipantau otomatis selama halaman Peta terbuka, tanpa
  // toggle manual. Marker, data available_donors, dan hasil radar ikut segar.
  const startDonorLiveTracking = () => {
    if (disposed || role !== "DONOR" || watcher || !navigator.geolocation) return;
    // Lokasi real-time hanya dibagikan oleh pendonor terverifikasi.
    if (restricted || donorLockedNow()) return;
    try {
      watcher = navigator.geolocation.watchPosition((pos) => {
        if (disposed) return;
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setUserLocation(lat, lng, true, !liveFixSeen, pos.coords.accuracy, "GPS real-time");
        liveFixSeen = true;
        if (App.user && App.profile && !donorLockedNow()) {
          db.ref("available_donors/" + App.user.uid).update({
            name: App.profile.name, bloodType: App.profile.bloodType,
            lat, lng, updatedAt: Date.now(),
          }).catch(() => {});
        }
        const now = Date.now();
        if (lastRoot && now - lastLiveRefresh > 12000) {
          lastLiveRefresh = now;
          renderDataOnMap(lastRoot, false);
        }
      }, () => {
        // Deteksi awal sudah menampilkan status fallback; error watch berulang
        // tidak perlu membuat toast baru.
      }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
    } catch (e) {
      watcher = null;
    }
  };
  if (role === "DONOR") startDonorLiveTracking();

  if (opts.onMounted) opts.onMounted();

  addRouteCleanup(() => {
    disposed = true;
    if (scanTimeout) clearTimeout(scanTimeout);
    if (watcher) {
      navigator.geolocation.clearWatch(watcher);
      watcher = null;
    }
    try { map.remove(); } catch (err) {}
  });
}

// ---------------------------------------------------------------- PETA (pendonor & RS)
registerRoute("map", (view, params, query) => {
  const page = renderShell(view, { pageClass: "page-map" });
  const role = App.profile.role;
  const kyc = kycStateOf(App.profile);
  const restrictedReason = (role === "HOSPITAL" || role === "DONOR") && kyc !== "VERIFIED"
    ? (kyc === "REJECTED"
      ? (role === "HOSPITAL"
        ? "Verifikasi KYC rumah sakit Anda ditolak. Pemindaian radar pendonor dikunci sampai dokumen diperbaiki dan disetujui admin."
        : "Verifikasi KYC pendonor Anda ditolak. Pemindaian peta/radar dikunci sampai dokumen diperbaiki dan disetujui admin.")
      : (role === "HOSPITAL"
        ? "Akun rumah sakit Anda masih menunggu verifikasi KYC. Pemindaian radar pendonor baru aktif setelah disetujui admin."
        : "Akun pendonor Anda masih menunggu verifikasi KYC. Pemindaian peta/radar baru aktif setelah disetujui admin."))
    : "";
  mountRadarMap(page, {
    role,
    title: "🗺️ Peta & Radar Sekitar",
    restrictedReason,
    focusHospital: (query && query.hospital) || null,
  });
});

// helper global untuk popup rute
window.__routeToUid = (hospitalUid) => {
  navigate(`#/map?hospital=${hospitalUid}`);
};

registerRoute("hospital/requests", (view) => {
  const page = renderShell(view);
  const uid = App.user.uid;
  page.innerHTML = `<div class="section-head"><h3>🚨 Semua Siaran Saya</h3>${backButtonHTML("#/hospital")}</div><div id="hr" class="feed"></div>`;
  onValue(db.ref("emergency_requests").orderByChild("hospitalId").equalTo(uid), (snap) => {
    const reqs = snap.val() || {};
    const list = Object.entries(reqs).sort((a, b) => (b[1].timestamp || 0) - (a[1].timestamp || 0));
    page.querySelector("#hr").innerHTML = list.length ? list.map(([id, r]) => `
      <div class="req-card ${r.urgency}">
        <div class="req-top">
          <span class="blood-pill ${String(r.bloodType || "").replace("+","pos").replace("-","neg")}">${esc(r.bloodType || "-")}</span>
          <span class="bags">${esc(r.bagsNeeded || 0)} kantong</span>
        </div>
        <div class="req-main">
          <strong>${esc(r.message || "Permintaan")}</strong>
          <small class="muted">${fmtDate(r.timestamp)} ${fmtTime(r.timestamp)} · pendonor berjalan: ${r.donorOnWayCount || 0}</small>
          <small class="muted bags-progress">🩸 ${esc(broadcastProgressLabel(r))}</small>
          ${urgencyBadge(r.urgency)} ${hospitalRequestStatusBadge(r)}
        </div>
        <div class="action-row wrap">
          ${r.status === "ACTIVE"
            ? `<a class="btn btn-sm btn-primary" href="#/hospital/applicants/${id}">Lihat Detail Broadcast</a>
               <button type="button" class="btn btn-sm btn-danger" data-cancel-req="${id}">${esc(hospitalCloseActionLabel(r))}</button>`
            : `<a class="btn btn-sm btn-outline" href="#/hospital/history/${id}">Lihat Detail</a>`}
        </div>
      </div>`).join("") : `<div class="empty">Belum ada siaran.</div>`;

    page.querySelectorAll("[data-cancel-req]").forEach(btn => {
      btn.onclick = async () => {
        const reqId = btn.dataset.cancelReq;
        const r = reqs[reqId] || {};
        const originalLabel = btn.textContent;
        const reason = await promptHospitalCloseReason(r);
        if (!reason) return;
        btn.disabled = true;
        btn.textContent = "Memproses…";
        const ok = await cancelHospitalBroadcast(reqId, { reason });
        if (!ok && btn.isConnected) { btn.disabled = false; btn.textContent = originalLabel; }
      };
    });
  });
});
