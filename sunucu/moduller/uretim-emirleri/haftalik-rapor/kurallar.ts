import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';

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

// 4712: hafta henüz bitmediyse sürüyor; sayılar bugüne kadardır.
export const suruyorMu = (a: HaftaAraligi, an: number | Date): boolean => a.bitis >= tesisGunu(an);

// Gezinme: önceki hafta her zaman; sonraki hafta en çok bu hafta (gelecek haftaya gidilmez).
export function komsuHaftalar(aralik: HaftaAraligi, an: number | Date): { onceki: string; sonraki: string | null } {
  const sonraki = gununHaftasi(gunEkle(aralik.bitis, 1));
  return { onceki: gununHaftasi(gunEkle(aralik.baslangic, -1)).hafta, sonraki: sonraki.baslangic <= tesisGunu(an) ? sonraki.hafta : null };
}

// --- Sayım (D2) ---

// Hafta penceresi: Pazartesi tesis gün başından sonraki Pazartesi gün başına (Pazar 23:30 biten emir o haftadadır).
export const haftaPenceresi = (a: HaftaAraligi): { bas: Date; son: Date } => ({ bas: new Date(tesisGunBasi(a.baslangic)), son: new Date(tesisGunBasi(gunEkle(a.bitis, 1))) });
export const oncekiHafta = (a: HaftaAraligi): HaftaAraligi => gununHaftasi(gunEkle(a.baslangic, -1));
export const sonrakiHafta = (a: HaftaAraligi): HaftaAraligi => gununHaftasi(gunEkle(a.bitis, 1));

// Bitiş günü (tesis saati) eksi termin, gün; termin+1 günü 01:00 biten emir 1 gün geçtir (Risk h3).
export const sapmaGunu = (bitis: string, termin: string | null): number | null =>
  termin === null ? null : Math.round((Date.parse(`${tesisGunu(Date.parse(bitis))}T00:00:00Z`) - Date.parse(`${termin}T00:00:00Z`)) / GUN_MS);

export interface SayimGirdisi { saglam: number | null; termin: string | null; bitis: string }
export interface Ozet { tamamlanan: number; zamaninda: number | null; terminiYok: number; saglam: number | null }
// Zamanında oranı yalnız termini olan emirlerdendir; termini olan yoksa null (sıfır uydurulmaz). Sağlamı bilinmeyen emir toplamı
// boşaltmaz, bilinen yoksa null.
export function ozetle(emirler: readonly SayimGirdisi[]): Ozet {
  const terminli = emirler.filter((e) => e.termin !== null);
  const zamaninda = terminli.filter((e) => (sapmaGunu(e.bitis, e.termin) ?? 1) <= 0).length;
  const saglamlar = emirler.flatMap((e) => (e.saglam === null ? [] : [e.saglam]));
  return {
    tamamlanan: emirler.length,
    zamaninda: terminli.length === 0 ? null : zamaninda / terminli.length,
    terminiYok: emirler.length - terminli.length,
    saglam: saglamlar.length === 0 ? null : saglamlar.reduce((t, x) => t + x, 0),
  };
}

// Haftanın hurda oranı: hurda / (sağlam + hurda), bütün operasyonlarda. Sayım yoksa ya da geçmiş haftanın düzeltmesi bu haftanın adedini
// eksiye düşürdüyse oran bilinmez (null): eksi ya da %100'ü aşan yüzde gösterilmez.
export interface HaftaHurdasi { hurda: number; sayilan: number; oran: number | null }
export function haftaHurdasi(s: { saglam: number; hurda: number }): HaftaHurdasi {
  const sayilan = s.saglam + s.hurda;
  return { hurda: s.hurda, sayilan, oran: s.saglam < 0 || s.hurda < 0 || sayilan === 0 ? null : s.hurda / sayilan };
}

// Verilen bitişlerden en geçinin tesis günü; bilinen yoksa null (gün uydurulmaz).
export function planBitisGunu(bitisler: readonly (string | null | undefined)[]): string | null {
  const anlar = bitisler.flatMap((b) => (b == null ? [] : [Date.parse(b)]));
  return anlar.length === 0 ? null : tesisGunu(Math.max(...anlar));
}

// Plan bitiş günü termini aşıyorsa gelecek hafta satırı uyarı taşır; plan yoksa uyarı yok. Emrin bitişi bilinmese de yeri olan adım sayılır (enAz).
export const planRiski = (planBitis: string | null, termin: string): boolean => planBitis !== null && planBitis > termin;

// --- Bildirim (D3) ---

// Rapor Pazartesi 07:00'de (tesis saati) geçen hafta için hazırdır; o andan sonraki ilk tur gönderir, kaçan tur hafta içinde telafi eder.
export const RAPOR_SAATI = 7;
export const raporZamaniGeldi = (an: number | Date): boolean =>
  +an >= tesisGunBasi(gununHaftasi(tesisGunu(an)).baslangic) + RAPOR_SAATI * 3_600_000;

// Hafta başına tek bildirim: tekil anahtar haftadır.
export const raporKaynagi = (hafta: string): string => `hafta:${hafta}`;

// 4712: hedefin tutma oranı; hedefi olmayan haftada (ya da sıfırsa) null.
export const hedefOrani = (h: { hedef: number | null; yapilan: number }): number | null => (h.hedef === null || h.hedef === 0 ? null : h.yapilan / h.hedef);

// Bildirimde yalnız sayılar; e-postaya yalnız başlık ve bağlantı gider (Risk 4318 n2). Boş haftada sıfır değil "yok" yazılır.
export function raporBildirimi(hafta: string, o: { tamamlanan: number; zamaninda: number | null; bitenAdim: number }, hedefOrani: number | null = null): { baslik: string; metin: string } {
  const parcalar = o.tamamlanan === 0
    ? ['Tamamlanan emir yok']
    : [`${String(o.tamamlanan)} emir tamamlandı`, ...(o.zamaninda === null ? [] : [`%${String(Math.round(o.zamaninda * 100))} termininde`])];
  return { baslik: `Haftalık üretim raporu: ${hafta}`, metin: `${[...parcalar, `${String(o.bitenAdim)} adım bitti`, ...(hedefOrani === null ? [] : [`üretim hedefine ulaşma %${String(Math.round(hedefOrani * 100))}`])].join(', ')}.` };
}
