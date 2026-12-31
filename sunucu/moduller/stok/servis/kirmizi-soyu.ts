import type { Db } from '#cekirdek/db.ts';
import { uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { ayrilanHatali, hatalidanDonen, kaynagiAranir, lotDegistirme, type SayimHareketi, soyluRedler } from '../kirmizi-soyu-kurallar.ts';
import { binde } from '../kurallar.ts';
import type { RedHareketi, RedSonucu, RedYeri } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { bolunmeAltlari, kabulEdileniAyir } from './rezerve.ts';
import type { BirakilacakPay } from './uygunsuzluk-kapanisi.ts';

// 5398: kırmızı parçanın kaynağı yukarı doğru (hangi uygunsuz malzemeden yapıldı) ve aşağı doğru (uygunsuz lottan ne yapıldı) okunur.

export interface OkunanRedler { hareketler: readonly RedHareketi[]; birakmayan: ReadonlySet<string>; birakan: readonly string[] }

// oku: lotların kırmızı hareketleri, sahipleriyle. Kaynak lotlar basamak basamak okunur; sahipsiz kırmızı girişi olmayan lotta ek sorgu yoktur.
export async function soyluPaylar(
  db: Db, bakiyeler: ReadonlyMap<number, readonly (RedYeri & { miktar: bigint })[]>, oku: (partiIdler: readonly number[]) => Promise<OkunanRedler>,
): Promise<Map<number, RedSonucu>> {
  const lotlar = new Map<number, RedHareketi[]>();
  const birakmayan = new Set<string>();
  const sayimlar = new Map<number, SayimHareketi>();
  for (let yeni = [...bakiyeler.keys()]; yeni.length > 0;) {
    const okunan = await oku(yeni);
    for (const kimlik of okunan.birakmayan) birakmayan.add(kimlik);
    for (const partiId of yeni) lotlar.set(partiId, okunan.hareketler.filter((h) => h.kaynak?.partiId === partiId || h.hedef?.partiId === partiId));
    const aranan = yeni.flatMap((partiId) => lotlar.get(partiId)!.filter((h) => kaynagiAranir(h, partiId)));
    const ayrilanlar = yeni.flatMap((partiId) => lotlar.get(partiId)!.filter((h) => ayrilanHatali(h, partiId)));
    if (aranan.length === 0 && ayrilanlar.length === 0) break;
    const donenler = aranan.flatMap((h) => h.donenCikisId ?? []), degisenler = [...aranan.filter((h) => h.donenCikisId === null && (lotDegistirme(h) || hatalidanDonen(h))), ...ayrilanlar];
    const sayilanlar = aranan.filter((h) => h.donenCikisId === null && !lotDegistirme(h) && !hatalidanDonen(h)).map((h) => h.id);
    if (sayilanlar.length > 0) for (const s of await sorgular.sayimHareketleri(db, sayilanlar)) sayimlar.set(s.id, { ...s, miktar: binde(s.miktar) });
    const kaynaklar = [
      ...(donenler.length === 0 ? [] : (await sorgular.hareketPartileri(db, donenler)).values()), ...degisenler.map((h) => h.kaynak!.partiId),
      ...[...sayimlar.values()].filter((s) => !s.giren && s.kirmizi).map((s) => s.partiId),
    ];
    yeni = [...new Set(kaynaklar)].filter((p) => p !== null && !lotlar.has(p)) as number[];
  }
  const paylar = soyluRedler(new Map([...lotlar].map(([partiId, hareketler]) => [partiId, { hareketler, bakiyeler: bakiyeler.get(partiId) ?? [] }])), [...sayimlar.values()], birakmayan);
  return new Map([...bakiyeler.keys()].map((partiId) => [partiId, paylar.get(partiId)!]));
}

// Lotların kırmızı parçasından yapılmış ya da onu almış lotlar, kaç basamak olursa olsun; verilenler dönmez. Payın gerçekten o uygunsuzluğun olduğu
// lotlarinRedPaylari'ndan okunur.
export async function kirmizidanYapilanLotlar(db: Db, partiIdler: readonly number[]): Promise<number[]> {
  const bulunan = new Set(partiIdler);
  for (let yeni = [...bulunan]; yeni.length > 0;) {
    yeni = (await sorgular.kirmizidanGirenLotlar(db, yeni)).filter((p) => !bulunan.has(p));
    for (const p of yeni) bulunan.add(p);
  }
  return [...bulunan].filter((p) => !partiIdler.includes(p)).sort((a, b) => a - b);
}

// Lotların ürününü bekleyen işler. besledigi: lotu üreten işin beslediği iş. kilitlenecek: ürün ayrılabilecek işler; bölünmüşse kolları da.
export interface UrunuBekleyenler { besledigi: ReadonlyMap<number, number>; kilitlenecek: number[] }
export async function urunuBekleyenIsler(db: Db, partiIdler: readonly number[]): Promise<UrunuBekleyenler> {
  const ureten = new Map([...await sorgular.partilerinKaynagi(db, partiIdler)].flatMap(([partiId, k]) => (k.uretimEmriId === null ? [] : [[partiId, k.uretimEmriId] as const])));
  if (ureten.size === 0) return { besledigi: new Map(), kilitlenecek: [] };
  const ozetler = await uretimEmriOzetleri(db, [...ureten.values()]);
  const besledigi = new Map([...ureten].flatMap(([partiId, emir]) => { const ust = ozetler.get(emir)?.besledigiEmirId; return ust == null ? [] : [[partiId, ust] as const]; }));
  const kilitlenecek = new Set<number>();
  for (const ust of new Set(besledigi.values())) for (const e of await bolunmeAltlari(db, ust)) kilitlenecek.add(e);
  return { besledigi, kilitlenecek: [...kilitlenecek] };
}
// Uygunsuz malzemeden yapılmış ürün kırmızı girdiği için üst işe ayrılmamıştı: bırakılan serbest ürün şimdi ayrılır.
export async function birakilanUrunuAyir(db: Db, kisiId: number, { besledigi }: UrunuBekleyenler, birakilanlar: readonly Pick<BirakilacakPay, 'pay' | 'miktar'>[]): Promise<void> {
  const ayrilacak = birakilanlar.filter(({ pay }) => pay.turetilen !== undefined && pay.statuId === null && pay.hal === 'serbest' && besledigi.has(pay.partiId));
  for (const { pay, miktar } of ayrilacak.sort((a, b) => a.pay.malzemeId - b.pay.malzemeId)) await kabulEdileniAyir(db, kisiId, besledigi.get(pay.partiId)!, pay.malzemeId, miktar);
}
