// Halaman rumah sakit: dashboard stok, buat siaran darurat, daftar pelamar & persetujuan,
// scan QR pendonor, input checkup, QR penyelesaian.

// ---------------------------------------------------------------- DASHBOARD
registerRoute("hospital", (view) => {
  const page = renderShell(view);
  const uid = App.user.uid;

  // update lokasi RS
  getCurrentPosition().then(pos => {
    db.ref("Users/" + uid).update({ lat: pos.lat, lng: pos.lng, currentLocationLabel: `${App.profile.addressDistrict || ""}, ${App.profile.addressCity || ""}`.replace(/^, /, "") });
  }).catch(() => {});

  page.innerHTML = `
    <section class="hero-mini">
      <h2>${esc(App.profile.name)}</h2>
<<<<<<< HEAD
      <p>Dashboard manajemen siaran darurat &amp; stok darah rumah sakit.</p>
=======
      <p>Dashboard manajemen stok & siaran kebutuhan darah.</p>
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
      <div class="chip-row">
        <span class="chip">🕒 ${esc(App.profile.openTime || "-")} – ${esc(App.profile.closeTime || "-")}</span>
        ${String(App.profile.isVerified).toLowerCase() === "true" ? '<span class="chip chip-ok">✓ Terverifikasi</span>' : '<span class="chip chip-warn">⏳ Menunggu KYC</span>'}
      </div>
    </section>

<<<<<<< HEAD
    <section>
      <div class="section-head">
        <h3>🚨 Emergency Broadcast</h3>
        <a class="btn btn-sm btn-primary" href="#/hospital/create">+ Buat Siaran Darurat</a>
      </div>
=======
    <div class="action-row wrap">
      <a class="btn btn-primary" href="#/hospital/create">🚨 Siarkan Permintaan Darurat</a>
    </div>

    <section>
      <div class="section-head"><h3>🚨 Siaran Darurat Aktif</h3></div>
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
      <div id="my-requests" class="feed"></div>
    </section>

    <section>
<<<<<<< HEAD
      <div class="section-head">
        <h3>📦 Stok Darah &amp; Broadcast Biasa</h3>
        <small class="muted">Atur stok, batas bawah/atas, &amp; kebutuhan donor rutin</small>
      </div>
      <div class="card"><div class="card-inner">
        <div class="stock-legend">
          <span class="badge badge-urgent">⚠️ Kritis (≤ Batas Bawah)</span>
          <span class="badge badge-ok">✓ Normal</span>
          <span class="badge badge-info">📦 Penuh (≥ Batas Atas)</span>
        </div>
        <div class="stock-grid" id="stock-grid"></div>
        <button class="btn btn-primary btn-block" id="save-stock">Simpan Stok &amp; Siaran Biasa</button>
=======
      <div class="section-head"><h3>📦 Stok Darah</h3><small class="muted">Jumlah kantong + batas minimal/maksimal per golongan</small></div>
      <div class="card"><div class="card-inner">
        <div class="stock-grid" id="stock-grid"></div>
        <button class="btn btn-primary" id="save-stock">Simpan Stok</button>
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
      </div></div>
    </section>
  `;

  const stockGrid = page.querySelector("#stock-grid");

<<<<<<< HEAD
  function evalStockState(qty, minVal, maxVal) {
    if (qty <= minVal) return { cls: "stock-low", badge: `<span class="badge badge-urgent">⚠️ Kritis</span>` };
    if (maxVal > 0 && qty >= maxVal) return { cls: "stock-high", badge: `<span class="badge badge-info">📦 Penuh</span>` };
    return { cls: "stock-ok", badge: `<span class="badge badge-ok">✓ Aman</span>` };
  }

  function renderStock(hospUser) {
    const stock = hospUser.stock || {};
    const status = hospUser.stock_status || {};
    const sMin = hospUser.stock_min || {};
    const sMax = hospUser.stock_max || {};
    const avg = hospUser.avgDailyUsage || {};
    stockGrid.innerHTML = BLOOD_TYPES.map(b => {
      const qty = parseInt(stock[b] != null ? stock[b] : 0, 10) || 0;
      const minVal = parseInt(sMin[b] != null ? sMin[b] : Math.max(2, parseInt(avg[b] || "1", 10) * 2), 10);
      const maxVal = parseInt(sMax[b] != null ? sMax[b] : Math.max(20, parseInt(avg[b] || "1", 10) * 10), 10);
      const st = evalStockState(qty, minVal, maxVal);
      return `
      <div class="stock-item ${st.cls}" data-b="${b}">
        <div class="stock-top">
          <span class="blood-pill ${b.replace("+","pos").replace("-","neg")}">${b}</span>
          <span class="stock-badge">${st.badge}</span>
          <label class="switch"><input type="checkbox" data-b="${b}" ${status[b] ? "checked" : ""}><i></i><small>butuh donor</small></label>
        </div>
        <div class="stock-inputs">
          <label><span>Stok</span><input class="input stock-val" data-b="${b}" type="number" min="0" value="${qty}"></label>
          <label><span>Batas Bawah</span><input class="input stock-min" data-b="${b}" type="number" min="0" value="${minVal}"></label>
          <label><span>Batas Atas</span><input class="input stock-max" data-b="${b}" type="number" min="1" value="${maxVal}"></label>
        </div>
      </div>`;
    }).join("");

    stockGrid.querySelectorAll(".stock-item").forEach(item => {
      const b = item.dataset.b;
      const updateLive = () => {
        const q = parseInt(item.querySelector(".stock-val").value || "0", 10) || 0;
        const mn = parseInt(item.querySelector(".stock-min").value || "0", 10) || 0;
        const mx = parseInt(item.querySelector(".stock-max").value || "0", 10) || 0;
        const st = evalStockState(q, mn, mx);
        item.className = `stock-item ${st.cls}`;
        item.querySelector(".stock-badge").innerHTML = st.badge;
      };
      item.querySelectorAll("input[type='number']").forEach(inp => inp.addEventListener("input", updateLive));
    });
  }
  renderStock(App.profile);

  page.querySelector("#save-stock").onclick = async () => {
    const stock = {}, stock_min = {}, stock_max = {}, needs = {};
    let rangeErr = false;
    stockGrid.querySelectorAll(".stock-val").forEach(i => stock[i.dataset.b] = String(Math.max(0, parseInt(i.value || "0", 10) || 0)));
    stockGrid.querySelectorAll(".stock-min").forEach(i => stock_min[i.dataset.b] = Math.max(0, parseInt(i.value || "0", 10) || 0));
    stockGrid.querySelectorAll(".stock-max").forEach(i => stock_max[i.dataset.b] = Math.max(1, parseInt(i.value || "1", 10) || 1));
    stockGrid.querySelectorAll(".switch input").forEach(i => needs[i.dataset.b] = i.checked);
    BLOOD_TYPES.forEach(b => { if (stock_min[b] > stock_max[b]) rangeErr = true; });
    if (rangeErr) return toast("Batas bawah tidak boleh lebih besar dari batas atas", "error");

    const verified = String(App.profile.isVerified).toLowerCase() === "true";
    await db.ref("Users/" + uid).update({ stock, stock_min, stock_max, stock_status: needs });
    // sinkronkan normal_broadcasts
=======
  function renderStock(hospUser) {
    const stock = hospUser.stock || {};
    const status = hospUser.stock_status || {};
    const min = hospUser.stock_min || {};
    const max = hospUser.stock_max || {};
    stockGrid.innerHTML = BLOOD_TYPES.map(b => `
      <div class="stock-item" data-b="${b}">
        <div class="stock-label">
          <span class="blood-pill ${b.replace("+","pos").replace("-","neg")}">${b}</span>
          <div class="stock-range">
            <label>min <input class="input sm" data-min="${b}" type="number" min="0" value="${min[b] != null ? min[b] : 5}"></label>
            <label>maks <input class="input sm" data-max="${b}" type="number" min="1" value="${max[b] != null ? max[b] : 30}"></label>
          </div>
        </div>
        <div class="stock-count">
          <input class="input stock-val" data-b="${b}" type="number" min="0" value="${stock[b] != null ? stock[b] : 0}">
          <label class="switch"><input type="checkbox" data-b="${b}" ${status[b] ? "checked" : ""}><i></i><small>butuh donor</small></label>
        </div>
      </div>`).join("");
    updateStockWarnings();
  }

  function updateStockWarnings() {
    stockGrid.querySelectorAll(".stock-item").forEach(item => {
      const b = item.dataset.b;
      const val = +item.querySelector(".stock-val").value || 0;
      const min = +item.querySelector("[data-min]").value || 0;
      const max = +item.querySelector("[data-max]").value || 1;
      let tag = item.querySelector(".stock-tag");
      if (!tag) { tag = document.createElement("span"); tag.className = "stock-tag"; item.querySelector(".stock-count").appendChild(tag); }
      if (val < min) { tag.textContent = `⚠️ di bawah batas minimal (${min})`; tag.className = "stock-tag low"; item.classList.add("warn-low"); item.classList.remove("warn-high"); }
      else if (val >= max) { tag.textContent = `⛔ sudah penuh (maks ${max})`; tag.className = "stock-tag high"; item.classList.add("warn-high"); item.classList.remove("warn-low"); }
      else { tag.textContent = `✓ aman`; tag.className = "stock-tag ok"; item.classList.remove("warn-low", "warn-high"); }
    });
  }
  stockGrid.addEventListener("input", updateStockWarnings);

  renderStock(App.profile);

  page.querySelector("#save-stock").onclick = async () => {
    const stock = {}, needs = {}, mins = {}, maxs = {};
    stockGrid.querySelectorAll(".stock-val").forEach(i => stock[i.dataset.b] = String(i.value));
    stockGrid.querySelectorAll(".switch input").forEach(i => needs[i.dataset.b] = i.checked);
    stockGrid.querySelectorAll("[data-min]").forEach(i => mins[i.dataset.b] = +i.value || 0);
    stockGrid.querySelectorAll("[data-max]").forEach(i => maxs[i.dataset.b] = +i.value || 1);
    const verified = String(App.profile.isVerified).toLowerCase() === "true";
    await db.ref("Users/" + uid).update({ stock, stock_status: needs, stock_min: mins, stock_max: maxs });
    // sinkronkan normal_broadcasts — tandai golongan di bawah batas minimal otomatis
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
    const anyNeed = Object.values(needs).some(v => v);
    if (verified && anyNeed) {
      await db.ref("normal_broadcasts/" + uid).set({
        status: "ACTIVE", hospitalId: uid, hospitalName: App.profile.name,
        locationLabel: `${App.profile.addressDistrict || ""}, ${App.profile.addressCity || ""}`.replace(/^, /, ""),
<<<<<<< HEAD
        needs, lat: App.profile.lat || 0, lng: App.profile.lng || 0, updatedAt: Date.now(),
=======
        needs,
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
      });
      toast("Stok tersimpan & siaran rutin diperbarui", "success");
    } else {
      await db.ref("normal_broadcasts/" + uid).remove();
      toast("Stok tersimpan" + (!verified ? " (siaran rutin butuh akun terverifikasi)" : ""), "success");
    }
<<<<<<< HEAD
    App.profile = { ...App.profile, stock, stock_min, stock_max, stock_status: needs };
    renderStock(App.profile);
=======
    renderStock({ ...App.profile, stock, stock_status: needs, stock_min: mins, stock_max: maxs });
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
  };

  onValue(db.ref("emergency_requests").orderByChild("hospitalId").equalTo(uid), (snap) => {
    const reqs = snap.val() || {};
    const list = Object.entries(reqs).filter(([, r]) => r.status === "ACTIVE" || r.status === "FULFILLED")
      .sort((a, b) => (b[1].timestamp || 0) - (a[1].timestamp || 0));
    page.querySelector("#my-requests").innerHTML = list.length ? list.map(([id, r]) => `
      <div class="req-card ${r.urgency}">
        <div class="req-top">
          <span class="blood-pill ${r.bloodType.replace("+","pos").replace("-","neg")}">${esc(r.bloodType)}</span>
          <span class="bags">${r.bagsNeeded} kantong</span>
        </div>
        <div class="req-main">
          <strong>${esc(r.message || "Permintaan darurat")}</strong>
<<<<<<< HEAD
          <small class="muted">${fmtDate(r.timestamp)} · ${fmtTime(r.timestamp)}</small>
=======
          <small class="muted">${fmtDate(r.timestamp)} · ${fmtTime(r.timestamp)} · pendonor berjalan: ${r.donorOnWayCount || 0}</small>
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
          ${urgencyBadge(r.urgency)} ${statusBadge(r.status)}
        </div>
        ${r.status === "ACTIVE" ? `<a class="btn btn-sm btn-primary" href="#/hospital/applicants/${id}">Kelola Pelamar</a>` : ""}
      </div>`).join("")
      : `<div class="empty">Belum ada siaran aktif.</div>`;
  });
});

<<<<<<< HEAD
=======
// ---------------------------------------------------------------- RIWAYAT DONASI MASUK (RS)
registerRoute("hospital/history", (view) => {
  const page = renderShell(view);
  const myName = App.profile.name;
  page.innerHTML = `
    <div class="section-head"><h3>📜 Riwayat Donasi Masuk</h3><small class="muted">Pendonor yang menyelesaikan donasi di ${esc(myName)}</small></div>
    <div id="h-hist" class="feed"></div>`;

  onValue(db.ref("/"), (snap) => {
    const root = snap.val() || {};
    const checkins = root.checkins || {};
    const donorHistory = root.donorHistory || {};
    const users = root.Users || {};
    const rows = [];
    for (const dUid in donorHistory) {
      for (const [k, h] of Object.entries(donorHistory[dUid])) {
        const donor = users[dUid] || {};
        if (h.hospitalName === myName || (checkins[dUid] && checkins[dUid].hospitalId === App.user.uid)) {
          rows.push({ ...h, donorName: donor.name || h.donorName || dUid.slice(0, 8), donorUid: dUid });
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
          ${r.rejectionReason ? `<p class="req-msg danger">${esc(r.rejectionReason)}</p>` : ""}
        </div>
      </div>`).join("")
      : `<div class="empty">Belum ada donasi selesai yang tercatat atas nama rumah sakit Anda.</div>`;
  });
});

>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
// ---------------------------------------------------------------- BUAT PERMINTAAN
registerRoute("hospital/create", (view) => {
  const page = renderShell(view);
  let selectedBlood = "A+", selectedUrgency = "HIGH";
  const URGENCY = {
    HIGH: { label: "SANGAT URGENT", isEmergency: true, level: 1, desc: "Kebutuhan mendesak, kondisi pasien kritis" },
    MID: { label: "URGENT BIASA", isEmergency: true, level: 2, desc: "Diperlukan dalam 1–2 hari" },
    LOW: { label: "KEBUTUHAN DARAH BIASA", isEmergency: false, level: 3, desc: "Stok menipis, penerimaan rutin" },
  };

  page.innerHTML = `
    <div class="card"><div class="card-inner">
      <h3>🚨 Siarkan Permintaan Darah</h3>
      <form id="cr" class="form">
        <h4 class="form-sub">Golongan darah yang dibutuhkan</h4>
        <div class="blood-select" id="blood-select">
          ${BLOOD_TYPES.map(b => `<button type="button" class="blood-pill big ${b.replace("+","pos").replace("-","neg")}" data-b="${b}">${b}</button>`).join("")}
        </div>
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

  const selBlood = (b) => {
    selectedBlood = b;
    page.querySelectorAll("#blood-select .blood-pill").forEach(el => el.classList.toggle("sel", el.dataset.b === b));
  };
  page.querySelectorAll("#blood-select .blood-pill").forEach(el => el.onclick = () => selBlood(el.dataset.b));
  selBlood(selectedBlood);

  page.querySelector("#bags-minus").onclick = () => { const i = page.querySelector("#bags"); i.value = Math.max(1, +i.value - 1); };
  page.querySelector("#bags-plus").onclick = () => { const i = page.querySelector("#bags"); i.value = Math.min(99, +i.value + 1); };

  const selUrg = (u) => {
    selectedUrgency = u;
    page.querySelectorAll(".urg-btn").forEach(el => el.classList.toggle("sel", el.dataset.u === u));
  };
  page.querySelectorAll(".urg-btn").forEach(el => el.onclick = () => selUrg(el.dataset.u));
  selUrg("HIGH");

  page.querySelector("#cr").onsubmit = async (e) => {
    e.preventDefault();
    const btn = page.querySelector("#cr-send");
    btn.disabled = true; btn.textContent = "Menyiarkan...";
    try {
      const u = URGENCY[selectedUrgency];
      const loc = `${App.profile.addressDistrict || ""}, ${App.profile.addressCity || ""}`.replace(/^, /, "") || "Lokasi Rumah Sakit";
      const reqRef = db.ref("emergency_requests").push();
      const reqId = reqRef.key;
      const now = Date.now();
      await reqRef.set({
        requestId: reqId, hospitalId: App.user.uid, hospitalName: App.profile.name || "Rumah Sakit",
        locationLabel: loc, bloodType: selectedBlood, bagsNeeded: +page.querySelector("#bags").value,
        message: page.querySelector("#cr-msg").value.trim(), timestamp: now, status: "ACTIVE",
        urgency: selectedUrgency, urgencyLabel: u.label, isEmergency: u.isEmergency, urgencyLevel: u.level,
        donorOnWayCount: 0,
      });
      await db.ref("broadcast_notifications/" + reqId).set({
        requestId: reqId, hospitalId: App.user.uid, hospitalName: App.profile.name || "Rumah Sakit",
        bloodType: selectedBlood, bagsNeeded: +page.querySelector("#bags").value,
        urgencyLabel: u.label, message: page.querySelector("#cr-msg").value.trim(), timestamp: now,
      });
      toast(`Siaran Darurat (${u.label}) berhasil dikirim!`, "success");
      navigate("#/hospital/applicants/" + reqId);
    } catch (err) {
      toast("Gagal: " + err.message, "error");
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

  onValue(db.ref("/"), (snap) => {
    const root = snap.val() || {};
    const r = (root.emergency_requests || {})[reqId];
    if (!r) { el.innerHTML = `<div class="card"><div class="card-inner">Siaran tidak ditemukan.</div></div>`; return; }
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
          <small class="muted">📍 ±${(a.distanceKm || 0).toFixed(1)} km · mendaftar ${fmtAgo(a.applyTime)}</small>
          <div class="stage-dots">
            ${steps.map((s, i) => `<i class="${i <= idx ? "on" : ""}" title="${s}"></i>`).join("")}
          </div>
          ${statusBadge(a.status)}
        </div>
        <div class="action-row wrap">
          ${a.status === "PENDING" ? `<button class="btn btn-sm btn-primary" data-approve="${donorUid}" data-name="${esc(a.donorName)}">Pilih Pendonor</button>` : ""}
          <a class="btn btn-sm btn-outline" href="#/chat/${roomIdFor(App.user.uid, donorUid)}">💬 Chat</a>
          ${a.status === "ARRIVED" ? `<a class="btn btn-sm btn-primary" href="#/hospital/checkup/${donorUid}?req=${reqId}">🩺 Checkup</a>` : ""}
        </div>
      </div>`;
    }).join("") : `<div class="empty">Belum ada pendonor yang mendaftar. Siaran aktif menunggu respons pendonor.</div>`;

    // pilih pendonor
    listEl.querySelectorAll("[data-approve]").forEach(btn => btn.onclick = async () => {
      const donorUid = btn.dataset.approve;
      if (!await confirmDialog("Setujui pendonor?", `${btn.dataset.name} akan menerima tiket QR dan diminta menuju ${esc(r.hospitalName)}.`, "Pilih Pendonor")) return;
      await db.ref("applicants/" + reqId + "/" + donorUid + "/status").set("APPROVED");
      await db.ref("emergency_requests/" + reqId + "/selectedDonorUid").set(donorUid);
      // inkremen pendonor berjalan
      const ref = db.ref("emergency_requests/" + reqId + "/donorOnWayCount");
      const cur = (await ref.once("value")).val() || 0;
      ref.set(cur + 1);
      toast(`${btn.dataset.name} disetujui! Kode QR telah dikirim ke pendonor.`, "success");
    });

    // scan pendonor
    el.querySelector("#ap-scan").onclick = () => navigate("#/hospital/scan");

    // batalkan siaran
    el.querySelector("#ap-cancel-broadcast").onclick = async () => {
      if (!await confirmDialog("Batalkan siaran darurat?", "Seluruh pelamar akan diberi status DIBATALKAN dan dicatat di riwayat mereka.", "Ya, Batalkan Siaran")) return;
      const now = Date.now();
      await db.ref("emergency_requests/" + reqId).update({ status: "CANCELLED", cancelledAt: now });
      await db.ref("broadcast_notifications/" + reqId).remove();
      const appsAll = (root.applicants || {})[reqId] || {};
      for (const dUid in appsAll) {
        const a = appsAll[dUid];
        await db.ref("applicants/" + reqId + "/" + dUid + "/status").set("CANCELLED");
        await db.ref("checkins/" + dUid).remove();
        await db.ref("donorHistory/" + dUid).push({
          hospitalName: r.hospitalName, bloodType: a.bloodType || "-",
          date: fmtDate(now), arriveTime: fmtTime(now), timestamp: now,
          requestId: reqId, status: "DIBATALKAN",
          rejectionReason: `Permintaan darah darurat ini telah dibatalkan oleh pihak ${r.hospitalName}.`,
        });
      }
      toast("Emergency broadcast telah dibatalkan.");
      navigate("#/hospital");
    };

    // pelamar terpilih + pelacakan live (ETA OSRM) — listener dilampirkan sekali
    if (!App._trackListener) {
      App._trackListener = true;
      addRouteCleanup(() => { App._trackListener = false; });
      onValue(db.ref("/"), (snap2) => {
        const trackEl = el.querySelector("#ap-selected");
        if (!trackEl) return;
        const root2 = snap2.val() || {};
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
  manual.onchange = () => lookupDonor(manual.value.trim());

  const btn = page.querySelector("#btn-start-scan");
  btn.onclick = () => {
    btn.disabled = true;
    App.qrStop = startQrScanner(page.querySelector("#scan-video"), (data) => {
      const uid = data.trim();
      if (uid.length > 20) {
        if (App.qrStop) App.qrStop();
        lookupDonor(uid);
      }
    }, (err) => { toast("Kamera tidak dapat diakses: " + err.message, "error"); btn.disabled = false; });
  };

  async function lookupDonor(donorUid) {
    const resEl = page.querySelector("#scan-result");
    if (!donorUid) return toast("UID kosong", "error");
    try {
      const root = (await db.ref("/").once("value")).val() || {};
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

// pesan otomatis RS ke chat (plaintext, format sama dengan DonationFlowHelper)
async function appendHospitalMessage(hospitalUid, hospitalName, donorUid, donorName, requestId, text) {
  const chatId = roomIdFor(hospitalUid, donorUid);
  const now = Date.now();
  const updates = { hospitalId: hospitalUid, hospitalName: hospitalName || "", donorId: donorUid, donorName: donorName || "" };
  if (requestId) updates.requestId = requestId;
  updates.lastMessage = text; updates.lastTime = now;
  await db.ref("chats/" + chatId).update(updates);
  await db.ref("chats/" + chatId + "/messages").push({
    senderId: hospitalUid, senderRole: "HOSPITAL", text, timestamp: now, timeStr: fmtTime(now),
  });
}

// ---------------------------------------------------------------- INPUT CHECKUP
registerRoute("hospital/checkup", (view, params, query) => {
  const donorUid = params[0];
  const reqId = (query && query.req) || "";
  const page = renderShell(view);
  const uid = App.user.uid;

  onValue(db.ref("/"), (snap) => {
    const root = snap.val() || {};
    const donor = (root.Users || {})[donorUid];
    const checkin = (root.checkins || {})[donorUid];
    const app = reqId ? ((root.applicants || {})[reqId] || {})[donorUid] : null;
    if (!donor) { page.innerHTML = `<div class="card"><div class="card-inner">Pendonor tidak ditemukan.</div></div>`; return; }
    const st = (app && app.status) || (checkin && checkin.status) || "ARRIVED";

    page.innerHTML = `
      <div class="card"><div class="card-inner">
        <h3>🩺 Checkup Pendonor</h3>
        <p><strong>${esc(donor.name)}</strong> <span class="blood-pill sm ${String(donor.bloodType).replace("+","pos").replace("-","neg")}">${esc(donor.bloodType)}</span> · ${statusBadge(st)}</p>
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
          <button class="btn btn-block btn-lg" id="ck-submit" disabled>Isi Data Checkup Lengkap</button>
        </form>
      </div></div>`;

    const form = page.querySelector("#ck");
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
        navigate("#/hospital/applicants/" + (reqId || ""));
      };

      if (eligible) {
        if (await confirmDialog("Tutup kasus donor?", "Pendonor dinyatakan layak dan proses pengambilan darah akan dimulai.", "Ya, Lanjutkan")) doSave();
      } else {
        if (await confirmDialog("Tandai tidak layak?", "Alasan medis:\n" + reasons.join("\n") + "\n\nPendonor akan diberitahu dan Anda kembali ke daftar antrean.", "Ya, Cari Pendonor Lain")) doSave();
      }
    };
  });
});
