// Halaman autentikasi: login, pilihan role, registrasi pendonor (3 tahap), registrasi RS (3 tahap).

// ---------------------------------------------------------------- LOGIN
registerRoute("login", (view) => {
  view.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-card">
        <div class="auth-brand"><span class="brand-drop big">🩸</span></div>
        <h1>Donor Darah <small>&amp; Obat Langka</small></h1>
        <p class="muted center">Hubungkan pendonor dengan rumah sakit yang membutuhkan — cepat, aman, terverifikasi.</p>
        <form id="form-login" class="form">
          <label class="field"><span>Email</span>
            <input class="input" id="li-email" type="email" placeholder="nama@email.com" autocomplete="email" required>
          </label>
          ${pwFieldHtml({ id: "li-pass", label: "Password", placeholder: "Masukkan password", autocomplete: "current-password" })}
          <button class="btn btn-primary btn-block" id="btn-login">Masuk</button>
        </form>
        <p class="auth-alt">Belum punya akun? <a href="#/register">Daftar sekarang</a></p>
      </div>
    </div>`;

  attachPasswordToggles(view);

  view.querySelector("#form-login").onsubmit = async (e) => {
    e.preventDefault();
    const email = view.querySelector("#li-email").value.trim();
    const pass = view.querySelector("#li-pass").value;
    const btn = view.querySelector("#btn-login");
    btn.disabled = true; btn.textContent = "Memproses...";

    try {
      let cred;
      if (email.toLowerCase() === ADMIN_EMAIL && pass === ADMIN_PASSWORD) {
        // Provision akun admin (sama dengan LoginActivity)
        try {
          cred = await auth.signInWithEmailAndPassword(ADMIN_EMAIL, ADMIN_PASSWORD);
        } catch (err) {
          cred = await auth.createUserWithEmailAndPassword(ADMIN_EMAIL, ADMIN_PASSWORD);
        }
        const uid = cred.user.uid;
        await ensureAdminProfile(uid);
        App.user = cred.user;
        bindProfile(uid);
        navigate("#/admin", true);
        return;
      }
      cred = await auth.signInWithEmailAndPassword(email, pass);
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
        <p class="muted center">Pilihan ini bersifat permanen dan menentukan alur aplikasi Anda.</p>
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

async function isPhoneTaken(phone) {
  const snap = await db.ref("Users").orderByChild("phone").equalTo(phone).once("value");
  return snap.exists();
}

// ---------------------------------------------------------------- Registrasi PENDONOR (3 tahap)
function renderDonorRegister(view, stepStr) {
  const step = Math.min(3, Math.max(1, parseInt(stepStr || "1", 10)));
  view.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-card wide">
        <div class="stepper">
          <div class="step ${step >= 1 ? "on" : ""}"><i>1</i>Data Diri</div>
          <div class="step ${step >= 2 ? "on" : ""}"><i>2</i>KTP &amp; Alamat</div>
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
  const todayIso = new Date().toISOString().split("T")[0];
  body.innerHTML = `
    <h2 class="form-title">Data Diri Pendonor</h2>
    <form id="f1" class="form">
      <div class="grid2">
        <label class="field"><span>Nama Lengkap</span>
          <input class="input" id="d-name" placeholder="Contoh: Budi Santoso" required>
        </label>
        <label class="field"><span>Email</span>
          <input class="input" id="d-email" type="email" placeholder="Contoh: budi@email.com" required>
        </label>
        ${phoneFieldHtml({ id: "d-phone", label: "No. Telepon (otomatis +62)", placeholder: "81234567890" })}
        <label class="field"><span>Golongan Darah</span>
          <select class="input" id="d-blood" required>${BLOOD_TYPES.map(b => `<option>${b}</option>`).join("")}</select>
        </label>
        <label class="field"><span>Tempat Lahir</span>
          <input class="input" id="d-birthplace" type="text" placeholder="Contoh: Jakarta Selatan" required>
        </label>
        <label class="field"><span>Tanggal Lahir</span>
          <input class="input" id="d-birthdate" type="date" max="${todayIso}" required>
        </label>
        <label class="field"><span>Tinggi Badan (cm)</span>
          <input class="input" id="d-height" type="number" min="100" max="230" placeholder="Contoh: 170" required>
        </label>
        <label class="field"><span>Berat Badan (kg)</span>
          <input class="input" id="d-weight" type="number" min="30" max="200" placeholder="Contoh: 65" required>
        </label>
      </div>
      <div class="grid2">
        ${pwFieldHtml({ id: "d-pass", label: "Password", placeholder: "Min. 8 karakter", autocomplete: "new-password", extraHtml: pwChecklistHtml("d") })}
        ${pwFieldHtml({ id: "d-pass-confirm", label: "Konfirmasi Password", placeholder: "Ulangi password", autocomplete: "new-password", extraHtml: `<small class="pw-match" id="d-pass-match"></small>` })}
      </div>
      <button class="btn btn-primary btn-block" type="submit">Buat Akun &amp; Lanjut</button>
    </form>`;

  attachPasswordToggles(body);
  bindIdPhoneInput(body.querySelector("#d-phone"));
  bindPasswordChecklist(
    body.querySelector("#d-pass"),
    body.querySelector("#d-checklist"),
    body.querySelector("#d-pass-confirm"),
    body.querySelector("#d-pass-match")
  );

  body.querySelector("#f1").onsubmit = async (e) => {
    e.preventDefault();
    const g = id => body.querySelector(id).value.trim();
    const email = g("#d-email");
    const pass = body.querySelector("#d-pass").value;
    const passConfirm = body.querySelector("#d-pass-confirm").value;
    const phone = normalizeIdPhone(g("#d-phone"));

    if (!isPasswordStrong(pass)) return toast("Password belum memenuhi semua ketentuan keamanan", "error");
    if (pass !== passConfirm) return toast("Konfirmasi password tidak cocok", "error");
    if (!/^\+62\d{7,14}$/.test(phone)) return toast("Nomor telepon tidak valid (masukkan 8–13 digit setelah +62)", "error");

    try {
      if (await isPhoneTaken(phone)) return toast("Nomor telepon sudah terdaftar", "error");
      const cred = await auth.createUserWithEmailAndPassword(email, pass);
      App.user = cred.user;
      await db.ref("Users/" + cred.user.uid).update({
        name: g("#d-name"),
        email,
        phone,
        role: "DONOR",
        bloodType: g("#d-blood"),
        height: g("#d-height"),
        weight: g("#d-weight"),
        birthPlace: g("#d-birthplace"),
        birthDate: isoToIdDate(g("#d-birthdate")),
        isVerified: "false",
        totalDonation: 0,
        lastDonationDate: "-",
        addressCity: "Kota belum diatur",
      });
      bindProfile(cred.user.uid);
      toast("Registrasi Tahap 1 Berhasil", "success");
      navigate("#/register/donor/2");
    } catch (err) {
      const m = String(err.message || err);
      toast(m.includes("already in use") ? "Email ini sudah terdaftar" : "Gagal: " + m, "error");
    }
  };
}

function renderDonorStep2(body) {
  if (!App.user) return navigate("#/login");
  body.innerHTML = `
    <h2 class="form-title">Alamat KTP &amp; Foto</h2>
    <p class="hint">Ketik wilayah Anda untuk memilih saran alamat otomatis.</p>
    <form id="f2" class="form">
      <div class="grid2">
        <label class="field"><span>Provinsi</span><input class="input" id="a-province" placeholder="Contoh: Jawa Barat" autocomplete="off" required></label>
        <label class="field"><span>Kota / Kabupaten</span><input class="input" id="a-city" placeholder="Contoh: Kota Bandung" autocomplete="off" required></label>
        <label class="field"><span>Kecamatan</span><input class="input" id="a-district" placeholder="Contoh: Coblong" autocomplete="off" required></label>
        <label class="field"><span>Kelurahan / Desa</span><input class="input" id="a-village" placeholder="Contoh: Dago" autocomplete="off" required></label>
        <label class="field"><span>Jalan / Alamat Lengkap</span><input class="input" id="a-street" placeholder="Contoh: Jl. Ir. H. Juanda No. 12" autocomplete="off" required></label>
        <div class="grid2">
          <label class="field"><span>RT</span><input class="input" id="a-rt" inputmode="numeric" placeholder="001" required></label>
          <label class="field"><span>RW</span><input class="input" id="a-rw" inputmode="numeric" placeholder="005" required></label>
        </div>
        <label class="field"><span>Kode Pos (5 digit)</span><input class="input" id="a-postal" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" placeholder="Contoh: 40135" required></label>
      </div>
      <label class="field"><span>Foto KTP</span>
        <input type="file" id="a-ktp" accept="image/*" class="input" required>
        <div class="photo-preview" id="ktp-preview"></div>
      </label>
      <button class="btn btn-primary btn-block" type="submit">Simpan Alamat &amp; Lanjut</button>
    </form>`;

  initAddressAutocomplete(body);

  body.querySelector("#a-ktp").onchange = (e) => {
    const f = e.target.files[0];
    if (f) body.querySelector("#ktp-preview").innerHTML = `<img src="${URL.createObjectURL(f)}" alt="Preview KTP">`;
  };

  body.querySelector("#f2").onsubmit = async (e) => {
    e.preventDefault();
    const g = id => body.querySelector(id).value.trim();
    const file = body.querySelector("#a-ktp").files[0];
    if (!file) return toast("Foto KTP wajib diunggah", "error");
    try {
      const ktpB64 = await fileToScaledBase64(file);
      await db.ref("Users/" + App.user.uid).update({
        addressProvince: g("#a-province"), addressCity: g("#a-city"),
        addressDistrict: g("#a-district"), addressVillage: g("#a-village"),
        addressStreet: g("#a-street"), addressRt: g("#a-rt"), addressRw: g("#a-rw"),
        addressPostal: g("#a-postal"), ktpPhotoBase64: ktpB64,
      });
      navigate("#/register/donor/3");
    } catch (err) { toast("Gagal menyimpan alamat: " + err.message, "error"); }
  };
}

function renderDonorStep3(body) {
  if (!App.user) return navigate("#/login");
  const todayIso = new Date().toISOString().split("T")[0];
  body.innerHTML = `
    <h2 class="form-title">Selfie &amp; Riwayat Donor</h2>
    <form id="f3" class="form">
      <label class="field"><span>Foto Selfie (wajah terlihat jelas)</span>
        <input type="file" id="s-selfie" accept="image/*" class="input" required>
        <div class="photo-preview" id="selfie-preview"></div>
      </label>
      <label class="field"><span>Tanggal donor terakhir (opsional — kosongkan bila belum pernah)</span>
        <input class="input" id="s-last" type="date" max="${todayIso}">
      </label>
      <button class="btn btn-primary btn-block" type="submit">Selesaikan Pendaftaran</button>
    </form>`;

  body.querySelector("#s-selfie").onchange = (e) => {
    const f = e.target.files[0];
    if (f) body.querySelector("#selfie-preview").innerHTML = `<img src="${URL.createObjectURL(f)}" alt="Preview Selfie">`;
  };

  body.querySelector("#f3").onsubmit = async (e) => {
    e.preventDefault();
    const file = body.querySelector("#s-selfie").files[0];
    const lastIso = body.querySelector("#s-last").value.trim();
    try {
      const updates = { lastDonationDate: lastIso ? isoToIdDate(lastIso) : "-" };
      if (file) updates.selfiePhotoBase64 = await fileToScaledBase64(file);
      await db.ref("Users/" + App.user.uid).update(updates);
      toast("Pendaftaran Pendonor Selesai! Menunggu verifikasi KYC.", "success");
      navigate("#/home", true);
    } catch (err) { toast("Gagal menyimpan data: " + err.message, "error"); }
  };
}

// ---------------------------------------------------------------- Registrasi RUMAH SAKIT (3 tahap)
function renderHospitalRegister(view, stepStr) {
  const step = Math.min(3, Math.max(1, parseInt(stepStr || "1", 10)));
  view.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-card wide">
        <div class="stepper">
          <div class="step ${step >= 1 ? "on" : ""}"><i>1</i>Profil RS</div>
          <div class="step ${step >= 2 ? "on" : ""}"><i>2</i>Alamat</div>
          <div class="step ${step >= 3 ? "on" : ""}"><i>3</i>Izin &amp; Kebutuhan</div>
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
      <div class="grid2">
        <label class="field"><span>Nama Rumah Sakit / PMI</span>
          <input class="input" id="h-name" placeholder="Contoh: RSUP Dr. Hasan Sadikin" required>
        </label>
        <label class="field"><span>Email</span>
          <input class="input" id="h-email" type="email" placeholder="Contoh: humas@rumahsakit.id" required>
        </label>
        ${phoneFieldHtml({ id: "h-phone", label: "No. Telepon (otomatis +62)", placeholder: "81234567890" })}
        <div class="grid2">
          <label class="field"><span>Jam Buka</span>
            <input class="input" id="h-open" type="time" value="08:00" required>
          </label>
          <label class="field"><span>Jam Tutup</span>
            <input class="input" id="h-close" type="time" value="21:00" required>
          </label>
        </div>
      </div>
      <div class="grid2">
        ${pwFieldHtml({ id: "h-pass", label: "Password", placeholder: "Min. 8 karakter", autocomplete: "new-password", extraHtml: pwChecklistHtml("h") })}
        ${pwFieldHtml({ id: "h-pass-confirm", label: "Konfirmasi Password", placeholder: "Ulangi password", autocomplete: "new-password", extraHtml: `<small class="pw-match" id="h-pass-match"></small>` })}
      </div>
      <button class="btn btn-primary btn-block" type="submit">Buat Akun &amp; Lanjut</button>
    </form>`;

  attachPasswordToggles(body);
  bindIdPhoneInput(body.querySelector("#h-phone"));
  bindPasswordChecklist(
    body.querySelector("#h-pass"),
    body.querySelector("#h-checklist"),
    body.querySelector("#h-pass-confirm"),
    body.querySelector("#h-pass-match")
  );

  body.querySelector("#h1").onsubmit = async (e) => {
    e.preventDefault();
    const g = id => body.querySelector(id).value.trim();
    const pass = body.querySelector("#h-pass").value;
    const passConfirm = body.querySelector("#h-pass-confirm").value;
    const phone = normalizeIdPhone(g("#h-phone"));

    if (!isPasswordStrong(pass)) return toast("Password belum memenuhi semua ketentuan keamanan", "error");
    if (pass !== passConfirm) return toast("Konfirmasi password tidak cocok", "error");
    if (!/^\+62\d{7,14}$/.test(phone)) return toast("Nomor telepon tidak valid (masukkan 7–14 digit setelah +62)", "error");

    try {
      if (await isPhoneTaken(phone)) return toast("Nomor telepon sudah terdaftar", "error");
      const cred = await auth.createUserWithEmailAndPassword(g("#h-email"), pass);
      App.user = cred.user;
      await db.ref("Users/" + cred.user.uid).update({
        name: g("#h-name"),
        email: g("#h-email"),
        phone,
        role: "HOSPITAL",
        openTime: g("#h-open"),
        closeTime: g("#h-close"),
        isVerified: "false",
      });
      bindProfile(cred.user.uid);
      toast("Registrasi Tahap 1 Berhasil", "success");
      navigate("#/register/hospital/2");
    } catch (err) {
      const m = String(err.message || err);
      toast(m.includes("already in use") ? "Email ini sudah terdaftar" : "Gagal: " + m, "error");
    }
  };
}

function renderHospStep2(body) {
  if (!App.user) return navigate("#/login");
  body.innerHTML = `
    <h2 class="form-title">Alamat Rumah Sakit</h2>
    <p class="hint">Ketik wilayah untuk memilih saran alamat otomatis.</p>
    <form id="h2" class="form">
      <div class="grid2">
        <label class="field"><span>Provinsi</span><input class="input" id="a-province" placeholder="Contoh: Jawa Barat" autocomplete="off" required></label>
        <label class="field"><span>Kota / Kabupaten</span><input class="input" id="a-city" placeholder="Contoh: Kota Bandung" autocomplete="off" required></label>
        <label class="field"><span>Kecamatan</span><input class="input" id="a-district" placeholder="Contoh: Sukajadi" autocomplete="off" required></label>
        <label class="field"><span>Kelurahan / Desa</span><input class="input" id="a-village" placeholder="Contoh: Pasteur" autocomplete="off"></label>
        <label class="field"><span>Jalan / Alamat Lengkap</span><input class="input" id="a-street" placeholder="Contoh: Jl. Pasteur No. 38" autocomplete="off" required></label>
        <div class="grid2">
          <label class="field"><span>RT</span><input class="input" id="a-rt" inputmode="numeric" placeholder="002"></label>
          <label class="field"><span>RW</span><input class="input" id="a-rw" inputmode="numeric" placeholder="004"></label>
        </div>
        <label class="field"><span>Kode Pos (5 digit)</span><input class="input" id="a-postal" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" placeholder="Contoh: 40161" required></label>
      </div>
      <button class="btn btn-primary btn-block" type="submit">Simpan Alamat &amp; Lanjut</button>
    </form>`;

  initAddressAutocomplete(body);

  body.querySelector("#h2").onsubmit = async (e) => {
    e.preventDefault();
    const g = id => body.querySelector(id).value.trim();
    try {
      await db.ref("Users/" + App.user.uid).update({
        addressProvince: g("#a-province"), addressCity: g("#a-city"),
        addressDistrict: g("#a-district"), addressVillage: g("#a-village"),
        addressStreet: g("#a-street"), addressRt: g("#a-rt"), addressRw: g("#a-rw"),
        addressPostal: g("#a-postal"),
      });
      navigate("#/register/hospital/3");
    } catch (err) { toast("Gagal: " + err.message, "error"); }
  };
}

function renderHospStep3(body) {
  if (!App.user) return navigate("#/login");
  body.innerHTML = `
    <h2 class="form-title">Izin Operasional &amp; Rata-rata Kebutuhan Harian</h2>
    <form id="h3" class="form">
      <label class="field"><span>Nomor Identitas / Izin RS (hanya angka)</span>
        <input class="input" id="h-license" inputmode="numeric" pattern="[0-9]+" placeholder="Contoh: 445012345678" required>
        <small class="hint">Masukkan angka saja tanpa huruf atau tanda baca.</small>
      </label>
      <label class="field"><span>Foto Izin / Surat Rekomendasi PMI</span>
        <input type="file" id="h-license-photo" accept="image/*" class="input" required>
        <div class="photo-preview" id="license-preview"></div>
      </label>
      <h3 class="form-sub">Rata-rata pemakaian per hari (kantong)</h3>
      <div class="grid4">
        ${BLOOD_TYPES.map(b => `
          <label class="field"><span>${b}</span><input class="input avg" data-b="${b}" type="number" min="1" value="1" placeholder="1" required></label>`).join("")}
      </div>
      <button class="btn btn-primary btn-block" type="submit">Selesaikan Pendaftaran</button>
    </form>`;

  const licEl = body.querySelector("#h-license");
  licEl.addEventListener("input", () => {
    const cleaned = licEl.value.replace(/\D/g, "");
    if (licEl.value !== cleaned) licEl.value = cleaned;
  });

  body.querySelectorAll(".avg").forEach(inp => {
    inp.addEventListener("blur", () => {
      if (!inp.value || parseInt(inp.value, 10) < 1) inp.value = "1";
    });
  });

  body.querySelector("#h-license-photo").onchange = (e) => {
    const f = e.target.files[0];
    if (f) body.querySelector("#license-preview").innerHTML = `<img src="${URL.createObjectURL(f)}" alt="Preview Izin">`;
  };

  body.querySelector("#h3").onsubmit = async (e) => {
    e.preventDefault();
    const license = licEl.value.replace(/\D/g, "");
    if (!license) return toast("Nomor izin harus berupa angka", "error");
    const file = body.querySelector("#h-license-photo").files[0];
    const avg = {};
    let valid = true;
    body.querySelectorAll(".avg").forEach(inp => {
      const v = parseInt(inp.value || "1", 10);
      if (!(v >= 1)) valid = false;
      avg[inp.dataset.b] = String(v);
    });
    if (!valid) return toast("Rata-rata pemakaian minimal 1 kantong per golongan", "error");
    try {
      const updates = { licenseNumber: license, avgDailyUsage: avg };
      if (file) updates.licensePhotoBase64 = await fileToScaledBase64(file);
      await db.ref("Users/" + App.user.uid).update(updates);
      toast("Registrasi RS Selesai! Menunggu verifikasi KYC.", "success");
      navigate("#/hospital", true);
    } catch (err) { toast("Gagal: " + err.message, "error"); }
  };
}
