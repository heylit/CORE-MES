// 5416: gönderim penceresinin kararları. Neyin yazılabileceğine sunucu karar verir (sevkiyat/depo-gonderimi.ts); burada seçimin sonucu önceden söylenir.
import type { AracSecimiCevabi, Tasima } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { AraclaGonderimGovdesi, AraclaGonderimReddi, DepoGonderimBilgisi, DepoGonderimGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { ApiHatasi } from '../../ortak/veri/api.ts';
import { tarihMetni } from '../sevkiyat/disari.ts';

export interface GonderimSecimi { tasima: Tasima | null; aracId: number | null; soforKisiId: number | null }
type Bilgi = Pick<DepoGonderimBilgisi, 'tasima' | 'is'>;

// Önceden seçilen taşıma ve plandaki araç dolu gelir; seçilmemişse boştur.
export const ilkSecim = (b: Bilgi): GonderimSecimi => ({ tasima: b.tasima, aracId: b.is?.arac?.id ?? null, soforKisiId: b.is?.arac ? b.is.sofor?.id ?? null : null });

// 5432: reddedilen parça yüzünden adet tamamlanamıyorsa sunucu gönderilebilecek adedi de söyler; hiç yoksa null.
export function hazirAdet(h: unknown): number | null {
  const n = h instanceof ApiHatasi ? (h.govde.ayrinti as { hazirAdet?: unknown } | null | undefined)?.hazirAdet : undefined;
  return typeof n === 'number' && n > 0 ? n : null;
}
// Kutudaki adet kendiliğinden değişince aynı basışın ikinci dokunuşu yeni adedi görülmeden göndermesin.
export const ADET_KILIDI_MS = 800;

const baskaArac = (b: Bilgi, s: GonderimSecimi): boolean => b.is?.arac != null && s.aracId !== null && s.aracId !== b.is.arac.id;
// Kalem plandaki aracıyla gider: işinde kalır, yüklenmiş sayılır.
export const aracindaKalir = (b: Bilgi, s: GonderimSecimi): boolean => s.tasima === 'biz' && b.is?.arac != null && b.is.bizdeKalir && !baskaArac(b, s);
const istenAyrilir = (b: Bilgi, s: GonderimSecimi): boolean => b.is !== null && s.tasima !== null && (s.tasima === 'firma' || !b.is.bizdeKalir || baskaArac(b, s));

export const gonderimEngeli = (b: Bilgi, s: GonderimSecimi): string | null =>
  s.tasima === null ? 'Önce kimin götürdüğünü seçin.' : istenAyrilir(b, s) ? b.is!.firmaEngeli : null;

// 5415: yazılan adedin istasyondan alınacak kısmı; depo onu aynı gönderimde teslim alır. Sırayı sunucu verir. cikacak null: gidecek adedi sunucu
// yazar, sıradakinin hepsi sayılır.
export function istasyondanAlinacak(b: Pick<DepoGonderimBilgisi, 'teslim'>, cikacak: number | null): number {
  return Math.max(0, ...(b.teslim?.siralar ?? []).map((sira) => {
    let [kalan, istasyondan] = [cikacak ?? Infinity, 0];
    for (const y of sira) {
      const alinan = Math.min(kalan, y.adet);
      if (y.istasyonda) istasyondan += alinan;
      kalan -= alinan;
    }
    return istasyondan;
  }));
}
// Teslim almadan gidebilecek en çok adet: her sırada istasyondakinden önce gelenler.
const teslimsizGiden = (b: Pick<DepoGonderimBilgisi, 'teslim'>): number => Math.min(...(b.teslim?.siralar ?? []).map((sira) => {
  const ilk = sira.findIndex((y) => y.istasyonda && y.adet > 0);
  return sira.slice(0, ilk < 0 ? sira.length : ilk).reduce((t, y) => t + y.adet, 0);
}));
export function teslimEngeli(b: Pick<DepoGonderimBilgisi, 'teslim'>, alinacak: number): string | null {
  if (alinacak === 0 || b.teslim?.alir !== false) return null;
  const giden = teslimsizGiden(b);
  return giden > 0 ? `Şimdi en çok ${String(giden)} adet gönderebilirsiniz; kalan ${String(alinacak)} parçayı önce depo teslim almalı.`
    : `Bu ${String(alinacak)} parçayı önce depo teslim almalı. Teslim alma yetkiniz yok.`;
}

// 5464: ilk operasyonu fason olan işte yazılan adetle firmaya geçecek malzeme ve alınacağı yerler. Sunucu gönderilebilecek adedin hepsini
// sırasıyla verir; azaltılan adet baştan alır.
export interface GidecekMalzeme { malzemeId: number; ad: string | null; birim: string | null; miktar: number; yerler: { yer: string | null; parti: string | null; miktar: number }[]; kirmizi: number; bekleyen: number; yok: number }
const binde = (m: string): number => Math.round(Number(m) * 1000);
export function gidecekMalzemeler(b: Pick<DepoGonderimBilgisi, 'malzemeler'>, cikacak: number | null): GidecekMalzeme[] {
  return (b.malzemeler ?? []).map((m) => {
    const miktar = Math.ceil(binde(m.miktar) * Math.min(cikacak ?? m.adet, m.adet) / m.adet);
    let kalan = miktar;
    const yerler = m.yerler.flatMap((y) => {
      const alinan = Math.min(kalan, binde(y.miktar));
      kalan -= alinan;
      return alinan > 0 ? [{ yer: y.yer, parti: y.parti, miktar: alinan / 1000 }] : [];
    });
    const kirmizi = Math.min(kalan, binde(m.kirmizi)), bekleyen = Math.min(kalan - kirmizi, binde(m.bekleyen));
    return { malzemeId: m.malzemeId, ad: m.ad, birim: m.birim, miktar: miktar / 1000, yerler, kirmizi: kirmizi / 1000, bekleyen: bekleyen / 1000, yok: (kalan - kirmizi - bekleyen) / 1000 };
  });
}
// Adedi belirleyen malzemenin eksiği kırmızı ya da kararını bekleyen malzemeyse sunucu gönderimi yazmaz; gidebilecek adet. Yazacaksa null.
export function enCokGidecek(b: Pick<DepoGonderimBilgisi, 'malzemeler'>, cikacak: number | null): number | null {
  const m = b.malzemeler ?? [];
  const adet = cikacak ?? m[0]?.adet ?? 0, hazir = Math.min(...m.map((x) => x.yeten));
  return m.length > 0 && hazir < adet && m.some((x) => x.yeten === hazir && binde(x.kirmizi) + binde(x.bekleyen) > 0) ? hazir : null;
}

// kalan: yazılan adetten sonra kalemde kalan, birimiyle; hepsi çıkıyorsa null.
export function gonderimUyarilari(b: Bilgi, s: GonderimSecimi, kalan: string | null): string[] {
  const is = b.is;
  if (is === null || gonderimEngeli(b, s) !== null) return [];
  const gun = tarihMetni(is.tarih);
  if (aracindaKalir(b, s)) return [`${is.onayli ? '' : 'Araç onayı beklenmeden gider. '}${is.arac!.ad} aracının ${gun} planında yüklenmiş sayılır.`];
  if (!istenAyrilir(b, s)) return [];
  return [
    is.arac === null ? 'Araca verilmemiş sevkiyat işi kapanır.' : `${is.arac.ad} aracının ${gun} planından düşer.`,
    ...(kalan !== null && is.arac !== null ? [`Kalan ${kalan} de araçtan düşer; yeniden planlanır.`] : []),
    ...(is.belgeNo === null ? [] : [`Bu işin irsaliye numarası (${is.belgeNo}) işle birlikte kapanır.`]),
  ];
}
// Plandaki araç ve şoför yeniden yazılmaz; yalnız kişinin değiştirdiği gider. Plandaki şoförü plansız gönderim değiştirmez.
export function secilenArac(b: Bilgi, s: GonderimSecimi): Pick<DepoGonderimGovdesi, 'aracId' | 'soforKisiId'> {
  if (s.tasima !== 'biz') return {};
  const kalir = aracindaKalir(b, s);
  return {
    ...(s.aracId === null || kalir ? {} : { aracId: s.aracId }),
    ...(s.soforKisiId === null || (kalir && b.is!.sofor !== null) ? {} : { soforKisiId: s.soforKisiId }),
  };
}
// Araç bekleyen kalem yeniden plana bırakılmaz.
export const planaBirakilir = (b: Bilgi, s: GonderimSecimi): boolean => s.tasima === 'biz' && b.tasima !== 'biz';

// ---------- aracı onaylayarak gönderme ----------

type AracSatiri = AracSecimiCevabi['araclar'][number];
// undefined: kişi dokunmadı, aracın o günkü planındaki değer geçerlidir.
export interface AraclaSecimi { tarih: string; aracId: number | null; soforKisiId: number | null | undefined; cikisSaati: string | null | undefined }
// Kalemin aracı ve günü dolu gelir. Günü geçmiş taslağın aracı bugüne taşınmaz.
export const ilkAraclaSecimi = (b: Bilgi | null, bugun: string): AraclaSecimi => {
  const is = b?.is ?? null, gecerli = is !== null && is.arac !== null && is.tarih >= bugun;
  return { tarih: gecerli ? is.tarih : bugun, aracId: gecerli ? is.arac!.id : null, soforKisiId: undefined, cikisSaati: undefined };
};
export interface AraclaDegerleri { arac: AracSatiri | null; soforKisiId: number | null; cikisSaati: string | null }
export function araclaDegerleri(s: AraclaSecimi, v: AracSecimiCevabi | undefined): AraclaDegerleri {
  const arac = v?.araclar.find((a) => a.id === s.aracId) ?? null;
  return { arac, soforKisiId: s.soforKisiId === undefined ? arac?.soforKisiId ?? null : s.soforKisiId, cikisSaati: s.cikisSaati === undefined ? arac?.cikisSaati ?? null : s.cikisSaati };
}
const DURUM_ADI: Record<AracSatiri['durum'], string> = { bos: 'boş', taslak: 'onay bekliyor', onayli: 'onaylı', yolda: 'yolda', dondu: 'döndü, yeni sefer açılır' };
export const aracHali = (a: AracSatiri): string => [a.yukler.length > 0 ? `${String(a.yukler.length)} iş` : null, DURUM_ADI[a.durum]].filter(Boolean).join(', ');
export const aracSecenegi = (a: AracSatiri): string => [a.ad, a.plaka, aracHali(a)].filter(Boolean).join(' · ');
// Araçta bu gönderimin dışında duran işler; hazır olmayanlar öndedir.
export const otekiYukler = (arac: AracSatiri | null, secilenIsler: readonly (number | null)[]): AracSatiri['yukler'] =>
  (arac?.yukler ?? []).filter((y) => !secilenIsler.includes(y.isId)).sort((a, b) => Number(a.hazir) - Number(b.hazir));

export const ARAC_SECIN = 'Araç ve şoför seçilince aracı onaylayıp gönderebilirsiniz.';
export function araclaEngeli(v: AracSecimiCevabi | undefined, d: AraclaDegerleri, secilenIsler: readonly (number | null)[]): string | null {
  if (v === undefined) return 'Araçlar okunuyor.';
  if (v.engel !== null) return v.engel;
  if (d.arac === null) return ARAC_SECIN;
  if (d.arac.engel !== null) return d.arac.engel;
  const duran = otekiYukler(d.arac, secilenIsler).find((y) => y.onayiDurdurur);
  if (duran !== undefined) return `${duran.ad ?? 'Araçtaki bir iş'} hazır değil; araçtan alınmadan araç onaylanmaz.`;
  return d.soforKisiId === null ? ARAC_SECIN : null;
}
// Düğmenin başka neyi onayladığı; düğmeyle birlikte görünür.
export function otekiIslerNotu(arac: AraclaDegerleri['arac'], secilenIsler: readonly (number | null)[]): string | null {
  const oteki = otekiYukler(arac, secilenIsler).length;
  if (arac === null || oteki === 0) return null;
  return arac.durum === 'onayli' ? `${arac.ad}: araçta ${String(oteki)} iş daha var; onayı yenilenir, onların durumu değişmez.` : `${arac.ad}: araçtaki öteki ${String(oteki)} iş de onaylanır.`;
}
export const araclaGovdesi = (s: AraclaSecimi, v: AracSecimiCevabi, d: AraclaDegerleri, satirlar: AraclaGonderimGovdesi['satirlar']): AraclaGonderimGovdesi => ({
  tarih: s.tarih, aracId: d.arac!.id, soforKisiId: d.soforKisiId!, cikisSaati: d.cikisSaati, surum: v.surum, yeniSefer: d.arac!.yeniSefer, satirlar,
});
// Ret: satırların nedeni ya da aracın nedeni. Başka hata (plan değişti, yetki) null döner; iletisi olduğu gibi yazılır.
export function araclaReddi(h: unknown): AraclaGonderimReddi | null {
  const a = h instanceof ApiHatasi && h.durum === 409 ? h.govde.ayrinti as Partial<AraclaGonderimReddi> | null | undefined : null;
  return Array.isArray(a?.satirlar) ? { satirlar: a.satirlar, arac: a.arac ?? null } : null;
}
