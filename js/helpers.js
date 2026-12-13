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

    // 0. Status kelayakan eksplisit (penangguhan pasca-checkup atau masa
    // pemulihan 2 bulan pasca-donor). Disimpan sebagai timestamp agar
    // pembatasan tetap berlaku walau halaman dimuat ulang / ganti perangkat.
    const explicitUntil = Number(user.eligibilityUntil || user.ineligibleUntil || 0);
    if (explicitUntil > Date.now()) {
      const until = fmtDateTime(explicitUntil);
      const remaining = fmtRemainingDuration(explicitUntil - Date.now());
      const base = user.eligibilityReason || user.ineligibleReason
        || (user.eligibilityStatus === "NOT_ELIGIBLE"
          ? "Anda sedang dalam masa penangguhan donor."
          : "Anda belum memenuhi syarat donor saat ini.");
      const reason = /dapat mencoba kembali/i.test(base)
        ? `${base} Sisa penangguhan: ${remaining}.`
        : `${base} Sisa penangguhan: ${remaining} (dapat mencoba kembali setelah ${until}).`;
      return {
        eligible: false, badge: "Tidak Layak Donor", reason,
        until: explicitUntil, durationText: user.ineligibleDurationText || "",
      };
    }

    // 1. Penangguhan pasca gagal checkup RS — kompatibilitas data lama.
    const deferralUntil = user.offlineDeferralUntil;
    if (deferralUntil && deferralUntil > Date.now()) {
      const until = fmtDateTime(deferralUntil);
      const remaining = fmtRemainingDuration(deferralUntil - Date.now());
      const reason = user.offlineDeferralReason
        ? `${user.offlineDeferralReason} Sisa penangguhan: ${remaining} (dapat mencoba kembali setelah ${until}).`
        : `Belum lolos pemeriksaan fisik RS. Sisa penangguhan: ${remaining} (dapat mencoba kembali setelah ${until}).`;
      return {
        eligible: false, badge: "Tidak Layak Donor", reason,
        until: deferralUntil, durationText: user.ineligibleDurationText || "",
      };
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
          eligible: false, badge: "Tidak Layak",
          reason: `Jeda minimal 2 bulan sejak donor terakhir (${user.lastDonationDate}) belum terpenuhi. Baru layak donor mulai ${fmtDate(minNext.getTime())}.`
        };
      }
    }

    // 3. Berat minimal 45 kg
    const weightKg = parseNumeric(user.weight);
    if (weightKg > 0 && weightKg < 45) {
      return { eligible: false, badge: "Tidak Layak", reason: `Berat badan Anda (${weightKg} kg) di bawah batas minimal donor darah (45 kg).` };
    }

    // 4. Tinggi minimal 145 cm & IMT >= 17
    const heightCm = parseNumeric(user.height);
    if (heightCm > 0 && heightCm < 145) {
      return { eligible: false, badge: "Tidak Layak", reason: `Tinggi badan Anda (${heightCm} cm) di bawah batas minimal donor darah (145 cm).` };
    }
    if (weightKg > 0 && heightCm >= 145) {
      const bmi = weightKg / Math.pow(heightCm / 100, 2);
      if (bmi < 17) {
        return { eligible: false, badge: "Tidak Layak", reason: `Indeks Massa Tubuh (IMT ${bmi.toFixed(1)}) terlalu rendah untuk keamanan volume pengambilan darah.` };
      }
    }

    // 5. Usia 17–60 tahun
    const age = extractAge(user, now);
    if (age > 0 && (age < 17 || age > 60)) {
      return { eligible: false, badge: "Tidak Layak", reason: `Usia pendonor (${age} tahun) berada di luar rentang syarat medis (17–60 tahun).` };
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
      return { eligible: false, badge: "Tidak Layak", reason: "Anda telah mencapai batas maksimal 5 kali donor darah dalam 12 bulan terakhir." };
    }

    // 7. Verifikasi akun (pending / ditolak tidak boleh donor)
    const verif = String(user.isVerified || "").toLowerCase();
    if (verif === "false" || verif === "rejected") {
      return {
        eligible: false, badge: "Tidak Layak",
        reason: verif === "rejected"
          ? "Verifikasi KYC akun Anda ditolak. Silakan perbaiki data dan ajukan verifikasi ulang."
          : "Akun pendonor Anda belum terverifikasi."
      };
    }

    return { eligible: true, badge: "Layak donor", reason: "Memenuhi seluruh kriteria donor darah." };
  }

  return { evaluate, parseFlexibleDate, parseNumeric, extractAge };
})();

// Patch status kelayakan yang disimpan di /Users setelah donor berhasil.
// Masa pemulihan mengikuti aturan medis: 2 bulan + 1 hari sejak donor terakhir.
function donorPostDonationState(nowMs = Date.now()) {
  const next = new Date(nowMs);
  next.setMonth(next.getMonth() + 2);
  next.setDate(next.getDate() + 1);
  next.setHours(0, 0, 0, 0);
  return {
    lastDonationDate: fmtDate(nowMs),
    eligibilityStatus: "NOT_ELIGIBLE",
    eligibilityReason: `Masa pemulihan pasca-donor (2 bulan). Anda baru dapat mendonorkan darah lagi mulai ${fmtDate(next.getTime())}.`,
    eligibilityUntil: next.getTime(),
    eligibilityUpdatedAt: nowMs,
    offlineDeferralUntil: null,
    offlineDeferralReason: null,
    ineligibleUntil: null,
    ineligibleReason: null,
    ineligibleDurationText: null,
  };
}

// Patch status kelayakan setelah checkup RS menyatakan pendonor tidak layak.
// Durasi penangguhan bersifat dinamis (mengikuti parameter medis yang gagal,
// diambil yang paling lama). Timestamp ini yang dibaca DonorEligibility.evaluate.
function donorDeferralState(reason, nowMs = Date.now(), opts = {}) {
  const hours = Number(opts.hours) > 0 ? Number(opts.hours) : 24;
  const until = nowMs + hours * 3600 * 1000;
  const cleanReason = String(reason || "Belum lolos pemeriksaan kesehatan pra-donor.").trim();
  const durationText = String(opts.durationText || "");
  return {
    eligibilityStatus: "NOT_ELIGIBLE",
    eligibilityReason: cleanReason,
    eligibilityUntil: until,
    eligibilityUpdatedAt: nowMs,
    offlineDeferralUntil: until,
    offlineDeferralReason: cleanReason,
    // Field eksplisit agar Beranda Pendonor dapat menampilkan status, alasan,
    // dan sisa durasi penangguhan tanpa menebak dari field lama.
    ineligibleUntil: until,
    ineligibleReason: cleanReason,
    ineligibleDurationText: durationText || fmtDeferralDurationText(hours),
    ineligibleSince: nowMs,
  };
}

// Durasi penangguhan dinamis berdasarkan hasil checkup RS. Aturan:
//   24 jam  : tekanan darah / nadi di luar normal, atau fisik kurang fit/tidur
//   72 jam  : sedang mengonsumsi obat-obatan / antibiotik
//   7 hari  : suhu tubuh tinggi / demam (> 37.5 °C)
//   14 hari : Hb rendah (< 12.5 g/dL) atau berat badan < 45 kg
// Jika lebih dari satu parameter gagal, dipakai durasi paling lama.
function donorCheckupDeferral(input, nowMs = Date.now()) {
  const src = input || {};
  const sys = Number(src.systolic), dia = Number(src.diastolic);
  const hb = Number(src.hemoglobin), pulse = Number(src.pulse);
  const temp = Number(src.temperature), wt = Number(src.weight);
  const fit = src.fit !== false;
  const medication = !!src.medication;
  const reasons = [];
  let hours = 0;
  const raise = (h) => { if (h > hours) hours = h; };

  if (sys < 90 || sys > 140 || dia < 60 || dia > 90) {
    reasons.push(`Tekanan darah ${sys}/${dia} mmHg di luar batas normal (90–140 / 60–90 mmHg).`);
    raise(24);
  }
  if (pulse < 60 || pulse > 100) {
    reasons.push(`Denyut nadi ${pulse} bpm di luar rentang normal (60–100 bpm).`);
    raise(24);
  }
  if (!fit) {
    reasons.push("Kondisi fisik pendonor kurang fit / kurang tidur.");
    raise(24);
  }
  if (medication) {
    reasons.push("Pendonor sedang mengonsumsi obat-obatan / antibiotik.");
    raise(72);
  }
  if (temp > 37.5) {
    reasons.push(`Suhu tubuh ${temp} °C menunjukkan demam (di atas 37.5 °C).`);
    raise(24 * 7);
  } else if (temp < 36.0) {
    reasons.push(`Suhu tubuh ${temp} °C di bawah batas aman (36.0 °C).`);
    raise(24);
  }
  if (hb < 12.5) {
    reasons.push(`Kadar Hemoglobin ${hb} g/dL di bawah syarat donor (min. 12.5 g/dL).`);
    raise(24 * 14);
  }
  if (wt < 45) {
    reasons.push(`Berat badan ${wt} kg kurang dari batas minimal 45 kg.`);
    raise(24 * 14);
  }

  const durationText = hours ? fmtDeferralDurationText(hours) : "";
  return {
    eligible: reasons.length === 0,
    hours,
    until: hours ? nowMs + hours * 3600 * 1000 : 0,
    durationText,
    reasons,
    medication,
  };
}

function fmtDeferralDurationText(hours) {
  const h = Number(hours) || 0;
  if (h <= 24) return "1 hari (24 jam)";
  if (h <= 72) return "3 hari (72 jam)";
  if (h <= 24 * 7) return "7 hari";
  return "14 hari";
}

// Sisa waktu dalam format ramah, mis. "13 hari 4 jam" atau "23 jam 10 menit".
function fmtRemainingDuration(ms) {
  let total = Math.max(0, Math.ceil(Number(ms) / 1000));
  const d = Math.floor(total / 86400); total -= d * 86400;
  const h = Math.floor(total / 3600); total -= h * 3600;
  const m = Math.floor(total / 60);
  const parts = [];
  if (d) parts.push(`${d} hari`);
  if (h) parts.push(`${h} jam`);
  if (!d && m) parts.push(`${m} menit`);
  return parts.length ? parts.join(" ") : "kurang dari 1 menit";
}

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

// Target & kantong terkumpul untuk siaran darurat. Siaran lama hanya punya
// bagsNeeded, sehingga target jatuh ke nilai itu dan collected dianggap 0.
function broadcastTargetBags(r) {
  const t = Math.floor(Number(r && r.targetBags));
  if (Number.isFinite(t) && t > 0) return t;
  const b = Math.floor(Number(r && r.bagsNeeded));
  return Number.isFinite(b) && b > 0 ? b : 1;
}

function broadcastCollectedBags(r) {
  const c = Math.floor(Number(r && r.collectedBags));
  return Number.isFinite(c) && c > 0 ? c : 0;
}

function broadcastProgressLabel(r) {
  const target = broadcastTargetBags(r);
  const collected = Math.min(broadcastCollectedBags(r), target);
  return `Terkumpul ${collected} / ${target} Kantong`;
}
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

// ---------------------------------------------------------------- Status akun & sanitasi input
function isVerifiedAccount(profile) {
  return String((profile && profile.isVerified) || "").toLowerCase() === "true";
}
function isRejectedAccount(profile) {
  return String((profile && profile.isVerified) || "").toLowerCase() === "rejected";
}
function kycStateOf(profile) {
  if (isVerifiedAccount(profile)) return "VERIFIED";
  if (isRejectedAccount(profile)) return "REJECTED";
  return "PENDING";
}

// Nomor telepon kantor/HP: buang karakter aneh, tapi tetap izinkan pemisah
// yang lazim diketik (spasi, tanda hubung, titik, kurung, plus).
function sanitizePhoneTyping(value) {
  return String(value == null ? "" : value)
    .replace(/[^\d\s()+.-]/g, "")
    .replace(/\s+/g, " ")
    .replace(/^\s+/, "")
    .slice(0, 24);
}
function phoneDigits(value) {
  return String(value == null ? "" : value).replace(/\D/g, "");
}
// Bagian nomor lokal (tanpa kode negara / awalan 0) agar bisa divalidasi
// dan digabung kembali dengan kode negara pilihan pengguna.
// countryCode opsional: bila diberikan, hanya kode itu yang dipotong sehingga
// memilih +1/+60 tidak salah membuang awalan "62" milik nomor lain.
function phoneLocalPart(value, countryCode = "") {
  let d = phoneDigits(value);
  const cc = phoneDigits(countryCode);
  if (d.startsWith("0")) {
    d = d.replace(/^0+/, "");
  } else if (cc && d.startsWith(cc) && d.length > cc.length + 6) {
    d = d.slice(cc.length);
  } else if (!cc && d.startsWith("62")) {
    d = d.slice(2);
  }
  return d;
}

// Membersihkan input langsung saat diketik tanpa membuat kursor melompat liar.
function bindCleanInput(input, cleaner) {
  if (!input || typeof cleaner !== "function") return;
  const apply = () => {
    const before = input.value;
    const next = cleaner(before);
    if (next === before) return;
    const pos = input.selectionStart == null ? next.length : input.selectionStart;
    input.value = next;
    const caret = Math.max(0, Math.min(next.length, pos + (next.length - before.length)));
    try { input.setSelectionRange(caret, caret); } catch (e) {}
  };
  input.addEventListener("input", apply);
  input.addEventListener("blur", apply);
}

// Draf kecil per-tahap agar pilihan wilayah tidak hilang saat pengguna
// menavigasi mundur/maju di wizard registrasi. Disimpan di sessionStorage.
function loadFormDraft(key) {
  try {
    const raw = sessionStorage.getItem(key);
    const data = raw ? JSON.parse(raw) : null;
    return (data && typeof data === "object") ? data : {};
  } catch (e) { return {}; }
}
function saveFormDraft(key, data) {
  try { sessionStorage.setItem(key, JSON.stringify(data || {})); } catch (e) {}
}
function clearFormDraft(key) {
  try { sessionStorage.removeItem(key); } catch (e) {}
}

// Nama wilayah/nama badan: cegah karakter kontrol/emoji/simbol aneh masuk ke data.
function cleanRegionName(value) {
  return String(value == null ? "" : value)
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[^\p{L}\p{N}\s.'’\-\/]/gu, "")
    .replace(/\s+/g, " ")
    .replace(/^\s+/, "");
}
function cleanDisplayName(value) {
  return String(value == null ? "" : value)
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[^\p{L}\p{N}\s.'’\-\/&()]/gu, "")
    .replace(/\s+/g, " ")
    .replace(/^\s+/, "");
}

// Tempat lahir memakai nama provinsi resmi agar data pendonor konsisten.
// Contoh: "Jakarta" / "jabar" / "jogja" → "DKI Jakarta" / "Jawa Barat" / "DI Yogyakarta".
function provinceKey(value) {
  return cleanRegionName(value)
    .toLowerCase()
    .replace(/[.\-]/g, " ")
    // Buang awalan administratif agar "Kota Bandung", "Kab. Bogor", dan
    // "Provinsi Jawa Barat" tetap dapat dipetakan ke provinsi baku.
    .replace(/^(provinsi|propinsi)\s+/i, "")
    .replace(/^(kota administrasi|kabupaten administrasi|kota|kabupaten|kab)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();
}
function canonicalProvince(value) {
  const key = provinceKey(value);
  if (!key) return "";
  if (PROVINCE_ALIASES[key]) return PROVINCE_ALIASES[key];
  return ID_PROVINCES.find(p => provinceKey(p) === key) || "";
}
function normalizeBirthPlace(value) {
  const clean = cleanRegionName(value).replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return canonicalProvince(clean) || clean;
}

// Pencarian provinsi untuk input autocomplete: cocokkan nama baku, alias
// (mis. "Jabar" → Jawa Barat), atau singkatan (mis. "DKJ" → DKI Jakarta).
function provinceSearchText(value) {
  return String(value == null ? "" : value)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
function provinceIsSubsequence(needle, haystack) {
  if (!needle) return false;
  let i = 0;
  for (const ch of haystack) {
    if (ch === needle[i]) i++;
    if (i === needle.length) return true;
  }
  return false;
}
function provinceSuggestions(query) {
  const q = provinceSearchText(query);
  if (!q) return ID_PROVINCES.slice();
  const compactQ = q.replace(/\s+/g, "");
  const scored = [];
  ID_PROVINCES.forEach(name => {
    const key = provinceSearchText(name);
    const compact = key.replace(/\s+/g, "");
    const aliases = Object.keys(PROVINCE_ALIASES)
      .filter(alias => PROVINCE_ALIASES[alias] === name)
      .map(provinceSearchText);
    let score = 0;
    if (key === q) score = 100;
    else if (aliases.includes(q)) score = 95;
    else if (key.startsWith(q)) score = 80;
    else if (compact.startsWith(compactQ)) score = 75;
    else if (aliases.some(alias => alias.startsWith(q))) score = 65;
    else if (key.includes(q)) score = 55;
    else if (aliases.some(alias => alias.includes(q))) score = 45;
    else if (provinceIsSubsequence(compactQ, compact)) score = 30;
    if (score) scored.push({ name, score });
  });
  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "id"));
  return scored.map(item => item.name);
}

// Opsi datalist untuk query tertentu. Bila teks yang diketik adalah alias
// (mis. "Jabar"/"DKJ"), tambahkan opsi alias agar browser tetap menampilkan
// saran; labelnya memakai nama provinsi baku.
function provinceDatalistOptions(query) {
  const q = provinceSearchText(query);
  if (!q) return ID_PROVINCES.map(name => ({ value: name, label: name }));
  const compactQ = q.replace(/\s+/g, "");
  const out = [];
  provinceSuggestions(query).forEach(name => {
    const key = provinceSearchText(name);
    const compact = key.replace(/\s+/g, "");
    if (key.includes(q) || compact.includes(compactQ)) {
      out.push({ value: name, label: name });
      return;
    }
    const aliases = Object.keys(PROVINCE_ALIASES).filter(alias => {
      if (PROVINCE_ALIASES[alias] !== name) return false;
      const a = provinceSearchText(alias);
      return a.includes(q) || a.replace(/\s+/g, "").includes(compactQ);
    });
    if (!aliases.length) {
      out.push({ value: name, label: name });
      return;
    }
    aliases.sort((a, b) => {
      const rank = value => {
        const text = provinceSearchText(value);
        return text === q ? 0 : text.startsWith(q) ? 1 : 2;
      };
      return rank(a) - rank(b) || a.length - b.length;
    });
    out.push({ value: aliases[0], label: name });
  });
  return out;
}

// "HH:MM" → menit sejak tengah malam. Mengembalikan null untuk format tidak valid.
function timeToMinutes(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value || "").trim());
  if (!m) return null;
  const h = +m[1], min = +m[2];
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}
// Normalisasi nilai jam ke format 24 jam "HH:MM". Nilai lama seperti "8:0"
// ikut dirapikan agar tampilan profil & validasi konsisten.
function normalizeTimeValue(value, fallback = "") {
  const m = /^(\d{1,2}):(\d{1,2})(?::\d{1,2})?$/.exec(String(value || "").trim());
  if (!m) return fallback;
  const h = +m[1], min = +m[2];
  if (h < 0 || h > 23 || min < 0 || min > 59) return fallback;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}
function operatingHoursError(open, close) {
  const a = timeToMinutes(open);
  const b = timeToMinutes(close);
  if (a == null || b == null) return "Format jam buka/tutup tidak valid.";
  // 00:00 – 00:00 berarti operasional 24 jam, bukan kesalahan.
  if (a === b && a !== 0) return "Jam buka dan jam tutup tidak boleh sama.";
  if (b < a) return "Jam tutup harus lebih akhir daripada jam buka.";
  return "";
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
  let stream = null, raf = 0, stopped = false, settled = false, timer = 0;

  // Jalur kegagalan tunggal: hentikan stream, bersihkan timeout, dan beri tahu
  // pemanggil agar UI menampilkan instruksi manual (bukan tombol macet).
  const fail = (err) => {
    if (settled || stopped) return;
    settled = true;
    if (timer) { clearTimeout(timer); timer = 0; }
    if (stream) { try { stream.getTracks().forEach(t => t.stop()); } catch (e) {} stream = null; }
    if (onError) onError(err || new Error("Kamera tidak dapat diakses"));
  };

  // Sebagian browser menahan permintaan izin kamera tanpa pernah menolak.
  // Batas waktu ini mencegah tombol "Mulai Scan" macet selamanya.
  timer = setTimeout(() => {
    fail(new Error("Kamera tidak merespons. Periksa izin kamera atau gunakan UID manual"));
  }, 8000);

  (async () => {
    // Browser tanpa dukungan kamera (mis. http non-secure atau WebView lama)
    // harus memicu jalur error yang ramah, bukan promise rejection tanpa pesan.
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
      fail(new Error("Perangkat/browser ini tidak mendukung akses kamera"));
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    } catch (e) {
      fail(e);
      return;
    }
    if (stopped || settled) {
      try { stream.getTracks().forEach(t => t.stop()); } catch (e) {}
      return;
    }
    videoEl.srcObject = stream;
    videoEl.setAttribute("playsinline", "true");
    try {
      await videoEl.play();
    } catch (e) {
      // play() bisa ditolak (autoplay policy / kamera dipakai proses lain).
      // Matikan stream agar kamera tidak menyala tanpa preview.
      fail(e);
      return;
    }
    const canvas = document.createElement("canvas");
    if (typeof jsQR !== "function") {
      fail(new Error("Pemindai QR tidak tersedia (CDN gagal dimuat)"));
      return;
    }
    if (stopped || settled) return;
    settled = true;
    if (timer) { clearTimeout(timer); timer = 0; }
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
  return () => {
    stopped = true;
    if (timer) { clearTimeout(timer); timer = 0; }
    cancelAnimationFrame(raf);
    if (stream) { try { stream.getTracks().forEach(t => t.stop()); } catch (e) {} stream = null; }
  };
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
const ID_PROVINCES = ["Aceh","Sumatera Utara","Sumatera Barat","Riau","Kepulauan Riau","Jambi","Sumatera Selatan","Bengkulu","Lampung","Kepulauan Bangka Belitung","DKI Jakarta","Jawa Barat","Jawa Tengah","DI Yogyakarta","Jawa Timur","Banten","Bali","Nusa Tenggara Barat","Nusa Tenggara Timur","Kalimantan Barat","Kalimantan Tengah","Kalimantan Selatan","Kalimantan Timur","Kalimantan Utara","Sulawesi Utara","Gorontalo","Sulawesi Tengah","Sulawesi Barat","Sulawesi Selatan","Sulawesi Tenggara","Maluku","Maluku Utara","Papua","Papua Barat","Papua Selatan","Papua Tengah","Papua Pegunungan","Papua Barat Daya"];

// Singkatan / penulisan umum yang harus dipetakan ke 38 provinsi baku.
const PROVINCE_ALIASES = {
  "nad": "Aceh",
  "nanggroe aceh darussalam": "Aceh",
  "sumut": "Sumatera Utara",
  "sumatra utara": "Sumatera Utara",
  "north sumatra": "Sumatera Utara",
  "sumbar": "Sumatera Barat",
  "sumatra barat": "Sumatera Barat",
  "west sumatra": "Sumatera Barat",
  "kepri": "Kepulauan Riau",
  "kep riau": "Kepulauan Riau",
  "kepulauan riau": "Kepulauan Riau",
  "riau islands": "Kepulauan Riau",
  "sumsel": "Sumatera Selatan",
  "sumatra selatan": "Sumatera Selatan",
  "south sumatra": "Sumatera Selatan",
  "babel": "Kepulauan Bangka Belitung",
  "bangka belitung": "Kepulauan Bangka Belitung",
  "kep babel": "Kepulauan Bangka Belitung",
  "kep bangka belitung": "Kepulauan Bangka Belitung",
  "kepulauan bangka belitung": "Kepulauan Bangka Belitung",
  "jakarta": "DKI Jakarta",
  "dki": "DKI Jakarta",
  "dkj": "DKI Jakarta",
  "dki jakarta": "DKI Jakarta",
  "jakarta raya": "DKI Jakarta",
  "jakarta pusat": "DKI Jakarta",
  "jakarta utara": "DKI Jakarta",
  "jakarta barat": "DKI Jakarta",
  "jakarta timur": "DKI Jakarta",
  "jakarta selatan": "DKI Jakarta",
  "jabar": "Jawa Barat",
  "jawa barat": "Jawa Barat",
  "west java": "Jawa Barat",
  "jateng": "Jawa Tengah",
  "jawa tengah": "Jawa Tengah",
  "central java": "Jawa Tengah",
  "diy": "DI Yogyakarta",
  "yogyakarta": "DI Yogyakarta",
  "jogja": "DI Yogyakarta",
  "jogjakarta": "DI Yogyakarta",
  "yogya": "DI Yogyakarta",
  "di yogyakarta": "DI Yogyakarta",
  "d i yogyakarta": "DI Yogyakarta",
  "d i y": "DI Yogyakarta",
  "jatim": "Jawa Timur",
  "jawa timur": "Jawa Timur",
  "east java": "Jawa Timur",
  "ntb": "Nusa Tenggara Barat",
  "nusa tenggara barat": "Nusa Tenggara Barat",
  "ntt": "Nusa Tenggara Timur",
  "nusa tenggara timur": "Nusa Tenggara Timur",
  "kalbar": "Kalimantan Barat",
  "kalimantan barat": "Kalimantan Barat",
  "kalteng": "Kalimantan Tengah",
  "kalimantan tengah": "Kalimantan Tengah",
  "kalsel": "Kalimantan Selatan",
  "kalimantan selatan": "Kalimantan Selatan",
  "kaltim": "Kalimantan Timur",
  "kalimantan timur": "Kalimantan Timur",
  "kaltara": "Kalimantan Utara",
  "kalimantan utara": "Kalimantan Utara",
  "sulut": "Sulawesi Utara",
  "sulawesi utara": "Sulawesi Utara",
  "sulteng": "Sulawesi Tengah",
  "sulawesi tengah": "Sulawesi Tengah",
  "sulbar": "Sulawesi Barat",
  "sulawesi barat": "Sulawesi Barat",
  "sulsel": "Sulawesi Selatan",
  "sulawesi selatan": "Sulawesi Selatan",
  "sultra": "Sulawesi Tenggara",
  "sulawesi tenggara": "Sulawesi Tenggara",
  "malut": "Maluku Utara",
  "maluku utara": "Maluku Utara",
  "pabar": "Papua Barat",
  "papua barat": "Papua Barat",
  "west papua": "Papua Barat",
  "papsel": "Papua Selatan",
  "papua selatan": "Papua Selatan",
  "papteng": "Papua Tengah",
  "papua tengah": "Papua Tengah",
  "papua pegunungan": "Papua Pegunungan",
  "pegunungan papua": "Papua Pegunungan",
  "pbd": "Papua Barat Daya",
  "pbarat daya": "Papua Barat Daya",
  "papua barat daya": "Papua Barat Daya",
  "southwest papua": "Papua Barat Daya",
  "daerah khusus ibukota jakarta": "DKI Jakarta",
  "daerah khusus ibu kota jakarta": "DKI Jakarta",
  "daerah istimewa yogyakarta": "DI Yogyakarta",
  "sumatra utara": "Sumatera Utara",
  "sumatra barat": "Sumatera Barat",
  "sumatra selatan": "Sumatera Selatan",
  // Nama kota/kabupaten besar → provinsi baku. Memudahkan pendonor yang
  // mengetik kota kelahiran (mis. "Bandung") dan tetap tersimpan konsisten.
  "bandung": "Jawa Barat",
  "bekasi": "Jawa Barat",
  "bogor": "Jawa Barat",
  "depok": "Jawa Barat",
  "cimahi": "Jawa Barat",
  "cirebon": "Jawa Barat",
  "sukabumi": "Jawa Barat",
  "tasikmalaya": "Jawa Barat",
  "semarang": "Jawa Tengah",
  "solo": "Jawa Tengah",
  "surakarta": "Jawa Tengah",
  "magelang": "Jawa Tengah",
  "purwokerto": "Jawa Tengah",
  "cilacap": "Jawa Tengah",
  "klaten": "Jawa Tengah",
  "salatiga": "Jawa Tengah",
  "batang": "Jawa Tengah",
  "tegal": "Jawa Tengah",
  "surabaya": "Jawa Timur",
  "malang": "Jawa Timur",
  "sidoarjo": "Jawa Timur",
  "gresik": "Jawa Timur",
  "kediri": "Jawa Timur",
  "madiun": "Jawa Timur",
  "jember": "Jawa Timur",
  "probolinggo": "Jawa Timur",
  "serang": "Banten",
  "tangerang": "Banten",
  "tangerang selatan": "Banten",
  "cilegon": "Banten",
  "denpasar": "Bali",
  "mataram": "Nusa Tenggara Barat",
  "kupang": "Nusa Tenggara Timur",
  "pontianak": "Kalimantan Barat",
  "palangka raya": "Kalimantan Tengah",
  "banjarmasin": "Kalimantan Selatan",
  "samarinda": "Kalimantan Timur",
  "balikpapan": "Kalimantan Timur",
  "tarakan": "Kalimantan Utara",
  "makassar": "Sulawesi Selatan",
  "parepare": "Sulawesi Selatan",
  "palu": "Sulawesi Tengah",
  "manado": "Sulawesi Utara",
  "gorontalo": "Gorontalo",
  "mamuju": "Sulawesi Barat",
  "kendari": "Sulawesi Tenggara",
  "ambon": "Maluku",
  "ternate": "Maluku Utara",
  "jayapura": "Papua",
  "sorong": "Papua Barat Daya",
  "banda aceh": "Aceh",
  "medan": "Sumatera Utara",
  "padang": "Sumatera Barat",
  "pekanbaru": "Riau",
  "batam": "Kepulauan Riau",
  "tanjung pinang": "Kepulauan Riau",
  "jambi": "Jambi",
  "palembang": "Sumatera Selatan",
  "lubuklinggau": "Sumatera Selatan",
  "bengkulu": "Bengkulu",
  "bandar lampung": "Lampung",
  "metro": "Lampung",
  "pangkalpinang": "Kepulauan Bangka Belitung",
};
const ID_CITIES = ["Jakarta","Bandung","Bekasi","Bogor","Depok","Cimahi","Semarang","Solo","Magelang","Yogyakarta","Surabaya","Malang","Sidoarjo","Gresik","Kediri","Serang","Tangerang","Tangerang Selatan","Cilegon","Denpasar","Mataram","Kupang","Pontianak","Palangka Raya","Banjarmasin","Samarinda","Balikpapan","Tarakan","Makassar","Parepare","Palu","Manado","Gorontalo","Mamuju","Kendari","Ambon","Ternate","Jayapura","Sorong","Banda Aceh","Medan","Padang","Pekanbaru","Batam","Tanjung Pinang","Jambi","Palembang","Lubuklinggau","Bengkulu","Bandar Lampung","Metro","Pangkalpinang","Cirebon","Sukabumi","Tasikmalaya","Purwokerto","Cilacap","Klaten","Salatiga","Madiun","Jember","Probolinggo","Batang","Tegal"];

/** Input provinsi yang dapat diketik/difilter (dipakai di semua form alamat). */
function provinceInputHTML(id, value = "", opts = {}) {
  const required = opts.required === false ? "" : " required";
  const listId = opts.listId || "dl-provinces";
  const placeholder = opts.placeholder || "contoh: Jawa Barat";
  return `<input class="input province-input" id="${esc(id)}" list="${esc(listId)}" value="${esc(value)}" placeholder="${esc(placeholder)}"${required}>`;
}

/**
 * Aktifkan pencarian provinsi pada input + datalist. Saat pengguna mengetik,
 * opsi datalist dipersempit lewat alias/ singkatan (mis. "Jabar", "DKJ"),
 * lalu nilai alias diubah ke nama provinsi baku saat blur/submit.
 */
function bindProvinceInput(input) {
  if (!input) return;
  const listId = input.getAttribute("list") || "dl-provinces";
  let resetTimer = null;

  const syncOptions = () => {
    // Saat input kosong tampilkan semua; saat tidak ada yang cocok, kosongkan
    // agar pengguna tidak disesatkan oleh saran yang tidak relevan.
    setDatalistOptions(listId, provinceDatalistOptions(input.value));
  };
  const canonicalize = () => {
    const canonical = canonicalProvince(input.value);
    if (!canonical || input.value.trim() === canonical) return;
    input.value = canonical;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };

  input.addEventListener("input", syncOptions);
  input.addEventListener("focus", syncOptions);
  input.addEventListener("change", canonicalize);
  input.addEventListener("blur", () => {
    canonicalize();
    // Kembalikan daftar penuh setelah dropdown tertutup agar input provinsi
    // lain di halaman yang sama tidak tertinggal dengan subset hasil filter.
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => {
      if (document.activeElement !== input) setDatalistOptions(listId, provinceDatalistOptions(""));
    }, 0);
  });

  // Nilai awal dari profil/draf mungkin masih berupa alias; rapikan langsung
  // agar kolom menampilkan nama provinsi baku saat halaman dibuka.
  const initial = canonicalProvince(input.value);
  if (initial && input.value.trim() !== initial) input.value = initial;
  syncOptions();
}

// Kode negara yang umum dipakai. Nilai disimpan apa adanya (mis. "+62") agar
// normalisasi nomor telepon kantor yang sudah ada tetap kompatibel.
// Daftar ini dipakai oleh dropdown kustom: saat menu terbuka tampil nama negara
// + kode, sedangkan tombol tertutup hanya menampilkan kodenya agar ringkas.
const COUNTRY_CODES = [
  ["+62", "Indonesia (+62)", "id"],
  ["+60", "Malaysia (+60)", "my"],
  ["+65", "Singapura (+65)", "sg"],
  ["+1", "Amerika Serikat / Kanada (+1)", "us"],
  ["+44", "Inggris (+44)", "gb"],
  ["+61", "Australia (+61)", "au"],
  ["+81", "Jepang (+81)", "jp"],
  ["+82", "Korea Selatan (+82)", "kr"],
  ["+86", "Tiongkok (+86)", "cn"],
  ["+852", "Hong Kong (+852)", "hk"],
  ["+63", "Filipina (+63)", "ph"],
  ["+66", "Thailand (+66)", "th"],
  ["+84", "Vietnam (+84)", "vn"],
  ["+91", "India (+91)", "in"],
  ["+92", "Pakistan (+92)", "pk"],
  ["+880", "Bangladesh (+880)", "bd"],
  ["+94", "Sri Lanka (+94)", "lk"],
  ["+971", "Uni Emirat Arab (+971)", "ae"],
  ["+966", "Arab Saudi (+966)", "sa"],
  ["+90", "Turki (+90)", "tr"],
  ["+20", "Mesir (+20)", "eg"],
  ["+27", "Afrika Selatan (+27)", "za"],
  ["+31", "Belanda (+31)", "nl"],
  ["+33", "Prancis (+33)", "fr"],
  ["+34", "Spanyol (+34)", "es"],
  ["+39", "Italia (+39)", "it"],
  ["+49", "Jerman (+49)", "de"],
  ["+7", "Rusia (+7)", "ru"],
  ["+55", "Brasil (+55)", "br"],
  ["+64", "Selandia Baru (+64)", "nz"],
  ["+353", "Irlandia (+353)", "ie"],
];

function countryCodeLabel(code) {
  const found = COUNTRY_CODES.find(([v]) => v === code);
  return found ? found[1] : code;
}

// Bendera SVG lokal (disimpan di assets/flags) agar tampil konsisten di Linux,
// Windows, Firefox, dan Chrome — termasuk saat perangkat sedang offline.
// Emoji bendera sengaja tidak dipakai karena tidak dirender di Windows.
function countryFlagHTML(iso, label) {
  if (!iso) return `<span class="cc-flag cc-flag-fallback" aria-hidden="true">🌐</span>`;
  return `<img class="cc-flag" src="assets/flags/${encodeURIComponent(iso)}.svg"
    alt="Bendera ${esc(label || iso)}" width="24" height="18">`;
}

// Dropdown kode negara kustom. <select> bawaan selalu menampilkan label opsi
// terpilih saat tertutup; komponen ini memisahkan tombol ringkas (hanya kode)
// dari daftar opsi lengkap (bendera + nama negara + kode).
function countryCodeControlHTML(id, selected) {
  const cur = selected || "+62";
  const pairs = COUNTRY_CODES.some(([v]) => v === cur)
    ? COUNTRY_CODES
    : [[cur, cur, ""], ...COUNTRY_CODES];
  return `
    <div class="cc-select" data-cc-select>
      <button type="button" class="input ccode cc-trigger" aria-haspopup="listbox" aria-expanded="false">
        <span class="cc-current">${esc(cur)}</span><span class="cc-caret" aria-hidden="true">▾</span>
      </button>
      <input type="hidden" id="${esc(id)}" value="${esc(cur)}">
      <div class="cc-menu" role="listbox" hidden>
        ${pairs.map(([v, l, iso]) => `
          <button type="button" class="cc-option ${v === cur ? "selected" : ""}" role="option"
            aria-selected="${v === cur ? "true" : "false"}" data-code="${esc(v)}">
            <span class="cc-option-main">${countryFlagHTML(iso, l)}<span class="cc-name">${esc(l)}</span></span>
            ${v === cur ? '<b aria-hidden="true">✓</b>' : ""}
          </button>`).join("")}
      </div>
    </div>`;
}

function bindCountryCodeControls(root) {
  if (!root) return;
  root.querySelectorAll("[data-cc-select]").forEach(wrap => {
    const trigger = wrap.querySelector(".cc-trigger");
    const menu = wrap.querySelector(".cc-menu");
    const input = wrap.querySelector("input[type=hidden]");
    const current = wrap.querySelector(".cc-current");
    if (!trigger || !menu || !input || !current) return;

    const close = () => {
      menu.hidden = true;
      wrap.classList.remove("open");
      trigger.setAttribute("aria-expanded", "false");
    };
    const open = () => {
      menu.hidden = false;
      wrap.classList.add("open");
      trigger.setAttribute("aria-expanded", "true");
      const selected = menu.querySelector(".cc-option.selected") || menu.querySelector(".cc-option");
      if (selected && selected.scrollIntoView) {
        try { selected.scrollIntoView({ block: "nearest" }); } catch (e) {}
      }
    };

    trigger.onclick = (e) => {
      e.stopPropagation();
      if (menu.hidden) open(); else close();
    };
    menu.onclick = (e) => e.stopPropagation();
    menu.querySelectorAll("[data-code]").forEach(btn => {
      btn.onclick = () => {
        const code = btn.dataset.code || "";
        input.value = code;
        current.textContent = code;
        menu.querySelectorAll("[data-code]").forEach(x => {
          const on = x === btn;
          x.classList.toggle("selected", on);
          x.setAttribute("aria-selected", on ? "true" : "false");
          const mark = x.querySelector("b");
          if (mark) mark.remove();
          if (on) {
            const b = document.createElement("b");
            b.setAttribute("aria-hidden", "true");
            b.textContent = "✓";
            x.appendChild(b);
          }
        });
        close();
        input.dispatchEvent(new Event("change", { bubbles: true }));
      };
    });

    const onDocClick = () => close();
    document.addEventListener("click", onDocClick);
    addRouteCleanup(() => document.removeEventListener("click", onDocClick));
    trigger.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { close(); trigger.focus(); }
    });
  });
}

// Klik di mana pun pada input jam membuka pemilih waktu, bukan hanya ikon jam.
function bindTimePicker(input) {
  if (!input) return;
  input.classList.add("time-input");
  const openPicker = () => {
    try {
      if (typeof input.showPicker === "function") input.showPicker();
    } catch (e) { /* browser tanpa dukungan showPicker tetap memakai picker bawaan */ }
  };
  input.addEventListener("click", openPicker);
  input.addEventListener("focus", openPicker);
}

// Tanggal (yyyy-mm-dd) untuk N tahun lalu, dihitung dari hari ini.
function dateYearsAgo(years) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setFullYear(d.getFullYear() - (Number(years) || 0));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Buka date picker saat area input diklik (bukan hanya ikon kalender).
function bindDatePicker(input) {
  if (!input) return;
  input.classList.add("date-input");
  let lastOpen = 0;
  const openPicker = () => {
    const now = Date.now();
    if (now - lastOpen < 250) return;
    lastOpen = now;
    try {
      if (typeof input.showPicker === "function") input.showPicker();
    } catch (e) { /* picker bawaan browser tetap bisa dipakai lewat ikon kalender */ }
  };
  input.addEventListener("click", openPicker);
  // Klik pada teks label / fokus lewat keyboard juga membuka kalender.
  input.addEventListener("focus", openPicker);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openPicker();
    }
  });
}

// ---------------------------------------------------------------- Data wilayah bertingkat
let regionDataPromise = null;
function loadRegionData() {
  if (window.ID_REGION_DATA && Object.keys(window.ID_REGION_DATA).length) {
    return Promise.resolve(window.ID_REGION_DATA);
  }
  if (regionDataPromise) return regionDataPromise;
  regionDataPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "js/regions-data.js";
    script.async = true;
    script.onload = () => resolve(window.ID_REGION_DATA || {});
    script.onerror = () => {
      regionDataPromise = null;
      reject(new Error("Data wilayah gagal dimuat"));
    };
    document.head.appendChild(script);
  });
  return regionDataPromise;
}

// Normalisasi nama wilayah agar cocok meski pengguna mengetik "Kec.", "Kota",
// atau spasi berlebih. Kunci data tetap memakai nama asli dari dataset.
function regionNorm(value) {
  return String(value == null ? "" : value)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/\s+/g, " ").trim()
    .replace(/^(kecamatan|kec\.|kelurahan|kel\.|desa|kota administrasi|kabupaten administrasi|kota|kabupaten)\s+/i, "");
}
function regionRawNorm(value) {
  return String(value == null ? "" : value)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/\s+/g, " ").trim();
}
function findRegionKey(obj, value) {
  if (!obj || !value) return null;
  const keys = Object.keys(obj);
  // Cocokkan dulu nama persis (mis. "Kota Bandung" vs "Kabupaten Bandung"
  // harus dibedakan). Singkatan seperti "Bandung" hanya diterima bila tidak ambigu.
  const rawNeedle = regionRawNorm(value);
  const exactRaw = keys.find(k => regionRawNorm(k) === rawNeedle);
  if (exactRaw) return exactRaw;
  const needle = regionNorm(value);
  if (!needle) return null;
  const loose = keys.filter(k => regionNorm(k) === needle);
  return loose.length === 1 ? loose[0] : null;
}
function setDatalistOptions(id, values) {
  const dl = document.getElementById(id);
  if (!dl) return;
  dl.innerHTML = (values || []).map(v => {
    if (v && typeof v === "object") {
      const label = v.label && v.label !== v.value ? ` label="${esc(v.label)}"` : "";
      return `<option value="${esc(v.value)}"${label}></option>`;
    }
    return `<option value="${esc(v)}"></option>`;
  }).join("");
}

/**
 * Pasang cascading Provinsi → Kabupaten/Kota → Kecamatan → Kelurahan/Desa.
 * Input tetap berupa teks + datalist agar pengguna bisa mengetik/filter cepat.
 */
function bindRegionCascade(root, opts = {}) {
  const ids = Object.assign({
    province: "#a-province", city: "#a-city", district: "#a-district", village: "#a-village",
  }, opts.ids || {});
  const listIds = Object.assign({
    province: "dl-provinces", city: "dl-reg-cities", district: "dl-reg-districts", village: "dl-reg-villages",
  }, opts.listIds || {});
  const el = {};
  Object.keys(ids).forEach(k => { el[k] = root.querySelector(ids[k]); });
  if (!el.province || !el.city || !el.district || !el.village) return;

  let data = {};
  const currentProvince = () => findRegionKey(data, el.province.value);
  const currentCity = () => {
    const p = currentProvince();
    return p ? findRegionKey(data[p], el.city.value) : null;
  };
  const currentDistrict = () => {
    const p = currentProvince(), c = currentCity();
    return (p && c) ? findRegionKey(data[p][c], el.district.value) : null;
  };

  function applyDistrict(keepValues) {
    const p = currentProvince(), c = currentCity(), d = currentDistrict();
    const villages = (p && c && d) ? (data[p][c][d] || []) : [];
    setDatalistOptions(listIds.village, villages);
    if (!keepValues && villages.length && !villages.some(v => regionNorm(v) === regionNorm(el.village.value))) {
      el.village.value = "";
    }
  }
  function applyCity(keepValues) {
    const p = currentProvince();
    const districts = p ? Object.keys(data[p][currentCity()] || {}) : [];
    setDatalistOptions(listIds.district, districts);
    if (!keepValues && districts.length && !findRegionKey(data[p] && data[p][currentCity()] || {}, el.district.value)) {
      el.district.value = "";
    }
    applyDistrict(keepValues);
  }
  function applyProvince(keepValues) {
    const p = currentProvince();
    const cities = p ? Object.keys(data[p]) : [];
    setDatalistOptions(listIds.city, cities);
    if (!keepValues && cities.length && !findRegionKey(data[p] || {}, el.city.value)) {
      el.city.value = "";
    }
    applyCity(keepValues);
  }

  function ready() {
    setDatalistOptions(listIds.province, Object.keys(data));
    applyProvince(true);
  }

  const onProvince = () => {
    // Saat mengetik, jangan hapus pilihan anak kecuali nama provinsi sudah persis.
    applyProvince(!!currentProvince());
  };
  const onCity = () => applyCity(!!currentCity());
  const onDistrict = () => applyDistrict(!!currentDistrict());
  el.province.addEventListener("input", onProvince);
  el.province.addEventListener("change", () => applyProvince(false));
  el.city.addEventListener("input", onCity);
  el.city.addEventListener("change", () => applyCity(false));
  el.district.addEventListener("input", onDistrict);
  el.district.addEventListener("change", () => applyDistrict(false));

  loadRegionData().then(d => {
    data = d || {};
    ready();
  }).catch(() => { /* biarkan input teks + datalist lama tetap berfungsi */ });
}

function validateRegionSelection(values) {
  const data = window.ID_REGION_DATA;
  if (!data || !Object.keys(data).length) return "";
  const v = values || {};
  // Terima alias/singkatan provinsi (mis. "Jabar") selama hasilnya nama baku.
  const provinceValue = canonicalProvince(v.province) || v.province;
  const p = findRegionKey(data, provinceValue);
  if (!p) return "Provinsi belum dipilih dari daftar wilayah.";
  const c = findRegionKey(data[p], v.city);
  if (!c) return "Kabupaten/Kota tidak sesuai dengan provinsi yang dipilih.";
  const d = findRegionKey(data[p][c], v.district);
  if (!d) return "Kecamatan tidak sesuai dengan kabupaten/kota yang dipilih.";
  const villages = data[p][c][d] || [];
  if (villages.length && v.village && !villages.some(x => regionNorm(x) === regionNorm(v.village))) {
    return "Kelurahan/Desa tidak sesuai dengan kecamatan yang dipilih.";
  }
  return "";
}

/** Datalist alamat Indonesia (dipakai di semua form alamat). */
function datalistHTML() {
  return `
    <datalist id="dl-provinces">${ID_PROVINCES.map(p => `<option value="${p}">`).join("")}</datalist>
    <datalist id="dl-cities">${ID_CITIES.map(c => `<option value="${c}">`).join("")}</datalist>
    <datalist id="dl-reg-cities"></datalist>
    <datalist id="dl-reg-districts"></datalist>
    <datalist id="dl-reg-villages"></datalist>`;
}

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
    <div class="field pw-field">
      <span>Password</span>
      <div class="pw-wrap">
        <input class="input" id="${id}" type="password" placeholder="${placeholder}" autocomplete="new-password" required>
        <button type="button" class="pw-eye" data-eye="${id}" aria-label="Tampilkan password">👁</button>
      </div>
      <ul class="pw-rules" data-rules="${id}">
        ${pwChecks("").map(c => `<li data-rule="${c.key}">${c.label}</li>`).join("")}
      </ul>
    </div>
    <div class="field pw-field">
      <span>Konfirmasi Password</span>
      <div class="pw-wrap">
        <input class="input" id="${id}-confirm" type="password" placeholder="Ketik ulang password" autocomplete="new-password" required>
        <button type="button" class="pw-eye" data-eye="${id}-confirm" aria-label="Tampilkan password">👁</button>
      </div>
      <small class="hint pw-match" data-pwmsg="${id}" aria-live="polite">Ketik ulang password untuk mencocokkan.</small>
    </div>`;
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
      const typed = !!conf.value;
      const match = typed && conf.value === pw.value;
      msg.classList.toggle("ok", match);
      msg.classList.toggle("err", typed && !match);
      msg.textContent = !typed
        ? "Ketik ulang password untuk mencocokkan."
        : match
        ? "✓ Konfirmasi password sesuai."
        : "✕ Konfirmasi password belum sesuai dengan password.";
    }
  }
  [pw, conf].forEach(i => i.addEventListener("input", refresh));
  refresh();
  return { valid: () => pwValid(pw.value) && conf.value === pw.value };
}
