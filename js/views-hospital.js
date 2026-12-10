// Halaman rumah sakit: dashboard stok, buat siaran darurat, daftar pelamar & persetujuan,
// scan QR pendonor, input checkup, QR penyelesaian.

// ---------------------------------------------------------------- Helper verifikasi & stok RS
function hospitalLocationLabel(profile) {
  const p = profile || {};
  return [`${p.addressDistrict || ""}`.trim(), `${p.addressCity || ""}`.trim()].filter(Boolean).join(", ")
    || p.currentLocationLabel || "Lokasi Rumah Sakit";
}

function hospitalVerificationView(profile) {
  const state = kycStateOf(profile);
  if (state === "VERIFIED") {
    return {
      state, verified: true,
      chip: '<span class="chip chip-ok" id="hosp-verif-badge">✓ Terverifikasi KYC</span>',
      banner: "",
    };
  }
  if (state === "REJECTED") {
    return {
      state, verified: false,
      chip: '<span class="chip chip-danger" id="hosp-verif-badge">✕ KYC Ditolak</span>',
      banner: `<div class="banner danger" id="hosp-verif-banner">
        <strong>Verifikasi KYC ditolak.</strong>
        <div>Siaran darurat dan pemindaian radar pendonor dikunci sampai dokumen diperbaiki dan disetujui admin.
        ${profile && profile.rejectionReason ? `<br><small>Catatan admin: ${esc(profile.rejectionReason)}</small>` : ""}</div>
        <div class="action-row"><a class="btn btn-sm btn-primary" href="#/verify">Perbaiki &amp; Ajukan Ulang</a></div>
      </div>`,
    };
  }
  return {
    state, verified: false,
    chip: '<span class="chip chip-warn" id="hosp-verif-badge">⏳ Menunggu KYC</span>',
    banner: `<div class="banner warn" id="hosp-verif-banner">
      <strong>Akun masih menunggu verifikasi KYC.</strong>
      <div>Anda dapat mengatur stok darah, tetapi <b>siaran darurat</b> dan <b>pemindaian radar pendonor</b> baru aktif setelah admin menyetujui dokumen.</div>
      <div class="action-row"><a class="btn btn-sm btn-primary" href="#/verify">Lihat Status Verifikasi</a></div>
    </div>`,
  };
}

// Batas min/maks diturunkan otomatis dari rata-rata pemakaian harian RS:
//   min = rata-rata pemakaian, maks = 6 × rata-rata (stok aman ~6 hari).
// Jika rata-rata 0 / belum diisi, pakai 0–1 agar status tidak salah.
function stockLimitsFor(profile, b, storedMin, storedMax) {
  const p = profile || {};
  const rawAvg = p.avgDailyUsage ? p.avgDailyUsage[b] : undefined;
  const avg = Number(rawAvg);
  const hasAvg = rawAvg != null && String(rawAvg).trim() !== "";
  if (hasAvg && Number.isFinite(avg) && avg > 0) {
    return { min: Math.max(0, Math.floor(avg)), max: Math.max(1, Math.ceil(avg * 6)) };
  }
  if (hasAvg && Number.isFinite(avg)) {
    return { min: 0, max: 1 };
  }
  // Akun lama tanpa data avg: pertahankan batas tersimpan bila masuk akal.
  const mn = Number(storedMin);
  const mx = Number(storedMax);
  const fallbackMin = Number.isFinite(mn) && mn >= 0 ? Math.floor(mn) : 0;
  const fallbackMax = Number.isFinite(mx) && mx >= 1 ? Math.floor(mx) : Math.max(1, fallbackMin + 1);
  return { min: fallbackMin, max: fallbackMax };
}

function readStockFromProfile(profile) {
  const p = profile || {};
  const stock = {}, need = {}, min = {}, max = {};
  BLOOD_TYPES.forEach(b => {
    stock[b] = (p.stock && p.stock[b] != null && p.stock[b] !== "") ? String(p.stock[b]) : "0";
    const limits = stockLimitsFor(p, b,
      p.stock_min && p.stock_min[b], p.stock_max && p.stock_max[b]);
    min[b] = String(limits.min);
    max[b] = String(limits.max);
    const val = Math.max(0, Number(stock[b]) || 0);
    // Toggle otomatis: di bawah minimum wajib ON; di atas maksimum wajib OFF.
    need[b] = val < limits.min ? true
      : val > limits.max ? false
      : !!(p.stock_status && p.stock_status[b]);
  });
  return { stock, need, min, max };
}

function stockDraftKey(uid) { return "bd_hospital_stock_draft_" + uid; }
function loadStockDraft(uid) {
  try {
    const raw = localStorage.getItem(stockDraftKey(uid));
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || typeof d !== "object" || !d.stock) return null;
    if (Date.now() - (d.savedAt || 0) > 7 * 24 * 3600 * 1000) {
      localStorage.removeItem(stockDraftKey(uid));
      return null;
    }
    const base = readStockFromProfile(App.profile);
    // Hanya pulihkan nilai yang dikenal agar data rusak tidak merusak grid.
    // min/maks selalu diturunkan ulang dari rata-rata pemakaian terbaru.
    BLOOD_TYPES.forEach(b => {
      if (d.stock[b] != null) base.stock[b] = String(d.stock[b]);
      if (d.need[b] != null && d.stock[b] != null) {
        const val = Math.max(0, Number(base.stock[b]) || 0);
        const min = Number(base.min[b]) || 0, max = Number(base.max[b]) || 1;
        base.need[b] = val < min ? true : val > max ? false : !!d.need[b];
      }
    });
    return base;
  } catch (e) { return null; }
}
function saveStockDraft(uid, state) {
  try {
    localStorage.setItem(stockDraftKey(uid), JSON.stringify({ ...state, savedAt: Date.now() }));
  } catch (e) {}
}
function clearStockDraft(uid) {
  try { localStorage.removeItem(stockDraftKey(uid)); } catch (e) {}
}

// Siaran stok rutin selalu diturunkan dari stok (stock_status) + golongan yang
// masih punya siaran darurat aktif, sehingga ketiganya tidak saling bertentangan.
async function syncHospitalNormalBroadcast(uid, profile, extraBloods = []) {
  const ref = db.ref("normal_broadcasts/" + uid);
  if (!uid || !isVerifiedAccount(profile)) {
    try { await ref.remove(); } catch (e) {}
    return false;
  }
  const needs = {};
  const statusMap = (profile && profile.stock_status) || {};
  BLOOD_TYPES.forEach(b => { if (statusMap[b]) needs[b] = true; });
  (extraBloods || []).forEach(b => { if (BLOOD_TYPES.includes(b)) needs[b] = true; });
  if (!Object.keys(needs).length) {
    try { await ref.remove(); } catch (e) {}
    return false;
  }
  const existing = (await ref.once("value")).val() || {};
  await ref.set({
    status: "ACTIVE",
    hospitalId: uid,
    hospitalName: (profile && profile.name) || existing.hospitalName || "Rumah Sakit",
    locationLabel: hospitalLocationLabel(profile) || existing.locationLabel || "",
    needs,
    timestamp: existing.timestamp || Date.now(),
    updatedAt: Date.now(),
  });
  return true;
}

async function cancelHospitalBroadcast(reqId, opts = {}) {
  const root = (await db.ref("/").once("value")).val() || {};
  const r = ((root.emergency_requests || {})[reqId]) || null;
  if (!r) { toast("Siaran tidak ditemukan.", "error"); return false; }
  const isAdmin = App.profile && App.profile.role === "ADMIN";
  if (r.hospitalId !== App.user.uid && !isAdmin) {
    toast("Siaran ini bukan milik rumah sakit Anda.", "error");
    return false;
  }
  if (["CANCELLED", "COMPLETED"].includes(r.status)) {
    toast("Siaran ini sudah tidak aktif.", "info");
    return false;
  }

  const now = Date.now();
  await db.ref("emergency_requests/" + reqId).update({
    status: "CANCELLED",
    cancelledAt: now,
    donorOnWayCount: 0,
    selectedDonorUid: null,
  });
  await db.ref("broadcast_notifications/" + reqId).remove();

  const appsAll = (root.applicants || {})[reqId] || {};
  const terminal = ["COMPLETED", "NOT_ELIGIBLE", "REJECTED", "CANCELLED"];
  for (const dUid in appsAll) {
    const a = appsAll[dUid];
    if (!a || terminal.includes(a.status)) continue;
    await db.ref("applicants/" + reqId + "/" + dUid).update({ status: "CANCELLED", cancelledAt: now });
    const c = (root.checkins || {})[dUid];
    if (c && c.requestId === reqId) await db.ref("checkins/" + dUid).remove();
    await db.ref("donorHistory/" + dUid).push({
      hospitalId: r.hospitalId,
      hospitalName: r.hospitalName || "Rumah Sakit",
      bloodType: a.bloodType || r.bloodType || "-",
      date: fmtDate(now),
      arriveTime: fmtTime(now),
      timestamp: now,
      requestId: reqId,
      status: "DIBATALKAN",
      rejectionReason: `Permintaan darah darurat ini telah dibatalkan oleh pihak ${r.hospitalName || "rumah sakit"}.`,
    });
  }

  const remainingBloods = Object.entries(root.emergency_requests || {})
    .filter(([id, x]) => x && id !== reqId && x.hospitalId === r.hospitalId && x.status === "ACTIVE")
    .map(([, x]) => x.bloodType)
    .filter(Boolean);
  await syncHospitalNormalBroadcast(r.hospitalId, (root.Users || {})[r.hospitalId] || App.profile, remainingBloods);
  if (!opts.silent) toast("Emergency broadcast telah dibatalkan dan pendonor aktif diberi tahu.");
  return true;
}

// ---------------------------------------------------------------- AKUN / PROFIL RUMAH SAKIT
function hospitalOpenInfo(profile) {
  const p = profile || {};
  const open = timeToMinutes(p.openTime);
  const close = timeToMinutes(p.closeTime);
  if (open == null || close == null) {
    return { known: false, open: false, label: "Jam operasional belum diatur" };
  }
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  // Dukung jam operasional melewati tengah malam (close < open) untuk data lama.
  const isOpen = open === close
    ? true
    : close > open
      ? (mins >= open && mins < close)
      : (mins >= open || mins < close);
  return {
    known: true,
    open: isOpen,
    label: isOpen
      ? `Buka sekarang · tutup ${p.closeTime}`
      : `Tutup sekarang · buka ${p.openTime}`,
  };
}

function hospitalKycChip(profile) {
  const state = kycStateOf(profile);
  if (state === "VERIFIED") return '<span class="chip chip-ok">✓ Terverifikasi KYC</span>';
  if (state === "REJECTED") return '<span class="chip chip-danger">✕ KYC Ditolak</span>';
  return '<span class="chip chip-warn">⏳ Menunggu KYC</span>';
}

function hospitalProfileKycBanner(profile) {
  const state = kycStateOf(profile);
  if (state === "VERIFIED") return "";
  if (state === "REJECTED") {
    return `<div class="banner danger">
      <strong>Verifikasi KYC ditolak.</strong>
      <div>Siaran darurat dan radar pendonor terkunci sampai dokumen diperbaiki.
      ${profile && profile.rejectionReason ? `<br><small>Catatan admin: ${esc(profile.rejectionReason)}</small>` : ""}</div>
      <div class="action-row"><a class="btn btn-sm btn-primary" href="#/verify">Perbaiki &amp; Ajukan Ulang</a></div>
    </div>`;
  }
  return `<div class="banner warn">
    <strong>Akun masih menunggu verifikasi KYC.</strong>
    <div>Stok tetap bisa diatur, tetapi siaran darurat dan radar pendonor baru aktif setelah admin menyetujui dokumen.</div>
    <div class="action-row"><a class="btn btn-sm btn-primary" href="#/verify">Lihat Status Verifikasi</a></div>
  </div>`;
}

function hospitalProfileStatsHTML(profile, activeCount) {
  const state = readStockFromProfile(profile);
  let total = 0, need = 0, critical = 0;
  BLOOD_TYPES.forEach(b => {
    const val = Math.max(0, parseInt(state.stock[b], 10) || 0);
    const min = Number(state.min[b]) || 0;
    if (val < min) critical++;
    if (state.need[b] || val < min) need++;
    total += val;
  });
  const cards = [
    { label: "Total stok", value: total, unit: "kantong", cls: "" },
    { label: "Butuh donor", value: need, unit: "golongan", cls: need ? "warn" : "" },
    { label: "Stok kritis", value: critical, unit: "golongan", cls: critical ? "danger" : "" },
    { label: "Siaran aktif", value: activeCount, unit: "siaran", cls: "", id: "hp-stat-active" },
  ];
  return cards.map(c => `
    <div class="hp-stat ${c.cls}">
      <small>${c.label}</small>
      <strong${c.id ? ` id="${c.id}"` : ""}>${c.value == null ? "—" : esc(c.value)}</strong>
      <small class="muted">${c.unit}</small>
    </div>`).join("");
}

function hospitalProfileStockHTML(profile) {
  const state = readStockFromProfile(profile);
  return BLOOD_TYPES.map(b => {
    const val = Math.max(0, parseInt(state.stock[b], 10) || 0);
    const min = Number(state.min[b]) || 0;
    const max = Number(state.max[b]) || 1;
    let cls = "ok", tag = "Aman";
    if (val < min) { cls = "low"; tag = "Butuh donor"; }
    else if (val > max) { cls = "high"; tag = "Penuh"; }
    else if (state.need[b]) { cls = "need"; tag = "Butuh donor"; }
    return `<div class="hp-stock ${cls}">
      <div class="hp-stock-top">
        <span class="blood-pill sm ${b.replace("+", "pos").replace("-", "neg")}">${b}</span>
        <span class="hp-stock-tag">${tag}</span>
      </div>
      <strong>${val}</strong>
      <small class="muted">kantong · target ${min}–${max}</small>
    </div>`;
  }).join("");
}

function hospitalProfileAvgHTML(profile) {
  const p = profile || {};
  return BLOOD_TYPES.map(b => {
    const raw = p.avgDailyUsage && p.avgDailyUsage[b];
    const has = raw != null && String(raw).trim() !== "";
    const avg = has && Number.isFinite(Number(raw)) ? Number(raw) : 0;
    const lim = stockLimitsFor(p, b, p.stock_min && p.stock_min[b], p.stock_max && p.stock_max[b]);
    return `<div class="hp-avg">
      <span class="blood-pill sm ${b.replace("+", "pos").replace("-", "neg")}">${b}</span>
      <strong>${avg}</strong>
      <small class="muted">kantong/hari</small>
      <small class="hp-avg-limit">min ${lim.min} · maks ${lim.max}</small>
    </div>`;
  }).join("");
}

function renderHospitalProfile(page, initialProfile) {
  const uid = App.user.uid;
  const state = { editing: false, activeCount: null };

  function paint() {
    const p = App.profile || initialProfile || {};
    const openInfo = hospitalOpenInfo(p);
    const address = fullProfileAddress(p);
    const verified = kycStateOf(p) === "VERIFIED";

    page.innerHTML = `
      ${datalistHTML()}
      <div class="card hosp-account-card"><div class="card-inner">
        <div class="hosp-account-head">
          <div class="avatar big hosp-avatar">🏥</div>
          <div class="hosp-account-id">
            <h2>${esc(p.name || "Rumah Sakit")}</h2>
            <p class="muted">${esc(p.email || "Email belum diatur")}</p>
            <div class="chip-row">
              ${hospitalKycChip(p)}
              <span class="chip ${openInfo.known ? (openInfo.open ? "chip-ok" : "chip-warn") : ""}">🕒 ${esc(openInfo.label)}</span>
            </div>
          </div>
        </div>
        <div class="hp-stats" id="hp-stats">${hospitalProfileStatsHTML(p, state.activeCount)}</div>
        <div id="hp-kyc-banner">${hospitalProfileKycBanner(p)}</div>
      </div></div>

      <div class="action-row wrap hp-quick-actions">
        <button class="btn btn-primary" id="hp-edit">✏️ Edit Profil</button>
        <a class="btn btn-outline" href="#/hospital">📦 Dashboard Stok</a>
        <a class="btn btn-outline" href="#/hospital/history">📜 Riwayat Donasi Masuk</a>
        <a class="btn btn-outline" href="#/verify">🪪 Status Verifikasi</a>
        <a class="btn btn-outline" href="#/chat">💬 Chat</a>
        <a class="btn btn-outline" href="#/map?hospital=${encodeURIComponent(uid)}">🗺️ Peta Pendonor</a>
      </div>

      <section>
        <div class="section-head"><h3>🏥 Identitas &amp; Kontak</h3><small class="muted">Data resmi rumah sakit</small></div>
        <div class="card"><div class="card-inner">
          <div class="profile-grid">
            <div class="pfield"><small>Nama Rumah Sakit</small><strong>${esc(p.name || "-")}</strong></div>
            <div class="pfield"><small>Email</small><strong>${esc(p.email || "-")}</strong></div>
            <div class="pfield"><small>Telepon Kantor</small><strong>${esc(p.phone || "-")}</strong></div>
            <div class="pfield"><small>No. Izin / Akreditasi</small><strong>${esc(p.licenseNumber || "-")}</strong></div>
            <div class="pfield"><small>Jam Operasional</small><strong>${esc(p.openTime || "-")} – ${esc(p.closeTime || "-")}</strong></div>
            <div class="pfield"><small>Status KYC</small><strong>${verified ? "Terverifikasi" : kycStateOf(p) === "REJECTED" ? "Ditolak" : "Menunggu verifikasi"}</strong></div>
          </div>
        </div></div>
      </section>

      <section>
        <div class="section-head"><h3>📍 Alamat &amp; Lokasi</h3><small class="muted">${p.lat && p.lng ? "Koordinat tersimpan" : "Lokasi mengikuti GPS saat dashboard dibuka"}</small></div>
        <div class="card"><div class="card-inner">
          ${address
            ? `<p class="hp-address">${esc(address)}</p>`
            : `<div class="empty">Alamat belum lengkap. Lengkapi lewat Edit Profil agar pendonor mudah menemukan lokasi.</div>`}
          <div class="action-row wrap">
            <a class="btn btn-sm btn-outline" href="#/map?hospital=${encodeURIComponent(uid)}">🗺️ Buka Peta Pendonor</a>
          </div>
        </div></div>
      </section>

      <section>
        <div class="section-head"><h3>🩸 Ringkasan Stok Darah</h3><a class="btn btn-sm btn-outline" href="#/hospital">Kelola Stok</a></div>
        <div class="card"><div class="card-inner">
          <div class="hp-stock-grid">${hospitalProfileStockHTML(p)}</div>
        </div></div>
      </section>

      <section>
        <div class="section-head"><h3>📊 Rata-rata Pemakaian Harian</h3><small class="muted">Dasar batas minimum &amp; maksimum stok</small></div>
        <div class="card"><div class="card-inner">
          <div class="hp-avg-grid">${hospitalProfileAvgHTML(p)}</div>
          <p class="hint">Batas otomatis: minimum = rata-rata harian, maksimum = 6× rata-rata. Ubah lewat Edit Profil.</p>
        </div></div>
      </section>

      <div class="profile-pref">
        <div class="pref-copy">
          <strong>🌙 Mode Gelap</strong>
          <small class="muted">Ubah tampilan menjadi gelap agar lebih nyaman saat malam.</small>
        </div>
        <label class="switch" aria-label="Aktifkan mode gelap">
          <input type="checkbox" id="hp-dark" ${isDarkMode() ? "checked" : ""}>
          <i></i>
        </label>
      </div>

      <div class="action-row wrap">
        <button class="btn btn-danger" id="hp-logout">Keluar</button>
      </div>

      <div id="hp-edit-area"></div>`;

    bindHospitalProfileActions(page, state, paint);
  }

  paint();

  onValue(db.ref("Users/" + uid), (snap) => {
    const fresh = snap.val();
    if (!fresh) return;
    App.profile = { ...(App.profile || {}), ...fresh };
    if (!state.editing) paint();
  });

  onValue(db.ref("emergency_requests").orderByChild("hospitalId").equalTo(uid), (snap) => {
    const reqs = snap.val() || {};
    const active = Object.values(reqs).filter(r => r && r.status === "ACTIVE").length;
    state.activeCount = active;
    const el = page.querySelector("#hp-stat-active");
    if (el) el.textContent = String(active);
  });
}

function bindHospitalProfileActions(page, state, repaint) {
  const dark = page.querySelector("#hp-dark");
  if (dark) dark.onchange = (e) => {
    const on = !!e.target.checked;
    setDarkMode(on);
    toast(on ? "Mode gelap diaktifkan." : "Mode terang diaktifkan.", "success");
  };

  const logout = page.querySelector("#hp-logout");
  if (logout) logout.onclick = async () => {
    if (!await confirmDialog("Keluar dari akun?", "Anda akan diminta login kembali untuk mengakses aplikasi.", "Ya, Keluar")) return;
    if (App.profileRef) App.profileRef.off("value", App.profileListener);
    await auth.signOut();
    App.user = null;
    App.profile = null;
    navigate("#/login", true);
  };

  const edit = page.querySelector("#hp-edit");
  if (edit) edit.onclick = () => {
    state.editing = true;
    renderHospitalEditProfile(page, App.profile, {
      onDone: () => { state.editing = false; repaint(); },
      onCancel: () => {
        state.editing = false;
        const area = page.querySelector("#hp-edit-area");
        if (area) area.innerHTML = "";
      },
    });
    const area = page.querySelector("#hp-edit-area");
    if (area) area.scrollIntoView({ behavior: "smooth", block: "start" });
  };
}

function renderHospitalEditProfile(page, profile, handlers) {
  const p = profile || {};
  const area = page.querySelector("#hp-edit-area");
  if (!area) return;
  const uid = App.user.uid;
  const phoneRaw = (p.phone && String(p.phone).trim() !== "-") ? String(p.phone) : "";
  const cc = COUNTRY_CODES.map(([v]) => v).find(v => phoneRaw.startsWith(v)) || "+62";
  const phoneLocal = phoneRaw.replace(cc, "").replace(/^0+/, "");
  const avgVal = b => {
    const raw = p.avgDailyUsage && p.avgDailyUsage[b];
    return raw != null && String(raw).trim() !== "" ? String(raw) : "";
  };

  area.innerHTML = `
    <div class="card"><div class="card-inner">
      <div class="section-head"><h3>✏️ Edit Profil Rumah Sakit</h3><small class="muted">Perubahan langsung dipakai dashboard</small></div>
      <form id="hp-edit-form" class="form">
        <label class="field"><span>Nama Rumah Sakit / PMI</span>
          <input class="input" id="he-name" value="${esc(p.name || "")}" placeholder="contoh: RSUD Kota Bandung" required></label>
        <label class="field"><span>No. Telepon Kantor</span>
          <div class="phone-wrap">
            <select class="input ccode" id="he-cc">${countryCodeOptionsHTML(cc)}</select>
            <input class="input" id="he-phone" value="${esc(phoneLocal)}" placeholder="contoh: 22 4213 00" required>
          </div>
          <small class="hint">Ketik tanpa awalan 0 / +62</small>
        </label>
        <div class="grid2">
          <label class="field"><span>Jam Buka</span><input class="input" id="he-open" type="time" value="${esc(p.openTime || "08:00")}"></label>
          <label class="field"><span>Jam Tutup</span><input class="input" id="he-close" type="time" value="${esc(p.closeTime || "21:00")}"></label>
        </div>

        <h4 class="form-sub">Alamat Rumah Sakit</h4>
        <div class="grid2">
          <label class="field"><span>Provinsi</span>
            <input class="input" id="he-province" value="${esc(p.addressProvince || "")}" placeholder="contoh: Jawa Barat" list="dl-provinces"></label>
          <label class="field"><span>Kota / Kabupaten</span>
            <input class="input" id="he-city" value="${esc(p.addressCity || "")}" placeholder="contoh: Bandung" list="dl-reg-cities"></label>
          <label class="field"><span>Kecamatan</span>
            <input class="input" id="he-district" value="${esc(p.addressDistrict || "")}" placeholder="contoh: Kec. Sumur Bandung" list="dl-reg-districts"></label>
          <label class="field"><span>Kelurahan / Desa</span>
            <input class="input" id="he-village" value="${esc(p.addressVillage || "")}" placeholder="contoh: Kel. Babakan Ciamis" list="dl-reg-villages"></label>
        </div>
        <label class="field"><span>Alamat — Jalan &amp; No.</span>
          <input class="input" id="he-street" value="${esc(p.addressStreet || "")}" placeholder="contoh: Jl. Sinkawu No. 6"></label>
        <div class="grid2">
          <label class="field"><span>RT</span><input class="input" id="he-rt" value="${esc(p.addressRt || "")}" inputmode="numeric" placeholder="001"></label>
          <label class="field"><span>RW</span><input class="input" id="he-rw" value="${esc(p.addressRw || "")}" inputmode="numeric" placeholder="002"></label>
        </div>
        <label class="field"><span>Kode Pos</span>
          <input class="input" id="he-postal" value="${esc(p.addressPostal || "")}" inputmode="numeric" pattern="[0-9]{5}" placeholder="40151"></label>

        <div class="hp-readonly">
          <small>Nomor Izin / Akreditasi</small>
          <strong>${esc(p.licenseNumber || "-")}</strong>
          <small class="hint">Nomor izin terkunci. Hubungi admin bila perlu diperbarui.</small>
        </div>

        <h4 class="form-sub">Rata-rata pemakaian per hari (kantong)</h4>
        <p class="hint">Batas stok otomatis: minimum = rata-rata, maksimum = 6× rata-rata. Isi 0 bila tidak ada pemakaian rutin.</p>
        <div class="grid4 hp-avg-edit">
          ${BLOOD_TYPES.map(b => `
            <label class="field"><span>${b}</span>
              <input class="input hp-avg-input" data-b="${b}" type="number" min="0" max="50" step="1" value="${esc(avgVal(b))}" placeholder="0"></label>`).join("")}
        </div>

        <div class="action-row">
          <button class="btn btn-primary" type="submit">Simpan Perubahan</button>
          <button class="btn btn-ghost" type="button" id="he-cancel">Batal</button>
        </div>
      </form>
    </div></div>`;

  const form = area.querySelector("#hp-edit-form");
  bindCleanInput(form.querySelector("#he-name"), cleanDisplayName);
  bindCleanInput(form.querySelector("#he-phone"), sanitizePhoneTyping);
  ["#he-province", "#he-city", "#he-district", "#he-village"].forEach(sel => {
    bindCleanInput(form.querySelector(sel), cleanRegionName);
  });
  bindRegionCascade(form, {
    ids: { province: "#he-province", city: "#he-city", district: "#he-district", village: "#he-village" },
    listIds: { province: "dl-provinces", city: "dl-reg-cities", district: "dl-reg-districts", village: "dl-reg-villages" },
  });
  bindTimePicker(form.querySelector("#he-open"));
  bindTimePicker(form.querySelector("#he-close"));

  form.querySelector("#he-cancel").onclick = () => {
    if (handlers && handlers.onCancel) handlers.onCancel();
    else area.innerHTML = "";
  };

  form.onsubmit = async (e) => {
    e.preventDefault();
    const g = id => form.querySelector(id).value.trim();
    const name = cleanDisplayName(g("#he-name"));
    if (!name) return toast("Nama rumah sakit wajib diisi", "error");
    const localPhone = phoneLocalPart(g("#he-phone"));
    if (!localPhone) return toast("Nomor telepon kantor wajib diisi", "error");
    if (!/^\d{8,13}$/.test(localPhone)) return toast("Nomor telepon kantor tidak valid (8–13 digit)", "error");
    const openTime = g("#he-open");
    const closeTime = g("#he-close");
    const hoursError = operatingHoursError(openTime, closeTime);
    if (hoursError) return toast(hoursError, "error");
    const regionValues = {
      province: g("#he-province"), city: g("#he-city"),
      district: g("#he-district"), village: g("#he-village"),
    };
    // Validasi wilayah hanya saat datanya diubah, supaya akun lama dengan
    // alamat yang belum cocok dengan daftar wilayah tetap bisa menyimpan
    // perubahan lain (mis. nomor telepon atau jam operasional).
    const originalRegion = {
      province: cleanRegionName(p.addressProvince || ""),
      city: cleanRegionName(p.addressCity || ""),
      district: cleanRegionName(p.addressDistrict || ""),
      village: cleanRegionName(p.addressVillage || ""),
    };
    const regionChanged = Object.keys(regionValues)
      .some(k => cleanRegionName(regionValues[k]) !== originalRegion[k]);
    if (regionChanged && regionValues.province && regionValues.city) {
      const regionError = validateRegionSelection(regionValues);
      if (regionError) return toast(regionError, "error");
    }

    const avg = {};
    let avgError = "";
    form.querySelectorAll(".hp-avg-input").forEach(inp => {
      const raw = String(inp.value || "").trim();
      const v = raw === "" ? 0 : Number(raw);
      if (!Number.isInteger(v) || v < 0 || v > 50) {
        avgError = "Rata-rata pemakaian harus 0–50 kantong";
      }
      avg[inp.dataset.b] = String(Number.isInteger(v) ? Math.max(0, Math.min(50, v)) : 0);
    });
    if (avgError) return toast(avgError, "error");

    // Batas stok diturunkan ulang dari rata-rata pemakaian yang baru.
    const nextProfile = { ...p, avgDailyUsage: avg };
    const mins = {}, maxs = {}, needs = {};
    BLOOD_TYPES.forEach(b => {
      const lim = stockLimitsFor(nextProfile, b,
        p.stock_min && p.stock_min[b], p.stock_max && p.stock_max[b]);
      mins[b] = lim.min;
      maxs[b] = lim.max;
      const val = Math.max(0, parseInt(p.stock && p.stock[b], 10) || 0);
      // Aturan yang sama dengan dashboard: di bawah min wajib butuh,
      // di atas maks tidak butuh, dalam rentang pertahankan pilihan lama.
      needs[b] = val < lim.min ? true : val > lim.max ? false : !!(p.stock_status && p.stock_status[b]);
    });

    const updates = {
      name,
      phone: form.querySelector("#he-cc").value + localPhone,
      openTime,
      closeTime,
      addressProvince: cleanRegionName(g("#he-province")),
      addressCity: cleanRegionName(g("#he-city")),
      addressDistrict: cleanRegionName(g("#he-district")),
      addressVillage: cleanRegionName(g("#he-village")),
      addressStreet: g("#he-street"),
      addressRt: g("#he-rt"),
      addressRw: g("#he-rw"),
      addressPostal: g("#he-postal"),
      avgDailyUsage: avg,
      stock_min: mins,
      stock_max: maxs,
      stock_status: needs,
    };

    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.textContent = "Menyimpan…";
    try {
      await db.ref("Users/" + uid).update(updates);
      App.profile = { ...(App.profile || {}), ...updates };
      toast("Profil rumah sakit diperbarui.", "success");
      if (handlers && handlers.onDone) handlers.onDone();
      else area.innerHTML = "";
    } catch (err) {
      toast("Gagal menyimpan profil: " + (err.message || err), "error");
      btn.disabled = false;
      btn.textContent = "Simpan Perubahan";
    }
  };
}

// ---------------------------------------------------------------- DASHBOARD
registerRoute("hospital", (view) => {
  const page = renderShell(view);
  const uid = App.user.uid;

  // update lokasi RS (dipakai radar & rute)
  getCurrentPosition().then(pos => {
    db.ref("Users/" + uid).update({
      lat: pos.lat, lng: pos.lng,
      currentLocationLabel: hospitalLocationLabel(App.profile),
    });
  }).catch(() => {});

  const verif = hospitalVerificationView(App.profile);

  page.innerHTML = `
    <section class="hero-mini hospital-hero">
      <h2>${esc(App.profile.name || "Rumah Sakit")}</h2>
      <p>Dashboard manajemen stok & siaran kebutuhan darah.</p>
      <div class="chip-row">
        <span class="chip">🕒 ${esc(App.profile.openTime || "-")} – ${esc(App.profile.closeTime || "-")}</span>
        ${verif.chip}
      </div>
    </section>

    <div id="hosp-verif-banner-wrap">${verif.banner}</div>

    <div class="action-row wrap" id="hosp-create-area">
      ${verif.verified
        ? `<a class="btn btn-primary" href="#/hospital/create">🚨 Siarkan Permintaan Darurat</a>`
        : `<button type="button" class="btn btn-primary" id="hosp-create-locked">🔒 Siarkan Permintaan Darurat</button>`}
      <a class="btn btn-outline" href="#/hospital/history">📜 Riwayat Siaran &amp; Donasi</a>
      <a class="btn btn-outline" href="#/hospital/requests">📋 Semua Siaran</a>
    </div>

    <section>
      <div class="section-head"><h3>🚨 Siaran Darurat Aktif</h3><small class="muted" id="hosp-active-count"></small></div>
      <div id="my-requests" class="feed"></div>
    </section>

    <section>
      <div class="section-head"><h3>📦 Stok Darah</h3><small class="muted">Jumlah kantong, batas minimal/maksimal, dan status butuh donor per golongan</small></div>
      <div class="card"><div class="card-inner">
        <div class="stock-grid" id="stock-grid"></div>
        <div class="stock-save-row">
          <button class="btn btn-primary" id="save-stock">💾 Simpan Stok</button>
          <small class="muted" id="stock-verif-note">${verif.verified
            ? "Perubahan langsung menyinkronkan siaran stok rutin."
            : "Stok tetap dapat disimpan, namun siaran stok rutin baru aktif setelah KYC terverifikasi."}</small>
        </div>
      </div></div>
    </section>
  `;

  const stockGrid = page.querySelector("#stock-grid");
  const draft = loadStockDraft(uid);
  const stockState = {
    ...(draft || readStockFromProfile(App.profile)),
    dirty: !!draft,
    locked: {},
  };

  function markStockDirty() {
    stockState.dirty = true;
    saveStockDraft(uid, stockState);
  }

  function renderStock() {
    stockGrid.innerHTML = BLOOD_TYPES.map(b => {
      const limits = stockLimitsFor(App.profile, b, stockState.min[b], stockState.max[b]);
      stockState.min[b] = String(limits.min);
      stockState.max[b] = String(limits.max);
      const val = Math.max(0, parseInt(stockState.stock[b], 10) || 0);
      const autoOn = val < limits.min;
      const autoOff = val > limits.max;
      if (autoOn) stockState.need[b] = true;
      else if (autoOff) stockState.need[b] = false;
      stockState.locked[b] = autoOn || autoOff;
      return `
      <div class="stock-item" data-b="${b}">
        <div class="stock-label">
          <span class="blood-pill ${b.replace("+","pos").replace("-","neg")}">${b}</span>
          <div class="stock-range" title="Batas otomatis dari rata-rata pemakaian ${b}">
            <span class="stock-limit">min <b>${limits.min}</b></span>
            <span class="stock-limit">maks <b>${limits.max}</b></span>
          </div>
        </div>
        <div class="stock-body">
          <div class="stock-count">
            <div class="stock-stepper">
              <button type="button" class="stock-step" data-step="-1" data-b="${b}" aria-label="Kurangi kantong ${b}">−</button>
              <input class="input stock-val" data-b="${b}" type="number" min="0" value="${esc(stockState.stock[b])}">
              <button type="button" class="stock-step" data-step="1" data-b="${b}" aria-label="Tambah kantong ${b}">+</button>
            </div>
            <label class="switch stock-need" title="${autoOn ? "Wajib aktif: stok di bawah minimum" : autoOff ? "Tidak dapat diaktifkan: stok sudah di atas maksimum" : "Dapat diaktifkan manual"}">
              <input type="checkbox" data-b="${b}" ${stockState.need[b] ? "checked" : ""} ${(autoOn || autoOff) ? "disabled" : ""}><i></i><small>butuh donor</small>
            </label>
          </div>
          <span class="stock-tag"></span>
        </div>
      </div>`;
    }).join("");
    updateStockWarnings();
  }

  function syncNeedForStock(b) {
    const item = Array.from(stockGrid.querySelectorAll(".stock-item")).find(x => x.dataset.b === b);
    if (!item) return;
    const val = Math.max(0, parseInt(item.querySelector(".stock-val").value, 10) || 0);
    const min = Number(stockState.min[b]) || 0;
    const max = Number(stockState.max[b]) || 1;
    const sw = item.querySelector(".stock-need input");
    if (!sw) return;
    const wasLocked = !!stockState.locked[b];
    if (val < min) {
      stockState.need[b] = true;
      sw.checked = true;
      sw.disabled = true;
      stockState.locked[b] = true;
      item.querySelector(".stock-need").title = "Wajib aktif: stok di bawah minimum";
    } else if (val > max) {
      stockState.need[b] = false;
      sw.checked = false;
      sw.disabled = true;
      stockState.locked[b] = true;
      item.querySelector(".stock-need").title = "Tidak dapat diaktifkan: stok sudah di atas maksimum";
    } else {
      sw.disabled = false;
      // Saat stok kembali ke rentang aman dari kondisi terkunci, default OFF.
      if (wasLocked) { stockState.need[b] = false; sw.checked = false; }
      else { stockState.need[b] = !!sw.checked; }
      stockState.locked[b] = false;
      item.querySelector(".stock-need").title = "Dapat diaktifkan manual";
    }
  }

  function updateStockWarnings() {
    stockGrid.querySelectorAll(".stock-item").forEach(item => {
      const b = item.dataset.b;
      const val = Math.max(0, parseInt(item.querySelector(".stock-val").value, 10) || 0);
      const min = Number(stockState.min[b]) || 0;
      const max = Number(stockState.max[b]) || 1;
      let tag = item.querySelector(".stock-tag");
      if (!tag) { tag = document.createElement("span"); tag.className = "stock-tag"; item.querySelector(".stock-body").appendChild(tag); }
      if (val < min) {
        tag.textContent = `⚠️ di bawah minimum (${min}) — butuh donor`;
        tag.className = "stock-tag low";
        item.classList.add("warn-low"); item.classList.remove("warn-high");
      } else if (val > max) {
        tag.textContent = `⛔ melebihi kapasitas (maks ${max})`;
        tag.className = "stock-tag high";
        item.classList.add("warn-high"); item.classList.remove("warn-low");
      } else if (val === max) {
        tag.textContent = `✓ penuh (maks ${max})`;
        tag.className = "stock-tag ok";
        item.classList.remove("warn-low", "warn-high");
      } else {
        tag.textContent = `✓ aman (${min}–${max})`;
        tag.className = "stock-tag ok";
        item.classList.remove("warn-low", "warn-high");
      }
    });
  }

  stockGrid.addEventListener("input", (e) => {
    const input = e.target;
    if (!input.matches(".stock-val")) return;
    const b = input.dataset.b;
    if (input.value === "") {
      stockState.stock[b] = "";
    } else {
      const v = Math.max(0, parseInt(input.value, 10) || 0);
      if (input.value !== String(v)) input.value = String(v);
      stockState.stock[b] = String(v);
    }
    syncNeedForStock(b);
    markStockDirty();
    updateStockWarnings();
  });

  stockGrid.addEventListener("change", (e) => {
    const target = e.target;
    if (target.matches(".stock-val")) {
      const b = target.dataset.b;
      const v = Math.max(0, parseInt(target.value, 10) || 0);
      target.value = String(v);
      stockState.stock[b] = String(v);
      syncNeedForStock(b);
      markStockDirty();
      updateStockWarnings();
      return;
    }
    const sw = target.closest(".stock-need input");
    if (!sw || sw.disabled) return;
    stockState.need[sw.dataset.b] = !!sw.checked;
    markStockDirty();
  });

  stockGrid.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-step]");
    if (!btn) return;
    const b = btn.dataset.b;
    const input = Array.from(stockGrid.querySelectorAll(".stock-val")).find(i => i.dataset.b === b);
    if (!input) return;
    const delta = parseInt(btn.dataset.step, 10) || 0;
    const next = Math.max(0, (parseInt(input.value, 10) || 0) + delta);
    input.value = String(next);
    stockState.stock[b] = String(next);
    syncNeedForStock(b);
    markStockDirty();
    updateStockWarnings();
  });

  renderStock();
  if (draft) toast("Draf stok yang belum disimpan dipulihkan.", "info");

  function bindLockedCreate() {
    const locked = page.querySelector("#hosp-create-locked");
    if (!locked) return;
    locked.onclick = () => {
      const v = hospitalVerificationView(App.profile);
      modal({
        title: v.state === "REJECTED" ? "Verifikasi KYC Ditolak" : "Menunggu Verifikasi KYC",
        body: v.banner || `<p class="muted">Fitur ini memerlukan akun rumah sakit yang sudah terverifikasi.</p>`,
        actions: [
          { label: "Tutup", value: null },
          { label: "Buka Status Verifikasi", primary: true, onClick: (close) => { close(); navigate("#/verify"); } },
        ],
      });
    };
  }
  bindLockedCreate();

  page.querySelector("#save-stock").onclick = async (e) => {
    const btn = e.currentTarget;
    if (btn.disabled) return;
    const stock = {}, needs = {}, mins = {}, maxs = {};
    for (const b of BLOOD_TYPES) {
      const val = Math.max(0, parseInt(stockState.stock[b], 10) || 0);
      const limits = stockLimitsFor(App.profile, b, stockState.min[b], stockState.max[b]);
      const mn = limits.min, mx = limits.max;
      stock[b] = String(val);
      // Toggle mengikuti aturan otomatis saat stok di luar rentang.
      needs[b] = val < mn ? true : val > mx ? false : !!stockState.need[b];
      mins[b] = mn;
      maxs[b] = mx;
      stockState.stock[b] = String(val);
      stockState.min[b] = String(mn);
      stockState.max[b] = String(mx);
      stockState.need[b] = needs[b];
    }

    btn.disabled = true;
    btn.textContent = "Menyimpan…";
    try {
      await db.ref("Users/" + uid).update({ stock, stock_status: needs, stock_min: mins, stock_max: maxs });
      App.profile = { ...App.profile, stock, stock_status: needs, stock_min: mins, stock_max: maxs };

      const activeSnap = await db.ref("emergency_requests").orderByChild("hospitalId").equalTo(uid).once("value");
      const activeBloods = Object.values(activeSnap.val() || {})
        .filter(r => r && r.status === "ACTIVE" && r.bloodType)
        .map(r => r.bloodType);
      const published = await syncHospitalNormalBroadcast(uid, App.profile, activeBloods);
      clearStockDraft(uid);
      stockState.dirty = false;
      renderStock();
      const needCount = BLOOD_TYPES.filter(b => stockState.need[b]).length;
      toast(published
        ? `Stok tersimpan. ${needCount} golongan aktif butuh donor dan siaran rutin diperbarui.`
        : (isVerifiedAccount(App.profile)
          ? "Stok tersimpan. Semua stok dalam batas aman, siaran rutin dimatikan."
          : "Stok tersimpan. Siaran rutin aktif otomatis setelah KYC terverifikasi."), "success");
    } catch (err) {
      toast("Gagal menyimpan stok: " + (err.message || err), "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "💾 Simpan Stok";
    }
  };

  function applyVerificationUI(profile) {
    const v = hospitalVerificationView(profile);
    const badgeWrap = page.querySelector("#hosp-verif-badge");
    if (badgeWrap) badgeWrap.outerHTML = v.chip;
    const bannerWrap = page.querySelector("#hosp-verif-banner-wrap");
    if (bannerWrap) bannerWrap.innerHTML = v.banner;
    const createArea = page.querySelector("#hosp-create-area");
    if (createArea) {
      createArea.innerHTML = `
        ${v.verified
          ? `<a class="btn btn-primary" href="#/hospital/create">🚨 Siarkan Permintaan Darurat</a>`
          : `<button type="button" class="btn btn-primary" id="hosp-create-locked">🔒 Siarkan Permintaan Darurat</button>`}
        <a class="btn btn-outline" href="#/hospital/history">📜 Riwayat Siaran &amp; Donasi</a>
        <a class="btn btn-outline" href="#/hospital/requests">📋 Semua Siaran</a>`;
      bindLockedCreate();
    }
    const note = page.querySelector("#stock-verif-note");
    if (note) {
      note.textContent = v.verified
        ? "Perubahan langsung menyinkronkan siaran stok rutin."
        : "Stok tetap dapat disimpan, namun siaran stok rutin baru aktif setelah KYC terverifikasi.";
    }
  }

  onValue(db.ref("Users/" + uid), (snap) => {
    const p = snap.val();
    if (!p) return;
    App.profile = { ...(App.profile || {}), ...p };
    applyVerificationUI(App.profile);
    if (!stockState.dirty) {
      const fresh = readStockFromProfile(App.profile);
      stockState.stock = fresh.stock;
      stockState.need = fresh.need;
      stockState.min = fresh.min;
      stockState.max = fresh.max;
      if (stockGrid.isConnected) renderStock();
    }
  });

  onValue(db.ref("emergency_requests").orderByChild("hospitalId").equalTo(uid), (snap) => {
    const reqs = snap.val() || {};
    const list = Object.entries(reqs).filter(([, r]) => r.status === "ACTIVE" || r.status === "FULFILLED")
      .sort((a, b) => (b[1].timestamp || 0) - (a[1].timestamp || 0));
    const countEl = page.querySelector("#hosp-active-count");
    if (countEl) countEl.textContent = list.length ? `${list.length} siaran` : "";
    page.querySelector("#my-requests").innerHTML = list.length ? list.map(([id, r]) => `
      <div class="req-card ${r.urgency || "LOW"}">
        <div class="req-top">
          <span class="blood-pill ${String(r.bloodType || "").replace("+","pos").replace("-","neg")}">${esc(r.bloodType || "-")}</span>
          <span class="bags">${r.bagsNeeded || 0} kantong</span>
        </div>
        <div class="req-main">
          <strong>${esc(r.message || "Permintaan darurat")}</strong>
          <small class="muted">${fmtDate(r.timestamp || Date.now())} · ${fmtTime(r.timestamp || Date.now())} · pendonor berjalan: ${r.donorOnWayCount || 0}</small>
          ${urgencyBadge(r.urgency)} ${statusBadge(r.status)}
        </div>
        <div class="action-row wrap">
          ${r.status === "ACTIVE"
            ? `<a class="btn btn-sm btn-primary" href="#/hospital/applicants/${id}">Kelola Pengajuan</a>
               <button type="button" class="btn btn-sm btn-danger" data-cancel-req="${id}">Batalkan Siaran</button>`
            : `<a class="btn btn-sm btn-outline" href="#/hospital/history/${id}">Lihat Detail</a>`}
        </div>
      </div>`).join("")
      : `<div class="empty">Belum ada siaran aktif.</div>`;

    page.querySelectorAll("[data-cancel-req]").forEach(btn => {
      btn.onclick = async () => {
        const reqId = btn.dataset.cancelReq;
        const r = reqs[reqId] || {};
        if (!await confirmDialog(
          "Batalkan siaran darurat?",
          `Siaran ${r.bloodType || ""} (${r.bagsNeeded || 0} kantong) akan dihentikan. Pelamar aktif diberi status DIBATALKAN.`,
          "Ya, Batalkan Siaran"
        )) return;
        btn.disabled = true;
        btn.textContent = "Membatalkan…";
        const ok = await cancelHospitalBroadcast(reqId);
        if (ok) navigate("#/hospital");
        else if (btn.isConnected) { btn.disabled = false; btn.textContent = "Batalkan Siaran"; }
      };
    });
  });
});

// ---------------------------------------------------------------- RIWAYAT SIARAN & DONASI MASUK (RS)
registerRoute("hospital/history", (view, params) => {
  const page = renderShell(view);
  const myName = App.profile.name;
  const focusReqId = params && params[0];
  let focusOpened = false;

  page.innerHTML = `
    <div class="section-head">
      <div>
        <h3>📜 Riwayat Siaran &amp; Donasi Masuk</h3>
        <small class="muted">Arsip siaran, pengajuan pendonor, dan donasi di ${esc(myName)}</small>
      </div>
      <a class="btn btn-sm btn-outline" href="#/hospital">← Beranda</a>
    </div>
    <section>
      <div class="section-head"><h3>🚨 Siaran &amp; Pengajuan</h3><small class="muted" id="h-req-count"></small></div>
      <div id="h-reqs" class="feed"></div>
    </section>
    <section>
      <div class="section-head"><h3>🩸 Donasi Masuk</h3><small class="muted">Termasuk berhasil, gagal, dan dibatalkan</small></div>
      <div id="h-hist" class="feed"></div>
    </section>`;

  function applicantSummary(apps) {
    const map = {};
    Object.values(apps || {}).forEach(a => {
      const st = a.status || "PENDING";
      map[st] = (map[st] || 0) + 1;
    });
    return Object.entries(map)
      .map(([st, n]) => `${statusBadge(st)} <small class="muted">×${n}</small>`)
      .join(" ");
  }

  function openBroadcastDetail(reqId, root) {
    const r = ((root.emergency_requests || {})[reqId]) || null;
    if (!r) return toast("Detail siaran tidak ditemukan.", "error");
    const appsAll = ((root.applicants || {})[reqId]) || {};
    const donors = root.Users || {};
    const rows = Object.entries(appsAll)
      .sort((a, b) => (a[1].applyTime || 0) - (b[1].applyTime || 0));
    const body = document.createElement("div");
    body.innerHTML = `
      <div class="detail-head">
        <div>
          <div class="chip-row">${urgencyBadge(r.urgency)} ${statusBadge(r.status)}</div>
          <h4>${esc(r.hospitalName || "Rumah Sakit")}</h4>
          <small class="muted">${esc(r.locationLabel || "-")}</small>
        </div>
        <span class="blood-pill big ${String(r.bloodType || "").replace("+", "pos").replace("-", "neg")}">${esc(r.bloodType || "-")}</span>
      </div>
      <div class="stat-row">
        <div class="stat"><small>Kebutuhan</small><strong>${esc(r.bagsNeeded || 0)} kantong</strong></div>
        <div class="stat"><small>Dibuat</small><strong>${r.timestamp ? fmtDateTime(r.timestamp) : "-"}</strong></div>
        <div class="stat"><small>Status</small><strong>${r.status || "-"}</strong></div>
      </div>
      ${r.message ? `<blockquote class="note">${esc(r.message)}</blockquote>` : ""}
      ${r.cancelledAt ? `<p class="muted small">Dibatalkan: ${fmtDateTime(r.cancelledAt)}</p>` : ""}
      <h4 class="form-sub">Pengajuan Pendonor (${rows.length})</h4>
      ${rows.length ? `<div class="feed">${rows.map(([uid, a]) => {
        const d = donors[uid] || {};
        return `<div class="req-card hist">
          <div class="req-top">
            <strong>🩸 ${esc(d.name || a.donorName || uid.slice(0, 8))}</strong>
            ${statusBadge(a.status || "PENDING")}
          </div>
          <div class="req-main">
            <small class="muted">Gol. ${esc(a.bloodType || d.bloodType || "-")} ·
              ±${Number(a.distanceKm || 0).toFixed(1)} km · daftar ${a.applyTime ? fmtAgo(a.applyTime) : "-"}</small>
            ${a.arriveTime ? `<small class="muted">Tiba ${esc(a.arriveTime)}</small>` : ""}
          </div>
          ${uid !== App.user.uid ? `<a class="btn btn-sm btn-outline" href="#/chat/${roomIdFor(App.user.uid, uid)}">💬 Chat Pendonor</a>` : ""}
        </div>`;
      }).join("")}</div>` : `<p class="muted small">Belum ada pendonor yang mengajukan pada siaran ini.</p>`}
      <div class="action-row wrap" id="hd-actions"></div>`;
    const actions = [];
    if (r.status === "ACTIVE") {
      actions.push({ label: "Kelola Pengajuan", primary: true, onClick: (close) => { close(); navigate("#/hospital/applicants/" + reqId); } });
      actions.push({
        label: "Batalkan Siaran", danger: true, onClick: async (close) => {
          if (!await confirmDialog("Batalkan siaran darurat?", "Pelamar aktif akan diberi status DIBATALKAN.", "Ya, Batalkan Siaran")) return false;
          close();
          const ok = await cancelHospitalBroadcast(reqId);
          if (ok) navigate("#/hospital");
        }
      });
    }
    actions.push({ label: "Tutup", value: null });
    modal({ title: "Detail Siaran Darurat", body, wide: true, actions });
  }

  onValue(db.ref("/"), (snap) => {
    const root = snap.val() || {};
    const users = root.Users || {};
    const reqEntries = Object.entries(root.emergency_requests || {})
      .filter(([, r]) => r && r.hospitalId === App.user.uid)
      .sort((a, b) => (b[1].timestamp || 0) - (a[1].timestamp || 0));

    const reqCount = page.querySelector("#h-req-count");
    if (reqCount) reqCount.textContent = reqEntries.length ? `${reqEntries.length} siaran` : "";
    page.querySelector("#h-reqs").innerHTML = reqEntries.length ? reqEntries.map(([id, r]) => {
      const apps = ((root.applicants || {})[id]) || {};
      return `
        <div class="req-card ${r.urgency || "LOW"} hist">
          <div class="req-top">
            <div class="chip-row">
              <span class="blood-pill ${String(r.bloodType || "").replace("+", "pos").replace("-", "neg")}">${esc(r.bloodType || "-")}</span>
              ${statusBadge(r.status)}
            </div>
            <span class="bags">${esc(r.bagsNeeded || 0)} kantong</span>
          </div>
          <div class="req-main">
            <strong>${esc(r.message || "Permintaan darurat")}</strong>
            <small class="muted">${r.timestamp ? `${fmtDate(r.timestamp)} · ${fmtTime(r.timestamp)}` : "-"} ·
              ${Object.keys(apps).length} pengajuan</small>
            <div class="chip-row">${applicantSummary(apps) || '<span class="muted small">Belum ada pengajuan</span>'}</div>
          </div>
          <div class="action-row wrap">
            <button type="button" class="btn btn-sm btn-outline" data-detail-req="${id}">Lihat Detail</button>
            ${r.status === "ACTIVE" ? `<a class="btn btn-sm btn-primary" href="#/hospital/applicants/${id}">Kelola Pengajuan</a>` : ""}
          </div>
        </div>`;
    }).join("") : `<div class="empty">Belum ada siaran darurat atas nama rumah sakit Anda.</div>`;

    page.querySelectorAll("[data-detail-req]").forEach(btn => {
      btn.onclick = () => openBroadcastDetail(btn.dataset.detailReq, root);
    });

    if (focusReqId && !focusOpened) {
      focusOpened = true;
      openBroadcastDetail(focusReqId, root);
    }

    const donorHistory = root.donorHistory || {};
    const rows = [];
    for (const dUid in donorHistory) {
      for (const h of Object.values(donorHistory[dUid] || {})) {
        if (!h) continue;
        const belongs = h.hospitalId ? h.hospitalId === App.user.uid : h.hospitalName === myName;
        if (belongs) {
          rows.push({
            ...h,
            donorName: (users[dUid] || {}).name || h.donorName || dUid.slice(0, 8),
            donorUid: dUid,
          });
        }
      }
    }
    rows.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    page.querySelector("#h-hist").innerHTML = rows.length ? rows.map(r => `
      <div class="req-card hist">
        <div class="req-top">
          <strong>🩸 ${esc(r.donorName)}</strong>
          ${statusBadge(r.status || "BERHASIL")}
        </div>
        <div class="req-main">
          <small class="muted">${esc(r.date || "-")} · tiba ${esc(r.arriveTime || "-")} · Gol. ${esc(r.bloodType || "-")}</small>
          ${r.requestId ? `<small class="muted">Siaran: ${esc(r.requestId.slice(0, 8))}…</small>` : ""}
          ${r.rejectionReason ? `<p class="req-msg danger">${esc(r.rejectionReason)}</p>` : ""}
        </div>
        <div class="action-row wrap">
          ${r.requestId ? `<a class="btn btn-sm btn-outline" href="#/hospital/history/${esc(r.requestId)}">Lihat Siaran</a>` : ""}
          ${r.donorUid && r.donorUid !== App.user.uid ? `<a class="btn btn-sm btn-outline" href="#/chat/${roomIdFor(App.user.uid, r.donorUid)}">💬 Chat Pendonor</a>` : ""}
        </div>
      </div>`).join("")
      : `<div class="empty">Belum ada riwayat donasi masuk yang tercatat.</div>`;
  });
});

// ---------------------------------------------------------------- BUAT PERMINTAAN
registerRoute("hospital/create", (view) => {
  const page = renderShell(view);
  const uid = App.user.uid;
  const verif = hospitalVerificationView(App.profile);

  if (!verif.verified && App.profile.role !== "ADMIN") {
    page.innerHTML = `
      <div class="card"><div class="card-inner center">
        <div class="cert-icon">🔒</div>
        <h3>Siaran Darurat Dikunci</h3>
        <p class="muted">Siaran darurat hanya dapat dibuat oleh rumah sakit yang sudah lolos verifikasi KYC.</p>
        ${verif.banner}
        <div class="action-row center">
          <a class="btn btn-outline" href="#/hospital">← Kembali</a>
          <a class="btn btn-primary" href="#/verify">Lihat Status Verifikasi</a>
        </div>
      </div></div>`;
    return;
  }

  let selectedBlood = "A+", selectedUrgency = "HIGH";
  let activeRequests = {};
  const URGENCY = {
    HIGH: { label: "SANGAT URGENT", isEmergency: true, level: 1, desc: "Kebutuhan mendesak, kondisi pasien kritis" },
    MID: { label: "URGENT BIASA", isEmergency: true, level: 2, desc: "Diperlukan dalam 1–2 hari" },
    LOW: { label: "KEBUTUHAN DARAH BIASA", isEmergency: false, level: 3, desc: "Stok menipis, penerimaan rutin" },
  };

  function stockBase(b) {
    const p = App.profile || {};
    const raw = (p.stock || {})[b];
    const val = (raw != null && raw !== "") ? Number(raw) : null;
    const limits = stockLimitsFor(p, b, p.stock_min && p.stock_min[b], p.stock_max && p.stock_max[b]);
    const sufficient = val != null && val >= limits.max;
    return { val, min: limits.min, max: limits.max, sufficient };
  }

  // Pilih golongan pertama yang stoknya belum mencukupi agar pilihan awal valid.
  const firstSelectable = BLOOD_TYPES.find(b => !stockBase(b).sufficient) || "";
  if (firstSelectable) selectedBlood = firstSelectable;

  page.innerHTML = `
    <div class="card"><div class="card-inner">
      <h3>🚨 Siarkan Permintaan Darah</h3>
      <p class="muted small">Siaran darurat akan tampil di feed pendonor dengan golongan darah yang kompatibel.</p>
      <form id="cr" class="form">
        <h4 class="form-sub">Golongan darah yang dibutuhkan</h4>
        <div class="blood-select" id="blood-select">
          ${BLOOD_TYPES.map(b => {
            const c = stockBase(b);
            const blocked = c.sufficient;
            return `<button type="button" class="blood-pill big ${b.replace("+","pos").replace("-","neg")} ${blocked ? "disabled" : ""}"
              data-b="${b}" ${blocked ? "disabled aria-disabled=\"true\"" : ""}
              title="${blocked ? `Stok ${b} sudah mencukupi (${c.val} dari maks ${c.max})` : `Siarkan kebutuhan ${b}`}">${b}</button>`;
          }).join("")}
        </div>
        <p class="muted small" id="blood-block-note"></p>
        <div class="stock-advisory" id="stock-advisory" aria-live="polite"></div>
        <h4 class="form-sub">Jumlah kantong</h4>
        <div class="stepper-input">
          <button type="button" id="bags-minus">−</button>
          <input class="input center" id="bags" value="2" readonly>
          <button type="button" id="bags-plus">+</button>
        </div>
        <h4 class="form-sub">Tingkat urgensi</h4>
        <div class="urgency-select" id="urgency-select">
          ${Object.entries(URGENCY).map(([k, v]) => `
            <button type="button" class="urg-btn ${k.toLowerCase()}" data-u="${k}">
              <strong>${v.label}</strong><small>${v.desc}</small>
            </button>`).join("")}
        </div>
        <label class="field"><span>Catatan untuk pendonor (opsional)</span>
          <textarea class="input" id="cr-msg" rows="3" placeholder="Contoh: Pasien operasi butuh 2 kantong A+ malam ini."></textarea>
        </label>
        <button class="btn btn-primary btn-block btn-lg" id="cr-send">📢 Kirim Siaran Sekarang</button>
      </form>
    </div></div>`;

  const advisoryEl = page.querySelector("#stock-advisory");

  function stockContext(b) {
    const p = App.profile || {};
    const base = stockBase(b);
    const need = !!(p.stock_status || {})[b];
    const activeSameBlood = Object.values(activeRequests)
      .filter(r => r && r.status === "ACTIVE" && r.bloodType === b);
    return {
      stockVal: base.val,
      min: base.min,
      max: base.max,
      sufficient: base.sufficient,
      need,
      activeSameBlood,
      hasStock: base.val != null,
    };
  }

  function updateAdvisory() {
    if (!advisoryEl) return;
    const c = stockContext(selectedBlood);
    const parts = [];
    if (c.activeSameBlood.length) {
      parts.push(`<div class="advisory-line danger">⚠️ Sudah ada ${c.activeSameBlood.length} siaran aktif untuk golongan <b>${esc(selectedBlood)}</b>. Selesaikan atau batalkan siaran lama terlebih dahulu.</div>`);
    }
    if (!c.hasStock) {
      parts.push(`<div class="advisory-line info">ℹ️ Belum ada data stok <b>${esc(selectedBlood)}</b>. Perbarui stok di Beranda agar siaran darurat dan siaran stok rutin konsisten.</div>`);
    } else {
      const stockText = `${c.stockVal} kantong${c.min != null ? ` (min ${c.min})` : ""}${c.max != null ? ` · maks ${c.max}` : ""}`;
      if (c.max != null && c.stockVal >= c.max) {
        parts.push(`<div class="advisory-line danger">⛔ Stok <b>${esc(selectedBlood)}</b> tercatat <b>${esc(stockText)}</b> — sudah penuh/melimpah. Pastikan permintaan darurat ini benar-benar dibutuhkan sebelum disiarkan.</div>`);
      } else if (c.min != null && c.stockVal < c.min) {
        parts.push(`<div class="advisory-line warn">🩸 Stok <b>${esc(selectedBlood)}</b> tercatat <b>${esc(stockText)}</b> — di bawah batas minimal. Siaran darurat relevan.</div>`);
      } else if (c.need) {
        parts.push(`<div class="advisory-line ok">✓ Golongan <b>${esc(selectedBlood)}</b> ditandai <b>butuh donor</b>. Stok saat ini ${esc(stockText)}.</div>`);
      } else {
        parts.push(`<div class="advisory-line warn">⚠️ Stok <b>${esc(selectedBlood)}</b> masih <b>${esc(stockText)}</b> dan belum ditandai butuh donor. Siaran tetap bisa dibuat, tetapi akan diminta konfirmasi.</div>`);
      }
    }
    advisoryEl.innerHTML = parts.join("");
  }

  const selBlood = (b, silent = false) => {
    const el = Array.from(page.querySelectorAll("#blood-select .blood-pill")).find(x => x.dataset.b === b);
    if (!el || el.disabled) {
      const c = stockBase(b);
      if (c.sufficient && !silent) toast(`Stok ${b} sudah mencukupi (${c.val} dari maks ${c.max}). Golongan ini tidak dapat disiarkan.`, "info");
      return;
    }
    selectedBlood = b;
    page.querySelectorAll("#blood-select .blood-pill").forEach(x => x.classList.toggle("sel", x.dataset.b === b));
    updateAdvisory();
  };
  const blockNote = page.querySelector("#blood-block-note");
  const blockedList = BLOOD_TYPES.filter(b => stockBase(b).sufficient);
  if (blockNote) {
    blockNote.innerHTML = blockedList.length
      ? `Golongan dengan stok sudah mencukupi/maksimal dinonaktifkan: ${blockedList.map(b => `<b>${b}</b>`).join(", ")}.`
      : "";
  }
  const sendBtn = page.querySelector("#cr-send");
  if (blockedList.length === BLOOD_TYPES.length && sendBtn) {
    sendBtn.disabled = true;
    sendBtn.textContent = "✅ Semua stok masih mencukupi — siaran darurat tidak diperlukan";
  }
  page.querySelectorAll("#blood-select .blood-pill").forEach(el => el.onclick = () => selBlood(el.dataset.b));
  selBlood(selectedBlood, true);

  page.querySelector("#bags-minus").onclick = () => { const i = page.querySelector("#bags"); i.value = Math.max(1, +i.value - 1); };
  page.querySelector("#bags-plus").onclick = () => { const i = page.querySelector("#bags"); i.value = Math.min(99, +i.value + 1); };

  const selUrg = (u) => {
    selectedUrgency = u;
    page.querySelectorAll(".urg-btn").forEach(el => el.classList.toggle("sel", el.dataset.u === u));
  };
  page.querySelectorAll(".urg-btn").forEach(el => el.onclick = () => selUrg(el.dataset.u));
  selUrg("HIGH");

  db.ref("emergency_requests").orderByChild("hospitalId").equalTo(uid).once("value").then(snap => {
    activeRequests = snap.val() || {};
    updateAdvisory();
  }).catch(() => {});

  page.querySelector("#cr").onsubmit = async (e) => {
    e.preventDefault();
    const btn = page.querySelector("#cr-send");
    if (btn.disabled) return;

    // Ambil snapshot terbaru agar validasi stok & duplikat tidak memakai data basi.
    try {
      const snap = await db.ref("emergency_requests").orderByChild("hospitalId").equalTo(uid).once("value");
      activeRequests = snap.val() || {};
    } catch (err) { /* tetap lanjut dengan data terakhir */ }
    updateAdvisory();

    const c = stockContext(selectedBlood);
    if (!BLOOD_TYPES.includes(selectedBlood)) {
      return toast("Semua golongan darah sudah mencukupi stok. Siaran darurat tidak diperlukan.", "error");
    }
    if (c.sufficient) {
      return toast(`Stok ${selectedBlood} sudah mencukupi (${c.stockVal} dari maks ${c.max}). Siaran darurat untuk golongan ini tidak diperlukan.`, "error");
    }
    if (c.activeSameBlood.length) {
      return toast(`Masih ada siaran aktif untuk golongan ${selectedBlood}. Batalkan siaran lama terlebih dahulu.`, "error");
    }

    const bagsNeeded = +page.querySelector("#bags").value || 1;
    const u = URGENCY[selectedUrgency];
    const message = page.querySelector("#cr-msg").value.trim();

    if (c.hasStock && c.max != null && c.stockVal >= c.max) {
      const ok = await confirmDialog(
        `Stok ${selectedBlood} masih melimpah`,
        `Stok ${selectedBlood} tercatat ${c.stockVal} kantong (maks ${c.max}). Siaran darurat untuk golongan ini mungkin tidak diperlukan.\n\nTetap siarkan permintaan darurat?`,
        "Tetap Siarkan"
      );
      if (!ok) return;
    } else if (c.hasStock && c.min != null && c.stockVal >= c.min && !c.need) {
      const ok = await confirmDialog(
        `Stok ${selectedBlood} masih aman`,
        `Stok ${selectedBlood} tercatat ${c.stockVal} kantong (min ${c.min}) dan belum ditandai butuh donor.\n\nPastikan permintaan darurat ini benar-benar dibutuhkan.`,
        "Ya, Tetap Siarkan"
      );
      if (!ok) return;
    }

    btn.disabled = true; btn.textContent = "Menyiarkan...";
    try {
      const loc = hospitalLocationLabel(App.profile);
      const reqRef = db.ref("emergency_requests").push();
      const reqId = reqRef.key;
      const now = Date.now();
      await reqRef.set({
        requestId: reqId, hospitalId: uid, hospitalName: App.profile.name || "Rumah Sakit",
        locationLabel: loc, bloodType: selectedBlood, bagsNeeded,
        message, timestamp: now, status: "ACTIVE",
        urgency: selectedUrgency, urgencyLabel: u.label, isEmergency: u.isEmergency, urgencyLevel: u.level,
        donorOnWayCount: 0,
        stockSnapshot: {
          bags: c.stockVal, min: c.min, max: c.max,
          needsDonor: c.need, capturedAt: now,
        },
      });
      await db.ref("broadcast_notifications/" + reqId).set({
        requestId: reqId, hospitalId: uid, hospitalName: App.profile.name || "Rumah Sakit",
        bloodType: selectedBlood, bagsNeeded,
        urgencyLabel: u.label, message, timestamp: now,
      });

      // Jaga konsistensi: siaran stok rutin ikut menampilkan golongan ini
      // selama siaran darurat masih aktif.
      const activeSnap = await db.ref("emergency_requests").orderByChild("hospitalId").equalTo(uid).once("value");
      const activeBloods = Object.values(activeSnap.val() || {})
        .filter(r => r && r.status === "ACTIVE" && r.bloodType)
        .map(r => r.bloodType);
      await syncHospitalNormalBroadcast(uid, App.profile, activeBloods);

      toast(`Siaran Darurat (${u.label}) berhasil dikirim!`, "success");
      navigate("#/hospital/applicants/" + reqId);
    } catch (err) {
      toast("Gagal: " + (err.message || err), "error");
      btn.disabled = false; btn.textContent = "📢 Kirim Siaran Sekarang";
    }
  };
});

// ---------------------------------------------------------------- DAFTAR PELAMAR
registerRoute("hospital/applicants", (view, params) => {
  const reqId = params[0];
  const page = renderShell(view);
  page.innerHTML = `<div id="ap"></div>`;
  const el = page.querySelector("#ap");

  onNodes([
    { key: ["emergency_requests", reqId], path: "emergency_requests/" + reqId },
    { key: ["Users"], path: "Users" },
    { key: ["applicants", reqId], path: "applicants/" + reqId },
  ], (root) => {
    const r = (root.emergency_requests || {})[reqId];
    if (!r) { el.innerHTML = `<div class="card"><div class="card-inner">Siaran tidak ditemukan.</div></div>`; return; }
    if (r.hospitalId !== App.user.uid && App.profile.role !== "ADMIN") {
      el.innerHTML = `<div class="card"><div class="card-inner center">
        <h3>Akses ditolak</h3>
        <p class="muted">Siaran ini bukan milik rumah sakit Anda.</p>
        <a class="btn btn-outline" href="#/hospital">Kembali</a>
      </div></div>`;
      return;
    }
    if (["CANCELLED", "COMPLETED"].includes(r.status)) {
      el.innerHTML = `<div class="card"><div class="card-inner center"><h3>Siaran ${statusBadge(r.status)}</h3><a class="btn btn-outline" href="#/hospital">Kembali</a></div></div>`;
      return;
    }
    const hosp = (root.Users || {})[r.hospitalId] || {};
    const hLat = hosp.lat, hLng = hosp.lng;
    const apps = Object.entries((root.applicants || {})[reqId] || {})
      .filter(([, a]) => !["REJECTED", "NOT_ELIGIBLE", "CANCELLED"].includes(a.status))
      .sort((a, b) => (a[1].status === "PENDING" ? 0 : 1) - (b[1].status === "PENDING" ? 0 : 1) || (a[1].distanceKm || 0) - (b[1].distanceKm || 0));

    el.innerHTML = `
      <div class="card"><div class="card-inner">
        <div class="detail-head">
          <div>
            <h3>Kelola Pelamar</h3>
            <small class="muted">${esc(r.hospitalName)} · ${esc(r.locationLabel)}</small>
            <div class="chip-row">${urgencyBadge(r.urgency)}
              <span class="blood-pill ${r.bloodType.replace("+","pos").replace("-","neg")}">${esc(r.bloodType)}</span>
              <span class="bags">${r.bagsNeeded} kantong</span></div>
          </div>
        </div>
        <div class="action-row wrap">
          <button class="btn btn-outline" id="ap-scan">📷 Scan / Cari Pendonor</button>
          <button class="btn btn-danger" id="ap-cancel-broadcast">Batalkan Siaran</button>
        </div>
        ${!isVerifiedAccount(App.profile) ? `<div class="banner warn small">⚠️ Akun RS Anda belum terverifikasi KYC. Pengelolaan siaran lama tetap dapat dilakukan, tetapi siaran baru wajib menunggu verifikasi.</div>` : ""}
      </div></div>
      <div class="section-head"><h3>🧑‍🤝‍🧑 Pendonor Bersedia (${apps.length})</h3></div>
      <div id="ap-list" class="feed"></div>
      <div id="ap-selected"></div>`;

    const listEl = el.querySelector("#ap-list");
    listEl.innerHTML = apps.length ? apps.map(([donorUid, a]) => {
      const steps = ["PENDING", "APPROVED", "ARRIVED", "DONATING", "COMPLETED"];
      const idx = steps.indexOf(a.status);
      return `
      <div class="req-card applicant">
        <div class="req-main">
          <strong>${esc(a.donorName)} <span class="blood-pill sm ${String(a.bloodType).replace("+","pos").replace("-","neg")}">${esc(a.bloodType)}</span></strong>
          <small class="muted">🩸 ${a.totalDonation || 0}× donor · terakhir ${esc(a.lastDonationDate || "-")} · ${esc(a.height || "-")}cm/${esc(a.weight || "-")}kg</small>
          <small class="muted">📍 ±${Number(a.distanceKm || 0).toFixed(1)} km · mendaftar ${fmtAgo(a.applyTime)}</small>
          <div class="stage-dots">
            ${steps.map((s, i) => `<i class="${i <= idx ? "on" : ""}" title="${s}"></i>`).join("")}
          </div>
          ${statusBadge(a.status)}
        </div>
        <div class="action-row wrap">
          ${a.status === "PENDING" ? `<button class="btn btn-sm btn-primary" data-approve="${donorUid}" data-name="${esc(a.donorName)}">Pilih Pendonor</button>` : ""}
          <a class="btn btn-sm btn-outline" href="#/chat/${roomIdFor(App.user.uid, donorUid)}">💬 Chat</a>
          ${a.status === "ARRIVED" ? `<a class="btn btn-sm btn-primary" href="#/hospital/checkup/${donorUid}?req=${reqId}">🩺 Checkup</a>` : ""}
          ${a.status === "DONATING" ? `<button class="btn btn-sm btn-primary" data-showqr="${donorUid}">🔳 Tampilkan QR Selesai</button>` : ""}
        </div>
      </div>`;
    }).join("") : `<div class="empty">Belum ada pendonor yang mendaftar. Siaran aktif menunggu respons pendonor.</div>`;

    // pilih pendonor
    listEl.querySelectorAll("[data-approve]").forEach(btn => btn.onclick = async () => {
      const donorUid = btn.dataset.approve;
      if (!await confirmDialog("Setujui pendonor?", `${btn.dataset.name} akan menerima tiket QR dan diminta menuju ${r.hospitalName}.`, "Pilih Pendonor")) return;
      await db.ref("applicants/" + reqId + "/" + donorUid + "/status").set("APPROVED");
      await db.ref("emergency_requests/" + reqId + "/selectedDonorUid").set(donorUid);
      // inkremen pendonor berjalan
      const ref = db.ref("emergency_requests/" + reqId + "/donorOnWayCount");
      const cur = (await ref.once("value")).val() || 0;
      ref.set(cur + 1);
      toast(`${btn.dataset.name} disetujui! Kode QR telah dikirim ke pendonor.`, "success");
    });

    // tampilkan QR penyelesaian untuk donor berstatus DONATING
    listEl.querySelectorAll("[data-showqr]").forEach(btn => btn.onclick = () => {
      const div = document.createElement("div");
      div.innerHTML = `<p class="muted center">Minta pendonor scan QR ini setelah selesai mendonor.</p><div id="hqr-ap" class="center"></div>`;
      renderQR(div.querySelector("#hqr-ap"), HOSPITAL_QR_PREFIX + App.user.uid, 260);
      modal({ title: "🔳 QR Penyelesaian Donasi", body: div, wide: true, actions: [{ label: "Tutup", primary: true }] });
    });

    // scan pendonor
    el.querySelector("#ap-scan").onclick = () => navigate("#/hospital/scan");

    // batalkan siaran
    el.querySelector("#ap-cancel-broadcast").onclick = async () => {
      const btn = el.querySelector("#ap-cancel-broadcast");
      if (!await confirmDialog("Batalkan siaran darurat?", "Pelamar yang masih aktif akan diberi status DIBATALKAN. Pendonor yang sudah selesai tidak diubah.", "Ya, Batalkan Siaran")) return;
      btn.disabled = true;
      btn.textContent = "Membatalkan…";
      const ok = await cancelHospitalBroadcast(reqId);
      if (ok) navigate("#/hospital");
      else if (btn.isConnected) { btn.disabled = false; btn.textContent = "Batalkan Siaran"; }
    };

    // pelamar terpilih + pelacakan live (ETA OSRM) — listener dilampirkan sekali
    if (!App._trackListener) {
      App._trackListener = true;
      addRouteCleanup(() => { App._trackListener = false; });
      onNodes([
        { key: ["emergency_requests", reqId], path: "emergency_requests/" + reqId },
        { key: ["Users"], path: "Users" },
        { key: ["available_donors"], path: "available_donors" },
      ], (root2) => {
        const trackEl = el.querySelector("#ap-selected");
        if (!trackEl) return;
        const r2 = (root2.emergency_requests || {})[reqId] || {};
        const selUid = r2.selectedDonorUid;
        const hosp2 = (root2.Users || {})[r2.hospitalId] || {};
        if (selUid) {
          const d = (root2.available_donors || {})[selUid];
          const etaEl = trackEl.querySelector("#sel-eta");
          if (!trackEl.querySelector(".track-card")) {
            trackEl.innerHTML = `<div class="card track-card"><div class="card-inner">
              <h4>🚗 Pelamar Terpilih · Pelacakan Live</h4>
              <p class="muted" id="sel-eta">Menghitung rute perjalanan nyata…</p>
            </div></div>`;
          }
          const etaEl2 = trackEl.querySelector("#sel-eta");
          if (d && d.lat && hosp2.lat) {
            fetchRoute(d.lat, d.lng, hosp2.lat, hosp2.lng).then(rt => {
              if (etaEl2) etaEl2.innerHTML = `📍 Jarak tempuh <strong>${(rt.meters / 1000).toFixed(1)} km</strong> · estimasi tiba <strong>${fmtEta(rt.seconds)}</strong>`;
            });
          } else if (etaEl2 && !d) {
            etaEl2.textContent = "Menunggu lokasi pendonor aktif…";
          }
        } else trackEl.innerHTML = "";
      });
    }
  });
});

// ---------------------------------------------------------------- SCAN PENDONOR
registerRoute("hospital/scan", (view) => {
  const page = renderShell(view);
  page.innerHTML = `
    <div class="card"><div class="card-inner">
      <h3>📷 Scan QR Tiket Pendonor</h3>
      <p class="muted">Arahkan kamera ke QR tiket pendonor, atau ketik UID pendonor manual.</p>
      <video id="scan-video" class="scan-video" muted></video>
      <div class="action-row">
        <button class="btn btn-primary" id="btn-start-scan">Mulai Scan</button>
        <input class="input" id="manual-uid" placeholder="atau ketik UID pendonor">
      </div>
    </div></div>
    <div id="scan-result"></div>`;

  const manual = page.querySelector("#manual-uid");
  manual.onchange = () => {
    if (App.qrStop) { App.qrStop(); App.qrStop = null; btn.disabled = false; }
    lookupDonor(manual.value.trim());
  };

  const btn = page.querySelector("#btn-start-scan");
  btn.onclick = () => {
    btn.disabled = true;
    App.qrStop = startQrScanner(page.querySelector("#scan-video"), (data) => {
      const uid = data.trim();
      if (uid.length > 20) {
        if (App.qrStop) { App.qrStop(); App.qrStop = null; }
        lookupDonor(uid);
      }
    }, (err) => { toast("Kamera tidak dapat diakses: " + err.message, "error"); btn.disabled = false; });
  };

  async function lookupDonor(donorUid) {
    const resEl = page.querySelector("#scan-result");
    if (!donorUid) return toast("UID kosong", "error");
    try {
      const root = await readNodes([
        { key: ["Users", donorUid], path: "Users/" + donorUid },
        { key: ["applicants"], path: "applicants" },
        { key: ["emergency_requests"], path: "emergency_requests" },
      ]);
      const user = (root.Users || {})[donorUid];
      if (!user) { resEl.innerHTML = `<div class="banner danger">Pendonor tidak ditemukan di sistem.</div>`; return; }
      if (user.role !== "DONOR") { resEl.innerHTML = `<div class="banner danger">Akun ini bukan pendonor.</div>`; return; }

      // cari request RS ini yang punya applicant APPROVED/ARRIVED/DONATING dari donor tsb
      let myReqId = null, myApp = null;
      const apps = root.applicants || {};
      for (const reqId in apps) {
        const a = apps[reqId][donorUid];
        const req = (root.emergency_requests || {})[reqId];
        if (a && req && req.hospitalId === App.user.uid && ["APPROVED", "ARRIVED", "DONATING"].includes(a.status)) {
          myReqId = reqId; myApp = a; break;
        }
      }

      resEl.innerHTML = `
        <div class="card"><div class="card-inner">
          <h4>${esc(user.name)} <span class="blood-pill sm ${String(user.bloodType).replace("+","pos").replace("-","neg")}">${esc(user.bloodType)}</span></h4>
          <p class="muted">Total donor ${user.totalDonation || 0}× · terakhir ${esc(user.lastDonationDate || "-")}</p>
          <div id="scan-action"></div>
        </div></div>`;
      const act = resEl.querySelector("#scan-action");

      if (myApp && myApp.status === "APPROVED") {
        act.innerHTML = `<button class="btn btn-primary btn-block" id="btn-arrive">✅ Konfirmasi Kedatangan</button>`;
        act.querySelector("#btn-arrive").onclick = async () => {
          const now = Date.now();
          await db.ref("applicants/" + myReqId + "/" + donorUid + "/status").set("ARRIVED");
          await db.ref("applicants/" + myReqId + "/" + donorUid + "/arriveTime").set(fmtTime(now));
          await db.ref("checkins/" + donorUid).set({
            donorUid, donorName: user.name, bloodType: user.bloodType,
            hospitalId: App.user.uid, hospitalName: App.profile.name,
            requestId: myReqId, arriveTime: fmtTime(now), arrivedAt: now, status: "ARRIVED",
          });
          // notifikasi chat otomatis (plaintext, sama dengan DonationFlowHelper)
          appendHospitalMessage(App.user.uid, App.profile.name, donorUid, user.name, myReqId,
            `✅ Kedatangan Anda dikonfirmasi pukul ${fmtTime(now)}. Silakan menuju ruang pemeriksaan.`);
          toast("Kedatangan pendonor dikonfirmasi.", "success");
          navigate("#/hospital/checkup/" + donorUid + "?req=" + myReqId);
        };
      } else if (myApp && (myApp.status === "ARRIVED" || myApp.status === "DONATING")) {
        act.innerHTML = `<a class="btn btn-primary btn-block" href="#/hospital/checkup/${donorUid}?req=${myReqId}">🩺 Input Hasil Checkup</a>`;
        if (myApp.status === "DONATING") {
          act.innerHTML += `<button class="btn btn-outline btn-block" id="btn-show-qr">🔳 Tampilkan QR Penyelesaian</button>`;
          act.querySelector("#btn-show-qr").onclick = () => {
            const div = document.createElement("div");
            div.innerHTML = `<p class="muted center">Minta pendonor scan QR ini setelah selesai mendonor.</p><div id="hqr" class="center"></div>`;
            renderQR(div.querySelector("#hqr"), HOSPITAL_QR_PREFIX + App.user.uid, 240);
            modal({ title: "QR Penyelesaian Donasi", body: div, actions: [{ label: "Tutup" }] });
          };
        }
      } else {
        // walk-in / tanpa request aktif — catat checkin offline
        act.innerHTML = `<button class="btn btn-outline btn-block" id="btn-walkin">Catat Kedatangan (Walk-in)</button>`;
        act.querySelector("#btn-walkin").onclick = async () => {
          const now = Date.now();
          await db.ref("checkins/" + donorUid).set({
            donorUid, donorName: user.name, bloodType: user.bloodType,
            hospitalId: App.user.uid, hospitalName: App.profile.name,
            requestId: "", arriveTime: fmtTime(now), arrivedAt: now, status: "ARRIVED",
          });
          toast("Kedatangan walk-in dicatat.", "success");
          navigate("#/hospital/checkup/" + donorUid);
        };
      }
    } catch (e) { toast("Gagal: " + e.message, "error"); }
  }
});

// pesan otomatis RS ke chat — dienkripsi seperti pesan biasa agar konsisten
// senderRole "HOSPITAL" tetap ditulis supaya UI tahu ini pesan sistem (tidak ada tombol edit/hapus)
async function appendHospitalMessage(hospitalUid, hospitalName, donorUid, donorName, requestId, text) {
  const chatId = roomIdFor(hospitalUid, donorUid);
  const now = Date.now();
  // Enkripsi teks sebelum disimpan ke Firebase
  let encryptedText = text;
  try { encryptedText = await ChatCrypto.encrypt(text, chatId); } catch (e) { /* fallback plaintext */ }
  const updates = { hospitalId: hospitalUid, hospitalName: hospitalName || "", donorId: donorUid, donorName: donorName || "" };
  if (requestId) updates.requestId = requestId;
  updates.lastMessage = encryptedText; updates.lastTime = now;
  updates["unread/" + donorUid] = true;
  await db.ref("chats/" + chatId).update(updates);
  await Promise.all([
    db.ref("userChats/" + hospitalUid + "/" + chatId).set(true),
    db.ref("userChats/" + donorUid + "/" + chatId).set(true),
  ]);
  await db.ref("chats/" + chatId + "/messages").push({
    senderId: hospitalUid, senderRole: "HOSPITAL", text: encryptedText, timestamp: now, timeStr: fmtTime(now),
  });
}

// ---------------------------------------------------------------- INPUT CHECKUP
registerRoute("hospital/checkup", (view, params, query) => {
  const donorUid = params[0];
  const reqId = (query && query.req) || "";
  const page = renderShell(view);
  const uid = App.user.uid;
  let rendered = false;

  const checkupSpec = [
    { key: ["Users", donorUid], path: "Users/" + donorUid },
    { key: ["checkins", donorUid], path: "checkins/" + donorUid },
  ];
  if (reqId) {
    checkupSpec.push({ key: ["applicants", reqId], path: "applicants/" + reqId });
    checkupSpec.push({ key: ["emergency_requests", reqId], path: "emergency_requests/" + reqId });
  }
  onNodes(checkupSpec, (root) => {
    const donor = (root.Users || {})[donorUid];
    const checkin = (root.checkins || {})[donorUid];
    const app = reqId ? ((root.applicants || {})[reqId] || {})[donorUid] : null;
    if (!donor) { page.innerHTML = `<div class="card"><div class="card-inner">Pendonor tidak ditemukan.</div></div>`; return; }
    const req = reqId ? (((root.emergency_requests || {})[reqId]) || null) : null;
    const ownsCase = reqId
      ? !!(req && req.hospitalId === App.user.uid && app)
      : !!(checkin && checkin.hospitalId === App.user.uid);
    if (App.profile.role !== "ADMIN" && !ownsCase) {
      page.innerHTML = `<div class="card"><div class="card-inner center">
        <h3>Akses ditolak</h3>
        <p class="muted">Pendonor ini tidak terdaftar pada siaran rumah sakit Anda.</p>
        <a class="btn btn-outline" href="#/hospital">Kembali</a>
      </div></div>`;
      return;
    }
    const st = (app && app.status) || (checkin && checkin.status) || "ARRIVED";

    // Jangan render ulang form saat ada perubahan DB lain (mis. stok/lokasi),
    // karena input checkup yang sedang diisi akan hilang. Cukup perbarui badge status.
    if (rendered) {
      const badge = page.querySelector("#ck-status");
      if (badge) badge.innerHTML = statusBadge(st);
      return;
    }
    rendered = true;

    page.innerHTML = `
      <div class="card"><div class="card-inner">
        <h3>🩺 Checkup Pendonor</h3>
        <p><strong>${esc(donor.name)}</strong> <span class="blood-pill sm ${String(donor.bloodType).replace("+","pos").replace("-","neg")}">${esc(donor.bloodType)}</span> · <span id="ck-status">${statusBadge(st)}</span></p>
        <form id="ck" class="form">
          <div class="grid3">
            <label class="field"><span>Sistolik (mmHg)</span><input class="input ckf" id="ck-sys" type="number" required></label>
            <label class="field"><span>Diastolik (mmHg)</span><input class="input ckf" id="ck-dia" type="number" required></label>
            <label class="field"><span>Hemoglobin (g/dL)</span><input class="input ckf" id="ck-hb" type="number" step="0.1" required></label>
            <label class="field"><span>Nadi (bpm)</span><input class="input ckf" id="ck-pulse" type="number" required></label>
            <label class="field"><span>Suhu (°C)</span><input class="input ckf" id="ck-temp" type="number" step="0.1" required></label>
            <label class="field"><span>Berat hari ini (kg)</span><input class="input ckf" id="ck-wt" type="number" step="0.1" required></label>
          </div>
          <label class="check"><input type="checkbox" id="ck-fit"> Kondisi fisik pendonor fit &amp; tidak mengonsumsi obat</label>
          <label class="field"><span>Catatan (opsional)</span><textarea class="input" id="ck-notes" rows="2"></textarea></label>
          <div class="banner" id="ck-eval"><strong>MENUNGGU INPUT DATA CHECKUP</strong><br><small>Lengkapi seluruh kolom untuk mengaktifkan tombol aksi.</small></div>
          <button type="button" class="btn btn-block btn-lg" id="ck-submit" disabled>Isi Data Checkup Lengkap</button>
        </form>
      </div></div>`;

    const form = page.querySelector("#ck");
    // Cegah Enter / submit default me-reload halaman saat penyimpanan async berjalan.
    form.addEventListener("submit", e => e.preventDefault());
    const evalEl = page.querySelector("#ck-eval");
    const submit = page.querySelector("#ck-submit");
    let eligible = false, reasons = [];

    function evaluate() {
      const g = id => page.querySelector(id).value.trim();
      const vals = ["#ck-sys","#ck-dia","#ck-hb","#ck-pulse","#ck-temp","#ck-wt"].map(g);
      if (vals.some(v => !v)) { evalEl.className = "banner warn"; evalEl.innerHTML = "<strong>MENUNGGU INPUT DATA CHECKUP</strong><br><small>Lengkapi seluruh kolom pemeriksaan di atas untuk mengaktifkan tombol aksi.</small>"; submit.disabled = true; submit.className = "btn btn-block btn-lg"; submit.textContent = "Isi Data Checkup Lengkap"; return; }
      const sys = +vals[0], dia = +vals[1], hb = +vals[2], pulse = +vals[3], temp = +vals[4], wt = +vals[5];
      reasons = [];
      if (sys < 110 || sys > 160 || dia < 70 || dia > 100) reasons.push(`Tekanan darah ${sys}/${dia} mmHg di luar batas normal (110–160 / 70–100 mmHg).`);
      if (hb < 12.5 || hb > 17.0) reasons.push(`Kadar Hemoglobin ${hb} g/dL di luar syarat donor (12.5 – 17.0 g/dL).`);
      if (pulse < 50 || pulse > 100) reasons.push(`Denyut nadi ${pulse} bpm di luar rentang normal (50 – 100 bpm).`);
      if (temp < 36.0 || temp > 37.5) reasons.push(`Suhu tubuh ${temp} °C di luar batas aman (36.0 – 37.5 °C).`);
      if (wt < 45) reasons.push(`Berat badan ${wt} kg kurang dari batas minimal 45 kg.`);
      if (!page.querySelector("#ck-fit").checked) reasons.push("Kondisi fisik pendonor sedang tidak fit atau baru mengonsumsi obat.");

      submit.disabled = false;
      if (reasons.length === 0) {
        eligible = true;
        evalEl.className = "banner ok";
        evalEl.innerHTML = "<strong>✓ PENDONOR MEMENUHI SYARAT MEDIS</strong><br><small>Seluruh indikator tanda vital & hemoglobin normal. Tekan tombol saat pengambilan darah selesai.</small>";
        submit.className = "btn btn-primary btn-block btn-lg";
        submit.textContent = "✓ Donor Selesai · Tutup Kasus";
      } else {
        eligible = false;
        evalEl.className = "banner danger";
        evalEl.innerHTML = "<strong>✕ INDIKASI TIDAK LAYAK DONOR</strong><br><small>" + reasons.map(r => "• " + esc(r)).join("<br>") + "</small>";
        submit.className = "btn btn-danger btn-block btn-lg";
        submit.textContent = "Cari Pendonor Lain";
      }
    }
    ["#ck-sys","#ck-dia","#ck-hb","#ck-pulse","#ck-temp","#ck-wt","#ck-fit"].forEach(sel =>
      page.querySelector(sel).addEventListener("input", evaluate));

    submit.onclick = async () => {
      const g = id => page.querySelector(id).value.trim();
      const now = Date.now();
      const record = {
        donorUid, donorName: donor.name, bloodType: donor.bloodType,
        requestId: reqId || "", hospitalId: uid, hospitalName: App.profile.name,
        systolic: g("#ck-sys"), diastolic: g("#ck-dia"), hemoglobin: g("#ck-hb"),
        pulse: g("#ck-pulse"), temperature: g("#ck-temp"), weight: g("#ck-wt"),
        notes: g("#ck-notes"), eligible, reason: reasons.join("\n"),
        checkedAt: now, checkedAtStr: `${fmtTime(now)} · ${fmtDate(now)}`,
      };
      const doSave = async () => {
        await db.ref("checkupResults/" + donorUid + "/" + now).set(record);
        const newStatus = eligible ? "DONATING" : "NOT_ELIGIBLE";
        if (reqId) {
          await db.ref("applicants/" + reqId + "/" + donorUid + "/status").set(newStatus);
          if (!eligible) {
            const ref = db.ref("emergency_requests/" + reqId + "/donorOnWayCount");
            const cur = (await ref.once("value")).val() || 0;
            ref.set(Math.max(0, cur - 1));
          }
        }
        await db.ref("checkins/" + donorUid).update({ status: newStatus });
        if (!eligible) {
          await db.ref("Users/" + donorUid).update({
            offlineDeferralUntil: now + 24 * 3600 * 1000,
            offlineDeferralReason: "Belum lolos pemeriksaan kesehatan pra-donor",
          });
          await db.ref("donorHistory/" + donorUid).push({
            hospitalId: App.user.uid,
            hospitalName: App.profile.name, bloodType: donor.bloodType || "-",
            date: fmtDate(now), arriveTime: fmtTime(now), timestamp: now,
            requestId: reqId || "", status: "GAGAL",
            rejectionReason: reasons.join(" "),
          });
        }
        appendHospitalMessage(uid, App.profile.name, donorUid, donor.name, reqId,
          eligible
            ? `🩺 Hasil checkup: LOLOS. Anda dinyatakan layak mendonor. Proses pengambilan darah dimulai.`
            : `🩺 Hasil checkup: BELUM LAYAK. ${reasons.join(" ")} Anda dapat mencoba kembali setelah 24 jam.`);
        toast(eligible ? "Pendonor layak donor — proses donor dimulai." : "Pendonor belum layak. Diberi tangguhan 24 jam.", eligible ? "success" : "error");

        // Jika lolos, tampilkan QR penyelesaian langsung tanpa perlu scan ulang.
        if (eligible) {
          const div = document.createElement("div");
          div.innerHTML = `
            <div class="banner ok" style="margin-bottom:12px">✅ Pendonor <strong>${esc(donor.name)}</strong> dinyatakan LOLOS. Tampilkan QR ini kepada pendonor setelah selesai mendonor.</div>
            <p class="muted center">Minta pendonor scan QR ini untuk menutup sesi donasi.</p>
            <div id="hqr-ck" class="center"></div>`;
          renderQR(div.querySelector("#hqr-ck"), HOSPITAL_QR_PREFIX + uid, 260);
          await modal({
            title: "🔳 QR Penyelesaian Donasi",
            body: div,
            wide: true,
            actions: [{ label: "Tutup & Kembali ke Pelamar", primary: true, value: true }],
          });
        }

        navigate(reqId ? "#/hospital/applicants/" + reqId : "#/hospital");
      };

      if (eligible) {
        if (await confirmDialog("Tutup kasus donor?", "Pendonor dinyatakan layak dan proses pengambilan darah akan dimulai.", "Ya, Lanjutkan")) doSave();
      } else {
        if (await confirmDialog("Tandai tidak layak?", "Alasan medis:\n" + reasons.join("\n") + "\n\nPendonor akan diberitahu dan Anda kembali ke daftar antrean.", "Ya, Cari Pendonor Lain")) doSave();
      }
    };
  });
});
