// 5346: üretim lotunun malzeme kartı hangi lota basılır ve kaç adet yazar. Saf; veritabanı ve saat yok.
import type { HataliEtiketHali, IstasyonHataliParcasi } from '#paylasilan/sozlesme/stok.ts';
import type { HataliKaydiOzeti } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { hurdaLotuMu, karantinaLotuMu } from './uretim-lotu-kurallar.ts';

// Hatalı parçanın kâğıdı hatalı parça etiketidir; lotu (-H, eski -K ve -H1) malzeme kartı istemez. Rework lotu (-W) kartla yürür.
export const hataliParcaLotuMu = (lotNo: string | null): boolean => karantinaLotuMu(lotNo) || hurdaLotuMu(lotNo);
// Lot numarasının ardından okunur: "UL-2600001-H hatalı parça; ...".
export const KART_HATALI_LOT = 'hatalı parça; hatalı parça etiketini basın';
export const KART_KABUL_EDILDI = 'kabul edildi; parça lotuna döndü, o lotun kartını basın';
export const KART_STOK_YOK = 'için stok yok; adet bilinmiyor';
export const KART_PARCA_KALMADI = 'için kullanılabilir parça kalmadı; kalan malzeme karar bekleyen hatalı parçanın';

export const kartLotEngeli = (l: { uretimLotNo: string | null; kaliteKarari: string | null }): string | null =>
  (!hataliParcaLotuMu(l.uretimLotNo) ? null : l.kaliteKarari === 'kabul' || l.kaliteKarari === 'sartli_kabul' ? KART_KABUL_EDILDI : KART_HATALI_LOT);

export interface GirdiPayi { malzemeId: number; statuId: number | null; miktar: bigint }
// Planda aynı malzeme ve statü hem girdi hem taşınan olarak geçebilir; sayım ikisini mahsupla tek düşer: pay en büyüğüdür.
export function girdiKalemleri(pay: readonly GirdiPayi[]): GirdiPayi[] {
  const kalemler = new Map<string, GirdiPayi>();
  for (const k of pay) {
    const a = `${String(k.malzemeId)}|${String(k.statuId)}`;
    if ((kalemler.get(a)?.miktar ?? 0n) < k.miktar) kalemler.set(a, k);
  }
  return [...kalemler.values()];
}

export interface LotSatiri { malzemeId: number; statuId: number | null; konumId: number; miktar: bigint }
// Red stok yazmaz: parçanın girdisi lotta kalır. Öteki kararlar stoğu kendileri düzeltir ya da parçayı lota döndürür.
export const hataliPayiLottaMi = (karar: string | null): boolean => karar === null || karar === 'red';
// 5739: önceki operasyonu daha sayılmamış parçanın hurdası o operasyonun çıktısından eksiye yazılır; eksi açık durdukça parçanın malzemesi
// lotta görünür ama kullanılamaz. Payın o kadarı lottadır. acik: işin malzeme başına açık eksisi; kullanılan düşülür.
export function eksidekiPay(miktar: bigint, acik: Map<string, bigint>, anahtar: string): bigint {
  const kalan = acik.get(anahtar) ?? 0n, pay = kalan < miktar ? kalan : miktar;
  if (pay > 0n) acik.set(anahtar, kalan - pay);
  return pay;
}
// adet: payın kaç parçanın girdisi olduğu. geri: parça beklenen hâlinde yoksa sırayla aranacağı önceki hâller.
export interface HataliPayi extends GirdiPayi { konumId: number | null; adet: number; geri?: readonly (number | null)[] }
// 5348: önceki adımları sayılmamış hatalının girdisi stokta daha geridedir. Kalite kararı onu önce işlenmemiş malzemeden düşer; kart da aynı
// sırayı izler, yoksa karardan sonra sayı değişir. Malzeme de kalmadıysa parça en yakın sayılmış önceki adımdadır. Beklenen hâli henüz
// açılmamış parçanın payı planda yoktur, yolundan kurulur.
export function geridenAra(kalemler: readonly GirdiPayi[], yollar: readonly { malzemeId: number; miktar: bigint; haller: readonly (number | null)[] }[]): (GirdiPayi & { geri: (number | null)[] })[] {
  const sonuc = kalemler.map((k) => ({ ...k, geri: [] as (number | null)[] }));
  for (const y of yollar) {
    const sira = [...new Set([...y.haller.filter((h) => h === null), ...y.haller])];
    let kalem = sonuc.find((k) => k.malzemeId === y.malzemeId && k.statuId === (y.haller[0] ?? null)) ?? sonuc.find((k) => k.malzemeId === y.malzemeId && y.haller.includes(k.statuId));
    if (kalem === undefined && y.haller.length > 0) sonuc.push(kalem = { malzemeId: y.malzemeId, statuId: y.haller[0]!, miktar: y.miktar, geri: [] });
    if (kalem !== undefined) kalem.geri = sira.filter((h) => h !== kalem.statuId);
  }
  return sonuc;
}
// Hatalının girdisi sağlam lotun stoğundadır; kâğıttaki adede katılmaz. Pay önce hatalının bulunduğu istasyondaki satırdan düşer;
// satırlarda karşılığı olmayan pay düşülmez. Aranacağı yer en az olan pay önce düşer: ötekinin tek karşılığını almaz. Düşümden bir
// parçaya yetmeyen artık kalırsa (kesirli girdide yuvarlama) malzeme sayılmaz.
export const hataliPayiniDus = <S extends LotSatiri>(satirlar: readonly S[], paylar: readonly HataliPayi[]): S[] => {
  const { kalan } = hataliPayiDagit(satirlar, paylar);
  return satirlar.map((s, i) => ({ ...s, miktar: kalan[i]! })).filter((s) => s.miktar > 0n);
};
// kalan satırlarla aynı sıradadır; dusen hangi payın hangi satırdan ne kadar aldığıdır.
export function hataliPayiDagit<P extends HataliPayi>(satirlar: readonly LotSatiri[], paylar: readonly P[]): { kalan: bigint[]; dusen: { pay: P; satir: number; miktar: bigint }[] } {
  const kalan = satirlar.map((s) => s.miktar);
  const dusen: { pay: P; satir: number; miktar: bigint }[] = [];
  for (const p of [...paylar].sort((a, b) => (a.geri?.length ?? 0) - (b.geri?.length ?? 0))) {
    let borc = p.miktar;
    const adaylar = [p.statuId, ...p.geri ?? []].flatMap((statuId) => {
      const halde = satirlar.flatMap((s, i) => (s.malzemeId === p.malzemeId && s.statuId === statuId ? [i] : []));
      return [...halde.filter((i) => satirlar[i]!.konumId === p.konumId), ...halde.filter((i) => satirlar[i]!.konumId !== p.konumId)];
    });
    for (const i of adaylar) {
      const miktar = kalan[i]! < borc ? kalan[i]! : borc;
      if (miktar <= 0n) continue;
      kalan[i]! -= miktar;
      borc -= miktar;
      dusen.push({ pay: p, satir: i, miktar });
      if (kalan[i]! * BigInt(p.adet) < p.miktar) kalan[i] = 0n;
    }
  }
  return { kalan, dusen };
}
// Lotta işlenmemiş hammadde kaldıkça kart onu yazar; bitince lotun çıkan parçasıdır.
export const kartSatiri = <S extends LotSatiri>(satirlar: readonly S[], lotMalzemesi: number): S | undefined =>
  satirlar.find((s) => s.malzemeId === lotMalzemesi && s.statuId === null) ?? satirlar.find((s) => s.malzemeId === lotMalzemesi) ?? satirlar[0];

// D4: basılmış üretim etiketleri lotun kâğıdının yerine geçer mi. Etiketler tek çıkış adımınındır. yeniIslenen: ilk etiketten sonra o adımdan
// lota giren net miktar; islenmisFarki: aynı sürede lotun işlenmiş parçasındaki net değişim. Etiketten sonra hurda olan parça, sonradan
// sayılan etiketsiz parçaya yer açmasın: yeni parça girdiyse lottan çıkan işlenmiş parça da etiketlerin karşılaması gerekene katılır.
export interface EtiketKapsami { opNo: number; malzemeId: number; miktar: bigint; yeniIslenen: bigint; islenmisFarki: bigint }
export function etiketKarsiliyor(satirlar: readonly { malzemeId: number; opNo: number | null; miktar: bigint }[], e: EtiketKapsami): boolean {
  if (satirlar.length === 0 || satirlar.some((s) => s.malzemeId !== e.malzemeId || s.opNo === null || s.opNo < e.opNo)) return false;
  const cikan = e.yeniIslenen > 0n && e.yeniIslenen > e.islenmisFarki ? e.yeniIslenen - e.islenmisFarki : 0n;
  return e.miktar >= satirlar.reduce((t, s) => t + s.miktar, 0n) + cikan;
}

// 5346 D5: terminalde görünen hatalı parçalar. Kabul edilen parça hattına dönmüştür, etiketi beklemiyorsa listede yoktur. Etiketi bekleyen
// önce, sonra yeni önce.
export function istasyonHatalilari(
  kayitlar: readonly HataliKaydiOzeti[], adimIdler: ReadonlySet<number>, haller: ReadonlyMap<number, HataliEtiketHali>,
): IstasyonHataliParcasi[] {
  return kayitlar.flatMap((k): IstasyonHataliParcasi[] => {
    const etiket = haller.get(k.id) ?? null;
    if (!adimIdler.has(k.isEmri.id) || ((k.karar === 'kabul' || k.karar === 'sartli_kabul') && etiket !== 'bekliyor')) return [];
    return [{ id: k.id, lotNo: k.lot?.karantina ?? null, opNo: k.isEmri.opNo, adet: k.adet, neden: k.hurdaNedeni.ad, karar: k.karar, zaman: k.zaman, etiket, uretimEmri: { id: k.uretimEmri.id, emirNo: k.uretimEmri.emirNo }, yer: k.yer ?? null, sonraki: k.sonraki ?? null }];
  }).sort((a, b) => Number(b.etiket === 'bekliyor') - Number(a.etiket === 'bekliyor') || Date.parse(b.zaman) - Date.parse(a.zaman) || b.id - a.id);
}
// 5349: parça hâlâ istasyonda (payı ayrılmamış eski kayıt da). Ayrı lotu olmayan kaliteye teslim edilemez, sorulmaz.
export const teslimBekliyorMu = (h: IstasyonHataliParcasi): boolean => (h.karar === null || h.karar === 'red') && (h.yer?.durum === 'istasyonda' || h.yer?.durum === 'ayrilmadi');
