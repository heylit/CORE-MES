import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { STOK_ISLEMLERI } from '#paylasilan/islemler/stok.ts';
import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import { esdegerGruplari, malzemeOzetleri } from '../malzemeler/disari.ts';
import { urunAgaci, yururluktekiRevizyonId } from '../rota/disari.ts';
import { malzemeGelisTarihleri } from '../satin-alma/disari.ts';
import { emirlerinNetSarfi, emirlerinZincirdekiMiktari, islerinDisaridakiMalzemesi, malzemeStokDurumlari, sahipsizUretimLotlari, serbestRevizyonlari, yururlukteParcaRevizyonlari } from '../stok/disari.ts';
import { acikEmirCiktilari, acikEmirler, emirlerinMalzemeIhtiyaci, isEmriPlanBilgileri, uretimEmriOzeti } from '../uretim-emirleri/disari.ts';
import { acilacakUrunler, agacLotAdaylari, agacLotKayitlari, lotAtamalari, lotluAgacYapraklari, lotMrpEngeli, mrpSatirlari, revizyonluSerbest, revizyonluTurMu, sonBitisler, uretimArzlari, type AgacDugumuOzeti, type AgacLotlari, type AgacLotu, type HazirLot, type LotAdayEmri, type MrpGirdisi, type SahipsizLot, type SerbestRevizyonOzeti } from './mrp-kurallar.ts';
import { yerlesimler } from './sorgular.ts';

// Stok ve satın almanın kendi okuma uçlarındaki işlemler (stok/uclar.ts OKUMA, satin-alma/uclar.ts).
const STOK_OKUR: readonly Islem[] = ['sayfa.stok', ...STOK_ISLEMLERI];
const SATIN_ALMA_OKUR: readonly Islem[] = ['satin-alma.oku', 'satin-alma.yaz'];
const birini = (k: Kullanici, l: readonly Islem[]) => l.some((i) => islemVarMi(k, i));

// B-2482-8 (2527-2): emre verilen = net sarf + statü zincirindeki (ilk adımı sayılmış, son adımı sayılmamış yarı mamuldeki) hammadde. Zincir
// statüden sarfı eksi sayar, net sarf artı: toplam çift saymaz (stok 2527-1). Plan iki raporda da (MRP, canlı plan ihtiyacı) bunu düşer.
export async function emreVerilenler(db: Db, emirIdler: readonly number[]): Promise<{ emirId: number; malzemeId: number; miktar: string }[]> {
  return [...await emirlerinNetSarfi(db, emirIdler), ...await emirlerinZincirdekiMiktari(db, emirIdler)];
}

// 4498 D1: açık emirlerin kalan çıktısı arzdır; günü canlı plandaki son adımın bitişidir (bölünmüş adımda en geç parça).
export async function uretimArzlariOku(db: Db, malzemeNolar: readonly number[], yerler: readonly { isEmriId: number; bitis: Date }[]) {
  return uretimArzlari(await acikEmirCiktilari(db, malzemeNolar), sonBitisler(yerler));
}

// 1542 a: açılacak ürünün ağacı bu miktarla okunur, birim başına yaprak miktarına çevrilir. 4498 D1: ara yarı mamulün açık emri
// (doğrudan ihtiyaç değilse; doğrudansa arzı doğrudan netlemede düşer) karşıladığı payı aşağı açtırmaz (arzliAgacYapraklari).
export async function arzliAgaclar(
  db: Db, acilacak: ReadonlyMap<number, number>, dogrudan: ReadonlySet<number>, yerler: readonly { isEmriId: number; bitis: Date }[],
): Promise<Map<number, Map<number, number>>> {
  return (await lotluAgaclar(db, acilacak, dogrudan, yerler)).agaclar;
}

// 4620 D7d2b (9 a): ağaçta da sahipsiz lot düşer (açılan ürün ve ara YM düğümü); lot kalanı ağaçlar arasında paylaşılır (arzKalan gibi).
// Lotsuz çağrı (canlı plan ihtiyacı) bugünkü açılımdır.
export async function lotluAgaclar(
  db: Db, acilacak: ReadonlyMap<number, number>, dogrudan: ReadonlySet<number>, yerler: readonly { isEmriId: number; bitis: Date }[],
  lotlar: readonly AgacLotu[] = [],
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

// 4620 D7d2a (9 a): sahipsiz üretim lotu (kapalı emirden kalan ara lot) aynı ürün, rota revizyonu ve mamul revizyonundaki açık emre
// atanır; lotun geçtiği adımların hammaddesi o emrin brütünden düşer. Liste stok okumasıdır: stok görmeyene düşüm yok (brüt bugünkü gibi).
// Risk 3: tek kaynak sahipsizUretimLotlari; bağlı (rezerveli) lot listede yoktur, emrin zincirinde sayılır.
// Risk 3: sahipsiz lot listesi MRP turunda bir kez okunur; emre atama (D7d2a) ve ağaç (D7d2b) aynı listeyi görür.
export async function sahipsizLotlariOku(db: Db, stokGorunur: boolean): Promise<SahipsizLot[]> {
  if (!stokGorunur) return [];
  return (await sahipsizUretimLotlari(db)).lotlar.map((l) => ({
    id: l.id, lotNo: l.lotNo, urunMalzemeNo: l.urunMalzemeNo, rotaRevizyonuId: l.rotaRevizyonuId, mamulRevizyonu: l.mamulRevizyonu,
    sonOpNo: l.sonOpNo, belirsiz: l.belirsiz, adet: l.adet, kalite: l.kalite, engel: lotMrpEngeli(l.engel, l.statulu),
  }));
}
export async function hazirLotlariOku(db: Db, emirIdler: readonly number[], lotlar: readonly SahipsizLot[]): Promise<HazirLot[]> {
  if (lotlar.length === 0) return [];
  const urunler = new Set(lotlar.map((l) => l.urunMalzemeNo));
  const adaylar: LotAdayEmri[] = [];
  for (const id of emirIdler) {
    const e = await uretimEmriOzeti(db, id);
    if (e === null || e.malzemeNo === null || !urunler.has(e.malzemeNo)) continue;
    adaylar.push({
      id: e.id, no: e.emirNo, malzemeNo: e.malzemeNo, adet: e.adet, teslim: e.teslim,
      rotaRevizyonuId: e.kaynakRotaRevizyonId, parcaRevizyonu: e.parcaRevizyonKodu, ustKayit: e.ustKayit,
    });
  }
  return lotAtamalari(lotlar, adaylar);
}

// 1472 M1 (1522 a): açık emirlerin malzeme ihtiyacı, brüt ve net; yalnız okur, patlatma kaydı yazmaz (ürün ağacı bellekte açılır).
// 1545 a: stok (serbest, kritik seviye) ve açık satın alma okuyanın kendi yetkisiyle okunur; göremeyene o alanlar ve net boş gelir.
// Görünmeyen stok açılımda yok sayılır (yarı mamul tamamı üretilecek gibi açılır), görünmeyen sipariş düşülmez.
export async function mrpIhtiyaci(db: Db, kullanici: Kullanici, simdi = Date.now()): Promise<MrpIhtiyaciCevabi> {
  const stokGorunur = birini(kullanici, STOK_OKUR);
  const satinAlmaGorunur = birini(kullanici, SATIN_ALMA_OKUR);
  const emirler = await acikEmirler(db);
  const ihtiyaclar = await emirlerinMalzemeIhtiyaci(db, emirler.map((e) => e.id));
  const yerler = (await yerlesimler(db, null)).filter((y) => y.isEmriId >= 0);
  const bilgi = await isEmriPlanBilgileri(db, yerler.map((y) => y.isEmriId));
  const baslangiclar = new Map<string, number>();
  for (const y of yerler) {
    const b = bilgi.get(y.isEmriId);
    if (!b) continue;
    const k = `${b.uretimEmriId}:${b.opNo}`;
    baslangiclar.set(k, Math.min(baslangiclar.get(k) ?? Infinity, y.baslangic.getTime()));
  }
  const dogrudan = [...new Set([...ihtiyaclar.values()].flatMap((l) => (l ?? []).map((m) => m.malzemeNo)))];
  const kartlar = await malzemeOzetleri(db, dogrudan);
  const sahipsiz = await sahipsizLotlariOku(db, stokGorunur);
  const temel: Omit<MrpGirdisi, 'agaclar' | 'serbest' | 'disarida' | 'kritik' | 'gelisler'> = {
    emirler: emirler.map((e) => ({ id: e.id, no: e.emirNo, baslama: e.baslama === null ? null : Date.parse(e.baslama) })),
    ihtiyaclar, sarflar: await emreVerilenler(db, emirler.map((e) => e.id)), baslangiclar, kartlar,
    uretimArzlari: await uretimArzlariOku(db, dogrudan, yerler),
    hazirLotlar: await hazirLotlariOku(db, emirler.map((e) => e.id), sahipsiz),
  };
  // 4620 D7d1 (8 a, Risk 3): mamul ve yarı mamulün sayılan serbesti burada, tek yerde ayarlanır; açılım, netleme ve emniyet payı aynı sayıyı görür.
  const revizyonlar = new Map<number, SerbestRevizyonOzeti>();
  const disarida = new Map<number, string>();
  const stokOku = async (nolar: number[], turler: ReadonlyMap<number, { tur: string | null }> = new Map()) => {
    if (!stokGorunur) return new Map<number, { serbest: string; kritikSeviye: string | null }>();
    const durumlar = await malzemeStokDurumlari(db, nolar);
    const revizyonlu = nolar.filter((no) => durumlar.has(no) && revizyonluTurMu(turler.get(no)?.tur));
    const kirilim = await serbestRevizyonlari(db, revizyonlu);
    // Serbesti olan kartın yürürlükteki revizyonu kırılımda okundu; yalnız serbesti hiç olmayan için ayrıca sorulur.
    const yururlukte = async (idler: readonly number[]) => new Map([...kirilim].flatMap(([no, r]) => (r.yururlukte === null ? [] : [[no, r.yururlukte] as const]))
      .concat([...await yururlukteParcaRevizyonlari(db, idler.filter((no) => revizyonlu.includes(no) && !kirilim.has(no)))]));
    for (const [no, m] of await islerinDisaridakiMalzemesi(db, nolar, { yururlukte })) disarida.set(no, m);
    return new Map([...durumlar].map(([no, x]) => {
      const r = revizyonluSerbest(turler.get(no)?.tur, x.serbest, kirilim.get(no));
      if (r.revizyon !== null) revizyonlar.set(no, r.revizyon);
      return [no, { ...x, serbest: r.serbest }] as const;
    }));
  };
  const gelisOku = async (nolar: number[]) => new Map([...(await malzemeGelisTarihleri(db, nolar))].map(([no, l]) => [no, l.map((x) => ({ tarih: x.tarih, miktar: x.miktar }))]));
  const stoklar = new Map(await stokOku(dogrudan, kartlar));
  const gelisler = satinAlmaGorunur ? await gelisOku(dogrudan) : null;
  const serbestler = () => new Map([...stoklar].map(([no, x]) => [no, x.serbest]));
  const ilk = { ...temel, serbest: serbestler(), disarida, kritik: new Map(), gelisler };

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
  const satirlar = mrpSatirlari({ ...temel, kartlar: tumKartlar, serbest: serbestler(), disarida, kritik, gelisler, agaclar, esdegerler, agacLotlari });

  const dugumler = [...new Set(satirlar.flatMap((x) => x.hazirLotlar.flatMap((h) => (h.dugumMalzemeId === null ? [] : [h.dugumMalzemeId]))))];
  for (const [no, x] of await malzemeOzetleri(db, dugumler.filter((no) => !tumKartlar.has(no)))) tumKartlar.set(no, x);
  const kart = (no: number) => tumKartlar.get(no);
  return {
    hesaplanan: new Date(simdi).toISOString(),
    stokGorunur, satinAlmaGorunur,
    // B-2499-5: ürünü olmayan da bileşeni hiç olmayan da (rotada malzeme tanımsız) emrin ihtiyacı hesaplanamaz; sessiz düşmez.
    urunsuzEmir: emirler.filter((e) => (ihtiyaclar.get(e.id) ?? []).length === 0).length,
    satirlar: satirlar.map(({ malzemeNo, acilanlar, hazirLotlar, ...x }) => ({
      ...x,
      hazirLotlar: hazirLotlar.map(({ dugumMalzemeId, ...h }) => ({ ...h, dugum: dugumMalzemeId === null ? null : { id: dugumMalzemeId, kod: kart(dugumMalzemeId)?.kod ?? null } })),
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
