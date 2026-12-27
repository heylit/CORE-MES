import type { KmAyirmaKalani, KmAyrilamamaNedeni } from '#paylasilan/sozlesme/kalite-merkezi-ayirma.ts';

// 4877 D3c: sınır dışı ölçümde parça ayırma. Saf hesap; hangi parçanın bozuk olduğu bilinmez, aralığın tamamı kalite kararına kalır.
export interface AyirmaOlcumu { id: number; balonId: number; isEmriId: number | null; makineId: number | null; zaman: string; sonuc: 'uygun' | 'sinir-disi'; yanlisYazim: boolean }
// Uçlar dahildir; null: sınırsız.
export interface SupheliAralik { bas: string | null; son: string | null }
export interface SayimAni { zaman: string; adet: number }
export interface SayimSatiri extends SayimAni { makineId: number | null; refakatPartisiId: number | null; gecmis: boolean }

const an = (z: string): number => new Date(z).getTime();
const arti = (n: number): number => Math.max(0, n);

export const AYRILAMADI: Readonly<Record<KmAyrilamamaNedeni, string>> = {
  makine: 'Ölçümün makinesi bilinmiyor.', isEmri: 'Ölçümün iş emri bilinmiyor.', emirKapandi: 'Emrin kapanışı tamamlandı.', parcaYok: 'Ayrılabilir parça kalmadı.',
  hata: 'Ayırma sırasında hata oldu.',
};

// Aynı adımda, aynı makinede, aynı balonun tetikten önceki son ve sonraki ilk uygun ölçümünün arası. Önceki yoksa aralık ilk sayımdan başlar.
export function supheliAralik(olcumler: readonly AyirmaOlcumu[], tetik: AyirmaOlcumu): SupheliAralik {
  const sira = (a: AyirmaOlcumu, b: AyirmaOlcumu): number => an(a.zaman) - an(b.zaman) || a.id - b.id;
  const uygunlar = olcumler.filter((o) => o.sonuc === 'uygun' && !o.yanlisYazim && o.balonId === tetik.balonId && o.isEmriId === tetik.isEmriId && o.makineId === tetik.makineId).sort(sira);
  return { bas: uygunlar.findLast((o) => sira(o, tetik) < 0)?.zaman ?? null, son: uygunlar.find((o) => sira(o, tetik) > 0)?.zaman ?? null };
}

// Toplu sayımın hangi parçasının ölçümden önce çıktığı bilinmez: uçtaki satır bütünüyle içeridedir.
export const araliktaMi = (a: SupheliAralik, zaman: string): boolean => (a.bas === null || an(zaman) >= an(a.bas)) && (a.son === null || an(zaman) <= an(a.son));

export interface AyirmaAdaylari<S> { satirlar: S[]; gecmis: number; adimSaglami: number }
// Makinenin aralıktaki net sağlamı, en yeni sayımdan geriye; önce üretilen parça önce ilerler. `kararliSaglam`: aynı balon için ayrılıp kalitenin
// sağlam dediği parça, yeniden ayrılmaz. Lotun adayı lotun adımdaki sağlamını aşmaz: eksi düzeltme başka makineye ya da ana yazılmış olabilir.
// Geçmiş girişinin anı üretim anı değildir; aralık baştan başlıyorsa ayrılamayan parça olarak sayılır.
export function ayirmaAdaylari<S extends SayimSatiri>(sayimlar: readonly S[], makineId: number, aralik: SupheliAralik, kararliSaglam: readonly SayimAni[]): AyirmaAdaylari<S> {
  const anlara = (l: readonly SayimAni[]): Map<number, number> => l.reduce((m, s) => m.set(an(s.zaman), (m.get(an(s.zaman)) ?? 0) + s.adet), new Map<number, number>());
  const topla = (l: readonly SayimAni[]): number => l.reduce((t, s) => t + s.adet, 0);
  const denmis = anlara(kararliSaglam);
  const lotKalani = new Map<number | null, number>();
  for (const s of sayimlar) if (!s.gecmis) lotKalani.set(s.refakatPartisiId, (lotKalani.get(s.refakatPartisiId) ?? 0) + s.adet);
  const aralikta = sayimlar.filter((s) => !s.gecmis && s.makineId === makineId && araliktaMi(aralik, s.zaman));
  let kalan = arti([...anlara(aralikta)].reduce((t, [z, adet]) => t + adet - Math.min(arti(adet), denmis.get(z) ?? 0), 0));
  const satirlar: S[] = [];
  for (const s of aralikta.filter((x) => x.adet > 0).sort((a, b) => an(b.zaman) - an(a.zaman))) {
    const saglamDenmis = Math.min(s.adet, denmis.get(an(s.zaman)) ?? 0);
    denmis.set(an(s.zaman), (denmis.get(an(s.zaman)) ?? 0) - saglamDenmis);
    const lotta = lotKalani.get(s.refakatPartisiId) ?? 0;
    const adet = arti(Math.min(s.adet - saglamDenmis, kalan, lotta - saglamDenmis));
    kalan -= adet;
    lotKalani.set(s.refakatPartisiId, lotta - adet - saglamDenmis);
    if (adet > 0) satirlar.push({ ...s, adet });
  }
  return { satirlar, gecmis: aralik.bas === null ? arti(topla(sayimlar.filter((s) => s.gecmis))) : 0, adimSaglami: arti(topla(sayimlar)) };
}

export const lotToplamlari = (satirlar: readonly SayimSatiri[]): { refakatPartisiId: number | null; adet: number }[] =>
  [...satirlar.reduce((m, s) => m.set(s.refakatPartisiId, (m.get(s.refakatPartisiId) ?? 0) + s.adet), new Map<number | null, number>())]
    .map(([refakatPartisiId, adet]) => ({ refakatPartisiId, adet }));

// Stoğun lot başına verdiği adet kadar satır, adayların sırasıyla.
export function lotlaraGoreKes<S extends SayimSatiri>(satirlar: readonly S[], lotlar: readonly { refakatPartisiId: number | null; adet: number }[]): S[] {
  const kalan = new Map(lotlar.map((l) => [l.refakatPartisiId, l.adet]));
  return satirlar.flatMap((s) => {
    const adet = Math.min(s.adet, arti(kalan.get(s.refakatPartisiId) ?? 0));
    kalan.set(s.refakatPartisiId, (kalan.get(s.refakatPartisiId) ?? 0) - adet);
    return adet === 0 ? [] : [{ ...s, adet }];
  });
}

export interface AyirmaDurumu {
  aday: number; gecmis: number; ilerlememis: number; ayrilan: number;
  stok: { yolda: number; fasonda: number; numunede: number; sevkte: number; lotta: number };
}
// Ayrılamayan parça gizlenmez: ayrılan ve kalanların toplamı her zaman gerekendir.
export function ayirmaHesabi(d: AyirmaDurumu): { gereken: number; ayrilan: number; kalan: KmAyirmaKalani[] } {
  let acikta = d.aday - d.ayrilan;
  const yerler: [KmAyirmaKalani['yer'], number][] = [
    ['sonraki-adim', d.aday - Math.min(d.aday, arti(d.ilerlememis))], ['yolda', d.stok.yolda], ['fasonda', d.stok.fasonda], ['numunede', d.stok.numunede],
    ['sevkte', d.stok.sevkte], ['lotta', d.stok.lotta], ['bulunamadi', acikta],
  ];
  const kalan: KmAyirmaKalani[] = d.gecmis > 0 ? [{ yer: 'gecmis', adet: d.gecmis }] : [];
  for (const [yer, orada] of yerler) {
    const adet = Math.min(acikta, arti(orada));
    if (adet > 0) kalan.push({ yer, adet });
    acikta -= adet;
  }
  return { gereken: d.aday + d.gecmis, ayrilan: d.ayrilan, kalan };
}

// Ayrılanın kararı adetlidir ve açık kalanı aşamaz.
export function ayirmaKarariIhlali(acik: number, adet: number): string | null {
  if (!Number.isInteger(adet) || adet < 1) return 'Adet 1 ya da daha büyük tam sayı olmalı.';
  return adet > acik ? `Karar bekleyen ${String(acik)} adet var; ${String(adet)} adede karar verilemez.` : null;
}
