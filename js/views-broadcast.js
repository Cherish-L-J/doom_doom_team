// Halaman siaran publik (broadcast link): dapat dibuka tamu secara read-only.
// Tidak ada aksi tulis di sini; fitur donor/peta/chat selalu diarahkan ke login/daftar
// untuk tamu, dan hanya menampilkan data siaran yang memang dibagikan.

function decodeRoutePart(raw) {
  try { return decodeURIComponent(String(raw || "")); } catch (e) { return String(raw || ""); }
}

function renderBroadcastShell(view) {
  if (App.user) return renderShell(view);

  // Shell khusus tamu: tanpa bottom nav dan tanpa tautan ke area terproteksi.
  view.innerHTML = `
    <header class="topbar guest-topbar">
      <div class="topbar-inner">
        <a class="brand" href="#/login"><span class="brand-drop">🩸</span> Donor Darah <small>&amp; Obat Langka</small></a>
        <div class="topbar-right">
          <span class="chip chip-warn">👁️ Mode Tamu</span>
          <a class="btn btn-sm btn-ghost" href="#/login">Masuk</a>
          <a class="btn btn-sm btn-primary" href="#/register">Daftar</a>
        </div>
      </div>
    </header>
    <main class="page page-broadcast" id="page"></main>`;
  return view.querySelector("#page");
}

function broadcastGuestNotice() {
  if (App.user) return "";
  return `
    <div class="guest-banner">
      <span class="guest-banner-icon">🔒</span>
      <div>
        <strong>Mode Tamu — hanya baca</strong>
        <small>Anda dapat melihat isi siaran. Untuk mendonor, membuka peta/radar, chat,
          atau mengubah data, silakan masuk atau daftar terlebih dahulu.</small>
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
      if (!App.user) {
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

registerRoute("broadcast", (view, params) => {
  const page = renderBroadcastShell(view);
  page.innerHTML = `
    <div class="section-head">
      <div>
        <h3>📢 Siaran Donor Darah</h3>
        <small class="muted">Tautan publik · informasi read-only</small>
      </div>
      ${App.user ? `<a class="btn btn-sm btn-ghost" href="${defaultRouteForRole(App.profile && App.profile.role)}">← Beranda</a>` : ""}
    </div>
    ${broadcastGuestNotice()}
    <div id="bc-content">
      <div class="card"><div class="card-inner loading">Memuat informasi siaran…</div></div>
    </div>`;

  const kindRaw = decodeRoutePart(params[0]);
  const id = decodeRoutePart(params[1]);
  const kind = kindRaw === "stock" ? "stock" : "emergency";
  if (!id) {
    page.querySelector("#bc-content").innerHTML = `
      <div class="card"><div class="card-inner center">
        <h3>🔗 Tautan tidak lengkap</h3>
        <p class="muted">Tautan siaran ini tidak memiliki ID. Minta pengirim membagikan ulang tautan broadcast.</p>
        <a class="btn btn-primary" href="${App.user ? defaultRouteForRole(App.profile && App.profile.role) : "#/login"}">${App.user ? "Ke Beranda" : "Masuk"}</a>
      </div></div>`;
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
          <a class="btn btn-primary" href="${App.user ? defaultRouteForRole(App.profile && App.profile.role) : "#/login"}">${App.user ? "Ke Beranda" : "Masuk / Daftar"}</a>
        </div></div>`;
      return;
    }

    if (kind === "emergency") {
      const active = data.status === "ACTIVE";
      const blood = String(data.bloodType || "-");
      const urgent = urgencyBadge(data.urgency);
      const shareText = `🚨 ${active ? "DIBUTUHKAN" : "SIARAN"} DONOR DARAH ${blood} (${broadcastTargetBags(data)} kantong)\n🏥 ${data.hospitalName || "Rumah Sakit"}${data.locationLabel ? " — " + data.locationLabel : ""}${data.message ? "\n📝 " + data.message : ""}\n\n${currentUrl}`;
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
    const shareText = `🏥 INFO KEBUTUHAN STOK DARAH RUTIN\nRS: ${data.hospitalName || "Rumah Sakit"}\n📍 Lokasi: ${data.locationLabel || "-"}\n🩸 Golongan dibutuhkan: ${needs.length ? needs.join(", ") : "Sesuai stok menipis"}\n\n${currentUrl}`;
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
