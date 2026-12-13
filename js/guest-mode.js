// Mode Tamu — sesi simulasi lokal tanpa registrasi/Firebase.
//
// File ini menyediakan dua hal:
//   1. GuestDB: facade database in-memory dengan API yang menyerupai Firebase
//      Realtime Database (ref/on/off/once/set/update/remove/push/query), sehingga
//      seluruh view yang sudah ada dapat berjalan tanpa perubahan besar.
//   2. GuestMode: pembuat/penyimpan/pembersih sesi tamu (pendonor, RS, admin)
//      beserta data demo yang lengkap dan realistis.
//
// Tidak ada satu pun operasi tulis di sini yang menyentuh Firebase. Saat mode
// tamu aktif, core.js mengarahkan db.ref() ke GuestDB.

(function () {
  "use strict";

  const GUEST_STORAGE_KEY = "bd_guest_session_v1";
  const GUEST_UIDS = {
    DONOR: "guestdonor01",
    HOSPITAL: "guesthospital01",
    ADMIN: "guestadmin01",
  };
  const GUEST_ROLES = Object.keys(GUEST_UIDS);

  // ---------------------------------------------------------------- util data
  function isObject(v) {
    return !!v && typeof v === "object" && !Array.isArray(v);
  }
  function clone(v) {
    if (v === undefined || v === null) return null;
    try { return JSON.parse(JSON.stringify(v)); }
    catch (e) { return v; }
  }
  function parsePath(path) {
    return String(path == null ? "" : path).split("/").filter(Boolean);
  }
  function pathKey(segs) {
    return segs.length ? segs[segs.length - 1] : null;
  }
  function isPrefix(a, b) {
    if (a.length > b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  function relatedPaths(a, b) {
    return isPrefix(a, b) || isPrefix(b, a);
  }

  // ---------------------------------------------------------------- snapshot
  class GuestSnapshot {
    constructor(key, value) {
      this.key = key;
      this._value = clone(value);
    }
    val() { return clone(this._value); }
    exists() { return this._value !== null && this._value !== undefined; }
    numChildren() { return isObject(this._value) ? Object.keys(this._value).length : 0; }
    forEach(fn) {
      if (!isObject(this._value)) return false;
      for (const key of Object.keys(this._value)) {
        if (fn(new GuestSnapshot(key, this._value[key])) === true) return true;
      }
      return false;
    }
  }

  // ---------------------------------------------------------------- database
  const GuestDB = (() => {
    let tree = {};
    const listeners = new Set();
    let pushSeq = 0;

    function read(segs) {
      let cur = tree;
      for (const s of segs) {
        if (!isObject(cur) || !(s in cur)) return null;
        cur = cur[s];
      }
      return cur === undefined ? null : cur;
    }

    function prune(node) {
      if (!isObject(node)) return node;
      for (const key of Object.keys(node)) {
        const value = prune(node[key]);
        if (value === undefined || value === null ||
            (isObject(value) && Object.keys(value).length === 0)) {
          delete node[key];
        } else {
          node[key] = value;
        }
      }
      return node;
    }

    function write(segs, value) {
      if (!segs.length) {
        tree = isObject(value) ? clone(value) : (value == null ? {} : { value: clone(value) });
        prune(tree);
        return;
      }
      let cur = tree;
      for (let i = 0; i < segs.length - 1; i++) {
        const s = segs[i];
        if (!isObject(cur[s])) cur[s] = {};
        cur = cur[s];
      }
      const last = segs[segs.length - 1];
      if (value === undefined || value === null) delete cur[last];
      else cur[last] = clone(value);
      prune(tree);
    }

    function applyQuery(value, orderField, equalTo) {
      if (!isObject(value)) return null;
      const out = {};
      let count = 0;
      for (const key of Object.keys(value)) {
        const child = value[key];
        if (isObject(child) && String(child[orderField]) === String(equalTo)) {
          out[key] = child;
          count++;
        }
      }
      return count ? out : null;
    }

    function makeSnapshot(segs, orderField, equalTo) {
      let value = read(segs);
      if (orderField) value = applyQuery(value, orderField, equalTo);
      return new GuestSnapshot(pathKey(segs), value);
    }

    function safeCall(cb, arg, errCb) {
      try { cb(arg); }
      catch (err) {
        console.warn("[GuestDB] listener error:", err);
        if (typeof errCb === "function") { try { errCb(err); } catch (e) {} }
      }
    }

    function dispatch(listener) {
      if (!listeners.has(listener)) return;
      const snap = makeSnapshot(listener.segs, listener.orderField, listener.equalTo);
      if (listener.event === "child_added") {
        const value = snap.val() || {};
        const seen = listener.seen || (listener.seen = new Set());
        Object.keys(value).forEach(key => {
          if (seen.has(key)) return;
          seen.add(key);
          safeCall(listener.cb, new GuestSnapshot(key, value[key]), listener.errCb);
        });
        return;
      }
      safeCall(listener.cb, snap, listener.errCb);
    }

    function schedule(listener) {
      Promise.resolve().then(() => dispatch(listener));
    }

    function notify(changedSegs) {
      listeners.forEach(listener => {
        if (relatedPaths(listener.segs, changedSegs)) schedule(listener);
      });
    }

    function notifyAll() {
      listeners.forEach(schedule);
    }

    function newPushKey() {
      pushSeq = (pushSeq + 1) % 1000;
      return String(Date.now() * 1000 + pushSeq);
    }

    class GuestRef {
      constructor(segs, orderField, equalTo) {
        this._segs = segs.slice();
        this._orderField = orderField || null;
        this._equalTo = equalTo;
      }
      get key() { return pathKey(this._segs); }
      get path() { return this._segs.join("/"); }
      get ref() { return this; }

      child(path) {
        return new GuestRef(this._segs.concat(parsePath(path)));
      }

      on(event, cb, errCb) {
        if (typeof cb !== "function") return cb;
        const listener = {
          segs: this._segs,
          event,
          cb,
          errCb,
          orderField: this._orderField,
          equalTo: this._equalTo,
          seen: event === "child_added" ? new Set() : null,
        };
        listeners.add(listener);
        schedule(listener);
        return cb;
      }

      off(event, cb) {
        listeners.forEach(listener => {
          const samePath = listener.segs.length === this._segs.length &&
            listener.segs.every((s, i) => s === this._segs[i]);
          if (!samePath) return;
          if (event && listener.event !== event) return;
          if (cb && listener.cb !== cb) return;
          if (this._orderField && listener.orderField !== this._orderField) return;
          listeners.delete(listener);
        });
      }

      once() {
        return Promise.resolve().then(() =>
          makeSnapshot(this._segs, this._orderField, this._equalTo));
      }

      set(value) {
        return Promise.resolve().then(() => {
          write(this._segs, value);
          notify(this._segs);
        });
      }

      update(values) {
        return Promise.resolve().then(() => {
          const obj = (values && typeof values === "object") ? values : {};
          Object.keys(obj).forEach(key => {
            const segs = this._segs.concat(parsePath(key));
            write(segs, obj[key]);
            notify(segs);
          });
        });
      }

      remove() {
        return this.set(null);
      }

      push(value) {
        const child = this.child(newPushKey());
        const hasValue = arguments.length > 0;
        const writePromise = hasValue ? child.set(value) : Promise.resolve();
        // Firebase push() mengembalikan ThenableReference: bisa langsung
        // di-await, tetapi juga tetap memiliki method ref. Bungkus agar
        // resolve tidak memicu asimilasi thenable berulang.
        return {
          key: child.key,
          path: child.path,
          ref: child,
          child: (p) => child.child(p),
          on: (...args) => child.on(...args),
          off: (...args) => child.off(...args),
          once: (...args) => child.once(...args),
          set: (v) => child.set(v),
          update: (v) => child.update(v),
          remove: () => child.remove(),
          push: (v) => child.push(v),
          then: (resolve, reject) => writePromise.then(() => child).then(resolve, reject),
          catch: (reject) => writePromise.catch(reject),
          finally: (fn) => writePromise.finally(fn),
        };
      }

      orderByChild(field) {
        return new GuestRef(this._segs, field, null);
      }

      equalTo(value) {
        return new GuestRef(this._segs, this._orderField, value);
      }
    }

    return {
      ref(path) { return new GuestRef(parsePath(path)); },
      reset(data) {
        tree = isObject(data) ? clone(data) : {};
        prune(tree);
        notifyAll();
      },
      get(path) { return clone(read(parsePath(path))); },
      set(path, value) {
        const segs = parsePath(path);
        write(segs, value);
        notify(segs);
      },
      dump() { return clone(tree); },
    };
  })();

  window.GuestDB = GuestDB;

  // ---------------------------------------------------------------- seed data
  function dmy(ts) {
    const d = new Date(ts);
    const p = n => String(n).padStart(2, "0");
    return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
  }
  function hhmm(ts) {
    const d = new Date(ts);
    const p = n => String(n).padStart(2, "0");
    return `${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function roomId(a, b) { return a < b ? `${a}_${b}` : `${b}_${a}`; }

  function baseAddress(city, district) {
    return {
      addressStreet: "Jl. Kesehatan Raya No. 8",
      addressRt: "004",
      addressRw: "002",
      addressVillage: district || "Kebayoran Baru",
      addressDistrict: district || "Kebayoran Baru",
      addressCity: city || "Jakarta Selatan",
      addressProvince: "DKI Jakarta",
      addressPostal: "12110",
    };
  }

  function stockLimits(avg) {
    const min = {}, max = {}, status = {};
    BLOOD_TYPES.forEach(b => {
      const a = Number((avg || {})[b]) || 0;
      min[b] = Math.max(0, Math.floor(a));
      max[b] = Math.max(1, Math.ceil(a * 6));
    });
    return { min, max };
  }

  function buildSeed(role) {
    const now = Date.now();
    const minute = 60 * 1000;
    const hour = 60 * minute;
    const day = 24 * hour;

    const donorUid = GUEST_UIDS.DONOR;
    const hospitalUid = GUEST_UIDS.HOSPITAL;
    const adminUid = GUEST_UIDS.ADMIN;
    const demoHospA = "hospdemosehatsentosa";
    const demoHospB = "hospdemokasihibu";
    const demoDonor1 = "donordemoandi";
    const demoDonor2 = "donordemosari";
    const demoDonor3 = "donordemopending";

    const donorAddress = baseAddress("Jakarta Pusat", "Cempaka Putih");
    const hospitalAddress = baseAddress("Jakarta Selatan", "Kebayoran Baru");
    const demoHospAAddress = baseAddress("Jakarta Barat", "Grogol Petamburan");
    const demoHospBAddress = baseAddress("Jakarta Timur", "Matraman");
    const demoDonor1Address = baseAddress("Jakarta Selatan", "Pasar Minggu");
    const demoDonor2Address = baseAddress("Jakarta Pusat", "Menteng");
    const demoDonor3Address = baseAddress("Depok", "Beji");

    const avgUsage = { "A+": 2, "A-": 1, "B+": 2, "B-": 1, "AB+": 1, "AB-": 1, "O+": 3, "O-": 1 };
    const hospitalStock = { "A+": 4, "A-": 2, "B+": 1, "B-": 0, "AB+": 2, "AB-": 1, "O+": 3, "O-": 1 };
    const limits = stockLimits(avgUsage);
    const stockStatus = {};
    BLOOD_TYPES.forEach(b => {
      stockStatus[b] = Number(hospitalStock[b]) < Number(limits.min[b]);
    });

    const donorProfile = Object.assign({
      name: "Budi Santoso (Tamu)",
      email: "tamu.pendonor@demo.local",
      phone: "+62 812-0000-0001",
      role: "DONOR",
      bloodType: "O+",
      isVerified: "true",
      verified: true,
      totalDonation: 8,
      lastDonationDate: dmy(now - 100 * day),
      birthPlace: "Jakarta",
      birthDate: "17/08/1995",
      height: "172",
      weight: "68",
      gender: "L",
      createdAt: now - 900 * day,
      eligibilityStatus: "ELIGIBLE",
    }, donorAddress, { lat: -6.1830, lng: 106.8680 });

    const hospitalProfile = Object.assign({
      name: "RS Tamu Sejahtera",
      email: "tamu.rs@demo.local",
      phone: "+62 21-5550-0101",
      role: "HOSPITAL",
      isVerified: "true",
      verified: true,
      licenseNumber: "503/RS-DEMO/2026",
      openTime: "08:00",
      closeTime: "20:00",
      stock: hospitalStock,
      stock_status: stockStatus,
      stock_min: limits.min,
      stock_max: limits.max,
      avgDailyUsage: avgUsage,
      createdAt: now - 1200 * day,
    }, hospitalAddress, { lat: -6.2420, lng: 106.8000 });

    const adminProfile = Object.assign({
      name: "Admin Tamu",
      email: "tamu.admin@demo.local",
      phone: "+62 811-0000-0099",
      role: "ADMIN",
      isVerified: "true",
      verified: true,
      createdAt: now - 1500 * day,
    }, baseAddress("Jakarta Pusat", "Gambir"), { lat: -6.1760, lng: 106.8270 });

    const demoHospAProfile = Object.assign({
      name: "RS Sehat Sentosa",
      email: "rs.sehat@demo.local",
      phone: "+62 21-5550-0202",
      role: "HOSPITAL",
      isVerified: "true",
      verified: true,
      licenseNumber: "503/RS-SEHAT/2025",
      openTime: "07:30",
      closeTime: "21:00",
      avgDailyUsage: { "A+": 2, "A-": 1, "B+": 2, "B-": 1, "AB+": 1, "AB-": 1, "O+": 3, "O-": 1 },
      stock: { "A+": 8, "A-": 2, "B+": 4, "B-": 1, "AB+": 3, "AB-": 1, "O+": 2, "O-": 0 },
      createdAt: now - 1000 * day,
    }, demoHospAAddress, { lat: -6.1680, lng: 106.7900 });

    const demoHospBProfile = Object.assign({
      name: "RS Kasih Ibu",
      email: "rs.kasih@demo.local",
      phone: "+62 21-5550-0303",
      role: "HOSPITAL",
      isVerified: "true",
      verified: true,
      licenseNumber: "503/RS-KASIH/2025",
      openTime: "08:00",
      closeTime: "22:00",
      avgDailyUsage: { "A+": 1, "A-": 1, "B+": 2, "B-": 1, "AB+": 1, "AB-": 0, "O+": 2, "O-": 1 },
      stock: { "A+": 3, "A-": 0, "B+": 3, "B-": 1, "AB+": 2, "AB-": 0, "O+": 2, "O-": 1 },
      createdAt: now - 800 * day,
    }, demoHospBAddress, { lat: -6.2200, lng: 106.8500 });

    const demoDonor1Profile = Object.assign({
      name: "Andi Pratama",
      email: "andi@demo.local",
      phone: "+62 813-1111-2222",
      role: "DONOR",
      bloodType: "B+",
      isVerified: "true",
      verified: true,
      totalDonation: 5,
      lastDonationDate: dmy(now - 140 * day),
      birthPlace: "Bandung",
      birthDate: "02/03/1992",
      height: "175",
      weight: "72",
      gender: "L",
      createdAt: now - 500 * day,
    }, demoDonor1Address, { lat: -6.2050, lng: 106.8450 });

    const demoDonor2Profile = Object.assign({
      name: "Sari Dewi",
      email: "sari@demo.local",
      phone: "+62 813-3333-4444",
      role: "DONOR",
      bloodType: "B+",
      isVerified: "true",
      verified: true,
      totalDonation: 3,
      lastDonationDate: dmy(now - 180 * day),
      birthPlace: "Surabaya",
      birthDate: "21/06/1996",
      height: "160",
      weight: "55",
      gender: "P",
      createdAt: now - 400 * day,
    }, demoDonor2Address, { lat: -6.1980, lng: 106.8320 });

    const demoDonor3Profile = Object.assign({
      name: "Rizky Maulana",
      email: "rizky@demo.local",
      phone: "+62 813-5555-6666",
      role: "DONOR",
      bloodType: "A+",
      isVerified: "false",
      verified: false,
      totalDonation: 0,
      lastDonationDate: "Belum pernah donor",
      birthPlace: "Bogor",
      birthDate: "11/11/2000",
      height: "170",
      weight: "65",
      gender: "L",
      createdAt: now - 20 * day,
    }, demoDonor3Address, { lat: -6.3700, lng: 106.8300 });

    const users = {
      [donorUid]: donorProfile,
      [hospitalUid]: hospitalProfile,
      [adminUid]: adminProfile,
      [demoHospA]: demoHospAProfile,
      [demoHospB]: demoHospBProfile,
      [demoDonor1]: demoDonor1Profile,
      [demoDonor2]: demoDonor2Profile,
      [demoDonor3]: demoDonor3Profile,
    };

    const reqO = {
      requestId: "req_demo_o",
      hospitalId: demoHospA,
      hospitalName: demoHospAProfile.name,
      locationLabel: "Grogol Petamburan, Jakarta Barat",
      bloodType: "O+",
      bagsNeeded: 3,
      targetBags: 3,
      collectedBags: 0,
      message: "Pasien operasi darurat membutuhkan 3 kantong O+ malam ini.",
      timestamp: now - 25 * minute,
      status: "ACTIVE",
      urgency: "HIGH",
      urgencyLabel: "SANGAT URGENT",
      isEmergency: true,
      urgencyLevel: 1,
      donorOnWayCount: 1,
      selectedDonorUid: demoDonor1,
      lat: demoHospAProfile.lat,
      lng: demoHospAProfile.lng,
    };
    const reqA = {
      requestId: "req_demo_a",
      hospitalId: demoHospB,
      hospitalName: demoHospBProfile.name,
      locationLabel: "Matraman, Jakarta Timur",
      bloodType: "A+",
      bagsNeeded: 2,
      targetBags: 2,
      collectedBags: 0,
      message: "Stok A+ menipis untuk persiapan tindakan bedah besok pagi.",
      timestamp: now - 3 * hour,
      status: "ACTIVE",
      urgency: "MID",
      urgencyLabel: "URGENT BIASA",
      isEmergency: true,
      urgencyLevel: 2,
      donorOnWayCount: 0,
      selectedDonorUid: null,
      lat: demoHospBProfile.lat,
      lng: demoHospBProfile.lng,
    };
    const reqGuest = {
      requestId: "req_guest_b",
      hospitalId: hospitalUid,
      hospitalName: hospitalProfile.name,
      locationLabel: "Kebayoran Baru, Jakarta Selatan",
      bloodType: "B+",
      bagsNeeded: 2,
      targetBags: 2,
      collectedBags: 0,
      message: "Mohon bantuan donor B+ untuk pasien thalassemia di ruang rawat inap.",
      timestamp: now - 45 * minute,
      status: "ACTIVE",
      urgency: "MID",
      urgencyLabel: "URGENT BIASA",
      isEmergency: true,
      urgencyLevel: 2,
      donorOnWayCount: 1,
      selectedDonorUid: demoDonor2,
      lat: hospitalProfile.lat,
      lng: hospitalProfile.lng,
    };

    const applicantBase = (donor, status, extra) => Object.assign({
      donorUid: donor.uid,
      donorName: donor.name,
      bloodType: donor.bloodType,
      totalDonation: donor.totalDonation || 0,
      lastDonationDate: donor.lastDonationDate || "Belum pernah donor",
      height: donor.height || "-",
      weight: donor.weight || "-",
      distanceKm: extra && extra.distanceKm != null ? extra.distanceKm : 0,
      hospitalId: reqGuest.hospitalId,
      hospitalName: reqGuest.hospitalName,
      requestId: reqGuest.requestId,
      applyTime: now - 30 * minute,
      status,
    }, extra || {});

    const applicants = {
      req_guest_b: {
        [demoDonor1]: applicantBase(demoDonor1Profile, "PENDING", {
          applyTime: now - 18 * minute, distanceKm: 3.4,
        }),
        [demoDonor2]: applicantBase(demoDonor2Profile, "ARRIVED", {
          applyTime: now - 28 * minute, approvedAt: now - 20 * minute,
          arriveTime: hhmm(now - 8 * minute), distanceKm: 2.1,
        }),
      },
      req_demo_o: {
        [demoDonor1]: applicantBase(demoDonor1Profile, "PENDING", {
          hospitalId: reqO.hospitalId, hospitalName: reqO.hospitalName,
          requestId: reqO.requestId, applyTime: now - 12 * minute, distanceKm: 4.8,
        }),
      },
    };

    const checkins = {
      [demoDonor2]: {
        donorUid: demoDonor2,
        donorName: demoDonor2Profile.name,
        bloodType: demoDonor2Profile.bloodType,
        hospitalId: hospitalUid,
        hospitalName: hospitalProfile.name,
        requestId: reqGuest.requestId,
        arriveTime: hhmm(now - 8 * minute),
        arrivedAt: now - 8 * minute,
        status: "ARRIVED",
      },
    };

    const historyGuest = {};
    const historyEntry = (idx, daysAgo, hospitalName, hospitalId, status) => {
      const ts = now - daysAgo * day;
      historyGuest["hist_" + idx] = {
        hospitalId,
        hospitalName,
        bloodType: "O+",
        date: dmy(ts),
        arriveTime: hhmm(ts),
        timestamp: ts,
        requestId: "",
        status: status || "BERHASIL",
        bagNumber: `K-${new Date(ts).getFullYear()}-${String(idx).padStart(3, "0")}`,
      };
    };
    // Empat donor dalam 12 bulan terakhir (< 5) dan sisanya lebih lama.
    historyEntry(1, 100, demoHospAProfile.name, demoHospA, "BERHASIL");
    historyEntry(2, 210, demoHospBProfile.name, demoHospB, "BERHASIL");
    historyEntry(3, 300, demoHospAProfile.name, demoHospA, "BERHASIL");
    historyEntry(4, 340, hospitalProfile.name, hospitalUid, "BERHASIL");
    historyEntry(5, 420, demoHospBProfile.name, demoHospB, "BERHASIL");
    historyEntry(6, 520, demoHospAProfile.name, demoHospA, "BERHASIL");
    historyEntry(7, 610, hospitalProfile.name, hospitalUid, "BERHASIL");
    historyEntry(8, 700, demoHospAProfile.name, demoHospA, "BERHASIL");

    const donorHistory = {
      [donorUid]: historyGuest,
      [demoDonor1]: {
        h1: {
          hospitalId: demoHospA, hospitalName: demoHospAProfile.name,
          bloodType: "B+", date: dmy(now - 140 * day), arriveTime: "10:15",
          timestamp: now - 140 * day, requestId: "", status: "BERHASIL",
        },
      },
      [demoDonor2]: {
        h1: {
          hospitalId: hospitalUid, hospitalName: hospitalProfile.name,
          bloodType: "B+", date: dmy(now - 180 * day), arriveTime: "13:40",
          timestamp: now - 180 * day, requestId: "", status: "BERHASIL",
        },
      },
    };

    const availableDonors = {
      [donorUid]: {
        name: donorProfile.name, bloodType: donorProfile.bloodType,
        lat: donorProfile.lat, lng: donorProfile.lng, updatedAt: now - 2 * minute,
      },
      [demoDonor1]: {
        name: demoDonor1Profile.name, bloodType: demoDonor1Profile.bloodType,
        lat: demoDonor1Profile.lat, lng: demoDonor1Profile.lng, updatedAt: now - 6 * minute,
      },
      [demoDonor2]: {
        name: demoDonor2Profile.name, bloodType: demoDonor2Profile.bloodType,
        lat: demoDonor2Profile.lat, lng: demoDonor2Profile.lng, updatedAt: now - 11 * minute,
      },
      [demoDonor3]: {
        name: demoDonor3Profile.name, bloodType: demoDonor3Profile.bloodType,
        lat: demoDonor3Profile.lat, lng: demoDonor3Profile.lng, updatedAt: now - 25 * minute,
      },
    };

    const needsFor = profile => {
      const needs = {};
      BLOOD_TYPES.forEach(b => { if ((profile.stock_status || {})[b]) needs[b] = true; });
      return needs;
    };

    const normalBroadcasts = {
      [hospitalUid]: {
        status: "ACTIVE",
        hospitalId: hospitalUid,
        hospitalName: hospitalProfile.name,
        locationLabel: "Kebayoran Baru, Jakarta Selatan",
        needs: needsFor(hospitalProfile),
        timestamp: now - 4 * hour,
        updatedAt: now - 20 * minute,
      },
      [demoHospA]: {
        status: "ACTIVE",
        hospitalId: demoHospA,
        hospitalName: demoHospAProfile.name,
        locationLabel: "Grogol Petamburan, Jakarta Barat",
        needs: { "O+": true, "O-": true },
        timestamp: now - 6 * hour,
        updatedAt: now - 30 * minute,
      },
    };

    const roomDH = roomId(donorUid, hospitalUid);
    const roomH1 = roomId(hospitalUid, demoDonor1);
    const chats = {
      [roomDH]: {
        donorId: donorUid,
        hospitalId: hospitalUid,
        participants: { [donorUid]: true, [hospitalUid]: true },
        lastMessage: "Baik, saya siap datang sekitar pukul 10.00. Terima kasih.",
        lastTime: now - 5 * minute,
        unread: { [hospitalUid]: true },
        messages: {
          [String((now - 16 * minute) * 1000)]: {
            senderId: hospitalUid, recipientId: donorUid,
            text: "Halo Budi, terima kasih sudah bersedia. Silakan datang ke RS Tamu Sejahtera pukul 10.00 ya.",
            timestamp: now - 16 * minute, timeStr: hhmm(now - 16 * minute),
            read: true, edited: false, type: "text",
          },
          [String((now - 14 * minute) * 1000 + 1)]: {
            senderId: donorUid, recipientId: hospitalUid,
            text: "Siap, dok. Saya akan membawa KTP dan kartu donor.",
            timestamp: now - 14 * minute, timeStr: hhmm(now - 14 * minute),
            read: true, edited: false, type: "text",
          },
          [String((now - 5 * minute) * 1000 + 2)]: {
            senderId: donorUid, recipientId: hospitalUid,
            text: "Baik, saya siap datang sekitar pukul 10.00. Terima kasih.",
            timestamp: now - 5 * minute, timeStr: hhmm(now - 5 * minute),
            read: false, edited: false, type: "text",
          },
        },
      },
      [roomH1]: {
        donorId: demoDonor1,
        hospitalId: hospitalUid,
        participants: { [hospitalUid]: true, [demoDonor1]: true },
        lastMessage: "Baik, saya tunggu konfirmasi selanjutnya.",
        lastTime: now - 35 * minute,
        unread: { [hospitalUid]: true },
        messages: {
          [String((now - 40 * minute) * 1000)]: {
            senderId: hospitalUid, recipientId: demoDonor1,
            text: "Halo Andi, pendaftaran Anda untuk kebutuhan B+ sedang kami tinjau.",
            timestamp: now - 40 * minute, timeStr: hhmm(now - 40 * minute),
            read: true, edited: false, type: "text",
          },
          [String((now - 35 * minute) * 1000 + 1)]: {
            senderId: demoDonor1, recipientId: hospitalUid,
            text: "Baik, saya tunggu konfirmasi selanjutnya.",
            timestamp: now - 35 * minute, timeStr: hhmm(now - 35 * minute),
            read: false, edited: false, type: "text",
          },
        },
      },
    };

    const userChats = {
      [donorUid]: { [roomDH]: true },
      [hospitalUid]: { [roomDH]: true, [roomH1]: true },
      [demoDonor1]: { [roomH1]: true },
    };

    const broadcastNotifications = {
      req_demo_o: {
        requestId: reqO.requestId, hospitalId: reqO.hospitalId,
        hospitalName: reqO.hospitalName, bloodType: reqO.bloodType,
        bagsNeeded: reqO.bagsNeeded, targetBags: reqO.targetBags, collectedBags: reqO.collectedBags,
        urgencyLabel: reqO.urgencyLabel,
        message: reqO.message, timestamp: reqO.timestamp,
      },
      req_guest_b: {
        requestId: reqGuest.requestId, hospitalId: reqGuest.hospitalId,
        hospitalName: reqGuest.hospitalName, bloodType: reqGuest.bloodType,
        bagsNeeded: reqGuest.bagsNeeded, targetBags: reqGuest.targetBags, collectedBags: reqGuest.collectedBags,
        urgencyLabel: reqGuest.urgencyLabel,
        message: reqGuest.message, timestamp: reqGuest.timestamp,
      },
    };

    return {
      Users: users,
      PrivateUsers: {},
      available_donors: availableDonors,
      emergency_requests: { req_demo_o: reqO, req_demo_a: reqA, req_guest_b: reqGuest },
      applicants,
      checkins,
      donorHistory,
      normal_broadcasts: normalBroadcasts,
      broadcast_notifications: broadcastNotifications,
      chats,
      userChats,
      checkupResults: {},
      _meta: {
        mode: "guest",
        role: role,
        seededAt: now,
        note: "Data simulasi lokal Mode Tamu. Tidak ada data Firebase yang diubah.",
      },
    };
  }

  // ---------------------------------------------------------------- session
  function readStoredSession() {
    const stores = [];
    try { stores.push(window.localStorage.getItem(GUEST_STORAGE_KEY)); } catch (e) {}
    try { stores.push(window.sessionStorage.getItem(GUEST_STORAGE_KEY)); } catch (e) {}
    for (const raw of stores) {
      if (!raw) continue;
      try {
        const data = JSON.parse(raw);
        if (data && GUEST_ROLES.includes(data.role)) return data;
      } catch (e) {}
    }
    return null;
  }

  function saveStoredSession(data) {
    const raw = JSON.stringify(data);
    try { window.localStorage.setItem(GUEST_STORAGE_KEY, raw); } catch (e) {}
    try { window.sessionStorage.setItem(GUEST_STORAGE_KEY, raw); } catch (e) {}
  }

  function clearStoredSession() {
    try { window.localStorage.removeItem(GUEST_STORAGE_KEY); } catch (e) {}
    try { window.sessionStorage.removeItem(GUEST_STORAGE_KEY); } catch (e) {}
  }

  function detachProfileListener() {
    if (!window.App) return;
    if (App.profileRef) {
      try { App.profileRef.off("value", App.profileListener); } catch (e) {}
      App.profileRef = null;
      App.profileListener = null;
    }
  }

  function authUserNow() {
    try {
      if (typeof auth !== "undefined" && auth && auth.currentUser) return auth.currentUser;
      if (window.auth && window.auth.currentUser) return window.auth.currentUser;
    } catch (e) {}
    return null;
  }

  function detachRouteListeners() {
    if (!window.App) return;
    if (App.qrStop) { try { App.qrStop(); } catch (e) {} App.qrStop = null; }
    (App.cleanup || []).forEach(fn => { try { fn(); } catch (e) {} });
    App.cleanup = [];
  }

  function applyGuestState(role) {
    const uid = GUEST_UIDS[role];
    const seed = buildSeed(role);
    // Lepas listener rute lama sebelum mengganti isi database agar callback
    // halaman sebelumnya tidak menerima snapshot kosong/data peran lain.
    detachRouteListeners();
    GuestDB.reset(seed);

    App.isGuest = true;
    App.guestRole = role;
    App.user = {
      uid,
      isGuest: true,
      isAnonymous: true,
      email: null,
      displayName: (seed.Users[uid] && seed.Users[uid].name) || "Tamu",
    };
    App.profile = GuestDB.get("Users/" + uid);
    App.profileRef = null;
    App.profileListener = null;
    return { uid, role, profile: App.profile };
  }

  const GuestMode = {
    isActive() {
      return !!(window.App && App.isGuest);
    },

    hasStoredSession() {
      return !!readStoredSession();
    },

    role() {
      return (window.App && App.guestRole) || null;
    },

    async start(role) {
      const normalized = String(role || "").toUpperCase();
      if (!GUEST_ROLES.includes(normalized)) {
        throw new Error("Peran tamu tidak dikenal.");
      }
      // Jangan mencampur sesi Firebase asli dengan data tamu.
      try {
        if (authUserNow()) await auth.signOut();
      } catch (e) { /* lanjutkan; data tamu tetap lokal */ }

      detachProfileListener();
      const state = applyGuestState(normalized);
      saveStoredSession({ isGuest: true, role: normalized, uid: state.uid, startedAt: Date.now() });
      document.dispatchEvent(new CustomEvent("guest-mode-changed", {
        detail: { active: true, role: normalized, uid: state.uid },
      }));
      return state;
    },

    restore() {
      const saved = readStoredSession();
      if (!saved || !GUEST_ROLES.includes(saved.role)) return false;
      // Jika sudah ada sesi Firebase asli, jangan timpa.
      if (authUserNow()) return false;
      if (window.App && App.user && !App.isGuest) return false;
      detachProfileListener();
      const state = applyGuestState(saved.role);
      saveStoredSession({ isGuest: true, role: saved.role, uid: state.uid, startedAt: saved.startedAt || Date.now() });
      return true;
    },

    clearSessionOnly() {
      detachProfileListener();
      detachRouteListeners();
      clearStoredSession();
      GuestDB.reset({});
      if (window.App) {
        App.isGuest = false;
        App.guestRole = null;
      }
    },

    stop(opts = {}) {
      detachProfileListener();
      detachRouteListeners();
      clearStoredSession();
      if (window.App) {
        App.isGuest = false;
        App.guestRole = null;
        if (!opts.keepUser) {
          App.user = null;
          App.profile = null;
        }
      }
      GuestDB.reset({});
      document.dispatchEvent(new CustomEvent("guest-mode-changed", {
        detail: { active: false, role: null, uid: null },
      }));
      if (!opts.silent) {
        if (!opts.skipNavigate) {
          if (typeof navigate === "function") navigate("#/login", true);
          else location.hash = "#/login";
        }
      }
    },
  };

  window.GuestMode = GuestMode;
})();
