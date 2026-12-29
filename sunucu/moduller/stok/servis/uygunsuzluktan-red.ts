import type { Db } from '#cekirdek/db.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import { LOT_REDDI, type LotPayi } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { EmirSerbesti, LotReddiKalani } from '../sorgular/lot-reddi/sorgular.ts';
import { duranHurda, tutulanSatirlar } from '../tutulan-red-kurallar.ts';
import { kaliteDegistir } from './hareket.ts';
import { lotlarinRedPaylari, tutulanlari, uygunsuzluktanCek } from './uygunsuzluk-karari.ts';
import { kapaliKaydinSaydigi } from './uygunsuzluk-tutar.ts';

// 5383: uygunsuzluk sürerken lot ya da numune reddedilir. Uygunsuzluk olmasa serbest duracak parça ondan çekilip reddin kırmızısı olur; kapanış onu
// bırakmaz. Karar bekleyen ve şartlı parçaya ret bugün de dokunmaz.

// Verilen yerde uygunsuzluğun tuttuğu serbest paylar; yoldaki teslime ayrılan kadarı çekilmez. Satırlar kilitli olmalıdır.
export async function tutulanSerbest(db: Db, konumId: number, partiIdler: readonly number[]): Promise<LotPayi[]> {
  const sonuc: LotPayi[] = [];
  for (const [partiId, { paylar, satirlar }] of await lotlarinRedPaylari(db, partiIdler)) {
    for (const s of satirlar.filter((x) => x.konumId === konumId)) {
      let kalan = s.kullanilabilir;
      for (const p of paylar.filter((x) => x.tur === 'uygunsuzluk' && x.onceki === 'serbest' && x.konumId === konumId && x.statuId === s.statuId)) {
        const miktar = p.miktar < kalan ? p.miktar : kalan;
        if (miktar <= 0n) continue;
        sonuc.push({ ...p, partiId, miktar });
        kalan -= miktar;
      }
    }
  }
  return sonuc;
}
// Emirlerin konumda uygunsuzluğun tuttuğu serbest parçası; lot reddinin satırları biçiminde. serbestler: aynı anda okunan serbest satırlar.
export type TutulanSatir = EmirSerbesti & { pay: LotPayi };
export const emrinTutulani = async (db: Db, konumId: number, kirmizilar: readonly sorgular.EmirKirmizisi[], emirler: readonly number[], serbestler: readonly EmirSerbesti[]): Promise<TutulanSatir[]> =>
  (kirmizilar.length === 0 ? [] : tutulanSatirlar(kirmizilar, await tutulanSerbest(db, konumId, [...new Set(kirmizilar.map((k) => k.partiId))]), emirler, serbestler));

export async function tutulaniReddet(db: Db, kisiId: number, pay: LotPayi, miktar: bigint, g: { malzemeId: number; uretimEmriId: number | null; aciklama: string }): Promise<void> {
  await uygunsuzluktanCek(db, kisiId, g.malzemeId, pay, miktar, 'serbest', ` · ${g.aciklama}`);
  await kaliteDegistir(db, kisiId, {
    malzemeId: g.malzemeId, konumId: pay.konumId, partiId: pay.partiId, statuId: pay.statuId, kaynak: 'serbest', hedef: 'red', miktar, uretimEmriId: g.uretimEmriId, aciklama: g.aciklama, azOnceKondu: true,
  });
}

// Lot reddi kalkınca da serbest kalmayacak parça ya reddedilirken bir uygunsuzluktan çekilmiştir (5383) ya da reddedilmişken kayda sayılmıştır (5565).
// birakilabilir: "Hurda" gibi bırakmayan kararla kapanmış kaydın parçası düşülmüş satırlar. acik: parçası hâlâ açık bir kayıttan çekilmiş lotlar.
export async function uygunsuzlukTutanlar(db: Db, konumId: number, satirlar: readonly LotReddiKalani[]): Promise<{ birakilabilir: LotReddiKalani[]; acik: ReadonlySet<number> }> {
  const partiler = [...new Set(satirlar.flatMap((s) => s.partiId ?? []))], hepsi = { birakilabilir: [...satirlar], acik: new Set<number>() };
  if (partiler.length === 0) return hepsi;
  const cekilen = (await tutulanlari(db, await sorgular.reddeCekilenler(db, konumId, partiler, LOT_REDDI))).map((x) => ({ ...x, miktar: binde(x.miktar), hareketId: x.id }));
  const sayilan = (await kapaliKaydinSaydigi(db, partiler)).filter((x) => x.konumId === konumId).map((x) => ({ ...x, hareketId: x.kapandi, acik: false }));
  if (cekilen.length === 0 && sayilan.length === 0) return hepsi;
  const cikanlar = (await sorgular.kirmizidanCikanlar(db, konumId, partiler)).map((x) => ({ ...x, miktar: binde(x.miktar) }));
  const duran = (s: LotReddiKalani, acik: boolean): bigint => (s.partiId === null ? 0n : duranHurda([...cekilen, ...sayilan].filter((x) => x.acik === acik), cikanlar, { partiId: s.partiId, statuId: s.statuId }));
  return {
    birakilabilir: satirlar.flatMap((s) => { const kalan = binde(s.miktar) - duran(s, false); return kalan > 0n ? [{ ...s, miktar: bindenMetin(kalan) }] : []; }),
    acik: new Set(satirlar.flatMap((s) => (duran(s, true) > 0n ? s.partiId! : []))),
  };
}

// Numunenin teslim edildiği yerde, uygunsuzluğun tuttuğu parçasından en çok `eksik` kadarı reddedilir. Döner: reddedilen.
export async function numuneyiUygunsuzluktanReddet(
  db: Db, kisiId: number, t: { partiId: number | null; hedefKonumId: number; statuId: number | null; uretimEmriId: number | null }, eksik: bigint, ret: Parameters<typeof tutulaniReddet>[4],
): Promise<bigint> {
  let kalan = eksik;
  if (t.partiId === null || kalan <= 0n) return 0n;
  for (const p of await tutulanSerbest(db, t.hedefKonumId, [t.partiId])) {
    if (p.statuId !== t.statuId || (p.uretimEmriId !== null && p.uretimEmriId !== t.uretimEmriId)) continue;
    const m = p.miktar < kalan ? p.miktar : kalan;
    if (m <= 0n) continue;
    await tutulaniReddet(db, kisiId, p, m, ret);
    kalan -= m;
  }
  return eksik - kalan;
}
