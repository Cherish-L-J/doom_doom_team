// Chat: daftar percakapan dan ruang chat dengan enkripsi AES-128-CBC
// (pesan pengguna terenkripsi; pesan otomatis RS plaintext — sama dengan aplikasi Android).

// ---------------------------------------------------------------- DAFTAR CHAT
registerRoute("chat", (view, params) => {
  if (params[0]) return renderChatRoom(view, params[0]);
  const page = renderShell(view);
  const uid = App.user.uid;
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
    });
    page.querySelector("#chat-list").innerHTML = mine.length ? mine
      .sort((a, b) => (b[1].lastTime || 0) - (a[1].lastTime || 0))
      .map(([id, c]) => {
        const partnerUid = id.split("_").find(p => p !== uid);
        const partner = users[partnerUid] || {};
        const role = partner.role === "HOSPITAL" ? "🏥" : partner.role === "ADMIN" ? "🛡️" : "🩸";
        const unread = c.unread && c.unread[uid] ? '<span class="dot"></span>' : "";
        return `
        <a class="chat-item" href="#/chat/${id}">
          <span class="avatar">${esc(initials(partner.name || partnerUid))}</span>
          <div class="chat-main">
            <strong>${role} ${esc(partner.name || c.hospitalName || c.donorName || "Pengguna")} ${unread}</strong>
            <small class="muted">${c.lastTime ? fmtAgo(c.lastTime) : ""}</small>
          </div>
          <span class="chat-preview" id="prev-${id.replace(/[^\w]/g, "")}"></span>
        </a>`;
      }).join("")
      : `<div class="empty">Belum ada percakapan. ${role === "ADMIN" ? "Gunakan tombol Chat Baru untuk memulai." : "Chat dimulai otomatis saat Anda terlibat proses donasi, atau dari kartu siaran di beranda."}</div>`;

    // dekripsi preview lastMessage
    mine.forEach(([id, c]) => {
      if (c.lastMessage) {
        ChatCrypto.decrypt(c.lastMessage, id).then(txt => {
          const el = page.querySelector(`#prev-${id.replace(/[^\w]/g, "")}`);
          if (el) el.textContent = txt.slice(0, 40);
        });
      }
    });
  });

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
function renderChatRoom(view, roomIdParam) {
  const page = renderShell(view);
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

  let lastKey = 0; // kunci terakhir yang dirender

  page.innerHTML = `
    <div class="chat-room">
      <div class="chat-head" id="chat-head"><span class="muted">Memuat…</span></div>
      <div class="chat-body" id="chat-body"></div>
      <form class="chat-foot" id="chat-form">
        <input class="input" id="msg-input" placeholder="Tulis pesan terenkripsi..." autocomplete="off">
        <button class="btn btn-primary btn-round" type="submit">➤</button>
      </form>
    </div>`;

  const bodyEl = page.querySelector("#chat-body");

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
      if (m.text && !m.senderRole) {
        // semua pesan user (milik sendiri maupun lawan bicara) terenkripsi;
        // pesan otomatis RS (senderRole=HOSPITAL) tetap plaintext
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
      const updates = { lastMessage: cipher, lastTime: now, ["unread/" + partnerUid]: true };
      if (App.profile.role === "HOSPITAL") { updates.hospitalId = uid; updates.donorId = partnerUid; }
      else if (App.profile.role === "DONOR") { updates.donorId = uid; updates.hospitalId = partnerUid; }
      await db.ref("chats/" + roomId).update(updates);
    } catch (err) {
      toast("Gagal mengirim: " + err.message, "error");
    }
  };
}

registerRoute("chatroom", (view, params) => renderChatRoom(view, params[0]));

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
      }
    });

    Object.entries(donors).forEach(([id, d]) => {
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
        ${r.status === "ACTIVE" ? `<a class="btn btn-sm btn-primary" href="#/hospital/applicants/${id}">Kelola</a>` : ""}
      </div>`).join("") : `<div class="empty">Belum ada siaran.</div>`;
  });
});
