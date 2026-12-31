import type { Db } from '#cekirdek/db.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import { kararinHareketiMi, LOT_REDDI, type LotPayi } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { EmirSerbesti, LotReddiKalani, LotReddiSatiri, ReddeCekilen } from '../sorgular/lot-reddi/sorgular.ts';
import { buYerin, duranHurda, geriVerilecekPaylar, kalkabilen, oteKaydinSaydigi, tutulanSatirlar } from '../tutulan-red-kurallar.ts';
import { kaliteDegistir } from './hareket.ts';
import { type TutanKaydi, tutmaHareketiniYaz } from './tutan.ts';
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

export async function tutulaniReddet(db: Db, kisiId: number, pay: LotPayi, miktar: bigint, g: { malzemeId: number; uretimEmriId: number | null; aciklama: string; tutan: TutanKaydi }): Promise<void> {
  await uygunsuzluktanCek(db, kisiId, g.malzemeId, pay, miktar, 'serbest', ` · ${g.aciklama}`);
  const hareketId = await kaliteDegistir(db, kisiId, {
    malzemeId: g.malzemeId, konumId: pay.konumId, partiId: pay.partiId, statuId: pay.statuId, kaynak: 'serbest', hedef: 'red', miktar, uretimEmriId: g.uretimEmriId, aciklama: g.aciklama, azOnceKondu: true, izlenmeyen: miktar,
  });
  await tutmaHareketiniYaz(db, { ...g.tutan, olay: 'tut', hareketId, kisiId });
}

// Lot reddi kalkınca da serbest kalmayacak parça ya reddedilirken bir uygunsuzluktan çekilmiştir (5383) ya da reddedilmişken kayda sayılmıştır (5565).
// birakilabilir: ikisi de düşülmüş satırlar. cekili: hâlâ açık uygunsuzluktan çekilmişler; ret kalkınca ona döner. hurda: "Hurda" gibi bırakmayan
// kararla kapanmış kaydın parçası var, kırmızı kalır. bekleyenLotlar: o açık kaydın kendisi bu lottan parça ayırmış; çekilmemiş gibi, lotun geri kalanının
// reddi de kalkmaz (malzemesi açık kayıtta olan ürünün lotu bunun dışındadır).
export type KalkanSatir = LotReddiKalani & { pay?: LotPayi };
// 5571: kapanmış hurda ret dışında da ayrılmış olabilir. İkisi tek listede durur, stoktan çıkan ondan bir kez düşer: ayrı düşülseydi aynı çıkış iki hurdayı da
// eksiltir, hurda serbest kalırdı. Taşınanın hurda olduğu bilinmez, düşülmez.
// 5573: aynı kökten bölünmüş lotların listeleri soyun ilk partisi adına toplanır, hesap bir kez yapılır. Numara değişimi çıkış değildir; hatalıya ayrılan da
// çıkmamıştır, kararını bekler. Kalkabilen, satırların kendi hurdasından ve başka nedenle kırmızısından artana sırayla yazılır.
// ureten (5572): sarf ettiği kırmızıdan havuzun ürününü yapan işler; o sarf çıkış değildir.
const HAVUZ = -1;
export async function uygunsuzlukTutanlar(db: Db, konumId: number, satirlar: readonly LotReddiSatiri[], ureten: readonly number[] = []): Promise<{ birakilabilir: KalkanSatir[]; cekili: KalkanSatir[]; hurda: boolean; bekleyenLotlar: ReadonlySet<number> }> {
  const soyu = new Map(satirlar.flatMap((s) => s.soyPartileri.map((p) => [p, s.soyPartileri[0]!] as const)));
  const partiler = [...soyu.keys()], soy = (partiId: number): number => soyu.get(partiId) ?? partiId;
  // Kabulle birlikte sayılmış lotta adımın girdisi ile çıktısı tek yerdir.
  const havuz = new Map(satirlar.flatMap((s) => (s.havuzYerleri ?? []).map((y) => [`${String(y.partiId)}:${String(y.statuId)}`, { partiId: soy(y.partiId), statuId: HAVUZ }] as const)));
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
  const cikanlar = !izlenen ? [] : (await sorgular.kirmizidanCikanlar(db, konumId, partiler)).filter((x) => !x.hataliya && !(x.sarfEden !== null && ureten.includes(x.sarfEden) && havuz.has(`${String(x.partiId)}:${String(x.statuId)}`)) && (x.hedefPartiId === null || soy(x.hedefPartiId) !== soy(x.partiId)))
    .map((x) => ({ ...x, miktar: binde(x.miktar) }));
  const duran = !sayilan.some((x) => x.sahip !== null) ? [] : [...await lotlarinRedPaylari(db, partiler)].flatMap(([partiId, { paylar }]) =>
    paylar.flatMap((p) => (p.tur === 'uygunsuzluk' && p.sahip !== null && p.konumId === konumId ? [{ ...p, sahip: p.sahip, partiId }] : [])));
  const acikten = cekilen.filter((x) => x.acik);
  const acikLotlar = [...new Set(acikten.map((x) => x.partiId))];
  const ayrilanlar = acikLotlar.length === 0 ? [] : redHareketleri.filter((h) => h.hedefKalite === 'red' && !kararinHareketiMi(h.aciklama));
  const bekleyenSoylar = new Set(ayrilanlar.flatMap((h) => { const lot = h.hedefPartiId ?? h.kaynakPartiId; return lot !== null && acikten.some((x) => soy(x.partiId) === soy(lot) && x.sahip === h.sahip) ? [soy(lot)] : []; }));
  type Yeri = { partiId: number; statuId: number | null };
  const adina = <T extends Yeri>(l: readonly T[], kim: (yer: Yeri) => Yeri): T[] => l.map((x) => ({ ...x, ...kim(x) }));
  const soyunYeri = (x: Yeri): Yeri => havuz.get(`${String(x.partiId)}:${String(x.statuId)}`) ?? { partiId: soy(x.partiId), statuId: x.statuId };
  // kim: hesabın adına yapıldığı yer; soyun toplamında ilk partisi ve statüsü, satırın kendisinde kendisi.
  const hesap = (kim: (yer: Yeri) => Yeri) => {
    const sayilanlar = adina(sayilan, kim), cekilenler = adina(cekilen, kim), donenler = adina(donen, kim), ayrilanHurda = adina(ayrilan, kim), alinanlar = adina(alinan, kim), cikan = adina(cikanlar, kim);
    const hurdalik = [...ayrilanHurda, ...cekilenler.filter((x) => x.birakmaz), ...sayilanlar.filter((x) => x.sahip === null),
      ...oteKaydinSaydigi(sayilanlar, cekilenler.filter((x) => !x.acik && !x.birakmaz), donenler, adina(duran, kim))];
    return (s: { reddin: string; duran: string; baska: string; baskaSiniri?: string | null }, yer: { partiId: number; statuId: number | null } | null) => {
      if (yer === null) return { hurda: 0n, kalan: kalkabilen(s, 0n, 0n), paylar: [] };
      const hurda = duranHurda(hurdalik, [...cikan.filter((x) => x.stoktan), ...alinanlar, ...donenler.filter((x) => x.birakmaz)], yer);
      const kalan = kalkabilen(s, buYerin(ayrilanHurda, yer) - buYerin(alinanlar, yer), hurda);
      const acik = duranHurda(cekilenler.filter((x) => x.acik), [...cikan, ...donenler.filter((x) => x.acik)], yer);
      return { hurda, kalan, paylar: geriVerilecekPaylar(cekilenler.filter((x) => x.acik), donenler.filter((x) => x.acik), yer, acik < kalan ? acik : kalan) };
    };
  };
  const soyunHesabi = hesap(soyunYeri), satirinHesabi = hesap(({ partiId, statuId }) => ({ partiId, statuId }));
  const sonuc: Awaited<ReturnType<typeof uygunsuzlukTutanlar>> = { birakilabilir: [], cekili: [], hurda: false, bekleyenLotlar: new Set(partiler.filter((p) => bekleyenSoylar.has(soy(p)))) };
  const gruplar = new Map<string, LotReddiSatiri[]>();
  for (const s of satirlar) {
    const anahtar = [...(s.havuzYerleri === null ? [s.malzemeId, s.statuId] : ['havuz']), s.partiId === null ? null : soy(s.partiId)].join(':');
    gruplar.set(anahtar, [...gruplar.get(anahtar) ?? [], s]);
  }
  for (const grup of gruplar.values()) {
    const ilk = grup[0]!, { hurda, kalan, paylar } = soyunHesabi(ilk, ilk.partiId === null ? null : soyunYeri({ partiId: ilk.partiId, statuId: ilk.statuId }));
    if (hurda > 0n) sonuc.hurda = true;
    const yerler = grup.map((s) => ({ s, bos: grup.length === 1 ? kalan : satirinHesabi({ reddin: s.satirDurani, duran: s.satirDurani, baska: s.satirBaskasi }, s.partiId === null ? null : { partiId: s.partiId, statuId: s.statuId }).kalan }));
    const yaz = (miktar: bigint, ekle: (satir: Omit<LotReddiKalani, 'miktar'>, m: bigint) => void): void => {
      let artan = miktar;
      for (const y of yerler) {
        const m = y.bos < artan ? y.bos : artan;
        if (m <= 0n) continue;
        y.bos -= m;
        artan -= m;
        ekle({ malzemeId: y.s.malzemeId, partiId: y.s.partiId, statuId: y.s.statuId }, m);
      }
    };
    yaz(kalan - paylar.reduce((t, p) => t + p.miktar, 0n), (satir, m) => sonuc.birakilabilir.push({ ...satir, miktar: bindenMetin(m) }));
    for (const p of paylar) {
      yaz(p.miktar, (satir, m) => sonuc.cekili.push({ ...satir, miktar: bindenMetin(m), pay: { ...p, partiId: satir.partiId!, statuId: satir.statuId, miktar: m, tur: 'uygunsuzluk', onceki: 'serbest', neden: null, konumId } }));
    }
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
