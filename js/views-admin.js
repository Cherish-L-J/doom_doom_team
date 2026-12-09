<<<<<<< HEAD
// Halaman admin: beranda monitoring & broadcast, tinjauan KYC terpisah, dan peta radar cakupan.

function shareOrCopyText(text, okMsg = "Teks disalin ke clipboard") {
  if (navigator.share) {
    navigator.share({ text }).catch(() => {
      navigator.clipboard?.writeText(text).then(() => toast(okMsg, "success")).catch(() => {});
    });
  } else if (navigator.clipboard) {
    navigator.clipboard.writeText(text).then(() => toast(okMsg, "success")).catch(() => toast(okMsg));
  } else {
    toast(text);
  }
}

// ---------------------------------------------------------------- BERANDA ADMIN
registerRoute("admin", (view) => {
  const page = renderShell(view);
  const myUid = App.user.uid;

  page.innerHTML = `
    <section class="admin-hero">
      <div class="admin-hero-top">
        <div>
          <div class="admin-title-row">
            <h2>Halo, Admin</h2>
            <span class="badge-admin">ADMIN</span>
          </div>
          <p class="muted">Panel Monitoring &amp; Siaran Broadcast</p>
        </div>
      </div>
      <div class="stat-cards" id="adm-stats"></div>
    </section>

    <section class="card kyc-banner" id="adm-kyc-banner"></section>

    <section>
      <div class="section-head">
        <h3>🚨 Permintaan Darurat Aktif</h3>
        <span class="muted small" id="adm-req-count"></span>
      </div>
      <div id="adm-reqs" class="feed"></div>
    </section>

    <section>
      <div class="section-head">
        <h3>🏥 Permintaan Stok Darah Biasa</h3>
        <span class="muted small" id="adm-nb-count"></span>
      </div>
      <div id="adm-nb" class="feed"></div>
    </section>`;

  // Timer berjalan tiap detik untuk permintaan darurat
  const timerInt = setInterval(() => {
    page.querySelectorAll("[data-elapsed-ts]").forEach(el => {
      const ts = Number(el.dataset.elapsedTs);
      if (ts) el.textContent = fmtElapsed(ts);
    });
  }, 1000);
  addRouteCleanup(() => clearInterval(timerInt));

=======
// Halaman admin: beranda (statistik + siaran + KYC inline), peta cakupan + scan pendonor.

// ---------------------------------------------------------------- BERANDA ADMIN (termasuk KYC)
registerRoute("admin", (view, params, query) => {
  const page = renderShell(view);
  const filter = (query && query.filter) || "ALL";
  page.innerHTML = `
    <section class="hero-mini">
      <h2>Dashboard Admin 🛡️</h2>
      <p>Verifikasi KYC, pantau siaran darurat aktif, dan cakupan pendonor.</p>
    </section>
    <div class="stat-cards" id="adm-stats"></div>
    <section>
      <div class="section-head"><h3>🚨 Siaran Darurat Aktif</h3></div>
      <div id="adm-reqs" class="feed"></div>
    </section>
    <section>
      <div class="section-head"><h3>🏥 Siaran Rutin (Stok Menipis)</h3></div>
      <div id="adm-nb" class="grid2-cards"></div>
    </section>
    <section>
      <div class="section-head"><h3>🪪 Verifikasi KYC Pengguna</h3>
        <a class="btn btn-sm btn-ghost" href="#/admin/kyc">Buka halaman penuh →</a></div>
      <div class="chip-row filter-row" id="kyc-filter"></div>
      <div id="kyc-list" class="feed"></div>
    </section>`;

>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
  onValue(db.ref("/"), (snap) => {
    const root = snap.val() || {};
    const users = root.Users || {};

<<<<<<< HEAD
    let pendingDonor = 0, pendingHosp = 0, donorCount = 0, hospCount = 0;
    Object.values(users).forEach(u => {
      if (!u) return;
      if (u.role === "DONOR") {
        donorCount++;
        if (String(u.isVerified).toLowerCase() === "false") pendingDonor++;
      } else if (u.role === "HOSPITAL") {
        hospCount++;
        if (String(u.isVerified).toLowerCase() === "false") pendingHosp++;
      }
    });
    const pendingKyc = pendingDonor + pendingHosp;

    const reqs = Object.entries(root.emergency_requests || {})
      .filter(([, r]) => r && r.status === "ACTIVE")
      .sort((a, b) => (a[1].urgencyLevel || 3) - (b[1].urgencyLevel || 3) || (b[1].timestamp || 0) - (a[1].timestamp || 0));

    const nb = Object.entries(root.normal_broadcasts || {})
      .filter(([, b]) => b && b.status === "ACTIVE");
=======
    let pendingKyc = 0, donorCount = 0, hospCount = 0;
    Object.values(users).forEach(u => {
      if (u.role === "DONOR") donorCount++;
      if (u.role === "HOSPITAL") hospCount++;
      if (u.role !== "ADMIN" && String(u.isVerified).toLowerCase() !== "true") pendingKyc++;
    });
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575

    page.querySelector("#adm-stats").innerHTML = `
      <div class="stat-card"><small>Pendonor</small><strong>${donorCount}</strong></div>
      <div class="stat-card"><small>Rumah Sakit</small><strong>${hospCount}</strong></div>
<<<<<<< HEAD
      <div class="stat-card ${pendingKyc ? "warn" : ""}"><small>Antrean KYC</small><strong>${pendingKyc}</strong></div>
      <div class="stat-card"><small>Siaran Aktif</small><strong>${reqs.length}</strong></div>`;

    page.querySelector("#adm-kyc-banner").innerHTML = `
      <div class="card-inner kyc-banner-inner">
        <div class="kyc-banner-info">
          <div class="kyc-banner-icon">🪪</div>
          <div>
            <strong>Antrean Verifikasi KYC</strong>
            <p class="muted small">${pendingKyc > 0
              ? `<strong>${pendingKyc} akun</strong> menunggu peninjauan (${pendingDonor} pendonor, ${pendingHosp} RS).`
              : "Semua antrean KYC sudah ditinjau."}</p>
          </div>
        </div>
        <a class="btn btn-primary btn-block" href="#/admin/kyc">Tinjau KYC ${pendingKyc > 0 ? `(${pendingKyc})` : ""}</a>
      </div>`;

    page.querySelector("#adm-req-count").textContent = reqs.length ? `${reqs.length} aktif` : "";
    page.querySelector("#adm-reqs").innerHTML = reqs.length ? reqs.map(([id, r]) => {
      const urgLabel = r.urgency === "HIGH" ? "SANGAT URGENT" : r.urgency === "MID" ? "URGENT BIASA" : "KEBUTUHAN BIASA";
      const shareText = `🚨 DARURAT DONOR DARAH [${urgLabel}]\nGolongan: ${r.bloodType} (${r.bagsNeeded} kantong)\nRS: ${r.hospitalName || "-"}\nLokasi: ${r.locationLabel || "-"}${r.message ? `\nCatatan: ${r.message}` : ""}\nSegera bantu lewat aplikasi Donor Darah & Obat Langka.`;
      return `
      <div class="req-card ${r.urgency}">
        <div class="req-top">
          <div class="req-top-left">
            ${urgencyBadge(r.urgency)}
            <span class="timer-pill">⏱ <span data-elapsed-ts="${r.timestamp || 0}">${r.timestamp ? fmtElapsed(r.timestamp) : "00:00:00"}</span></span>
          </div>
          <span class="blood-pill ${String(r.bloodType).replace("+", "pos").replace("-", "neg")}">${esc(r.bloodType)}</span>
        </div>
        <div class="req-main">
          <strong>${esc(r.hospitalName || "Rumah Sakit")} · <span class="bags">${r.bagsNeeded} kantong</span></strong>
          <small class="muted">📍 ${esc(r.locationLabel || "-")}</small>
          ${r.message ? `<p class="req-msg">${esc(r.message)}</p>` : ""}
        </div>
        <div class="broadcast-actions">
          <button type="button" class="btn btn-primary btn-block share-emergency-btn" data-text="${esc(shareText)}">📢 Bagikan Broadcast</button>
          ${r.hospitalId ? `<a class="btn btn-outline btn-sm" href="#/chat/${roomIdFor(myUid, r.hospitalId)}">💬 Chat RS</a>` : ""}
        </div>
      </div>`;
    }).join("") : `<div class="empty">Tidak ada permintaan darurat aktif saat ini.</div>`;

    page.querySelectorAll(".share-emergency-btn").forEach(btn => {
      btn.onclick = () => shareOrCopyText(btn.dataset.text, "Format broadcast darurat disalin ke clipboard");
    });

    page.querySelector("#adm-nb-count").textContent = nb.length ? `${nb.length} RS` : "";
    page.querySelector("#adm-nb").innerHTML = nb.length ? nb.map(([id, b]) => {
      const hospId = b.hospitalId || id;
      const needed = BLOOD_TYPES.filter(t => (b.needs || {})[t]);
      const stockText = `🏥 INFO STOK DARAH RUTIN\nRS: ${b.hospitalName || "-"}\nLokasi: ${b.locationLabel || "-"}\nGolongan dibutuhkan: ${needed.join(", ") || "-"}\nMari donor melalui aplikasi Donor Darah & Obat Langka.`;
      return `
      <div class="card nb-card">
        <div class="card-inner">
          <div class="nb-head">
            <div>
              <strong>${esc(b.hospitalName || "Rumah Sakit")}</strong>
              <small class="muted">📍 ${esc(b.locationLabel || "-")}</small>
            </div>
            <span class="badge badge-low">Stok Rutin</span>
          </div>
          <div class="chip-row">${needed.map(t => `<span class="blood-pill sm ${t.replace("+", "pos").replace("-", "neg")}">${t}</span>`).join("")}</div>
          <div class="broadcast-actions">
            <button type="button" class="btn btn-outline btn-block share-stock-btn" data-text="${esc(stockText)}">📤 Bagikan Info Stok</button>
            <a class="btn btn-ghost btn-sm" href="#/chat/${roomIdFor(myUid, hospId)}">💬 Chat RS</a>
          </div>
        </div>
      </div>`;
    }).join("") : `<div class="empty">Tidak ada permintaan stok darah biasa aktif.</div>`;

    page.querySelectorAll(".share-stock-btn").forEach(btn => {
      btn.onclick = () => shareOrCopyText(btn.dataset.text, "Info stok darah disalin ke clipboard");
    });
  });
});

// ---------------------------------------------------------------- TINJAUAN KYC ADMIN
registerRoute("admin/kyc", (view, params, query) => {
  const page = renderShell(view);
  const myUid = App.user.uid;
  let filter = (query && query.filter) || "PENDING";
  let searchQ = "";
  let latestUsers = {};

  page.innerHTML = `
    <div class="section-head" style="margin-top:4px">
      <div style="display:flex;align-items:center;gap:8px">
        <a class="btn btn-ghost btn-sm" href="#/admin">‹ Beranda</a>
        <h3 style="margin:0">🪪 Verifikasi KYC</h3>
      </div>
      <span class="muted small" id="kyc-count"></span>
    </div>
    <div class="chip-row filter-row" id="kyc-tabs"></div>
    <input class="input" id="kyc-search" placeholder="Cari nama, email, kota, atau nomor izin..." style="margin-bottom:12px">
    <div id="kyc-list" class="feed"></div>`;

  function renderTabs() {
    const tabs = [
      { id: "PENDING", label: "Menunggu" },
      { id: "VERIFIED", label: "Terverifikasi" },
      { id: "ALL", label: "Semua" },
    ];
    page.querySelector("#kyc-tabs").innerHTML = tabs.map(t =>
      `<button type="button" class="chip ${filter === t.id ? "chip-active" : ""}" data-f="${t.id}">${t.label}</button>`
    ).join("");
    page.querySelectorAll("#kyc-tabs .chip").forEach(btn => {
      btn.onclick = () => { filter = btn.dataset.f; renderTabs(); renderList(); };
    });
  }

  function renderList() {
    let items = Object.entries(latestUsers).filter(([, u]) => u && u.role !== "ADMIN");
    if (filter === "PENDING") items = items.filter(([, u]) => String(u.isVerified).toLowerCase() === "false");
    if (filter === "VERIFIED") items = items.filter(([, u]) => String(u.isVerified).toLowerCase() === "true");

    if (searchQ) {
      const ql = searchQ.toLowerCase();
      items = items.filter(([, u]) =>
        (u.name || "").toLowerCase().includes(ql) ||
        (u.email || "").toLowerCase().includes(ql) ||
        (u.addressCity || "").toLowerCase().includes(ql) ||
        (u.licenseNumber || "").toLowerCase().includes(ql)
      );
    }

    items.sort((a, b) => {
      const order = (u) => {
        const s = String(u.isVerified).toLowerCase();
        return s === "false" ? 0 : s === "rejected" ? 1 : 2;
      };
      return order(a[1]) - order(b[1]);
    });

    page.querySelector("#kyc-count").textContent = `${items.length} akun`;
    page.querySelector("#kyc-list").innerHTML = items.length ? items.map(([uid, u]) => {
      const state = String(u.isVerified).toLowerCase();
      const isHosp = u.role === "HOSPITAL";
      const photo = isHosp ? u.licensePhotoBase64 : u.ktpPhotoBase64;
      const selfie = !isHosp ? u.selfiePhotoBase64 : null;
      return `
      <div class="req-card kyc ${state}">
        <div class="kyc-head">
          <div class="avatar big">${esc(initials(u.name))}</div>
          <div class="kyc-info">
            <strong>${esc(u.name || "-")} ${isHosp ? "🏥" : "🩸"}</strong>
            <small class="muted">${esc(u.email || "")} · ${esc(u.phone || "-")}</small>
            <small class="muted">${esc([u.addressStreet, u.addressDistrict, u.addressCity].filter(Boolean).join(", ") || "-")}</small>
            ${!isHosp ? `<small class="muted">Gol. ${esc(u.bloodType || "-")} · ${esc(u.birthPlace || "")}, ${esc(u.birthDate || "")}</small>` : ""}
            ${isHosp ? `<small class="muted">No. Izin RS: ${esc(u.licenseNumber || "-")}</small>` : ""}
            ${state === "rejected" ? `<small class="danger-text">Alasan: ${esc(u.rejectionReason || u.verificationNote || "-")}</small>` : ""}
            ${state === "true" ? '<span class="badge badge-ok">✓ Terverifikasi</span>' : state === "rejected" ? '<span class="badge badge-urgent">✕ Ditolak</span>' : '<span class="badge badge-mid">⏳ Menunggu</span>'}
          </div>
        </div>
        <div class="doc-row">
          ${photo ? `<img src="data:image/jpeg;base64,${photo}" class="doc-img" onclick="this.classList.toggle('zoom')" title="${isHosp ? "Izin RS" : "KTP"}">` : `<span class="muted small">Dokumen utama belum ada</span>`}
          ${selfie ? `<img src="data:image/jpeg;base64,${selfie}" class="doc-img" onclick="this.classList.toggle('zoom')" title="Selfie">` : ""}
        </div>
        <div class="action-row wrap">
          ${state !== "true" ? `<button class="btn btn-sm btn-primary" data-approve="${uid}">✓ Setujui KYC</button>` : ""}
          ${state !== "rejected" ? `<button class="btn btn-sm btn-danger" data-reject="${uid}">✕ Tolak / Revisi</button>` : ""}
          <a class="btn btn-sm btn-outline" href="#/chat/${roomIdFor(myUid, uid)}">💬 Mulai Chat</a>
        </div>
      </div>`;
    }).join("") : `<div class="empty">Tidak ada akun pada tab ini.</div>`;

    page.querySelectorAll("[data-approve]").forEach(b => b.onclick = async () => {
      await db.ref("Users/" + b.dataset.approve).update({ isVerified: "true", rejectionReason: "" });
      toast("KYC disetujui.", "success");
    });
    page.querySelectorAll("[data-reject]").forEach(b => b.onclick = async () => {
      const reason = await promptDialog("Tolak / Revisi KYC", "Masukkan alasan penolakan atau catatan revisi untuk pengguna:", "Foto dokumen kurang jelas, mohon unggah ulang");
      if (!reason) return;
      await db.ref("Users/" + b.dataset.reject).update({ isVerified: "rejected", rejectionReason: reason });
      toast("KYC ditolak / diminta revisi.", "error");
    });
  }

  renderTabs();
  page.querySelector("#kyc-search").addEventListener("input", (e) => {
    searchQ = e.target.value;
    renderList();
  });

  onValue(db.ref("Users"), (snap) => {
    latestUsers = snap.val() || {};
    renderList();
  });
});

// ---------------------------------------------------------------- PETA ADMIN (Radar Semua Jarak)
registerRoute("admin/map", (view) => {
  const page = renderShell(view);
  const myUid = App.user.uid;

  page.innerHTML = `
    <div class="section-head" style="margin-top:4px">
      <h3>🗺️ Peta &amp; Radar Cakupan</h3>
      <small class="muted">Pantau semua RS &amp; pendonor</small>
    </div>

    <div class="card loc-status-card">
      <div class="card-inner loc-status-inner">
        <div class="loc-status-text">
          <span class="loc-dot" id="adm-gps-dot"></span>
          <small id="adm-gps-status">Mendeteksi lokasi GPS…</small>
        </div>
        <button type="button" class="btn btn-sm btn-outline" id="adm-loc-btn">📍 Lokasi Saya</button>
      </div>
    </div>

    <div id="map" class="map-box tall"></div>

    <div class="card" style="margin-top:12px">
      <div class="card-inner">
        <label class="field"><span>Filter Golongan Darah</span>
          <div class="chip-row blood-filter-row" id="adm-blood-chips"></div>
        </label>
        <button type="button" class="btn btn-primary btn-block" id="adm-scan-btn">📡 Pindai RS &amp; Pendonor Sekitar</button>
      </div>
    </div>

    <div id="adm-map-results" class="map-side"></div>`;

  const map = L.map(page.querySelector("#map")).setView([-6.2, 106.8], 11);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "&copy; OpenStreetMap" }).addTo(map);
  const layerGroup = L.layerGroup().addTo(map);
  const radarLayer = L.layerGroup().addTo(map);

  let latestRoot = {};
  let markerIndex = {};
  let selectedBlood = "ALL";
  let scanCenter = { lat: -6.2, lng: 106.8 };
  let gpsDetected = false;

  function renderBloodChips() {
    const opts = ["ALL", ...BLOOD_TYPES];
    page.querySelector("#adm-blood-chips").innerHTML = opts.map(b =>
      `<button type="button" class="chip ${selectedBlood === b ? "chip-active" : ""}" data-b="${b}">${b === "ALL" ? "Semua" : b}</button>`
    ).join("");
    page.querySelectorAll("#adm-blood-chips .chip").forEach(btn => {
      btn.onclick = () => {
        selectedBlood = btn.dataset.b;
        renderBloodChips();
        refreshMarkers();
      };
    });
  }
  renderBloodChips();

  function updateGpsStatus(pos, isRealGps) {
    scanCenter = pos;
    gpsDetected = isRealGps;
    const dot = page.querySelector("#adm-gps-dot");
    const txt = page.querySelector("#adm-gps-status");
    if (dot) dot.className = `loc-dot ${isRealGps ? "on" : ""}`;
    if (txt) txt.textContent = isRealGps
      ? `Lokasi terdeteksi (${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)})`
      : `Pusat peta (${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)}) — ketuk peta atau Lokasi Saya`;
  }

  getCurrentPosition().then(pos => {
    updateGpsStatus(pos, true);
    map.setView([pos.lat, pos.lng], 12);
  }).catch(() => updateGpsStatus(scanCenter, false));

  page.querySelector("#adm-loc-btn").onclick = () => {
    getCurrentPosition().then(pos => {
      updateGpsStatus(pos, true);
      map.setView([pos.lat, pos.lng], 13);
    }).catch(() => toast("Izin lokasi GPS belum aktif di browser", "error"));
  };

  map.on("click", (e) => {
    updateGpsStatus({ lat: e.latlng.lat, lng: e.latlng.lng }, false);
    runRadarScan();
  });

  function refreshMarkers() {
    const users = latestRoot.Users || {};
    const donors = latestRoot.available_donors || {};
    const reqs = latestRoot.emergency_requests || {};
    layerGroup.clearLayers();
    markerIndex = {};

    Object.entries(users).forEach(([id, u]) => {
      if (u && u.role === "HOSPITAL" && u.lat && u.lng) {
        const stockText = selectedBlood === "ALL"
          ? (BLOOD_TYPES.filter(b => (u.stock || {})[b]).map(b => `${b}:${u.stock[b]}`).join(" · ") || "Stok belum diatur")
          : `Stok ${selectedBlood}: ${((u.stock || {})[selectedBlood]) || 0} kantong`;
        const mk = L.marker([u.lat, u.lng], { icon: L.divIcon({ className: "hosp-pin", html: "🏥", iconSize: [30, 30] }) })
          .addTo(layerGroup)
          .bindPopup(`<b>${esc(u.name || "RS")}</b><br>${stockText}<br><a href="#/chat/${roomIdFor(myUid, id)}">💬 Mulai Chat</a>`);
        markerIndex["H_" + id] = mk;
      }
    });

    Object.entries(donors).forEach(([id, d]) => {
      if (d && d.lat && d.lng && (selectedBlood === "ALL" || BloodCompatibility.canDonateTo(d.bloodType, selectedBlood))) {
        const mk = L.marker([d.lat, d.lng], { icon: L.divIcon({ className: "donor-pin", html: "🩸", iconSize: [26, 26] }) })
          .addTo(layerGroup)
          .bindPopup(`<b>${esc(d.name || "Pendonor")}</b><br>Gol. ${esc(d.bloodType || "-")}<br><a href="#/chat/${roomIdFor(myUid, id)}">💬 Mulai Chat</a>`);
        markerIndex["D_" + id] = mk;
      }
    });

    Object.entries(reqs).forEach(([reqId, r]) => {
      if (!r || r.status !== "ACTIVE") return;
      if (selectedBlood !== "ALL" && r.bloodType !== selectedBlood) return;
      const hosp = users[r.hospitalId] || {};
      const lat = r.lat || hosp.lat, lng = r.lng || hosp.lng;
      if (!lat || !lng) return;
      const mk = L.marker([lat + 0.0006, lng + 0.0006], { icon: L.divIcon({ className: "donor-pin", html: "🚨", iconSize: [26, 26] }) })
        .addTo(layerGroup)
        .bindPopup(`<b>🚨 ${esc(r.bloodType)} (${r.bagsNeeded} ktg)</b><br>${esc(r.hospitalName || "RS")}<br><a href="#/chat/${roomIdFor(myUid, r.hospitalId)}">💬 Chat RS</a>`);
      markerIndex["R_" + reqId] = mk;
    });
  }

  function triggerRadarAnimation(center) {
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

  function runRadarScan() {
    const center = gpsDetected ? scanCenter : { lat: map.getCenter().lat, lng: map.getCenter().lng };
    triggerRadarAnimation(center);
    refreshMarkers();

    const resEl = page.querySelector("#adm-map-results");
    resEl.innerHTML = `<div class="card"><div class="card-inner center muted">📡 Memindai RS &amp; pendonor di semua jarak…</div></div>`;

    setTimeout(() => {
      const users = latestRoot.Users || {};
      const donors = latestRoot.available_donors || {};
      const reqs = latestRoot.emergency_requests || {};
      const foundHosp = [], foundDonors = [], foundReqs = [];

      Object.entries(users).forEach(([id, u]) => {
        if (u && u.role === "HOSPITAL" && u.lat && u.lng) {
          const dist = haversineKm(center.lat, center.lng, u.lat, u.lng);
          foundHosp.push({ key: "H_" + id, chatUid: id, name: u.name || "Rumah Sakit", tag: "🏥 RS", dist, lat: u.lat, lng: u.lng });
        }
      });

      Object.entries(donors).forEach(([id, d]) => {
        if (d && d.lat && d.lng && (selectedBlood === "ALL" || BloodCompatibility.canDonateTo(d.bloodType, selectedBlood))) {
          const dist = haversineKm(center.lat, center.lng, d.lat, d.lng);
          foundDonors.push({ key: "D_" + id, chatUid: id, name: d.name || "Pendonor", tag: `🩸 ${d.bloodType || "-"}`, dist, lat: d.lat, lng: d.lng });
        }
      });

      Object.entries(reqs).forEach(([reqId, r]) => {
        if (!r || r.status !== "ACTIVE") return;
        if (selectedBlood !== "ALL" && r.bloodType !== selectedBlood) return;
        const hosp = users[r.hospitalId] || {};
        const lat = r.lat || hosp.lat, lng = r.lng || hosp.lng;
        if (!lat || !lng) return;
        const dist = haversineKm(center.lat, center.lng, lat, lng);
        foundReqs.push({ key: "R_" + reqId, chatUid: r.hospitalId, name: `${r.hospitalName || "RS"} (${r.bloodType})`, tag: `🚨 ${r.bagsNeeded} ktg`, dist, lat, lng });
      });

      const all = [...foundReqs, ...foundHosp, ...foundDonors].sort((a, b) => a.dist - b.dist);
      resEl.innerHTML = `
        <div class="card"><div class="card-inner">
          <div class="section-head" style="margin-top:0">
            <h4>📡 Hasil Radar (${all.length})</h4>
            <small class="muted">${foundHosp.length} RS · ${foundDonors.length} Pendonor · ${foundReqs.length} Darurat</small>
          </div>
          ${all.length ? `<div class="feed">${all.map(f => `
            <div class="scan-res-item">
              <div>
                <strong>${esc(f.name)}</strong> <span class="badge badge-info">${esc(f.tag)}</span>
                <small class="muted" style="display:block">📍 ${f.dist.toFixed(1)} km</small>
              </div>
              <div class="action-row" style="margin-top:0">
                <button type="button" class="btn btn-sm btn-ghost adm-focus" data-key="${esc(f.key)}" data-lat="${f.lat}" data-lng="${f.lng}">Lihat</button>
                ${f.chatUid ? `<a class="btn btn-sm btn-primary" href="#/chat/${roomIdFor(myUid, f.chatUid)}">💬 Chat</a>` : ""}
              </div>
            </div>`).join("")}</div>` : `<div class="empty">Belum ada RS atau pendonor yang cocok dengan filter ini.</div>`}
        </div></div>`;

      resEl.querySelectorAll(".adm-focus").forEach(b => b.onclick = () => {
        map.setView([+b.dataset.lat, +b.dataset.lng], 15);
        const mk = markerIndex[b.dataset.key];
        if (mk) mk.openPopup();
      });
    }, 650);
  }

  page.querySelector("#adm-scan-btn").onclick = runRadarScan;

  onValue(db.ref("/"), (snap) => {
    latestRoot = snap.val() || {};
    refreshMarkers();
  });
=======
      <a class="stat-card warn" href="#/admin/kyc?filter=PENDING"><small>Menunggu KYC</small><strong>${pendingKyc} →</strong></a>
      <div class="stat-card"><small>Siaran Aktif</small><strong>${Object.values(root.emergency_requests || {}).filter(r => r.status === "ACTIVE").length}</strong></div>
      <div class="stat-card"><small>Chat Aktif</small><strong>${Object.keys(root.chats || {}).length}</strong></div>`;

    const reqs = Object.entries(root.emergency_requests || {}).filter(([, r]) => r.status === "ACTIVE")
      .sort((a, b) => (a[1].urgencyLevel || 3) - (b[1].urgencyLevel || 3));
    page.querySelector("#adm-reqs").innerHTML = reqs.length ? reqs.map(([id, r]) => `
      <div class="req-card ${r.urgency}">
        <div class="req-top">
          <span class="blood-pill ${r.bloodType.replace("+","pos").replace("-","neg")}">${esc(r.bloodType)}</span>
          <span class="bags">${r.bagsNeeded} kantong</span>
        </div>
        <div class="req-main">
          <strong>${esc(r.hospitalName)}</strong>
          <small class="muted">${esc(r.locationLabel || "")} · ${fmtAgo(r.timestamp)}</small>
          ${urgencyBadge(r.urgency)}
          <button class="btn btn-sm btn-outline share-btn" data-text="🚨 DIBUTUHKAN ${esc(r.bloodType)} — ${esc(r.hospitalName)} (${r.bagsNeeded} kantong). ${esc(r.urgencyLabel)}. Aplikasi Donor Darah & Obat Langka.">Bagikan</button>
        </div>
      </div>`).join("") : `<div class="empty">Tidak ada siaran darurat aktif.</div>`;

    page.querySelectorAll(".share-btn").forEach(btn => btn.onclick = () => {
      if (navigator.share) navigator.share({ text: btn.dataset.text }).catch(() => {});
      else { navigator.clipboard.writeText(btn.dataset.text); toast("Teks siaran disalin ke clipboard"); }
    });

    const nb = Object.entries(root.normal_broadcasts || {}).filter(([, b]) => b.status === "ACTIVE");
    page.querySelector("#adm-nb").innerHTML = nb.length ? nb.map(([id, b]) => `
      <div class="card"><div class="card-inner">
        <strong>${esc(b.hospitalName)}</strong>
        <small class="muted">${esc(b.locationLabel || "")}</small>
        <div class="chip-row">${BLOOD_TYPES.filter(t => (b.needs || {})[t]).map(t => `<span class="blood-pill sm ${t.replace("+","pos").replace("-","neg")}">${t}</span>`).join("")}</div>
      </div></div>`).join("") : `<div class="empty">Tidak ada siaran rutin aktif.</div>`;

    // filter KYC
    const labels = { ALL: "Semua", PENDING: "Menunggu", VERIFIED: "Terverifikasi", REJECTED: "Ditolak" };
    page.querySelector("#kyc-filter").innerHTML = Object.keys(labels).map(f =>
      `<a class="chip ${filter === f ? "chip-active" : ""}" href="#/admin?filter=${f}">${labels[f]}</a>`).join("");
    renderKycList(page, users, filter);
  });
});

// daftar KYC (dipakai beranda & halaman penuh)
function renderKycList(page, users, filter) {
  let items = Object.entries(users).filter(([, u]) => u.role !== "ADMIN");
  if (filter === "PENDING") items = items.filter(([, u]) => String(u.isVerified).toLowerCase() === "false");
  if (filter === "VERIFIED") items = items.filter(([, u]) => String(u.isVerified).toLowerCase() === "true");
  if (filter === "REJECTED") items = items.filter(([, u]) => String(u.isVerified).toLowerCase() === "rejected");

  const host = page.querySelector("#kyc-list");
  host.innerHTML = items.length ? items.slice(0, filter === "ALL" ? 10 : 100).map(([uid, u]) => {
    const state = String(u.isVerified).toLowerCase();
    const isHosp = u.role === "HOSPITAL";
    const photo = isHosp ? u.licensePhotoBase64 : u.ktpPhotoBase64;
    const selfie = !isHosp ? u.selfiePhotoBase64 : null;
    return `
    <div class="req-card kyc ${state}">
      <div class="kyc-head">
        <div class="avatar big">${esc(initials(u.name))}</div>
        <div class="kyc-info">
          <strong>${esc(u.name || "-")} ${isHosp ? "🏥" : "🩸"}</strong>
          <small class="muted">${esc(u.email || "")} · ${esc(u.phone || "-")}</small>
          ${!isHosp ? `<small class="muted">${esc(u.bloodType || "")} · ${esc(u.birthPlace || "")}, ${esc(u.birthDate || "")}</small>` : `<small class="muted">Izin: ${esc(u.licenseNumber || "-")}</small>`}
          ${state === "true" ? '<span class="badge badge-ok">✓ Terverifikasi</span>' : state === "rejected" ? '<span class="badge badge-urgent">✕ Ditolak</span>' : '<span class="badge badge-mid">⏳ Menunggu</span>'}
        </div>
      </div>
      <div class="doc-row">
        ${photo ? `<img src="data:image/jpeg;base64,${photo}" class="doc-img" onclick="this.classList.toggle('zoom')">` : `<span class="muted">Dokumen utama belum ada</span>`}
        ${selfie ? `<img src="data:image/jpeg;base64,${selfie}" class="doc-img" onclick="this.classList.toggle('zoom')">` : ""}
      </div>
      <div class="action-row">
        ${state !== "true" ? `<button class="btn btn-sm btn-primary" data-approve="${uid}">Setujui</button>` : ""}
        ${state !== "rejected" ? `<button class="btn btn-sm btn-danger" data-reject="${uid}">Tolak</button>` : ""}
      </div>
    </div>`;
  }).join("") + (filter === "ALL" && items.length > 10 ? `<div class="center"><a class="btn btn-ghost btn-sm" href="#/admin/kyc">Lihat semua ${items.length} pengguna →</a></div>` : "")
  : `<div class="empty">Tidak ada pengguna pada filter ini.</div>`;

  host.querySelectorAll("[data-approve]").forEach(b => b.onclick = async () => {
    await db.ref("Users/" + b.dataset.approve).update({ isVerified: "true", rejectionReason: "" });
    toast("Pengguna disetujui.", "success");
  });
  host.querySelectorAll("[data-reject]").forEach(b => b.onclick = async () => {
    const reason = await promptDialog("Tolak Verifikasi", "Alasan penolakan (ditampilkan kepada pengguna):", "Dokumen tidak terbaca jelas");
    if (!reason) return;
    await db.ref("Users/" + b.dataset.reject).update({ isVerified: "rejected", rejectionReason: reason });
    toast("Pengguna ditolak.", "error");
  });
}

// ---------------------------------------------------------------- HALAMAN KYC PENUH
registerRoute("admin/kyc", (view, params, query) => {
  const page = renderShell(view);
  const filter = (query && query.filter) || "ALL";
  page.innerHTML = `
    <div class="section-head"><h3>🪪 Verifikasi KYC Pengguna</h3></div>
    <div class="chip-row filter-row">
      ${["ALL", "PENDING", "VERIFIED", "REJECTED"].map(f =>
        `<a class="chip ${filter === f ? "chip-active" : ""}" href="#/admin/kyc?filter=${f}">${f === "ALL" ? "Semua" : f === "PENDING" ? "Menunggu" : f === "VERIFIED" ? "Terverifikasi" : "Ditolak"}</a>`).join("")}
    </div>
    <div id="kyc-list" class="feed"></div>`;

  onValue(db.ref("Users"), (snap) => renderKycList(page, snap.val() || {}, filter));
});

// ---------------------------------------------------------------- PETA ADMIN + SCAN
registerRoute("admin/map", (view) => {
  const page = renderShell(view);
  page.innerHTML = `
    <div class="section-head"><h3>🗺️ Peta Cakupan</h3></div>
    <div class="map-controls">
      <label class="field inline"><span>Filter golongan dibutuhkan</span>
        <select class="input" id="map-blood">${BLOOD_TYPES.map(b => `<option>${b}</option>`).join("")}</select>
      </label>
      <button class="btn btn-sm btn-primary" id="am-scan">📷 Pindai QR Pendonor</button>
    </div>
    <div id="map" class="map-box tall"></div>
    <div id="map-legend" class="muted small">🩸 Pendonor aktif · 🏥 Rumah Sakit</div>
    <div id="am-scan-result"></div>`;

  const map = L.map(page.querySelector("#map")).setView([-6.2, 106.8], 10);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "&copy; OpenStreetMap" }).addTo(map);
  let layerGroup = null;

  function refresh(root, blood) {
    const users = root.Users || {};
    const donors = root.available_donors || {};
    if (layerGroup) map.removeLayer(layerGroup);
    layerGroup = L.layerGroup().addTo(map);
    Object.entries(users).forEach(([, u]) => {
      if (u.role === "HOSPITAL" && u.lat && u.lng) {
        layerGroup.addLayer(L.marker([u.lat, u.lng], { icon: L.divIcon({ className: "hosp-pin", html: "🏥", iconSize: [30, 30] }) })
          .bindPopup(`<b>${esc(u.name || "RS")}</b><br>Stok ${blood}: ${((u.stock || {})[blood]) || 0} kantong`));
      }
    });
    Object.entries(donors).forEach(([, d]) => {
      if (d.lat && d.lng && BloodCompatibility.canDonateTo(d.bloodType, blood)) {
        layerGroup.addLayer(L.marker([d.lat, d.lng], { icon: L.divIcon({ className: "donor-pin", html: "🩸", iconSize: [26, 26] }) })
          .bindPopup(`<b>${esc(d.name || "Pendonor")}</b><br>Gol. ${esc(d.bloodType)} (kompatibel donor ke ${blood})`));
      }
    });
  }

  onValue(db.ref("/"), (snap) => {
    const blood = page.querySelector("#map-blood").value || "A+";
    refresh(snap.val() || {}, blood);
  });
  page.querySelector("#map-blood").onchange = () => {
    db.ref("/").once("value").then(s => refresh(s.val() || {}, page.querySelector("#map-blood").value));
  };

  // scan pendonor (lihat info & mulai chat)
  const resEl = page.querySelector("#am-scan-result");
  page.querySelector("#am-scan").onclick = () => {
    const body = document.createElement("div");
    body.innerHTML = `
      <video id="scan-video" class="scan-video" muted></video>
      <input class="input" id="manual-uid" placeholder="atau ketik UID pendonor">`;
    let stop = null;
    modal({
      title: "Pindai QR Pendonor", body, wide: true,
      actions: [{ label: "Tutup", onClick: () => { if (stop) stop(); } }],
    });
    const video = body.querySelector("#scan-video");
    stop = startQrScanner(video, (data) => {
      if (data.trim().length > 20) { if (stop) stop(); lookup(data.trim()); }
    }, () => toast("Kamera tidak tersedia — gunakan input manual", "error"));
    body.querySelector("#manual-uid").onchange = (e) => { if (e.target.value.trim()) lookup(e.target.value.trim()); };

    async function lookup(donorUid) {
      try {
        const snap = await db.ref("Users/" + donorUid).once("value");
        const u = snap.val();
        if (!u) return toast("Pengguna tidak ditemukan", "error");
        const ov = body.closest(".overlay"); if (ov) ov.remove();
        const b = document.createElement("div");
        b.innerHTML = `
          <div class="kyc-head">
            <div class="avatar big">${esc(initials(u.name))}</div>
            <div class="kyc-info">
              <strong>${esc(u.name)}</strong>
              <small class="muted">${roleLabel(u.role)} · ${esc(u.email || "")}</small>
              ${u.bloodType ? `<small class="muted">Gol. ${esc(u.bloodType)} · ${u.totalDonation || 0}× donor</small>` : ""}
            </div>
          </div>`;
        modal({ title: "Info Pengguna", body: b, actions: [
          { label: "💬 Mulai Chat", primary: true, onClick: () => { const o2 = b.closest(".overlay"); if (o2) o2.remove(); navigate("#/chat/" + roomIdFor(App.user.uid, donorUid)); } },
          { label: "Tutup" },
        ] });
      } catch (e) { toast("Gagal: " + e.message, "error"); }
    }
  };
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
});
