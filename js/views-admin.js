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

// ---------------------------------------------------------------- STATUS PENDONOR (ELIGIBILITY)
// Ringkas status penangguhan seorang pendonor dari field yang dipakai
// DonorEligibility.evaluate: ineligibleUntil, eligibilityUntil, dan
// offlineDeferralUntil (kompatibilitas data lama).
function adminDonorDeferralInfo(user, history) {
  const now = Date.now();
  const toMs = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const until = Math.max(
    toMs(user.ineligibleUntil),
    toMs(user.eligibilityUntil),
    toMs(user.offlineDeferralUntil),
    0
  );
  const active = until > now;
  const explicitUntil = Math.max(
    toMs(user.ineligibleUntil),
    toMs(user.offlineDeferralUntil)
  );
  // Hanya penangguhan eksplisit yang dapat dibuka admin. Masa pemulihan
  // pasca-donor (eligibilityUntil) tetap ditampilkan, tetapi tidak dapat
  // dihapus karena terkait keselamatan medis dan riwayat donor.
  const canLift = explicitUntil > now;
  const isDeferral = canLift
    || (explicitUntil > 0 && !!String(user.ineligibleReason || "").trim());

  let reason = String(
    user.ineligibleReason || user.eligibilityReason || user.offlineDeferralReason || ""
  ).trim();
  let hospitalName = "";
  let hospitalId = "";

  // Cari catatan check-up / pembatalan yang memicu penangguhan. Prioritaskan
  // riwayat dengan timestamp paling dekat dengan waktu penangguhan dicatat.
  const entries = Object.entries(history || {})
    .map(([key, h]) => ({ key, ...(h && typeof h === "object" ? h : {}) }))
    .filter(h => h && typeof h === "object");
  const triggerStatuses = new Set(["GAGAL", "NOT_ELIGIBLE", "DIBATALKAN", "REJECTED", "DITOLAK"]);
  const isTrigger = (h) => triggerStatuses.has(String(h.status || "").toUpperCase());

  if (isDeferral) {
    const since = toMs(user.ineligibleSince) || toMs(user.eligibilityUpdatedAt);
    const candidates = entries.filter(isTrigger);
    let trigger = null;

    // 1) Catatan riwayat yang menyimpan timestamp penangguhan sama.
    if (explicitUntil > 0) {
      trigger = candidates
        .filter(h => {
          const hu = toMs(h.ineligibleUntil);
          return hu > 0 && Math.abs(hu - explicitUntil) < 60 * 1000;
        })
        .sort((a, b) => toMs(b.timestamp) - toMs(a.timestamp))[0] || null;
    }
    // 2) Catatan check-up yang tercatat pada waktu penangguhan dibuat.
    if (!trigger && since) {
      trigger = candidates
        .filter(h => Math.abs(toMs(h.timestamp) - since) <= 10 * 60 * 1000)
        .sort((a, b) => Math.abs(toMs(a.timestamp) - since) - Math.abs(toMs(b.timestamp) - since))[0] || null;
    }
    // 3) Riwayat gagal yang masih membawa timestamp penangguhan aktif.
    if (!trigger && explicitUntil > now) {
      trigger = candidates
        .filter(h => toMs(h.ineligibleUntil) > now)
        .sort((a, b) => toMs(b.timestamp) - toMs(a.timestamp))[0] || null;
    }
    if (trigger) {
      if (!reason) reason = String(trigger.rejectionReason || trigger.reason || "").trim();
      hospitalName = String(trigger.hospitalName || "").trim();
      hospitalId = String(trigger.hospitalId || "").trim();
    }
  }

  if (active && !reason) {
    reason = "Penangguhan aktif tanpa alasan yang tercatat.";
  }

  return {
    active,
    canLift,
    isDeferral,
    until,
    durationText: active ? fmtRemainingDuration(until - now) : "",
    reason,
    hospitalName,
    hospitalId,
    clearedAt: toMs(user.deferralClearedAt),
    clearedBy: String(user.deferralClearedByName || user.deferralClearedBy || "").trim(),
    clearReason: String(user.deferralClearReason || "").trim(),
  };
}

registerRoute("admin/donors", (view) => {
  const page = renderShell(view);
  let searchTerm = "";
  let statusFilter = "";
  let donors = [];

  page.innerHTML = `
    <div class="section-head">
      <div>
        <h3>🛡️ Status Pendonor</h3>
        <small class="muted">Kelola kelayakan donor dan buka penangguhan setelah verifikasi ulang.</small>
      </div>
      ${backButtonHTML("#/profile")}
    </div>
    <div class="ah-toolbar">
      <div class="ah-filters">
        <input class="input" id="ad-search" type="search" placeholder="Cari nama, email, atau golongan darah…" autocomplete="off">
        <select class="input" id="ad-status" aria-label="Filter status kelayakan">
          <option value="">Semua Status</option>
          <option value="deferred">Ditangguhkan / Tidak Layak</option>
          <option value="eligible">Layak Donor</option>
        </select>
      </div>
    </div>
    <p class="ah-count muted small" id="ad-count">Memuat data pendonor…</p>
    <section id="ad-list" class="feed" aria-label="Daftar status pendonor"></section>`;

  const listHost = page.querySelector("#ad-list");
  const countEl = page.querySelector("#ad-count");
  const searchInput = page.querySelector("#ad-search");
  const statusSelect = page.querySelector("#ad-status");

  function refreshDeferrals() {
    donors.forEach(d => { d.deferral = adminDonorDeferralInfo(d.user, d.history); });
  }

  function render() {
    refreshDeferrals();
    const q = searchTerm.trim().toLowerCase();
    const rows = donors.filter(d => {
      if (statusFilter === "deferred" && !d.deferral.active) return false;
      if (statusFilter === "eligible" && d.deferral.active) return false;
      if (!q) return true;
      const u = d.user;
      return [u.name, u.email, u.phone, u.bloodType]
        .some(v => String(v || "").toLowerCase().includes(q));
    });

    const deferredCount = donors.filter(d => d.deferral.active).length;
    countEl.textContent = `${rows.length} dari ${donors.length} pendonor ditampilkan · ${deferredCount} sedang ditangguhkan`;

    listHost.innerHTML = rows.length ? rows.map(d => {
      const u = d.user;
      const dep = d.deferral;
      const kyc = kycStatusOf(u);
      const kycBadge = kyc === "VERIFIED"
        ? '<span class="badge badge-ok">✓ KYC Terverifikasi</span>'
        : kyc === "REJECTED"
        ? '<span class="badge badge-urgent">✕ KYC Ditolak</span>'
        : '<span class="badge badge-mid">⏳ Menunggu KYC</span>';
      const statusBadgeHTML = dep.active
        ? `<span class="badge ${dep.isDeferral ? "badge-urgent" : "badge-mid"}">✕ Tidak Layak / Ditangguhkan</span>`
        : '<span class="badge badge-ok">✓ Layak Donor</span>';

      return `
      <article class="donor-status-card ${dep.active ? (dep.canLift ? "is-deferred" : "is-recovery") : "is-eligible"}" data-donor-uid="${esc(d.uid)}">
        <div class="ds-head">
          <div class="avatar big">${esc(initials(u.name || "?"))}</div>
          <div class="ds-info">
            <div class="ds-title-row">
              <strong>${esc(u.name || "Pendonor")}</strong>
              <span class="ah-blood" title="Golongan darah">${esc(u.bloodType || "-")}</span>
              ${kycBadge}
            </div>
            <small class="muted">✉️ ${esc(u.email || "-")} · 📱 ${esc(u.phone || "-")}</small>
            <div class="kyc-status-row ds-status-row">
              ${statusBadgeHTML}
              ${dep.active
                ? `<small class="muted">Sisa <b>${esc(dep.durationText)}</b> · hingga ${esc(fmtDateTime(dep.until))}</small>`
                : ""}
            </div>
            ${dep.active && dep.reason
              ? `<div class="banner ${dep.isDeferral ? "danger" : "warn"} small ds-reason"><b>Alasan:</b> ${esc(dep.reason)}</div>`
              : ""}
            ${dep.active && (dep.hospitalName || dep.hospitalId)
              ? `<small class="muted">🏥 Dipicu oleh: <b>${esc(dep.hospitalName || dep.hospitalId)}</b></small>`
              : ""}
            ${dep.active && !dep.canLift
              ? `<small class="muted">🔒 Masa pemulihan medis pasca-donor — tidak dapat dibuka dari panel ini.</small>`
              : ""}
            ${dep.clearedAt
              ? `<div class="ds-audit">↺ Status pernah dipulihkan admin ${esc(fmtDateTime(dep.clearedAt))}${dep.clearedBy ? ` oleh ${esc(dep.clearedBy)}` : ""}${dep.clearReason ? ` — ${esc(dep.clearReason)}` : ""}</div>`
              : ""}
          </div>
        </div>
        ${dep.canLift
          ? `<div class="action-row wrap">
              <button type="button" class="btn btn-sm btn-primary" data-restore-donor="${esc(d.uid)}">🔓 Buka Penangguhan (Pulihkan Status)</button>
            </div>`
          : ""}
      </article>`;
    }).join("") : `<div class="empty">${(searchTerm || statusFilter)
      ? "Tidak ada pendonor yang cocok dengan pencarian/filter."
      : "Belum ada akun pendonor terdaftar."}</div>`;

    listHost.querySelectorAll("[data-restore-donor]").forEach(btn => {
      btn.onclick = () => restoreDonorEligibility(btn.dataset.restoreDonor, btn);
    });
  }

  async function restoreDonorEligibility(uid, btn) {
    const item = donors.find(d => d.uid === uid);
    if (!item || !item.deferral.canLift) return;
    const u = item.user;
    const dep = item.deferral;
    if (btn) btn.disabled = true;
    try {
      const note = await reasonDialog({
        title: "Buka Penangguhan & Pulihkan Status",
        message:
          `Pendonor: ${u.name || "Pendonor"}\n` +
          `Status saat ini: Tidak Layak / Ditangguhkan${dep.reason ? `\nAlasan: ${dep.reason}` : ""}` +
          `${dep.until ? `\nBerlaku hingga: ${fmtDateTime(dep.until)}` : ""}` +
          `${dep.hospitalName || dep.hospitalId ? `\nDipicu oleh: ${dep.hospitalName || dep.hospitalId}` : ""}` +
          `\n\nStatus kelayakan akan dipulihkan agar pendonor dapat segera mendaftar ke siaran kembali. ` +
          `Tindakan ini dicatat untuk audit.`,
        options: [
          "Kesalahan input check-up oleh pihak RS - diverifikasi via CS",
          "Pendonor telah menjalani pemeriksaan ulang dan dinyatakan layak",
          "Koreksi data penangguhan oleh admin",
        ],
        placeholder: "Tulis catatan audit / alasan pemulihan…",
        okLabel: "Ya, Pulihkan Status",
        danger: false,
        minLen: 5,
      });
      if (note === null) return;

      const now = Date.now();
      const adminName = (App.profile && (App.profile.name || App.profile.email)) || "Admin";
      await db.ref("Users/" + uid).update({
        eligibilityStatus: "ELIGIBLE",
        eligibilityReason: null,
        eligibilityUntil: null,
        eligibilityUpdatedAt: now,
        offlineDeferralUntil: null,
        offlineDeferralReason: null,
        ineligibleUntil: null,
        ineligibleReason: null,
        ineligibleDurationText: null,
        ineligibleSince: null,
        deferralClearedBy: App.user.uid,
        deferralClearedByName: adminName,
        deferralClearedAt: now,
        deferralClearReason: note.trim(),
      });
      toast(`Status ${u.name || "pendonor"} dipulihkan. Pendonor dapat kembali mendaftar.`, "success");
    } catch (err) {
      toast("Gagal memulihkan status pendonor: " + (err.message || err), "error");
    } finally {
      if (btn && btn.isConnected) btn.disabled = false;
    }
  }

  searchInput.addEventListener("input", () => { searchTerm = searchInput.value; render(); });
  statusSelect.addEventListener("change", () => { statusFilter = statusSelect.value; render(); });

  // Perbarui sisa durasi & status secara berkala tanpa menunggu perubahan data.
  const ticker = setInterval(() => { if (donors.length) render(); }, 30000);
  addRouteCleanup(() => clearInterval(ticker));

  onNodes([
    { key: ["Users"], path: "Users" },
    { key: ["PrivateUsers"], path: "PrivateUsers" },
    { key: ["donorHistory"], path: "donorHistory" },
  ], (root) => {
    const users = root.Users || {};
    const priv = root.PrivateUsers || {};
    Object.keys(priv).forEach(id => {
      users[id] = { ...(users[id] || {}), ...(priv[id] || {}) };
    });
    donors = Object.entries(users)
      .filter(([, u]) => u && u.role === "DONOR")
      .map(([uid, u]) => {
        const history = (root.donorHistory || {})[uid] || {};
        return { uid, user: u, history, deferral: adminDonorDeferralInfo(u, history) };
      })
      .sort((a, b) => {
        if (a.deferral.active !== b.deferral.active) return a.deferral.active ? -1 : 1;
        if (a.deferral.active && b.deferral.active && a.deferral.until !== b.deferral.until) {
          return b.deferral.until - a.deferral.until;
        }
        return String(a.user.name || "").localeCompare(String(b.user.name || ""), "id");
      });
    render();
  }, () => {
    countEl.textContent = "Gagal memuat data pendonor. Periksa izin akses admin.";
    listHost.innerHTML = `<div class="empty">Data status pendonor tidak dapat dimuat.</div>`;
  });
});

// ---------------------------------------------------------------- RIWAYAT BROADCAST & DONASI (GLOBAL)
// Badge status donasi disederhanakan menjadi empat tahap yang mudah dibaca admin.
function ahDonationBadge(raw) {
  const k = String(raw || "").toUpperCase();
  if (["COMPLETED", "BERHASIL", "SELESAI"].includes(k)) {
    return { key: "SELESAI", label: "✓ Selesai", cls: "badge-ok" };
  }
  if (["CANCELLED", "DIBATALKAN"].includes(k)) {
    return { key: "DIBATALKAN", label: "✕ Dibatalkan", cls: "badge-low" };
  }
  if (["GAGAL", "NOT_ELIGIBLE", "REJECTED", "DITOLAK"].includes(k)) {
    return { key: "GAGAL", label: "⚠ Gagal Check-up", cls: "badge-urgent" };
  }
  return { key: "BERJALAN", label: "⏳ Berjalan", cls: "badge-info" };
}

// Status broadcast darurat + siaran stok rutin dalam satu kosakata filter.
function ahBroadcastBadge(kind, raw) {
  if (kind === "stock") return { key: "STOK", label: "📦 Stok Rutin Aktif", cls: "badge-info" };
  const k = String(raw || "ACTIVE").toUpperCase();
  if (k === "ACTIVE") return { key: "AKTIF", label: "🚨 Aktif", cls: "badge-urgent" };
  if (["COMPLETED", "FULFILLED", "TERPENUHI"].includes(k)) {
    return { key: "SELESAI", label: "✓ Selesai / Terpenuhi", cls: "badge-ok" };
  }
  if (k === "CANCELLED") return { key: "DIBATALKAN", label: "✕ Dibatalkan", cls: "badge-low" };
  return { key: "LAIN", label: statusLabel(k), cls: "badge-low" };
}

// Semua siaran darurat + stok rutin dari SELURUH rumah sakit (tanpa filter UID).
function ahBuildBroadcasts(root, users) {
  const items = [];
  Object.entries(root.emergency_requests || {}).forEach(([id, r]) => {
    if (!r) return;
    const hosp = users[r.hospitalId] || {};
    items.push({
      id,
      kind: "emergency",
      hospitalId: r.hospitalId || "",
      raw: r,
      hospital: r.hospitalName || hosp.name || "Rumah Sakit",
      bloodType: r.bloodType || "-",
      urgency: r.urgency || "LOW",
      bags: broadcastProgressLabel(r),
      timestamp: Number(r.timestamp || r.updatedAt || 0),
      status: ahBroadcastBadge("emergency", r.status),
    });
  });
  Object.entries(root.normal_broadcasts || {}).forEach(([id, b]) => {
    if (!b) return;
    const hosp = users[id] || {};
    const needed = BLOOD_TYPES.filter(t => (b.needs || {})[t]);
    items.push({
      id,
      kind: "stock",
      hospitalId: b.hospitalId || id,
      raw: b,
      hospital: b.hospitalName || hosp.name || "Rumah Sakit",
      bloodType: needed.length ? needed.join(", ") : "—",
      urgency: "",
      bags: needed.length ? `${needed.length} golongan dibutuhkan` : "Tidak ada golongan ditandai",
      timestamp: Number(b.timestamp || b.updatedAt || 0),
      status: ahBroadcastBadge("stock", b.status),
    });
  });
  return items.sort((a, b) => b.timestamp - a.timestamp);
}

// Gabungkan riwayat final (donorHistory) dengan pengajuan aktif (applicants)
// agar status "Berjalan" juga terlihat, tanpa menduplikasi catatan final.
function ahBuildDonations(root, users) {
  const items = [];
  const seen = new Set();
  Object.entries(root.donorHistory || {}).forEach(([uid, entries]) => {
    Object.entries(entries || {}).forEach(([key, h]) => {
      if (!h) return;
      const u = users[uid] || {};
      const requestId = String(h.requestId || "");
      if (requestId) seen.add(requestId + "::" + uid);
      items.push({
        id: uid + "::" + key,
        kind: "history",
        donorUid: uid,
        requestId,
        historyKey: key,
        raw: h,
        donor: h.donorName || u.name || "Pendonor",
        hospital: h.hospitalName || (users[h.hospitalId] || {}).name || "Rumah Sakit",
        bloodType: h.bloodType || u.bloodType || "-",
        timestamp: Number(h.timestamp || h.arrivedAt || 0),
        status: ahDonationBadge(h.status),
        source: "Riwayat",
      });
    });
  });
  Object.entries(root.applicants || {}).forEach(([reqId, byDonor]) => {
    Object.entries(byDonor || {}).forEach(([uid, a]) => {
      if (!a) return;
      const key = reqId + "::" + uid;
      const status = ahDonationBadge(a.status);
      if (status.key !== "BERJALAN" && seen.has(key)) return;
      const u = users[uid] || {};
      items.push({
        id: key,
        kind: "applicant",
        donorUid: uid,
        requestId: reqId,
        raw: a,
        donor: a.donorName || u.name || "Pendonor",
        hospital: a.hospitalName || (users[a.hospitalId] || {}).name || "Rumah Sakit",
        bloodType: a.bloodType || u.bloodType || "-",
        timestamp: Number(a.applyTime || a.approvedAt || a.arrivedAt || 0),
        status,
        source: status.key === "BERJALAN" ? "Pengajuan" : "Riwayat",
      });
    });
  });
  return items.sort((a, b) => b.timestamp - a.timestamp);
}

// ---------------------------------------------------------------- INSPEKSI DETAIL (READ-ONLY)
function ahBloodPill(type) {
  const t = String(type || "-");
  return `<span class="blood-pill sm ${t.replace("+", "pos").replace("-", "neg")}">${esc(t)}</span>`;
}

// Ambil hasil check-up terbaru milik satu pendonor untuk siaran tertentu.
function ahCheckupFor(results, requestId) {
  const all = Object.entries(results || {}).map(([key, v]) => ({ key: Number(key), ...(v || {}) }));
  const rid = String(requestId || "");
  let rows = all.filter(r => String(r.requestId || "") === rid);
  if (!rows.length && rid) rows = all; // toleransi data lama tanpa requestId
  rows.sort((a, b) => Number(b.checkedAt || b.key || 0) - Number(a.checkedAt || a.key || 0));
  return rows[0] || null;
}

// Data check-up & check-in dibaca saat detail dibuka saja, agar halaman daftar
// tetap ringan meski riwayat check-up terus bertambah.
async function ahLoadDonorInspection(donorUid) {
  const out = { results: {}, checkin: null };
  if (!donorUid) return out;
  try {
    const [resultsSnap, checkinSnap] = await Promise.all([
      db.ref("checkupResults/" + donorUid).once("value"),
      db.ref("checkins/" + donorUid).once("value"),
    ]);
    out.results = resultsSnap.val() || {};
    out.checkin = checkinSnap.val() || null;
  } catch (e) { /* data inspeksi opsional — tampilkan info yang tersedia */ }
  return out;
}

function ahCheckupOutcome(ck) {
  if (!ck) return { cls: "badge-low", label: "Belum ada data check-up" };
  return ck.eligible
    ? { cls: "badge-ok", label: "✓ Lolos check-up" }
    : { cls: "badge-urgent", label: "✕ Tidak lolos check-up" };
}

function ahVitalsGrid(ck) {
  if (!ck) return "";
  const cell = (label, value, unit) => `
    <div class="ah-vital"><small>${esc(label)}</small><strong>${value ? esc(value) + (unit || "") : "-"}</strong></div>`;
  const when = ck.checkedAtStr || (ck.checkedAt ? fmtDateTime(ck.checkedAt) : "");
  return `
    <div class="ah-vitals">
      ${cell("Sistolik", ck.systolic, " mmHg")}
      ${cell("Diastolik", ck.diastolic, " mmHg")}
      ${cell("Hemoglobin", ck.hemoglobin, " g/dL")}
      ${cell("Nadi", ck.pulse, " bpm")}
      ${cell("Suhu", ck.temperature, " °C")}
      ${cell("Berat", ck.weight, " kg")}
    </div>
    <p class="muted small">Kondisi fit: <b>${ck.fit ? "Ya" : "Tidak"}</b> · Konsumsi obat: <b>${ck.medication ? "Ya" : "Tidak"}</b>${when ? ` · Diperiksa ${esc(when)}` : ""}</p>
    ${ck.notes ? `<p class="muted small">📝 ${esc(ck.notes)}</p>` : ""}`;
}

function ahTimeline(steps) {
  return `<ol class="ah-timeline">${steps.map(s => `
    <li class="${s.done ? "done" : ""}">
      <span class="ah-dot">${s.done ? "✓" : "•"}</span>
      <div class="ah-step">
        <strong>${esc(s.label)}</strong>
        <small class="muted">${esc(s.meta || "Belum tercatat")}</small>
      </div>
    </li>`).join("")}</ol>`;
}

function ahOpenBroadcastDetail(item, root) {
  const body = document.createElement("div");
  body.className = "ah-detail";
  body.innerHTML = `<div class="empty">Memuat detail siaran…</div>`;
  modal({
    title: item.kind === "stock" ? "Detail Siaran Stok Rutin" : "Detail Siaran Darurat",
    body,
    wide: true,
    actions: [{ label: "← Kembali", value: null }],
  });

  const r = item.raw || {};
  const users = root.Users || {};
  const hospital = users[item.hospitalId] || {};
  const isStock = item.kind === "stock";
  const needTypes = BLOOD_TYPES.filter(t => (r.needs || {})[t]);
  const address = formatFullAddress(hospital) || r.locationLabel || hospital.locationLabel || "";
  const created = r.timestamp || r.createdAt || 0;
  const updated = r.updatedAt || 0;
  const closed = r.completedAt || r.cancelledAt || r.closedAt || 0;
  const closeReason = r.closeReason || r.cancelReason || r.cancellationReason || "";

  const donorRowsPromise = isStock ? Promise.resolve([]) : (async () => {
    const appMap = new Map(Object.entries((root.applicants || {})[item.id] || {}).filter(([, a]) => a));
    // Sertakan pendonor yang sudah dihapus dari antrean aktif (mis. batal sendiri)
    // tetapi masih tercatat pada donorHistory siaran ini.
    Object.entries(root.donorHistory || {}).forEach(([uid, entries]) => {
      if (appMap.has(uid)) return;
      const rows = Object.values(entries || {})
        .filter(h => h && String(h.requestId || "") === String(item.id))
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      if (!rows.length) return;
      const h = rows[0];
      const hs = String(h.status || "").toUpperCase();
      appMap.set(uid, {
        donorUid: uid,
        donorName: h.donorName || "",
        bloodType: h.bloodType || "",
        applyTime: h.timestamp || 0,
        arriveTime: h.arriveTime || "",
        status: h.status || "DIBATALKAN",
        rejectionReason: h.rejectionReason || "",
        cancelReason: h.cancelReason || "",
        completedAt: hs === "BERHASIL" ? h.timestamp : undefined,
        cancelledAt: ["DIBATALKAN", "CANCELLED"].includes(hs) ? h.timestamp : undefined,
        notEligibleAt: ["GAGAL", "NOT_ELIGIBLE", "REJECTED"].includes(hs) ? h.timestamp : undefined,
        historyOnly: true,
      });
    });
    const apps = [...appMap.entries()].sort((a, b) => (a[1].applyTime || 0) - (b[1].applyTime || 0));
    const inspections = await Promise.all(apps.map(([uid]) => ahLoadDonorInspection(uid)));
    return apps.map(([uid, a], i) => ({ uid, a, inspection: inspections[i] }));
  })();

  donorRowsPromise.then((rows) => {
    const donorList = rows.length ? `<div class="feed">${rows.map(({ uid, a, inspection }) => {
      const d = users[uid] || {};
      const ck = ahCheckupFor(inspection.results, item.id);
      const outcome = ahCheckupOutcome(ck);
      const appStatus = String(a.status || "").toUpperCase();
      const finishedOk = ["COMPLETED", "BERHASIL"].includes(appStatus);
      const pendingReason = a.cancellationReason || a.cancelReason || a.rejectionReason ||
        (ck && !ck.eligible ? ck.reason : "") ||
        ((inspection.checkin && inspection.checkin.rejectionReason) || "");
      return `<div class="req-card hist">
        <div class="req-top">
          <strong>🩸 ${esc(a.donorName || d.name || "Pendonor")} ${ahBloodPill(a.bloodType || d.bloodType || "-")}</strong>
          ${statusBadge(a.status || "PENDING")}
        </div>
        <div class="req-main">
          <small class="muted">📝 ${a.historyOnly ? "Tercatat" : "Mendaftar"} ${a.applyTime ? esc(fmtDateTime(a.applyTime)) : "-"}${a.historyOnly ? "" : ` · 📍 ±${Number(a.distanceKm || 0).toFixed(1)} km`}</small>
          ${a.approvedAt ? `<small class="muted">✅ Disetujui ${esc(fmtDateTime(a.approvedAt))}</small>` : ""}
          ${a.arriveTime ? `<small class="muted">${a.historyOnly && !finishedOk ? "🕒 Dicatat" : "🏥 Tiba"} ${esc(a.arriveTime)}</small>` : ""}
          ${a.totalDonation != null ? `<small class="muted">🩸 Riwayat donor: ${esc(a.totalDonation)}× · terakhir ${esc(a.lastDonationDate || "-")}</small>` : ""}
          <div class="chip-row"><span class="badge ${outcome.cls}">${outcome.label}</span>
            ${ck ? `<span class="muted small">HB ${esc(ck.hemoglobin || "-")} g/dL · ${esc(ck.systolic || "-")}/${esc(ck.diastolic || "-")} mmHg</span>` : ""}
          </div>
          ${pendingReason ? `<p class="req-msg danger" style="white-space:pre-line">📝 ${esc(pendingReason)}</p>` : ""}
          ${ahVitalsGrid(ck)}
        </div>
      </div>`;
    }).join("")}</div>` : `<p class="muted small">Belum ada pendonor yang mendaftar pada siaran ini.</p>`;

    const statusHTML = isStock
      ? `<span class="badge ${item.status.cls}">${esc(item.status.label)}</span>`
      : `${urgencyBadge(r.urgency)} ${hospitalRequestStatusBadge(r)}`;
    const notesHTML = isStock
      ? (needTypes.length
        ? `<div class="chip-row">${needTypes.map(t => ahBloodPill(t)).join("")}</div>
           <p class="muted small">Siaran stok rutin mengikuti stok darah rumah sakit dan tidak memiliki antrean pendonor.</p>`
        : `<p class="muted small">Tidak ada golongan darah yang ditandai pada siaran ini.</p>`)
      : (r.message
        ? `<blockquote class="note">${esc(r.message)}</blockquote>`
        : `<p class="muted small">Rumah sakit tidak menuliskan catatan tambahan.</p>`);
    const collected = Math.min(broadcastCollectedBags(r), broadcastTargetBags(r));
    const target = broadcastTargetBags(r);

    body.innerHTML = `
      <div class="chip-row">${statusHTML}</div>
      <h4>🏥 ${esc(r.hospitalName || hospital.name || "Rumah Sakit")}</h4>
      <p class="muted small">📍 ${esc(address || "Alamat rumah sakit belum diatur")}</p>
      ${hospital.phone ? `<p class="muted small">📱 ${esc(hospital.phone)}</p>` : ""}
      <div class="stat-row">
        <div class="stat"><small>${isStock ? "Golongan Dibutuhkan" : "Target Kebutuhan"}</small><strong>${isStock ? `${needTypes.length} golongan` : `${target} kantong`}</strong></div>
        <div class="stat"><small>Terkumpul</small><strong>${isStock ? "—" : `${collected} / ${target}`}</strong></div>
        <div class="stat"><small>Dibuat</small><strong>${created ? esc(fmtDateTime(created)) : "-"}</strong></div>
      </div>
      ${isStock && needTypes.length ? `<div class="ah-vitals">${needTypes.map(t => {
        const stock = Number((hospital.stock || {})[t] || 0);
        const min = Number((hospital.stock_min || {})[t] || 0);
        return `<div class="ah-vital"><small>Stok ${esc(t)}</small><strong>${stock} kantong</strong>${min ? `<small class="muted">min. ${min}</small>` : ""}</div>`;
      }).join("")}</div>` : ""}
      <p class="muted small">${updated ? `Diperbarui ${esc(fmtDateTime(updated))}` : ""}${closed ? `${updated ? " · " : ""}Ditutup ${esc(fmtDateTime(closed))}` : ""}</p>
      <h4 class="form-sub">📝 Catatan Rumah Sakit</h4>
      ${notesHTML}
      ${closeReason ? `<div class="banner warn small" style="white-space:pre-line">📝 ${r.status === "CANCELLED" ? "Alasan pembatalan" : "Alasan penutupan"}: ${esc(closeReason)}</div>` : ""}
      ${isStock ? "" : `<h4 class="form-sub">🧑‍🤝‍🧑 Pendonor yang Mendaftar (${rows.length})</h4>${donorList}`}`;
  }).catch(() => {
    body.innerHTML = `<div class="empty">Detail siaran gagal dimuat.</div>`;
  });
}

function ahOpenDonationDetail(item, root) {
  const body = document.createElement("div");
  body.className = "ah-detail";
  body.innerHTML = `<div class="empty">Memuat detail donasi…</div>`;
  modal({
    title: "Detail Donasi Pendonor",
    body,
    wide: true,
    actions: [{ label: "← Kembali", value: null }],
  });

  const raw = item.raw || {};
  const users = root.Users || {};
  const donor = users[item.donorUid] || {};
  const hospital = users[raw.hospitalId] || {};
  const requestId = String(item.requestId || raw.requestId || "");
  const req = requestId ? ((root.emergency_requests || {})[requestId] || null) : null;
  const st = String(raw.status || "").toUpperCase();
  const positive = ["COMPLETED", "BERHASIL", "SELESAI"].includes(st);
  const failed = ["GAGAL", "NOT_ELIGIBLE", "REJECTED", "DITOLAK"].includes(st);
  const cancelled = ["CANCELLED", "DIBATALKAN"].includes(st);
  const running = !positive && !failed && !cancelled;

  ahLoadDonorInspection(item.donorUid).then((inspection) => {
    const checkin = inspection.checkin && (!requestId || !inspection.checkin.requestId ||
      String(inspection.checkin.requestId) === requestId) ? inspection.checkin : null;
    const ck = ahCheckupFor(inspection.results, requestId);
    const outcome = ahCheckupOutcome(ck);

    const registeredAt = raw.applyTime || raw.timestamp || raw.arrivedAt || 0;
    const approvedAt = raw.approvedAt || 0;
    const arrivedAt = raw.arrivedAt || 0;
    const completedAt = raw.completedAt || (positive ? raw.timestamp : 0);
    const cancelledAt = raw.cancelledAt || (cancelled ? raw.timestamp : 0);
    const failedAt = raw.notEligibleAt || (failed ? raw.timestamp : 0);
    const finalAt = completedAt || cancelledAt || failedAt || (positive || cancelled || failed ? raw.timestamp : 0);
    const fromHistory = item.kind === "history";

    const approvedDone = !!(approvedAt || checkin || ck || positive ||
      ["APPROVED", "ARRIVED", "DONATING"].includes(st));
    // arriveTime pada donorHistory lama juga dipakai sebagai waktu pencatatan,
    // jadi hanya anggap sebagai kedatangan bila status akhirnya berhasil.
    const arrivedDone = !!(arrivedAt || checkin || ck || positive || (!fromHistory && raw.arriveTime));
    const checkedDone = !!(ck || positive || failed);

    const arrivedMeta = arrivedAt ? fmtDateTime(arrivedAt)
      : checkin ? (checkin.arrivedAt ? fmtDateTime(checkin.arrivedAt) : checkin.arriveTime || "Tercatat")
      : (positive || !fromHistory) && raw.arriveTime ? `${raw.date ? raw.date + " · " : ""}${raw.arriveTime}`
      : positive ? "Tercatat saat donasi" : "Belum tercatat";

    const checkMeta = ck
      ? `${ck.eligible ? "Lolos" : "Tidak lolos"} · ${ck.checkedAtStr || (ck.checkedAt ? fmtDateTime(ck.checkedAt) : "-")}`
      : positive ? "Lolos (data check-up tidak tersedia)"
      : failed ? "Tidak lolos check-up"
      : "Belum dilakukan";

    const finalLabel = positive ? "Donasi Selesai"
      : cancelled ? "Dibatalkan"
      : failed ? "Gagal Check-up"
      : "Status Akhir";
    const finalMeta = running ? `Status saat ini: ${statusLabel(st || "PENDING")}`
      : `${finalAt ? fmtDateTime(finalAt) : "Tercatat"}${raw.collectedBags ? ` · ${raw.collectedBags} kantong` : ""}`;

    const steps = [
      { label: "Terdaftar", done: !!registeredAt || fromHistory, meta: raw.applyTime ? fmtDateTime(raw.applyTime) : fromHistory ? "Tercatat di riwayat" : registeredAt ? fmtDateTime(registeredAt) : "Tercatat" },
      { label: "Disetujui", done: approvedDone, meta: approvedAt ? fmtDateTime(approvedAt) : approvedDone ? "Tercatat" : "Belum disetujui" },
      { label: "Tiba di RS", done: arrivedDone, meta: arrivedMeta },
      { label: "Pemeriksaan / Check-up", done: checkedDone, meta: checkMeta },
      { label: finalLabel, done: !running, meta: finalMeta },
    ];

    const reason = raw.cancellationReason || raw.cancelReason || raw.rejectionReason ||
      (ck && !ck.eligible ? ck.reason : "") || (checkin && checkin.rejectionReason) || "";
    const suspension = raw.ineligibleDurationText || (checkin && checkin.ineligibleDurationText) || "";
    const donorAddress = formatFullAddress(donor) || "";

    const relatedBroadcast = req ? `
      <div class="req-card hist">
        <div class="req-top">
          <strong>🏥 ${esc(req.hospitalName || hospital.name || "Rumah Sakit")}</strong>
          ${hospitalRequestStatusBadge(req)}
        </div>
        <div class="req-main">
          <div class="chip-row">${urgencyBadge(req.urgency)} ${ahBloodPill(req.bloodType || "-")}
            <span class="bags">${esc(broadcastProgressLabel(req))}</span></div>
          <small class="muted">Dibuat ${req.timestamp ? esc(fmtDateTime(req.timestamp)) : "-"}${req.completedAt ? ` · Selesai ${esc(fmtDateTime(req.completedAt))}` : ""}${req.cancelledAt ? ` · Dibatalkan ${esc(fmtDateTime(req.cancelledAt))}` : ""}</small>
          ${req.message ? `<p class="req-msg">📝 ${esc(req.message)}</p>` : ""}
          ${(req.closeReason || req.cancelReason) ? `<p class="req-msg danger">📝 ${esc(req.closeReason || req.cancelReason)}</p>` : ""}
        </div>
      </div>` : `<p class="muted small">${requestId ? "Siaran terkait tidak ditemukan (kemungkinan data lama)." : "Tidak terkait siaran darurat (donasi walk-in atau data lama)."}</p>`;

    body.innerHTML = `
      <div class="chip-row"><span class="badge ${item.status.cls}">${esc(item.status.label)}</span>
        <span class="badge badge-low">${esc(item.source)}</span></div>
      <h4>🩸 ${esc(raw.donorName || donor.name || "Pendonor")} ${ahBloodPill(raw.bloodType || donor.bloodType || "-")}</h4>
      <p class="muted small">🏥 ${esc(raw.hospitalName || hospital.name || "Rumah Sakit")}</p>
      ${donorAddress ? `<p class="muted small">📍 Alamat pendonor: ${esc(donorAddress)}</p>` : ""}
      <p class="muted small">${donor.totalDonation != null ? `🩸 Total donor: <b>${esc(donor.totalDonation)}×</b> · terakhir ${esc(donor.lastDonationDate || raw.lastDonationDate || "-")}` : ""}</p>
      <div class="stat-row">
        <div class="stat"><small>Golongan Darah</small><strong>${esc(raw.bloodType || donor.bloodType || "-")}</strong></div>
        <div class="stat"><small>Status</small><strong>${esc(item.status.label)}</strong></div>
        <div class="stat"><small>Waktu Tercatat</small><strong>${item.timestamp ? esc(fmtDateTime(item.timestamp)) : "-"}</strong></div>
      </div>
      <h4 class="form-sub">🔎 Tahapan Donasi</h4>
      ${ahTimeline(steps)}
      ${(reason || suspension) ? `<div class="banner ${failed || cancelled ? "danger" : "warn"} small" style="white-space:pre-line">📝 ${cancelled ? "Alasan pembatalan" : failed ? "Hasil / alasan check-up" : "Catatan"}: ${esc(reason || "-")}${suspension ? `<br>⏳ Penangguhan: ${esc(suspension)}` : ""}</div>` : ""}
      <h4 class="form-sub">🩺 Tanda Vital Check-up</h4>
      ${ck ? `${ahVitalsGrid(ck)}${ck.reason ? `<p class="muted small" style="white-space:pre-line">📝 Catatan hasil: ${esc(ck.reason)}</p>` : ""}` : `<p class="muted small">Tidak ada data tanda vital check-up yang tersimpan.</p>`}
      <p class="muted small">Hasil: <span class="badge ${outcome.cls}">${outcome.label}</span></p>
      <h4 class="form-sub">📡 Informasi Siaran Terkait</h4>
      ${relatedBroadcast}`;
  }).catch(() => {
    body.innerHTML = `<div class="empty">Detail donasi gagal dimuat.</div>`;
  });
}

function ahBroadcastCard(item) {
  const time = item.timestamp ? fmtDateTime(item.timestamp) : "Waktu tidak tercatat";
  return `
    <article class="ah-card ${item.kind === "stock" ? "ah-stock" : ""}" data-detail-broadcast="${esc(item.id)}">
      <div class="ah-card-head">
        <div class="ah-card-title">
          <strong>🏥 ${esc(item.hospital)}</strong>
          <small class="muted">${item.kind === "stock" ? "📦 Siaran Stok Rutin" : "🚨 Siaran Darurat"} · ${esc(time)}</small>
        </div>
        <span class="ah-blood">${esc(item.bloodType)}</span>
      </div>
      <div class="ah-card-meta">
        <span class="badge ${item.status.cls}">${esc(item.status.label)}</span>
        ${item.kind === "emergency" ? urgencyBadge(item.urgency) : `<span class="badge badge-info">📦 Stok Rutin</span>`}
        <span class="ah-strong">${esc(item.bags)}</span>
      </div>
      <div class="action-row">
        <button type="button" class="btn btn-sm btn-outline" data-detail-broadcast="${esc(item.id)}">🔍 Lihat Detail</button>
      </div>
    </article>`;
}

function ahDonationCard(item) {
  const time = item.timestamp ? fmtDateTime(item.timestamp) : "Waktu tidak tercatat";
  return `
    <article class="ah-card" data-detail-donation="${esc(item.id)}">
      <div class="ah-card-head">
        <div class="ah-card-title">
          <strong>🩸 ${esc(item.donor)}</strong>
          <small class="muted">🏥 ${esc(item.hospital)} · ${esc(time)}</small>
        </div>
        <span class="ah-blood">${esc(item.bloodType)}</span>
      </div>
      <div class="ah-card-meta">
        <span class="badge ${item.status.cls}">${esc(item.status.label)}</span>
        <span class="badge badge-low">${esc(item.source)}</span>
      </div>
      <div class="action-row">
        <button type="button" class="btn btn-sm btn-outline" data-detail-donation="${esc(item.id)}">🔍 Lihat Detail</button>
      </div>
    </article>`;
}

const AH_TABS = {
  broadcast: {
    statuses: [
      { key: "AKTIF", label: "Aktif" },
      { key: "SELESAI", label: "Selesai / Terpenuhi" },
      { key: "DIBATALKAN", label: "Dibatalkan" },
      { key: "STOK", label: "Stok Rutin Aktif" },
    ],
  },
  donasi: {
    statuses: [
      { key: "BERJALAN", label: "Berjalan" },
      { key: "SELESAI", label: "Selesai" },
      { key: "DIBATALKAN", label: "Dibatalkan" },
      { key: "GAGAL", label: "Gagal Check-up" },
    ],
  },
};

registerRoute("admin/history", (view, params, query) => {
  const page = renderShell(view);
  const requestedTab = String((query && query.tab) || "broadcast").toLowerCase();
  let tab = requestedTab === "donasi" ? "donasi" : "broadcast";
  let searchTerm = "";
  let statusFilter = "";
  let broadcasts = [];
  let donations = [];
  let latestRoot = null;

  page.innerHTML = `
    <div class="section-head">
      <div>
        <h3>📚 Riwayat Broadcast &amp; Donasi</h3>
        <small class="muted">Seluruh siaran rumah sakit dan riwayat donasi pendonor di platform.</small>
      </div>
      ${backButtonHTML("#/profile")}
    </div>
    <div class="ah-toolbar">
      <div class="chip-row filter-row ah-tabs" id="ah-tabs" role="tablist">
        <button type="button" class="chip" data-tab="broadcast" role="tab">🏥 Broadcast</button>
        <button type="button" class="chip" data-tab="donasi" role="tab">🩸 Donasi</button>
      </div>
      <div class="ah-filters">
        <input class="input" id="ah-search" type="search" placeholder="Cari nama rumah sakit / pendonor…" autocomplete="off">
        <select class="input" id="ah-status" aria-label="Filter status"></select>
      </div>
    </div>
    <p class="ah-count muted small" id="ah-count">Memuat data…</p>
    <section id="ah-broadcast" class="feed" role="tabpanel" aria-label="Riwayat broadcast"></section>
    <section id="ah-donasi" class="feed" role="tabpanel" aria-label="Riwayat donasi"></section>`;

  const searchInput = page.querySelector("#ah-search");
  const statusSelect = page.querySelector("#ah-status");
  const tabsHost = page.querySelector("#ah-tabs");
  const countEl = page.querySelector("#ah-count");
  const broadcastHost = page.querySelector("#ah-broadcast");
  const donationHost = page.querySelector("#ah-donasi");

  function syncStatusOptions() {
    if (!AH_TABS[tab].statuses.some(s => s.key === statusFilter)) statusFilter = "";
    statusSelect.innerHTML = `<option value="">Semua status</option>` +
      AH_TABS[tab].statuses.map(s => `<option value="${s.key}">${esc(s.label)}</option>`).join("");
    statusSelect.value = statusFilter;
  }

  function render() {
    const isBroadcast = tab === "broadcast";
    broadcastHost.hidden = !isBroadcast;
    donationHost.hidden = isBroadcast;
    tabsHost.querySelectorAll("[data-tab]").forEach(btn => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle("chip-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });

    const source = isBroadcast ? broadcasts : donations;
    const q = searchTerm.trim().toLowerCase();
    const rows = source.filter(it => {
      if (statusFilter && it.status.key !== statusFilter) return false;
      if (!q) return true;
      return [it.hospital, it.donor, it.bloodType]
        .some(v => String(v || "").toLowerCase().includes(q));
    });

    countEl.textContent = `${rows.length} dari ${source.length} catatan ditampilkan`;
    const host = isBroadcast ? broadcastHost : donationHost;
    host.innerHTML = rows.length
      ? rows.map(isBroadcast ? ahBroadcastCard : ahDonationCard).join("")
      : `<div class="empty">${(searchTerm || statusFilter)
          ? "Tidak ada catatan yang cocok dengan filter."
          : (isBroadcast ? "Belum ada riwayat broadcast." : "Belum ada riwayat donasi.")}</div>`;
  }

  tabsHost.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-tab]");
    if (!btn) return;
    const next = btn.dataset.tab === "donasi" ? "donasi" : "broadcast";
    if (next === tab) return;
    tab = next;
    statusFilter = "";
    syncStatusOptions();
    render();
  });
  searchInput.addEventListener("input", () => { searchTerm = searchInput.value; render(); });
  statusSelect.addEventListener("change", () => { statusFilter = statusSelect.value; render(); });

  // Detail dibuka sebagai modal read-only sehingga tab, pencarian, dan filter
  // tetap utuh saat modal ditutup atau tombol "← Kembali" ditekan.
  function openHistoryDetail(e) {
    if (document.querySelector(".overlay")) return;
    const b = e.target.closest("[data-detail-broadcast]");
    if (b) {
      const item = broadcasts.find(x => x.id === b.dataset.detailBroadcast);
      if (item) ahOpenBroadcastDetail(item, latestRoot || {});
      return;
    }
    const d = e.target.closest("[data-detail-donation]");
    if (d) {
      const item = donations.find(x => x.id === d.dataset.detailDonation);
      if (item) ahOpenDonationDetail(item, latestRoot || {});
    }
  }
  broadcastHost.addEventListener("click", openHistoryDetail);
  donationHost.addEventListener("click", openHistoryDetail);

  syncStatusOptions();
  broadcastHost.innerHTML = `<div class="empty">Memuat riwayat broadcast…</div>`;
  donationHost.innerHTML = `<div class="empty">Memuat riwayat donasi…</div>`;
  donationHost.hidden = true;

  onNodes([
    { key: ["Users"], path: "Users" },
    { key: ["emergency_requests"], path: "emergency_requests" },
    { key: ["normal_broadcasts"], path: "normal_broadcasts" },
    { key: ["donorHistory"], path: "donorHistory" },
    { key: ["applicants"], path: "applicants" },
  ], (root) => {
    latestRoot = root;
    const users = root.Users || {};
    broadcasts = ahBuildBroadcasts(root, users);
    donations = ahBuildDonations(root, users);
    render();
  }, () => {
    countEl.textContent = "Gagal memuat data riwayat. Periksa izin akses admin.";
    broadcastHost.innerHTML = `<div class="empty">Data riwayat tidak dapat dimuat.</div>`;
    donationHost.innerHTML = `<div class="empty">Data riwayat tidak dapat dimuat.</div>`;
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
