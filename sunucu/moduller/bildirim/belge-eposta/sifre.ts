import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// Kişi posta parolası (4425, Risk k3): aes-256-gcm, her kayıtta yeni iv. Ek doğrulama verisi kişi kimliğidir: şifreli parola başka
// kişinin satırına kopyalanırsa çözülmez. Çözülemeyen parola hata fırlatmaz, null döner; parola ve anahtar hiçbir iletiye yazılmaz.
export interface SifreliParola { sifreli: Buffer; iv: Buffer; etiket: Buffer }
const ek = (kisiId: number): Buffer => Buffer.from(`bildirim_posta_hesabi:${String(kisiId)}`);

export function parolaSifrele(anahtar: Buffer, kisiId: number, parola: string): SifreliParola {
  const iv = randomBytes(12);
  const s = createCipheriv('aes-256-gcm', anahtar, iv).setAAD(ek(kisiId));
  const sifreli = Buffer.concat([s.update(parola, 'utf8'), s.final()]);
  return { sifreli, iv, etiket: s.getAuthTag() };
}

export function parolaCoz(anahtar: Buffer, kisiId: number, p: SifreliParola): string | null {
  try {
    const c = createDecipheriv('aes-256-gcm', anahtar, p.iv).setAAD(ek(kisiId)).setAuthTag(p.etiket);
    return Buffer.concat([c.update(p.sifreli), c.final()]).toString('utf8');
  } catch {
    return null;
  }
}
