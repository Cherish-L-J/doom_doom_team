// Mode Tamu — sesi simulasi lokal tanpa registrasi/Firebase.
//
// File ini menyediakan dua hal:
//   1. GuestDB: facade database in-memory dengan API yang menyerupai Firebase
//      Realtime Database (ref/on/off/once/set/update/remove/push/query), sehingga
//      halaman siaran publik dapat berjalan tanpa menyentuh Firebase.
//   2. GuestMode: satu sesi tamu read-only (`GUEST`) berisi data demo siaran
//      darurat dan stok rutin untuk dijelajahi tanpa registrasi.
//
// Tidak ada satu pun operasi tulis di sini yang menyentuh Firebase. Saat mode
// tamu aktif, core.js mengarahkan db.ref() ke GuestDB.

(function () {
  "use strict";

  const GUEST_STORAGE_KEY = "bd_guest_session_v1";
  const GUEST_UID = "guestreadonly01";
  const GUEST_ROLE = "GUEST";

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
  function buildSeed() {
    const now = Date.now();
    const minute = 60 * 1000;
    const hour = 60 * minute;

    const demoHospA = "hospdemosehatsentosa";
    const demoHospB = "hospdemokasihibu";

    const reqO = {
      requestId: "req_demo_o",
      hospitalId: demoHospA,
      hospitalName: "RS Sehat Sentosa",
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
      selectedDonorUid: null,
      lat: -6.1680,
      lng: 106.7900,
    };

    const reqA = {
      requestId: "req_demo_a",
      hospitalId: demoHospB,
      hospitalName: "RS Kasih Ibu",
      locationLabel: "Matraman, Jakarta Timur",
      bloodType: "A+",
      bagsNeeded: 2,
      targetBags: 2,
      collectedBags: 1,
      message: "Stok A+ menipis untuk persiapan tindakan bedah besok pagi.",
      timestamp: now - 3 * hour,
      status: "ACTIVE",
      urgency: "MID",
      urgencyLabel: "URGENT BIASA",
      isEmergency: true,
      urgencyLevel: 2,
      donorOnWayCount: 0,
      selectedDonorUid: null,
      lat: -6.2200,
      lng: 106.8500,
    };

    const reqB = {
      requestId: "req_demo_b",
      hospitalId: demoHospA,
      hospitalName: "RS Sehat Sentosa",
      locationLabel: "Grogol Petamburan, Jakarta Barat",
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
      selectedDonorUid: null,
      lat: -6.1680,
      lng: 106.7900,
    };

    const normalBroadcasts = {
      [demoHospA]: {
        status: "ACTIVE",
        hospitalId: demoHospA,
        hospitalName: "RS Sehat Sentosa",
        locationLabel: "Grogol Petamburan, Jakarta Barat",
        needs: { "O+": true, "O-": true },
        timestamp: now - 6 * hour,
        updatedAt: now - 30 * minute,
      },
      [demoHospB]: {
        status: "ACTIVE",
        hospitalId: demoHospB,
        hospitalName: "RS Kasih Ibu",
        locationLabel: "Matraman, Jakarta Timur",
        needs: { "A+": true, "B+": true },
        timestamp: now - 4 * hour,
        updatedAt: now - 20 * minute,
      },
    };

    return {
      emergency_requests: { req_demo_o: reqO, req_demo_a: reqA, req_demo_b: reqB },
      normal_broadcasts: normalBroadcasts,
      _meta: {
        mode: "guest",
        role: GUEST_ROLE,
        seededAt: now,
        note: "Data siaran simulasi lokal Mode Tamu. Tidak ada data Firebase yang diubah.",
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
        // Terima sesi lama (peran donor/RS/admin) dan migrasikan ke GUEST.
        if (data && data.isGuest) return data;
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

  function applyGuestState() {
    // Lepas listener rute lama sebelum mengganti isi database agar callback
    // halaman sebelumnya tidak menerima snapshot kosong/data tamu baru.
    detachRouteListeners();
    GuestDB.reset(buildSeed());

    App.isGuest = true;
    App.user = {
      uid: GUEST_UID,
      isGuest: true,
      isAnonymous: true,
      email: null,
      displayName: "Tamu",
    };
    App.profile = {
      uid: GUEST_UID,
      role: GUEST_ROLE,
      name: "Tamu",
      isGuest: true,
    };
    App.profileRef = null;
    App.profileListener = null;
    return { uid: GUEST_UID, role: GUEST_ROLE, profile: App.profile };
  }

  const GuestMode = {
    isActive() {
      return !!(window.App && App.isGuest);
    },

    hasStoredSession() {
      return !!readStoredSession();
    },

    async start() {
      // Jangan mencampur sesi Firebase asli dengan data tamu.
      try {
        if (authUserNow()) await auth.signOut();
      } catch (e) { /* lanjutkan; data tamu tetap lokal */ }

      detachProfileListener();
      const state = applyGuestState();
      saveStoredSession({ isGuest: true, role: GUEST_ROLE, uid: state.uid, startedAt: Date.now() });
      document.dispatchEvent(new CustomEvent("guest-mode-changed", {
        detail: { active: true, role: GUEST_ROLE, uid: state.uid },
      }));
      return state;
    },

    restore() {
      const saved = readStoredSession();
      if (!saved) return false;
      // Jika sudah ada sesi Firebase asli, jangan timpa.
      if (authUserNow()) return false;
      if (window.App && App.user && !App.isGuest) return false;
      detachProfileListener();
      const state = applyGuestState();
      saveStoredSession({ isGuest: true, role: GUEST_ROLE, uid: state.uid, startedAt: saved.startedAt || Date.now() });
      return true;
    },

    clearSessionOnly() {
      detachProfileListener();
      detachRouteListeners();
      clearStoredSession();
      GuestDB.reset({});
      if (window.App) {
        App.isGuest = false;
      }
    },

    stop(opts = {}) {
      detachProfileListener();
      detachRouteListeners();
      clearStoredSession();
      if (window.App) {
        App.isGuest = false;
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
