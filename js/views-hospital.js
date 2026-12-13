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

// Label tombol penutupan siaran RS. Jika sudah ada kantong terkumpul tetapi
// target belum terpenuhi, aksi menjadi "Tutup Kasus Lebih Awal".
function hospitalCloseActionLabel(r) {
  const collected = broadcastCollectedBags(r);
  const target = broadcastTargetBags(r);
  return collected > 0 && collected < target
    ? `Tutup Kasus Lebih Awal (${collected}/${target} Terpenuhi)`
    : "Batalkan Siaran";
}

async function promptHospitalCloseReason(r) {
  const collected = broadcastCollectedBags(r);
  const target = broadcastTargetBags(r);
  const early = collected > 0 && collected < target;
  return reasonDialog({
    title: early ? "Tutup Kasus Lebih Awal" : "Batalkan Siaran Darurat",
    message: early
      ? `Siaran ${r.bloodType || ""} sudah terkumpul ${collected} dari ${target} kantong. Kasus akan ditutup lebih awal dan pelamar aktif diberi tahu beserta alasannya.`
      : `Siaran ${r.bloodType || ""} (${target} kantong) akan dihentikan. Pelamar aktif diberi status DIBATALKAN dan menerima alasan penutupan.`,
    options: [
      "Kondisi pasien sudah membaik / stabil (tidak perlu tambahan darah)",
      "Kebutuhan darah sudah terpenuhi dari stok internal / donor pengganti",
      "Pasien dirujuk ke fasilitas kesehatan lain",
    ],
    placeholder: "Tulis alasan penutupan kasus…",
    okLabel: early ? "Ya, Tutup Kasus" : "Ya, Batalkan Siaran",
    danger: true,
  });
}

function hospitalRequestStatusBadge(r) {
  if (!r) return statusBadge("CANCELLED");
  const collected = broadcastCollectedBags(r);
  const target = broadcastTargetBags(r);
  if (r.status === "CANCELLED" && collected > 0) {
    return `<span class="badge badge-mid">Terpenuhi Sebagian (${collected}/${target} Kantong)</span>`;
  }
  return statusBadge(r.status);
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
  const collected = broadcastCollectedBags(r);
  const target = broadcastTargetBags(r);
  const reason = String(opts.reason || "").trim()
    || (collected > 0
      ? `Kasus ditutup lebih awal setelah ${collected} dari ${target} kantong terpenuhi.`
      : `Permintaan darah darurat ini telah dibatalkan oleh pihak ${r.hospitalName || "rumah sakit"}.`);
  await db.ref("emergency_requests/" + reqId).update({
    status: "CANCELLED",
    cancelledAt: now,
    cancelReason: reason,
    closeReason: reason,
    closedEarly: collected > 0 && collected < target,
    donorOnWayCount: 0,
    selectedDonorUid: null,
  });
  await db.ref("broadcast_notifications/" + reqId).remove();

  const appsAll = (root.applicants || {})[reqId] || {};
  const terminal = ["COMPLETED", "NOT_ELIGIBLE", "REJECTED", "CANCELLED"];
  for (const dUid in appsAll) {
    const a = appsAll[dUid];
    if (!a || terminal.includes(a.status)) continue;
    await db.ref("applicants/" + reqId + "/" + dUid).update({
      status: "CANCELLED", cancelledAt: now, cancellationReason: reason, cancelReason: reason,
    });
    const c = (root.checkins || {})[dUid];
    if (c && (!c.requestId || c.requestId === reqId)) await db.ref("checkins/" + dUid).remove();
    await db.ref("donorHistory/" + dUid).push({
      hospitalId: r.hospitalId,
      hospitalName: r.hospitalName || "Rumah Sakit",
      bloodType: a.bloodType || r.bloodType || "-",
      date: fmtDate(now),
      arriveTime: fmtTime(now),
      timestamp: now,
      requestId: reqId,
      status: "DIBATALKAN",
      rejectionReason: reason,
      cancelReason: reason,
    });
    const donorName = a.donorName || "Pendonor";
    await appendHospitalMessage(r.hospitalId, r.hospitalName || "Rumah Sakit", dUid, donorName, reqId,
      `ℹ️ Siaran darah ${r.bloodType || ""} di ${r.hospitalName || "rumah sakit"} telah ditutup. Alasan: ${reason} Terima kasih atas kesediaan Anda.`).catch(() => {});
  }

  const remainingBloods = Object.entries(root.emergency_requests || {})
    .filter(([id, x]) => x && id !== reqId && x.hospitalId === r.hospitalId && x.status === "ACTIVE")
    .map(([, x]) => x.bloodType)
    .filter(Boolean);
  await syncHospitalNormalBroadcast(r.hospitalId, (root.Users || {})[r.hospitalId] || App.profile, remainingBloods);
  if (!opts.silent) {
    toast(collected > 0 && collected < target
      ? "Kasus ditutup lebih awal dan alasan telah dikirim ke pendonor."
      : "Emergency broadcast telah dibatalkan dan pendonor aktif diberi tahu.");
  }
  return true;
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
        <span class="chip">🕒 ${esc(normalizeTimeValue(App.profile.openTime, "-"))} – ${esc(normalizeTimeValue(App.profile.closeTime, "-"))}</span>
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
        <div class="stock-head">
          <span class="blood-pill sm ${b.replace("+","pos").replace("-","neg")}">${b}</span>
          <div class="stock-range" title="Batas otomatis dari rata-rata pemakaian ${b}">
            <span class="stock-limit">min <b>${limits.min}</b></span>
            <span class="stock-limit">maks <b>${limits.max}</b></span>
          </div>
          <label class="switch stock-need" title="${autoOn ? "Wajib aktif: stok di bawah minimum" : autoOff ? "Tidak dapat diaktifkan: stok sudah di atas maksimum" : "Dapat diaktifkan manual"}">
            <input type="checkbox" data-b="${b}" ${stockState.need[b] ? "checked" : ""} ${(autoOn || autoOff) ? "disabled" : ""}><i></i><small>butuh donor</small>
          </label>
        </div>
        <div class="stock-body">
          <div class="stock-stepper">
            <button type="button" class="stock-step" data-step="-1" data-b="${b}" aria-label="Kurangi kantong ${b}">−</button>
            <input class="input stock-val" data-b="${b}" type="number" min="0" value="${esc(stockState.stock[b])}">
            <button type="button" class="stock-step" data-step="1" data-b="${b}" aria-label="Tambah kantong ${b}">+</button>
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
        tag.textContent = `⚠️ < min`;
        tag.title = `Di bawah minimum (${min}) — butuh donor`;
        tag.className = "stock-tag low";
        item.classList.add("warn-low"); item.classList.remove("warn-high");
      } else if (val > max) {
        tag.textContent = `⛔ > maks`;
        tag.title = `Melebihi kapasitas (maks ${max})`;
        tag.className = "stock-tag high";
        item.classList.add("warn-high"); item.classList.remove("warn-low");
      } else if (val === max) {
        tag.textContent = `✓ penuh`;
        tag.title = `Penuh (maks ${max})`;
        tag.className = "stock-tag ok";
        item.classList.remove("warn-low", "warn-high");
      } else {
        tag.textContent = `✓ aman`;
        tag.title = `Aman (${min}–${max})`;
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
          <small class="muted bags-progress">🩸 ${esc(broadcastProgressLabel(r))}</small>
          ${urgencyBadge(r.urgency)} ${hospitalRequestStatusBadge(r)}
        </div>
        <div class="action-row wrap">
          ${r.status === "ACTIVE"
            ? `<a class="btn btn-sm btn-primary" href="#/hospital/applicants/${id}">Lihat Detail Broadcast</a>
               <button type="button" class="btn btn-sm btn-danger" data-cancel-req="${id}">${esc(hospitalCloseActionLabel(r))}</button>`
            : `<a class="btn btn-sm btn-outline" href="#/hospital/history/${id}">Lihat Detail</a>`}
        </div>
      </div>`).join("")
      : `<div class="empty">Belum ada siaran aktif.</div>`;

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
        // Listener emergency_requests di atas sudah memperbarui kartu secara
        // real-time. Jangan memaksa pindah rute bila tetap di Beranda RS.
        if (!ok && btn.isConnected) { btn.disabled = false; btn.textContent = originalLabel; }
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
      ${backButtonHTML("#/profile")}
    </div>
    <section>
      <div class="section-head"><h3>🚨 Siaran &amp; Pengajuan</h3><small class="muted" id="h-req-count"></small></div>
      <div id="h-reqs" class="feed"></div>
    </section>
    <section>
      <div class="section-head"><h3>🩸 Donasi Masuk</h3><small class="muted">Status: Berhasil atau Dibatalkan</small></div>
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
          <div class="chip-row">${urgencyBadge(r.urgency)} ${hospitalRequestStatusBadge(r)}</div>
          <h4>🏥 RS Pengirim: ${esc(r.hospitalName || "Rumah Sakit")}</h4>
          <small class="muted">📍 ${esc(r.locationLabel || "-")}</small>
        </div>
        <span class="blood-pill big ${String(r.bloodType || "").replace("+", "pos").replace("-", "neg")}">${esc(r.bloodType || "-")}</span>
      </div>
      <div class="stat-row">
        <div class="stat"><small>Kebutuhan</small><strong>${esc(broadcastTargetBags(r))} kantong</strong></div>
        <div class="stat"><small>Terkumpul</small><strong>${esc(String(Math.min(broadcastCollectedBags(r), broadcastTargetBags(r))))} / ${esc(broadcastTargetBags(r))}</strong></div>
        <div class="stat"><small>Dibuat</small><strong>${r.timestamp ? fmtDateTime(r.timestamp) : "-"}</strong></div>
      </div>
      ${r.message ? `<blockquote class="note">${esc(r.message)}</blockquote>` : ""}
      ${r.cancelledAt ? `<p class="muted small">Ditutup: ${fmtDateTime(r.cancelledAt)}</p>` : ""}
      ${(r.closeReason || r.cancelReason) ? `<div class="banner warn small">📝 Alasan penutupan: ${esc(r.closeReason || r.cancelReason)}</div>` : ""}
      <h4 class="form-sub">Pendonor yang Mendaftar (${rows.length})</h4>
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
      actions.push({ label: "Lihat Detail Broadcast", primary: true, onClick: (close) => { close(); navigate("#/hospital/applicants/" + reqId); } });
      actions.push({
        label: hospitalCloseActionLabel(r), danger: true, onClick: async (close) => {
          const reason = await promptHospitalCloseReason(r);
          if (!reason) return false;
          close();
          const ok = await cancelHospitalBroadcast(reqId, { reason });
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
              ${hospitalRequestStatusBadge(r)}
            </div>
            <span class="bags">${esc(broadcastProgressLabel(r))}</span>
          </div>
          <div class="req-main">
            <strong>${esc(r.message || "Permintaan darurat")}</strong>
            <small class="muted">${r.timestamp ? `${fmtDate(r.timestamp)} · ${fmtTime(r.timestamp)}` : "-"} ·
              ${Object.keys(apps).length} pengajuan · target ${esc(broadcastTargetBags(r))} kantong</small>
            <div class="chip-row">${applicantSummary(apps) || '<span class="muted small">Belum ada pengajuan</span>'}</div>
            ${(r.closeReason || r.cancelReason) ? `<p class="req-msg danger">📝 ${esc(r.closeReason || r.cancelReason)}</p>` : ""}
          </div>
          <div class="action-row wrap">
            <button type="button" class="btn btn-sm btn-outline" data-detail-req="${id}">Lihat Detail</button>
            ${r.status === "ACTIVE" ? `<a class="btn btn-sm btn-primary" href="#/hospital/applicants/${id}">Lihat Detail Broadcast</a>` : ""}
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
        const st = String(h.status || "BERHASIL").toUpperCase();
        // Riwayat RS hanya menampilkan dua status: Berhasil dan Dibatalkan.
        if (["GAGAL", "NOT_ELIGIBLE", "REJECTED"].includes(st)) continue;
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
          ${backButtonHTML("#/hospital", { className: "btn btn-outline" })}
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
    const num = Number(raw);
    const val = (raw != null && raw !== "" && Number.isFinite(num)) ? num : null;
    const limits = stockLimitsFor(p, b, p.stock_min && p.stock_min[b], p.stock_max && p.stock_max[b]);
    // Zona stok tetap sesuai aturan operasional:
    //   >= 15 kantong  → penuh (siaran darurat tidak diperlukan)
    //   6–14 kantong   → peringatan (boleh siaran, tampilkan banner kuning)
    //   0–5 kantong    → kritis (siaran darurat relevan)
    const zone = val == null ? "unknown" : val >= 15 ? "full" : val >= 6 ? "warn" : "critical";
    return { val, min: limits.min, max: limits.max, zone, sufficient: zone === "full" };
  }

  // Pilih golongan pertama yang stoknya belum mencukupi agar pilihan awal valid.
  const firstSelectable = BLOOD_TYPES.find(b => !stockBase(b).sufficient) || "";
  if (firstSelectable) selectedBlood = firstSelectable;

  page.innerHTML = `
    <div class="section-head">
      <h3>🚨 Siarkan Permintaan Darah</h3>
      ${backButtonHTML("#/hospital")}
    </div>
    <div class="card"><div class="card-inner">
      <p class="muted small">Siaran darurat akan tampil di feed pendonor dengan golongan darah yang kompatibel.</p>
      <form id="cr" class="form" novalidate>
        <h4 class="form-sub">Golongan darah yang dibutuhkan</h4>
        <div class="blood-select" id="blood-select">
          ${BLOOD_TYPES.map(b => {
            const c = stockBase(b);
            const blocked = c.sufficient;
            return `<button type="button" class="blood-pill big ${b.replace("+","pos").replace("-","neg")} ${blocked ? "disabled" : ""}"
              data-b="${b}" aria-pressed="false" ${blocked ? `disabled aria-disabled="true" aria-label="Stok Penuh (${c.val}) — ${b}"` : ""}
              title="${blocked ? `Stok Penuh (${c.val}) — stok ${b} sudah mencukupi` : c.zone === "warn" ? `Stok ${b} masih ${c.val} kantong — siaran darurat tetap dapat dibuat` : `Siarkan kebutuhan ${b}`}"><span class="bp-code">${b}</span>${blocked ? `<span class="bp-note">Stok Penuh (${c.val})</span>` : ""}</button>`;
          }).join("")}
        </div>
        <p class="muted small" id="blood-block-note"></p>
        <div class="stock-advisory" id="stock-advisory" aria-live="polite"></div>
        <h4 class="form-sub">Jumlah kantong</h4>
        <div class="stepper-input">
          <button type="button" id="bags-minus">−</button>
          <input class="input center" id="bags" type="number" min="1" max="10" step="1" value="2" inputmode="numeric" aria-describedby="bags-error">
          <button type="button" id="bags-plus">+</button>
        </div>
        <p class="field-error" id="bags-error" role="alert" hidden>Jumlah kebutuhan darah darurat minimal 1 dan maksimal 10 kantong.</p>
        <p class="muted small">Jumlah kantong yang dibutuhkan: 1–10 kantong (bilangan bulat).</p>
        <h4 class="form-sub">Tingkat urgensi</h4>
        <div class="urgency-select" id="urgency-select">
          ${Object.entries(URGENCY).map(([k, v]) => `
            <button type="button" class="urg-btn ${k.toLowerCase()}" data-u="${k}" aria-pressed="false">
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
      zone: base.zone,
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
    } else if (c.stockVal >= 15) {
      parts.push(`<div class="advisory-line ok">✅ Stok <b>${esc(selectedBlood)}</b> saat ini <b>${c.stockVal} kantong</b> (≥ 15 kantong). Stok dianggap mencukupi sehingga siaran darurat tidak diperlukan.</div>`);
    } else if (c.stockVal >= 6) {
      parts.push(`<div class="advisory-line warn">Perhatian: Stok darah <b>${esc(selectedBlood)}</b> saat ini masih tersedia <b>${c.stockVal} kantong</b>. Pastikan pembuatan siaran darurat memang diperlukan.</div>`);
    } else {
      parts.push(`<div class="advisory-line info">🩸 Stok <b>${esc(selectedBlood)}</b> saat ini <b>${c.stockVal} kantong</b> (0–5 kantong) — zona kritis, siaran darurat relevan.</div>`);
    }
    advisoryEl.innerHTML = parts.join("");
  }

  const selBlood = (b, silent = false) => {
    const pills = Array.from(page.querySelectorAll("#blood-select .blood-pill"));
    const el = pills.find(x => x.dataset.b === b);
    if (!el || el.disabled) {
      const c = stockBase(b);
      if (c.sufficient && !silent) toast(`Stok ${b} sudah mencukupi (${c.val} kantong, ambang 15). Golongan ini tidak dapat disiarkan.`, "info");
      return;
    }
    selectedBlood = b;
    // Hanya satu pill yang boleh menyala; status disabled tidak pernah dipilih.
    pills.forEach(x => {
      const on = x === el;
      x.classList.toggle("sel", on);
      x.setAttribute("aria-pressed", on ? "true" : "false");
    });
    updateAdvisory();
  };
  const blockNote = page.querySelector("#blood-block-note");
  const blockedList = BLOOD_TYPES.filter(b => stockBase(b).sufficient);
  if (blockNote) {
    blockNote.innerHTML = blockedList.length
      ? `Golongan dengan stok sudah mencukupi (≥ 15 kantong) dinonaktifkan: ${blockedList.map(b => `<b>${b}</b>`).join(", ")}. Stok 6–14 kantong tetap dapat disiarkan dengan peringatan.`
      : "";
  }
  const sendBtn = page.querySelector("#cr-send");
  if (blockedList.length === BLOOD_TYPES.length && sendBtn) {
    sendBtn.disabled = true;
    sendBtn.textContent = "✅ Semua stok masih mencukupi — siaran darurat tidak diperlukan";
  }
  page.querySelectorAll("#blood-select .blood-pill").forEach(el => el.onclick = () => selBlood(el.dataset.b));
  selBlood(selectedBlood, true);

  const bagsInput = page.querySelector("#bags");
  const bagsError = page.querySelector("#bags-error");
  const BAGS_MSG = "Jumlah kebutuhan darah darurat minimal 1 dan maksimal 10 kantong.";
  const readBags = () => {
    const raw = String(bagsInput.value).trim();
    if (raw === "") return { ok: false, value: NaN };
    const n = Number(raw);
    const ok = Number.isFinite(n) && Number.isInteger(n) && n >= 1 && n <= 10;
    return { ok, value: n };
  };
  const showBagsError = (show) => {
    if (bagsError) bagsError.hidden = !show;
    bagsInput.classList.toggle("invalid", show);
    bagsInput.setAttribute("aria-invalid", show ? "true" : "false");
  };
  const validateBags = () => {
    const r = readBags();
    showBagsError(!r.ok);
    return r;
  };
  bagsInput.addEventListener("input", () => {
    if (String(bagsInput.value).trim() === "") { showBagsError(false); return; }
    showBagsError(!readBags().ok);
  });
  bagsInput.addEventListener("change", () => { validateBags(); });
  page.querySelector("#bags-minus").onclick = () => { bagsInput.value = Math.max(1, (Math.round(Number(bagsInput.value)) || 1) - 1); validateBags(); };
  page.querySelector("#bags-plus").onclick = () => { bagsInput.value = Math.min(10, (Math.round(Number(bagsInput.value)) || 1) + 1); validateBags(); };

  const selUrg = (u) => {
    selectedUrgency = u;
    page.querySelectorAll(".urg-btn").forEach(el => {
      const on = el.dataset.u === u;
      el.classList.toggle("sel", on);
      el.setAttribute("aria-pressed", on ? "true" : "false");
    });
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
      return toast(`Stok ${selectedBlood} sudah mencukupi (${c.stockVal} kantong, ambang 15). Siaran darurat untuk golongan ini tidak diperlukan.`, "error");
    }
    if (c.activeSameBlood.length) {
      return toast(`Masih ada siaran aktif untuk golongan ${selectedBlood}. Batalkan siaran lama terlebih dahulu.`, "error");
    }

    const bagsCheck = validateBags();
    if (!bagsCheck.ok) {
      bagsInput.focus();
      return toast(BAGS_MSG, "error");
    }
    const bagsNeeded = bagsCheck.value;
    page.querySelector("#bags").value = bagsNeeded;
    const u = URGENCY[selectedUrgency];
    const message = page.querySelector("#cr-msg").value.trim();

    btn.disabled = true; btn.textContent = "Menyiarkan...";
    try {
      const loc = hospitalLocationLabel(App.profile);
      const reqRef = db.ref("emergency_requests").push();
      const reqId = reqRef.key;
      const now = Date.now();
      await reqRef.set({
        requestId: reqId, hospitalId: uid, hospitalName: App.profile.name || "Rumah Sakit",
        locationLabel: loc, bloodType: selectedBlood, bagsNeeded,
        targetBags: bagsNeeded, collectedBags: 0,
        message, timestamp: now, status: "ACTIVE",
        urgency: selectedUrgency, urgencyLabel: u.label, isEmergency: u.isEmergency, urgencyLevel: u.level,
        donorOnWayCount: 0,
        stockSnapshot: {
          bags: c.stockVal != null ? c.stockVal : 0,
          min: c.min != null ? c.min : 0,
          max: c.max != null ? c.max : 0,
          zone: c.zone || "unknown",
          needsDonor: c.need === true,
          capturedAt: now,
        },
      });
      await db.ref("broadcast_notifications/" + reqId).set({
        requestId: reqId, hospitalId: uid, hospitalName: App.profile.name || "Rumah Sakit",
        bloodType: selectedBlood, bagsNeeded, targetBags: bagsNeeded, collectedBags: 0,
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
      // Kembali ke Beranda RS agar kartu "Siaran Darurat Aktif" langsung terlihat
      // beserta tombol Lihat Detail Broadcast / Batalkan Siaran.
      navigate("#/hospital");
    } catch (err) {
      toast("Gagal: " + (err.message || err), "error");
      btn.disabled = false; btn.textContent = "📢 Kirim Siaran Sekarang";
    }
  };
});

// ---------------------------------------------------------------- DAFTAR PELAMAR
registerRoute("hospital/applicants", (view, params, query) => {
  const reqId = params[0];

  // Dukungan URL alternatif dari tautan lama / bookmark:
  // #/hospital/applicants/<reqId>/scan → halaman Scan QR dengan konteks siaran.
  if (params[1] === "scan") {
    const donor = (query && query.donor) || "";
    navigate(`#/hospital/scan?req=${encodeURIComponent(reqId)}${donor ? `&donor=${encodeURIComponent(donor)}` : ""}`, true);
    return;
  }

  const page = renderShell(view);
  page.innerHTML = `<div id="ap"></div>`;
  const el = page.querySelector("#ap");
  let openUid = "";
  let latestRoot = null;
  const selInfo = { etaSeconds: null, meters: null, computedAt: 0 };

  async function hospitalMarkArrived(donorUid, donorName, app) {
    const now = Date.now();
    await db.ref("applicants/" + reqId + "/" + donorUid).update({
      status: "ARRIVED", arriveTime: fmtTime(now),
    });
    await db.ref("emergency_requests/" + reqId + "/selectedDonorUid").set(donorUid);
    await db.ref("checkins/" + donorUid).set({
      donorUid, donorName: donorName || (app && app.donorName) || "Pendonor",
      bloodType: (app && app.bloodType) || "-",
      hospitalId: App.user.uid, hospitalName: App.profile.name,
      requestId: reqId, arriveTime: fmtTime(now), arrivedAt: now, status: "ARRIVED",
    });
    appendHospitalMessage(App.user.uid, App.profile.name, donorUid, donorName || (app && app.donorName) || "Pendonor", reqId,
      `✅ Kedatangan Anda di ${App.profile.name || "rumah sakit"} dikonfirmasi pukul ${fmtTime(now)}. Silakan menuju ruang pemeriksaan.`);
  }

  function paintSelectedPanel() {
    const box = el.querySelector("#ap-selected");
    if (!box || !latestRoot) return;
    const r = ((latestRoot.emergency_requests || {})[reqId]) || {};
    const selUid = r.selectedDonorUid;
    if (!selUid) {
      box.innerHTML = `<div class="card"><div class="card-inner center">
        <h4>Belum ada pendonor terpilih</h4>
        <p class="muted small">Pilih pendonor terdekat pada daftar di bawah untuk menerbitkan tiket QR.</p>
      </div></div>`;
      return;
    }
    const a = (((latestRoot.applicants || {})[reqId]) || {})[selUid] || {};
    const name = a.donorName || "Pendonor terpilih";
    const status = a.status || "PENDING";
    // Pendonor yang gagal checkup/dibatalkan langsung keluar dari panel terpilih.
    // Guard ini menjaga tampilan tetap kosong walau snapshot selectedDonorUid
    // belum sempat terhapus di database.
    if (["NOT_ELIGIBLE", "CANCELLED", "REJECTED"].includes(status)) {
      box.innerHTML = `<div class="card"><div class="card-inner center">
        <h4>Belum ada pendonor terpilih</h4>
        <p class="muted small">Pilih pendonor terdekat pada daftar di bawah untuk menerbitkan tiket QR.</p>
      </div></div>`;
      return;
    }
    const arrived = ["ARRIVED", "DONATING", "COMPLETED"].includes(status);
    const verified = ["DONATING", "COMPLETED"].includes(status);
    const etaSec = selInfo.etaSeconds;
    const etaMin = etaSec != null ? Math.max(0, Math.round(etaSec / 60)) : null;
    const nearHospital = arrived || (etaMin != null && etaMin < 1);
    let action;
    if (status === "PENDING") {
      action = `<button type="button" class="btn btn-muted btn-block btn-lg" disabled>Menunggu Persetujuan Pendonor</button>`;
    } else if (status === "APPROVED" && !nearHospital) {
      action = `<button type="button" class="btn btn-muted btn-block btn-lg" disabled>Menunggu Pendonor Tiba${etaMin != null ? ` (${etaMin} menit)` : "…"}</button>`;
    } else if (status === "APPROVED" || status === "ARRIVED") {
      action = `<button type="button" class="btn btn-success btn-block btn-lg" id="ap-scan-ready">✅ Siap Donor (Scan QR)</button>`;
    } else if (status === "DONATING") {
      action = `<a class="btn btn-success btn-block btn-lg" href="#/hospital/checkup/${encodeURIComponent(selUid)}?req=${encodeURIComponent(reqId)}">🩺 Lanjut Verifikasi / Checkup</a>`;
    } else {
      action = `<button type="button" class="btn btn-muted btn-block btn-lg" disabled>Status: ${esc(statusLabel(status))}</button>`;
    }
    box.innerHTML = `
      <div class="card selected-panel"><div class="card-inner">
        <div class="req-top">
          <div>
            <small class="muted">Pendonor Terpilih</small>
            <h4>🩸 ${esc(name)} <span class="blood-pill sm ${String(a.bloodType || "").replace("+","pos").replace("-","neg")}">${esc(a.bloodType || "-")}</span></h4>
          </div>
          ${statusBadge(status)}
        </div>
        <p class="track-note" id="sel-eta">${etaSec != null
          ? `📍 Jarak tempuh <strong>${(Number(selInfo.meters || 0) / 1000).toFixed(1)} km</strong> · estimasi tiba <strong>${esc(fmtEta(etaSec))}</strong>`
          : (arrived ? "✅ Pendonor sudah berada di rumah sakit." : "📍 Menghitung rute perjalanan nyata…")}</p>
        <div class="rundown">
          <span class="rundown-step done"><i>✓</i>Pendonor Terpilih</span><span class="rundown-sep">→</span>
          <span class="rundown-step ${nearHospital ? "done" : ""}"><i>${nearHospital ? "✓" : "2"}</i>Menunggu Kehadiran</span><span class="rundown-sep">→</span>
          <span class="rundown-step ${verified ? "done" : ""}"><i>${verified ? "✓" : "3"}</i>Verifikasi</span>
        </div>
        <div class="action-row wrap">
          <button type="button" class="btn btn-outline" id="ap-chat-selected">💬 Chat</button>
          ${status === "APPROVED" && !arrived ? `<button type="button" class="btn btn-outline" id="ap-arrive-selected">✅ Tandai Tiba</button>` : ""}
        </div>
        ${action}
      </div></div>`;
    const scanBtn = box.querySelector("#ap-scan-ready");
    if (scanBtn) scanBtn.onclick = () =>
      navigate(`#/hospital/scan?req=${encodeURIComponent(reqId)}&donor=${encodeURIComponent(selUid)}`);
    const chatBtn = box.querySelector("#ap-chat-selected");
    if (chatBtn) chatBtn.onclick = () => navigate(`#/chat/${roomIdFor(App.user.uid, selUid)}`);
    const arriveBtn = box.querySelector("#ap-arrive-selected");
    if (arriveBtn) arriveBtn.onclick = async () => {
      if (!await confirmDialog("Konfirmasi kedatangan?", `${name} sudah tiba di rumah sakit?`, "Ya, Sudah Tiba")) return;
      arriveBtn.disabled = true;
      try {
        await hospitalMarkArrived(selUid, name, a);
        selInfo.etaSeconds = 0;
        paintSelectedPanel();
        toast(`Kedatangan ${name} dikonfirmasi.`, "success");
      } catch (e) { toast("Gagal: " + (e.message || e), "error"); arriveBtn.disabled = false; }
    };
  }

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
    latestRoot = root;
    const appsAll = (root.applicants || {})[reqId] || {};
    const apps = Object.entries(appsAll)
      .filter(([, a]) => a && !["REJECTED", "NOT_ELIGIBLE", "CANCELLED"].includes(a.status))
      // Selalu urutkan dari jarak terdekat, bukan status atau waktu mendaftar.
      .sort((a, b) => {
        const da = Number(a[1].distanceKm);
        const dbv = Number(b[1].distanceKm);
        return (isFinite(da) ? da : Infinity) - (isFinite(dbv) ? dbv : Infinity);
      });

    const selectedUid = r.selectedDonorUid || "";

    el.innerHTML = `
      <div class="card"><div class="card-inner">
        <div class="detail-head">
          <div>
            <h3>🚨 Detail Broadcast &amp; Antrean Pendonor</h3>
            <small class="muted">🏥 RS Pengirim: <strong>${esc(r.hospitalName || App.profile.name || "Rumah Sakit")}</strong></small>
            <small class="muted">📍 ${esc(r.locationLabel || "Lokasi belum diatur")}</small>
            <div class="chip-row">${urgencyBadge(r.urgency)}
              <span class="blood-pill ${String(r.bloodType || "").replace("+","pos").replace("-","neg")}">${esc(r.bloodType)}</span>
              <span class="bags">${esc(broadcastProgressLabel(r))}</span></div>
          </div>
        </div>
        <div class="action-row wrap">
          <a class="btn btn-outline" href="#/hospital">← Beranda RS</a>
          <button class="btn btn-danger" id="ap-cancel-broadcast">${esc(hospitalCloseActionLabel(r))}</button>
        </div>
        ${!isVerifiedAccount(App.profile) ? `<div class="banner warn small">⚠️ Akun RS Anda belum terverifikasi KYC. Pengelolaan siaran lama tetap dapat dilakukan, tetapi siaran baru wajib menunggu verifikasi.</div>` : ""}
      </div></div>

      <div class="banner info small">🩸 <strong>${esc(broadcastProgressLabel(r))}</strong> — setiap pendonor yang lolos checkup menyumbang 1 kantong. Siaran tetap aktif sampai target terpenuhi.</div>

      <div id="ap-selected" class="selected-panel"></div>

      <div class="section-head">
        <div>
          <h3>🧑‍🤝‍🧑 Pendonor yang Mendaftar (${apps.length})</h3>
          <small class="muted">Diurutkan otomatis dari jarak terdekat · RS: ${esc(r.hospitalName || "Rumah Sakit")}</small>
        </div>
      </div>
      <div id="ap-list" class="feed"></div>`;

    paintSelectedPanel();

    const listEl = el.querySelector("#ap-list");
    const stepOrder = ["PENDING", "APPROVED", "ARRIVED", "DONATING", "COMPLETED"];
    listEl.innerHTML = apps.length ? apps.map(([donorUid, a]) => {
      const idx = stepOrder.indexOf(a.status);
      const isSelected = donorUid === selectedUid;
      const open = donorUid === openUid;
      const dist = Number(a.distanceKm || 0);
      return `
      <div class="req-card applicant-card ${open ? "open" : ""} ${isSelected ? "selected-donor" : ""}" data-acc="${donorUid}">
        <button type="button" class="applicant-head" data-acc-toggle="${donorUid}">
          <div class="req-top">
            <strong>🩸 ${esc(a.donorName || "Pendonor")} <span class="blood-pill sm ${String(a.bloodType || "").replace("+","pos").replace("-","neg")}">${esc(a.bloodType || "-")}</span>
              ${isSelected ? '<span class="badge badge-info">Terpilih</span>' : ""}</strong>
            ${statusBadge(a.status || "PENDING")}
          </div>
          <div class="req-main">
            <small class="muted">📍 ±${dist.toFixed(1)} km · 🩸 ${a.totalDonation || 0}× donor · terakhir ${esc(a.lastDonationDate || "-")}</small>
            <div class="stage-dots">
              ${stepOrder.map((s, i) => `<i class="${i <= idx ? "on" : ""}" title="${s}"></i>`).join("")}
            </div>
          </div>
        </button>
        <div class="applicant-detail"><div class="applicant-detail-inner"><div class="applicant-detail-body">
          <div class="applicant-facts">
            <div>Tinggi <b>${esc(a.height || "-")} cm</b></div>
            <div>Berat <b>${esc(a.weight || "-")} kg</b></div>
            <div>Donor terakhir <b>${esc(a.lastDonationDate || "-")}</b></div>
            <div>Mendaftar <b>${fmtAgo(a.applyTime)}</b></div>
            <div>Jarak <b>±${dist.toFixed(1)} km</b></div>
            <div>Tiba <b>${esc(a.arriveTime || "-")}</b></div>
          </div>
          <div class="action-row wrap">
            ${a.status === "PENDING" ? `<button type="button" class="btn btn-sm btn-primary" data-approve="${donorUid}" data-name="${esc(a.donorName)}">✅ Setujui</button>` : ""}
            <a class="btn btn-sm btn-outline" href="#/chat/${roomIdFor(App.user.uid, donorUid)}" data-chat>💬 Chat</a>
            ${a.status === "DONATING" ? `<button type="button" class="btn btn-sm btn-primary" data-showqr="${donorUid}">🔳 QR Selesai</button>` : ""}
          </div>
        </div></div></div>
      </div>`;
    }).join("") : `<div class="empty">Belum ada pendonor yang mendaftar. Siaran aktif menunggu respons pendonor.</div>`;

    // Accordion: hanya satu kartu yang terbuka.
    listEl.querySelectorAll("[data-acc-toggle]").forEach(btn => btn.onclick = (e) => {
      e.stopPropagation();
      const target = btn.dataset.accToggle;
      openUid = openUid === target ? "" : target;
      listEl.querySelectorAll(".applicant-card").forEach(card => {
        card.classList.toggle("open", card.dataset.acc === openUid);
      });
    });
    listEl.querySelectorAll("[data-chat]").forEach(link => link.addEventListener("click", e => e.stopPropagation()));

    // Setujui pendonor terdekat
    listEl.querySelectorAll("[data-approve]").forEach(btn => btn.onclick = async (ev) => {
      ev.stopPropagation();
      const donorUid = btn.dataset.approve;
      const donorName = btn.dataset.name || (appsAll[donorUid] || {}).donorName || "Pendonor";
      if (!await confirmDialog("Setujui pendonor?", `${donorName} akan menerima tiket QR dan diminta menuju ${r.hospitalName}.`, "Pilih Pendonor")) return;
      btn.disabled = true;
      try {
        const prevSel = selectedUid;
        if (prevSel && prevSel !== donorUid) {
          const prevApp = appsAll[prevSel] || {};
          if (prevApp.status === "APPROVED") {
            await db.ref("applicants/" + reqId + "/" + prevSel + "/status").set("PENDING");
          }
        }
        await db.ref("applicants/" + reqId + "/" + donorUid).update({ status: "APPROVED", approvedAt: Date.now() });
        await db.ref("emergency_requests/" + reqId + "/selectedDonorUid").set(donorUid);
        if (prevSel !== donorUid) {
          const ref = db.ref("emergency_requests/" + reqId + "/donorOnWayCount");
          const cur = (await ref.once("value")).val() || 0;
          ref.set(cur + 1);
        }
        await appendHospitalMessage(App.user.uid, App.profile.name, donorUid, donorName, reqId,
          `✅ Rumah sakit menyetujui kesediaan Anda. Tiket QR telah diterbitkan — silakan menuju ${r.hospitalName || "rumah sakit"}.`);
        toast(`${donorName} disetujui! Tiket QR dikirim ke pendonor.`, "success");
      } catch (e) { toast("Gagal menyetujui: " + (e.message || e), "error"); btn.disabled = false; }
    });

    listEl.querySelectorAll("[data-showqr]").forEach(btn => btn.onclick = (ev) => {
      ev.stopPropagation();
      const div = document.createElement("div");
      div.innerHTML = `<p class="muted center">Minta pendonor scan QR ini setelah selesai mendonor.</p><div id="hqr-ap" class="center"></div>`;
      renderQR(div.querySelector("#hqr-ap"), HOSPITAL_QR_PREFIX + App.user.uid, 260);
      modal({ title: "🔳 QR Penyelesaian Donasi", body: div, wide: true, actions: [{ label: "Tutup", primary: true }] });
    });

    // batalkan / tutup kasus lebih awal
    el.querySelector("#ap-cancel-broadcast").onclick = async () => {
      const btn = el.querySelector("#ap-cancel-broadcast");
      const originalLabel = btn.textContent;
      const reason = await promptHospitalCloseReason(r);
      if (!reason) return;
      btn.disabled = true;
      btn.textContent = "Memproses…";
      const ok = await cancelHospitalBroadcast(reqId, { reason });
      if (ok) navigate("#/hospital");
      else if (btn.isConnected) { btn.disabled = false; btn.textContent = originalLabel; }
    };

    // Pelacakan live ETA + gating tombol scan + auto-tandai tiba.
    if (!App._trackListener) {
      App._trackListener = true;
      addRouteCleanup(() => { App._trackListener = false; });
      onNodes([
        { key: ["emergency_requests", reqId], path: "emergency_requests/" + reqId },
        { key: ["Users"], path: "Users" },
        { key: ["applicants", reqId], path: "applicants/" + reqId },
        { key: ["available_donors"], path: "available_donors" },
      ], (root2) => {
        latestRoot = root2;
        const r2 = (root2.emergency_requests || {})[reqId] || {};
        const selUid = r2.selectedDonorUid;
        if (!selUid) {
          selInfo.etaSeconds = null; selInfo.meters = null;
          paintSelectedPanel();
          return;
        }
        const app2 = (((root2.applicants || {})[reqId]) || {})[selUid] || {};
        const alreadyArrived = ["ARRIVED", "DONATING", "COMPLETED"].includes(app2.status);
        const now = Date.now();
        const d = (root2.available_donors || {})[selUid];
        const hosp2 = (root2.Users || {})[r2.hospitalId] || {};
        if (!alreadyArrived && d && d.lat != null && hosp2.lat != null && now - selInfo.computedAt > 12000) {
          selInfo.computedAt = now;
          fetchRoute(d.lat, d.lng, hosp2.lat, hosp2.lng).then(rt => {
            selInfo.etaSeconds = rt.seconds;
            selInfo.meters = rt.meters;
            paintSelectedPanel();
            // ETA < 1 menit → anggap pendonor sudah tiba; aktifkan Scan QR.
            if (app2.status === "APPROVED" && rt.seconds <= 60) {
              hospitalMarkArrived(selUid, app2.donorName, app2).then(() => {
                selInfo.etaSeconds = 0;
                paintSelectedPanel();
              }).catch(() => {});
            }
          }).catch(() => {});
        } else if (alreadyArrived) {
          selInfo.etaSeconds = 0;
          selInfo.meters = 0;
        }
        paintSelectedPanel();
      });
    }
  });
});

// ---------------------------------------------------------------- SCAN PENDONOR
registerRoute("hospital/scan", (view, params, query) => {
  const page = renderShell(view);
  const fromReq = (query && query.req) || "";
  let selectedDonor = (query && query.donor) || "";
  let routedToCheckup = false;
  page.innerHTML = `
    <div class="card"><div class="card-inner">
      <h3>📷 Scan QR Tiket Pendonor</h3>
      <p class="muted">Pindai QR tiket pendonor, atau gunakan UID di bawah untuk langsung membuka halaman Pemeriksaan Fisik (Checkup).</p>
      ${fromReq ? `<div class="banner info small">📋 Terhubung ke siaran <b>${esc(fromReq.slice(0, 8))}…</b>${selectedDonor ? " · pendonor terpilih sudah diisi otomatis." : ""}</div>` : ""}
      <video id="scan-video" class="scan-video" muted></video>
      <div class="action-row">
        <button class="btn btn-primary" id="btn-start-scan">📷 Mulai Scan</button>
      </div>
      <div class="manual-uid-box">
        <label class="field" for="manual-uid"><span>Input UID Manual</span></label>
        <input class="input" id="manual-uid" placeholder="Tempel atau ketik UID pendonor" autocomplete="off" spellcheck="false">
        <p class="uid-source" id="uid-source" aria-live="polite"></p>
        <button type="button" class="btn btn-primary btn-block btn-lg" id="btn-continue-checkup">✅ Verifikasi UID &amp; Lanjut ke Checkup</button>
      </div>
    </div></div>
    <div id="scan-result"></div>`;

  const manual = page.querySelector("#manual-uid");
  const sourceEl = page.querySelector("#uid-source");
  const resEl = page.querySelector("#scan-result");
  const btn = page.querySelector("#btn-start-scan");
  const btnContinue = page.querySelector("#btn-continue-checkup");

  function stopScanner() {
    if (App.qrStop) { try { App.qrStop(); } catch (e) {} App.qrStop = null; }
    if (btn) { btn.disabled = false; btn.textContent = "📷 Mulai Scan"; }
  }

  function setUidSource(message, tone = "") {
    if (!sourceEl) return;
    sourceEl.textContent = message;
    sourceEl.className = "uid-source" + (tone ? " " + tone : "");
  }

  let allowedUids = new Set();
  let allowedLoaded = !fromReq;
  let allowedLoadError = false;
  let verifying = false;

  // Validasi UID harus cocok persis (setelah trim) dengan pendonor terpilih /
  // pendonor aktif pada siaran yang sedang dibuka. Ini mencegah operator RS
  // melanjutkan checkup untuk UID yang salah ketik atau bukan bagian siaran.
  function evaluateUid() {
    const value = manual.value.trim();
    if (!allowedLoaded) {
      return { ok: false, message: "⏳ Memuat data pendonor pada siaran ini…", tone: "" };
    }
    if (!value) {
      return {
        ok: false,
        message: "Masukkan UID pendonor terlebih dahulu. Tombol aktif otomatis bila UID cocok dengan pendonor pada siaran ini.",
        tone: "warn",
      };
    }
    if (!fromReq) {
      return {
        ok: true,
        message: "UID akan diverifikasi saat melanjutkan ke Checkup. Kamera bersifat opsional.",
        tone: "manual",
      };
    }
    if (allowedLoadError && !allowedUids.size) {
      return {
        ok: false,
        message: "Gagal memuat data pendonor siaran. Muat ulang halaman lalu coba lagi.",
        tone: "danger",
      };
    }
    if (allowedUids.has(value)) {
      return selectedDonor && value === selectedDonor
        ? { ok: true, message: "🔖 UID cocok dengan pendonor terpilih pada siaran ini (bukan hasil pemindaian kamera).", tone: "selected" }
        : { ok: true, message: "✅ UID cocok dengan pendonor aktif pada siaran ini.", tone: "ok" };
    }
    return {
      ok: false,
      message: "⚠️ UID tidak sesuai dengan pendonor terpilih/aktif pada siaran ini. Periksa kembali UID pada tiket pendonor.",
      tone: "danger",
    };
  }

  function refreshUidState() {
    const state = evaluateUid();
    if (!verifying && !routedToCheckup) {
      btnContinue.disabled = !state.ok;
      btnContinue.className = state.ok
        ? "btn btn-primary btn-block btn-lg"
        : "btn btn-muted btn-block btn-lg";
    }
    setUidSource(state.message, state.tone);
    return state.ok;
  }

  manual.addEventListener("input", refreshUidState);
  manual.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); continueToCheckup(); }
  });
  if (selectedDonor) manual.value = selectedDonor;
  refreshUidState();

  // Muat daftar UID yang valid untuk siaran ini: pendonor terpilih + pelamar
  // yang sudah disetujui/sedang menuju RS/checkup (bukan PENDING).
  if (fromReq) {
    readNodes([
      { key: ["applicants"], path: "applicants/" + fromReq },
      { key: ["request"], path: "emergency_requests/" + fromReq },
    ]).then(root => {
      const req = root.request || null;
      const apps = root.applicants || {};
      const ownsRequest = !req || !req.hospitalId || req.hospitalId === App.user.uid;
      if (ownsRequest) {
        if (req && req.selectedDonorUid) allowedUids.add(String(req.selectedDonorUid).trim());
        Object.entries(apps).forEach(([dUid, a]) => {
          if (a && ["APPROVED", "ARRIVED", "DONATING"].includes(a.status)) allowedUids.add(dUid);
        });
        if (!selectedDonor && req && req.selectedDonorUid) {
          selectedDonor = String(req.selectedDonorUid).trim();
          if (!manual.value.trim()) manual.value = selectedDonor;
        }
      }
      allowedLoaded = true;
      refreshUidState();
    }).catch(() => {
      allowedLoadError = true;
      allowedLoaded = true;
      refreshUidState();
    });
  }

  btn.onclick = () => {
    btn.disabled = true;
    btn.textContent = "Kamera aktif…";
    setUidSource("Kamera aktif — arahkan ke QR tiket pendonor. Bila kamera gagal, gunakan UID manual di bawah.", "");
    App.qrStop = startQrScanner(page.querySelector("#scan-video"), (data) => {
      const uid = String(data || "").trim();
      if (!uid) return;
      if (App.qrStop) { try { App.qrStop(); } catch (e) {} App.qrStop = null; }
      if (btn) { btn.disabled = false; btn.textContent = "📷 Mulai Scan"; }
      manual.value = uid;
      if (!refreshUidState()) {
        showScanError("UID hasil pemindaian tidak sesuai dengan pendonor terpilih/aktif pada siaran ini.");
        toast("UID QR tidak cocok dengan siaran ini.", "error");
        return;
      }
      setUidSource("📷 UID diterima dari pemindaian QR kamera. Membuka halaman Checkup…", "camera");
      continueToCheckup();
    }, (err) => {
      App.qrStop = null;
      if (btn) { btn.disabled = false; btn.textContent = "📷 Coba Scan Lagi"; }
      const msg = (err && err.message) ? err.message : "perangkat tidak mendukung kamera";
      setUidSource(`⚠️ Kamera tidak dapat diakses (${msg}). Tidak masalah — masukkan UID pendonor manual di bawah, lalu tekan tombol Verifikasi UID & Lanjut ke Checkup.`, "warn");
      toast("Kamera tidak tersedia. Alur Checkup tetap dapat dilanjutkan lewat UID manual.", "info");
    });
  };

  async function resolveDonorContext(donorUid) {
    const root = await readNodes([
      { key: ["Users", donorUid], path: "Users/" + donorUid },
      { key: ["applicants"], path: "applicants" },
      { key: ["emergency_requests"], path: "emergency_requests" },
    ]);
    const user = (root.Users || {})[donorUid];
    const apps = root.applicants || {};
    const reqs = root.emergency_requests || {};
    const activeStatuses = ["APPROVED", "ARRIVED", "DONATING"];
    let myReqId = null, myApp = null, terminalApp = null, terminalReqId = null;

    // Bila berasal dari antrean, prioritaskan siaran tersebut.
    if (fromReq && apps[fromReq] && apps[fromReq][donorUid] &&
        reqs[fromReq] && reqs[fromReq].hospitalId === App.user.uid) {
      const a = apps[fromReq][donorUid];
      if (activeStatuses.includes(a.status)) { myReqId = fromReq; myApp = a; }
      else { terminalReqId = fromReq; terminalApp = a; }
    }
    if (!myApp) {
      for (const reqId in apps) {
        const a = apps[reqId][donorUid];
        const req = reqs[reqId];
        if (!a || !req || req.hospitalId !== App.user.uid) continue;
        if (activeStatuses.includes(a.status)) { myReqId = reqId; myApp = a; break; }
        if (!terminalApp) { terminalReqId = reqId; terminalApp = a; }
      }
    }
    return { user, myReqId, myApp, terminalApp, terminalReqId };
  }

  function showScanError(message) {
    resEl.innerHTML = `<div class="banner danger">${esc(message)}</div>`;
  }

  async function hospitalConfirmArrival(donorUid, user, requestId) {
    const now = Date.now();
    await db.ref("applicants/" + requestId + "/" + donorUid).update({
      status: "ARRIVED", arriveTime: fmtTime(now), arrivedAt: now,
    });
    await db.ref("emergency_requests/" + requestId + "/selectedDonorUid").set(donorUid);
    await db.ref("checkins/" + donorUid).set({
      donorUid, donorName: user.name, bloodType: user.bloodType,
      hospitalId: App.user.uid, hospitalName: App.profile.name,
      requestId, arriveTime: fmtTime(now), arrivedAt: now, status: "ARRIVED",
    });
    await appendHospitalMessage(App.user.uid, App.profile.name, donorUid, user.name, requestId,
      `✅ Kedatangan Anda dikonfirmasi pukul ${fmtTime(now)}. Silakan menuju ruang pemeriksaan.`);
  }

  async function continueToCheckup() {
    if (routedToCheckup || verifying) return;
    const donorUid = manual.value.trim();
    if (!refreshUidState()) { manual.focus(); return; }
    verifying = true;
    btnContinue.disabled = true;
    btnContinue.textContent = "Memverifikasi…";
    try {
      const ctx = await resolveDonorContext(donorUid);
      const user = ctx.user;
      if (!user) { showScanError("Pendonor dengan UID tersebut tidak ditemukan di sistem."); return; }
      if (user.role !== "DONOR") { showScanError("Akun ini bukan akun pendonor."); return; }

      if (ctx.myApp && ctx.myReqId) {
        if (ctx.myApp.status === "APPROVED") {
          await hospitalConfirmArrival(donorUid, user, ctx.myReqId);
          toast("Kedatangan pendonor dikonfirmasi. Membuka halaman Checkup…", "success");
        }
        stopScanner();
        routedToCheckup = true;
        navigate(`#/hospital/checkup/${encodeURIComponent(donorUid)}?req=${encodeURIComponent(ctx.myReqId)}`);
        return;
      }

      if (ctx.terminalApp) {
        showScanError(`Pendonor ini sudah tidak aktif pada siaran Anda (status: ${statusLabel(ctx.terminalApp.status)}). Pilih pendonor lain dari antrean.`);
        return;
      }

      // Pendonor valid tanpa pengajuan aktif → catat sebagai walk-in agar
      // halaman Checkup tetap dapat dibuka (kamera tidak selalu tersedia).
      const now = Date.now();
      await db.ref("checkins/" + donorUid).set({
        donorUid, donorName: user.name, bloodType: user.bloodType,
        hospitalId: App.user.uid, hospitalName: App.profile.name,
        requestId: "", arriveTime: fmtTime(now), arrivedAt: now, status: "ARRIVED",
      });
      toast("Kedatangan walk-in dicatat. Membuka halaman Checkup…", "success");
      stopScanner();
      routedToCheckup = true;
      navigate(`#/hospital/checkup/${encodeURIComponent(donorUid)}`);
    } catch (e) {
      showScanError("Gagal memverifikasi UID: " + (e.message || e));
      toast("Gagal memverifikasi UID pendonor.", "error");
    } finally {
      verifying = false;
      if (!routedToCheckup && btnContinue.isConnected) {
        btnContinue.textContent = "✅ Verifikasi UID & Lanjut ke Checkup";
        refreshUidState();
      }
    }
  }

  btnContinue.onclick = () => continueToCheckup();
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
  page.classList.add("page-checkup");
  const uid = App.user.uid;
  let rendered = false;
  let latestReq = null;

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
    latestReq = req;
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
        ${reqId && req ? `<div class="banner info small">🩸 <strong>${esc(broadcastProgressLabel(req))}</strong> — setiap pendonor yang lolos checkup menyumbang 1 kantong.</div>` : ""}
        <form id="ck" class="form">
          <div class="grid3">
            <label class="field"><span>Sistolik (mmHg)</span><input class="input ckf" id="ck-sys" type="number" placeholder="Contoh: 120 (90–140)" required></label>
            <label class="field"><span>Diastolik (mmHg)</span><input class="input ckf" id="ck-dia" type="number" placeholder="Contoh: 80 (60–90)" required></label>
            <label class="field"><span>Hemoglobin (g/dL)</span><input class="input ckf" id="ck-hb" type="number" step="0.1" placeholder="Contoh: 13.5 (min. 12.5)" required></label>
            <label class="field"><span>Nadi (bpm)</span><input class="input ckf" id="ck-pulse" type="number" placeholder="Contoh: 75 (60–100)" required></label>
            <label class="field"><span>Suhu (°C)</span><input class="input ckf" id="ck-temp" type="number" step="0.1" placeholder="Contoh: 36.5 (36.0–37.5)" required></label>
            <label class="field"><span>Berat hari ini (kg)</span><input class="input ckf" id="ck-wt" type="number" step="0.1" placeholder="Contoh: 60 (min. 45)" required></label>
          </div>
          <label class="check"><input type="checkbox" id="ck-fit"> Kondisi fisik pendonor fit (tidak lelah / kurang tidur)</label>
          <label class="check"><input type="checkbox" id="ck-med"> Pendonor sedang mengonsumsi obat-obatan / antibiotik</label>
          <label class="field"><span>Catatan (opsional)</span><textarea class="input" id="ck-notes" rows="2" placeholder="Tambahkan catatan medis pemeriksaan fisik bila ada..."></textarea></label>
          <div class="banner" id="ck-eval"><strong>MENUNGGU INPUT DATA CHECKUP</strong><br><small>Lengkapi seluruh kolom untuk mengaktifkan tombol aksi.</small></div>
          <div class="checkup-actions">
            <button type="button" class="btn btn-muted btn-block btn-lg" id="ck-submit" disabled>Isi Data Checkup Lengkap</button>
          </div>
        </form>
      </div></div>`;

    const form = page.querySelector("#ck");
    // Cegah Enter / submit default me-reload halaman saat penyimpanan async berjalan.
    form.addEventListener("submit", e => e.preventDefault());
    const evalEl = page.querySelector("#ck-eval");
    const submit = page.querySelector("#ck-submit");
    let eligible = false, reasons = [], latestDeferral = null;

    function evaluate() {
      const g = id => page.querySelector(id).value.trim();
      const vals = ["#ck-sys","#ck-dia","#ck-hb","#ck-pulse","#ck-temp","#ck-wt"].map(g);
      if (vals.some(v => !v)) { evalEl.className = "banner warn"; evalEl.innerHTML = "<strong>MENUNGGU INPUT DATA CHECKUP</strong><br><small>Lengkapi seluruh kolom pemeriksaan di atas untuk mengaktifkan tombol aksi.</small>"; submit.disabled = true; submit.className = "btn btn-muted btn-block btn-lg"; submit.textContent = "Isi Data Checkup Lengkap"; return; }
      latestDeferral = donorCheckupDeferral({
        systolic: vals[0], diastolic: vals[1], hemoglobin: vals[2],
        pulse: vals[3], temperature: vals[4], weight: vals[5],
        fit: page.querySelector("#ck-fit").checked,
        medication: page.querySelector("#ck-med").checked,
      });
      reasons = latestDeferral.reasons;

      submit.disabled = false;
      if (reasons.length === 0) {
        eligible = true;
        const target = broadcastTargetBags(latestReq);
        const nextCollected = broadcastCollectedBags(latestReq) + 1;
        const finalBag = nextCollected >= target;
        evalEl.className = "banner ok";
        evalEl.innerHTML = `<strong>✓ PENDONOR MEMENUHI SYARAT MEDIS</strong><br><small>Seluruh indikator tanda vital & hemoglobin normal. Setiap pendonor menyumbang 1 kantong. Tekan tombol saat pengambilan darah selesai.</small>`;
        submit.className = "btn btn-success btn-block btn-lg";
        submit.textContent = finalBag
          ? `Donor Selesai · Tutup Kasus (${nextCollected}/${target} Kantong)`
          : `Donor Selesai · Cari Pendonor Lain (${nextCollected}/${target} Kantong)`;
      } else {
        eligible = false;
        evalEl.className = "banner danger";
        evalEl.innerHTML = `<strong>✕ INDIKASI TIDAK LAYAK DONOR — PENANGGUHAN ${esc(latestDeferral.durationText)}</strong><br><small>` + reasons.map(r => "• " + esc(r)).join("<br>") + `</small>`;
        submit.className = "btn btn-danger btn-block btn-lg";
        submit.textContent = "Cari Pendonor Lain";
      }
    }
    ["#ck-sys","#ck-dia","#ck-hb","#ck-pulse","#ck-temp","#ck-wt","#ck-fit","#ck-med"].forEach(sel =>
      page.querySelector(sel).addEventListener("input", evaluate));

    submit.onclick = async () => {
      const g = id => page.querySelector(id).value.trim();
      const now = Date.now();
      let fresh = latestReq || req;
      if (reqId) {
        try { fresh = (await db.ref("emergency_requests/" + reqId).once("value")).val() || fresh; } catch (e) { /* pakai snapshot terakhir */ }
      }
      const targetBags = broadcastTargetBags(fresh);
      const collectedBefore = broadcastCollectedBags(fresh);
      const nextCollected = collectedBefore + 1;
      const finalBag = nextCollected >= targetBags;
      const checkupInput = {
        systolic: g("#ck-sys"), diastolic: g("#ck-dia"), hemoglobin: g("#ck-hb"),
        pulse: g("#ck-pulse"), temperature: g("#ck-temp"), weight: g("#ck-wt"),
        fit: page.querySelector("#ck-fit").checked,
        medication: page.querySelector("#ck-med").checked,
      };
      const deferral = donorCheckupDeferral(checkupInput, now);
      // Gunakan hasil evaluasi terbaru sebagai sumber kebenaran saat menyimpan.
      eligible = deferral.eligible;
      reasons = deferral.reasons;
      const record = {
        donorUid, donorName: donor.name, bloodType: donor.bloodType,
        requestId: reqId || "", hospitalId: uid, hospitalName: App.profile.name,
        systolic: checkupInput.systolic, diastolic: checkupInput.diastolic,
        hemoglobin: checkupInput.hemoglobin, pulse: checkupInput.pulse,
        temperature: checkupInput.temperature, weight: checkupInput.weight,
        fit: checkupInput.fit, medication: checkupInput.medication,
        notes: g("#ck-notes"), eligible, reason: reasons.join("\n"),
        deferralHours: deferral.hours || 0,
        deferralDurationText: deferral.durationText || "",
        checkedAt: now, checkedAtStr: `${fmtTime(now)} · ${fmtDate(now)}`,
      };
      const doSave = async () => {
        await db.ref("checkupResults/" + donorUid + "/" + now).set(record);
        if (eligible) {
          // Setiap pendonor yang lolos checkup menyumbang tepat 1 kantong.
          // Tulis riwayat & status pemulihan lebih dulu agar layar pendonor
          // sudah memiliki data saat berpindah ke halaman terima kasih.
          await db.ref("donorHistory/" + donorUid).push({
            hospitalId: uid, hospitalName: App.profile.name,
            bloodType: donor.bloodType || (req && req.bloodType) || "-",
            date: fmtDate(now), arriveTime: fmtTime(now), timestamp: now,
            requestId: reqId || "", status: "BERHASIL",
            targetBags, collectedBags: nextCollected,
          });
          await db.ref("Users/" + donorUid).update({
            totalDonation: Number(donor.totalDonation || 0) + 1,
            ...donorPostDonationState(now),
          });
          if (reqId) {
            await db.ref("applicants/" + reqId + "/" + donorUid).update({
              status: "COMPLETED", completedAt: now,
            });
            const reqUpdate = {
              collectedBags: nextCollected,
              targetBags,
              selectedDonorUid: null,
              donorOnWayCount: 0,
              updatedAt: now,
            };
            if (finalBag) {
              reqUpdate.status = "COMPLETED";
              reqUpdate.completedAt = now;
              reqUpdate.closeReason = `Kuota siaran terpenuhi (${nextCollected}/${targetBags} kantong).`;
            }
            await db.ref("emergency_requests/" + reqId).update(reqUpdate);

            if (finalBag) {
              await db.ref("broadcast_notifications/" + reqId).remove();

              // Kuota siaran sudah terpenuhi: tutup semua pelamar lain yang
              // masih aktif. Baca ulang node pelamar agar pendaftar yang masuk
              // setelah halaman checkup dibuka juga ikut dibersihkan.
              const closeReason = `Kuota siaran darurat telah terpenuhi (${nextCollected}/${targetBags} kantong). Pendaftaran Anda ditutup tanpa penalti kelayakan.`;
              const otherApps = ((await db.ref("applicants/" + reqId).once("value")).val()) ||
                ((root.applicants || {})[reqId]) || {};
              for (const [otherUid, otherApp] of Object.entries(otherApps)) {
                if (!otherApp || otherUid === donorUid) continue;
                if (!["PENDING", "APPROVED", "ARRIVED", "DONATING"].includes(otherApp.status)) continue;
                const otherName = otherApp.donorName || "Pendonor";
                try {
                  await db.ref("applicants/" + reqId + "/" + otherUid).update({
                    status: "CANCELLED", cancelledAt: now, cancellationReason: closeReason, cancelReason: closeReason,
                  });
                  const otherCheckin = (await db.ref("checkins/" + otherUid).once("value")).val();
                  if (otherCheckin && (!otherCheckin.requestId || otherCheckin.requestId === reqId)) {
                    await db.ref("checkins/" + otherUid).remove();
                  }
                  await db.ref("donorHistory/" + otherUid).push({
                    hospitalId: uid, hospitalName: App.profile.name,
                    bloodType: otherApp.bloodType || (req && req.bloodType) || "-",
                    date: fmtDate(now), arriveTime: fmtTime(now), timestamp: now,
                    requestId: reqId, status: "DIBATALKAN", rejectionReason: closeReason,
                  });
                  await appendHospitalMessage(uid, App.profile.name, otherUid, otherName, reqId,
                    `🙏 Siaran darurat di ${App.profile.name || "rumah sakit"} telah terpenuhi oleh pendonor lain. Pendaftaran Anda ditutup. Terima kasih atas kesediaan Anda.`).catch(() => {});
                } catch (e) {
                  // Jangan gagalkan penutupan kasus utama hanya karena satu
                  // pembersihan pelamar lain mengalami kendala jaringan.
                }
              }
            }
          }
          await db.ref("checkins/" + donorUid).update({ status: "COMPLETED", completedAt: now });
          if (finalBag) {
            await appendHospitalMessage(uid, App.profile.name, donorUid, donor.name, reqId,
              "🎉 Terima kasih telah mendonorkan darah Anda! Kasus donasi dinyatakan selesai. " +
              "Silakan istirahat, banyak minum air putih, dan konsumsi makanan bergizi. Hindari aktivitas berat selama 24 jam.");
            toast(`Donor selesai — ${nextCollected}/${targetBags} kantong terpenuhi. Kasus ditutup.`, "success");
          } else {
            await appendHospitalMessage(uid, App.profile.name, donorUid, donor.name, reqId,
              `🎉 Terima kasih telah mendonorkan darah Anda! 1 kantong tercatat (${nextCollected}/${targetBags} kantong). ` +
              "Siaran masih aktif untuk mencari pendonor berikutnya. Silakan istirahat dan banyak minum air putih.");
            toast(`Donor selesai — ${nextCollected}/${targetBags} kantong terkumpul. Siaran tetap aktif.`, "success");
          }
        } else {
          // Cari pendonor lain: keluarkan dari antrean, siaran tetap aktif.
          // Durasi penangguhan mengikuti parameter medis yang gagal (paling lama).
          const reasonText = reasons.join(" ");
          const deferralReason = `Belum lolos pemeriksaan kesehatan pra-donor. ${reasonText} Penangguhan ${deferral.durationText || fmtDeferralDurationText(deferral.hours)}.`;
          await db.ref("checkins/" + donorUid).update({
            status: "NOT_ELIGIBLE", notEligibleAt: now, rejectionReason: reasonText,
            ineligibleUntil: deferral.until || (now + deferral.hours * 3600 * 1000),
            ineligibleDurationText: deferral.durationText,
          });
          await db.ref("donorHistory/" + donorUid).push({
            hospitalId: uid, hospitalName: App.profile.name,
            bloodType: donor.bloodType || "-",
            date: fmtDate(now), arriveTime: fmtTime(now), timestamp: now,
            requestId: reqId || "", status: "GAGAL",
            rejectionReason: reasonText,
            ineligibleUntil: deferral.until || (now + deferral.hours * 3600 * 1000),
            ineligibleDurationText: deferral.durationText,
          });
          await db.ref("Users/" + donorUid).update({
            ...donorDeferralState(deferralReason, now, {
              hours: deferral.hours,
              durationText: deferral.durationText,
            }),
          });
          if (reqId) {
            // Hapus dari antrean broadcast dan kosongkan panel "Pendonor Terpilih".
            // Siaran darurat TIDAK ditutup agar RS dapat memilih pendonor lain.
            await db.ref("applicants/" + reqId + "/" + donorUid).update({
              status: "NOT_ELIGIBLE", notEligibleAt: now, rejectionReason: reasonText,
              ineligibleUntil: deferral.until || (now + deferral.hours * 3600 * 1000),
              ineligibleDurationText: deferral.durationText,
            });
            const refCount = db.ref("emergency_requests/" + reqId + "/donorOnWayCount");
            const cur = (await refCount.once("value")).val() || 0;
            await refCount.set(Math.max(0, cur - 1));
            await db.ref("emergency_requests/" + reqId + "/selectedDonorUid").remove();
          }
          await appendHospitalMessage(uid, App.profile.name, donorUid, donor.name, reqId,
            `🙏 Mohon maaf, hasil pemeriksaan menunjukkan Anda belum dapat mendonorkan darah saat ini. ${reasonText} Anda ditangguhkan selama ${deferral.durationText || fmtDeferralDurationText(deferral.hours)}. Terima kasih atas niat baik Anda.`);
          toast(`Pendonor dikeluarkan dari antrean (penangguhan ${deferral.durationText || fmtDeferralDurationText(deferral.hours)}). Siaran tetap aktif.`, "info");
        }
        navigate(eligible ? (finalBag || !reqId ? "#/hospital" : "#/hospital/applicants/" + reqId) : (reqId ? "#/hospital/applicants/" + reqId : "#/hospital"));
      };

      if (eligible) {
        if (await confirmDialog(
          finalBag ? "Tutup kasus donor?" : "Donor selesai — cari pendonor lain?",
          finalBag
            ? `Pendonor dinyatakan layak. Ini adalah kantong terakhir (${nextCollected}/${targetBags}), sehingga kasus ditutup, riwayat tercatat Berhasil, dan siaran darurat dihentikan.`
            : `Pendonor dinyatakan layak. 1 kantong akan dicatat (${nextCollected}/${targetBags} kantong). Siaran tetap AKTIF dan Anda kembali ke antrean untuk memilih pendonor berikutnya.`,
          finalBag ? "Ya, Tutup Kasus" : "Ya, Cari Pendonor Lain"
        )) doSave();
      } else {
        if (await confirmDialog("Tandai tidak layak?", "Alasan medis:\n" + reasons.join("\n") + `\n\nPenangguhan otomatis: ${deferral.durationText}.\n\nPendonor akan diberitahu dan Anda kembali ke daftar antrean.`, "Ya, Cari Pendonor Lain")) doSave();
      }
    };
  });
});
