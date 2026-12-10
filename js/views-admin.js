// Halaman admin: beranda monitoring & broadcast, verifikasi KYC penuh (Setujui/Tolak/Revisi), peta radar.

function broadcastLinkFor(kind, id) {
  return absoluteAppUrl(`#/broadcast/${kind}/${encodeURIComponent(id)}`);
}

function formatFullAddress(u) {
  return [
    u.addressStreet,
    (u.addressRt || u.addressRw) ? `RT ${u.addressRt || "-"}/RW ${u.addressRw || "-"}` : "",
    u.addressVillage,
    u.addressDistrict,
    u.addressCity,
    u.addressProvince,
    u.addressPostal
  ].filter(Boolean).join(", ");
}

// ---------------------------------------------------------------- BERANDA ADMIN
registerRoute("admin", (view) => {
  const page = renderShell(view);
  page.innerHTML = `
    <section class="mobile-hero admin-hero">
      <div class="mh-top">
        <div class="mh-avatar">🛡️</div>
        <div class="mh-greet">
          <div class="admin-title-row">
            <strong>Halo, Admin</strong>
            <span class="admin-role-badge">ADMIN</span>
          </div>
          <small>Panel Monitoring &amp; Siaran Broadcast</small>
        </div>
      </div>
      <div class="mh-stats admin-mh-stats" id="adm-stats">
        <div class="mh-stat"><small>Pendonor</small><strong>—</strong></div>
        <div class="mh-stat"><small>Rumah Sakit</small><strong>—</strong></div>
        <div class="mh-stat"><small>Darurat Aktif</small><strong>—</strong></div>
        <div class="mh-stat"><small>Chat Aktif</small><strong>—</strong></div>
      </div>
    </section>

    <section class="kyc-queue-banner" id="adm-kyc-banner">
      <div class="kyc-queue-left">
        <span class="kyc-queue-icon">🪪</span>
        <div>
          <strong>Antrean Verifikasi KYC</strong>
          <small class="muted" id="adm-kyc-summary">Memuat antrean verifikasi…</small>
        </div>
      </div>
      <a class="btn btn-primary btn-sm" href="#/admin/kyc?filter=PENDING">Tinjau KYC</a>
    </section>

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

  // Timer durasi berjalan setiap detik untuk semua permintaan darurat aktif
  const timerInt = setInterval(() => {
    page.querySelectorAll(".live-timer[data-ts]").forEach(el => {
      const ts = +el.dataset.ts;
      if (ts) el.textContent = fmtElapsed(ts);
    });
  }, 1000);
  addRouteCleanup(() => clearInterval(timerInt));

  onNodes([
    { key: ["Users"], path: "Users" },
    { key: ["PrivateUsers"], path: "PrivateUsers" },
    { key: ["emergency_requests"], path: "emergency_requests" },
    { key: ["normal_broadcasts"], path: "normal_broadcasts" },
    { key: ["chats"], path: "chats" },
  ], (root) => {
    const users = root.Users || {};
    const priv = root.PrivateUsers || {};
    // Pindahkan sisa foto lama yang masih tersimpan di /Users.
    Object.entries(users).forEach(([id, u]) => migrateKycPhotos(id, u));
    // Gabungkan foto KYC dari /PrivateUsers untuk keperluan verifikasi admin.
    Object.keys(priv).forEach(id => { users[id] = { ...(users[id] || {}), ...priv[id] }; });

    let pendingKyc = 0, donorCount = 0, hospCount = 0;
    Object.values(users).forEach(u => {
      if (u.role === "DONOR") donorCount++;
      if (u.role === "HOSPITAL") hospCount++;
      const st = String(u.isVerified).toLowerCase();
      if (u.role !== "ADMIN" && st !== "true" && st !== "rejected") pendingKyc++;
    });

    const reqs = Object.entries(root.emergency_requests || {})
      .filter(([, r]) => r.status === "ACTIVE")
      .sort((a, b) => (a[1].urgencyLevel || 3) - (b[1].urgencyLevel || 3) || (b[1].timestamp || 0) - (a[1].timestamp || 0));

    const nb = Object.entries(root.normal_broadcasts || {})
      .filter(([, b]) => b.status === "ACTIVE");

    page.querySelector("#adm-stats").innerHTML = `
      <div class="mh-stat"><small>Pendonor</small><strong>${donorCount}</strong></div>
      <div class="mh-stat"><small>Rumah Sakit</small><strong>${hospCount}</strong></div>
      <div class="mh-stat"><small>Darurat Aktif</small><strong>${reqs.length}</strong></div>
      <div class="mh-stat"><small>Chat Aktif</small><strong>${Object.keys(root.chats || {}).length}</strong></div>`;

    const kycBanner = page.querySelector("#adm-kyc-banner");
    const kycSummary = page.querySelector("#adm-kyc-summary");
    if (pendingKyc > 0) {
      kycBanner.classList.add("has-pending");
      kycSummary.textContent = `${pendingKyc} akun menunggu tinjauan & verifikasi dokumen`;
    } else {
      kycBanner.classList.remove("has-pending");
      kycSummary.textContent = "Semua antrean verifikasi KYC telah ditinjau";
    }

    page.querySelector("#adm-req-count").textContent = reqs.length ? `${reqs.length} aktif` : "";
    page.querySelector("#adm-reqs").innerHTML = reqs.length ? reqs.map(([id, r]) => {
      const ts = r.timestamp || Date.now();
      const urgText = r.urgency === "HIGH" ? "SANGAT URGENT" : r.urgency === "MID" ? "URGENT BIASA" : "KEBUTUHAN BIASA";
      const broadcastUrl = broadcastLinkFor("emergency", id);
      const shareText = `🚨 [${urgText}] DIBUTUHKAN DONOR DARAH ${r.bloodType} (${r.bagsNeeded || 1} kantong)\n🏥 ${r.hospitalName || "Rumah Sakit"}${r.locationLabel ? " — " + r.locationLabel : ""}${r.message ? "\n📝 " + r.message : ""}\n\nLihat siaran lengkap: ${broadcastUrl}`;
      return `
      <div class="req-card ${r.urgency || "LOW"} admin-req-card">
        <div class="req-top">
          <div class="req-badges-left">
            ${urgencyBadge(r.urgency)}
            <span class="timer-pill">⏱️ <span class="live-timer" data-ts="${ts}">${fmtElapsed(ts)}</span></span>
          </div>
          <span class="blood-pill ${String(r.bloodType || "").replace("+", "pos").replace("-", "neg")}">${esc(r.bloodType)}</span>
        </div>
        <div class="req-main">
          <div class="admin-req-title-row">
            <strong>🏥 ${esc(r.hospitalName || "Rumah Sakit")}</strong>
            <span class="bags">${r.bagsNeeded || 1} kantong</span>
          </div>
          <small class="muted">📍 ${esc(r.locationLabel || "Lokasi RS")} · ${fmtAgo(ts)}</small>
          ${r.message ? `<p class="req-msg">${esc(r.message)}</p>` : ""}
        </div>
        <button type="button" class="btn btn-primary btn-block share-btn" data-url="${esc(broadcastUrl)}" data-text="${esc(shareText)}" data-toast="Tautan broadcast darurat disalin ke clipboard">📢 Bagikan Broadcast</button>
      </div>`;
    }).join("") : `<div class="empty">Tidak ada permintaan darurat aktif saat ini.</div>`;

    page.querySelector("#adm-nb-count").textContent = nb.length ? `${nb.length} rumah sakit` : "";
    page.querySelector("#adm-nb").innerHTML = nb.length ? nb.map(([id, b]) => {
      const needed = BLOOD_TYPES.filter(t => (b.needs || {})[t]);
      const broadcastUrl = broadcastLinkFor("stock", id);
      const shareText = `🏥 INFO KEBUTUHAN STOK DARAH RUTIN\nRS: ${b.hospitalName || "Rumah Sakit"}\n📍 Lokasi: ${b.locationLabel || "-"}\n🩸 Golongan dibutuhkan: ${needed.length ? needed.join(", ") : "Sesuai stok menipis"}\n\nLihat info stok lengkap: ${broadcastUrl}`;
      return `
      <div class="card nb-card admin-nb-card">
        <div class="card-inner">
          <div class="admin-nb-head">
            <div>
              <strong>🏥 ${esc(b.hospitalName || "Rumah Sakit")}</strong>
              <small class="muted">📍 ${esc(b.locationLabel || "Lokasi belum diatur")}</small>
            </div>
            <span class="badge badge-info">Stok Rutin</span>
          </div>
          <div class="chip-row">
            ${needed.length ? needed.map(t => `<span class="blood-pill sm ${t.replace("+", "pos").replace("-", "neg")}">${t}</span>`).join("") : `<span class="muted small">Tidak ada golongan ditandai</span>`}
          </div>
          <button type="button" class="btn btn-outline btn-block share-btn" data-url="${esc(broadcastUrl)}" data-text="${esc(shareText)}" data-toast="Tautan info stok darah disalin ke clipboard">📤 Bagikan Info Stok</button>
        </div>
      </div>`;
    }).join("") : `<div class="empty">Tidak ada permintaan stok darah biasa aktif.</div>`;

    page.querySelectorAll(".share-btn").forEach(btn => {
      btn.onclick = async () => {
        if (btn.dataset.busy === "1") return;
        btn.dataset.busy = "1";
        btn.disabled = true;
        try {
          await shareLinkWithFeedback({
            url: btn.dataset.url,
            title: "BloodDonorSSS — Siaran Darah",
            text: btn.dataset.text || "",
            successMessage: "Broadcast dibagikan.",
            copiedMessage: btn.dataset.toast || "Tautan broadcast disalin ke clipboard.",
            fallbackTitle: "Salin Tautan Broadcast",
          });
        } finally {
          if (btn.isConnected) {
            btn.dataset.busy = "";
            btn.disabled = false;
          }
        }
      };
    });
  });
});

// ---------------------------------------------------------------- DAFTAR & DETAIL KYC
function kycDocSrc(b64) {
  const s = String(b64 || "").trim();
  if (!s) return "";
  return /^data:/i.test(s) ? s : `data:image/jpeg;base64,${s}`;
}

function kycStatusOf(user) {
  const st = String((user && user.isVerified) || "").toLowerCase();
  if (st === "true") return "VERIFIED";
  if (st === "rejected") return "REJECTED";
  return "PENDING";
}

function openDocZoomModal(title, b64) {
  const src = kycDocSrc(b64);
  if (!src) return toast("Dokumen belum diunggah.", "error");
  modal({
    title,
    wide: true,
    body: `<div class="center"><img src="${src}" class="doc-zoom-full" alt="${esc(title)}"></div>`,
    actions: [{ label: "Tutup", primary: true }],
  });
}

function renderKycList(page, users, filter) {
  const validFilter = ["PENDING", "VERIFIED", "REJECTED", "ALL"].includes(filter) ? filter : "PENDING";
  const statusOrder = { PENDING: 0, REJECTED: 1, VERIFIED: 2 };
  let items = Object.entries(users || {}).filter(([, u]) => u && u.role !== "ADMIN");

  if (validFilter !== "ALL") {
    items = items.filter(([, u]) => kycStatusOf(u) === validFilter);
  }

  items.sort((a, b) => {
    const sa = statusOrder[kycStatusOf(a[1])] ?? 9;
    const sb = statusOrder[kycStatusOf(b[1])] ?? 9;
    if (sa !== sb) return sa - sb;
    const ta = +(a[1].verificationSubmittedAt || 0);
    const tb = +(b[1].verificationSubmittedAt || 0);
    if (ta !== tb) return tb - ta;
    return String(a[1].name || "").localeCompare(String(b[1].name || ""), "id");
  });

  const host = page.querySelector("#kyc-list");
  host.innerHTML = items.length ? items.map(([uid, u]) => {
    const state = kycStatusOf(u);
    const isHosp = u.role === "HOSPITAL";
    const fullAddr = formatFullAddress(u);
    const docs = isHosp
      ? [{ label: "Surat Izin RS / PMI", b64: u.licensePhotoBase64 }]
      : [{ label: "Foto KTP", b64: u.ktpPhotoBase64 }, { label: "Foto Selfie", b64: u.selfiePhotoBase64 }];
    const hasLocation = !!(u.lat && u.lng);
    const mapHref = hasLocation
      ? `https://www.openstreetmap.org/?mlat=${encodeURIComponent(u.lat)}&mlon=${encodeURIComponent(u.lng)}#map=16/${encodeURIComponent(u.lat)}/${encodeURIComponent(u.lng)}`
      : "";

    return `
    <div class="req-card kyc ${state.toLowerCase()}" data-kyc-uid="${uid}">
      <div class="kyc-head">
        <div class="avatar big">${esc(initials(u.name))}</div>
        <div class="kyc-info">
          <div class="kyc-name-row">
            <strong>${esc(u.name || "-")}</strong>
            <span class="badge ${isHosp ? "badge-info" : "badge-urgent"}">${isHosp ? "🏥 RS" : "🩸 Pendonor"}</span>
          </div>
          <small class="muted">✉️ ${esc(u.email || "-")} · 📱 ${esc(u.phone || "-")}</small>
          ${isHosp
            ? `<small class="muted">📄 No. Izin: <b>${esc(u.licenseNumber || "-")}</b> · Jam: ${esc(u.openTime || "-")}–${esc(u.closeTime || "-")}</small>`
            : `<small class="muted">🩸 Gol. <b>${esc(u.bloodType || "-")}</b> · TTL: ${esc(u.birthPlace || "-")}, ${esc(u.birthDate || "-")} · ${esc(u.height || "-")}cm/${esc(u.weight || "-")}kg</small>`}
          ${fullAddr ? `<small class="muted">📍 ${esc(fullAddr)}</small>` : ""}
          <div class="kyc-status-row">
            ${state === "VERIFIED"
              ? `<span class="badge badge-ok">✓ Terverifikasi</span>${u.verifiedAt ? `<small class="muted"> · ${esc(fmtDate(u.verifiedAt))}</small>` : ""}`
              : state === "REJECTED"
              ? `<span class="badge badge-urgent">${u.needsRevision ? "⚠️ Perlu Revisi" : "✕ Ditolak"}</span>`
              : '<span class="badge badge-mid">⏳ Menunggu Verifikasi</span>'}
          </div>
          ${state === "REJECTED" && u.rejectionReason ? `<small class="danger-text">Catatan: ${esc(u.rejectionReason)}</small>` : ""}
        </div>
      </div>

      <div class="kyc-docs-grid">
        ${docs.map(d => {
          const src = kycDocSrc(d.b64);
          return `
          <div class="kyc-doc-box">
            <small class="muted">${esc(d.label)}</small>
            ${src
              ? `<img src="${src}" class="doc-img kyc-zoom-trigger" data-title="${esc(d.label + " — " + (u.name || ""))}" data-b64="${esc(d.b64)}" alt="${esc(d.label)}">`
              : `<div class="doc-missing"><span>📎</span>Belum diunggah</div>`}
          </div>`;
        }).join("")}
        ${hasLocation ? `
          <div class="kyc-doc-box">
            <small class="muted">Peta Lokasi</small>
            <a class="kyc-map-preview" href="${mapHref}" target="_blank" rel="noopener">
              <span>🗺️</span>
              <b>Lihat titik lokasi</b>
              <small>${esc((+u.lat).toFixed(5))}, ${esc((+u.lng).toFixed(5))}</small>
            </a>
          </div>` : ""}
      </div>

      <div class="action-row wrap">
        ${state !== "VERIFIED" ? `<button type="button" class="btn btn-sm btn-primary" data-approve="${uid}">✓ Setujui KYC</button>` : ""}
        ${state !== "VERIFIED" ? `<button type="button" class="btn btn-sm btn-outline" data-revise="${uid}">📝 Revisi</button>` : ""}
        ${state !== "REJECTED" ? `<button type="button" class="btn btn-sm btn-danger" data-reject="${uid}">✕ Tolak</button>` : ""}
      </div>
    </div>`;
  }).join("") : `<div class="empty">Tidak ada akun pada filter status ini.</div>`;

  host.querySelectorAll(".kyc-zoom-trigger").forEach(img => {
    img.onclick = () => openDocZoomModal(img.dataset.title, img.dataset.b64);
  });

  const runAction = async (btn, task) => {
    if (!btn || btn.dataset.busy === "1") return;
    btn.dataset.busy = "1";
    btn.disabled = true;
    try {
      await task();
    } catch (err) {
      toast("Gagal memproses KYC: " + (err.message || err), "error");
    } finally {
      if (btn.isConnected) {
        btn.dataset.busy = "";
        btn.disabled = false;
      }
    }
  };

  host.querySelectorAll("[data-approve]").forEach(b => b.onclick = () => runAction(b, async () => {
    await db.ref("Users/" + b.dataset.approve).update({
      isVerified: "true",
      rejectionReason: "",
      needsRevision: false,
      verifiedAt: Date.now(),
      verificationReviewedAt: Date.now(),
    });
    toast("Akun disetujui (Terverifikasi KYC).", "success");
  }));

  host.querySelectorAll("[data-revise]").forEach(b => b.onclick = () => runAction(b, async () => {
    const note = await promptDialog(
      "Minta Revisi Dokumen KYC",
      "Tuliskan catatan dokumen yang perlu diperbaiki pengguna:",
      "Foto KTP kurang jelas / buram, mohon unggah ulang."
    );
    if (note === null) return;
    if (!note.trim()) return toast("Catatan revisi wajib diisi", "error");
    await db.ref("Users/" + b.dataset.revise).update({
      isVerified: "rejected",
      needsRevision: true,
      rejectionReason: note.trim(),
      verifiedAt: null,
      verificationReviewedAt: Date.now(),
    });
    toast("Permintaan revisi KYC dikirim ke pengguna.", "info");
  }));

  host.querySelectorAll("[data-reject]").forEach(b => b.onclick = () => runAction(b, async () => {
    const reason = await promptDialog(
      "Tolak Verifikasi KYC",
      "Alasan penolakan (ditampilkan kepada pengguna):",
      "Dokumen tidak valid / tidak sesuai data diri"
    );
    if (reason === null) return;
    if (!reason.trim()) return toast("Alasan penolakan wajib diisi", "error");
    await db.ref("Users/" + b.dataset.reject).update({
      isVerified: "rejected",
      needsRevision: false,
      rejectionReason: reason.trim(),
      verifiedAt: null,
      verificationReviewedAt: Date.now(),
    });
    toast("Verifikasi KYC ditolak.", "error");
  }));
}

// ---------------------------------------------------------------- HALAMAN KYC PENUH
registerRoute("admin/kyc", (view, params, query) => {
  const page = renderShell(view);
  const requestedFilter = String((query && query.filter) || "PENDING").toUpperCase();
  const filter = ["PENDING", "VERIFIED", "REJECTED", "ALL"].includes(requestedFilter) ? requestedFilter : "PENDING";
  const tabs = [
    { key: "PENDING", label: "Menunggu" },
    { key: "VERIFIED", label: "Terverifikasi" },
    { key: "REJECTED", label: "Ditolak" },
    { key: "ALL", label: "Semua" },
  ];

  page.innerHTML = `
    <div class="section-head">
      <div>
        <h3>🪪 Verifikasi KYC Pengguna</h3>
        <small class="muted">Tinjau data, foto KTP/Selfie, dan surat izin operasional RS</small>
      </div>
      <a class="btn btn-ghost btn-sm" href="#/admin">← Beranda</a>
    </div>
    <div class="chip-row filter-row" id="kyc-tabs">
      ${tabs.map(t => `<a class="chip ${filter === t.key ? "chip-active" : ""}" href="#/admin/kyc?filter=${t.key}">${t.label}</a>`).join("")}
    </div>
    <div id="kyc-list" class="feed"></div>`;

  onNodes([
    { key: ["Users"], path: "Users" },
    { key: ["PrivateUsers"], path: "PrivateUsers" },
  ], (root) => {
    const users = root.Users || {};
    Object.keys(root.PrivateUsers || {}).forEach(id => {
      users[id] = { ...(users[id] || {}), ...root.PrivateUsers[id] };
    });
    const allNonAdmin = Object.values(users).filter(u => u && u.role !== "ADMIN");
    const counts = { PENDING: 0, VERIFIED: 0, REJECTED: 0, ALL: allNonAdmin.length };
    allNonAdmin.forEach(u => { counts[kycStatusOf(u)]++; });

    page.querySelector("#kyc-tabs").innerHTML = tabs.map(t =>
      `<a class="chip ${filter === t.key ? "chip-active" : ""}" href="#/admin/kyc?filter=${t.key}">${t.label} (${counts[t.key]})</a>`
    ).join("");

    renderKycList(page, users, filter);
  });
});

// ---------------------------------------------------------------- PETA ADMIN + RADAR SCAN
// Catatan: alur scan QR pendonor adalah milik operasional rumah sakit
// (#/hospital/scan), jadi Peta Admin fokus pada radar RS & pendonor sekitar.
registerRoute("admin/map", (view) => {
  const page = renderShell(view, { pageClass: "page-map" });
  mountRadarMap(page, {
    role: "ADMIN",
    title: "🗺️ Peta & Radar Sekitar",
  });
});
