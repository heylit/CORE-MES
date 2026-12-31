// İstasyonun iş malzemesi ve isteği.
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kapsamDisiysaReddet } from '#cekirdek/kapsam.ts';
import type {
  AcilanKart,
  IsMalzemeleriCevabi,
  IsMalzemesiIsteGovdesi,
} from '#paylasilan/sozlesme/stok.ts';
import { istasyonGetir } from '../../istasyonlar/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import {
  type AcikAdimKalani,
  acikAdimKalanlari,
  adimKokleri,
  adimliEmirAyrintisi,
  aralikAdetleri,
  birlesmeBaglari,
  bolunmeAileleri,
  emirDilimi,
  emirlerinIsEmriIdleri,
  emriStoktanOnceKilitle,
  hurdaKararlari,
  siradakiIsEmri,
  uretimEmriOzeti,
  uretimEmriOzetleri,
  ustleriPaylas,
} from '../../uretim-emirleri/disari.ts';
import {
  type ElleVerilen,
  ISTEK_GECIS_KAYNAKLARI,
  type RedKaydi,
  ayrilanPayi,
  birParcaMetni,
  girdiMiktari,
  kalanGirdi,
  type GirdiPayi,
  binde,
  bindenMetin,
  isMalzemesiYeterli,
  istasyondanBeklenen,
  istekAcilisDurumu,
  istenecekGirdi,
  kaynaklardanAl,
  kullanilabilirGirdi,
  raftaKalanRedler,
  stoklanirMi,
  yerindeKalan,
} from '../kurallar.ts';
import { sahibininIsineVer } from './musteri-mali.ts';
import { verisHazirla, verisPartisi } from './uretim-lotu.ts';
import * as sorgular from '../sorgular.ts';
import { uretimGirdiKaynaklari, uretimGirdiKaynaklariToplu } from './girdi-kaynaklari.ts';
import { ortuluParcalar } from './lotsuz-eksi.ts';
import * as adimOkumasi from './adim-okumasi.ts';
import { belgeNo, korumali, teslimYaz } from './ortak.ts';
import { artanDokumuOku, dokumunDefteri } from './artan-defteri.ts';
import { type ArtanBeklentisi, bekleyenArtanlar } from './artan-istegi.ts';
import { depodakiMiktar, istasyonKonumuBul, kapsamOku, serbestDenetle } from './teslim.ts';
import { type AdimBilgisi, adimBilgileri, adimlariHazirla } from './adim-plani.ts';
import { baskaIstekler, istekSirasiAl } from './baska-istek.ts';
import { ustPayiKilidi, ustPayiniGecir } from './emir-kapanisi.ts';
import { reworkYerleri } from './miras.ts';
import { rezerveyiAsmasin } from './rezerve.ts';
import { emreKartiSagla, teslimiKapat } from './teslim-komutlari.ts';
import {
  EK_KONUM_YOK,
  type TasinanGirdi,
  adimTasinanGirdileri,
  beklenenTasinanlar,
  degismeyenParca,
  elleVerilenleriOku,
  emreDusenKaynaklar,
  parcaninEmirleri,
  tasinanEkKonumlari,
  uretimIstekKoku,
  yerToplamlari,
  yerleriAdlandir,
} from './uretim-hazirligi.ts';

// Emir başına üste birleşmiş kollar (iç içe dahil; emrinBirlesmisKollari'nın bütün emirlere tek okuması).
function birlesmisKolHaritasi(baglar: readonly { id: number; birlestigiEmirId: number }[]): Map<number, readonly number[]> {
  const altlar = new Map<number, number[]>();
  for (const e of baglar) altlar.set(e.birlestigiEmirId, [...(altlar.get(e.birlestigiEmirId) ?? []), e.id]);
  const topla = (id: number, gorulen: Set<number>): number[] =>
    (altlar.get(id) ?? []).filter((k) => !gorulen.has(k)).flatMap((k) => { gorulen.add(k); return [k, ...topla(k, gorulen)]; });
  return new Map([...altlar.keys()].map((id) => [id, topla(id, new Set([id])).sort((a, b) => a - b)]));
}
// 5717: kendi lotuna ayrılmış ya da kırmızıya alınmış hatalı parça serbestten çıkmıştır, istasyondaki serbestten ikinci kez düşülmez.
type SerbesttenCikan = (kayitId: number, malzemeId: number, statuId: number | null) => bigint | 'hepsi';
async function serbesttenCikanlar(db: Db, kayitIdler: readonly number[], malzemeIdler: readonly number[]): Promise<SerbesttenCikan> {
  const satirlar = await sorgular.ayrilanReddiCikanlari(db, [...new Set(kayitIdler)], [...new Set(malzemeIdler)]);
  return (kayitId, malzemeId, statuId) => {
    const c = satirlar.find((x) => x.kayitId === kayitId && x.malzemeId === malzemeId && x.statuId === statuId);
    return c === undefined ? 0n : c.ayrildi ? 'hepsi' : binde(c.kirmizi);
  };
}
const serbestteKalan = (pay: bigint, cikan: bigint | 'hepsi'): bigint => (cikan === 'hepsi' || cikan >= pay ? 0n : pay - cikan);
// 4826: red kararlı parçanın yerinde hâlâ duran miktarı. Aynı parça ana emrin ve kolun satırında görünebilir, aynı yerdeki iki adım aynı
// çıkışı görür: yer, malzeme ve hâl başına kayıtlar tek listede dağıtılır.
async function raftakiRedler(
  db: Db, cikan: SerbesttenCikan, girdiler: readonly { konumId: number; malzemeId: number; statuId: number | null; paylar: readonly GirdiPayi[]; adim: AcikAdimKalani }[],
): Promise<(adim: AcikAdimKalani, konumId: number, malzemeId: number, statuId: number | null) => bigint> {
  const anahtarOf = (konumId: number, malzemeId: number, statuId: number | null): string => `${konumId}:${malzemeId}:${statuId ?? ''}`;
  const kayitlar = new Map<string, Map<number, RedKaydi>>();
  const yerler = new Map<string, { konumId: number; malzemeId: number; baslangic: string }>();
  for (const g of girdiler) {
    // Rafta duran hatalı parça sayılmıştır ama düşmemiştir: miktarı sayılanın sonundaki aralıktır, redler başta.
    let sira = BigInt(Math.max(0, g.adim.sayilan.saglam - g.adim.raftaHatali));
    for (const x of g.adim.redler) {
      const grup = kayitlar.get(anahtarOf(g.konumId, g.malzemeId, g.statuId)) ?? new Map<number, RedKaydi>();
      kayitlar.set(anahtarOf(g.konumId, g.malzemeId, g.statuId), grup);
      grup.set(x.kayitId, { kayitId: x.kayitId, miktar: serbestteKalan(girdiMiktari(g.paylar, BigInt(x.adet), sira), cikan(x.kayitId, g.malzemeId, g.statuId)), zaman: x.zaman, emirler: [...(grup.get(x.kayitId)?.emirler ?? []), ...g.adim.emirler] });
      const yer = yerler.get(`${g.konumId}:${g.malzemeId}`);
      if (yer === undefined || Date.parse(x.zaman) < Date.parse(yer.baslangic)) yerler.set(`${g.konumId}:${g.malzemeId}`, { konumId: g.konumId, malzemeId: g.malzemeId, baslangic: x.zaman });
      sira += BigInt(x.adet);
    }
  }
  const cikanlar = (await sorgular.elleCikanlar(db, [...yerler.values()])).map((c) => ({ ...c, miktar: binde(c.miktar) }));
  const kalan = new Map([...kayitlar].map(([a, grup]) => [a, raftaKalanRedler([...grup.values()], cikanlar.filter((c) => anahtarOf(c.konumId, c.malzemeId, c.statuId) === a))]));
  return (adim, konumId, malzemeId, statuId) => adim.redler.reduce((t, x) => t + (kalan.get(anahtarOf(konumId, malzemeId, statuId))?.get(x.kayitId) ?? 0n), 0n);
}
// 4852: hâl değiştirmeyen adımda işlenen parça stokta girdisiyle aynı satırda durur; satır başına (adım, malzeme, hâl) burada işlenip hâlâ
// duranı ve aynı istasyondaki önceki adımdan geçeni döner. Önceki adım da hâl değiştirmiyorsa raftaki her parça ondan geçmiş değildir.
interface YerindeIslenen { duran: (isEmriId: number, malzemeId: number, statuId: number | null) => bigint; gecen: (isEmriId: number, malzemeId: number, statuId: number | null) => number | null }
async function yerindeIslenenler(
  db: Db, adimlar: readonly { isEmriId: number; uretimEmriId: number; konumId: number; adim: AcikAdimKalani }[], bilgiler: ReadonlyMap<number, AdimBilgisi>,
): Promise<YerindeIslenen> {
  const sorulan = new Map(adimlar.flatMap((a) => [...(a.adim.islenen === null ? [] : [a.isEmriId]), ...a.adim.oncekiler.map((o) => o.isEmriId)].map((id) => [id, a.uretimEmriId] as const)));
  const islenenAdet = new Map(adimlar.flatMap((a) => (a.adim.islenen === null ? [] : [[a.isEmriId, a.adim.islenen.adet] as const])));
  const parcalar = new Map<number, { malzemeId: number; statuId: number | null; miktar: bigint }>();
  for (const [isEmriId, uretimEmriId] of sorulan) {
    const bilgi = bilgiler.get(isEmriId);
    const p = bilgi === undefined || bilgi.zincirDisi ? null : await degismeyenParca(db, { isEmriId, uretimEmriId }, BigInt(islenenAdet.get(isEmriId) ?? 1) * 1000n, true, bilgi);
    if (p !== null) parcalar.set(isEmriId, p);
  }
  const duranlar = adimlar.flatMap((a) => {
    const p = a.adim.islenen === null ? undefined : parcalar.get(a.isEmriId);
    return p === undefined ? [] : [{ ...a, parca: p, islenen: a.adim.islenen! }];
  });
  const ileri = await sorgular.ileriGidenler(db, duranlar.map(({ konumId, parca, islenen: { adimlar: ayni, emirler, sonrakiler } }) => ({ konumId, malzemeId: parca.malzemeId, statuId: parca.statuId, adimlar: ayni, emirler, sonrakiler })));
  const duran = new Map(duranlar.map((x, n) => [x.isEmriId, yerindeKalan(x.parca.miktar, binde(ileri[n]!))]));
  const ayniMi = (isEmriId: number, malzemeId: number, statuId: number | null): boolean => parcalar.get(isEmriId)?.malzemeId === malzemeId && parcalar.get(isEmriId)?.statuId === statuId;
  const oncekiler = new Map(adimlar.map((a) => [a.isEmriId, a.adim.oncekiler]));
  return {
    duran: (isEmriId, malzemeId, statuId) => (ayniMi(isEmriId, malzemeId, statuId) ? duran.get(isEmriId) ?? 0n : 0n),
    gecen: (isEmriId, malzemeId, statuId) => oncekiler.get(isEmriId)?.find((o) => ayniMi(o.isEmriId, malzemeId, statuId))?.bekleyen ?? null,
  };
}
// Bölünme ailesinin bir adımda ayrı ayrı yuvarlanan parçaları (adet), emir başına: her işin kendi adedi ve o adımda (gelen parçada önceki
// adımlarda da) yazılan hurdası. Öteki adımın hurdası bu malzemeyi bölmez; önceki adımınki adetten çıkar. Hatalı kol
// kararıyla iptal olunca adedi ayrıldığı işe döner ama parçası ayrı düşmüştür: kolun sayılır, işinkinden çıkar. Partisi iptal olan bütünüyle döner.
async function ayrilanParcalar(db: Db, emirler: readonly number[]): Promise<(emirId: number, opNo: number, tasinan: boolean) => readonly number[]> {
  const uyeler = await bolunmeAileleri(db, emirler, true);
  const ustu = new Map(uyeler.map((u) => [u.id, u.ustId]));
  const koku = (id: number): number => { const u = ustu.get(id); return u == null ? id : koku(u); };
  const idler = [...new Set([...emirler, ...uyeler.filter((u) => !u.ustKayit && (!u.iptal || u.ayrildigiEmirId !== null)).map((u) => u.id)])];
  const ozetler = await uretimEmriOzetleri(db, idler);
  const adimlar = await emirlerinIsEmriIdleri(db, idler);
  const sayilan = await aralikAdetleri(db, 'is_emri', [...adimlar.values()].flat(), '-infinity', 'infinity');
  const bilgiler = await adimBilgileri(db, [...adimlar.values()].flat());
  // Kalite kararının ve tekrar işlemenin hurdası, parçanın hatalı ayrıldığı adımındır (sayımdaki gibi).
  const hurdali = [...sayilan].filter(([, a]) => a.hurda > 0).map(([a]) => a);
  const hataliAdim = new Map(hurdali.length === 0 ? [] : (await hurdaKararlari(db, idler)).map((h) => [h.isEmriId, h.hataliIsEmriId]));
  const araAdim = (b: AdimBilgisi): boolean => b.zincirDisi && b.yerineOpNo == null;
  const adimi = (a: number): [number, AdimBilgisi | undefined] => { const id = hataliAdim.get(a) ?? a; return [id, bilgiler.get(id)]; };
  const yerleri = hurdali.some((a) => { const [, b] = adimi(a); return b !== undefined && araAdim(b); }) ? await reworkYerleri(db, idler) : null;
  const opu = (a: number): number | null => { const [id, b] = adimi(a); return b === undefined ? null : araAdim(b) ? yerleri?.(id, b) ?? null : b.yerineOpNo ?? b.opNo; };
  const aileler = new Map<number, number[]>();
  for (const id of idler) aileler.set(koku(id), [...(aileler.get(koku(id)) ?? []), id]);
  const parcalari = (id: number, opNo: number, tasinan: boolean): number[] => {
    const hurdalar = (adimlar.get(id) ?? []).flatMap((a) => { const h = sayilan.get(a)?.hurda ?? 0, op = h > 0 ? opu(a) : null; return op === null ? [] : [{ op, h }]; });
    const onceki = tasinan ? 0 : hurdalar.reduce((t, x) => (x.op < opNo ? t + x.h : t), 0);
    const hurda = hurdalar.filter((x) => x.op === opNo || (tasinan && x.op < opNo)).map((x) => x.h);
    const kollar = uyeler.filter((k) => k.iptal && k.ayrildigiEmirId === id).map((k) => ozetler.get(k.id)?.adet ?? 0);
    const kendi = [...hurda, ...kollar].reduce((t, x) => t - x, (ozetler.get(id)?.adet ?? 0) - onceki);
    return [Math.max(0, kendi), ...hurda];
  };
  return (emirId, opNo, tasinan) => (aileler.get(koku(emirId)) ?? []).flatMap((id) => parcalari(id, opNo, tasinan));
}
// Teslim al'daki iş malzemeleri (kart #1289): istasyonda bitmemiş her adımın stoklanan girdileri, adım bitene kadar; bulunduğu yer ve
// açık istekle. Kalan adet adımın hedefi eksi işlenendir (4772, acikAdimKalanlari): iş panosu ve terminalin hedefiyle aynı sayı.
export async function isMalzemeleri(db: Db, k: Kullanici, istasyonId: number): Promise<IsMalzemeleriCevabi> {
  const ist = await istasyonGetir(db, istasyonId);
  if (!ist) throw bulunamadi('İstasyon bulunamadı.');
  kapsamDisiysaReddet(await kapsamOku(db, k.id), ist.isMerkeziId);
  return { isler: (await istasyonlarinIsMalzemeleri(db, [ist.id])).map(({ istasyonId: _i, ...x }) => x) };
}
// Aynı liste komutun içinden (5175): yazma işleminde de toplu okunur, sorgu sayısı istasyondaki işle büyümez.
export const komuttaIsMalzemeleri = (db: Db, k: Kullanici, istasyonId: number): Promise<IsMalzemeleriCevabi> =>
  adimOkumasi.topluOkumaKapsaminda(db, () => isMalzemeleri(db, k, istasyonId));
// 4705: birden çok istasyonun iş malzemeleri aynı okumayla (operatörün iş panosu); sorgu sayısı istasyon sayısıyla büyümez. Yetki ve kapsam
// denetlemez, çağıran korur.
export type IstasyonIsMalzemesi = IsMalzemeleriCevabi['isler'][number] & { istasyonId: number };
export async function istasyonlarinIsMalzemeleri(db: Db, istasyonIdleri: readonly number[]): Promise<IstasyonIsMalzemesi[]> {
  const istenen = new Set(istasyonIdleri);
  if (istenen.size === 0) return [];
  const dilim = await emirDilimi(db, 'acik');
  const emirler = dilim.filter((e) => e.durum !== 'bitti' && e.durum !== 'iptal' && e.durum !== 'taslak');
  const adimlar = emirler.flatMap((e) => e.isEmirleri.flatMap((i) => (i.istasyonId === null || !istenen.has(i.istasyonId) || i.durum === 'tamam' ? [] : [{ e, i, istasyonId: i.istasyonId }])));
  const kartlar = await malzemeOzetleri(db, [...new Set(adimlar.flatMap(({ e, i }) => [...(e.malzemeNo === null ? [] : [e.malzemeNo]), ...i.bilesenler.map((b) => b.malzemeId)]))]);
  const konumlar = new Map((await sorgular.istasyonKonumlari(db, [...istenen])).map((x) => [x.istasyonId, x.konumId]));
  // 1868: her adımın girdileri, taşınanı, bulunduğu yerler ve istekleri toplu okunur; adım ve girdi başına sorgu yoktur. Taşınanın statüsü ve
  // çıktısı Reçete ve Rota'nın çözücüsündendir: okumada toplu hazırlanır, yazma işleminde emir başına sorulur.
  const isEmriIdleri = await emirlerinIsEmriIdleri(db, [...new Set(adimlar.map(({ e }) => e.id))]);
  const butunAdimlar = [...isEmriIdleri.values()].flat();
  await adimlariHazirla(db, butunAdimlar);
  const bilgiler = await adimBilgileri(db, butunAdimlar);
  const bilgiOf = (emirId: number, opNo: number): AdimBilgisi | null => {
    const id = (isEmriIdleri.get(emirId) ?? []).find((x) => bilgiler.get(x)?.opNo === opNo);
    return id === undefined ? null : bilgiler.get(id) ?? null;
  };
  const kalanlar = await acikAdimKalanlari(db, adimlar.map(({ e }) => e.id));
  const satirlar: { e: (typeof adimlar)[number]['e']; i: (typeof adimlar)[number]['i']; istasyonId: number; adim: AcikAdimKalani; birim: Map<number, GirdiPayi[]>; tasinanlar: TasinanGirdi[] }[] = [];
  for (const { e, i, istasyonId } of adimlar) {
    const birim = new Map<number, GirdiPayi[]>();
    for (const b of i.bilesenler) if (stoklanirMi(kartlar.get(b.malzemeId)?.tur ?? '')) birim.set(b.malzemeId, [...(birim.get(b.malzemeId) ?? []), { miktar: b.miktar }]);
    const bilgi = bilgiOf(e.id, i.opNo);
    const tasinanlar = (await beklenenTasinanlar(db, e.malzemeNo, bilgi, e.id)).filter((t) => !birim.has(t.malzemeId));
    satirlar.push({ e, i, istasyonId, adim: kalanlar.get(i.id) ?? { kalan: e.adet, sayilan: { saglam: 0, hurda: 0 }, raftaHatali: 0, redler: [], bekleyenler: [], emirler: [e.id], islenen: null, oncekiler: [] }, birim, tasinanlar });
  }
  // Başka emrin partisi bu iş için kullanılamaz (K2): istasyondaki ve yerler emir başına hesaplanır. Aynı anahtar bir kez okunur.
  // 4337: üste birleşmiş kolun partisi üstün kendi parçası sayılır (sarf 4335 D2 ile aynı). Bütün bağlar tek okumadır: terminal dakikada
  // bir çağırır, emir başına sorgu eklenmez (1868).
  const kolHaritasi = birlesmisKolHaritasi(await birlesmeBaglari(db));
  // 4756: kolun bölündüğü adımda önceki adımın parçası üst emrindir; sayım onu kullanır, ekran da gösterir.
  const adimIdleri = new Map(satirlar.map((x) => [x, (isEmriIdleri.get(x.e.id) ?? []).find((id) => bilgiler.get(id)?.opNo === x.i.opNo)]));
  const kokler = await adimKokleri(db, [...adimIdleri.values()].filter((x) => x !== undefined));
  // 5019: dallı işte birleşme adımının üst emirde yapılmış dalı da oradan gelir.
  const daldanGelen = (x: (typeof satirlar)[number]): number[] => {
    const b = bilgiler.get(adimIdleri.get(x) ?? 0);
    return (b?.emirAdimlari ?? []).flatMap((a) => (a.miras !== undefined && b?.onculOpNolari?.includes(a.opNo) === true ? [a.miras] : []));
  };
  const ustKumesi = (x: (typeof satirlar)[number]): number[] => [...new Set([...kokler.filter((k) => k.isEmriId === adimIdleri.get(x) && k.kokEmirId !== x.e.id).map((k) => k.kokEmirId), ...daldanGelen(x)])]
    .flatMap((id) => [id, ...(kolHaritasi.get(id) ?? [])]);
  const anahtarlar = new Map<string, sorgular.GirdiKaynagiAnahtari>();
  const anahtarOf = (istasyonId: number, emirId: number, malzemeId: number, statuId: number | null): string => `${istasyonId}:${emirId}:${malzemeId}:${statuId ?? ''}`;
  for (const satir of satirlar) {
    const { e, istasyonId, birim, tasinanlar } = satir;
    const kollar = kolHaritasi.get(e.id) ?? [];
    const tasinanKollari = [...kollar, ...ustKumesi(satir)];
    const istasyonKonumId = konumlar.get(istasyonId) ?? 0;
    for (const malzemeId of birim.keys()) anahtarlar.set(anahtarOf(istasyonId, e.id, malzemeId, null), { malzemeId, statuId: null, uretimEmriId: e.id, kollar, istasyonKonumId });
    for (const t of tasinanlar) anahtarlar.set(anahtarOf(istasyonId, e.id, t.malzemeId, t.statuId), { malzemeId: t.malzemeId, statuId: t.statuId, uretimEmriId: e.id, kollar: tasinanKollari, istasyonKonumId });
  }
  const okunan = await uretimGirdiKaynaklariToplu(db, [...anahtarlar.values()], 0, true);
  const artanlar = await artanDokumuOku(db, [...anahtarlar.values()].filter((x) => x.statuId !== null).map((x) => x.malzemeId));
  const kaynaklar = await emreDusenKaynaklar(db, [...anahtarlar.values()].map((x, n) => ({ malzemeId: x.malzemeId, statuId: x.statuId, emirler: [x.uretimEmriId!, ...(x.kollar ?? [])], kaynaklar: okunan[n]! })), { defter: dokumunDefteri(artanlar) });
  const sira = [...anahtarlar.keys()];
  const yerListeleri = await yerleriAdlandir(db, sira.map((a, n) => yerToplamlari(kaynaklar[n]!, anahtarlar.get(a)!.istasyonKonumId || null)));
  const ortulu = await ortuluParcalar(db, [...new Set([...anahtarlar.values()].map((x) => x.malzemeId))]);
  const istasyonda = new Map(sira.map((a, n) => {
    const { malzemeId, statuId, uretimEmriId, kollar, istasyonKonumId } = anahtarlar.get(a)!;
    const buradakiler = kaynaklar[n]!.filter((x) => x.konumId === istasyonKonumId);
    const topla = (l: typeof buradakiler): bigint => l.reduce((t, x) => t + binde(x.serbest), 0n);
    return [a, topla(buradakiler) + ortulu({ malzemeId, konumId: istasyonKonumId ?? 0, statuId }, [uretimEmriId!, ...(kollar ?? [])], topla(buradakiler.filter((x) => x.partiId === null)))];
  }));
  const yerler = new Map(sira.map((a, n) => [a, yerListeleri[n]!]));
  const istekler = await sorgular.istekleriKoklerden(db, satirlar.flatMap(({ e, i, birim }) => [...birim.keys()].map((m) => uretimIstekKoku(e.id, i.opNo, m))));
  const baskalari = await baskaIstekler(db, [...new Map(satirlar.map(({ e }) => [e.id, e])).values()].map((e) => ({
    id: e.id, adimlar: e.isEmirleri.map((i) => ({ opNo: i.opNo, istasyonId: i.istasyonId, malzemeler: i.bilesenler.map((b) => b.malzemeId) })),
  })));
  const tasinanKartlar = await malzemeOzetleri(db, satirlar.flatMap((x) => x.tasinanlar.map((t) => t.malzemeId)));
  const elle = await elleVerilenleriOku(db, [...new Set(satirlar.map(({ e }) => e.id))]);
  const yoldakiler = new Map((await sorgular.yoldakiGirdiler(db, [...istenen])).map((t) => [anahtarOf(t.istasyonId, t.uretimEmriId, t.malzemeId, t.statuId), binde(t.miktar)]));
  // Yoldaki, gelince istasyondaki sayıya girecek olandır: aynı emir kümesi (4337, 4756) sayılır. enCok kolun kendi payında durdurur.
  const yoldaki = (istasyonId: number, malzemeId: number, statuId: number | null, emirler: readonly number[], enCok: bigint | null): { yolda?: string } => {
    const toplam = [...new Set(emirler)].reduce((t, emirId) => t + (yoldakiler.get(anahtarOf(istasyonId, emirId, malzemeId, statuId)) ?? 0n), 0n);
    const pay = enCok !== null && toplam > enCok ? enCok : toplam;
    return pay > 0n ? { yolda: bindenMetin(pay) } : {};
  };
  // Kalan işin elle verilenden karşılanan payı; yoksa alan cevapta yer almaz.
  const emreVerilen = (gereken: bigint, v: ElleVerilen | undefined): { emreVerilen?: string } => {
    const pay = gereken - istasyondanBeklenen(gereken, v);
    return pay > 0n ? { emreVerilen: bindenMetin(pay) } : {};
  };
  const cikan = await serbesttenCikanlar(db, satirlar.flatMap(({ adim }) => [...adim.redler, ...adim.bekleyenler].map((x) => x.kayitId)), satirlar.flatMap(({ birim, tasinanlar }) => [...birim.keys(), ...tasinanlar.map((t) => t.malzemeId)]));
  const redKalan = await raftakiRedler(db, cikan, satirlar.flatMap(({ istasyonId, adim, birim, tasinanlar }) => [
    ...[...birim].map(([malzemeId, paylar]) => ({ konumId: konumlar.get(istasyonId) ?? 0, malzemeId, statuId: null, paylar, adim })),
    ...tasinanlar.map((t) => ({ konumId: konumlar.get(istasyonId) ?? 0, malzemeId: t.malzemeId, statuId: t.statuId, paylar: [t.pay], adim })),
  ]));
  const islenmis = await yerindeIslenenler(db, satirlar.map(({ e, i, istasyonId, adim }) => ({ isEmriId: i.id, uretimEmriId: e.id, konumId: konumlar.get(istasyonId) ?? 0, adim })), bilgiler);
  const ayrilanlar = await ayrilanParcalar(db, [...new Set(satirlar.map(({ e }) => e.id))]);
  const isler: IstasyonIsMalzemesi[] = [];
  const parcaBekleyen: (ArtanBeklentisi & { bekleniyor: boolean; m: IsMalzemeleriCevabi['isler'][number]['malzemeler'][number] })[] = [];
  for (const satir of satirlar) {
    const { e, i, istasyonId, adim, birim, tasinanlar } = satir;
    const kalan = BigInt(adim.kalan), saglam = BigInt(adim.sayilan.saglam), konumId = konumlar.get(istasyonId) ?? 0;
    const karardaBekleyen = (malzemeId: number): bigint => BigInt(adim.bekleyenler.reduce((t, x) => (cikan(x.kayitId, malzemeId, null) === 'hepsi' ? t : t + x.adet), 0));
    // Emre elle verilen malzeme stoktan çıkmıştır ama işlenenlerin içindedir: o kadarı rafta durmaz.
    const iseYarayan = (malzemeId: number, statuId: number | null, paylar: readonly GirdiPayi[], hatali: bigint, v: ElleVerilen | undefined): bigint => {
      const gecen = islenmis.gecen(i.id, malzemeId, statuId);
      return kullanilabilirGirdi({ istasyonda: istasyonda.get(anahtarOf(istasyonId, e.id, malzemeId, statuId))!, hatali, islenmis: yerindeKalan(islenmis.duran(i.id, malzemeId, statuId), v?.elle ?? 0n), enCok: gecen === null ? null : kalanGirdi(paylar, BigInt(gecen), adim.sayilan) });
    };
    // 4756: üstün parçasından kola yalnız kendi adedi düşer; ekran üstün bütün parçasını göstermez.
    const ustler = ustKumesi(satir), kolda = ustler.length > 0;
    const emirler = [e.id, ...(kolHaritasi.get(e.id) ?? [])];
    const kendiPayi = (duran: bigint, gerekli: bigint): bigint => (kolda && duran > gerekli ? gerekli : duran);
    const malzemeler: IsMalzemeleriCevabi['isler'][number]['malzemeler'] = [];
    const carpan = bilgiler.get(adimIdleri.get(satir) ?? 0)?.emirAdimlari.find((a) => a.opNo === i.opNo)?.adetCarpani ?? 1;
    const paylas = (gelenParca: boolean, paylar: readonly GirdiPayi[], gereken: bigint, mevcut: bigint, v: ElleVerilen | undefined, yolda: { yolda?: string }): bigint =>
      ayrilanPayi(paylar, ayrilanlar(e.id, i.opNo, gelenParca).map((a) => Math.round(a * carpan)), { gereken, elde: mevcut + gereken - istasyondanBeklenen(gereken, v) + binde(yolda.yolda ?? '0') });
    for (const [malzemeId, paylar] of birim) {
      const gerekli = kalanGirdi(paylar, kalan, adim.sayilan);
      const anahtar = anahtarOf(istasyonId, e.id, malzemeId, null);
      const kendi = istekler.get(uretimIstekKoku(e.id, i.opNo, malzemeId)) ?? [];
      const kendiAcik = kendi[0] !== undefined && ISTEK_GECIS_KAYNAKLARI.teslim.includes(kendi[0].durum);
      const digerleri = kendiAcik ? [] : baskalari(e.id, i.opNo, malzemeId);
      const kart = kartlar.get(malzemeId);
      const v = elle.girdi(e.id, malzemeId);
      const bekleyen = karardaBekleyen(malzemeId);
      const mevcut = kendiPayi(iseYarayan(malzemeId, null, paylar, girdiMiktari(paylar, bekleyen, saglam > bekleyen ? saglam - bekleyen : 0n) + redKalan(adim, konumId, malzemeId, null), v), gerekli);
      const gelen = yoldaki(istasyonId, malzemeId, null, emirler, null), pay = paylas(false, paylar, gerekli, mevcut, v, gelen);
      const miktarlar = { gereken: bindenMetin(gerekli - pay), istasyonda: bindenMetin(mevcut), ...emreVerilen(gerekli, v), ...gelen };
      const istenen = digerleri.reduce((t, x) => t + x.kalan, 0n);
      // Başkasının isteği eksiği karşılıyorsa o gösterilir ve ikincisi istenmez; bir kısmını karşılıyorsa yalnız fark istenir.
      const yeter = digerleri.length > 0 && istenen >= istenecekGirdi(miktarlar).miktar;
      const istek = yeter ? digerleri[0]! : kendi[0] ?? null;
      malzemeler.push({
        malzemeId, kod: kart?.kod ?? null, ad: kart?.ad ?? null, ...(kart ? { tur: kart.tur } : {}), birim: kart?.birim ?? null, birAdet: birParcaMetni(paylar),
        ...miktarlar, ...(istenen > 0n && !yeter ? { istenen: bindenMetin(istenen) } : {}), eksik: kalan > 0n && mevcut + pay < istasyondanBeklenen(kalanGirdi(paylar, 1n, adim.sayilan), v), yerler: yerler.get(anahtar)!, istek: istek === null ? null : { id: istek.id, no: istek.no, durum: istek.durum }, tasinan: false,
      });
    }
    for (const t of tasinanlar) {
      const anahtar = anahtarOf(istasyonId, e.id, t.malzemeId, t.statuId);
      const kart = tasinanKartlar.get(t.malzemeId);
      const v = elle.tasinan(e.id, t.malzemeId, t.statuId);
      const duran = iseYarayan(t.malzemeId, t.statuId, [t.pay], redKalan(adim, konumId, t.malzemeId, t.statuId), v), gerekli = kalanGirdi([t.pay], kalan, adim.sayilan);
      const mevcut = kendiPayi(duran, gerekli);
      const gelen = yoldaki(istasyonId, t.malzemeId, t.statuId, [...emirler, ...ustler], kolda ? gerekli - mevcut : null), pay = paylas(true, [t.pay], gerekli, mevcut, v, gelen);
      malzemeler.push({
        malzemeId: t.malzemeId, kod: kart?.kod ?? null, ad: kart?.ad ?? null, ...(kart ? { tur: kart.tur } : {}), birim: kart?.birim ?? null, birAdet: birParcaMetni([t.pay]), gereken: bindenMetin(gerekli - pay),
        istasyonda: bindenMetin(mevcut), ...emreVerilen(gerekli, v), ...gelen, eksik: kalan > 0n && mevcut + pay < istasyondanBeklenen(kalanGirdi([t.pay], 1n, adim.sayilan), v), yerler: yerler.get(anahtar)!, istek: null, tasinan: true,
      });
      // Önceki adım eksik üretip bittiyse adımın kalanı o kadara iner; artan parça işin bütün adedine kadar istenebilir.
      const butun = adim.emirler.length > 1 ? 0 : e.adet - (adim.islenen?.adet ?? 0);
      if (t.statuId !== null) parcaBekleyen.push({ uretimEmriId: e.id, malzemeId: t.malzemeId, statuId: t.statuId, bekleniyor: mevcut + pay < istasyondanBeklenen(kalanGirdi([t.pay], BigInt(Math.max(adim.kalan, butun)), adim.sayilan), v), m: malzemeler.at(-1)! });
    }
    const urunAd = e.malzemeNo === null ? null : kartlar.get(e.malzemeNo)?.ad ?? null;
    if (malzemeler.length > 0) isler.push({ istasyonId, uretimEmriId: e.id, emirNo: e.emirNo, ...(urunAd === null ? {} : { urunAd }), ...(siradakiIsEmri(e.isEmirleri)?.id === i.id ? { siradaki: true as const } : {}), opNo: i.opNo, adimAd: i.ad, calisiyor: i.durum === 'calisiyor', kalanAdet: Number(kalan), malzemeler });
  }
  for (const [n, artan] of (await bekleyenArtanlar(db, parcaBekleyen, artanlar)).entries()) if (artan !== null) parcaBekleyen[n]!.m.artan = artan;
  // Depo isteği "Yolda" gösterirken operatör de aynı isteği yolda görür (Akış A provası 2. tur Y2).
  const acikIstekler = isler.flatMap((x) => x.malzemeler.flatMap((m) => (m.istek === null ? [] : [m.istek])));
  const yolda = new Map((await sorgular.yoldaTeslimleri(db, acikIstekler.map((x) => x.id))).map((t) => [t.istekId, { id: t.id, no: t.no }]));
  for (const x of acikIstekler) x.yoldaTeslim = yolda.get(x.id) ?? null;
  return isler;
}
// Kişi ekranda gördüğü miktarı onaylar; arada stok ya da kalan iş değiştiyse başka miktar yazılmaz (4843).
function beklenenMiktardaMi(beklenen: string | undefined, yazilacak: bigint): void {
  if (beklenen !== undefined && binde(beklenen) !== yazilacak) throw cakisma('Miktar siz onaylarken değişti; yeni sayıyı görüp yeniden onaylayın.');
}
// İşin malzemesini iste (kart #1418): depodan eksik miktarla istek; emrin rotasındaki başka istasyondan teslim kaydıyla alma.
export async function isMalzemesiIste(db: Db, k: Kullanici, g: IsMalzemesiIsteGovdesi): Promise<IsMalzemeleriCevabi> {
  const istasyonId = Number(g.istasyonId), uretimEmriId = Number(g.uretimEmriId), malzemeId = Number(g.malzemeId);
  await istekSirasiAl(db, uretimEmriId);
  await emriStoktanOnceKilitle(db, uretimEmriId);
  const liste = await komuttaIsMalzemeleri(db, k, istasyonId);
  const is = liste.isler.find((x) => x.uretimEmriId === uretimEmriId && x.opNo === g.opNo);
  const m = is?.malzemeler.find((x) => x.malzemeId === malzemeId);
  if (!is || !m) throw dogrulama('Bu istasyonda bu işin böyle bir malzemesi yok.', 'malzemeId');
  if (!m.tasinan) await sahibininIsineVer(db, malzemeId, uretimEmriId);
  const { miktar: eksik, yoldaKarsiliyor } = istenecekGirdi(m);
  if (eksik === 0n) throw dogrulama(isMalzemesiYeterli(is.kalanAdet, m.emreVerilen !== undefined, yoldaKarsiliyor), 'malzemeId');
  const kaynakKonumId = g.kaynakKonumId === null ? null : Number(g.kaynakKonumId);
  const kaynak = kaynakKonumId === null ? null : (await sorgular.teslimUclari(db, [kaynakKonumId]))[0];
  if (kaynakKonumId !== null && !kaynak) throw dogrulama('Kaynak yer bulunamadı.', 'kaynakKonumId');
  const urun = (await uretimEmriOzeti(db, uretimEmriId))?.malzemeNo ?? null;
  const tasinan = urun === null ? undefined : (await adimTasinanGirdileri(db, uretimEmriId, urun, is.opNo)).find((t) => t.malzemeId === malzemeId);
  const tasinanMi = tasinan !== undefined;
  const statuId = tasinanMi ? tasinan.statuId : null;
  // 3919: fasondan dönen önceki adım parçası GKK'dan sonra mal kabuldedir; oradan statüsüyle alınır (depodan istek açılmaz).
  const kabulden = tasinanMi && kaynak?.tur === 'kabul';
  if (tasinanMi && !kabulden && (!kaynak || kaynak.istasyonId === null)) throw dogrulama('Önceki adımın parçası depodan istenmez; bulunduğu istasyondan ya da fason dönüşüyse mal kabulden alın.', 'kaynakKonumId');
  if (!kaynak || (kaynak.istasyonId === null && !kabulden)) {
    const kok = uretimIstekKoku(uretimEmriId, is.opNo, malzemeId);
    const onceki = await sorgular.istekleriKoktan(db, kok);
    if (onceki.some((x) => ISTEK_GECIS_KAYNAKLARI.teslim.includes(x.durum)) || (m.istek !== null && ISTEK_GECIS_KAYNAKLARI.teslim.includes(m.istek.durum))) throw cakisma('Bu malzeme için açık istek var.');
    beklenenMiktardaMi(g.beklenenMiktar, eksik);
    const miktar = bindenMetin(eksik);
    const yer = kaynak ? ` · bulunduğu yer: ${kaynak.kod}` : '';
    await sorgular.istekAc(db, {
      no: await belgeNo(db, 'stok.malzeme-istegi-no', 'stok_malzeme_istegi'), kaynakKimligi: `${kok}${onceki.length + 1}`, malzemeId, miktar, istasyonId, uretimEmriId,
      aciklama: `İş malzemesi · emir ${is.emirNo} · OP ${is.opNo}${yer}`.slice(0, 200), kisiId: k.id, durum: istekAcilisDurumu(await depodakiMiktar(db, malzemeId), miktar),
    });
    return komuttaIsMalzemeleri(db, k, istasyonId);
  }
  // Başka istasyondan alma yalnız emrin rotasındaki istasyondan ve yalnız bu emrin ya da emirsiz partisinden (K2); alma teslim kaydıdır.
  const rota = await adimliEmirAyrintisi(db, uretimEmriId);
  const isEmriId = tasinanMi ? rota.isEmirleri.find((i) => i.opNo === is.opNo)?.id ?? null : null;
  // 4756: kolun ilk adımının parçası üst emrin istasyonundan, üst emrin payından da alınır.
  const ek = isEmriId === null ? EK_KONUM_YOK : await tasinanEkKonumlari(db, uretimEmriId, isEmriId, null);
  if (!kabulden && (kaynak.istasyonId === istasyonId || !(rota.isEmirleri.some((i) => i.istasyon?.id === kaynak.istasyonId) || ek.konumlar.includes(kaynak.konumId)))) throw dogrulama('Yalnız bu emrin rotasındaki başka bir istasyondan alınır.', 'kaynakKonumId');
  const hedef = await istasyonKonumuBul(db, istasyonId, 'istasyonId');
  const buEmrin = g.buEmrin ?? null;
  // 4337: ekranın "bu emrin" saydığı yer (birleşmiş kolun partisi dahil) alınabilir; ekran ve alma aynı kümeyi okur.
  const kollar = await parcaninEmirleri(db, uretimEmriId, ek.ustEmirler);
  // Emrin kendi payı önce alınır; aynı lotun payı ve emirsiz kalanı tek teslimdir.
  const alinabilir = async (): Promise<Map<number | null, bigint>> => {
    const kaynaklar = (await uretimGirdiKaynaklari(db, malzemeId, statuId, kaynak.konumId, uretimEmriId, false, false, kollar)).filter((x) => x.konumId === kaynak.konumId);
    const dusen = (await emreDusenKaynaklar(db, [{ malzemeId, statuId, emirler: [uretimEmriId, ...kollar], kaynaklar }]))[0]!;
    const partiler = new Map<number | null, bigint>();
    for (const x of [...dusen.filter((y) => y.buEmrin), ...dusen.filter((y) => !y.buEmrin)]) {
      if (buEmrin === null || x.buEmrin === buEmrin) partiler.set(x.partiId, (partiler.get(x.partiId) ?? 0n) + binde(x.serbest));
    }
    return partiler;
  };
  const alinacaklar = kaynaklardanAl([...await alinabilir()].map(([partiId, m]) => ({ partiId, serbest: bindenMetin(m) })), eksik);
  if (alinacaklar.length === 0) throw dogrulama(`${kaynak.kod} yerinde bu emir için serbest malzeme yok.`, 'kaynakKonumId');
  beklenenMiktardaMi(g.beklenenMiktar, alinacaklar.reduce((t, a) => t + a.miktar, 0n));
  const acilanKartlar: AcilanKart[] = [];
  for (const [n, a] of alinacaklar.entries()) {
    const kaynakKimligi = `al:${k.id}:${g.kaynakKimligi}:${n}`;
    if (await sorgular.teslimKaynaktan(db, kaynakKimligi)) continue;
    const miktar = bindenMetin(a.miktar);
    let acilan = null as AcilanKart | null;
    const id = await korumali(async () => {
      const veris = { uretimEmriId, malzemeId, partiId: a.partiId, statuId, kalite: 'serbest' as const, konumId: kaynak.konumId, miktar: a.miktar };
      if (ek.ustEmirler.length > 0) await ustleriPaylas(db, uretimEmriId);
      const hazir = await verisHazirla(db, k.id, veris);
      await ustPayiKilidi(db, uretimEmriId, ek.ustEmirler);
      await serbestDenetle(db, malzemeId, kaynak.konumId, a.partiId, statuId, miktar, 'alınamaz', { hedefKonumId: hedef });
      if (ek.ustEmirler.length > 0) {
        await sorgular.rezerveKilidi(db, malzemeId);
        await ustPayiniGecir(db, { uretimEmriId, isEmriId, kisiId: k.id }, [{ malzemeId, statuId, miktar: eksik }]);
      }
      if (statuId !== null) {
        await rezerveyiAsmasin(db, malzemeId, statuId, uretimEmriId, a.miktar, { yerDegistirir: { ...veris, hedefKonumId: hedef, kisiId: k.id }, payiOkundu: true });
        // Aynı anda alan başka emir emirsiz kalanı bitirmiş olabilir; pay kilitten sonra yeniden okunur.
        if (((await alinabilir()).get(a.partiId) ?? 0n) < a.miktar) throw cakisma(`${kaynak.kod} yerindeki malzeme az önce başka emre alındı; listeyi yenileyin.`);
      }
      let partiId = a.partiId;
      if (hazir === null) acilan = await emreKartiSagla(db, k.id, { uretimEmriId, partiId, malzemeId });
      else ({ partiId, kart: acilan } = await verisPartisi(db, k.id, hazir, veris));
      return teslimYaz(db, {
        no: await belgeNo(db, 'stok.teslim-no', 'stok_teslim'), kaynakKimligi, malzemeId, miktar, partiId, statuId, kaliteDurumu: 'serbest', kaynakKonumId: kaynak.konumId, hedefKonumId: hedef,
        uretimEmriId, istekId: null, aciklama: `İş malzemesi alındı · emir ${is.emirNo} · OP ${is.opNo}`.slice(0, 200), gonderenKisiId: k.id,
      });
    });
    if (id === null) continue;
    if (acilan) acilanKartlar.push(acilan);
    const t = (await sorgular.teslimBul(db, id, true))!;
    await teslimiKapat(db, k.id, t, miktar, t.surum, 'miktar');
  }
  return { ...await komuttaIsMalzemeleri(db, k, istasyonId), ...(acilanKartlar.length > 0 ? { acilanKartlar } : {}) };
}
