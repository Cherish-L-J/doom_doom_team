// Enkripsi chat AES-128-CBC — kompatibel dengan ChatCrypto.java di aplikasi Android.
// Derivasi: SHA-256(roomId + APP_SECRET) → 32 byte; byte 0..15 = key, byte 16..31 = IV.
// Fallback graceful: jika gagal, kembalikan teks apa adanya (pesan lama plaintext tetap terbaca).

const ChatCrypto = (() => {
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const keyCache = {};

  async function deriveKeyAndIv(roomId) {
    const id = roomId || "";
    if (keyCache[id]) return keyCache[id];
    const seed = new TextEncoder().encode(id + CHAT_APP_SECRET);
    const digest = await crypto.subtle.digest("SHA-256", seed);
    const bytes = new Uint8Array(digest);
    const cryptoKey = await crypto.subtle.importKey(
      "raw", bytes.slice(0, 16), { name: "AES-CBC" }, false, ["encrypt", "decrypt"]
    );
    const pair = { key: cryptoKey, iv: bytes.slice(16, 32) };
    keyCache[id] = pair;
    return pair;
  }

  function b64encode(bytes) {
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  }

  function b64decode(str) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  return {
    async encrypt(plainText, roomId) {
      if (!plainText) return plainText;
      try {
        const { key, iv } = await deriveKeyAndIv(roomId);
        const cipher = await crypto.subtle.encrypt(
          { name: "AES-CBC", iv }, key, enc.encode(plainText)
        );
        return b64encode(new Uint8Array(cipher));
      } catch (e) {
        return plainText; // fallback
      }
    },
    async decrypt(cipherText, roomId) {
      if (!cipherText) return cipherText;
      try {
        const { key, iv } = await deriveKeyAndIv(roomId);
        const plain = await crypto.subtle.decrypt(
          { name: "AES-CBC", iv }, key, b64decode(cipherText)
        );
        return dec.decode(plain);
      } catch (e) {
        return cipherText; // pesan lama (plaintext) tetap terbaca
      }
    }
  };
})();
