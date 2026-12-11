// Sistem ikon SVG untuk menggantikan emoji di seluruh antarmuka.
// Emoji di dalam teks yang dibuat pengguna (isi chat, catatan siaran) sengaja
// tidak diubah supaya makna pesan tetap sama.

(function () {
  // Ikon bergaya garis (24x24) agar konsisten dengan desain aplikasi.
  const ICONS = {
    blood: '<path d="M12 2.7c3.4 4 6 6.7 6 10a6 6 0 0 1-12 0c0-3.3 2.6-6 6-10Z"/><path d="M12 12v5M9.5 14.5h5"/>',
    hospital: '<path d="M4 21V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16"/><path d="M2 21h20"/><path d="M9 7h6M12 4v6"/><path d="M9 21v-4h6v4"/>',
    siren: '<path d="M5 18v-6a7 7 0 0 1 14 0v6"/><path d="M3 21h18"/><path d="M4 18h16"/><path d="M12 2v3M4.2 5.7l2 2M19.8 5.7l-2 2"/>',
    chat: '<path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z"/>',
    map: '<path d="m9 4-6 2v15l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v15M15 6v15"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 5a3.5 3.5 0 0 1 0 7"/><path d="M18 14.5a6 6 0 0 1 3.5 5.5"/>',
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9 21v-6h6v6"/>',
    checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
    rocket: '<path d="M4.5 16.5 3 21l4.5-1.5"/><path d="M14 4c3-3 6-1 6-1s2 3-1 6l-6 6-5-5Z"/><circle cx="15" cy="9" r="1.2"/><path d="m9 15-2-2"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    bulb: '<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V18h5v-2.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="m3 3 18 18"/><path d="M10.6 6.2A10.7 10.7 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3.2 3.8"/><path d="M6.6 6.6C3.6 8.5 2 12 2 12s3.5 6 10 6a10 10 0 0 0 4.4-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    camera: '<path d="M4 7h3l2-2h6l2 2h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.5 2.5 4 5.5 4 9s-1.5 6.5-4 9c-2.5-2.5-4-5.5-4-9s1.5-6.5 4-9Z"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 16-5-5-4 4-2-2-7 7"/>',
    inbox: '<path d="M4 13h4l2 3h4l2-3h4"/><path d="M5.5 4h13L22 13v5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-5Z"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M7 3v6h9"/><path d="M7 21v-7h10v7"/>',
    package: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9Z"/><path d="m4 7.5 8 4.5 8-4.5"/><path d="M12 12v9"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/>',
    mic: '<rect x="9" y="2" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M12 17v4"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.2 1.2"/><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.2-1.2"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    palette: '<path d="M12 3a9 9 0 1 0 0 18h1.5a2.5 2.5 0 0 0 0-5H12a1.5 1.5 0 0 1 0-3h3a6 6 0 0 0-3-10Z"/><circle cx="7.5" cy="10" r="1"/><circle cx="9.5" cy="6.5" r="1"/><circle cx="14" cy="6" r="1"/><circle cx="17" cy="8.5" r="1"/>',
    scroll: '<path d="M8 3h10a2 2 0 0 1 2 2v13a3 3 0 0 0 3 3H10a3 3 0 0 1-3-3V5a2 2 0 0 0-2-2H3a2 2 0 0 0 0 4h2"/><path d="M10 8h7M10 12h7M10 16h5"/>',
    alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16h.01"/>',
    alertTriangle: '<path d="M10.3 3.7 2.4 17a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.7a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    chart: '<path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/>',
    smartphone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
    upload: '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M5 15v5h14v-5"/>',
    graduation: '<path d="m2 9 10-5 10 5-10 5Z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/><path d="M22 9v6"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M5 6l1 15h12l1-15"/><path d="M10 11v6M14 11v6"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM18 18h3v3h-3z"/><path d="M14 21h2M21 14v2"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
    ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
    radio: '<path d="M2 8.8a15 15 0 0 1 20 0"/><path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19" r="1"/>',
    shield: '<path d="M12 3 4.5 6v5c0 5 3.5 8.5 7.5 10 4-1.5 7.5-5 7.5-10V6Z"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h8M8 9h2"/>',
    memo: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    coffee: '<path d="M4 8h12v6a6 6 0 0 1-12 0Z"/><path d="M16 9h2a3 3 0 0 1 0 6h-2"/><path d="M6 2v2M10 2v2M14 2v2"/><path d="M3 22h14"/>',
    calculator: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 6h8"/><path d="M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h.01M12 19h.01M16 19h.01"/>',
    sparkles: '<path d="m12 3 1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8Z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z"/>',
    send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
    car: '<path d="M5 16h14l-1.5-5.5A2 2 0 0 0 15.6 9H8.4a2 2 0 0 0-1.9 1.5Z"/><path d="M4 16v4M20 16v4"/><circle cx="7.5" cy="18" r="1.5"/><circle cx="16.5" cy="18" r="1.5"/>',
    megaphone: '<path d="M3 11v2a2 2 0 0 0 2 2h2l8 4V5L7 9H5a2 2 0 0 0-2 2Z"/><path d="M19 9a4 4 0 0 1 0 6"/>',
    idCard: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="11" r="2"/><path d="M5.5 16a3 3 0 0 1 6 0"/><path d="M14 10h4M14 14h4"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
    play: '<path d="M7 4.5v15l12-7.5Z"/>',
    flame: '<path d="M12 22c4 0 6-2.7 6-6 0-3-1.8-4.8-3.2-6.3C13.5 8.3 12 6.5 12 3c-1.5 2.5-3.8 3.8-4.8 6.2A7.3 7.3 0 0 0 6 16c0 3.3 2 6 6 6Z"/>',
    star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9Z"/>',
    arrowRight: '<path d="M4 12h16"/><path d="m14 6 6 6-6 6"/>',
    arrowLeft: '<path d="M20 12H4"/><path d="m10 6-6 6 6 6"/>',
    arrows: '<path d="M3 12h18"/><path d="m7 8-4 4 4 4"/><path d="m17 8 4 4-4 4"/>',
    database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    speech: '<path d="M21 11a8 8 0 0 1-8 8H7l-4 3v-5a8 8 0 1 1 18-6Z"/><path d="M8 10h8M8 14h5"/>',
    cloud: '<path d="M17.5 19H7a5 5 0 0 1-.9-9.9A6 6 0 0 1 18 10.5a4.25 4.25 0 0 1-.5 8.5Z"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    hourglass: '<path d="M6 3h12M6 21h12"/><path d="M7 3v3c0 3 5 4 5 6s-5 3-5 6v3"/><path d="M17 3v3c0 3-5 4-5 6s5 3 5 6v3"/>',
    party: '<path d="m4 20 5-14 9 9Z"/><path d="M14 4l.5 2M19 6l-1.5 1.5M20 12l-2 .5"/>',
    moon: '<path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3Z"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 1.5"/><path d="M9 2h6"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m16 8-2.5 5.5L8 16l2.5-5.5Z"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.9-3M4 5v4h4"/><path d="M4 13a8 8 0 0 0 14.9 3M20 19v-4h-4"/>',
    paperclip: '<path d="M21 11.5 12.5 20a5.5 5.5 0 0 1-7.8-7.8l8.5-8.5a3.7 3.7 0 0 1 5.2 5.2l-8.5 8.5a1.8 1.8 0 0 1-2.6-2.6l7.8-7.8"/>',
    xCircle: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    mapPin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
    stethoscope: '<path d="M6 3v5a4 4 0 0 0 8 0V3"/><path d="M4 3h4M12 3h4"/><path d="M10 12v3a5 5 0 0 0 10 0v-2"/><circle cx="20" cy="10" r="2"/>',
    volume: '<path d="M4 9v6h4l5 4V5L8 9Z"/><path d="M17 9a4 4 0 0 1 0 6"/><path d="M19.5 6.5a8 8 0 0 1 0 11"/>',
    construction: '<path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 21v-6h6v6"/><path d="M9 11h6"/>',
    settings: '<circle cx="12" cy="12" r="3.2"/><path d="m19.3 13.4 1.5 1.2-1.8 3.1-1.9-.6a7.2 7.2 0 0 1-1.6 1l-.3 2h-3.6l-.3-2a7.2 7.2 0 0 1-1.6-1l-1.9.6-1.8-3.1 1.5-1.2a7.3 7.3 0 0 1 0-2.8L6.1 9.4l1.8-3.1 1.9.6a7.2 7.2 0 0 1 1.6-1l.3-2h3.6l.3 2a7.2 7.2 0 0 1 1.6 1l1.9-.6 1.8 3.1-1.5 1.2a7.3 7.3 0 0 1 0 2.8Z"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
    hands: '<path d="M7 11V5.5a1.5 1.5 0 0 1 3 0V10"/><path d="M10 10V4.5a1.5 1.5 0 0 1 3 0V10"/><path d="M13 10V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M16 11V7.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-1a6 6 0 0 1-4.5-2L4 16"/>',
    handshake: '<path d="m11 17 2 2a1 1 0 0 0 1.4 0l3.6-3.6a2 2 0 0 0 0-2.8L14 8.8"/><path d="m7 13-3 3 4 4 2-2"/><path d="M12 8.5 9.5 6a2 2 0 0 0-2.8 0L3 9.7"/><path d="m15 11 2.2-2.2a2 2 0 0 1 2.8 0L21 10"/><path d="m9 15 3 3"/>'
  };

  // Pemetaan emoji ke nama ikon. Varian dengan/tanpa U+FE0F ditangani regex.
  const EMOJI_MAP = {
    "🩸": "blood",
    "🏥": "hospital",
    "🚨": "siren",
    "💬": "chat",
    "🗺": "map",
    "👤": "user",
    "👥": "users",
    "🧑‍🤝‍🧑": "users",
    "🏠": "home",
    "✅": "checkCircle",
    "☑": "check",
    "✔": "check",
    "✓": "check",
    "✏": "pencil",
    "📋": "clipboard",
    "🚀": "rocket",
    "🔒": "lock",
    "🔐": "lock",
    "💡": "bulb",
    "👁": "eye",
    "🙈": "eyeOff",
    "📸": "camera",
    "📷": "camera",
    "🌐": "globe",
    "🖼": "image",
    "🌾": "inbox",
    "📭": "inbox",
    "💾": "save",
    "📦": "package",
    "🔔": "bell",
    "🎙": "mic",
    "🎤": "mic",
    "🔗": "link",
    "🕒": "clock",
    "🎨": "palette",
    "📜": "scroll",
    "📄": "file",
    "📝": "memo",
    "🔴": "alert",
    "🟡": "alert",
    "🟢": "checkCircle",
    "📊": "chart",
    "📱": "smartphone",
    "📤": "upload",
    "🎓": "graduation",
    "🗑": "trash",
    "🔳": "qr",
    "📁": "folder",
    "⛔": "ban",
    "🚫": "ban",
    "📡": "radio",
    "🛡": "shield",
    "☕": "coffee",
    "🧮": "calculator",
    "✨": "sparkles",
    "➤": "send",
    "🚗": "car",
    "📢": "megaphone",
    "✕": "x",
    "❌": "xCircle",
    "🪪": "idCard",
    "⏹": "stop",
    "⏸": "pause",
    "▶": "play",
    "🔥": "flame",
    "🌟": "star",
    "→": "arrowRight",
    "←": "arrowLeft",
    "↔": "arrows",
    "🗄": "database",
    "🗣": "speech",
    "☁": "cloud",
    "✉": "mail",
    "⏳": "hourglass",
    "🎉": "party",
    "🌙": "moon",
    "🎥": "video",
    "⏱": "timer",
    "🧭": "compass",
    "🔄": "refresh",
    "📎": "paperclip",
    "📍": "mapPin",
    "🩺": "stethoscope",
    "⚠": "alertTriangle",
    "⚙": "settings",
    "🔊": "volume",
    "🏗": "construction",
    "ℹ": "info",
    "🔍": "search",
    "🚪": "logout",
    "🙏": "hands",
    "🤝": "handshake"
  };

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function iconSVG(name, extraClass) {
    const body = ICONS[name];
    if (!body) return "";
    const cls = "icon icon-" + name + (extraClass ? " " + extraClass : "");
    return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" ` +
      `stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ` +
      `aria-hidden="true" focusable="false">${body}</svg>`;
  }

  const keys = Object.keys(EMOJI_MAP).sort((a, b) => b.length - a.length);
  const EMOJI_RE = new RegExp(keys.map(k => escapeRegExp(k) + "\\uFE0F?").join("|"), "gu");

  const SKIP_TAGS = new Set(["OPTION", "TEXTAREA", "INPUT", "SCRIPT", "STYLE", "TITLE", "CODE", "PRE", "SVG"]);
  const SKIP_SELECTOR = ".msg-text-body,.media-caption,.chat-preview,.note,[data-keep-emoji],.icon,svg";

  function isSkipped(node) {
    const el = node && node.parentElement;
    if (!el) return true;
    if (SKIP_TAGS.has(el.tagName)) return true;
    return !!(el.closest && el.closest(SKIP_SELECTOR));
  }

  function processTextNode(node) {
    if (!node || node.nodeType !== 3 || !node.isConnected) return;
    const text = node.nodeValue || "";
    if (!text) return;
    if (isSkipped(node)) return;
    EMOJI_RE.lastIndex = 0;
    if (!EMOJI_RE.test(text)) return;
    EMOJI_RE.lastIndex = 0;

    const frag = document.createDocumentFragment();
    let last = 0;
    let match;
    while ((match = EMOJI_RE.exec(text))) {
      if (match.index > last) frag.appendChild(document.createTextNode(text.slice(last, match.index)));
      const key = match[0].replace(/\uFE0F/g, "");
      const name = EMOJI_MAP[key];
      if (name) {
        const wrap = document.createElement("span");
        wrap.className = "icon-wrap";
        wrap.innerHTML = iconSVG(name);
        frag.appendChild(wrap);
      } else {
        frag.appendChild(document.createTextNode(match[0]));
      }
      last = match.index + match[0].length;
    }
    if (!last) return;
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    node.parentNode.replaceChild(frag, node);
  }

  function iconize(root) {
    if (!root) return;
    if (root.nodeType === 3) { processTextNode(root); return; }
    if (root.nodeType !== 1) return;
    if (root.tagName === "svg" || (root.closest && root.closest(SKIP_SELECTOR))) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let n;
    while ((n = walker.nextNode())) nodes.push(n);
    nodes.forEach(processTextNode);
  }

  const observer = new MutationObserver((records) => {
    for (const rec of records) {
      if (rec.type === "characterData") {
        processTextNode(rec.target);
      } else if (rec.type === "childList") {
        rec.addedNodes.forEach(node => {
          if (node.nodeType === 3) processTextNode(node);
          else if (node.nodeType === 1) iconize(node);
        });
      }
    }
  });

  function start() {
    if (!document.body) return;
    iconize(document.body);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  // Ekspos untuk pengujian / pemakaian manual.
  window.iconSVG = iconSVG;
  window.iconize = iconize;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
