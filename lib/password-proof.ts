export const PASSWORD_PROOF_ITERATIONS = 310_000;
export const PASSWORD_PROOF_VERSION = "pbkdf2-sha256-client-v1";

const PASSWORD_SALT_BYTES = 24;

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(value: string) {
  if (!/^[0-9a-f]+$/i.test(value) || value.length % 2) throw new Error("Invalid password salt.");
  return new Uint8Array(value.match(/.{2}/g)!.map((pair) => Number.parseInt(pair, 16)));
}

export function createPasswordSalt() {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(PASSWORD_SALT_BYTES)));
}

export async function derivePasswordProof(password: string, salt: string, iterations = PASSWORD_PROOF_ITERATIONS) {
  if (!/^[0-9a-f]{48}$/i.test(salt)) throw new Error("Invalid password salt.");
  if (iterations !== PASSWORD_PROOF_ITERATIONS) throw new Error("Unsupported password protection settings.");

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: hexToBytes(salt), iterations },
    key,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}
