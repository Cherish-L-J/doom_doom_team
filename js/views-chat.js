// Chat: daftar percakapan dan ruang chat dengan enkripsi AES-128-CBC
// (pesan pengguna terenkripsi; pesan otomatis RS plaintext — sama dengan aplikasi Android).

// ---------------------------------------------------------------- DAFTAR CHAT
registerRoute("chat", (view, params) => {
  if (params[0]) return renderChatRoom(view, params[0]);
  const page = renderShell(view);
  const uid = App.user.uid;
  page.innerHTML = `
    <div class="section-head"><h3>💬 Percakapan</h3></div>
    <div id="chat-list" class="feed"></div>`;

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
      : `<div class="empty">Belum ada percakapan. Chat dimulai otomatis saat Anda terlibat proses donasi.</div>`;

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
});

// ---------------------------------------------------------------- RUANG CHAT
function renderChatRoom(view, roomIdParam) {
  const page = renderShell(view);
  const uid = App.user.uid;
  const roomId = roomIdParam;
  const partnerUid = roomId.split("_").find(p => p !== uid);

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
      const mine = m.senderId === uid;
      html.push(`
        <div class="msg ${mine ? "mine" : ""} ${m.senderRole === "HOSPITAL" ? "auto" : ""}">
          <div class="bubble">
            ${m.senderRole === "HOSPITAL" ? '<small class="sys-tag">PESAN OTOMATIS RS</small>' : ""}
            ${esc(text || "")}
            <small class="msg-meta">${m.timeStr || fmtTime(m.timestamp || +k)}${m.edited ? " · diedit" : ""}</small>
          </div>
        </div>`);
    }
    bodyEl.innerHTML = html.join("");
    bodyEl.scrollTop = bodyEl.scrollHeight;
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
      });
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
    <div class="map-controls" id="map-filter"></div>
    <div id="map" class="map-box"></div>
    <div id="map-side"></div>`;

  const map = L.map(page.querySelector("#map")).setView([-6.2, 106.8], 11);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(map);

  let routeLine = null;

  onValue(db.ref("/"), (snap) => {
    const root = snap.val() || {};
    const users = root.Users || {};
    const donors = root.available_donors || {};
    const me = App.profile;

    // marker RS
    Object.entries(users).forEach(([id, u]) => {
      if (u.role === "HOSPITAL" && u.lat && u.lng) {
        const verified = String(u.isVerified).toLowerCase() === "true";
        const stock = u.stock || {};
        L.marker([u.lat, u.lng], { icon: L.divIcon({ className: "hosp-pin", html: "🏥", iconSize: [30, 30] }) })
          .addTo(map)
          .bindPopup(`
            <b>${esc(u.name || "Rumah Sakit")}</b><br>
            ${verified ? "✓ Terverifikasi" : "⏳ Menunggu KYC"}<br>
            ${BLOOD_TYPES.filter(b => stock[b]).map(b => `${b}:${stock[b]}`).join(" · ") || "Stok belum diatur"}
            ${role === "DONOR" ? `<br><a href="#" onclick="window.__routeToUid('${id}');return false;">Rute ke sini</a>` : ""}
          `);
      }
    });

    // marker pendonor aktif
    Object.entries(donors).forEach(([id, d]) => {
      if (d.lat && d.lng) {
        L.marker([d.lat, d.lng], { icon: L.divIcon({ className: "donor-pin", html: `🩸`, iconSize: [26, 26] }) })
          .addTo(map).bindPopup(`<b>${esc(d.name || "Pendonor")}</b><br>Gol. ${esc(d.bloodType || "-")} · update ${d.updatedAt ? fmtAgo(d.updatedAt) : "-"}`);
      }
    });

    // fokus RS dari query ?hospital=
    if (query && query.hospital) {
      const h = users[query.hospital];
      if (h && h.lat) {
        map.setView([h.lat, h.lng], 14);
        getCurrentPosition().then(async pos => {
          const rt = await fetchRoute(pos.lat, pos.lng, h.lat, h.lng);
          if (routeLine) map.removeLayer(routeLine);
          routeLine = L.polyline(rt.coords, { color: "#D32F2F", weight: 4 }).addTo(map);
          map.fitBounds(routeLine.getBounds(), { padding: [40, 40] });
          const side = page.querySelector("#map-side");
          side.innerHTML = `<div class="card"><div class="card-inner">
            <h4>🧭 Rute ke ${esc(h.name || "Rumah Sakit")}</h4>
            <p class="muted">Jarak tempuh <strong>${(rt.meters / 1000).toFixed(1)} km</strong> · estimasi <strong>${fmtEta(rt.seconds)}</strong></p>
          </div></div>`;
        }).catch(() => toast("Izinkan akses lokasi untuk menghitung rute", "error"));
      }
    }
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
