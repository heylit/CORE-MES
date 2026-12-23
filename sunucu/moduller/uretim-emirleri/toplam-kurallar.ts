import type { ToplamTuru } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';
import type { GirisBagi } from './uretim-girisi-okumasi.ts';

// 4770 D2: üretim girişi tablosunda yazılan doğru toplamın saf kuralları.

export const TOPLAM_FASON = 'Fason giden ve dönen buradan yazılmaz; fason ekranından girilir.';
export const TOPLAM_SMARTES = "Bu operasyonu SmartES sayar; toplamı CORE'dan değiştirilmez.";
export const TOPLAM_KONTROL = 'Kontrol operasyonunun adedi kalite kararıyla yazılır.';
export const TOPLAM_ISTASYONSUZ = 'İstasyonu atanmamış operasyona üretim girilmez; önce operasyonun kaynağını seçin.';
export const TOPLAM_KOL = 'Bölünmüş emrin kolu; adedi buradan değiştirilmez.';
export const TOPLAM_DAL = 'Dallı rotada adet buradan değiştirilmez.';
export const TOPLAM_BIRLESME = 'Kolların birleştiği operasyon; adedi buradan değiştirilmez.';
export function toplamKilidi(a: { fason: boolean; smartes: boolean; kontrol: boolean; istasyonId: number | null; bag: GirisBagi; kol: boolean; birlesme: boolean }): string | null {
  if (a.kol) return TOPLAM_KOL;
  if (a.fason) return TOPLAM_FASON;
  if (a.smartes) return TOPLAM_SMARTES;
  if (a.kontrol) return TOPLAM_KONTROL;
  if (a.bag === 'dal') return TOPLAM_DAL;
  if (a.birlesme) return TOPLAM_BIRLESME;
  return a.istasyonId === null ? TOPLAM_ISTASYONSUZ : null;
}

export const TOPLAM_DEGISTI = 'Bu arada değişti; yeni sayılara bakıp yeniden deneyin.';
export const TOPLAM_DEGISIKLIK_YOK = 'Yazılan toplam bugünküyle aynı; değişiklik yok.';
export const TOPLAM_NEDEN = 'Azaltmada neden zorunlu.';
export const TOPLAM_URETEN = 'Eklenen üretim için üreteni seçin.';
export const TOPLAM_KAPANIS_FARKLI = 'Kapanış adedi sayım toplamından farklı; bu operasyona buradan ekleme yapılmaz.';
export const TOPLAM_ILK_PARCA = 'İlk parçası onaylanmamış bitmiş operasyona sağlam yazılmaz; önce bitişi geri alın.';
export const ilkParcaBekleyecek = (opNo: number, adet: number): string => `OP ${String(opNo)}: ilk parça onaylanmadığı için ${String(adet)} sağlam kalite kararı bekler; onaylanınca sağlama eklenir.`;
export const YENI_ENGEL = 'Kontrolden sonra yeni bir engel çıktı; listeyi yeniden onaylayın.';
export const oncekiArtmali = (opNo: number, kilit: string | null): string => (kilit === null
  ? `Daha çoğu için önceki operasyonun (OP ${String(opNo)}) toplamı da artmalı; ikisi birlikte yazılabilir.`
  : `Daha çoğu için önceki operasyonun toplamı da artmalı. OP ${String(opNo)}: ${kilit}`);
export const acikKalacak = (opNo: number, neden: string): string => `OP ${String(opNo)} açık kalacak: ${neden}`;

// Azaltma en yeni kayıttan geriye dağılır. engel: düzeltilemeyen kaydın nedeni; o kayıt atlanır.
export interface AzaltilacakKayit { sayimId: number; etkin: number; engel: string | null }
export function azalisiDagit(kayitlar: readonly AzaltilacakKayit[], azalis: number): { yazilacak: { sayimId: number; eski: number; yeni: number }[]; eksik: number; engel: string | null } {
  const yazilacak: { sayimId: number; eski: number; yeni: number }[] = [];
  let kalan = azalis;
  for (const k of kayitlar) {
    if (kalan === 0) break;
    if (k.engel !== null || k.etkin <= 0) continue;
    const pay = Math.min(kalan, k.etkin);
    yazilacak.push({ sayimId: k.sayimId, eski: k.etkin, yeni: k.etkin - pay });
    kalan -= pay;
  }
  return { yazilacak, eksik: kalan, engel: kalan === 0 ? null : kayitlar.find((k) => k.engel !== null && k.etkin > 0)?.engel ?? null };
}
// Aynı operasyonda sağlamdan hurdaya (ya da tersi) geçen adet, düştüğü lotlara aynı paylarla döner: başka lota yazılsa birinin hammaddesi
// kullanılmamış görünür, ötekininki iki kez düşer. kalan, yer değiştirmeyen artıştır (yeni üretim).
export function tasinanPaylar(dusen: readonly { refakatPartisiId: number | null; adet: number }[], artan: number): { paylar: { refakatPartisiId: number | null; adet: number }[]; kalan: number } {
  const paylar = new Map<number | null, number>();
  let kalan = artan;
  for (const d of dusen) {
    const pay = Math.min(kalan, d.adet);
    if (pay > 0) paylar.set(d.refakatPartisiId, (paylar.get(d.refakatPartisiId) ?? 0) + pay);
    kalan -= pay;
  }
  return { paylar: [...paylar].map(([refakatPartisiId, adet]) => ({ refakatPartisiId, adet })), kalan };
}
const TUR_ADI: Readonly<Record<ToplamTuru, string>> = { saglam: 'sağlam', hurda: 'hurda' };
export const enAzToplam = (opNo: number, tur: ToplamTuru, enAz: number, neden: string | null): string =>
  `OP ${String(opNo)}: ${TUR_ADI[tur]} en az ${String(enAz)} yazılabilir. ${neden ?? 'Kalan adet düzeltilebilir bir kayda bağlı değil.'}`;

// Bitmiş adımda toplam artmıyorsa düzeltmedir, bitiş durur; artıyorsa adım açılır, yazılır, yeniden biter.
export type AdimYolu = 'acik' | 'duzeltme' | 'yeniden-ac';
export const adimYolu = (bitmis: boolean, fark: { saglam: number; hurda: number }): AdimYolu =>
  (!bitmis ? 'acik' : fark.saglam + fark.hurda > 0 ? 'yeniden-ac' : 'duzeltme');

// Kişinin onayladığı engel listesi: aynı operasyonda aynı engel, içindeki hiçbir sayı büyümediyse yeniden sorulmaz.
export interface ToplamEngeli { isEmriId: number; metin: string }
const SAYI = /\d+/g;
export function yeniEngeller<T extends ToplamEngeli>(gorulen: readonly ToplamEngeli[], simdi: readonly T[]): T[] {
  const kalip = (m: string): string => m.replace(SAYI, '#');
  const sayilar = (m: string): number[] => (m.match(SAYI) ?? []).map(Number);
  return simdi.filter((e) => !gorulen.some((g) => {
    if (g.isEmriId !== e.isEmriId || kalip(g.metin) !== kalip(e.metin)) return false;
    const once = sayilar(g.metin);
    return sayilar(e.metin).every((n, i) => n <= once[i]!);
  }));
}
