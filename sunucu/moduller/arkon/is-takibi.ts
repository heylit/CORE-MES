import type { Db } from '#cekirdek/db.ts';
import { kapsamdaMi, kisininKapsami } from '#cekirdek/kapsam.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { IsTakibiCevabi, TakipAdimi, TakipIsi, TakipMalzemesi } from '#paylasilan/sozlesme/is-takibi.ts';
import { istasyonlar, kisininIzinliIsMerkezleri, makineKisiAtamalari, makineler } from '../istasyonlar/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { canliKaynaklar, canliPlan } from '../plan/disari.ts';
import { istasyonKonumlari, istasyonlaraYoldaki, istasyonlardanEmirTeslimleri, istasyonlarinIsMalzemeleri, istasyonRezervPaylari } from '../stok/disari.ts';
import { hedefAdimlari, kisininAcikIsleri, planlanacakIsEmirleri, rotasizIsEmirleri, takipAdimlari, takipHazirliklari, type TakipAdimOkumasi } from '../uretim-emirleri/disari.ts';
import { adimCikanlari, adimDurumu, benimMi, gecikecekMi, girenAdet, girenElde, kalanAdet, malzemeOzeti, rezervliYerler, takipEylemleri, takipSirasi, takipSutunu, uretilenParcaMi, type IsYeri } from './is-takibi-kurallar.ts';
import { kisininIstasyonlari, rolGerekli } from './servis.ts';
import * as sorgular from './sorgular.ts';

// 4705: operatörün iş panosu. Kapsamdaki açık işler; girdiler sahibi modüllerin disari.ts'inden okunur, karar saf kurallardadır. Okuma yazmaz.
// Malzeme ve hazırlık yalnız kişinin kendi işlerinde ve istasyonlarında okunur: taşınan parçanın statüsü emir başına çözülür, bütün atölye
// için dakikada iki kez okumak pahalıdır; başka istasyonun işinde ayrıntı açılınca okunur.
type AcikIs = Pick<Awaited<ReturnType<typeof planlanacakIsEmirleri>>[number], 'id' | 'uretimEmriId' | 'emirNo' | 'malzemeNo' | 'adet' | 'adimAdedi' | 'teslim' | 'oncelik' | 'opNo' | 'ad' | 'kaynak' | 'istasyonId' | 'fiiliMakineId'>;

const yerOf = (tur: 'makine' | 'kisi', id: number): IsYeri => (tur === 'makine' ? { makineler: [id], kisiler: [] } : { makineler: [], kisiler: [id] });

// Fiilen çalışan makine, yoksa sahada verilen yer, yoksa canlı plan, yoksa iş emrinin kaynağı. Üretim panosu (4714) da aynı yeri gösterir.
export async function isYerleri(db: Db, isler: readonly Pick<AcikIs, 'id' | 'kaynak' | 'fiiliMakineId'>[]): Promise<Map<number, IsYeri>> {
  const idler = isler.map((i) => i.id);
  const plan = await canliKaynaklar(db, idler);
  const saha = new Map((await sorgular.sahaAtamalari(db, idler)).filter((s) => s.parcaNo === 0).map((s) => [s.isEmriId, yerOf(s.tur, s.id)]));
  return new Map(isler.map((i) => {
    if (i.fiiliMakineId !== undefined) return [i.id, yerOf('makine', i.fiiliMakineId)];
    const p = plan.get(i.id);
    const paylar = p === undefined ? [] : p.paylar ?? [p];
    const plandaki: IsYeri = { makineler: paylar.flatMap((x) => (x.makineId === null ? [] : [x.makineId])), kisiler: paylar.flatMap((x) => (x.kisiId === null ? [] : [x.kisiId])) };
    return [i.id, saha.get(i.id) ?? (paylar.length > 0 ? plandaki : i.kaynak === null ? { makineler: [], kisiler: [] } : yerOf(i.kaynak.tur, i.kaynak.id))];
  }));
}

export async function isTakibi(db: Db, kullanici: Kullanici, sorgu: { istasyon?: string | undefined }, simdi: number = Date.now()): Promise<IsTakibiCevabi> {
  await rolGerekli(db, kullanici);
  const kapsam = await kisininKapsami(db, kullanici.id, kisininIzinliIsMerkezleri);
  const istasyonById = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i]));
  const makineById = new Map((await makineler(db, { pasiflerDahil: true })).map((m) => [m.id, m]));
  const kapsamda = (istasyonId: number | null | undefined): istasyonId is number => {
    const i = istasyonId == null ? undefined : istasyonById.get(istasyonId);
    return i !== undefined && kapsamdaMi(kapsam, i.isMerkeziId);
  };
  // Okumalar sırayla: tek bağlantıda (işlem içinde) eşzamanlı sorgu pg'de kullanımdan kalkıyor.
  const isler: (AcikIs & { istasyonId: number })[] = [...await planlanacakIsEmirleri(db), ...await rotasizIsEmirleri(db)].flatMap((i) => (kapsamda(i.istasyonId) ? [{ ...i, istasyonId: i.istasyonId }] : []));
  const idler = isler.map((i) => i.id);
  const emirIdleri = [...new Set(isler.map((i) => i.uretimEmriId))];
  const yerler = await isYerleri(db, isler);
  const ben = {
    kisiId: kullanici.id, makineler: new Set((await makineKisiAtamalari(db, { kisiId: kullanici.id })).map((a) => a.makineId)),
    calistigi: new Set((await kisininAcikIsleri(db, kullanici.id)).flatMap((x) => (x.isEmriId === null ? [] : [x.isEmriId]))),
  };
  const istasyonlarim = await kisininIstasyonlari(db, kullanici.id);
  const cihazin = [...istasyonById.values()].find((i) => i.kod === sorgu.istasyon);
  if (cihazin !== undefined) istasyonlarim.add(cihazin.id);
  const benim = new Set(isler.filter((i) => benimMi({ isEmriId: i.id, ...yerler.get(i.id)! }, ben)).map((i) => i.id));
  const yakin = isler.filter((i) => benim.has(i.id) || istasyonlarim.has(i.istasyonId));

  const adimlar = await takipAdimlari(db, emirIdleri);
  const adimById = new Map([...adimlar.values()].flat().map((a) => [a.isEmriId, a]));
  const kunye = await hedefAdimlari(db, idler);
  const plan = new Map((await canliPlan(db, idler)).map((p) => [p.isEmriId, p]));
  const hazirlik = await takipHazirliklari(db, emireGore(yakin));
  const malzemeOkunur = islemVarMi(kullanici, 'stok.istek');
  const malzeme = malzemeOkunur ? await malzemeler(db, yakin, adimById) : new Map<number, TakipMalzemesi>();
  const cikan = malzemeOkunur ? await cikanlar(db, isler, adimlar) : new Map<number, number | null>();
  const adlar = await kisiAdlari(db, [...new Set([...yerler.values()].flatMap((y) => y.kisiler))]);
  const terminal = islemVarMi(kullanici, 'sayfa.uretim-terminali');

  const hedefler = new Map(isler.map((i) => [i.id, i.adimAdedi ?? i.adet]));
  const makineAdi = (id: number | null | undefined): string | null => (id == null ? null : makineById.get(id)?.kod ?? null);
  const satirlar = isler.flatMap((i): TakipIsi[] => {
    const a = adimById.get(i.id);
    const ist = istasyonById.get(i.istasyonId);
    if (a === undefined || ist === undefined) return [];
    const yer = yerler.get(i.id)!;
    const hedef = hedefler.get(i.id)!;
    const kalan = kalanAdet(hedef, a.tuketim);
    const m = malzeme.get(i.id) ?? null;
    const sutun = takipSutunu({ calisiyor: a.durum === 'calisiyor', baslatilabilir: a.baslatilabilir, malzeme: m, kalan });
    const verilen = cikan.get(i.id) ?? null;
    const verilecek = verilen === null ? null : Math.max(0, a.biten - verilen);
    const k = kunye.get(i.id);
    const p = plan.get(i.id);
    const bayrak = { benim: benim.has(i.id), istasyonum: istasyonlarim.has(i.istasyonId) };
    return [{
      isEmriId: i.id, emirId: i.uretimEmriId, emirNo: i.emirNo, opNo: i.opNo, opAd: i.ad, parcaNo: k?.parcaNo ?? null, parcaAd: k?.parcaAd ?? null,
      istasyonId: i.istasyonId, istasyon: ist.kod, istasyonAd: ist.ad, makine: makineAdi(yer.makineler[0]), makineId: yer.makineler[0] ?? null,
      kisiler: yer.kisiler.flatMap((id) => { const ad = adlar.get(id); return ad === undefined ? [] : [{ id, ad }]; }), ...bayrak,
      sutun, durum: adimDurumu(a.durum, a.calisma), bekleme: a.bekleme, acil: i.oncelik === 1, termin: i.teslim,
      baslar: p?.baslangic ?? null, biter: p?.bitis ?? null, gecikecek: gecikecekMi(p?.bitis ?? null, i.teslim),
      hedef, biten: a.biten, hatali: a.hatali, kalan, verilecek, malzeme: m, hazirlik: hazirlik.get(i.id) ?? null,
      eylemler: takipEylemleri({ sutun, ...bayrak, terminal, malzeme: m, verilecek }),
    }];
  }).sort(takipSirasi);
  return {
    an: new Date(simdi).toISOString(), malzemeOkunur, isler: satirlar,
    emirler: emirIdleri.map((emirId) => ({
      emirId,
      adimlar: (adimlar.get(emirId) ?? []).map((a): TakipAdimi => {
        const hedef = hedefler.get(a.isEmriId) ?? null;
        return {
          isEmriId: a.isEmriId, opNo: a.opNo, ad: a.ad, istasyon: a.istasyonId === null ? null : istasyonById.get(a.istasyonId)?.kod ?? null,
          makine: makineAdi(yerler.get(a.isEmriId)?.makineler[0] ?? a.makineId), fason: a.fason, durum: adimDurumu(a.durum, a.calisma), hedef,
          giren: a.fason ? a.gonderilen : hedef === null && a.durum !== 'tamam' ? null
            : girenAdet({ durum: a.durum, biten: a.biten, hatali: a.hatali, kalan: kalanAdet(hedef ?? 0, a.tuketim), elde: girenElde(malzeme.get(a.isEmriId) ?? null) }),
          biten: a.biten, hatali: a.hatali, cikan: cikan.get(a.isEmriId) ?? null,
        };
      }),
    })),
  };
}

const emireGore = (isler: readonly AcikIs[]): Map<number, number[]> => {
  const m = new Map<number, number[]>();
  for (const i of isler) m.set(i.uretimEmriId, [...(m.get(i.uretimEmriId) ?? []), i.id]);
  return m;
};

async function malzemeler(db: Db, isler: readonly (AcikIs & { istasyonId: number })[], adimById: ReadonlyMap<number, TakipAdimOkumasi>): Promise<Map<number, TakipMalzemesi>> {
  const istasyonIdleri = [...new Set(isler.map((i) => i.istasyonId))];
  const konumlar = await istasyonKonumlari(db, istasyonIdleri);
  const anahtar = (istasyonId: number, emirId: number, opNo: number): string => `${istasyonId}:${emirId}:${opNo}`;
  const okunan = await istasyonlarinIsMalzemeleri(db, istasyonIdleri);
  const emirsizde = okunan.flatMap((x) => x.malzemeler.flatMap((m) => (m.tasinan ? m.yerler.flatMap((y) => (y.buEmrin || y.istasyonId === null || y.istasyonId === x.istasyonId ? [] : [y.istasyonId])) : [])));
  const payAnahtari = (istasyonId: number, emirId: number, malzemeId: number, statuId: number | null | undefined): string => `${istasyonId}:${emirId}:${malzemeId}:${statuId ?? ''}`;
  const paylar = new Map<string, number>();
  for (const p of await istasyonRezervPaylari(db, [...new Set(emirsizde)])) {
    const a = payAnahtari(p.istasyonId, p.uretimEmriId, p.malzemeId, p.statuId);
    paylar.set(a, (paylar.get(a) ?? 0) + Number(p.miktar));
  }
  const girdiler = new Map(okunan.map((x) => [anahtar(x.istasyonId, x.uretimEmriId, x.opNo), x.malzemeler.map((m) => {
    const statuId = x.tasinanStatuleri.find((t) => t.malzemeId === m.malzemeId)?.statuId;
    return m.tasinan ? { ...m, yerler: rezervliYerler(m.yerler, (ist) => paylar.get(payAnahtari(ist, x.uretimEmriId, m.malzemeId, statuId)) ?? 0) } : m;
  })]));
  const yolda = new Map<string, Map<number, { miktar: number; sayi: number }>>();
  for (const t of await istasyonlaraYoldaki(db, istasyonIdleri)) {
    const a = `${t.istasyonId}:${t.uretimEmriId}`;
    yolda.set(a, (yolda.get(a) ?? new Map<number, { miktar: number; sayi: number }>()).set(t.malzemeId, { miktar: Number(t.miktar), sayi: t.sayi }));
  }
  return new Map(isler.flatMap((i): [number, TakipMalzemesi][] => {
    const a = adimById.get(i.id);
    return a === undefined ? [] : [[i.id, malzemeOzeti({
      kalan: kalanAdet(i.adimAdedi ?? i.adet, a.tuketim), istasyonId: i.istasyonId, cekilebilir: a.baslatilabilir || a.durum === 'calisiyor',
      girdiler: konumlar.has(i.istasyonId) ? girdiler.get(anahtar(i.istasyonId, i.uretimEmriId, i.opNo)) ?? [] : null,
      yolda: yolda.get(`${i.istasyonId}:${i.uretimEmriId}`) ?? new Map<number, { miktar: number; sayi: number }>(),
    })]];
  }));
}

async function cikanlar(db: Db, isler: readonly AcikIs[], adimlar: ReadonlyMap<number, readonly TakipAdimOkumasi[]>): Promise<Map<number, number | null>> {
  const urun = new Map(isler.map((i) => [i.uretimEmriId, i.malzemeNo]));
  const teslim = new Map<number, Map<number, { adet: number; baskaMalzeme: boolean }>>();
  const teslimler = await istasyonlardanEmirTeslimleri(db, [...urun.keys()]);
  const kartlar = await malzemeOzetleri(db, [...new Set(teslimler.map((t) => t.malzemeId))]);
  for (const t of teslimler) {
    const emrin = teslim.get(t.uretimEmriId) ?? new Map<number, { adet: number; baskaMalzeme: boolean }>();
    const o = emrin.get(t.istasyonId) ?? { adet: 0, baskaMalzeme: false };
    emrin.set(t.istasyonId, uretilenParcaMi({ ...t, birim: kartlar.get(t.malzemeId)?.birim ?? null }, urun.get(t.uretimEmriId)) ? { ...o, adet: o.adet + Math.round(Number(t.miktar)) } : { ...o, baskaMalzeme: true });
    teslim.set(t.uretimEmriId, emrin);
  }
  return new Map([...adimlar].flatMap(([emirId, l]) => [...adimCikanlari(l, teslim.get(emirId) ?? new Map<number, { adet: number; baskaMalzeme: boolean }>())]));
}
