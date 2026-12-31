import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { STOK_ISLEMLERI } from '#paylasilan/islemler/stok.ts';
import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import { esdegerGruplari, malzemeOzetleri } from '../malzemeler/disari.ts';
import { revizyonlarinOperasyonKimlikleri, revizyonParalelOplari, urunAgaci, yururluktekiRevizyonId } from '../rota/disari.ts';
import { malzemeGelisTarihleri } from '../satin-alma/disari.ts';
import { type ArtanParca, artanIhtiyacParcalari, artanlarinIsleri, artanlarinYeri, emirlerinSerbestHareketleri, fasonGkkDurumu, girisKontroluBekleyenleri, ihtiyacaVerilen, islerinDisaridakiMalzemesi, malzemeStokDurumlari, musteriArzlari, sahipsizLotHalleri, serbestRevizyonlari, uretimlerinSahipleri, yururlukteParcaRevizyonlari } from '../stok/disari.ts';
import { acikEmirCiktilari, acikEmirlerVeUstler, emirAdimlari, emirlerinMalzemeIhtiyaci, emirlerinMusterileri, isEmriPlanBilgileri, uretimEmriOzeti, uretimEmriOzetleri } from '../uretim-emirleri/disari.ts';
import { acilacakUrunler, agacLotAdaylari, agacLotKayitlari, dagitimCiktisi, emirlerinParalelOplari, lotAtamalari, lotluAgacYapraklari, lotMrpEngeli, mrpSatirlari, revizyonluSerbest, revizyonluTurMu, sonBitisler, uretimArzlari, ustKayitIhtiyaclari, type AgacDugumuOzeti, type AgacLotlari, type AgacLotu, type CiktiSatiri, type HazirLot, type LotAdayEmri, type MrpGirdisi, type MrpSatiri, type SahipsizLot, type SerbestRevizyonOzeti } from './mrp-kurallar.ts';
import { yerlesimler } from './sorgular.ts';
import type { MusteriArziGirdisi } from './musteri-arzi-kurallar.ts';

// Stok ve satın almanın kendi okuma uçlarındaki işlemler (stok/uclar.ts OKUMA, satin-alma/uclar.ts).
export const STOK_OKUR: readonly Islem[] = ['sayfa.stok', ...STOK_ISLEMLERI];
const SATIN_ALMA_OKUR: readonly Islem[] = ['satin-alma.oku', 'satin-alma.yaz'];
const birini = (k: Kullanici, l: readonly Islem[]) => l.some((i) => islemVarMi(k, i));

// 4498 D1: açık emirlerin kalan çıktısı arzdır; günü canlı plandaki son adımın bitişidir (bölünmüş adımda en geç parça).
export async function uretimArzlariOku(db: Db, malzemeNolar: readonly number[], yerler: readonly { isEmriId: number; bitis: Date }[]) {
  const satirlar: CiktiSatiri[] = [];
  const ciktilar = await acikEmirCiktilari(db, malzemeNolar);
  const emirler = ciktilar.flatMap((x) => (x.fason === null ? [] : [...x.fason.uyeler, ...(x.fason.dagitim?.uyeler ?? []).map((u) => u.id)]));
  const hareketler = await emirlerinSerbestHareketleri(db, emirler, malzemeNolar);
  const dagitimlar = new Map<number, number>();
  for (const { fason, ...x } of ciktilar) {
    if (fason === null) { satirlar.push({ ...x, fason }); continue; }
    const { isEmriId, uyeler, dagitim, ...f } = fason;
    const kendi = hareketler.filter((h) => h.malzemeId === x.malzemeNo);
    const gkk = isEmriId === null || f.donenSaglam === 0 ? null : await fasonGkkDurumu(db, isEmriId);
    const red = Math.min(gkk?.redAdet ?? 0, f.donenSaglam);
    satirlar.push({ ...x, fason: { ...f, kayip: f.kayip + red, donenSaglam: f.donenSaglam - red, kararBekleyen: gkk?.bekleyenAdet ?? 0, serbest: kendi.reduce((t, h) => (uyeler.includes(h.emirId) ? t + h.net : t), 0), dagitim: dagitim?.kok ?? null } });
    if (dagitim !== null) dagitimlar.set(dagitim.kok, dagitimCiktisi(dagitim.uyeler, new Map(kendi.map((h) => [h.emirId, h]))));
  }
  return uretimArzlari(satirlar, sonBitisler(yerler), dagitimlar);
}

// 1542 a: açılacak ürünün ağacı bu miktarla okunur, birim başına yaprak miktarına çevrilir. 4498 D1: ara yarı mamulün açık emri
// (doğrudan ihtiyaç değilse; doğrudansa arzı doğrudan netlemede düşer) karşıladığı payı aşağı açtırmaz (lotluAgacYapraklari).
// 4620 D7d2b (9 a): ağaçta da sahipsiz lot düşer (açılan ürün ve ara YM düğümü); lot kalanı ağaçlar arasında paylaşılır (arzKalan gibi).
export async function lotluAgaclar(
  db: Db, acilacak: ReadonlyMap<number, number>, dogrudan: ReadonlySet<number>, yerler: readonly { isEmriId: number; bitis: Date }[],
  lotlar: readonly AgacLotu[],
): Promise<{ agaclar: Map<number, Map<number, number>>; agacLotlari: Map<number, AgacLotlari> }> {
  const agaclar = new Map<number, { miktar: number; revizyonId: number | null; dugumler: AgacDugumuOzeti[] }>();
  // Risk D7d2b 1: ağaçlar ürün no sırasıyla açılır; arz ve lot kalanı bu sırayla paylaşılır (belirli sıra).
  for (const [urun, miktar] of [...acilacak].sort((a, b) => a[0] - b[0])) {
    const a = await urunAgaci(db, urun, miktar);
    if (a === null) continue;
    agaclar.set(urun, {
      miktar, revizyonId: lotlar.length === 0 ? null : await yururluktekiRevizyonId(db, urun),
      dugumler: a.dugumler.map((d) => ({
        ust: d.ust, malzemeId: d.malzeme.id, toplamMiktar: Number(d.toplamMiktar), acilir: d.revizyon !== null, opNo: d.opNo, revizyonId: d.revizyon?.id ?? null,
      })),
    });
  }
  const ara = [...new Set([...agaclar.values()].flatMap((x) => x.dugumler.filter((d) => d.acilir).map((d) => d.malzemeId)))].filter((no) => !dogrudan.has(no));
  const arzKalan = new Map<number, number>();
  for (const [no, l] of await uretimArzlariOku(db, ara, yerler)) arzKalan.set(no, l.reduce((t, x) => t + x.miktar, 0));
  const lotKalan = new Map(lotlar.map((l) => [l.id, l.adet]));
  const yururlukteRev = lotlar.length === 0 ? new Map<number, string>()
    : await yururlukteParcaRevizyonlari(db, [...new Set(lotlar.flatMap((l) => (l.urunMalzemeNo === null ? [] : [l.urunMalzemeNo])))]);
  const sonuc = new Map<number, Map<number, number>>();
  const agacLotlari = new Map<number, AgacLotlari>();
  for (const [urun, x] of agaclar) {
    const r = lotluAgacYapraklari(x.dugumler, arzKalan, lotlar.length === 0 ? undefined
      : { lotlar, lotKalan, yururlukteRev, kok: { malzemeId: urun, revizyonId: x.revizyonId, miktar: x.miktar } });
    sonuc.set(urun, new Map([...r.yapraklar].map(([no, m]) => [no, m / x.miktar])));
    if (r.kullanimlar.length > 0) agacLotlari.set(urun, agacLotKayitlari(r.kullanimlar));
  }
  return { agaclar: sonuc, agacLotlari };
}

// 4620 D7d2a (9 a), 5647: sahipsiz üretim lotu (kapalı emirden kalan ara lot) aynı ürün ve mamul revizyonundaki, lotun parçasını bekleyen açık emre
// atanır (vermenin kuralı: artanlarinIsleri); lotun geçtiği adımların hammaddesi o emrin brütünden düşer. Liste stok okumasıdır: stok görmeyene düşüm yok (brüt bugünkü gibi).
// Risk 3: tek kaynak sahipsizLotHalleri; bağlı (rezerveli) lot listede yoktur, emrin zincirinde sayılır.
// 4985: lotsuz ya da satın alma lotundaki artan parça da lot gibi düşer; başka işe geçişi Planlama onayı bekler.
// Risk 3: sahipsiz lot listesi MRP turunda bir kez okunur; emre atama (D7d2a) ve ağaç (D7d2b) aynı listeyi görür.
export async function sahipsizLotlariOku(db: Db, stokGorunur: boolean): Promise<(SahipsizLot & { parca: ArtanParca })[]> {
  if (!stokGorunur) return [];
  const lotlar = [...(await sahipsizLotHalleri(db)).map((l) => ({ ...l, numarali: true })), ...(await artanIhtiyacParcalari(db)).map((l) => ({ ...l, numarali: false }))];
  if (lotlar.length === 0) return [];
  // 5151: dallı rotada lotun geçtiği adımlar op numarasından çıkmaz. Rota revizyonuna ve lotun kendi emrine bakılır (kopyası düzenlenmiş olabilir).
  // 5647: numara işte ve rotada ayrı olabilir; parçanın rotadaki numarası operasyonun kimliğiyle bulunur.
  const yerler = await artanlarinYeri(db, lotlar), revizyonIdler = [...new Set([...yerler.values()].map((y) => y.revizyonId))];
  const rotada = await revizyonParalelOplari(db, revizyonIdler), operasyonlar = await revizyonlarinOperasyonKimlikleri(db, revizyonIdler);
  const rotadakiOp = (l: (typeof lotlar)[number]): number | null => {
    const y = yerler.get(l.id);
    return y === undefined || y.operasyonId === null ? l.sonOpNo : [...operasyonlar.get(y.revizyonId) ?? []].find(([, id]) => id === y.operasyonId)?.[0] ?? null;
  };
  const sahipler = await uretimlerinSahipleri(db, lotlar.map((l) => l.uretimEmriId));
  const emirde = emirlerinParalelOplari(await emirAdimlari(db, lotlar.map((l) => l.uretimEmriId)));
  return lotlar.map((l) => ({
    dalda: l.sonOpNo !== null && (emirde.get(l.uretimEmriId)?.has(l.sonOpNo) === true || rotada.get(yerler.get(l.id)?.revizyonId ?? -1)?.has(rotadakiOp(l) ?? -1) === true),
    id: l.id, lotNo: l.lotNo, urunMalzemeNo: l.urunMalzemeNo, rotaRevizyonuId: yerler.get(l.id)?.revizyonId ?? null, rotadakiOpNo: rotadakiOp(l), mamulRevizyonu: l.mamulRevizyonu, parca: l,
    sonOpNo: l.sonOpNo, belirsiz: l.belirsiz, adet: l.adet, kalite: l.kalite, engel: lotMrpEngeli(l.engel, l.statulu),
    ...(sahipler.has(l.uretimEmriId) ? { sahipler: [...sahipler.get(l.uretimEmriId)!] } : {}),
  }));
}
// 5459: müşterinin malı yalnız tek müşterisi olan işe verilir.
const tekMusteriler = async (db: Db, emirIdler: readonly number[]): Promise<Map<number, number>> =>
  new Map([...await emirlerinMusterileri(db, emirIdler)].flatMap(([id, l]) => (l.length === 1 ? [[id, l[0]!] as const] : [])));
// Kartların stoğundan müşterilerin payı ve işlerin müşterisi; müşteri lotu yoksa işler okunmaz.
export async function musteriArziGirdisi(db: Db, arzlar: MusteriArziGirdisi['arzlar'], emirIdler: readonly number[]): Promise<{ musteriArzi?: MusteriArziGirdisi }> {
  return arzlar.length === 0 ? {} : { musteriArzi: { arzlar, musteriler: await tekMusteriler(db, emirIdler) } };
}
export async function hazirLotlariOku(db: Db, emirIdler: readonly number[], lotlar: readonly (SahipsizLot & { parca: ArtanParca })[]): Promise<HazirLot[]> {
  if (lotlar.length === 0) return [];
  const urunler = new Set(lotlar.map((l) => l.urunMalzemeNo));
  const adaylar: LotAdayEmri[] = [];
  const musteriler = lotlar.some((l) => (l.sahipler ?? []).length > 0) ? await tekMusteriler(db, emirIdler) : new Map<number, number>();
  for (const e of (await uretimEmriOzetleri(db, emirIdler)).values()) {
    if (e.malzemeNo === null || !urunler.has(e.malzemeNo)) continue;
    adaylar.push({
      id: e.id, no: e.emirNo, malzemeNo: e.malzemeNo, adet: e.adet, teslim: e.teslim,
      parcaRevizyonu: e.parcaRevizyonKodu, ustKayit: e.ustKayit, musteri: musteriler.get(e.id) ?? null,
    });
  }
  return lotAtamalari(lotlar, adaylar, await artanlarinIsleri(db, lotlar.map((l) => l.parca), adaylar.map((e) => e.id)));
}

// 4620 D7d1 (8 a, Risk 3): mamul ve yarı mamulün sayılan serbesti ve dışarıdaki malzemesi tek yerde yürürlükteki revizyona göre ayarlanır;
// MRP raporu ve satın almanın plan ihtiyacı (5151) aynı sayıyı görür. Türü verilmeyen kartta revizyon ayrılmaz. girisBekleyen: girişte karar
// bekleyen de alınmış sayılır (4890; yalnız plan ihtiyacı). Yetki denetlemez.
export async function revizyonluStoklar(db: Db, nolar: number[], turler: ReadonlyMap<number, { tur: string | null }>, girisBekleyen: boolean) {
  const durumlar = await malzemeStokDurumlari(db, nolar);
  const revizyonlu = new Set(nolar.filter((no) => revizyonluTurMu(turler.get(no)?.tur)));
  const kirilim = await serbestRevizyonlari(db, [...revizyonlu].filter((no) => durumlar.has(no)));
  // Serbesti olan kartın yürürlükteki revizyonu kırılımda okundu; yalnız serbesti hiç olmayan için ayrıca sorulur.
  const yururlukte = async (idler: readonly number[]) => new Map([...kirilim].flatMap(([no, r]) => (r.yururlukte === null ? [] : [[no, r.yururlukte] as const]))
    .concat([...await yururlukteParcaRevizyonlari(db, idler.filter((no) => revizyonlu.has(no) && !kirilim.has(no)))]));
  const disarida = await islerinDisaridakiMalzemesi(db, nolar, { yururlukte, kabuldeBekleyenHaric: girisBekleyen });
  const bekleyen = girisBekleyen ? await girisKontroluBekleyenleri(db, nolar, yururlukte) : new Map<number, string>();
  const musteriArzi = (await musteriArzlari(db, nolar, { yururlukte, kabuldeBekleyenHaric: girisBekleyen }))
    .map((x) => ({ malzemeId: x.malzemeId, firmaId: x.firmaId, miktar: Number(x.serbest) + Number(x.disarida) + (girisBekleyen ? Number(x.bekleyen) : 0) })).filter((x) => x.miktar > 0);
  const revizyonlar = new Map<number, SerbestRevizyonOzeti>();
  const stoklar = new Map([...durumlar].map(([no, x]) => {
    const r = revizyonluSerbest(turler.get(no)?.tur, x.serbest, kirilim.get(no));
    if (r.revizyon !== null) revizyonlar.set(no, r.revizyon);
    return [no, { ...x, serbest: r.serbest }] as const;
  }));
  return { stoklar, revizyonlar, disarida, bekleyen, musteriArzi };
}

export interface MalzemeIhtiyaci {
  stokGorunur: boolean; satinAlmaGorunur: boolean; urunsuzEmir: number;
  satirlar: (Pick<MrpSatiri, 'brut' | 'serbest' | 'disarida' | 'acikSiparis' | 'net' | 'emniyetPayi' | 'eksikTarihi'>
    & { isler: { emirId: number; emirNo: string; gun: string | null; miktar: number; acilanKod: string | null }[] })[];
}

// 1472 M1 (1522 a): açık emirlerin malzeme ihtiyacı, brüt ve net; yalnız okur, patlatma kaydı yazmaz (ürün ağacı bellekte açılır).
// 1545 a: stok (serbest, kritik seviye) ve açık satın alma okuyanın kendi yetkisiyle okunur; göremeyene o alanlar ve net boş gelir.
// Görünmeyen stok açılımda yok sayılır (yarı mamul tamamı üretilecek gibi açılır), görünmeyen sipariş düşülmez.
async function mrpHesabi(db: Db, kullanici: Kullanici) {
  const stokGorunur = birini(kullanici, STOK_OKUR);
  const satinAlmaGorunur = birini(kullanici, SATIN_ALMA_OKUR);
  const { emirler, ustler } = await acikEmirlerVeUstler(db);
  const okunan = [...emirler, ...ustler].map((e) => e.id);
  const sarflar = await ihtiyacaVerilen(db, okunan);
  const ihtiyaclar = ustKayitIhtiyaclari(await emirlerinMalzemeIhtiyaci(db, okunan), await emirAdimlari(db, ustler.map((e) => e.id)), ustler.map((e) => e.id), sarflar);
  const yerler = (await yerlesimler(db, null)).filter((y) => y.isEmriId >= 0);
  const bilgi = await isEmriPlanBilgileri(db, yerler.map((y) => y.isEmriId));
  const ustNolar = new Set(ustler.map((e) => e.id));
  const baslangiclar = new Map<string, number>();
  for (const y of yerler) {
    const b = bilgi.get(y.isEmriId);
    if (!b || ustNolar.has(b.uretimEmriId)) continue;
    const k = `${b.uretimEmriId}:${b.opNo}`;
    baslangiclar.set(k, Math.min(baslangiclar.get(k) ?? Infinity, y.baslangic.getTime()));
  }
  const dogrudan = [...new Set([...ihtiyaclar.values()].flatMap((l) => (l ?? []).map((m) => m.malzemeNo)))];
  const kartlar = await malzemeOzetleri(db, dogrudan);
  const sahipsiz = await sahipsizLotlariOku(db, stokGorunur);
  const temel: Omit<MrpGirdisi, 'agaclar' | 'serbest' | 'disarida' | 'kritik' | 'gelisler'> = {
    // Üst kaydın günü yoktur: stok önce günü belli işe gider.
    emirler: [...emirler.map((e) => ({ id: e.id, no: e.emirNo, baslama: e.baslama === null ? null : Date.parse(e.baslama) })), ...ustler.map((e) => ({ id: e.id, no: e.emirNo, baslama: null }))],
    ihtiyaclar, sarflar, baslangiclar, kartlar,
    uretimArzlari: await uretimArzlariOku(db, dogrudan, yerler),
    hazirLotlar: await hazirLotlariOku(db, emirler.map((e) => e.id), sahipsiz),
  };
  const revizyonlar = new Map<number, SerbestRevizyonOzeti>();
  const disarida = new Map<number, string>();
  const arzlar: MusteriArziGirdisi['arzlar'][number][] = [];
  const stokOku = async (nolar: number[], turler: ReadonlyMap<number, { tur: string | null }> = new Map()) => {
    if (!stokGorunur) return new Map<number, { serbest: string; kritikSeviye: string | null }>();
    const o = await revizyonluStoklar(db, nolar, turler, false);
    for (const [no, m] of o.disarida) disarida.set(no, m);
    for (const [no, r] of o.revizyonlar) revizyonlar.set(no, r);
    arzlar.push(...o.musteriArzi);
    return o.stoklar;
  };
  const gelisOku = async (nolar: number[]) => new Map([...(await malzemeGelisTarihleri(db, nolar))].map(([no, l]) => [no, l.map((x) => ({ tarih: x.tarih, miktar: x.miktar }))]));
  const stoklar = new Map(await stokOku(dogrudan, kartlar));
  const gelisler = satinAlmaGorunur ? await gelisOku(dogrudan) : null;
  const serbestler = () => new Map([...stoklar].map(([no, x]) => [no, x.serbest]));
  const musteriArzi = () => musteriArziGirdisi(db, arzlar, okunan);
  const ilk = { ...temel, serbest: serbestler(), disarida, kritik: new Map(), gelisler, ...await musteriArzi() };

  const { agaclar, agacLotlari } = await lotluAgaclar(db, acilacakUrunler(ilk), new Set(kartlar.keys()), yerler, agacLotAdaylari(sahipsiz, temel.hazirLotlar ?? []));
  const alt = [...new Set([...agaclar.values()].flatMap((m) => [...m.keys()]))].filter((no) => !kartlar.has(no));
  const altKartlar = await malzemeOzetleri(db, alt);
  const tumKartlar = new Map([...kartlar, ...altKartlar]);
  for (const [no, x] of await stokOku(alt, altKartlar)) stoklar.set(no, x);
  if (gelisler !== null) for (const [no, x] of await gelisOku(alt)) gelisler.set(no, x);
  // 3463-1b: eşdeğer grubun stoğu birlikte sayılır (stok görünmeyende stok yok sayıldığı için grup da yok sayılır).
  const esdegerler = stokGorunur ? await esdegerGruplari(db, [...tumKartlar.keys()]) : new Map<number, number[]>();
  const uyeler = [...new Set([...esdegerler.values()].flat())].filter((no) => !stoklar.has(no));
  for (const [no, x] of await stokOku(uyeler)) stoklar.set(no, x);
  const kritik = new Map([...stoklar].flatMap(([no, x]) => (x.kritikSeviye === null ? [] : [[no, x.kritikSeviye] as const])));
  const satirlar = mrpSatirlari({ ...temel, kartlar: tumKartlar, serbest: serbestler(), disarida, kritik, gelisler, agaclar, esdegerler, agacLotlari, ...await musteriArzi() });

  const dugumler = [...new Set(satirlar.flatMap((x) => x.hazirLotlar.flatMap((h) => (h.dugumMalzemeId === null ? [] : [h.dugumMalzemeId]))))];
  for (const [no, x] of await malzemeOzetleri(db, dugumler.filter((no) => !tumKartlar.has(no)))) tumKartlar.set(no, x);
  // B-2499-5: ürünü olmayan da bileşeni hiç olmayan da (rotada malzeme tanımsız) emrin ihtiyacı hesaplanamaz; sessiz düşmez.
  const urunsuzEmir = emirler.filter((e) => (ihtiyaclar.get(e.id) ?? []).length === 0).length;
  return { stokGorunur, satinAlmaGorunur, urunsuzEmir, satirlar, revizyonlar, kartlar: tumKartlar };
}

export async function mrpIhtiyaci(db: Db, kullanici: Kullanici, simdi = Date.now()): Promise<MrpIhtiyaciCevabi> {
  const { stokGorunur, satinAlmaGorunur, urunsuzEmir, satirlar, revizyonlar, kartlar } = await mrpHesabi(db, kullanici);
  const kart = (no: number) => kartlar.get(no);
  return {
    hesaplanan: new Date(simdi).toISOString(),
    stokGorunur, satinAlmaGorunur, urunsuzEmir,
    satirlar: satirlar.map(({ malzemeNo, acilanlar, hazirLotlar, isler: _isler, ...x }) => ({
      ...x,
      // Stok yok sayılan hesapta düşen miktar gerçek değildir.
      fasondan: stokGorunur ? x.fasondan : null,
      hazirLotlar: hazirLotlar.map(({ dugumMalzemeId, gecilen: _gecilen, ...h }) => ({ ...h, dugum: dugumMalzemeId === null ? null : { id: dugumMalzemeId, kod: kart(dugumMalzemeId)?.kod ?? null } })),
      revizyon: revizyonlar.get(malzemeNo) ?? null,
      malzeme: { id: malzemeNo, kod: kart(malzemeNo)?.kod ?? null, ad: kart(malzemeNo)?.ad ?? null, tur: kart(malzemeNo)?.tur ?? null, birim: kart(malzemeNo)?.birim ?? null },
      acilanlar: acilanlar.map((no) => ({ id: no, kod: kart(no)?.kod ?? null })),
    })),
  };
}

// 3175 a: emrin sayfasındaki MRP fişi. Hesap bütün açık emirlerle yapılır, süzme hesaptan SONRA: yalnız bu emrin ihtiyacına giren satırlar
// döner, satırlar plan MRP sayfasındakiyle aynıdır (serbest stok ve sipariş emirler arasında paylaşılmaz, iyimser net çıkmaz). Kayıt değil.
export async function emrinMrpIhtiyaci(db: Db, kullanici: Kullanici, emirId: number, simdi = Date.now()): Promise<MrpIhtiyaciCevabi> {
  const emir = await uretimEmriOzeti(db, emirId);
  if (emir === null) throw bulunamadi('Üretim emri bulunamadı.');
  const hepsi = await mrpIhtiyaci(db, kullanici, simdi);
  return { ...hepsi, urunsuzEmir: 0, satirlar: hepsi.satirlar.filter((s) => s.emirler.includes(emir.emirNo)) };
}

// Malzeme 360'ın "Gidecek" bölümü: tek malzemenin satırları, `mrpIhtiyaci` ile aynı hesaptan. Süzme hesaptan sonradır: stok ve sipariş
// malzemeler ve işler arasında orada paylaşılır. Aynı kart hem açılan ürün hem alt malzeme ise iki satırı vardır. Okuma yetkisini
// (`plan.planlama-oku`) çağıran korur.
export async function malzemeninIhtiyaci(db: Db, kullanici: Kullanici, malzemeNo: number): Promise<MalzemeIhtiyaci> {
  const h = await mrpHesabi(db, kullanici);
  return {
    stokGorunur: h.stokGorunur, satinAlmaGorunur: h.satinAlmaGorunur, urunsuzEmir: h.urunsuzEmir,
    satirlar: h.satirlar.filter((s) => s.malzemeNo === malzemeNo).map((s) => ({
      brut: s.brut, serbest: s.serbest, disarida: s.disarida, acikSiparis: s.acikSiparis, net: s.net, emniyetPayi: s.emniyetPayi, eksikTarihi: s.eksikTarihi,
      isler: s.isler.map(({ acilan, ...i }) => ({ ...i, acilanKod: acilan === null ? null : h.kartlar.get(acilan)?.kod ?? null })),
    })),
  };
}
