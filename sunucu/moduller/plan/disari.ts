// Plan en üst modüldür (ADR 0006): plan başka modülü çağırır, başka modül plana yalnız buradan erişir. A4 (iş sırası tek kaynak):
// Arkon Planlama TMI işlerinin sırasını canlı plandan alır, sıralamayı kişinin plan taslağına yazar (P6). Taslaktaki sıra müdür
// canlıya alana kadar `canliSira`da görünmez.
import type { Db } from '#cekirdek/db.ts';
import { dogrulama, eskiSurum, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { kuyrukYazGovdesi, kuyrukYazKuyrugu, senaryoGovdesi, type KuyrukYazCevabi, type PlanAyari } from '#paylasilan/sozlesme/plan.ts';
import type { Cikmayan } from './cikarma-kurallar.ts';
import type { Kaynak } from './kurallar.ts';
import { ayarOku, bedelAyariOku, calismaSurumuYaz, bekleyenSiralar as bekleyenSiraSatirlari, canliAraliktakiIsler, canliYerlesimleri, makinelerinCanliIsleri, senaryo, senaryoAc as taslakAc, tabanOku, type TabanSatiri } from './sorgular.ts';
import {
  malzemeMaliyetiCozucusuKaydet, planMotoruCozucusuKaydet, tahminiMaliyetCozucusuKaydet,
  type PlanMotoruCozucusu, type PlanMotoruIstegi, type MalzemeMaliyetiCozucusu, type TahminiMaliyetCozucusu,
  kuyruklariYazIc, taslakYerlesimleri, type CikarilanIs,
} from './servis.ts';
export { calisanAdimlar, canliMakineAyrimlari, canliOzeti, canliSira, kuyruguSirala, taslaktakiler } from './servis.ts';
export type { CalisanAdim, PayIlerlemesi, PayIlerlemesiCozucusu } from './servis.ts';
// 3681: bölünmüş çalışan adımın pay ilerlemesi (kişi payında kişinin, makine payında makinenin sayımı) Üretim Emirleri'nden gelir; bağı kablolama.ts kurar.
export { payIlerlemesiCozucusuKaydet as payIlerlemesiCozucusu } from './servis.ts';

// 1979 (2003 c): adımların canlı plandaki yerleşmiş payları (bölünmüş işin parçaları); üretim emirleri terminalde payı olana izin verir
// (kablolama.ts). Bölünmemiş ya da canlıda olmayan adım haritada yoktur.
export interface CanliPay { no: number; adet: number; makineId: number | null; kisiId: number | null }
export async function canliPaylar(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, CanliPay[]>> {
  return new Map((await canliYerlesimleri(db, isEmriIdleri)).flatMap((y): [number, CanliPay[]][] => ((y.parcalar ?? []).length === 0 ? []
    : [[y.isEmriId, y.parcalar!.map((p) => ({ no: p.no, adet: p.adet, makineId: p.kaynak.tur === 'makine' ? p.kaynak.id : null, kisiId: p.kaynak.tur === 'kisi' ? p.kaynak.id : null }))]])));
}

// ADR 0018: ortak plan motoru (Reçete ve Rota) asıl plana yazan komutlarda saatleri verir; bağı kablolama.ts kurar, kayıtsızken Motor A.
export const planMotoruCozucusu = (cozucu: PlanMotoruCozucusu | null): void => planMotoruCozucusuKaydet(cozucu);
export type { PlanMotoruCozucusu, PlanMotoruIstegi };
// Canlı planın satın almaya yazılan malzeme ihtiyacı. Yetki denetlemez.
export { canliPlanIhtiyaclari } from './plan-ihtiyaci.ts';
export type { Kaynak } from './kurallar.ts';
export { PLAN_OKUMA_ISLEMLERI } from './kurallar.ts';
export type { YerlesimSatiri } from './sorgular.ts';

// Canlı plan ayarı (kural, yön, tampon, dondurma, personel kısıtı, taslak emirler); Reçete ve Rota bağlı durumuna okunur (kart #1186).
export const planAyariOku = (db: Db): Promise<PlanAyari> => ayarOku(db, null);
export type { PlanAyari };

// 6c: iş emrinin tahmini maliyeti (Proje maliyet) planın kâr riskine girer; bağı kablolama.ts kurar.
export const tahminiMaliyetCozucusu = (cozucu: TahminiMaliyetCozucusu | null): void => tahminiMaliyetCozucusuKaydet(cozucu);
export type { TahminiMaliyetCozucusu };

// 227 a: üretim emrinin plan malzeme maliyeti (Proje maliyet) planın katkı payından düşülür; bağı kablolama.ts kurar.
export const malzemeMaliyetiCozucusu = (cozucu: MalzemeMaliyetiCozucusu | null): void => malzemeMaliyetiCozucusuKaydet(cozucu);
export type { MalzemeMaliyetiCozucusu };
// 4370 D2: emrin kalemdeki gelir adedi (proje maliyetinin dağıtımı, PM-36a) kablolamayla gelir.
export { gelirAdetleriCozucusuKaydet as gelirAdetleriCozucusu, type GelirAdetleriCozucusu } from './servis.ts';


// 227 a: kâr riski oranının tek kaynağı plan bedel ayarıdır (müdür, 210 a); Proje maliyet buradan okur.
export const karRiskiOraniGun = async (db: Db): Promise<number> => (await bedelAyariOku(db)).karRiskiOraniGun;
export { acilSiparisOnaylandi } from './servis.ts';

// 33 a: taban plan, adımın ilk canlıya alınan yeri; hiç değişmez. Reçete ve Rota plan ile gerçekleşen sekmesine okur. Emrin ilk planı
// en küçük plan sürümlü satırlarıdır; sonradan plana giren adımın satırı kendi ilk canlı sürümünü taşır. Tabanı olmayan adım listede yoktur.
export const tabanPlani = (db: Db, g: { uretimEmriIdleri?: readonly number[]; isEmriIdleri?: readonly number[] }): Promise<TabanSatiri[]> =>
  tabanOku(db, g);
export type { TabanSatiri };
// Malzeme 360: malzemenin açık işlerdeki ihtiyacı, MRP sayfasıyla aynı hesap. Yetki denetlemez; bağı kablolama.ts kurar.
export { malzemeninIhtiyaci, type MalzemeIhtiyaci } from './mrp.ts';

// 781 a: plandan sapma plan modülünde hesaplanır (ADR 0006: plan Arkon'u okumaz); Arkon okur, kendi eşiğiyle olaya çevirir.
export { planSapmalari } from './sapma.ts';
export type { PlanSapmasi } from './sapma.ts';

// 750 a: adımın güncel canlı plandaki yeri; refakat kartı plan saatini ve gecikmeyi buradan gösterir. Canlıda olmayan adım listede yoktur;
// boş girdi sorgu atmaz.
export const canliPlan = async (db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; baslangic: string; bitis: string }[]> =>
  (isEmriIdleri.length === 0 ? [] : (await canliYerlesimleri(db, isEmriIdleri))
    .map((y) => ({ isEmriId: y.isEmriId, baslangic: y.baslangic.toISOString(), bitis: y.bitis.toISOString() })));

// 5657: üretim emirlerinin planlanan bitişi, Kokpit'in hesabıyla; bilinmiyorsa nedeni. Yetki denetlemez.
export { emirPlanBitisleri, planOkumaBellegiyle, type EmirPlanBitisi } from './emir-bitisi.ts';

// 5338: makinenin canlı plandaki işleri, başlama sırasıyla; bölünmüş işte makinenin kendi payının saatleri.
export async function makineninPlani(db: Db, makineId: number): Promise<{ isEmriId: number; baslangic: string; bitis: string }[]> {
  const isler = [...new Set((await makinelerinCanliIsleri(db, [makineId])).map((i) => i.isEmriId))];
  return (isler.length === 0 ? [] : await canliYerlesimleri(db, isler))
    .flatMap((y) => ((y.parcalar?.length ?? 0) > 0 ? y.parcalar! : [y]).filter((p) => p.kaynak.tur === 'makine' && p.kaynak.id === makineId)
      .map((p) => ({ isEmriId: y.isEmriId, baslangic: p.baslangic.toISOString(), bitis: p.bitis.toISOString() })))
    .sort((a, b) => a.baslangic.localeCompare(b.baslangic) || a.isEmriId - b.isEmriId);
}

// 4659: iş emirlerinin canlı plandaki kaynağı (bölünmüş işte ana satırın, yani ilk parçanın kaynağı); yerleşimi olmayan iş emri haritada yok.
// 4669: bölünmüş işte paylar da gelir (iki ya da daha çok parça); üretim emri ekranı bunları salt okunur gösterir, düzenleme planda kalır.
// 5657: yerin saatleri de gelir; bölünmüş işte ana satır zarftır (payların ilk başlangıcı, son bitişi).
interface CanliKaynak { makineId: number | null; kisiId: number | null; baslangic: string; bitis: string }
export const canliKaynaklar = async (db: Db, isEmriIdleri: readonly number[]): Promise<ReadonlyMap<number, CanliKaynak & { paylar?: (CanliKaynak & { adet: number })[] }>> => {
  const yerOf = (y: { kaynak: Kaynak; baslangic: Date; bitis: Date }): CanliKaynak => ({
    makineId: y.kaynak.tur === 'makine' ? y.kaynak.id : null, kisiId: y.kaynak.tur === 'kisi' ? y.kaynak.id : null, baslangic: y.baslangic.toISOString(), bitis: y.bitis.toISOString(),
  });
  return new Map((isEmriIdleri.length === 0 ? [] : await canliYerlesimleri(db, isEmriIdleri)).map((y) => [y.isEmriId, {
    ...yerOf(y),
    ...((y.parcalar?.length ?? 0) >= 2 ? { paylar: y.parcalar!.map((p) => ({ ...yerOf(p), adet: p.adet })) } : {}),
  }]));
};

// 147 a: Arkon'un kuyruk sırası taslağa düşer ve onayla canlıya geçer. İş emrini içeren, kaldırılmamış sıralama değişikliği olan açık ya da
// onaydaki taslaklar; Arkon operatöre "sıra onay bekliyor" gösterir. Yalnız tabanı güncel canlı sürüm olan taslak sayılır: başka bir taslak
// canlıya alınınca aynı tabandan açılmış olanlar bayatlar, onların sırası canlıdaki sıranın üstüne beklemez. Boş girdi boş döner.
export const bekleyenSiralar = (db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; senaryoId: number; durum: 'acik' | 'onayda' }[]> =>
  bekleyenSiraSatirlari(db, isEmriIdleri);

// 503 a: Reçete ve Rota çalışma planını kişiye yeni taslak olarak yazar. Yol plan uçlarınınkidir: taslağı açmak stüdyo, kuyruk yazmak plan
// yazma yetkisi ister (uçtaki gibi), gövde aynı şemalardan geçer, kuyruk yazmanın sürüm, kapsam ve dondurma denetimi kuyruklariYaz'dadır.
// Kişi çağıranın oturumudur; denetim kaydını çağıranın uç katmanı yazar.
// 507 2 a, 512 1 a: çalışmanın ek vardiyaları kabul edilmiştir; kuyruklarla aynı işlemde, onlardan önce taslağa geçer ve kapasiteye girer.
// Yazılamayan (sunucuda olmayan ya da kapsam dışı makine, kullanımda olmayan vardiya) atlanır. sabitler (B-2500-1): çalışmada sabitlenen
// işlerin `emirNo|opNo` anahtarı; önizlemedeki saatine konur ve kilitlenir. kilitAnlari: aynı işlerin kilidinin çalışmadaki saati.
// cikarilan (5388): planlamacının plandan çıkardığı işler; taslaktan kalkar. Yalnız onlar varsa kuyruk boş olabilir.
// calismaSurumu (4998): kuyrukların kurulduğu çalışma sürümü; çağıran okuduğu sürümü verir, burada yeniden okunmaz (araya yazma girmiş olabilir).
export async function calismaTaslagiYaz(db: Db, k: Kullanici, g: {
  ad: string; kuyruklar: unknown; calismaSurumu: number; planSurumu?: number; ekMesai?: readonly { makineId: number; gun: string; vardiyaId: number; personelId: number | null }[]; sabitler?: ReadonlySet<string>; kilitAnlari?: ReadonlyMap<string, number>; simdi?: number;
  cikarilan?: readonly CikarilanIs[];
}): Promise<{ cikmayan: Cikmayan[]; yazilmayanlar: Awaited<ReturnType<typeof kuyruklariYazIc>>['yazilmayanlar']; taslak: { id: number; surum: number }; yazilan: number; atlanan: number; ekMesai: { yazilan: number; atlanan: number }; itilen?: KuyrukYazCevabi['itilen']; yerlesmeyen?: KuyrukYazCevabi['yerlesmeyen']; yakinsamadi?: KuyrukYazCevabi['yakinsamadi'] }> {
  if (!islemVarMi(k, 'plan.studyo') || !islemVarMi(k, 'plan.yaz')) throw yetkiYok('Plan taslağı yazmak plan stüdyosu ve plan yazma yetkisi ister.');
  const ad = senaryoGovdesi.safeParse({ ad: g.ad });
  if (!ad.success) throw dogrulama(ad.error.issues[0]?.message ?? 'Geçersiz taslak adı.', 'ad');
  const cikarilan = g.cikarilan ?? [], bos = cikarilan.length > 0 && Array.isArray(g.kuyruklar) && g.kuyruklar.length === 0;
  const sema = kuyrukYazGovdesi.omit({ taslak: true });
  const govde = (bos ? sema.extend({ kuyruklar: kuyrukYazKuyrugu.array() }) : sema).safeParse({ kuyruklar: g.kuyruklar, planSurumu: g.planSurumu });
  if (!govde.success) throw dogrulama(govde.error.issues[0]?.message ?? 'Geçersiz kuyruk.', 'kuyruklar');
  const id = await taslakAc(db, ad.data.ad, null, k.id);
  const { cevap: y, ekMesai, cikmayan, yazilmayanlar } = await kuyruklariYazIc(db, k, { ...govde.data,  taslak: { id, surum: (await senaryo(db, id))!.surum }, ekMesai: [...(g.ekMesai ?? [])] }, true, g.sabitler, g.simdi, g.kilitAnlari, cikarilan);
  await calismaSurumuYaz(db, y.taslak, g.calismaSurumu);
  return { taslak: { id: y.taslak, surum: (await senaryo(db, y.taslak))!.surum }, yazilan: y.yazilan, atlanan: y.atlanan, ekMesai, cikmayan, yazilmayanlar, ...(y.itilen ? { itilen: y.itilen } : {}), ...(y.yerlesmeyen ? { yerlesmeyen: y.yerlesmeyen } : {}), ...(y.yakinsamadi ? { yakinsamadi: y.yakinsamadi } : {}) };
}

// 507 3 a: taslağın yerleşimleri ve kilitleri, Reçete ve Rota çalışmaya yazar. Taslağı okumak planı okuma yetkisi ister (GET /plan?taslak=
// ile aynı); sürüm verilirse taslak o sürümde olmalı (arada yazıldıysa eski sürüm).
export async function taslakYerlesimleriOku(db: Db, k: Kullanici, id: number, surum?: number) {
  if (!islemVarMi(k, 'plan.oku') && !islemVarMi(k, 'plan.yaz')) throw yetkiYok('Plan taslağını okumak plan okuma yetkisi ister.');
  const t = await taslakYerlesimleri(db, id);
  if (surum !== undefined && t.surum !== surum) throw eskiSurum();
  return t;
}

// Planlama ve ortak plan motoru bu modüldedir (658 b, ADR 0018). Planlama çalışmasının anahtarı ve haftalık ek mesai bütçesi (525 2 b).
export { ekMesaiButcesi, PLANLAMA_ANAHTARI } from './planlama-servis.ts';
export { motorYukle, planCoz, SUNUCU_KIPLERI } from './plan-motoru.ts';
export type { Motor, MotorDurumu, MotorPlani, MotorYerlesimi, PlanIstegi, SunucuKipi } from './plan-motoru.ts';
// planMotoruCozucusu kaydının karşılığı; bağ sunucu/kablolama.ts'te kurulur.
export { sunucuPlanCozucusu } from './plan-cozucusu.ts';

// Satış teklifi denemesi (Y4): siparişlerin teklif çözücüsü kaydının karşılığı; bağ sunucu/kablolama.ts'te kurulur.
export { teklifDene } from './planlama-servis.ts';
export type { SatisTaslagiGirdisi, TeklifDenemeGirdisi, TeklifDenemeSonucu, TeklifIslemi, TeklifKalemiGirdisi, TeklifKalemiSonucu } from './planlama-servis.ts';
export { malzemeKartiIzleri } from './sorgular.ts';
export { malzemeKartiKullanimi } from './kart-kullanimi.ts';

// 2319 (2311 S7): emir bitti ve fason dönüşü canlı planı "bayat" işaretler (yalnız işaret); bağ kablolama.ts'te. Okuma: son canlıya almadan
// sonraki olaylar ve makine duruşları.
export { emirBittiYansit as bayatEmirBittiYansit, emirIptalYansit as bayatEmirIptalYansit, adimBittiYansit as bayatAdimBittiYansit, fasonHareketiYansit as bayatFasonHareketiYansit, fasonGidisiDuzeltildiYansit as bayatFasonGidisiDuzeltildiYansit, isEmirleriDegistiYansit as bayatIsEmirleriDegistiYansit, satinAlmaTerminiYansit as bayatSatinAlmaTerminiYansit, vardiyaDuzeniYansit as bayatVardiyaDuzeniYansit, planBayatligi } from './bayat/servis.ts';
export type { BayatNedeni, BayatOlayi, PlanBayatligi } from './bayat/kurallar.ts';

// 2319 (2311 S10): Arkon periyodik bakımı plan girdisine duruş olarak girer; plan Arkon'u okumaz (ADR 0006), sağlayıcıyı kablolama.ts bağlar.
export { bakimCozucusuKaydet as bakimCozucusu, bakimAraliklariOku } from './bakim/servis.ts';
export type { BakimAraligi, BakimPlani } from './bakim/kurallar.ts';
export type { BakimCozucusu } from './bakim/servis.ts';
// 3199 (D): hazırlığın "Takım hazırla" maddesi; bağı kablolama.ts kurar.
export { isEmriTakimHazirlaDurumlari } from './takim-hazirla.ts';

// 3390-2: aralıkla kesişen canlı plan işleri (iş emri, makine, ilk başlangıç ISO). Yetki denetlemez; çağıran plan okumasıyla süzer.
export const canliPlanAraligi = async (db: Db, baslangic: Date, bitis: Date): Promise<{ isEmriId: number; makineId: number | null; baslangic: string }[]> =>
  (await canliAraliktakiIsler(db, baslangic, bitis)).map((x) => ({ isEmriId: x.isEmriId, makineId: x.makineId, baslangic: x.baslangic.toISOString() }));

// 4640: aralıkla kesişen canlı plan yerleri, bölünmüş işte her parça ayrı yer (adet parçanın adedi; bölünmemişte null). Yetki denetlemez;
// çağıran (Arkon Günlük hedef) kendi uç yetkisiyle okur. `butunParcalar`: aralıktaki bölünmüş işin aralık dışında kalan parçaları da gelir.
export interface CanliYer { isEmriId: number; kaynak: Kaynak; baslangic: Date; bitis: Date; adet: number | null }
export async function canliYerlerAraligi(db: Db, baslangic: Date, bitis: Date, butunParcalar = false): Promise<CanliYer[]> {
  const idler = [...new Set((await canliAraliktakiIsler(db, baslangic, bitis)).map((x) => x.isEmriId))];
  if (idler.length === 0) return [];
  return (await canliYerlesimleri(db, idler)).flatMap((y): CanliYer[] => (y.parcalar !== undefined && y.parcalar.length > 0
    ? y.parcalar.map((p) => ({ isEmriId: y.isEmriId, kaynak: p.kaynak, baslangic: p.baslangic, bitis: p.bitis, adet: p.adet }))
    : [{ isEmriId: y.isEmriId, kaynak: y.kaynak, baslangic: y.baslangic, bitis: y.bitis, adet: null }]))
    .filter((y) => butunParcalar || (y.baslangic < bitis && y.bitis > baslangic));
}

// Sağlık izlemesi (3668-1): iş parçacığı hesaplarının sayaçları; bellekte, süreç yeniden açılınca sıfırlanır.
export { planHesapDurumu, ISCI_BELLEK_SINIRI_MB } from './isci-izleme.ts';
export type { PlanHesapDurumu, HesapTuru, HesapTuruDurumu } from './isci-izleme.ts';
