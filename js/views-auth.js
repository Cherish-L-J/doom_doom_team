// Halaman autentikasi: login, pilihan role, registrasi pendonor (3 tahap), registrasi RS (3 tahap).
// Form lengkap: konfirmasi password, toggle mata, indikator aturan live, date/time picker,
// normalisasi nomor HP otomatis (+62), autocomplete alamat, dan contoh di tiap kolom.

// ---------------------------------------------------------------- LOGIN
registerRoute("login", (view) => {
  view.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-card">
        <div class="auth-brand"><span class="brand-drop big">🩸</span></div>
        <h1>Donor Darah <small>&amp; Obat Langka</small></h1>
        <p class="muted">Hubungkan pendonor dengan rumah sakit yang membutuhkan — cepat, aman, terverifikasi.</p>
        <form id="form-login" class="form">
          <label class="field"><span>Email</span>
            <div class="pw-wrap">
              <input class="input" id="li-email" type="email" placeholder="contoh: budi@email.com" required>
            </div>
          </label>
          <label class="field"><span>Password</span>
            <div class="pw-wrap">
              <input class="input" id="li-pass" type="password" placeholder="contoh: Darah4Life!" required>
              <button type="button" class="pw-eye" data-eye="li-pass" aria-label="Tampilkan password">👁</button>
            </div>
          </label>
          <button class="btn btn-primary btn-block" id="btn-login">Masuk</button>
        </form>
        <p class="auth-alt">Ingin melihat-lihat dulu? <a href="#" id="btn-guest" role="button">Masuk sebagai Tamu</a></p>
        <p class="auth-alt">Belum punya akun? <a href="#/register">Daftar sekarang</a></p>
      </div>
    </div>`;

  let guestStarting = false;
  view.querySelector("#btn-guest").addEventListener("click", async (e) => {
    e.preventDefault();
    if (guestStarting) return;
    guestStarting = true;
    const link = e.currentTarget;
    link.setAttribute("aria-disabled", "true");
    try {
      await GuestMode.start();
      toast("Mode Tamu aktif. Anda dapat melihat siaran secara read-only.", "success");
      navigate("#/broadcast", true);
    } catch (err) {
      guestStarting = false;
      link.removeAttribute("aria-disabled");
      toast("Gagal memulai Mode Tamu: " + (err.message || err), "error");
    }
  });

  view.querySelector("[data-eye='li-pass']").onclick = (e) => {
    const t = view.querySelector("#li-pass");
    const show = t.type === "password";
    t.type = show ? "text" : "password";
    e.currentTarget.textContent = show ? "🙈" : "👁";
  };

  view.querySelector("#form-login").onsubmit = async (e) => {
    e.preventDefault();
    const email = view.querySelector("#li-email").value.trim();
    const pass = view.querySelector("#li-pass").value;
    const btn = view.querySelector("#btn-login");
    btn.disabled = true; btn.textContent = "Memproses...";

    try {
      const cred = await auth.signInWithEmailAndPassword(email, pass);
      App.user = cred.user;
      const snap = await db.ref("Users/" + cred.user.uid).once("value");
      App.profile = snap.val();
      if (!App.profile) {
        await auth.signOut();
        App.user = null;
        toast("Data user tidak ditemukan", "error");
        return;
      }
      bindProfile(cred.user.uid);
      navigate(defaultRouteForRole(App.profile.role), true);
    } catch (err) {
      toast("Login Gagal: " + (err.message || err), "error");
    } finally {
      btn.disabled = false; btn.textContent = "Masuk";
    }
  };
});

// ---------------------------------------------------------------- REGISTER (pilihan role / wizard donor & RS)
registerRoute("register", (view, params) => {
  const sub = params[0];
  if (sub === "donor") return renderDonorRegister(view, params[1]);
  if (sub === "hospital") return renderHospitalRegister(view, params[1]);
  view.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-card">
        <div class="auth-brand"><span class="brand-drop big">🩸</span></div>
        <h1>Pilih Jenis Akun</h1>
        <p class="muted">Pilihan ini bersifat permanen dan menentukan alur aplikasi Anda.</p>
        <a href="#/register/donor" class="choice-card">
          <span class="choice-icon">🩸</span>
          <div><strong>Pendonor Darah</strong>
          <small>Daftar sebagai pendonor sukarela, siap membantu kebutuhan darah darurat.</small></div>
        </a>
        <a href="#/register/hospital" class="choice-card">
          <span class="choice-icon">🏥</span>
          <div><strong>Rumah Sakit / PMI</strong>
          <small>Siarkan kebutuhan darah dan kelola pendonor yang hadir.</small></div>
        </a>
        <p class="auth-alt">Sudah punya akun? <a href="#/login">Masuk</a></p>
      </div>
    </div>`;
});

const PASSWORD_RE = /^(?=.*[0-9])(?=.*[a-z])(?=.*[A-Z])(?=.*[@#$%^&+=!]).{8,}$/;

// Input type=date menghasilkan "yyyy-mm-dd". Format manual dd/mm/yyyy agar
// tidak bergeser satu hari karena parsing UTC pada zona waktu negatif.
function dateInputToDmy(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

async function isPhoneTaken(phone) {
  try {
    const snap = await db.ref("Users").orderByChild("phone").equalTo(phone).once("value");
    return snap.exists();
  } catch (e) {
    // Rules baru tidak mengizinkan membaca seluruh /Users. Keunikan nomor
    // telepon bukan pengaman utama (email tetap unik di Firebase Auth).
    return false;
  }
}

// Navigasi wizard registrasi. Sengaja memakai tautan hash langsung (bukan
// handler async) agar tombol Kembali/Batalkan merespons pada klik pertama.
function registrationNavHTML(backHref, cancelHref, cancelLabel = "Batalkan") {
  return `
    <div class="reg-nav">
      <a class="btn btn-outline btn-sm" href="${esc(backHref)}">← Kembali</a>
      <a class="btn btn-ghost btn-sm" href="${esc(cancelHref)}">${esc(cancelLabel)}</a>
    </div>`;
}

// ---------------------------------------------------------------- Komponen provinsi
// Markup input provinsi yang sama dengan Step 2 (teks + datalist, bukan select).
// Sengaja didefinisikan lokal agar halaman registrasi tetap bisa dirender
// meskipun versi helpers.js yang termuat belum menyediakan helper ini.
function provinceAutocompleteHTML(id, value = "", opts = {}) {
  const required = opts.required === false ? "" : " required";
  const placeholder = opts.placeholder || "contoh: Jawa Barat";
  return `<input class="input province-input" id="${esc(id)}" list="dl-provinces" value="${esc(value)}" placeholder="${esc(placeholder)}"${required}>`;
}

// Alias tambahan yang belum tentu ada di helpers.js versi lama.
const PROVINCE_LOCAL_ALIASES = { dkj: "DKI Jakarta", dki: "DKI Jakarta" };

// Cocokkan nama provinsi dengan nama baku atau singkatan/alias (mis. "DKJ",
// "Jabar"). Dipakai sebagai fallback bila helper pencarian bersama belum ada.
function provinceMatchesQuery(name, query) {
  const norm = v => String(v == null ? "" : v)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
  const q = norm(query).replace(/\s+/g, "");
  if (!q) return true;
  const key = norm(name).replace(/\s+/g, "");
  if (key.includes(q)) return true;
  const base = (typeof PROVINCE_ALIASES === "object" && PROVINCE_ALIASES) ? PROVINCE_ALIASES : {};
  const merged = Object.assign({}, base, PROVINCE_LOCAL_ALIASES);
  const aliases = Object.keys(merged).filter(a => merged[a] === name).map(norm);
  return aliases.some(a => a.replace(/\s+/g, "").includes(q));
}

// Kanonikalisasi nama provinsi. Memakai helper bersama bila ada, lalu
// menambahkan alias "DKJ" yang belum tentu ada di versi helpers.js lama.
function canonicalProvinceValue(value) {
  let canonical = typeof canonicalProvince === "function" ? canonicalProvince(value) : "";
  if (!canonical) {
    const compact = String(value == null ? "" : value).toLowerCase().replace(/[^a-z0-9]+/g, "");
    if (compact === "dkj") canonical = "DKI Jakarta";
  }
  return canonical;
}

// Pasang autocomplete provinsi. Bila helper bersama tersedia, gunakan helper
// Step 2 tersebut; jika tidak, pakai filter lokal + kanonikalisasi saat blur.
function bindProvinceAutocomplete(input) {
  if (!input) return;
  if (typeof bindProvinceInput === "function") {
    bindProvinceInput(input);
    return;
  }
  const refresh = () => {
    if (typeof setDatalistOptions !== "function" || typeof ID_PROVINCES === "undefined") return;
    // Kueri kosong menampilkan semua provinsi; tanpa kecocokan, kosongkan
    // agar pengguna tidak disesatkan oleh saran yang tidak relevan.
    setDatalistOptions("dl-provinces", ID_PROVINCES.filter(p => provinceMatchesQuery(p, input.value)));
  };
  const canonicalize = () => {
    const canonical = canonicalProvinceValue(input.value);
    if (canonical && input.value.trim() !== canonical) input.value = canonical;
  };
  input.addEventListener("focus", refresh);
  input.addEventListener("input", refresh);
  input.addEventListener("change", canonicalize);
  input.addEventListener("blur", canonicalize);
  refresh();
}

// ---------------------------------------------------------------- Registrasi PENDONOR
function renderDonorRegister(view, stepStr) {
  const step = Math.min(3, Math.max(1, parseInt(stepStr || "1", 10)));
  view.innerHTML = `
    ${datalistHTML()}
    <div class="auth-wrap">
      <div class="auth-card wide">
        <div class="stepper">
          <div class="step ${step >= 1 ? "on" : ""}"><i>1</i>Data Diri</div>
          <div class="step ${step >= 2 ? "on" : ""}"><i>2</i>KTP & Alamat</div>
          <div class="step ${step >= 3 ? "on" : ""}"><i>3</i>Selfie</div>
        </div>
        <div id="reg-body"></div>
      </div>
    </div>`;
  const body = view.querySelector("#reg-body");
  if (step === 1) renderDonorStep1(body);
  if (step === 2) renderDonorStep2(body);
  if (step === 3) renderDonorStep3(body);
}

function renderDonorStep1(body) {
  const maxBirthDate = dateYearsAgo(18);
  const defaultBirthDate = dateYearsAgo(18);
  body.innerHTML = `
    <h2 class="form-title">Data Diri Pendonor</h2>
    <form id="f1" class="form">
      <label class="field"><span>Nama Lengkap</span>
        <input class="input" id="d-name" placeholder="contoh: Budi Santoso" required></label>
      <label class="field"><span>Email</span>
        <input class="input" id="d-email" type="email" placeholder="contoh: budi@email.com" required></label>
      <label class="field"><span>No. Telepon (WhatsApp aktif)</span>
        <div class="phone-wrap">
          ${countryCodeControlHTML("d-cc", "+62")}
          <input class="input" id="d-phone" type="tel" placeholder="contoh: 812 3456 7890" required>
        </div>
        <small class="hint">Pilih kode negara, lalu ketik nomor tanpa awalan 0 / kode negara</small>
      </label>
      ${pwFieldHTML("d-pass", "contoh: Darah4Life!")}
      <label class="field"><span>Golongan Darah</span>
        <select class="input" id="d-blood" required>${BLOOD_TYPES.map(b => `<option>${b}</option>`).join("")}</select></label>
      <label class="field"><span>Tempat Lahir (Provinsi)</span>
        ${provinceAutocompleteHTML("d-birthplace", canonicalProvinceValue(App.profile && App.profile.birthPlace), { placeholder: "contoh: DKI Jakarta" })}
        <small class="hint">Ketik atau pilih provinsi resmi Indonesia — singkatan seperti DKJ atau Jabar otomatis dipetakan. Data tersimpan baku, mis. DKI Jakarta (bukan hanya "Jakarta").</small></label>
      <label class="field"><span>Tanggal Lahir</span>
        <input class="input" id="d-birthdate" type="date" value="${defaultBirthDate}" max="${maxBirthDate}" min="1900-01-01" required>
        <small class="hint">Pendonor minimal berusia 18 tahun. Ketuk di mana saja pada kolom untuk membuka kalender.</small></label>
      <div class="grid2">
        <label class="field"><span>Tinggi (cm)</span>
          <input class="input" id="d-height" type="number" min="100" max="230" placeholder="contoh: 170" required></label>
        <label class="field"><span>Berat (kg)</span>
          <input class="input" id="d-weight" type="number" min="30" max="200" placeholder="contoh: 65" required></label>
      </div>
      <button class="btn btn-primary btn-block" type="submit">Buat Akun & Lanjut</button>
    </form>
    ${registrationNavHTML("#/register", "#/register", "Batalkan Pendaftaran")}`;

  const pwCtl = bindPasswordPair(body, "d-pass");
  bindCountryCodeControls(body);
  bindCleanInput(body.querySelector("#d-name"), cleanDisplayName);
  bindCleanInput(body.querySelector("#d-phone"), sanitizePhoneTyping);
  bindCleanInput(body.querySelector("#d-birthplace"), cleanRegionName);
  bindProvinceAutocomplete(body.querySelector("#d-birthplace"));
  bindDatePicker(body.querySelector("#d-birthdate"));

  body.querySelector("#f1").onsubmit = async (e) => {
    e.preventDefault();
    const g = id => body.querySelector(id).value.trim();
    const email = g("#d-email");
    const cc = body.querySelector("#d-cc").value;
    const localPhone = phoneLocalPart(body.querySelector("#d-phone").value, cc);
    if (!localPhone) return toast("Nomor telepon wajib diisi", "error");
    if (!/^\d{8,13}$/.test(localPhone)) return toast("Nomor telepon tidak valid (8–13 digit)", "error");
    const phone = cc + localPhone;
    if (!pwCtl.valid()) return toast("Password belum valid atau konfirmasi belum sama", "error");
    const birthDateInput = body.querySelector("#d-birthdate").value;
    if (!birthDateInput) return toast("Tanggal lahir wajib diisi", "error");
    if (birthDateInput > maxBirthDate) return toast("Pendonor minimal berusia 18 tahun", "error");
    const birthPlace = canonicalProvinceValue(g("#d-birthplace"));
    if (!birthPlace) return toast("Tempat lahir harus berupa provinsi resmi Indonesia (pilih dari daftar).", "error");
    try {
      if (await isPhoneTaken(phone)) return toast("Nomor telepon sudah terdaftar", "error");
      const cred = await auth.createUserWithEmailAndPassword(email, body.querySelector("#d-pass").value);
      App.user = cred.user;
      const birthDate = dateInputToDmy(birthDateInput);
      const updates = {
        name: cleanDisplayName(g("#d-name")), email, phone, role: "DONOR",
        bloodType: g("#d-blood"), height: g("#d-height"), weight: g("#d-weight"),
        birthPlace, birthDate,
        isVerified: "false", totalDonation: 0, lastDonationDate: "-",
        addressCity: "Kota belum diatur",
      };
      await db.ref("Users/" + cred.user.uid).update(updates);
      App.profile = { ...(App.profile || {}), ...updates };
      bindProfile(cred.user.uid);
      toast("Registrasi Tahap 1 Berhasil");
      navigate("#/register/donor/2");
    } catch (err) {
      const m = String(err.message || err);
      toast(m.includes("already in use") ? "Email ini sudah terdaftar" : "Gagal: " + m, "error");
    }
  };
}

function renderDonorStep2(body) {
  if (!App.user) return navigate("#/login");
  const p = App.profile || {};
  const d = loadFormDraft("reg-donor-2");
  const v = k => esc(d[k] != null ? d[k] : (p[k] || ""));
  const cityVal = d.addressCity != null
    ? esc(d.addressCity)
    : esc(p.addressCity && p.addressCity !== "Kota belum diatur" ? p.addressCity : "");
  body.innerHTML = `
    <h2 class="form-title">Alamat KTP & Foto</h2>
    <form id="f2" class="form">
      <div class="grid2">
        <label class="field"><span>Provinsi</span>
          ${provinceAutocompleteHTML("a-province", d.addressProvince != null ? d.addressProvince : (p.addressProvince || ""))}</label>
        <label class="field"><span>Kota / Kabupaten</span>
          <input class="input" id="a-city" list="dl-reg-cities" value="${cityVal}" placeholder="contoh: Bandung" required></label>
        <label class="field"><span>Kecamatan</span>
          <input class="input" id="a-district" list="dl-reg-districts" value="${v("addressDistrict")}" placeholder="contoh: Kec. Cibeunying" required></label>
        <label class="field"><span>Kelurahan / Desa</span>
          <input class="input" id="a-village" list="dl-reg-villages" value="${v("addressVillage")}" placeholder="contoh: Kel. Babakan Ciamis" required></label>
        <label class="field"><span>Jalan &amp; No. Rumah</span>
          <input class="input" id="a-street" value="${v("addressStreet")}" placeholder="contoh: Jl. Asia Afrika No. 8" required></label>
        <div class="grid2">
          <label class="field"><span>RT</span><input class="input" id="a-rt" value="${v("addressRt")}" placeholder="001" required></label>
          <label class="field"><span>RW</span><input class="input" id="a-rw" value="${v("addressRw")}" placeholder="002" required></label>
        </div>
        <label class="field"><span>Kode Pos</span><input class="input" id="a-postal" value="${v("addressPostal")}" inputmode="numeric" pattern="[0-9]{5}" placeholder="contoh: 40111" required></label>
      </div>
      <label class="field"><span>Foto KTP</span>
        <input type="file" id="a-ktp" accept="image/*" class="input" required>
        <small class="hint">Foto dokumen terlihat jelas, tidak buram</small>
        <div class="photo-preview" id="ktp-preview"></div>
      </label>
      <button class="btn btn-primary btn-block" type="submit">Simpan Alamat & Lanjut</button>
    </form>
    ${registrationNavHTML("#/register/donor/1", "#/home", "Batalkan & ke Beranda")}`;

  ["#a-province", "#a-city", "#a-district", "#a-village"].forEach(sel => {
    bindCleanInput(body.querySelector(sel), cleanRegionName);
  });
  bindProvinceAutocomplete(body.querySelector("#a-province"));
  bindRegionCascade(body);
  const donorAddrFields = {
    addressProvince: "#a-province", addressCity: "#a-city", addressDistrict: "#a-district",
    addressVillage: "#a-village", addressStreet: "#a-street", addressRt: "#a-rt",
    addressRw: "#a-rw", addressPostal: "#a-postal",
  };
  body.querySelector("#f2").addEventListener("input", () => {
    const data = {};
    Object.entries(donorAddrFields).forEach(([k, sel]) => { data[k] = body.querySelector(sel).value; });
    saveFormDraft("reg-donor-2", data);
  });

  body.querySelector("#a-ktp").onchange = (e) => {
    const f = e.target.files[0];
    if (f) body.querySelector("#ktp-preview").innerHTML = `<img src="${URL.createObjectURL(f)}">`;
  };

  body.querySelector("#f2").onsubmit = async (e) => {
    e.preventDefault();
    const g = id => body.querySelector(id).value.trim();
    const file = body.querySelector("#a-ktp").files[0];
    if (!file) return toast("Foto KTP wajib diunggah", "error");
    const province = canonicalProvinceValue(g("#a-province"));
    if (!province) return toast("Provinsi harus berupa nama provinsi resmi Indonesia.", "error");
    const regionError = validateRegionSelection({
      province, city: g("#a-city"),
      district: g("#a-district"), village: g("#a-village"),
    });
    if (regionError) return toast(regionError, "error");
    try {
      const ktpB64 = await fileToScaledBase64(file);
      const updates = {
        addressProvince: province,
        addressCity: cleanRegionName(g("#a-city")),
        addressDistrict: cleanRegionName(g("#a-district")),
        addressVillage: cleanRegionName(g("#a-village")),
        addressStreet: g("#a-street"), addressRt: g("#a-rt"), addressRw: g("#a-rw"),
        addressPostal: g("#a-postal"),
      };
      await db.ref("Users/" + App.user.uid).update(updates);
      // Foto KTP dipisah dari /Users agar tidak terbaca pengguna lain.
      await db.ref("PrivateUsers/" + App.user.uid).update({ ktpPhotoBase64: ktpB64 });
      App.profile = { ...(App.profile || {}), ...updates };
      clearFormDraft("reg-donor-2");
      navigate("#/register/donor/3");
    } catch (err) { toast("Gagal menyimpan alamat: " + err.message, "error"); }
  };
}

function renderDonorStep3(body) {
  if (!App.user) return navigate("#/login");
  body.innerHTML = `
    <h2 class="form-title">Selfie & Riwayat Donor</h2>
    <form id="f3" class="form">
      <label class="field"><span>Foto Selfie (wajah terlihat jelas)</span>
        <input type="file" id="s-selfie" accept="image/*" class="input" required>
        <div class="photo-preview" id="selfie-preview"></div>
      </label>
      <label class="field"><span>Tanggal donor terakhir</span>
        <input class="input" id="s-last" type="date" max="${dateYearsAgo(0)}">
        <small class="hint">Kosongkan bila belum pernah mendonor</small>
      </label>
      <button class="btn btn-primary btn-block" type="submit">Selesaikan Pendaftaran</button>
    </form>
    ${registrationNavHTML("#/register/donor/2", "#/home", "Batalkan & ke Beranda")}`;

  bindDatePicker(body.querySelector("#s-last"));

  body.querySelector("#s-selfie").onchange = (e) => {
    const f = e.target.files[0];
    if (f) body.querySelector("#selfie-preview").innerHTML = `<img src="${URL.createObjectURL(f)}">`;
  };

  body.querySelector("#f3").onsubmit = async (e) => {
    e.preventDefault();
    const file = body.querySelector("#s-selfie").files[0];
    const dv = body.querySelector("#s-last").value;
    const last = dateInputToDmy(dv) || "-";
    try {
      const updates = { lastDonationDate: last };
      const photos = {};
      if (file) photos.selfiePhotoBase64 = await fileToScaledBase64(file);
      await db.ref("Users/" + App.user.uid).update(updates);
      if (Object.keys(photos).length) await db.ref("PrivateUsers/" + App.user.uid).update(photos);
      toast("Pendaftaran Pendonor Selesai! Menunggu verifikasi KYC.", "success");
      navigate("#/home", true);
    } catch (err) { toast("Gagal menyimpan data: " + err.message, "error"); }
  };
}

// ---------------------------------------------------------------- Registrasi RUMAH SAKIT
function renderHospitalRegister(view, stepStr) {
  const step = Math.min(3, Math.max(1, parseInt(stepStr || "1", 10)));
  view.innerHTML = `
    ${datalistHTML()}
    <div class="auth-wrap">
      <div class="auth-card wide">
        <div class="stepper">
          <div class="step ${step >= 1 ? "on" : ""}"><i>1</i>Profil RS</div>
          <div class="step ${step >= 2 ? "on" : ""}"><i>2</i>Alamat</div>
          <div class="step ${step >= 3 ? "on" : ""}"><i>3</i>Izin & Kebutuhan</div>
        </div>
        <div id="reg-body"></div>
      </div>
    </div>`;
  const body = view.querySelector("#reg-body");
  if (step === 1) renderHospStep1(body);
  if (step === 2) renderHospStep2(body);
  if (step === 3) renderHospStep3(body);
}

function renderHospStep1(body) {
  body.innerHTML = `
    <h2 class="form-title">Profil Rumah Sakit</h2>
    <form id="h1" class="form">
      <label class="field"><span>Nama Rumah Sakit / PMI</span>
        <input class="input" id="h-name" placeholder="contoh: RSUD Kota Bandung" required></label>
      <label class="field"><span>Email</span>
        <input class="input" id="h-email" type="email" placeholder="contoh: admin@rsudbandung.co.id" required></label>
      <label class="field"><span>No. Telepon (kantor)</span>
        <div class="phone-wrap">
          ${countryCodeControlHTML("h-cc", "+62")}
          <input class="input" id="h-phone" type="tel" placeholder="contoh: 22 4213 00" required>
        </div>
        <small class="hint">Pilih kode negara, lalu ketik nomor tanpa awalan 0 / kode negara</small>
      </label>
      ${pwFieldHTML("h-pass", "contoh: RSbandung4!")}
      <div class="grid2">
        <label class="field"><span>Jam Buka</span>
          <input class="input" id="h-open" type="time" value="08:00" required></label>
        <label class="field"><span>Jam Tutup</span>
          <input class="input" id="h-close" type="time" value="21:00" required></label>
      </div>
      <button class="btn btn-primary btn-block" type="submit">Buat Akun & Lanjut</button>
    </form>
    ${registrationNavHTML("#/register", "#/register", "Batalkan Pendaftaran")}`;

  const pwCtl = bindPasswordPair(body, "h-pass");
  bindCountryCodeControls(body);
  bindCleanInput(body.querySelector("#h-name"), cleanDisplayName);
  bindCleanInput(body.querySelector("#h-phone"), sanitizePhoneTyping);
  bindTimePicker(body.querySelector("#h-open"));
  bindTimePicker(body.querySelector("#h-close"));

  body.querySelector("#h1").onsubmit = async (e) => {
    e.preventDefault();
    const g = id => body.querySelector(id).value.trim();
    const cc = body.querySelector("#h-cc").value;
    const localPhone = phoneLocalPart(body.querySelector("#h-phone").value, cc);
    if (!localPhone) return toast("Nomor telepon kantor wajib diisi", "error");
    if (!/^\d{8,13}$/.test(localPhone)) return toast("Nomor telepon kantor tidak valid (8–13 digit)", "error");
    const openTime = normalizeTimeValue(g("#h-open"));
    const closeTime = normalizeTimeValue(g("#h-close"));
    if (!openTime || !closeTime) return toast("Jam buka dan jam tutup wajib diisi (format 24 jam).", "error");
    const hoursError = operatingHoursError(openTime, closeTime);
    if (hoursError) return toast(hoursError, "error");
    const phone = cc + localPhone;
    if (!pwCtl.valid()) return toast("Password belum valid atau konfirmasi belum sama", "error");
    try {
      if (await isPhoneTaken(phone)) return toast("Nomor telepon sudah terdaftar", "error");
      const cred = await auth.createUserWithEmailAndPassword(g("#h-email"), body.querySelector("#h-pass").value);
      App.user = cred.user;
      const updates = {
        name: cleanDisplayName(g("#h-name")), email: g("#h-email"), phone,
        role: "HOSPITAL", openTime, closeTime,
        isVerified: "false",
      };
      await db.ref("Users/" + cred.user.uid).update(updates);
      App.profile = { ...(App.profile || {}), ...updates };
      bindProfile(cred.user.uid);
      toast("Registrasi Tahap 1 Berhasil");
      navigate("#/register/hospital/2");
    } catch (err) {
      const m = String(err.message || err);
      toast(m.includes("already in use") ? "Email ini sudah terdaftar" : "Gagal: " + m, "error");
    }
  };
}

function renderHospStep2(body) {
  if (!App.user) return navigate("#/login");
  const p = App.profile || {};
  const d = loadFormDraft("reg-hospital-2");
  const v = k => esc(d[k] != null ? d[k] : (p[k] || ""));
  const cityVal = d.addressCity != null
    ? esc(d.addressCity)
    : esc(p.addressCity && p.addressCity !== "Kota belum diatur" ? p.addressCity : "");
  body.innerHTML = `
    <h2 class="form-title">Alamat Rumah Sakit</h2>
    <form id="h2" class="form">
      <div class="grid2">
        <label class="field"><span>Provinsi</span>
          ${provinceAutocompleteHTML("a-province", d.addressProvince != null ? d.addressProvince : (p.addressProvince || ""))}</label>
        <label class="field"><span>Kota / Kabupaten</span>
          <input class="input" id="a-city" list="dl-reg-cities" value="${cityVal}" placeholder="contoh: Bandung" required></label>
        <label class="field"><span>Kecamatan</span>
          <input class="input" id="a-district" list="dl-reg-districts" value="${v("addressDistrict")}" placeholder="contoh: Kec. Sumur Bandung" required></label>
        <label class="field"><span>Kelurahan / Desa</span>
          <input class="input" id="a-village" list="dl-reg-villages" value="${v("addressVillage")}" placeholder="contoh: Kel. Babakan Ciamis"></label>
        <label class="field"><span>Jalan &amp; No.</span>
          <input class="input" id="a-street" value="${v("addressStreet")}" placeholder="contoh: Jl. Sinkawu No. 6" required></label>
        <div class="grid2">
          <label class="field"><span>RT</span><input class="input" id="a-rt" value="${v("addressRt")}" placeholder="001"></label>
          <label class="field"><span>RW</span><input class="input" id="a-rw" value="${v("addressRw")}" placeholder="002"></label>
        </div>
        <label class="field"><span>Kode Pos</span><input class="input" id="a-postal" value="${v("addressPostal")}" inputmode="numeric" pattern="[0-9]{5}" placeholder="contoh: 40151" required></label>
      </div>
      <button class="btn btn-primary btn-block" type="submit">Simpan Alamat & Lanjut</button>
    </form>
    ${registrationNavHTML("#/register/hospital/1", "#/hospital", "Batalkan & ke Beranda")}`;

  ["#a-province", "#a-city", "#a-district", "#a-village"].forEach(sel => {
    bindCleanInput(body.querySelector(sel), cleanRegionName);
  });
  bindProvinceAutocomplete(body.querySelector("#a-province"));
  bindRegionCascade(body);
  const hospAddrFields = {
    addressProvince: "#a-province", addressCity: "#a-city", addressDistrict: "#a-district",
    addressVillage: "#a-village", addressStreet: "#a-street", addressRt: "#a-rt",
    addressRw: "#a-rw", addressPostal: "#a-postal",
  };
  body.querySelector("#h2").addEventListener("input", () => {
    const data = {};
    Object.entries(hospAddrFields).forEach(([k, sel]) => { data[k] = body.querySelector(sel).value; });
    saveFormDraft("reg-hospital-2", data);
  });

  body.querySelector("#h2").onsubmit = async (e) => {
    e.preventDefault();
    const g = id => body.querySelector(id).value.trim();
    const province = canonicalProvinceValue(g("#a-province"));
    if (!province) return toast("Provinsi harus berupa nama provinsi resmi Indonesia.", "error");
    const regionError = validateRegionSelection({
      province, city: g("#a-city"),
      district: g("#a-district"), village: g("#a-village"),
    });
    if (regionError) return toast(regionError, "error");
    try {
      const updates = {
        addressProvince: province,
        addressCity: cleanRegionName(g("#a-city")),
        addressDistrict: cleanRegionName(g("#a-district")),
        addressVillage: cleanRegionName(g("#a-village")),
        addressStreet: g("#a-street"), addressRt: g("#a-rt"), addressRw: g("#a-rw"),
        addressPostal: g("#a-postal"),
      };
      await db.ref("Users/" + App.user.uid).update(updates);
      App.profile = { ...(App.profile || {}), ...updates };
      clearFormDraft("reg-hospital-2");
      navigate("#/register/hospital/3");
    } catch (err) { toast("Gagal: " + err.message, "error"); }
  };
}

function renderHospStep3(body) {
  if (!App.user) return navigate("#/login");
  body.innerHTML = `
    <h2 class="form-title">Izin Operasional & Rata-rata Kebutuhan Harian</h2>
    <form id="h3" class="form">
      <label class="field"><span>Nomor Izin / Akreditasi</span>
        <input class="input" id="h-license" placeholder="contoh: 445/RS-PMI/2026" pattern="[A-Za-z0-9\\-\\/.]{4,}" required>
        <small class="hint">Huruf, angka, tanda hubung, dan garis miring diperbolehkan</small></label>
      <label class="field"><span>Foto Izin / Surat Rekomendasi PMI</span>
        <input type="file" id="h-license-photo" accept="image/*" class="input" required>
        <div class="photo-preview" id="license-preview"></div>
      </label>
      <h3 class="form-sub">Rata-rata pemakaian per hari (kantong) — boleh 0</h3>
      <p class="muted small">Kosongkan bila tidak ada pemakaian rutin golongan tersebut (dianggap 0).</p>
      <div class="grid4">
        ${BLOOD_TYPES.map(b => `
          <label class="field"><span>${b}</span><input class="input avg" data-b="${b}" type="number" min="0" max="50" placeholder="0"></label>`).join("")}
      </div>
      <button class="btn btn-primary btn-block" type="submit">Selesaikan Pendaftaran</button>
    </form>
    ${registrationNavHTML("#/register/hospital/2", "#/hospital", "Batalkan & ke Beranda")}`;

  body.querySelector("#h-license-photo").onchange = (e) => {
    const f = e.target.files[0];
    if (f) body.querySelector("#license-preview").innerHTML = `<img src="${URL.createObjectURL(f)}">`;
  };

  body.querySelector("#h3").onsubmit = async (e) => {
    e.preventDefault();
    const license = body.querySelector("#h-license").value.trim();
    if (!/^[A-Za-z0-9\-\/.]{4,}$/.test(license)) return toast("Nomor izin hanya boleh huruf, angka, -, /, .", "error");
    const file = body.querySelector("#h-license-photo").files[0];
    const avg = {};
    let valid = true;
    body.querySelectorAll(".avg").forEach(inp => {
      const v = parseInt(inp.value, 10);
      if (isNaN(v) || v < 0 || v > 50) valid = false;
      avg[inp.dataset.b] = String(isNaN(v) ? 0 : v);
    });
    if (!valid) return toast("Rata-rata pemakaian harus 0–50 kantong", "error");
    try {
      const updates = { licenseNumber: license, avgDailyUsage: avg };
      const photos = {};
      if (file) photos.licensePhotoBase64 = await fileToScaledBase64(file);
      await db.ref("Users/" + App.user.uid).update(updates);
      if (Object.keys(photos).length) await db.ref("PrivateUsers/" + App.user.uid).update(photos);
      App.profile = { ...(App.profile || {}), ...updates };
      toast("Registrasi RS Selesai! Menunggu verifikasi KYC.", "success");
      navigate("#/hospital", true);
    } catch (err) { toast("Gagal: " + err.message, "error"); }
  };
}
