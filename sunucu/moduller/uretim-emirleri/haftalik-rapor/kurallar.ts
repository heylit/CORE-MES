import { tesisGunu } from '#paylasilan/tesis-zamani.ts';

// 4318: haftalık raporun saf kuralları. Hafta ISO haftasıdır (Pazartesi-Pazar), günler tesis saatiyle.

const GUN_MS = 86_400_000;
const gunEkle = (t: string, g: number): string => new Date(Date.parse(`${t}T00:00:00Z`) + g * GUN_MS).toISOString().slice(0, 10);
// Pazartesi 0 ... Pazar 6.
const haftaGunu = (t: string): number => (new Date(`${t}T00:00:00Z`).getUTCDay() + 6) % 7;

export interface HaftaAraligi { hafta: string; baslangic: string; bitis: string }

// Günün ISO haftası: haftanın Perşembesi hangi yıldaysa hafta o yılındır.
export function gununHaftasi(gun: string): HaftaAraligi {
  const baslangic = gunEkle(gun, -haftaGunu(gun));
  const persembe = gunEkle(baslangic, 3);
  const yil = Number(persembe.slice(0, 4));
  const ilkPersembe = gunEkle(`${String(yil)}-01-04`, 3 - haftaGunu(`${String(yil)}-01-04`));
  const no = Math.round((Date.parse(persembe) - Date.parse(ilkPersembe)) / (7 * GUN_MS)) + 1;
  return { hafta: `${String(yil)}-W${String(no).padStart(2, '0')}`, baslangic, bitis: gunEkle(baslangic, 6) };
}

// "2026-W49" haftasının aralığı; yılda olmayan hafta (53) null.
export function haftaAraligi(hafta: string): HaftaAraligi | null {
  const m = /^(\d{4})-W(\d{2})$/.exec(hafta);
  if (m === null) return null;
  const yil = Number(m[1]);
  const no = Number(m[2]);
  const dort = `${String(yil)}-01-04`;
  const ilkPazartesi = gunEkle(dort, -haftaGunu(dort));
  const aralik = gununHaftasi(gunEkle(ilkPazartesi, (no - 1) * 7));
  return aralik.hafta === hafta ? aralik : null;
}

// Verilen anda (tesis saati) biten haftadan önceki tam hafta: raporun varsayılanı.
export const gecenHafta = (an: number | Date): HaftaAraligi => gununHaftasi(gunEkle(tesisGunu(an), -7));

// Gezinme: önceki hafta her zaman; sonraki hafta yalnız bitmişse (geçen haftadan ileri gidilmez).
export function komsuHaftalar(aralik: HaftaAraligi, an: number | Date): { onceki: string; sonraki: string | null } {
  const sonraki = gununHaftasi(gunEkle(aralik.bitis, 1));
  return { onceki: gununHaftasi(gunEkle(aralik.baslangic, -1)).hafta, sonraki: sonraki.bitis <= gecenHafta(an).bitis ? sonraki.hafta : null };
}
