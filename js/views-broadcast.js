// Halaman siaran publik (feed & broadcast link): dapat dibuka tamu secara read-only.
// Tidak ada aksi tulis di sini; fitur donor/peta/chat selalu diarahkan ke login/daftar
// untuk tamu, dan hanya menampilkan data siaran yang memang dibagikan.

function decodeRoutePart(raw) {
  try { return decodeURIComponent(String(raw || "")); } catch (e) { return String(raw || ""); }
}

function isGuestViewer() {
  return !App.user || App.isGuest;
}

function renderBroadcastShell(view) {
  if (App.user && !App.isGuest) return renderShell(view);

  // Shell khusus tamu: tanpa bottom nav dan tanpa tautan ke area terproteksi.
  view.innerHTML = `
    <header class="topbar guest-topbar">
      <div class="topbar-inner">
        <a class="brand" href="#/broadcast"><span class="brand-drop">🩸</span> Donor Darah <small>&amp; Obat Langka</small></a>
        <div class="topbar-right">
          <span class="chip chip-warn">👁️ Mode Tamu</span>
          <button type="button" class="btn btn-sm btn-ghost" id="guest-login">Masuk</button>
          <button type="button" class="btn btn-sm btn-primary" id="guest-register">Daftar</button>
        </div>
      </div>
    </header>
    <main class="page page-broadcast" id="page"></main>`;

  const loginBtn = view.querySelector("#guest-login");
  const registerBtn = view.querySelector("#guest-register");
  if (loginBtn) loginBtn.onclick = () => gotoAuthentication("#/login");
  if (registerBtn) registerBtn.onclick = () => gotoAuthentication("#/register");
  return view.querySelector("#page");
}

function broadcastGuestNotice() {
  if (!isGuestViewer()) return "";
  return `
    <div class="guest-banner">
      <span class="guest-banner-icon">🔒</span>
      <div>
        <strong>Mode Tamu — hanya baca</strong>
        <small>Anda dapat melihat dan membagikan siaran. Untuk mendonor, membuka peta/radar,
          chat, atau menyimpan data, silakan masuk atau daftar terlebih dahulu.</small>
      </div>
    </div>`;
}

function broadcastActionButtons(ctx) {
  const donate = ctx.kind === "emergency"
    ? `<button type="button" class="btn btn-primary" data-bc-action="donate">🩸 Saya Bersedia Donor</button>`
    : "";
  return `
    <div class="action-row wrap broadcast-actions">
      <button type="button" class="btn btn-outline" data-bc-action="copy">🔗 Salin Link</button>
      <button type="button" class="btn btn-outline" data-bc-action="share">📤 Bagikan</button>
      ${donate}
      <button type="button" class="btn btn-outline" data-bc-action="chat">💬 Chat RS</button>
      <button type="button" class="btn btn-outline" data-bc-action="map">🗺️ Peta / Radar</button>
    </div>`;
}

function bindBroadcastActions(page, ctx) {
  page.querySelectorAll("[data-bc-action]").forEach(btn => {
    btn.onclick = async () => {
      const action = btn.dataset.bcAction;
      if (action === "copy") {
        await copyTextWithFeedback(ctx.url, {
          successMessage: "Tautan siaran disalin ke clipboard.",
          title: "Salin Tautan Siaran",
        });
        return;
      }
      if (action === "share") {
        await shareLinkWithFeedback({
          url: ctx.url,
          title: "BloodDonorSSS — Siaran Darah",
          text: ctx.shareText || "Lihat info siaran donor darah ini.",
          successMessage: "Tautan siaran dibagikan.",
          copiedMessage: "Tautan siaran disalin ke clipboard.",
          fallbackTitle: "Salin Tautan Siaran",
        });
        return;
      }

      // Semua aksi non-baca wajib melalui autentikasi untuk tamu.
      if (isGuestViewer()) {
        const label = action === "donate" ? "fitur kesediaan donor"
          : action === "chat" ? "chat dengan rumah sakit"
          : "peta & radar";
        return promptGuestLogin(label);
      }

      if (action === "donate") {
        navigate("#/request/" + encodeURIComponent(ctx.id));
        return;
      }
      if (action === "chat") {
        if (!ctx.hospitalId) return toast("Rumah sakit pada siaran ini belum memiliki data chat.", "info");
        navigate("#/chat/" + roomIdFor(App.user.uid, ctx.hospitalId));
        return;
      }
      if (action === "map") {
        navigate("#/map" + (ctx.hospitalId ? "?hospital=" + encodeURIComponent(ctx.hospitalId) : ""));
      }
    };
  });
}

function feedShareText(kind, data, url) {
  if (kind === "stock") {
    const needs = BLOOD_TYPES.filter(t => (data.needs || {})[t]);
    return `🏥 INFO KEBUTUHAN STOK DARAH RUTIN\nRS: ${data.hospitalName || "Rumah Sakit"}\n📍 Lokasi: ${data.locationLabel || "-"}\n🩸 Golongan dibutuhkan: ${needs.length ? needs.join(", ") : "Sesuai stok menipis"}\n\n${url}`;
  }
  const blood = String(data.bloodType || "-");
  const active = data.status === "ACTIVE";
  return `🚨 ${active ? "DIBUTUHKAN" : "SIARAN"} DONOR DARAH ${blood} (${broadcastTargetBags(data)} kantong)\n🏥 ${data.hospitalName || "Rumah Sakit"}${data.locationLabel ? " — " + data.locationLabel : ""}${data.message ? "\n📝 " + data.message : ""}\n\n${url}`;
}

function feedShareButtons(kind, id, url, text) {
  return `
    <button type="button" class="btn btn-sm btn-outline" data-feed-action="copy"
      data-feed-url="${esc(url)}">🔗 Salin Link</button>
    <button type="button" class="btn btn-sm btn-outline" data-feed-action="share"
      data-feed-url="${esc(url)}" data-feed-text="${esc(text)}">📤 Bagikan</button>`;
}

function bindFeedActions(scope) {
  scope.querySelectorAll("[data-feed-action]").forEach(btn => {
    btn.onclick = async () => {
      const action = btn.dataset.feedAction;
      const url = btn.dataset.feedUrl;
      if (action === "copy") {
        await copyTextWithFeedback(url, {
          successMessage: "Tautan siaran disalin ke clipboard.",
          title: "Salin Tautan Siaran",
        });
        return;
      }
      if (action === "share") {
        await shareLinkWithFeedback({
          url,
          title: "BloodDonorSSS — Siaran Darah",
          text: btn.dataset.feedText || "Lihat info siaran donor darah ini.",
          successMessage: "Tautan siaran dibagikan.",
          copiedMessage: "Tautan siaran disalin ke clipboard.",
          fallbackTitle: "Salin Tautan Siaran",
        });
      }
    };
  });
}

function emergencyFeedCard(id, data) {
  const url = absoluteAppUrl(`#/broadcast/emergency/${encodeURIComponent(id)}`);
  const blood = String(data.bloodType || "-");
  const bins = `${blood.replace("+", "pos").replace("-", "neg")}`;
  return `
    <div class="card broadcast-card">
      <div class="card-inner">
        <div class="broadcast-head">
          <div>
            <div class="chip-row">${urgencyBadge(data.urgency)} ${statusBadge(data.status || "ACTIVE")}</div>
            <h3>🏥 ${esc(data.hospitalName || "Rumah Sakit")}</h3>
            <small class="muted">📍 ${esc(data.locationLabel || "Lokasi belum diatur")}</small>
          </div>
          <span class="blood-pill big ${bins}">${esc(blood)}</span>
        </div>
        <div class="stat-row broadcast-stats">
          <div class="stat"><small>Kebutuhan (terkumpul)</small><strong>${Math.min(broadcastCollectedBags(data), broadcastTargetBags(data))} / ${broadcastTargetBags(data)} kantong</strong></div>
          <div class="stat"><small>Dibuat</small><strong>${data.timestamp ? fmtAgo(data.timestamp) : "-"}</strong></div>
        </div>
        ${data.message ? `<blockquote class="note">${esc(data.message)}</blockquote>` : ""}
        <div class="action-row wrap broadcast-actions">
          <a class="btn btn-sm btn-primary" href="#/broadcast/emergency/${encodeURIComponent(id)}">Lihat Siaran</a>
          ${feedShareButtons("emergency", id, url, feedShareText("emergency", data, url))}
        </div>
      </div>
    </div>`;
}

function stockFeedCard(id, data) {
  const url = absoluteAppUrl(`#/broadcast/stock/${encodeURIComponent(id)}`);
  const needs = BLOOD_TYPES.filter(t => (data.needs || {})[t]);
  return `
    <div class="card broadcast-card">
      <div class="card-inner">
        <div class="broadcast-head">
          <div>
            <div class="chip-row">${statusBadge(data.status || "ACTIVE")}<span class="badge badge-info">Stok Rutin</span></div>
            <h3>🏥 ${esc(data.hospitalName || "Rumah Sakit")}</h3>
            <small class="muted">📍 ${esc(data.locationLabel || "Lokasi belum diatur")}</small>
          </div>
          <span class="broadcast-icon">📦</span>
        </div>
        <h4 class="form-sub">Golongan darah yang dibutuhkan</h4>
        <div class="chip-row broadcast-needs">
          ${needs.length
            ? needs.map(t => `<span class="blood-pill ${t.replace("+", "pos").replace("-", "neg")}">${t}</span>`).join("")
            : `<span class="muted small">Rumah sakit belum menandai golongan tertentu — stok sedang dipantau.</span>`}
        </div>
        <div class="action-row wrap broadcast-actions">
          <a class="btn btn-sm btn-primary" href="#/broadcast/stock/${encodeURIComponent(id)}">Lihat Siaran</a>
          ${feedShareButtons("stock", id, url, feedShareText("stock", data, url))}
        </div>
      </div>
    </div>`;
}

function renderBroadcastFeed(page) {
  page.innerHTML = `
    <div id="bc-content">
      <div class="card"><div class="card-inner loading">Memuat siaran aktif…</div></div>
    </div>`;

  onNodes([
    { key: ["emergency_requests"], path: "emergency_requests" },
    { key: ["normal_broadcasts"], path: "normal_broadcasts" },
  ], (root) => {
    const host = page.querySelector("#bc-content");
    if (!host) return;
    const emergencies = Object.entries(root.emergency_requests || {})
      .filter(([, r]) => r && r.status === "ACTIVE")
      .sort((a, b) => (a[1].urgencyLevel || 3) - (b[1].urgencyLevel || 3) || (b[1].timestamp || 0) - (a[1].timestamp || 0));
    const stocks = Object.entries(root.normal_broadcasts || {})
      .filter(([, b]) => b && b.status === "ACTIVE")
      .sort((a, b) => (b[1].updatedAt || b[1].timestamp || 0) - (a[1].updatedAt || a[1].timestamp || 0));

    if (!emergencies.length && !stocks.length) {
      host.innerHTML = `<div class="empty">🌾 Belum ada siaran darurat atau stok rutin yang aktif. Coba lagi nanti.</div>`;
      return;
    }

    host.innerHTML = `
      ${emergencies.length ? `
        <section>
          <div class="section-head">
            <h3>🚨 Darurat Aktif</h3>
            <span class="muted">${emergencies.length} siaran</span>
          </div>
          <div class="feed">${emergencies.map(([id, r]) => emergencyFeedCard(id, r)).join("")}</div>
        </section>` : ""}
      ${stocks.length ? `
        <section>
          <div class="section-head">
            <h3>🏥 Butuh Stok Darah Rutin</h3>
            <span class="muted">${stocks.length} siaran</span>
          </div>
          <div class="feed">${stocks.map(([id, b]) => stockFeedCard(id, b)).join("")}</div>
        </section>` : ""}`;
    bindFeedActions(host);
  }, () => {
    const host = page.querySelector("#bc-content");
    if (!host) return;
    host.innerHTML = `
      <div class="card"><div class="card-inner center">
        <h3>⚠️ Siaran belum dapat dimuat</h3>
        <p class="muted">Periksa koneksi internet Anda, lalu muat ulang halaman ini.</p>
        <button type="button" class="btn btn-primary" id="bc-retry">🔄 Muat Ulang</button>
      </div></div>`;
    const retry = page.querySelector("#bc-retry");
    if (retry) retry.onclick = () => runRoute();
  });
}

registerRoute("broadcast", (view, params) => {
  const page = renderBroadcastShell(view);
  const kindRaw = decodeRoutePart(params[0]);
  const id = decodeRoutePart(params[1]);
  const kind = kindRaw === "stock" ? "stock" : "emergency";

  const backLink = App.isGuest && id
    ? `<a class="btn btn-sm btn-ghost" href="#/broadcast">← Semua Siaran</a>`
    : App.user && !App.isGuest
      ? `<a class="btn btn-sm btn-ghost" href="${defaultRouteForRole(App.profile && App.profile.role)}">← Beranda</a>`
      : "";
  page.innerHTML = `
    <div class="section-head">
      <div>
        <h3>📢 Siaran Donor Darah</h3>
        <small class="muted">${id ? "Tautan publik · informasi read-only" : "Jelajahi siaran darurat & stok rutin · read-only"}</small>
      </div>
      ${backLink}
    </div>
    ${broadcastGuestNotice()}
    <div id="bc-content">
      <div class="card"><div class="card-inner loading">Memuat informasi siaran…</div></div>
    </div>`;

  if (!id) {
    renderBroadcastFeed(page);
    return;
  }

  const ref = db.ref(kind === "stock" ? "normal_broadcasts/" + id : "emergency_requests/" + id);
  const currentUrl = absoluteAppUrl(`#/broadcast/${kind}/${encodeURIComponent(id)}`);

  onValue(ref, (snap) => {
    const data = snap.val();
    const host = page.querySelector("#bc-content");
    if (!host) return;

    if (!data) {
      host.innerHTML = `
        <div class="card"><div class="card-inner center">
          <h3>📭 Siaran tidak ditemukan</h3>
          <p class="muted">Siaran mungkin sudah dihapus atau tautannya tidak valid.</p>
          <a class="btn btn-primary" href="${App.isGuest ? "#/broadcast" : App.user ? defaultRouteForRole(App.profile && App.profile.role) : "#/login"}">${App.isGuest ? "Lihat Semua Siaran" : App.user ? "Ke Beranda" : "Masuk / Daftar"}</a>
        </div></div>`;
      return;
    }

    if (kind === "emergency") {
      const active = data.status === "ACTIVE";
      const blood = String(data.bloodType || "-");
      const urgent = urgencyBadge(data.urgency);
      const shareText = feedShareText("emergency", data, currentUrl);
      host.innerHTML = `
        <div class="card broadcast-card">
          <div class="card-inner">
            <div class="broadcast-head">
              <div>
                <div class="chip-row">${urgent} ${statusBadge(data.status || "ACTIVE")}</div>
                <h3>🏥 ${esc(data.hospitalName || "Rumah Sakit")}</h3>
                <small class="muted">📍 ${esc(data.locationLabel || "Lokasi belum diatur")}</small>
              </div>
              <span class="blood-pill big ${blood.replace("+", "pos").replace("-", "neg")}">${esc(blood)}</span>
            </div>

            <div class="stat-row broadcast-stats">
              <div class="stat"><small>Kebutuhan (terkumpul)</small><strong>${Math.min(broadcastCollectedBags(data), broadcastTargetBags(data))} / ${broadcastTargetBags(data)} kantong</strong></div>
              <div class="stat"><small>Dibuat</small><strong>${data.timestamp ? fmtAgo(data.timestamp) : "-"}</strong></div>
              <div class="stat"><small>Status</small><strong>${active ? "Masih aktif" : esc(statusLabel(data.status))}</strong></div>
            </div>

            ${data.message ? `<blockquote class="note">${esc(data.message)}</blockquote>` : ""}
            ${!active ? `<div class="banner warn">Siaran ini sudah tidak aktif. Informasi tetap ditampilkan untuk arsip read-only.</div>` : ""}

            ${broadcastActionButtons({ kind: "emergency", id, hospitalId: data.hospitalId || "" })}
          </div>
        </div>`;
      bindBroadcastActions(page, {
        kind: "emergency",
        id,
        hospitalId: data.hospitalId || "",
        url: currentUrl,
        shareText,
      });
      return;
    }

    // Info stok rutin
    const needs = BLOOD_TYPES.filter(t => (data.needs || {})[t]);
    const active = data.status === "ACTIVE";
    const shareText = feedShareText("stock", data, currentUrl);
    host.innerHTML = `
      <div class="card broadcast-card">
        <div class="card-inner">
          <div class="broadcast-head">
            <div>
              <div class="chip-row">${statusBadge(data.status || "ACTIVE")}<span class="badge badge-info">Stok Rutin</span></div>
              <h3>🏥 ${esc(data.hospitalName || "Rumah Sakit")}</h3>
              <small class="muted">📍 ${esc(data.locationLabel || "Lokasi belum diatur")}</small>
            </div>
            <span class="broadcast-icon">📦</span>
          </div>

          <h4 class="form-sub">Golongan darah yang dibutuhkan</h4>
          <div class="chip-row broadcast-needs">
            ${needs.length
              ? needs.map(t => `<span class="blood-pill ${t.replace("+", "pos").replace("-", "neg")}">${t}</span>`).join("")
              : `<span class="muted small">Rumah sakit belum menandai golongan tertentu — stok sedang dipantau.</span>`}
          </div>
          ${!active ? `<div class="banner warn">Info stok ini sudah tidak aktif. Data ditampilkan sebagai arsip read-only.</div>` : ""}

          ${broadcastActionButtons({ kind: "stock", id, hospitalId: data.hospitalId || id })}
        </div>
      </div>`;
    bindBroadcastActions(page, {
      kind: "stock",
      id,
      hospitalId: data.hospitalId || id,
      url: currentUrl,
      shareText,
    });
  }, () => {
    const host = page.querySelector("#bc-content");
    if (!host) return;
    host.innerHTML = `
      <div class="card"><div class="card-inner center">
        <h3>⚠️ Siaran belum dapat dimuat</h3>
        <p class="muted">Periksa koneksi internet Anda, lalu muat ulang halaman ini.</p>
        <button type="button" class="btn btn-primary" id="bc-retry">🔄 Muat Ulang</button>
      </div></div>`;
    const retry = page.querySelector("#bc-retry");
    if (retry) retry.onclick = () => runRoute();
  });
});
