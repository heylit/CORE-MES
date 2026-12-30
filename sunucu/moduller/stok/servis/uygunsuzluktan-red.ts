import type { Db } from '#cekirdek/db.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import { kararinHareketiMi, LOT_REDDI, type LotPayi } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { EmirSerbesti, LotReddiKalani, LotReddiSatiri, ReddeCekilen } from '../sorgular/lot-reddi/sorgular.ts';
import { buYerin, duranHurda, geriVerilecekPaylar, kalkabilen, oteKaydinSaydigi, tutulanSatirlar } from '../tutulan-red-kurallar.ts';
import { kaliteDegistir } from './hareket.ts';
import { lotlarinRedPaylari, sahipleriyle, uygunsuzluktanCek } from './uygunsuzluk-karari.ts';
import { kapaliKaydinSaydigi } from './uygunsuzluk-tutar.ts';

// 5383: uygunsuzluk sürerken lot ya da numune reddedilir. Uygunsuzluk olmasa serbest duracak parça ondan çekilip reddin kırmızısı olur; kapanış onu
// bırakmaz. Karar bekleyen ve şartlı parçaya ret bugün de dokunmaz.

// Verilen yerde uygunsuzluğun tuttuğu serbest paylar; yoldaki teslime ayrılan kadarı çekilmez. "Hurda" gibi bırakmayan kararla kapanmış
// kaydın parçası zaten kırmızı kalır, redde sayılmaz: sayılsaydı ret onunla dolar, açık kayıttaki sağlam parça kapanışta serbest kalırdı. Satırlar
// kilitli olmalıdır.
export async function tutulanSerbest(db: Db, konumId: number, partiIdler: readonly number[]): Promise<LotPayi[]> {
  const sonuc: LotPayi[] = [];
  for (const [partiId, { paylar, satirlar, birakmayan }] of await lotlarinRedPaylari(db, partiIdler)) {
    const cekilir = paylar.filter((x) => x.tur === 'uygunsuzluk' && x.onceki === 'serbest' && x.konumId === konumId && !(x.sahip !== null && birakmayan?.has(x.sahip)));
    for (const s of satirlar.filter((x) => x.konumId === konumId)) {
      let kalan = s.kullanilabilir;
      for (const p of cekilir.filter((x) => x.statuId === s.statuId)) {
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
    malzemeId: g.malzemeId, konumId: pay.konumId, partiId: pay.partiId, statuId: pay.statuId, kaynak: 'serbest', hedef: 'red', miktar, uretimEmriId: g.uretimEmriId, aciklama: g.aciklama, azOnceKondu: true, izlenmeyen: miktar,
  });
}

// Lot reddi kalkınca da serbest kalmayacak parça ya reddedilirken bir uygunsuzluktan çekilmiştir (5383) ya da reddedilmişken kayda sayılmıştır (5565).
// birakilabilir: ikisi de düşülmüş satırlar. cekili: hâlâ açık uygunsuzluktan çekilmişler; ret kalkınca ona döner. hurda: "Hurda" gibi bırakmayan
// kararla kapanmış kaydın parçası var, kırmızı kalır. bekleyenLotlar: o açık kaydın kendisi bu lottan parça ayırmış; çekilmemiş gibi, lotun geri kalanının
// reddi de kalkmaz (malzemesi açık kayıtta olan ürünün lotu bunun dışındadır).
export type KalkanSatir = LotReddiKalani & { pay?: LotPayi };
// 5571: kapanmış hurda ret dışında da ayrılmış olabilir. İkisi tek listede durur, stoktan çıkan ondan bir kez düşer: ayrı düşülseydi aynı çıkış iki hurdayı da
// eksiltir, hurda serbest kalırdı. Taşınanın hurda olduğu bilinmez, düşülmez.
export async function uygunsuzlukTutanlar(db: Db, konumId: number, satirlar: readonly LotReddiSatiri[]): Promise<{ birakilabilir: KalkanSatir[]; cekili: KalkanSatir[]; hurda: boolean; bekleyenLotlar: ReadonlySet<number> }> {
  const partiler = [...new Set(satirlar.flatMap((s) => s.partiId ?? []))];
  const oku = async (l: Promise<ReddeCekilen[]>) => (await sahipleriyle(db, await l)).map((x) => ({ ...x, miktar: binde(x.miktar), hareketId: x.id }));
  const redHareketleri = partiler.length === 0 ? [] : await sahipleriyle(db, await sorgular.partilerinRedHareketleri(db, partiler));
  const kapanmisin = (giren: boolean) => redHareketleri.filter((h) => h.birakmaz && (giren
    ? h.hedefKonumId === konumId && h.hedefKalite === 'red'
    : h.kaynakKonumId === konumId && h.kaynakKalite === 'red' && h.hedefKonumId === konumId && h.hedefKalite !== 'red'))
    .flatMap((h) => (h.kaynakPartiId === null ? [] : [{ hareketId: h.id, partiId: h.kaynakPartiId, statuId: giren ? h.hedefStatuId : h.kaynakStatuId, miktar: binde(h.miktar) }]));
  const ayrilan = kapanmisin(true), alinan = kapanmisin(false);
  const cekilen = partiler.length === 0 ? [] : await oku(sorgular.reddeCekilenler(db, konumId, partiler, LOT_REDDI));
  const sayilan = (await kapaliKaydinSaydigi(db, partiler)).filter((x) => x.konumId === konumId).map((x) => ({ ...x, hareketId: x.sayildi }));
  const izlenen = ayrilan.length > 0 || cekilen.length > 0 || sayilan.length > 0;
  const donen = !izlenen ? [] : await oku(sorgular.uygunsuzlugaDonenler(db, konumId, partiler));
  const cikanlar = !izlenen ? [] : (await sorgular.kirmizidanCikanlar(db, konumId, partiler)).map((x) => ({ ...x, miktar: binde(x.miktar) }));
  const duran = !sayilan.some((x) => x.sahip !== null) ? [] : [...await lotlarinRedPaylari(db, partiler)].flatMap(([partiId, { paylar }]) =>
    paylar.flatMap((p) => (p.tur === 'uygunsuzluk' && p.sahip !== null && p.konumId === konumId ? [{ ...p, sahip: p.sahip, partiId }] : [])));
  const hurdalik = [...ayrilan, ...cekilen.filter((x) => x.birakmaz), ...sayilan.filter((x) => x.sahip === null), ...oteKaydinSaydigi(sayilan, cekilen.filter((x) => !x.acik && !x.birakmaz), donen, duran)];
  const acikten = cekilen.filter((x) => x.acik);
  const acikLotlar = [...new Set(acikten.map((x) => x.partiId))];
  const ayrilanlar = acikLotlar.length === 0 ? [] : redHareketleri.filter((h) => h.hedefKalite === 'red' && !kararinHareketiMi(h.aciklama));
  const bekleyenLotlar = new Set(ayrilanlar.flatMap((h) => { const lot = h.hedefPartiId ?? h.kaynakPartiId; return lot !== null && acikten.some((x) => x.partiId === lot && x.sahip === h.sahip) ? [lot] : []; }));
  const sonuc: Awaited<ReturnType<typeof uygunsuzlukTutanlar>> = { birakilabilir: [], cekili: [], hurda: false, bekleyenLotlar };
  for (const s of satirlar) {
    const yer = s.partiId === null ? null : { partiId: s.partiId, statuId: s.statuId }, satir = { malzemeId: s.malzemeId, partiId: s.partiId, statuId: s.statuId };
    const hurda = yer === null ? 0n : duranHurda(hurdalik, [...cikanlar.filter((x) => x.stoktan), ...alinan, ...donen.filter((x) => x.birakmaz)], yer);
    const kalan = yer === null ? kalkabilen(s, 0n, 0n) : kalkabilen(s, buYerin(ayrilan, yer) - buYerin(alinan, yer), hurda);
    const acik = yer === null ? 0n : duranHurda(acikten, [...cikanlar, ...donen.filter((x) => x.acik)], yer);
    const paylar = yer === null ? [] : geriVerilecekPaylar(acikten, donen.filter((x) => x.acik), yer, acik < kalan ? acik : kalan);
    const serbest = kalan - paylar.reduce((t, p) => t + p.miktar, 0n);
    if (hurda > 0n) sonuc.hurda = true;
    if (serbest > 0n) sonuc.birakilabilir.push({ ...satir, miktar: bindenMetin(serbest) });
    sonuc.cekili.push(...paylar.map((p) => ({ ...satir, miktar: bindenMetin(p.miktar), pay: { ...p, tur: 'uygunsuzluk' as const, onceki: 'serbest' as const, neden: null, konumId } })));
  }
  return sonuc;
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
