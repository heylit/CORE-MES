import type { Db } from '#cekirdek/db.ts';
import type { EmirDurumu } from '#paylasilan/sozlesme/uretim-emirleri.ts';

// Siparişe bağlı üretim emirleri (iptal reddi): satırına bağlı olanlar (2103 a) ve siparişten açılan projenin emirleri (2103-2 b; başka siparişin işi hariç, 5827).
// Üretim emirleri ve projeler bu modülü ithal eder; bu modül onları ithal etseydi modüller döngüye girerdi (ADR 0006). Karşılık kablolama.ts'te kaydedilir. Çözücü iptalle aynı işlemde, çağıranın db'siyle okur.
export interface BagliEmir {
  emirNo: string;
  durum: EmirDurumu;
}

export type BagliEmirCozucusu = (db: Db, g: { siparisId: number; satirIdleri: readonly number[] }) => Promise<BagliEmir[]>;

let cozucu: BagliEmirCozucusu | null = null;
export function bagliEmirCozucusuKaydet(c: BagliEmirCozucusu | null): void { cozucu = c; }

// Kayıtsızken iptal sessizce geçmez: sunucu, örnek veri ve test ön yüklemesi kablolar; kablolanmamış süreç kuralı atlamamalı.
export async function bagliEmirler(db: Db, g: { siparisId: number; satirIdleri: readonly number[] }): Promise<BagliEmir[]> {
  if (cozucu === null) throw new Error('Sipariş iptali için bağlı emir çözücüsü kayıtlı değil (kablolama.ts).');
  return cozucu(db, g);
}

// SIP-19 (3254 a): emre bağlı kalemler (üretim emri satıra bağlı; satır emrin yabancı anahtarıyla korunur). Karşılık kablolama.ts'te
// kaydedilir. Yazma yolu kayıtsız çözücüyle geçmez; okuma yolu (ayrıntıdaki "emre bağlı" işareti) kayıtsızsa bağsız sayar.
export type KalemEmirCozucusu = (db: Db, satirIdleri: readonly number[]) => Promise<ReadonlySet<number>>;

let kalemCozucusu: KalemEmirCozucusu | null = null;
export function kalemEmirCozucusuKaydet(c: KalemEmirCozucusu | null): void { kalemCozucusu = c; }

export async function emreBagliKalemler(db: Db, satirIdleri: readonly number[]): Promise<ReadonlySet<number>> {
  if (kalemCozucusu === null) throw new Error('Onayı geri alınmış sipariş için emre bağlı kalem çözücüsü kayıtlı değil (kablolama.ts).');
  return satirIdleri.length === 0 ? new Set() : kalemCozucusu(db, satirIdleri);
}

export async function emreBagliKalemlerOku(db: Db, satirIdleri: readonly number[]): Promise<ReadonlySet<number>> {
  return kalemCozucusu === null || satirIdleri.length === 0 ? new Set() : kalemCozucusu(db, satirIdleri);
}

// 4323 a: açık emre bağlı teslim takvimi satırları (parti emri satıra bağlıdır). Bağlı satırın adedi değişmez, satır silinmez (409).
// Karşılık kablolama.ts'te kaydedilir; yazma yolu kayıtsız çözücüyle geçmez.
export type TakvimEmirCozucusu = (db: Db, takvimIdleri: readonly number[]) => Promise<ReadonlySet<number>>;

let takvimCozucusu: TakvimEmirCozucusu | null = null;
export function takvimEmirCozucusuKaydet(c: TakvimEmirCozucusu | null): void { takvimCozucusu = c; }

export async function emreBagliTakvimSatirlari(db: Db, takvimIdleri: readonly number[]): Promise<ReadonlySet<number>> {
  if (takvimIdleri.length === 0) return new Set();
  if (takvimCozucusu === null) throw new Error('Teslim takvimi için emre bağlı satır çözücüsü kayıtlı değil (kablolama.ts).');
  return takvimCozucusu(db, takvimIdleri);
}

// 3429-1 (SIP-41): kapatma kapısı. Siparişin eksikleri (sevk, fatura) siparişin akışını hesaplayan modüldedir (akis, üst katta);
// karşılık kablolama.ts'te kaydedilir. Kayıtsızken kapatma sessizce geçmez.
export type KapanisEksigiCozucusu = (db: Db, siparisId: number) => Promise<string[]>;

let kapanisCozucusu: KapanisEksigiCozucusu | null = null;
export function kapanisEksigiCozucusuKaydet(c: KapanisEksigiCozucusu | null): void { kapanisCozucusu = c; }

export async function kapanisEksikleri(db: Db, siparisId: number): Promise<string[]> {
  if (kapanisCozucusu === null) throw new Error('Sipariş kapatma için eksik çözücüsü kayıtlı değil (kablolama.ts).');
  return kapanisCozucusu(db, siparisId);
}

// SIP-44 (3429-3 F3): kalemlere bağlı açık satın alma taleplerinin numaraları (iptal reddi). Satın alma bu modülü ithal etmez; karşılık
// kablolama.ts'te kaydedilir. Kayıtsızken iptal sessizce geçmez.
export type BagliTalepCozucusu = (db: Db, satirIdleri: readonly number[]) => Promise<string[]>;

let talepCozucusu: BagliTalepCozucusu | null = null;
export function bagliTalepCozucusuKaydet(c: BagliTalepCozucusu | null): void { talepCozucusu = c; }

export async function bagliTalepler(db: Db, satirIdleri: readonly number[]): Promise<string[]> {
  if (talepCozucusu === null) throw new Error('Sipariş iptali için bağlı talep çözücüsü kayıtlı değil (kablolama.ts).');
  return satirIdleri.length === 0 ? [] : talepCozucusu(db, satirIdleri);
}

// SIP-78 (4929): siparişin sevkleri (iptal reddi). Sevkiyat bu modülü ithal eder; karşılık kablolama.ts'te kaydedilir. Çözücü satış
// satırlarını kilitler: aynı anda yazılan depo çıkışı ya önce biter ve sayılır, ya iptali bekler. Kayıtsızken iptal sessizce geçmez.
export interface BagliSevk { isId: number | null; durum: string; iptal: boolean }
export type BagliSevkCozucusu = (db: Db, siparisId: number) => Promise<BagliSevk[]>;

let sevkCozucusu: BagliSevkCozucusu | null = null;
export function bagliSevkCozucusuKaydet(c: BagliSevkCozucusu | null): void { sevkCozucusu = c; }

export async function bagliSevkler(db: Db, siparisId: number): Promise<BagliSevk[]> {
  if (sevkCozucusu === null) throw new Error('Sipariş iptali için sevk çözücüsü kayıtlı değil (kablolama.ts).');
  return sevkCozucusu(db, siparisId);
}
