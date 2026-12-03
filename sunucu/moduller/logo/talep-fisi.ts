import type { Db } from '#cekirdek/db.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import type { KopruIstemcisi, OkumaSonucu } from './kopru.ts';
import { satirRefleriniAyikla } from './kopru.ts';
import type { KopruSonucu } from './kurallar.ts';

// 4172-3: Logo talep fişi bulma, listesi, güncellemesi ve durumu (yardımcı EkTalep.cs). Silme yoktur.
// Okumalar "Logo: talep fişi okuması", yazmalar "Logo: talep fişi güncelleme gönderimi" anahtarıyla açılır (ikisi de kapalı gelir).

export const TALEP_OKUMA_AYARI = 'logo.talep-okumasi';
export const TALEP_GUNCELLEME_AYARI = 'logo.talep-guncelleme-gonderimi';

export interface LogoTalepSatiri { logicalRef: number; satirNo: number; kod: string | null; miktar: number; karsilanan: number; durum: number }
export interface LogoTalepFisi { logicalRef: number; no: string | null; tarih: string | null; durum: number; projeKodu: string | null; satirlar: LogoTalepSatiri[] }
export interface LogoTalepBasligi { logicalRef: number; no: string | null; tarih: string | null; durum: number; projeKodu: string | null; satirSayisi: number; toplamMiktar: number }

const nesneMi = (d: unknown): d is Record<string, unknown> => d !== null && typeof d === 'object' && !Array.isArray(d);
const kayitNo = (d: unknown): number | null => (typeof d === 'number' && Number.isSafeInteger(d) && d > 0 ? d : null);
const sayi = (d: unknown): number | null => (typeof d === 'number' && Number.isFinite(d) ? d : null);
const metin = (d: unknown): string | null => (typeof d === 'string' && d.trim() !== '' ? d.trim() : null);

// Bulma cevabı { found: false } ya da { found: true, logicalRef, ..., lines: [...] }. Biçim dışı cevap null (okunmadı sayılır).
export function talepBulgusunuAyikla(g: unknown): TalepBulgusu | null {
  if (!nesneMi(g) || typeof g['found'] !== 'boolean') return null;
  if (!g['found']) return { bulundu: false };
  const ref = kayitNo(g['logicalRef']);
  const durum = sayi(g['status']);
  if (ref === null || durum === null || !Array.isArray(g['lines'])) return null;
  const satirlar: LogoTalepSatiri[] = [];
  for (const s of g['lines'] as unknown[]) {
    if (!nesneMi(s)) return null;
    const r = kayitNo(s['logicalRef']);
    const no = sayi(s['lineNo']);
    const miktar = sayi(s['amount']);
    if (r === null || no === null || miktar === null) return null;
    satirlar.push({ logicalRef: r, satirNo: no, kod: metin(s['itemCode']), miktar, karsilanan: sayi(s['meetAmount']) ?? 0, durum: sayi(s['status']) ?? 0 });
  }
  return { bulundu: true, fis: { logicalRef: ref, no: metin(g['number']), tarih: metin(g['date']), durum, projeKodu: metin(g['projectCode']), satirlar } };
}

export function talepBasliklariniAyikla(g: unknown): { basliklar: LogoTalepBasligi[]; sonraki: number | null } | null {
  if (!nesneMi(g) || !Array.isArray(g['data'])) return null;
  const basliklar: LogoTalepBasligi[] = [];
  for (const b of g['data'] as unknown[]) {
    if (!nesneMi(b)) return null;
    const ref = kayitNo(b['logicalRef']);
    if (ref === null) return null;
    basliklar.push({
      logicalRef: ref, no: metin(b['number']), tarih: metin(b['date']), durum: sayi(b['status']) ?? 0, projeKodu: metin(b['projectCode']),
      satirSayisi: sayi(b['lineCount']) ?? 0, toplamMiktar: sayi(b['totalAmount']) ?? 0,
    });
  }
  return { basliklar, sonraki: kayitNo(g['next']) };
}

export type AnahtarliOkuma<T> = OkumaSonucu<T> | { tur: 'kapali' };

async function acikMi(db: Db, ayar: typeof TALEP_OKUMA_AYARI | typeof TALEP_GUNCELLEME_AYARI): Promise<boolean> {
  return (await sistemAyariOku(db, 'logo.baglanti')) === true && (await sistemAyariOku(db, ayar)) === true;
}

export type TalepBulgusu = { bulundu: false } | { bulundu: true; fis: LogoTalepFisi };
export async function talepBul(db: Db, kopru: KopruIstemcisi, no: string): Promise<AnahtarliOkuma<TalepBulgusu>> {
  if (!(await acikMi(db, TALEP_OKUMA_AYARI))) return { tur: 'kapali' };
  return kopru.ekOku(`/api/DemandFiche/find/${encodeURIComponent(no)}`, talepBulgusunuAyikla);
}

export async function talepListesi(db: Db, kopru: KopruIstemcisi, son: number, baslangic: string): Promise<AnahtarliOkuma<{ basliklar: LogoTalepBasligi[]; sonraki: number | null }>> {
  if (!(await acikMi(db, TALEP_OKUMA_AYARI))) return { tur: 'kapali' };
  return kopru.ekOku(`/api/DemandFiche/list?since=${String(son)}&from=${encodeURIComponent(baslangic)}`, talepBasliklariniAyikla);
}

export type AnahtarliYazma = { sonuc: KopruSonucu; satirRefleri: number[] | null } | { sonuc: { tur: 'kapali' }; satirRefleri: null };

// Güncelleme ve durum yazması; "Logo: satın alma gönderimi" de açık olmalı (LOGO_AKISLARI talep-guncelleme satırı, ayarKosulu hepsi).
export async function talepGuncelle(db: Db, kopru: KopruIstemcisi, govde: Record<string, unknown>): Promise<AnahtarliYazma> {
  if (!(await acikMi(db, TALEP_GUNCELLEME_AYARI)) || (await sistemAyariOku(db, 'logo.satin-alma-gonderimi')) !== true) return { sonuc: { tur: 'kapali' }, satirRefleri: null };
  const r = await kopru.ekYaz('POST', '/api/DemandFiche/UpdateRich', govde);
  return { sonuc: r.sonuc, satirRefleri: r.sonuc.tur === 'basarili' ? satirRefleriniAyikla(r.govde) : null };
}

export async function talepDurumuYaz(db: Db, kopru: KopruIstemcisi, no: string, durum: 0 | 1): Promise<AnahtarliYazma> {
  if (!(await acikMi(db, TALEP_GUNCELLEME_AYARI)) || (await sistemAyariOku(db, 'logo.satin-alma-gonderimi')) !== true) return { sonuc: { tur: 'kapali' }, satirRefleri: null };
  const r = await kopru.ekYaz('POST', `/api/DemandFiche/${encodeURIComponent(no)}/status`, { status: durum });
  return { sonuc: r.sonuc, satirRefleri: null };
}

// Sonucu bilinmeyen talep gönderiminden sonra (servis.ts talepTuru): Logo'da var mı. Varsa kayıt ve satır numaraları satır sırasıyla
// (AddRich cevabıyla aynı eşleme); yoksa 'yok' (yeniden gönderilir); okunamazsa neden (gönderilmez, eski davranış). Anahtar talepOkumaAcik ile
// çağıran tarafından transaction içinde okunur; bu adım köprü adımıdır (transaction dışı).
// Aynı numaralı ama başka içerikli fiş (Logo'da elle açılmış vb.) 'farkli' döner: bağlanmaz, yeniden de gönderilmez.
export type TalepVarMi = { tur: 'var'; logicalRef: number; satirRefleri: number[] } | { tur: 'yok' } | { tur: 'okunamadi'; ileti: string }
  | { tur: 'farkli'; neden: string };
export const talepOkumaAcik = (db: Db): Promise<boolean> => acikMi(db, TALEP_OKUMA_AYARI);
export async function talepVarMiOku(kopru: KopruIstemcisi, no: string, govde: Record<string, unknown>): Promise<TalepVarMi> {
  const r = await kopru.ekOku(`/api/DemandFiche/find/${encodeURIComponent(no)}`, talepBulgusunuAyikla);
  if (r.tur !== 'basarili') return { tur: 'okunamadi', ileti: r.ileti };
  if (!r.veri.bulundu) return { tur: 'yok' };
  const neden = talepUyusmazligi(r.veri.fis, govde);
  if (neden !== null) return { tur: 'farkli', neden };
  const satirlar = [...r.veri.fis.satirlar].sort((x, y) => x.satirNo - y.satirNo);
  return { tur: 'var', logicalRef: r.veri.fis.logicalRef, satirRefleri: satirlar.map((x) => x.logicalRef) };
}

const kodu = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const projesi = (v: unknown): string | null => (kodu(v) === '' ? null : kodu(v));
// Logo'da bulunan fiş gönderilecek gövdeyle aynı talep mi: satır sayısı, satır sırasıyla malzeme kodu ve miktar, proje kodu. İlk farkı yazar.
export function talepUyusmazligi(fis: LogoTalepFisi, govde: Record<string, unknown>): string | null {
  const beklenen = Array.isArray(govde['lines']) ? (govde['lines'] as Record<string, unknown>[]) : [];
  const logo = [...fis.satirlar].sort((x, y) => x.satirNo - y.satirNo);
  if (logo.length !== beklenen.length) return `Logo'daki fişte ${String(logo.length)} satır var, bu talepte ${String(beklenen.length)}.`;
  for (const [i, b] of beklenen.entries()) {
    const l = logo[i]!;
    if (kodu(l.kod) !== kodu(b['itemCode'])) return `Satır ${String(i + 1)}: Logo'da ${kodu(l.kod) || '(kodsuz)'}, bu talepte ${kodu(b['itemCode'])}.`;
    const miktar = typeof b['amount'] === 'number' ? b['amount'] : Number.NaN;
    if (!(Math.abs(l.miktar - miktar) < 1e-6)) return `Satır ${String(i + 1)}: Logo'da miktar ${String(l.miktar)}, bu talepte ${String(miktar)}.`;
  }
  const lp = projesi(fis.projeKodu);
  const bp = projesi(govde['projectCode']);
  if (lp !== bp) return `Proje kodu Logo'da ${lp ?? '(yok)'}, bu talepte ${bp ?? '(yok)'}.`;
  return null;
}
export const TALEP_FARKLI_ILETISI = 'Önceki açma isteğinin sonucu bilinmiyor; Logo\'da aynı numaralı talep var ama içeriği bu talepten farklı. Bağlanmadı, yeniden de gönderilmedi; Logo\'da kontrol edin.';
