// Helper bersama: kompatibilitas darah, kelayakan donor, util format, geolokasi, QR, peta.

// ---------------------------------------------------------------- Matrix ABO/Rh
const BloodCompatibility = (() => {
  const MATRIX = {
    "O-": ["O-","O+","A-","A+","B-","B+","AB-","AB+"],
    "O+": ["O+","A+","B+","AB+"],
    "A-": ["A-","A+","AB-","AB+"],
    "A+": ["A+","AB+"],
    "B-": ["B-","B+","AB-","AB+"],
    "B+": ["B+","AB+"],
    "AB-": ["AB-","AB+"],
    "AB+": ["AB+"]
  };
  return {
    canDonateTo(donor, recipient) {
      const list = MATRIX[donor];
      return !!(list && list.includes(recipient));
    },
    donorsFor(recipient) {
      return BLOOD_TYPES.filter(d => this.canDonateTo(d, recipient));
    },
    hospitalNeedsDonor(donorBlood, neededList) {
      return neededList.some(t => this.canDonateTo(donorBlood, t));
    }
  };
})();

// ---------------------------------------------------------------- Kelayakan donor
const DonorEligibility = (() => {
  function parseFlexibleDate(raw) {
    if (!raw) return null;
    const clean = String(raw).trim();
    if (!clean || clean === "-" || clean.toLowerCase() === "belum pernah donor") return null;
    // dd MMM yyyy (Indonesia & Inggris), dd/MM/yyyy, yyyy-MM-dd, dd-MM-yyyy
    const months = { jan:0, feb:1, mar:2, apr:3, mei:4, may:4, jun:5, jul:6, agu:7, aug:7, sep:8, okt:9, oct:9, nov:10, des:11, dec:11 };
    let m = clean.match(/^(\d{1,2})[ \-\/]([A-Za-z]+)[ \-\/](\d{4})$/);
    if (m) {
      const mi = months[m[2].slice(0, 3).toLowerCase()];
      if (mi !== undefined) return new Date(+m[3], mi, +m[1]);
    }
    m = clean.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
    m = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    return null;
  }

  function parseNumeric(val) {
    if (val == null) return -1;
    if (typeof val === "number") return val;
    const s = String(val).replace(/[^0-9.,]/g, "").replace(/,/g, ".");
    if (!s) return -1;
    const n = parseFloat(s);
    return isNaN(n) ? -1 : n;
  }

  function extractAge(user, now) {
    if (user.age && +user.age > 0) return Math.floor(+user.age);
    const dobRaw = user.birthDate || user.dob;
    const d = parseFlexibleDate(dobRaw);
    if (d) {
      let age = now.getFullYear() - d.getFullYear();
      const md = now.getMonth() - d.getMonth();
      if (md < 0 || (md === 0 && now.getDate() < d.getDate())) age--;
      return age;
    }
    return 0;
  }

  /**
   * evaluate(usersRoot, uid) — usersRoot: snapshot value dari /Users
   * Mengikuti DonorEligibilityHelper.java (7 kriteria).
   */
  function evaluate(users, donorHistory, uid) {
    const user = (users || {})[uid] || {};
    const now = new Date();

    // 1. Penangguhan pasca gagal checkup RS (24 jam)
    const deferralUntil = user.offlineDeferralUntil;
    if (deferralUntil && deferralUntil > Date.now()) {
      const until = fmtDateTime(deferralUntil);
      const reason = user.offlineDeferralReason
        ? `${user.offlineDeferralReason}. Dapat mencoba kembali setelah ${until}.`
        : `Belum lolos pemeriksaan fisik RS. Dapat mencoba kembali setelah ${until}.`;
      return { eligible: false, badge: "Tidak layak", reason };
    }

    // 2. Jeda minimal 2 bulan + 1 hari sejak donor terakhir
    const lastDonDate = parseFlexibleDate(user.lastDonationDate);
    if (lastDonDate) {
      const minNext = new Date(lastDonDate);
      minNext.setMonth(minNext.getMonth() + 2);
      minNext.setDate(minNext.getDate() + 1);
      minNext.setHours(0, 0, 0, 0);
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (today < minNext) {
        return {
          eligible: false, badge: "Tidak layak",
          reason: `Jeda minimal 2 bulan sejak donor terakhir (${user.lastDonationDate}) belum terpenuhi. Baru layak donor mulai ${fmtDate(minNext.getTime())}.`
        };
      }
    }

    // 3. Berat minimal 45 kg
    const weightKg = parseNumeric(user.weight);
    if (weightKg > 0 && weightKg < 45) {
      return { eligible: false, badge: "Tidak layak", reason: `Berat badan Anda (${weightKg} kg) di bawah batas minimal donor darah (45 kg).` };
    }

    // 4. Tinggi minimal 145 cm & IMT >= 17
    const heightCm = parseNumeric(user.height);
    if (heightCm > 0 && heightCm < 145) {
      return { eligible: false, badge: "Tidak layak", reason: `Tinggi badan Anda (${heightCm} cm) di bawah batas minimal donor darah (145 cm).` };
    }
    if (weightKg > 0 && heightCm >= 145) {
      const bmi = weightKg / Math.pow(heightCm / 100, 2);
      if (bmi < 17) {
        return { eligible: false, badge: "Tidak layak", reason: `Indeks Massa Tubuh (IMT ${bmi.toFixed(1)}) terlalu rendah untuk keamanan volume pengambilan darah.` };
      }
    }

    // 5. Usia 17–60 tahun
    const age = extractAge(user, now);
    if (age > 0 && (age < 17 || age > 60)) {
      return { eligible: false, badge: "Tidak layak", reason: `Usia pendonor (${age} tahun) berada di luar rentang syarat medis (17–60 tahun).` };
    }

    // 6. Maksimal 5x donor dalam 365 hari terakhir (hanya donor yang berhasil)
    const hist = (donorHistory || {})[uid] || {};
    const oneYearAgo = Date.now() - 365 * 24 * 3600 * 1000;
    let countLastYear = 0;
    for (const k in hist) {
      const h = hist[k] || {};
      const status = String(h.status || "BERHASIL").toUpperCase();
      if (status === "GAGAL" || status === "DIBATALKAN" || status === "DITOLAK") continue;
      if (h.timestamp >= oneYearAgo) countLastYear++;
    }
    if (countLastYear >= 5) {
      return { eligible: false, badge: "Tidak layak", reason: "Anda telah mencapai batas maksimal 5 kali donor darah dalam 12 bulan terakhir." };
    }

    // 7. Verifikasi akun (pending / ditolak tidak boleh donor)
    const verif = String(user.isVerified || "").toLowerCase();
    if (verif === "false" || verif === "rejected") {
      return {
        eligible: false, badge: "Tidak layak",
        reason: verif === "rejected"
          ? "Verifikasi KYC akun Anda ditolak. Silakan perbaiki data dan ajukan verifikasi ulang."
          : "Akun pendonor Anda belum terverifikasi."
      };
    }

    return { eligible: true, badge: "Layak donor", reason: "Memenuhi seluruh kriteria donor darah." };
  }

  return { evaluate, parseFlexibleDate, parseNumeric, extractAge };
})();

// ---------------------------------------------------------------- Util umum
const MONTHS_ID = ["Jan","Feb","Mar","Apr","Mei","Jun","Jul","Agu","Sep","Okt","Nov","Des"];

function fmtDate(ts) {
  const d = new Date(ts);
  return `${String(d.getDate()).padStart(2, "0")} ${MONTHS_ID[d.getMonth()]} ${d.getFullYear()}`;
}
function fmtTime(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function fmtDateTime(ts) { return `${fmtDate(ts)}, ${fmtTime(ts)}`; }
function fmtAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "baru saja";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} menit lalu`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} jam lalu`;
  return `${Math.floor(h / 24)} hari lalu`;
}
function fmtElapsed(ts) {
  let s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  const h = String(Math.floor(s / 3600)).padStart(2, "0");
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${h}:${m}:${ss}`;
}
function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// URL absolut untuk tautan hash (dipakai tombol bagikan broadcast).
function absoluteAppUrl(hashPath) {
  const base = location.href.split("#")[0];
  const clean = String(hashPath || "").startsWith("#") ? String(hashPath) : "#" + String(hashPath || "");
  return base + clean;
}

// Salin teks dengan fallback textarea (tetap bekerja saat Clipboard API tidak tersedia).
async function copyTextToClipboard(text) {
  const value = String(text == null ? "" : text);
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch (e) { /* lanjut ke fallback */ }

  const ta = document.createElement("textarea");
  ta.value = value;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.top = "-1000px";
  ta.style.left = "-1000px";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
  ta.remove();
  if (ok) return true;
  throw new Error("clipboard unavailable");
}

// Salin + feedback toast. Bila clipboard diblokir, tampilkan modal untuk salin manual.
async function copyTextWithFeedback(text, opts = {}) {
  const successMessage = opts.successMessage || "Tautan disalin ke clipboard.";
  try {
    await copyTextToClipboard(text);
    toast(successMessage, "success");
    return true;
  } catch (err) {
    toast("Clipboard tidak tersedia — silakan salin manual dari jendela yang muncul.", "info");
    modal({
      title: opts.title || "Salin Tautan Broadcast",
      wide: true,
      body: `<p class="muted small">Pilih seluruh isi kolom di bawah lalu salin secara manual.</p>
        <input class="input" readonly value="${esc(text)}" onclick="this.select()">`,
      actions: [{ label: "Tutup", primary: true }],
    });
    return false;
  }
}

// Web Share API bila tersedia, lalu fallback salin tautan.
async function shareLinkWithFeedback(opts = {}) {
  const url = String(opts.url || "");
  if (navigator.share) {
    try {
      await navigator.share({
        title: opts.title || "BloodDonorSSS",
        text: opts.text || "",
        url,
      });
      toast(opts.successMessage || "Tautan broadcast dibagikan.", "success");
      return true;
    } catch (err) {
      // Pengguna menutup dialog share: jangan paksa salin ke clipboard.
      if (err && err.name === "AbortError") return false;
    }
  }
  return copyTextWithFeedback(url, {
    successMessage: opts.copiedMessage || "Tautan broadcast disalin ke clipboard.",
    title: opts.fallbackTitle || "Salin Tautan Broadcast",
  });
}
function roomIdFor(a, b) {
  return a < b ? `${a}_${b}` : `${b}_${a}`;
}
function haversineKm(la1, lo1, la2, lo2) {
  const R = 6371;
  const dLa = (la2 - la1) * Math.PI / 180;
  const dLo = (lo2 - lo1) * Math.PI / 180;
  const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * Math.PI / 180) * Math.cos(la2 * Math.PI / 180) * Math.sin(dLo / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Rescale + encode foto KYC ke Base64 JPEG (maks lebar 480px, kualitas 70%) —
// format sama dengan encodeBitmapToBase64 di aplikasi Android.
function fileToScaledBase64(file, maxWidth = 480) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const w = Math.min(maxWidth, img.width);
        const h = Math.max(1, Math.round(img.height * (w / img.width)));
        const canvas = document.createElement("canvas");
        canvas.width = w; canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", 0.7).split(",")[1]);
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ---------------------------------------------------------------- Geolokasi
function getCurrentPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("Geolokasi tidak didukung browser"));
    navigator.geolocation.getCurrentPosition(
      p => resolve({
        lat: p.coords.latitude,
        lng: p.coords.longitude,
        accuracy: (p.coords.accuracy != null && isFinite(p.coords.accuracy)) ? p.coords.accuracy : null,
        timestamp: p.timestamp || Date.now(),
      }),
      e => reject(e), { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    );
  });
}

// ---------------------------------------------------------------- QR
function renderQR(container, text, size = 260) {
  container.innerHTML = "";
  if (typeof QRCode === "undefined") {
    container.textContent = "QR tidak dapat dimuat. Periksa koneksi lalu muat ulang halaman.";
    return;
  }
  const holder = document.createElement("div");
  holder.style.cssText = `background:#fff;padding:12px;border-radius:12px;display:inline-block`;
  container.appendChild(holder);
  new QRCode(holder, { text, width: size, height: size, correctLevel: QRCode.CorrectLevel.M });
}

// Scanner QR via kamera (jsQR). Mengembalikan fungsi stop().
function startQrScanner(videoEl, onDetect, onError) {
  let stream = null, raf = 0, stopped = false;
  (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    } catch (e) {
      if (onError) onError(e);
      return;
    }
    videoEl.srcObject = stream;
    videoEl.setAttribute("playsinline", "true");
    try {
      await videoEl.play();
    } catch (e) {
      // play() bisa ditolak (autoplay policy / kamera dipakai proses lain).
      // Matikan stream agar kamera tidak menyala tanpa preview.
      if (stream) stream.getTracks().forEach(t => t.stop());
      if (onError) onError(e);
      return;
    }
    const canvas = document.createElement("canvas");
    if (typeof jsQR !== "function") {
      if (stream) stream.getTracks().forEach(t => t.stop());
      if (onError) onError(new Error("Pemindai QR tidak tersedia (CDN gagal dimuat)"));
      return;
    }
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const tick = () => {
      if (stopped) return;
      if (videoEl.readyState === videoEl.HAVE_ENOUGH_DATA) {
        canvas.width = videoEl.videoWidth;
        canvas.height = videoEl.videoHeight;
        ctx.drawImage(videoEl, 0, 0);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
        if (code && code.data) { onDetect(code.data); }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  })();
  return () => { stopped = true; cancelAnimationFrame(raf); if (stream) stream.getTracks().forEach(t => t.stop()); };
}

// ---------------------------------------------------------------- OSRM routing (gratis)
async function fetchRoute(startLat, startLng, endLat, endLng) {
  const distKm = haversineKm(startLat, startLng, endLat, endLng);
  const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), 8000) : 0;
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${startLng},${startLat};${endLng},${endLat}?overview=full&geometries=geojson`;
    const res = await fetch(url, ctl ? { signal: ctl.signal } : undefined);
    const data = await res.json();
    if (data.routes && data.routes.length) {
      const r = data.routes[0];
      return { meters: r.distance, seconds: r.duration, coords: r.geometry.coordinates.map(c => [c[1], c[0]]) };
    }
  } catch (e) { /* fallback garis lurus */ }
  finally { if (timer) clearTimeout(timer); }
  return {
    meters: distKm * 1000,
    seconds: distKm * 3600 / 40,
    coords: [[startLat, startLng], [endLat, endLng]]
  };
}

function fmtEta(seconds) {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} menit`;
  return `${Math.floor(m / 60)} jam ${m % 60} menit`;
}

// ---------------------------------------------------------------- Komponen form
// Daftar provinsi & kota besar (untuk datalist autocomplete alamat / tempat lahir)
const ID_PROVINCES = ["Aceh","Sumatera Utara","Sumatera Barat","Riau","Kepulauan Riau","Jambi","Sumatera Selatan","Bengkulu","Lampung","Kepulauan Bangka Belitung","DKI Jakarta","Jawa Barat","Jawa Tengah","DI Yogyakarta","Jawa Timur","Banten","Bali","Nusa Tenggara Barat","Nusa Tenggara Timur","Kalimantan Barat","Kalimantan Tengah","Kalimantan Selatan","Kalimantan Timur","Kalimantan Utara","Sulawesi Utara","Gorontalo","Sulawesi Tengah","Sulawesi Barat","Sulawesi Selatan","Sulawesi Tenggara","Maluku","Maluku Utara","Papua","Papua Barat"];
const ID_CITIES = ["Jakarta","Bandung","Bekasi","Bogor","Depok","Cimahi","Semarang","Solo","Magelang","Yogyakarta","Surabaya","Malang","Sidoarjo","Gresik","Kediri","Serang","Tangerang","Tangerang Selatan","Cilegon","Denpasar","Mataram","Kupang","Pontianak","Palangka Raya","Banjarmasin","Samarinda","Balikpapan","Tarakan","Makassar","Parepare","Palu","Manado","Gorontalo","Mamuju","Kendari","Ambon","Ternate","Jayapura","Sorong","Banda Aceh","Medan","Padang","Pekanbaru","Batam","Tanjung Pinang","Jambi","Palembang","Lubuklinggau","Bengkulu","Bandar Lampung","Metro","Pangkalpinang","Cirebon","Sukabumi","Tasikmalaya","Purwokerto","Cilacap","Klaten","Salatiga","Madiun","Jember","Probolinggo","Batang","Tegal"];

/** Normalisasi nomor HP Indonesia: 08xx / 8xx / 62xx → +628xx. */
function normalizePhone(raw) {
  let s = String(raw || "").replace(/[^\d+]/g, "");
  if (s.startsWith("+")) return s;
  if (s.startsWith("0")) return "+62" + s.slice(1);
  if (s.startsWith("62")) return "+" + s;
  if (s.startsWith("8")) return "+62" + s;
  return "+62" + s;
}

/** Cek status ketentuan password (5 aturan, sama dengan Android). */
function pwChecks(pw) {
  return [
    { key: "len", ok: (pw || "").length >= 8, label: "Min. 8 karakter" },
    { key: "low", ok: /[a-z]/.test(pw || ""), label: "Huruf kecil" },
    { key: "up", ok: /[A-Z]/.test(pw || ""), label: "Huruf besar" },
    { key: "num", ok: /[0-9]/.test(pw || ""), label: "Angka" },
    { key: "sym", ok: /[@#$%^&+=!]/.test(pw || ""), label: "Simbol (@#$%^&+=!)" },
  ];
}
function pwValid(pw) { return PASSWORD_RE.test(pw || ""); }

/**
 * Pasangan input password + konfirmasi dengan toggle mata dan indikator aturan live.
 * markup: <div data-pw id="X"></div>, lalu bindPasswordPair(root) — di dalam root
 * harus ada input#X dan input#X-confirm.
 */
function pwFieldHTML(id, placeholder) {
  return `
    <div class="pw-wrap">
      <input class="input" id="${id}" type="password" placeholder="${placeholder}" autocomplete="new-password" required>
      <button type="button" class="pw-eye" data-eye="${id}" aria-label="Tampilkan password">👁</button>
    </div>
    <div class="pw-wrap">
      <input class="input" id="${id}-confirm" type="password" placeholder="Ketik ulang password" autocomplete="new-password" required>
      <button type="button" class="pw-eye" data-eye="${id}-confirm" aria-label="Tampilkan password">👁</button>
    </div>
    <ul class="pw-rules" data-rules="${id}">
      ${pwChecks("").map(c => `<li data-rule="${c.key}">${c.label}</li>`).join("")}
    </ul>
    <small class="hint" data-pwmsg="${id}"></small>`;
}

function bindPasswordPair(root, id) {
  const pw = root.querySelector("#" + id);
  const conf = root.querySelector("#" + id + "-confirm");
  const rules = root.querySelector(`[data-rules="${id}"]`);
  const msg = root.querySelector(`[data-pwmsg="${id}"]`);

  // toggle mata
  root.querySelectorAll(`[data-eye="${id}"], [data-eye="${id}-confirm"]`).forEach(btn => {
    btn.onclick = () => {
      const target = root.querySelector("#" + btn.dataset.eye);
      const show = target.type === "password";
      target.type = show ? "text" : "password";
      btn.textContent = show ? "🙈" : "👁";
    };
  });

  function refresh() {
    if (rules) {
      pwChecks(pw.value).forEach(c => {
        const li = rules.querySelector(`[data-rule="${c.key}"]`);
        if (li) li.classList.toggle("ok", c.ok);
      });
    }
    if (msg) {
      if (conf.value && conf.value !== pw.value) msg.textContent = "✕ Konfirmasi password belum sama";
      else if (pwValid(pw.value) && conf.value === pw.value) msg.textContent = "✓ Password valid";
      else msg.textContent = "";
    }
  }
  [pw, conf].forEach(i => i.addEventListener("input", refresh));
  refresh();
  return { valid: () => pwValid(pw.value) && conf.value === pw.value };
}

/** Datalist alamat Indonesia (dipakai di semua form alamat). */
function datalistHTML() {
  return `
    <datalist id="dl-provinces">${ID_PROVINCES.map(p => `<option value="${p}">`).join("")}</datalist>
    <datalist id="dl-cities">${ID_CITIES.map(c => `<option value="${c}">`).join("")}</datalist>`;
}

