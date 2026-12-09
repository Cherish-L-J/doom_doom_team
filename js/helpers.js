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
    const s = String(val).replace(/[^0-9.,]/g, "").replace(",", ".");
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

    // 6. Maksimal 5x donor dalam 365 hari terakhir
    const hist = (donorHistory || {})[uid] || {};
    const oneYearAgo = Date.now() - 365 * 24 * 3600 * 1000;
    let countLastYear = 0;
    for (const k in hist) {
      if (hist[k].timestamp >= oneYearAgo) countLastYear++;
    }
    if (countLastYear >= 5) {
      return { eligible: false, badge: "Tidak layak", reason: "Anda telah mencapai batas maksimal 5 kali donor darah dalam 12 bulan terakhir." };
    }

    // 7. Verifikasi akun
    if (String(user.isVerified).toLowerCase() === "false") {
      return { eligible: false, badge: "Tidak layak", reason: "Akun pendonor Anda belum terverifikasi." };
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
      p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      e => reject(e), { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    );
  });
}

// ---------------------------------------------------------------- QR
function renderQR(container, text, size = 260) {
  container.innerHTML = "";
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
    await videoEl.play();
    const canvas = document.createElement("canvas");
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
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${startLng},${startLat};${endLng},${endLat}?overview=full&geometries=geojson`;
    const res = await fetch(url);
    const data = await res.json();
    if (data.routes && data.routes.length) {
      const r = data.routes[0];
      return { meters: r.distance, seconds: r.duration, coords: r.geometry.coordinates.map(c => [c[1], c[0]]) };
    }
  } catch (e) { /* fallback garis lurus */ }
  return {
    meters: haversineKm(startLat, startLng, endLat, endLng) * 1000,
    seconds: haversineKm(startLat, startLng, endLat, endLng) * 3600 / 40,
    coords: [[startLat, startLng], [endLat, endLng]]
  };
}

function fmtEta(seconds) {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} menit`;
  return `${Math.floor(m / 60)} jam ${m % 60} menit`;
}

<<<<<<< HEAD
// ---------------------------------------------------------------- Normalisasi HP (+62) & Tanggal
function normalizeIdPhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "").replace(/^(?:62|0)+/, "");
  return digits ? "+62" + digits : "";
}

function extractLocalIdPhone(stored) {
  return String(stored || "").replace(/\D/g, "").replace(/^(?:62|0)+/, "");
}

function bindIdPhoneInput(inputEl) {
  if (!inputEl) return;
  const clean = () => {
    const cleaned = inputEl.value.replace(/\D/g, "").replace(/^(?:62|0)+/, "");
    if (inputEl.value !== cleaned) inputEl.value = cleaned;
  };
  inputEl.addEventListener("input", clean);
  inputEl.addEventListener("paste", () => setTimeout(clean, 0));
  clean();
}

function phoneFieldHtml({ id, label, placeholder = "81234567890", value = "", required = true }) {
  return `
    <label class="field"><span>${esc(label)}</span>
      <div class="phone-wrap">
        <span class="phone-prefix">+62</span>
        <input class="input phone-input" id="${esc(id)}" type="tel" inputmode="numeric"
          placeholder="${esc(placeholder)}" value="${esc(extractLocalIdPhone(value))}" ${required ? "required" : ""}>
      </div>
    </label>`;
}

function isoToIdDate(iso) {
  if (!iso) return "";
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

function idDateToIso(str) {
  if (!str) return "";
  const d = DonorEligibility.parseFlexibleDate(str);
  if (!d) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ---------------------------------------------------------------- Password toggle & real-time checklist
const PASSWORD_RULES = [
  { id: "len", label: "Minimal 8 karakter", test: v => v.length >= 8 },
  { id: "upper", label: "Huruf besar (A–Z)", test: v => /[A-Z]/.test(v) },
  { id: "lower", label: "Huruf kecil (a–z)", test: v => /[a-z]/.test(v) },
  { id: "digit", label: "Angka (0–9)", test: v => /[0-9]/.test(v) },
  { id: "sym", label: "Simbol (mis. @#$%^&+=!)", test: v => /[^A-Za-z0-9\s]/.test(v) },
];

function isPasswordStrong(v) {
  return PASSWORD_RULES.every(r => r.test(v || ""));
}

function eyeSvg(visible) {
  return visible
    ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`
    : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
}

function pwFieldHtml({ id, label, placeholder = "Masukkan password", autocomplete = "current-password", extraHtml = "" }) {
  return `
    <label class="field"><span>${esc(label)}</span>
      <div class="pw-wrap">
        <input class="input pw-input" id="${esc(id)}" type="password" placeholder="${esc(placeholder)}" autocomplete="${esc(autocomplete)}" required>
        <button type="button" class="pw-toggle" aria-label="Tampilkan password" data-target="${esc(id)}">${eyeSvg(false)}</button>
      </div>
      ${extraHtml}
    </label>`;
}

function attachPasswordToggles(container) {
  container.querySelectorAll(".pw-toggle").forEach(btn => {
    btn.onclick = (e) => {
      e.preventDefault();
      const inp = container.querySelector("#" + btn.dataset.target);
      if (!inp) return;
      const show = inp.type === "password";
      inp.type = show ? "text" : "password";
      btn.innerHTML = eyeSvg(show);
      btn.setAttribute("aria-label", show ? "Sembunyikan password" : "Tampilkan password");
    };
  });
}

function pwChecklistHtml(prefix) {
  return `
    <ul class="pw-checklist" id="${esc(prefix)}-checklist">
      ${PASSWORD_RULES.map(r => `<li data-rule="${r.id}"><i>○</i><span>${esc(r.label)}</span></li>`).join("")}
    </ul>`;
}

function bindPasswordChecklist(passEl, checklistEl, confirmEl, matchEl) {
  if (!passEl) return;
  const updateRules = () => {
    const val = passEl.value || "";
    if (checklistEl) {
      PASSWORD_RULES.forEach(r => {
        const li = checklistEl.querySelector(`[data-rule="${r.id}"]`);
        if (!li) return;
        const ok = r.test(val);
        li.classList.toggle("ok", ok);
        li.querySelector("i").textContent = ok ? "✓" : "○";
      });
    }
    updateMatch();
  };
  const updateMatch = () => {
    if (!confirmEl || !matchEl) return;
    const p1 = passEl.value || "", p2 = confirmEl.value || "";
    if (!p2) {
      matchEl.textContent = "";
      matchEl.className = "pw-match";
    } else if (p1 === p2) {
      matchEl.textContent = "✓ Konfirmasi password cocok";
      matchEl.className = "pw-match ok";
    } else {
      matchEl.textContent = "✕ Password tidak cocok";
      matchEl.className = "pw-match err";
    }
  };
  passEl.addEventListener("input", updateRules);
  if (confirmEl) confirmEl.addEventListener("input", updateMatch);
  updateRules();
}

// ---------------------------------------------------------------- Autocomplete Alamat Indonesia
const ID_REGIONS = [
  { p: "DKI Jakarta", c: ["Jakarta Pusat", "Jakarta Utara", "Jakarta Barat", "Jakarta Selatan", "Jakarta Timur", "Kepulauan Seribu"] },
  { p: "Jawa Barat", c: ["Kota Bandung", "Kabupaten Bandung", "Kabupaten Bandung Barat", "Kota Bekasi", "Kabupaten Bekasi", "Kota Bogor", "Kabupaten Bogor", "Kota Depok", "Kota Cimahi", "Kota Cirebon", "Kabupaten Cirebon", "Kota Sukabumi", "Kota Tasikmalaya", "Kabupaten Karawang", "Kabupaten Garut", "Kabupaten Sumedang"] },
  { p: "Banten", c: ["Kota Tangerang", "Kota Tangerang Selatan", "Kabupaten Tangerang", "Kota Serang", "Kabupaten Serang", "Kota Cilegon", "Kabupaten Lebak", "Kabupaten Pandeglang"] },
  { p: "Jawa Tengah", c: ["Kota Semarang", "Kabupaten Semarang", "Kota Surakarta (Solo)", "Kota Magelang", "Kota Pekalongan", "Kota Salatiga", "Kota Tegal", "Kabupaten Banyumas", "Kabupaten Cilacap", "Kabupaten Klaten", "Kabupaten Kudus", "Kabupaten Sleman"] },
  { p: "DI Yogyakarta", c: ["Kota Yogyakarta", "Kabupaten Sleman", "Kabupaten Bantul", "Kabupaten Gunungkidul", "Kabupaten Kulon Progo"] },
  { p: "Jawa Timur", c: ["Kota Surabaya", "Kota Malang", "Kabupaten Malang", "Kabupaten Sidoarjo", "Kabupaten Gresik", "Kota Kediri", "Kota Madiun", "Kota Mojokerto", "Kota Pasuruan", "Kota Probolinggo", "Kota Batu", "Kabupaten Banyuwangi", "Kabupaten Jember"] },
  { p: "Bali", c: ["Kota Denpasar", "Kabupaten Badung", "Kabupaten Gianyar", "Kabupaten Tabanan", "Kabupaten Buleleng"] },
  { p: "Sumatera Utara", c: ["Kota Medan", "Kota Binjai", "Kota Pematangsiantar", "Kabupaten Deli Serdang", "Kota Tebing Tinggi"] },
  { p: "Sumatera Barat", c: ["Kota Padang", "Kota Bukittinggi", "Kota Payakumbuh", "Kota Pariaman", "Kabupaten Agam"] },
  { p: "Sumatera Selatan", c: ["Kota Palembang", "Kota Lubuklinggau", "Kota Prabumulih", "Kabupaten Banyuasin", "Kabupaten Ogan Ilir"] },
  { p: "Riau", c: ["Kota Pekanbaru", "Kota Dumai", "Kabupaten Kampar", "Kabupaten Siak"] },
  { p: "Kepulauan Riau", c: ["Kota Batam", "Kota Tanjungpinang", "Kabupaten Bintan", "Kabupaten Karimun"] },
  { p: "Aceh", c: ["Kota Banda Aceh", "Kota Lhokseumawe", "Kota Sabang", "Kabupaten Aceh Besar"] },
  { p: "Lampung", c: ["Kota Bandar Lampung", "Kota Metro", "Kabupaten Lampung Selatan", "Kabupaten Lampung Tengah"] },
  { p: "Jambi", c: ["Kota Jambi", "Kota Sungai Penuh", "Kabupaten Muaro Jambi"] },
  { p: "Bengkulu", c: ["Kota Bengkulu", "Kabupaten Rejang Lebong"] },
  { p: "Kepulauan Bangka Belitung", c: ["Kota Pangkalpinang", "Kabupaten Bangka", "Kabupaten Belitung"] },
  { p: "Kalimantan Barat", c: ["Kota Pontianak", "Kota Singkawang", "Kabupaten Kubu Raya"] },
  { p: "Kalimantan Tengah", c: ["Kota Palangka Raya", "Kabupaten Kotawaringin Timur"] },
  { p: "Kalimantan Selatan", c: ["Kota Banjarmasin", "Kota Banjarbaru", "Kabupaten Banjar"] },
  { p: "Kalimantan Timur", c: ["Kota Balikpapan", "Kota Samarinda", "Kota Bontang", "Kabupaten Kutai Kartanegara"] },
  { p: "Kalimantan Utara", c: ["Kota Tarakan", "Kabupaten Bulungan"] },
  { p: "Sulawesi Utara", c: ["Kota Manado", "Kota Bitung", "Kota Tomohon", "Kabupaten Minahasa"] },
  { p: "Sulawesi Tengah", c: ["Kota Palu", "Kabupaten Donggala"] },
  { p: "Sulawesi Selatan", c: ["Kota Makassar", "Kota Parepare", "Kota Palopo", "Kabupaten Gowa", "Kabupaten Maros"] },
  { p: "Sulawesi Tenggara", c: ["Kota Kendari", "Kota Baubau"] },
  { p: "Gorontalo", c: ["Kota Gorontalo", "Kabupaten Gorontalo"] },
  { p: "Sulawesi Barat", c: ["Kabupaten Mamuju", "Kabupaten Majene"] },
  { p: "Nusa Tenggara Barat", c: ["Kota Mataram", "Kota Bima", "Kabupaten Lombok Barat", "Kabupaten Lombok Tengah"] },
  { p: "Nusa Tenggara Timur", c: ["Kota Kupang", "Kabupaten Manggarai Barat"] },
  { p: "Maluku", c: ["Kota Ambon", "Kota Tual"] },
  { p: "Maluku Utara", c: ["Kota Ternate", "Kota Tidore Kepulauan"] },
  { p: "Papua", c: ["Kota Jayapura", "Kabupaten Jayapura"] },
  { p: "Papua Barat", c: ["Kabupaten Manokwari", "Kota Sorong"] },
  { p: "Papua Barat Daya", c: ["Kota Sorong", "Kabupaten Sorong"] },
  { p: "Papua Tengah", c: ["Kabupaten Nabire", "Kabupaten Mimika"] },
  { p: "Papua Pegunungan", c: ["Kabupaten Jayawijaya"] },
  { p: "Papua Selatan", c: ["Kabupaten Merauke"] },
];

const ID_DISTRICTS_SAMPLE = [
  { d: "Coblong", v: "Dago", c: "Kota Bandung", p: "Jawa Barat", z: "40135" },
  { d: "Bandung Wetan", v: "Citarum", c: "Kota Bandung", p: "Jawa Barat", z: "40115" },
  { d: "Sukajadi", v: "Pasteur", c: "Kota Bandung", p: "Jawa Barat", z: "40161" },
  { d: "Menteng", v: "Gondangdia", c: "Jakarta Pusat", p: "DKI Jakarta", z: "10350" },
  { d: "Kebayoran Baru", v: "Senayan", c: "Jakarta Selatan", p: "DKI Jakarta", z: "12190" },
  { d: "Setiabudi", v: "Kuningan Timur", c: "Jakarta Selatan", p: "DKI Jakarta", z: "12950" },
  { d: "Kelapa Gading", v: "Kelapa Gading Timur", c: "Jakarta Utara", p: "DKI Jakarta", z: "14240" },
  { d: "Gubeng", v: "Airlangga", c: "Kota Surabaya", p: "Jawa Timur", z: "60286" },
  { d: "Tegalsari", v: "Keputran", c: "Kota Surabaya", p: "Jawa Timur", z: "60265" },
  { d: "Semarang Tengah", v: "Sekayu", c: "Kota Semarang", p: "Jawa Tengah", z: "50132" },
  { d: "Gondokusuman", v: "Terban", c: "Kota Yogyakarta", p: "DI Yogyakarta", z: "55223" },
  { d: "Medan Baru", v: "Babura", c: "Kota Medan", p: "Sumatera Utara", z: "20154" },
  { d: "Denpasar Barat", v: "Dauh Puri Kauh", c: "Kota Denpasar", p: "Bali", z: "80113" },
  { d: "Tamalanrea", v: "Tamalanrea Indah", c: "Kota Makassar", p: "Sulawesi Selatan", z: "90245" },
];

function initAddressAutocomplete(container) {
  const provEl = container.querySelector("#a-province");
  const cityEl = container.querySelector("#a-city");
  const distEl = container.querySelector("#a-district");
  const villEl = container.querySelector("#a-village");
  const streetEl = container.querySelector("#a-street");
  const postalEl = container.querySelector("#a-postal");
  if (!provEl || !cityEl) return;

  let activeDrop = null;
  let nomTimer = null;

  const closeDrop = () => {
    if (activeDrop) { activeDrop.remove(); activeDrop = null; }
  };

  document.addEventListener("click", (e) => {
    if (activeDrop && !activeDrop.contains(e.target) && !e.target.closest(".ac-wrap")) closeDrop();
  });

  function showDropdown(inputEl, items) {
    closeDrop();
    if (!items.length) return;
    let wrap = inputEl.closest(".ac-wrap");
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.className = "ac-wrap";
      inputEl.parentNode.insertBefore(wrap, inputEl);
      wrap.appendChild(inputEl);
    }
    const drop = document.createElement("div");
    drop.className = "ac-list";
    items.slice(0, 8).forEach(it => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ac-item";
      btn.innerHTML = `<strong>${esc(it.label)}</strong>${it.sub ? `<small>${esc(it.sub)}</small>` : ""}`;
      btn.onmousedown = (e) => {
        e.preventDefault();
        it.onSelect();
        closeDrop();
      };
      drop.appendChild(btn);
    });
    wrap.appendChild(drop);
    activeDrop = drop;
  }

  function attachStatic(inputEl, getItems) {
    if (!inputEl) return;
    const trigger = () => showDropdown(inputEl, getItems(inputEl.value.trim().toLowerCase()));
    inputEl.addEventListener("focus", trigger);
    inputEl.addEventListener("input", trigger);
  }

  attachStatic(provEl, (q) => ID_REGIONS
    .filter(r => !q || r.p.toLowerCase().includes(q))
    .map(r => ({ label: r.p, sub: "Provinsi", onSelect: () => { provEl.value = r.p; } }))
  );

  attachStatic(cityEl, (q) => {
    const pv = provEl.value.trim().toLowerCase();
    const list = [];
    ID_REGIONS.forEach(r => {
      if (!pv || r.p.toLowerCase().includes(pv)) {
        r.c.forEach(c => {
          if (!q || c.toLowerCase().includes(q)) {
            list.push({ label: c, sub: r.p, onSelect: () => { cityEl.value = c; if (!provEl.value.trim()) provEl.value = r.p; } });
          }
        });
      }
    });
    return list;
  });

  function attachNominatim(inputEl, fieldType) {
    if (!inputEl) return;
    inputEl.addEventListener("input", () => {
      const q = inputEl.value.trim();
      const ql = q.toLowerCase();
      const staticMatches = ID_DISTRICTS_SAMPLE
        .filter(s => {
          if (fieldType === "district") return s.d.toLowerCase().includes(ql);
          if (fieldType === "village") return s.v.toLowerCase().includes(ql);
          return (s.d + " " + s.v + " " + s.c).toLowerCase().includes(ql);
        })
        .map(s => ({
          label: fieldType === "district" ? s.d : fieldType === "village" ? s.v : `${s.v}, ${s.d}`,
          sub: `${s.c}, ${s.p}`,
          onSelect: () => {
            if (fieldType === "district" && distEl) distEl.value = s.d;
            if (fieldType === "village" && villEl) villEl.value = s.v;
            if (!provEl.value.trim()) provEl.value = s.p;
            if (!cityEl.value.trim()) cityEl.value = s.c;
            if (distEl && !distEl.value.trim()) distEl.value = s.d;
            if (villEl && !villEl.value.trim()) villEl.value = s.v;
            if (postalEl && !postalEl.value.trim()) postalEl.value = s.z;
          }
        }));
      if (staticMatches.length) showDropdown(inputEl, staticMatches);

      clearTimeout(nomTimer);
      if (q.length < 3) return;
      nomTimer = setTimeout(async () => {
        try {
          const ctx = [q, cityEl.value.trim(), provEl.value.trim(), "Indonesia"].filter(Boolean).join(", ");
          const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=id&limit=5&q=${encodeURIComponent(ctx)}`);
          if (!res.ok) return;
          const data = await res.json();
          if (document.activeElement !== inputEl) return;
          const items = data.map(item => {
            const addr = item.address || {};
            const road = addr.road || addr.pedestrian || addr.residential || "";
            const vill = addr.village || addr.suburb || addr.neighbourhood || "";
            const dist = addr.city_district || addr.district || addr.county || "";
            const city = addr.city || addr.town || addr.regency || "";
            const prov = addr.state || "";
            const post = addr.postcode || "";
            const primary = fieldType === "street" ? (road || item.display_name.split(",")[0])
              : fieldType === "village" ? (vill || item.display_name.split(",")[0])
              : (dist || item.display_name.split(",")[0]);
            return {
              label: primary,
              sub: item.display_name,
              onSelect: () => {
                inputEl.value = primary;
                if (prov && !provEl.value.trim()) provEl.value = prov;
                if (city && !cityEl.value.trim()) cityEl.value = city;
                if (dist && distEl && !distEl.value.trim()) distEl.value = dist;
                if (vill && villEl && !villEl.value.trim()) villEl.value = vill;
                if (post && postalEl && /^\d{5}$/.test(post) && !postalEl.value.trim()) postalEl.value = post;
              }
            };
          });
          if (items.length) showDropdown(inputEl, items);
        } catch (e) { /* abaikan saat offline */ }
      }, 380);
    });
  }

  attachNominatim(distEl, "district");
  attachNominatim(villEl, "village");
  attachNominatim(streetEl, "street");
}
=======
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

>>>>>>> b1961ac7ed8963c89440a5eb69973faca370a575
