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

// ---------------------------------------------------------------- STATISTIK ADMIN
const ADM_PALETTE = ["#d32f2f", "#f05454", "#f0ad45", "#16a34a", "#1976d2", "#7c3aed", "#0d9488", "#64748b"];

function admNum(n) {
  const v = Number(n);
  return Number.isFinite(v) ? v.toLocaleString("id-ID") : "0";
}
function admPct(part, total) {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}
function admChartEmpty(msg = "Belum ada data") {
  return `<div class="adm-chart-empty">${esc(msg)}</div>`;
}

// Donut chart SVG tanpa library eksternal.
function admDonut(items, { label = "Total", size = 148, thickness = 18 } = {}) {
  const rows = (items || []).filter(i => i && Number(i.value) > 0);
  const total = rows.reduce((s, i) => s + Number(i.value), 0);
  if (!total) return admChartEmpty();

  const radius = (size - thickness) / 2;
  const circ = 2 * Math.PI * radius;
  let offset = 0;
  const arcs = rows.map(i => {
    const len = (Number(i.value) / total) * circ;
    const arc = `<circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none"
      stroke="${i.color}" stroke-width="${thickness}"
      stroke-dasharray="${len} ${circ - len}" stroke-dashoffset="${-offset}"
      transform="rotate(-90 ${size / 2} ${size / 2})"></circle>`;
    offset += len;
    return arc;
  }).join("");

  const legend = rows.map(i => `
    <div class="adm-legend-row">
      <span class="adm-dot" style="background:${i.color}"></span>
      <span class="adm-legend-label">${esc(i.label)}</span>
      <strong>${admNum(i.value)}</strong>
      <small>${admPct(i.value, total)}%</small>
    </div>`).join("");

  return `<div class="adm-donut-wrap">
    <svg class="adm-donut" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(label)}">
      ${arcs}
      <text x="${size / 2}" y="${size / 2 - 2}" text-anchor="middle" class="adm-donut-total">${admNum(total)}</text>
      <text x="${size / 2}" y="${size / 2 + 16}" text-anchor="middle" class="adm-donut-label">${esc(label)}</text>
    </svg>
    <div class="adm-legend">${legend}</div>
  </div>`;
}

// Grafik batang vertikal (mis. donasi per bulan).
function admColumns(items) {
  const rows = items || [];
  const max = Math.max(1, ...rows.map(i => Number(i.value) || 0));
  if (!rows.some(i => Number(i.value) > 0)) return admChartEmpty();
  return `<div class="adm-columns">${rows.map(i => {
    const value = Number(i.value) || 0;
    const h = value > 0 ? Math.max(5, Math.round((value / max) * 100)) : 0;
    return `<div class="adm-col" title="${esc(i.label)}: ${admNum(value)}">
      <span class="adm-col-val">${admNum(value)}</span>
      <div class="adm-col-track"><span class="adm-col-bar" style="height:${h}%;background:${i.color || "var(--primary)"}"></span></div>
      <span class="adm-col-label">${esc(i.label)}</span>
    </div>`;
  }).join("")}</div>`;
}

// Grafik batang horizontal (funnel, urgensi, kota).
function admHBars(items) {
  const rows = (items || []).filter(i => i);
  const max = Math.max(1, ...rows.map(i => Number(i.value) || 0));
  if (!rows.some(i => Number(i.value) > 0)) return admChartEmpty();
  return `<div class="adm-hbars">${rows.map(i => {
    const value = Number(i.value) || 0;
    const w = value > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
    return `<div class="adm-hbar">
      <div class="adm-hbar-top"><span>${esc(i.label)}</span><strong>${admNum(value)}${i.suffix || ""}</strong></div>
      <div class="adm-hbar-track"><span class="adm-hbar-fill" style="width:${w}%;background:${i.color || "var(--primary)"}"></span></div>
    </div>`;
  }).join("")}</div>`;
}

// Kumpulkan metrik dari snapshot admin. Semua angka aman terhadap data kosong.
function admComputeStats(root, users) {
  const all = Object.entries(users || {}).map(([id, u]) => ({ id, ...(u || {}) }));
  const nonAdmin = all.filter(u => u.role !== "ADMIN");
  const donors = all.filter(u => u.role === "DONOR");
  const hospitals = all.filter(u => u.role === "HOSPITAL");

  const kyc = { VERIFIED: 0, PENDING: 0, REJECTED: 0 };
  nonAdmin.forEach(u => {
    const st = String(u.isVerified || "").toLowerCase();
    if (st === "true") kyc.VERIFIED++;
    else if (st === "rejected") kyc.REJECTED++;
    else kyc.PENDING++;
  });

  const requests = Object.entries(root.emergency_requests || {}).map(([id, r]) => ({ id, ...(r || {}) }));
  const activeReqs = requests
    .filter(r => r.status === "ACTIVE")
    .sort((a, b) => (a.urgencyLevel || 3) - (b.urgencyLevel || 3) || (b.timestamp || 0) - (a.timestamp || 0));
  const fulfilledReqs = requests.filter(r => r.status === "FULFILLED").length;
  const nb = Object.entries(root.normal_broadcasts || {})
    .map(([id, b]) => ({ id, ...(b || {}) }))
    .filter(b => b.status === "ACTIVE");

  const apps = [];
  Object.entries(root.applicants || {}).forEach(([reqId, byDonor]) => {
    Object.entries(byDonor || {}).forEach(([uid, a]) => {
      if (a) apps.push({ reqId, uid, ...a });
    });
  });
  const appStatus = { PENDING: 0, APPROVED: 0, ARRIVED: 0, DONATING: 0, COMPLETED: 0, REJECTED: 0, CANCELLED: 0, NOT_ELIGIBLE: 0 };
  apps.forEach(a => {
    const st = String(a.status || "PENDING").toUpperCase();
    appStatus[st] = (appStatus[st] || 0) + 1;
  });

  const history = [];
  Object.entries(root.donorHistory || {}).forEach(([uid, entries]) => {
    Object.entries(entries || {}).forEach(([key, h]) => {
      if (!h) return;
      const st = String(h.status || "").toUpperCase();
      if (["GAGAL", "DIBATALKAN", "DITOLAK", "CANCELLED"].includes(st)) return;
      history.push({ uid, key, ...h });
    });
  });
  const donorSet = new Set(history.map(h => h.uid));
  const timestamps = history.map(h => Number(h.timestamp)).filter(Boolean);
  const latestDonationTs = timestamps.length ? Math.max(...timestamps) : 0;

  const bloodCounts = {};
  BLOOD_TYPES.forEach(t => { bloodCounts[t] = 0; });
  donors.forEach(d => { if (bloodCounts[d.bloodType] != null) bloodCounts[d.bloodType]++; });

  const requestedBlood = {};
  activeReqs.forEach(r => {
    const t = String(r.bloodType || "").trim();
    if (t) requestedBlood[t] = (requestedBlood[t] || 0) + 1;
  });

  const cities = {};
  donors.forEach(d => {
    const city = String(d.addressCity || "").trim();
    if (city && !/belum diatur/i.test(city)) cities[city] = (cities[city] || 0) + 1;
  });
  const topCities = Object.entries(cities)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([label, value]) => ({ label, value }));

  const urgency = { HIGH: 0, MID: 0, LOW: 0 };
  activeReqs.forEach(r => {
    const u = ["HIGH", "MID", "LOW"].includes(r.urgency) ? r.urgency : "LOW";
    urgency[u]++;
  });

  const monthNames = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const monthly = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    monthly.push({ label: monthNames[d.getMonth()], key: `${d.getFullYear()}-${d.getMonth()}`, value: 0 });
  }
  const monthMap = {};
  monthly.forEach(m => { monthMap[m.key] = m; });
  history.forEach(h => {
    const t = Number(h.timestamp);
    if (!t) return;
    const d = new Date(t);
    const m = monthMap[`${d.getFullYear()}-${d.getMonth()}`];
    if (m) m.value++;
  });

  let lowTypes = 0, hospitalsLow = 0;
  hospitals.forEach(h => {
    const low = BLOOD_TYPES.filter(t => {
      const val = Number((h.stock || {})[t] || 0);
      const min = Number((h.stock_min || {})[t] || 0);
      return min > 0 && val < min;
    });
    if (low.length) { lowTypes += low.length; hospitalsLow++; }
  });

  const available = Object.entries(root.available_donors || {}).filter(([, d]) => d);
  const availableActive = available.filter(([, d]) => d.updatedAt && Date.now() - Number(d.updatedAt) < 30 * 60 * 1000).length;
  const notifications = Object.values(root.broadcast_notifications || {}).filter(Boolean);
  const notif24h = notifications.filter(n => n.timestamp && Date.now() - Number(n.timestamp) < 24 * 60 * 60 * 1000).length;
  const rooms = Object.values(root.chats || {});
  const chatMessages = rooms.reduce((sum, c) => sum + Object.keys((c && c.messages) || {}).length, 0);

  return {
    all, nonAdmin, donors, hospitals, kyc, requests, activeReqs, fulfilledReqs, nb,
    apps, appStatus, history, donorSet, latestDonationTs, bloodCounts, requestedBlood,
    topCities, urgency, monthly, lowTypes, hospitalsLow, available, availableActive,
    notif24h, rooms, chatMessages,
  };
}

function admRenderInsights(page, s) {
  const set = (sel, html) => { const el = page.querySelector(sel); if (el) el.innerHTML = html; };
  const donorVerified = s.donors.filter(d => String(d.isVerified).toLowerCase() === "true").length;
  const hospVerified = s.hospitals.filter(d => String(d.isVerified).toLowerCase() === "true").length;
  const completion = admPct(s.appStatus.COMPLETED, s.apps.length);
  const verifiedPct = admPct(s.kyc.VERIFIED, s.nonAdmin.length);
  const avgDonation = s.donors.length ? s.history.length / s.donors.length : 0;

  const kpis = [
    { icon: "🩸", label: "Pendonor terdaftar", value: s.donors.length, sub: `${donorVerified} terverifikasi` },
    { icon: "🏥", label: "Rumah sakit", value: s.hospitals.length, sub: `${hospVerified} terverifikasi` },
    { icon: "✅", label: "Donasi tercatat", value: s.history.length, sub: `${s.donorSet.size} pendonor unik` },
    { icon: "📝", label: "Pelamar donor", value: s.apps.length, sub: `${completion}% selesai` },
    { icon: "🚨", label: "Darurat aktif", value: s.activeReqs.length, sub: `${s.urgency.HIGH} prioritas tinggi` },
    { icon: "🪪", label: "KYC menunggu", value: s.kyc.PENDING, sub: `${verifiedPct}% akun terverifikasi` },
    { icon: "📡", label: "Donor siaga", value: s.available.length, sub: `${s.availableActive} aktif <30 mnt` },
    { icon: "💬", label: "Ruang chat", value: s.rooms.length, sub: `${admNum(s.chatMessages)} pesan tersimpan` },
  ];
  set("#adm-kpis", kpis.map(k => `
    <div class="adm-kpi">
      <span class="adm-kpi-icon">${k.icon}</span>
      <div class="adm-kpi-body">
        <small>${esc(k.label)}</small>
        <strong>${admNum(k.value)}</strong>
        <span class="adm-kpi-sub">${esc(k.sub)}</span>
      </div>
    </div>`).join(""));

  const bloodItems = BLOOD_TYPES.map((t, i) => ({ label: t, value: s.bloodCounts[t], color: ADM_PALETTE[i % ADM_PALETTE.length] }));
  set("#adm-chart-blood", admDonut(bloodItems, { label: "Pendonor" }));

  set("#adm-chart-kyc", admDonut([
    { label: "Terverifikasi", value: s.kyc.VERIFIED, color: "#16a34a" },
    { label: "Menunggu", value: s.kyc.PENDING, color: "#f0ad45" },
    { label: "Ditolak", value: s.kyc.REJECTED, color: "#dc2626" },
  ], { label: "Akun" }));

  set("#adm-chart-donations", admColumns(s.monthly.map((m, i) => ({
    label: m.label, value: m.value, color: ADM_PALETTE[i % ADM_PALETTE.length],
  }))));

  const appItems = [
    { label: "Menunggu", value: s.appStatus.PENDING, color: "#f0ad45" },
    { label: "Disetujui", value: s.appStatus.APPROVED, color: "#1976d2" },
    { label: "Tiba di RS", value: s.appStatus.ARRIVED, color: "#0d9488" },
    { label: "Sedang donor", value: s.appStatus.DONATING, color: "#d32f2f" },
    { label: "Selesai", value: s.appStatus.COMPLETED, color: "#16a34a" },
    { label: "Ditolak / batal", value: s.appStatus.REJECTED + s.appStatus.CANCELLED, color: "#64748b" },
    { label: "Tidak layak", value: s.appStatus.NOT_ELIGIBLE, color: "#dc2626" },
  ];
  set("#adm-chart-applicants", admHBars(appItems));

  set("#adm-chart-urgency", admHBars([
    { label: "Prioritas tinggi", value: s.urgency.HIGH, color: "#dc2626" },
    { label: "Prioritas sedang", value: s.urgency.MID, color: "#f0ad45" },
    { label: "Prioritas biasa", value: s.urgency.LOW, color: "#16a34a" },
  ]));

  set("#adm-chart-cities", admHBars(s.topCities.map((c, i) => ({
    label: c.label, value: c.value, color: ADM_PALETTE[(i + 4) % ADM_PALETTE.length], suffix: " pendonor",
  }))));

  const ops = [
    { icon: "🩸", title: "Stok di bawah batas", value: `${s.lowTypes} jenis · ${s.hospitalsLow} RS` },
    { icon: "📡", title: "Donor siaga", value: `${s.available.length} terdaftar · ${s.availableActive} aktif` },
    { icon: "💬", title: "Percakapan", value: `${s.rooms.length} room · ${admNum(s.chatMessages)} pesan` },
    { icon: "🔔", title: "Notifikasi darurat 24 jam", value: `${s.notif24h} notifikasi` },
    { icon: "✅", title: "Permintaan tercukupi", value: `${s.fulfilledReqs} dari ${s.requests.length}` },
    { icon: "📊", title: "Rata-rata donasi/pendonor", value: `${avgDonation.toFixed(1)} donasi` },
  ];
  set("#adm-ops", ops.map(o => `
    <div class="adm-ops-row">
      <span class="adm-ops-icon">${o.icon}</span>
      <div><small>${esc(o.title)}</small><strong>${esc(o.value)}</strong></div>
    </div>`).join(""));

  const topBlood = Object.entries(s.bloodCounts).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])[0];
  const topRequested = Object.entries(s.requestedBlood).sort((a, b) => b[1] - a[1])[0];
  const insightRows = [
    { icon: "🩸", label: "Golongan darah pendonor terbanyak", value: topBlood ? `${topBlood[0]} · ${topBlood[1]} orang` : "Belum ada data" },
    { icon: "🚨", label: "Golongan paling dibutuhkan", value: topRequested ? `${topRequested[0]} · ${topRequested[1]} siaran aktif` : "Tidak ada permintaan aktif" },
    { icon: "✅", label: "Penyelesaian pelamar", value: s.apps.length ? `${completion}% (${s.appStatus.COMPLETED}/${s.apps.length})` : "Belum ada pelamar" },
    { icon: "🪪", label: "Akun terverifikasi", value: s.nonAdmin.length ? `${verifiedPct}% (${s.kyc.VERIFIED}/${s.nonAdmin.length})` : "Belum ada akun" },
    { icon: "📍", label: "Kota pendonor terbanyak", value: s.topCities[0] ? `${s.topCities[0].label} · ${s.topCities[0].value} pendonor` : "Belum ada data kota" },
    { icon: "🕒", label: "Donasi terakhir", value: s.latestDonationTs ? fmtAgo(s.latestDonationTs) : "Belum ada donasi" },
  ];
  set("#adm-insight-list", insightRows.map(r => `
    <li class="adm-insight-row">
      <span class="adm-insight-icon">${r.icon}</span>
      <div><small>${esc(r.label)}</small><strong>${esc(r.value)}</strong></div>
    </li>`).join(""));

  const updated = page.querySelector("#adm-updated");
  if (updated) updated.textContent = `Diperbarui ${fmtTime(Date.now())}`;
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

    <section class="adm-insights">
      <div class="section-head">
        <div>
          <h3>📊 Statistik &amp; Insight</h3>
          <small class="muted">Ringkasan operasional platform secara real-time</small>
        </div>
        <small class="muted" id="adm-updated"></small>
      </div>

      <div class="adm-kpi-grid" id="adm-kpis">
        <div class="empty">Memuat statistik…</div>
      </div>

      <div class="adm-chart-grid">
        <div class="card adm-chart-card">
          <div class="card-inner">
            <div class="adm-chart-head"><div><strong>Komposisi Golongan Darah</strong><small>Pendonor terdaftar</small></div></div>
            <div id="adm-chart-blood"></div>
          </div>
        </div>
        <div class="card adm-chart-card">
          <div class="card-inner">
            <div class="adm-chart-head"><div><strong>Status Verifikasi KYC</strong><small>Seluruh akun non-admin</small></div></div>
            <div id="adm-chart-kyc"></div>
          </div>
        </div>
        <div class="card adm-chart-card adm-span-2">
          <div class="card-inner">
            <div class="adm-chart-head"><div><strong>Tren Donasi 6 Bulan</strong><small>Berdasarkan riwayat donasi berhasil</small></div></div>
            <div id="adm-chart-donations"></div>
          </div>
        </div>
        <div class="card adm-chart-card">
          <div class="card-inner">
            <div class="adm-chart-head"><div><strong>Funnel Pelamar Donor</strong><small>Status seluruh pendaftaran</small></div></div>
            <div id="adm-chart-applicants"></div>
          </div>
        </div>
        <div class="card adm-chart-card">
          <div class="card-inner">
            <div class="adm-chart-head"><div><strong>Urgensi Darurat Aktif</strong><small>Distribusi prioritas siaran</small></div></div>
            <div id="adm-chart-urgency"></div>
          </div>
        </div>
        <div class="card adm-chart-card adm-span-2">
          <div class="card-inner">
            <div class="adm-chart-head"><div><strong>Kota Pendonor Teratas</strong><small>5 kota dengan pendonor terbanyak</small></div></div>
            <div id="adm-chart-cities"></div>
          </div>
        </div>
        <div class="card adm-chart-card">
          <div class="card-inner">
            <div class="adm-chart-head"><div><strong>Ringkasan Operasional</strong><small>Kesiapan layanan saat ini</small></div></div>
            <div class="adm-ops" id="adm-ops"></div>
          </div>
        </div>
        <div class="card adm-chart-card">
          <div class="card-inner">
            <div class="adm-chart-head"><div><strong>💡 Insight Cepat</strong><small>Parameter penting untuk pengambilan keputusan</small></div></div>
            <ul class="adm-insight-list" id="adm-insight-list"></ul>
          </div>
        </div>
      </div>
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
    { key: ["applicants"], path: "applicants" },
    { key: ["donorHistory"], path: "donorHistory" },
    { key: ["available_donors"], path: "available_donors" },
    { key: ["broadcast_notifications"], path: "broadcast_notifications" },
  ], (root) => {
    const users = root.Users || {};
    const priv = root.PrivateUsers || {};
    // Pindahkan sisa foto lama yang masih tersimpan di /Users.
    Object.entries(users).forEach(([id, u]) => migrateKycPhotos(id, u));
    // Gabungkan foto KYC dari /PrivateUsers untuk keperluan verifikasi admin.
    Object.keys(priv).forEach(id => { users[id] = { ...(users[id] || {}), ...priv[id] }; });

    // Statistik & chart diperbarui setiap snapshot tiba.
    admRenderInsights(page, admComputeStats(root, users));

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
      const shareText = `🚨 [${urgText}] DIBUTUHKAN DONOR DARAH ${r.bloodType} (${broadcastTargetBags(r)} kantong)\n🏥 ${r.hospitalName || "Rumah Sakit"}${r.locationLabel ? " — " + r.locationLabel : ""}${r.message ? "\n📝 " + r.message : ""}\n\nLihat siaran lengkap: ${broadcastUrl}`;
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
            <span class="bags">${esc(broadcastProgressLabel(r))}</span>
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
            ? `<small class="muted">📄 No. Izin: <b>${esc(u.licenseNumber || "-")}</b> · Jam: ${esc(normalizeTimeValue(u.openTime, "-"))}–${esc(normalizeTimeValue(u.closeTime, "-"))}</small>`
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
