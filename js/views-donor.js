// Halaman pendonor: beranda (feed darurat), detail permintaan, menunggu persetujuan,
// tiket QR, alur check-in/checkup/donor selesai, riwayat, profil, status verifikasi.

// ---------------------------------------------------------------- BERANDA
registerRoute("home", (view) => {
  if (App.profile && App.profile.role !== "DONOR") return navigate(defaultRouteForRole(App.profile.role), true);
  const page = renderShell(view);
  const uid = App.user.uid;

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
      <p class="elig-detail" id="elig-detail" style="display:none" aria-live="polite"></p>
      <div class="mh-stats">
        <div class="mh-stat"><small>Total Donasi</small><strong id="mh-total">${App.profile.totalDonation || 0}×</strong></div>
        <div class="mh-stat"><small>Donasi Terakhir</small><strong id="mh-last">${esc(App.profile.lastDonationDate || "-")}</strong></div>
        <div class="mh-stat"><small>Donor Berjalan</small><strong id="mh-onway">—</strong></div>
      </div>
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
  let eligTicker = null, lastUsers = {}, lastHistory = {};
  addRouteCleanup(() => { if (eligTicker) clearInterval(eligTicker); eligTicker = null; });
  const refreshChips = (users, donorHistory) => {
    const e = DonorEligibility.evaluate(users, donorHistory, uid);
    const verif = String(App.profile.isVerified || "").toLowerCase();
    const verifyChip = verif === "true"
      ? '<span class="chip chip-ok">✓ Terverifikasi KYC</span>'
      : verif === "rejected"
        ? '<span class="chip chip-danger">✕ KYC Ditolak</span>'
        : '<span class="chip chip-warn">⏳ Menunggu KYC</span>';
    document.getElementById("elig-chips").innerHTML = `
      <span class="chip ${e.eligible ? "chip-ok" : "chip-danger"}">${e.eligible ? "✓ " : "✕ "}${esc(e.badge)}${!e.eligible && e.durationText ? ` · ${esc(e.durationText)}` : ""}</span>
      ${verifyChip}
    `;
    const detail = document.getElementById("elig-detail");
    if (!e.eligible) { detail.style.display = ""; detail.textContent = e.reason; }
    else { detail.style.display = "none"; detail.textContent = ""; }
    return e;
  };

  // Perbarui sisa durasi penangguhan secara berkala selama pendonor masih
  // "Tidak Layak Donor" (tanpa menunggu perubahan data dari server).
  const syncEligTicker = (e) => {
    if (eligTicker) { clearInterval(eligTicker); eligTicker = null; }
    if (!e || e.eligible || !e.until) return;
    eligTicker = setInterval(() => {
      if (Date.now() >= e.until) { clearInterval(eligTicker); eligTicker = null; }
      refreshChips(lastUsers, lastHistory);
    }, 30000);
  };

  const feedEl = page.querySelector("#feed");
  const bloodType = App.profile.bloodType;

  // Baca hanya node yang dibutuhkan (bukan root "/"), agar rules bisa
  // melarang pembacaan seluruh database.
  onNodes([
    { key: ["Users", uid], path: "Users/" + uid },
    { key: ["donorHistory", uid], path: "donorHistory/" + uid },
    { key: ["applicants"], path: "applicants" },
    { key: ["emergency_requests"], path: "emergency_requests" },
    { key: ["normal_broadcasts"], path: "normal_broadcasts" },
  ], (root) => {
    lastUsers = root.Users || {};
    lastHistory = root.donorHistory || {};
    const elig = refreshChips(lastUsers, lastHistory);
    syncEligTicker(elig);
    const me = (root.Users || {})[uid] || {};
    if (me.totalDonation != null) App.profile.totalDonation = me.totalDonation;
    if (me.lastDonationDate) App.profile.lastDonationDate = me.lastDonationDate;

    // Ongoing donation (aplikasi aktif milik pendonor ini saja).
    // Statistik "Donor Berjalan" tidak boleh menjumlahkan donorOnWayCount
    // seluruh rumah sakit karena itu bukan proses milik pendonor yang login.
    const applicants = root.applicants || {};
    const reqs = root.emergency_requests || {};
    const activeApps = [];
    for (const reqId in applicants) {
      // Pertahanan untuk data lama: bila siaran sudah berstatus final, jangan
      // tampilkan pengajuan yang tertinggal sebagai "Proses donasi berjalan".
      // Ini menjaga pendonor tetap bisa mendaftar di siaran lain meskipun
      // pembersihan saat RS menutup kasus sempat gagal karena jaringan.
      const req = reqs[reqId];
      if (req && ["COMPLETED", "CANCELLED", "EXPIRED"].includes(req.status)) continue;
      for (const dUid in applicants[reqId]) {
        const a = applicants[reqId][dUid];
        if (dUid === uid && a && ["PENDING", "APPROVED", "ARRIVED", "DONATING"].includes(a.status)) {
          activeApps.push({ reqId, app: a });
        }
      }
    }
    // Prioritaskan proses yang paling dekat dengan donor: DONATING > ARRIVED >
    // APPROVED > PENDING. Dengan begitu tombol Tiket QR tetap tampil walau ada
    // pengajuan lama/duplikat di siaran lain.
    const statusRank = { DONATING: 0, ARRIVED: 1, APPROVED: 2, PENDING: 3 };
    activeApps.sort((x, y) =>
      (statusRank[x.app.status] ?? 9) - (statusRank[y.app.status] ?? 9) ||
      ((y.app.approvedAt || y.app.applyTime || 0) - (x.app.approvedAt || x.app.applyTime || 0)));
    const ongoingItem = activeApps[0] || null;
    const ongoing = ongoingItem ? ongoingItem.app : null;
    const ongoingReqId = ongoingItem ? ongoingItem.reqId : null;
    const ongoingCount = activeApps.length;
    const onwayEl = document.getElementById("mh-onway");
    if (onwayEl) onwayEl.textContent = ongoingCount ? `${ongoingCount} proses` : "—";
    const totalEl = document.getElementById("mh-total");
    if (totalEl && App.profile.totalDonation != null) totalEl.textContent = App.profile.totalDonation + "×";
    const lastEl = document.getElementById("mh-last");
    if (lastEl) lastEl.textContent = App.profile.lastDonationDate || "-";

    const oc = page.querySelector("#ongoing-card");
    const myHist = (root.donorHistory || {})[uid] || {};
    const recentDone = Object.values(myHist)
      .filter(h => h && String(h.status || "BERHASIL").toUpperCase() === "BERHASIL" && Date.now() - (h.timestamp || 0) < 6 * 3600 * 1000)
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))[0] || null;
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
          ${ongoing.status === "APPROVED" ? `
            <div class="action-row wrap">
              <a class="btn btn-primary" href="#/ticket/${ongoingReqId}">🔳 Buka Tiket QR &amp; UID</a>
            </div>` : ""}
          ${ongoing.status === "ARRIVED" || ongoing.status === "DONATING" ? `
            <div class="action-row wrap">
              <a class="btn btn-primary" href="#/checkin">Lanjut Proses Donor</a>
              <a class="btn btn-outline" href="#/ticket/${ongoingReqId}">🔳 Lihat Tiket QR &amp; UID</a>
            </div>` : ""}
        </div>`;
    } else if (recentDone) {
      // Donasi baru saja ditutup RS: tampilkan pintasan ke ucapan terima kasih.
      oc.style.display = "";
      oc.innerHTML = `
        <div class="card-inner ongoing">
          <div class="banner ok">
            🎉 <strong>Terima kasih, Pahlawan!</strong> Donasi Anda di ${esc(recentDone.hospitalName || "rumah sakit")} telah berhasil tercatat.
          </div>
          <div class="action-row">
            <a class="btn btn-primary" href="#/result/${esc(recentDone.requestId || "")}">Lihat Ucapan &amp; Panduan Pasca-Donor</a>
          </div>
        </div>`;
    } else oc.style.display = "none";

    // Feed darurat — siaran darurat ditampilkan ke SEMUA pendonor.
    // Kompatibilitas golongan darah hanya memengaruhi tombol aksi di halaman detail.
    const list = Object.entries(reqs)
      .filter(([id, r]) => elig.eligible && r.status === "ACTIVE")
      .sort((a, b) => (a[1].urgencyLevel || 3) - (b[1].urgencyLevel || 3) || (b[1].timestamp || 0) - (a[1].timestamp || 0));
    page.querySelector("#feed-count").textContent = list.length ? `${list.length} siaran aktif` : "";
    feedEl.innerHTML = !elig.eligible
      ? `<div class="empty">🚫 Siaran donasi disembunyikan sementara karena Anda belum memenuhi syarat donor.<br><small>${esc(elig.reason)}</small></div>`
      : list.length ? list.map(([id, r]) => {
      const compatible = BloodCompatibility.canDonateTo(bloodType, r.bloodType);
      return `
      <a class="req-card ${r.urgency}" href="#/request/${id}">
        <div class="req-top">
          <span class="blood-pill ${String(r.bloodType).replace("+", "pos").replace("-", "neg")}">${esc(r.bloodType)}</span>
          <span class="bags">${r.bagsNeeded} kantong</span>
        </div>
        <div class="req-main">
          <strong>${esc(r.hospitalName)}</strong>
          <small>${esc(r.locationLabel || "")}</small>
          <small class="muted bags-progress">🩸 ${esc(broadcastProgressLabel(r))}</small>
          ${urgencyBadge(r.urgency)}
          ${compatible
            ? '<span class="badge badge-ok">Golongan Anda kompatibel</span>'
            : '<span class="badge badge-low">Golongan Anda tidak kompatibel</span>'}
          ${r.message ? `<p class="req-msg">${esc(r.message)}</p>` : ""}
        </div>
        <div class="req-foot">
          <small>Dibuat ${fmtAgo(r.timestamp)}</small>
          <span class="btn btn-sm btn-outline">Lihat Detail &amp; Bersedia Donor</span>
        </div>
      </a>`;
    }).join("")
      : `<div class="empty">🌾 Belum ada permintaan darurat aktif. Coba lagi nanti.</div>`;

    // Siaran biasa (normal_broadcasts) — tampilkan kartu hanya bila ada minimal
    // satu golongan yang dibutuhkan RS kompatibel dengan golongan pendonor.
    // Golongan yang kompatibel ditebalkan; yang tidak kompatibel diredupkan.
    const nb = root.normal_broadcasts || {};
    const nbEl = page.querySelector("#normal-broadcasts");
    const nbList = Object.entries(nb)
      .filter(([, b]) => elig.eligible && b.status === "ACTIVE")
      .map(([id, b]) => {
        const needed = BLOOD_TYPES.filter(t => (b.needs || {})[t]);
        const compatible = needed.filter(t => BloodCompatibility.canDonateTo(bloodType, t));
        return { id, b, needed, compatible };
      })
      .filter(x => x.compatible.length);
    nbEl.innerHTML = nbList.length ? `
      <section>
        <div class="section-head"><h3>🏥 Butuh Stok Darah Rutin</h3></div>
        <div class="grid2-cards">
          ${nbList.map(({ id, b, needed, compatible }) => {
            const hospitalId = b.hospitalId || id;
            return `<div class="card nb-card match">
              <div class="card-inner">
                <strong>${esc(b.hospitalName)}</strong>
                <small class="muted">${esc(b.locationLabel || "")}</small>
                <div class="chip-row">${needed.map(t => {
                  const on = compatible.includes(t);
                  return `<span class="blood-pill sm ${t.replace("+","pos").replace("-","neg")} ${on ? "relevant" : "dim"}"
                    title="${on ? "Golongan Anda kompatibel untuk kebutuhan ini" : "Golongan ini tidak kompatibel dengan golongan darah Anda"}">${t}</span>`;
                }).join("")}</div>
                <span class="badge badge-ok">Golongan Anda dibutuhkan</span>
                <div class="action-row">
                  <a class="btn btn-sm btn-outline" href="#/map?hospital=${esc(hospitalId)}">🗺️ Rute</a>
                  <a class="btn btn-sm btn-outline" href="#/chat/${roomIdFor(uid, hospitalId)}">💬 Chat</a>
                </div>
              </div>
            </div>`;
          }).join("")}
        </div>
      </section>` : "";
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
            <div class="stat"><small>Kebutuhan</small><strong>${broadcastTargetBags(r)} kantong</strong></div>
            <div class="stat"><small>Berjalan</small><strong id="rd-timer">—</strong></div>
            <div class="stat"><small>Pendonor berjalan</small><strong id="rd-onway">—</strong></div>
          </div>
          <div class="banner info small">🩸 <strong>${esc(broadcastProgressLabel(r))}</strong></div>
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
      const myBlood = App.profile.bloodType || "";
      const compatible = BloodCompatibility.canDonateTo(myBlood, r.bloodType);
      const shareUrl = absoluteAppUrl("#/broadcast/emergency/" + encodeURIComponent(reqId));
      const shareBtn = `<button type="button" class="btn btn-outline" id="rd-share">📤 Bagikan</button>`;
      const backBtn = `<a class="btn btn-outline" href="#/home">← Kembali</a>`;
      if (mine) {
        actionEl.innerHTML = `<p></p><div class="action-row wrap">
          <span class="badge badge-info">Anda sudah mendaftar</span>
          <a class="btn btn-primary" href="${mine.status === "APPROVED" ? `#/ticket/${reqId}` : `#/waiting/${reqId}`}">Buka Status Donasi</a>
          ${shareBtn}${backBtn}
        </div>`;
      } else if (r.status !== "ACTIVE") {
        actionEl.innerHTML = `<div class="empty">Permintaan ini sudah ${esc(statusLabel(r.status))}.</div>
          <div class="action-row wrap">${shareBtn}${backBtn}</div>`;
      } else if (!compatible) {
        actionEl.innerHTML = `<div class="banner warn small">Golongan darah Anda (${esc(myBlood || "-")}) tidak kompatibel dengan kebutuhan ${esc(r.bloodType)}. Anda tetap dapat membagikan siaran ini.</div>
          <div class="action-row wrap">${shareBtn}${backBtn}</div>`;
      } else {
        actionEl.innerHTML = `<div class="action-row wrap">
          <button class="btn btn-primary" id="btn-apply">🩸 Saya Bersedia Donor</button>
          ${shareBtn}${backBtn}
        </div>`;
        actionEl.querySelector("#btn-apply").onclick = () => applyToRequest(reqId, r);
      }
      const share = actionEl.querySelector("#rd-share");
      if (share) share.onclick = () => shareLinkWithFeedback({
        url: shareUrl,
        title: `Permintaan darah ${r.bloodType} — ${r.hospitalName || "Rumah Sakit"}`,
        text: `Butuh ${broadcastTargetBags(r)} kantong darah ${r.bloodType} di ${r.hospitalName || "rumah sakit"}.`,
        successMessage: "Tautan siaran darurat dibagikan.",
      });
    });
  });
});

async function applyToRequest(reqId, r) {
  const uid = App.user.uid;
  const btn = document.getElementById("btn-apply");
  const resetBtn = () => {
    if (btn) { btn.disabled = false; btn.textContent = "🩸 Saya Bersedia Donor"; }
  };
  if (btn) { btn.disabled = true; btn.textContent = "Memeriksa…"; }
  try {
    const spec = [
      { key: ["Users", uid], path: "Users/" + uid },
      { key: ["donorHistory", uid], path: "donorHistory/" + uid },
      { key: ["emergency_requests", reqId], path: "emergency_requests/" + reqId },
      { key: ["applicants"], path: "applicants" },
      { key: ["available_donors", uid], path: "available_donors/" + uid },
    ];
    if (r.hospitalId) spec.push({ key: ["Users", r.hospitalId], path: "Users/" + r.hospitalId });
    const root = await readNodes(spec);
    const users = root.Users || {};
    const me = users[uid] || {};
    const req = (root.emergency_requests || {})[reqId] || r;

    if (!req || req.status !== "ACTIVE") {
      toast("Permintaan ini sudah tidak aktif.", "error");
      resetBtn(); return;
    }

    const myBlood = me.bloodType || App.profile.bloodType;
    if (!BloodCompatibility.canDonateTo(myBlood, req.bloodType)) {
      toast(`Golongan darah Anda (${myBlood || "-"}) tidak kompatibel dengan kebutuhan ${req.bloodType}.`, "error");
      resetBtn(); return;
    }

    const elig = DonorEligibility.evaluate(users, root.donorHistory || {}, uid);
    if (!elig.eligible) {
      toast(elig.reason, "error");
      resetBtn(); return;
    }

    // Satu donor hanya boleh punya satu proses donor aktif.
    for (const rid in (root.applicants || {})) {
      const a = (root.applicants[rid] || {})[uid];
      if (a && ["PENDING", "APPROVED", "ARRIVED", "DONATING"].includes(a.status)) {
        toast(rid === reqId
          ? "Anda sudah terdaftar pada permintaan ini."
          : "Anda masih memiliki proses donor aktif di rumah sakit lain.", "error");
        resetBtn(); return;
      }
    }

    const av = (root.available_donors || {})[uid] || {};
    let distKm = 0;
    const h = users[req.hospitalId] || {};
    if (av.lat && h.lat && h.lat !== 0) distKm = haversineKm(av.lat, av.lng, h.lat, h.lng);
    await db.ref("applicants/" + reqId + "/" + uid).set({
      donorUid: uid,
      donorName: me.name || "Pendonor",
      bloodType: me.bloodType || req.bloodType,
      totalDonation: me.totalDonation || 0,
      lastDonationDate: me.lastDonationDate || "Belum pernah donor",
      height: me.height || "-",
      weight: me.weight || "-",
      distanceKm: distKm,
      hospitalId: req.hospitalId || "",
      hospitalName: req.hospitalName,
      requestId: reqId,
      applyTime: Date.now(),
      status: "PENDING",
    });
    toast("Pendaftaran kesediaan terkirim! Menunggu persetujuan RS.", "success");
    navigate("#/waiting/" + reqId);
  } catch (e) {
    toast("Gagal: " + e.message, "error");
    resetBtn();
  }
}

// ---------------------------------------------------------------- MENUNGGU PERSETUJUAN
registerRoute("waiting", (view, params) => {
  const reqId = params[0], uid = App.user.uid;
  const page = renderShell(view);
  page.innerHTML = `
    <div class="section-head">${backButtonHTML("#/dashboard")}</div>
    <div class="card"><div class="card-inner center waiting-box">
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
    if (a.status === "NOT_ELIGIBLE") { toast("Mohon maaf, Anda belum dapat mendonorkan darah saat ini.", "error"); navigate("#/checkin"); }
    if (a.status === "COMPLETED") { toast("🎉 Donasi selesai. Terima kasih!", "success"); navigate("#/result/" + reqId); }
    if (a.status === "REJECTED" || a.status === "CANCELLED") { toast("Pendaftaran ditutup.", "error"); navigate("#/home"); }
  });
});

// ---------------------------------------------------------------- TIKET QR
// Kirim pesan dari pendonor ke chat RS (kebalikan appendHospitalMessage).
async function appendDonorMessage(hospitalUid, hospitalName, donorUid, donorName, requestId, text) {
  if (!hospitalUid) return;
  const chatId = roomIdFor(hospitalUid, donorUid);
  const now = Date.now();
  let encryptedText = text;
  try { encryptedText = await ChatCrypto.encrypt(text, chatId); } catch (e) { /* fallback plaintext */ }
  const updates = {
    hospitalId: hospitalUid, hospitalName: hospitalName || "",
    donorId: donorUid, donorName: donorName || "",
  };
  if (requestId) updates.requestId = requestId;
  updates.lastMessage = encryptedText;
  updates.lastTime = now;
  updates["unread/" + hospitalUid] = true;
  await db.ref("chats/" + chatId).update(updates);
  await Promise.all([
    db.ref("userChats/" + hospitalUid + "/" + chatId).set(true),
    db.ref("userChats/" + donorUid + "/" + chatId).set(true),
  ]);
  await db.ref("chats/" + chatId + "/messages").push({
    senderId: donorUid, senderRole: "DONOR", text: encryptedText, timestamp: now, timeStr: fmtTime(now),
  });
}

registerRoute("ticket", (view, params) => {
  const reqId = params[0], uid = App.user.uid;
  const page = renderShell(view);
  page.innerHTML = `<div id="tk"></div>`;
  const el = page.querySelector("#tk");

  onValue(db.ref("applicants/" + reqId + "/" + uid), (snap) => {
    const a = snap.val();
    if (!a) {
      el.innerHTML = `<div class="card"><div class="card-inner">Tiket tidak aktif. <a href="#/home">Kembali ke beranda</a></div></div>`;
      return;
    }
    if (a.status === "COMPLETED") { toast("🎉 Donasi selesai. Terima kasih!", "success"); navigate("#/result/" + reqId); return; }
    if (a.status === "NOT_ELIGIBLE") { toast("Mohon maaf, Anda belum dapat mendonorkan darah saat ini.", "error"); navigate("#/checkin"); return; }
    if (a.status !== "APPROVED" && a.status !== "ARRIVED" && a.status !== "DONATING") {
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
        <div class="rundown">
          <span class="rundown-step done"><i>✓</i>Tiket Terbit</span><span class="rundown-sep">→</span>
          <span class="rundown-step ${a.status === "ARRIVED" || a.status === "DONATING" ? "done" : ""}"><i>${a.status === "ARRIVED" || a.status === "DONATING" ? "✓" : "2"}</i>Menunggu Kehadiran</span><span class="rundown-sep">→</span>
          <span class="rundown-step ${a.status === "DONATING" ? "done" : ""}"><i>${a.status === "DONATING" ? "✓" : "3"}</i>Verifikasi</span>
        </div>
        <div class="action-row wrap">
          <a class="btn btn-outline" href="${a.hospitalId ? `#/map?hospital=${a.hospitalId}` : "#/map"}" id="tk-route">🗺️ Rute</a>
          <a class="btn btn-outline" id="tk-chat" href="${a.hospitalId ? `#/chat/${roomIdFor(uid, a.hospitalId)}` : "#/chat"}">💬 Hubungi</a>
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
    let reqHospitalId = a.hospitalId || "";
    db.ref("emergency_requests/" + reqId).once("value").then(s => {
      const r = s.val();
      if (r && r.hospitalId) {
        reqHospitalId = r.hospitalId;
        el.querySelector("#tk-route").href = `#/map?hospital=${r.hospitalId}`;
        el.querySelector("#tk-chat").href = `#/chat/${roomIdFor(uid, r.hospitalId)}`;
      }
    }).catch(() => {});

    el.querySelector("#tk-cancel").onclick = async () => {
      const reason = await reasonDialog({
        title: "Batalkan Kehadiran?",
        message: "RS akan diberi tahu bahwa Anda tidak bisa hadir. Alasan wajib diisi agar rumah sakit memahami kondisi Anda.",
        options: [
          "Kondisi tubuh mendadak kurang fit",
          "Kendala transportasi / jarak terlalu jauh",
          "Keperluan mendesak lainnya",
        ],
        placeholder: "Tulis alasan pembatalan…",
        okLabel: "Ya, Batalkan Kehadiran",
      });
      if (!reason) return;
      const btn = el.querySelector("#tk-cancel");
      if (btn) { btn.disabled = true; btn.textContent = "Membatalkan…"; }
      const now = Date.now();
      try {
        if (!reqHospitalId) {
          try {
            const rr = (await db.ref("emergency_requests/" + reqId).once("value")).val();
            reqHospitalId = (rr && rr.hospitalId) || "";
          } catch (e) { /* lanjut tanpa id RS */ }
        }
        const cancelText = `Dibatalkan oleh pendonor: ${reason}`;
        await db.ref("donorHistory/" + uid).push({
          hospitalId: reqHospitalId || "",
          hospitalName: a.hospitalName || "Rumah Sakit",
          bloodType: a.bloodType || "-",
          date: fmtDate(now), arriveTime: fmtTime(now), timestamp: now,
          requestId: reqId, status: "DIBATALKAN",
          rejectionReason: cancelText,
          cancelReason: reason,
        });
        await db.ref("checkins/" + uid).remove();
        await db.ref("applicants/" + reqId + "/" + uid).remove();
        // dekremen donorOnWayCount & bebaskan slot pendonor terpilih.
        const ref = db.ref("emergency_requests/" + reqId + "/donorOnWayCount");
        const cur = (await ref.once("value")).val() || 0;
        await ref.set(Math.max(0, cur - 1));
        const selSnap = await db.ref("emergency_requests/" + reqId + "/selectedDonorUid").once("value");
        if (selSnap.val() === uid) await db.ref("emergency_requests/" + reqId + "/selectedDonorUid").remove();
        await appendDonorMessage(reqHospitalId, a.hospitalName, uid, App.profile.name, reqId,
          `❌ ${App.profile.name || "Pendonor"} membatalkan kehadiran. Alasan: ${reason}`).catch(() => {});
        toast("Kehadiran dibatalkan & dicatat di riwayat. RS telah diberi tahu beserta alasannya.");
        navigate("#/home");
      } catch (err) {
        toast("Gagal membatalkan: " + (err.message || err), "error");
        if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = "Batalkan Kehadiran"; }
      }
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
  let completedRedirected = false;

  function renderStage(checkin, applicant, reqId) {
    const st = (applicant && applicant.status) || (checkin && checkin.status);
    const hospitalName = (applicant && applicant.hospitalName) || (checkin && checkin.hospitalName) || "Rumah Sakit";
    const steps = [
      { key: "ARRIVED", label: "Kedatangan terverifikasi" },
      { key: "DONATING", label: "Pemeriksaan lolos · proses donor" },
      { key: "COMPLETED", label: "Donasi selesai" },
    ];
    const idx = st === "ARRIVED" ? 0 : st === "DONATING" ? 1 : st === "COMPLETED" ? 2 : -1;
    const title = st === "NOT_ELIGIBLE"
      ? "🙏 Permintaan Maaf"
      : st === "COMPLETED"
        ? "🎉 Donasi Selesai"
        : `Proses Donor · ${esc(hospitalName)}`;
    el.innerHTML = `
      <div class="card"><div class="card-inner">
        <h3>${title}</h3>
        ${st === "NOT_ELIGIBLE" ? `
          <div class="banner danger">
            <strong>Mohon maaf, Anda belum dapat mendonorkan darah saat ini.</strong><br>
            <span>${esc((checkin && checkin.rejectionReason) || (applicant && applicant.rejectionReason) || "Silakan istirahat dan coba kembali setelah kondisi membaik.")}</span>
          </div>
          <p class="muted">Status kelayakan akun Anda ditangguhkan selama <b>24 jam</b> ke depan. Setelah masa tersebut berakhir, Anda dapat mendaftar kembali.</p>
          <div class="action-row wrap">
            <a class="btn btn-outline" href="#/history">Lihat Riwayat</a>
            <a class="btn btn-primary" href="#/home">Kembali ke Beranda</a>
          </div>` : ""}
        ${st === "COMPLETED" ? `<div class="banner ok">🎉 Terima kasih! Donasi Anda berhasil tercatat.</div><a class="btn btn-primary" href="#/result/${reqId || ""}">Lihat Hasil Donasi</a>` : ""}
        ${st === "ARRIVED" || st === "DONATING" ? `
          <ol class="stage-list">
            ${steps.map((s, i) => `<li class="${i <= idx ? "done" : ""}"><i>${i <= idx ? "✓" : i + 1}</i>${s.label}</li>`).join("")}
          </ol>
          ${reqId ? `<div class="action-row wrap">
            <a class="btn btn-outline" href="#/ticket/${reqId}">🔳 Lihat Tiket QR &amp; UID</a>
          </div>` : ""}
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
          if (App.qrStop) { App.qrStop(); App.qrStop = null; }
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
      const root = await readNodes([
        { key: ["applicants"], path: "applicants" },
        { key: ["emergency_requests"], path: "emergency_requests" },
        { key: ["checkins", uid], path: "checkins/" + uid },
        { key: ["Users", hospitalUid], path: "Users/" + hospitalUid },
      ]);
      const applicants = root.applicants || {};
      let myReqId = null, myApp = null;
      for (const reqId in applicants) {
        const a = applicants[reqId][uid];
        if (a && a.status === "DONATING" && root.emergency_requests?.[reqId]?.hospitalId === hospitalUid) {
          myReqId = reqId; myApp = a; break;
        }
      }
      const checkin = (root.checkins || {})[uid];
      const checkinMatches = !!(
        checkin &&
        checkin.hospitalId === hospitalUid &&
        checkin.status === "DONATING" &&
        (!checkin.requestId || checkin.requestId === myReqId)
      );
      const checkinOk = !checkin || (
        checkin.hospitalId === hospitalUid &&
        (!checkin.requestId || checkin.requestId === myReqId)
      );
      // Hanya boleh menyelesaikan sesi di RS tempat pendonor terdaftar & berstatus DONATING.
      if ((!myReqId && !checkinMatches) || (myReqId && !checkinOk)) {
        return toast("QR ini bukan dari rumah sakit tempat Anda terdaftar, atau sesi donor belum aktif.", "error");
      }
      const hospital = (root.Users || {})[hospitalUid] || {};
      const bloodType = (myApp && myApp.bloodType) || (checkin && checkin.bloodType) || App.profile.bloodType || "—";
      const arriveTime = (checkin && checkin.arriveTime) || fmtTime(Date.now());

      const now = Date.now();

      // 1. Catat riwayat & status pemulihan lebih dulu agar halaman hasil
      // langsung menampilkan ucapan terima kasih dan panduan pasca-donor.
      await db.ref("donorHistory/" + uid).push({
        hospitalId: hospitalUid,
        hospitalName: hospital.name || "Rumah Sakit", bloodType,
        date: fmtDate(now), arriveTime, requestId: myReqId || "", timestamp: now,
        status: "BERHASIL",
      });
      const curTotal = Number(App.profile.totalDonation || 0);
      await db.ref("Users/" + uid).update({
        totalDonation: curTotal + 1,
        ...donorPostDonationState(now),
      });

      // 2. status applicant & checkin → COMPLETED. Setiap pendonor = 1 kantong;
      // siaran tetap aktif sampai targetBags terpenuhi.
      if (myReqId) {
        const reqNow = ((await db.ref("emergency_requests/" + myReqId).once("value")).val()) || {};
        const targetBags = broadcastTargetBags(reqNow);
        const nextCollected = broadcastCollectedBags(reqNow) + 1;
        const finalBag = nextCollected >= targetBags;
        await db.ref("applicants/" + myReqId + "/" + uid).update({ status: "COMPLETED", completedAt: now });
        const ref = db.ref("emergency_requests/" + myReqId + "/donorOnWayCount");
        const cur = (await ref.once("value")).val() || 0;
        await ref.set(Math.max(0, cur - 1));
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
        await db.ref("emergency_requests/" + myReqId).update(reqUpdate);

        if (finalBag) {
          await db.ref("broadcast_notifications/" + myReqId).remove();
          const closeReason = `Kuota siaran darurat telah terpenuhi (${nextCollected}/${targetBags} kantong). Pendaftaran Anda ditutup tanpa penalti kelayakan.`;
          const otherApps = (await db.ref("applicants/" + myReqId).once("value")).val() || {};
          for (const [otherUid, otherApp] of Object.entries(otherApps)) {
            if (!otherApp || otherUid === uid) continue;
            if (!["PENDING", "APPROVED", "ARRIVED", "DONATING"].includes(otherApp.status)) continue;
            try {
              await db.ref("applicants/" + myReqId + "/" + otherUid).update({
                status: "CANCELLED", cancelledAt: now, cancellationReason: closeReason, cancelReason: closeReason,
              });
              const otherCheckin = (await db.ref("checkins/" + otherUid).once("value")).val();
              if (otherCheckin && (!otherCheckin.requestId || otherCheckin.requestId === myReqId)) {
                await db.ref("checkins/" + otherUid).remove();
              }
              await db.ref("donorHistory/" + otherUid).push({
                hospitalId: hospitalUid, hospitalName: hospital.name || "Rumah Sakit",
                bloodType: otherApp.bloodType || bloodType,
                date: fmtDate(now), arriveTime: fmtTime(now), timestamp: now,
                requestId: myReqId, status: "DIBATALKAN", rejectionReason: closeReason,
              });
              await appendHospitalMessage(hospitalUid, hospital.name || "Rumah Sakit", otherUid,
                otherApp.donorName || "Pendonor", myReqId,
                `🙏 Siaran darurat telah terpenuhi (${nextCollected}/${targetBags} kantong). Pendaftaran Anda ditutup. Terima kasih atas kesediaan Anda.`).catch(() => {});
            } catch (e) { /* jangan gagalkan penyelesaian donor utama */ }
          }
        }
      }
      await db.ref("checkins/" + uid).update({ status: "COMPLETED", completedAt: now });

      toast("Donasi selesai! Riwayat tercatat otomatis.", "success");
      navigate("#/result/" + (myReqId || ""));
    } catch (e) { toast("Gagal menyelesaikan donasi: " + e.message, "error"); }
  }

  // pantau applicant aktif + checkins
  onNodes([
    { key: ["applicants"], path: "applicants" },
    { key: ["checkins", uid], path: "checkins/" + uid },
  ], (root) => {
    const applicants = root.applicants || {};
    const candidates = [];
    for (const r in applicants) {
      const a = applicants[r][uid];
      if (!a) continue;
      if (["APPROVED", "ARRIVED", "DONATING", "NOT_ELIGIBLE", "COMPLETED"].includes(a.status)) {
        candidates.push({ reqId: r, app: a });
      }
    }
    // Pilih proses terbaru agar aplikasi lama yang sudah selesai tidak
    // menutupi status checkup/penangguhan yang baru.
    candidates.sort((x, y) => {
      const tx = x.app.completedAt || x.app.notEligibleAt || x.app.approvedAt || x.app.applyTime || 0;
      const ty = y.app.completedAt || y.app.notEligibleAt || y.app.approvedAt || y.app.applyTime || 0;
      return ty - tx;
    });
    const reqId = candidates[0] ? candidates[0].reqId : null;
    const app = candidates[0] ? candidates[0].app : null;
    const checkin = (root.checkins || {})[uid];
    if (!app && !checkin) {
      el.innerHTML = `<div class="card"><div class="card-inner center">
        <h3>Tidak ada sesi donor aktif</h3>
        <p class="muted">Status donor Anda akan tampil di sini setelah RS menyetujui kesediaan Anda.</p>
        <a class="btn btn-primary" href="#/home">Kembali ke Beranda</a>
      </div></div>`;
      return;
    }
    // Begitu RS menutup kasus, pindahkan pendonor ke halaman ucapan terima kasih.
    if (app && app.status === "COMPLETED" && !completedRedirected) {
      completedRedirected = true;
      navigate("#/result/" + (reqId || ""));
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
  onValue(db.ref("donorHistory/" + uid), (snap) => {
    const hist = snap.val() || {};
    const entries = Object.values(hist).filter(h => !reqId || h.requestId === reqId);
    const latest = entries.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))[0];
    const latestStatus = String((latest && latest.status) || "BERHASIL").toUpperCase();
    const success = !!latest && (latestStatus === "BERHASIL" || latestStatus === "COMPLETED");
    const failed = !!latest && (latestStatus === "GAGAL" || latestStatus === "NOT_ELIGIBLE" || latestStatus === "REJECTED");
    page.innerHTML = `
      <div class="card certificate">
        <div class="card-inner center">
          <div class="cert-icon">${success ? "🎉" : failed ? "🙏" : "ℹ️"}</div>
          <h2>${success ? "Terima Kasih, Pahlawan!" : failed ? "Mohon Maaf, Belum Bisa Donor" : "Sesi Donasi Ditutup"}</h2>
          <p class="muted">${success ? "Donasi darah Anda berhasil dan telah tercatat." : failed ? (latest && latest.rejectionReason ? esc(latest.rejectionReason) : "Anda belum memenuhi syarat medis untuk donor saat ini.") : (latest && latest.rejectionReason ? esc(latest.rejectionReason) : "")}</p>
          ${latest ? `
          <div class="cert-grid">
            <div><small>Rumah Sakit</small><strong>${esc(latest.hospitalName || "-")}</strong></div>
            <div><small>Tanggal</small><strong>${esc(latest.date || "-")}</strong></div>
            <div><small>Jam Kedatangan</small><strong>${esc(latest.arriveTime || "-")}</strong></div>
            <div><small>Golongan</small><strong>${esc(latest.bloodType || "-")}</strong></div>
          </div>` : ""}
          ${success ? `<div class="banner ok" style="text-align:left">
            <strong>Tips perawatan setelah donor:</strong><br>
            • Istirahat cukup dan hindari aktivitas berat selama 24 jam.<br>
            • Perbanyak minum air putih dan makan makanan bergizi (zat besi).<br>
            • Jangan merokok dan hindari alkohol sementara waktu.<br>
            • Jika merasa pusing, segera duduk atau berbaring dan hubungi petugas RS.
          </div>` : ""}
          ${failed ? `<p class="muted small">Anda dapat mencoba mendaftar kembali setelah 24 jam. Terima kasih atas niat baik Anda.</p>` : ""}
          <div class="action-row center">
            <a class="btn btn-primary" href="#/history">Lihat Riwayat</a>
            <a class="btn btn-outline" href="#/home">Beranda</a>
          </div>
          <p class="cert-quote">🩸 Setiap tetes darah yang Anda donorkan bisa menyelamatkan nyawa seseorang. 🩸</p>
        </div>
      </div>`;
  });
});

// ---------------------------------------------------------------- RIWAYAT
registerRoute("history", (view) => {
  const uid = App.user.uid;
  const page = renderShell(view);
  page.innerHTML = `
    <div class="section-head">
      <h3>📜 Riwayat Donasi</h3>
      ${backButtonHTML("#/profile")}
    </div>
    <div id="hist-list" class="feed"></div>`;

  onNodes([
    { key: ["donorHistory", uid], path: "donorHistory/" + uid },
  ], (root) => {
    const hist = (root.donorHistory || {})[uid] || {};
    // Riwayat hanya memuat status final: Berhasil, Dibatalkan, Tidak Layak / Gagal.
    // Normalisasi data lama agar tiga label ini konsisten di seluruh riwayat.
    const normalizeHistStatus = (s) => {
      const k = String(s || "BERHASIL").toUpperCase();
      if (["NOT_ELIGIBLE", "REJECTED"].includes(k)) return "GAGAL";
      if (k === "CANCELLED") return "DIBATALKAN";
      if (k === "COMPLETED") return "BERHASIL";
      return k;
    };
    const items = Object.entries(hist)
      .map(([k, v]) => ({ key: k, v }))
      .sort((a, b) => (b.v.timestamp || 0) - (a.v.timestamp || 0));

    page.querySelector("#hist-list").innerHTML = items.length ? items.map(({ key, v }) => `
      <div class="req-card hist">
        <div class="req-top">
          <strong>${esc(v.hospitalName || "-")}</strong>
          ${statusBadge(normalizeHistStatus(v.status))}
        </div>
        <div class="req-main">
          <small class="muted">${esc(v.date || "-")} · ${esc(v.arriveTime || "-")} · Gol. ${esc(v.bloodType || "-")}</small>
          ${v.rejectionReason ? `<p class="req-msg danger">${esc(v.rejectionReason)}</p>` : ""}
        </div>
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
    <div class="card profile-card"><div class="card-inner">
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

      <div class="profile-pref">
        <div class="pref-copy">
          <strong>🌙 Mode Gelap</strong>
          <small class="muted">Ubah tampilan menjadi gelap agar lebih nyaman saat malam.</small>
        </div>
        <label class="switch" aria-label="Aktifkan mode gelap">
          <input type="checkbox" id="pf-dark" ${isDarkMode() ? "checked" : ""}>
          <i></i>
        </label>
      </div>

      <div class="action-row wrap">
        <button class="btn btn-outline" id="pf-edit">✏️ Edit Profil</button>
        ${role === "DONOR" ? `<a class="btn btn-outline" href="#/history">📜 Riwayat Donasi</a>` : ""}
        ${role === "ADMIN" ? `<a class="btn btn-outline" href="#/admin">📜 Riwayat &amp; Monitoring</a>` : ""}
        ${role === "ADMIN" ? `<a class="btn btn-outline" href="#/admin/history">📚 Riwayat Broadcast &amp; Donasi</a>` : ""}
        ${role === "ADMIN" ? `<a class="btn btn-outline" href="#/admin/kyc?filter=PENDING">🪪 Verifikasi KYC</a>` : ""}
        ${role === "ADMIN" ? `<a class="btn btn-outline" href="#/admin/donors">🛡️ Status Pendonor</a>` : ""}
        ${role === "ADMIN" ? `<a class="btn btn-outline" href="#/admin/map">🗺️ Peta &amp; Pemindaian</a>` : ""}
        ${role !== "ADMIN" ? `<a class="btn btn-outline" href="#/verify">🪪 Status Verifikasi</a>` : ""}
        ${role === "HOSPITAL" ? `<a class="btn btn-outline" id="pf-hosp-history" href="#/hospital/history">📜 Riwayat Donasi Masuk</a>` : ""}
        <button class="btn btn-danger" id="pf-logout">${App.isGuest ? "Keluar / Daftar Akun" : "Keluar"}</button>
      </div>
    </div></div>
    <div id="pf-edit-area"></div>`;

  renderProfileFields(page, p, role);

  page.querySelector("#pf-dark").onchange = (e) => {
    const on = !!e.target.checked;
    setDarkMode(on);
    toast(on ? "Mode gelap diaktifkan." : "Mode terang diaktifkan.", "success");
  };

  page.querySelector("#pf-logout").onclick = async () => {
    if (App.isGuest) {
      if (!await confirmDialog("Keluar dari Mode Tamu?", "Sesi simulasi akan dihapus dan Anda kembali ke halaman login untuk masuk atau mendaftar akun.", "Ya, Keluar")) return;
      GuestMode.stop();
      toast("Sesi tamu berakhir. Silakan masuk atau daftar akun.", "success");
      return;
    }
    if (!await confirmDialog("Keluar dari akun?", "Anda akan diminta login kembali untuk mengakses aplikasi.", "Ya, Keluar")) return;
    if (App.profileRef) App.profileRef.off("value", App.profileListener);
    await auth.signOut(); App.user = null; App.profile = null; navigate("#/login", true);
  };

  page.querySelector("#pf-edit").onclick = () => renderEditProfile(page, role);
  const hospHistory = page.querySelector("#pf-hosp-history");
  if (hospHistory) hospHistory.onclick = (e) => {
    e.preventDefault();
    navigate("#/hospital/history");
  };
});

function fullProfileAddress(p) {
  return [
    p.addressStreet,
    (p.addressRt || p.addressRw) ? `RT ${p.addressRt || "-"}/RW ${p.addressRw || "-"}` : "",
    p.addressVillage,
    p.addressDistrict,
    p.addressCity,
    p.addressProvince,
    p.addressPostal
  ].filter(Boolean).join(", ");
}

function renderProfileFields(page, p, role) {
  const fields = role === "HOSPITAL"
    ? [["Nama RS", p.name], ["Telepon", p.phone], ["Jam Operasional", `${normalizeTimeValue(p.openTime, "-")} – ${normalizeTimeValue(p.closeTime, "-")}`],
       ["Alamat", [p.addressStreet, `RT ${p.addressRt || "-"}/RW ${p.addressRw || "-"}`, p.addressVillage, p.addressDistrict, p.addressCity, p.addressPostal].filter(Boolean).join(", ")],
       ["No. Izin", p.licenseNumber || "-"]]
    : role === "ADMIN"
    ? [["Nama", p.name], ["Email", p.email], ["Telepon", p.phone === "-" ? "" : p.phone],
       ["Peran", "Administrator Pusat"],
       ["Status", String(p.isVerified).toLowerCase() === "true" ? "Terverifikasi" : "Menunggu verifikasi"],
       ["Alamat", fullProfileAddress(p) || "Alamat belum diatur"]]
    : [["Nama", p.name], ["Telepon", p.phone], ["Golongan Darah", p.bloodType],
       ["TTL", `${p.birthPlace || "-"}, ${p.birthDate || "-"}`],
       ["Tinggi / Berat", `${p.height || "-"} cm · ${p.weight || "-"} kg`],
       ["Alamat", fullProfileAddress(p) || "Kota belum diatur"],
       ["Total Donasi", (p.totalDonation || 0) + " kali"],
       ["Donasi Terakhir", p.lastDonationDate || "-"]];

  page.querySelector("#pg").innerHTML = fields.map(([k, v]) =>
    `<div class="pfield"><small>${k}</small><strong>${esc(v || "-")}</strong></div>`).join("");
}

function renderEditProfile(page, role) {
  const p = App.profile;
  const area = page.querySelector("#pf-edit-area");
  const phoneRaw = (p.phone && String(p.phone).trim() !== "-") ? String(p.phone) : "";
  const cc = COUNTRY_CODES.map(([v]) => v).find(v => phoneRaw.startsWith(v)) || "+62";
  const phoneLocal = phoneRaw.replace(cc, "").replace(/^0+/, "");
  area.innerHTML = `
    <div class="card"><div class="card-inner">
      <h3>✏️ Edit Profil</h3>
      <form id="ef" class="form">
        <label class="field"><span>Nama</span>
          <input class="input" id="e-name" value="${esc(p.name || "")}" placeholder="contoh: Budi Santoso" required></label>
        <label class="field"><span>No. Telepon${role === "ADMIN" ? " (opsional)" : ""}</span>
          <div class="phone-wrap">
            ${countryCodeControlHTML("e-cc", cc)}
            <input class="input" id="e-phone" value="${esc(phoneLocal)}" placeholder="contoh: 812 3456 7890" ${role === "ADMIN" ? "" : "required"}>
          </div>
          <small class="hint">Pilih kode negara, lalu ketik nomor tanpa awalan 0 / kode negara</small>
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
            <label class="field"><span>Jam Buka</span><input class="input" id="e-open" type="time" value="${esc(normalizeTimeValue(p.openTime, "08:00"))}"></label>
            <label class="field"><span>Jam Tutup</span><input class="input" id="e-close" type="time" value="${esc(normalizeTimeValue(p.closeTime, "21:00"))}"></label>
          </div>` : ""}
        <div class="grid2">
          <label class="field"><span>Provinsi</span>
            <input class="input" id="e-province" value="${esc(p.addressProvince || "")}" placeholder="contoh: Jawa Barat" list="dl-provinces"></label>
          <label class="field"><span>Kota / Kabupaten</span>
            <input class="input" id="e-city" value="${esc(p.addressCity || "")}" placeholder="contoh: Bandung" list="dl-reg-cities"></label>
          <label class="field"><span>Kecamatan</span>
            <input class="input" id="e-district" value="${esc(p.addressDistrict || "")}" placeholder="contoh: Kec. Lengkong" list="dl-reg-districts"></label>
          <label class="field"><span>Kelurahan / Desa</span>
            <input class="input" id="e-village" value="${esc(p.addressVillage || "")}" placeholder="contoh: Cikawao" list="dl-reg-villages"></label>
        </div>
        <label class="field"><span>Alamat — Jalan &amp; No.</span>
          <input class="input" id="e-street" value="${esc(p.addressStreet || "")}" placeholder="contoh: Jl. Asia Afrika No. 8"></label>
        <div class="grid2">
          <label class="field"><span>RT</span>
            <input class="input" id="e-rt" value="${esc(p.addressRt || "")}" inputmode="numeric" placeholder="001"></label>
          <label class="field"><span>RW</span>
            <input class="input" id="e-rw" value="${esc(p.addressRw || "")}" inputmode="numeric" placeholder="002"></label>
        </div>
        <label class="field"><span>Kode Pos</span>
          <input class="input" id="e-postal" value="${esc(p.addressPostal || "")}" inputmode="numeric" pattern="[0-9]{5}" placeholder="40111"></label>
        <div class="action-row">
          <button class="btn btn-primary" type="submit">Simpan Perubahan</button>
          <button class="btn btn-ghost" type="button" id="e-cancel">Batal</button>
        </div>
      </form>
    </div></div>`;

  const form = area.querySelector("#ef");
  bindCountryCodeControls(area);
  bindCleanInput(form.querySelector("#e-name"), cleanDisplayName);
  bindCleanInput(form.querySelector("#e-phone"), sanitizePhoneTyping);
  ["#e-province", "#e-city", "#e-district", "#e-village"].forEach(sel => {
    bindCleanInput(form.querySelector(sel), cleanRegionName);
  });
  bindRegionCascade(form, {
    ids: { province: "#e-province", city: "#e-city", district: "#e-district", village: "#e-village" },
    listIds: { province: "dl-provinces", city: "dl-reg-cities", district: "dl-reg-districts", village: "dl-reg-villages" },
  });
  bindTimePicker(form.querySelector("#e-open"));
  bindTimePicker(form.querySelector("#e-close"));

  form.onsubmit = async (e) => {
    e.preventDefault();
    const g = id => form.querySelector(id).value.trim();
    const cc = form.querySelector("#e-cc").value;
    const localPhone = phoneLocalPart(g("#e-phone"), cc);
    if (localPhone) {
      if (!/^\d{8,13}$/.test(localPhone)) return toast("Nomor telepon tidak valid", "error");
    } else if (role !== "ADMIN") {
      return toast("Nomor telepon wajib diisi", "error");
    }
    if (role === "HOSPITAL") {
      const openTime = normalizeTimeValue(g("#e-open"));
      const closeTime = normalizeTimeValue(g("#e-close"));
      if (!openTime || !closeTime) return toast("Jam buka dan jam tutup wajib diisi (format 24 jam).", "error");
      const hoursError = operatingHoursError(openTime, closeTime);
      if (hoursError) return toast(hoursError, "error");
    }
    const regionValues = {
      province: g("#e-province"), city: g("#e-city"),
      district: g("#e-district"), village: g("#e-village"),
    };
    const hasRegionValue = regionValues.province && regionValues.city
      && regionValues.city !== "Kota belum diatur";
    if (hasRegionValue) {
      const regionError = validateRegionSelection(regionValues);
      if (regionError) return toast(regionError, "error");
    }
    const updates = {
      name: cleanDisplayName(g("#e-name")),
      addressStreet: g("#e-street"), addressRt: g("#e-rt"), addressRw: g("#e-rw"),
      addressVillage: cleanRegionName(g("#e-village")),
      addressDistrict: cleanRegionName(g("#e-district")),
      addressCity: cleanRegionName(g("#e-city")),
      addressProvince: cleanRegionName(g("#e-province")),
      addressPostal: g("#e-postal"),
    };
    if (localPhone) updates.phone = cc + localPhone;
    if (role === "DONOR") { updates.height = g("#e-height"); updates.weight = g("#e-weight"); }
    if (role === "HOSPITAL") {
      updates.openTime = normalizeTimeValue(g("#e-open"));
      updates.closeTime = normalizeTimeValue(g("#e-close"));
    }
    try {
      await db.ref("Users/" + App.user.uid).update(updates);
      App.profile = { ...(App.profile || {}), ...updates };
      toast("Profil diperbarui.", "success");
      area.innerHTML = "";
      renderProfileFields(page, App.profile, role);
    } catch (err) { toast("Gagal: " + err.message, "error"); }
  };
  form.querySelector("#e-cancel").onclick = () => { area.innerHTML = ""; };
}

// ---------------------------------------------------------------- STATUS VERIFIKASI
registerRoute("verify", (view) => {
  const uid = App.user.uid;
  const page = renderShell(view);
  const p = App.profile;
  const state = String(p.isVerified).toLowerCase();
  let priv = {};
  const docs = () => p.role === "HOSPITAL"
    ? [["Foto Izin", priv.licensePhotoBase64]]
    : [["Foto KTP", priv.ktpPhotoBase64], ["Selfie", priv.selfiePhotoBase64]];

  page.innerHTML = `
    <div class="section-head">
      <h3>🪪 Status Verifikasi KYC</h3>
      ${backButtonHTML("#/profile")}
    </div>
    <div class="card"><div class="card-inner">
      ${state === "true" ? `<div class="banner ok">✅ Akun Anda <strong>LULUS VERIFIKASI KYC</strong>. Terima kasih telah melengkapi seluruh dokumen.</div>` : ""}
      ${state === "false" ? `<div class="banner warn">⏳ Dokumen Anda sedang <strong>dalam peninjauan admin</strong>. Proses verifikasi biasanya 1–2 hari kerja. Anda tetap dapat menjelajah feed darurat.</div>` : ""}
      ${state === "rejected" ? `<div class="banner danger">${p.needsRevision ? "📝 Verifikasi <strong>PERLU REVISI</strong>." : "❌ Verifikasi <strong>DITOLAK</strong>."}<br><small>${esc(p.rejectionReason || p.verificationNote || "Silakan periksa kembali dokumen Anda.")}</small></div>` : ""}
      <h4 class="form-sub">Dokumen Terkirim</h4>
      <div class="doc-grid" id="doc-grid">
        ${docs().map(([label, b64]) => `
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

  // Foto KYC disimpan terpisah di /PrivateUsers (hanya pemilik & admin).
  db.ref("PrivateUsers/" + uid).once("value").then(s => {
    priv = s.val() || {};
    const grid = page.querySelector("#doc-grid");
    if (grid) grid.innerHTML = docs().map(([label, b64]) => `
      <div class="doc-thumb">
        <small>${label}</small>
        ${b64 ? `<img src="data:image/jpeg;base64,${b64}" alt="${label}">` : `<div class="doc-missing">Belum ada</div>`}
      </div>`).join("");
  }).catch(() => {});

  const form = page.querySelector("#resubmit");
  if (form) form.onsubmit = async (e) => {
    e.preventDefault();
    const updates = { isVerified: "false", rejectionReason: "", needsRevision: false, verificationSubmittedAt: Date.now() };
    const photos = {};
    const ktp = form.querySelector("#rs-ktp"), selfie = form.querySelector("#rs-selfie"), lic = form.querySelector("#rs-doc");
    try {
      if (ktp && ktp.files[0]) photos.ktpPhotoBase64 = await fileToScaledBase64(ktp.files[0]);
      if (selfie && selfie.files[0]) photos.selfiePhotoBase64 = await fileToScaledBase64(selfie.files[0]);
      if (lic && lic.files[0]) photos.licensePhotoBase64 = await fileToScaledBase64(lic.files[0]);
      await db.ref("Users/" + uid).update(updates);
      if (Object.keys(photos).length) await db.ref("PrivateUsers/" + uid).update(photos);
      toast("Dokumen dikirim ulang. Menunggu verifikasi admin.", "success");
      runRoute();
    } catch (err) { toast("Gagal: " + err.message, "error"); }
  };
});
