// Halaman pendonor: beranda (feed darurat), detail permintaan, menunggu persetujuan,
// tiket QR, alur check-in/checkup/donor selesai, riwayat, profil, status verifikasi.

// ---------------------------------------------------------------- BERANDA
registerRoute("home", (view) => {
  if (App.profile && App.profile.role !== "DONOR") return navigate(defaultRouteForRole(App.profile.role), true);
  const page = renderShell(view);
  const uid = App.user.uid;

<<<<<<< HEAD
  // Update lokasi live pendonor
  getCurrentPosition().then(pushDonorLocation).catch(() => {});

  page.innerHTML = `
    <section class="hero-mini">
      <h2>Halo, ${esc(App.profile.name.split(" ")[0])} 👋</h2>
      <p>Hubungkan pendonor dengan rumah sakit yang membutuhkan — cepat, aman, terverifikasi.</p>
      <div class="chip-row" id="elig-chips"></div>
=======
  // Update lokasi live pendonor (pengganti LocationTrackingService)
  getCurrentPosition().then(pos => {
    db.ref("available_donors/" + uid).update({
      name: App.profile.name, bloodType: App.profile.bloodType,
      lat: pos.lat, lng: pos.lng, updatedAt: Date.now(),
    });
  }).catch(() => {});

  page.innerHTML = `
    <section class="mobile-hero">
      <div class="mh-top">
        <div class="mh-avatar">${esc(initials(App.profile.name))}</div>
        <div class="mh-greet">
          <small>Selamat datang kembali,</small>
          <strong>${esc(App.profile.name)}</strong>
        </div>
        <span class="blood-pill sm ${String(App.profile.bloodType || "").replace("+","pos").replace("-","neg")}">${esc(App.profile.bloodType || "-")}</span>
      </div>
      <div class="chip-row" id="elig-chips"></div>
      <div class="mh-stats">
        <div class="mh-stat"><small>Total Donor</small><strong id="mh-total">${App.profile.totalDonation || 0}×</strong></div>
        <div class="mh-stat"><small>Donor Terakhir</small><strong>${esc(App.profile.lastDonationDate || "-")}</strong></div>
        <div class="mh-stat"><small>Donor Berjalan</small><strong id="mh-onway">—</strong></div>
      </div>
      <p class="elig-detail" id="elig-detail" style="display:none"></p>
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
    </section>

    <section class="card" id="ongoing-card" style="display:none"></section>

    <section>
      <div class="section-head">
        <h3>🚨 Permintaan Darurat Aktif</h3>
        <span class="muted" id="feed-count"></span>
      </div>
      <div id="feed" class="feed"></div>
    </section>

    <section id="normal-broadcasts"></section>
  `;

  // Kelayakan + chip status
  const refreshChips = (users, donorHistory) => {
    const e = DonorEligibility.evaluate(users, donorHistory, uid);
<<<<<<< HEAD
    document.getElementById("elig-chips").innerHTML = `
      <span class="chip ${e.eligible ? "chip-ok" : "chip-danger"}">${e.eligible ? "✓ " : "✕ "}${esc(e.badge)}</span>
      <span class="chip">🩸 ${esc(App.profile.bloodType || "-")}</span>
      <span class="chip">Total donor: ${App.profile.totalDonation || 0}×</span>
      <span class="chip">Terakhir: ${esc(App.profile.lastDonationDate || "-")}</span>
      ${String(App.profile.isVerified).toLowerCase() === "true" ? '<span class="chip chip-ok">✓ Terverifikasi KYC</span>' : `<span class="chip chip-warn">⏳ Menunggu KYC</span>`}
    `;
=======
    const verified = String(App.profile.isVerified).toLowerCase() === "true";
    document.getElementById("elig-chips").innerHTML = `
      <span class="chip ${e.eligible ? "chip-ok" : "chip-danger"}">${e.eligible ? "✓ " : "✕ "}${esc(e.badge)}</span>
      ${verified ? '<span class="chip chip-ok">✓ Terverifikasi KYC</span>' : `<span class="chip chip-warn">⏳ Menunggu KYC</span>`}
    `;
    const detail = document.getElementById("elig-detail");
    if (!e.eligible) { detail.style.display = ""; detail.textContent = e.reason; }
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
    return e;
  };

  const feedEl = page.querySelector("#feed");
  const bloodType = App.profile.bloodType;

  const rootRef = db.ref("/");
  onValue(rootRef, (snap) => {
    const root = snap.val() || {};
    const elig = refreshChips(root.Users || {}, root.donorHistory || {});

    // Ongoing donation (aplikasi aktif pendonor)
<<<<<<< HEAD
    let ongoing = null, ongoingReqId = null;
    const applicants = root.applicants || {};
    for (const reqId in applicants) {
      const a = applicants[reqId][uid];
      if (a && ["PENDING", "APPROVED", "ARRIVED", "DONATING"].includes(a.status)) {
        ongoing = a; ongoingReqId = reqId; break;
      }
    }
=======
    let ongoing = null, ongoingReqId = null, onWayTotal = 0;
    const applicants = root.applicants || {};
    const reqs = root.emergency_requests || {};
    for (const reqId in applicants) {
      for (const dUid in applicants[reqId]) {
        const a = applicants[reqId][dUid];
        if (dUid === uid && ["PENDING", "APPROVED", "ARRIVED", "DONATING"].includes(a.status)) {
          ongoing = a; ongoingReqId = reqId; break;
        }
      }
    }
    for (const rId in reqs) onWayTotal += reqs[rId].donorOnWayCount || 0;
    const onwayEl = document.getElementById("mh-onway");
    if (onwayEl) onwayEl.textContent = onWayTotal;
    const totalEl = document.getElementById("mh-total");
    if (totalEl && App.profile.totalDonation != null) totalEl.textContent = App.profile.totalDonation + "×";

>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
    const oc = page.querySelector("#ongoing-card");
    if (ongoing && ongoingReqId) {
      oc.style.display = "";
      oc.innerHTML = `
        <div class="card-inner ongoing">
          <div class="ongoing-head">
            <div>
              <small>Proses donasi berjalan</small>
              <h4>${esc(ongoing.hospitalName || "Rumah Sakit")}</h4>
            </div>
            ${statusBadge(ongoing.status)}
          </div>
          ${ongoing.status === "PENDING" ? `<p class="muted">Menunggu persetujuan rumah sakit…</p>` : ""}
          ${ongoing.status === "APPROVED" ? `<a class="btn btn-primary" href="#/ticket/${ongoingReqId}">Lihat Tiket QR</a>` : ""}
          ${ongoing.status === "ARRIVED" || ongoing.status === "DONATING" ? `<a class="btn btn-primary" href="#/checkin">Lanjut Proses Donor</a>` : ""}
        </div>`;
    } else oc.style.display = "none";

    // Feed darurat
<<<<<<< HEAD
    const reqs = root.emergency_requests || {};
    const list = Object.entries(reqs)
      .filter(([id, r]) => r.status === "ACTIVE" && BloodCompatibility.canDonateTo(bloodType, r.bloodType))
      .sort((a, b) => (a[1].urgencyLevel || 3) - (b[1].urgencyLevel || 3) || (b[1].timestamp || 0) - (a[1].timestamp || 0));
    page.querySelector("#feed-count").textContent = list.length ? `${list.length} permintaan cocok dengan golongan Anda` : "";
=======
    const list = Object.entries(reqs)
      .filter(([id, r]) => r.status === "ACTIVE" && BloodCompatibility.canDonateTo(bloodType, r.bloodType))
      .sort((a, b) => (a[1].urgencyLevel || 3) - (b[1].urgencyLevel || 3) || (b[1].timestamp || 0) - (a[1].timestamp || 0));
    page.querySelector("#feed-count").textContent = list.length ? `${list.length} cocok dengan golongan Anda` : "";
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
    feedEl.innerHTML = list.length ? list.map(([id, r]) => `
      <a class="req-card ${r.urgency}" href="#/request/${id}">
        <div class="req-top">
          <span class="blood-pill ${r.bloodType.replace("+", "pos").replace("-", "neg")}">${esc(r.bloodType)}</span>
          <span class="bags">${r.bagsNeeded} kantong</span>
        </div>
        <div class="req-main">
          <strong>${esc(r.hospitalName)}</strong>
          <small>${esc(r.locationLabel || "")}</small>
          ${urgencyBadge(r.urgency)}
          ${r.message ? `<p class="req-msg">${esc(r.message)}</p>` : ""}
        </div>
        <div class="req-foot">
          <small>Dibuat ${fmtAgo(r.timestamp)}</small>
          <span class="btn btn-sm btn-outline">Lihat Detail & Bersedia Donor</span>
        </div>
      </a>`).join("")
      : `<div class="empty">🌾 Belum ada permintaan darurat yang cocok dengan golongan darah Anda. Coba lagi nanti.</div>`;

<<<<<<< HEAD
    // Siaran biasa (normal_broadcasts) — interaktif: detail, chat RS, & rute ke RS
=======
    // Siaran biasa (normal_broadcasts) — bisa diklik: rute & chat
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
    const nb = root.normal_broadcasts || {};
    const nbEl = page.querySelector("#normal-broadcasts");
    const nbList = Object.entries(nb).filter(([, b]) => b.status === "ACTIVE");
    nbEl.innerHTML = nbList.length ? `
      <section>
<<<<<<< HEAD
        <div class="section-head"><h3>🏥 Butuh Stok Darah Rutin</h3><small class="muted">${nbList.length} RS aktif</small></div>
        <div class="grid2-cards">
          ${nbList.map(([id, b]) => {
            const hospId = b.hospitalId || id;
            const needed = BLOOD_TYPES.filter(t => (b.needs || {})[t]);
            const match = BloodCompatibility.hospitalNeedsDonor(bloodType, needed);
            const chatRoom = roomIdFor(uid, hospId);
            return `<div class="card nb-card ${match ? "match" : ""}" data-nb-hosp="${esc(hospId)}">
              <div class="card-inner">
                <div class="nb-head">
                  <div>
                    <strong>${esc(b.hospitalName)}</strong>
                    <small class="muted">${esc(b.locationLabel || "")}</small>
                  </div>
                  ${match ? '<span class="badge badge-ok">Cocok</span>' : '<span class="badge badge-low">Info</span>'}
                </div>
                <div class="chip-row">${needed.map(t => `<span class="blood-pill sm ${t.replace("+","pos").replace("-","neg")}">${t}</span>`).join("")}</div>
                <div class="action-row wrap nb-actions">
                  <a class="btn btn-sm btn-primary" href="#/chat/${chatRoom}">💬 Chat RS</a>
                  <a class="btn btn-sm btn-outline" href="#/map?hospital=${hospId}">🗺️ Rute</a>
                  <button type="button" class="btn btn-sm btn-ghost nb-detail-btn" data-hosp="${esc(hospId)}" data-nb="${esc(id)}">Detail</button>
=======
        <div class="section-head"><h3>🏥 Butuh Stok Darah Rutin</h3></div>
        <div class="grid2-cards">
          ${nbList.map(([id, b]) => {
            const needed = BLOOD_TYPES.filter(t => (b.needs || {})[t]);
            const match = BloodCompatibility.hospitalNeedsDonor(bloodType, needed);
            return `<div class="card nb-card ${match ? "match" : ""}">
              <div class="card-inner">
                <strong>${esc(b.hospitalName)}</strong>
                <small class="muted">${esc(b.locationLabel || "")}</small>
                <div class="chip-row">${needed.map(t => `<span class="blood-pill sm ${t.replace("+","pos").replace("-","neg")}">${t}</span>`).join("")}</div>
                ${match ? '<span class="badge badge-ok">Golongan Anda cocok</span>' : '<span class="muted">Golongan Anda belum dibutuhkan</span>'}
                <div class="action-row">
                  <a class="btn btn-sm btn-outline" href="#/map?hospital=${esc(b.hospitalId || id)}">🗺️ Rute ke RS</a>
                  <a class="btn btn-sm btn-outline" href="#/chat/${roomIdFor(uid, b.hospitalId || id)}">💬 Chat RS</a>
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
                </div>
              </div>
            </div>`;
          }).join("")}
        </div>
      </section>` : "";
<<<<<<< HEAD

    nbEl.querySelectorAll(".nb-card").forEach(card => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("a") || (e.target.closest("button") && !e.target.closest(".nb-detail-btn"))) return;
        const hospId = card.dataset.nbHosp;
        const b = nb[hospId] || nbList.find(([id, item]) => (item.hospitalId || id) === hospId)?.[1];
        const hosp = (root.Users || {})[hospId] || {};
        if (!b) return;
        const needed = BLOOD_TYPES.filter(t => (b.needs || {})[t]);
        const stock = hosp.stock || {};
        const addr = [hosp.addressStreet, hosp.addressDistrict, hosp.addressCity, hosp.addressProvince].filter(Boolean).join(", ");
        const bodyDiv = document.createElement("div");
        bodyDiv.innerHTML = `
          <p><strong>${esc(b.hospitalName || hosp.name || "Rumah Sakit")}</strong></p>
          <p class="muted">${esc(addr || b.locationLabel || "-")}</p>
          ${hosp.openTime ? `<p class="small">🕒 Jam Operasional: <strong>${esc(hosp.openTime)} – ${esc(hosp.closeTime || "-")}</strong></p>` : ""}
          <p class="small"><strong>Golongan darah dibutuhkan:</strong></p>
          <div class="chip-row">${needed.map(t => `<span class="blood-pill sm">${t} (${stock[t] || 0} ktg)</span>`).join("") || '<span class="muted">-</span>'}</div>
        `;
        modal({
          title: "🏥 Kebutuhan Stok Darah Rutin",
          body: bodyDiv,
          actions: [
            { label: "Tutup", value: null },
            { label: "🗺️ Rute ke RS", onClick: (close) => { close(); navigate(`#/map?hospital=${hospId}`); } },
            { label: "💬 Chat RS", primary: true, onClick: (close) => { close(); navigate(`#/chat/${roomIdFor(uid, hospId)}`); } }
          ]
        });
      });
    });
=======
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
  }, () => toast("Gagal memuat data", "error"));
});

// ---------------------------------------------------------------- DETAIL PERMINTAAN
registerRoute("request", (view, params) => {
  const reqId = params[0];
  const uid = App.user.uid;
  const page = renderShell(view);
  page.innerHTML = `<div id="rd" class="card"><div class="card-inner loading">Memuat…</div></div>`;

  const reqRef = db.ref("emergency_requests/" + reqId);
  onValue(reqRef, (snap) => {
    const r = snap.val();
    const el = page.querySelector("#rd");
    if (!r) { el.innerHTML = `<div class="card-inner">Permintaan tidak ditemukan.</div>`; return; }
    const appliedRef = db.ref("applicants/" + reqId + "/" + uid);
    appliedRef.once("value").then(s => {
      const mine = s.val();
      el.innerHTML = `
        <div class="card-inner detail">
          <div class="detail-head">
            <div>
              ${urgencyBadge(r.urgency)}
              <h3>${esc(r.hospitalName)}</h3>
              <small class="muted">${esc(r.locationLabel || "")}</small>
            </div>
            <div class="blood-pill big ${r.bloodType.replace("+","pos").replace("-","neg")}">${esc(r.bloodType)}</div>
          </div>
          <div class="stat-row">
            <div class="stat"><small>Kebutuhan</small><strong>${r.bagsNeeded} kantong</strong></div>
            <div class="stat"><small>Berjalan</small><strong id="rd-timer">—</strong></div>
            <div class="stat"><small>Pendonor berjalan</small><strong id="rd-onway">—</strong></div>
          </div>
          ${r.message ? `<blockquote class="note">${esc(r.message)}</blockquote>` : ""}
          <div id="rd-action"></div>
        </div>`;
      const timerInt = setInterval(() => {
        const t = document.getElementById("rd-timer");
        if (t && r.timestamp) t.textContent = fmtElapsed(r.timestamp);
      }, 1000);
      addRouteCleanup(() => clearInterval(timerInt));

      db.ref("emergency_requests/" + reqId + "/donorOnWayCount").once("value").then(s2 => {
        const t = document.getElementById("rd-onway");
        if (t) t.textContent = (s2.val() || 0) + " sedang menuju RS";
      });

      const actionEl = el.querySelector("#rd-action");
      if (mine) {
        actionEl.innerHTML = `<p></p><div class="action-row">
          <span class="badge badge-info">Anda sudah mendaftar</span>
          <a class="btn btn-primary" href="${mine.status === "APPROVED" ? `#/ticket/${reqId}` : `#/waiting/${reqId}`}">Buka Status Donasi</a>
        </div>`;
      } else if (r.status !== "ACTIVE") {
        actionEl.innerHTML = `<div class="empty">Permintaan ini sudah ${esc(r.status)}.</div>`;
      } else {
        actionEl.innerHTML = `<button class="btn btn-primary btn-block btn-lg" id="btn-apply">🩸 Saya Bersedia Donor</button>`;
        actionEl.querySelector("#btn-apply").onclick = () => applyToRequest(reqId, r);
      }
    });
  });
});

async function applyToRequest(reqId, r) {
  const uid = App.user.uid;
  const btn = document.getElementById("btn-apply");
  btn.disabled = true; btn.textContent = "Mendaftarkan…";
  try {
    const root = (await db.ref("/").once("value")).val() || {};
    const me = root.Users[uid] || {};
    const av = (root.available_donors || {})[uid] || {};
    let distKm = 0;
    const h = (root.Users || {})[r.hospitalId] || {};
    if (av.lat && h.lat && h.lat !== 0) distKm = haversineKm(av.lat, av.lng, h.lat, h.lng);
    await db.ref("applicants/" + reqId + "/" + uid).set({
      donorUid: uid,
      donorName: me.name || "Pendonor",
      bloodType: me.bloodType || r.bloodType,
      totalDonation: me.totalDonation || 0,
      lastDonationDate: me.lastDonationDate || "Belum pernah donor",
      height: me.height || "-",
      weight: me.weight || "-",
      distanceKm: distKm,
      hospitalName: r.hospitalName,
      requestId: reqId,
      applyTime: Date.now(),
      status: "PENDING",
    });
    toast("Pendaftaran kesediaan terkirim! Menunggu persetujuan RS.", "success");
    navigate("#/waiting/" + reqId);
  } catch (e) {
    toast("Gagal: " + e.message, "error");
    btn.disabled = false; btn.textContent = "🩸 Saya Bersedia Donor";
  }
}

// ---------------------------------------------------------------- MENUNGGU PERSETUJUAN
registerRoute("waiting", (view, params) => {
  const reqId = params[0], uid = App.user.uid;
  const page = renderShell(view);
  page.innerHTML = `<div class="card"><div class="card-inner center waiting-box">
    <div class="pulse-ring"><span>🩸</span></div>
    <h3>Menunggu Persetujuan</h3>
    <p class="muted" id="w-hosp"></p>
    <p class="muted" id="w-status"></p>
  </div></div>`;

  onValue(db.ref("applicants/" + reqId + "/" + uid), (snap) => {
    const a = snap.val();
    if (!a) { toast("Pendaftaran Anda tidak lagi aktif", "error"); return navigate("#/home"); }
    page.querySelector("#w-hosp").textContent = a.hospitalName || "Rumah Sakit";
    page.querySelector("#w-status").innerHTML = statusBadge(a.status);
    if (a.status === "APPROVED") { toast("Anda disetujui! Tiket QR telah diterbitkan.", "success"); navigate("#/ticket/" + reqId); }
    if (a.status === "REJECTED" || a.status === "CANCELLED") { toast("Pendaftaran ditutup.", "error"); navigate("#/home"); }
  });
});

// ---------------------------------------------------------------- TIKET QR
registerRoute("ticket", (view, params) => {
  const reqId = params[0], uid = App.user.uid;
  const page = renderShell(view);
  page.innerHTML = `<div id="tk"></div>`;
  const el = page.querySelector("#tk");

  onValue(db.ref("applicants/" + reqId + "/" + uid), (snap) => {
    const a = snap.val();
    if (!a || (a.status !== "APPROVED" && a.status !== "ARRIVED" && a.status !== "DONATING")) {
      el.innerHTML = `<div class="card"><div class="card-inner">Tiket tidak aktif. <a href="#/home">Kembali ke beranda</a></div></div>`;
      return;
    }
    el.innerHTML = `
    <div class="card ticket">
      <div class="card-inner">
        <div class="ticket-head">
          <div>
            <small>Tiket Donor · ${a.status === "APPROVED" ? "Menuju RS" : "Sudah tiba"}</small>
            <h3>${esc(a.hospitalName || "Rumah Sakit")}</h3>
          </div>
          <span class="session-id">DNR-${uid.slice(0, 7).toUpperCase()}</span>
        </div>
        <div class="ticket-qr" id="qr"></div>
        <p class="muted center tap-copy" id="uid-line" title="Ketuk untuk salin">UID: ${uid} (ketuk salin)</p>
        <p class="muted center">Dikonfirmasi · ${fmtTime(a.applyTime || Date.now())}</p>
        <div class="action-row wrap">
          <a class="btn btn-outline" href="#/map?hospital=${(a.requestId && a.hospitalId) || ""}" id="tk-route">🗺️ Rute ke RS</a>
          <a class="btn btn-outline" id="tk-chat" href="#/chat">💬 Chat RS</a>
          <button class="btn btn-danger" id="tk-cancel">Batalkan Kehadiran</button>
        </div>
        <div id="tk-stage"></div>
      </div>
    </div>`;

    renderQR(el.querySelector("#qr"), uid, 220);
    el.querySelector("#uid-line").onclick = () => {
      navigator.clipboard.writeText(uid).then(() => toast("UID pendonor disalin!"));
    };

    // rute & chat
    db.ref("emergency_requests/" + reqId).once("value").then(s => {
      const r = s.val();
      if (r && r.hospitalId) {
        el.querySelector("#tk-route").href = `#/map?hospital=${r.hospitalId}`;
        el.querySelector("#tk-chat").href = `#/chat/${roomIdFor(uid, r.hospitalId)}`;
      }
    });

    el.querySelector("#tk-cancel").onclick = async () => {
      if (!await confirmDialog("Batalkan Kehadiran?", "Apakah Anda yakin ingin membatalkan kehadiran? RS akan diberi tahu bahwa Anda tidak bisa hadir.", "Ya, Batalkan")) return;
      const now = Date.now();
      await db.ref("donorHistory/" + uid).push({
        hospitalName: a.hospitalName || "Rumah Sakit",
        bloodType: a.bloodType || "-",
        date: fmtDate(now), arriveTime: fmtTime(now), timestamp: now,
        requestId: reqId, status: "DIBATALKAN",
        rejectionReason: "Kehadiran dibatalkan oleh pendonor sebelum proses donor berlangsung.",
      });
      await db.ref("checkins/" + uid).remove();
      await db.ref("applicants/" + reqId + "/" + uid).remove();
      // dekremen donorOnWayCount
      const ref = db.ref("emergency_requests/" + reqId + "/donorOnWayCount");
      const cur = (await ref.once("value")).val() || 0;
      ref.set(Math.max(0, cur - 1));
      toast("Kehadiran dibatalkan & dicatat di riwayat. RS telah diberi tahu.");
      navigate("#/home");
    };

    // stage live — dirender ulang tiap snapshot applicants (satu listener saja)
    const stageEl = el.querySelector("#tk-stage");
    if (a.status === "ARRIVED") stageEl.innerHTML = `<div class="banner ok">✅ Kedatangan dikonfirmasi RS. Silakan menuju ruang pemeriksaan. <a href="#/checkin">Buka halaman proses donor</a></div>`;
    else if (a.status === "DONATING") stageEl.innerHTML = `<div class="banner info">🩸 Proses donor berlangsung. Setelah selesai, <a href="#/checkin">scan QR rumah sakit</a> untuk menutup sesi.</div>`;
    else stageEl.innerHTML = "";
  });
});

// ---------------------------------------------------------------- CHECK-IN / PROSES DONOR PENDONOR
registerRoute("checkin", (view) => {
  const uid = App.user.uid;
  const page = renderShell(view);
  page.innerHTML = `<div id="ci"></div>`;
  const el = page.querySelector("#ci");

  function renderStage(checkin, applicant, reqId) {
    const st = (applicant && applicant.status) || (checkin && checkin.status);
    const hospitalName = (applicant && applicant.hospitalName) || (checkin && checkin.hospitalName) || "Rumah Sakit";
    const steps = [
      { key: "ARRIVED", label: "Kedatangan terverifikasi" },
      { key: "DONATING", label: "Pemeriksaan lolos · proses donor" },
      { key: "COMPLETED", label: "Donasi selesai" },
    ];
    const idx = st === "ARRIVED" ? 0 : st === "DONATING" ? 1 : st === "COMPLETED" ? 2 : -1;
    el.innerHTML = `
      <div class="card"><div class="card-inner">
        <h3>Proses Donor · ${esc(hospitalName)}</h3>
        ${st === "NOT_ELIGIBLE" ? `<div class="banner danger">✕ Maaf, Anda belum memenuhi syarat medis donor.<br><small>${esc((checkin && checkin.rejectionReason) || "Silakan coba kembali setelah kondisi membaik.")}</small></div><a class="btn btn-outline" href="#/history">Lihat riwayat</a>` : ""}
        ${st === "COMPLETED" ? `<div class="banner ok">🎉 Terima kasih! Donasi Anda berhasil tercatat.</div><a class="btn btn-primary" href="#/result/${reqId || ""}">Lihat Hasil Donasi</a>` : ""}
        ${st === "ARRIVED" || st === "DONATING" ? `
          <ol class="stage-list">
            ${steps.map((s, i) => `<li class="${i <= idx ? "done" : ""}"><i>${i <= idx ? "✓" : i + 1}</i>${s.label}</li>`).join("")}
          </ol>
          ${st === "DONATING" ? `
            <div class="qr-scan-box">
              <h4>📷 Scan QR Rumah Sakit</h4>
              <p class="muted">Setelah selesai mendonor, scan QR yang ditampilkan petugas RS untuk menutup sesi donasi.</p>
              <video id="scan-video" class="scan-video" muted></video>
              <div class="action-row">
                <button class="btn btn-primary" id="btn-start-scan">Mulai Scan</button>
                <input class="input" id="manual-qr" placeholder="atau tempel kode BDAPP_HOSPITAL_COMPLETE:...">
              </div>
              <p class="hint">Kode dapat juga diketik manual bila kamera tidak tersedia.</p>
            </div>` : ""}
        ` : ""}
      </div></div>`;

    const manual = el.querySelector("#manual-qr");
    if (manual) manual.onchange = () => handleHospitalQr(manual.value.trim());

    const startBtn = el.querySelector("#btn-start-scan");
    if (startBtn) startBtn.onclick = () => {
      const video = el.querySelector("#scan-video");
      startBtn.disabled = true;
      App.qrStop = startQrScanner(video, (data) => {
        if (data.startsWith(HOSPITAL_QR_PREFIX)) {
          if (App.qrStop) App.qrStop();
          handleHospitalQr(data);
        }
      }, (err) => {
        toast("Kamera tidak dapat diakses: " + err.message + ". Gunakan input manual.", "error");
        startBtn.disabled = false;
      });
    };
  }

  async function handleHospitalQr(qrContent) {
    const hospitalUid = qrContent.startsWith(HOSPITAL_QR_PREFIX)
      ? qrContent.slice(HOSPITAL_QR_PREFIX.length).trim() : null;
    if (!hospitalUid) return toast("QR tidak valid", "error");
    try {
      // cari applicant aktif donor
      const root = (await db.ref("/").once("value")).val() || {};
      const applicants = root.applicants || {};
      let myReqId = null, myApp = null;
      for (const reqId in applicants) {
        const a = applicants[reqId][uid];
        if (a && ["ARRIVED", "DONATING"].includes(a.status) && root.emergency_requests[reqId]?.hospitalId === hospitalUid) {
          myReqId = reqId; myApp = a; break;
        }
      }
      const checkin = (root.checkins || {})[uid];
      const hospital = (root.Users || {})[hospitalUid] || {};
      const bloodType = (myApp && myApp.bloodType) || App.profile.bloodType || "—";
      const arriveTime = (checkin && checkin.arriveTime) || fmtTime(Date.now());

      const now = Date.now();
      const today = fmtDate(now);

      // 1. status applicant & checkin → COMPLETED
      if (myReqId) {
        await db.ref("applicants/" + myReqId + "/" + uid + "/status").set("COMPLETED");
        await db.ref("applicants/" + myReqId + "/" + uid + "/completedAt").set(now);
        const ref = db.ref("emergency_requests/" + myReqId + "/donorOnWayCount");
        const cur = (await ref.once("value")).val() || 0;
        ref.set(Math.max(0, cur - 1));
        // bagsNeeded-1; jika 0 → FULFILLED
        const bagsRef = db.ref("emergency_requests/" + myReqId + "/bagsNeeded");
        const bags = Math.max(((await bagsRef.once("value")).val() || 1) - 1, 0);
        await bagsRef.set(bags);
        if (bags <= 0) await db.ref("emergency_requests/" + myReqId + "/status").set("FULFILLED");
      }
      await db.ref("checkins/" + uid).update({ status: "COMPLETED", completedAt: now });

      // 2. donorHistory BERHASIL
      await db.ref("donorHistory/" + uid).push({
        hospitalName: hospital.name || "Rumah Sakit", bloodType,
        date: today, arriveTime, requestId: myReqId || "", timestamp: now,
      });

      // 3. totalDonation+1 & lastDonationDate
      const curTotal = App.profile.totalDonation || 0;
      await db.ref("Users/" + uid).update({ totalDonation: curTotal + 1, lastDonationDate: today });

      toast("Donasi selesai! Riwayat tercatat otomatis.", "success");
      navigate("#/result/" + (myReqId || ""));
    } catch (e) { toast("Gagal menyelesaikan donasi: " + e.message, "error"); }
  }

  // pantau applicant aktif + checkins
  onValue(db.ref("/"), (snap) => {
    const root = snap.val() || {};
    const applicants = root.applicants || {};
    let reqId = null, app = null;
    for (const r in applicants) {
      const a = applicants[r][uid];
      if (a && ["APPROVED", "ARRIVED", "DONATING", "NOT_ELIGIBLE", "COMPLETED"].includes(a.status)) { reqId = r; app = a; break; }
    }
    const checkin = (root.checkins || {})[uid];
    if (!app && !checkin) {
      el.innerHTML = `<div class="card"><div class="card-inner center">
        <h3>Tidak ada sesi donor aktif</h3>
        <p class="muted">Status donor Anda akan tampil di sini setelah RS menyetujui kesediaan Anda.</p>
        <a class="btn btn-primary" href="#/home">Kembali ke Beranda</a>
      </div></div>`;
      return;
    }
    renderStage(checkin, app, reqId);
  });
});

// ---------------------------------------------------------------- HASIL DONASI
registerRoute("result", (view, params) => {
  const reqId = params[0];
  const page = renderShell(view);
  const uid = App.user.uid;
  onValue(db.ref("/"), (snap) => {
    const root = snap.val() || {};
    const users = root.Users || {};
    const hist = (root.donorHistory || {})[uid] || {};
    const entries = Object.values(hist).filter(h => !reqId || h.requestId === reqId);
    const latest = entries.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))[0];
    const success = latest && !latest.status;
    page.innerHTML = `
      <div class="card certificate">
        <div class="card-inner center">
          <div class="cert-icon">${success ? "🎉" : "ℹ️"}</div>
          <h2>${success ? "Terima Kasih, Pahlawan!" : "Sesi Donasi Ditutup"}</h2>
          <p class="muted">${success ? "Donasi darah Anda berhasil dan telah tercatat." : (latest && latest.rejectionReason ? esc(latest.rejectionReason) : "")}</p>
          ${latest ? `
          <div class="cert-grid">
            <div><small>Rumah Sakit</small><strong>${esc(latest.hospitalName || "-")}</strong></div>
            <div><small>Tanggal</small><strong>${esc(latest.date || "-")}</strong></div>
            <div><small>Jam Kedatangan</small><strong>${esc(latest.arriveTime || "-")}</strong></div>
            <div><small>Golongan</small><strong>${esc(latest.bloodType || "-")}</strong></div>
          </div>` : ""}
          <div class="action-row center">
            <a class="btn btn-primary" href="#/history">Lihat Riwayat</a>
            <a class="btn btn-outline" href="#/home">Beranda</a>
          </div>
          <p class="cert-quote">🩸 Setiap tetes darah yang Anda donorkan bisa menyelamatkan nyawa seseorang. 🩸</p>
        </div>
      </div>`;
  });
});

<<<<<<< HEAD
// ---------------------------------------------------------------- RIWAYAT & PROFIL TERPADU
registerRoute("history", (view) => renderProfileView(view, { focusHistory: true }));
registerRoute("profile", (view) => renderProfileView(view, { focusHistory: false }));

function renderProfileView(view, { focusHistory = false } = {}) {
  const uid = App.user.uid;
  const page = renderShell(view);
  const p = App.profile || {};
  const role = p.role || "DONOR";

  const kycBadge = role === "ADMIN"
    ? '<span class="badge badge-ok">🛡️ ADMIN TERVERIFIKASI</span>'
    : String(p.isVerified).toLowerCase() === "true"
      ? '<span class="badge badge-ok">✓ LULUS VERIFIKASI KYC</span>'
      : String(p.isVerified).toLowerCase() === "rejected"
        ? '<span class="badge badge-urgent">✕ KYC DITOLAK</span>'
        : '<span class="badge badge-mid">⏳ Menunggu verifikasi KYC</span>';

  const fields = role === "HOSPITAL"
    ? [
        ["Nama RS / PMI", p.name],
        ["Telepon", p.phone],
        ["Jam Operasional", `${p.openTime || "-"} – ${p.closeTime || "-"}`],
        ["Alamat", [p.addressStreet, p.addressRt || p.addressRw ? `RT ${p.addressRt || "-"}/RW ${p.addressRw || "-"}` : "", p.addressVillage, p.addressDistrict, p.addressCity, p.addressProvince, p.addressPostal].filter(Boolean).join(", ")],
        ["No. Izin", p.licenseNumber || "-"],
        ["Pemakaian Harian", p.avgDailyUsage ? BLOOD_TYPES.map(b => `${b}:${p.avgDailyUsage[b] || 1}`).join(" · ") : "-"],
      ]
    : role === "ADMIN"
      ? [
          ["Nomor HP", p.phone || "-"],
          ["Golongan Darah", p.bloodType || "Belum diatur"],
          ["Email", p.email || ADMIN_EMAIL],
          ["Alamat", [p.addressStreet, p.addressRt || p.addressRw ? `RT ${p.addressRt || "-"}/RW ${p.addressRw || "-"}` : "", p.addressVillage, p.addressDistrict, p.addressCity, p.addressProvince, p.addressPostal].filter(Boolean).join(", ") || "Belum diatur"],
        ]
      : [
          ["Nama", p.name],
          ["Telepon", p.phone],
          ["Golongan Darah", p.bloodType],
          ["TTL", `${p.birthPlace || "-"}, ${p.birthDate || "-"}`],
          ["Tinggi / Berat", `${p.height || "-"} cm · ${p.weight || "-"} kg`],
          ["Alamat", [p.addressStreet, p.addressVillage, p.addressDistrict, p.addressCity, p.addressProvince, p.addressPostal].filter(Boolean).join(", ") || "Kota belum diatur"],
          ["Total Donasi", (p.totalDonation || 0) + " kali"],
          ["Donor Terakhir", p.lastDonationDate || "-"],
        ];

  page.innerHTML = `
    <div class="card"><div class="card-inner">
      <div class="profile-head">
        <div class="avatar big">${esc(initials(p.name || "A"))}</div>
        <div>
          <h3>${esc(p.name || "Pengguna")}</h3>
          <p class="muted">${esc(p.email || "")} · ${roleLabel(role)}</p>
          ${kycBadge}
        </div>
      </div>
      <div class="profile-grid" id="pg">
        ${fields.map(([k, v]) => `<div class="pfield"><small>${k}</small><strong>${esc(v || "-")}</strong></div>`).join("")}
      </div>
      <div class="dark-toggle-row">
        <div>
          <strong>🌙 Mode Gelap</strong>
          <small class="muted" style="display:block">Ubah tampilan aplikasi ke tema gelap</small>
        </div>
        <label class="switch">
          <input type="checkbox" id="pf-dark-toggle" ${isDarkMode() ? "checked" : ""}>
          <i></i>
        </label>
      </div>
      <div class="action-row wrap">
        ${role === "ADMIN" ? `<a class="btn btn-outline" href="#/admin/kyc">🪪 Verifikasi KYC</a>` : `<a class="btn btn-outline" href="#/verify">🪪 Status Verifikasi</a>`}
        <button class="btn btn-primary" id="pf-edit-btn">✏️ Edit Profil</button>
        ${role === "ADMIN" ? `<button type="button" class="btn btn-outline" id="pf-admin-hist-btn">📜 Riwayat Donor</button>` : ""}
        <button class="btn btn-danger" id="pf-logout">Keluar</button>
      </div>
    </div></div>
    <div id="pf-edit-container"></div>
    <div id="profile-history-section"></div>`;

  page.querySelector("#pf-dark-toggle").onchange = (e) => {
    setDarkMode(e.target.checked);
    toast(e.target.checked ? "Mode Gelap diaktifkan" : "Mode Terang diaktifkan");
  };
  page.querySelector("#pf-logout").onclick = logoutUser;
  page.querySelector("#pf-edit-btn").onclick = () => toggleEditProfileForm(page.querySelector("#pf-edit-container"), uid, p, () => renderProfileView(view));
  const admHistBtn = page.querySelector("#pf-admin-hist-btn");
  if (admHistBtn) {
    admHistBtn.onclick = () => page.querySelector("#profile-history-section").scrollIntoView({ behavior: "smooth" });
  }

  // Riwayat terpadu di halaman Profil (Pendonor & Rumah Sakit)
  const histHost = page.querySelector("#profile-history-section");
  if (role === "DONOR") {
    histHost.innerHTML = `
      <div class="section-head"><h3>📜 Riwayat Donasi</h3></div>
      <div id="hist-list" class="feed"><div class="empty">Memuat riwayat…</div></div>`;
    onValue(db.ref("/"), (snap) => {
      const root = snap.val() || {};
      const hist = (root.donorHistory || {})[uid] || {};
      const applicants = root.applicants || {};
      const inProgress = [];
      for (const reqId in applicants) {
        const a = applicants[reqId][uid];
        if (a && ["PENDING", "APPROVED", "ARRIVED", "DONATING"].includes(a.status)) {
          inProgress.push({ key: "req-" + reqId, v: { hospitalName: a.hospitalName, bloodType: a.bloodType, date: fmtDate(a.applyTime), arriveTime: "-", timestamp: a.applyTime, status: a.status, inProgress: true, requestId: reqId } });
        }
      }
      const items = Object.entries(hist)
        .map(([k, v]) => ({ key: k, v }))
        .concat(inProgress)
        .sort((a, b) => (b.v.timestamp || 0) - (a.v.timestamp || 0));

      const listEl = histHost.querySelector("#hist-list");
      if (!listEl) return;
      listEl.innerHTML = items.length ? items.map(({ v }) => `
        <div class="req-card hist">
          <div class="req-top">
            <strong>${esc(v.hospitalName || "-")}</strong>
            ${statusBadge(v.inProgress ? v.status : (v.status || "BERHASIL"))}
          </div>
          <div class="req-main">
            <small class="muted">${esc(v.date || "-")} · ${esc(v.arriveTime || "-")} · Gol. ${esc(v.bloodType || "-")}</small>
            ${v.rejectionReason ? `<p class="req-msg danger">${esc(v.rejectionReason)}</p>` : ""}
          </div>
          ${v.inProgress ? `<a class="btn btn-sm btn-outline" href="${v.status === "APPROVED" ? `#/ticket/${v.requestId}` : v.status === "PENDING" ? `#/waiting/${v.requestId}` : "#/checkin"}">Buka</a>` : ""}
        </div>`).join("")
        : `<div class="empty">Belum ada riwayat donasi. Donasi pertama Anda menanti! 🩸</div>`;
    });
  } else if (role === "HOSPITAL") {
    histHost.innerHTML = `
      <div class="section-head"><h3>📜 Riwayat Siaran &amp; Layanan RS</h3></div>
      <div id="hist-list" class="feed"><div class="empty">Memuat riwayat…</div></div>`;
    onValue(db.ref("/"), (snap) => {
      const root = snap.val() || {};
      const reqs = Object.entries(root.emergency_requests || {})
        .filter(([, r]) => r.hospitalId === uid)
        .sort((a, b) => (b[1].timestamp || 0) - (a[1].timestamp || 0));
      const checkups = [];
      Object.entries(root.checkupResults || {}).forEach(([, map]) => {
        Object.values(map || {}).forEach(c => { if (c.hospitalId === uid) checkups.push(c); });
      });
      checkups.sort((a, b) => (b.checkedAt || 0) - (a.checkedAt || 0));

      const listEl = histHost.querySelector("#hist-list");
      if (!listEl) return;
      const reqHtml = reqs.map(([id, r]) => `
        <div class="req-card ${r.urgency}">
          <div class="req-top">
            <span class="blood-pill sm">${esc(r.bloodType)}</span>
            ${statusBadge(r.status)}
          </div>
          <div class="req-main">
            <strong>${esc(r.message || "Siaran Kebutuhan Darah")} (${r.bagsNeeded} kantong)</strong>
            <small class="muted">${fmtDate(r.timestamp)} ${fmtTime(r.timestamp)}</small>
          </div>
          ${r.status === "ACTIVE" ? `<a class="btn btn-sm btn-outline" href="#/hospital/applicants/${id}">Kelola Pelamar</a>` : ""}
        </div>`).join("");
      const ckHtml = checkups.slice(0, 10).map(c => `
        <div class="req-card hist">
          <div class="req-top">
            <strong>Checkup: ${esc(c.donorName || "-")} (${esc(c.bloodType || "-")})</strong>
            <span class="badge ${c.eligible ? "badge-ok" : "badge-urgent"}">${c.eligible ? "Lolos" : "Tidak Layak"}</span>
          </div>
          <small class="muted">${esc(c.checkedAtStr || "-")} · Hb ${esc(c.hemoglobin || "-")} g/dL · TD ${esc(c.systolic || "-")}/${esc(c.diastolic || "-")} mmHg</small>
        </div>`).join("");

      listEl.innerHTML = (reqHtml || ckHtml) ? (reqHtml + ckHtml) : `<div class="empty">Belum ada riwayat siaran atau pemeriksaan di rumah sakit ini.</div>`;
    });
  } else if (role === "ADMIN") {
    histHost.innerHTML = `
      <div class="section-head"><h3>📜 Riwayat Donor</h3></div>
      <div id="hist-list" class="feed"><div class="empty">Memuat riwayat…</div></div>`;
    onValue(db.ref("donorHistory"), (snap) => {
      const allHist = snap.val() || {};
      const myHist = Object.values(allHist[uid] || {});
      const list = myHist.length
        ? myHist
        : Object.entries(allHist).flatMap(([dUid, entries]) =>
            Object.values(entries || {}).map(v => ({ ...v, _donorUid: dUid }))
          );
      list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      const listEl = histHost.querySelector("#hist-list");
      if (!listEl) return;
      listEl.innerHTML = list.length ? list.slice(0, 20).map(v => `
        <div class="req-card hist">
          <div class="req-top">
            <strong>${esc(v.hospitalName || "-")}</strong>
            ${statusBadge(v.status || "BERHASIL")}
          </div>
          <div class="req-main">
            <small class="muted">${esc(v.date || "-")} · ${esc(v.arriveTime || "-")} · Gol. ${esc(v.bloodType || "-")}</small>
            ${v.rejectionReason ? `<p class="req-msg danger">${esc(v.rejectionReason)}</p>` : ""}
          </div>
        </div>`).join("")
        : `<div class="empty">Belum ada riwayat donor tercatat.</div>`;
    });
  }

  if (focusHistory) {
    setTimeout(() => histHost.scrollIntoView({ behavior: "smooth" }), 80);
  }
}

function toggleEditProfileForm(container, uid, p, onSaved) {
  if (container.innerHTML.trim()) { container.innerHTML = ""; return; }
  const role = p.role || "DONOR";
  const todayIso = new Date().toISOString().split("T")[0];

  if (role === "ADMIN") {
    container.innerHTML = `
      <div class="card"><div class="card-inner">
        <h4>✏️ Edit Profil Admin</h4>
        <form id="ep-form" class="form">
          <div class="grid2">
            <label class="field"><span>Nama</span><input class="input" id="ep-name" value="${esc(p.name || "Admin Pusat")}" placeholder="Nama admin" required></label>
            ${phoneFieldHtml({ id: "ep-phone", label: "Nomor HP (+62)", value: p.phone === "-" ? "" : (p.phone || ""), placeholder: "81234567890", required: false })}
            <label class="field"><span>Golongan Darah</span>
              <select class="input" id="ep-blood">
                <option value="">Belum diatur</option>
                ${BLOOD_TYPES.map(b => `<option ${p.bloodType === b ? "selected" : ""}>${b}</option>`).join("")}
              </select>
            </label>
          </div>
          <h4 class="form-sub">Alamat Lengkap</h4>
          <div class="grid2">
            <label class="field"><span>Provinsi</span><input class="input" id="a-province" value="${esc(p.addressProvince || "")}" placeholder="Contoh: DKI Jakarta" autocomplete="off"></label>
            <label class="field"><span>Kabupaten / Kota</span><input class="input" id="a-city" value="${esc(p.addressCity || "")}" placeholder="Contoh: Jakarta Pusat" autocomplete="off"></label>
            <label class="field"><span>Kecamatan</span><input class="input" id="a-district" value="${esc(p.addressDistrict || "")}" placeholder="Contoh: Menteng" autocomplete="off"></label>
            <label class="field"><span>Kelurahan / Desa</span><input class="input" id="a-village" value="${esc(p.addressVillage || "")}" placeholder="Contoh: Gondangdia" autocomplete="off"></label>
            <label class="field"><span>Jalan</span><input class="input" id="a-street" value="${esc(p.addressStreet || "")}" placeholder="Contoh: Jl. MH Thamrin No. 1" autocomplete="off"></label>
            <div class="grid2">
              <label class="field"><span>RT</span><input class="input" id="a-rt" value="${esc(p.addressRt || "")}" placeholder="001"></label>
              <label class="field"><span>RW</span><input class="input" id="a-rw" value="${esc(p.addressRw || "")}" placeholder="002"></label>
            </div>
            <label class="field"><span>Kode Pos</span><input class="input" id="a-postal" pattern="[0-9]{5}" maxlength="5" value="${esc(p.addressPostal || "")}" placeholder="10350"></label>
          </div>
          <div class="action-row">
            <button type="submit" class="btn btn-primary">Simpan Perubahan</button>
            <button type="button" class="btn btn-ghost" id="ep-cancel">Batal</button>
          </div>
        </form>
      </div></div>`;
    bindIdPhoneInput(container.querySelector("#ep-phone"));
    initAddressAutocomplete(container);
    container.querySelector("#ep-cancel").onclick = () => { container.innerHTML = ""; };
    container.querySelector("#ep-form").onsubmit = async (e) => {
      e.preventDefault();
      const g = id => container.querySelector(id).value.trim();
      const phoneRaw = g("#ep-phone");
      const phone = phoneRaw ? normalizeIdPhone(phoneRaw) : "-";
      const updates = {
        name: g("#ep-name"),
        phone,
        bloodType: g("#ep-blood"),
        addressProvince: g("#a-province"),
        addressCity: g("#a-city"),
        addressDistrict: g("#a-district"),
        addressVillage: g("#a-village"),
        addressStreet: g("#a-street"),
        addressRt: g("#a-rt"),
        addressRw: g("#a-rw"),
        addressPostal: g("#a-postal"),
      };
      await db.ref("Users/" + uid).update(updates);
      App.profile = { ...App.profile, ...updates };
      toast("Profil admin diperbarui", "success");
      onSaved();
    };
    return;
  }

  if (role === "HOSPITAL") {
    const avg = p.avgDailyUsage || {};
    container.innerHTML = `
      <div class="card"><div class="card-inner">
        <h4>✏️ Edit Profil Rumah Sakit</h4>
        <form id="ep-form" class="form">
          <div class="grid2">
            <label class="field"><span>Nama Rumah Sakit / PMI</span><input class="input" id="ep-name" value="${esc(p.name || "")}" placeholder="Contoh: RSUP Dr. Hasan Sadikin" required></label>
            ${phoneFieldHtml({ id: "ep-phone", label: "No. Telepon (+62)", value: p.phone || "", placeholder: "81234567890" })}
            <label class="field"><span>Jam Buka</span><input class="input" id="ep-open" type="time" value="${esc(p.openTime || "08:00")}" required></label>
            <label class="field"><span>Jam Tutup</span><input class="input" id="ep-close" type="time" value="${esc(p.closeTime || "21:00")}" required></label>
            <label class="field"><span>Nomor Izin (hanya angka)</span><input class="input" id="ep-lic" inputmode="numeric" value="${esc(p.licenseNumber || "")}" placeholder="445012345678" required></label>
          </div>
          <h4 class="form-sub">Alamat</h4>
          <div class="grid2">
            <label class="field"><span>Provinsi</span><input class="input" id="a-province" value="${esc(p.addressProvince || "")}" placeholder="Jawa Barat" required></label>
            <label class="field"><span>Kota / Kabupaten</span><input class="input" id="a-city" value="${esc(p.addressCity || "")}" placeholder="Kota Bandung" required></label>
            <label class="field"><span>Kecamatan</span><input class="input" id="a-district" value="${esc(p.addressDistrict || "")}" placeholder="Sukajadi" required></label>
            <label class="field"><span>Kelurahan / Desa</span><input class="input" id="a-village" value="${esc(p.addressVillage || "")}" placeholder="Pasteur"></label>
            <label class="field"><span>Jalan</span><input class="input" id="a-street" value="${esc(p.addressStreet || "")}" placeholder="Jl. Pasteur No. 38" required></label>
            <div class="grid2">
              <label class="field"><span>RT</span><input class="input" id="a-rt" value="${esc(p.addressRt || "")}" placeholder="002"></label>
              <label class="field"><span>RW</span><input class="input" id="a-rw" value="${esc(p.addressRw || "")}" placeholder="004"></label>
            </div>
            <label class="field"><span>Kode Pos</span><input class="input" id="a-postal" pattern="[0-9]{5}" maxlength="5" value="${esc(p.addressPostal || "")}" placeholder="40161" required></label>
          </div>
          <h4 class="form-sub">Rata-rata Pemakaian per Hari (kantong)</h4>
          <div class="grid4">
            ${BLOOD_TYPES.map(b => `<label class="field"><span>${b}</span><input class="input ep-avg" data-b="${b}" type="number" min="1" value="${esc(avg[b] || "1")}" required></label>`).join("")}
          </div>
          <div class="action-row">
            <button type="submit" class="btn btn-primary">Simpan Perubahan</button>
            <button type="button" class="btn btn-ghost" id="ep-cancel">Batal</button>
          </div>
        </form>
      </div></div>`;

    bindIdPhoneInput(container.querySelector("#ep-phone"));
    initAddressAutocomplete(container);
    const licEl = container.querySelector("#ep-lic");
    licEl.addEventListener("input", () => { licEl.value = licEl.value.replace(/\D/g, ""); });
    container.querySelector("#ep-cancel").onclick = () => { container.innerHTML = ""; };
    container.querySelector("#ep-form").onsubmit = async (e) => {
      e.preventDefault();
      const g = id => container.querySelector(id).value.trim();
      const phone = normalizeIdPhone(g("#ep-phone"));
      if (!/^\+62\d{7,14}$/.test(phone)) return toast("Nomor telepon tidak valid", "error");
      const licenseNumber = licEl.value.replace(/\D/g, "");
      if (!licenseNumber) return toast("Nomor izin harus berupa angka", "error");
      const avgDailyUsage = {};
      container.querySelectorAll(".ep-avg").forEach(inp => { avgDailyUsage[inp.dataset.b] = String(Math.max(1, parseInt(inp.value || "1", 10))); });
      const updates = {
        name: g("#ep-name"), phone, openTime: g("#ep-open"), closeTime: g("#ep-close"),
        licenseNumber, avgDailyUsage,
        addressProvince: g("#a-province"), addressCity: g("#a-city"),
        addressDistrict: g("#a-district"), addressVillage: g("#a-village"),
        addressStreet: g("#a-street"), addressRt: g("#a-rt"), addressRw: g("#a-rw"),
        addressPostal: g("#a-postal"),
      };
      await db.ref("Users/" + uid).update(updates);
      App.profile = { ...App.profile, ...updates };
      toast("Profil rumah sakit berhasil diperbarui", "success");
      onSaved();
    };
    return;
  }

  // Edit Profil DONOR
  container.innerHTML = `
    <div class="card"><div class="card-inner">
      <h4>✏️ Edit Profil Pendonor</h4>
      <form id="ep-form" class="form">
        <div class="grid2">
          <label class="field"><span>Nama Lengkap</span><input class="input" id="ep-name" value="${esc(p.name || "")}" placeholder="Contoh: Budi Santoso" required></label>
          ${phoneFieldHtml({ id: "ep-phone", label: "No. Telepon (+62)", value: p.phone || "", placeholder: "81234567890" })}
          <label class="field"><span>Golongan Darah</span>
            <select class="input" id="ep-blood" required>${BLOOD_TYPES.map(b => `<option ${p.bloodType === b ? "selected" : ""}>${b}</option>`).join("")}</select>
          </label>
          <label class="field"><span>Tempat Lahir</span><input class="input" id="ep-bp" value="${esc(p.birthPlace || "")}" placeholder="Contoh: Bandung" required></label>
          <label class="field"><span>Tanggal Lahir</span><input class="input" id="ep-bd" type="date" max="${todayIso}" value="${esc(idDateToIso(p.birthDate))}" required></label>
          <div class="grid2">
            <label class="field"><span>Tinggi (cm)</span><input class="input" id="ep-ht" type="number" min="100" max="230" value="${esc(p.height || "")}" placeholder="170" required></label>
            <label class="field"><span>Berat (kg)</span><input class="input" id="ep-wt" type="number" min="30" max="200" value="${esc(p.weight || "")}" placeholder="65" required></label>
          </div>
        </div>
        <h4 class="form-sub">Alamat</h4>
        <div class="grid2">
          <label class="field"><span>Provinsi</span><input class="input" id="a-province" value="${esc(p.addressProvince || "")}" placeholder="Jawa Barat" required></label>
          <label class="field"><span>Kota / Kabupaten</span><input class="input" id="a-city" value="${esc(p.addressCity === "Kota belum diatur" ? "" : (p.addressCity || ""))}" placeholder="Kota Bandung" required></label>
          <label class="field"><span>Kecamatan</span><input class="input" id="a-district" value="${esc(p.addressDistrict || "")}" placeholder="Coblong" required></label>
          <label class="field"><span>Kelurahan / Desa</span><input class="input" id="a-village" value="${esc(p.addressVillage || "")}" placeholder="Dago" required></label>
          <label class="field"><span>Jalan</span><input class="input" id="a-street" value="${esc(p.addressStreet || "")}" placeholder="Jl. Ir. H. Juanda" required></label>
          <div class="grid2">
            <label class="field"><span>RT</span><input class="input" id="a-rt" value="${esc(p.addressRt || "")}" placeholder="001"></label>
            <label class="field"><span>RW</span><input class="input" id="a-rw" value="${esc(p.addressRw || "")}" placeholder="005"></label>
          </div>
          <label class="field"><span>Kode Pos</span><input class="input" id="a-postal" pattern="[0-9]{5}" maxlength="5" value="${esc(p.addressPostal || "")}" placeholder="40135" required></label>
        </div>
        <div class="action-row">
          <button type="submit" class="btn btn-primary">Simpan Perubahan</button>
          <button type="button" class="btn btn-ghost" id="ep-cancel">Batal</button>
=======
// ---------------------------------------------------------------- RIWAYAT
registerRoute("history", (view) => {
  const uid = App.user.uid;
  const page = renderShell(view);
  page.innerHTML = `
    <div class="section-head"><h3>📜 Riwayat Donasi</h3></div>
    <div id="hist-list" class="feed"></div>`;

  onValue(db.ref("/"), (snap) => {
    const root = snap.val() || {};
    const hist = (root.donorHistory || {})[uid] || {};
    const applicants = root.applicants || {};
    const inProgress = [];
    for (const reqId in applicants) {
      const a = applicants[reqId][uid];
      if (a && ["PENDING", "APPROVED", "ARRIVED", "DONATING"].includes(a.status)) {
        inProgress.push({ key: "req-" + reqId, v: { hospitalName: a.hospitalName, bloodType: a.bloodType, date: fmtDate(a.applyTime), arriveTime: "-", timestamp: a.applyTime, status: "PENDING", inProgress: true, requestId: reqId } });
      }
    }
    const items = Object.entries(hist)
      .map(([k, v]) => ({ key: k, v }))
      .concat(inProgress)
      .sort((a, b) => (b.v.timestamp || 0) - (a.v.timestamp || 0));

    page.querySelector("#hist-list").innerHTML = items.length ? items.map(({ key, v }) => `
      <div class="req-card hist">
        <div class="req-top">
          <strong>${esc(v.hospitalName || "-")}</strong>
          ${v.inProgress ? statusBadge("PENDING") : statusBadge(v.status || "BERHASIL")}
        </div>
        <div class="req-main">
          <small class="muted">${esc(v.date || "-")} · ${esc(v.arriveTime || "-")} · Gol. ${esc(v.bloodType || "-")}</small>
          ${v.rejectionReason ? `<p class="req-msg danger">${esc(v.rejectionReason)}</p>` : ""}
        </div>
        ${v.inProgress ? `<a class="btn btn-sm btn-outline" href="#/ticket/${v.requestId}">Buka</a>` : ""}
      </div>`).join("")
      : `<div class="empty">Belum ada riwayat donasi. Donasi pertama Anda menanti! 🩸</div>`;
  });
});

// ---------------------------------------------------------------- PROFIL (semua peran) + EDIT
registerRoute("profile", (view) => {
  const uid = App.user.uid;
  const page = renderShell(view);
  const p = App.profile;
  const role = p.role;

  page.innerHTML = `
    ${datalistHTML()}
    <div class="card"><div class="card-inner">
      <div class="profile-head">
        <div class="avatar big">${esc(initials(p.name))}</div>
        <div>
          <h3>${esc(p.name)}</h3>
          <p class="muted">${esc(p.email || "")} · ${roleLabel(role)}</p>
          ${String(p.isVerified).toLowerCase() === "true"
            ? '<span class="badge badge-ok">✓ LULUS VERIFIKASI KYC</span>'
            : String(p.isVerified).toLowerCase() === "rejected"
            ? '<span class="badge badge-urgent">✕ KYC DITOLAK</span>'
            : '<span class="badge badge-mid">⏳ Menunggu verifikasi KYC</span>'}
        </div>
      </div>
      <div class="profile-grid" id="pg"></div>
      <div class="action-row wrap">
        <button class="btn btn-outline" id="pf-edit">✏️ Edit Profil</button>
        ${role === "DONOR" ? `<a class="btn btn-outline" href="#/history">📜 Riwayat Donasi</a>` : ""}
        ${role !== "ADMIN" ? `<a class="btn btn-outline" href="#/verify">🪪 Status Verifikasi</a>` : ""}
        ${role === "HOSPITAL" ? `<a class="btn btn-outline" href="#/hospital/history">📜 Riwayat Donasi Masuk</a>` : ""}
        <button class="btn btn-danger" id="pf-logout">Keluar</button>
      </div>
    </div></div>
    <div id="pf-edit-area"></div>`;

  renderProfileFields(page, p, role);

  page.querySelector("#pf-logout").onclick = async () => {
    if (!await confirmDialog("Keluar dari akun?", "Anda akan diminta login kembali untuk mengakses aplikasi.", "Ya, Keluar")) return;
    if (App.profileRef) App.profileRef.off("value", App.profileListener);
    await auth.signOut(); App.user = null; App.profile = null; navigate("#/login", true);
  };

  page.querySelector("#pf-edit").onclick = () => renderEditProfile(page, role);
});

function renderProfileFields(page, p, role) {
  const fields = role === "HOSPITAL"
    ? [["Nama RS", p.name], ["Telepon", p.phone], ["Jam Operasional", `${p.openTime || "-"} – ${p.closeTime || "-"}`],
       ["Alamat", [p.addressStreet, `RT ${p.addressRt || "-"}/RW ${p.addressRw || "-"}`, p.addressVillage, p.addressDistrict, p.addressCity, p.addressPostal].filter(Boolean).join(", ")],
       ["No. Izin", p.licenseNumber || "-"]]
    : role === "ADMIN"
    ? [["Nama", p.name], ["Email", p.email], ["Peran", "Administrator Pusat"], ["Status", "Terverifikasi"]]
    : [["Nama", p.name], ["Telepon", p.phone], ["Golongan Darah", p.bloodType],
       ["TTL", `${p.birthPlace || "-"}, ${p.birthDate || "-"}`],
       ["Tinggi / Berat", `${p.height || "-"} cm · ${p.weight || "-"} kg`],
       ["Alamat", [p.addressStreet, p.addressVillage, p.addressDistrict, p.addressCity, p.addressPostal].filter(Boolean).join(", ") || "Kota belum diatur"],
       ["Total Donasi", (p.totalDonation || 0) + " kali"],
       ["Donor Terakhir", p.lastDonationDate || "-"]];

  page.querySelector("#pg").innerHTML = fields.map(([k, v]) =>
    `<div class="pfield"><small>${k}</small><strong>${esc(v || "-")}</strong></div>`).join("");
}

function renderEditProfile(page, role) {
  const p = App.profile;
  const area = page.querySelector("#pf-edit-area");
  area.innerHTML = `
    <div class="card"><div class="card-inner">
      <h3>✏️ Edit Profil</h3>
      <form id="ef" class="form">
        <label class="field"><span>Nama</span>
          <input class="input" id="e-name" value="${esc(p.name || "")}" placeholder="contoh: Budi Santoso" required></label>
        <label class="field"><span>No. Telepon</span>
          <div class="phone-wrap">
            <select class="input ccode" id="e-cc"><option value="+62">🇮🇩 +62</option></select>
            <input class="input" id="e-phone" value="${esc((p.phone || "").replace("+62", ""))}" placeholder="contoh: 812 3456 7890" required>
          </div>
          <small class="hint">Ketik tanpa awalan 0 / +62</small>
        </label>
        ${role === "DONOR" ? `
          <div class="grid2">
            <label class="field"><span>Tinggi (cm)</span>
              <input class="input" id="e-height" type="number" min="100" max="230" value="${esc(p.height || "")}" placeholder="170" required></label>
            <label class="field"><span>Berat (kg)</span>
              <input class="input" id="e-weight" type="number" min="30" max="200" value="${esc(p.weight || "")}" placeholder="65" required></label>
          </div>` : ""}
        ${role === "HOSPITAL" ? `
          <div class="grid2">
            <label class="field"><span>Jam Buka</span><input class="input" id="e-open" type="time" value="${esc(p.openTime || "08:00")}"></label>
            <label class="field"><span>Jam Tutup</span><input class="input" id="e-close" type="time" value="${esc(p.closeTime || "21:00")}"></label>
          </div>` : ""}
        <label class="field"><span>Alamat — Jalan</span>
          <input class="input" id="e-street" value="${esc(p.addressStreet || "")}" placeholder="contoh: Jl. Asia Afrika No. 8"></label>
        <div class="grid2">
          <label class="field"><span>Kota / Kabupaten</span>
            <input class="input" id="e-city" value="${esc(p.addressCity || "")}" placeholder="contoh: Bandung" list="dl-cities"></label>
          <label class="field"><span>Kecamatan</span>
            <input class="input" id="e-district" value="${esc(p.addressDistrict || "")}" placeholder="contoh: Kec. Cibeunying"></label>
        </div>
        <label class="field"><span>Kode Pos</span>
          <input class="input" id="e-postal" value="${esc(p.addressPostal || "")}" inputmode="numeric" pattern="[0-9]{5}" placeholder="40111"></label>
        <div class="action-row">
          <button class="btn btn-primary" type="submit">Simpan Perubahan</button>
          <button class="btn btn-ghost" type="button" id="e-cancel">Batal</button>
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
        </div>
      </form>
    </div></div>`;

<<<<<<< HEAD
  bindIdPhoneInput(container.querySelector("#ep-phone"));
  initAddressAutocomplete(container);
  container.querySelector("#ep-cancel").onclick = () => { container.innerHTML = ""; };
  container.querySelector("#ep-form").onsubmit = async (e) => {
    e.preventDefault();
    const g = id => container.querySelector(id).value.trim();
    const phone = normalizeIdPhone(g("#ep-phone"));
    if (!/^\+62\d{7,14}$/.test(phone)) return toast("Nomor telepon tidak valid", "error");
    const updates = {
      name: g("#ep-name"), phone, bloodType: g("#ep-blood"),
      birthPlace: g("#ep-bp"), birthDate: isoToIdDate(g("#ep-bd")),
      height: g("#ep-ht"), weight: g("#ep-wt"),
      addressProvince: g("#a-province"), addressCity: g("#a-city"),
      addressDistrict: g("#a-district"), addressVillage: g("#a-village"),
      addressStreet: g("#a-street"), addressRt: g("#a-rt"), addressRw: g("#a-rw"),
      addressPostal: g("#a-postal"),
    };
    await db.ref("Users/" + uid).update(updates);
    App.profile = { ...App.profile, ...updates };
    toast("Profil berhasil diperbarui", "success");
    onSaved();
  };
=======
  const form = area.querySelector("#ef");
  form.onsubmit = async (e) => {
    e.preventDefault();
    const g = id => form.querySelector(id).value.trim();
    const localPhone = g("#e-phone").replace(/\s+/g, "");
    if (localPhone.startsWith("0")) return toast("Ketik nomor tanpa awalan 0", "error");
    if (!/^\d{8,13}$/.test(localPhone)) return toast("Nomor telepon tidak valid", "error");
    const updates = {
      name: g("#e-name"), phone: "+62" + localPhone,
      addressStreet: g("#e-street"), addressCity: g("#e-city"),
      addressDistrict: g("#e-district"), addressPostal: g("#e-postal"),
    };
    if (role === "DONOR") { updates.height = g("#e-height"); updates.weight = g("#e-weight"); }
    if (role === "HOSPITAL") { updates.openTime = g("#e-open"); updates.closeTime = g("#e-close"); }
    try {
      await db.ref("Users/" + App.user.uid).update(updates);
      toast("Profil diperbarui.", "success");
      area.innerHTML = "";
      renderProfileFields(page, { ...p, ...updates }, role);
    } catch (err) { toast("Gagal: " + err.message, "error"); }
  };
  form.querySelector("#e-cancel").onclick = () => { area.innerHTML = ""; };
>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
}

// ---------------------------------------------------------------- STATUS VERIFIKASI
registerRoute("verify", (view) => {
  const uid = App.user.uid;
  const page = renderShell(view);
  const p = App.profile;
  const state = String(p.isVerified).toLowerCase();

  const docs = p.role === "HOSPITAL"
    ? [["Foto Izin", p.licensePhotoBase64]]
    : [["Foto KTP", p.ktpPhotoBase64], ["Selfie", p.selfiePhotoBase64]];

  page.innerHTML = `
    <div class="card"><div class="card-inner">
      <h3>🪪 Status Verifikasi KYC</h3>
      ${state === "true" ? `<div class="banner ok">✅ Akun Anda <strong>LULUS VERIFIKASI KYC</strong>. Terima kasih telah melengkapi seluruh dokumen.</div>` : ""}
      ${state === "false" ? `<div class="banner warn">⏳ Dokumen Anda sedang <strong>dalam peninjauan admin</strong>. Proses verifikasi biasanya 1–2 hari kerja. Anda tetap dapat menjelajah feed darurat.</div>` : ""}
      ${state === "rejected" ? `<div class="banner danger">❌ Verifikasi <strong>DITOLAK</strong>.<br><small>${esc(p.rejectionReason || p.verificationNote || "Silakan periksa kembali dokumen Anda.")}</small></div>` : ""}
      <h4 class="form-sub">Dokumen Terkirim</h4>
      <div class="doc-grid">
        ${docs.map(([label, b64]) => `
          <div class="doc-thumb">
            <small>${label}</small>
            ${b64 ? `<img src="data:image/jpeg;base64,${b64}" alt="${label}">` : `<div class="doc-missing">Belum ada</div>`}
          </div>`).join("")}
      </div>
      ${(state === "false" || state === "rejected") ? `
        <h4 class="form-sub">Ajukan Ulang Dokumen</h4>
        <form id="resubmit" class="form">
          ${p.role === "HOSPITAL"
            ? `<label class="field"><span>Foto Izin (baru)</span><input type="file" id="rs-doc" accept="image/*" class="input" required></label>`
            : `<label class="field"><span>Foto KTP (baru)</span><input type="file" id="rs-ktp" accept="image/*" class="input" required></label>
               <label class="field"><span>Selfie (baru)</span><input type="file" id="rs-selfie" accept="image/*" class="input" required></label>`}
          <button class="btn btn-primary">Kirim Ulang untuk Verifikasi</button>
        </form>` : ""}
    </div></div>`;

  const form = page.querySelector("#resubmit");
  if (form) form.onsubmit = async (e) => {
    e.preventDefault();
    const updates = { isVerified: "false", rejectionReason: "", verificationSubmittedAt: Date.now() };
    const ktp = form.querySelector("#rs-ktp"), selfie = form.querySelector("#rs-selfie"), lic = form.querySelector("#rs-doc");
    try {
      if (ktp && ktp.files[0]) updates.ktpPhotoBase64 = await fileToScaledBase64(ktp.files[0]);
      if (selfie && selfie.files[0]) updates.selfiePhotoBase64 = await fileToScaledBase64(selfie.files[0]);
      if (lic && lic.files[0]) updates.licensePhotoBase64 = await fileToScaledBase64(lic.files[0]);
      await db.ref("Users/" + uid).update(updates);
      toast("Dokumen dikirim ulang. Menunggu verifikasi admin.", "success");
      runRoute();
    } catch (err) { toast("Gagal: " + err.message, "error"); }
  };
});
