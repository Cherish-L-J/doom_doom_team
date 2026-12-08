// Halaman admin: beranda (ringkasan + siaran aktif), verifikasi KYC, peta cakupan.

// ---------------------------------------------------------------- BERANDA ADMIN
registerRoute("admin", (view) => {
  const page = renderShell(view);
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
    </section>`;

  onValue(db.ref("/"), (snap) => {
    const root = snap.val() || {};
    const users = root.Users || {};

    let pendingKyc = 0, donorCount = 0, hospCount = 0;
    Object.values(users).forEach(u => {
      if (u.role === "DONOR") donorCount++;
      if (u.role === "HOSPITAL") hospCount++;
      if (u.role !== "ADMIN" && String(u.isVerified).toLowerCase() !== "true") pendingKyc++;
    });

    page.querySelector("#adm-stats").innerHTML = `
      <div class="stat-card"><small>Pendonor</small><strong>${donorCount}</strong></div>
      <div class="stat-card"><small>Rumah Sakit</small><strong>${hospCount}</strong></div>
      <div class="stat-card warn"><small>Menunggu KYC</small><strong>${pendingKyc}</strong></div>
      <div class="stat-card"><small>Siaran Aktif</small><strong>${Object.values(root.emergency_requests || {}).filter(r => r.status === "ACTIVE").length}</strong></div>
      <a class="stat-card link" href="#/admin/kyc"><small>Kelola</small><strong>Verifikasi KYC →</strong></a>`;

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
  });
});

// ---------------------------------------------------------------- VERIFIKASI KYC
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

  onValue(db.ref("Users"), (snap) => {
    const users = snap.val() || {};
    let items = Object.entries(users).filter(([, u]) => u.role !== "ADMIN");
    if (filter === "PENDING") items = items.filter(([, u]) => String(u.isVerified).toLowerCase() === "false");
    if (filter === "VERIFIED") items = items.filter(([, u]) => String(u.isVerified).toLowerCase() === "true");
    if (filter === "REJECTED") items = items.filter(([, u]) => String(u.isVerified).toLowerCase() === "rejected");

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
            <small class="muted">${esc(u.addressCity || "")}</small>
            ${!isHosp ? `<small class="muted">${esc(u.bloodType || "")} · ${esc(u.birthPlace || "")}, ${esc(u.birthDate || "")}</small>` : ""}
            ${isHosp ? `<small class="muted">Izin: ${esc(u.licenseNumber || "-")}</small>` : ""}
            ${state === "rejected" ? `<small class="danger-text">Alasan: ${esc(u.rejectionReason || u.verificationNote || "-")}</small>` : ""}
            ${state === "true" ? '<span class="badge badge-ok">✓ Terverifikasi</span>' : state === "rejected" ? '<span class="badge badge-urgent">✕ Ditolak</span>' : '<span class="badge badge-mid">⏳ Menunggu</span>'}
          </div>
        </div>
        <div class="doc-row">
          ${photo ? `<img src="data:image/jpeg;base64,${photo}" class="doc-img" onclick="this.classList.toggle('zoom')" title="${isHosp ? "Izin" : "KTP"}">` : `<span class="muted">Dokumen utama belum ada</span>`}
          ${selfie ? `<img src="data:image/jpeg;base64,${selfie}" class="doc-img" onclick="this.classList.toggle('zoom')" title="Selfie">` : ""}
        </div>
        <div class="action-row">
          ${state !== "true" ? `<button class="btn btn-sm btn-primary" data-approve="${uid}">Setujui</button>` : ""}
          ${state !== "rejected" ? `<button class="btn btn-sm btn-danger" data-reject="${uid}">Tolak</button>` : ""}
        </div>
      </div>`;
    }).join("") : `<div class="empty">Tidak ada pengguna pada filter ini.</div>`;

    page.querySelectorAll("[data-approve]").forEach(b => b.onclick = async () => {
      await db.ref("Users/" + b.dataset.approve).update({ isVerified: "true", rejectionReason: "" });
      toast("Pengguna disetujui.", "success");
    });
    page.querySelectorAll("[data-reject]").forEach(b => b.onclick = async () => {
      const reason = await promptDialog("Tolak Verifikasi", "Alasan penolakan (ditampilkan kepada pengguna):", "Dokumen tidak terbaca jelas");
      if (!reason) return;
      await db.ref("Users/" + b.dataset.reject).update({ isVerified: "rejected", rejectionReason: reason });
      toast("Pengguna ditolak.", "error");
    });
  });
});

// ---------------------------------------------------------------- PETA ADMIN
registerRoute("admin/map", (view) => {
  const page = renderShell(view);
  page.innerHTML = `
    <div class="section-head"><h3>🗺️ Peta Cakupan</h3></div>
    <div class="map-controls">
      <label class="field inline"><span>Filter golongan dibutuhkan</span>
        <select class="input" id="map-blood">${BLOOD_TYPES.map(b => `<option>${b}</option>`).join("")}</select>
      </label>
    </div>
    <div id="map" class="map-box tall"></div>
    <div id="map-legend" class="muted small">🩸 Pendonor aktif · 🏥 Rumah Sakit</div>`;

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
});
