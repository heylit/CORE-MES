import type { Db } from '#cekirdek/db.ts';
import type { IsEmriKaynagi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { adimliEmirAyrintisi, aralikAdetleri, isEmriSureOzeti, isEmriKontrolAdimiMi, uretimEmriOzeti, uretimEmriOzetleri } from '../uretim-emirleri/disari.ts';
import { gecerliAletVarMi } from '../kalibrasyon/disari.ts';
import { ekipmanHazirliklari, terminalOlcumAdaylari, terminalOlcumKarari, terminalOlcumleri } from './kurallar.ts';
import type { EkipmanHazirligi, OlcumAtlamaNedeni } from './kurallar.ts';
import { isEmriEkipmanlari, kullanilmisOpNolari, revizyonKunyeleri as revizyonKunyeleriSorgu } from './sorgular.ts';
export type { DurumRotaAdimi, DurumRotaRevizyonu, RotaAdimi, RotaRevizyonu } from './servis.ts';
export type { EtkinAdimSuresi } from './kurallar.ts';
export { yururluktekiRevizyonId, yururluktekiRevizyonIdleri } from './sorgular.ts';
// 5453: planlamanın onayladığı rework adımının şartnamesi, onayla aynı işlemde sabitlenir (kablolama).
export { ekAdimSartnameleriSabitle } from './servis.ts';
export { reworkSecenekleri } from './servis/sartname.ts';
export { yururlukteOperasyonlar } from './sorgular.ts';
// 4991: parçanın numara defterindeki bütün operasyonlar (rotadan kalkanlar dahil); yetki denetlemez.
export { operasyonDefteri } from './sorgular.ts';
export type { OperasyonKimligi, YururlukteOperasyon } from './sorgular.ts';
// 4072: Markalama istasyonundaki operasyonlar; bağı kablolama/markalama.ts kurar. Yetki denetlemez.
export { yururlukteKaynakAdimlari } from './sorgular.ts';
export type { KaynakAdimi } from './sorgular.ts';
// Emir bitti olayının dinleyicisi (B38); bağı kablolama.ts kurar (uretim-emirleri rotayı ithal edemez).
export { emirBittiYansit, isEmriKopyalandiYansit } from './servis.ts';
// İş emri bitti (2578 a): ölçüm emrin kapanmasını beklemeden yazılır.
export { adimBittiYansit } from './servis/sureler.ts';
// 3D Atölyesi süre kartı (3278 D): yürürlükteki rotanın talaşlı adımları, teorik işlem ve son ölçümler; bağı kablolama.ts kurar.
export { talasliAdimSureleri } from './servis/sureler.ts';
// Benzer parçadan ön rota (4405): yürürlükteki rota ön rota operasyon girdisine geri çevrilir; süre yalnız ölçülen ortanca (gösterim).
export { yururluktekiRotadanOnRota } from './servis/on-rota.ts';
export type { OnRotaTersi } from './servis/on-rota.ts';
export type { OnRotaTersAdimi } from './kurallar.ts';
// Adım başına teorik ve kabul bekleyen gerçekleşen süre: Proses parça dosyası okur (3290); yetki denetlemez.
export { sureler } from './servis/sureler.ts';
// Emre sabitlenen işlem şartnameleri (971 a): kalite, sevkiyat ve satın alma okur; tabloya yazmaz.
export { isEmriSartnameleri } from './servis.ts';
export type { IsEmriSartnamesi } from '#paylasilan/sozlesme/rota.ts';
// Emre sabitlenen talimat sürümünün adımları ve kontrol noktaları (989 a): terminal adım adım gösterir; tabloya yazmaz.
export { talimatMedyasi, talimatSurumuAdimlari } from './servis.ts';
// 3249-2 a: Adım Durumu'nun "Şablona da ekle"si; bağı kablolama.ts kurar (uretim-emirleri rotayı ithal edemez). Yetki denetlemez.
export { emreGelenSablonOzetleri, emreGelenSablonaAdimEkle } from './servis.ts';
// 3957: parça SOP'si operasyonun talimat sürümlerini, taslağını ve varsayılan şablonun adımlarını okur; yetki denetlemez, yazmaz.
export { talimatListesi, talimatSablonu } from './servis.ts';
export type { KontrolNoktasi, TalimatAdimi } from '#paylasilan/sozlesme/rota.ts';
export { acikRevizyonSayisi, adimBilesenleri, adimIlkParcaSecimleri, adimEtkinSureleri, adimEtkinSureleriToplu, durumRevizyonlari, emreKopyala, gecerliTalimat, gecerliTalimatlarToplu, revizyonOperasyonKimlikleri, revizyonlarinOperasyonKimlikleri, girdisiEksikRevizyonlar, revizyonGetir, revizyonKunyeleri, revizyonlar, urunAgaci, yururluktekiRevizyon } from './servis.ts';
// 5666: siparişten açılacak emrin alt parçaları (kablolama).
export { altParcaAgaci } from './servis.ts';
export { rotasiYazilanlar } from './sorgular.ts';
// 3755: emrin parça revizyonu uyarısı (rotanın yürürlüğe alındığı andaki çizim); kablolamada uretim-emirleri'ne bağlanır.
export { emirRotaKunyeleri, revizyonYururlukleri } from './servis.ts';
// 4944: Değişiklik Yönetimi emrin revizyonunu değişen rotanın revizyonuyla karşılaştırır; revizyon -> rota. Yetki denetlemez.
export async function revizyonRotalari(db: Db, idler: readonly number[]): Promise<Map<number, number>> {
  return idler.length === 0 ? new Map() : new Map((await revizyonRotalariOku(db, idler)).map((r) => [r.id, r.rotaId]));
}
// 5151: revizyonun yan yana yürüyen (dal içi) op numaraları; tek hatlı revizyonda boş küme. Yetki denetlemez.
export async function revizyonParalelOplari(db: Db, idler: readonly number[]): Promise<Map<number, Set<number>>> {
  const adimlar = new Map<number, Awaited<ReturnType<typeof adimGirenSayilari>>>();
  if (idler.length > 0) for (const a of await adimGirenSayilari(db, [...new Set(idler)])) adimlar.set(a.revizyonId, [...adimlar.get(a.revizyonId) ?? [], a]);
  return new Map([...adimlar].map(([id, l]) => {
    const onculler = oncullerCikar(l.map((a) => ({ ...a, devirAdedi: null })));
    return [id, paralelOpNolari(l.map((a, i) => ({ opNo: a.opNo, onculler: onculler[i]?.map((o) => o.opNo) ?? null })))];
  }));
}
import { oncullerCikar, paralelOpNolari } from '#paylasilan/sozlesme/rota-dal-kurali.ts';
import { adimGirenSayilari, revizyonRotalari as revizyonRotalariOku } from './sorgular.ts';
// 1476-E: çok katmanlı emirde düğümün patlatmadaki rota revizyonu ve malzemesi; yetki denetlemez.
export { patlatmaDugumleri, patlatmaRevizyonu } from './servis.ts';
// 4498 D2: patlatmanın düğüm satırları tüketen düğüm ve adımla; yetki denetlemez.
export { type PatlatmaTuketeni, patlatmaTuketenleri } from './servis.ts';
export type { PatlatmaDugumu } from './servis.ts';
export {
  adimMiktarlari, agaciAc, akisiCikar, akisliBaslayabilirMi, akisliIslenebilirAdet, etkinSure, girdiOlabilirMi, isEmriKaynagi, kaynaktakiSure, teorikSure, yeniOpNo,
} from './kurallar.ts';
// 3381: adımın türetilmiş operasyon kodu (TRN10) ve adı ("Torna 1. operasyon"); SmartES iş emrine yazar. Saf kural, yetki denetlemez.
export { operasyonKodlari, type OperasyonKodu } from './kurallar.ts';
// Emir adımlarının operasyon kodu ve adı (3385): emrin rota revizyonundan, operasyon kimliğiyle eşlenir.
export { isEmriOperasyonKodlari } from './servis.ts';
// 3D Atölyesi yüzey işaretlemesinin işlem listesi (2144, 2140-3); bağı kablolama.ts kurar, yetki denetlemez.
export { yuzeyIslemiAdimlari } from './servis.ts';
// Patlamış rota önizlemesinde ara adımın statülü kartı ve stoğu (2610 a); bağı kablolama.ts kurar (Reçete ve Rota rotayı ithal eder).
export { araHalCozucusuKaydet } from './servis.ts';
// 3908: Değişiklik Yönetimi'nin ECO kapısı yürürlüğe almada sorulur; bağı kablolama.ts kurar.
export { ecoKapisiKaydet, type RotaEcoKapisi } from './servis.ts';
// 4248 R: adımın giriş ve çıkış yeri için stok konumu okuyucusu (kod, tür, kullanımda); bağı kablolama.ts kurar.
export { konumOkuyucusuKaydet, type RotaKonumOkuyucusu } from './servis.ts';
// OP numaraları revizyonda yeniden dizildi (3252 b); Reçete ve Rota'nın (revizyon, OP) bağları adımını izler. Bağı kablolama.ts kurar.
export { opNumaralariDizildiDinle, type OpNumaralariDizildi } from './servis.ts';
export type { AraHalCozucusu, AraHalCozumu } from './servis.ts';
export { malzemeKartiIzleri } from './sorgular.ts';
// 4359: silinemeyen kartın rotadaki kullanımı (tür, sayı, ilk 3 örnek); bağı kablolama/malzemeler.ts kurar.
export { malzemeKartiKullanimi } from './servis.ts';
// 4248 R: iş emrinin rota adımından kopyalanan giriş ve çıkış yeri (emir açılırken yazılır, sonra değişmez). Yetki denetlemez.
export { isEmriYerleri } from './sorgular.ts';
// Adım yerinde seçilebilen konum türleri (kural rotada, seçiciyi Reçete ve Rota doldurur).
export { ADIM_YERI_TURLERI } from './kurallar.ts';
// Hazırlık matrisinin aparat ve ölçü aleti maddeleri (2893-4 a, yalnız uyarır): iş emrine rota adımından kopyalanan liste. Aparat
// stokta en az bir adetse (stok üst kattadır: okuyucuyu kablolama verir), ölçü aleti türünde kalibrasyonu geçerli alet varsa hazırdır; listesi boş iş emrinde madde gerekmez. Bağı kablolama.ts kurar.
export type StokAdetleri = (db: Db, malzemeIdler: number[]) => Promise<ReadonlyMap<number, { toplam: string }>>;
export async function isEmriAparatHazirliklari(db: Db, isEmriIdleri: readonly number[], stokAdetleri: StokAdetleri): Promise<Map<number, EkipmanHazirligi>> {
  const liste = await isEmriEkipmanlari(db, isEmriIdleri);
  const kartlar = [...new Set(liste.flatMap((x) => (x.tur !== 'olcu_aleti' && x.malzemeId !== null ? [x.malzemeId] : [])))];
  const stokta = kartlar.length === 0 ? new Map() : await stokAdetleri(db, kartlar);
  return ekipmanHazirliklari(isEmriIdleri, liste.flatMap((x) => (x.tur !== 'olcu_aleti' && x.malzemeId !== null ? [{ isEmriId: x.isEmriId, kimlik: x.malzemeId }] : [])),
    (id) => Number(stokta.get(id)?.toplam ?? 0) > 0);
}
export async function isEmriOlcuAletiHazirliklari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, EkipmanHazirligi>> {
  const liste = await isEmriEkipmanlari(db, isEmriIdleri);
  const gecerli = new Map<number, boolean>();
  for (const t of new Set(liste.flatMap((x) => (x.tur === 'olcu_aleti' && x.aletTuruId !== null ? [x.aletTuruId] : [])))) gecerli.set(t, (await gecerliAletVarMi(db, t)) === true);
  return ekipmanHazirliklari(isEmriIdleri, liste.flatMap((x) => (x.tur === 'olcu_aleti' && x.aletTuruId !== null ? [{ isEmriId: x.isEmriId, kimlik: x.aletTuruId }] : [])),
    (id) => gecerli.get(id) === true);
}

// 3199 (A): planın ikincil kaynak isteği. İş emrine kopyalanan listenin aparat ve takım satırları (kart, adet, aşama; 3652: tür); ölçü aleti ayrı
// okunur (isEmriAletIstekleri). Yetki denetlemez; çağıran plan kendi okuma yetkisiyle açar.
export interface IkincilKaynakIstegi { malzemeId: number; adet: number; asama: 'ayar_isleme' | 'isleme'; tur: 'aparat' | 'takim' }
export async function isEmriKaynakIstekleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, IkincilKaynakIstegi[]>> {
  const sonuc = new Map<number, IkincilKaynakIstegi[]>();
  if (isEmriIdleri.length === 0) return sonuc;
  for (const x of await isEmriEkipmanlari(db, isEmriIdleri)) {
    if (x.tur === 'olcu_aleti' || x.malzemeId === null) continue;
    sonuc.set(x.isEmriId, [...(sonuc.get(x.isEmriId) ?? []), { malzemeId: x.malzemeId, adet: x.adet, asama: x.asama, tur: x.tur }]);
  }
  return sonuc;
}

// Planın ölçü aleti isteği: iş emrinin ekipman listesindeki ölçü aleti satırları (alet türü). Aparat isteğinden ayrıdır; plan onu
// Kalibrasyon'daki kullanılabilir alet sayısıyla sayar (plan/girdi/ikincil.ts).
export async function isEmriAletIstekleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, number[]>> {
  const sonuc = new Map<number, number[]>();
  if (isEmriIdleri.length === 0) return sonuc;
  for (const x of await isEmriEkipmanlari(db, isEmriIdleri)) {
    if (x.tur !== 'olcu_aleti' || x.aletTuruId === null) continue;
    const l = sonuc.get(x.isEmriId) ?? [];
    if (!l.includes(x.aletTuruId)) sonuc.set(x.isEmriId, [...l, x.aletTuruId]);
  }
  return sonuc;
}

// Hazırlık matrisinin rota maddesi (2146-1 a, yalnız uyarır): emir, rotasının yürürlükteki revizyonuyla mı açıldı. Rotadan açılmamış
// emirde madde gerekmez; ürünün yürürlükte revizyonu yoksa ya da emir eski revizyonla açıldıysa eksiktir. Bağı kablolama.ts kurar.
export async function emirRotaHazirliklari(db: Db, emirIdleri: readonly number[]): Promise<Map<number, { durum: 'yok' | 'tamam'; secildi: boolean }>> {
  const emirler = [...(await uretimEmriOzetleri(db, emirIdleri)).values()];
  // Karşılaştırma emrin açıldığı rotanın yürürlükteki revizyonuyladır (3247 a): FAI rotasından açılan emir Standart'a göre "eski" sayılmaz.
  const kunyeler = await revizyonKunyeleriSorgu(db, [...new Set(emirler.flatMap((e) => (e.kaynakRotaRevizyonId === null ? [] : [e.kaynakRotaRevizyonId])))]);
  const yururlukte = new Map(kunyeler.map((k) => [k.id, k.yururlukteId]));
  return new Map(emirler.map((e) => [e.id, e.kaynakRotaRevizyonId === null || e.malzemeNo === null
    ? { durum: 'yok' as const, secildi: false }
    : { durum: yururlukte.get(e.kaynakRotaRevizyonId) === e.kaynakRotaRevizyonId ? 'tamam' as const : 'yok' as const, secildi: true }]));
}

// Arkon "Süre ölçülmedi" (2567): emrin bitmiş iş emirlerinden terminal ölçümüne girmeyenler ve nedenleri; ölçüt iş emri bitince yazılan
// ölçümle ortaktır (2578 a; terminalOlcumAdaylari, terminalOlcumKarari), emrin bitmesi beklenmez. Neden kayıtlı ölçümden değil, ölçümün
// kaynağından (süre özeti) okunur: biri yazılıp öteki atlandıysa da görünür. İş emirsiz emir yalnız bittiyse işaretlenir. Malzemesiz emir
// haritada yoktur. Yalnız istasyona verilen işin kaynağı boştur (4493). Yetki denetlemez, bağı çağıran kurar.
export type { OlcumAtlamaNedeni } from './kurallar.ts';
export interface OlcumAtlamasi { isEmriId: number; opNo: number; kaynak: IsEmriKaynagi | null; bitis: string | null; nedenler: OlcumAtlamaNedeni[] }
export async function olcumAtlamalari(
  db: Db, emirIdleri: readonly number[],
): Promise<Map<number, { emirNo: string; isEmirsiz: boolean; atlananlar: OlcumAtlamasi[] }>> {
  const sonuc = new Map<number, { emirNo: string; isEmirsiz: boolean; atlananlar: OlcumAtlamasi[] }>();
  for (const id of new Set(emirIdleri)) {
    const emir = await uretimEmriOzeti(db, id);
    if (emir === null || emir.malzemeNo === null) continue;
    const { isEmirleri } = await adimliEmirAyrintisi(db, id);
    const { rotada, rotadaYok } = terminalOlcumAdaylari(isEmirleri.filter((i) => !isEmriKontrolAdimiMi(i)), new Set(await kullanilmisOpNolari(db, emir.malzemeNo)));
    // Sayımı olan her iş emri haritadadır, türü ne olursa olsun.
    const sayimli = await aralikAdetleri(db, 'is_emri', rotada.map((i) => i.id), '-infinity', 'infinity');
    const atlananlar: OlcumAtlamasi[] = [];
    const ekle = (i: (typeof isEmirleri)[number], nedenler: OlcumAtlamaNedeni[]): void => {
      if (nedenler.length > 0) atlananlar.push({ isEmriId: i.id, opNo: i.opNo, kaynak: i.kaynak, bitis: i.bitis, nedenler });
    };
    for (const i of rotadaYok) ekle(i, ['rotada-yok']);
    for (const i of rotada) ekle(i, terminalOlcumKarari(terminalOlcumleri(await isEmriSureOzeti(db, i.id)), sayimli.has(i.id)).atlananlar);
    atlananlar.sort((a, b) => a.opNo - b.opNo || a.isEmriId - b.isEmriId);
    sonuc.set(id, { emirNo: emir.emirNo, isEmirsiz: emir.durum === 'bitti' && isEmirleri.length === 0, atlananlar });
  }
  return sonuc;
}

// 3272: siparişten açılan emrin türüne düşen rota; bağı kablolama.ts kurar (uretim-emirleri rotayı ithal edemez). Yetki denetlemez.
export { siparisAcilisiRotasi, revizyonunRotasi } from './servis.ts';

// Terminal: emre sabitlenen talimat sürümünün 3B sahnesi (3209 a); yetki denetlemez.
export { talimatSahnesi } from './servis.ts';
export type { TalimatSahnesi } from '#paylasilan/sozlesme/rota.ts';

// 3390-2: rota okuma işlemleri (talimat medyası ucunun yetkisi); Ortak Dosyalar hazır listesi bu listeyle süzer.
export { ROTA_OKUMA_ISLEMLERI } from './kurallar.ts';

// Talimat okuma defteri (3968 a): Terminal başlatma kapısı ve Üretim Hazırlık sütunu; yetki denetlemez, çağıran korur.
export { talimatOkunduYaz, talimatOkunmamisMi, talimatOkumaDurumlari, type TalimatKunyesi } from './servis/talimat-okuma.ts';
// Ön rotadan rota taslağı (3958-6 b): Proses'in "Rotaya aktar" komutu kendi işleminde çağırır (rota Proses'i ithal etmez). Açma
// rota.taslak-ac ister; önizleme yetki denetlemez, yazmaz ve açmayla aynı eşlemeyi kullanır.
export { onRotadanTaslakAc, onRotadanTaslakOnizle, type OnRotaAktarimi, type OnRotaAktarimSonucu, type OnRotaOnizlemesi, type OnRotaOnizlemeAdimi } from './servis/on-rota.ts';
export type { OnRotaAdimGirdisi, OnRotaBilesenGirdisi, OnRotaHatasi } from './kurallar.ts';
// 4531 D3: SmartES eşleştirmesinin rota adımları ve SmartES grubunun salt okunur emri (yalnız SmartES satırı olan adımlarla).
export { smartesEmriAc, smartesRotaAdimlari, type SmartesRotaAdimi } from './servis/smartes-emri.ts';

// 4970: Denetim Kaydı'nda kaydın görünen numarası; yetki denetlemez, çağıran uç denetler.
export * as denetimEtiketleri from './denetim-etiketi/sorgular.ts';
