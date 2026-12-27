import type { Db } from '#cekirdek/db.ts';
import { kapsamdaMi, kapsamSuzgeci, kisininKapsami } from '#cekirdek/kapsam.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { type HazirlikBolumu, type MakineBolumu, type PanoIsi, type UretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { panoOzeti } from '#paylasilan/uretim-hedefi.ts';
import { aktifMakineler, istasyonlar, kisininIzinliIsMerkezleri, makineDurumlari, makineKisiAtamalari } from '../istasyonlar/disari.ts';
import { adimIlkParcaKararlari } from '../kalite-merkezi/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { panoOeesi } from '../oee/disari.ts';
import { canliPaylar, canliPlan } from '../plan/disari.ts';
import { emirlerinHazirliklari, hedefAdimlari, kararBekleyenKaliteAdimlari, makineKullanimAraliklari, makinelerdekiIsler, makineSayimAnlari, plansizDurusAraliklari, planlanacakIsEmirleri, rotasizIsEmirleri, takipAdimlari, type TakipAdimOkumasi } from '../uretim-emirleri/disari.ts';
import { calismaTakvimleri, panoPlanliDuruslari, takvimAnahtari, type MakineDurusu } from '../vardiya/disari.ts';
import { anomaliOlaylari } from './anomali-zaman.ts';
import { eksikIsler } from './eksik-is/servis.ts';
import { gunlukHedefleri } from './gunluk-hedef.ts';
import { adimDurumu, gecikecekMi } from './is-takibi-kurallar.ts';
import { isYerleri } from './is-takibi.ts';
import { kmPlaniBagli } from './km-plan-ceviri.ts';
import { okuyabilirMi, tarihEkle } from './kurallar.ts';
import { belgeler, ilkParcaIsteyenler, kayitlar, rolGerekli } from './servis.ts';
import * as sorgular from './sorgular.ts';
import {
  acikCagrilar, bakimBolumuKur, bolumAcikMi, CAGRI_OMRU_MS, hazirlikSay, isDikkati, isPaketDurumu, isSirasi, istasyonDikkati, makineDikkati, makineDurumu, plansizDurusTopla, sapmaBolumuKur, siradakiPlanliDurus,
  type PanoBolumu, type PanoYerleri,
} from './uretim-panosu-kurallar.ts';

// 4714: Üretim'in tek panosu. Yeni hesap yapmaz: günlük hedef, sapma, eksik iş, OEE, hazırlık, çağrı ve bakım var olan işlevlerinden okunur.
// Her bölüm kendi ekranının işlemiyle açılır; kapalı bölüm okunmaz, null gelir. Okuma yazmaz.
type AcikIs = Pick<Awaited<ReturnType<typeof planlanacakIsEmirleri>>[number], 'id' | 'uretimEmriId' | 'emirNo' | 'malzemeNo' | 'adet' | 'adimAdedi' | 'teslim' | 'oncelik' | 'opNo' | 'ad' | 'kaynak' | 'fiiliMakineId'>
  & { istasyonId: number | null; kaynakRotaRevizyonId: number | null };
const KULLANIM_GUNU = 3;

export async function uretimPanosu(db: Db, kullanici: Kullanici, simdi: number = Date.now()): Promise<UretimPanosuCevabi> {
  const rol = await rolGerekli(db, kullanici);
  const acik = (b: PanoBolumu): boolean => bolumAcikMi(b, kullanici.islemler);
  const tarih = tesisGunu(simdi);
  const kapsam = await kisininKapsami(db, kullanici.id, kisininIzinliIsMerkezleri);
  // Okumalar sırayla: tek bağlantıda (işlem içinde) eşzamanlı sorgu pg'de kullanımdan kalkıyor.
  const istasyonById = new Map((await istasyonlar(db, { pasiflerDahil: true })).filter((i) => kapsamdaMi(kapsam, i.isMerkeziId)).map((i) => [i.id, i]));
  const makineler = (await aktifMakineler(db)).flatMap((m) => {
    const i = m.istasyonId === null ? undefined : istasyonById.get(m.istasyonId);
    return i === undefined ? [] : [{ id: m.id, kod: m.kod, ad: m.ad, istasyonId: i.id, istasyon: i.kod, istasyonAd: i.ad }];
  }).sort((a, b) => a.kod.localeCompare(b.kod, 'tr', { numeric: true }));
  const makineIdleri = makineler.map((m) => m.id);
  const makineVar = new Set(makineIdleri);
  const yerler: PanoYerleri = {
    istasyonlar: new Map([...istasyonById.values()].map((i) => [i.kod, i.id])), makineler: new Map(makineler.map((m) => [m.kod, m])),
    istasyonMakineleri: new Map([...istasyonById.keys()].map((id) => [id, makineler.filter((m) => m.istasyonId === id).map((m) => m.id)])),
  };

  // İstasyonu atanmamış iş makinesinin istasyonundadır. İkisi de yoksa planlamada kaynak bekler; Hazırlık listesindeki kuralla yalnız
  // hazırlık bölümünü gören ve iş merkezi kısıtı olmayan kişiye gelir.
  const yersizGorunur = acik('hazirlik') && kapsamSuzgeci(kapsam) === null;
  const adaylar = [...await planlanacakIsEmirleri(db), ...await rotasizIsEmirleri(db)].filter((i) => i.istasyonId == null || istasyonById.has(i.istasyonId));
  const isYeri = await isYerleri(db, adaylar);
  const makineIstasyonu = new Map(makineler.map((m) => [m.id, m.istasyonId]));
  const isler = adaylar.flatMap((i): AcikIs[] => {
    const istasyonId = i.istasyonId ?? isYeri.get(i.id)!.makineler.flatMap((id) => makineIstasyonu.get(id) ?? [])[0] ?? null;
    return istasyonId === null && !yersizGorunur ? [] : [{ ...i, istasyonId }];
  });
  const isIdleri = isler.map((i) => i.id);
  const adimById = new Map([...(await takipAdimlari(db, isler.map((i) => i.uretimEmriId))).values()].flat().map((a) => [a.isEmriId, a]));
  const kunye = await hedefAdimlari(db, isIdleri);
  const plan = new Map((await canliPlan(db, isIdleri)).map((p) => [p.isEmriId, p]));
  const kuyruk = new Map((await sorgular.kuyrukSiralari(db)).filter((k) => k.parcaNo === 0).map((k) => [k.isEmriId, k.sira]));
  const atamalar = (await makineKisiAtamalari(db, { tarih })).filter((a) => makineVar.has(a.makineId));
  const adlar = await kisiAdlari(db, [...new Set([...atamalar.map((a) => a.kisiId), ...[...isYeri.values()].flatMap((y) => y.kisiler)])]);
  const kisi = (id: number): { id: number; ad: string }[] => { const ad = adlar.get(id); return ad === undefined ? [] : [{ id, ad }]; };

  const satirlar = isler.flatMap((i): Omit<PanoIsi, 'dikkat'>[] => {
    const a = adimById.get(i.id);
    if (a === undefined) return [];
    const yer = isYeri.get(i.id)!;
    const k = kunye.get(i.id);
    const p = plan.get(i.id);
    return [{
      isEmriId: i.id, emirId: i.uretimEmriId, emirNo: i.emirNo, opNo: i.opNo, opAd: i.ad, parcaNo: k?.parcaNo ?? null, parcaAd: k?.parcaAd ?? null,
      istasyonId: i.istasyonId, istasyon: i.istasyonId === null ? null : istasyonById.get(i.istasyonId)!.kod,
      makineler: [...new Set(yer.makineler)].filter((id) => makineVar.has(id)), kisiler: yer.kisiler.flatMap(kisi),
      durum: adimDurumu(a.durum, a.calisma), bekleme: a.bekleme, baslatilabilir: a.baslatilabilir, acil: i.oncelik === 1,
      termin: i.teslim, baslar: p?.baslangic ?? null, biter: p?.bitis ?? null, gecikecek: gecikecekMi(p?.bitis ?? null, i.teslim),
      adet: i.adimAdedi ?? i.adet, biten: a.biten, hatali: a.hatali,
    }];
  }).sort(isSirasi(kuyruk));
  const makineIsleri = new Map(makineIdleri.map((id) => [id, satirlar.filter((s) => s.makineler.includes(id))]));

  const makineli = new Set(makineler.map((m) => m.istasyonId));
  const makinesiz = [...istasyonById.values()].filter((i) => !makineli.has(i.id));
  // Dünden başlar: gece yarısını aşan duruş bugün hâlâ sürüyor olabilir.
  const duruslar = await panoPlanliDuruslari(db, makinesiz.map((i) => i.id), { baslangic: tarihEkle(tarih, -1), bitis: tarihEkle(tarih, 1) });

  const panoAcik = acik('pano');
  const hedefler = panoAcik ? await gunlukHedefleri(db, { tarih }, simdi) : null;
  const bolumler = {
    makine: panoAcik ? await makineBolumu(db, kullanici, { simdi, tarih, makineIdleri, makineIsleri, adimById, yerler, duruslar: duruslar.makineler }) : null,
    hedef: hedefler === null ? null : { kaynaklar: hedefler.kaynaklar.filter((k) => kapsamdaMi(kapsam, k.isMerkeziId)) },
    sapma: acik('sapma') ? sapmaBolumuKur((await anomaliOlaylari(db, kullanici, simdi)).olaylar, (await eksikIsler(db, kullanici, simdi)).olaylar) : null,
    hazirlik: acik('hazirlik') ? await hazirlikBolumu(db, isler.filter((i) => adimById.has(i.id)), istasyonById, plan) : null,
    bakim: acik('bakim') && okuyabilirMi('maint', rol) ? bakimBolumuKur(await belgeler(db, kullanici, 'maint'), yerler, simdi) : null,
  };
  const istasyonSatirlari = makinesiz.map((i) => ({
    id: i.id, kod: i.kod, ad: i.ad, isler: satirlar.filter((s) => s.istasyonId === i.id && s.makineler.length === 0).map((s) => s.isEmriId),
    planliDurus: panoAcik ? siradakiPlanliDurus(duruslar.istasyonlar.filter((d) => d.istasyonId === i.id), simdi) : null, aktif: i.aktif,
  }));
  return {
    an: new Date(simdi).toISOString(), tarih,
    // Pasif istasyon yalnız kapanmamış çağrısı, arızası ya da işi varsa görünür.
    istasyonlar: istasyonSatirlari.map(({ aktif, ...i }) => ({ aktif, satir: { ...i, dikkat: istasyonDikkati(i, bolumler) } }))
      .filter((x) => x.aktif || x.satir.dikkat !== null || x.satir.isler.length > 0).map((x) => x.satir)
      .sort((a, b) => a.kod.localeCompare(b.kod, 'tr', { numeric: true })),
    makineler: makineler.map((m) => {
      const satir = { ...m, kisiler: atamalar.filter((a) => a.makineId === m.id).flatMap((a) => kisi(a.kisiId)), isler: makineIsleri.get(m.id)!.map((i) => i.isEmriId) };
      return { ...satir, dikkat: makineDikkati(satir, bolumler) };
    }),
    isler: satirlar.map((i) => ({ ...i, dikkat: isDikkati(i.isEmriId, bolumler) })),
    ...bolumler, ozet: panoOzeti(bolumler),
  };
}

async function makineBolumu(db: Db, kullanici: Kullanici, g: {
  simdi: number; tarih: string; makineIdleri: readonly number[]; makineIsleri: ReadonlyMap<number, readonly Omit<PanoIsi, 'dikkat'>[]>; adimById: ReadonlyMap<number, TakipAdimOkumasi>; yerler: PanoYerleri; duruslar: readonly MakineDurusu[];
}): Promise<MakineBolumu> {
  const acikIs = await makinelerdekiIsler(db, g.makineIdleri);
  const kullanim = await makineKullanimAraliklari(db, g.makineIdleri, new Date(g.simdi - KULLANIM_GUNU * 86_400_000).toISOString(), new Date(g.simdi).toISOString());
  const hal = new Map((await makineDurumlari(db)).map((d) => [d.makineId, d.durum]));
  const sayimlar = await makineSayimAnlari(db, g.makineIdleri, new Date(tesisGunBasi(g.tarih)).toISOString(), new Date(g.simdi).toISOString());
  const cagriKayitlari = await kayitlar(db, kullanici, 'calls', { baslangic: g.simdi - CAGRI_OMRU_MS });
  const oee = await panoOeesi(db, kullanici, g.simdi);
  const gorunen = new Set(g.makineIdleri);
  const bos = { oee: null, kullanilabilirlik: null, performans: null, kalite: null };
  return {
    durumlar: g.makineIdleri.map((makineId) => {
      const planliDurus = siradakiPlanliDurus(g.duruslar.filter((d) => d.makineId === makineId), g.simdi);
      return {
        makineId, planliDurus, hal: hal.get(makineId) ?? 'calisir', bugunHatali: (sayimlar.get(makineId) ?? []).reduce((t, s) => t + s.hurda + s.red, 0),
        ...makineDurumu({
          acikIs: acikIs.get(makineId)?.isEmriId ?? null, isler: g.makineIsleri.get(makineId)!, planliNeden: (id) => g.adimById.get(id)?.durusPlanli === true,
          kullanim: kullanim.get(makineId) ?? [], planliDurus, simdi: g.simdi,
        }),
      };
    }),
    oee: { tesis: oee?.tesis ?? bos, vardiyasiz: oee?.vardiyasiz ?? 0, makineler: (oee?.makineler ?? []).filter((m) => gorunen.has(m.makineId)) },
    cagrilar: acikCagrilar(cagriKayitlari, g.yerler, g.simdi),
    plansizDuruslar: await plansizDuruslar(db, [...g.yerler.istasyonMakineleri.keys()], g.tarih, g.simdi),
  };
}

async function plansizDuruslar(db: Db, istasyonIdleri: readonly number[], tarih: string, simdi: number): Promise<MakineBolumu['plansizDuruslar']> {
  const aralik = (a: { baslangic: string; bitis: string }) => ({ bas: Date.parse(a.baslangic), bit: Date.parse(a.bitis) });
  const duruslar = await plansizDurusAraliklari(db, istasyonIdleri, new Date(tesisGunBasi(tarih)).toISOString(), new Date(simdi).toISOString());
  const kaynaklar = istasyonIdleri.map((id) => ({ tur: 'istasyon' as const, id }));
  // Gece vardiyası dünün takvimindedir; bugüne düşen kısmı sayılır.
  const takvimler = await calismaTakvimleri(db, kaynaklar, { baslangic: tarihEkle(tarih, -1), bitis: tarih });
  return plansizDurusTopla(duruslar.map((d) => ({ istasyonId: d.istasyonId, ...aralik(d) })), new Map(kaynaklar.map((k) => {
    const t = takvimler.get(takvimAnahtari(k)) ?? null;
    return [k.id, t === null || t.vardiyaTanimli === false ? null : t.araliklar.map(aralik)];
  })));
}

async function hazirlikBolumu(db: Db, isler: readonly AcikIs[], istasyonById: ReadonlyMap<number, { tip: Parameters<typeof ilkParcaIsteyenler>[1][number]['istasyonTipi'] }>, plan: ReadonlyMap<number, unknown>): Promise<HazirlikBolumu> {
  const emirler = new Map<number, number[]>();
  for (const i of isler) emirler.set(i.uretimEmriId, [...(emirler.get(i.uretimEmriId) ?? []), i.id]);
  const idler = isler.map((i) => i.id);
  const haller = isler.length === 0 ? new Map() as Awaited<ReturnType<typeof emirlerinHazirliklari>> : await emirlerinHazirliklari(db, emirler);
  const kayitli = await sorgular.isEmriPaketPlanlari(db, idler);
  const paketler = new Map(kayitli.filter((p) => !p.parca).map((p) => [p.isEmriId, p]));
  // Biten payın paketi yeniden gönderilmez: eskimiş olması yapılacak iş değildir.
  const gonderilenler = kayitli.filter((p) => p.durum === 'published' && !p.bitti);
  const cizimsiz = new Set(gonderilenler.filter((p) => p.cizimsiz).map((p) => p.isEmriId));
  const degisen = new Set(gonderilenler.filter((p) => p.degisti).map((p) => p.isEmriId));
  const uyariyla = new Set(gonderilenler.filter((p) => p.uyari).map((p) => p.isEmriId));
  const eksikle = new Set(gonderilenler.filter((p) => p.eksikle).map((p) => p.isEmriId));
  // Bölmesi kaldırılmış ya da değişmiş işin eski parçası paket sayfasında ve terminalde açılmaz; kaydı da notu da sayılmaz.
  const parcalar = await canliPaylar(db, idler);
  const notlar = new Map<number, number>();
  for (const n of await sorgular.acikResimNotlari(db, idler)) {
    if (n.parcaNo === null || parcalar.get(n.isEmriId)?.some((p) => p.no === n.parcaNo)) notlar.set(n.isEmriId, (notlar.get(n.isEmriId) ?? 0) + n.adet);
  }
  const kaliteAdimlari = await kararBekleyenKaliteAdimlari(db, [...emirler.keys()]);
  const isteyen = await ilkParcaIsteyenler(db, isler.map((i) => ({ id: i.id, malzemeNo: i.malzemeNo, opNo: i.opNo, kaynakRotaRevizyonId: i.kaynakRotaRevizyonId, istasyonTipi: (i.istasyonId === null ? undefined : istasyonById.get(i.istasyonId))?.tip ?? null })));
  const kararlar = await adimIlkParcaKararlari(db, idler);
  return {
    isler: isler.map((i) => {
      const paket = paketler.get(i.id);
      return {
        isEmriId: i.id, ...hazirlikSay(haller.get(i.id) ?? []), ...(kaliteAdimlari.has(i.id) ? { terminaleGitmez: true } : {}),
        paket: isPaketDurumu(paket ?? null, new Map(kayitli.flatMap((p) => (p.isEmriId === i.id && p.parcaNo !== null ? [[p.parcaNo, p] as const] : []))), (parcalar.get(i.id) ?? []).map((p) => p.no)),
        gonderilecek: degisen.has(i.id) ? 'degisti' : cizimsiz.has(i.id) ? 'cizimsiz' : null, uyariylaGitti: uyariyla.has(i.id),
        eksikleGitti: eksikle.has(i.id), acikNot: notlar.get(i.id) ?? 0, planlanmadi: i.kaynakRotaRevizyonId !== null && !plan.has(i.id),
        kontrolPlani: !Array.isArray(paket?.plan) || paket.plan.length === 0 ? null : kmPlaniBagli(paket.plan) ? 'bagli' : 'bagsiz',
        ilkParca: kararlar.get(i.id)?.karar ?? (isteyen.has(i.id) ? 'bekliyor' : null),
      };
    }),
  };
}
