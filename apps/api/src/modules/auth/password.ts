import { hash, verify } from '@node-rs/argon2';

/** argon2id, OWASP'ın önerdiği en düşük ayarların üstünde: 19 MiB bellek, 2 tur. (2 = Argon2id) */
const OPTIONS = { algorithm: 2, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (password: string) => hash(password, OPTIONS);

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false; // Bozuk ya da tanınmayan özet, yanlış parola sayılır.
  }
}
