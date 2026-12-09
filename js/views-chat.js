<<<<<<< HEAD
// Chat terenkripsi AES-128-CBC ala mobile app (teks + TTS, voice note + waveform, video message, lampiran, STT),
// peta interaktif dengan radar meluas semua jarak + real-time tracking, serta daftar siaran RS.
=======
// Chat: daftar percakapan dan ruang chat dengan enkripsi AES-128-CBC
// (pesan pengguna terenkripsi; pesan otomatis RS plaintext — sama dengan aplikasi Android).
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575

// ---------------------------------------------------------------- DAFTAR CHAT
registerRoute("chat", (view, params) => {
  if (params[0]) return renderChatRoom(view, params[0]);
  const page = renderShell(view);
  const uid = App.user.uid;
<<<<<<< HEAD
  const role = (App.profile && App.profile.role) || "DONOR";

  page.innerHTML = `
    <div class="section-head" style="margin-top:4px">
      <h3>💬 Pesan</h3>
      <button class="btn btn-sm btn-primary" id="btn-new-chat">+ Mulai Chat</button>
    </div>
    <div id="chat-list" class="feed"><div class="empty">Memuat percakapan…</div></div>`;

  let cachedUsers = {};

  onValue(db.ref("/"), (snap) => {
    const root = snap.val() || {};
    cachedUsers = root.Users || {};
    const chats = root.chats || {};
    const mine = Object.entries(chats).filter(([id, c]) => {
      const parts = id.split("_");
      return parts.includes(uid) || (c.participants && c.participants[uid]);
=======
  const role = App.profile.role;
  page.innerHTML = `
    <div class="section-head"><h3>💬 Percakapan</h3>
      ${role === "ADMIN" ? `<button class="btn btn-sm btn-primary" id="chat-new">➕ Chat Baru</button>` : ""}
    </div>
    <div id="chat-list" class="feed"></div>
    <div id="chat-new-area"></div>`;

  onValue(db.ref("/"), (snap) => {
    const root = snap.val() || {};
    const users = root.Users || {};
    const chats = root.chats || {};
    const mine = Object.entries(chats).filter(([id, c]) => {
      const parts = id.split("_");
      return parts.includes(uid);
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
    });
    page.querySelector("#chat-list").innerHTML = mine.length ? mine
      .sort((a, b) => (b[1].lastTime || 0) - (a[1].lastTime || 0))
      .map(([id, c]) => {
<<<<<<< HEAD
        const partnerUid = id.split("_").find(p => p !== uid) || "";
        const partner = cachedUsers[partnerUid] || {};
        const tag = partner.role === "HOSPITAL" ? "[RS]" : partner.role === "ADMIN" ? "[Admin]" : "[Pendonor]";
        const unread = c.unread && c.unread[uid] ? '<span class="dot"></span>' : "";
        return `
        <a class="chat-item" href="#/chat/${id}">
          <span class="avatar">${esc(initials(partner.name || partnerUid || "?"))}</span>
          <div class="chat-main">
            <strong>${esc(partner.name || c.hospitalName || c.donorName || "Pengguna")} <small class="muted">${tag}</small> ${unread}</strong>
=======
        const partnerUid = id.split("_").find(p => p !== uid);
        const partner = users[partnerUid] || {};
        const role = partner.role === "HOSPITAL" ? "🏥" : partner.role === "ADMIN" ? "🛡️" : "🩸";
        const unread = c.unread && c.unread[uid] ? '<span class="dot"></span>' : "";
        return `
        <a class="chat-item" href="#/chat/${id}">
          <span class="avatar">${esc(initials(partner.name || partnerUid))}</span>
          <div class="chat-main">
            <strong>${role} ${esc(partner.name || c.hospitalName || c.donorName || "Pengguna")} ${unread}</strong>
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
            <small class="muted">${c.lastTime ? fmtAgo(c.lastTime) : ""}</small>
          </div>
          <span class="chat-preview" id="prev-${id.replace(/[^\w]/g, "")}"></span>
        </a>`;
      }).join("")
<<<<<<< HEAD
      : `<div class="empty">Belum ada percakapan. Tekan "+ Mulai Chat" untuk memilih Pendonor atau RS.</div>`;

=======
      : `<div class="empty">Belum ada percakapan. ${role === "ADMIN" ? "Gunakan tombol Chat Baru untuk memulai." : "Chat dimulai otomatis saat Anda terlibat proses donasi, atau dari kartu siaran di beranda."}</div>`;

    // dekripsi preview lastMessage
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
    mine.forEach(([id, c]) => {
      if (c.lastMessage) {
        ChatCrypto.decrypt(c.lastMessage, id).then(txt => {
          const el = page.querySelector(`#prev-${id.replace(/[^\w]/g, "")}`);
<<<<<<< HEAD
          if (el) el.textContent = txt.slice(0, 44);
=======
          if (el) el.textContent = txt.slice(0, 40);
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
        });
      }
    });
  });

<<<<<<< HEAD
  page.querySelector("#btn-new-chat").onclick = () => {
    const targets = Object.entries(cachedUsers)
      .filter(([id, u]) => id !== uid && u && u.name)
      .filter(([, u]) => {
        if (role === "ADMIN") return u.role === "DONOR" || u.role === "HOSPITAL";
        if (role === "DONOR") return u.role === "HOSPITAL" || u.role === "ADMIN";
        return u.role === "DONOR" || u.role === "ADMIN";
      });

    const box = document.createElement("div");
    box.innerHTML = `
      <input class="input" id="nc-search" placeholder="Cari nama, golongan darah, atau kota...">
      <div id="nc-list" class="nc-list"></div>`;

    const renderTargets = (q) => {
      const ql = q.trim().toLowerCase();
      const filtered = targets.filter(([, u]) =>
        !ql ||
        (u.name || "").toLowerCase().includes(ql) ||
        (u.bloodType || "").toLowerCase().includes(ql) ||
        (u.addressCity || "").toLowerCase().includes(ql)
      );
      box.querySelector("#nc-list").innerHTML = filtered.length ? filtered.slice(0, 30).map(([id, u]) => {
        const tag = u.role === "HOSPITAL" ? "[RS]" : u.role === "ADMIN" ? "[Admin]" : "[Pendonor]";
        const extra = [u.bloodType ? `Gol. ${u.bloodType}` : "", u.addressCity && u.addressCity !== "Kota belum diatur" ? u.addressCity : ""].filter(Boolean).join(" · ");
        return `<button type="button" class="nc-item" data-uid="${esc(id)}">
          <div>
            <span><span class="nc-tag">${tag}</span> <strong>${esc(u.name)}</strong></span>
            ${extra ? `<small class="muted" style="display:block">${esc(extra)}</small>` : ""}
          </div>
          <span class="muted">›</span>
        </button>`;
      }).join("") : `<p class="muted center">Tidak ada pengguna ditemukan.</p>`;
    };
    renderTargets("");
    box.querySelector("#nc-search").oninput = (e) => renderTargets(e.target.value);

    modal({
      title: "💬 Mulai Chat Baru",
      body: box,
      actions: [{ label: "Tutup", value: null }]
    });

    box.addEventListener("click", (e) => {
      const btn = e.target.closest(".nc-item");
      if (!btn) return;
      const ov = box.closest(".overlay");
      if (ov) ov.remove();
      navigate("#/chat/" + roomIdFor(uid, btn.dataset.uid));
    });
  };
});

// ---------------------------------------------------------------- RUANG CHAT ALA MOBILE APP
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function fmtDurSec(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

=======
  // admin: mulai chat baru dengan pengguna mana pun
  const newBtn = page.querySelector("#chat-new");
  if (newBtn) newBtn.onclick = async () => {
    const snap = await db.ref("Users").once("value");
    const users = snap.val() || {};
    const list = Object.entries(users).filter(([id, u]) => id !== App.user.uid && u.role !== "ADMIN");
    const body = document.createElement("div");
    body.innerHTML = list.map(([id, u]) => `
      <button class="chat-item as-btn" data-uid="${id}">
        <span class="avatar">${esc(initials(u.name || id))}</span>
        <div class="chat-main"><strong>${u.role === "HOSPITAL" ? "🏥" : "🩸"} ${esc(u.name || id)}</strong>
        <small class="muted">${roleLabel(u.role)} · ${esc(u.email || "")}</small></div>
      </button>`).join("") || "<p class='muted'>Tidak ada pengguna lain.</p>";
    body.querySelectorAll("[data-uid]").forEach(b => {
      b.onclick = () => {
        const ov = body.closest(".overlay");
        if (ov) ov.remove();
        navigate("#/chat/" + roomIdFor(App.user.uid, b.dataset.uid));
      };
    });
    modal({ title: "Mulai Percakapan Baru", body, wide: true, actions: [{ label: "Tutup" }] });
  };
});

// ---------------------------------------------------------------- RUANG CHAT
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
function renderChatRoom(view, roomIdParam) {
  const page = renderShell(view);
  const uid = App.user.uid;
  const roomId = roomIdParam;
<<<<<<< HEAD
  const partnerUid = roomId.split("_").find(p => p !== uid) || "";
  let partnerObj = {};
=======
  const partnerUid = roomId.split("_").find(p => p !== uid);

  let lastKey = 0; // kunci terakhir yang dirender
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575

  page.innerHTML = `
    <div class="chat-room">
      <div class="chat-head" id="chat-head"><span class="muted">Memuat…</span></div>
      <div class="chat-body" id="chat-body"></div>
<<<<<<< HEAD

      <div class="chat-attach-menu" id="chat-attach-menu" style="display:none">
        <button type="button" class="attach-opt" id="att-doc"><span>📄</span><small>Dokumen</small></button>
        <button type="button" class="attach-opt" id="att-gallery"><span>🖼️</span><small>Galeri</small></button>
        <button type="button" class="attach-opt" id="att-camera"><span>📷</span><small>Kamera</small></button>
      </div>

      <div class="chat-attach-menu" id="chat-mic-menu" style="display:none">
        <button type="button" class="attach-opt" id="mic-voice"><span>🎙️</span><small>Voice Note</small></button>
        <button type="button" class="attach-opt" id="mic-stt"><span>🗣️</span><small>Speech-to-Text</small></button>
        <button type="button" class="attach-opt" id="mic-video"><span>🎥</span><small>Video Message</small></button>
      </div>

      <div class="chat-rec-bar" id="chat-rec-bar" style="display:none"></div>

      <form class="chat-foot" id="chat-form">
        <button type="button" class="btn btn-ghost btn-round" id="btn-plus" title="Lampiran (+)">+</button>
        <button type="button" class="btn btn-ghost btn-round" id="btn-cam" title="Kamera Foto/Video">📷</button>
        <input type="file" id="inp-doc" accept=".pdf,.doc,.docx,.txt,.xls,.xlsx,.zip,*/*" hidden>
        <input type="file" id="inp-gallery" accept="image/*,video/*" hidden>
        <input class="input" id="msg-input" placeholder="Tulis pesan..." autocomplete="off">
        <button type="button" class="btn btn-ghost btn-round" id="btn-mic" title="Voice Note / Speech-to-Text / Video">🎙️</button>
        <button class="btn btn-primary btn-round" type="submit" title="Kirim">➤</button>
=======
      <form class="chat-foot" id="chat-form">
        <input class="input" id="msg-input" placeholder="Tulis pesan terenkripsi..." autocomplete="off">
        <button class="btn btn-primary btn-round" type="submit">➤</button>
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
      </form>
    </div>`;

  const bodyEl = page.querySelector("#chat-body");
<<<<<<< HEAD
  const recBar = page.querySelector("#chat-rec-bar");
  const attachMenu = page.querySelector("#chat-attach-menu");
  const micMenu = page.querySelector("#chat-mic-menu");
  const msgInput = page.querySelector("#msg-input");
  const msgRef = db.ref("chats/" + roomId + "/messages");

  db.ref("chats/" + roomId + "/unread/" + uid).set(false).catch(() => {});

  db.ref("Users/" + partnerUid).once("value").then(s => {
    partnerObj = s.val() || {};
    page.querySelector("#chat-head").innerHTML = `
      <a href="#/chat" class="btn btn-ghost btn-sm">‹</a>
      <span class="avatar">${esc(initials(partnerObj.name || "?"))}</span>
      <div><strong>${esc(partnerObj.name || "Pengguna")}</strong>
      <small class="muted">${roleLabel(partnerObj.role)} · 🔒 AES-128</small></div>`;
  });

  async function resolveText(raw, isAutoHospital) {
    if (!raw) return "";
    if (isAutoHospital) return raw;
    try { return await ChatCrypto.decrypt(raw, roomId); } catch (e) { return raw; }
  }

  async function resolveMediaSrc(m) {
    const raw = m.mediaData || m.audioBase64 || m.videoBase64 || m.imageBase64 || m.fileData || m.audioUrl || m.videoUrl || m.voiceUrl || m.mediaUrl || "";
    if (!raw) return "";
    if (raw.startsWith("data:") || raw.startsWith("http://") || raw.startsWith("https://")) return raw;
    try {
      const dec = await ChatCrypto.decrypt(raw, roomId);
      if (dec.startsWith("data:") || dec.startsWith("http")) return dec;
      if (m.mimeType) return `data:${m.mimeType};base64,${dec}`;
    } catch (e) {}
    return m.mimeType ? `data:${m.mimeType};base64,${raw}` : raw;
  }

  // Hentikan TTS saat keluar room
  addRouteCleanup(() => { try { window.speechSynthesis?.cancel(); } catch (e) {} });

  const WAVE_HEIGHTS = [35, 65, 90, 50, 80, 100, 60, 45, 85, 70, 55, 95, 65, 40];

  const listener = msgRef.on("value", async (snap) => {
    const msgs = snap.val() || {};
    const keys = Object.keys(msgs).sort((a, b) => (msgs[a].timestamp || +a || 0) - (msgs[b].timestamp || +b || 0));
    const html = [];
    for (const k of keys) {
      const m = msgs[k];
      const isAuto = m.senderRole === "HOSPITAL";
      const text = await resolveText(m.text, isAuto);
      const mine = m.senderId === uid;
      const mType = m.type || "text";
      let mediaHtml = "";

      if (mType === "voice" || mType === "audio") {
        const src = await resolveMediaSrc(m);
        if (src) {
          mediaHtml = `
            <div class="voice-bubble" data-audio-src="${esc(src)}">
              <button type="button" class="voice-play-btn" title="Putar Voice Note">▶</button>
              <div class="voice-waves">${WAVE_HEIGHTS.map(h => `<i style="height:${h}%"></i>`).join("")}</div>
              <span class="voice-dur">${fmtDurSec(m.durationSec || 0)}</span>
            </div>`;
        }
      } else if (mType === "video") {
        const src = await resolveMediaSrc(m);
        if (src) {
          mediaHtml = `
            <div class="video-circle-wrap">
              <video playsinline preload="metadata" class="chat-video-circle" src="${src}"></video>
              <button type="button" class="video-play-overlay" title="Putar Video">▶</button>
              ${m.durationSec ? `<span class="video-dur-badge">${fmtDurSec(m.durationSec)}</span>` : ""}
            </div>`;
        }
      } else if (mType === "image") {
        const src = await resolveMediaSrc(m);
        if (src) {
          mediaHtml = `<img class="chat-img" src="${src}" alt="Foto chat" onclick="window.open(this.src, '_blank')">`;
        }
      } else if (mType === "document" || mType === "file") {
        const src = await resolveMediaSrc(m);
        const fname = m.fileName || text || "Dokumen";
        mediaHtml = `
          <a class="doc-bubble" href="${src || "#"}" download="${esc(fname)}">
            <span>📄</span>
            <div><strong>${esc(fname)}</strong><small>${m.fileSize ? `${Math.round(m.fileSize / 1024)} KB · ` : ""}Ketuk unduh</small></div>
          </a>`;
      }

      const showTts = !mediaHtml && text;
      html.push(`
        <div class="msg ${mine ? "mine" : ""} ${isAuto ? "auto" : ""}">
          <div class="bubble">
            ${isAuto ? '<small class="sys-tag">PESAN OTOMATIS RS</small>' : ""}
            ${mediaHtml}
            ${mediaHtml ? "" : `<span class="msg-text">${esc(text || "")}</span>`}
            <div class="msg-foot-row">
              <small class="msg-meta">${m.timeStr || fmtTime(m.timestamp || +k)}${m.edited ? " · diedit" : ""}</small>
              ${showTts ? `<button type="button" class="tts-btn" data-tts="${esc(text)}" title="Bacakan pesan (TTS)">🔊</button>` : ""}
            </div>
          </div>
        </div>`);
    }
    bodyEl.innerHTML = html.length ? html.join("") : `<div class="empty">Mulai percakapan — pesan dienkripsi AES-128.</div>`;
    bodyEl.scrollTop = bodyEl.scrollHeight;
  });
  addRouteCleanup(() => msgRef.off("value", listener));

  // Event delegation untuk Voice Waveform Player, Video Bubble, dan TTS
  let playingAudio = null;
  let playingBubble = null;
  bodyEl.addEventListener("click", (e) => {
    // 1. Voice play/pause dengan animasi waveform
    const vBtn = e.target.closest(".voice-play-btn");
    if (vBtn) {
      const vb = vBtn.closest(".voice-bubble");
      const src = vb.dataset.audioSrc;
      if (!src) return;
      if (playingAudio && playingBubble === vb) {
        if (playingAudio.paused) {
          playingAudio.play();
          vBtn.textContent = "⏸";
          vb.classList.add("playing");
        } else {
          playingAudio.pause();
          vBtn.textContent = "▶";
          vb.classList.remove("playing");
        }
        return;
      }
      if (playingAudio) {
        playingAudio.pause();
        if (playingBubble) {
          playingBubble.classList.remove("playing");
          const oldBtn = playingBubble.querySelector(".voice-play-btn");
          if (oldBtn) oldBtn.textContent = "▶";
        }
      }
      const audio = new Audio(src);
      playingAudio = audio;
      playingBubble = vb;
      vBtn.textContent = "⏸";
      vb.classList.add("playing");
      audio.onloadedmetadata = () => {
        if (isFinite(audio.duration)) {
          const dEl = vb.querySelector(".voice-dur");
          if (dEl) dEl.textContent = fmtDurSec(audio.duration);
        }
      };
      audio.onended = () => {
        vBtn.textContent = "▶";
        vb.classList.remove("playing");
        playingAudio = null;
      };
      audio.play().catch(() => toast("Gagal memutar voice note", "error"));
      return;
    }

    // 2. Video message bubble play/pause
    const vidWrap = e.target.closest(".video-circle-wrap");
    if (vidWrap) {
      const vid = vidWrap.querySelector("video");
      const ov = vidWrap.querySelector(".video-play-overlay");
      if (!vid) return;
      if (vid.paused) {
        vid.play();
        if (ov) ov.style.display = "none";
        vid.onended = () => { if (ov) ov.style.display = "flex"; };
      } else {
        vid.pause();
        if (ov) ov.style.display = "flex";
      }
      return;
    }

    // 3. Text-to-Speech (TTS)
    const ttsBtn = e.target.closest(".tts-btn");
    if (ttsBtn) {
      if (!("speechSynthesis" in window)) return toast("Browser tidak mendukung Text-to-Speech", "error");
      const txt = ttsBtn.dataset.tts;
      if (window.speechSynthesis.speaking && ttsBtn.classList.contains("speaking")) {
        window.speechSynthesis.cancel();
        ttsBtn.classList.remove("speaking");
        return;
      }
      window.speechSynthesis.cancel();
      bodyEl.querySelectorAll(".tts-btn.speaking").forEach(b => b.classList.remove("speaking"));
      const utt = new SpeechSynthesisUtterance(txt);
      utt.lang = "id-ID";
      ttsBtn.classList.add("speaking");
      utt.onend = () => ttsBtn.classList.remove("speaking");
      utt.onerror = () => ttsBtn.classList.remove("speaking");
      window.speechSynthesis.speak(utt);
    }
  });

  async function pushChatMessage({ type, plainPreview, payload }) {
    const now = Date.now();
    const msgKey = String(now + Math.floor(Math.random() * 1000));
    const previewCipher = await ChatCrypto.encrypt(plainPreview, roomId);
    await msgRef.child(msgKey).set({
      senderId: uid,
      type,
      text: previewCipher,
      timestamp: now,
      read: false,
      edited: false,
      ...payload,
    });
    const myRole = App.profile && App.profile.role;
    const chatMeta = {
      lastMessage: previewCipher,
      lastTime: now,
      participants: { [uid]: true, [partnerUid]: true },
      unread: { [partnerUid]: true, [uid]: false },
    };
    if (myRole === "DONOR") chatMeta.donorId = uid;
    else if (partnerObj.role === "DONOR") chatMeta.donorId = partnerUid;
    if (myRole === "HOSPITAL") chatMeta.hospitalId = uid;
    else if (partnerObj.role === "HOSPITAL") chatMeta.hospitalId = partnerUid;
    await db.ref("chats/" + roomId).update(chatMeta);
  }

  // Kirim teks terenkripsi
  page.querySelector("#chat-form").onsubmit = async (e) => {
    e.preventDefault();
    const text = msgInput.value.trim();
    if (!text) return;
    msgInput.value = "";
    attachMenu.style.display = "none";
    micMenu.style.display = "none";
    try {
      await pushChatMessage({ type: "text", plainPreview: text, payload: {} });
=======

  db.ref("Users/" + partnerUid).once("value").then(s => {
    const partner = s.val() || {};
    page.querySelector("#chat-head").innerHTML = `
      <a href="#/chat" class="btn btn-ghost btn-sm">‹</a>
      <span class="avatar">${esc(initials(partner.name || "?"))}</span>
      <div><strong>${esc(partner.name || "Pengguna")}</strong>
      <small class="muted">${partner.role === "HOSPITAL" ? "Rumah Sakit" : partner.role === "ADMIN" ? "Admin" : "Pendonor"} · 🔒 AES-128</small></div>`;
  });

  const msgRef = db.ref("chats/" + roomId + "/messages");
  const listener = msgRef.on("value", async (snap) => {
    const msgs = snap.val() || {};
    const keys = Object.keys(msgs).sort((a, b) => +a - +b);
    const html = [];
    let unreadKeys = [];
    for (const k of keys) {
      const m = msgs[k];
      let text = m.text;
      if (m.senderId !== partnerUid && m.text && !m.senderRole) {
        // pesan terenkripsi (kirim user); pesan otomatis RS (senderRole=HOSPITAL) plaintext
        try {
          const dec = await ChatCrypto.decrypt(m.text, roomId);
          text = dec;
        } catch (e) { /* fallback */ }
      }
      if (m.senderId === partnerUid && !m.read) unreadKeys.push(k);
      const mine = m.senderId === uid;
      html.push(`
        <div class="msg ${mine ? "mine" : ""} ${m.senderRole === "HOSPITAL" ? "auto" : ""}" data-k="${k}">
          <div class="bubble">
            ${m.senderRole === "HOSPITAL" ? '<small class="sys-tag">PESAN OTOMATIS RS</small>' : ""}
            ${esc(text || "")}
            <small class="msg-meta">${m.timeStr || fmtTime(m.timestamp || +k)}${m.edited ? " · diedit" : ""}${mine && !m.senderRole ? (m.read ? " · ✓✓ dibaca" : " · ✓ terkirim") : ""}</small>
            ${mine && !m.senderRole ? `<span class="msg-tools"><button class="msg-edit" title="Edit pesan">✏️</button><button class="msg-del" title="Hapus pesan">🗑️</button></span>` : ""}
          </div>
        </div>`);
    }
    bodyEl.innerHTML = html.join("");
    bodyEl.scrollTop = bodyEl.scrollHeight;

    // tandai pesan partner sebagai dibaca
    if (unreadKeys.length) {
      unreadKeys.forEach(k => msgRef.child(k + "/read").set(true));
      db.ref("chats/" + roomId + "/unread/" + uid).remove();
    }

    // edit & hapus pesan sendiri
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
  addRouteCleanup(() => msgRef.off("value", listener));

  page.querySelector("#chat-form").onsubmit = async (e) => {
    e.preventDefault();
    const input = page.querySelector("#msg-input");
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    try {
      const cipher = await ChatCrypto.encrypt(text, roomId);
      const now = Date.now();
      await msgRef.child(String(now + Math.floor(Math.random() * 1000))).set({
        senderId: uid, type: "text", text: cipher, timestamp: now, read: false, edited: false,
      });
      await db.ref("chats/" + roomId).update({
        donorId: roomId.split("_")[0] === uid ? uid : partnerUid,
        hospitalId: roomId.split("_")[1] === uid ? uid : partnerUid,
        lastMessage: cipher, lastTime: now,
        ["unread/" + partnerUid]: true,
      });
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
    } catch (err) {
      toast("Gagal mengirim: " + err.message, "error");
    }
  };
<<<<<<< HEAD

  // Toggle menu + dan menu mikrofon
  page.querySelector("#btn-plus").onclick = () => {
    micMenu.style.display = "none";
    attachMenu.style.display = attachMenu.style.display === "none" ? "grid" : "none";
  };
  page.querySelector("#btn-mic").onclick = () => {
    attachMenu.style.display = "none";
    micMenu.style.display = micMenu.style.display === "none" ? "grid" : "none";
  };

  // Helper kirim media
  async function sendMediaBlob(blob, type, label, extra = {}) {
    if (blob.size > 7 * 1024 * 1024) return toast("Ukuran file terlalu besar (maks 7 MB)", "error");
    toast("Mengenkripsi & mengirim " + label + "...", "info");
    const dataUrl = await blobToDataUrl(blob);
    const encData = await ChatCrypto.encrypt(dataUrl, roomId);
    await pushChatMessage({
      type,
      plainPreview: label,
      payload: { mediaData: encData, mimeType: blob.type || "", ...extra },
    });
    toast(label + " terkirim", "success");
  }

  // Lampiran: Dokumen & Galeri
  page.querySelector("#att-doc").onclick = () => { attachMenu.style.display = "none"; page.querySelector("#inp-doc").click(); };
  page.querySelector("#att-gallery").onclick = () => { attachMenu.style.display = "none"; page.querySelector("#inp-gallery").click(); };

  page.querySelector("#inp-doc").onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    try { await sendMediaBlob(f, "document", `📄 ${f.name}`, { fileName: f.name, fileSize: f.size }); }
    catch (err) { toast("Gagal: " + err.message, "error"); }
  };

  page.querySelector("#inp-gallery").onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    try {
      if (f.type.startsWith("video/")) {
        await sendMediaBlob(f, "video", "🎥 Pesan Video", { durationSec: 0 });
      } else {
        const b64 = await fileToScaledBase64(f, 720);
        const encData = await ChatCrypto.encrypt("data:image/jpeg;base64," + b64, roomId);
        await pushChatMessage({ type: "image", plainPreview: "🖼️ Foto", payload: { mediaData: encData, mimeType: "image/jpeg" } });
        toast("Foto terkirim", "success");
      }
    } catch (err) { toast("Gagal: " + err.message, "error"); }
  };

  // Kamera modal (foto atau video message)
  function openCameraModal(defaultMode = "photo") {
    attachMenu.style.display = "none";
    micMenu.style.display = "none";
    const box = document.createElement("div");
    box.innerHTML = `
      <video id="cam-prev" class="scan-video" autoplay muted playsinline></video>
      <p class="hint center" id="cam-status">Menyalakan kamera…</p>
      <div class="action-row wrap center">
        <button type="button" class="btn btn-primary" id="cam-snap">📸 Ambil Foto</button>
        <button type="button" class="btn btn-outline" id="cam-rec">🎥 Rekam Video</button>
        <button type="button" class="btn btn-danger" id="cam-stop" style="display:none">⏹ Stop &amp; Kirim Video</button>
      </div>`;

    let stream = null, rec = null, timer = null;
    const stopCam = () => {
      if (timer) clearInterval(timer);
      if (rec && rec.state !== "inactive") { try { rec.stop(); } catch (e) {} }
      if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    };

    modal({
      title: defaultMode === "video" ? "🎥 Rekam Video Message" : "📷 Kamera Chat",
      body: box,
      actions: [{ label: "Tutup", onClick: (close) => { stopCam(); close(); } }]
    });

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 480 } }, audio: true });
        box.querySelector("#cam-prev").srcObject = stream;
        box.querySelector("#cam-status").textContent = "Kamera siap";
      } catch (err) {
        box.querySelector("#cam-status").textContent = "Kamera tidak dapat diakses: " + err.message;
        box.querySelector("#cam-snap").disabled = true;
        box.querySelector("#cam-rec").disabled = true;
      }
    })();

    box.querySelector("#cam-snap").onclick = async () => {
      const vid = box.querySelector("#cam-prev");
      if (!vid.videoWidth) return;
      const canvas = document.createElement("canvas");
      canvas.width = vid.videoWidth; canvas.height = vid.videoHeight;
      canvas.getContext("2d").drawImage(vid, 0, 0);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
      stopCam();
      box.closest(".overlay")?.remove();
      const encData = await ChatCrypto.encrypt(dataUrl, roomId);
      await pushChatMessage({ type: "image", plainPreview: "📷 Foto Kamera", payload: { mediaData: encData, mimeType: "image/jpeg" } });
      toast("Foto terkirim", "success");
    };

    box.querySelector("#cam-rec").onclick = () => {
      if (!stream) return;
      const chunks = [];
      const opts = MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus")
        ? { mimeType: "video/webm;codecs=vp8,opus", videoBitsPerSecond: 250000 }
        : { videoBitsPerSecond: 250000 };
      rec = new MediaRecorder(stream, opts);
      const startedAt = Date.now();
      rec.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };
      rec.onstop = async () => {
        const dur = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
        const type = rec.mimeType || "video/webm";
        stopCam();
        box.closest(".overlay")?.remove();
        if (chunks.length) await sendMediaBlob(new Blob(chunks, { type }), "video", `🎥 Video (${dur}d)`, { durationSec: dur });
      };
      rec.start();
      box.querySelector("#cam-snap").style.display = "none";
      box.querySelector("#cam-rec").style.display = "none";
      box.querySelector("#cam-stop").style.display = "inline-flex";
      timer = setInterval(() => {
        const s = Math.floor((Date.now() - startedAt) / 1000);
        box.querySelector("#cam-status").textContent = `🔴 Merekam video… ${s}d (maks 30d)`;
        if (s >= 30 && rec.state === "recording") rec.stop();
      }, 400);
      box.querySelector("#cam-stop").onclick = () => { if (rec && rec.state === "recording") rec.stop(); };
    };
  }

  page.querySelector("#att-camera").onclick = () => openCameraModal("photo");
  page.querySelector("#btn-cam").onclick = () => openCameraModal("photo");
  page.querySelector("#mic-video").onclick = () => openCameraModal("video");

  // Speech-to-Text (Web Speech API)
  page.querySelector("#mic-stt").onclick = () => {
    micMenu.style.display = "none";
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return toast("Browser Anda belum mendukung Speech-to-Text", "error");
    const sr = new SpeechRec();
    sr.lang = "id-ID";
    sr.interimResults = true;
    recBar.style.display = "flex";
    recBar.innerHTML = `<span class="rec-dot">●</span><span class="rec-text">Mendengarkan ucapan (Indonesia)…</span><button type="button" class="btn btn-sm btn-ghost" id="stt-stop">Selesai</button>`;
    const baseText = msgInput.value ? msgInput.value + " " : "";
    sr.onresult = (ev) => {
      let transcript = "";
      for (let i = 0; i < ev.results.length; i++) transcript += ev.results[i][0].transcript;
      msgInput.value = baseText + transcript;
    };
    sr.onerror = (ev) => {
      recBar.style.display = "none";
      toast("Speech-to-Text gagal: " + ev.error, "error");
    };
    sr.onend = () => { recBar.style.display = "none"; msgInput.focus(); };
    recBar.querySelector("#stt-stop").onclick = () => sr.stop();
    sr.start();
  };

  // Rekam Voice Note dengan Timer, Hapus/Batal, Jeda/Lanjut, Kirim
  let activeStream = null, activeRecorder = null, recTimer = null;
  function cleanupVoice() {
    if (recTimer) { clearInterval(recTimer); recTimer = null; }
    if (activeRecorder && activeRecorder.state !== "inactive") { try { activeRecorder.stop(); } catch (e) {} }
    if (activeStream) { activeStream.getTracks().forEach(t => t.stop()); activeStream = null; }
    recBar.style.display = "none";
    recBar.innerHTML = "";
  }
  addRouteCleanup(cleanupVoice);

  page.querySelector("#mic-voice").onclick = async () => {
    micMenu.style.display = "none";
    if (activeRecorder && activeRecorder.state !== "inactive") return;
    try {
      activeStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = [];
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";
      activeRecorder = mime ? new MediaRecorder(activeStream, { mimeType: mime, audioBitsPerSecond: 24000 }) : new MediaRecorder(activeStream);
      let elapsedMs = 0, lastTick = Date.now(), paused = false, cancelled = false;

      activeRecorder.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };
      activeRecorder.onstop = async () => {
        const dur = Math.max(1, Math.round(elapsedMs / 1000));
        const type = activeRecorder.mimeType || "audio/webm";
        cleanupVoice();
        if (!cancelled && chunks.length) {
          try { await sendMediaBlob(new Blob(chunks, { type }), "voice", `🎤 Pesan Suara (${dur}d)`, { durationSec: dur }); }
          catch (err) { toast("Gagal kirim suara: " + err.message, "error"); }
        }
      };

      activeRecorder.start();
      recBar.style.display = "flex";
      recBar.innerHTML = `
        <span class="rec-dot" id="rec-dot">●</span>
        <span class="rec-text" id="rec-sec">0:00</span>
        <button type="button" class="btn btn-sm btn-ghost" id="rec-cancel" title="Hapus">🗑️</button>
        <button type="button" class="btn btn-sm btn-outline" id="rec-pause" title="Jeda / Lanjut">⏸️</button>
        <button type="button" class="btn btn-sm btn-primary" id="rec-send">➤ Kirim</button>`;

      recTimer = setInterval(() => {
        if (!paused) {
          const now = Date.now();
          elapsedMs += now - lastTick;
          lastTick = now;
        }
        const secEl = recBar.querySelector("#rec-sec");
        if (secEl) secEl.textContent = (paused ? "Dijeda · " : "") + fmtDurSec(elapsedMs / 1000);
        if (elapsedMs >= 60000 && activeRecorder.state !== "inactive") activeRecorder.stop();
      }, 300);

      recBar.querySelector("#rec-pause").onclick = () => {
        if (!activeRecorder) return;
        if (!paused && activeRecorder.state === "recording" && activeRecorder.pause) {
          activeRecorder.pause();
          paused = true;
          recBar.querySelector("#rec-pause").textContent = "▶️";
          recBar.querySelector("#rec-dot").style.animationPlayState = "paused";
        } else if (paused && activeRecorder.state === "paused" && activeRecorder.resume) {
          activeRecorder.resume();
          paused = false;
          lastTick = Date.now();
          recBar.querySelector("#rec-pause").textContent = "⏸️";
          recBar.querySelector("#rec-dot").style.animationPlayState = "running";
        }
      };
      recBar.querySelector("#rec-send").onclick = () => { if (activeRecorder.state !== "inactive") activeRecorder.stop(); };
      recBar.querySelector("#rec-cancel").onclick = () => { cancelled = true; if (activeRecorder.state !== "inactive") activeRecorder.stop(); };
    } catch (err) {
      toast("Mikrofon tidak dapat diakses: " + err.message, "error");
    }
  };
=======
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
}

registerRoute("chatroom", (view, params) => renderChatRoom(view, params[0]));

<<<<<<< HEAD
// ---------------------------------------------------------------- PETA INTERAKTIF (Pendonor & RS, Radar Semua Jarak)
registerRoute("map", (view, params, query) => {
  const page = renderShell(view);
  const uid = App.user.uid;
  const role = (App.profile && App.profile.role) || "DONOR";

  page.innerHTML = `
    <div class="section-head" style="margin-top:4px">
      <h3>🗺️ Peta &amp; Radar Sekitar</h3>
      <small class="muted">OpenStreetMap · OSRM Routing</small>
    </div>

    <div class="card loc-status-card">
      <div class="card-inner loc-status-inner">
        <div class="loc-status-text">
          <span class="loc-dot" id="map-gps-dot"></span>
          <small id="map-gps-status">Mendeteksi lokasi GPS…</small>
        </div>
        <button type="button" class="btn btn-sm btn-outline" id="btn-my-loc">📍 Lokasi Saya</button>
      </div>
    </div>

    <div id="map" class="map-box"></div>

    <div class="card" style="margin-top:12px">
      <div class="card-inner">
        <label class="field"><span>Filter Golongan Darah</span>
          <div class="chip-row blood-filter-row" id="map-blood-chips"></div>
        </label>
        <button type="button" class="btn btn-primary btn-block" id="btn-scan-area">📡 Pindai RS &amp; Pendonor Sekitar</button>
      </div>
    </div>

    <div id="map-side" class="map-side"></div>`;

  const map = L.map(page.querySelector("#map")).setView([-6.2, 106.8], 11);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors"
  }).addTo(map);

  const markerLayer = L.layerGroup().addTo(map);
  const radarLayer = L.layerGroup().addTo(map);
  const selfLayer = L.layerGroup().addTo(map);
  const routeLayer = L.layerGroup().addTo(map);

  let latestRoot = {};
  let currentPos = App.lastPos || null;
  let selectedBlood = "ALL";
  let activeDestHospitalUid = (query && query.hospital) || null;
  let markerIndex = {};
  let lastRouteUpdate = 0;

  function renderBloodChips() {
    const opts = ["ALL", ...BLOOD_TYPES];
    page.querySelector("#map-blood-chips").innerHTML = opts.map(b =>
      `<button type="button" class="chip ${selectedBlood === b ? "chip-active" : ""}" data-b="${b}">${b === "ALL" ? "Semua" : b}</button>`
    ).join("");
    page.querySelectorAll("#map-blood-chips .chip").forEach(btn => {
      btn.onclick = () => {
        selectedBlood = btn.dataset.b;
        renderBloodChips();
        renderMarkers();
      };
    });
  }
  renderBloodChips();

  function updateGpsUi(pos, isRealGps) {
    const dot = page.querySelector("#map-gps-dot");
    const txt = page.querySelector("#map-gps-status");
    if (dot) dot.className = `loc-dot ${isRealGps ? "on" : ""}`;
    if (txt) txt.textContent = isRealGps
      ? `Lokasi terdeteksi (${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)})`
      : `Pusat peta (${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)})`;
  }

  function drawSelfMarker(pos) {
    selfLayer.clearLayers();
    if (!pos) return;
    L.marker([pos.lat, pos.lng], {
      icon: L.divIcon({ className: "self-pin", html: "📍", iconSize: [28, 28] })
    }).addTo(selfLayer).bindPopup("<b>Lokasi Anda (Real-time)</b>");
    updateGpsUi(pos, true);
  }

  async function drawRouteToHospital(hospitalUid, fit = false) {
    const h = (latestRoot.Users || {})[hospitalUid];
    if (!h || !h.lat || !h.lng) return;
    activeDestHospitalUid = hospitalUid;

    let origin = currentPos;
    if (!origin) {
      try {
        origin = await getCurrentPosition();
        currentPos = origin;
        drawSelfMarker(origin);
      } catch (e) {
        map.setView([h.lat, h.lng], 14);
        toast("Izinkan akses lokasi untuk menghitung rute", "error");
        return;
      }
    }

    const rt = await fetchRoute(origin.lat, origin.lng, h.lat, h.lng);
    routeLayer.clearLayers();
    const line = L.polyline(rt.coords, { color: "#D32F2F", weight: 4 }).addTo(routeLayer);
    if (fit) map.fitBounds(line.getBounds(), { padding: [40, 40] });

    const side = page.querySelector("#map-side");
    side.innerHTML = `<div class="card"><div class="card-inner">
      <div class="ongoing-head">
        <div>
          <h4>🧭 Rute Live ke ${esc(h.name || "Rumah Sakit")}</h4>
          <p class="muted">Jarak tempuh <strong>${(rt.meters / 1000).toFixed(1)} km</strong> · estimasi <strong>${fmtEta(rt.seconds)}</strong></p>
        </div>
        <a class="btn btn-sm btn-primary" href="#/chat/${roomIdFor(uid, hospitalUid)}">💬 Chat</a>
      </div>
    </div></div>` + (side.dataset.scanHtml || "");
  }

  function renderMarkers() {
    markerLayer.clearLayers();
    markerIndex = {};
    const users = latestRoot.Users || {};
    const donors = latestRoot.available_donors || {};

    Object.entries(users).forEach(([id, u]) => {
      if (u && u.role === "HOSPITAL" && u.lat && u.lng) {
        const verified = String(u.isVerified).toLowerCase() === "true";
        const stock = u.stock || {};
        const m = L.marker([u.lat, u.lng], { icon: L.divIcon({ className: "hosp-pin", html: "🏥", iconSize: [30, 30] }) })
          .addTo(markerLayer)
          .bindPopup(`
            <b>${esc(u.name || "Rumah Sakit")}</b><br>
            ${verified ? "✓ Terverifikasi" : "⏳ Menunggu KYC"}<br>
            ${BLOOD_TYPES.filter(b => stock[b]).map(b => `${b}:${stock[b]}`).join(" · ") || "Stok belum diatur"}
            <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">
              ${role === "DONOR" ? `<a href="#" onclick="window.__routeToUid('${id}');return false;">🧭 Rute ke sini</a>` : ""}
              ${id !== uid ? `<a href="#/chat/${roomIdFor(uid, id)}">💬 Chat</a>` : ""}
            </div>
          `);
        markerIndex["H_" + id] = m;
=======
// ---------------------------------------------------------------- PETA (pendonor & admin)
registerRoute("map", (view, params, query) => {
  const page = renderShell(view);
  const role = App.profile.role;
  page.innerHTML = `
    <div class="section-head"><h3>🗺️ Peta Interaktif</h3><small class="muted">OpenStreetMap · routing OSRM gratis</small></div>
    <div class="map-controls">
      <button class="btn btn-sm btn-outline" id="mc-locate">📍 Lokasi Saya</button>
      <button class="btn btn-sm btn-outline" id="mc-reload">🔄 Muat Ulang Data</button>
      <label class="switch mc-track"><input type="checkbox" id="mc-live"><i></i><small>Ikuti lokasi real-time</small></label>
      ${role === "DONOR" ? `<button class="btn btn-sm btn-primary" id="mc-scan">📷 Pindai QR RS</button>` : ""}
    </div>
    <div id="map" class="map-box"></div>
    <div id="map-side"></div>`;

  const map = L.map(page.querySelector("#map")).setView([-6.2, 106.8], 11);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(map);

  let routeLine = null;
  let markerLayer = null;

  // pencari lokasi RS pada query ?hospital=
  let focusHospital = (query && query.hospital) || null;

  async function refreshMap() {
    const snap = await db.ref("/").once("value");
    const root = snap.val() || {};
    const users = root.Users || {};
    const donors = root.available_donors || {};

    if (markerLayer) map.removeLayer(markerLayer);
    markerLayer = L.layerGroup().addTo(map);

    Object.entries(users).forEach(([id, u]) => {
      if (u.role === "HOSPITAL" && u.lat && u.lng) {
        const verified = String(u.isVerified).toLowerCase() === "true";
        const stock = u.stock || {};
        markerLayer.addLayer(L.marker([u.lat, u.lng], { icon: L.divIcon({ className: "hosp-pin", html: "🏥", iconSize: [30, 30] }) })
          .bindPopup(`
            <b>${esc(u.name || "Rumah Sakit")}</b><br>
            ${verified ? "✓ Terverifikasi" : "⏳ Menunggu KYC"}<br>
            ${BLOOD_TYPES.filter(b => stock[b] != null && stock[b] !== "").map(b => `${b}:${stock[b]}`).join(" · ") || "Stok belum diatur"}
            ${role === "DONOR" ? `<br><a href="#" onclick="window.__routeToUid('${id}');return false;">Rute ke sini</a>` : ""}
          `));
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
      }
    });

    Object.entries(donors).forEach(([id, d]) => {
<<<<<<< HEAD
      if (!d || !d.lat || !d.lng) return;
      if (selectedBlood !== "ALL" && !BloodCompatibility.canDonateTo(d.bloodType, selectedBlood)) return;
      const m = L.marker([d.lat, d.lng], { icon: L.divIcon({ className: "donor-pin", html: "🩸", iconSize: [26, 26] }) })
        .addTo(markerLayer)
        .bindPopup(`
          <b>${esc(d.name || "Pendonor")}</b><br>
          Gol. ${esc(d.bloodType || "-")} · update ${d.updatedAt ? fmtAgo(d.updatedAt) : "-"}
          ${id !== uid ? `<br><a href="#/chat/${roomIdFor(uid, id)}">💬 Chat Pendonor</a>` : " (Anda)"}
        `);
      markerIndex["D_" + id] = m;
    });
  }

  function triggerRadar(center) {
    radarLayer.clearLayers();
    L.marker([center.lat, center.lng], {
      interactive: false,
      icon: L.divIcon({
        className: "radar-pulse-wrap",
        html: `<div class="radar-ring r1"></div><div class="radar-ring r2"></div><div class="radar-ring r3"></div><div class="radar-core"></div>`,
        iconSize: [240, 240],
        iconAnchor: [120, 120]
      })
    }).addTo(radarLayer);
  }

  function runScanArea() {
    const execScan = (center) => {
      triggerRadar(center);
      renderMarkers();
      const side = page.querySelector("#map-side");
      side.innerHTML = `<div class="card"><div class="card-inner center muted">📡 Memindai RS &amp; pendonor di sekitar…</div></div>`;

      setTimeout(() => {
        const users = latestRoot.Users || {};
        const donors = latestRoot.available_donors || {};
        const reqs = latestRoot.emergency_requests || {};
        const results = [];
        let hospTotal = 0, donorTotal = 0;

        Object.entries(users).forEach(([id, u]) => {
          if (u && u.role === "HOSPITAL" && u.lat && u.lng) {
            const dist = haversineKm(center.lat, center.lng, u.lat, u.lng);
            const activeReq = Object.values(reqs).find(r => r.hospitalId === id && r.status === "ACTIVE" && (selectedBlood === "ALL" || r.bloodType === selectedBlood));
            hospTotal++;
            results.push({ kind: "H", id, name: u.name || "Rumah Sakit", dist, lat: u.lat, lng: u.lng, badge: activeReq ? `🚨 Butuh ${activeReq.bloodType}` : "🏥 RS" });
          }
        });

        Object.entries(donors).forEach(([id, d]) => {
          if (!d || !d.lat || !d.lng || id === uid) return;
          if (selectedBlood !== "ALL" && !BloodCompatibility.canDonateTo(d.bloodType, selectedBlood)) return;
          const dist = haversineKm(center.lat, center.lng, d.lat, d.lng);
          donorTotal++;
          results.push({ kind: "D", id, name: d.name || "Pendonor", dist, lat: d.lat, lng: d.lng, badge: `🩸 ${d.bloodType || "-"}` });
        });

        results.sort((a, b) => a.dist - b.dist);
        const scanHtml = `
          <div class="card"><div class="card-inner">
            <div class="section-head" style="margin-top:0">
              <h4>📡 Hasil Radar (${results.length})</h4>
              <small class="muted">${hospTotal} RS · ${donorTotal} Pendonor</small>
            </div>
            ${results.length ? `<div class="feed">${results.map(r => `
              <div class="scan-res-item">
                <div>
                  <strong>${esc(r.name)}</strong> <span class="badge badge-info">${esc(r.badge)}</span>
                  <small class="muted" style="display:block">📍 ${r.dist.toFixed(1)} km</small>
                </div>
                <div class="action-row" style="margin-top:0">
                  <button type="button" class="btn btn-sm btn-ghost scan-focus" data-key="${r.kind}_${esc(r.id)}" data-lat="${r.lat}" data-lng="${r.lng}">Lihat</button>
                  ${role === "DONOR" && r.kind === "H" ? `<button type="button" class="btn btn-sm btn-outline scan-route" data-uid="${esc(r.id)}">🧭 Rute</button>` : ""}
                  ${r.id !== uid ? `<a class="btn btn-sm btn-primary" href="#/chat/${roomIdFor(uid, r.id)}">💬 Chat</a>` : ""}
                </div>
              </div>`).join("")}</div>` : `<div class="empty">Belum ada RS atau pendonor yang cocok di peta.</div>`}
          </div></div>`;

        side.dataset.scanHtml = scanHtml;
        side.innerHTML = scanHtml;

        side.querySelectorAll(".scan-focus").forEach(b => b.onclick = () => {
          map.setView([+b.dataset.lat, +b.dataset.lng], 15);
          const mk = markerIndex[b.dataset.key];
          if (mk) mk.openPopup();
        });
        side.querySelectorAll(".scan-route").forEach(b => b.onclick = () => drawRouteToHospital(b.dataset.uid, true));
      }, 650);
    };

    if (currentPos) return execScan(currentPos);
    getCurrentPosition().then(pos => {
      currentPos = pos;
      drawSelfMarker(pos);
      map.setView([pos.lat, pos.lng], 12);
      execScan(pos);
    }).catch(() => {
      const c = map.getCenter();
      updateGpsUi({ lat: c.lat, lng: c.lng }, false);
      execScan({ lat: c.lat, lng: c.lng });
    });
  }

  window.__routeToUid = (hospitalUid) => drawRouteToHospital(hospitalUid, true);

  page.querySelector("#btn-scan-area").onclick = runScanArea;
  page.querySelector("#btn-my-loc").onclick = () => {
    getCurrentPosition().then(pos => {
      currentPos = pos;
      drawSelfMarker(pos);
      map.setView([pos.lat, pos.lng], 14);
      if (role === "DONOR") pushDonorLocation(pos);
    }).catch(() => toast("Izin lokasi belum diaktifkan", "error"));
  };

  if (currentPos) drawSelfMarker(currentPos);
  else updateGpsUi({ lat: -6.2, lng: 106.8 }, false);

  if (navigator.geolocation) {
    const wid = navigator.geolocation.watchPosition(
      (p) => {
        currentPos = { lat: p.coords.latitude, lng: p.coords.longitude };
        drawSelfMarker(currentPos);
        if (role === "DONOR") pushDonorLocation(currentPos);
        if (activeDestHospitalUid && Date.now() - lastRouteUpdate > 15000) {
          lastRouteUpdate = Date.now();
          drawRouteToHospital(activeDestHospitalUid, false);
        }
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
    );
    addRouteCleanup(() => navigator.geolocation.clearWatch(wid));
  }

  let initialRouteDrawn = false;
  onValue(db.ref("/"), (snap) => {
    latestRoot = snap.val() || {};
    renderMarkers();
    if (activeDestHospitalUid && !initialRouteDrawn) {
      initialRouteDrawn = true;
      drawRouteToHospital(activeDestHospitalUid, true);
    }
  });
});

// ---------------------------------------------------------------- SIARAN RUMAH SAKIT (Broadcast Process)
registerRoute("hospital/requests", (view) => {
  const page = renderShell(view);
  const uid = App.user.uid;
  page.innerHTML = `
    <div class="section-head">
      <h3>🚨 Siaran &amp; Proses Donor</h3>
      <div class="action-row" style="margin-top:0">
        <a class="btn btn-sm btn-outline" href="#/hospital/scan">📷 Scan QR</a>
        <a class="btn btn-sm btn-primary" href="#/hospital/create">+ Buat Siaran</a>
      </div>
    </div>
    <div id="hr" class="feed"></div>`;
=======
      if (d.lat && d.lng) {
        markerLayer.addLayer(L.marker([d.lat, d.lng], { icon: L.divIcon({ className: "donor-pin", html: "🩸", iconSize: [26, 26] }) })
          .bindPopup(`<b>${esc(d.name || "Pendonor")}</b><br>Gol. ${esc(d.bloodType || "-")} · update ${d.updatedAt ? fmtAgo(d.updatedAt) : "-"}`));
      }
    });

    // fokus RS dari query ?hospital=
    if (focusHospital) {
      const h = users[focusHospital];
      if (h && h.lat) {
        map.setView([h.lat, h.lng], 14);
        getCurrentPosition().then(async pos => {
          const rt = await fetchRoute(pos.lat, pos.lng, h.lat, h.lng);
          if (routeLine) map.removeLayer(routeLine);
          routeLine = L.polyline(rt.coords, { color: "#D32F2F", weight: 4 }).addTo(map);
          map.fitBounds(routeLine.getBounds(), { padding: [40, 40] });
          page.querySelector("#map-side").innerHTML = `<div class="card"><div class="card-inner">
            <h4>🧭 Rute ke ${esc(h.name || "Rumah Sakit")}</h4>
            <p class="muted">Jarak tempuh <strong>${(rt.meters / 1000).toFixed(1)} km</strong> · estimasi <strong>${fmtEta(rt.seconds)}</strong></p>
          </div></div>`;
        }).catch(() => toast("Izinkan akses lokasi untuk menghitung rute", "error"));
      }
      focusHospital = null; // fokus hanya sekali
    }
  }
  refreshMap();

  // tombol lokasi saya
  page.querySelector("#mc-locate").onclick = () => {
    getCurrentPosition().then(pos => {
      map.setView([pos.lat, pos.lng], 15);
      L.circleMarker([pos.lat, pos.lng], { radius: 8, color: "#1976d2", fillOpacity: .8 })
        .addTo(map).bindPopup("📍 Anda di sini").openPopup();
      if (App.profile.role === "DONOR") {
        db.ref("available_donors/" + App.user.uid).update({
          name: App.profile.name, bloodType: App.profile.bloodType,
          lat: pos.lat, lng: pos.lng, updatedAt: Date.now(),
        });
      }
    }).catch(() => toast("Akses lokasi ditolak browser", "error"));
  };

  page.querySelector("#mc-reload").onclick = () => { refreshMap(); toast("Data peta dimuat ulang"); };

  // pindai QR RS (pendonor) — untuk menyelesaikan sesi donor
  const scanBtn = page.querySelector("#mc-scan");
  if (scanBtn) scanBtn.onclick = () => navigate("#/checkin");

  // real-time tracking: watchPosition → tulis available_donors + update marker
  let watcher = null;
  page.querySelector("#mc-live").onchange = (e) => {
    if (e.target.checked) {
      if (App.profile.role !== "DONOR") { toast("Tracking hanya untuk pendonor", "error"); e.target.checked = false; return; }
      if (!navigator.geolocation) return toast("Geolokasi tidak didukung", "error");
      watcher = navigator.geolocation.watchPosition(pos => {
        const lat = pos.coords.latitude, lng = pos.coords.longitude;
        db.ref("available_donors/" + App.user.uid).update({
          name: App.profile.name, bloodType: App.profile.bloodType,
          lat, lng, updatedAt: Date.now(),
        });
        refreshMap();
      }, () => toast("Gagal melacak lokasi", "error"), { enableHighAccuracy: true });
      toast("Tracking lokasi real-time aktif — marker Anda ikut bergerak", "success");
    } else if (watcher) {
      navigator.geolocation.clearWatch(watcher);
      watcher = null;
      toast("Tracking dihentikan");
    }
  };
  addRouteCleanup(() => { if (watcher) navigator.geolocation.clearWatch(watcher); });

  // live update data firebase (marker ikut bergerak saat ada perubahan)
  onValue(db.ref("available_donors"), () => {
    if (!page.querySelector("#mc-live")?.checked) refreshMap();
  });
});

// helper global untuk popup rute
window.__routeToUid = (hospitalUid) => {
  navigate(`#/map?hospital=${hospitalUid}`);
};

registerRoute("hospital/requests", (view) => {
  const page = renderShell(view);
  const uid = App.user.uid;
  page.innerHTML = `<div class="section-head"><h3>🚨 Semua Siaran Saya</h3></div><div id="hr" class="feed"></div>`;
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
  onValue(db.ref("emergency_requests").orderByChild("hospitalId").equalTo(uid), (snap) => {
    const reqs = snap.val() || {};
    const list = Object.entries(reqs).sort((a, b) => (b[1].timestamp || 0) - (a[1].timestamp || 0));
    page.querySelector("#hr").innerHTML = list.length ? list.map(([id, r]) => `
      <div class="req-card ${r.urgency}">
        <div class="req-top">
          <span class="blood-pill ${r.bloodType.replace("+","pos").replace("-","neg")}">${esc(r.bloodType)}</span>
          <span class="bags">${r.bagsNeeded} kantong</span>
        </div>
        <div class="req-main">
          <strong>${esc(r.message || "Permintaan")}</strong>
          <small class="muted">${fmtDate(r.timestamp)} ${fmtTime(r.timestamp)} · pendonor berjalan: ${r.donorOnWayCount || 0}</small>
          ${urgencyBadge(r.urgency)} ${statusBadge(r.status)}
        </div>
<<<<<<< HEAD
        <div class="action-row wrap">
          ${r.status === "ACTIVE" ? `<a class="btn btn-sm btn-primary" href="#/hospital/applicants/${id}">Kelola Pelamar</a>` : ""}
          ${r.status === "ACTIVE" ? `<a class="btn btn-sm btn-outline" href="#/hospital/scan">📷 Scan QR Pendonor</a>` : ""}
        </div>
      </div>`).join("") : `<div class="empty">Belum ada siaran. Tekan "+ Buat Siaran" untuk memulai.</div>`;
=======
        ${r.status === "ACTIVE" ? `<a class="btn btn-sm btn-primary" href="#/hospital/applicants/${id}">Kelola</a>` : ""}
      </div>`).join("") : `<div class="empty">Belum ada siaran.</div>`;
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
  });
});
