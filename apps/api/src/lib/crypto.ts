import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { Algorithm, hash as argonHash, verify as argonVerify } from "@node-rs/argon2";

export function hashValue(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function randomToken(): string {
  return randomBytes(32).toString("hex");
}

export function randomOtp(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

const argonOptions = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19 * 1024,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
};

// Accept only the exact formats this application writes. This also prevents
// malformed stored records from selecting unbounded hashing parameters.
const argonPhc = /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/;
const legacyHash = /^([a-f0-9]{32}):([a-f0-9]{128})$/;

function deriveLegacy(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, (error, key) => error ? reject(error) : resolve(key));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const format = process.env.OMINO_PASSWORD_HASH_WRITE ?? "scrypt";
  if (format === "scrypt") {
    // Deploy readers everywhere before switching writers in a staged rollout.
    const salt = randomBytes(16).toString("hex");
    return `${salt}:${(await deriveLegacy(password, salt)).toString("hex")}`;
  }
  if (format !== "argon2id") throw new Error("Invalid OMINO_PASSWORD_HASH_WRITE option");
  return argonHash(password, { ...argonOptions, salt: randomBytes(16) });
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (argonPhc.test(stored)) return argonVerify(stored, password).catch(() => false);
  const match = legacyHash.exec(stored);
  if (!match) return false;
  const [, salt, hash] = match;
  return timingSafeEqual(await deriveLegacy(password, salt!), Buffer.from(hash!, "hex"));
}
