/**
 * OmniCraft E2EE Client Crypto Module (Web Crypto API)
 * Сквозное асимметричное шифрование заказов на стороне браузера (Zero-Knowledge).
 * 0 КБ внешних зависимостей, нативный стандарт window.crypto.subtle.
 * Алгоритм: Гибридный AES-256-GCM (96-бит IV) + RSA-OAEP (SHA-256, 2048 бит).
 */

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.OmniCraftCrypto = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : window, function () {
  "use strict";

  /**
   * Проверяет поддержку стандарта Web Crypto API в текущем окружении браузера.
   * Требует Secure Context (HTTPS или localhost) в современных браузерах.
   * @returns {boolean}
   */
  function isSupported() {
    const g = typeof globalThis !== "undefined" ? globalThis : window;
    return !!(g.crypto && g.crypto.subtle && typeof g.TextEncoder === "function");
  }

  /**
   * Преобразует строку открытого ключа SPKI PEM в ArrayBuffer для importKey.
   * @param {string} pem
   * @returns {ArrayBuffer|null}
   */
  function pemToSpkiBuffer(pem) {
    if (!pem || typeof pem !== "string") return null;
    const lines = pem
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => !l.startsWith("-----") && l.length > 0);
    const b64 = lines.join("");
    if (!b64) return null;

    let binaryStr;
    if (typeof atob === "function") {
      binaryStr = atob(b64);
    } else if (typeof Buffer !== "undefined") {
      binaryStr = Buffer.from(b64, "base64").toString("binary");
    } else {
      throw new Error("No Base64 decoder found in environment");
    }

    const len = binaryStr.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
    return bytes.buffer;
  }

  /**
   * Безопасно кодирует ArrayBuffer в Base64 без ограничений по размеру и Unicode.
   * @param {ArrayBuffer} buffer
   * @returns {string}
   */
  function bufferToBase64(buffer) {
    if (!buffer) return "";
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    if (typeof btoa === "function") {
      return btoa(binary);
    } else if (typeof Buffer !== "undefined") {
      return Buffer.from(binary, "binary").toString("base64");
    }
    throw new Error("No Base64 encoder found in environment");
  }

  /**
   * Импортирует открытый ключ RSA-OAEP из PEM-строки в CryptoKey.
   * @param {string} pem - Открытый ключ мастера SPKI PEM
   * @returns {Promise<CryptoKey>}
   */
  async function importPublicKey(pem) {
    const g = typeof globalThis !== "undefined" ? globalThis : window;
    const spkiBuffer = pemToSpkiBuffer(pem);
    if (!spkiBuffer) {
      throw new Error("Invalid or empty PEM public key");
    }
    return await g.crypto.subtle.importKey(
      "spki",
      spkiBuffer,
      {
        name: "RSA-OAEP",
        hash: "SHA-256",
      },
      false,
      ["encrypt"]
    );
  }

  /**
   * Шифрует объект заказа по стандарту E2EE (AES-256-GCM + RSA-OAEP SHA-256).
   *
   * @param {Object} payload - Данные заказа (клиент, телефон, адрес, опции)
   * @param {string|CryptoKey} publicKeyInput - PEM-строка или импортированный CryptoKey
   * @returns {Promise<Object>} Пакет { v: 1, enc_key: string, iv: string, payload: string }
   */
  async function encryptPayload(payload, publicKeyInput) {
    if (!isSupported()) {
      throw new Error("Web Crypto API is not available in this environment (requires HTTPS/localhost)");
    }

    const g = typeof globalThis !== "undefined" ? globalThis : window;
    let pubKey = publicKeyInput;
    if (typeof publicKeyInput === "string") {
      pubKey = await importPublicKey(publicKeyInput);
    }

    // 1. Генерация одноразового сессионного ключа AES-GCM (256 бит)
    const aesKey = await g.crypto.subtle.generateKey(
      {
        name: "AES-GCM",
        length: 256,
      },
      true,
      ["encrypt"]
    );

    // 2. Генерация 96-битного (12 байт) вектора инициализации (IV)
    const iv = g.crypto.getRandomValues(new Uint8Array(12));

    // 3. Сериализация и шифрование полезной нагрузки AES-256-GCM
    const enc = new g.TextEncoder();
    const payloadJson = typeof payload === "string" ? payload : JSON.stringify(payload);
    const plaintextBytes = enc.encode(payloadJson);

    const ciphertextBuffer = await g.crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv: iv,
      },
      aesKey,
      plaintextBytes
    );

    // 4. Экспорт сырого сессионного ключа и шифрование открытым ключом RSA-OAEP
    const rawAesKey = await g.crypto.subtle.exportKey("raw", aesKey);
    const encKeyBuffer = await g.crypto.subtle.encrypt(
      {
        name: "RSA-OAEP",
      },
      pubKey,
      rawAesKey
    );

    return {
      v: 1,
      enc_key: bufferToBase64(encKeyBuffer),
      iv: bufferToBase64(iv.buffer),
      payload: bufferToBase64(ciphertextBuffer),
    };
  }

  return {
    isSupported,
    pemToSpkiBuffer,
    bufferToBase64,
    importPublicKey,
    encryptPayload,
  };
});

