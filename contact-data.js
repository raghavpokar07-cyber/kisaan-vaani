const crypto = require("node:crypto");

const CONTACT_TYPES = new Set(["email", "phone"]);

function getContactDataKey(value) {
  if (Buffer.isBuffer(value)) {
    if (value.length !== 32) throw new Error("CONTACT_DATA_KEY must contain exactly 32 bytes.");
    return Buffer.from(value);
  }
  const encoded = String(value || "").trim();
  if (!encoded) throw new Error("CONTACT_DATA_KEY is required to encrypt farmer email and phone data.");
  if (/^[\da-f]{64}$/i.test(encoded)) return Buffer.from(encoded, "hex");
  if (!/^[\da-zA-Z+/_-]+={0,2}$/.test(encoded)) {
    throw new Error("CONTACT_DATA_KEY must be 32 bytes encoded as base64 or 64 hexadecimal characters.");
  }
  const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const key = Buffer.from(base64, "base64");
  if (key.length !== 32) throw new Error("CONTACT_DATA_KEY must be 32 bytes encoded as base64 or 64 hexadecimal characters.");
  return key;
}

function deriveKey(masterKey, purpose) {
  return Buffer.from(crypto.hkdfSync(
    "sha256",
    masterKey,
    Buffer.from("kisaan-vaani-contact-data-v1"),
    Buffer.from(purpose),
    32
  ));
}

function validateType(type) {
  if (!CONTACT_TYPES.has(type)) throw new Error("Unsupported contact data type.");
}

function encryptContact(value, type, masterKey) {
  validateType(type);
  if (value === null || value === undefined || value === "") return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey(masterKey, `${type}:encryption`), iv);
  cipher.setAAD(Buffer.from(type));
  const ciphertext = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(":");
}

function decryptContact(value, type, masterKey) {
  validateType(type);
  if (!value) return null;
  const [version, ivValue, tagValue, ciphertextValue, extra] = String(value).split(":");
  if (version !== "v1" || !ivValue || !tagValue || ciphertextValue === undefined || extra !== undefined) {
    throw new Error("Stored contact data has an unsupported format.");
  }
  const iv = Buffer.from(ivValue, "base64url");
  const tag = Buffer.from(tagValue, "base64url");
  if (iv.length !== 12 || tag.length !== 16) throw new Error("Stored contact data is malformed.");
  const decipher = crypto.createDecipheriv("aes-256-gcm", deriveKey(masterKey, `${type}:encryption`), iv);
  decipher.setAAD(Buffer.from(type));
  decipher.setAuthTag(tag);
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextValue, "base64url")),
    decipher.final()
  ]).toString("utf8");
}

function hashContact(value, type, masterKey) {
  validateType(type);
  if (value === null || value === undefined || value === "") return null;
  const normalized = type === "email" ? String(value).trim().toLowerCase() : String(value).trim();
  if (!normalized) return null;
  return crypto.createHmac("sha256", deriveKey(masterKey, `${type}:lookup`)).update(normalized, "utf8").digest("hex");
}

module.exports = { decryptContact, encryptContact, getContactDataKey, hashContact };
