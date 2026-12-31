import type { Db } from '#cekirdek/db.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum, gecersiz, kapsamDisi, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type {
  DortSaatAyrintisi,
  CanliYerlesimCevabi, CanliyaAlCevabi, CanliyaAlmaGecmisiCevabi, CanliyaAlOnizlemesiCevabi, KaydirmaOnerisiCevabi, HizliDeneme, MotorFarki, MotorUyarilariCevabi, MotorYerlesimiCevabi, KuyrukYazCevabi, KuyrukYazGovdesi, OnizlemeCevabi, PlanAyari, PlanCanliOzeti, PlanCevabi, PlanKaynagi, BedelAyari, BedelAyariGovdesi, PlanSurumCevabi, SenaryolarCevabi, SiparisCarpaniCevabi, TaslakGirdisi,
  EkMesaiGovdesi, GeriGonderGovdesi, MotorKuraliGovdesi, OnayaGonderGovdesi, PlanEkMesai, PlanOnayKomutu, AdimNedenleriCevabi, PlanlanabilirlikCevabi, RotaPlanlanabilirlikCevabi,
} from '#paylasilan/sozlesme/plan.ts';
import { CANLI_DEGISTI, DORT_SAAT_RED_NEDENI, KAPALI_SAAT, PLAN_ONAY_KOMUTLARI, SONRADAN_BASLAYAN, type CanliDegistiAyrintisi, type KapaliSaatAyrintisi, type KapaliSaatIsi, type KilitCakismasiAyrintisi, type SonradanBaslayanAyrintisi } from '#paylasilan/sozlesme/plan.ts';
import { tesisGunBasi, tesisGunu, tesisSaati } from '#paylasilan/zaman.ts';
import { devirPartisi } from '#paylasilan/devir-kurali.ts';
import {
  aktifIstasyonlar, isMerkezleri, istasyonAdlari, istasyondakiMakineler, kapasiteKaynaklari, istasyonKisileri, istasyonlar as istasyonListesi, istasyonYetkinlikleri, kisininIzinliIsMerkezleri, makineDurumlari, makineDurumuYaz, makineGetir, makineler as makineListesi, makineYetkinlikleri, operasyonTipleri, planAyarlari,
} from '../istasyonlar/disari.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { genelGiderOrani, gunlukFaizGetir, kurlar } from '../finans/disari.ts';
import type { Makine } from '../istasyonlar/disari.ts';
import { cikmaKarari, cikmayanUyarilari, type CikanIs, type Cikmayan } from './cikarma-kurallar.ts';
import { yazilmayanSatirlari, type YazilmayanAdim } from './yazilmayan-kurallar.ts';
import type { AcikEkAdim } from './planlama-kurallar.ts';
import { kisiAdlari, kisileriListele } from '../kisiler/disari.ts';
import {
  adimKendiNedeni, adsizNeden, ekAdimKaynaksiz, ekAdimSuresiz, ekAdimTezgahsiz, emirAdimKontrolleri, hedef, hedefsizMi, hedefYok, insanliMakine, isMerkeziKapali, istasyonKisiVardiyasiz, istasyonPasif, istasyonYok, kaynakPasif, kisiMerkezdeKapali, kisiVardiyasiz, kontrolleriKur, makineYok, tezgahTakvimsiz,
  EMIR_BEKLEMEDE, NEDEN_OLCULEMEDI, PLANDA_YERSIZ, PLANDAN_CIKTI, ROTA_YUVALARI, ROTADA_YOK, sureBos, surenOncul, YETKI_DISI, yerlesmemeNedeni as yerlesmeme, yetkinKisiYok,
  type KontrolOlcusu, type KontrolYuvasi, type NedenKaynagi, type NedenSecenegi, type PlanlanamamaHedefi, type SurenEksigi, type YerlesmemeNedeni,
} from './planlanamama-kurallar.ts';
import { malzemeOzeti, malzemeOzetleri } from '../malzemeler/disari.ts';
import { numuneAdetleri, type NumuneAdedi } from '../kalite-merkezi/disari.ts';
import { firmaAra } from '../musteri-tedarikci/disari.ts';
import { siparisinProjeleri, siparistenProjeAc } from '../projeler/disari.ts';
import { DURUM_ANAHTARI } from '../recete-rota/disari.ts';
import { acikRevizyonSayisi, durumRevizyonlari, emreKopyala, girdisiEksikRevizyonlar, patlatmaDugumleri, revizyonGetir, revizyonlar as rotaRevizyonlari, yururluktekiRevizyonIdleri } from '../rota/disari.ts';
import type { DurumRotaAdimi, PatlatmaDugumu } from '../rota/disari.ts';
import { fasonSiparisTarihleri, fasonSuresiTahminleri } from '../satin-alma/disari.ts';
import { siparisKilitliAyrinti, siparisSatiriOzetleri, taslakSiparisAc } from '../siparisler/disari.ts';
import { dusukStokSayisi } from '../stok/disari.ts';
import {
  adimOnculleri, baslatmaYetkinlikIhlali, bekleyenEmirler, dagitilmamisTakvimler, emirlerinDugumleri, emirlerinIsEmriIdleri, emirlerinPatlatmalari, emirOnceligiYaz, isEmriKaynagiYaz, isEmriZamanlari, kontrolLotluAdimlar, smartesYonetilenEmirler, isEmriVarliklari, makineYetkinlikIhlali,
  emirSonlari, emirSonuDonusu, payYerleriDegisirken, planlanacakIsEmirleri, rotadanAdimAdetleri, toplamEmirleriniKilitle,
} from '../uretim-emirleri/disari.ts';
import { basladigiGunTakvimleri, calismaTakvimleri, gunlerinVardiyaTanimlari, gunYaz, isMerkeziKisiPaylari, planDuzenleri, takvimAnahtari, takvimGunleri, type TakvimKaynagi } from '../vardiya/disari.ts';
import type { BasladigiGun } from '../vardiya/disari.ts';
import type { AdimDugumu, EmirSonu, PlanIsEmri } from '../uretim-emirleri/disari.ts';
import {
  DORT_SAAT_GEREKCE_EN_COK, enUzunZincir, isiksizTezgahlar, kapaliKisitlar, kapaliSaatte, araliktanCikar, arkaArkaya, dortSaatGerekcesi, dortSaatIhlalleri, korunanIsler, kilitCakisani, emirTutari, katkiPaylari, calisilanParcalar, ilkTeslimAni, ilkTeslimUyarisi, oncelikCarpani, oncelikSinifi, ayniKaynak, cakisirMi, ustUsteBinerMi, dondurulacaklar, enErkenBaslangic, enErkenBitis, sinirdanOnce, sirayaAykiri, gostergeler, isSuresi, numuneliAdet, planNumunesi, parcaSuresi, calismaBasi, calismaBitisi, gercegeGoreTahmin,
  adetPayi, araliklaraEkle, ayarVeGecikme, bolmeAdetleri, EK_MESAI_HAFTA_SAAT, ekMesaiButcesi, vardiyaSaati, kapasiteBollugu, kapasiteKesri, kaynakAnahtari, kesisimDk, motorUyarilari, onayGecisiReddi, onayGecisleri, personelYuku, planMaliyeti, sabitYeri, sinirliGunSayisi, terminDakikasi, uyarilar, uzayanBosluk, verimliSure, kisiBaskaIstasyonda, yetkinlikUyarisi, yukYuzdesi,
  vardiyasiTanimsiz, kurulumBekliyor, kalanBaslangici, icAdimlar,
} from './kurallar.ts';
import type { OnayBaglami, PersonelMerkezi, YetkinlikVerisi } from './kurallar.ts';
import type { Aralik, BedelSatiri, DortSaatNedeni, Kaynak, MotorIsi, MotorOnculu, PlanNumunesi, PlanYeri, Sabit, Takvim, Yerlesim } from './kurallar.ts';
import { planBayatligi } from './bayat/servis.ts';
import { eksikStokDenetle } from './eksik-stok.ts';
import { planIhtiyaclariniBildir } from './plan-ihtiyaci.ts';
import { onayBekliyorBildir, onayBekliyorKapat, onaySonucuBildir } from './onay-bildirimi.ts';
import { hedefMotorAyari, taslagiGuncelSurumeBagla, taslakKuraliYaz } from './motor-ayari.ts';
import * as s from './sorgular.ts';
import { onayDefterSatiri } from './degisiklik-defteri-kurallar.ts';
import { degisimler, emirBitisleri } from './olcum-kurallar.ts';
import { emirDonusu, emrinBitisi, kayitGerekir, plandakiDisIsler, plandaSurenler, sondakiDonus, type DonusKaydi } from './fason-donusu-kurallar.ts';
import type { BolmeParcasi, DegisiklikSatiri, Hedef, ParcaSatiri, YerlesimSatiri } from './sorgular.ts';
import type { PlanBenzetimi } from './plan-girdisi.ts';

const DK = 60_000;
const GUN_DK = 24 * 60;
// Göstergelerin ve matrisin ufku: iki hafta.
const UFUK_GUN = 14;
const UFUK_DK = UFUK_GUN * GUN_DK;
// Motorun takvim ufku (vardiya en çok 366 gün okur).
export const TAKVIM_GUN = 365;
// Başka modülün verisini değiştiren denemeler: taslakta benzetilir, canlıya sahibin komutuyla yazılır (bağlanınca).
const BENZETIM = new Set(['oncelik', 'teslim', 'acil_emir', 'makine_ariza', 'gun_kapat']);
// Canlıya alınınca sahibinin komutuyla yazılır: kapalı gün vardiya takvimine, acil sipariş taslak sipariş (286 b), öncelik emre,
// arıza makine durumuna (281 a). Teslim denemesinin sahibi komutunu vermedi.
const CANLIYA_GECEN = new Set(['gun_kapat', 'acil_emir', 'oncelik', 'makine_ariza']);
const BENZETIM_SAHIBI: Record<string, string> = {
  oncelik: 'üretim emirleri', teslim: 'üretim emirleri', acil_emir: 'üretim emirleri', makine_ariza: 'istasyonlar (makine durumu)', gun_kapat: 'vardiya (takvim)',
};

// Emir önceliği ve başlangıcı uretim-emirleri'nin sonraki sürümüyle gelir (#417); gelene kadar boş.
// verim: makinenin istasyonunun plan ayarı (1 = %100); süre verime bölünür. Kişide 1.
interface KaynakBilgisi extends PlanKaynagi { isMerkeziId: number | null; verim: number }
// Taslak emir (ayar "taslak emirleri de planla") planda planlı iş gibi yerleşir; uyarıyla ayrılır.
type Is = Omit<PlanIsEmri, 'durum'> & { durum: 'planli' | 'basladi' | 'bitti' | 'iptal'; taslakEmir: boolean; urunKodu: string; urunAdi: string; rotaKaynaklari: Kaynak[]; rotaYerleri: { kaynak: RotaKaynagi; sureVar: boolean }[]; sureDk: number | null; ayarDk: number | null; devirDk: number | null; devirAyarDk: number | null; devirSonDk: number | null; motorOnculleri?: MotorOnculu[]; numune?: PlanNumunesi };
interface Baglam {
  simdi: number;
  // Okunduğu an, simdi'ye göre dakika. Canlı yazımda simdi planın kurulduğu ana çekilir (yazimAni); süren işin ileriye sıralanıp
  // sıralanmadığı yine gerçek şimdiye göre sorulur, yoksa arada başlamış iş eski bitişiyle gider.
  okumaDk: number;
  // Bugünün başı (UTC), simdi'ye göre dakika: günler ve matris buradan sayılır.
  gun0: number;
  hedef: Hedef;
  ayar: PlanAyari;
  isler: Map<number, Is>;
  // #1372: girensiz adımlı rotadan açılmış emir yerleşmez; emir no -> neden.
  rotaEksik: Map<string, string>;
  // 5528: emri açıldığı rota revizyonu okunamayan emirler; motor onları ürünün yürürlükteki rotasıyla dizer.
  rotasiOkunamayan: Set<number>;
  // 3250-2, 5528: motor emrin adımını emrin kendi revizyonundaki numarayla tanır; numarası emirdekinden ayrışan iş -> motordaki numarası
  // (operasyon kimliğiyle bulunur). O revizyonda olmayan iş eksi kimliğini alır: motor bulamaz, 'rotada-yok' yerleşmez.
  motorNo: Map<number, number>;
  kaynaklar: Map<string, KaynakBilgisi>;
  izinli: number[];
  kapaliGunler: number[];
  // 196 a: emrin sipariş satırının gecikme bedeli verisi (tutar, para birimi, ceza oranı); satırsız emir yok.
  // 5217: sonunda dış iş olan emirler ve taslağın (canlının) kayıtlı dönüşleri; iç işi kalmamış emir isler'de yoktur, burada vardır.
  disSon: { sonlar: EmirSonu[]; kayitlar: Map<number, DonusKaydi>; fasonGun: number };
  siparisSatirlari: Map<number, BedelSatiri & { siparisId: number; cezaTavaniOrani: string | null; miktar: string; termin: string | null }>;
  // 180: planın TL toplamını yalnız fiyatı görebilen görür.
  fiyatGorur: boolean;
  // Emrin katkı payı (kâr riskinin tabanı, 227 a), üretim emri kimliğiyle; çözücüler kayıtsızken boş. Fiyatı görmeyen kişide de okunur:
  // TL amacı (denetim #21) motorun sırasını değiştirir, plan bakanın yetkisine göre değişmemeli; tutarı yalnız fiyatı gören görür.
  katkilar: Map<number, string | null>;
  // 4370 D2: emrin gelire giren adedi (kalem en ilerideki emirden dağıtılır, PM-36a), üretim emri kimliğiyle; çözücü kayıtsızken ya da
  // emir haritada yoksa emrin adedi.
  gelirAdetleri?: Map<number, number> | null;
  // Bedel ayarı (209 a) taslakta da canlı plan ayarından okunur: senaryo bedeli değiştirmez.
  bedelAyari: BedelAyari;
  // 1383 a: finansın bugünkü TRY faizinin günlük yüzdesi; yoksa null ve bedel ayarındaki elle oran kullanılır.
  finansmanOraniGun: number | null;
  // 1397 a: plan gününün kurları (para birimi -> 1 birimin TL karşılığı); TRY her zaman 1. Kuru olmayan para birimi yoktur.
  kurlar: Map<string, number>;
  defter: DegisiklikSatiri[];
  // Vardiya takvimi (PL-03, PL-04), anahtar 'tur:id' (makine, kişi, iş merkezi); null: takvim yok, sürekli çalışır sayılır.
  takvimler: Map<string, Aralik[] | null>;
  // Takvimi null olan kaynağın vardiya modülündeki kapalı ve tatil günleri: sürekli çalışmadan yine düşülür.
  takvimsizKapali: Map<string, Aralik[]>;
  // PL-09: iş merkezinin adı ve istasyon ataması olan aktif kişileri, payıyla (o merkezdeki atama yüzdeleri toplamı / 100);
  // istasyonun operatör ihtiyacı (satırı yoksa 1).
  merkezler: Map<number, { kod: string; ad: string; kisiler: { kisiId: number; pay: number }[] }>;
  operator: Map<number, number>;
  nedenOlcusu: NedenOlcusu;
  // S3: bugün geçerli istasyon yetkinlikleri (kişi -> istasyonlar; yetkinliği tanımlanmamış kişi haritada yoktur) ve makine yetkinlikleri.
  yetkinlik: YetkinlikVerisi;
  // 3612: kişi -> bugünkü istasyonu (en büyük yüzdeli atama); atamasız kişi haritada yoktur.
  kisiIstasyonu: ReadonlyMap<number, number>;
  // Motorun yerleştiremediği bölünmüş işlerin parçaları (no, adet): bölme kalır, iş yerleşmemiş görünür.
  yersiz: Map<number, BolmeParcasi[]>;
  // İstasyonun aktif makineleri (kod sırasıyla): rota adımının istasyonu bunlara açılır; okunmamış istasyon sorulunca okunur.
  istasyonMakineleri: IstasyonMakineleri;
  // Denetim #23: çalışan adımın gerçekleşeni, iş emri kimliğiyle (dakikalar simdi'ye göre): başladığı an, kalan sürenin sayıldığı an (son
  // sayım, yoksa başlama) ve kalan adedin süresi (parça sayılmışsa ayar bitmiştir, düşülür). Yer okunurken saklı aralığın yerine geçer.
  gercek: Map<number, { baslangic: number | null; cikis: number | null; kalanDk: number; ayarDk: number }>;
  // Son başladığı (durdurulduysa döndüğü) andan sonra elle sıralanan süren işler (A4). Önceki sıra başlamadan yapılmış plandır.
  sureninSirasi: ReadonlySet<number>;
  // 393 d: çalışan adımın terminalde çalıştığı makine (açık kullanım), iş emri kimliğiyle. Yer okunurken saklı kaynağın yerine geçer.
  fiili: Map<number, Kaynak>;
  // 5616: sayımı bugünden önce kalan süren iş için kaynağın bugünden önceki çalışma aralıkları; öyle iş yoksa boştur.
  gecmis: GecmisCalisma;
  // 3050 a: bekletilmiş emirler (üretim emri kimliği). Motor önerisi bekleyen emrin başlamamış adımını taşımaz: yeri ileride ise yerinde sabit
  // kalır ve tezgâhı tutar, yeri yoksa ya da geçmişte kaldıysa yerleşmez ("emir beklemede"). Taşımak planlamacının elle kararıdır.
  bekleyenEmirler: Set<number>;
  // 3669: çalışmanın kapalı kısıtları. Süre ve yerleşim kayıtlı çalışmanın kapalı listesine uyar (kokpit ile canlı aynı süreyi kullanır).
  kapali: ReadonlySet<string>;
  // 4371 madde 2: iki satırlı teslim takvimi partilere dağıtılmamış emir (üretim emri kimliği) -> ilk teslim satırı.
  takvimIsaretleri: ReadonlyMap<number, { ilkTermin: string; ilkAdet: number }>;
}
// 5525: adımın kendi nedeninin ölçüsü. duzenler: bugünkü ve ileri vardiya düzenleri; iş merkezinin haftasında kullanımdaki vardiyaları ve
// kişinin vardiyası.
interface NedenOlcusu {
  istasyonlar: ReadonlyMap<number, { ad: string; isMerkeziId: number; aktif: boolean; insanli: boolean }>;
  merkezler: ReadonlyMap<number, string>;
  duzenler: readonly { merkez: ReadonlyMap<number, ReadonlySet<number>>; kisi: ReadonlyMap<number, number> }[];
  // Operasyon tipinin varsayılan istasyonu; istasyonu yazılmamış ek adımın adayları oradandır.
  tipIstasyonu: ReadonlyMap<number, number | null>;
}
// İstasyonun planda açıldığı kaynaklar: aktif makineleri, makinesi yoksa kişileri (1888 b).
type IstasyonMakineleri = Map<number, Kaynak[]>;

const dk = (b: Pick<Baglam, 'simdi'>, t: Date): number => (t.getTime() - b.simdi) / DK;
const tarih = (b: Pick<Baglam, 'simdi'>, d: number): Date => new Date(b.simdi + d * DK);
const gunTarihi = (b: Baglam, i: number): string => tesisGunu(tarih(b, b.gun0 + i * GUN_DK));
// Teslim günü tesiste biter; UTC gün sonu İstanbul'da ertesi gün 02:59'dur.
// 1401 a: termin anı günün TERMIN_SAATI'dir (motorla aynı tanım).
export const gunSonu = (gun: string): number => tesisGunBasi(gun) + terminDakikasi() * DK;
const teslimDk = (b: Pick<Baglam, 'simdi'>, teslim: string | null): number | null => (teslim ? (gunSonu(teslim) - b.simdi) / DK : null);

// Kaynaklar istasyonlar ve kişiler modüllerinin verisidir; kişinin istasyonu istasyonlar'dan. Pasif istasyondaki, arızalı ya da bakımdaki
// makine plana iş almaz. Plan ayarı satırı olmayan istasyonun verimi %100'dür.
async function kaynaklariOku(db: Db, istasyonMakineleri: IstasyonMakineleri): Promise<Map<string, KaynakBilgisi>> {
  const aktif = new Set((await aktifIstasyonlar(db)).map((i) => i.id));
  const ist = await istasyonListesi(db, { pasiflerDahil: true });
  const verim = new Map((await planAyarlari(db)).map((a) => [a.istasyonId, Number(a.verimYuzde) / 100]));
  const durmus = new Set((await makineDurumlari(db)).filter((d) => d.durum !== 'calisir').map((d) => d.makineId));
  const harita = new Map<string, KaynakBilgisi>();
  // Bütün makineler tek okumada, koda göre (istasyon başına okumayla aynı sıra).
  const istasyonunMakineleri = new Map<number, Makine[]>();
  for (const m of await makineListesi(db, { pasiflerDahil: true })) {
    if (m.istasyonId !== null) istasyonunMakineleri.set(m.istasyonId, [...(istasyonunMakineleri.get(m.istasyonId) ?? []), m]);
  }
  // 1888 b, 1891: insanlı istasyon (kapasite kaynağı "insan", 1891 A b) makineleri olsa da terminalin iş başlatmayı kabul ettiği kişilere
  // (istasyonda bugün yetkin olanlar) açılır, kimlik sırasıyla; öteki istasyon yalnız aktif makinelerine. Kaynağı girilmemiş istasyon makine sayılır.
  const istasyonunKisileri = new Map<number, Kaynak[]>();
  for (const a of [...await istasyonYetkinlikleri(db)].sort((x, y) => x.kisiId - y.kisiId)) {
    istasyonunKisileri.set(a.istasyonId, [...(istasyonunKisileri.get(a.istasyonId) ?? []), { tur: 'kisi', id: a.kisiId }]);
  }
  const kapasite = await kapasiteKaynaklari(db, ist.map((i) => i.id));
  for (const i of ist) {
    const makineler = istasyonunMakineleri.get(i.id) ?? [];
    istasyonMakineleri.set(i.id, kapasite.get(i.id) === 'insan' ? istasyonunKisileri.get(i.id) ?? [] : makineler.filter((m) => m.aktif).map((m) => ({ tur: 'makine', id: m.id })));
    for (const m of makineler) {
      harita.set(`makine:${m.id}`, { tur: 'makine', id: m.id, kod: m.kod, ad: m.ad, aktif: m.aktif && aktif.has(i.id) && !durmus.has(m.id),
        istasyon: { id: i.id, kod: i.kod, ad: i.ad }, isMerkeziId: i.isMerkeziId, verim: verim.get(i.id) ?? 1 });
    }
  }
  const kisiIst = new Map((await istasyonKisileri(db)).map((x) => [x.kisiId, x.istasyonId]));
  for (const k of await kisileriListele(db)) {
    const i = ist.find((x) => x.id === kisiIst.get(k.id));
    harita.set(`kisi:${k.id}`, { tur: 'kisi', id: k.id, kod: null, ad: k.ad, aktif: k.aktif && (!i || aktif.has(i.id)),
      istasyon: i ? { id: i.id, kod: i.kod, ad: i.ad } : null, isMerkeziId: i?.isMerkeziId ?? null, verim: 1 });
  }
  return harita;
}

const gunEkle = (tarih: string, gun: number): string => new Date(Date.parse(`${tarih}T00:00:00Z`) + gun * GUN_DK * DK).toISOString().slice(0, 10);

// Vardiya takvimi tek okumada. Takvimi null olan (iş merkezine bağlanamayan) ya da vardiyası tanımlanmamış kaynağın takvimi null'dır; ne
// sayılacağı anahtarTakvimi'ndedir (motor kayıtlıyken makine ve kişi çalışmaz, motorsuz kurulumda sürekli çalışır) ve plan uyarısı alır.
// Vardiyası ileride başlayan ya da kalkan kişinin vardiyasız günü kapalıdır (5605): plan motoru da kişiyi yalnız kendi vardiyasında çalıştırır.
// Tanımsızda tatil ve kapalı günler yine çalışma vermez, yoksa tek tatil günü bütün ufku boşaltırdı.
// 4300: kişinin el işi işin istasyonunun iş merkezi ve kişinin vardiyasıyla çalışır; kişi yetkin olduğu her insanlı istasyon için ayrıca
// okunur (anahtar kisi:<kişi>@<istasyon>, isTakvimi). Plan motorunun el tezgâhı aynı kuralladır (girdi.js rrCevir).
async function kisiIstasyonIstekleri(db: Db, kaynaklar: Map<string, KaynakBilgisi>): Promise<{ tur: 'kisi'; id: number; istasyonId: number }[]> {
  const yetkin = (await istasyonYetkinlikleri(db)).filter((y) => kaynaklar.get(`kisi:${String(y.kisiId)}`)?.aktif === true);
  if (yetkin.length === 0) return [];
  const insanli = new Set([...await kapasiteKaynaklari(db, [...new Set(yetkin.map((y) => y.istasyonId))])].filter(([, k]) => k === 'insan').map(([id]) => id));
  return yetkin.filter((y) => insanli.has(y.istasyonId)).map((y) => ({ tur: 'kisi' as const, id: y.kisiId, istasyonId: y.istasyonId }));
}
async function vardiyaOku(db: Db, simdi: number, kaynaklar: Map<string, KaynakBilgisi>) {
  const merkezIdleri = [...new Set([...kaynaklar.values()].flatMap((k) => (k.isMerkeziId === null ? [] : [k.isMerkeziId])))];
  const istekler = [...[...kaynaklar.values()].map((k) => ({ tur: k.tur, id: k.id })), ...merkezIdleri.map((id) => ({ tur: 'is-merkezi' as const, id })),
    ...await kisiIstasyonIstekleri(db, kaynaklar)];
  const { takvimler, takvimsizKapali } = takvimleriCevir(await takvimleriOku(db, simdi, istekler), simdi);
  const kisiler = await merkezPersoneli(db, kaynaklar);
  const merkezler = new Map((await isMerkezleri(db, { pasiflerDahil: true })).filter((m) => merkezIdleri.includes(m.id))
    .map((m) => [m.id, { kod: m.kod, ad: m.ad, kisiler: [...(kisiler.get(m.id) ?? new Map())].map(([kisiId, sent]) => ({ kisiId, pay: sent / 10000 })) }]));
  const operator = new Map((await planAyarlari(db)).map((a) => [a.istasyonId, Number(a.operatorIhtiyaci)]));
  return { takvimler, takvimsizKapali, merkezler, operator, nedenOlcusu: await nedenOlcusuOku(db) };
}
async function nedenOlcusuOku(db: Db): Promise<NedenOlcusu> {
  const liste = await istasyonListesi(db, { pasiflerDahil: true });
  const kapasite = await kapasiteKaynaklari(db, liste.map((i) => i.id));
  const { bugunku, ileri } = await planDuzenleri(db);
  return {
    istasyonlar: new Map(liste.map((i) => [i.id, { ad: i.ad, isMerkeziId: i.isMerkeziId, aktif: i.aktif, insanli: kapasite.get(i.id) === 'insan' }])),
    merkezler: new Map((await isMerkezleri(db, { pasiflerDahil: true })).map((m) => [m.id, m.ad])),
    duzenler: [bugunku, ...ileri].map((d) => {
      const acik = new Set(d.vardiyalar.filter((v) => v.aktif).map((v) => v.id));
      const merkez = new Map<number, Set<number>>();
      for (const m of d.matris) if (acik.has(m.vardiyaId)) merkez.set(m.isMerkeziId, (merkez.get(m.isMerkeziId) ?? new Set()).add(m.vardiyaId));
      return { merkez, kisi: new Map(d.kisiVardiyalari.map((x) => [x.kisiId, x.vardiyaId])) };
    }),
    tipIstasyonu: new Map((await operasyonTipleri(db, { pasiflerDahil: true })).map((t) => [t.id, t.varsayilanIstasyonId])),
  };
}
const takvimleriOku = (db: Db, simdi: number, istekler: readonly TakvimKaynagi[], yalnizDuzen = false) => {
  const baslangic = tesisGunu(simdi);
  return calismaTakvimleri(db, istekler, { baslangic, bitis: gunEkle(baslangic, TAKVIM_GUN) }, yalnizDuzen, true);
};
function takvimleriCevir(okunan: Awaited<ReturnType<typeof takvimleriOku>>, simdi: number) {
  const takvimler = new Map<string, Aralik[] | null>();
  const takvimsizKapali = new Map<string, Aralik[]>();
  // Aynı düzendeki kaynakların anları aynıdır: her an bir kez çözülür.
  const dakikalar = new Map<string, number>();
  const dakikasi = (iso: string): number => {
    let x = dakikalar.get(iso);
    if (x === undefined) dakikalar.set(iso, x = (Date.parse(iso) - simdi) / DK);
    return x;
  };
  for (const [anahtar, t] of okunan) {
    const tanimsiz = vardiyasiTanimsiz(t);
    takvimler.set(anahtar, tanimsiz || t === null ? null : t.araliklar.map((a) => ({ baslangic: dakikasi(a.baslangic), bitis: dakikasi(a.bitis) })));
    const kapali = tanimsiz && t ? t.gunler.filter((g) => g.kapali !== null).map((g) => ({ baslangic: (tesisGunBasi(g.tarih) - simdi) / DK, bitis: (tesisGunBasi(g.tarih) - simdi) / DK + GUN_DK })) : [];
    if (kapali.length > 0) takvimsizKapali.set(anahtar, kapali);
  }
  return { takvimler, takvimsizKapali };
}

// 5616: plan takvimi bugünden başlar. Son sayımı bugünden önce olan süren işin kalanından aradaki çalışma da düşsün diye kaynağın o günlerdeki
// çalışma aralıkları ayrıca okunur (gece yarısında kesilir: bugüne taşan gece vardiyası plan takvimindedir). Kabul edilmiş ek vardiya canlı
// plandandır: taslak geçmişi değiştirmez. Daha eski sayım GECMIS_GUN önceden sayılır. sayimlar: süren işlerin sayım anları (ms).
const GECMIS_GUN = 31;
type GecmisCalisma = ReadonlyMap<string, Aralik[]>;
async function gecmisCalismaOku(db: Db, simdi: number, sayimlar: readonly number[], istekler: () => readonly TakvimKaynagi[]): Promise<GecmisCalisma> {
  const bugun = tesisGunu(simdi), gunBasi = tesisGunBasi(bugun), enEski = gunEkle(bugun, -GECMIS_GUN);
  const eskiler = sayimlar.filter((x) => x < gunBasi);
  if (eskiler.length === 0) return new Map();
  const ilk = tesisGunu(Math.min(...eskiler)), baslangic = ilk < enEski ? enEski : ilk;
  const okunan = takvimleriCevir(await calismaTakvimleri(db, istekler(), { baslangic, bitis: gunEkle(bugun, -1) }, false, true), simdi);
  const { takvimler } = await ekMesaiTakvimde(db, null, simdi, okunan);
  const son = (gunBasi - simdi) / DK, ilkDk = (tesisGunBasi(baslangic) - simdi) / DK;
  return new Map([...takvimler].map(([a, t]) => [a, araliktaKal(t ?? [], ilkDk, son)]));
}
const araliktaKal = (t: readonly Aralik[], bas: number, son: number): Aralik[] =>
  t.flatMap((x) => (x.bitis > bas && x.baslangic < son ? [{ baslangic: Math.max(x.baslangic, bas), bitis: Math.min(x.bitis, son) }] : []));

// 512 1 a: kabul edilmiş ek vardiya makinenin takvimine eklenir (gün başı + vardiya başlangıcı, vardiya süresince). Takvimi tanımsız
// (sürekli çalışan) makineye eklenmez; kişi takvimi değişmez. Saat o günün vardiya tanımındandır (4931), satır yazıldıktan sonra değişse de; o gün
// kullanımda olmayan vardiya saat eklemez.
async function ekMesaiTakvimde<T extends { takvimler: Map<string, Aralik[] | null> }>(db: Db, hedef: Hedef, simdi: number, v: T): Promise<T> {
  const satirlar = await s.ekMesailer(db, hedef);
  if (satirlar.length === 0) return v;
  const vardiyalar = await gunlerinVardiyaTanimlari(db, satirlar.map((x) => x.gun));
  const ek = new Map<string, Aralik[]>();
  for (const x of satirlar) {
    const vr = vardiyalar.get(x.gun)?.find((y) => y.id === x.vardiyaId);
    if (!vr?.aktif) continue;
    const bas = (tesisGunBasi(x.gun) - simdi) / DK + Number(vr.baslangic.slice(0, 2)) * 60 + Number(vr.baslangic.slice(3, 5));
    const a = `makine:${String(x.makineId)}`;
    ek.set(a, [...(ek.get(a) ?? []), { baslangic: bas, bitis: bas + vardiyaSaati(vr.baslangic, vr.bitis) * 60 }]);
  }
  const takvimler = new Map(v.takvimler);
  for (const [a, l] of ek) { const t = takvimler.get(a); if (t) takvimler.set(a, araliklaraEkle(t, l)); }
  return { ...v, takvimler };
}

// Kişi kart #1324 kararıyla atama yüzdesi kadar sayılır: iki iş merkezine %50 atanan kişi ikisinde yarımdır. Paylar vardiya modülünün tek
// tanımından gelir (istasyon, makine ve ekip ataması); pasif kişi ve pasif istasyon sayılmaz.
async function merkezPersoneli(db: Db, kaynaklar: Map<string, KaynakBilgisi>): Promise<Map<number, Map<number, number>>> {
  const sonuc = new Map<number, Map<number, number>>();
  for (const [m, l] of await isMerkeziKisiPaylari(db)) {
    const aktif = new Map([...l].filter(([kisiId]) => kaynaklar.get(`kisi:${kisiId}`)?.aktif === true));
    if (aktif.size > 0) sonuc.set(m, aktif);
  }
  return sonuc;
}

async function yetkinlikOku(db: Db): Promise<YetkinlikVerisi> {
  const h = new Map<number, Set<number>>();
  for (const y of await istasyonYetkinlikleri(db)) h.set(y.kisiId, (h.get(y.kisiId) ?? new Set()).add(y.istasyonId));
  return { istasyon: h, makine: await makineYetkinlikleri(db) };
}
const TERMINAL_YETKINLIGI = { istasyon: baslatmaYetkinlikIhlali, makine: makineYetkinlikIhlali };

const verimi = (b: Baglam) => (k: Kaynak): number => b.kaynaklar.get(kaynakAnahtari(k))?.verim ?? 1;

async function kaynakBilgisi(db: Db, b: Baglam, k: Kaynak): Promise<KaynakBilgisi | null> {
  const v = b.kaynaklar.get(kaynakAnahtari(k));
  if (v) return v;
  if (k.tur === 'makine') {
    const m = await makineGetir(db, k.id);
    if (m) return { tur: 'makine', id: m.id, kod: m.kod, ad: m.ad, aktif: m.aktif, istasyon: null, isMerkeziId: null, verim: 1 };
  }
  return null;
}

// "Başladı" iş emrinin (adımın) durumudur: emrin bir adımı çalışınca bekleyen adımları hâlâ taşınır ve sıralanır. uretim-emirleri durumu emir
// düzeyinde verir; adımın kendi durumu satırdadır.
const adimDurumuyla = (i: PlanIsEmri): PlanIsEmri => (i.durum !== 'basladi' || i.adimDurumu === 'calisiyor' ? i : { ...i, durum: 'planli' });

type RotaOnbellek = Map<number, Awaited<ReturnType<typeof revizyonGetir>>>;
async function rotalariDoldur(db: Db, rotalar: RotaOnbellek, idler: readonly number[]): Promise<void> {
  const eksik = [...new Set(idler)].filter((id) => !rotalar.has(id));
  if (eksik.length === 0) return;
  const okunan = await rotaRevizyonlari(db, eksik);
  for (const id of eksik) rotalar.set(id, okunan.get(id) ?? null);
}
type RotaKaynagi = NonNullable<Awaited<ReturnType<typeof revizyonGetir>>>['adimlar'][number]['adaylar'][number]['kaynak'];

// İstasyona bağlı adımda makineyi planlayıcı seçer: istasyon, aktif makinelerinin her birine açılır (#1184). 1888 b: makinesi olmayan
// (insanlı) istasyon bugün atanmış kişilerine açılır (kaynaklariOku); kişi motorda el tezgâhıyla dizilir.
async function planKaynaklari(db: Db, kaynaklar: readonly RotaKaynagi[], istasyonMakineleri: IstasyonMakineleri): Promise<Kaynak[]> {
  const sonuc: Kaynak[] = [];
  for (const k of kaynaklar) {
    if (k.tur !== 'istasyon') { sonuc.push({ tur: k.tur, id: k.id }); continue; }
    if (!istasyonMakineleri.has(k.id)) istasyonMakineleri.set(k.id, (await istasyondakiMakineler(db, k.id)).map((m) => ({ tur: 'makine', id: m.id })));
    sonuc.push(...istasyonMakineleri.get(k.id)!);
  }
  return sonuc;
}
const isEmriKaynagi = (k: RotaKaynagi | null): PlanIsEmri['kaynak'] => (k === null || k.tur === 'istasyon' ? null : { tur: k.tur, id: k.id });
// Emir başına düğümler ve düğümün patlatmada donmuş revizyonu (düğüm yolu -> revizyon).
interface DugumOnbellek { emirler: Map<number, Map<number, AdimDugumu>>; revizyonlar: Map<number, ReadonlyMap<string, PatlatmaDugumu>> }
const dugumOnbellegi = (): DugumOnbellek => ({ emirler: new Map(), revizyonlar: new Map() });
export async function dugumRevizyonlari(db: Db, emirIdleri: readonly number[]): Promise<DugumOnbellek['revizyonlar']> {
  const patlatmalar = await emirlerinPatlatmalari(db, emirIdleri);
  const dugumler = await patlatmaDugumleri(db, [...patlatmalar.values()]);
  return new Map([...patlatmalar].flatMap(([emirId, p]) => { const d = dugumler.get(p); return d === undefined ? [] : [[emirId, d] as const]; }));
}
async function dugumleriDoldur(db: Db, dugumler: DugumOnbellek, emirIdleri: readonly number[]): Promise<void> {
  const eksik = [...new Set(emirIdleri)].filter((id) => !dugumler.emirler.has(id));
  if (eksik.length > 0) for (const [id, d] of await emirlerinDugumleri(db, eksik)) dugumler.emirler.set(id, d);
}
// İşlerin rotaları ve (kök rotada adımı olmayanların) düğüm rotaları işlerden önce tek turda okunur: iş başına okuma olmasın.
async function isRotalariniDoldur(db: Db, isler: readonly PlanIsEmri[], rotalar: RotaOnbellek, dugumler: DugumOnbellek): Promise<void> {
  await rotalariDoldur(db, rotalar, isler.map((i) => i.kaynakRotaRevizyonId));
  const rotasiz = isler.filter((i) => i.uretimEmriId > 0 && !(rotalar.get(i.kaynakRotaRevizyonId)?.adimlar ?? []).some((a) => rotaAdimiMi(a, i)));
  await dugumleriDoldur(db, dugumler, rotasiz.map((i) => i.uretimEmriId));
  const katmanli = [...new Set(rotasiz.map((i) => i.uretimEmriId))].filter((id) => (dugumler.emirler.get(id)?.size ?? 0) > 0 && !dugumler.revizyonlar.has(id));
  if (katmanli.length === 0) return;
  for (const [id, d] of await dugumRevizyonlari(db, katmanli)) dugumler.revizyonlar.set(id, d);
  await rotalariDoldur(db, rotalar, katmanli.flatMap((id) => [...dugumler.revizyonlar.get(id)?.values() ?? []].map((d) => d.revizyonId)));
}
// Çok katmanlı emrin alt düğüm adımı (RR-7) kök rotada yoktur (emirde 1010, rotada 10): adımı, düğümün patlatmada donmuş
// revizyonunda bulunur (kimliksiz iş emrinde kaynak op numarasıyla). Bulunmazsa rota adımı yok sayılır (kaynaksız kalır).
function dugumAdimi(i: PlanIsEmri, rotalar: RotaOnbellek, dugumler: DugumOnbellek) {
  const d = dugumler.emirler.get(i.uretimEmriId)?.get(i.opNo);
  // 5773: elle eklenen iş önündeki adımın düğümünü taşır, rotada adımı yoktur.
  if (d === undefined || d.malzemeNo === i.malzemeNo || i.tur === 'ek') return undefined;
  const r = dugumler.revizyonlar.get(i.uretimEmriId)?.get(d.dugum)?.revizyonId;
  return r === undefined ? undefined : rotalar.get(r)?.adimlar.find((a) => (i.operasyonId == null ? a.opNo === d.kaynakOpNo : a.operasyonId === i.operasyonId));
}
async function isKur(
  db: Db, i: PlanIsEmri, rotalar: RotaOnbellek, urunler: Map<number, { kod: string; ad: string }>, istasyonMakineleri: IstasyonMakineleri,
  dugumler: DugumOnbellek = dugumOnbellegi(), kapali: ReadonlySet<string> = new Set(), numune?: PlanNumunesi,
): Promise<Is> {
  await isRotalariniDoldur(db, [i], rotalar, dugumler);
  if (!urunler.has(i.malzemeNo)) { const o = await malzemeOzeti(db, i.malzemeNo); urunler.set(i.malzemeNo, { kod: o?.kod ?? '?', ad: o?.ad ?? o?.kod ?? '?' }); }
  // 3250 b: açık emir numarasını korur, kaynak revizyon yeniden dizilmiş olabilir; adım operasyon kimliğiyle, kimliksiz eski iş emrinde numarayla.
  const adim = rotalar.get(i.kaynakRotaRevizyonId)?.adimlar.find((a) => rotaAdimiMi(a, i)) ?? dugumAdimi(i, rotalar, dugumler);
  // 3669: 'ayar' kısıtı kapalıysa hazırlık süresi 0 sayılır (motor GEVSEK.ayar ile aynı).
  // 4730: hedefi 0 olan adımın hazırlığı da yapılmaz; süresi 0'dır.
  const durum = i.durum === 'taslak' ? 'planli' as const : i.durum;
  const ayar = hedefsizMi({ ...i, durum }) ? 0 : i.ayarSuresiDk === null ? null : kapali.has('ayar') ? 0 : Number(i.ayarSuresiDk);
  const birim = i.birimSureDk === null ? null : Number(i.birimSureDk);
  // 1567 a: rotada fason olup emirde içeri alınan adım (fason iş emri plana gelmez) emrin istasyonunda yapılır; istasyonu yoksa kaynaksız kalır.
  const adimKaynagi = adim?.fason ? (i.istasyonId == null ? null : { tur: 'istasyon' as const, id: i.istasyonId }) : adim?.kaynak ?? null;
  return {
    ...i, durum, taslakEmir: i.durum === 'taslak', urunKodu: urunler.get(i.malzemeNo)!.kod, urunAdi: urunler.get(i.malzemeNo)!.ad,
    rotaKaynaklari: adim ? await planKaynaklari(db, [...(adimKaynagi ? [adimKaynagi] : []), ...adim.adaylar.map((x) => x.kaynak)], istasyonMakineleri) : [],
    rotaYerleri: adim ? [...(adimKaynagi ? [{ kaynak: adimKaynagi, sureVar: !adim.fason && adim.birimSureDk !== null }] : []), ...adim.adaylar.map((x) => ({ kaynak: x.kaynak, sureVar: x.birimSureDk !== null }))] : [],
    sureDk: isSuresi(ayar, birim, numuneliAdet(i.adimAdedi ?? i.adet, numune), i.cevrimdeParca), ayarDk: ayar, devirDk: null, devirAyarDk: null, devirSonDk: null,
    ...(numune === undefined ? {} : { numune }),
  };
}

// 1248 a: işin emir içi öncülleri. uretim-emirleri gerçek emirde listeyi çözülmüş verir; planın kendi denediği emirde liste yoktur, aynı
// ortak işlevle (adimOnculleri) kurulur. Listede olup açık işlerde olmayan (bitmiş) öncül beklenmez. 4376 a: AQL lot kuralı olan kalite
// adımının ardılı lot kararını bekler: akışlı bağ bekleyen olur (motor/engine.js lotKarariBekler).
type IcOncul = { is: Is; tur: 'bekleyen' | 'akisli'; devirAdedi: number | null };
const lotKarariyla = (o: IcOncul): IcOncul => (o.tur === 'akisli' && o.is.numune !== undefined ? { ...o, tur: 'bekleyen' } : o);
function icOnculler(isler: ReadonlyMap<number, Is>, i: Is): IcOncul[] {
  if (i.onculler) return i.onculler.flatMap((o) => { const x = isler.get(o.isEmriId); return x ? [lotKarariyla({ is: x, tur: o.tur, devirAdedi: o.devirAdedi })] : []; });
  const adimlar = [...isler.values()].filter((x) => x.uretimEmriId === i.uretimEmriId).map((x) => ({ id: x.id, sira: x.sira, bagimlilik: x.bagimlilik, devirAdedi: x.devirAdedi }));
  return adimOnculleri(adimlar, adimlar.find((x) => x.id === i.id)!).map(({ adim, tur, devirAdedi }) => lotKarariyla({ is: isler.get(adim.id)!, tur, devirAdedi }));
}
// Sınır hesabı için iş, tek öncülüyle görülür: türü öncülün türü, devri o öncülünki (enErkenBaslangic, enErkenBitis).
function onculeGore(is: Is, o: IcOncul): Is {
  const m = is.motorOnculleri?.find((x) => x.id === o.is.id);
  return { ...is, bagimlilik: o.tur, ...(m && o.tur === 'akisli' ? { devirDk: m.devirDk ?? null, devirAyarDk: m.devirAyarDk ?? null } : {}) };
}

// Akışlı devir (PL-02): ardıl, öncülün devir adedini üretmesini (öncülün ayarı ve birim süresi) bekler; son devir partisini kendi birim
// süresiyle öncülün bitişinden sonra işler. Açık öncülü olmayan (bitmiş) adımda devir yoktur. 1248 a: devir öncül başınadır
// (motorOnculleri); işin devirDk'sı ilk akışlı öncülünkidir, son parti en büyük devir adedidir. 4366 a: devir partisi de çevrim başına sayılır.
function devirleriKur(isler: Map<number, Is>): void {
  const sayi = (x: string | null) => (x === null ? null : Number(x));
  for (const i of isler.values()) {
    const devir = (o: IcOncul): Pick<MotorOnculu, 'devirDk' | 'devirAyarDk'> => {
      const d = parcaSuresi(o.is, devirPartisi(o.devirAdedi, o.is.adimAdedi ?? o.is.adet), true, true);
      return d === null ? { devirDk: null, devirAyarDk: null } : { devirDk: d, devirAyarDk: sayi(o.is.ayarSuresiDk) };
    };
    const l = icOnculler(isler, i);
    i.motorOnculleri = l.map((o) => ({ id: o.is.id, tur: o.tur, ...(o.tur === 'akisli' ? devir(o) : {}) }));
    const akisli = l.filter((o) => o.tur === 'akisli');
    if (akisli.length === 0) continue;
    Object.assign(i, devir(akisli[0]!));
    i.devirSonDk = parcaSuresi(i, Math.max(...akisli.map((o) => devirPartisi(o.devirAdedi, i.adimAdedi ?? i.adet))), false, true);
  }
}

// 1248 a: planın denediği emirde öncül listesi rotadandır (op numarasından iş kimliğine). Fason adım iş olmadığından listede onun
// yerine fason adımın öncülleri geçer. Tek hatlı rotada (liste null) ortak eski kural uygulanır.
function denemeOnculleri(adimlar: readonly RotaAdimi[], icler: readonly { a: RotaAdimi }[], id: (n: number) => number): PlanIsEmri['onculler'][] {
  const no = new Map(icler.map(({ a }, n) => [a.opNo, id(n)]));
  const adim = new Map(adimlar.map((a) => [a.opNo, a]));
  const coz = (l: NonNullable<RotaAdimi['onculler']>, gorulen: Set<number>): NonNullable<PlanIsEmri['onculler']> => l.flatMap((o) => {
    const x = no.get(o.opNo);
    if (x !== undefined) return [{ isEmriId: x, tur: o.tur, devirAdedi: o.devirAdedi }];
    const f = adim.get(o.opNo);
    if (!f?.onculler || gorulen.has(o.opNo)) return [];
    return coz(f.onculler, new Set([...gorulen, o.opNo]));
  });
  return icler.map(({ a }) => (a.onculler === null ? null : coz(a.onculler, new Set())));
}

type RotaAdimi = NonNullable<Awaited<ReturnType<typeof revizyonGetir>>>['adimlar'][number];

// Deneme emri (Hızlı dene: acil sipariş): yürürlükteki rotadan, eksi kimlikli iş emirleriyle; canlıya geçmez.
async function denemeIsleri(
  db: Db, d: DegisiklikSatiri, rotalar: RotaOnbellek, urunler: Map<number, { kod: string; ad: string }>, istasyonMakineleri: IstasyonMakineleri, fasonGun: number,
): Promise<Is[]> {
  const v = d.veri as { malzemeNo: number; adet: number; teslim: string; revizyonId: number } | null;
  if (!v) return [];
  const r = rotalar.get(v.revizyonId) ?? await revizyonGetir(db, v.revizyonId);
  rotalar.set(v.revizyonId, r);
  if (!r) return [];
  const sonuc: Is[] = [];
  const icler = icAdimlar(r.adimlar, fasonGun);
  const onculler = denemeOnculleri(r.adimlar, icler, (n) => -(d.id * 1000 + n + 1));
  // Dal adımı bir mamul için çarpan kadar parça işler (1257 a); adet gerçek emirdeki gibi uretim-emirleri'nin kuralından.
  const adimAdetleri = rotadanAdimAdetleri(v.adet, r.adimlar);
  for (const [n, { a, fasonBekleGun, muayeneBekleGun, beklemeGun }] of icler.entries()) {
    sonuc.push(await isKur(db, {
      fasonBekleGun, muayeneBekleGun, motorBekleGun: fasonBekleGun - beklemeGun, cevrimdeParca: a.cevrimdeParca, onculler: onculler[n] ?? null,
      id: -(d.id * 1000 + n + 1), uretimEmriId: -d.id, emirNo: `DENEME-${d.id}`, malzemeNo: v.malzemeNo, adet: v.adet, adimAdedi: adimAdetleri.get(a.opNo) ?? v.adet, teslim: v.teslim,
      kaynakRotaRevizyonId: v.revizyonId, sira: a.sira, opNo: a.opNo, ad: a.ad, kaynak: isEmriKaynagi(a.kaynak), ayarSuresiDk: a.ayarSuresiDk,
      birimSureDk: a.birimSureDk, bagimlilik: a.bagimlilik, devirAdedi: a.devirAdedi, durum: 'planli', oncelik: 1, acilma: new Date().toISOString(), baslangic: null,
    }, rotalar, urunler, istasyonMakineleri));
  }
  return sonuc;
}

// 393 d: uretim-emirleri başka makinede başlatmayı denetlerken canlı ayrımları buradan alır (kablolama.ts). Durum ve emir süzmesi onundur.
export const canliMakineAyrimlari = async (db: Db, makineIdleri: readonly number[], ufukDk: number) =>
  (await s.canliMakineAyrimlari(db, makineIdleri, ufukDk)).map((x) => ({ ...x, baslangic: x.baslangic.toISOString() }));

// Proje maliyet plana bağlıdır (canlı sıra): iş emrinin tahmini maliyetini plan ithal edemez, kablolama.ts çözücü olarak verir.
// Kayıtsızken (araç, test) katkı payı bilinmez, kâr riski işlemez.
export type TahminiMaliyetCozucusu = (db: Db, isEmriIdleri: readonly number[]) => Promise<Map<number, number | null>>;
let tahminiMaliyet: TahminiMaliyetCozucusu | null = null;
export function tahminiMaliyetCozucusuKaydet(cozucu: TahminiMaliyetCozucusu | null): void { tahminiMaliyet = cozucu; }

// ADR 0018: ortak plan motoru Reçete ve Rota'nındır; plan onu ithal etmez, kablolama.ts çözücü olarak verir. Kayıtlıyken asıl plana
// yazan komutlar (kuyruk yaz, canlıya al) saatleri sunucu motorundan, aramasız sabit kipte yazar; kayıtsızken bugünkü yol sürer.
// sabitler motorun etrafına dizdiği yerlerdir (kilitli, dondurulmuş, bölünmüş işin parçası, kuyrukta olmayan iş); çalışan adım
// calisanlar'dadır. Girdinin geri kalanını (rota, takvim, personel) çözücü kendisi kurar.
export interface PlanMotoruIstegi extends PlanBenzetimi {
  // baslangiclar: işin planlamacının gördüğü plandaki başlangıcı (anahtarlarla aynı sırada); ortak kişi ve aparat bu sırayla dağıtılır.
  kip: 'sabit' | 'yeni'; simdi: Date; kuyruklar: { makineId: number; anahtarlar: string[]; baslangiclar?: (string | null)[] }[];
  sabitler: { anahtar: string; makineId: number; baslangic: string; bitis: string }[]; calisanlar: CalisanAdim[]; taslakId: number | null;
  // 512 1 a: taslağın kabul edilmiş ek vardiyaları (gün takvim günü); verilirse motorun kapasitesi bunlardır, çalışmanınki değil.
  ekMesai?: { makineId: number; gun: string; vardiyaId: number; personelId?: number | null }[];
  // 690 b: emirler arası öncül (parti kolu, B7); motor öncülü yalnız rotadan, emrin içinde kurar.
  baglar?: { anahtar: string; oncul: string }[];
  // 686 a: rotada olmayan ek adım; öncül ve ardıl emrin içindeki komşu adımların anahtarı, süreler dakika.
  // B-2482-11: kuyrukta olmayan ek adımın aday tezgâhları (yalnız 'yeni' kip); motor birini seçer, süre adımın kendi süresidir.
  ekAdimlar?: { anahtar: string; ad: string; oncul: string | null; ardil: string | null; ayarDk: number; birimDk: number; adet: number; adaylar?: { makineId: string; ayarDk: number; birimDk: number }[] }[];
  // 1202: kuyruk işinin önündeki bitmemiş fasonun kalan süresi (gün); motor rota ve emir fasonunu kendisi bilir, ek adımın fasonunu bilmez.
  // onculler: beklemenin ardında olduğu işler; alt parçanınki kendi siparişinin sonunda bekletilir (5782).
  fasonBekleme?: { anahtar: string; gun: number; muayeneGun?: number; onculler?: { anahtar: string | null; gun: number; muayeneGun: number; gecilen: string[] }[] }[];
  // 1888 b: kişi kuyrukları yalnız 'yeni' kipte (motor önerisi) gider; kişinin el tezgâhında dizilir (motor/emirler.betik).
  kisiKuyruklari?: { kisiId: number; anahtarlar: string[] }[];
  kisiAdaylari?: { anahtar: string; kisiIdler: number[] }[];
  kisiSabitleri?: { anahtar: string; kisiId: number; baslangic: string; bitis: string }[];
  // 3724: aynı sunucuMotoru koşusunun turları aynı nesneyi taşır; çözücü girdisini ve süre sınırını burada tutar, servis içine bakmaz.
  oturum?: PlanMotoruOturumu;
}
export interface PlanMotoruOturumu { sonAn?: number; girdi?: { anahtar: string; deger: unknown } }
// vardiyasiz (168 b): vardiyası tanımsız tezgâhtaki kuyruk işleri; malzemeBekleyen (525 4 a, 763): katı malzeme kipinde malzemesi ufukta
// karşılanmayan siparişin işleri. İkisi de hata değildir, yerleşmemiş kalır. yerlesmeyen (981 a-1) de komutu durdurmaz; nedenler anahtara
// göre nedenidir (örnek: öncülü yerleşmedi).
export type PlanMotoruCozucusu = (db: Db, istek: PlanMotoruIstegi) =>
  Promise<{ yerlesimler: { anahtar: string; makineId: number; baslangic: string; bitis: string }[]; yerlesmeyen: string[]; vardiyasiz?: string[]; malzemeBekleyen?: string[]; nedenler?: Record<string, YerlesmemeNedeni>;
    kisiYerlesimleri?: { anahtar: string; kisiId: number; baslangic: string; bitis: string }[];
    // 1952 iş 2b: motorun paralel böldüğü adım (yalnız 'yeni' kip); her payın kaynağı (makine ya da kişi), adedi ve yeri.
    parcaliYerlesimler?: { anahtar: string; parcalar: { no: number; adet: number; makineId: number | null; kisiId: number | null; baslangic: string; bitis: string }[] }[] }>;
let planMotoru: PlanMotoruCozucusu | null = null;
export function planMotoruCozucusuKaydet(cozucu: PlanMotoruCozucusu | null): void { planMotoru = cozucu; }
// 227 a: üretim emrinin plan malzeme maliyeti (Proje maliyet) katkıdan düşülür; kayıtsızken katkı payı bilinmez.
export type MalzemeMaliyetiCozucusu = (db: Db, uretimEmriIdleri: readonly number[]) => Promise<Map<number, number | null>>;
let malzemeMaliyeti: MalzemeMaliyetiCozucusu | null = null;
export function malzemeMaliyetiCozucusuKaydet(cozucu: MalzemeMaliyetiCozucusu | null): void { malzemeMaliyeti = cozucu; }

// 4370 D2 (PM-36a): emrin kalem payı proje maliyetinin dağıtımıdır (en ilerideki emirden); plan bu modülü ithal etmez, kablolamayla alır.
export type GelirAdetleriCozucusu = (db: Db, siparisSatiriIdleri: readonly number[]) => Promise<Map<number, number>>;
let gelirAdetleriCozucu: GelirAdetleriCozucusu | null = null;
export function gelirAdetleriCozucusuKaydet(cozucu: GelirAdetleriCozucusu | null): void { gelirAdetleriCozucu = cozucu; }
// Kayıtsızken null: pay bilinmez, emrin adedi geçerlidir.
export async function gelirAdetleriOku(db: Db, siparisSatiriIdleri: readonly number[]): Promise<Map<number, number> | null> {
  if (gelirAdetleriCozucu === null) return null;
  return siparisSatiriIdleri.length === 0 ? new Map() : gelirAdetleriCozucu(db, [...new Set(siparisSatiriIdleri)]);
}
// Gelire giren adet (5146): dağıtımda yeri olmayan emir (eksik kapatmayan telafi, rework) gelir taşımaz, kaleminin geliri asıl emirdedir.
export const tutarAdedi = (gelirler: ReadonlyMap<number, number> | null | undefined, emirId: number, adet: number): number => (gelirler == null ? adet : gelirler.get(emirId) ?? 0);
// Gecikme ağırlığının adedi: gelir taşımayan telafi ve rework de kendi adediyle gecikir.
const gelirAdedi = (b: Pick<Baglam, 'gelirAdetleri'>, i: Pick<Is, 'uretimEmriId' | 'adet'>): number => b.gelirAdetleri?.get(i.uretimEmriId) ?? i.adet;

// 225: emrin bedel satırı, satırın tutarı yerine emrin payıyla (birim fiyat × emrin adedi; 4370 D2: gelire giren adedi).
// 1397 a: satırın plan günündeki kuru da taşınır; kuru olmayan döviz satırda null (bedeli bilinmez).
function emirSatiri(b: Pick<Baglam, 'siparisSatirlari' | 'kurlar' | 'gelirAdetleri'>, i: Pick<Is, 'siparisSatiriId' | 'adet' | 'uretimEmriId'>) {
  const satir = i.siparisSatiriId == null ? null : b.siparisSatirlari.get(i.siparisSatiriId) ?? null;
  return satir && { ...satir, tutar: emirTutari(satir, tutarAdedi(b.gelirAdetleri, i.uretimEmriId, i.adet)), kur: b.kurlar.get(satir.paraBirimi) ?? null };
}

// 815 (699/3 a): plana yalnız emrin önceliği girer; gecikme bedelinin çarpanı da emrin öncelik çarpanıdır. Siparişin elle çarpanı ve
// müşteri sınıfı girmez.
const emirCarpani = (b: Pick<Baglam, 'bedelAyari'>, i: Pick<Is, 'oncelik'> | null): number => oncelikCarpani(i?.oncelik ?? null, b.bedelAyari);

// Planlanacak iş emirleri bir okuma isteğinde birden çok yoldan istenir (motor yerleşimi bağlamı, çalışan adımları, canlı özeti ve
// planlama girdisini tek istekte kurar; liste her seferinde bütün açık adımları okur). Okuma transaction'ı tek görüntüdür: aynı seçenekle
// ikinci okuma aynı sonucu verir, bu yüzden istek boyunca bir kez okunur. Yazma transaction'ında bellek açılmaz: araya giren yazma
// listeyi değiştirebilir. Yalnız içinde hiç yazma olmayan okuma (yazmaz: sunucu motorunun girdisi) orada da kendi süresince bellek açar.
// Sonuç paylaşılır; okuyan değiştirmez. Aynı bellek istekte birden çok kez kurulan başka okumaları da taşır (istekBellegi: planlama kaynağı
// ve satın alma eki, planlama sayfasının açılışı).
const okumaBellekleri = new WeakMap<Db, Map<string, Promise<unknown>>>();
export async function okumaBellegiyle<T>(db: Db, is: () => Promise<T>, yazmaz = false): Promise<T> {
  if (okumaBellekleri.has(db)) return is();
  if (!yazmaz && !await s.okumaTransactioniMi(db)) return is();
  okumaBellekleri.set(db, new Map());
  try { return await is(); } finally { okumaBellekleri.delete(db); }
}
export function planlanacakIsler(db: Db, secenek: { taslakDahil?: boolean; fasonTahmini?: boolean; fasonGun?: number } = {}): Promise<PlanIsEmri[]> {
  const taslakDahil = secenek.taslakDahil ?? false;
  const oku = () => planlanacakIsEmirleri(db, { taslakDahil, muayeneDahil: true, ...(secenek.fasonGun === undefined ? {} : { fasonGun: secenek.fasonGun }), ...(secenek.fasonTahmini ? { fasonTahmini: (q: Parameters<typeof fasonSuresiTahminleri>[1]) => fasonSuresiTahminleri(db, q), fasonSiparisTermini: async (idler: readonly number[]) => new Map([...await fasonSiparisTarihleri(db, idler)].map(([id, x]) => [id, x.tarih])) } : {}) });
  return istekBellegi(db, `isler|${String(taslakDahil)}|${String(secenek.fasonTahmini === true)}|${String(secenek.fasonGun ?? '')}`, oku);
}
// 5217: açık emirlerin sonundaki dış işler, planlanacak işlerle aynı tahmin ve sipariş günüyle.
export const emirSonlariOku = (db: Db, taslakDahil: boolean): Promise<EmirSonu[]> => emirSonlari(db, {
  taslakDahil, fasonTahmini: (q) => fasonSuresiTahminleri(db, q),
  fasonSiparisTermini: async (idler) => new Map([...await fasonSiparisTarihleri(db, idler)].map(([id, x]) => [id, x.tarih])),
});
export const donusKayitlari = async (db: Db, hedef: Hedef): Promise<Map<number, DonusKaydi>> =>
  new Map((await s.fasonDonusleri(db, hedef)).map((x) => [x.isEmriId, { ...x, cikis: x.cikis.getTime(), donus: x.donus.getTime() }]));
// Emir kimliği -> dönüş (ms); null: bilinmiyor. bitisi: işin plandaki bitişi (ms), yeri yoksa null.
export const emirDonusleri = (g: { sonlar: readonly EmirSonu[]; kayitlar: ReadonlyMap<number, DonusKaydi>; fasonGun: number }, bitisi: (isEmriId: number) => number | null, simdi: number) =>
  emirDonusu(g.sonlar.map((x) => ({
    uretimEmriId: x.uretimEmriId, donus: sondakiDonus(x, g.kayitlar.get(x.isEmriId), bitisi, simdi, () => emirSonuDonusu(x, bitisi, simdi, g.fasonGun)?.an ?? null),
  })));

// Çalışma planının dönüşleri taslağa yazılır; taslağın yerleşimleri yazıldıktan sonra çağrılır. Dönüş: emir no -> Kokpit'in ve bu taslağın
// canlıda sayacağı dönüş.
export async function plandanDonusYaz(
  db: Db, senaryoId: number, plan: Parameters<typeof plandakiDisIsler>[0], ani: (saat: number) => number, simdi: number, calisanlar: ReadonlySet<string>,
  cikan: ReadonlySet<string> = new Set(),
): Promise<Map<string, { kokpit: number; canli: number | null }>> {
  const sonlar = await emirSonlariOku(db, true);
  const sonuc = new Map<string, { kokpit: number; canli: number | null }>();
  const isler = plandakiDisIsler(plan), { fasonGun } = (await hedefMotorAyari(db, senaryoId)).degerler;
  const bitis = new Map((await s.yerlesimler(db, senaryoId)).map((y) => [y.isEmriId, y.bitis.getTime()]));
  // Süren işin taslaktaki yeri önceki plandan kalmıştır (yazım ona dokunmaz), canlıya alınınca kalanına göre yenilenir: bitişi plandan okunur.
  const surenler = plandaSurenler(plan, calisanlar);
  for (const x of sonlar) for (const a of x.adimlar) { const C = surenler.get(`${x.emirNo}|${String(a.opNo)}`); if (C !== undefined) bitis.set(a.id, ani(C)); }
  const bitisi = (id: number) => bitis.get(id) ?? null;
  const plandaki = sonlar.flatMap((x) => {
    const son = isler.get(`${x.emirNo}|${String(x.opNo)}`);
    if (son === undefined) return [];
    const cikis = Math.min(...x.zincirIdleri.flatMap((id) => { const o = isler.get(`${x.emirNo}|${String(x.adimlar.find((a) => a.id === id)!.opNo)}`); return o === undefined ? [] : [o.S]; }));
    return [{ x, cikis: ani(cikis), donus: ani(son.C) }];
  });
  await s.fasonDonusleriYaz(db, senaryoId, sonlar.filter((x) => !isler.has(`${x.emirNo}|${String(x.opNo)}`) && !cikan.has(`${x.emirNo}|${String(x.opNo)}`)).map((x) => x.isEmriId), plandaki.filter((p) => kayitGerekir(p.donus, emirSonuDonusu(p.x, bitisi, simdi, fasonGun)))
    .map((p) => ({ isEmriId: p.x.isEmriId, onculler: p.x.oncullerIdleri, izi: p.x.izi, cikis: new Date(p.cikis), donus: new Date(Math.max(p.cikis, p.donus)) })));
  if (sonlar.length === 0) return sonuc;
  const canli = emirDonusleri({ sonlar, kayitlar: await donusKayitlari(db, senaryoId), fasonGun }, bitisi, simdi);
  for (const { x, donus } of plandaki) sonuc.set(x.emirNo, { kokpit: Math.max(donus, sonuc.get(x.emirNo)?.kokpit ?? -Infinity), canli: canli.get(x.uretimEmriId) ?? null });
  return sonuc;
}

// Bellek açık değilse (yazma transaction'ı ya da okumaBellegiyle dışı) her çağrı yeniden okur. Anahtar okumayı ve okuyanı ayırmalıdır.
export function istekBellegi<T>(db: Db, anahtar: string, oku: () => Promise<T>): Promise<T> {
  const bellek = okumaBellekleri.get(db);
  if (bellek === undefined) return oku();
  if (!bellek.has(anahtar)) bellek.set(anahtar, oku());
  return bellek.get(anahtar) as Promise<T>;
}

// Aynı istekte birden çok bağlam kurulurken (senaryo listesi: canlı ve her açık senaryo) hedefe bağlı olmayan okumalar bir kez yapılır
// ve bağlamlar aynı anı paylaşır. Hedefe bağlı olanlar (değişiklik defteri, plan ve bedel ayarı, bölmeler, ek mesai) her bağlamda okunur.
// Paylaşılan okumayı değiştiren bağlam kendi kopyasını alır (senaryodaki makine arızası kaynak haritasını değiştirir).
interface BaglamOrtak {
  simdi: number;
  // Gerçek şimdi; yazan simdi'yi geriye çekse de değişmez.
  okumaAni: number;
  okumalar: Map<string, Promise<unknown>>;
  rotalar: RotaOnbellek;
  urunler: Map<number, { kod: string; ad: string }>;
  dugumler: DugumOnbellek;
  istasyonMakineleri: IstasyonMakineleri;
}
const baglamOrtagi = (): BaglamOrtak =>
  ({ simdi: Date.now(), okumaAni: Date.now(), okumalar: new Map(), rotalar: new Map(), urunler: new Map(), dugumler: dugumOnbellegi(), istasyonMakineleri: new Map() });
function ortakOku<T>(ortak: BaglamOrtak | undefined, anahtar: string, oku: () => Promise<T>): Promise<T> {
  if (ortak === undefined) return oku();
  if (!ortak.okumalar.has(anahtar)) ortak.okumalar.set(anahtar, oku());
  return ortak.okumalar.get(anahtar) as Promise<T>;
}

// yalnizIsler: vardiya takvimleri, kadro ve maliyet payı okunmaz (boş kalır); yalnız işlere, öncüllere ve kaynaklara bakan okuma içindir,
// saat ya da bedel hesaplayan kullanamaz. İkisi bağlamın en pahalı okumalarıdır.
async function baglamKur(db: Db, kullanici: Kullanici | null, hedef: Hedef, ortak?: BaglamOrtak, yalnizIsler = false): Promise<Baglam> {
  const simdi = ortak?.simdi ?? Date.now();
  const bir = <T>(anahtar: string, oku: () => Promise<T>): Promise<T> => ortakOku(ortak, anahtar, oku);
  const gun0 = (tesisGunBasi(tesisGunu(simdi)) - simdi) / DK;
  const defter = hedef === null ? [] : await s.degisiklikler(db, [hedef]);
  const isler: Baglam['isler'] = new Map();
  const rotalar: RotaOnbellek = ortak?.rotalar ?? new Map();
  const urunler = ortak?.urunler ?? new Map<number, { kod: string; ad: string }>();
  const ayar = await s.ayarOku(db, hedef);
  // Açık işler ve onlardan türeyen okumalar yalnız "taslak emirleri de planla" ayarına bağlıdır.
  const t = String(ayar.taslakEmirler);
  // Termini girilmemiş fason adım: satın almanın geçmiş teslim tahmini, yoksa motor ayarının fason süresi (CA-2, 3355 a).
  const { fasonGun } = (await hedefMotorAyari(db, hedef)).degerler;
  const acik = await bir(`acik:${t}:${String(fasonGun)}`, () => planlanacakIsler(db, { taslakDahil: ayar.taslakEmirler, fasonTahmini: true, fasonGun }));
  const tumSonlar = await bir(`emir-sonlari:${t}`, () => emirSonlariOku(db, ayar.taslakEmirler));
  const eksikRevizyon = await bir(`eksik:${t}`, () => girdisiEksikRevizyonlar(db, [...acik, ...tumSonlar].map((i) => i.kaynakRotaRevizyonId)));
  const sonlar = tumSonlar.filter((x) => !eksikRevizyon.get(x.kaynakRotaRevizyonId)).map((x) => ({ ...x }));
  const siparisSatirlari = await bir(`siparis:${t}`, () => siparisSatiriOzetleri(db, [...acik, ...sonlar].flatMap((i) => (i.siparisSatiriId == null ? [] : [i.siparisSatiriId]))));
  // Kaynaklar ve ürün adları işlerden önce tek turda okunur: iş başına okuma olmasın.
  const istasyonMakineleri: IstasyonMakineleri = ortak?.istasyonMakineleri ?? new Map();
  const okunanKaynaklar = await bir('kaynaklar', () => kaynaklariOku(db, istasyonMakineleri));
  const kaynaklar = new Map(okunanKaynaklar);
  const ozetler = await bir(`ozet:${t}`, () => malzemeOzetleri(db, acik.map((i) => i.malzemeNo)));
  for (const no of new Set(acik.map((i) => i.malzemeNo))) { const o = ozetler.get(no); urunler.set(no, { kod: o?.kod ?? '?', ad: o?.ad ?? o?.kod ?? '?' }); }
  const rotaEksik = new Map<string, string>();
  const dugumler: DugumOnbellek = ortak?.dugumler ?? dugumOnbellegi();
  const kapali = await bir('kapali-kisitlar', async () => kapaliKisitlar((await s.planlamaKaydi(db, `${DURUM_ANAHTARI}:planlama`))?.deger));
  const oranlar = numuneOranlari(await bir(`aql:${t}:${String(fasonGun)}`, () => aqlNumuneleri(db, acik)));
  await isRotalariniDoldur(db, acik.filter((i) => !eksikRevizyon.get(i.kaynakRotaRevizyonId)), rotalar, dugumler);
  for (const i of acik) {
    const neden = eksikRevizyon.get(i.kaynakRotaRevizyonId);
    if (neden) rotaEksik.set(i.emirNo, neden);
    else isler.set(i.id, await isKur(db, adimDurumuyla(i), rotalar, urunler, istasyonMakineleri, dugumler, kapali, oranlar.get(i.id)));
  }
  const b: Baglam = {
    simdi, okumaDk: ((ortak?.okumaAni ?? simdi) - simdi) / DK, gun0, hedef, ayar, isler, rotaEksik, rotasiOkunamayan: new Set(), motorNo: new Map(), kaynaklar, defter, kapaliGunler: [], siparisSatirlari,
    disSon: { sonlar, kayitlar: sonlar.length === 0 ? new Map() : await donusKayitlari(db, hedef), fasonGun }, bedelAyari: await s.bedelAyariOku(db, hedef),
    finansmanOraniGun: await bir('finansman', () => planFinansmanOrani(db, tesisGunu(simdi))), kurlar: await bir('kurlar', () => planKurlari(db, tesisGunu(simdi))),
    yetkinlik: await bir('yetkinlik', () => yetkinlikOku(db)),
    kisiIstasyonu: await bir('kisi-istasyonu', async () => new Map((await istasyonKisileri(db)).map((x) => [x.kisiId, x.istasyonId]))), yersiz: await s.yersizBolmeler(db, hedef), istasyonMakineleri,
    ...yalnizIsler ? { takvimler: new Map(), takvimsizKapali: new Map(), merkezler: new Map(), operator: new Map(), nedenOlcusu: { istasyonlar: new Map(), merkezler: new Map(), duzenler: [], tipIstasyonu: new Map() } }
      : await ekMesaiTakvimde(db, hedef, simdi, await bir('vardiya', () => vardiyaOku(db, simdi, okunanKaynaklar))),
    izinli: kullanici ? await bir('izinli', () => kisininIzinliIsMerkezleri(db, kullanici.id)) : [],
    fiyatGorur: kullanici !== null && islemVarMi(kullanici, 'siparisler.fiyat-oku'), katkilar: new Map(), gercek: gerceklesenler(simdi, acik, oranlar), fiili: fiiliKaynaklar(acik),
    gecmis: yalnizIsler ? new Map() : await bir(`gecmis:${t}`, () => gecmisCalismaOku(db, simdi, sayimAnlari(acik), () => [...okunanKaynaklar.values()].map((k) => ({ tur: k.tur, id: k.id })))),
    sureninSirasi: await surenSiralananlar(db, hedef, acik),
    bekleyenEmirler: await bekleyenEmirler(db, [...new Set([...isler.values()].map((i) => i.uretimEmriId))]), kapali,
    gelirAdetleri: await bir(`gelir-adetleri:${t}`, () => gelirAdetleriOku(db, [...acik, ...sonlar].flatMap((i) => (i.siparisSatiriId == null ? [] : [i.siparisSatiriId])))),
    takvimIsaretleri: await bir(`takvim-isareti:${t}`, () => dagitilmamisTakvimler(db, [...new Set(acik.map((i) => i.uretimEmriId))])),
  };
  if (!yalnizIsler && tahminiMaliyet && malzemeMaliyeti) {
    const emirler = new Map<number, BedelSatiri & { kur: number | null }>();
    for (const i of [...isler.values(), ...sonlar]) { const satir = emirSatiri(b, i); if (satir && !emirler.has(i.uretimEmriId)) emirler.set(i.uretimEmriId, satir); }
    // 1379 a: katkı emrin bütün iş emrinin maliyetiyle hesaplanır (bitmiş ve fason dahil); yalnız plandaki kalan iş düşülürse yarı bitmiş
    // emir tam tutarına karşı kalan maliyetle kârlı görünür.
    // Defterden önceki işlerden kurulur: aynı ayarla her bağlamda aynıdır.
    b.katkilar = await bir(`katki:${t}`, async () => {
      const bagli = [...await emirlerinIsEmriIdleri(db, [...emirler.keys()])].flatMap(([uretimEmriId, idler]) => idler.map((id) => ({ id, uretimEmriId })));
      return katkiPaylari(emirler, bagli, await tahminiMaliyet!(db, bagli.map((i) => i.id)), await malzemeMaliyeti!(db, [...emirler.keys()]));
    });
  }
  // Taslaktaki denemeler (P6): sahibi modülün verisi değişmeden plan girdisine uygulanır.
  for (const d of defter.filter((x) => BENZETIM.has(x.tur))) {
    const v = (d.veri ?? {}) as Record<string, unknown>;
    if (d.tur === 'oncelik' || d.tur === 'teslim') {
      for (const i of [...isler.values(), ...sonlar]) {
        if (i.uretimEmriId !== v.emirId) continue;
        if (d.tur === 'oncelik') i.oncelik = Number(v.oncelik);
        else i.teslim = String(v.teslim);
      }
    }
    if (d.tur === 'makine_ariza') { const k = kaynaklar.get(`makine:${String(v.makineId)}`); if (k) kaynaklar.set(`makine:${k.id}`, { ...k, aktif: false }); }
    if (d.tur === 'gun_kapat') { const g = Math.round(((tesisGunBasi(String(v.tarih)) - simdi) / DK - gun0) / GUN_DK); if (g >= 0) b.kapaliGunler.push(g); }
    if (d.tur === 'acil_emir') for (const i of await denemeIsleri(db, d, rotalar, urunler, istasyonMakineleri, fasonGun)) isler.set(i.id, i);
  }
  devirleriKur(isler);
  b.motorNo = await motorNumaralari(db, isler, rotalar, dugumler);
  if (planMotoru !== null) for (const i of isler.values()) if (i.uretimEmriId > 0 && !rotalar.get(i.kaynakRotaRevizyonId)?.adimlar.length) b.rotasiOkunamayan.add(i.uretimEmriId);
  return b;
}

type MotorNoIsleri = ReadonlyMap<number, Pick<PlanIsEmri, 'id' | 'tur' | 'operasyonId' | 'malzemeNo' | 'opNo' | 'uretimEmriId' | 'kaynakRotaRevizyonId'>>;

// 3615: motora giden (adım adedi, ikincil kaynak isteği) ve motordan dönen (çalışma planının kimliği) emir anahtarı, motorun tanıdığı
// numarayla çevrilir; çözücü yolu (baglamKur) ile aynı kural. Dönen: iş emri kimliği -> motorun numarası, yalnız farklı olanlar.
export async function motorNumaralariOku(db: Db, isler: readonly PlanIsEmri[]): Promise<ReadonlyMap<number, number>> {
  if (isler.length === 0) return new Map();
  const harita: MotorNoIsleri = new Map(isler.map((i) => [i.id, i]));
  return motorNumaralari(db, harita, new Map(), dugumOnbellegi());
}

// Açık emir numarasını korur (3250 b); motor ise emri açıldığı revizyonun güncel numarasıyla dizer (5528; op numaraları yeniden dizilmiş
// olabilir). Adım kimlikle, kimliksiz eski iş emrinde numarayla bulunur. O revizyonda olmayan adım ("Rotayı güncelle"den kalan) motorda
// yoktur; çok katmanlı emrin düğüm adımı numarasıyla kalır.
async function motorNumaralari(db: Db, isler: MotorNoIsleri, rotalar: RotaOnbellek, dugumler: DugumOnbellek): Promise<Baglam['motorNo']> {
  const h: Baglam['motorNo'] = new Map();
  if (planMotoru === null) return h;
  const rotali = [...isler.values()].filter((i) => (i.tur ?? 'rota') === 'rota');
  await rotalariDoldur(db, rotalar, rotali.map((i) => i.kaynakRotaRevizyonId));
  const olmayan: typeof rotali = [];
  for (const i of rotali) {
    const adimlar = rotalar.get(i.kaynakRotaRevizyonId)?.adimlar ?? [];
    const a = adimlar.find((x) => rotaAdimiMi(x, i));
    if (a !== undefined) { if (a.opNo !== i.opNo) h.set(i.id, a.opNo); } else if (adimlar.length > 0 && i.uretimEmriId > 0) olmayan.push(i);
  }
  await dugumleriDoldur(db, dugumler, olmayan.map((i) => i.uretimEmriId));
  for (const i of olmayan) {
    const d = dugumler.emirler.get(i.uretimEmriId)?.get(i.opNo);
    if (d === undefined || d.malzemeNo === i.malzemeNo) h.set(i.id, -i.id);
  }
  return h;
}

const rotasindaYok = (b: Baglam, i: { id: number }): boolean => b.motorNo.get(i.id) === -i.id;
const rotaAdimiMi = (a: { opNo: number; operasyonId: number }, i: { opNo: number; operasyonId?: number | null }): boolean =>
  (i.operasyonId == null ? a.opNo === i.opNo : a.operasyonId === i.operasyonId);

// 4367: AQL lot kuralı olan kalite adımlarının numunesi (Kalite Merkezi numuneAdetleri). Yalnız KAL grubundaki operasyon tipinde, kuralı
// olan opta; anahtar iş emri kimliği. Kuralsız adım haritada yoktur, süresi bugünkü hesaptır. Sıkılık parçanın (ürün kodu) lot geçmişindendir.
// Yetki denetlemez: plan süresi plan okumasının parçasıdır, kural ayrıntısı Kalite Merkezi'nde kalır.
export async function aqlNumuneleri(db: Db, isler: readonly PlanIsEmri[]): Promise<Map<number, NumuneAdedi>> {
  const kal = new Set((await operasyonTipleri(db, { pasiflerDahil: true })).filter((t) => t.grup === 'KAL').map((t) => t.id));
  const adaylar = isler.filter((i) => i.operasyonTipiId !== undefined && kal.has(i.operasyonTipiId));
  if (adaylar.length === 0) return new Map();
  const ozetler = await malzemeOzetleri(db, adaylar.map((i) => i.malzemeNo));
  const n = await numuneAdetleri(db, adaylar.map((i) => ({
    anahtar: String(i.id), isEmriId: i.id, malzemeNo: i.malzemeNo, opNo: i.opNo, parcaNo: ozetler.get(i.malzemeNo)?.kod ?? '', N: i.adimAdedi ?? i.adet,
    uretimEmriId: i.uretimEmriId, siparisSatiriId: i.siparisSatiriId ?? null,
  })));
  return new Map(adaylar.flatMap((i) => { const x = n.get(String(i.id)); return x === undefined ? [] : [[i.id, x] as const]; }));
}
const numuneOranlari = (m: ReadonlyMap<number, NumuneAdedi>): Map<number, PlanNumunesi> =>
  new Map([...m].flatMap(([id, x]) => { const o = planNumunesi(x.n, x.N, x.basamaklar); return o === undefined ? [] : [[id, o] as const]; }));

const fiiliKaynaklar = (acik: readonly PlanIsEmri[]): Baglam['fiili'] => new Map(acik.flatMap((i) =>
  (i.adimDurumu === 'calisiyor' && i.fiiliMakineId !== undefined ? [[i.id, { tur: 'makine', id: i.fiiliMakineId } as Kaynak] as const] : [])));

// 391 a: çalışan adımın kalanı tek yerde, adetten: parça sayılmadıysa ayar, artı kalan adet x birim süre (dakika, verimsiz). Plan
// ekranı ve ortak motor (calisanAdimlar) bunu kullanır; çalışmayan ya da süresiz adımda null. 4367: AQL kurallı kalite adımında kalan
// numuneden sayılır (numune - işlenen); terminalin saydığı numunedir (VARSAYIM, plan KURGU).
function calisanKalani(i: PlanIsEmri, numune?: PlanNumunesi): { kalanDk: number; ayarDk: number } | null {
  if (i.durum !== 'basladi' || i.adimDurumu !== 'calisiyor' || i.islenenAdet === undefined) return null;
  const ayarDk = !kurulumBekliyor(i) || i.ayarSuresiDk === null ? 0 : Number(i.ayarSuresiDk);
  const kalanDk = isSuresi(ayarDk, i.birimSureDk === null ? null : Number(i.birimSureDk), Math.max(numuneliAdet(i.adimAdedi ?? i.adet, numune) - i.islenenAdet, 0), i.cevrimdeParca);
  return kalanDk === null ? null : { kalanDk, ayarDk };
}

function gerceklesenler(simdi: number, acik: readonly PlanIsEmri[], oranlar: ReadonlyMap<number, PlanNumunesi> = new Map()): Baglam['gercek'] {
  const h: Baglam['gercek'] = new Map();
  for (const i of acik) {
    const k = calisanKalani(i, oranlar.get(i.id));
    if (k === null) continue;
    const an = (t: string | null | undefined) => (t ? dk({ simdi }, new Date(t)) : null);
    h.set(i.id, { baslangic: an(i.adimBaslama), cikis: an(kalanBaslangici(i)), ...k });
  }
  return h;
}

const sayimAnlari = (acik: readonly PlanIsEmri[]): number[] => acik.flatMap((i) => { const t = calisanKalani(i) === null ? null : kalanBaslangici(i); return t ? [Date.parse(t)] : []; });

async function surenSiralananlar(db: Db, hedef: Hedef, acik: readonly PlanIsEmri[]): Promise<ReadonlySet<number>> {
  const an = new Map(acik.flatMap((i) => (i.durum === 'basladi' && i.adimDurumu === 'calisiyor' && i.adimBaslama
    ? [[i.id, Math.max(Date.parse(i.adimBaslama), i.sonKurulumAni ? Date.parse(i.sonKurulumAni) : 0)] as const] : [])));
  return new Set((await s.sonElleSiralamalar(db, hedef, [...an.keys()])).filter((x) => x.zaman.getTime() > an.get(x.isEmriId)!).map((x) => x.isEmriId));
}

// Reçete ve Rota'nın ortak motoru (ADR 0018, 391 a) çalışan adımın kalanını buradan alır, kendisi hesaplamaz. Anahtar emir no|op no;
// makine terminalin çalıştırdığı (393 d), yoksa planın kaynağı; sayım anı son sayım, sayım yoksa adımın başladığı an. kalanVerimliDk
// makinenin istasyon verimiyle, plan ekranının bitişi kurduğu (gerceklesenAralik) aynı verimliSure'den: verim tek yerde uygulanır.
// Yetki denetlemez; çağıran korur.
export interface CalisanAdim {
  anahtar: string; makineId: number | null; baslangic: string | null; sayimAni: string | null; kalanDk: number; kalanVerimliDk: number;
  // 3681: bölünmüş adımda payların sayımı (pay ilerlemesi çözücüsü bağlıysa); yoksa boş.
  paylar?: PayIlerlemesi[];
  // 5616: sayım bugünden önceyse kaynağın sayımdan bugüne kadarki çalışma aralıkları (bugun: bugünün 00:00'ı); motor kalanı önce bunlardan düşer.
  gecmisCalisma?: { bugun: string; araliklar: { baslangic: string; bitis: string }[] };
}
// 3681: payın sahibi (makine ya da kişi) ve bu adımda saydığı (kişi payında kişinin, makine payında makinenin sağlamı). Sahibi Üretim Emirleri'dir
// (adimPaylari); plan okumayı kablolama.ts'te bağlanan çözücüyle yapar, çözücü bağlı değilse payların sayımı bilinmez ve alan gelmez.
export interface PayIlerlemesi { makineId: number | null; kisiId: number | null; sayilan: number }
export type PayIlerlemesiCozucusu = (db: Db, isEmriIdleri: readonly number[]) => Promise<ReadonlyMap<number, readonly PayIlerlemesi[]>>;
let payIlerlemesiCozucusu: PayIlerlemesiCozucusu | null = null;
export const payIlerlemesiCozucusuKaydet = (c: PayIlerlemesiCozucusu | null): void => { payIlerlemesiCozucusu = c; };
export async function calisanAdimlar(db: Db, simdi = Date.now()): Promise<CalisanAdim[]> {
  const iso = (t: string | null | undefined) => (t ? new Date(t).toISOString() : null);
  const acik = await planlanacakIsler(db);
  if (!acik.some((i) => calisanKalani(i) !== null)) return [];
  const kaynaklar = await kaynaklariOku(db, new Map());
  const calisan = acik.filter((i) => calisanKalani(i) !== null);
  const oranlar = numuneOranlari(await aqlNumuneleri(db, calisan));
  const paylar = payIlerlemesiCozucusu === null ? new Map<number, readonly PayIlerlemesi[]>() : await payIlerlemesiCozucusu(db, calisan.map((i) => i.id));
  const gunBasi = tesisGunBasi(tesisGunu(simdi));
  const eskiler = calisan.filter((i) => { const t = kalanBaslangici(i); return t !== null && t !== undefined && Date.parse(t) < gunBasi; });
  // Makinesi olmayan (kişideki) işin kaynağı plan ekranındaki gibi canlı yerleşimindendir.
  const yerleri = new Map(eskiler.length === 0 ? [] : (await s.yerlesimler(db, null)).map((y) => [y.isEmriId, y.kaynak]));
  const fiili = fiiliKaynaklar(eskiler);
  const kaynagi = new Map(eskiler.flatMap((i) => { const k = fiili.get(i.id) ?? yerleri.get(i.id) ?? i.kaynak; return k ? [[i.id, k] as const] : []; }));
  const gecmis = await gecmisCalismaOku(db, simdi, sayimAnlari(eskiler), () => [...new Map([...kaynagi.values()].map((k) => [kaynakAnahtari(k), { tur: k.tur, id: k.id }])).values()]);
  const gecmisCalisma = (i: PlanIsEmri) => {
    const k = kaynagi.get(i.id), l = k === undefined ? undefined : gecmis.get(kaynakAnahtari(k));
    const an = (d: number) => tarih({ simdi }, d).toISOString(), sayim = Date.parse(kalanBaslangici(i)!);
    return l === undefined ? {} : { gecmisCalisma: { bugun: new Date(gunBasi).toISOString(), araliklar: l.flatMap((x) => (simdi + x.bitis * DK <= sayim ? [] : [{ baslangic: an(x.baslangic), bitis: an(x.bitis) }])) } };
  };
  return acik.flatMap((i) => {
    const k = calisanKalani(i, oranlar.get(i.id));
    if (k === null) return [];
    const makineId = i.fiiliMakineId ?? (i.kaynak?.tur === 'makine' ? i.kaynak.id : null);
    const verim = makineId === null ? 1 : kaynaklar.get(kaynakAnahtari({ tur: 'makine', id: makineId }))?.verim ?? 1;
    return [{
      anahtar: `${i.emirNo}|${i.opNo}`, makineId, baslangic: iso(i.adimBaslama), sayimAni: iso(kalanBaslangici(i)),
      kalanDk: k.kalanDk, kalanVerimliDk: verimliSure(k.kalanDk, k.ayarDk, verim),
      ...((paylar.get(i.id) ?? []).length > 0 ? { paylar: [...paylar.get(i.id)!] } : {}), ...gecmisCalisma(i),
    }];
  });
}

const FARK_MS = 60_000;
type MotorKuyrugu = { makineId: number; isler: { isId: number; onizleme: { baslangic: string; bitis: string } | null }[] };
type KisiKuyrugu = { kisiId: number; isler: { isId: number }[] };
const anahtarMetni = (a: string) => a.replace('|', ' OP ');
const BAGLI_PARTI = yerlesmeme('bagli-parti', 'Bağlı parti yerleşmedi.');
// 2780: cevaptaki neden alanları (paylasilan planlanamama parçası).
const nedenAlanlari = (n: YerlesmemeNedeni) => ({ neden: n.metin, nedenKodu: n.kod, hedef: n.hedef });
// Kol zinciri derinliğinden fazla tur gerekmez; sınır motorun sonsuza koşmasını önler.
const KOL_TURU = 8;
// Motor istekte olmayan öncülü bitmiş sayar. Yerleşen iş iki durumda beklemeye alınır (emrinde sonraki yerleşen adımlarla, nedeniyle):
// 1036 a, birleşme adımının kol öncülü planlanacak ama yerleşmedi; 1034 ve 4880, emirdeki önceki açık adımın ne yeri ne bilinen bitişi var
// (yerleşmemiş, süresiz, kaynaksız ya da vardiyasız kaynakta sürüyor). Daha önce alınanlar dönmez.
function bekleyenAdimlar(
  b: Baglam, yer: ReadonlyMap<number, unknown>, sabit: ReadonlySet<string>, anahtarOf: (id: number) => string | null, onceki: ReadonlyMap<number, YerlesmemeNedeni>,
): Map<number, YerlesmemeNedeni> {
  const yeni = new Map<number, YerlesmemeNedeni>();
  const hazir = (id: number) => {
    const x = b.isler.get(id);
    return x === undefined || !planlanacak(x) || yer.has(id) || sabit.has(anahtarOf(id) ?? '');
  };
  const emri = new Map<number, Is[]>();
  for (const i of b.isler.values()) if (planlanacak(i)) emri.set(i.uretimEmriId, [...(emri.get(i.uretimEmriId) ?? []), i]);
  for (const l of emri.values()) l.sort((x, y) => x.sira - y.sira);
  // 1248 a: bekleyen işin emirdeki ardılları (öncül listesiyle, dolaylı dahil) da bekler; öteki dallar beklemez.
  const bekle = (is: Is, neden: YerlesmemeNedeni) => {
    if (onceki.has(is.id) || yeni.has(is.id)) return;
    yeni.set(is.id, neden);
    const bagli = new Set([is.id]);
    for (const x of emri.get(is.uretimEmriId) ?? []) {
      if (x.sira <= is.sira || !icOnculler(b.isler, x).some((o) => bagli.has(o.is.id))) continue;
      bagli.add(x.id);
      if (yer.has(x.id) && !onceki.has(x.id) && !yeni.has(x.id)) yeni.set(x.id, yerlesmeme('oncul', `Önceki adım (OP ${is.opNo}) yerleşmedi.`));
    }
  };
  const baglar = partiBaglariOf(b);
  for (const l of emri.values()) {
    for (const is of l) {
      if (!yer.has(is.id)) continue;
      const once = icOnculler(b.isler, is).find((o) => !hazir(o.is.id));
      if (once !== undefined) {
        const ad = `${rotaAdimi(once.is) ? `${once.is.emirNo} ` : ''}OP ${String(once.is.opNo)}`;
        const eksik = surenEksigi(b, once.is);
        bekle(is, eksik !== null ? surenOncul(ad, eksik) : yerlesmeme('oncul', `Önceki adım (${ad}) yerleşmedi.`));
      }
      else if (!(baglar.get(is.id) ?? []).every(hazir)) bekle(is, BAGLI_PARTI);
    }
  }
  return yeni;
}

// 4741, 4744: emirdeki açık ek adımlar (rework, tamir, ek), makinesi ve süresi yazılmışsa. Kokpit onları tezgâhın dolu saati olarak görür, yayın da
// yazar. Planda elle seçilmiş kaynak emirdekinin önündedir. Kaynağı boş, kişi, pasif ya da kapsam dışı olan ve emri bekleyen gelmez: yazılması
// bütün yazımı reddettirecek ya da yer alamayacaktır, nedenini plan listesi söyler. yazilir false: yayın yerine dokunmaz (sahada çalışan,
// kilitli, dondurulmuş ya da bölünmüş). Rotası güncellenen emirde yeni revizyonda olmayan süren adım da bunlar gibidir (motorunAdimi).
export async function acikEkAdimlar(db: Db, k: Kullanici): Promise<AcikEkAdim[]> {
  const b = await baglamKur(db, k, null, undefined, true);
  const canli = new Map((await s.yerlesimler(db, null)).map((y) => [y.isEmriId, y]));
  const anahtar = (i: Is) => `${i.emirNo}|${String(i.opNo)}`;
  const isler = [...b.isler.values()].filter(planlanacak).sort((x, y) => x.uretimEmriId - y.uretimEmriId || x.sira - y.sira);
  const baglar = partiBaglariOf(b);
  const onculIdleri = (i: Is) => [...icOnculler(b.isler, i).map((o) => o.is.id), ...(baglar.get(i.id) ?? [])];
  return isler.flatMap((i) => {
    if (motorunAdimi(b, i) || (rotaAdimi(i) && i.durum !== 'basladi')) return [];
    const yer = canli.get(i.id);
    const kaynak = rotaAdimi(i) ? surenKaynagi(b, i) : yer?.elleKaynak ? yer.kaynak : i.kaynak;
    const v = kaynak === null ? undefined : b.kaynaklar.get(kaynakAnahtari(kaynak));
    if (kaynak?.tur !== 'makine' || i.sureDk === null || hedefsizMi(i) || v === undefined || !v.aktif || !izinliMi(b, v) || b.bekleyenEmirler.has(i.uretimEmriId)) return [];
    const kilitli = yer !== undefined && (yer.kilitli || yer.dondurulmus || (yer.parcalar?.length ?? 0) > 1);
    const onculler = new Set(onculIdleri(i));
    return [{
      anahtar: anahtar(i), baslik: `${i.ad} · ${i.emirNo} OP ${String(i.opNo)}`, kaynak, sureDk: i.sureDk, yazilir: i.durum === 'planli' && !kilitli,
      onculler: isler.filter((x) => onculler.has(x.id)).map(anahtar), ardillar: isler.filter((x) => onculIdleri(x).includes(i.id)).map(anahtar),
      yer: yer === undefined ? null : { baslangic: yer.baslangic.toISOString(), bitis: yer.bitis.toISOString(), kilitli },
    }];
  });
}

// 4737: yazım koşulsa öncülü yerleşmediği için yerleşmeyecek işler, sunucuMotoru'ndaki bekleme kuralıyla (motor koşmadan). yazilacak
// çalışmanın yazacağı, yerli bugün canlıda yeri olan işlerdir; çalışan iş yerinde sayılır.
export async function oncultenBekleyenler(db: Db, k: Kullanici, yazilacak: readonly number[], yerli: readonly number[]): Promise<Set<number>> {
  const b = await baglamKur(db, k, null);
  const yer = new Map(yazilacak.map((id) => [id, true]));
  const sabit = new Set([...yerli.filter((id) => !yer.has(id)), ...[...b.isler.values()].filter((i) => i.durum === 'basladi').map((i) => i.id)].map(String));
  const bekleyen = new Map<number, YerlesmemeNedeni>();
  for (;;) {
    const yeni = bekleyenAdimlar(b, yer, sabit, String, bekleyen);
    if (yeni.size === 0) return new Set(bekleyen.keys());
    for (const [id, neden] of yeni) { bekleyen.set(id, neden); yer.delete(id); }
  }
}

// Son söz sunucuda (ADR 0018): kuyruklardaki işler sıraları korunarak sunucu motoruyla yeniden dizilir. Taslağın öteki makine yerleri
// sabittir. Başka makineye konan, yinelenen ya da eksik iş komutu reddeder (plan yazılmaz); vardiyasız, malzeme bekleyen ve motorun
// yerleştiremediği iş (981 a-1) yerlesmez'e düşer, öteki işler yazılır. yerlesmeyen motorun yerleştiremediği işler, nedeniyle.
// Fark yalnız önizlemesi olan işte.
// 1408: 'yeni' kipte (motor yerleşimi, önizleme, hızlı deneme) motor sırayı ve tezgâhı kuraldan kurar; kuyruğun tezgâhı yalnız adaydır,
// makine motorun seçtiğidir. benzetim taslağın denemesidir (sanal emir, öncelik, arıza, kapalı gün).
// 1888 b: kişi kuyrukları (kisiKuyruklari) yalnız 'yeni' kipte gider; kişiye yerleşen iş kişinin el tezgâhında dizilir, yeri kisi'dedir.
type OrtakMotorGirdisi = Pick<PlanMotoruOturumu, 'girdi'> & { calisan?: Awaited<ReturnType<typeof calisanAdimlar>> };
async function sunucuMotoru(db: Db, b: Baglam, taslakId: number | null, kuyruklar: readonly MotorKuyrugu[], secenek: {
  kip?: 'sabit' | 'yeni'; benzetim?: PlanBenzetimi; ekSabitler?: PlanMotoruIstegi['sabitler']; kisiKuyruklari?: readonly KisiKuyrugu[]; kisiAdaylari?: ReadonlyMap<number, readonly number[]>;
  ekAdaylari?: ReadonlyMap<number, readonly number[]>;
  // 3050 a: motorun hiç görmediği işler (yerleşmeyen bekleyen adım); kayıtlı yeri de sabit gitmez.
  disla?: ReadonlySet<number>;
  // Aynı yazmanın öteki motor koşularıyla paylaşılan okumalar (oturumun süre sınırı paylaşılmaz).
  ortakGirdi?: OrtakMotorGirdisi;
} = {}): Promise<{
  yer: Map<number, { baslangic: Date; bitis: Date }>; makine: Map<number, number>; kisi: Map<number, number>; fark: MotorFarki; yerlesmez: Set<number>; malzemeBekleyen: Set<number>; yerlesmeyen: { isId: number; neden: YerlesmemeNedeni }[];
  parca: Map<number, MotorParcasi[]>;
}> {
  const kip = secenek.kip ?? 'sabit';
  const kisiKuyruklari = kip === 'yeni' ? secenek.kisiKuyruklari ?? [] : [];
  const yer = new Map<number, { baslangic: Date; bitis: Date }>();
  const makine = new Map<number, number>();
  const kisi = new Map<number, number>();
  const parca = new Map<number, MotorParcasi[]>();
  const yerlesmez = new Set<number>();
  const yerlesmeyen: { isId: number; neden: YerlesmemeNedeni }[] = [];
  const yeniden = new Map(kuyruklar.flatMap((q) => q.isler.map((i) => [i.isId, q.makineId] as const)));
  const kisiye = new Map(kisiKuyruklari.flatMap((q) => q.isler.map((i) => [i.isId, q.kisiId] as const)));
  for (const id of kisiye.keys()) if (yeniden.has(id)) throw cakisma('Aynı iş hem makine hem kişi kuyruğunda; sunucu motoru dizemez.');
  const hepsi = [...yeniden.keys(), ...kisiye.keys()];
  // B-2482-11: kuyruksuz ek adım aday tezgâhlarıyla gider; motor yerleştirmezse yerleşmemiş kalır, komutu durdurmaz.
  const adayli = kip === 'yeni' ? new Map([...secenek.ekAdaylari ?? []].filter(([id, l]) => l.length > 0 && !yeniden.has(id) && !kisiye.has(id))) : new Map<number, readonly number[]>();
  if (planMotoru === null || hepsi.length + adayli.size === 0) return { yer, makine, kisi, fark: [], yerlesmez, malzemeBekleyen: new Set(), yerlesmeyen, parca };
  // Motor anahtarı emir no ile motorun tanıdığı numaradır (3250-2, motorNo); çalışan adımın emirdeki anahtarı da ona çevrilir.
  const anahtarOf = (id: number): string | null => { const is = b.isler.get(id); return is ? `${is.emirNo}|${b.motorNo.get(id) ?? is.opNo}` : null; };
  const motoraCevir = new Map<string, string>([...b.motorNo.keys()].flatMap((id) => { const is = b.isler.get(id); return is ? [[`${is.emirNo}|${is.opNo}`, anahtarOf(id)!] as const] : []; }));
  const idOf = new Map<string, number>();
  for (const id of [...hepsi, ...adayli.keys()]) {
    const a = anahtarOf(id)!;
    if (idOf.has(a)) throw cakisma(`${anahtarMetni(a)} birden çok iş emrine denk geliyor; sunucu motoru dizemez.`);
    idOf.set(a, id);
  }
  const yerlesimler = await s.yerlesimler(db, taslakId);
  // Plan bölünmüş ya da ileriye sıralanmış çalışan işi saklı yerinde tutar (gerceklesenAralik); motora da o yerle sabit gider.
  const sakli = new Set(yerlesimler.filter((y) => !yeniden.has(y.isEmriId) && !kisiye.has(y.isEmriId) && (bolunmus(y) || ileriSirali(b, y))).map((y) => anahtarOf(y.isEmriId)));
  const calisanOkunan = secenek.ortakGirdi?.calisan ?? await calisanAdimlar(db, b.simdi);
  if (secenek.ortakGirdi !== undefined) secenek.ortakGirdi.calisan = calisanOkunan;
  const surenler = calisanOkunan.map((c) => ({ ...c, anahtar: motoraCevir.get(c.anahtar) ?? c.anahtar })).filter((c) => !sakli.has(c.anahtar));
  // 4880: motor süren işi yalnız makinedeki rota adımında tanır. Kişide ya da rotada olmayan adımda süren iş, plan ekranının gösterdiği
  // aralıkla sabit gider: ardılı bitişini bekler, kaynağı dolu kalır. Bitişi bilinmeyenin ardılı yerleşmez (bekleyenAdimlar).
  const isOf = new Map([...b.isler.values()].map((i) => [anahtarOf(i.id)!, i]));
  const sabitSuren = new Map(surenler.flatMap((c) => { const i = isOf.get(c.anahtar); return i !== undefined && !yeniden.has(i.id) && !kisiye.has(i.id) && (c.makineId === null || !motorunAdimi(b, i)) ? [[c.anahtar, i] as const] : []; }));
  const calisanlar = surenler.filter((c) => !sabitSuren.has(c.anahtar));
  const calisan = new Set(surenler.map((c) => c.anahtar));
  const sabitParcalar = yerlesimler.flatMap((y) => {
    const a = anahtarOf(y.isEmriId);
    if (yeniden.has(y.isEmriId) || kisiye.has(y.isEmriId) || adayli.has(y.isEmriId) || secenek.disla?.has(y.isEmriId) || a === null || calisan.has(a)) return [];
    return (bolunmus(y) ? y.parcalar! : [y]).map((p) => ({ anahtar: a, kaynak: p.kaynak, baslangic: p.baslangic.toISOString(), bitis: p.bitis.toISOString() }));
  });
  for (const [a, i] of sabitSuren) {
    const kaynak = surenKaynagi(b, i);
    const y = kaynak === null || surenVardiyasiz(b, i) ? null : calisanAraligi(b, i.id, kaynak, 0);
    if (kaynak !== null && y !== null) sabitParcalar.push({ anahtar: a, kaynak, baslangic: tarih(b, y.baslangic).toISOString(), bitis: tarih(b, y.bitis).toISOString() });
  }
  const sabitler = sabitParcalar.flatMap(({ kaynak, ...x }) => (kaynak.tur === 'makine' ? [{ ...x, makineId: kaynak.id }] : []));
  // 3669: kişinin sabit işi (kişi kuyruğu ya da bölünmüş işin kişi parçası) kuyruk olmasa da motora gider: makine işi motorsuz yazılmış
  // kişi öncülünün bitişinden önce başlamasın (motor öncülü sabit yerleşimden okur). El tezgâhı yalnız kişinin sabit işi varsa kurulur.
  const kisiSabitleri = sabitParcalar.flatMap(({ kaynak, ...x }) => (kaynak.tur === 'kisi' ? [{ ...x, kisiId: kaynak.id }] : []));
  // 690 b: parti kolu bağı motora öncül olarak gider.
  const isler = [...b.isler.values()];
  const baglar: { anahtar: string; oncul: string }[] = [...partiBaglari(isler)].flatMap(([id, onculler]) => onculler.flatMap((o) => {
    const a = anahtarOf(id), oncul = anahtarOf(o);
    return a === null || oncul === null ? [] : [{ anahtar: a, oncul }];
  }));
  // Sabit duran ek adım da gider: motor onu rotadan bilmez, bilmezse ardılı onun bitişini beklemez (4880).
  const emirleri = new Set([...hepsi, ...adayli.keys()].map((id) => b.isler.get(id)!.uretimEmriId));
  const sabitEkler = [...new Set(sabitParcalar.map((x) => isOf.get(x.anahtar)))].flatMap((i) => (i !== undefined && !motorunAdimi(b, i) && emirleri.has(i.uretimEmriId) ? [i.id] : []));
  const ekler0 = [...hepsi, ...adayli.keys(), ...sabitEkler];
  const ekAdimlar = ekAdimlari(b, ekler0, anahtarOf, adayli);
  baglar.push(...digerArdillar(b, ekler0, anahtarOf));
  // 1202: fason dönüşünü bekleyen adım (bağımsız değilse; motorsuz yoldaki enErken gibi).
  const fasonBekleme = hepsi.flatMap((id) => {
    const i = b.isler.get(id)!;
    const muayeneGun = i.muayeneBekleGun ?? 0;
    const gun = i.motorBekleGun ?? (i.bagimlilik === 'bagimsiz' ? 0 : i.fasonBekleGun ?? 0);
    return gun > 0
      ? [{ id, anahtar: anahtarOf(id)!, gun, ...(muayeneGun > 0 ? { muayeneGun } : {}),
          onculler: (i.fasonOnculleri ?? []).map((o) => ({ anahtar: o.isEmriId !== null && b.isler.has(o.isEmriId) ? anahtarOf(o.isEmriId) : null, gun: o.gun, muayeneGun: o.muayeneGun,
            gecilen: o.gecilen.map((n) => `${i.emirNo}|${String(n)}`) })) }] : [];
  });
  // 4730: motor hedefi 0 olan adıma sıfır süreli yer verir (ardılı onu beklemez); o yer yazılmaz, adım nedeniyle yerleşmemiş kalır.
  const hedefsizYer = (id: number): boolean => {
    const is = b.isler.get(id)!;
    if (!hedefsizMi(is)) return false;
    yerlesmez.add(id);
    yerlesmeyen.push({ isId: id, neden: hedefYok(is.hedefiSifirlayanOp) });
    return true;
  };
  const malzemeBekleyen = new Set<number>();
  const ekMesai = (await s.ekMesailer(db, taslakId)).map(({ makineId, gun, vardiyaId, personelId }) => ({ makineId, gun, vardiyaId, personelId }));
  // 1036 a, 1034: yerleşmeyen kol ya da ek adım öncülünü bekleyen iş (bekleyenAdimlar) bu koşuda yerleşmez; motor onlarsız yeniden koşar.
  const sabitAnahtar = new Set([...sabitParcalar.map((x) => x.anahtar), ...calisanlar.map((c) => c.anahtar)]);
  // Öncülü hazır olmayan iş baştan bilinir (4880): motor onu hiç görmez, nedeni öncülün kendi durumundandır.
  const bekleyen = bekleyenAdimlar(b, new Map([...hepsi, ...adayli.keys()].map((id) => [id, true])), sabitAnahtar, anahtarOf, new Map());
  const oturum: PlanMotoruOturumu = secenek.ortakGirdi?.girdi === undefined ? {} : { girdi: secenek.ortakGirdi.girdi };
  for (let tur = 0; ; tur += 1) {
    yer.clear(); makine.clear(); kisi.clear(); parca.clear(); yerlesmez.clear(); yerlesmeyen.length = 0;
    const kisiKuyrugu = kisiKuyruklari.map((q) => ({ kisiId: q.kisiId, anahtarlar: q.isler.filter((i) => !bekleyen.has(i.isId)).map((i) => anahtarOf(i.isId)!) })).filter((q) => q.anahtarlar.length > 0);
    const kisiAdaylari = kisiKuyrugu.flatMap((q) => q.anahtarlar.flatMap((a) => {
      const l = secenek.kisiAdaylari?.get(idOf.get(a)!);
      return l && l.length > 0 ? [{ anahtar: a, kisiIdler: [...l] }] : [];
    }));
    const ekler = ekAdimlar.filter((e) => !bekleyen.has(idOf.get(e.anahtar)!) || !adayli.has(idOf.get(e.anahtar)!));
    const sonuc = await planMotoru(db, {
      ...secenek.benzetim, kip, simdi: new Date(b.simdi), sabitler: [...sabitler, ...secenek.ekSabitler ?? []], calisanlar, taslakId, oturum, ...(baglar.length > 0 ? { baglar } : {}), ...(ekler.length > 0 ? { ekAdimlar: ekler } : {}),
      ...(fasonBekleme.length > 0 ? { fasonBekleme: fasonBekleme.filter((x) => !bekleyen.has(x.id)).map(({ id: _id, ...x }) => x) } : {}),
      ekMesai,
      ...(kisiKuyrugu.length > 0 ? { kisiKuyruklari: kisiKuyrugu, ...(kisiAdaylari.length > 0 ? { kisiAdaylari } : {}) } : {}),
      ...(kisiSabitleri.length > 0 ? { kisiSabitleri } : {}),
      kuyruklar: kuyruklar.map((q) => ({ ...q, isler: q.isler.filter((i) => !bekleyen.has(i.isId)) })).filter((q) => q.isler.length > 0)
        .map((q) => ({
          makineId: q.makineId, anahtarlar: q.isler.map((i) => anahtarOf(i.isId)!),
          ...(kip === 'sabit' && q.isler.some((i) => i.onizleme !== null) ? { baslangiclar: q.isler.map((i) => i.onizleme?.baslangic ?? null) } : {}),
        })),
    });
    if (secenek.ortakGirdi !== undefined && oturum.girdi !== undefined) secenek.ortakGirdi.girdi = oturum.girdi;
    for (const [id, neden] of bekleyen) { yerlesmez.add(id); yerlesmeyen.push({ isId: id, neden }); }
    // 981 a-1: yerleşemeyen iş (öncülü yerleşmeyen ardılı dahil) nedeniyle yerleşmemiş kalır; öteki işler yazılır.
    for (const a of sonuc.yerlesmeyen) {
      const id = idOf.get(a);
      if (id === undefined || yerlesmez.has(id)) continue;
      yerlesmez.add(id);
      yerlesmeyen.push({ isId: id, neden: sonuc.nedenler?.[a] ?? NEDEN_OLCULEMEDI });
    }
    // 168 b: vardiyası tanımsız tezgâhın işi komutu durdurmaz; yeri yazılmaz, plan cevabında yerleşmemiş kalır.
    for (const a of sonuc.vardiyasiz ?? []) { const id = idOf.get(a); if (id !== undefined) yerlesmez.add(id); }
    // 763: malzemesi ufukta gelmeyen iş de komutu durdurmaz; yeri yazılmaz, komutun özetinde sayısı söylenir.
    malzemeBekleyen.clear();
    for (const a of sonuc.malzemeBekleyen ?? []) { const id = idOf.get(a); if (id !== undefined && !yerlesmez.has(id)) { yerlesmez.add(id); malzemeBekleyen.add(id); } }
    for (const r of sonuc.yerlesimler) {
      const id = idOf.get(r.anahtar);
      const baslangic = new Date(r.baslangic), bitis = new Date(r.bitis);
      if (id === undefined || kisiye.has(id) || yer.has(id) || yerlesmez.has(id) || (kip === 'sabit' && yeniden.get(id) !== r.makineId)
        || (adayli.has(id) && !adayli.get(id)!.includes(r.makineId)) || !(bitis.getTime() >= baslangic.getTime())) {
        throw cakisma(`Sunucu motoru ${anahtarMetni(r.anahtar)} için istenmeyen yer verdi. Plan yazılmadı.`);
      }
      if (hedefsizYer(id)) continue;
      yer.set(id, { baslangic, bitis });
      makine.set(id, r.makineId);
    }
    for (const r of sonuc.kisiYerlesimleri ?? []) {
      const id = idOf.get(r.anahtar);
      const baslangic = new Date(r.baslangic), bitis = new Date(r.bitis);
      if (id === undefined || !kisiye.has(id) || yer.has(id) || yerlesmez.has(id) || !(bitis.getTime() >= baslangic.getTime())) {
        throw cakisma(`Sunucu motoru ${anahtarMetni(r.anahtar)} için istenmeyen yer verdi. Plan yazılmadı.`);
      }
      if (hedefsizYer(id)) continue;
      yer.set(id, { baslangic, bitis });
      kisi.set(id, r.kisiId);
    }
    // 1952 iş 2b: paylı adımın yeri zarftır (ilk payın kaynağı, ilk başlangıç, son bitiş); paylar 1..n, adetleri toplamı adımın adedi.
    for (const r of sonuc.parcaliYerlesimler ?? []) {
      const id = idOf.get(r.anahtar);
      const is = id === undefined ? undefined : b.isler.get(id);
      const l = [...r.parcalar].sort((p, q) => p.no - q.no).map((p) => ({
        no: p.no, adet: p.adet, kaynak: p.kisiId !== null ? { tur: 'kisi' as const, id: p.kisiId } : { tur: 'makine' as const, id: p.makineId! },
        baslangic: new Date(p.baslangic), bitis: new Date(p.bitis),
      }));
      const gecerli = l.length >= 2 && l.every((p, n) => p.no === n + 1 && Number.isInteger(p.kaynak.id) && p.adet > 0 && p.bitis.getTime() >= p.baslangic.getTime())
        && l.reduce((t, p) => t + p.adet, 0) === (is?.adimAdedi ?? is?.adet);
      if (id === undefined || kip !== 'yeni' || adayli.has(id) || yer.has(id) || yerlesmez.has(id) || !gecerli) {
        throw cakisma(`Sunucu motoru ${anahtarMetni(r.anahtar)} için istenmeyen yer verdi. Plan yazılmadı.`);
      }
      yer.set(id, { baslangic: new Date(Math.min(...l.map((p) => p.baslangic.getTime()))), bitis: new Date(Math.max(...l.map((p) => p.bitis.getTime()))) });
      const ilk = l[0]!.kaynak;
      if (ilk.tur === 'kisi') kisi.set(id, ilk.id); else makine.set(id, ilk.id);
      parca.set(id, l);
    }
    for (const id of adayli.keys()) if (!yer.has(id) && !yerlesmez.has(id)) { yerlesmez.add(id); yerlesmeyen.push({ isId: id, neden: bekleyen.get(id) ?? NEDEN_OLCULEMEDI }); }
    const eksik = hepsi.filter((id) => !yer.has(id) && !yerlesmez.has(id));
    if (eksik.length > 0) throw cakisma(`Sunucu motoru şu işleri yerleştirmedi: ${eksik.map((id) => anahtarMetni(anahtarOf(id)!)).join(', ')}. Plan yazılmadı.`);
    const yeni = bekleyenAdimlar(b, yer, sabitAnahtar, anahtarOf, bekleyen);
    if (yeni.size === 0 || tur >= KOL_TURU) break;
    for (const [id, neden] of yeni) bekleyen.set(id, neden);
  }
  const iso = (t: string | Date) => new Date(t).toISOString();
  const fark: MotorFarki = kuyruklar.flatMap((q) => q.isler.flatMap((i) => {
    const y = yer.get(i.isId);
    const o = i.onizleme;
    if (y === undefined || o === null || (Math.abs(Date.parse(o.baslangic) - y.baslangic.getTime()) <= FARK_MS && Math.abs(Date.parse(o.bitis) - y.bitis.getTime()) <= FARK_MS)) return [];
    return [{ anahtar: anahtarOf(i.isId)!, onizleme: { baslangic: iso(o.baslangic), bitis: iso(o.bitis) }, sunucu: { baslangic: iso(y.baslangic), bitis: iso(y.bitis) } }];
  }));
  return { yer, makine, kisi, fark, yerlesmez, malzemeBekleyen, yerlesmeyen, parca };
}
type MotorParcasi = { no: number; adet: number; kaynak: Kaynak; baslangic: Date; bitis: Date };

// 168 b: sunucu motoru kayıtlıyken vardiyası tanımsız tezgâhın işi yerleşmez (motor sürekli çalışma varsaymaz).
const VARDIYASIZ = 'Tezgâhın vardiyası tanımsız.';
const KISI_VARDIYASIZ = 'Kişinin vardiyası seçilmemiş.';
const ROTA_OKUNAMADI = 'emrin açıldığı rota revizyonu okunamadı; plan ürünün yürürlükteki rotasının adımlarıyla kuruldu.';
const CALISIYOR_YERSIZ = 'Sahada çalışıyor; plana girmeden başladı, yayın çalışan işe yer yazmaz.';
const KISIYE_EK = 'Kişiye verilen ek adım yayınla yerleşmez; makine seçin ya da planda elle yerleştirin.';
const HENUZ_YAZILMADI = 'Bu plana henüz yazılmadı; planı güncelleyip canlıya alın.';
// 5525: kendi nedeni yalnız planlanacak, bölünmemiş rota adımında ölçülür; ek adım, süren ve bölünmüş iş kendi cümlesini taşır.
const nedenKapsaminda = (b: Baglam, i: Is): boolean => planMotoru !== null && i.durum === 'planli' && rotaAdimi(i) && !b.yersiz.has(i.id);
function kendiNedeni(b: Baglam, i: Is): YerlesmemeNedeni | null {
  if (!nedenKapsaminda(b, i)) return null;
  if (hedefsizMi(i)) return hedefYok(i.hedefiSifirlayanOp);
  if (b.bekleyenEmirler.has(i.uretimEmriId)) return EMIR_BEKLEMEDE;
  return rotasindaYok(b, i) ? ROTADA_YOK : adimKendiNedeni(nedenSecenekleri(b, i));
}
// Emrin süresi önce gelir; boşsa motor rotanınkini okur.
const sureVarMi = (i: Is): boolean => i.sureDk !== null || i.rotaYerleri[0]?.sureVar === true;
function nedenSecenekleri(b: Baglam, i: Is): NedenSecenegi[] {
  const o = b.nedenOlcusu;
  const merkezGorunur = (id: number) => b.izinli.length === 0 || b.izinli.includes(id);
  const secenek = (yer: RotaKaynagi | null, istasyonId: number | null, sureVar: boolean): NedenSecenegi => {
    const ist = istasyonId === null ? undefined : o.istasyonlar.get(istasyonId);
    const istasyon = ist === undefined ? null : hedef('istasyon', istasyonId, ist.ad);
    const olc = (k: Kaynak): NedenKaynagi[] => {
      const v = b.kaynaklar.get(kaynakAnahtari(k)), h = hedef(k.tur, k.id, v?.ad);
      const vardiyasi = (d: NedenOlcusu['duzenler'][number]) => d.kisi.get(k.id);
      return h === null ? [] : [{
        hedef: h, aktif: v?.aktif === true, gorunur: izinliMi(b, v ?? null), takvimVar: (b.takvimler.get(kaynakAnahtari(k)) ?? null) !== null,
        vardiyali: k.tur === 'kisi' && o.duzenler.some((d) => vardiyasi(d) !== undefined),
        merkezdeAcik: k.tur === 'kisi' && ist !== undefined && o.duzenler.some((d) => { const x = vardiyasi(d); return x !== undefined && d.merkez.get(ist.isMerkeziId)?.has(x) === true; }),
      }];
    };
    const merkezHedefi = ist === undefined ? null : hedef('is-merkezi', ist.isMerkeziId, o.merkezler.get(ist.isMerkeziId));
    return {
      istasyon, istasyonAktif: ist === undefined ? yer?.tur === 'kisi' : ist.aktif, insanli: ist?.insanli === true, sureVar, gorunur: ist === undefined || merkezGorunur(ist.isMerkeziId),
      merkez: merkezHedefi === null ? null : { hedef: merkezHedefi, acik: o.duzenler.some((d) => (d.merkez.get(merkezHedefi.id)?.size ?? 0) > 0) },
      secili: yer === null || yer.tur === 'istasyon' ? null : olc({ tur: yer.tur, id: yer.id })[0] ?? null,
      kaynaklar: istasyonId === null ? [] : (b.istasyonMakineleri.get(istasyonId) ?? []).flatMap(olc),
    };
  };
  // Bir istasyona atanmamış kişi, yetkin olduğu insanlı istasyonlarda çalışır (motorun el tezgâhı da öyle kurulur).
  const yerleri = (k: RotaKaynagi): (number | null)[] => {
    if (k.tur === 'istasyon') return [k.id];
    const ist = b.kaynaklar.get(`${k.tur}:${String(k.id)}`)?.istasyon?.id;
    if (ist !== undefined || k.tur === 'makine') return [ist ?? null];
    const yetkin = [...b.istasyonMakineleri].filter(([, l]) => l.some((x) => x.tur === 'kisi' && x.id === k.id)).map(([id]) => id);
    return yetkin.length === 0 ? [null] : yetkin;
  };
  const [rotaAna, ...alternatifler] = i.rotaYerleri;
  const sureVar = sureVarMi(i);
  const emirYeri: RotaKaynagi | null = i.kaynak ?? (i.istasyonId == null ? rotaAna?.kaynak ?? null : { tur: 'istasyon', id: i.istasyonId });
  const ana = (i.istasyonId != null ? [i.istasyonId] : emirYeri === null ? [null] : yerleri(emirYeri)).map((ist) => secenek(emirYeri, ist, sureVar));
  const yerden = (k: RotaKaynagi, sure: boolean) => yerleri(k).map((ist) => secenek(k, ist, sure));
  const rotadaki = rotaAna !== undefined && (rotaAna.kaynak.tur !== emirYeri?.tur || rotaAna.kaynak.id !== emirYeri.id) ? yerden(rotaAna.kaynak, sureVar) : [];
  return [...ana, ...rotadaki, ...alternatifler.flatMap((x) => yerden(x.kaynak, x.sureVar))];
}
// Neden cevaba yalnız buradan çıkar: adımın kendi nedeni motorunkinin yerine geçer; adı geçen kaynaklardan biri kullanıcıya kapalıysa ad yazılmaz.
function hedefGorunur(b: Baglam, h: PlanlanamamaHedefi): boolean {
  if (b.izinli.length === 0) return true;
  const merkez = h.tur === 'is-merkezi' ? h.id : h.tur === 'istasyon' ? b.nedenOlcusu.istasyonlar.get(h.id)?.isMerkeziId : b.kaynaklar.get(kaynakAnahtari({ tur: h.tur, id: h.id }))?.isMerkeziId;
  return merkez != null && b.izinli.includes(merkez);
}
const gorunurNeden = (b: Baglam, n: YerlesmemeNedeni): YerlesmemeNedeni => ([...(n.hedef === null ? [] : [n.hedef]), ...n.anilan ?? []].every((h) => hedefGorunur(b, h)) ? n : YETKI_DISI);
const yazilacakNeden = (b: Baglam, isId: number, n: YerlesmemeNedeni): YerlesmemeNedeni => {
  const i = b.isler.get(isId);
  return gorunurNeden(b, (i === undefined ? null : kendiNedeni(b, i)) ?? n);
};
// 981 a-1: sunucu motoru kayıtlıyken öncülü yerleşmeyen adım da yerleşmez (bekler). Sıra: kaynağı kullanımda değil, emrin
// rotasında yok, önceki adımı yerleşmedi.
function yerlesmemeNedeni(b: Baglam, i: Is, yerlesmis: ReadonlySet<number>): YerlesmemeNedeni {
  if (planMotoru === null) return yerlesmeme('bilinmiyor', 'Yerleştirilmedi.');
  const k = i.kaynak === null ? undefined : b.kaynaklar.get(kaynakAnahtari(i.kaynak));
  if (k !== undefined && !k.aktif) {
    const h = hedef(k.tur, k.id, k.ad);
    return h === null ? NEDEN_OLCULEMEDI : kaynakPasif(h);
  }
  if (rotasindaYok(b, i)) return ROTADA_YOK;
  // Süresi ya da kaynağı boş süren öncülün planda yazılı yeri varsa ardıl o yere göre dizilir, beklemez.
  for (const { is } of icOnculler(b.isler, i)) {
    const eksik = surenEksigi(b, is);
    if (eksik !== null && (surenVardiyasiz(b, is) || !yerlesmis.has(is.id))) return surenOncul(`OP ${String(is.opNo)}`, eksik);
  }
  const once = icOnculler(b.isler, i).find((o) => planlanacak(o.is) && !yerlesmis.has(o.is.id));
  if (once !== undefined) return yerlesmeme('oncul', `Önceki adım (OP ${once.is.opNo}) yerleşmedi.`);
  if ((partiBaglariOf(b).get(i.id) ?? []).some((o) => { const x = b.isler.get(o); return x !== undefined && planlanacak(x) && !yerlesmis.has(o); })) return BAGLI_PARTI;
  if (b.bekleyenEmirler.has(i.uretimEmriId)) return EMIR_BEKLEMEDE;
  return yerlesmeme('bilinmiyor', i.durum === 'basladi' ? CALISIYOR_YERSIZ : (i.tur ?? 'rota') !== 'rota' && i.kaynak?.tur === 'kisi' ? KISIYE_EK : HENUZ_YAZILMADI);
}
// Planda yeri olmayan işin, kendi nedeni ölçülmediğinde ya da olmadığında yazılan nedeni.
function yersizNedeni(b: Baglam, i: Is, yerlesmis: ReadonlySet<number>): YerlesmemeNedeni {
  if (hedefsizMi(i)) return hedefYok(i.hedefiSifirlayanOp);
  const ek = ekAdimNedeni(b, i);
  if (ek !== null) return ek;
  if (i.sureDk === null) return yerlesmeme('sure-bos', 'Süre bilinmiyor.');
  if (i.kaynak === null && i.rotaKaynaklari.length === 0) return yerlesmeme('istasyon-yok', 'Makine ya da kişi atanmamış.');
  if (b.yersiz.has(i.id)) return yerlesmeme('bolunmus', 'Bölünmüş; parçalar yerleşmedi, bölme duruyor.');
  if (vardiyasizTezgahta(b, i)) return i.kaynak?.tur === 'kisi' ? yerlesmeme('kisi-vardiyasiz', KISI_VARDIYASIZ) : yerlesmeme('takvim-yok', VARDIYASIZ);
  return yerlesmemeNedeni(b, i, yerlesmis);
}
// 686 a: rotada olmayan ek adım (rework, tamir, ek) emrin kendi adımıdır; motor onu rotadan tanımaz, süresi ve emrin içindeki komşuları
// istekle gider. Hazırlık süresi isteğe bağlıdır, boşsa 0'dır (isSuresi). Birim süresi boş ya da metni okunamayan adım gönderilmez: motor
// yerleştiremez, nedeniyle yerleşmemiş kalır.
function ekAdimlari(
  b: Baglam, idler: readonly number[], anahtarOf: (id: number) => string | null, adaylar: ReadonlyMap<number, readonly number[]> = new Map(),
): NonNullable<PlanMotoruIstegi['ekAdimlar']> {
  const sayi = (x: string | null) => (x === null || x.trim() === '' || !Number.isFinite(Number(x)) ? null : Number(x));
  const emri = (e: number) => [...b.isler.values()].filter((x) => x.uretimEmriId === e).sort((x, y) => x.sira - y.sira);
  return idler.map((id) => b.isler.get(id)!).filter((i) => !motorunAdimi(b, i)).sort((x, y) => x.uretimEmriId - y.uretimEmriId || x.sira - y.sira)
    .flatMap((i) => {
      const ayarDk = i.ayarSuresiDk === null ? 0 : sayi(i.ayarSuresiDk), birimDk = sayi(i.birimSureDk);
      if (ayarDk === null || birimDk === null) return [];
      // 1248 a: komşular öncül listesinden: en yakın (son) öncülü ve onu ilk bekleyen adım.
      const l = emri(i.uretimEmriId);
      const komsu = (x: Is | undefined) => (x === undefined ? null : anahtarOf(x.id));
      const ardil = l.find((x) => x.sira > i.sira && icOnculler(b.isler, x).some((o) => o.is.id === i.id));
      const aday = adaylar.get(i.id) ?? [];
      return [{
        anahtar: anahtarOf(i.id)!, ad: i.ad, oncul: komsu(icOnculler(b.isler, i).at(-1)?.is), ardil: komsu(ardil), ayarDk, birimDk, adet: i.adimAdedi ?? i.adet,
        ...(aday.length > 0 ? { adaylar: aday.map((m) => ({ makineId: String(m), ayarDk, birimDk })) } : {}),
      }];
    });
}
// 5789: ek adımı bekleyen adım birden çoksa (iki alt parçanın önüne konan iş) ilki ekAdimlari'nda ardıldır, ötekiler ayrı bağla bekler.
function digerArdillar(b: Baglam, idler: readonly number[], anahtarOf: (id: number) => string | null): { anahtar: string; oncul: string }[] {
  return idler.map((id) => b.isler.get(id)!).filter((i) => !motorunAdimi(b, i)).flatMap((i) => {
    const oncul = anahtarOf(i.id);
    const ardillar = [...b.isler.values()].filter((x) => x.uretimEmriId === i.uretimEmriId && x.sira > i.sira && icOnculler(b.isler, x).some((o) => o.is.id === i.id));
    return oncul === null ? [] : ardillar.sort((x, y) => x.sira - y.sira).slice(1).flatMap((x) => { const anahtar = anahtarOf(x.id); return anahtar === null ? [] : [{ anahtar, oncul }]; });
  });
}
// 4869, 4880: vardiyası tanımsız tezgâhta ya da vardiyası seçilmemiş kişide süren işin bitişi bilinmez; yeri verilmez, sonraki adımı bekler.
const surenKaynagi = (b: Baglam, i: Is): Kaynak | null => b.fiili.get(i.id) ?? i.kaynak;
const surenVardiyasiz = (b: Baglam, i: Is): boolean => {
  const k = surenKaynagi(b, i);
  return planMotoru !== null && (b.gercek.get(i.id)?.kalanDk ?? 0) > 0 && k !== null && (b.takvimler.get(kaynakAnahtari(k)) ?? null) === null;
};
// Süren işin bitişini bilinmez kılan eksik: süresi, kaynağı ya da kaynağının vardiyası. Bitişi hesaplanabiliyorsa null.
const surenEksigi = (b: Baglam, i: Is): SurenEksigi | null => {
  if (planMotoru === null || i.durum !== 'basladi') return null;
  if (i.sureDk === null) return 'sure';
  const k = surenKaynagi(b, i);
  if (k === null) return 'kaynak';
  return surenVardiyasiz(b, i) ? k.tur : null;
};
// 5613: vardiyası seçilmemiş kişide süren adımın motorda tezgâhı yoktur, motor "uygun tezgâh yok" der; gerçek neden kişinin vardiyasıdır.
const surenKisiNedeni = (b: Baglam, i: Is): YerlesmemeNedeni | null => {
  const k = surenKaynagi(b, i), h = k?.tur === 'kisi' && surenVardiyasiz(b, i) ? hedef('kisi', k.id, b.kaynaklar.get(kaynakAnahtari(k))?.ad) : null;
  return h === null ? null : kisiVardiyasiz(h);
};
const surenVardiyasizUyarisi = (tur: Kaynak['tur'] | undefined) =>
  `${tur === 'kisi' ? 'Kişinin vardiyası seçilmemiş' : 'Tezgâhın vardiyası tanımsız'}; iş sürüyor, bitişi bilinmediği için sonraki adımı yerleşmez.`;
const vardiyasizTezgahta = (b: Baglam, i: Is): boolean =>
  planMotoru !== null && (i.kaynak?.tur === 'makine' || i.kaynak?.tur === 'kisi') && (b.takvimler.get(kaynakAnahtari(i.kaynak)) ?? null) === null;

// Takvim (PL-04): kaynağın vardiya takvimi. Taslakta kapatılan gün (stüdyo denemesi) çalışma vermez. B-2483-6 (168 b): sunucu motoru
// kayıtlıyken vardiyası tanımsız makinenin çalışma zamanı yoktur (motor oraya iş dizmez; istasyon yükü, elle yerleştirme ve kestirim de 24
// saat saymaz). 2511 a: vardiyası seçilmemiş kişi de öyle (motor ona el tezgâhı kurmaz, girdi.betik). Motorsuz kurulumda takvimsiz kaynak
// eskisi gibi sürekli çalışır.
function anahtarTakvimi(b: Baglam): (anahtar: string) => Takvim {
  const kapali = b.kapaliGunler.map((g) => ({ baslangic: b.gun0 + g * GUN_DK, bitis: b.gun0 + (g + 1) * GUN_DK }));
  // Vardiyadan okunan aralıkla aynı ufuk (bugün dahil TAKVIM_GUN + 1 gün).
  const surekli = [{ baslangic: b.gun0, bitis: b.gun0 + (TAKVIM_GUN + 1) * GUN_DK }];
  const bellek = new Map<string, Takvim>();
  return (anahtar) => {
    if (!bellek.has(anahtar)) {
      const okunan = b.takvimler.get(anahtar) ?? null;
      const t = okunan === null && planMotoru !== null && (anahtar.startsWith('makine:') || anahtar.startsWith('kisi:')) ? [] : okunan;
      const cikan = [...kapali, ...(b.takvimsizKapali.get(anahtar) ?? [])];
      bellek.set(anahtar, cikan.length === 0 ? t : araliktanCikar(t ?? surekli, cikan));
    }
    return bellek.get(anahtar)!;
  };
}
const takvim = (b: Baglam): ((k: Kaynak) => Takvim) => { const t = anahtarTakvimi(b); return (k) => t(kaynakAnahtari(k)); };
// 4300: işin takvimi. Kişideki el işi işin istasyonunun iş merkezi ve kişinin vardiyasıyla çalışır (kisi:<kişi>@<istasyon>); istasyonsuz iş,
// okunmamış ya da merkezsiz (null) istasyon takvimi kişinin kendi takvimidir (bugünkü).
const isTakvimi = (b: Baglam): ((k: Kaynak, isEmriId: number) => Takvim) => {
  const t = anahtarTakvimi(b);
  return (k, isEmriId) => {
    const ist = k.tur === 'kisi' ? b.isler.get(isEmriId)?.istasyonId ?? null : null;
    const a = ist === null ? null : takvimAnahtari({ tur: 'kisi', id: k.id, istasyonId: ist });
    return t(a !== null && (b.takvimler.get(a) ?? null) !== null ? a : kaynakAnahtari(k));
  };
};
const gunDakikalari = (b: Baglam, t: Takvim): number[] =>
  Array.from({ length: UFUK_GUN }, (_, g) => Math.round(kesisimDk(t, b.gun0 + g * GUN_DK, b.gun0 + (g + 1) * GUN_DK)));

// İstasyon x gün dolu dakika (matris ve PL-09).
function istasyonGunYuku(b: Baglam, yerler: readonly Yer[]): Map<number, number[]> {
  const yuk = new Map<number, number[]>();
  const t = takvim(b);
  for (const y of isgal(yerler)) {
    const i = b.kaynaklar.get(kaynakAnahtari(y.kaynak))?.istasyon?.id;
    if (i === undefined) continue;
    const l = yuk.get(i) ?? Array<number>(UFUK_GUN).fill(0);
    const parcalar = calisilanParcalar(t(y.kaynak), y);
    for (let g = 0; g < UFUK_GUN; g += 1) l[g]! += kesisimDk(parcalar, b.gun0 + g * GUN_DK, b.gun0 + (g + 1) * GUN_DK);
    yuk.set(i, l);
  }
  return yuk;
}

// PL-09: istasyon ataması olan kişisi bulunan iş merkezlerinin kişi-dakika ihtiyacı ve kapasitesi; kişisi olmayan merkezde veri yok sayılır.
// Kapasite kişi takvimlerinin toplamıdır: onaylı izin günü 0, planlı fazla mesai eklenmiş (vardiya). Vardiyası tanımsız kişi 0 sayılır.
function personelVerisi(b: Baglam, yerler: readonly Yer[]) {
  const yuk = istasyonGunYuku(b, yerler);
  const istasyonMerkezi = new Map<number, number>();
  for (const k of b.kaynaklar.values()) if (k.istasyon && k.isMerkeziId !== null) istasyonMerkezi.set(k.istasyon.id, k.isMerkeziId);
  const t = anahtarTakvimi(b);
  // 2511 a: vardiyası tanımsız kişi (vardiyası seçilmemiş) kapasiteye girmez; iş merkezinin bütün vardiyalarıyla sayılsaydı kişi-saat şişerdi.
  const kisiDakikasi = (kisiId: number) => {
    const anahtar = `kisi:${kisiId}`;
    return (b.takvimler.get(anahtar) ?? null) === null ? Array<number>(UFUK_GUN).fill(0) : gunDakikalari(b, t(anahtar));
  };
  const girdi: PersonelMerkezi[] = [...b.merkezler].filter(([id, m]) => m.kisiler.length > 0 && (b.izinli.length === 0 || b.izinli.includes(id))).map(([id, m]) => ({
    isMerkeziId: id, gunSayisi: UFUK_GUN, kisiler: m.kisiler.map((k) => ({ calismaDk: kisiDakikasi(k.kisiId), pay: k.pay })),
    istasyonlar: [...istasyonMerkezi].filter(([, mid]) => mid === id).map(([iid]) => ({ yuk: yuk.get(iid) ?? [], operator: b.operator.get(iid) ?? 1 })),
  }));
  return personelYuku(girdi).map((p) => ({ ...p, kod: b.merkezler.get(p.isMerkeziId)!.kod, ad: b.merkezler.get(p.isMerkeziId)!.ad }));
}

// Kapsam: iş merkezi kısıtlı kullanıcı yalnız izinli iş merkezlerindeki istasyonların kaynaklarını görür ve yazar; istasyonsuz kişi
// yalnız kısıtsız kullanıcıya açıktır (VARSAYIM; istasyon-kişi bağı gelince netleşir).
const izinliMi = (b: Baglam, k: KaynakBilgisi | null): boolean =>
  b.izinli.length === 0 || (k !== null && k.isMerkeziId !== null && b.izinli.includes(k.isMerkeziId));

// Bölünmüş işin yeri zarftır; kaynağı dolduran parçalarıdır (isgal).
type Yer = Aralik & { isEmriId: number; kaynak: Kaynak; parcalar?: (Aralik & { no: number; kaynak: Kaynak })[] };
// Çalışan iş planlanan makinede değil, terminalin çalıştırdığı makinededir (393 d); bölünmüş iş saklı parçalarıyla kalır.
const kaynakOf = (b: Pick<Baglam, 'simdi'> | Baglam, y: YerlesimSatiri): Kaynak =>
  ('fiili' in b && !y.parcalar?.length ? b.fiili.get(y.isEmriId) : undefined) ?? y.kaynak;
// Çalışmanın saatleri dakikaya yuvarlanarak yazılır (planAni); süre sınırında bu kadar pay bırakılır.
const YUVARLAMA_DK = 1;
// Bundan kısa kayma "itildi" diye söylenmez: Kokpit'in planı çeyrek saate iner, birkaç dakikalık fark kullanıcıya haber değildir (4840).
const KAYMA_ESIGI_DK = 15;
const yerOf = (b: Pick<Baglam, 'simdi'> | Baglam, y: YerlesimSatiri): Yer & { kilitli: boolean; dondurulmus: boolean; elleSira: number | null; elleIstasyonId: number | null; elleKaynak: boolean } => ({
  isEmriId: y.isEmriId, kaynak: kaynakOf(b, y), ...(gerceklesenAralik(b, y) ?? { baslangic: dk(b, y.baslangic), bitis: dk(b, y.bitis) }), kilitli: y.kilitli, dondurulmus: y.dondurulmus, elleSira: y.elleSira,
  elleIstasyonId: y.elleIstasyonId ?? null, elleKaynak: y.elleKaynak ?? false,
  ...(y.parcalar?.length ? { parcalar: y.parcalar.map((p) => ({ no: p.no, kaynak: p.kaynak, baslangic: dk(b, p.baslangic), bitis: dk(b, p.bitis) })) } : {}),
});
// Kalan süre son sayımdan sayılır, şimdiden değil: aynı veriyle her okuma aynı planı verir. Bölünmüş çalışan iş saklı parçalarıyla kalır
// (parça başına gerçekleşen yok); planlamacının ileriye sıraladığı çalışan iş (A4) saklı yerinde kalır.
function gerceklesenAralik(b: Pick<Baglam, 'simdi'> | Baglam, y: YerlesimSatiri): Aralik | null {
  if (!('gercek' in b) || y.parcalar?.length || ileriSirali(b, y)) return null;
  return calisanAraligi(b, y.isEmriId, kaynakOf(b, y), dk(b, y.baslangic));
}
// 5616: sayım bugünden önceyse kaynağın o günlerdeki çalışması plan takviminin önüne eklenir (motorda kalanBitis aynı kuraldır).
function surenTakvimi(b: Baglam, kaynak: Kaynak, sayim: number): Takvim {
  const t = takvim(b)(kaynak), once = sayim < b.gun0 ? b.gecmis.get(kaynakAnahtari(kaynak)) : undefined;
  return once === undefined || t === null || t.length === 0 ? t : [...once, ...araliktaKal(t, b.gun0, Infinity)];
}
// Çalışan işin şimdiye uzanan yeri: başladığı an (yoksa yedek başlangıç), bitişi son sayımdan kalan verimli süre kadar sonra, kaynağın takvimiyle.
function calisanAraligi(b: Baglam, isEmriId: number, kaynak: Kaynak, yedekBaslangic: number): Aralik | null {
  const g = b.gercek.get(isEmriId);
  if (g === undefined) return null;
  const cikis = g.cikis ?? 0;
  const kalan = verimliSure(g.kalanDk, g.ayarDk, verimi(b)(kaynak));
  return { baslangic: Math.min(g.baslangic ?? yedekBaslangic, 0), bitis: calismaBitisi(surenTakvimi(b, kaynak, cikis), cikis, kalan) ?? cikis + kalan };
}
// Süren iş yalnız başladıktan sonra elle arkaya sıralanmışsa ileride durur (A4). Öteki ileri yer, işin planlanandan önce başladığını gösterir:
// gerçeği geçerlidir. Vardiya arasında kuyruğun başı ilk çalışma anıdır, arkaya alınmış sayılmaz.
const ILERI_SIRA_DK = 1;
const ileriSirali = (b: Baglam, y: YerlesimSatiri): boolean => y.elleSira !== null && b.sureninSirasi.has(y.isEmriId)
  && dk(b, y.baslangic) > b.okumaDk + ILERI_SIRA_DK
  && dk(b, y.baslangic) > (calismaBasi(isTakvimi(b)(kaynakOf(b, y), y.isEmriId), b.okumaDk) ?? b.okumaDk) + ILERI_SIRA_DK;
const cevapAraligi = (b: Baglam, y: YerlesimSatiri): { baslangic: string; bitis: string } => {
  const a = gerceklesenAralik(b, y);
  if (a === null) return { baslangic: y.baslangic.toISOString(), bitis: y.bitis.toISOString() };
  return { baslangic: tarih(b, a.baslangic).toISOString(), bitis: tarih(b, a.bitis).toISOString() };
};
// Kaynak doluluğu: bölünmüş iş her parçasıyla kendi kaynağında, bölünmemiş iş kendi yeriyle.
const isgal = (yerler: readonly Yer[]): Yer[] =>
  yerler.flatMap((y) => (y.parcalar?.length ? y.parcalar.map((p) => ({ isEmriId: y.isEmriId, kaynak: p.kaynak, baslangic: p.baslangic, bitis: p.bitis })) : [y]));
const bolunmus = (y: Pick<YerlesimSatiri, 'parcalar'> | undefined): boolean => (y?.parcalar?.length ?? 0) > 0;
const BOLUNMUS_ISI = 'Bölünmüş iş parça parça yazılır (Reçete ve Rota plan ekranı); burada önce parçaları birleştir.';
// Bölme yazıldıktan sonra önceki adım hurdayla bitince adım adedi düşer; parçaların yazılı adetleri değişmez, süreleri adım adedine oranla
// hesaplanır (40'tan 39 sağlam: her parça 39/40). Adet yalnız azalır ya da aynı kalır (ek adet bölmeyi geçersiz kılmaz).
function uzlasikParcalar<P extends { adet: number }>(is: Is, parcalar: readonly P[]): P[] {
  const toplam = parcalar.reduce((t, p) => t + p.adet, 0);
  const adim = is.adimAdedi ?? is.adet;
  return toplam > 0 && adim < toplam ? parcalar.map((p) => ({ ...p, adet: (p.adet * adim) / toplam })) : [...parcalar];
}
const parcaIso = (p: ParcaSatiri) => ({ no: p.no, adet: p.adet, kaynak: p.kaynak, baslangic: p.baslangic.toISOString(), bitis: p.bitis.toISOString(), elleKaynak: p.elleKaynak });

// 3793: bölünmüş öncülde sınır her parçanın kendi sınırının en büyüğüdür (motorun pay kuralı, engine predBound): akışlı ardıl her parçanın
// ilk devir partisini, bekleyen ardıl son bitişi bekler. Zarf tek iş sayılsaydı akışlı ardıl ilk parçanın devriyle başlar, Kokpit'ten erken yazılırdı.
type OnculYeri = Aralik & { kaynak: Kaynak; parcalar?: readonly (Aralik & { kaynak: Kaynak })[] };
function onculBaslangici(b: Baglam, x: Is, oy: OnculYeri): number {
  const t = takvim(b);
  const l = oy.parcalar?.length ? oy.parcalar : [oy];
  return Math.max(...l.map((p) => enErkenBaslangic(x, p, Number.NEGATIVE_INFINITY, t(p.kaynak), verimi(b)(p.kaynak))));
}

// Emir içi öncüllerin (1248 a, 1245 a: listedeki her öncül kendi türü ve deviriyle) yerine göre en erken başlangıç (öncülün takvimi ve
// verimiyle) ve akışlı işin en erken bitişi (kendi kaynağının takvimi ve verimiyle); yeri olan öncül yoksa sınır yok.
function onculSinirlari(b: Baglam, isEmriId: number, yerler: readonly Yer[], kaynak: Kaynak): { enErken: number | null; enErkenBitis: number | null } {
  const is = b.isler.get(isEmriId);
  if (!is) return { enErken: null, enErkenBitis: null };
  const t = isTakvimi(b);
  let enErken: number | null = null;
  let bitis: number | null = null;
  for (const o of icOnculler(b.isler, is)) {
    const oy = yerler.find((y) => y.isEmriId === o.is.id);
    if (!oy) continue;
    const x = onculeGore(is, o);
    const bas = onculBaslangici(b, x, oy);
    const son = enErkenBitis(x, oy, t(kaynak, is.id), verimi(b)(kaynak));
    enErken = Math.max(enErken ?? bas, bas);
    if (son !== null && son !== Number.NEGATIVE_INFINITY) bitis = Math.max(bitis ?? son, son);
  }
  return { enErken, enErkenBitis: bitis };
}

// 308 b: planlanacak adım, emirdeki önceki adımın izin verdiği en erken andan önce başlayamaz. Verilen emirlerin bütün yerleşik
// planlı adımlarına bakılır (taşınan adım sonrakini de aykırı bırakabilir); ilk aykırı adımın metni döner.
// 3600: ileti hangi adımın, kilitliyse kilit saatinin ve sınırı koyan öncülün bitişinin söyler ("kilidi kaldır ve yeniden diz" kararı bundan verilir).
function sinirlayanOncul(b: Baglam, y: Yer, yerler: readonly Yer[]): { is: Is; bitis: number } | null {
  const is = b.isler.get(y.isEmriId);
  if (!is) return null;
  let en: { is: Is; bitis: number; bas: number } | null = null;
  for (const o of icOnculler(b.isler, is)) {
    const oy = yerler.find((z) => z.isEmriId === o.is.id);
    if (!oy) continue;
    const bas = onculBaslangici(b, onculeGore(is, o), oy);
    if (en === null || bas > en.bas) en = { is: o.is, bitis: oy.bitis, bas };
  }
  return en;
}
// 3669: sıraya aykırı adımların yapısal hâli (ekran saatleri ve farkı kendisi gösterir); siraIhlali bunun ilkinin iletisidir.
interface SiraIhlaliSatiri { y: Yer; is: Is; kilitli: boolean; oncul: { is: Is; bitis: number } | null }
function siraIhlalleri(b: Baglam, yerler: readonly Yer[], uretimEmriIdleri: ReadonlySet<number>): SiraIhlaliSatiri[] {
  const sonuc: SiraIhlaliSatiri[] = [];
  for (const y of yerler) {
    const is = b.isler.get(y.isEmriId);
    if (!is || is.durum !== 'planli' || !uretimEmriIdleri.has(is.uretimEmriId)) continue;
    const { enErken } = onculSinirlari(b, y.isEmriId, yerler, y.kaynak);
    if (enErken === null || !sirayaAykiri(y.baslangic, enErken)) continue;
    sonuc.push({ y, is, kilitli: 'kilitli' in y && y.kilitli === true, oncul: sinirlayanOncul(b, y, yerler) });
  }
  return sonuc;
}
function siraIhlaliMetni(b: Baglam, { y, is, kilitli, oncul: o }: SiraIhlaliSatiri): string {
  const ad = `${is.emirNo} OP ${is.opNo}`;
  const oncul = o === null ? '' : ` Öncül ${o.is.emirNo} OP ${o.is.opNo} ${zamanMetni(b, o.bitis)}'de bitiyor.`;
  return kilitli
    ? `${ad} elle kilitli (${zamanMetni(b, y.baslangic)}) ve önceki adımı bitmeden başlıyor (sıraya aykırı).${oncul} Kilitli adım öncülden önce başlayamaz; kilidi öncülün bitişinden sonraya alın ya da kaldırın.`
    : `${ad} önceki adımı bitmeden başlıyor (sıraya aykırı); ${zamanMetni(b, y.baslangic)}'de başlıyor.${oncul}`;
}
function siraIhlali(b: Baglam, yerler: readonly Yer[], uretimEmriIdleri: ReadonlySet<number>): string | null {
  const ilk = siraIhlalleri(b, yerler, uretimEmriIdleri)[0];
  return ilk === undefined ? null : siraIhlaliMetni(b, ilk);
}

const siraDenetle = (b: Baglam, yerler: readonly Yer[], isEmriId: number): void => {
  const e = b.isler.get(isEmriId)?.uretimEmriId;
  const ihlal = e === undefined ? null : siraIhlali(b, yerler, new Set([e]));
  if (ihlal !== null) throw cakisma(`${ihlal} Önceki adımın bitişinden sonraya yerleştir.`);
};

function uyariListesi(b: Baglam, y: Yer, yerler: readonly Yer[]): string[] {
  const is = b.isler.get(y.isEmriId);
  if (!is) return [];
  const u = uyarilar(y, { teslimDk: teslimDk(b, is.teslim), ...onculSinirlari(b, y.isEmriId, yerler, y.kaynak), rotaKaynaklari: is.rotaKaynaklari });
  const k = b.kaynaklar.get(kaynakAnahtari(y.kaynak));
  if (k && !k.aktif) u.push(`${k.kod ?? k.ad} kullanımda değil (arıza ya da pasif).`);
  // S3: makinede iş makinenin istasyonunda, kişide iş emrinin istasyonunda (yoksa rotadaki makinenin istasyonunda) başlar; terminalle aynı.
  const rotaIst = is.istasyonId ?? is.rotaKaynaklari.map((x) => b.kaynaklar.get(kaynakAnahtari(x))).find((x) => x?.tur === 'makine')?.istasyon?.id ?? null;
  const yetkinlik = new Set([y.kaynak, ...(y.parcalar ?? []).map((p) => p.kaynak)].map((x) => yetkinlikUyarisi(
    x, x.tur === 'makine' ? b.kaynaklar.get(kaynakAnahtari(x))?.istasyon?.id ?? null : rotaIst, b.yetkinlik, TERMINAL_YETKINLIGI)));
  for (const m of yetkinlik) if (m !== null) u.push(m);
  for (const x of new Set([y.kaynak, ...(y.parcalar ?? []).map((p) => p.kaynak)].map((k) => kisiBaskaIstasyonda(k, rotaIst, b.kisiIstasyonu)))) if (x !== null) u.push(x);
  // 2511 a: vardiyası seçilmemiş kişiye yerleşen iş uyarı alır; motor kayıtlıyken kişinin çalışma zamanı yoktur (anahtarTakvimi), uyarı
  // yalnız önceden yerleşmiş ya da motorsuz kurulumdaki iş içindir. Kapasiteye girmez.
  if ([y.kaynak, ...(y.parcalar ?? []).map((p) => p.kaynak)].some((x) => x.tur === 'kisi' && (b.takvimler.get(kaynakAnahtari(x)) ?? null) === null)) u.push(KISI_VARDIYASIZ);
  if (!y.parcalar?.length && surenVardiyasiz(b, is)) u.push(surenVardiyasizUyarisi(surenKaynagi(b, is)?.tur));
  if (is.taslakEmir) u.push('Taslak emir: plana alınınca kesinleşir.');
  const ilk = ilkTeslimGecikmesi(b, is, y);
  if (ilk !== null) u.push(ilk);
  return u;
}

// 4371 madde 2: takvimi dağıtılmamış emrin son adımı ilk teslim satırını termininin gün sonundan (tesis saati) sonra çıkarıyorsa uyarı;
// emrin dizilişi değişmez. Son adım emrin plandaki (açık) adımlarından en büyük sıralısıdır.
function ilkTeslimGecikmesi(b: Baglam, is: Is, y: Yer): string | null {
  const t = b.takvimIsaretleri.get(is.uretimEmriId);
  if (t === undefined) return null;
  for (const x of b.isler.values()) if (x.uretimEmriId === is.uretimEmriId && x.sira > is.sira) return null;
  const an = ilkTeslimAni({
    baslangic: y.baslangic, bitis: y.bitis, ayarDk: is.ayarDk, adet: is.adimAdedi ?? is.adet, devirAdedi: is.devirAdedi, islenen: is.islenenAdet ?? 0,
  }, t.ilkAdet, takvim(b)(y.kaynak));
  return an !== null && an > (gunSonu(t.ilkTermin) - b.simdi) / DK ? ilkTeslimUyarisi(is.emirNo, t.ilkTermin, t.ilkAdet) : null;
}

const rotaAdimi = (i: Is) => (i.tur ?? 'rota') === 'rota';
// 5528: "Rotayı güncelle"den kalan süren adım emrin yeni revizyonunda yoktur; motor onu ek adım gibi rotasız tanır.
const motorunAdimi = (b: Baglam, i: Is): boolean => rotaAdimi(i) && !rotasindaYok(b, i);
const planlanacak = (i: Is) => i.durum === 'planli' || i.durum === 'basladi';
// 1034: hatalı parçanın kolundaki kalite kararı adımı ve planlamanın doldurmadığı rework adımı süresiz ve kaynaksızdır; plan onları dizmez.
// B-2482-11: öteki kaynaksız ek adımın nedeni eksiğidir; aday tezgâhı motor önerisi kurar (ekAdimAdaylari).
function ekAdimNedeni(b: Baglam, i: Is): YerlesmemeNedeni | null {
  if (!kaynaksizMi(i) || rotaAdimi(i)) return null;
  if (i.tur === 'ek' && i.sureDk === null) return yerlesmeme('ek-adaysiz', 'Süresiz ve kaynaksız ek adım plana girmez (hatalı parçada kalite kararı; karar verilince kapanır).');
  return ekAdimEksigi(b, i);
}
function ekAdimEksigi(b: Baglam, i: Is): YerlesmemeNedeni {
  if (!ekAdimSuresiVar(i)) return ekAdimSuresiz;
  if (!kaynaksizMi(i)) return seciliKaynakEksigi(b, i);
  const makineler = ekAdimMakineleri(b, i);
  if (makineler.length === 0) return ekAdimTezgahsiz;
  return ekAdimAdaylari(b, i).length === 0 ? YETKI_DISI : ekAdimKaynaksiz;
}

// Kaynağı seçilmiş ama motora gidemeyen ek adım: seçilen kaynak kullanımda değildir, vardiyasızdır ya da kullanıcıya kapalıdır.
function seciliKaynakEksigi(b: Baglam, i: Is): YerlesmemeNedeni {
  const secili = i.kaynak === null ? i.rotaKaynaklari : [i.kaynak];
  const vardiyasi = vardiyasiOlanKisiler(b);
  const vardiyasiz = secili.find((k) => { const v = b.kaynaklar.get(kaynakAnahtari(k)); return k.tur === 'kisi' && v?.aktif === true && !vardiyasi.has(k.id); });
  const kisi = vardiyasiz === undefined ? null : kaynakHedefi(b, vardiyasiz);
  if (kisi !== null) return kisiVardiyasiz(kisi);
  if (secili.some((k) => b.kaynaklar.get(kaynakAnahtari(k))?.aktif === true)) return YETKI_DISI;
  const h = kaynakHedefi(b, secili[0]!);
  return h === null ? NEDEN_OLCULEMEDI : kaynakPasif(h);
}

// 6c: emrin satırı ve çarpanı, öncelik bedeliyle aynı kaynaktan (196 a, 195 a). Katkı payı bilinmeyen satırda kâr riski işlemez.
function planinMaliyeti(b: Baglam, emirler: readonly { id: number; teslimDk: number | null; bit: number | null }[]): { tl: number; bilinmeyen: number } | null {
  return b.fiyatGorur ? tlToplami(b, emirler) : null;
}

// Emrin bilgisi ilk işinden, iç işi kalmamışsa sondaki dış işinden (5217).
type EmirBilgisi = Pick<Is, 'uretimEmriId' | 'siparisSatiriId' | 'adet' | 'oncelik' | 'teslim'>;
function emirBilgileri(b: Baglam, isler: Iterable<Is>): Map<number, EmirBilgisi> {
  const m = new Map<number, EmirBilgisi>();
  for (const i of [...isler, ...b.disSon.sonlar]) if (!m.has(i.uretimEmriId)) m.set(i.uretimEmriId, i);
  return m;
}
// Sonunda dış iş olan emirlerin dönüşü, simdi'ye göre dakika.
function donuslerDk(b: Baglam, yerler: readonly Yer[]): Map<number, number | null> {
  const bitis = new Map<number, number>();
  for (const y of yerler) bitis.set(y.isEmriId, Math.max(bitis.get(y.isEmriId) ?? -Infinity, b.simdi + y.bitis * DK));
  return new Map([...emirDonusleri(b.disSon, (id) => bitis.get(id) ?? null, b.simdi)].map(([id, an]) => [id, an === null ? null : (an - b.simdi) / DK]));
}

function tlToplami(b: Baglam, emirler: readonly { id: number; teslimDk: number | null; bit: number | null }[]): { tl: number; bilinmeyen: number } {
  const ilkIs = emirBilgileri(b, b.isler.values());
  return planMaliyeti(emirler.map((e) => {
    const i = ilkIs.get(e.id);
    const satir = i ? emirSatiri(b, i) : null;
    const ham = i?.siparisSatiriId == null ? null : b.siparisSatirlari.get(i.siparisSatiriId) ?? null;
    // 284 a: ceza ve vade müşteriyle anlaşılan terminden işler (satırın, yoksa siparişin); emrin teslimi yalnız sıralamadadır.
    return {
      bitDk: e.bit, teslimDk: satir ? teslimDk(b, satir.termin) : e.teslimDk, satir: satir && { ...satir, katkiPayi: b.katkilar.get(e.id) ?? null },
      carpan: emirCarpani(b, i ?? null), pay: i ? adetPayi(ham, i.adet, gelirAdedi(b, i)) : 1,
    };
  // 1448 a: finansman oranı yalnız finansın tek oranıdır; finansta yoksa finansman bedele girmez (elle orana düşülmez).
  }), { tabanSaat: b.bedelAyari.tabanBedelSaat, finansmanOraniGun: b.finansmanOraniGun, karRiskiOraniGun: b.bedelAyari.karRiskiOraniGun });
}

function gosterge(b: Baglam, yerler: readonly Yer[]) {
  const emirler = new Map<number, { id: number; teslimDk: number | null; isSayisi: number; donusDk?: number | null }>();
  for (const i of b.isler.values()) {
    if (!planlanacak(i)) continue;
    const e = emirler.get(i.uretimEmriId) ?? { id: i.uretimEmriId, teslimDk: teslimDk(b, i.teslim), isSayisi: 0 };
    e.isSayisi += 1;
    emirler.set(i.uretimEmriId, e);
  }
  const ilkIs = emirBilgileri(b, [...b.isler.values()].filter(planlanacak));
  for (const [id, donusDk] of donuslerDk(b, yerler)) emirler.set(id, { ...(emirler.get(id) ?? { id, teslimDk: teslimDk(b, ilkIs.get(id)!.teslim), isSayisi: 0 }), donusDk });
  // Doluluğun paydası istasyonun aktif kaynaklarının ufuktaki çalışma dakikasıdır (PL-04).
  const t = anahtarTakvimi(b);
  const kaynakSayisi = new Map<number, number>();
  const istasyonKapasitesi = new Map<number, number>();
  for (const k of b.kaynaklar.values()) {
    if (!k.aktif || !k.istasyon) continue;
    kaynakSayisi.set(k.istasyon.id, (kaynakSayisi.get(k.istasyon.id) ?? 0) + 1);
    istasyonKapasitesi.set(k.istasyon.id, (istasyonKapasitesi.get(k.istasyon.id) ?? 0) + kesisimDk(t(kaynakAnahtari(k)), 0, UFUK_DK));
  }
  const g = gostergeler(isgal(yerler.filter((y) => b.isler.has(y.isEmriId))).map((y) => {
    const k = b.kaynaklar.get(kaynakAnahtari(y.kaynak));
    return { ...y, uretimEmriId: b.isler.get(y.isEmriId)!.uretimEmriId, anahtar: kaynakAnahtari(y.kaynak), ad: k?.ad ?? '?', istasyon: k?.istasyon ?? null };
  }), [...emirler.values()], UFUK_DK, (id) => kaynakSayisi.get(id) ?? 1, { takvim: (a) => t(a), istasyon: (id) => istasyonKapasitesi.get(id) ?? 0 }, (l) => planinMaliyeti(b, l));
  const personel = personelVerisi(b, yerler);
  // 507 1 a: ayar saati ve öncelik ağırlıklı gecikme, ağırlığın adet payı fiyat göstergesindekiyle aynı satırdan (adetPayi).
  const ek = ayarVeGecikme(isgal(yerler.filter((y) => b.isler.has(y.isEmriId))).map((y) => {
    const i = b.isler.get(y.isEmriId)!;
    return { ...y, uretimEmriId: i.uretimEmriId, ayarDk: i.durum === 'planli' || kurulumBekliyor(i) ? i.ayarDk : 0 };
  }), [...emirler.values()].map((e) => {
    const i = ilkIs.get(e.id)!;
    const satir = i.siparisSatiriId == null ? null : b.siparisSatirlari.get(i.siparisSatiriId) ?? null;
    return { ...e, oncelik: oncelikSinifi(i.oncelik), pay: adetPayi(satir, i.adet, gelirAdedi(b, i)) };
  }));
  // İlk sistem: personel kısıtı kapalıyken sınırlı gün sayılmaz (0); kişi verisi olan iş merkezi yoksa bilinmez (null).
  return { ...g, ...ek, personelGun: personel.length === 0 ? null : b.ayar.personelKisiti ? sinirliGunSayisi(personel) : 0 };
}

// Adet, süre gibi adımın işleyeceği adettir: önceki adımın hurdası düşülür, kolla paylaşılan adımda kol eklenir (H5).
const isOzeti = (i: Is) => ({
  isEmriId: i.id, uretimEmriId: i.uretimEmriId, emirNo: i.emirNo, urunKodu: i.urunKodu, urunAdi: i.urunAdi, opNo: i.opNo, ad: i.ad,
  adet: i.adimAdedi ?? i.adet, teslim: i.teslim, durum: i.durum, ustEmirId: i.ustEmirId ?? null, tur: i.tur ?? 'rota',
});

async function taslakOzeti(db: Db, b: Baglam, k: Kullanici | null) {
  if (b.hedef === null) return null;
  const x = await s.senaryo(db, b.hedef);
  if (!x) return null;
  return {
    id: x.id, ad: x.ad, surum: x.surum, tabanPlanSurumu: x.tabanPlanSurumu, canliDegisti: x.tabanPlanSurumu !== await s.planSurumu(db),
    degisiklikSayisi: b.defter.length, benim: k !== null && x.acanKisiId === k.id,
  };
}

/* ---------------- okuma ---------------- */

const DONUS_GEC = 'Fasondan dönüş teslim tarihinden sonra.';
function cevapKur(b: Baglam, satirlar: readonly YerlesimSatiri[]) {
  const ilgili = satirlar.filter((y) => b.isler.has(y.isEmriId));
  const yerler = ilgili.map((y) => yerOf(b, y));
  const gorunur = ilgili.filter((y) => izinliMi(b, b.kaynaklar.get(kaynakAnahtari(kaynakOf(b, y))) ?? null));
  const yerlesmis = new Set(ilgili.map((y) => y.isEmriId));
  const yerlesimler = gorunur.map((y) => ({
    ...isOzeti(b.isler.get(y.isEmriId)!), kaynak: kaynakOf(b, y), ...cevapAraligi(b, y),
    kilitli: y.kilitli, dondurulmus: y.dondurulmus, elleSira: istasyonDegisti(b, y) ? null : y.elleSira, elleKaynak: y.elleKaynak ?? false, uyarilar: uyariListesi(b, yerOf(b, y), yerler),
    ...(bolunmus(y) ? { parcalar: y.parcalar!.map(parcaIso) } : {}),
  }));
  const yerlesmemis = [...b.isler.values()].filter((i) => !yerlesmis.has(i.id) && planlanacak(i)).map((i) => ({
    ...isOzeti(i), kaynak: i.kaynak, ...nedenAlanlari(yazilacakNeden(b, i.id, yersizNedeni(b, i, yerlesmis))),
    ...(b.yersiz.has(i.id) ? { bolme: b.yersiz.get(i.id)! } : {}),
  }));
  // Emir satırları (zaman çizelgesi): ilk işin başlangıcı, son işin bitişi, teslime kalan tampon; yerleşmemiş işi olan emir engellidir.
  const emirler = new Map<number, Is[]>();
  for (const i of b.isler.values()) if (planlanacak(i)) emirler.set(i.uretimEmriId, [...(emirler.get(i.uretimEmriId) ?? []), i]);
  const donusler = donuslerDk(b, yerler);
  const emirSatirlari = [...emirler].map(([id, l]) => {
    const y = yerler.filter((x) => l.some((i) => i.id === x.isEmriId));
    const ilk = l[0]!;
    const engelli = y.length < l.length;
    const bit = emrinBitisi({ isSayisi: l.length, donusDk: donusler.get(id) }, y);
    const t = teslimDk(b, ilk.teslim);
    return {
      uretimEmriId: id, emirNo: ilk.emirNo, urunKodu: ilk.urunKodu, urunAdi: ilk.urunAdi, adet: ilk.adet, teslim: ilk.teslim, oncelik: ilk.oncelik,
      ustEmirId: ilk.ustEmirId ?? null,
      baslangic: y.length ? tarih(b, Math.min(...y.map((x) => x.baslangic))).toISOString() : null, bitis: bit === null ? null : tarih(b, bit).toISOString(),
      tamponGun: t === null || bit === null ? null : Math.round(((t - bit) / GUN_DK) * 10) / 10, engelli, isSayisi: l.length, yerlesen: y.length,
    };
  }).sort((x, y) => (x.baslangic ?? '9').localeCompare(y.baslangic ?? '9'));
  // 5217: iç işi terminde biten, dönüşü terminden sonra olan emrin uyarısı en son biten işindedir.
  for (const [id, donus] of donusler) {
    const l = emirler.get(id) ?? [], t = teslimDk(b, l[0]?.teslim ?? null), y = yerler.filter((x) => l.some((i) => i.id === x.isEmriId));
    if (t === null || donus === null || donus <= t || y.length < l.length) continue;
    const son = y.reduce((x, z) => (z.bitis > x.bitis ? z : x));
    if (son.bitis <= t) yerlesimler.find((x) => x.isEmriId === son.isEmriId)?.uyarilar.push(DONUS_GEC);
  }
  // Matris: istasyon x gün dolu dakika ve kapasite (aktif kaynakların o günkü vardiya dakikası; takvimi olmayan makine ya da kişi sunucu
  // motoru kayıtlıyken 0, motorsuz kurulumda tam gün).
  const istasyonlar = new Map<number, { istasyonId: number; kod: string; ad: string; kaynaklar: Kaynak[] }>();
  for (const k of b.kaynaklar.values()) {
    if (!k.istasyon || !izinliMi(b, k)) continue;
    const x = istasyonlar.get(k.istasyon.id) ?? { istasyonId: k.istasyon.id, kod: k.istasyon.kod, ad: k.istasyon.ad, kaynaklar: [] };
    if (k.aktif) x.kaynaklar.push({ tur: k.tur, id: k.id });
    istasyonlar.set(k.istasyon.id, x);
  }
  const gunYuku = istasyonGunYuku(b, yerler);
  const kt = takvim(b);
  const istasyonYuku = [...istasyonlar.values()].map((x) => {
    const kap = Array<number>(UFUK_GUN).fill(0);
    for (const k of x.kaynaklar) gunDakikalari(b, kt(k)).forEach((d, g) => { kap[g]! += d; });
    return { istasyonId: x.istasyonId, kod: x.kod, ad: x.ad, dolu: (gunYuku.get(x.istasyonId) ?? Array<number>(UFUK_GUN).fill(0)).map((d) => Math.round(d)), kapasite: kap };
  }).filter((x) => x.kapasite.some((c) => c > 0) || x.dolu.some((d) => d > 0));
  const takvimsiz = [...b.kaynaklar.values()].filter((k) => k.aktif && izinliMi(b, k) && (b.takvimler.get(kaynakAnahtari(k)) ?? null) === null).length;
  const uyari = [
    ...(takvimsiz > 0 ? [planMotoru === null ? `${takvimsiz} makine ya da kişinin vardiya takvimi yok; sürekli çalışır sayıldı.`
      : `${takvimsiz} makine ya da kişinin vardiya takvimi yok; işleri yerleşmedi.`] : []),
    ...yerlesimler.flatMap((y) => y.uyarilar.map((u) => `${y.emirNo} OP ${y.opNo}: ${u}`)),
    ...yerlesmemis.map((y) => `${y.emirNo} OP ${y.opNo}: yerleşmedi; ${y.neden.toLocaleLowerCase('tr-TR')}`),
    ...[...b.rotaEksik].map(([emirNo, neden]) => `${emirNo}: plana alınmadı. ${neden}.`),
    ...emirSatirlari.filter((e) => b.rotasiOkunamayan.has(e.uretimEmriId)).map((e) => `${e.emirNo}: ${ROTA_OKUNAMADI}`),
  ];
  return { yerler, yerlesimler, yerlesmemis, emirler: emirSatirlari, istasyonYuku, personelYuku: personelVerisi(b, yerler), uyarilar: uyari };
}

// 4672 madde 2 a: canlı planın göstergesi gerçeğe göre tahminden hesaplanır (planlanan anı geçmiş, çalışmayan adım şimdiye itilir);
// yerleşimler saklandığı gibi döner. Yalnız canlı planda: taslak planlamacının elle kurduğu durumdur.
const GERIDE_ESIGI_DK = 60;
function gercegeGore(b: Baglam, yerler: readonly Yer[]): { yerler: Yer[]; geride: PlanCevabi['geride'] } {
  if (b.hedef !== null) return { yerler: [...yerler], geride: null };
  const t = takvim(b);
  const tahmin = gercegeGoreTahmin(yerler.flatMap((y) => {
    const is = b.isler.get(y.isEmriId);
    return is === undefined ? [] : [{
      isEmriId: y.isEmriId, uretimEmriId: is.uretimEmriId, sira: is.sira, calisiyor: b.gercek.has(y.isEmriId), bolunmus: (y.parcalar?.length ?? 0) > 0,
      baslangic: y.baslangic, bitis: y.bitis, takvim: t(y.kaynak),
    }];
  }));
  // Bir saatten az kayma gürültüdür (birkaç dakika geç başlayan iş planı eskitmez); göstergeler yine tahminle.
  const geride = tahmin.gerideDk >= GERIDE_ESIGI_DK ? { saat: Math.round((tahmin.gerideDk / 60) * 10) / 10, baslamayan: tahmin.baslamayan } : null;
  return { yerler: yerler.map((y) => ({ ...y, ...(tahmin.yerler.get(y.isEmriId) ?? {}) })), geride };
}

// Kokpit'in genel uyarı listesinde ilk satır; ayrı ekran parçası yok (en az dokunuş).
const gerideMetni = (g: PlanCevabi['geride']): string[] => (g == null ? [] : [
  `Plan ${g.saat.toLocaleString('tr-TR')} saat geride${g.baslamayan > 0 ? `: ${g.baslamayan} iş planlanan anında başlamadı` : ''}. Göstergeler gerçeğe göre tahminle; yeniden planlayın.`,
]);

async function planOku(db: Db, k: Kullanici | null, b: Baglam, taslakAcildi = false): Promise<PlanCevabi> {
  const satirlar = await s.yerlesimler(db, b.hedef);
  const c = cevapKur(b, satirlar);
  const tahmin = gercegeGore(b, c.yerler);
  const dusen = await elleSiraDusenleri(db, b, satirlar);
  const dortSaat = b.hedef === null ? [] : dortSaatIhlalleri(await canliPlanYerleri(db, b), planYerleri(b, satirlar), planliMi(b), calisirMi(b))
    .map((i) => `${dortSaatMetni(b, i)}; canlıya alırken gerekçe ister.`);
  return {
    surum: await s.planSurumu(db), simdi: new Date(b.simdi).toISOString(), ayar: b.ayar, taslak: await taslakOzeti(db, b, k), taslakAcildi,
    gunler: Array.from({ length: UFUK_GUN }, (_, i) => gunTarihi(b, i)),
    kaynaklar: [...b.kaynaklar.values()].filter((x) => x.aktif && izinliMi(b, x)).map(({ isMerkeziId, ...x }) => { void isMerkeziId; return x; }),
    yerlesimler: c.yerlesimler, yerlesmemis: c.yerlesmemis, emirler: c.emirler, istasyonYuku: c.istasyonYuku, personelYuku: c.personelYuku,
    gostergeler: gosterge(b, tahmin.yerler), uyarilar: [...gerideMetni(tahmin.geride), ...dortSaat, ...c.uyarilar, ...dusen.map(elleSiraMetni)], elleSiraDusenler: dusen,
    ekMesai: await ekMesaiOku(db, b.hedef), geride: tahmin.geride,
  };
}

// 507 2 a: hedefin ek vardiyaları ve haftalık bütçesi; sınır plan ayarında boşsa eski motorun varsayılanı.
async function ekMesaiOku(db: Db, hedef: Hedef): Promise<PlanEkMesai> {
  const satirlar = await s.ekMesailer(db, hedef);
  return { satirlar, ...ekMesaiButcesi(satirlar, (await s.ekMesaiSiniri(db)) ?? EK_MESAI_HAFTA_SAAT) };
}

// Elle sıra (kullanıcı kararı 16.10.2026): verildiği andaki rota istasyonunda kalan adımda korunur (yalnız makine değişebilir); istasyon
// değişince, adım fasona alınınca ya da rotadan kalkınca düşer. İstasyonu bilinmeyen eski elle sıra düşmez.
const rotaIstasyonu = (b: Baglam, is: Is): number | null =>
  is.rotaKaynaklari.map((k) => b.kaynaklar.get(kaynakAnahtari(k))?.istasyon?.id).find((x) => x !== undefined) ?? null;
function istasyonAdi(b: Baglam, id: number | null): string | null {
  if (id === null) return null;
  const i = [...b.kaynaklar.values()].find((k) => k.istasyon?.id === id)?.istasyon;
  return i ? (i.kod ?? i.ad) : `#${id}`;
}
function istasyonDegisti(b: Baglam, y: Pick<YerlesimSatiri, 'isEmriId' | 'elleSira' | 'elleIstasyonId'>): { eski: number; yeni: number } | null {
  const is = b.isler.get(y.isEmriId);
  const eski = y.elleIstasyonId ?? null;
  if (y.elleSira === null || eski === null || !is) return null;
  const yeni = rotaIstasyonu(b, is);
  return yeni !== null && yeni !== eski ? { eski, yeni } : null;
}
// 4403 (Risk k1): canlıya almada yalnız planlamacının elle kararı "elle" yazılır. Canlı planı motorla okuyan yollar (hedef taslak değil:
// motor yerleşimi, planlanabilirlik, emir önizlemesi) canlı sıra ve tezgâha sadık kalsın diye elle sırası olmayan canlı satırı elle sıralı
// okur: motorOner elle sıralı işi motora vermez, yerinde bırakır (değere bakmaz). Tezgâh rotadaysa istasyonu rotanınkidir, değilse tezgâhın
// kendi istasyonu: rota istasyonu sonradan değişen iş istasyonDegisti ile bugünkü elle satır gibi serbest kalır.
function canliyiElleOku(b: Baglam, satirlar: readonly YerlesimSatiri[]): YerlesimSatiri[] {
  return satirlar.map((y) => {
    const is = b.isler.get(y.isEmriId);
    if (!is || y.elleSira !== null) return y;
    const istasyon = is.rotaKaynaklari.some((k) => ayniKaynak(k, y.kaynak)) ? rotaIstasyonu(b, is) : b.kaynaklar.get(kaynakAnahtari(y.kaynak))?.istasyon?.id ?? null;
    return { ...y, elleSira: 1, elleIstasyonId: istasyon };
  });
}
type ElleSiraDusen = NonNullable<PlanCevabi['elleSiraDusenler']>[number];
async function elleSiraDusenleri(db: Db, b: Baglam, satirlar: readonly YerlesimSatiri[]): Promise<ElleSiraDusen[]> {
  const elle = satirlar.filter((y) => y.elleSira !== null && (y.elleIstasyonId ?? null) !== null && y.isEmriId > 0);
  const sonuc: ElleSiraDusen[] = [];
  for (const y of elle) {
    const d = istasyonDegisti(b, y);
    const is = b.isler.get(y.isEmriId);
    if (d && is) sonuc.push({ isEmriId: y.isEmriId, emirNo: is.emirNo, opNo: is.opNo, neden: 'istasyon', eskiIstasyon: istasyonAdi(b, d.eski), yeniIstasyon: istasyonAdi(b, d.yeni) });
  }
  const yok = elle.filter((y) => !b.isler.has(y.isEmriId));
  if (yok.length === 0) return sonuc;
  const varlik = new Map((await isEmriVarliklari(db, yok.map((y) => y.isEmriId))).map((v) => [v.id, v]));
  for (const y of yok) {
    const v = varlik.get(y.isEmriId);
    if (v && !v.fason) continue;
    sonuc.push({
      isEmriId: y.isEmriId, emirNo: v?.emirNo ?? null, opNo: v?.opNo ?? null, neden: v ? 'fason' : 'rotadan-kalkti',
      eskiIstasyon: istasyonAdi(b, y.elleIstasyonId ?? null), yeniIstasyon: null,
    });
  }
  return sonuc;
}
const elleSiraMetni = (d: ElleSiraDusen): string => (d.neden === 'rotadan-kalkti'
  ? `Elle sıra düştü: ${d.eskiIstasyon ?? ''} kuyruğundaki bir adım rotadan kalktı.`
  : `Elle sıra düştü: ${d.emirNo} OP ${d.opNo}, ${d.neden === 'istasyon' ? `istasyon ${d.eskiIstasyon} -> ${d.yeniIstasyon}` : `${d.eskiIstasyon} -> fason`}.`);

// Taslak okumasında taslak bulunmalı; başkasının taslağı da okunur (stüdyo karşılaştırması), yazılmaz.
async function hedefDenetle(db: Db, hedef: Hedef): Promise<void> {
  if (hedef !== null && !(await s.senaryo(db, hedef))) throw bulunamadi('Taslak bulunamadı.');
}

export async function plan(db: Db, k: Kullanici, taslak?: number): Promise<PlanCevabi> {
  const hedef = taslak ?? null;
  await hedefDenetle(db, hedef);
  return planOku(db, k, await baglamKur(db, k, hedef));
}

// A4: başka ekranın (Arkon Planlama) iş sırası canlı plandan gelir. Yerleşmemiş iş emri listede yoktur; sırayı çağıran kurar.
export async function canliSira(db: Db, isEmriIdleri: readonly number[]): Promise<{ planSurumu: number; yerlesimler: YerlesimSatiri[] }> {
  return { planSurumu: await s.planSurumu(db), yerlesimler: isEmriIdleri.length ? await s.canliYerlesimleri(db, isEmriIdleri) : [] };
}

// 507 3 a: taslağın yerleşimleri, Reçete ve Rota çalışmaya yazar. Bölünmüş işte zarf (ilk parçanın kaynağı, ilk başlangıç, son bitiş).
// Yetki denetlemez; çağıran (disari) korur.
export async function taslakYerlesimleri(db: Db, id: number) {
  const x = await s.senaryo(db, id);
  if (!x) throw bulunamadi('Taslak bulunamadı.');
  const y = await s.yerlesimler(db, id);
  return {
    id: x.id, surum: x.surum, durum: x.durum,
    yerlesimler: y.map((r) => ({
      isEmriId: r.isEmriId, kaynak: r.kaynak, baslangic: r.baslangic.toISOString(), bitis: r.bitis.toISOString(), kilitli: r.kilitli,
      // 2524 b: bölünmüş işin parçaları (elle ya da motor bölmesi), çalışmaya elle bölme olarak dönmek için.
      ...(r.parcalar?.length ? { parcalar: r.parcalar.map((p) => ({ adet: p.adet, kaynak: p.kaynak, motorBolmesi: p.motorBolmesi ?? false })) } : {}),
    })),
  };
}

// Canlı planda olmayan ama açık bir taslakta yerleşmiş iş emirleri (taslak canlıya alınınca canlıya geçer).
export async function taslaktakiler(db: Db, isEmriIdleri: readonly number[]): Promise<Set<number>> {
  return new Set(isEmriIdleri.length ? await s.taslaktakiIsEmirleri(db, isEmriIdleri) : []);
}

export async function canliYerlesim(db: Db, isEmriIdleri: readonly number[]): Promise<CanliYerlesimCevabi> {
  const { planSurumu, yerlesimler } = await canliSira(db, isEmriIdleri);
  return {
    planSurumu, yerlesimler: yerlesimler.map(({ parcalar, ...y }) => ({
      ...y, baslangic: y.baslangic.toISOString(), bitis: y.bitis.toISOString(), ...(parcalar?.length ? { parcalar: parcalar.map(parcaIso) } : {}),
    })),
  };
}

// Reçete ve Rota'nın plan şeridi: canlı plandaki makine ve kişi kuyrukları (başlangıç sırasıyla) ve son canlıya alma. Yetki denetlemez; plan
// okuması oturumla açıktır, çağıran korur.
export async function canliOzeti(db: Db): Promise<PlanCanliOzeti> {
  const acikIsler = await planlanacakIsler(db, { taslakDahil: true });
  const anahtar = new Map(acikIsler.map((i) => [i.id, `${i.emirNo}|${i.opNo}`]));
  const kuyruklar = new Map<number, PlanCanliOzeti['kuyruklar'][number]['isler']>();
  const satirlar = anahtar.size ? await s.canliYerlesimleri(db, [...anahtar.keys()]) : [];
  // Elle sıranın düşüp düşmediği rota istasyonuna bakar; bağlam pahalı, yalnız istasyonu kayıtlı elle sıra varsa kurulur.
  const b = satirlar.some((y) => y.elleSira !== null && (y.elleIstasyonId ?? null) !== null) ? await baglamKur(db, null, null, undefined, true) : null;
  const fiili = fiiliKaynaklar(acikIsler);
  // Bölünmüş işin her parçası kendi makinesinin kuyruğunda ayrı iştir; elle sıra ve elle kaynak parçanındır. Çalışan iş, plan ekranındaki
  // gibi (kaynakOf), terminalin çalıştırdığı makinededir.
  type KuyrukParcasi = { y: YerlesimSatiri; p: ParcaSatiri | null; kaynak: Kaynak; baslangic: Date; bitis: Date; elleSira: number | null; elleKaynak: boolean };
  const sirali = satirlar.flatMap((y): KuyrukParcasi[] => (bolunmus(y)
    ? y.parcalar!.map((p) => ({ y, p, kaynak: p.kaynak, baslangic: p.baslangic, bitis: p.bitis, elleSira: p.elleSira, elleKaynak: p.elleKaynak }))
    : [{ y, p: null, kaynak: fiili.get(y.isEmriId) ?? y.kaynak, baslangic: y.baslangic, bitis: y.bitis, elleSira: y.elleSira, elleKaynak: y.elleKaynak ?? false }]))
    .sort((x, z) => x.baslangic.getTime() - z.baslangic.getTime() || x.y.isEmriId - z.y.isEmriId);
  const kisiKuyruklari = new Map<number, PlanCanliOzeti['kuyruklar'][number]['isler']>();
  for (const x of sirali) {
    const hedefKuyruk = x.kaynak.tur === 'makine' ? kuyruklar : kisiKuyruklari;
    const elle = x.elleSira !== null && !(b && istasyonDegisti(b, x.y));
    hedefKuyruk.set(x.kaynak.id, [...(hedefKuyruk.get(x.kaynak.id) ?? []), {
      anahtar: anahtar.get(x.y.isEmriId)!, dondurulmus: x.y.dondurulmus, sabit: x.y.kilitli || x.y.dondurulmus, elle, elleKaynak: x.elleKaynak,
      baslangic: x.baslangic.toISOString(), bitis: x.bitis.toISOString(), ...(x.p ? { parca: { no: x.p.no, adet: x.p.adet } } : {}),
    }]);
  }
  const son = await s.sonCanliyaAlma(db);
  const ad = son ? (await kisiAdlari(db, [son.kisiId])).get(son.kisiId) ?? null : null;
  return {
    planSurumu: await s.planSurumu(db),
    sonCanliyaAlma: son ? { zaman: son.zaman, kisi: ad } : null,
    kuyruklar: [...kuyruklar].map(([makineId, isler]) => ({ makineId, isler })),
    kisiKuyruklari: [...kisiKuyruklari].map(([kisiId, isler]) => ({ kisiId, isler })),
    planlanacak: [...new Set(anahtar.values())],
    // Elle bölmede parça adetlerinin toplamı adımın adedidir (önceki adımın hurdası düşülmüş); ekran parçaları bununla böler.
    adetler: Object.fromEntries(acikIsler.map((i) => [`${i.emirNo}|${i.opNo}`, i.adimAdedi ?? i.adet])),
    yersizBolmeler: [...await s.yersizBolmeler(db, null)].filter(([id]) => anahtar.has(id)).map(([id, parcalar]) => ({ anahtar: anahtar.get(id)!, parcalar })),
  };
}

// Bedel ayarı (209 a): plan sayfasını gören herkes okur; değiştirmek plan.bedel-ayari ister (210 a). Taslak verilirse taslağınki (148 a).
// 1383 a: planın finansman oranı finansın o günkü TRY faizidir (günlük yüzde, aylık x 12 / 365); finansta yoksa null.
export async function planFinansmanOrani(db: Db, gun: string): Promise<number | null> {
  return (await gunlukFaizGetir(db, 'TRY', gun))?.gunlukYuzde ?? null;
}
// 2601 a: planlamanın genel gider saat başı tutarı finansın o güne geçerli oranıdır (proje maliyetiyle aynı); finansta yoksa null.
// 2668 a: oranın gizli olduğu ayda (Finans gizli bayrağı, 2652 a) plan genel gideri saymaz ve oran çalışmaya, yani tarayıcıya gitmez.
export interface PlanGenelGideri { saatBasi: number | null; gizli: boolean }
export function planGenelGideriCevir(o: { saatBasi: number | null } | null): PlanGenelGideri {
  if (o === null) return { saatBasi: null, gizli: false };
  // Bayrak Finans 2594 b ile gelir; gelmeden önce alan yoktur ve oran açıktır.
  const gizli = 'gizli' in o && o.gizli === true;
  return { saatBasi: gizli ? null : o.saatBasi, gizli };
}
export async function planGenelGiderSaatBasi(db: Db, gun: string): Promise<PlanGenelGideri> {
  return planGenelGideriCevir(await genelGiderOrani(db, gun));
}
// 1397 a: plan gününün geçerli kurları (finans); kuru girilmemiş para birimi haritada yoktur.
async function planKurlari(db: Db, gun: string): Promise<Map<string, number>> {
  return new Map([...await kurlar(db, gun)].map(([pb, k]) => [pb, Number(k.kur)]));
}

// 1448 a: bedel ayarındaki finansman oranı salt okunurdur; değer finansın bugünkü tek oranıdır (1383 a), ayar satırındaki elle değer okunmaz.
export async function bedelAyari(db: Db, taslak?: number): Promise<BedelAyari> {
  await hedefDenetle(db, taslak ?? null);
  return { ...await s.bedelAyariOku(db, taslak ?? null), finansmanOraniGun: await planFinansmanOrani(db, tesisGunu(Date.now())) };
}
// 148 a: bütün siparişlerin sırasını değiştirdiği için canlıya doğrudan yazılmaz; taslağa gider, onayla canlıya geçer. Defter değer
// taşımaz (bedel ticari bilgidir, 237 a), yalnız değişen alanları.
// 1448 a: gövdedeki finansman oranı yazılmaz (salt okunur; eski ekran gönderebilir).
export function bedelAyariYaz(db: Db, k: Kullanici, t: TaslakGirdisi, govde: BedelAyariGovdesi) {
  const a: BedelAyariGovdesi = { ...govde };
  delete a.finansmanOraniGun;
  return taslagaYaz(db, k, t, async (b, id) => {
    await s.bedelTaslagaYaz(db, id, a);
    const fark = (Object.keys(a) as (keyof BedelAyariGovdesi)[]).filter((x) => a[x] !== undefined && a[x] !== b.bedelAyari[x]);
    return { tur: 'bedel_ayari', ozet: `Bedel ayarı: ${fark.length ? fark.join(', ') : 'değişiklik yok'}`, isEmriIdleri: [] };
  });
}

// 774 a: taslak açıldığı andaki motor ayarı sürümünde kalır; planlamacı isterse güncel sürüme geçirir. Defter kaydı düşmez (defterin
// tür listesi dolu tabloda kısıttır); sürüm artar, açık ekran yenilenir. Zaten güncel sürümdeyse hiçbir şey yazılmaz.
export async function motorAyariGuncelle(db: Db, k: Kullanici, id: number, surum: number): Promise<PlanCevabi> {
  await acikTaslak(db, k, id, surum);
  if (await taslagiGuncelSurumeBagla(db, k, id)) await s.senaryoAyarSurumuArtir(db, id);
  return planOku(db, k, await baglamKur(db, k, id));
}

// 776 b, 830 a: Planlama atölyesinde taslağa özel sıralama kuralı; boş, motor ayarı sürümündeki kurala döner. Kural değişmediyse sürüm artmaz.
export async function motorKuraliYaz(db: Db, k: Kullanici, id: number, g: MotorKuraliGovdesi): Promise<PlanCevabi> {
  await acikTaslak(db, k, id, g.surum);
  if (await taslakKuraliYaz(db, k, id, g.kural)) await s.senaryoAyarSurumuArtir(db, id);
  return planOku(db, k, await baglamKur(db, k, id));
}

// Elle çarpan (195 a): siparişin çarpan geçmişi, yeniden eskiye; geçerli çarpan ilkidir. 815: çarpan artık verilmez ve plana girmez,
// eski kayıtlar yalnız okunur.
export async function siparisCarpani(db: Db, siparisId: number): Promise<SiparisCarpaniCevabi> {
  const gecmis = await s.carpanGecmisi(db, siparisId);
  const adlar = await kisiAdlari(db, gecmis.map((x) => x.kisiId));
  const satirlar = gecmis.map((x) => ({ ...x, carpan: Number(x.carpan), kisiAdi: adlar.get(x.kisiId) ?? null }));
  return { siparisId, gecerli: satirlar[0] ?? null, gecmis: satirlar };
}

// Açık plan ekranlarının "plan değişti" uyarısı için hafif okuma: canlı plan sürümü ve son canlıya alma.
export async function canliSurum(db: Db, k: Kullanici): Promise<PlanSurumCevabi> {
  const son = await s.sonCanliyaAlma(db);
  const ad = son ? (await kisiAdlari(db, [son.kisiId])).get(son.kisiId) ?? null : null;
  // 2319 (2311 S7): canlı plan son canlıya almadan sonra eskidiyse işaret; yalnız işarettir, plan değişmez. 2508 b: olay listesi ve
  // sayılar (emir, makine) yalnız planlama sayfalarını görene; öteki oturum yalnız bayat mı değil mi görür.
  const b = await planBayatligi(db);
  const bayat = islemVarMi(k, 'plan.planlama-oku') ? b : { bayat: b.bayat, sonCanliyaAlma: b.sonCanliyaAlma };
  return { planSurumu: await s.planSurumu(db), sonCanliyaAlma: son ? { zaman: son.zaman, kisi: ad } : null, bayat };
}

// 510 a: "Plan değişikliği" kutusu; kişi başına sayı çoktan aza, eşitte ada göre.
export async function canliyaAlmaGecmisi(db: Db): Promise<CanliyaAlmaGecmisiCevabi> {
  const { tabanZamani, satirlar } = await s.canliyaAlmalar(db);
  const adlar = await kisiAdlari(db, [...new Set(satirlar.map((x) => x.kisiId))]);
  const sayi = new Map<number, number>();
  for (const x of satirlar) sayi.set(x.kisiId, (sayi.get(x.kisiId) ?? 0) + 1);
  const kisiler = [...sayi].map(([id, n]) => ({ kisi: adlar.get(id) ?? null, sayi: n }))
    .sort((a, b) => b.sayi - a.sayi || (a.kisi ?? '').localeCompare(b.kisi ?? '', 'tr'));
  return {
    tabanZamani, toplam: satirlar.length, kisiler,
    son: satirlar.slice(0, 20).map((x) => ({ senaryoId: x.senaryoId, ad: x.ad, kisi: adlar.get(x.kisiId) ?? null, zaman: x.zaman, kapaliKisitlar: x.kapaliKisitlar })),
  };
}

/* ---------------- yazma: hepsi taslağa (P6) ---------------- */

// Ekran okuduğu canlı plan sürümünü gönderdiyse plan arada canlıya alınmamış olmalı; kilit, aynı anda canlıya almayı yazma bitene kadar bekletir,
// öteki taslak yazmalarını bekletmez.
async function planSurumuDenetle(db: Db, okunan: number | undefined): Promise<void> {
  if (okunan !== undefined && await s.planSurumu(db, 'ortak') !== okunan) throw eskiSurum();
}

interface Kayit { tur: string; ozet: string; isEmriIdleri: readonly number[]; veri?: unknown }

// Taslak verilmezse kullanıcıya yeni taslak açılır ve değişiklik ona yazılır; verilirse açık, kullanıcının ve okunan sürümde olmalı.
// Yalnız yerleşim yazan işlem (baglamDegisir false) cevabı aynı bağlamla kurar; bağlamdan yalnız defter ve bölme parçaları değişir, onlar
// yeniden okunur. Ayar ya da deneme yazan işlemde bağlam baştan kurulur.
const BASKASININ_TASLAGI = 'Bu senaryo başka bir planlamacının taslağı.';

// 248 a: korunan iş canlı plandaki yerinden, durumu bağlamdan okunur; karşılaştırılan hedefin (taslak ya da canlıya alınacak plan) yerleri.
const planYerleri = (b: Baglam, l: readonly YerlesimSatiri[]): PlanYeri[] => l.map((y) => ({ isEmriId: y.isEmriId, kaynak: y.kaynak, baslangic: dk(b, y.baslangic) }));
const planliMi = (b: Baglam) => (isEmriId: number) => b.isler.get(isEmriId)?.durum === 'planli';
// 990 a, 991 a: makinenin gerçek durumu ve taslaktaki arıza denemesi bağlamdaki kaynağı kapatır; kapalı kaynaktaki işin koruması kalkar.
const calisirMi = (b: Baglam) => (k: Kaynak) => b.kaynaklar.get(kaynakAnahtari(k))?.aktif !== false;
const canliPlanYerleri = async (db: Db, b: Baglam) => planYerleri(b, await s.yerlesimler(db, null));
const DORT_SAAT_METNI: Record<DortSaatNedeni, string> = {
  kaldirildi: 'plandan kaldırılamaz', kaynak: 'başka makine ya da kişiye alınamaz', 'onune-is': 'önüne iş konamaz',
};
// 1002 a: taslak yazımı reddetmez, uyarır; ret ve gerekçe canlıya almadadır (990 a). Ayrıntı ekrana neden kodunu verir.
const dortSaatMetni = (b: Baglam, i: { isEmriId: number; neden: DortSaatNedeni }) => `${isMetni(b, i.isEmriId)} 4 saatten kısa sürede başlayacak; ${DORT_SAAT_METNI[i.neden]}`;
const dortSaatReddi = (b: Baglam, i: { isEmriId: number; neden: DortSaatNedeni }) =>
  cakisma(`${dortSaatMetni(b, i)}. Zorunluysa gerekçe yazarak canlıya alın.`, { neden: DORT_SAAT_RED_NEDENI, gerekceIle: true } satisfies DortSaatAyrintisi);
const ONAYDA = 'Taslak onayda; değiştirmek için önce onaydan çek.';

async function taslagaYaz(
  db: Db, k: Kullanici, t: TaslakGirdisi, islem: (b: Baglam, id: number) => Promise<Kayit>, baglamDegisir = true,
): Promise<PlanCevabi> {
  const { id, b, acildi } = await taslagaIsle(db, k, t, islem);
  const sonra = baglamDegisir ? await baglamKur(db, k, id) : { ...b, defter: await s.degisiklikler(db, [id]), yersiz: await s.yersizBolmeler(db, id) };
  return planOku(db, k, sonra, acildi);
}
// Yazma, plan cevabı kurulmadan: cevabında planı dönmeyen komut (kuyrukları yazma) planı boşuna yeniden okumaz.
async function taslagaIsle(
  db: Db, k: Kullanici, t: TaslakGirdisi, islem: (b: Baglam, id: number) => Promise<Kayit>, ortak: BaglamOrtak = baglamOrtagi(),
): Promise<{ id: number; surum: number; b: Baglam; acildi: boolean }> {
  let id: number;
  let acildi = false;
  if (t === null) {
    id = await s.senaryoAc(db, `${k.ad} taslağı ${tesisSaati(Date.now())}`, null, k.id);
    acildi = true;
  } else {
    const x = await s.senaryo(db, t.id, true);
    if (!x) throw bulunamadi('Taslak bulunamadı.');
    if (x.durum !== 'acik') throw cakisma(x.durum === 'onayda' ? ONAYDA : 'Taslak kapanmış; yalnız açık taslak değişir.');
    if (x.acanKisiId !== k.id) throw yetkiYok(BASKASININ_TASLAGI);
    if (x.surum !== t.surum) throw eskiSurum();
    id = x.id;
  }
  const b = await baglamKur(db, k, id, ortak);
  const kayit = await islem(b, id);
  await s.degisiklikEkle(db, id, kayit, k.id);
  return { id, surum: await s.senaryoSurumArtir(db, id), b, acildi };
}

// 507 2 a: ek vardiya kullanımdaki vardiyadır, makine kişinin kapsamındadır; saat vardiyanın süresidir (molalar düşülmez). 3282 2a-2:
// operatör verildiyse kişi var ve kullanımdadır; verilmeyen (undefined) satır taslaktaki aynı satırın operatörünü korur (Stüdyo operatör
// göndermez, yazması operatörü düşürmesin). null operatörü kaldırır. 4931: vardiya
// o günün düzeninde aranır; düzen sonradan değiştiği için o gün kalmamış vardiyanın kayıtlı satırı aynen durabilir, yenisi yazılmaz.
type EkMesaiGirdisi = Omit<s.EkMesaiSatiri, 'personelId'> & { personelId: number | null | undefined };
async function ekMesaiSatirlari(db: Db, b: Baglam, l: readonly { makineId: number; gun: string; vardiyaId: number; personelId?: number | null | undefined }[]) {
  const vardiyalar = await gunlerinVardiyaTanimlari(db, l.map((x) => x.gun));
  const eski = await s.ekMesailer(db, b.hedef);
  const gecerli: EkMesaiGirdisi[] = [];
  const hatali: string[] = [];
  for (const x of l) {
    const v = vardiyalar.get(x.gun)?.find((y) => y.id === x.vardiyaId);
    const m = await kaynakBilgisi(db, b, { tur: 'makine', id: x.makineId });
    const p = x.personelId == null ? null : await kaynakBilgisi(db, b, { tur: 'kisi', id: x.personelId });
    const durur = v?.aktif === true ? null : eski.find((y) => y.makineId === x.makineId && y.gun === x.gun && y.vardiyaId === x.vardiyaId && (x.personelId === undefined || x.personelId === y.personelId));
    if (durur) gecerli.push({ ...durur, personelId: x.personelId });
    else if (!v?.aktif) hatali.push(`${x.gun}: vardiya ${String(x.vardiyaId)} o gün kullanımda değil`);
    else if (!m || !m.aktif || !izinliMi(b, m)) hatali.push(`${x.gun}: makine ${String(x.makineId)} yok ya da kapsam dışı`);
    else if (x.personelId != null && (!p || !p.aktif)) hatali.push(`${x.gun}: operatör ${String(x.personelId)} yok ya da kullanımda değil`);
    else gecerli.push({ makineId: x.makineId, gun: x.gun, vardiyaId: x.vardiyaId, saat: vardiyaSaati(v.baslangic, v.bitis), personelId: x.personelId });
  }
  // Aynı operatör aynı gün ve vardiyada iki tezgâhta olamaz (Risk 2a S9; veritabanında da tekil).
  const kisiPenceresi = new Set<string>();
  for (const x of gecerli) {
    if (x.personelId == null) continue;
    const a = `${String(x.personelId)}|${x.gun}|${String(x.vardiyaId)}`;
    if (kisiPenceresi.has(a)) hatali.push(`${x.gun}: operatör ${String(x.personelId)} aynı vardiyada iki ek mesaide`);
    kisiPenceresi.add(a);
  }
  return { gecerli, hatali };
}
// 512 2 a: defter kaydı düşer; kaydı kaldırmak ve "değişiklikleri at" canlının ek vardiyalarına döndürür.
// Liste değişmediyse (aynı satırlar) yazılmaz, defter kaydı düşmez.
const EK_MESAI_KISITLARI = { plan_senaryo_ek_mesai_personel_taslakta_tek: { ileti: 'Operatör o gün ve vardiyada başka bir ek mesaide.', alan: 'satirlar' } } as const;
async function ekMesaiTaslagaYaz(db: Db, k: Kullanici, id: number, girdi: readonly EkMesaiGirdisi[]): Promise<void> {
  const yer = (x: { makineId: number; gun: string; vardiyaId: number }) => `${String(x.makineId)}|${x.gun}|${String(x.vardiyaId)}`;
  const anahtar = (x: s.EkMesaiSatiri) => `${yer(x)}|${String(x.saat)}|${String(x.personelId)}`;
  const eski = await s.ekMesailer(db, id);
  const eskiKisi = new Map(eski.map((x) => [yer(x), x.personelId]));
  const l: s.EkMesaiSatiri[] = girdi.map((x) => ({ ...x, personelId: x.personelId === undefined ? eskiKisi.get(yer(x)) ?? null : x.personelId }));
  const once = new Set(eski.map(anahtar));
  if (once.size === l.length && l.every((x) => once.has(anahtar(x)))) return;
  // Stüdyo'nun mirasla taşıdığı operatör yeniden denetlenmez; aynı kişi aynı pencerede ikinci kez düşerse veritabanı dizini 409 verir (Risk 2a N2).
  await kisitKorumali(EK_MESAI_KISITLARI, () => s.ekMesaiYaz(db, id, l));
  await s.degisiklikEkle(db, id, ekMesaiKaydi(l), k.id);
}
const ekMesaiKaydi = (l: readonly s.EkMesaiSatiri[]) => ({
  tur: 'ek_mesai', ozet: `Ek mesai: ${String(l.length)} vardiya, ${String(Math.round(l.reduce((t, x) => t + x.saat, 0) * 10) / 10)} saat`, isEmriIdleri: [],
});
export async function ekMesaiYaz(db: Db, k: Kullanici, id: number, g: EkMesaiGovdesi): Promise<PlanCevabi> {
  await acikTaslak(db, k, id, g.surum);
  const { gecerli, hatali } = await ekMesaiSatirlari(db, await baglamKur(db, k, id), g.satirlar);
  if (hatali.length > 0) throw dogrulama(`Ek vardiya yazılamadı: ${hatali.slice(0, 5).join('; ')}.`, 'satirlar');
  await ekMesaiTaslagaYaz(db, k, id, gecerli);
  await s.senaryoSurumArtir(db, id);
  return planOku(db, k, await baglamKur(db, k, id));
}

// Kaynak denetimi (P5 ret): var ve kullanımda, kullanıcının kapsamında.
async function kaynakDenetle(db: Db, b: Baglam, k: Kaynak): Promise<KaynakBilgisi> {
  const v = await kaynakBilgisi(db, b, k);
  if (!v) throw dogrulama('Makine ya da kişi bulunamadı.', 'kaynak');
  if (!izinliMi(b, v)) throw kapsamDisi();
  if (!v.aktif) throw gecersiz(`${v.kod ?? v.ad} kullanımda değil; yerleştirilemez.`);
  return v;
}

// Elle yerleştirme ve taşıma şimdiden önceye konamaz (H1); başlamış iş zaten taşınmaz. Saat farkına bir dakika pay.
function gecmisDenetle(b: Baglam, baslangic: string): void {
  if (dk(b, new Date(baslangic)) < -1) throw dogrulama('Başlangıç geçmişte olamaz; şimdiden sonraki bir zaman seç.', 'baslangic');
}

function isDenetle(b: Baglam, isEmriId: number): Is {
  const is = b.isler.get(isEmriId);
  if (!is) throw bulunamadi('İş emri bulunamadı.');
  if (is.durum !== 'planli') throw cakisma('Başlamış ya da bitmiş iş emri taşınamaz.');
  return is;
}

// Planda olmayan işin (fasona alınan, emri iptal ya da bitmiş adım) eski satırı kaynağı tutmaz; plan onu göstermez, motor da atlar (H2).
const plandakiler = (b: Baglam, yerler: readonly Yer[]): Yer[] => yerler.filter((y) => b.isler.has(y.isEmriId));

// Çakışma (P5 ret, PL-01): aynı makine ya da kişide üst üste binen yerleşim.
function cakismaDenetle(b: Baglam, yerler: readonly Yer[], y: Yer, haric: readonly number[] = []): void {
  const c = isgal(plandakiler(b, yerler)).find((x) => !haric.includes(x.isEmriId) && x.isEmriId !== y.isEmriId && ayniKaynak(x.kaynak, y.kaynak) && ustUsteBinerMi(x, y));
  if (c) throw cakisma('Bu makine ya da kişide aynı zamana yerleşmiş başka iş var.');
}

// Aynı kaynakta üst üste binen ilk iki yer; çiftten en az biri odaktaysa. Kaynak başına başlangıca göre tek tarama: odaktaki yer kendinden
// önce başlayıp henüz bitmemiş herhangi bir yerle, odak dışı yer kendinden önce başlayıp bitmemiş odaktaki bir yerle çakışır.
function ustUsteBinen(b: Baglam, yerler: readonly Yer[], odak: ReadonlySet<number>): [Yer, Yer] | null {
  const gruplar = new Map<string, Yer[]>();
  for (const y of isgal(plandakiler(b, yerler))) {
    const a = kaynakAnahtari(y.kaynak);
    gruplar.set(a, [...(gruplar.get(a) ?? []), y]);
  }
  for (const l of gruplar.values()) {
    l.sort((x, y) => x.baslangic - y.baslangic || x.bitis - y.bitis);
    let enGec = -Infinity;
    let enGecOdak = -Infinity;
    for (const [i, y] of l.entries()) {
      const odakta = odak.has(y.isEmriId);
      if ((odakta && y.baslangic < enGec) || y.baslangic < enGecOdak) {
        const es = l.slice(0, i).find((x) => x.isEmriId !== y.isEmriId && (odakta || odak.has(x.isEmriId)) && ustUsteBinerMi(x, y));
        if (es) return [y, es];
      }
      enGec = Math.max(enGec, y.bitis);
      if (odakta) enGecOdak = Math.max(enGecOdak, y.bitis);
    }
  }
  return null;
}

const kaynakMetni = (b: Baglam, k: Kaynak) => { const v = b.kaynaklar.get(kaynakAnahtari(k)); return v ? (v.kod ?? v.ad) : `${k.tur} ${k.id}`; };
const zamanMetni = (b: Baglam, d: number) => tesisSaati(tarih(b, d));
const isMetni = (b: Baglam, id: number) => { const i = b.isler.get(id); return i ? `${i.emirNo} OP ${i.opNo}` : `İş emri ${id}`; };
// 4730: yer sıfır süreli yazılamaz (bitiş başlangıçtan sonra olmalı); motorun saatleri dakikaya yuvarlanır
// (planAni), dakikanın altındaki iş sıfıra iner. Kısıta takılan iş, hangi iş olduğu bilinsin diye yazmadan önce adıyla reddedilir.
function suresizReddi(b: Baglam, idler: readonly number[]) {
  const is = b.isler.get(idler[0]!);
  if (idler.length === 1 && is !== undefined && hedefsizMi(is)) return gecersiz(`${isMetni(b, idler[0]!)} plana yazılamaz. ${hedefYok(is.hedefiSifirlayanOp).metin}`);
  const ilk = idler.slice(0, SIGMAYAN_ILETIDE).map((x) => isMetni(b, x)).join(', ');
  const kalan = idler.length > SIGMAYAN_ILETIDE ? ` ve ${String(idler.length - SIGMAYAN_ILETIDE)} iş daha` : '';
  return gecersiz(`${ilk}${kalan} plana yazılamaz: süresi bir dakikanın altında. Hazırlık ya da işlem süresini en az bir dakika sürecek biçimde düzeltin.`);
}
// Kuyruk yazımı takılan işlerin hepsini tek iletide söyler: düzeltip yeniden deneyen kişi bir sonrakine takılmasın.
function sureDenetle(b: Baglam, yerler: readonly { isEmriId: number; baslangic: number | Date; bitis: number | Date }[]): void {
  const suresiz = [...new Set(yerler.filter((y) => Number(y.bitis) <= Number(y.baslangic)).map((y) => y.isEmriId))];
  if (suresiz.length > 0) throw suresizReddi(b, suresiz);
}
async function yerYaz(db: Db, b: Baglam, id: number, y: YerlesimSatiri): Promise<void> {
  sureDenetle(b, [y, ...y.parcalar ?? []].map((x) => ({ isEmriId: y.isEmriId, baslangic: x.baslangic, bitis: x.bitis })));
  await s.yerlesimYaz(db, id, y);
}
// 4300: kuyruk yazımında sığmayan işlerin tek reddi. Tek iş bugünkü iletidir; birden çoksa sayısı ve ilk SIGMAYAN_ILETIDE kadarı iletide,
// tamamı ayrıntıda (kaynak, iş emri no, OP).
const SIGMAYAN_ILETIDE = 10;
// Eski kurala göre kurulmuş plan (4300 öncesi kişi takvimi) yeni kuralla sığmayabilir: ileti planı yeniden kurmayı söyler.
const YENIDEN_KUR = 'Planı yeniden kurup tekrar deneyin.';
function sigmayanlarReddi(b: Baglam, l: readonly { kaynak: Kaynak; isEmriId: number }[]) {
  const satir = (x: (typeof l)[number]) => `${kaynakMetni(b, x.kaynak)}: ${isMetni(b, x.isEmriId)}`;
  const ayrinti = { sigmayan: l.map((x) => ({ kaynak: kaynakMetni(b, x.kaynak), emirNo: b.isler.get(x.isEmriId)?.emirNo ?? null, opNo: b.isler.get(x.isEmriId)?.opNo ?? null })) };
  if (l.length === 1) return cakisma(`${kaynakMetni(b, l[0]!.kaynak)} için planlama ufkunda ${isMetni(b, l[0]!.isEmriId)} sığmıyor. ${YENIDEN_KUR}`, ayrinti);
  const ilk = l.slice(0, SIGMAYAN_ILETIDE).map(satir).join(', ');
  const kalan = l.length > SIGMAYAN_ILETIDE ? ` ve ${String(l.length - SIGMAYAN_ILETIDE)} iş daha` : '';
  return cakisma(`${String(l.length)} iş planlama ufkunda sığmıyor: ${ilk}${kalan}. ${YENIDEN_KUR}`, ayrinti);
}

// Yerleşimin kendi kaynağının takviminde tükettiği çalışma dakikası; takvim dışına düşmüş eski yerleşimde duvar saati süresi.
function calismaDakikasi(b: Baglam, y: YerlesimSatiri): number {
  const [a, z] = [dk(b, y.baslangic), dk(b, y.bitis)];
  return kesisimDk(takvim(b)(y.kaynak), a, z) || z - a;
}

async function taslakYeri(db: Db, b: Baglam, id: number, isEmriId: number) {
  const y = (await s.yerlesimler(db, id)).find((x) => x.isEmriId === isEmriId);
  if (!y) throw bulunamadi('Bu iş emri taslakta yerleşmemiş.');
  for (const k of [y.kaynak, ...(y.parcalar ?? []).map((p) => p.kaynak)]) if (!izinliMi(b, b.kaynaklar.get(kaynakAnahtari(k)) ?? null)) throw kapsamDisi();
  return y;
}

export async function yerlestir(db: Db, k: Kullanici, g: { taslak: TaslakGirdisi; isEmriId: number; kaynak: Kaynak; baslangic: string; sureDk?: number | undefined; planSurumu?: number | undefined }) {
  await planSurumuDenetle(db, g.planSurumu);
  return taslagaYaz(db, k, g.taslak, async (b, id) => {
    const is = isDenetle(b, g.isEmriId);
    gecmisDenetle(b, g.baslangic);
    await kaynakDenetle(db, b, g.kaynak);
    // Elle girilen süre olduğu gibi; rotadan gelen süre hedef kaynağın verimiyle.
    const sure = is.sureDk !== null ? verimliSure(is.sureDk, is.ayarDk, verimi(b)(g.kaynak)) : g.sureDk ?? null;
    if (sure === null) throw gecersiz('Süre bilinmiyor; süreyi girerek yerleştir.');
    const yerler = (await s.yerlesimler(db, id)).map((y) => yerOf(b, y));
    if (yerler.some((y) => y.isEmriId === g.isEmriId)) throw cakisma('İş emri zaten yerleşmiş; taşı.');
    const yer = arkaArkaya([sure], dk(b, new Date(g.baslangic)), takvim(b)(g.kaynak))?.[0];
    if (!yer) throw cakisma(`${kaynakMetni(b, g.kaynak)} için planlama ufkunda çalışma zamanı yok.`);
    const bas = yer.baslangic;
    const y = { isEmriId: g.isEmriId, kaynak: g.kaynak, ...yer };
    cakismaDenetle(b, yerler, y);
    siraDenetle(b, [...yerler, y], g.isEmriId);
    await yerYaz(db, b, id, { ...y, baslangic: tarih(b, y.baslangic), bitis: tarih(b, y.bitis), kilitli: false, dondurulmus: false, elleSira: null });
    return { tur: 'yerlestir', ozet: `${isMetni(b, g.isEmriId)} ${kaynakMetni(b, g.kaynak)} @ ${zamanMetni(b, bas)}`, isEmriIdleri: [g.isEmriId] };
  });
}

export async function tasi(db: Db, k: Kullanici, isEmriId: number, g: { taslak: TaslakGirdisi; kaynak: Kaynak; baslangic: string; planSurumu?: number | undefined }) {
  await planSurumuDenetle(db, g.planSurumu);
  return taslagaYaz(db, k, g.taslak, async (b, id) => {
    const is = isDenetle(b, isEmriId);
    const y = await taslakYeri(db, b, id, isEmriId);
    if (bolunmus(y)) throw cakisma(BOLUNMUS_ISI);
    if (y.kilitli) throw cakisma('Kilitli yerleşim taşınamaz; önce kilidi aç.');
    if (y.dondurulmus) throw cakisma('Bu iş dondurulmuş bölgede; önce dondurmasını kaldır.');
    gecmisDenetle(b, g.baslangic);
    await kaynakDenetle(db, b, g.kaynak);
    // Rotadan gelen süre yeni kaynağın verimiyle; elle girilmiş süre eski yerindeki çalışma dakikasıyla taşınır.
    const sure = is.sureDk !== null ? verimliSure(is.sureDk, is.ayarDk, verimi(b)(g.kaynak)) : calismaDakikasi(b, y);
    const yer = arkaArkaya([sure], dk(b, new Date(g.baslangic)), takvim(b)(g.kaynak))?.[0];
    if (!yer) throw cakisma(`${kaynakMetni(b, g.kaynak)} için planlama ufkunda çalışma zamanı yok.`);
    const bas = yer.baslangic;
    const yeni = { isEmriId, kaynak: g.kaynak, ...yer };
    const yerler = (await s.yerlesimler(db, id)).map((x) => yerOf(b, x));
    cakismaDenetle(b, yerler, yeni);
    siraDenetle(b, [...yerler.filter((x) => x.isEmriId !== isEmriId), yeni], isEmriId);
    await yerYaz(db, b, id, { ...y, kaynak: g.kaynak, baslangic: tarih(b, yeni.baslangic), bitis: tarih(b, yeni.bitis) });
    return { tur: 'tasi', ozet: `${isMetni(b, isEmriId)} ${kaynakMetni(b, g.kaynak)} @ ${zamanMetni(b, bas)}`, isEmriIdleri: [isEmriId] };
  });
}

export function kaldir(db: Db, k: Kullanici, isEmriId: number, t: TaslakGirdisi) {
  return taslagaYaz(db, k, t, async (b, id) => {
    isDenetle(b, isEmriId);
    const y = await taslakYeri(db, b, id, isEmriId);
    if (y.kilitli || y.dondurulmus) throw cakisma('Kilitli ya da dondurulmuş yerleşim kaldırılamaz; önce kilidi ya da dondurmayı kaldır.');
    await s.yerlesimleriSil(db, id, [isEmriId]);
    return { tur: 'kaldir', ozet: `${isMetni(b, isEmriId)} plandan kaldırıldı`, isEmriIdleri: [isEmriId] };
  });
}

export function kilit(db: Db, k: Kullanici, isEmriId: number, t: TaslakGirdisi, kilitli: boolean) {
  return taslagaYaz(db, k, t, async (b, id) => {
    const y = await taslakYeri(db, b, id, isEmriId);
    if (kilitli && !y.kilitli) {
      const araliklar = (x: YerlesimSatiri) => (x.parcalar?.length ? x.parcalar : [x]).map((p) => ({ kaynak: p.kaynak, baslangic: p.baslangic.getTime(), bitis: p.bitis.getTime() }));
      const diger = (await s.yerlesimler(db, id)).filter((x) => x.kilitli && x.isEmriId !== isEmriId).map((x) => ({ isEmriId: x.isEmriId, araliklar: araliklar(x) }));
      const engel = kilitCakisani(araliklar(y), diger);
      if (engel !== null) throw cakisma(`${isMetni(b, engel)} aynı kaynakta bu saatlerde kilitli; önce birinin yerini değiştirin ya da kilidini açın.`);
    }
    await s.isaretYaz(db, id, [isEmriId], { kilitli });
    return { tur: kilitli ? 'kilitle' : 'kilidi_ac', ozet: `${isMetni(b, isEmriId)} ${kilitli ? 'kilitlendi' : 'kilidi açıldı'}`, isEmriIdleri: [isEmriId] };
  });
}

export function dondurmayiKaldir(db: Db, k: Kullanici, isEmriId: number | null, t: TaslakGirdisi) {
  return taslagaYaz(db, k, t, async (b, id) => {
    const hepsi = (await s.yerlesimler(db, id)).filter((y) => y.dondurulmus && (isEmriId === null || y.isEmriId === isEmriId));
    if (isEmriId !== null && hepsi.length === 0) throw cakisma('Bu iş dondurulmuş değil.');
    const idler = hepsi.map((y) => y.isEmriId);
    await s.isaretYaz(db, id, idler, { dondurulmus: false });
    return { tur: 'dondurmayi_kaldir', ozet: isEmriId === null ? `Dondurma kaldırıldı (${idler.length} iş)` : `${isMetni(b, isEmriId)} dondurması kaldırıldı`, isEmriIdleri: idler };
  });
}

// Dondur: şimdiden plan ayarındaki gün sayısı kadar içinde başlayan, başlamamış işler sabitlenir (prototip "dondurulmuş bölge").
export function dondur(db: Db, k: Kullanici, t: TaslakGirdisi) {
  return taslagaYaz(db, k, t, async (b, id) => {
    if (b.ayar.dondurmaGun === 0) throw gecersiz('Önce dondurulmuş bölge gün sayısını gir.');
    const yerler = (await s.yerlesimler(db, id)).filter((y) => !y.dondurulmus && izinliMi(b, b.kaynaklar.get(kaynakAnahtari(y.kaynak)) ?? null));
    const idler = dondurulacaklar(yerler.map((y) => yerOf(b, y)), b.ayar.dondurmaGun, 0, (x) => b.isler.get(x)?.durum === 'planli').map((y) => y.isEmriId);
    await s.isaretYaz(db, id, idler, { dondurulmus: true });
    return { tur: 'dondur', ozet: `Önümüzdeki ${b.ayar.dondurmaGun} gün donduruldu (${idler.length} iş)`, isEmriIdleri: idler };
  });
}

export function elleSiralariSil(db: Db, k: Kullanici, t: TaslakGirdisi) {
  return taslagaYaz(db, k, t, async (_b, id) => {
    const idler = (await s.yerlesimler(db, id)).filter((y) => y.elleSira !== null).map((y) => y.isEmriId);
    await s.elleSiraSil(db, id);
    return { tur: 'elle_sira_sil', ozet: `Elle sıralar silindi (${idler.length} iş)`, isEmriIdleri: idler };
  });
}

export function ayarYaz(db: Db, k: Kullanici, t: TaslakGirdisi, ayar: PlanAyari) {
  return taslagaYaz(db, k, t, async (b, id) => {
    await s.ayarYaz(db, id, ayar);
    const fark = (Object.keys(ayar) as (keyof PlanAyari)[]).filter((x) => ayar[x] !== b.ayar[x]);
    return { tur: 'ayar', ozet: `Plan ayarı: ${fark.length ? fark.join(', ') : 'değişiklik yok'}`, isEmriIdleri: [] };
  });
}

// Kuyruk sırası: verilen işler aynı kaynakta, ilk başlangıçtan arka arkaya dizilir ve elle sıra alır (KY-03). Kilitli ve dondurulmuş iş
// taşınmaz; makinede çalışan iş taşınabilir, önüne iş konunca operatör onu duraklatıp öndekine geçer (A4, kullanıcı kararı "3b").
export function sirala(db: Db, k: Kullanici, g: { taslak: TaslakGirdisi; kaynak: Kaynak; isEmriIdleri: number[] }) {
  return taslagaYaz(db, k, g.taslak, async (b, id) => {
    await kaynakDenetle(db, b, g.kaynak);
    const hepsi = await s.yerlesimler(db, id);
    const secili = g.isEmriIdleri.map((x) => hepsi.find((y) => y.isEmriId === x));
    if (secili.some((y) => !y || !ayniKaynak(y.kaynak, g.kaynak))) throw dogrulama('İşler bu makine ya da kişinin kuyruğunda değil.', 'isEmriIdleri');
    for (const y of secili) {
      const is = b.isler.get(y!.isEmriId);
      if (!is) throw bulunamadi('İş emri bulunamadı.');
      if (is.durum !== 'planli' && is.durum !== 'basladi') throw cakisma('Bitmiş ya da iptal iş emri yeniden sıralanamaz.');
      if (y!.kilitli || y!.dondurulmus) throw cakisma('Kilitli ya da dondurulmuş iş yeniden sıralanamaz.');
      if (bolunmus(y)) throw cakisma(BOLUNMUS_ISI);
    }
    const ilk = Math.min(...secili.map((y) => dk(b, y!.baslangic)));
    const araliklar = arkaArkaya(secili.map((y) => calismaDakikasi(b, y!)), ilk, takvim(b)(g.kaynak));
    if (!araliklar) throw cakisma(`${kaynakMetni(b, g.kaynak)} için planlama ufkunda çalışma zamanı yok.`);
    const yerler = hepsi.map((y) => yerOf(b, y));
    for (const [i, y] of secili.entries()) cakismaDenetle(b, yerler, { isEmriId: y!.isEmriId, kaynak: g.kaynak, ...araliklar[i]! }, g.isEmriIdleri);
    for (const [i, y] of secili.entries()) {
      await yerYaz(db, b, id, {
        ...y!, baslangic: tarih(b, araliklar[i]!.baslangic), bitis: tarih(b, araliklar[i]!.bitis), elleSira: i + 1, elleIstasyonId: rotaIstasyonu(b, b.isler.get(y!.isEmriId)!),
      });
    }
    return { tur: 'sirala', ozet: `${kaynakMetni(b, g.kaynak)} kuyruğu elle sıralandı (${secili.length} iş)`, isEmriIdleri: g.isEmriIdleri };
  });
}

// A4: Arkon Planlama'daki sıralama da taslağa gider (P6; kullanıcı kararı "b"): kişinin bugünkü canlıdan açtığı son açık taslağı, yoksa yenisi açılır.
// Kanban ve Arkon aynı sırayı müdür canlıya alınca gösterir. Arkon'un okuduğu canlı plan sonradan değiştiyse sıra yazılmaz.
export async function kuyruguSirala(db: Db, k: Kullanici, g: { kaynak: Kaynak; isEmriIdleri: readonly number[]; planSurumu: number }) {
  if (!islemVarMi(k, 'plan.yaz')) throw yetkiYok('İş sırasını değiştirmek plan yazma yetkisi ister.');
  if (g.isEmriIdleri.length === 0 || new Set(g.isEmriIdleri).size !== g.isEmriIdleri.length) {
    throw dogrulama('Sıralanacak işler boş ya da yinelenmiş.', 'isEmriIdleri');
  }
  if (await s.planSurumu(db) !== g.planSurumu) throw eskiSurum();
  const acik = await s.acikTaslagi(db, k.id);
  const p = await sirala(db, k, { taslak: acik ? { id: acik.id, surum: acik.surum } : null, kaynak: g.kaynak, isEmriIdleri: [...g.isEmriIdleri] });
  return { taslakId: p.taslak!.id, taslakAcildi: p.taslakAcildi };
}

// Plan sırasına dön (prototip qReset): bir makine ya da kişinin kuyruğundaki elle sıra kalkar; sonraki öneride sıralama kurala döner.
export function planSirasinaDon(db: Db, k: Kullanici, g: { taslak: TaslakGirdisi; kaynak: Kaynak }) {
  return taslagaYaz(db, k, g.taslak, async (b, id) => {
    await kaynakDenetle(db, b, g.kaynak);
    const idler = (await s.yerlesimler(db, id)).filter((y) => y.elleSira !== null && ayniKaynak(y.kaynak, g.kaynak)).map((y) => y.isEmriId);
    if (idler.length === 0) throw cakisma('Bu kuyrukta elle sıra yok.');
    await s.elleSiraSil(db, id, idler);
    return { tur: 'elle_sira_sil', ozet: `${kaynakMetni(b, g.kaynak)} plan sırasına döndü (${idler.length} iş)`, isEmriIdleri: idler };
  });
}

// Reçete ve Rota motoru (kart #1186): tarayıcıda hesaplanan kuyruk sırası ve atama taslağa yazılır; canlıya alma taslağın kendi komutudur. Elle sıra ve
// elle makine istemcinin, gerisi ve saat plan modülünündür (276 a: yazımdan sonra motor önerir). Önce yazım: her kuyruk `baslangic`ten sonraki ilk çalışma anından, kaynağın verimi ve takvimiyle, kuyruktaki sabit (kilitli ya
// da dondurulmuş) işlerin etrafından arka arkaya dizilir. Başlamış iş ve sabit iş yerinde kalır (atlanır); plan modülünün durumu geçerlidir.
export async function kuyruklariYaz(db: Db, k: Kullanici, g: KuyrukYazGovdesi): Promise<KuyrukYazCevabi> {
  return (await kuyruklariYazIc(db, k, g, false)).cevap;
}
// Çalışmanın canlıya koyduğu kilit çalışmayla değişir: kilidi kaldırılan, taşınan ya da bölünen işin eski kilidi yazımdan önce düşer, iş
// kilitsiz gibi yazılır (hâlâ kilitliyse yeni yerinde yeniden kilitlenir). Yeri değişmeyen kilide (saati geçtiği için motorun
// ileri koyduğu dahil) ve taslakta konmuş kilide dokunulmaz.
async function calismaKilitleriniCoz(db: Db, k: Kullanici, id: number, g: KuyrukYazGovdesi, bul: ReadonlyMap<string, readonly Is[]>, sabitler: ReadonlySet<string>, kilitAnlari: ReadonlyMap<string, number>): Promise<void> {
  const kilitliler = new Map((await s.yerlesimler(db, id)).filter((y) => y.kilitli && !y.dondurulmus).map((y) => [y.isEmriId, y]));
  const degisen = g.kuyruklar.flatMap(({ kaynak, isler }) => isler.flatMap((x) => {
    const anahtar = `${x.emirNo}|${x.opNo}`;
    const is = bul.get(anahtar)?.[0];
    const y = is?.durum === 'planli' ? kilitliler.get(is.id) : undefined;
    if (y === undefined) return [];
    const yerinde = (an: number | undefined) => an !== undefined && Math.abs(an - y.baslangic.getTime()) <= YUVARLAMA_DK * 60_000;
    const ayni = sabitler.has(anahtar) && !x.parca && ayniKaynak(y.kaynak, kaynak)
      && (x.onizleme === undefined || yerinde(Date.parse(x.onizleme.baslangic)) || yerinde(kilitAnlari.get(anahtar)));
    return ayni ? [] : [y.isEmriId];
  }));
  const kendi = await s.calismadanKilitliler(db, [...new Set(degisen)]);
  if (kendi.length === 0) return;
  if (!islemVarMi(k, 'plan.kilitle')) throw yetkiYok('Canlıdaki kilidi kaldırmak ya da taşımak plan kilitleme yetkisi ister.');
  await s.isaretYaz(db, id, kendi, { kilitli: false });
}
// 5388: planlamacının plandan çıkardığı iş (emir no|OP no) ve birlikte çıktığı en üstteki emir.
export interface CikarilanIs { anahtar: string; aile: string }
// Çıkarılan işlerin taslaktaki yeri kalkar; canlıya alma taslakta olmayan işi canlıdan da kaldırır. Silinecek küme yalnız verilen listedir:
// yer bulamayan ya da çalışmada olmayan işin canlı satırına dokunulmaz.
async function cikarilanlariKaldir(db: Db, k: Kullanici, b: Baglam, id: number, bul: ReadonlyMap<string, readonly Is[]>, l: readonly CikarilanIs[]): Promise<{ silinen: CikanIs[]; cikmayan: Cikmayan[] }> {
  const yerler = new Map((await s.yerlesimler(db, id)).map((y) => [y.isEmriId, y]));
  const belirsiz: Cikmayan[] = [];
  const isler = l.flatMap((x) => {
    const yerli = (bul.get(x.anahtar) ?? []).filter((i) => i.durum !== 'bitti' && i.durum !== 'iptal' && yerler.has(i.id));
    if (yerli.length > 1) belirsiz.push({ ad: isMetni(b, yerli[0]!.id), aile: x.aile, neden: 'belirsiz' });
    if (yerli.length !== 1) return [];
    const y = yerler.get(yerli[0]!.id)!;
    return [{ isEmriId: y.isEmriId, aile: x.aile, sabit: y.kilitli || y.dondurulmus }];
  });
  const karar = await cikmaKarariOku(db, k, isler), { silinecek } = karar;
  if (silinecek.length > 0) await s.yerlesimleriSil(db, id, silinecek.map((x) => x.isEmriId));
  return { silinen: silinecek.map(({ isEmriId, aile }) => ({ isEmriId, aile })), cikmayan: [...belirsiz, ...cikmayanlar(b, karar)] };
}
async function cikmaKarariOku(db: Db, k: Kullanici, isler: readonly (CikanIs & { sabit: boolean })[]) {
  const zaman = await isEmriZamanlari(db, isler.map((x) => x.isEmriId));
  const basladi = (isEmriId: number) => { const z = zaman.get(isEmriId); return z === undefined || z.durum !== 'bekliyor' || z.baslama !== null; };
  const { silinecek, kalan } = cikmaKarari(isler.map((x) => ({ ...x, basladi: basladi(x.isEmriId) })), islemVarMi(k, 'plan.kilitle'));
  return { silinecek, kalan, hazirlik: silinecek.filter((x) => (zaman.get(x.isEmriId)?.ayarBasi ?? null) !== null) };
}
const cikmayanlar = (b: Baglam, x: Awaited<ReturnType<typeof cikmaKarariOku>>): Cikmayan[] =>
  [...x.kalan, ...x.hazirlik.map((is) => ({ is, neden: 'hazirlik' as const }))].map(({ is, neden }) => ({ ad: isMetni(b, is.isEmriId), aile: is.aile, neden }));
// Taslağın defterindeki çıkarmalar canlıya alırken yeniden denetlenir: arada başlayan iş ve canlıya alanın kilidini kaldıramayacağı iş
// canlıdaki yerinde kalır.
const cikarmaKaydi = (defter: readonly DegisiklikSatiri[]): CikanIs[] => defter.flatMap((d) => (Array.isArray(d.veri?.cikarilan) ? d.veri.cikarilan as CikanIs[] : []));
async function canlidaKalanlar(db: Db, k: Kullanici, b: Baglam, id: number, defter: readonly DegisiklikSatiri[], canli: readonly YerlesimSatiri[]): Promise<{ idler: number[]; cikmayan: Cikmayan[] }> {
  const kayit = cikarmaKaydi(defter);
  if (kayit.length === 0) return { idler: [], cikmayan: [] };
  // Sonradan taslakta yeniden yerleşen iş çıkarılmış değildir.
  const canliYeri = new Map(canli.map((y) => [y.isEmriId, y])), taslakta = new Set((await s.yerlesimler(db, id)).map((y) => y.isEmriId));
  const isler = kayit.filter((x) => b.isler.has(x.isEmriId) && !taslakta.has(x.isEmriId)).flatMap((x) => { const y = canliYeri.get(x.isEmriId); return y === undefined ? [] : [{ ...x, sabit: y.kilitli || y.dondurulmus }]; });
  const karar = await cikmaKarariOku(db, k, isler);
  return { idler: karar.kalan.map((x) => x.is.isEmriId), cikmayan: cikmayanlar(b, karar) };
}
// 512 1 a: kabul edilen ek vardiya kuyruklardan önce yazılır, kuyruklar onun kapasitesiyle dizilir. Uçta yazılamayan satır reddedilir;
// çalışmadan gelen (503 a, gevsek) atlanır: çalışma sunucuda olmayan makine ya da vardiya taşıyabilir.
// B-2500-1: sabitler (yalnız çalışmadan, 503 a) önizlemedeki saatinde yerleşir ve kilitlenir; motor ve dizme onları sabit sayar.
export async function kuyruklariYazIc(db: Db, k: Kullanici, g: KuyrukYazGovdesi, gevsek: boolean, sabitler: ReadonlySet<string> = new Set(), simdi: number = Date.now(), kilitAnlari: ReadonlyMap<string, number> = new Map(), cikarilan: readonly CikarilanIs[] = []): Promise<{ cevap: KuyrukYazCevabi; ekMesai: { yazilan: number; atlanan: number }; cikmayan: Cikmayan[]; yazilmayanlar: YazilmayanSatiri[] }> {
  const ekMesai = { yazilan: 0, atlanan: 0 };
  if (g.kuyruklar.some((q) => q.isler.some((i) => i.dondurulmus)) && !islemVarMi(k, 'plan.kilitle')) throw yetkiYok('Dondurmak plan kilitleme yetkisi ister.');
  if (new Set(g.kuyruklar.map((q) => kaynakAnahtari(q.kaynak))).size !== g.kuyruklar.length) throw dogrulama('Bir kaynak yalnız bir kez yazılır.', 'kuyruklar');
  await planSurumuDenetle(db, g.planSurumu);
  let taslak: TaslakGirdisi = g.taslak ?? null;
  let yazilan = 0;
  let atlanan = 0;
  let motorFarki: MotorFarki | undefined;
  let yerlesmeyen: KuyrukYazCevabi['yerlesmeyen'];
  let yakinsamadi: KuyrukYazCevabi['yakinsamadi'];
  const itilen: NonNullable<KuyrukYazCevabi['itilen']> = [];
  // Yazım yalnız taslağı değiştirir: taslağa bağlı olmayan okumalar (işler, rotalar, kaynaklar, takvim) motorun bağlamında yinelenmez.
  const ortak: BaglamOrtak = { ...baglamOrtagi(), simdi };
  const ortakGirdi: OrtakMotorGirdisi = {};
  let cikmayan: Cikmayan[] = [];
  let yazilmayanlar: YazilmayanSatiri[] = [];
  if (g.kuyruklar.length > 0 || cikarilan.length > 0) {
    const { id, surum } = await taslagaIsle(db, k, taslak, async (b0, id) => {
      let b = b0;
      if (g.ekMesai !== undefined) {
        const { gecerli, hatali } = await ekMesaiSatirlari(db, b0, g.ekMesai);
        if (hatali.length > 0 && !gevsek) throw dogrulama(`Ek vardiya yazılamadı: ${hatali.slice(0, 5).join('; ')}.`, 'ekMesai');
        await ekMesaiTaslagaYaz(db, k, id, gecerli);
        Object.assign(ekMesai, { yazilan: gecerli.length, atlanan: hatali.length });
        b = await baglamKur(db, k, id, ortak);
      }
      const bul = new Map<string, Is[]>();
      for (const i of b.isler.values()) bul.set(`${i.emirNo}|${i.opNo}`, [...(bul.get(`${i.emirNo}|${i.opNo}`) ?? []), i]);
      const cikan = cikarilan.length === 0 ? null : await cikarilanlariKaldir(db, k, b, id, bul, cikarilan);
      cikmayan = cikan?.cikmayan ?? [];
      // Çıkarılan iş defterdedir: araya başka canlıya alma girse de canlıdan geri kopyalanmaz (canliyaTemellendir).
      const kayit = (ozet: string, isEmriIdleri: readonly number[]): Kayit => (cikan === null || cikan.silinen.length === 0 ? { tur: 'sirala', ozet, isEmriIdleri }
        : { tur: 'sirala', ozet: `${ozet}; ${String(cikan.silinen.length)} iş plandan çıkarıldı`, isEmriIdleri: [...isEmriIdleri, ...cikan.silinen.map((x) => x.isEmriId)], veri: { cikarilan: cikan.silinen } });
      if (g.kuyruklar.length === 0) return kayit('Yazılacak kuyruk yok', []);
      if (gevsek) await calismaKilitleriniCoz(db, k, id, g, bul, sabitler, kilitAnlari);
      const hepsi = await s.yerlesimler(db, id);
      const yerler = hepsi.map((y) => yerOf(b, y));
      const goruldu = new Set<string>();
      const kuyruklar = g.kuyruklar.map((q) => ({
        q,
        isler: q.isler.map((x, sira) => {
          const adaylar = bul.get(`${x.emirNo}|${x.opNo}`) ?? [];
          if (adaylar.length !== 1) throw dogrulama(adaylar.length === 0 ? `${x.emirNo} OP ${x.opNo} planlanacak iş emri değil.` : `${x.emirNo} OP ${x.opNo} birden çok iş emrine denk geliyor.`, 'kuyruklar');
          const is = adaylar[0]!;
          const anahtar = `${is.id}:${x.parca?.no ?? 0}`;
          if (goruldu.has(anahtar)) throw dogrulama(`${x.emirNo} OP ${x.opNo}${x.parca ? ` parça ${x.parca.no}` : ''} yinelenmiş.`, 'kuyruklar');
          goruldu.add(anahtar);
          return { is, x, sira: sira + 1, mevcut: hepsi.find((y) => y.isEmriId === is.id) };
        }),
      }));
      // Elle bölme (kart #1572): bölünen işin bütün parçaları bu yazımda gelir, numaraları 1..n, adetleri toplamı adım adedidir; parçasız
      // gelen iş birleşir.
      const parcaNolari = new Map<number, { no: number; adet: number }[]>();
      let motorNedenleri: ReadonlyMap<number, YerlesmemeNedeni> = new Map();
      const yazilmayanlariOku = async () => {
        if (!gevsek) return;
        const yerli = new Set((await s.yerlesimler(db, id)).map((y) => y.isEmriId));
        yazilmayanlar = yazilmayanlarKur(b, yerli, motorNedenleri, new Set(kuyruklar.flatMap((x) => x.isler.map((i) => i.is.uretimEmriId))), new Set(cikarilan.flatMap((x) => (bul.get(x.anahtar) ?? []).map((i) => i.id))));
      };
      for (const { x, is } of kuyruklar.flatMap((k) => k.isler)) {
        if (goruldu.has(`${is.id}:0`) && x.parca) throw dogrulama(`${isMetni(b, is.id)} hem bölünmüş hem bütün yazılamaz.`, 'kuyruklar');
        if (x.parca) parcaNolari.set(is.id, [...(parcaNolari.get(is.id) ?? []), x.parca]);
      }
      for (const [isId, l] of parcaNolari) {
        const is = b.isler.get(isId)!;
        const adet = is.adimAdedi ?? is.adet;
        if (l.length < 2 || l.some((p) => p.no > l.length)) throw dogrulama(`${isMetni(b, isId)} parçaları 1'den başlayıp sırayla numaralanır ve en az iki parçadır.`, 'kuyruklar');
        if (l.reduce((t, p) => t + p.adet, 0) !== adet) throw dogrulama(`${isMetni(b, isId)} parça adetlerinin toplamı ${adet} olmalı.`, 'kuyruklar');
      }
      const sabitMi = (y: YerlesimSatiri | undefined) => y !== undefined && (y.kilitli || y.dondurulmus);
      const tasinacak = new Set(kuyruklar.flatMap(({ isler }) => isler.filter((i) => i.is.durum === 'planli' && !sabitMi(i.mevcut)).map((i) => i.is.id)));
      if (tasinacak.size > 0) await s.fasonDonusuEskit(db, id, [...tasinacak]);
      const idler: number[] = [];
      // Rota sırası (motorla aynı, PL-02): adım emirdeki önceki iç adıma göre başlar; bekleyen bitişini, akışlı devrini bekler, bağımsız beklemez.
      // CA-2 (kullanıcı kararı): fason dönüşünü bekleyen adım önceki iç adımın bitişinden en az fason süresi kadar sonra başlar; firmanın çıkışını motor bekler.
      // Önceki iç adım bu yazımda yerleştiyse o yer, yoksa plandaki yeri; hiç yeri yoksa (başlamış ya da bitmiş) şimdiden sayılır. Bölünmüş
      // öncülün parçaları sonraki adımdan sonraki kuyruklarda olabilir: tur, zarflar değişmeyene dek önceki turun zarflarıyla yinelenir
      // (sınırlar yalnız büyür).
      for (const { q } of kuyruklar) await kaynakDenetle(db, b, q.kaynak);
      for (const { q, isler } of kuyruklar) {
        for (const i of isler) {
          if (tasinacak.has(i.is.id) || !sabitMi(i.mevcut)) continue;
          const mevcutKaynak = i.x.parca ? i.mevcut!.parcalar?.find((p) => p.no === i.x.parca!.no)?.kaynak : i.mevcut!.kaynak;
          if (!mevcutKaynak || !ayniKaynak(mevcutKaynak, q.kaynak)) throw cakisma(`${isMetni(b, i.is.id)} kilitli ya da dondurulmuş ve başka kaynakta; önce kilidi ya da dondurmayı kaldır.`);
        }
      }
      const sureOf = (i: (typeof kuyruklar)[number]['isler'][number], kaynak: Kaynak): number | null => (i.x.parca
        ? (() => { const d = parcaSuresi(i.is, i.x.parca.adet); return d === null ? null : verimliSure(d, i.is.ayarDk, verimi(b)(kaynak)); })()
        : i.is.sureDk !== null ? verimliSure(i.is.sureDk, i.is.ayarDk, verimi(b)(kaynak)) : i.mevcut && !bolunmus(i.mevcut) ? dk(b, i.mevcut.bitis) - dk(b, i.mevcut.baslangic) : null);
      // B-2500-1: çalışmada sabitlenen iş önizlemedeki saatinde ve çalışmadaki süresiyle yerleşir ve kilitlenir. O saatte
      // başlayamıyorsa (vardiya dışı, bu yazımda taşınmayan ya da başka sabit işle üst üste) yazım durur: saat planlamacının kararıdır, sessizce kaydırılmaz.
      const sabitYer = new Map<number, Aralik & { kaynak: Kaynak }>();
      const sabitlenecek = kuyruklar.flatMap(({ q, isler }) => isler.filter((i) => tasinacak.has(i.is.id) && !hedefsizMi(i.is) && !i.x.parca && i.x.onizleme !== undefined
        && sabitler.has(`${i.x.emirNo}|${String(i.x.opNo)}`)).map((i) => ({ q, i })));
      if (sabitlenecek.length > 0 && !islemVarMi(k, 'plan.kilitle')) throw yetkiYok('Sabitlenen işi plana yazmak plan kilitleme yetkisi ister.');
      for (const { q, i } of sabitlenecek) {
        const bas = dk(b, new Date(i.x.onizleme!.baslangic));
        // Süre çalışmanınkidir (önizlemenin bu kaynaktaki çalışma dakikası): motor sıraya bağlı ayarı (aynı aile, ayar matrisi) kısa sayar,
        // iş emrinin tam ayarı daha uzundur. Tam ayarla yazılan sabit öncül çalışmadakinden geç biter; ona yapışık ardıl canlıya alırken sıraya
        // aykırı kalır. Çalışma belgesi sayfadan yazılır: süre yalnız ayarsız işlemle tam süre arasındaysa (ayar kısalabilir, işlem kısalmaz)
        // kabul edilir; dışındaysa kaynağın takvim ve veriminden gelen tam süre kullanılır.
        const tam = sureOf(i, q.kaynak);
        if (tam === null) throw gecersiz(`${isMetni(b, i.is.id)} süresi bilinmiyor; rotada süreyi gir.`);
        const calismaSuresi = kesisimDk(isTakvimi(b)(q.kaynak, i.is.id), bas, dk(b, new Date(i.x.onizleme!.bitis)));
        const sure = calismaSuresi >= tam - (i.is.ayarDk ?? 0) - YUVARLAMA_DK && calismaSuresi <= tam ? calismaSuresi : tam;
        const dolu: (Aralik & { isEmriId: number })[] = [
          ...isgal(plandakiler(b, yerler)).filter((y) => ayniKaynak(y.kaynak, q.kaynak) && !tasinacak.has(y.isEmriId) && !sabitYer.has(y.isEmriId)),
          ...[...sabitYer].map(([isEmriId, y]) => ({ ...y, isEmriId })).filter((y) => ayniKaynak(y.kaynak, q.kaynak)),
        ];
        const sabit = sabitYeri(dolu, isTakvimi(b)(q.kaynak, i.is.id), bas, sure);
        if (sabit.tur !== 'yer') {
          // 3793 (6): üst üste binilen iş adıyla, canlıdaki saatiyle ve neden yerinde kaldığıyla söylenir; planlamacı neyi düzelteceğini bilir.
          const ust = sabit.tur === 'vardiya-disi' ? undefined : dolu.filter((y) => y.baslangic < bas + sure && y.bitis > bas).sort((x, y) => y.bitis - x.bitis)[0];
          if (ust !== undefined) {
            const o = b.isler.get(ust.isEmriId);
            const m = yerler.find((y) => y.isEmriId === ust.isEmriId);
            const neden = o?.durum === 'basladi' ? 'sahada çalışıyor' : sabitYer.has(ust.isEmriId) || m?.kilitli ? 'kilitli' : m?.dondurulmus ? 'dondurulmuş' : 'bu yazımda taşınmıyor';
            // 3805: aynı bilgi yapılı alanda da döner; istemci çareyi iletinin metninden değil buradan kurar.
            const kilitCakismasi: KilitCakismasiAyrintisi = {
              emirNo: i.is.emirNo, opNo: i.is.opNo, kaynak: kaynakMetni(b, q.kaynak), engelEmirNo: o?.emirNo ?? '', engelOpNo: o?.opNo ?? 0,
              neden, baslangic: zamanMetni(b, ust.baslangic), bitis: zamanMetni(b, ust.bitis),
            };
            throw cakisma(`${isMetni(b, i.is.id)} kilitli saatinde ${kaynakMetni(b, q.kaynak)} üzerinde ${isMetni(b, ust.isEmriId)} ile üst üste. `
              + `OP ${String(o?.opNo ?? '')} ${neden}, canlıda ${zamanMetni(b, ust.baslangic)} - ${zamanMetni(b, ust.bitis)} arasında yerinde kalıyor. `
              + `OP ${String(i.is.opNo)} için kilitli saati ${zamanMetni(b, ust.bitis)} sonrasına alın ya da kilidi kaldırın.`, { kilitCakismasi });
          }
          const neden = sabit.tur === 'vardiya-disi' ? 'vardiya dışı (mola, vardiya sonu ya da kapalı gün)' : 'bu yazımda taşınmayan başka işle üst üste';
          throw cakisma(`${isMetni(b, i.is.id)} sabitlendiği saatte ${kaynakMetni(b, q.kaynak)} üzerinde başlayamıyor (${neden}); çalışmada saati ya da sabitliği düzeltin.`);
        }
        const yer = sabit.yer;
        await yerYaz(db, b, id, {
          isEmriId: i.is.id, kaynak: q.kaynak, baslangic: tarih(b, yer.baslangic), bitis: tarih(b, yer.bitis), kilitli: true, dondurulmus: i.x.dondurulmus,
          elleSira: i.x.elle ? i.sira : null, elleIstasyonId: rotaIstasyonu(b, i.is), elleKaynak: i.x.elleKaynak,
        });
        sabitYer.set(i.is.id, { ...yer, kaynak: q.kaynak });
        tasinacak.delete(i.is.id);
        idler.push(i.is.id);
        yazilan += 1;
      }
      // 5600 (168 b, 2511 a): vardiyası seçilmemiş kişinin çalışma zamanı yoktur; işi, vardiyası tanımsız tezgâhınki gibi yazımı durdurmaz: eski
      // yeri kalkar, iş ve ona bağlı ardılları nedeniyle döner, öteki işler yazılır.
      const vardiyasizlar = planMotoru === null ? new Map<number, YerlesmemeNedeni>() : vardiyasizKisiIsleri(b, kuyruklar.flatMap(({ q, isler }) =>
        isler.filter((i) => tasinacak.has(i.is.id)).map((i) => ({ is: i.is, kaynak: q.kaynak }))));
      if (vardiyasizlar.size > 0) {
        await s.yerlesimleriSil(db, id, [...vardiyasizlar.keys()]);
        for (const isId of vardiyasizlar.keys()) {
          tasinacak.delete(isId);
          idler.push(isId);
          const n = hepsi.findIndex((y) => y.isEmriId === isId);
          if (n >= 0) { hepsi.splice(n, 1); yerler.splice(n, 1); }
        }
      }
      // 3734-2: çalışan bölünmüş işin başlamamış payları önizlemedeki saatine taşınır; çalışan ya da sayımı olan pay yerinde kalır. Kuyruğun
      // öteki işleri yeni yerin etrafına dizilir. Bir pay yerleşemezse (önizleme yok, yerinde kalan işle çakışma) ya da sayım bilinmiyorsa iş bütünüyle eski yerinde kalır.
      const calisanBolunmus = [...parcaNolari.keys()].filter((isId) => b.isler.get(isId)?.durum === 'basladi');
      const kalanlar = await kalanPayKaynaklari(db, b, calisanBolunmus);
      const calisanPaylari = new Map<number, { no: number; kaynak: Kaynak; sure: number; onizleme: string | null }[]>();
      for (const isId of calisanBolunmus) {
        const mevcut = hepsi.find((y) => y.isEmriId === isId);
        if (mevcut === undefined || !bolunmus(mevcut) || sabitMi(mevcut)) continue;
        const kalir = kalanlar.get(isId);
        if (kalir === undefined) continue;
        const paylar = kuyruklar.flatMap(({ q, isler }) => isler.filter((i) => i.is.id === isId && i.x.parca).map((i) => ({ q, i })));
        const yeni: ParcaSatiri[] = [];
        const konan: (Aralik & { kaynak: Kaynak })[] = [];
        const itilenBu: typeof itilen = [];
        const ok = paylar.every(({ q, i }) => {
          const parca = i.x.parca!;
          const ortak = { no: parca.no, adet: parca.adet, kaynak: q.kaynak, elleSira: i.x.elle ? i.sira : null, elleIstasyonId: rotaIstasyonu(b, i.is), elleKaynak: i.x.elleKaynak };
          if (kalir.some((kk) => ayniKaynak(kk, q.kaynak))) {
            const p = mevcut.parcalar!.find((x) => ayniKaynak(x.kaynak, q.kaynak));
            if (p === undefined) return false;
            yeni.push({ ...ortak, baslangic: p.baslangic, bitis: p.bitis });
            return true;
          }
          const dolu: Aralik[] = [
            ...isgal(plandakiler(b, yerler)).filter((y) => ayniKaynak(y.kaynak, q.kaynak) && y.isEmriId !== isId && !tasinacak.has(y.isEmriId) && !sabitYer.has(y.isEmriId)),
            ...[...sabitYer.values(), ...konan].filter((y) => ayniKaynak(y.kaynak, q.kaynak)),
          ];
          // 3793: önizleme saati öncülün sınırından önceyse pay öncülün arkasına itilir (tur'daki gibi).
          const sinir = onculSinirlari(b, isId, yerler, q.kaynak).enErken;
          const o = i.x.onizleme;
          const itilir = o !== undefined && sinir !== null && sinirdanOnce(dk(b, new Date(o.baslangic)), sinir);
          const sure = sureOf(i, q.kaynak);
          const y = !itilir ? onizlemeYeri(b, dolu, o) : sure === null ? null : uzayanBosluk(dolu, isTakvimi(b)(q.kaynak, isId), Math.max(sinir, dk(b, new Date(o!.baslangic))), sure, Number.NEGATIVE_INFINITY);
          if (y === null) return false;
          if (itilir) itilenBu.push({ emirNo: i.is.emirNo, opNo: i.is.opNo, parca: parca.no, onizleme: new Date(o!.baslangic).toISOString(), yeni: tarih(b, y.baslangic).toISOString() });
          if (sure !== null) calisanPaylari.set(isId, [...calisanPaylari.get(isId) ?? [], { no: parca.no, kaynak: q.kaynak, sure, onizleme: o?.baslangic ?? null }]);
          konan.push({ ...y, kaynak: q.kaynak });
          yeni.push({ ...ortak, baslangic: tarih(b, y.baslangic), bitis: tarih(b, y.bitis) });
          return true;
        });
        if (!ok || paylar.length < 2) { calisanPaylari.delete(isId); continue; }
        itilen.push(...itilenBu);
        const parcalar = yeni.sort((x, y) => x.no - y.no);
        const satir: YerlesimSatiri = {
          ...mevcut, kaynak: parcalar[0]!.kaynak, baslangic: new Date(Math.min(...parcalar.map((p) => p.baslangic.getTime()))),
          bitis: new Date(Math.max(...parcalar.map((p) => p.bitis.getTime()))), parcalar,
        };
        await yerYaz(db, b, id, satir);
        yerler[hepsi.indexOf(mevcut)] = yerOf(b, satir);
        idler.push(isId);
        yazilan += 1;
      }
      const yazilmayanYer = (id: number): OnculYeri | null => {
        const eski = hepsi.findIndex((y) => y.isEmriId === id);
        return sabitYer.get(id) ?? yerler[eski] ?? null;
      };
      // Akışlı adım ilk devir partisiyle başlar ve öncülünden önce bitemez: gerekirse kuyruğun kaynağında bu bitişe kadar uzar.
      // 1248 a: her emir içi öncül kendi türü ve deviriyle; en geç sınır geçerlidir.
      const yazimSiniri = (is: Is, kaynak: Kaynak, yeri: (id: number) => OnculYeri | null): { enErken: number; bitisSiniri: number } => {
        const onculler = icOnculler(b.isler, is);
        const l = onculler.flatMap((o) => {
          const a = yeri(o.is.id);
          return a ? [{ a, x: onculeGore(is, o) }] : [];
        });
        const fason = onculler.length === 0 ? 0 : (is.fasonBekleGun ?? 0) * GUN_DK;
        if (fason > 0) return { enErken: Math.max(0, ...l.map(({ a }) => a.bitis)) + fason, bitisSiniri: Number.NEGATIVE_INFINITY };
        const t = isTakvimi(b);
        let enErken = Number.NEGATIVE_INFINITY;
        let bitisSiniri = Number.NEGATIVE_INFINITY;
        for (const { a, x } of l) {
          enErken = Math.max(enErken, onculBaslangici(b, x, a));
          bitisSiniri = Math.max(bitisSiniri, enErkenBitis(x, a, t(kaynak, is.id), verimi(b)(kaynak)) ?? Number.NEGATIVE_INFINITY);
        }
        return { enErken, bitisSiniri };
      };
      // Fason dönüşünü motor bilir (firmanın çıkış günü, saati ve sınırı); motorsuz yazılan kişi kuyruğu ve payı önizlemedeki saatinden
      // önceye konmaz, konsaydı parça dönmeden başlardı.
      const fasonDonusu = ({ is, x }: (typeof kuyruklar)[number]['isler'][number]): number =>
        ((is.fasonBekleGun ?? 0) > 0 && x.onizleme !== undefined ? dk(b, new Date(x.onizleme.baslangic)) : Number.NEGATIVE_INFINITY);
      // 4821: motorun koyduğu makine işi de Kokpit'teki saatinde öncülünün sınırından önce kalıyorsa "itilen"dir. Bir dilimlik kayma söylenmez.
      const makineItilenleri = (motorYerleri: ReadonlyMap<number, OnculYeri>, yeri: (id: number) => OnculYeri | null): typeof itilen =>
        kuyruklar.flatMap(({ isler }) => isler).flatMap(({ is, x }) => {
          const y = x.parca ? undefined : motorYerleri.get(is.id);
          const onizleme = x.onizleme === undefined ? null : new Date(x.onizleme.baslangic);
          if (y === undefined || onizleme === null || !sinirdanOnce(dk(b, onizleme) + KAYMA_ESIGI_DK, yazimSiniri(is, y.kaynak, yeri).enErken)) return [];
          if (!sinirdanOnce(dk(b, onizleme) + KAYMA_ESIGI_DK, y.baslangic)) return [];
          return [{ emirNo: is.emirNo, opNo: is.opNo, parca: null, onizleme: onizleme.toISOString(), yeni: tarih(b, y.baslangic).toISOString() }];
        });
      const atlandi = (i: (typeof kuyruklar)[number]['isler'][number]) => !tasinacak.has(i.is.id) && !vardiyasizlar.has(i.is.id) && !sabitYer.has(i.is.id) && !(i.x.parca && idler.includes(i.is.id));
      // ADR 0018: sunucu motoru kayıtlıyken saatler ondandır ve Motor A önermez. Parça ve kişi kaynağı motorun cevabında yok: o istek
      // bugünkü yoldan gider (UYUM-BORCU).
      if (planMotoru !== null && parcaNolari.size === 0 && g.kuyruklar.every((q) => q.kaynak.tur === 'makine')) {
        atlanan += kuyruklar.reduce((t, k) => t + k.isler.filter(atlandi).length, 0);
        // 276 a: makinesi elle seçilmeyen iş rotasında olmayan makinenin kuyruğundaysa rotadaki makinenin kuyruğunun sonuna döner; elle
        // seçilen makine (rota dışı da olsa) kalır.
        const makinesi = (q: KuyrukYazGovdesi['kuyruklar'][number], i: (typeof kuyruklar)[number]['isler'][number]): number => {
          const rota = i.is.rotaKaynaklari;
          if (i.x.elleKaynak || rota.length === 0 || rota.some((k) => ayniKaynak(k, q.kaynak))) return q.kaynak.id;
          return rota.find((k) => k.tur === 'makine')?.id ?? q.kaynak.id;
        };
        const motorKuyrugu = new Map<number, { i: (typeof kuyruklar)[number]['isler'][number]; makineId: number }[]>(kuyruklar.map(({ q }) => [q.kaynak.id, []]));
        for (const { q, isler } of kuyruklar) {
          for (const i of isler.filter((x) => tasinacak.has(x.is.id))) {
            const makineId = makinesi(q, i);
            motorKuyrugu.set(makineId, [...(motorKuyrugu.get(makineId) ?? []), { i, makineId }]);
          }
        }
        for (const makineId of motorKuyrugu.keys()) if (!kuyruklar.some(({ q }) => q.kaynak.id === makineId)) await kaynakDenetle(db, b, { tur: 'makine', id: makineId });
        const m = await sunucuMotoru(db, b, id, [...motorKuyrugu].map(([makineId, l]) => ({
          makineId, isler: l.map(({ i }) => ({ isId: i.is.id, onizleme: i.x.onizleme ?? null })),
        })));
        // 168 b, 763: vardiyasız tezgâhtaki ya da malzeme bekleyen işin taslaktaki eski yeri kalkar; iş yerleşmemiş görünür. Kalkan iş de
        // defterdedir: canlı değişti kabulünde taslağın kaldırdığı iş canlıdan kalkar (B-2483-1).
        if (m.yerlesmez.size > 0) await s.yerlesimleriSil(db, id, [...m.yerlesmez]);
        idler.push(...m.yerlesmez);
        sureDenetle(b, [...m.yer].map(([isEmriId, y]) => ({ isEmriId, ...y })));
        for (const [makineId, l] of motorKuyrugu) {
          for (const { i } of l) {
            const y = m.yer.get(i.is.id);
            if (y === undefined) continue;
            yazilan += 1;
            await yerYaz(db, b, id, {
              isEmriId: i.is.id, kaynak: { tur: 'makine', id: makineId }, ...y, kilitli: false, dondurulmus: i.x.dondurulmus, elleSira: i.x.elle ? i.sira : null,
              elleIstasyonId: rotaIstasyonu(b, i.is), elleKaynak: i.x.elleKaynak,
            });
            idler.push(i.is.id);
          }
        }
        motorFarki = m.fark;
        const motorYerleri = new Map([...m.yer].map(([isId, y]) => [isId, { baslangic: dk(b, y.baslangic), bitis: dk(b, y.bitis), kaynak: { tur: 'makine' as const, id: m.makine.get(isId)! } }]));
        itilen.push(...makineItilenleri(motorYerleri, (x) => motorYerleri.get(x) ?? yazilmayanYer(x)));
        yerlesmeyen = m.yerlesmeyen.map((x) => { const i = b.isler.get(x.isId)!; return { emirNo: i.emirNo, opNo: i.opNo, ...nedenAlanlari(yazilacakNeden(b, x.isId, x.neden)) }; });
        const bekleyen = m.malzemeBekleyen.size > 0 ? `; ${String(m.malzemeBekleyen.size)} iş malzemesi ufukta karşılanmadığı için yerleşmedi` : '';
        const yersiz = m.yerlesmeyen.length > 0 ? `; ${m.yerlesmeyen.length} iş yerleşmedi` : '';
        motorNedenleri = motorunNedenleri(m);
        await yazilmayanlariOku();
        return kayit(`Reçete ve Rota kuyrukları sunucu motoruyla yazıldı (${g.kuyruklar.length} kaynak, ${yazilan} iş${bekleyen}${yersiz})`, idler);
      }
      // kesin: motorun son yazımda makine işlerine verdiği yer. Öncülü ya da kuyruktaki önceki işi bu turda kayan makine işi motorun
      // süresiyle ileri tahmin edilir (4821): kayma tek yazımda zincirin sonuna ulaşır, son yeri yine motor verir.
      const tur = (onceki: ReadonlyMap<number, OnculYeri>, kesin: ReadonlyMap<number, OnculYeri>) => {
        const yeniYer = new Map<number, OnculYeri>();
        const yerlesenParca = new Map<number, number>();
        const tamam = (id: number) => yeniYer.has(id) && (yerlesenParca.get(id) ?? 0) === (parcaNolari.get(id)?.length ?? 0);
        const onculSiniri = (is: Is, kaynak: Kaynak) => yazimSiniri(is, kaynak, (id) =>
          (tamam(id) ? yeniYer.get(id) : undefined) ?? onceki.get(id) ?? kesin.get(id) ?? yeniYer.get(id) ?? yazilmayanYer(id));
        const yerlesen: { i: (typeof kuyruklar)[number]['isler'][number]; q: (typeof kuyruklar)[number]['q']; yer: Aralik; itildi: boolean }[] = [];
        // 4300: sığmayan iş yazımı ilk işte durdurmaz; bütün sığmayanlar toplanır ve tek iletide döner (hiçbiri yazılmaz, işlem geri alınır).
        const sigmayan: { kaynak: Kaynak; isEmriId: number }[] = [];
        for (const { q, isler } of kuyruklar) {
          const dolu: Aralik[] = [
            ...isgal(plandakiler(b, yerler)).filter((y) => ayniKaynak(y.kaynak, q.kaynak) && !tasinacak.has(y.isEmriId) && !sabitYer.has(y.isEmriId)),
            ...[...sabitYer.values()].filter((y) => ayniKaynak(y.kaynak, q.kaynak)),
          ];
          // 3734: bölünmüş işin payı motorun önizlemesindeki saatinde yerleşir (Kokpit ile aynı malzeme hazır anı ve öncül sınırı); kuyruğun
          // öteki işleri onun etrafına dizilir. Önizleme yoksa ya da yerinde sabit bir işle çakışıyorsa pay bugünkü gibi kuyruktan dizilir.
          // 3793: önizlemedeki saati öncülün bu yazımdaki sınırından önceyse pay o saatte yazılmaz: öncülün arkasına (önizleme saatinden ve
          // sınırdan geç olanından) itilir ve cevapta "itildi" diye döner. Sınır sıra denetimininkiyle aynıdır; itilen pay canlıya almayı kapatmaz.
          const onizlemede = new Map<(typeof isler)[number], Aralik>();
          const itilecek = new Map<(typeof isler)[number], number>();
          // 3793 2a: kişi tezgâhındaki bölünmemiş iş de motorsuz yazılır; önizlemesi öncülün sınırından önceyse o da itilir.
          for (const i of isler) {
            if (!tasinacak.has(i.is.id) || (!i.x.parca && q.kaynak.tur === 'makine')) continue;
            const o = i.x.onizleme;
            const sinir = onculSiniri(i.is, q.kaynak).enErken;
            if (o !== undefined && sinirdanOnce(dk(b, new Date(o.baslangic)), sinir)) { itilecek.set(i, Math.max(sinir, dk(b, new Date(o.baslangic)))); continue; }
            if (!i.x.parca) continue;
            const y = onizlemeYeri(b, dolu, o);
            if (y !== null) { onizlemede.set(i, y); dolu.push(y); }
          }
          let enErken = dk(b, new Date(q.baslangic));
          const yerinde = [...dolu];
          const kayan: Aralik[] = [];
          for (const i of isler) {
            if (!tasinacak.has(i.is.id)) continue;
            const motorYeri = i.x.parca ? undefined : kesin.get(i.is.id);
            if (motorYeri !== undefined) {
              const { enErken: bas, bitisSiniri } = onculSiniri(i.is, q.kaynak);
              const oynar = sinirdanOnce(motorYeri.baslangic, bas) || kayan.some((y) => cakisirMi(y, motorYeri));
              const t = isTakvimi(b)(q.kaynak, i.is.id);
              // Tahmin sığmıyorsa karar motorundur (yerleşmeyen iş olur), yazım burada durmaz.
              const yer = (oynar ? uzayanBosluk([...yerinde, ...kayan], t, Math.max(bas, motorYeri.baslangic), kesisimDk(t, motorYeri.baslangic, motorYeri.bitis), bitisSiniri) : null) ?? motorYeri;
              if (oynar) kayan.push(yer);
              dolu.push(yer);
              yeniYer.set(i.is.id, { baslangic: yer.baslangic, bitis: yer.bitis, kaynak: q.kaynak });
              enErken = yer.bitis;
              yerlesen.push({ i, q, yer: { baslangic: yer.baslangic, bitis: yer.bitis }, itildi: false });
              continue;
            }
            const sure = sureOf(i, q.kaynak);
            if (sure === null) throw gecersiz(`${isMetni(b, i.is.id)} süresi bilinmiyor; rotada süreyi gir.`);
            // Parça öncülün son parçalarını işlemeyebilir: bitiş sınırı bölünmemiş işe konur.
            const sinir = onculSiniri(i.is, q.kaynak);
            const hazir = onizlemede.get(i);
            const itilen = itilecek.get(i);
            const yer = hazir ?? uzayanBosluk(dolu, isTakvimi(b)(q.kaynak, i.is.id), itilen ?? Math.max(enErken, sinir.enErken, fasonDonusu(i)), sure, i.x.parca ? Number.NEGATIVE_INFINITY : sinir.bitisSiniri);
            if (yer === null) { sigmayan.push({ kaynak: q.kaynak, isEmriId: i.is.id }); continue; }
            if (hazir === undefined) dolu.push(yer);
            const o = yeniYer.get(i.is.id);
            const parcalar = i.x.parca ? [...o?.parcalar ?? [], { baslangic: yer.baslangic, bitis: yer.bitis, kaynak: q.kaynak }] : undefined;
            yeniYer.set(i.is.id, {
              ...(o ? { ...o, baslangic: Math.min(o.baslangic, yer.baslangic), bitis: Math.max(o.bitis, yer.bitis) } : { baslangic: yer.baslangic, bitis: yer.bitis, kaynak: q.kaynak }),
              ...(parcalar ? { parcalar } : {}),
            });
            if (i.x.parca) yerlesenParca.set(i.is.id, (yerlesenParca.get(i.is.id) ?? 0) + 1);
            // İtilen pay saatine göre yerleşir, kuyruk sırasına göre değil: arkasındaki önizlemesiz işler onun bitişine kaymaz (3793 Risk N1).
            if (itilen === undefined) enErken = yer.bitis;
            yerlesen.push({ i, q, yer, itildi: itilen !== undefined });
          }
        }
        return { yeniYer, yerlesen, sigmayan };
      };
      // Parça ya da kişi kuyruğu varsa öncülün yeri başka kuyrukta sonradan belli olur: turlar yeri değişmeyene kadar yinelenir.
      const kisiKuyruklu = kuyruklar.some(({ q }) => q.kaynak.tur !== 'makine');
      // 4821: turların ve yazımların üst sınırı planın kendi zinciridir (emirdeki öncül ve aynı kuyrukta bir önceki iş): her tur zincirde en az
      // bir işi, her yazım en az bir motor -> motorsuz geçişi kesinleştirir.
      const zincir = (() => {
        const motorsuz = new Set(kuyruklar.flatMap(({ q, isler }) => isler.filter((i) => i.x.parca || q.kaynak.tur !== 'makine').map((i) => i.is.id)));
        const oncekiler = new Map<number, number[]>();
        for (const { isler } of kuyruklar) {
          const l = isler.filter((i) => tasinacak.has(i.is.id));
          for (const [n, i] of l.entries()) {
            const o = oncekiler.get(i.is.id) ?? icOnculler(b.isler, i.is).map((x) => x.is.id).filter((x) => tasinacak.has(x));
            oncekiler.set(i.is.id, n === 0 ? o : [...o, l[n - 1]!.is.id]);
          }
        }
        return { is: enUzunZincir(oncekiler, () => 1), gecis: enUzunZincir(oncekiler, (o, i) => (!motorsuz.has(o) && motorsuz.has(i) ? 1 : 0)) };
      })();
      const yakinsa = (kesin: ReadonlyMap<number, OnculYeri>) => {
        let r = tur(new Map(), kesin);
        for (let n = 0; n <= zincir.is && (parcaNolari.size > 0 || kisiKuyruklu); n += 1) {
          const yeni = tur(r.yeniYer, kesin);
          const ayni = [...yeni.yeniYer].every(([id, a]) => r.yeniYer.get(id)?.bitis === a.bitis && r.yeniYer.get(id)?.baslangic === a.baslangic);
          r = yeni;
          if (ayni) break;
        }
        // Ret yalnız oturan turda: ara turda öncülün yeri daha belli değildir.
        if (r.sigmayan.length > 0) throw sigmayanlarReddi(b, r.sigmayan);
        return r;
      };
      // Motorsuz yazılan işin (parça ve kişi kuyruğu) yeri: motor makine işlerini kaydırdıysa yeniden bakılır.
      const motorsuzYerler = (r: ReturnType<typeof tur>) => r.yerlesen.filter(({ i, q }) => i.x.parca || q.kaynak.tur !== 'makine')
        .map(({ i, yer }) => `${String(i.is.id)}|${String(i.x.parca?.no ?? 0)}|${String(yer.baslangic)}`).sort().join(';');
      atlanan += kuyruklar.reduce((t, k) => t + k.isler.filter(atlandi).length, 0);
      // Motor öncülü bu yazımda yazılı yerinden geç koyabilir (zaman bir dilim ilerledi, kuyruk yeniden dizildi). Çalışan bölünmüş işin
      // başlamamış payı öncülün yazılı yerine göre yerleşmişti: motor sonrası yerine göre yeniden bakılır, önce kalan pay arkasına itilir. Döngünün
      // içindedir: itilen payın ardılları da yeniden bakılır (4821). Pay oynadıysa true.
      const yazilanBas = yazilan;
      let itilenBas = itilen.length;
      const calisanPaylariIt = async (): Promise<boolean> => {
        let oynadi = false;
        if (calisanPaylari.size === 0) return oynadi;
        const son = await s.yerlesimler(db, id);
        const sonYerler = son.map((y) => yerOf(b, y));
        for (const [isId, paylar] of calisanPaylari) {
          const satir = son.find((y) => y.isEmriId === isId);
          if (satir?.parcalar === undefined || satir.parcalar === null) continue;
          const yeniParcalar: ParcaSatiri[] = [];
          const konan: (Aralik & { kaynak: Kaynak })[] = [];
          let degisti = false;
          for (const p of satir.parcalar) {
            const pay = paylar.find((x) => x.no === p.no && ayniKaynak(x.kaynak, p.kaynak));
            const sinir = pay === undefined ? null : onculSinirlari(b, isId, sonYerler, p.kaynak).enErken;
            if (pay === undefined || sinir === null || !sinirdanOnce(dk(b, p.baslangic), sinir)) { yeniParcalar.push(p); continue; }
            const dolu: Aralik[] = [
              ...isgal(plandakiler(b, sonYerler)).filter((y) => ayniKaynak(y.kaynak, p.kaynak) && y.isEmriId !== isId),
              ...konan.filter((y) => ayniKaynak(y.kaynak, p.kaynak)),
            ];
            const y = uzayanBosluk(dolu, isTakvimi(b)(p.kaynak, isId), sinir, pay.sure, Number.NEGATIVE_INFINITY);
            if (y === null) throw cakisma(`${kaynakMetni(b, p.kaynak)} için planlama ufkunda ${isMetni(b, isId)} parça ${String(p.no)} sığmıyor.`);
            konan.push({ ...y, kaynak: p.kaynak });
            yeniParcalar.push({ ...p, baslangic: tarih(b, y.baslangic), bitis: tarih(b, y.bitis) });
            degisti = true;
            const yeniAn = tarih(b, y.baslangic).toISOString();
            const is = b.isler.get(isId)!;
            const eski = itilen.find((x) => x.emirNo === is.emirNo && x.opNo === is.opNo && x.parca === p.no);
            if (eski !== undefined) eski.yeni = yeniAn;
            else itilen.splice(itilenBas++, 0, { emirNo: is.emirNo, opNo: is.opNo, parca: p.no, onizleme: new Date(pay.onizleme ?? p.baslangic).toISOString(), yeni: yeniAn });
          }
          if (!degisti) continue;
          const yeniSatir: YerlesimSatiri = {
            ...satir, baslangic: new Date(Math.min(...yeniParcalar.map((p) => p.baslangic.getTime()))),
            bitis: new Date(Math.max(...yeniParcalar.map((p) => p.bitis.getTime()))), parcalar: yeniParcalar,
          };
          await yerYaz(db, b, id, yeniSatir);
          yerler[hepsi.findIndex((y) => y.isEmriId === isId)] = yerOf(b, yeniSatir);
          oynadi = true;
        }
        return oynadi;
      };
      let sonuc = yakinsa(new Map());
      let kesin = new Map<number, OnculYeri>();
      // Son yazımda öncülünün sınırından önce kalan ilk motorsuz iş; makine işinin yeri motorun verdiğidir.
      const onculIhlali = ({ yeniYer, yerlesen }: ReturnType<typeof tur>): KuyrukYazCevabi['yakinsamadi'] | null => {
        const x = yerlesen.find(({ i, q, yer }) => {
          if ((!i.x.parca && q.kaynak.tur === 'makine') || hedefsizMi(i.is)) return false;
          const sinir = yazimSiniri(i.is, q.kaynak, (o) => kesin.get(o) ?? yeniYer.get(o) ?? yazilmayanYer(o));
          // Akışlı adım öncülünden önce de bitemez; parça öncülün son parçalarını işlemeyebilir, ona yalnız başlangıç sorulur.
          return sirayaAykiri(yer.baslangic, sinir.enErken) || (!i.x.parca && sirayaAykiri(yer.bitis, sinir.bitisSiniri));
        });
        return x === undefined ? null : { emirNo: x.i.is.emirNo, opNo: x.i.is.opNo, parca: x.i.x.parca?.no ?? null };
      };
      // Motordan sonra okunan satır yoksa bu turda yazılan satır kullanılır: motorun yerleştirdiği iş yazılmadan kalmasın (3803 N1).
      const sonYazim = new Map<number, Parameters<typeof s.yerlesimYaz>[2]>();
      // 3793 2a: motor makine işini (çalışan işin gerçek kalanı, sabit iş) kuyruk turundan geç koyabilir; motorsuz yazılan ardıl (kişi tezgâhı,
      // parça) o zaman öncülünden önce kalır. Motorun yerleriyle turlar yeniden koşar, değişen motorsuz iş yeniden yazılır ve motor onun etrafında
      // bir kez daha dizer. Üçüncü yazımdan sonra yalnız öncülünden önce kalan motorsuz iş varsa sürer (4821).
      for (let dongu = 0; ; dongu += 1) {
        yazilan = yazilanBas;
        itilen.length = itilenBas;
        const parcaYerleri = new Map<number, ParcaSatiri[]>();
        sureDenetle(b, sonuc.yerlesen.filter(({ i }) => !hedefsizMi(i.is)).map(({ i, yer }) => ({ isEmriId: i.is.id, ...yer })));
        for (const { i, q, yer, itildi } of sonuc.yerlesen) {
          const hedefsiz = hedefsizMi(i.is);
          if (!hedefsiz) yazilan += 1;
          if (itildi && !hedefsiz && i.x.onizleme && sinirdanOnce(dk(b, new Date(i.x.onizleme.baslangic)) + KAYMA_ESIGI_DK, yer.baslangic)) {
            itilen.push({ emirNo: i.is.emirNo, opNo: i.is.opNo, parca: i.x.parca?.no ?? null, onizleme: new Date(i.x.onizleme.baslangic).toISOString(), yeni: tarih(b, yer.baslangic).toISOString() });
          }
          if (i.x.parca) {
            parcaYerleri.set(i.is.id, [...(parcaYerleri.get(i.is.id) ?? []), {
              no: i.x.parca.no, adet: i.x.parca.adet, kaynak: q.kaynak, baslangic: tarih(b, yer.baslangic), bitis: tarih(b, yer.bitis),
              elleSira: i.x.elle ? i.sira : null, elleIstasyonId: rotaIstasyonu(b, i.is), elleKaynak: i.x.elleKaynak, ...(i.x.parca.motorBolmesi ? { motorBolmesi: true } : {}),
            }]);
            continue;
          }
          const satir = {
            isEmriId: i.is.id, kaynak: q.kaynak, baslangic: tarih(b, yer.baslangic), bitis: tarih(b, yer.bitis), kilitli: false, dondurulmus: i.x.dondurulmus, elleSira: i.x.elle ? i.sira : null, elleIstasyonId: rotaIstasyonu(b, i.is), elleKaynak: i.x.elleKaynak,
          };
          sonYazim.set(i.is.id, satir);
          idler.push(i.is.id);
          // 4730: hedefi 0 olan işin eski yeri de kalkar; sıfır süreli yer yazılmaz.
          if (hedefsiz) await s.yerlesimleriSil(db, id, [i.is.id]);
          else await yerYaz(db, b, id, satir);
        }
        // Bölünmüş işin ana satırı zarftır: ilk parçanın kaynağı, ilk başlangıç, son bitiş; iş düzeyinde elle sıra parçaların en küçüğü.
        for (const [isId, l] of parcaYerleri) {
          const parcalar = [...l].sort((x, y) => x.no - y.no);
          const elleler = parcalar.flatMap((p) => (p.elleSira === null ? [] : [p.elleSira]));
          await yerYaz(db, b, id, {
            isEmriId: isId, kaynak: parcalar[0]!.kaynak, baslangic: new Date(Math.min(...parcalar.map((p) => p.baslangic.getTime()))),
            bitis: new Date(Math.max(...parcalar.map((p) => p.bitis.getTime()))), kilitli: false,
            dondurulmus: kuyruklar.some((k) => k.isler.some((i) => i.is.id === isId && i.x.dondurulmus)),
            elleSira: elleler.length ? Math.min(...elleler) : null, elleIstasyonId: rotaIstasyonu(b, b.isler.get(isId)!), elleKaynak: false, parcalar,
          });
          idler.push(isId);
        }
        // 1408 (1409 a): bölünmüş iş ve kişi kuyruğu ekranın sırasıyla, motorsuz yazıldı. Makine kuyruğundaki öteki işler onların etrafında
        // sunucu motoruyla, yalnız makine kuyruklu istekteki gibi ekranın sırası korunarak yeniden dizilir.
        const motorKuyrugu = kuyruklar.filter(({ q }) => q.kaynak.tur === 'makine').map(({ q, isler }) => ({
          makineId: q.kaynak.id, isler: isler.filter((i) => tasinacak.has(i.is.id) && !i.x.parca).map((i) => ({ isId: i.is.id, onizleme: i.x.onizleme ?? null })),
        })).filter((q) => q.isler.length > 0);
        kesin = new Map();
        if (planMotoru !== null && motorKuyrugu.length > 0) {
          const m = await sunucuMotoru(db, await baglamKur(db, k, id, ortak), id, motorKuyrugu, { ortakGirdi });
          if (m.yerlesmez.size > 0) await s.yerlesimleriSil(db, id, [...m.yerlesmez]);
          idler.push(...m.yerlesmez);
          const yazili = new Map((await s.yerlesimler(db, id)).map((y) => [y.isEmriId, y]));
          for (const [isId, y] of m.yer) {
            const onceki = yazili.get(isId) ?? sonYazim.get(isId);
            if (onceki === undefined) throw cakisma(`${isMetni(b, isId)} motorun verdiği yere yazılamadı: taslakta satırı yok. Yeniden deneyin.`);
            await yerYaz(db, b, id, { ...onceki, baslangic: y.baslangic, bitis: y.bitis });
          }
          motorFarki = m.fark;
          motorNedenleri = motorunNedenleri(m);
          yerlesmeyen = m.yerlesmeyen.map((x) => { const i = b.isler.get(x.isId)!; return { emirNo: i.emirNo, opNo: i.opNo, ...nedenAlanlari(yazilacakNeden(b, x.isId, x.neden)) }; });
          for (const q of motorKuyrugu) {
            for (const { isId } of q.isler) {
              const y = m.yer.get(isId);
              if (y !== undefined) kesin.set(isId, { baslangic: dk(b, y.baslangic), bitis: dk(b, y.bitis), kaynak: { tur: 'makine', id: q.makineId } });
            }
          }
        }
        const payOynadi = await calisanPaylariIt();
        if (!payOynadi && (kesin.size === 0 || (parcaNolari.size === 0 && !kisiKuyruklu))) break;
        const yeni = yakinsa(kesin);
        if (!payOynadi && motorsuzYerler(yeni) === motorsuzYerler(sonuc)) break;
        if (dongu >= 2) {
          const kalan = onculIhlali(sonuc);
          if (!payOynadi && kalan === null) break;
          // Son yazım taslakta kalır, cevap takılan adımı söyler; plan onaya ve canlıya gitmez (3803 N2).
          if (dongu >= zincir.gecis + 2) { yakinsamadi = kalan ?? undefined; break; }
        }
        sonuc = yeni;
      }
      itilen.push(...makineItilenleri(kesin, (x) => kesin.get(x) ?? sonuc.yeniYer.get(x) ?? yazilmayanYer(x)));
      // Motora girmeyen (kişi kuyruğu) hedefsiz iş de nedeniyle döner; motorun döndürdüğü yinelenmez.
      const bildirilen = new Set((yerlesmeyen ?? []).map((x) => `${x.emirNo}|${String(x.opNo)}`));
      const hedefsizler = sonuc.yerlesen.map(({ i }) => i.is).filter((is) => hedefsizMi(is) && !bildirilen.has(`${is.emirNo}|${String(is.opNo)}`));
      if (hedefsizler.length > 0) yerlesmeyen = [...yerlesmeyen ?? [], ...hedefsizler.map((is) => ({ emirNo: is.emirNo, opNo: is.opNo, ...nedenAlanlari(hedefYok(is.hedefiSifirlayanOp)) }))];
      if (vardiyasizlar.size > 0) {
        yerlesmeyen = [...yerlesmeyen ?? [], ...[...vardiyasizlar].map(([isId, neden]) => { const i = b.isler.get(isId)!; return { emirNo: i.emirNo, opNo: i.opNo, ...nedenAlanlari(yazilacakNeden(b, isId, neden)) }; })];
        motorNedenleri = new Map([...motorNedenleri, ...vardiyasizlar]);
      }
      await yazilmayanlariOku();
      const yersiz = vardiyasizlar.size > 0 ? `; ${String(vardiyasizlar.size)} iş yerleşmedi` : '';
      return kayit(`Reçete ve Rota kuyrukları yazıldı (${g.kuyruklar.length} kaynak, ${yazilan} iş${yersiz})`, [...new Set(idler)]);
    }, ortak);
    taslak = { id, surum };
  }
  if (taslak === null) throw dogrulama('Yazılacak kuyruk yok.', 'kuyruklar');
  return { cevap: { taslak: taslak.id, canli: false, yazilan, atlanan, ...(motorFarki === undefined ? {} : { motorFarki }), ...(yerlesmeyen?.length ? { yerlesmeyen } : {}), ...(itilen.length > 0 ? { itilen } : {}), ...(yakinsamadi === undefined ? {} : { yakinsamadi }) }, ekMesai, cikmayan, yazilmayanlar };
}
// Vardiyası seçilmemiş kişinin kuyruğundaki işler ve bu yazımda onları bekleyen işler (emirdeki ardıllar, bağlı partiler), nedenleriyle.
function vardiyasizKisiIsleri(b: Baglam, isler: readonly { is: Is; kaynak: Kaynak }[]): Map<number, YerlesmemeNedeni> {
  const sonuc = new Map<number, YerlesmemeNedeni>();
  // Motorun ölçüsü. Kişinin kendi takvimi ölçü olamaz: vardiyası olan ama iş merkezi kapalı ya da istasyonu olmayan kişide de boştur.
  const vardiyasiOlan = vardiyasiOlanKisiler(b);
  for (const { is, kaynak } of isler) {
    if (kaynak.tur !== 'kisi' || vardiyasiOlan.has(kaynak.id)) continue;
    const h = kaynakHedefi(b, kaynak);
    sonuc.set(is.id, hedefsizMi(is) ? hedefYok(is.hedefiSifirlayanOp) : h === null ? NEDEN_OLCULEMEDI : kisiVardiyasiz(h));
  }
  if (sonuc.size === 0) return sonuc;
  const baglar = partiBaglariOf(b);
  for (let onceki = -1; onceki !== sonuc.size;) {
    onceki = sonuc.size;
    for (const { is } of isler) {
      if (sonuc.has(is.id)) continue;
      const once = icOnculler(b.isler, is).find((o) => sonuc.has(o.is.id));
      if (once !== undefined) sonuc.set(is.id, yerlesmeme('oncul', `Önceki adım (OP ${String(once.is.opNo)}) yerleşmedi.`));
      else if ((baglar.get(is.id) ?? []).some((o) => sonuc.has(o))) sonuc.set(is.id, BAGLI_PARTI);
    }
  }
  return sonuc;
}
type YazilmayanSatiri = NonNullable<CanliyaAlOnizlemesiCevabi['yazilmayanlar']>[number];
// 5525: yazımdan sonra taslakta yeri olmayan işler, kökleriyle. emirler: bu yazımın emirleri; iş merkezi kısıtlı kullanıcıya yalnız onlar
// söylenir, göremediği emirlerin işleri listeyi doldurmasın. cikan: planlamacının plandan çıkardığı işler.
function yazilmayanlarKur(b: Baglam, yerli: ReadonlySet<number>, motorNedenleri: ReadonlyMap<number, YerlesmemeNedeni>, emirler: ReadonlySet<number>, cikan: ReadonlySet<number>): YazilmayanSatiri[] {
  const motorunIsi = new Map([...b.isler.values()].map((i) => [`${i.emirNo}|${String(b.motorNo.get(i.id) ?? i.opNo)}`, i.id]));
  const baglar = partiBaglariOf(b);
  const nedenler = new Map<number, YerlesmemeNedeni>();
  const adimlar = new Map<number, YazilmayanAdim>();
  for (const i of b.isler.values()) {
    if (!planlanacak(i) || yerli.has(i.id)) continue;
    const motorun = motorNedenleri.get(i.id), onculAnahtari = motorun?.onculAnahtari;
    const plandaki = yersizNedeni(b, i, yerli);
    // Motorun kendi nedeni (malzeme, takvim, ufuk) plandakinden bilgilidir; beklediğini söylediyse zincir izlenir.
    const neden = cikan.has(i.id) ? PLANDAN_CIKTI : kendiNedeni(b, i) ?? (motorun !== undefined && !BEKLEME_KODLARI.has(motorun.kod) && motorun.kod !== 'bilinmiyor' ? motorun
      : plandaki.kod !== 'bilinmiyor' || i.durum === 'basladi' || !rotaAdimi(i) ? plandaki : motorun ?? PLANDA_YERSIZ);
    nedenler.set(i.id, neden);
    const onculleri = [...icOnculler(b.isler, i).map((o) => o.is.id), ...(baglar.get(i.id) ?? []), ...(onculAnahtari === undefined ? [] : [motorunIsi.get(onculAnahtari) ?? i.id])];
    // Bitişi bilinmeyen süren öncülün cümlesi eksiği zaten söyler; ardılı kendi satırındadır.
    adimlar.set(i.id, { id: i.id, emirId: i.uretimEmriId, opNo: i.opNo, bekledikleri: BEKLEME_KODLARI.has(neden.kod) ? onculleri.filter((o) => o !== i.id && surenEksigi(b, b.isler.get(o)!) === null) : [] });
  }
  const yazilmayan = [...adimlar.keys()].map((id) => b.isler.get(id)!).filter((i) => i.durum === 'planli' && (b.izinli.length === 0 || emirler.has(i.uretimEmriId)) && !cikan.has(i.id))
    .sort((x, y) => x.emirNo.localeCompare(y.emirNo, 'tr') || x.uretimEmriId - y.uretimEmriId || x.sira - y.sira);
  const emirNo = new Map(yazilmayan.map((i) => [i.uretimEmriId, i.emirNo]));
  return yazilmayanSatirlari(adimlar, yazilmayan.map((i) => i.id)).map((x) => {
    const kok = b.isler.get(x.kok)!, disarida = kok.uretimEmriId !== x.emirId;
    const merkez = kok.istasyonId == null ? null : b.nedenOlcusu.istasyonlar.get(kok.istasyonId)?.isMerkeziId ?? null;
    const gizli = disarida && b.izinli.length > 0 && (merkez === null || !b.izinli.includes(merkez));
    return {
      emirNo: emirNo.get(x.emirId)!, emirId: x.emirId, kokOp: gizli ? null : kok.opNo, isEmriId: gizli ? null : kok.id, kokTur: gizli ? null : kok.tur ?? 'rota',
      ...(disarida && !gizli ? { kokEmirNo: kok.emirNo } : {}), ...nedenAlanlari(gizli ? YETKI_DISI : gorunurNeden(b, nedenler.get(kok.id)!)), bekleyenOplar: x.bekleyenOplar,
    };
  });
}
const BEKLEME_KODLARI: ReadonlySet<YerlesmemeNedeni['kod']> = new Set(['oncul', 'bagli-parti']);

// 3734-2: çalışan bölünmüş işte yerinde kalan payların kaynakları: terminalin çalıştırdığı kaynak (yoksa iş emrinin kaynağı) ve sayımı olan
// paylar. Hangi payın sayıldığı bilinmeden (pay ilerlemesi çözücüsü bağlı değil ya da çalışan kaynak yok) iş haritaya girmez, A4 gibi yerinde kalır.
async function kalanPayKaynaklari(db: Db, b: Baglam, isEmriIdleri: readonly number[]): Promise<Map<number, Kaynak[]>> {
  const sonuc = new Map<number, Kaynak[]>();
  if (isEmriIdleri.length === 0 || payIlerlemesiCozucusu === null) return sonuc;
  const sayim = await payIlerlemesiCozucusu(db, isEmriIdleri);
  for (const id of isEmriIdleri) {
    const is = b.isler.get(id);
    const calisan = b.fiili.get(id) ?? is?.kaynak ?? null;
    if (calisan === null) continue;
    const sayili = (sayim.get(id) ?? []).filter((p) => p.sayilan > 0).map((p): Kaynak => (p.kisiId !== null ? { tur: 'kisi', id: p.kisiId } : { tur: 'makine', id: p.makineId! }));
    sonuc.set(id, [calisan, ...sayili]);
  }
  return sonuc;
}

const calisanBolmeleri = (db: Db, b: Baglam, taslak: readonly YerlesimSatiri[]) =>
  kalanPayKaynaklari(db, b, taslak.filter((y) => bolunmus(y) && b.isler.get(y.isEmriId)?.durum === 'basladi').map((y) => y.isEmriId));

// 3734: önizlemedeki aralık plan ekseninde; boşsa ya da kaynakta yerinde kalan bir işle çakışıyorsa null.
function onizlemeYeri(b: Baglam, dolu: readonly Aralik[], o: { baslangic: string; bitis: string } | null | undefined): Aralik | null {
  if (!o) return null;
  const baslangic = dk(b, new Date(o.baslangic)), bitis = dk(b, new Date(o.bitis));
  if (!(bitis > baslangic) || dolu.some((d) => ustUsteBinerMi(d, { baslangic, bitis }))) return null;
  return { baslangic, bitis };
}

// Parti kolu (B7): kolun bölünme adımı üstün önceki adımını, üstün birleşme adımı kolun son adımını bekler. Kol birleşme adımını taşımaz.
const baglarBellegi = new WeakMap<Baglam, Map<number, number[]>>();
const partiBaglariOf = (b: Baglam): Map<number, number[]> => {
  if (!baglarBellegi.has(b)) baglarBellegi.set(b, partiBaglari([...b.isler.values()]));
  return baglarBellegi.get(b)!;
};
function partiBaglari(isler: readonly Is[]): Map<number, number[]> {
  const bagli = new Map<number, number[]>();
  const ekle = (id: number, oncul: Is | undefined) => { if (oncul) bagli.set(id, [...(bagli.get(id) ?? []), oncul.id]); };
  const emri = (id: number) => isler.filter((i) => i.uretimEmriId === id).sort((a, b) => a.sira - b.sira);
  for (const kol of new Set(isler.filter((i) => i.ustEmirId != null).map((i) => i.uretimEmriId))) {
    const k = emri(kol);
    const ust = emri(k[0]!.ustEmirId!);
    // Kolun sırası ek adımla yeniden numaralanır; üstün sırası değişmez. Üstün önceki adımı bitmeden kolun ilk adımı başlamadığından
    // o adım listede varsa kolun listedeki ilk adımı da başlamamıştır.
    const bolunme = k[0]!.bolunmeSira ?? 0;
    ekle(k[0]!.id, ust.filter((i) => i.sira < bolunme).at(-1));
    const birlesme = ust.find((i) => (i.tur ?? 'rota') === 'rota' && i.opNo === k[0]!.birlesmeOpNo);
    if (birlesme) ekle(birlesme.id, k.at(-1));
  }
  return bagli;
}

// Motor girdisi: sabitler (kilitli, dondurulmuş, başlamış, bitmiş ya da kullanıcının kapsamı dışındaki kaynakta) yerinde kalır. Rotada
// süresi olmayan, süresi elle girilerek yerleştirilmiş iş de yerinde kalır: motor süresini bilmez, öneride plandan düşerdi.
// 815 (699/3 a): motor emrin kendi önceliğinin sınıfını sıralar (oncelikSinifi); bedel bandı sıraya girmez.
function motorGirdisi(b: Baglam, satirListesi: readonly YerlesimSatiri[], korunan: ReadonlySet<number> = new Set()) {
  const yerler = satirListesi.map((y) => yerOf(b, y));
  const satirlar = new Map(satirListesi.map((y) => [y.isEmriId, y]));
  const sabitler: Sabit[] = [];
  const serbest = new Set<number>();
  const elle = new Map<number, number>();
  const elleKaynak = new Map<number, Kaynak>();
  const parcalar = new Map<number, NonNullable<MotorIsi['parcalar']>>();
  const bekleyen = (id: number) => { const is = b.isler.get(id); return is !== undefined && is.durum === 'planli' && b.bekleyenEmirler.has(is.uretimEmriId); };
  // 3050 a: yeri geçmişte kalmış başlamamış bekleyen adım sabit sayılmaz (sabitler yolu onu çalışıyor sayardı); yerleşmez.
  const bekleyenYersiz = new Set([...b.isler.values()].filter((i) => bekleyen(i.id)).map((i) => i.id));
  for (const y of yerler) {
    const is = b.isler.get(y.isEmriId);
    if (!is) continue;
    if (bekleyen(y.isEmriId)) {
      if (y.baslangic < 0) continue;
      bekleyenYersiz.delete(y.isEmriId);
      for (const x of isgal([y])) sabitler.push({ ...x, uretimEmriId: is.uretimEmriId, sira: is.sira });
      continue;
    }
    const k = b.kaynaklar.get(kaynakAnahtari(y.kaynak)) ?? null;
    if (y.elleSira !== null && !istasyonDegisti(b, y)) elle.set(y.isEmriId, y.elleSira);
    // Elle seçilen makine tutulur; rota dışındaysa uyarıyla (308 b). Adımın rota istasyonu sonradan değişince ya da makine kapanınca motor
    // yeniden seçer.
    const tutulur = (kk: Kaynak) => { const v = b.kaynaklar.get(kaynakAnahtari(kk)); return !!v?.aktif && izinliMi(b, v) && istasyonDegisti(b, y) === null; };
    if (y.elleKaynak && tutulur(y.kaynak)) elleKaynak.set(y.isEmriId, y.kaynak);
    const parcaKaynagiDisarida = (y.parcalar ?? []).some((p) => !izinliMi(b, b.kaynaklar.get(kaynakAnahtari(p.kaynak)) ?? null));
    if (y.kilitli || y.dondurulmus || korunan.has(y.isEmriId) || is.durum !== 'planli' || is.sureDk === null || !izinliMi(b, k) || parcaKaynagiDisarida || (k !== null && !k.aktif && is.durum !== 'planli')) {
      for (const x of isgal([y])) sabitler.push({ ...x, uretimEmriId: is.uretimEmriId, sira: is.sira });
    } else {
      serbest.add(y.isEmriId);
      // 1985 a: motorun kendi bölmesi motora bölünmemiş iş olarak gider; motor onu yeniden böler ya da bütün dizer.
      const sp = (satirlar.get(y.isEmriId)?.parcalar ?? []).filter((p) => !p.motorBolmesi);
      if (sp.length) parcalar.set(y.isEmriId, uzlasikParcalar(is, sp).map((p) => ({ no: p.no, sureDk: parcaSuresi(is, p.adet), kaynak: p.elleKaynak && tutulur(p.kaynak) ? p.kaynak : null })));
    }
  }
  // 482 a: plan satırı olmayan çalışan iş de sabittir (terminalin makinesinde, gerçekleşen süresiyle): motor onu görmezse ardılı (fason
  // beklemesi dahil) şimdiden başlar ve makine boş sayılır.
  for (const [id, g] of b.gercek) {
    const is = b.isler.get(id);
    const kaynak = b.fiili.get(id) ?? is?.kaynak ?? null;
    if (!is || satirlar.has(id) || kaynak === null || !izinliMi(b, b.kaynaklar.get(kaynakAnahtari(kaynak)) ?? null)) continue;
    const a = calisanAraligi(b, id, kaynak, g.baslangic ?? 0);
    if (a) sabitler.push({ isEmriId: id, kaynak, ...a, uretimEmriId: is.uretimEmriId, sira: is.sira });
  }
  const sabitIdler = new Set(sabitler.map((x) => x.isEmriId));
  const uygun = (kk: Kaynak) => { const v = b.kaynaklar.get(kaynakAnahtari(kk)); return !!v && v.aktif && izinliMi(b, v); };
  const bagli = partiBaglari([...b.isler.values()]);
  const isler: MotorIsi[] = [...b.isler.values()].filter((i) => i.durum === 'planli' && !sabitIdler.has(i.id) && !bekleyenYersiz.has(i.id)).map((i) => ({
    bagli: bagli.get(i.id) ?? [], id: i.id, uretimEmriId: i.uretimEmriId, sira: i.sira, teslimDk: teslimDk(b, i.teslim), sureDk: i.sureDk, ayarDk: i.ayarDk,
    ...(elleKaynak.has(i.id) ? { kaynak: elleKaynak.get(i.id)!, adaylar: [] } : { kaynak: i.kaynak && uygun(i.kaynak) ? i.kaynak : null, adaylar: i.rotaKaynaklari.filter(uygun) }), bagimlilik: i.bagimlilik, devirDk: i.devirDk, devirAyarDk: i.devirAyarDk,
    devirSonDk: i.devirSonDk, oncelik: oncelikSinifi(i.oncelik), acilmaDk: dk(b, new Date(i.acilma)), emirBaslangicDk: i.baslangic ? (tesisGunBasi(i.baslangic) - b.simdi) / DK : null, elleSira: elle.get(i.id) ?? null,
    fasonBekleDk: (i.fasonBekleGun ?? 0) * GUN_DK, ...(i.motorOnculleri ? { onculler: i.motorOnculleri } : {}),
    ...(parcalar.has(i.id) ? { parcalar: parcalar.get(i.id)! }
      : b.yersiz.has(i.id) ? { parcalar: uzlasikParcalar(i, b.yersiz.get(i.id)!).map((p) => ({ no: p.no, sureDk: parcaSuresi(i, p.adet), kaynak: null })) } : {}),
  }));
  return { sabitler, serbest, isler, bekleyenYersiz };
}

// Parça başına sabitler iş başına yere toplanır (bölünmüş sabitte zarf ve parçalar).
function sabitYerleri(sabitler: readonly Sabit[]): Yerlesim[] {
  const h = new Map<number, Sabit[]>();
  for (const x of sabitler) h.set(x.isEmriId, [...(h.get(x.isEmriId) ?? []), x]);
  return [...h.values()].map((l) => (l.length === 1 ? l[0]! : {
    isEmriId: l[0]!.isEmriId, kaynak: l[0]!.kaynak, baslangic: Math.min(...l.map((x) => x.baslangic)), bitis: Math.max(...l.map((x) => x.bitis)),
    parcalar: l.map((x, n) => ({ no: n + 1, kaynak: x.kaynak, baslangic: x.baslangic, bitis: x.bitis })),
  }));
}

// 1408 (ADR 0018, 1381 a): motor önerisi sunucu motorunun 'yeni' kipindendir; eski TypeScript motoru kalktı. Sabit ve serbest ayrımı
// motorGirdisi'nindir. Motor bölünmüş işi dizmez, elle sırayı bilmez (1409 a): bu işlerin yeri varsa yerinde kalır (motora sabit gider;
// cevapta yerinde'dir, parçalarıyla), yoksa yerleşmez. 1888 b: kişiye yerleşen iş (rotada kişi, makinesiz istasyonun kişileri) kişinin el
// tezgâhında dizilir; makine adayı olan iş makinede kalır. Sıranın kuralı ve ağırlıkları motor ayarındandır (plan ayarının kuralı motora girmez).
const BOLUNMUS_IS = yerlesmeme('bolunmus', 'Bölünmüş iş motorla dizilmez; parçalarını planda elle yerleştirin.');
const ELLE_SIRALI_IS = yerlesmeme('elle-sirali', 'Elle sıralı iş motorla dizilmez; planda elle yerleştirin.');
const motorunNedenleri = (m: Awaited<ReturnType<typeof sunucuMotoru>>): Map<number, YerlesmemeNedeni> =>
  new Map([...m.yerlesmeyen.map((x) => [x.isId, x.neden] as const), ...[...m.malzemeBekleyen].map((id) => [id, MALZEME_BEKLER] as const)]);
const MALZEME_BEKLER = yerlesmeme('malzeme', 'Malzemesi planlama ufkunda karşılanmıyor.');
const kaynakHedefi = (b: Baglam, k: Kaynak): PlanlanamamaHedefi | null => {
  const v = b.kaynaklar.get(kaynakAnahtari(k));
  return hedef(k.tur, k.id, v?.ad ?? null);
};
// B-2482-11: kaynağı ve yeri olmayan ek adımın (rework, tamir, ek) adayları, adımın istasyonunun, yoksa operasyon tipinin varsayılan
// istasyonunun aktif makineleridir (motorun tezgâh listesindekiler; insanlı istasyon ve fason aday vermez). Süresi okunmayan adım aday almaz;
// kaynağı seçilmiş adım da almaz: seçim kullanılamıyorsa iş başka tezgâha kaydırılmaz, nedeniyle bekler.
const kaynaksizMi = (i: Is): boolean => i.kaynak === null && i.rotaKaynaklari.length === 0;
function ekAdimAdaylari(b: Baglam, i: Is): number[] {
  return kaynaksizMi(i) && ekAdimSuresiVar(i) ? ekAdimMakineleri(b, i).filter((k) => izinliMi(b, b.kaynaklar.get(kaynakAnahtari(k)) ?? null)).map((k) => k.id) : [];
}
function ekAdimSuresiVar(i: Is): boolean {
  const sayi = (x: string | null) => x !== null && x.trim() !== '' && Number.isFinite(Number(x));
  return (i.ayarSuresiDk === null || sayi(i.ayarSuresiDk)) && sayi(i.birimSureDk);
}
function ekAdimMakineleri(b: Baglam, i: Is): Kaynak[] {
  const istasyonId = i.istasyonId ?? (i.operasyonTipiId === undefined ? null : b.nedenOlcusu.tipIstasyonu.get(i.operasyonTipiId) ?? null);
  return istasyonId === null ? [] : (b.istasyonMakineleri.get(istasyonId) ?? []).filter((k) => k.tur === 'makine' && b.kaynaklar.get(kaynakAnahtari(k))?.aktif === true);
}
// 4931: bugün ya da ileri bir dönemde vardiyası olan kişiler; vardiyası sonra başlayan kişiye de o günden sonra iş verilebilir.
const vardiyasiOlanKisiler = (b: Baglam): Set<number> => new Set(b.nedenOlcusu.duzenler.flatMap((d) => [...d.kisi.keys()]));
async function motorOner(db: Db, b: Baglam, satirlar: readonly YerlesimSatiri[], korunanYerler: readonly PlanYeri[] = []) {
  const { sabitler, isler, bekleyenYersiz } = motorGirdisi(b, satirlar, new Set(korunanYerler.map((p) => p.isEmriId)));
  const yerli = new Map(satirlar.map((y) => [y.isEmriId, y]));
  const yerlesmeyen: { isEmriId: number; neden: YerlesmemeNedeni }[] = [...bekleyenYersiz].map((isEmriId) => ({ isEmriId, neden: EMIR_BEKLEMEDE }));
  const yerinde: Yerlesim[] = [];
  const kuyruk = new Map<number, MotorKuyrugu['isler']>();
  const kisiKuyrugu = new Map<number, KisiKuyrugu['isler']>();
  const kisiAdaylari = new Map<number, number[]>();
  // 1959 a (1969): vardiyalı kişi, kişi vardiyası tanımlı olandır (planlama atölyesiyle aynı tanım, girdi.betik). Takvim ölçütü olamaz:
  // kişinin takvimi ataması yoksa iş merkezine bağlanamaz ve boş döner, yalnız yetkinliği olan kişi (1954 a) hep vardiyasız görünürdü.
  const vardiyasiOlan = vardiyasiOlanKisiler(b);
  const ekAdayli = new Map<number, number[]>();
  // B-2482-33: 2685 öncesi kayıtta insanlı istasyonun makinesi adımda seçili kalabilir; motor o makineye istasyonun vardiyalı yetkin
  // kişisini ister. Kişi yoksa iş motora gitmez, istasyon adımının iletisiyle yerleşmez.
  const insanli = new Set([...b.nedenOlcusu.istasyonlar].filter(([, x]) => x.insanli).map(([id]) => id));
  const insanliMakineNedeni = (makineId: number): YerlesmemeNedeni | null => {
    const m = b.kaynaklar.get(kaynakAnahtari({ tur: 'makine', id: makineId }));
    const ist = m?.istasyon;
    if (ist == null || !insanli.has(ist.id)) return null;
    const yetkin = (b.istasyonMakineleri.get(ist.id) ?? []).filter((k) => k.tur === 'kisi').map((k) => k.id);
    if (yetkin.some((id) => vardiyasiOlan.has(id))) return null;
    const istasyon = hedef('istasyon', ist.id, ist.ad);
    return istasyon === null ? NEDEN_OLCULEMEDI : insanliMakine({ tur: 'makine', id: makineId, ad: m?.ad ?? `#${String(makineId)}` }, istasyon, yetkin.length > 0);
  };
  for (const i of isler) {
    const y = yerli.get(i.id);
    const makinesi = (k: Kaynak | null | undefined) => (k?.tur === 'makine' && (i.adaylar.length === 0 || i.adaylar.some((a) => ayniKaynak(a, k))) ? k.id : null);
    const makineId = makinesi(i.kaynak) ?? makinesi(y?.kaynak) ?? i.adaylar.find((a) => a.tur === 'makine')?.id ?? null;
    const kisisi = (k: Kaynak | null | undefined) => (k?.tur === 'kisi' && (i.adaylar.length === 0 || i.adaylar.some((a) => ayniKaynak(a, k))) ? k.id : null);
    const adayKisiler = i.adaylar.filter((a) => a.tur === 'kisi').map((a) => a.id);
    // 1891 B a: insanlı istasyon yetkin ve vardiyası olan kişilerin havuzudur; iş bu kişilerin el tezgâhlarına aday olur, motor birini seçer.
    // Terminal insanlı istasyonda aynı anda birden çok el işi açar (1891 teyit-2 a), paralel dizilen işler başlatılabilir.
    const istasyonIsi = i.kaynak === null || i.kaynak.tur !== 'kisi';
    const vardiyalilar = adayKisiler.filter((id) => vardiyasiOlan.has(id));
    // 1959 a: vardiyası olmayan kişi aday değildir (yedek aday da değil); hiçbiri vardiyalı değilse iş nedeniyle yerleşmez. 5600: adımda
    // adıyla seçilmiş kişi de böyledir; plan ona yer yazamaz, motor önerseydi ardılı da olmayan bir bitişe dizilirdi.
    const vardiyali = (id: number | null) => (id !== null && vardiyasiOlan.has(id) ? id : null);
    const kisiId = makineId !== null ? null : istasyonIsi ? vardiyalilar[0] ?? null : vardiyali(kisisi(i.kaynak)) ?? vardiyali(kisisi(y?.kaynak)) ?? vardiyalilar[0] ?? null;
    const ekAdim = (b.isler.get(i.id)?.tur ?? 'rota') !== 'rota';
    if (ekAdim && !y && makineId === null && kisiId === null && !i.parcalar?.length && i.elleSira == null) {
      const is = b.isler.get(i.id)!, l = ekAdimAdaylari(b, is);
      if (l.length > 0) ekAdayli.set(i.id, l); else yerlesmeyen.push({ isEmriId: i.id, neden: ekAdimNedeni(b, is) ?? ekAdimEksigi(b, is) });
      continue;
    }
    if (i.parcalar?.length || i.elleSira != null || (makineId === null && kisiId === null)) {
      if (y) { const { isEmriId, kaynak, baslangic, bitis, parcalar } = yerOf(b, y); yerinde.push({ isEmriId, kaynak, baslangic, bitis, ...(parcalar ? { parcalar } : {}) }); } else {
        const is = b.isler.get(i.id)!;
        // Aday yalnız görünmeyen kaynaktaysa ya da kısıtlı kullanıcıya hiç kaynak kalmadıysa motor işi görmez.
        const neden = i.parcalar?.length ? BOLUNMUS_IS : i.elleSira != null ? ELLE_SIRALI_IS : kendiNedeni(b, is) ?? (b.izinli.length > 0 ? YETKI_DISI : NEDEN_OLCULEMEDI);
        yerlesmeyen.push({ isEmriId: i.id, neden });
      }
      continue;
    }
    if (kisiId !== null) {
      kisiKuyrugu.set(kisiId, [...(kisiKuyrugu.get(kisiId) ?? []), { isId: i.id }]);
      if (vardiyalilar.length > 0) kisiAdaylari.set(i.id, [...new Set([kisiId, ...vardiyalilar])]);
      continue;
    }
    const insanliNeden = insanliMakineNedeni(makineId!);
    if (insanliNeden !== null) { yerlesmeyen.push({ isEmriId: i.id, neden: insanliNeden }); continue; }
    kuyruk.set(makineId!, [...(kuyruk.get(makineId!) ?? []), { isId: i.id, onizleme: null }]);
  }
  if (planMotoru === null && (kuyruk.size > 0 || kisiKuyrugu.size > 0)) throw cakisma('Plan motoru kayıtlı değil; plan önerilemez.');
  const m = await sunucuMotoru(db, b, b.hedef, [...kuyruk].map(([makineId, l]) => ({ makineId, isler: l })), {
    kip: 'yeni', benzetim: benzetimi(b), ekSabitler: dortSaatKapamalari(b, yerli, korunanYerler),
    kisiKuyruklari: [...kisiKuyrugu].map(([kisiId, l]) => ({ kisiId, isler: l })), kisiAdaylari, ekAdaylari: ekAdayli, disla: bekleyenYersiz,
  });
  const nedeni = new Map(m.yerlesmeyen.map((x) => [x.isId, x.neden]));
  for (const id of ekAdayli.keys()) if (!m.yer.has(id) && !m.yerlesmez.has(id)) yerlesmeyen.push({ isEmriId: id, neden: NEDEN_OLCULEMEDI });
  const yerlesimler: Yerlesim[] = [...m.yer].map(([id, y]) => ({
    isEmriId: id, kaynak: m.kisi.has(id) ? { tur: 'kisi', id: m.kisi.get(id)! } : { tur: 'makine', id: m.makine.get(id)! }, baslangic: dk(b, y.baslangic), bitis: dk(b, y.bitis),
    ...(m.parca.has(id) ? { parcalar: m.parca.get(id)!.map((p) => ({ no: p.no, kaynak: p.kaynak, baslangic: dk(b, p.baslangic), bitis: dk(b, p.bitis) })) } : {}),
  }));
  // 1952 iş 2b: motorun böldüğü adımın pay adetleri (iş -> pay no -> adet).
  const motorParcaAdetleri = new Map([...m.parca].map(([id, l]) => [id, new Map(l.map((p) => [p.no, p.adet]))]));
  const kuyrukKisisi = new Map([...kisiKuyrugu].flatMap(([kisiId, l]) => l.map((x) => [x.isId, kisiId] as const)));
  const kuyrukMakinesi = new Map([...kuyruk].flatMap(([makineId, l]) => l.map((x) => [x.isId, makineId] as const)));
  for (const id of m.yerlesmez) {
    const kisiId = kuyrukKisisi.get(id), makineId = kuyrukMakinesi.get(id), is = b.isler.get(id);
    const k: Kaynak | null = kisiId !== undefined ? { tur: 'kisi', id: kisiId } : makineId !== undefined ? { tur: 'makine', id: makineId } : is?.kaynak ?? null;
    const takvimsiz = k !== null && (b.takvimler.get(kaynakAnahtari(k)) ?? null) === null;
    const h = k === null ? null : kaynakHedefi(b, k);
    // İş kuyruğa ana yerindeki tezgâhla girer; alternatifi çalışsa da motor onu o tezgâhta bekletir: neden ana yerinkidir. Vardiyası olan ama
    // iş merkezinde açık olmayan kişinin takvimi vardır, eksik yine vardiyadır.
    const yerNedeni = () => (is === undefined ? null : adimKendiNedeni(nedenSecenekleri(b, is).slice(0, 1)))
      ?? (h === null || !takvimsiz ? NEDEN_OLCULEMEDI : h.tur === 'kisi' ? kisiVardiyasiz(h) : tezgahTakvimsiz([h]));
    yerlesmeyen.push({ isEmriId: id, neden: nedeni.get(id) ?? (m.malzemeBekleyen.has(id) ? MALZEME_BEKLER : yerNedeni()) });
  }
  const yeniden = [...kuyrukKisisi.keys(), ...[...kuyruk.values()].flatMap((l) => l.map((x) => x.isId)), ...ekAdayli.keys()];
  return { sabitler, yerinde, yerlesimler, yerlesmeyen: yerlesmeyen.map((x) => ({ ...x, neden: yazilacakNeden(b, x.isEmriId, x.neden) })), yeniden, motorParcaAdetleri };
}

// 248 a: korunan işin önüne iş konmaz. Motor sabit işin önündeki boşluğu doldurduğu için makine şimdiden korunan işlerin başına dek
// (aradaki boşluklar dahil) kapalı verilir; korunan iş kendi yerinde sabittir.
function dortSaatKapamalari(b: Baglam, yerli: ReadonlyMap<number, YerlesimSatiri>, korunan: readonly PlanYeri[]): PlanMotoruIstegi['sabitler'] {
  const makineleri = new Map<number, PlanYeri[]>();
  for (const p of korunan) if (p.kaynak.tur === 'makine') makineleri.set(p.kaynak.id, [...(makineleri.get(p.kaynak.id) ?? []), p]);
  return [...makineleri].flatMap(([makineId, l]) => {
    const kapama: PlanMotoruIstegi['sabitler'] = [];
    let imlec = 0;
    for (const p of [...l].sort((x, y) => x.baslangic - y.baslangic)) {
      if (p.baslangic > imlec) kapama.push({ anahtar: `dort-saat|${String(p.isEmriId)}`, makineId, baslangic: tarih(b, imlec).toISOString(), bitis: tarih(b, p.baslangic).toISOString() });
      const y = yerli.get(p.isEmriId);
      imlec = Math.max(imlec, p.baslangic, y ? dk(b, y.bitis) : p.baslangic);
    }
    return kapama;
  });
}

// Taslağın denemeleri (P6) sunucu motorunun girdisine: baglamKur onları Baglam'a uyguladı, motor girdisini kendisi kurduğu için ayrıca verilir.
// Sanal emir (acil sipariş denemesi, önizlenen emir) eksi kimlikli emirdir; motor onu ürünün yürürlükteki rotasıyla dizer.
function benzetimi(b: Baglam): PlanBenzetimi {
  const emirNo = (id: unknown) => [...b.isler.values()].find((i) => i.uretimEmriId === Number(id))?.emirNo;
  const emirDegisiklikleri: NonNullable<PlanBenzetimi['emirDegisiklikleri']> = [];
  const kapaliMakineler: number[] = [];
  const kapaliGunler: string[] = [];
  for (const d of b.defter.filter((x) => BENZETIM.has(x.tur))) {
    const v = (d.veri ?? {}) as Record<string, unknown>;
    const no = emirNo(v['emirId']);
    if (d.tur === 'oncelik' && no !== undefined) emirDegisiklikleri.push({ emirNo: no, oncelik: Number(v['oncelik']) });
    if (d.tur === 'teslim' && no !== undefined) emirDegisiklikleri.push({ emirNo: no, teslim: String(v['teslim']) });
    if (d.tur === 'makine_ariza') kapaliMakineler.push(Number(v['makineId']));
    if (d.tur === 'gun_kapat') kapaliGunler.push(String(v['tarih']));
  }
  const sanal = new Map<number, Is>();
  for (const i of b.isler.values()) if (i.uretimEmriId < 0 && !sanal.has(i.uretimEmriId)) sanal.set(i.uretimEmriId, i);
  // Adım adedi emir adedinden farklıysa (dal çarpanı, 1257 a) motor onu adımın adedi olarak alır; anahtar OP no.
  const adimAdetleri = (uretimEmriId: number) => Object.fromEntries([...b.isler.values()]
    .filter((i) => i.uretimEmriId === uretimEmriId && i.adimAdedi !== undefined && i.adimAdedi !== i.adet).map((i) => [String(i.opNo), i.adimAdedi!]));
  const sanalEmirler = [...sanal.values()].map((i) => ({
    no: i.emirNo, malzemeId: i.malzemeNo, adet: i.adet, baslangic: i.baslangic, teslim: i.teslim, oncelik: i.oncelik, adimAdetleri: adimAdetleri(i.uretimEmriId),
  }));
  return {
    ...(sanalEmirler.length > 0 ? { sanalEmirler } : {}), ...(emirDegisiklikleri.length > 0 ? { emirDegisiklikleri } : {}),
    ...(kapaliMakineler.length > 0 ? { kapaliMakineler } : {}), ...(kapaliGunler.length > 0 ? { kapaliGunler } : {}),
  };
}

// 248 a: 4 saat içindeki korunan işler motor önerisinde sabittir; motor onları yerinden oynatıp öneriyi reddettirmez.
async function onerUygula(db: Db, b: Baglam, id: number): Promise<number[]> {
  const satirlar = await s.yerlesimler(db, id);
  const korunan = korunanIsler(await canliPlanYerleri(db, b), planliMi(b), calisirMi(b));
  const sonuc = await motorOner(db, b, satirlar, korunan);
  // Elle sıra istasyonuyla birlikte kalır: istasyonu değişmiş adımın elle sırası motorda sayılmaz, uyarısı planlamacı yeniden sıralayana dek görünür.
  const eski = new Map(satirlar.map((y) => [y.isEmriId, y]));
  await s.yerlesimleriSil(db, id, sonuc.yeniden);
  for (const y of sonuc.yerlesimler) {
    const e = eski.get(y.isEmriId);
    const adet = sonuc.motorParcaAdetleri.get(y.isEmriId);
    await yerYaz(db, b, id, {
      isEmriId: y.isEmriId, kaynak: y.kaynak, baslangic: tarih(b, y.baslangic), bitis: tarih(b, y.bitis), kilitli: false, dondurulmus: false,
      elleSira: e?.elleSira ?? null, elleIstasyonId: e?.elleIstasyonId ?? null, elleKaynak: e?.elleKaynak ?? false,
      ...(y.parcalar?.length && adet ? {
        parcalar: y.parcalar.map((p) => ({
          no: p.no, adet: adet.get(p.no)!, kaynak: p.kaynak, baslangic: tarih(b, p.baslangic), bitis: tarih(b, p.bitis), elleSira: null, elleIstasyonId: null, elleKaynak: false,
          motorBolmesi: true,
        })),
      } : {}),
    });
  }
  return [...new Set([...sonuc.yeniden, ...sonuc.yerlesimler.map((y) => y.isEmriId)])];
}

// motorYerlesimi'nin uyarıları, motor koşulmadan: bütün işleri okuyup planı yeniden hesaplamak açılışı bekletiyordu. Personel sayısı
// personelVerisi ile aynı süzgeçten (kaynağı olan iş merkezi, aktif kişi payı, kullanıcının izinli iş merkezleri); kısıt kapalıysa başka okuma yok.
export async function motorUyarilariOku(db: Db, k: Kullanici, taslak?: number): Promise<MotorUyarilariCevabi> {
  const hedef = taslak ?? null;
  await hedefDenetle(db, hedef);
  const ayar = await s.ayarOku(db, hedef);
  if (!ayar.personelKisiti) return { uyarilar: motorUyarilari({ personelKisiti: false, personelMerkeziSayisi: 0 }) };
  const kaynaklar = await kaynaklariOku(db, new Map());
  const merkezIdleri = new Set([...kaynaklar.values()].flatMap((x) => (x.isMerkeziId === null ? [] : [x.isMerkeziId])));
  const izinli = await kisininIzinliIsMerkezleri(db, k.id);
  const personelli = [...(await merkezPersoneli(db, kaynaklar)).keys()].filter((id) => merkezIdleri.has(id) && (izinli.length === 0 || izinli.includes(id)));
  return { uyarilar: motorUyarilari({ personelKisiti: true, personelMerkeziSayisi: personelli.length }) };
}

// 481 a: emrin teslime kalan bolluğu vardiya kapasitesi günüyle (kapasiteKesri); ekran tamponu bundan gösterir, eşikleri kendisinde kalır.
// Adımın kaynağının o gün başlayan vardiyaları dünden en geç bitişin gününe kadar tek okumada; takvimsiz kaynakta duvar saati. Yerleşmemiş
// işi olan (engelli) ya da teslimsiz emirde null.
async function emirBolluklari(db: Db, b: Baglam, adimlar: readonly { isEmriId: number; kaynak: Kaynak; bitis: number }[], bolmeYazilamaz: ReadonlySet<number>) {
  const gunNo = (gun: string) => Math.round(Date.parse(`${gun}T00:00:00Z`) / (GUN_DK * DK));
  const bugun = tesisGunu(b.simdi);
  const takvimli = new Map<string, Kaynak>();
  for (const a of adimlar) if ((b.takvimler.get(kaynakAnahtari(a.kaynak)) ?? null) !== null) takvimli.set(kaynakAnahtari(a.kaynak), a.kaynak);
  const sonGun = [bugun, ...adimlar.map((a) => tesisGunu(tarih(b, a.bitis)))].sort().at(-1)!;
  const okunan = takvimli.size === 0 ? new Map<string, Map<string, BasladigiGun> | null>()
    : await basladigiGunTakvimleri(db, [...takvimli.values()], { baslangic: gunEkle(bugun, -1), bitis: sonGun }, true);
  const dakikasi = (iso: string) => (Date.parse(iso) - b.simdi) / DK;
  const gunleri = new Map([...okunan].map(([anahtar, m]) => [anahtar, m === null ? null : new Map([...m].map(([gun, x]) => [
    gunNo(gun), x.araliklar.map((a) => ({ baslangic: dakikasi(a.baslangic), bitis: dakikasi(a.bitis) })),
  ]))]));
  const kesirler = new Map<number, number[]>();
  for (const a of adimlar) {
    const i = b.isler.get(a.isEmriId);
    if (!i) continue;
    const gun = tesisGunu(tarih(b, a.bitis));
    const g = gunleri.get(kaynakAnahtari(a.kaynak)) ?? null;
    const k = kapasiteKesri(g === null ? null : (n) => g.get(n), gunNo(gun), (tesisGunBasi(gun) - b.simdi) / DK, a.bitis);
    kesirler.set(i.uretimEmriId, [...(kesirler.get(i.uretimEmriId) ?? []), k]);
  }
  const emirler = new Map<number, Is[]>();
  for (const i of b.isler.values()) if (planlanacak(i)) emirler.set(i.uretimEmriId, [...(emirler.get(i.uretimEmriId) ?? []), i]);
  const yerlesen = new Set(adimlar.map((a) => a.isEmriId));
  // 493 2 a: emir açıldıktan sonra ürünün yürürlükteki rotası değişmişse emir açıldığı rotada kalmıştır.
  const yururlukte = await yururluktekiRevizyonIdleri(db, [...new Set([...emirler.values()].map((l) => l[0]!.malzemeNo))]);
  return [...emirler].map(([id, l]) => {
    const ilk = l[0]!;
    const engelli = l.some((i) => !yerlesen.has(i.id));
    const bit = engelli ? null : Math.max(...adimlar.filter((a) => l.some((i) => i.id === a.isEmriId)).map((a) => a.bitis));
    return {
      uretimEmriId: id, emirNo: ilk.emirNo, teslim: ilk.teslim, bitis: bit === null || !Number.isFinite(bit) ? null : tarih(b, bit).toISOString(),
      bollukGun: engelli ? null : kapasiteBollugu(ilk.teslim === null ? null : gunNo(ilk.teslim), kesirler.get(id) ?? []),
      rotaEski: (yururlukte.get(ilk.malzemeNo) ?? ilk.kaynakRotaRevizyonId) !== ilk.kaynakRotaRevizyonId,
      bolmeYazilamaz: l.filter((i) => bolmeYazilamaz.has(i.id)).map((i) => i.opNo),
    };
  });
}

// 220 a: motorun yerleşimi yazılmadan döner; ekran (Reçete ve Rota > Plan) kendi hesabı yerine bunu çizer. Sabitler yerinde kalır.
export function motorYerlesimi(db: Db, k: Kullanici, taslak?: number): Promise<MotorYerlesimiCevabi> {
  return okumaBellegiyle(db, () => motorYerlesimiKur(db, k, taslak));
}
async function motorYerlesimiKur(db: Db, k: Kullanici, taslak?: number): Promise<MotorYerlesimiCevabi> {
  const hedef = taslak ?? null;
  await hedefDenetle(db, hedef);
  const b = await baglamKur(db, k, hedef);
  const kayitli = await s.yerlesimler(db, hedef);
  const satirlar = hedef === null ? canliyiElleOku(b, kayitli) : kayitli;
  const oneri = await motorOner(db, b, satirlar);
  const { sabitler } = oneri;
  const sonuc = { ...oneri, yerlesimler: [...oneri.yerinde, ...oneri.yerlesimler] };
  const kimlik = (id: number) => { const i = b.isler.get(id)!; return { isEmriId: id, uretimEmriId: i.uretimEmriId, emirNo: i.emirNo, opNo: i.opNo }; };
  // 493 1 a: parçanın canlıya yazılacak adedi, hedefteki kayıtlı bölmeden (yerleşmiş ya da yersiz); yazılamayan bölmede adet null.
  const kayitliBolme = new Map<number, readonly { no: number; adet: number }[]>([...b.yersiz, ...satirlar.flatMap((y) => (y.parcalar?.length ? [[y.isEmriId, y.parcalar] as const] : []))]);
  const parcaAdetleri = new Map<number, Map<number, number> | null>();
  for (const y of sonuc.yerlesimler) {
    const i = b.isler.get(y.isEmriId);
    const kayit = [...(kayitliBolme.get(y.isEmriId) ?? [])].sort((p, q) => p.no - q.no);
    const motorun = oneri.motorParcaAdetleri.get(y.isEmriId);
    if (motorun) { parcaAdetleri.set(y.isEmriId, motorun); continue; }
    if (!i || !y.parcalar?.length || kayit.length !== y.parcalar.length) continue;
    const adet = bolmeAdetleri(kayit.map((p) => p.adet), i.adimAdedi ?? i.adet);
    parcaAdetleri.set(y.isEmriId, adet === null ? null : new Map(kayit.map((p, n) => [p.no, adet[n]!])));
  }
  const bolmeYazilamaz = new Set([...parcaAdetleri].filter(([, m]) => m === null).map(([id]) => id));
  const kaynakAdi = (x: Kaynak) => b.kaynaklar.get(kaynakAnahtari(x))?.ad ?? null;
  const iso = (d: number) => tarih(b, d).toISOString();
  const ekran: Record<string, { makineId: number | null; kisiId?: number; baslangic: string }[]> = {};
  const ekranaYaz = (anahtar: string, x: Kaynak, bas: number) => {
    (ekran[anahtar] ??= []).push(x.tur === 'makine' ? { makineId: x.id, baslangic: iso(bas) } : { makineId: null, kisiId: x.id, baslangic: iso(bas) });
  };
  for (const y of [...sabitler.filter((x) => b.isler.has(x.isEmriId)), ...sonuc.yerlesimler]) {
    const i = b.isler.get(y.isEmriId)!;
    const anahtar = `${i.emirNo}|${String(i.opNo)}`;
    const parcalar = 'parcalar' in y ? y.parcalar : undefined;
    if (parcalar?.length) for (const p of parcalar) ekranaYaz(`${anahtar}~${String(p.no)}`, p.kaynak, p.baslangic);
    else ekranaYaz(anahtar, y.kaynak, y.baslangic);
  }
  const adimlar = [...sabitler.filter((x) => b.isler.has(x.isEmriId)), ...sonuc.yerlesimler]
    .flatMap((y) => ('parcalar' in y && y.parcalar?.length ? y.parcalar.map((p) => ({ isEmriId: y.isEmriId, kaynak: p.kaynak, bitis: p.bitis })) : [y]));
  return {
    uyarilar: motorUyarilari({ personelKisiti: b.ayar.personelKisiti, personelMerkeziSayisi: personelVerisi(b, []).length }),
    ekranYerlesimi: ekran,
    emirler: await emirBolluklari(db, b, adimlar, bolmeYazilamaz),
    hesaplanma: new Date(b.simdi).toISOString(),
    ayar: { kural: b.ayar.kural, yon: b.ayar.yon, tamponGun: b.ayar.tamponGun },
    yerlesimler: [
      ...sabitler.filter((x) => b.isler.has(x.isEmriId)).map((x) => ({
        ...kimlik(x.isEmriId), kaynak: x.kaynak, kaynakAdi: kaynakAdi(x.kaynak), baslangic: iso(x.baslangic), bitis: iso(x.bitis), sabit: true,
      })),
      ...sonuc.yerlesimler.map((y) => ({
        ...kimlik(y.isEmriId), kaynak: y.kaynak, kaynakAdi: kaynakAdi(y.kaynak), baslangic: iso(y.baslangic), bitis: iso(y.bitis), sabit: false,
        ...(y.parcalar ? { parcalar: y.parcalar.map((p) => ({ no: p.no, kaynak: p.kaynak, baslangic: iso(p.baslangic), bitis: iso(p.bitis), adet: parcaAdetleri.get(y.isEmriId)?.get(p.no) ?? null })) } : {}),
      })),
    ],
    yerlesmeyen: sonuc.yerlesmeyen.filter((x) => b.isler.has(x.isEmriId)).map((x) => ({ ...kimlik(x.isEmriId), ...nedenAlanlari(x.neden) })),
  };
}

/* ---------------- planlanabilirlik (2779) ---------------- */

// GET /plan/planlanabilirlik: motor önerisi (motor yerleşimiyle aynı çalışma, hiçbir şey yazılmaz) yerleşmeyen adımları tek nedenleriyle
// verir; adımın kontrolleri bu nedenden ve adımın kendi verisinden kurulur. Öncül zinciri kök adıma kadar izlenir (ara adım değil).
export function planlanabilirlik(db: Db, k: Kullanici): Promise<PlanlanabilirlikCevabi> {
  return okumaBellegiyle(db, () => planlanabilirlikKur(db, k));
}
async function planlanabilirlikKur(db: Db, k: Kullanici): Promise<PlanlanabilirlikCevabi> {
  const b = await baglamKur(db, k, null);
  const acik = [...b.isler.values()].filter(planlanacak);
  const acikEmir = new Set(acik.map((i) => i.uretimEmriId)).size;
  if (planMotoru === null) return { motorZamani: null, acikEmir, emirler: [] };
  const oneri = await motorOner(db, b, canliyiElleOku(b, await s.yerlesimler(db, null)));
  const nedenler = new Map(oneri.yerlesmeyen.filter((x) => b.isler.has(x.isEmriId)).map((x) => [x.isEmriId, x.neden]));
  const adlar = await istasyonAdlari(db, [...new Set([...nedenler.keys()].flatMap((id) => { const x = b.isler.get(id)?.istasyonId; return x == null ? [] : [x]; }))]);
  const bagli = partiBaglariOf(b);
  const bekledigi = (i: Is): Is | null => {
    let x = i;
    const gorulen = new Set<number>();
    for (;;) {
      const n = nedenler.get(x.id);
      if (n === undefined || (n.kod !== 'oncul' && n.kod !== 'bagli-parti') || gorulen.has(x.id)) break;
      gorulen.add(x.id);
      const sonraki = n.kod === 'oncul' ? icOnculler(b.isler, x).find((o) => nedenler.has(o.is.id))?.is
        : (bagli.get(x.id) ?? []).map((id) => b.isler.get(id)).find((o) => o !== undefined && nedenler.has(o.id));
      if (sonraki === undefined) break;
      x = sonraki;
    }
    return x === i ? null : x;
  };
  const emirler = new Map<number, Is[]>();
  for (const i of acik) if (nedenler.has(i.id)) emirler.set(i.uretimEmriId, [...(emirler.get(i.uretimEmriId) ?? []), i]);
  return {
    motorZamani: new Date(b.simdi).toISOString(), acikEmir,
    emirler: [...emirler].map(([id, l]) => {
      const ilk = l[0]!;
      return {
        uretimEmriId: id, emirNo: ilk.emirNo, urunId: ilk.malzemeNo, urunKodu: ilk.urunKodu, urunAdi: ilk.urunAdi, adet: ilk.adet, termin: ilk.teslim,
        adimlar: [...l].sort((x, y) => x.opNo - y.opNo).map((i) => {
          const istasyon = i.istasyonId == null ? null : hedef('istasyon', i.istasyonId, adlar.get(i.istasyonId) ?? null);
          const gorunur = istasyon === null || hedefGorunur(b, istasyon);
          const { kok, kontroller } = emirAdimKontrolleri(nedenler.get(i.id)!, {
            rotadaVar: !rotasindaYok(b, i), sureVar: sureVarMi(i), istasyon, istasyonGorunur: gorunur,
          });
          const kokAdim = kok === 'oncul' || kok === 'bagli-parti' ? bekledigi(i) : null;
          return {
            opNo: i.opNo, ad: i.ad, istasyon: gorunur ? istasyon?.ad ?? null : null, kok,
            bekledigiEmirNo: kokAdim?.emirNo ?? null, bekledigiOp: kokAdim?.opNo ?? null, kontroller,
          };
        }),
      };
    }).sort((x, y) => x.emirNo.localeCompare(y.emirNo, 'tr')),
  };
}

// GET /plan/adim-nedenleri: motor koşmadan, adımların kendi eksiği.
export function adimNedenleri(db: Db, k: Kullanici): Promise<AdimNedenleriCevabi> {
  return okumaBellegiyle(db, async () => {
    const b = await baglamKur(db, k, null);
    return {
      adimlar: [...b.isler.values()].flatMap((i) => {
        const neden = kendiNedeni(b, i) ?? surenKisiNedeni(b, i);
        if (neden === null) return [];
        const kisi = i.kaynak?.tur === 'kisi' || (i.kaynak === null && i.istasyonId != null && b.nedenOlcusu.istasyonlar.get(i.istasyonId)?.insanli === true);
        return [{ uretimEmriId: i.uretimEmriId, emirNo: i.emirNo, opNo: i.opNo, motorOpNo: rotasindaYok(b, i) ? null : b.motorNo.get(i.id) ?? i.opNo, kaynakTuru: kisi ? 'kisi' as const : 'makine' as const, ...nedenAlanlari(gorunurNeden(b, neden)) }];
      }),
    };
  });
}

// GET /plan/planlanabilirlik/rotalar: yürürlükteki rotası olan ürünlerin bütün adımları, emre bağlı kontroller olmadan. Ölçü planın
// kaynak okumasındandır (aktif istasyon ve makine, insanlı istasyonun yetkin kişileri, tezgâh takvimi, kişi vardiyası). Fason adım
// kaynak ve vardiya ölçüsü almaz.
export function rotaPlanlanabilirligi(db: Db, k: Kullanici): Promise<RotaPlanlanabilirlikCevabi> {
  return okumaBellegiyle(db, () => rotaPlanlanabilirligiKur(db, k));
}
async function rotaPlanlanabilirligiKur(db: Db, k: Kullanici): Promise<RotaPlanlanabilirlikCevabi> {
  const b = await baglamKur(db, k, null);
  const revizyonlar = (await durumRevizyonlari(db)).filter((r) => r.durum === 'yururlukte');
  const urunler = await malzemeOzetleri(db, revizyonlar.map((r) => r.malzemeId));
  const aktifIst = new Set((await aktifIstasyonlar(db)).map((i) => i.id));
  const insanli = new Set([...b.nedenOlcusu.istasyonlar].filter(([, x]) => x.insanli).map(([id]) => id));
  const vardiyasiOlan = vardiyasiOlanKisiler(b);
  const istIdleri = [...new Set(revizyonlar.flatMap((r) => r.adimlar.flatMap((a) => (a.kaynak?.tur === 'istasyon' ? [a.kaynak.id] : []))))];
  const adlar = await istasyonAdlari(db, istIdleri);
  const acikEmir = new Map<number, Set<number>>();
  for (const i of b.isler.values()) if (planlanacak(i)) acikEmir.set(i.malzemeNo, (acikEmir.get(i.malzemeNo) ?? new Set()).add(i.uretimEmriId));
  return {
    urunler: revizyonlar.flatMap((r) => {
      const u = urunler.get(r.malzemeId);
      if (u === undefined) return [];
      return [{
        urunId: r.malzemeId, urunKodu: u.kod, urunAdi: u.ad ?? u.kod, acikEmir: acikEmir.get(r.malzemeId)?.size ?? 0,
        adimlar: r.adimlar.map((a) => {
          const istId = a.kaynak?.tur === 'istasyon' ? a.kaynak.id : a.kaynak?.tur === 'makine' ? b.kaynaklar.get(kaynakAnahtari({ tur: 'makine', id: a.kaynak.id }))?.istasyon?.id ?? null : null;
          const istasyon = istId === null ? null : hedef('istasyon', istId, adlar.get(istId) ?? b.kaynaklar.get(`makine:${String(a.kaynak?.id)}`)?.istasyon?.ad ?? null);
          const { kok, kontroller } = a.kaynak?.tur === 'fason' ? { kok: null, kontroller: [] }
            : kontrolleriKur(ROTA_YUVALARI, rotaAdimOlcusu(b, a, istasyon, { aktifIst, insanli, vardiyasiOlan }));
          return { opNo: a.opNo, ad: a.ad, istasyon: istasyon?.ad ?? null, kok, bekledigiEmirNo: null, bekledigiOp: null, kontroller };
        }),
      }];
    }).sort((x, y) => x.urunKodu.localeCompare(y.urunKodu, 'tr')),
  };
}
const SURE_ALANLARI = ['ayarSuresiDk', 'birimSureDk', 'islemSuresiDk'] as const;
function rotaAdimOlcusu(
  b: Baglam, a: DurumRotaAdimi, istasyon: PlanlanamamaHedefi | null,
  o: { aktifIst: ReadonlySet<number>; insanli: ReadonlySet<number>; vardiyasiOlan: ReadonlySet<number> },
): (y: KontrolYuvasi) => KontrolOlcusu {
  const eksik = (neden: YerlesmemeNedeni): KontrolOlcusu => ({ durum: 'eksik', neden: gorunurNeden(b, neden) });
  const dolu = (x: Record<(typeof SURE_ALANLARI)[number], unknown>) => SURE_ALANLARI.some((f) => x[f] !== null);
  const k = a.kaynak;
  const bilgi = (x: Kaynak) => b.kaynaklar.get(kaynakAnahtari(x));
  const istInsanli = istasyon !== null && o.insanli.has(istasyon.id);
  // Adımın kaynakları: seçili makine ya da kişi, adaylar; istasyon seçiliyse istasyonun planda açıldığı kaynaklar (aktif makineler ya da
  // insanlı istasyonun yetkin kişileri).
  const ac = (x: { tur: 'makine' | 'kisi' | 'istasyon'; id: number }): Kaynak[] => (x.tur === 'istasyon' ? b.istasyonMakineleri.get(x.id) ?? [] : [{ tur: x.tur, id: x.id }]);
  const secili: Kaynak[] = k === null || k.tur === 'fason' || k.id === null ? [] : ac({ tur: k.tur, id: k.id });
  const tumu = [...secili, ...a.adaylar.flatMap((x) => ac(x.kaynak))];
  const aktif = tumu.filter((x) => bilgi(x)?.aktif === true);
  const kaynakOlcusu = (): KontrolOlcusu => {
    if (k === null) return eksik(istasyonYok);
    if (istasyon !== null && !o.aktifIst.has(istasyon.id)) return eksik(istasyonPasif(istasyon));
    if (aktif.length > 0) return { durum: 'tamam' };
    const tek = tumu.length === 1 ? bilgi(tumu[0]!) : undefined;
    if (tek !== undefined && k.tur !== 'istasyon') {
      return eksik(kaynakPasif({ tur: tek.tur, id: tek.id, ad: tek.ad }));
    }
    if (istasyon === null) return { durum: 'olculemedi' };
    return eksik(istInsanli ? yetkinKisiYok(istasyon) : makineYok(istasyon));
  };
  const ko = kaynakOlcusu();
  return (y) => {
    if (y === 'sure') return dolu(a) || a.adaylar.some(dolu) ? { durum: 'tamam' } : eksik(sureBos(istasyon));
    if (y === 'kaynak') return ko;
    if (ko.durum !== 'tamam') return { durum: 'olculemedi' };
    const makineler = aktif.filter((x) => x.tur === 'makine');
    const kisiler = aktif.filter((x) => x.tur === 'kisi');
    const merkezId = istasyon === null ? undefined : b.nedenOlcusu.istasyonlar.get(istasyon.id)?.isMerkeziId;
    const merkez = merkezId === undefined ? null : hedef('is-merkezi', merkezId, b.nedenOlcusu.merkezler.get(merkezId));
    const { duzenler } = b.nedenOlcusu;
    // Süresi olan alternatif başka merkezde açık olabilir; adaylı adımda merkez kapalı denmez.
    const merkezKapali = merkez !== null && a.adaylar.length === 0 && !duzenler.some((d) => (d.merkez.get(merkez.id)?.size ?? 0) > 0);
    if (y === 'takvim') {
      if (merkezKapali) return eksik(isMerkeziKapali(merkez));
      if (makineler.length === 0 || istInsanli) return { durum: 'tamam' };
      if (makineler.some((x) => (b.takvimler.get(kaynakAnahtari(x)) ?? null) !== null)) return { durum: 'tamam' };
      return eksik(tezgahTakvimsiz(makineler.flatMap((x) => hedef('makine', x.id, bilgi(x)?.ad) ?? [])));
    }
    if (!istInsanli && kisiler.length === 0) return { durum: 'tamam' };
    if (merkezKapali) return { durum: 'olculemedi' };
    const yetkin = (istInsanli ? (b.istasyonMakineleri.get(istasyon.id) ?? []).filter((x) => x.tur === 'kisi') : kisiler).filter((x) => bilgi(x)?.aktif === true);
    const hedefler = yetkin.flatMap((x) => hedef('kisi', x.id, bilgi(x)?.ad) ?? []);
    const vardiyali = yetkin.some((x) => o.vardiyasiOlan.has(x.id));
    if (vardiyali && (merkez === null || a.adaylar.length > 0 || yetkin.some((x) => duzenler.some((d) => { const v = d.kisi.get(x.id); return v !== undefined && d.merkez.get(merkez.id)?.has(v) === true; })))) return { durum: 'tamam' };
    if (istasyon === null) return { durum: 'olculemedi' };
    if (hedefler.length === 0) return eksik(yetkinKisiYok(istasyon));
    if (hedefler.some((h) => !hedefGorunur(b, h))) return eksik(YETKI_DISI);
    return eksik(vardiyali ? kisiMerkezdeKapali(merkez!, istasyon, hedefler) : !istInsanli && k?.tur === 'kisi' ? kisiVardiyasiz(hedefler[0]!) : istasyonKisiVardiyasiz(istasyon, hedefler));
  };
}

/* ---------------- emir önizlemesi (prototip previewNewOrder) ---------------- */

// Önizlenen emrin iş emirleri gerçek ve deneme kimlikleriyle çakışmasın diye çok küçük eksi kimlik alır.
const ONIZLEME_EMRI = -2_000_000_000;

// Önce ve sonra aynı sabitlerle motor çalıştırılır; fark yalnız yeni emirden gelir. Hiçbir şey yazılmaz.
export async function onizle(db: Db, k: Kullanici, g: {
  taslak: number | null; revizyonId: number; adet: number; oncelik: number; baslangic: string | null; teslim: string | null;
}): Promise<OnizlemeCevabi> {
  await hedefDenetle(db, g.taslak);
  const b = await baglamKur(db, k, g.taslak);
  const r = await revizyonGetir(db, g.revizyonId);
  if (!r || r.durum !== 'yururlukte') throw gecersiz('Yalnız yürürlükteki rota önizlenir.');
  const kayitli = await s.yerlesimler(db, g.taslak);
  const mevcut = g.taslak === null ? canliyiElleOku(b, kayitli) : kayitli;
  const kos = async () => {
    const m = await motorOner(db, b, mevcut);
    const satirlar: YerlesimSatiri[] = [...sabitYerleri(m.sabitler), ...m.yerinde, ...m.yerlesimler].map((y) => ({
      isEmriId: y.isEmriId, kaynak: y.kaynak, baslangic: tarih(b, y.baslangic), bitis: tarih(b, y.bitis), kilitli: false, dondurulmus: false, elleSira: null,
      ...(y.parcalar ? { parcalar: y.parcalar.map((p) => ({ no: p.no, adet: 1, kaynak: p.kaynak, baslangic: tarih(b, p.baslangic), bitis: tarih(b, p.bitis), elleSira: null, elleIstasyonId: null, elleKaynak: false })) } : {}),
    }));
    const c = cevapKur(b, satirlar);
    const gs = gosterge(b, c.yerler);
    const son = c.yerler.length ? Math.max(...c.yerler.map((y) => y.bitis)) : null;
    return {
      c, ozet: {
        zamanindaYuzde: gs.zamanindaYuzde, geciken: gs.geciken, ortAtolyeGun: gs.ortAtolyeGun, sonBitis: son === null ? null : tarih(b, son).toISOString(),
        darbogaz: gs.darbogaz ? { ad: gs.darbogaz.ad, dolulukYuzde: gs.darbogaz.dolulukYuzde } : null,
      },
    };
  };
  const once = await kos();
  const rotalar: RotaOnbellek = new Map([[r.id, r]]);
  const urunler = new Map<number, { kod: string; ad: string }>();
  const icler = icAdimlar(r.adimlar, (await hedefMotorAyari(db, g.taslak)).degerler.fasonGun);
  const onculler = denemeOnculleri(r.adimlar, icler, (n) => ONIZLEME_EMRI - n);
  for (const [n, { a, fasonBekleGun, muayeneBekleGun, beklemeGun }] of icler.entries()) {
    const i = await isKur(db, {
      fasonBekleGun, muayeneBekleGun, motorBekleGun: fasonBekleGun - beklemeGun, cevrimdeParca: a.cevrimdeParca, onculler: onculler[n] ?? null, id: ONIZLEME_EMRI - n, uretimEmriId: ONIZLEME_EMRI, emirNo: 'Yeni emir', malzemeNo: r.malzemeId, adet: g.adet, teslim: g.teslim,
      oncelik: g.oncelik, acilma: new Date(b.simdi).toISOString(), baslangic: g.baslangic, kaynakRotaRevizyonId: r.id, sira: a.sira, opNo: a.opNo, ad: a.ad, kaynak: isEmriKaynagi(a.kaynak),
      ayarSuresiDk: a.ayarSuresiDk, birimSureDk: a.birimSureDk, bagimlilik: a.bagimlilik, devirAdedi: a.devirAdedi, durum: 'planli',
    }, rotalar, urunler, b.istasyonMakineleri);
    b.isler.set(i.id, i);
  }
  devirleriKur(b.isler);
  const sonra = await kos();
  const odak = sonra.c.emirler.find((e) => e.uretimEmriId === ONIZLEME_EMRI);
  const onerilen = odak?.bitis
    ? tesisGunu(Date.parse(odak.bitis) + Math.ceil(b.ayar.tamponGun) * GUN_DK * DK) : null;
  const onceEmir = new Map(once.c.emirler.map((e) => [e.uretimEmriId, e]));
  const gec = (bitis: string | null, teslim: string | null) => bitis !== null && teslim !== null && Date.parse(bitis) > gunSonu(teslim);
  const etkilenen = sonra.c.emirler.flatMap((e) => {
    const o = onceEmir.get(e.uretimEmriId);
    const yeni = e.uretimEmriId === ONIZLEME_EMRI;
    const fark = Math.abs(Date.parse(e.bitis ?? '') - Date.parse(o?.bitis ?? '')) >= 0.01 * GUN_DK * DK || (e.bitis === null) !== ((o?.bitis ?? null) === null);
    if (!yeni && !fark && gec(e.bitis, e.teslim) === gec(o?.bitis ?? null, e.teslim)) return [];
    return [{ emirNo: e.emirNo, once: o?.bitis ?? null, sonra: e.bitis, teslim: e.teslim, gecikiyor: gec(e.bitis, e.teslim), yeni }];
  }).slice(0, 12);
  const onceYuk = new Map(once.c.istasyonYuku.map((i) => [i.istasyonId, yukYuzdesi(i.dolu, i.kapasite)]));
  const fark = (i: { onceYuzde: number | null; sonraYuzde: number | null }) => Math.abs((i.sonraYuzde ?? 0) - (i.onceYuzde ?? 0));
  const yuk = sonra.c.istasyonYuku.map((i) => ({ ad: `${i.kod} ${i.ad}`, onceYuzde: onceYuk.get(i.istasyonId) ?? null, sonraYuzde: yukYuzdesi(i.dolu, i.kapasite) }))
    .filter((i) => i.sonraYuzde !== i.onceYuzde).sort((x, y) => fark(y) - fark(x)).slice(0, 6);
  const eski = new Set(once.c.uyarilar);
  return {
    odak: {
      baslangic: odak?.baslangic ?? null, bitis: odak?.bitis ?? null, teslim: g.teslim, onerilenTeslim: onerilen,
      isSayisi: odak?.isSayisi ?? 0, yerlesen: odak?.yerlesen ?? 0,
    },
    once: once.ozet, sonra: sonra.ozet, etkilenenEmirler: etkilenen, istasyonYuku: yuk, yeniUyarilar: sonra.c.uyarilar.filter((u) => !eski.has(u)).slice(0, 12),
  };
}

/* ---------------- stüdyo (P4, P6) ---------------- */

async function acikTaslak(db: Db, k: Kullanici, id: number, surum: number) {
  const x = await s.senaryo(db, id, true);
  if (!x) throw bulunamadi('Senaryo bulunamadı.');
  if (x.durum !== 'acik') throw cakisma(x.durum === 'onayda' ? ONAYDA : 'Senaryo kapanmış; yalnız açık senaryo değişir.');
  if (x.acanKisiId !== k.id) throw yetkiYok(BASKASININ_TASLAGI);
  if (x.surum !== surum) throw eskiSurum();
  return x;
}

const zamanFarki = (a: string | null, c: string | null) => (a ?? '') !== (c ?? '');

export async function senaryolar(db: Db, k: Kullanici): Promise<SenaryolarCevabi> {
  const ortak = baglamOrtagi();
  const canliB = await baglamKur(db, k, null, ortak);
  const canliSatir = await s.yerlesimler(db, null);
  const canli = cevapKur(canliB, canliSatir);
  const surum = await s.planSurumu(db);
  const liste = await s.senaryolar(db);
  const onaylar = new Map((await s.sonOnaylar(db, liste.map((x) => x.id))).map((o) => [o.senaryoId, o]));
  const adlar = await kisiAdlari(db, [...liste.map((x) => x.acanKisiId), ...[...onaylar.values()].flatMap((o) => [o.gonderenKisiId, ...(o.geriGonderenKisiId === null ? [] : [o.geriGonderenKisiId])])]);
  const defter = await s.degisiklikler(db, liste.map((x) => x.id));
  const dortGozAcik = await sistemAyariOku(db, 'plan.dort-goz');
  const sonuc: SenaryolarCevabi['senaryolar'] = [];
  for (const x of liste) {
    const kendi = defter.filter((d) => d.senaryoId === x.id);
    let gostergeler: SenaryolarCevabi['senaryolar'][number]['gostergeler'] = null;
    let etki: SenaryolarCevabi['senaryolar'][number]['etki'] = null;
    let plansizYeniIsler: SenaryolarCevabi['senaryolar'][number]['plansizYeniIsler'];
    const acikMi = x.durum === 'acik' || x.durum === 'onayda';
    if (acikMi) {
      const b = await baglamKur(db, k, x.id, ortak);
      const satirlar = await s.yerlesimler(db, x.id);
      const c = cevapKur(b, satirlar);
      gostergeler = gosterge(b, c.yerler);
      const canlidaYerli = new Set(canliSatir.map((y) => y.isEmriId));
      const yeni = sonradanAcilanlar(b, x.acilma, satirlar).filter((i) => !canlidaYerli.has(i));
      if (yeni.length > 0) plansizYeniIsler = { adet: yeni.length, isler: yeni.slice(0, 5).map((i) => isMetni(b, i)) };
      const canliEmir = new Map(canli.emirler.map((e) => [e.uretimEmriId, e]));
      const canliYuk = new Map(canli.istasyonYuku.map((i) => [i.istasyonId, i]));
      const yuzde = (i: { dolu: number[]; kapasite: number[] }) => yukYuzdesi(i.dolu, i.kapasite);
      const eski = new Set(canli.uyarilar);
      etki = {
        tarihiDegisenEmirler: c.emirler.filter((e) => zamanFarki(canliEmir.get(e.uretimEmriId)?.bitis ?? null, e.bitis))
          .map((e) => ({ emirNo: e.emirNo, canli: canliEmir.get(e.uretimEmriId)?.bitis ?? null, senaryo: e.bitis })).slice(0, 12),
        yukuDegisenIstasyonlar: c.istasyonYuku.map((i) => ({ ad: `${i.kod} ${i.ad}`, canliYuzde: canliYuk.has(i.istasyonId) ? yuzde(canliYuk.get(i.istasyonId)!) : null, senaryoYuzde: yuzde(i) }))
          .filter((i) => i.canliYuzde !== i.senaryoYuzde).slice(0, 12),
        yeniUyarilar: c.uyarilar.filter((u) => !eski.has(u)).slice(0, 12),
      };
    }
    const o = onaylar.get(x.id);
    sonuc.push({
      id: x.id, ad: x.ad, aciklama: x.aciklama, durum: x.durum, acan: adlar.get(x.acanKisiId) ?? null, benim: x.acanKisiId === k.id, acilma: x.acilma,
      surum: x.surum, tabanPlanSurumu: x.tabanPlanSurumu, canliDegisti: acikMi && x.tabanPlanSurumu !== surum, gostergeler,
      degisiklikler: kendi.map((d) => ({ id: d.id, tur: d.tur, ozet: d.ozet, yazma: d.yazma })), etki,
      onay: o ? {
        gonderen: adlar.get(o.gonderenKisiId) ?? null, gonderme: o.gonderme, not: o.not,
        geriGonderen: o.geriGonderenKisiId === null ? null : adlar.get(o.geriGonderenKisiId) ?? null, geriGonderme: o.geriGonderme, geriNeden: o.geriNeden,
      } : null,
      yapabilir: onayGecisleri(onayBaglami(k, x, o?.gonderenKisiId ?? null, dortGozAcik)),
      bekleyenler: kendi.filter((d) => BENZETIM.has(d.tur) && !CANLIYA_GECEN.has(d.tur)).map((d) => `${d.ozet} (${BENZETIM_SAHIBI[d.tur]} bağlanınca canlıya alınır)`),
      ...(plansizYeniIsler ? { plansizYeniIsler } : {}),
    });
  }
  return { canli: gosterge(canliB, canli.yerler), canliSurum: surum, senaryolar: sonuc };
}

export async function senaryoAc(db: Db, k: Kullanici, g: { ad: string; aciklama?: string | null | undefined }) {
  await s.senaryoAc(db, g.ad, g.aciklama ?? null, k.id);
  return senaryolar(db, k);
}

export async function senaryoCogalt(db: Db, k: Kullanici, id: number) {
  const x = await s.senaryo(db, id);
  if (!x) throw bulunamadi('Senaryo bulunamadı.');
  if (x.durum !== 'acik' && x.durum !== 'onayda') throw cakisma('Yalnız açık ya da onaydaki senaryo çoğaltılır.');
  await s.senaryoCogalt(db, id, `${x.ad} (kopya)`.slice(0, 80), k.id);
  return senaryolar(db, k);
}

export async function senaryoBilgi(db: Db, k: Kullanici, id: number, g: { ad: string; aciklama?: string | null | undefined; surum: number }) {
  await acikTaslak(db, k, id, g.surum);
  await s.senaryoBilgiYaz(db, id, g.ad, g.aciklama ?? null);
  return senaryolar(db, k);
}

// Tek değişikliği kaldırma: o değişikliğin iş emirleri canlıdaki hâline döner; ayar değişikliği canlı ayara; deneme kaydı düşer.
export async function degisiklikKaldir(db: Db, k: Kullanici, id: number, degisiklikId: number, surum: number) {
  await acikTaslak(db, k, id, surum);
  const d = (await s.degisiklikler(db, [id])).find((x) => x.id === degisiklikId);
  if (!d) throw bulunamadi('Değişiklik bulunamadı.');
  if (d.tur === 'ayar') await s.ayariCanlidanAl(db, id);
  // Bedel ve çarpan değişikliği kalkınca taslak canlınınkine döner (ayar gibi: türün bütün değişiklikleri birlikte).
  if (d.tur === 'bedel_ayari') await s.bedelTaslaktanSil(db, id);
  if (d.tur === 'ek_mesai') await s.ekMesaiCanlidanAl(db, id);
  if (d.tur === 'siparis_carpani') await s.carpanTaslaktanSil(db, id, Number((d.veri as { siparisId: number }).siparisId));
  if (d.tur === 'acil_emir') {
    const sanal = (await s.yerlesimler(db, id)).filter((y) => y.isEmriId < 0 && Math.floor(-y.isEmriId / 1000) === d.id).map((y) => y.isEmriId);
    await s.yerlesimleriSil(db, id, sanal);
  }
  if (d.isEmriIdleri.length > 0) await s.canlidanAl(db, id, d.isEmriIdleri.filter((x) => x > 0));
  await s.degisiklikKaldir(db, id, [d.id], k.id);
  await s.senaryoSurumArtir(db, id);
  return senaryolar(db, k);
}

export async function degisiklikleriAt(db: Db, k: Kullanici, id: number, surum: number) {
  await acikTaslak(db, k, id, surum);
  await s.senaryoSifirla(db, id, k.id);
  return senaryolar(db, k);
}

// Yeniden temellendirme: defterde olmayan iş emirleri canlıdan yeniden kopyalanır, taban canlının bugünkü sürümü olur.
export async function canlidakileriAl(db: Db, k: Kullanici, id: number, surum: number) {
  await acikTaslak(db, k, id, surum);
  await canliyaTemellendir(db, id, await s.degisiklikler(db, [id]));
  await s.tabanYenile(db, id);
  return senaryolar(db, k);
}

// Taslağın değiştirmediği her şey canlının bugünkü hâline döner: defterde olmayan iş emirlerinin yeri (yersiz bölmeler dahil), defterde
// ayar, bedel ya da ek mesai kaydı yoksa onlar da. Taslağın açılışındaki kopya, arada canlıya giren değişikliği geri almasın diye.
async function canliyaTemellendir(db: Db, id: number, defter: readonly DegisiklikSatiri[]): Promise<void> {
  const dokunulan = new Set(defter.flatMap((d) => d.isEmriIdleri));
  const tum = new Set([
    ...(await s.yerlesimler(db, null)).map((y) => y.isEmriId), ...(await s.yerlesimler(db, id)).map((y) => y.isEmriId),
    ...(await s.yersizBolmeler(db, null)).keys(), ...(await s.yersizBolmeler(db, id)).keys(),
  ]);
  await s.canlidanAl(db, id, [...tum].filter((x) => x > 0 && !dokunulan.has(x)));
  const turler = new Set(defter.map((d) => d.tur));
  if (!turler.has('ayar')) await s.ayariCanlidanAl(db, id);
  if (!turler.has('bedel_ayari')) await s.bedelTaslaktanSil(db, id);
  if (!turler.has('ek_mesai')) await s.ekMesaiCanlidanAl(db, id);
}

// Hızlı dene ("ya şöyle olursa"): canlı planın durumundan somut bir deneme üretilir, taslakta benzetilir ve motor yeniden önerir.
export async function hizliDene(db: Db, k: Kullanici, id: number, g: { tur: HizliDeneme; surum: number }) {
  await acikTaslak(db, k, id, g.surum);
  const b = await baglamKur(db, k, id);
  const c = cevapKur(b, await s.yerlesimler(db, id));
  let d: Kayit | null = null;
  const gunSonra = (n: number) => gunTarihi(b, n);
  if (g.tur === 'acil') {
    const e = [...b.isler.values()].find((i) => i.id > 0);
    if (e) {
      d = { tur: 'acil_emir', ozet: `Acil sipariş: ${e.urunKodu} ${e.urunAdi}, 100 adet, teslim ${gunSonra(4)}`, isEmriIdleri: [],
        veri: { malzemeNo: e.malzemeNo, adet: 100, teslim: gunSonra(4), revizyonId: e.kaynakRotaRevizyonId } };
    }
  } else if (g.tur === 'ariza') {
    const dar = gosterge(b, c.yerler).darbogaz;
    const m = dar ? [...b.kaynaklar.values()].find((x) => x.tur === 'makine' && x.aktif && x.istasyon?.id === dar.istasyonId) : undefined;
    if (m) {
      const etkilenen = c.yerler.filter((y) => y.kaynak.tur === 'makine' && y.kaynak.id === m.id).map((y) => y.isEmriId);
      d = { tur: 'makine_ariza', ozet: `Darboğaz makinesi ${m.kod ?? m.ad} arızalı`, isEmriIdleri: etkilenen, veri: { makineId: m.id } };
    }
  } else if (g.tur === 'gun') {
    const gun = Array.from({ length: UFUK_GUN - 1 }, (_, i) => i + 1).find((i) => c.istasyonYuku.some((x) => (x.dolu[i] ?? 0) > 0)) ?? 1;
    const a = b.gun0 + gun * GUN_DK;
    const etkilenen = c.yerler.filter((y) => y.bitis > a && y.baslangic < a + GUN_DK).map((y) => y.isEmriId);
    d = { tur: 'gun_kapat', ozet: `${gunSonra(gun)} kapalı gün`, isEmriIdleri: etkilenen, veri: { tarih: gunSonra(gun) } };
  } else {
    const e = c.emirler.filter((x) => x.uretimEmriId > 0 && (b.isler.get([...b.isler.values()].find((i) => i.uretimEmriId === x.uretimEmriId)?.id ?? 0)?.oncelik ?? 3) > 1)
      .sort((x, y) => (x.tamponGun ?? 1e9) - (y.tamponGun ?? 1e9))[0];
    if (e) d = { tur: 'oncelik', ozet: `${e.emirNo} acile çekildi`, isEmriIdleri: [], veri: { emirId: e.uretimEmriId, oncelik: 1 } };
  }
  if (!d) throw dogrulama('Bu deneme için uygun kayıt yok (emir, darboğaz makinesi ya da çalışma günü).', 'tur');
  // Deneme etkilediği işleri motor yeniden yerleştirsin diye onların kilitsiz yerleşimi kalkar; sonra motor önerir.
  const serbest = (await s.yerlesimler(db, id)).filter((y) => d.isEmriIdleri.includes(y.isEmriId) && !y.kilitli && !y.dondurulmus).map((y) => y.isEmriId);
  await s.yerlesimleriSil(db, id, serbest);
  await s.degisiklikEkle(db, id, d, k.id);
  const yeni = await baglamKur(db, k, id);
  const idler = await onerUygula(db, yeni, id);
  await s.degisiklikEkle(db, id, { tur: 'oner', ozet: `Motor önerdi (${idler.length} iş)`, isEmriIdleri: idler.filter((x) => x > 0) }, k.id);
  await s.senaryoSurumArtir(db, id);
  return senaryolar(db, k);
}

// Canlıya alma (P4, P6, ST-02..ST-04): iki adımlı ve yetkili. Taslağın yerleşimleri ve ayarı canlıya yazılır; başlamış ve bitmiş işler
// canlıdaki hâliyle kalır; yerleşimin makine ya da kişisi iş emrine yazılır (P3). Sahibi bağlanmamış denemeler varsa alınmaz.
// 3669: canlıya geçecek kümenin tanımı canlıya alma ile önizlemede tektir. degisen: taslakta yeri değişen planlı (ya da elle sıralanmış çalışan) işler;
// baslamisKayan: baştan kurda yeri kayan başlamış işler (çalışan iş canlıda yerinde kalsa da ardılın sıraya aykırı geçmesi engellenir, 3600 R2).
// 3734-2: calisanBolme, çalışan bölünmüş işte yerinde kalan payların kaynakları (kalanPayKaynaklari); başlamamış payları değişen iş, kalan
// payları canlıdakiyle aynıysa canlıya geçer.
function canliyaGecisKumesi(b: Baglam, canli: readonly YerlesimSatiri[], taslak: readonly YerlesimSatiri[], calisanBolme: ReadonlyMap<number, readonly Kaynak[]> = new Map()) {
  // Çalışan iş yalnız aynı kaynakta elle sıralanmışsa canlıya geçer (A4); makinesi değişmez, başka yerleşim farkı canlıyı ezmez.
  const canliYeri = new Map(canli.map((c) => [c.isEmriId, c]));
  const degisti = (y: YerlesimSatiri) => {
    const c = canliYeri.get(y.isEmriId);
    return c === undefined || !ayniKaynak(c.kaynak, y.kaynak) || c.baslangic.getTime() !== y.baslangic.getTime();
  };
  const siralanmisCalisan = new Set(taslak.filter((y) => {
    const c = canliYeri.get(y.isEmriId);
    return b.isler.get(y.isEmriId)?.durum === 'basladi' && y.elleSira !== null && c !== undefined && ayniKaynak(c.kaynak, y.kaynak)
      && (c.baslangic.getTime() !== y.baslangic.getTime() || c.elleSira !== y.elleSira);
  }).map((y) => y.isEmriId));
  const parcaAni = (p: ParcaSatiri) => `${kaynakAnahtari(p.kaynak)}|${String(p.baslangic.getTime())}|${String(p.bitis.getTime())}|${String(p.adet)}`;
  const parcalarDegisti = (y: YerlesimSatiri, c: YerlesimSatiri) =>
    y.parcalar!.map(parcaAni).sort().join(',') !== c.parcalar!.map(parcaAni).sort().join(',');
  const kalanAyni = (y: YerlesimSatiri, c: YerlesimSatiri, k: Kaynak) => {
    const a = y.parcalar!.find((p) => ayniKaynak(p.kaynak, k)), z = c.parcalar!.find((p) => ayniKaynak(p.kaynak, k));
    return a !== undefined && z !== undefined && parcaAni(a) === parcaAni(z);
  };
  const bolunmusCalisan = new Set(taslak.filter((y) => {
    const c = canliYeri.get(y.isEmriId), kalir = calisanBolme.get(y.isEmriId);
    return b.isler.get(y.isEmriId)?.durum === 'basladi' && kalir !== undefined && c !== undefined && bolunmus(y) && bolunmus(c) && !y.kilitli && !y.dondurulmus
      && parcalarDegisti(y, c) && kalir.every((k) => kalanAyni(y, c, k));
  }).map((y) => y.isEmriId));
  const degisebilir = (isEmriId: number) => b.isler.get(isEmriId)?.durum === 'planli' || siralanmisCalisan.has(isEmriId) || bolunmusCalisan.has(isEmriId);
  const degisen = taslak.filter((y) => degisebilir(y.isEmriId) && (degisti(y) || bolunmusCalisan.has(y.isEmriId)));
  const baslamisKayan = taslak.filter((y) => b.isler.get(y.isEmriId)?.durum === 'basladi' && canliYeri.has(y.isEmriId) && degisti(y));
  return { canliYeri, siralanmisCalisan, bolunmusCalisan, degisebilir, degisen, baslamisKayan };
}

// 3669: kilitli adım öncülünden önce başlıyorsa önerilen kaydırma (yazmaz). Yeni başlangıç öncülün izin verdiği en erken andır; aynı kaynakta
// çarptığı kilitli adım da ardına kayar, kilitsiz adım kaydırılmaz (sessiz kayma yok: neden döner). Kaydırınca kilitsiz ardıl bozulursa kalanIhlal sayar.
type KilitliYer = ReturnType<typeof yerOf>;
function kaydirmaOnerisi(b: Baglam, yerler: readonly KilitliYer[], emirler: ReadonlySet<number>): { oneri: KaydirmaOnerisiCevabi | null; neden: string | null } {
  const cur = yerler.map((y) => ({ ...y }));
  const tasinan = new Set<number>();
  const koy = (y: KilitliYer, bas: number): string | null => {
    if (y.parcalar?.length) return BOLUNMUS_ISI;
    const sure = kesisimDk(takvim(b)(y.kaynak), y.baslangic, y.bitis) || y.bitis - y.baslangic;
    const yer = arkaArkaya([sure], bas, takvim(b)(y.kaynak))?.[0];
    if (!yer) return `${kaynakMetni(b, y.kaynak)} için planlama ufkunda çalışma zamanı yok.`;
    y.baslangic = yer.baslangic;
    y.bitis = yer.bitis;
    tasinan.add(y.isEmriId);
    return null;
  };
  for (let tur = 0; tur < 25; tur++) {
    let degisti = false;
    for (const ih of siraIhlalleri(b, cur, emirler)) {
      if (!ih.kilitli) continue;
      const y = cur.find((x) => x.isEmriId === ih.y.isEmriId)!;
      const { enErken } = onculSinirlari(b, y.isEmriId, cur, y.kaynak);
      if (enErken === null || !sirayaAykiri(y.baslangic, enErken)) continue;
      const hata = koy(y, enErken);
      if (hata !== null) return { oneri: null, neden: hata };
      degisti = true;
    }
    for (const id of [...tasinan]) {
      const m = cur.find((x) => x.isEmriId === id)!;
      for (const o of cur) {
        if (o.isEmriId === id || !ayniKaynak(o.kaynak, m.kaynak) || !ustUsteBinerMi(o, m)) continue;
        if (!o.kilitli) return { oneri: null, neden: `${isMetni(b, o.isEmriId)} aynı kaynakta bu saatlere denk geliyor ve kilitli değil; önce onun yerini değiştirin.` };
        const hata = koy(o, m.bitis);
        if (hata !== null) return { oneri: null, neden: hata };
        degisti = true;
      }
    }
    if (!degisti) break;
  }
  if (tasinan.size === 0) return { oneri: null, neden: null };
  const eski = new Map(yerler.map((y) => [y.isEmriId, y]));
  const iso = (d: number) => tarih(b, d).toISOString();
  const emirIdleri = new Set([...tasinan].map((id) => b.isler.get(id)?.uretimEmriId ?? 0));
  const bitisi = (l: readonly Yer[], emirId: number) => {
    const bitisler = l.filter((y) => b.isler.get(y.isEmriId)?.uretimEmriId === emirId).map((y) => y.bitis);
    return bitisler.length === 0 ? null : iso(Math.max(...bitisler));
  };
  return {
    neden: null,
    oneri: {
      adimlar: [...tasinan].map((id) => {
        const y = cur.find((x) => x.isEmriId === id)!;
        const is = b.isler.get(id)!;
        return { isEmriId: id, emirNo: is.emirNo, opNo: is.opNo, k: null, eskiBaslangic: iso(eski.get(id)!.baslangic), yeniBaslangic: iso(y.baslangic), yeniBitis: iso(y.bitis) };
      }).sort((x, y) => x.yeniBaslangic.localeCompare(y.yeniBaslangic) || x.isEmriId - y.isEmriId),
      emirler: [...emirIdleri].map((e) => {
        const is = [...b.isler.values()].find((i) => i.uretimEmriId === e)!;
        return { emirNo: is.emirNo, once: bitisi(yerler, e), sonra: bitisi(cur, e), termin: is.teslim };
      }).sort((x, y) => x.emirNo.localeCompare(y.emirNo)),
      kalanIhlal: siraIhlalleri(b, cur, emirler).length,
    },
  };
}

// 3669: kilitli adımları verilen başlangıçlara taşır (öneriyi uygulamak ve "Geri al" aynı uçtur). Yalnız sahibin açık taslağı ve kilitleme yetkisi;
// her adım taslakta kilitli, planlı ve bölünmemiş olmalı. Saat yine sunucuda aynı takvimle dizilir; geriAl yalnız defterdeki son kaydırmayı eski saatine döndürür (öncülden önceye dönebilir, başka saate dönemez).
export async function kilitliKaydir(db: Db, k: Kullanici, g: { taslak: TaslakGirdisi; adimlar: readonly { isEmriId: number; baslangic: string }[]; geriAl: boolean; planSurumu?: number | undefined }) {
  if (!islemVarMi(k, 'plan.kilitle')) throw yetkiYok('Kilitli adımı kaydırmak plan kilitleme yetkisi ister.');
  if (g.taslak === null) throw dogrulama('Kaydırma açık bir taslakta yapılır.', 'taslak');
  const idler = g.adimlar.map((a) => a.isEmriId);
  if (new Set(idler).size !== idler.length) throw dogrulama('Aynı adım iki kez verildi.', 'adimlar');
  await planSurumuDenetle(db, g.planSurumu);
  return taslagaYaz(db, k, g.taslak, async (b, id) => {
    const taslak = await s.yerlesimler(db, id);
    let yerler = taslak.map((y) => yerOf(b, y));
    const yeniler: { y: YerlesimSatiri; yer: Aralik }[] = [];
    // Geri al yalnız bu taslakta yapılmış son kaydırmayı döndürür: hedef saat defterdeki kaydırma kaydının eski saati, adım da o kaydın yeni saatinde
    // olmalı. İstemcinin verdiği bayrak başka bir saate izin vermez (öncülden önceye ya da geçmişe serbest taşıma yolu değildir).
    const kayitlar = g.geriAl ? (await s.degisiklikler(db, [id])).flatMap((d) => (Array.isArray(d.veri?.kaydirma) ? [d.veri.kaydirma as { isEmriId: number; eski: string; yeni: string }[]] : [])) : [];
    for (const a of g.adimlar) {
      const is = isDenetle(b, a.isEmriId);
      const y = await taslakYeri(db, b, id, a.isEmriId);
      if (!y.kilitli) throw cakisma(`${isMetni(b, a.isEmriId)} kilitli değil; kilitsiz adım taşı ile yerleşir.`);
      if (bolunmus(y)) throw cakisma(BOLUNMUS_ISI);
      if (is.durum !== 'planli') throw cakisma(`${isMetni(b, a.isEmriId)} planlı değil; kaydırılamaz.`);
      if (g.geriAl) {
        const son = [...kayitlar].reverse().flatMap((l) => l.filter((x) => x.isEmriId === a.isEmriId))[0];
        if (son === undefined || Date.parse(son.eski) !== Date.parse(a.baslangic) || Math.abs(Date.parse(son.yeni) - y.baslangic.getTime()) > 60_000) {
          throw cakisma(`${isMetni(b, a.isEmriId)} için geri alınacak kaydırma yok ya da saat son kaydırmayla eşleşmiyor.`);
        }
      } else gecmisDenetle(b, a.baslangic);
      const sure = calismaDakikasi(b, y);
      const yer = arkaArkaya([sure], dk(b, new Date(a.baslangic)), takvim(b)(y.kaynak))?.[0];
      if (!yer) throw cakisma(`${kaynakMetni(b, y.kaynak)} için planlama ufkunda çalışma zamanı yok.`);
      yeniler.push({ y, yer });
    }
    const yeniIdler = new Set(idler);
    yerler = [...yerler.filter((x) => !yeniIdler.has(x.isEmriId)), ...yeniler.map(({ y, yer }) => ({ ...yerOf(b, y), ...yer }))];
    for (const { y, yer } of yeniler) cakismaDenetle(b, yerler, { isEmriId: y.isEmriId, kaynak: y.kaynak, ...yer });
    if (!g.geriAl) {
      const ihlal = siraIhlalleri(b, yerler, new Set(idler.map((x) => b.isler.get(x)!.uretimEmriId))).find((i) => yeniIdler.has(i.is.id));
      if (ihlal) throw cakisma(`${siraIhlaliMetni(b, ihlal)} Önceki adımın bitişinden sonraya kaydır.`);
    }
    for (const { y, yer } of yeniler) await yerYaz(db, b, id, { ...y, baslangic: tarih(b, yer.baslangic), bitis: tarih(b, yer.bitis) });
    const veri = g.geriAl ? undefined : { kaydirma: yeniler.map(({ y, yer }) => ({ isEmriId: y.isEmriId, eski: y.baslangic.toISOString(), yeni: tarih(b, yer.baslangic).toISOString() })) };
    return { tur: 'tasi', ozet: `${g.geriAl ? 'Kilitli adımlar eski saatine döndü' : 'Kilitli adımlar kaydırıldı'}: ${idler.map((x) => isMetni(b, x)).join(', ')}`, isEmriIdleri: idler, ...(veri === undefined ? {} : { veri }) };
  });
}

// 4931: canlıya geçecek, yeri değişen işlerden vardiya düzenine göre kapalı saate düşenler. 762 b: saatler aynen yayınlandığı için taslak
// kurulduktan sonra değişen düzen burada yakalanır. Yalnız düzene bakılır: ek mesai ve fazla mesai açık saattir, duruş ve izin sayılmaz.
// Işıksız tezgâhta yalnız bütünüyle kapalı gün, tatil kısıtı kapalıysa tatil dışındaki günler kapalıdır. Süre işin ayarsız süresidir (motor
// ayarı kısaltabilir); iş başka istasyondaysa süresi oranınkidir, yalnız uçlarına bakılır.
async function kapaliSaatIsleri(db: Db, b: Baglam, degisen: readonly YerlesimSatiri[]): Promise<KapaliSaatIsi[]> {
  const yerler = degisen.filter((y) => y.isEmriId > 0).flatMap((y) => {
    const is = b.isler.get(y.isEmriId)!;
    return (bolunmus(y) ? y.parcalar! : [{ ...y, adet: null }]).map((p) => {
      const yerinde = is.durum === 'planli' && b.kaynaklar.get(kaynakAnahtari(p.kaynak))?.istasyon?.id === is.istasyonId;
      const ayarsiz = p.adet !== null ? parcaSuresi(is, p.adet, false) : is.sureDk === null ? null : is.sureDk - (is.ayarDk ?? 0);
      return { is, kaynak: p.kaynak, baslangic: dk(b, p.baslangic), bitis: dk(b, p.bitis), gerekDk: yerinde && ayarsiz !== null ? ayarsiz / verimi(b)(p.kaynak) : null };
    });
  }).filter((x) => x.bitis > 0 && x.bitis < b.gun0 + TAKVIM_GUN * GUN_DK);
  if (yerler.length === 0) return [];
  const istekler: TakvimKaynagi[] = yerler.flatMap(({ is, kaynak }) => [kaynak, ...(kaynak.tur === 'kisi' && is.istasyonId != null ? [{ ...kaynak, istasyonId: is.istasyonId }] : [])]);
  const okunan = await takvimleriOku(db, b.simdi, istekler, true);
  const calisma = (await s.planlamaKaydi(db, `${DURUM_ANAHTARI}:planlama`))?.deger;
  const isiksiz = isiksizTezgahlar(calisma);
  const cevrilen = await ekMesaiTakvimde(db, b.hedef, b.simdi, takvimleriCevir(okunan, b.simdi));
  for (const [anahtar, t] of cevrilen.takvimler) {
    if (t === null) continue;
    const gunleri = okunan.get(anahtar)!.gunler.filter((g) => (isiksiz.has(anahtar) && g.dakika > 0) || (b.kapali.has('tatil') && g.kapali !== null));
    if (gunleri.length > 0) cevrilen.takvimler.set(anahtar, araliklaraEkle(t, gunleri.map((g) => { const bas = (tesisGunBasi(g.tarih) - b.simdi) / DK; return { baslangic: bas, bitis: bas + GUN_DK }; })));
  }
  const t = isTakvimi({ ...b, ...cevrilen });
  const kapali = yerler.filter((y) => (cevrilen.takvimler.get(kaynakAnahtari(y.kaynak)) ?? null) !== null && kapaliSaatte(t(y.kaynak, y.is.id), y, y.gerekDk, YUVARLAMA_DK));
  return kapali.map((y) => ({
    isEmriId: y.is.id, emirNo: y.is.emirNo, opNo: y.is.opNo, kaynak: kaynakMetni(b, y.kaynak), baslangic: tarih(b, y.baslangic).toISOString(), bitis: tarih(b, y.bitis).toISOString(),
  })).sort((x, y) => x.baslangic.localeCompare(y.baslangic) || x.isEmriId - y.isEmriId);
}
const kapaliSaatOzeti = (l: readonly KapaliSaatIsi[], enCok: number): string =>
  `${l.slice(0, enCok).map((x) => `${x.emirNo} OP ${String(x.opNo)} (${x.kaynak}, ${tesisSaati(new Date(x.baslangic))})`).join(', ')}${l.length > enCok ? ` ve ${String(l.length - enCok)} iş daha` : ''}`;

// 3669: canlıya almadan önce sıra denetimi, yazmadan (canliyaAl ile aynı küme ve aynı denetim). Sahip ya da canlıya alma yetkilisi okur.
// Onaydaki senaryoda kapalı liste gönderildiği andakidir (onaylayan gönderenin gördüğünü görür); açıkta çalışmanın bugünkü listesi.
export async function canliyaAlOnizlemesi(db: Db, k: Kullanici, id: number): Promise<CanliyaAlOnizlemesiCevabi> {
  const x = await s.senaryo(db, id);
  if (!x) throw bulunamadi('Senaryo bulunamadı.');
  if (x.acanKisiId !== k.id && !islemVarMi(k, 'plan.canliya-al')) throw yetkiYok(BASKASININ_TASLAGI);
  if (x.durum !== 'acik' && x.durum !== 'onayda') throw cakisma('Senaryo kapanmış; önizleme yalnız açık ya da onaydaki senaryo için.');
  const b = await baglamKur(db, k, id);
  const taslak = await s.yerlesimler(db, id);
  const canliSatirlari = await s.yerlesimler(db, null);
  const uyarilar = cikmayanUyarilari((await canlidaKalanlar(db, k, b, id, await s.degisiklikler(db, [id]), canliSatirlari)).cikmayan);
  const { degisen, baslamisKayan } = canliyaGecisKumesi(b, canliSatirlari, taslak, await calisanBolmeleri(db, b, taslak));
  const ihlaller = siraIhlalleri(b, taslak.map((y) => yerOf(b, y)), new Set([...degisen, ...baslamisKayan].map((y) => b.isler.get(y.isEmriId)?.uretimEmriId ?? 0)));
  const kapaliSaat = await kapaliSaatIsleri(db, b, degisen);
  const kapali = x.durum === 'onayda' ? (await s.onayaGonderilenKapali(db, id)) ?? [...b.kapali] : [...b.kapali];
  const kilitYetkisi = islemVarMi(k, 'plan.kilitle');
  const kilitliVar = ihlaller.some((i) => i.kilitli && i.oncul !== null);
  const oneri = !kilitliVar ? { oneri: null, neden: null }
    : x.durum !== 'acik' ? { oneri: null, neden: 'Onaydaki taslakta kilit kaydırılamaz; önce taslağı geri alın.' }
    : x.acanKisiId !== k.id ? { oneri: null, neden: BASKASININ_TASLAGI }
    : !kilitYetkisi ? { oneri: null, neden: 'Kilitli adımı kaydırmak plan kilitleme yetkisi ister.' }
    : kaydirmaOnerisi(b, taslak.map((y) => yerOf(b, y)), new Set([...degisen, ...baslamisKayan].map((y) => b.isler.get(y.isEmriId)?.uretimEmriId ?? 0)));
  return {
    kapali: kapali.sort(),
    kilitYetkisi,
    oneri: oneri.oneri,
    oneriNedeni: oneri.neden,
    ihlaller: ihlaller.map((i) => ({
      isEmriId: i.is.id, emirNo: i.is.emirNo, opNo: i.is.opNo, k: null, kilitli: i.kilitli, baslangic: tarih(b, i.y.baslangic).toISOString(),
      oncul: i.oncul === null ? null : { emirNo: i.oncul.is.emirNo, opNo: i.oncul.is.opNo, k: null, bitis: tarih(b, i.oncul.bitis).toISOString() },
      farkDk: i.oncul === null ? null : Math.round(i.oncul.bitis) - Math.round(i.y.baslangic),
    })),
    ...(kapaliSaat.length > 0 ? { kapaliSaat } : {}),
    ...(uyarilar.length > 0 ? { uyarilar } : {}),
  };
}

// 5682: kontrol lotlarına bölünmüş kalite adımı planda ayrıca bölünmez; taslak, adım lotlara bölünmeden önce açılmış olabilir. Lota bölme de emri
// kilitler: ikisi aynı anda geçmez.
async function lotluAdimBolunmesin(db: Db, b: Baglam, bolunen: readonly number[]): Promise<void> {
  if (bolunen.length === 0) return;
  await toplamEmirleriniKilitle(db, bolunen);
  const lotlu = [...await kontrolLotluAdimlar(db, bolunen)];
  if (lotlu.length > 0) throw cakisma(`Kontrol lotlarına bölünmüş kalite adımı planda ayrıca bölünmez: ${lotlu.map((x) => isMetni(b, x)).join(', ')}. Taslakta bölmeyi kaldırın ya da lotları birleştirin.`);
}
export async function canliyaAl(db: Db, k: Kullanici, id: number, g: { surum: number; cakismalariKabul: boolean; acilMusteriler?: readonly { degisiklikId: number; firmaId: number }[]; baslayanlar?: 'sabitle'; dortSaatGerekcesi?: string | null; kapaliSaatKabul?: readonly number[] | undefined }): Promise<CanliyaAlCevabi> {
  // Kilit sırası: önce plan sürümü, sonra taslak (502 a). Eşzamanlı ikinci canlıya alma birincinin bitmesini bekler; birinci onun taslağını
  // kardeş olarak kapattıysa ikinci anlamlı 409 alır. Ters sıra kilitlenme ya da zamanlamaya bağlı sonuç verirdi.
  await s.planSurumu(db, 'tek');
  const once = await s.senaryo(db, id, true);
  if (once?.durum === 'vazgecildi' && once.tabanPlanSurumu !== await s.planSurumu(db)) {
    throw cakisma('Bu taslak, aynı canlı plandan açılmış başka bir taslak canlıya alındığı için kapandı; canlı planla yeni taslak açın.');
  }
  const { x, dortGozsuz } = await onayGecisi(db, k, id, g.surum, 'canliya-al');
  const defter = await s.degisiklikler(db, [id]);
  const bekleyen = defter.filter((d) => BENZETIM.has(d.tur) && !CANLIYA_GECEN.has(d.tur));
  const kapanan = defter.filter((d) => d.tur === 'gun_kapat');
  // Kapalı gün bütün tesisin takvimidir: canlıya alan vardiya yazma yetkisini de taşır (yetki genişlemez).
  if (kapanan.length > 0 && !islemVarMi(k, 'vardiya.yaz')) throw yetkiYok('Taslakta kapalı gün denemesi var; canlıya almak vardiya yazma yetkisi de ister. Denemeyi kaldır ya da yetkili kişiye bırak.');
  // Acil sipariş canlıda taslak sipariş olur (286 b): canlıya alan sipariş yazma yetkisini de taşır, her deneme için müşteri seçer.
  const aciller = defter.filter((d) => d.tur === 'acil_emir');
  if (aciller.length > 0 && !islemVarMi(k, 'siparisler.yaz')) throw yetkiYok('Taslakta acil sipariş denemesi var; canlıya almak sipariş yazma yetkisi de ister. Denemeyi kaldır ya da yetkili kişiye bırak.');
  const musteri = new Map((g.acilMusteriler ?? []).map((m) => [m.degisiklikId, m.firmaId]));
  const musterisiz = aciller.filter((d) => !musteri.has(d.id));
  if (musterisiz.length > 0) throw dogrulama(`Acil sipariş denemesi için müşteri seçilmeli: ${musterisiz.map((d) => d.ozet).join('; ')}.`, 'acilMusteriler');
  if (bekleyen.length > 0) {
    throw gecersiz(`Bu taslakta sahibi modül bağlanınca canlıya alınabilecek ${bekleyen.length} deneme var (${bekleyen.map((d) => d.ozet).join('; ')}); önce onları kaldır.`);
  }
  const surum = await s.planSurumu(db, 'tek');
  if (surum !== x.tabanPlanSurumu && !g.cakismalariKabul) {
    throw cakisma('Senaryo açıldıktan sonra canlı plan değişti; onaylayarak canlıya al.',
      { neden: CANLI_DEGISTI, tabanSurumu: x.tabanPlanSurumu, canliSurumu: surum } satisfies CanliDegistiAyrintisi);
  }
  // B-2483-1: onaylanan "canlı değişti"de yalnız taslağın değiştirdikleri canlıya geçer; arada canlıya giren yer, iş ve ayar korunur.
  if (surum !== x.tabanPlanSurumu) await canliyaTemellendir(db, id, defter);
  // Çıkarılan işin emri okunmadan önce kilitlenir: aynı anda başlatma biter ya da canlıya almayı bekler, başlayan iş aşağıda görülür.
  const cikan = cikarmaKaydi(defter);
  if (cikan.length > 0) await toplamEmirleriniKilitle(db, [...(await isEmriZamanlari(db, cikan.map((c) => c.isEmriId))).keys()]);
  const b = await baglamKur(db, k, id);
  const canli = await s.yerlesimler(db, null);
  const duran = await canlidaKalanlar(db, k, b, id, defter, canli);
  if (duran.idler.length > 0) await s.canlidanAl(db, id, duran.idler);
  let taslak = await s.yerlesimler(db, id);
  // 984 a: taslak açıldıktan sonra başlayan işle aynı makinede çakışan taslak işi varsa taslak onu bilmeden dizilmiştir. Planlamacı isterse
  // çalışan iş şimdiye sabitlenir ve o makinelerin taslak kuyruğu yeniden dizilir; istemezse canlıya alınmaz.
  const baslayan = once ? sonradanBaslayanlar(b, once.acilma, canli, taslak) : [];
  if (baslayan.length > 0) {
    if (g.baslayanlar !== 'sabitle') {
      const isler = baslayan.map((x) => { const i = b.isler.get(x.isId)!; return { emirNo: i.emirNo, opNo: i.opNo }; });
      throw cakisma(`Taslak açıldıktan sonra başlayan iş var (${isler.map((x) => `${x.emirNo} OP ${x.opNo}`).join(', ')}); taslakta o makinede onunla çakışan iş var. Çalışan işi şimdiye sabitleyip kalan işleri yeniden dizerek canlıya alın.`,
        { neden: SONRADAN_BASLAYAN, isler } satisfies SonradanBaslayanAyrintisi);
    }
    await baslayanlariSabitle(db, k, b, id, baslayan, taslak);
    taslak = await s.yerlesimler(db, id);
  }
  // Çalışan iş yalnız aynı kaynakta elle sıralanmışsa canlıya geçer (A4); makinesi değişmez, başka yerleşim farkı canlıyı ezmez.
  const { siralanmisCalisan, degisebilir, degisen, baslamisKayan } = canliyaGecisKumesi(b, canli, taslak, await calisanBolmeleri(db, b, taslak));
  // Bölünmüş işte her parçanın kaynağı denetlenir.
  const kaynaklari = (y: YerlesimSatiri) => (bolunmus(y) ? y.parcalar!.map((p) => p.kaynak) : [y.kaynak]);
  for (const c of canli) if (degisebilir(c.isEmriId) && kaynaklari(c).some((kk) => !izinliMi(b, b.kaynaklar.get(kaynakAnahtari(kk)) ?? null))) throw kapsamDisi();
  for (const y of taslak) if (degisebilir(y.isEmriId)) for (const kk of kaynaklari(y)) await kaynakDenetle(db, b, kk);
  // 308 b: sıraya aykırı adım canlıya geçmez. Yalnız taslakta yeri değişen adımların emirlerine bakılır: canlıda önceden kalmış aykırılık
  // başka emirlerin canlıya alınmasını durdurmaz.
  // 3600 (R2): başlamış işin yeni yeri öncülden sonra gelir; ardılı yerinde kaldıysa o emir de denetlenir (canliyaGecisKumesi).
  const sira = siraIhlali(b, taslak.map((y) => yerOf(b, y)), new Set([...degisen, ...baslamisKayan].map((y) => b.isler.get(y.isEmriId)?.uretimEmriId ?? 0)));
  if (sira !== null) throw cakisma(`Taslakta sıraya aykırı adım var: ${sira} Düzeltmeden canlıya alınmaz.`);
  // 762 b: canlıya alma yeniden dizmez; onaylanan taslağın saatleri aynen yayınlanır. Geçmişte kalan başlangıç terminalde gerçek saatle
  // kaydedilir. 168 b: sunucu motoru kayıtlıyken vardiyası tanımsız tezgâhtaki taslak yeri canlıya geçmez; canlıdaki hâli kalır.
  // Önceden motora giden kuyruk işiyle aynı küme: planlı (ya da sıralanmış çalışan), kilitsiz, dondurulmamış, bölünmemiş makine işi.
  // 4931: vardiyası sonradan kaldırılan tezgâhın işi sessizce geride kalmaz; aşağıda kapalı saat olarak sorulur.
  const kapaliSaatIsi = await kapaliSaatIsleri(db, b, degisen);
  const sorulacak = new Set(kapaliSaatIsi.map((x) => x.isEmriId));
  const vardiyasiz = new Set(planMotoru === null ? [] : taslak.filter((y) => y.isEmriId >= 0 && y.kaynak.tur === 'makine' && !sorulacak.has(y.isEmriId)
    && (b.isler.get(y.isEmriId)?.durum === 'planli' || siralanmisCalisan.has(y.isEmriId)) && !y.kilitli && !y.dondurulmus && !bolunmus(y)
    && (b.takvimler.get(kaynakAnahtari(y.kaynak)) ?? null) === null).map((y) => y.isEmriId));
  taslak = taslak.filter((y) => !vardiyasiz.has(y.isEmriId));
  // 772 a: yalnız taslakta yeri değişen gerçek işlere bakılır (308 b gibi); denemeden doğan iş emrinin malzemesi canlıda yoktur.
  await eksikStokDenetle(db, id, degisen.filter((y) => y.isEmriId >= 0 && !vardiyasiz.has(y.isEmriId)).flatMap((y) => {
    const is = b.isler.get(y.isEmriId);
    return is ? [{ uretimEmriId: is.uretimEmriId, emirNo: is.emirNo, opNo: is.opNo }] : [];
  }));
  // Yersiz bölme de canlıya geçer (taslakta ya da canlıda yalnız bölmesi olan iş).
  const yersizler = [...b.yersiz.keys(), ...(await s.yersizBolmeler(db, null)).keys()];
  const sonradan = new Set(sonradanAcilanlar(b, x.acilma, taslak));
  const idler = [...new Set([...canli.map((y) => y.isEmriId), ...taslak.map((y) => y.isEmriId), ...yersizler])].filter((x) => degisebilir(x) && !vardiyasiz.has(x) && !sonradan.has(x));
  // 248 a: canlıya geçecek plan, taslağın getirdiği bütün ihlallerle denetlenir (taslak önceden açılmış olsa da).
  const gecen = new Set(idler);
  // 990 a: zorunlu durumda canlıya alan gerekçeyle aşar; aşılan işler ve gerekçe canlıya alma onay kaydına yazılır.
  const dortSaat = dortSaatIhlalleri(planYerleri(b, canli), planYerleri(b, [...canli.filter((y) => !gecen.has(y.isEmriId)), ...taslak.filter((y) => gecen.has(y.isEmriId))]), planliMi(b), calisirMi(b));
  const gerekce = dortSaatGerekcesi(g.dortSaatGerekcesi);
  if (dortSaat.length > 0 && gerekce === null) throw dortSaatReddi(b, dortSaat[0]!);
  const asmaKaydi = dortSaat.length > 0 ? `4 saat kuralı aşıldı (${dortSaat.map((i) => isMetni(b, i.isEmriId)).join(', ')}): ${gerekce!}` : null;
  // B-2483-2 (P5, PL-01): canlıya geçecek birleşik planda (canlıda kalan + taslaktan gelen) aynı makine ya da kişide üst üste binme olmaz.
  // 308 b gibi yalnız taslakta yeri değişen işlerin çakışmasına bakılır: canlıda önceden kalmış çakışma canlıya almayı durdurmaz.
  const birlesik = [...canli.filter((y) => !gecen.has(y.isEmriId)), ...taslak.filter((y) => gecen.has(y.isEmriId))].filter((y) => y.isEmriId > 0);
  const ust = ustUsteBinen(b, birlesik.map((y) => yerOf(b, y)), new Set(degisen.map((y) => y.isEmriId)));
  if (ust !== null) {
    throw cakisma(`Canlıya geçecek planda ${kaynakMetni(b, ust[0].kaynak)} üzerinde ${isMetni(b, ust[0].isEmriId)} ile ${isMetni(b, ust[1].isEmriId)} üst üste biniyor; taslağı düzeltmeden canlıya alınmaz.`);
  }
  // Denemenin kapattığı gün de kapalı saattir. Öteki retlerden sonra sorulur: düzeltilecek plan için onay istenmez.
  const kapaliSaat = kapaliSaatIsi.filter((x) => gecen.has(x.isEmriId));
  const goruldu = new Set(g.kapaliSaatKabul);
  if (kapaliSaat.some((x) => !goruldu.has(x.isEmriId))) {
    throw cakisma(`Vardiya düzenine göre kapalı saate düşen iş var: ${kapaliSaatOzeti(kapaliSaat, 5)}. Planı yeniden kurun ya da işleri bu saatlerle yayınlamayı onaylayın.`,
      { neden: KAPALI_SAAT, isler: kapaliSaat } satisfies KapaliSaatAyrintisi);
  }
  const kapaliSaatKaydi = kapaliSaat.length > 0 ? `Kapalı saatte yayınlanan iş (${String(kapaliSaat.length)}): ${kapaliSaatOzeti(kapaliSaat, 3)}`.slice(0, 240) : null;
  await lotluAdimBolunmesin(db, b, [...new Set([...yersizler, ...taslak.filter((y) => bolunmus(y)).map((y) => y.isEmriId)])].filter((x) => x > 0 && gecen.has(x) && !canli.some((y) => y.isEmriId === x && bolunmus(y))));
  await payYerleriDegisirken(db, idler.filter((x) => x > 0), () => s.canliyaYaz(db, id, idler, k.id));
  // Planlanandan önce başlamış işin canlı satırı gerçek yerine çekilir ki satırı doğrudan okuyan ekranlar da onu görsün. Başka tezgâhta süren işin
  // saati planlandığı tezgâha yazılmaz; bütün adedi başlama anında sayılmış işin süresi yoktur.
  for (const y of [...canli.filter((x) => !gecen.has(x.isEmriId)), ...taslak.filter((x) => gecen.has(x.isEmriId))]) {
    const a = ayniKaynak(kaynakOf(b, y), y.kaynak) ? gerceklesenAralik(b, y) : null;
    if (a !== null && a.bitis > a.baslangic && dk(b, y.baslangic) > a.baslangic + ILERI_SIRA_DK) await s.canliYeriniYaz(db, y.isEmriId, { baslangic: tarih(b, a.baslangic), bitis: tarih(b, a.bitis) }, k.id);
  }
  await s.fasonDonusleriniCanliyaYaz(db, id);
  // 4531 D3: SmartES'in yönettiği emir salt okunurdur (kaynağı ve önceliği SmartES'te); plan yerini tutar, emre yazmaz.
  const oncelikler = defter.filter((x) => x.tur === 'oncelik').map((d) => d.veri as unknown as { emirId: number; oncelik: number });
  const smartesten = await smartesYonetilenEmirler(db, [
    ...new Set([...taslak.flatMap((y) => { const is = b.isler.get(y.isEmriId); return is ? [is.uretimEmriId] : []; }), ...oncelikler.map((v) => v.emirId)]),
  ]);
  for (const y of taslak) {
    const is = b.isler.get(y.isEmriId);
    if (is && !smartesten.has(is.uretimEmriId) && is.durum === 'planli' && (!is.kaynak || !ayniKaynak(is.kaynak, y.kaynak))) await isEmriKaynagiYaz(db, k, y.isEmriId, y.kaynak);
  }
  // Takvimde zaten olan gün (resmî tatil ya da kapalı) üstüne yazılmaz: gün sonra kaldırılınca tatil de kaybolurdu.
  const varolan = new Set((kapanan.length > 0 ? await takvimGunleri(db) : []).map((g) => g.tarih));
  for (const d of kapanan) {
    const tarih = String((d.veri as { tarih: string }).tarih);
    if (!varolan.has(tarih)) await gunYaz(db, k, { tarih, tur: 'kapali', ad: 'Plan stüdyosu' });
  }
  for (const v of oncelikler) if (!smartesten.has(v.emirId)) await emirOnceligiYaz(db, k, v.emirId, v.oncelik);
  for (const d of defter.filter((x) => x.tur === 'makine_ariza')) {
    const v = d.veri as unknown as { makineId: number };
    await makineDurumuYaz(db, k, v.makineId, { durum: 'ariza', aciklama: `Plan stüdyosu: ${x.ad}`.slice(0, 200) });
  }
  for (const d of aciller) {
    const v = d.veri as unknown as AcilVeri;
    const sp = await taslakSiparisAc(db, k, {
      firmaId: musteri.get(d.id)!, termin: v.teslim, satirlar: [{ malzemeNo: v.malzemeNo, miktar: String(v.adet) }], aciklama: `Plan stüdyosu acil sipariş (${x.ad})`,
    });
    await s.degisiklikVerisiYaz(db, d.id, { ...v, siparisId: sp.id });
  }
  await s.ayariCanliyaYaz(db, id, k.id);
  await s.ekMesaiCanliyaYaz(db, id);
  const yeniSurum = await s.planSurumuArtir(db);
  // 33 a: taban, yeni canlı sürümle yazılır; tabanı olan adım atlanır.
  await s.tabanYaz(db, id, idler.flatMap((i) => {
    const u = b.isler.get(i)?.uretimEmriId;
    return u === undefined || i < 0 ? [] : [{ isEmriId: i, uretimEmriId: u }];
  }), k.id);
  await olcumYaz(db, b, id, k.id, canli, gecen, vardiyasiz.size);
  const onayMetni = [kapaliSaatKaydi, asmaKaydi].filter((x) => x !== null).join('. ') || null;
  await s.onayKaydiEkle(db, id, 'canliya_al', k.id, onayMetni?.slice(0, DORT_SAAT_GEREKCE_EN_COK) ?? null, dortGozsuz, (await s.onayaGonderilenKapali(db, id)) ?? [...b.kapali]);
  await s.defterYaz(db, k.id, [onayDefterSatiri('canliya-alindi', x, { ayrinti: [`Sürüm ${String(yeniSurum)}`, onayMetni].filter(Boolean).join('. ') })]);
  if (x.durum === 'onayda') await onaySonucuBildir(db, id, x.ad, 'onaylandi', k.id);
  await s.senaryoKapat(db, id, 'canliya_alindi', k.id);
  await kardesleriKapat(db, k, id, x.tabanPlanSurumu);
  await planIhtiyaclariniBildir(db);
  const uyarilar = cikmayanUyarilari(duran.cikmayan);
  return { ...await senaryolar(db, k), ...(uyarilar.length > 0 ? { uyarilar } : {}) };
}

// 1470 a: canlıya almanın ölçümü, yeni canlı plan yazıldıktan sonra aynı işlemde. Önceki canlıyla fark yalnız geçen işlerde sayılır;
// gösterge plan sayfasınınkiyle aynı hesaptır (geciken, zamanında yüzdesi, ağırlıklı gecikme).
async function olcumYaz(db: Db, b: Baglam, senaryoId: number, kisiId: number, eskiCanli: readonly YerlesimSatiri[], gecen: ReadonlySet<number>, vardiyasizIs: number): Promise<void> {
  const olcumYeri = (y: YerlesimSatiri) => { const x = yerOf(b, y); return { isEmriId: x.isEmriId, kaynak: kaynakAnahtari(x.kaynak), baslangic: x.baslangic, bitis: x.bitis }; };
  const yeniCanli = (await s.yerlesimler(db, null)).filter((y) => y.isEmriId > 0);
  const yeni = yeniCanli.map(olcumYeri);
  const isler = [...b.isler.values()].filter((i) => i.id > 0 && planlanacak(i));
  const yerli = new Set(yeni.map((y) => y.isEmriId));
  const g = gosterge(b, yeniCanli.map((y) => yerOf(b, y)));
  const d = degisimler(eskiCanli.filter((y) => y.isEmriId > 0).map(olcumYeri), yeni, gecen);
  const ilkIs = new Map<number, Is>();
  for (const i of isler) if (!ilkIs.has(i.uretimEmriId)) ilkIs.set(i.uretimEmriId, i);
  const gelirsiz = [...ilkIs.values()].filter((i) => (i.siparisSatiriId == null ? null : b.siparisSatirlari.get(i.siparisSatiriId)?.tutar ?? null) === null).length;
  const teslimler = emirBilgileri(b, isler);
  const donusler = new Map([...donuslerDk(b, yeniCanli.map((y) => yerOf(b, y)))].map(([id, bitis]) => [id, { bitis, termin: teslimler.get(id)!.teslim }]));
  await s.olcumYaz(db, {
    senaryoId, yazanKisiId: kisiId, toplamIs: isler.length, yerlesmeyenIs: isler.filter((i) => !yerli.has(i.id)).length, gecikenEmir: g.geciken,
    zamanindaYuzde: g.zamanindaYuzde, agirlikliGecikmeSaat: g.agirlikliGecikmeSaat, degisenIs: d.degisen, yakinDegisenIs: d.yakinDegisen, yeniIs: d.yeni,
    vardiyasizIs, gelirsizEmir: gelirsiz,
  }, emirBitisleri(isler.map((i) => ({ id: i.id, uretimEmriId: i.uretimEmriId, teslim: i.teslim })), yeni, donusler).map((e) => ({
    uretimEmriId: e.uretimEmriId, tahminiBitis: e.bitis === null ? null : new Date(b.simdi + e.bitis * DK), termin: e.termin === null ? null : e.termin.slice(0, 10),
  })));
}

// 984 a: taslağın açılışından sonra terminalde başlayan iş, taslakta yeri ya da kaynağı canlıdan farklı bir iş onun gerçek aralığıyla
// (başlangıçtan kalanının bitişine) aynı makinede çakışıyorsa. Taslak çalışan işi hesaba katmışsa (iş ardına dizilmişse) uyarı yoktur.
function sonradanBaslayanlar(b: Baglam, acilma: string, canli: readonly YerlesimSatiri[], taslak: readonly YerlesimSatiri[]): { isId: number; makineId: number }[] {
  const t0 = Date.parse(acilma);
  const canliYeri = new Map(canli.map((c) => [c.isEmriId, c]));
  const degisti = (y: YerlesimSatiri) => { const c = canliYeri.get(y.isEmriId); return !c || !ayniKaynak(c.kaynak, y.kaynak) || c.baslangic.getTime() !== y.baslangic.getTime(); };
  return [...b.isler.values()].flatMap((i) => {
    const m = b.fiili.get(i.id) ?? i.kaynak;
    if (i.durum !== 'basladi' || !i.adimBaslama || !(Date.parse(i.adimBaslama) > t0) || m === null || m.tur !== 'makine') return [];
    const a = calisanAraligi(b, i.id, m, 0);
    if (a === null) return [];
    const cakisan = taslak.some((y) => y.isEmriId !== i.id && b.isler.get(y.isEmriId)?.durum === 'planli' && ayniKaynak(y.kaynak, m) && degisti(y)
      && ustUsteBinerMi({ baslangic: dk(b, y.baslangic), bitis: dk(b, y.bitis) }, a));
    return cakisan ? [{ isId: i.id, makineId: m.id }] : [];
  });
}

// 984 a: çalışan iş taslakta gerçek başlangıcından kalanının bitişine yazılır, makinesinde ilk sıradadır (canlıya geçer, A4); kalanı
// bilinmiyorsa taslaktaki yeri kalkar. Makinelerinin taslaktaki planlı, kilitsiz, dondurulmamış, bölünmemiş işleri taslaktaki sırayla
// sunucu motoruna gider; motor onları çalışan işin kalanından sonra dizer.
async function baslayanlariSabitle(db: Db, k: Kullanici, b: Baglam, id: number, baslayan: readonly { isId: number; makineId: number }[], taslak: readonly YerlesimSatiri[]): Promise<void> {
  if (planMotoru === null) throw gecersiz('Çalışan işi sabitleyip yeniden dizmek sunucu motoruyla yapılır; taslağı planlama ekranında yeniden kurun.');
  const calisan = new Set(baslayan.map((x) => x.isId));
  for (const x of baslayan) {
    const kaynak: Kaynak = { tur: 'makine', id: x.makineId }, a = calisanAraligi(b, x.isId, kaynak, 0);
    const is = b.isler.get(x.isId)!;
    if (a === null) { await s.yerlesimleriSil(db, id, [x.isId]); continue; }
    await yerYaz(db, b, id, {
      isEmriId: x.isId, kaynak, baslangic: tarih(b, a.baslangic), bitis: tarih(b, a.bitis), kilitli: false, dondurulmus: false, elleSira: 1,
      elleIstasyonId: rotaIstasyonu(b, is), elleKaynak: false,
    });
  }
  const kuyruklar = [...new Set(baslayan.map((x) => x.makineId))].map((makineId) => ({
    makineId,
    // 3050 a: bekleyen emrin adımı kuyruğa girmez; kayıtlı yeriyle sabit kalır (motor kendiliğinden taşımaz).
    isler: taslak.filter((y) => !calisan.has(y.isEmriId) && y.kaynak.tur === 'makine' && y.kaynak.id === makineId && b.isler.get(y.isEmriId)?.durum === 'planli'
      && !b.bekleyenEmirler.has(b.isler.get(y.isEmriId)!.uretimEmriId) && !y.kilitli && !y.dondurulmus && !bolunmus(y)).sort((p, q) => p.baslangic.getTime() - q.baslangic.getTime())
      .map((y) => ({ isId: y.isEmriId, onizleme: { baslangic: y.baslangic.toISOString(), bitis: y.bitis.toISOString() } })),
  }));
  const m = await sunucuMotoru(db, b, id, kuyruklar);
  if (m.yerlesmez.size > 0) await s.yerlesimleriSil(db, id, [...m.yerlesmez]);
  // Sabitlenen çalışan iş ve yeri kalkan iş de defterdedir (B-2483-1: defter taslağın değiştirdiği işlerin tek listesidir).
  const idler: number[] = [...calisan];
  for (const q of kuyruklar) {
    for (const { isId } of q.isler) {
      const y = m.yer.get(isId), eski = taslak.find((x) => x.isEmriId === isId)!;
      if (y === undefined) continue;
      await yerYaz(db, b, id, { ...eski, kaynak: { tur: 'makine', id: q.makineId }, ...y, parcalar: [] });
      idler.push(isId);
    }
  }
  const adlar = baslayan.map((x) => isMetni(b, x.isId)).join(', ');
  await s.degisiklikEkle(db, id, { tur: 'sirala', ozet: `Canlıya alırken çalışan iş şimdiye sabitlendi (${adlar}), makinesinin kuyruğu yeniden dizildi`, isEmriIdleri: idler }, k.id);
  // Yeri kalkan işi planlamacı seçmemiş olabilir (4880): her biri nedeniyle ayrı satırdır.
  const nedenler = new Map([...motorunNedenleri(m)].map(([isId, neden]) => { const i = b.isler.get(isId); return [isId, adsizNeden((i === undefined ? null : kendiNedeni(b, i)) ?? neden)]; }));
  for (const x of m.yerlesmez) {
    await s.degisiklikEkle(db, id, { tur: 'sirala', ozet: `Canlıya alırken yeri kalktı: ${isMetni(b, x)}. ${nedenler.get(x) ?? ''}`.trim().slice(0, 300), isEmriIdleri: [x] }, k.id);
  }
}

// 502 a: aynı tabandan açılmış öbür açık ve onaydaki taslaklar canlıya alanın adına kapanır; ekranın kapatma yoluyla aynı kayıtlar:
// onaydaki önce onaydan çekilir (onay kaydı), sonra vazgeçilir. Kalsalardı Arkon'da sıraları onay bekler görünürdü.
async function kardesleriKapat(db: Db, k: Kullanici, id: number, taban: number): Promise<void> {
  for (const t of await s.kardesTaslaklar(db, id, taban)) {
    if (t.durum === 'onayda') {
      await s.senaryoDurumYaz(db, t.id, 'onayda', 'acik');
      await s.onayKaydiEkle(db, t.id, 'onaydan_cek', k.id, null);
      await onayBekliyorKapat(db, t.id, k.id, 'geri-cekildi');
    }
    await s.senaryoKapat(db, t.id, 'vazgecildi', k.id);
  }
}

interface AcilVeri { malzemeNo: number; adet: number; teslim: string; revizyonId: number; siparisId?: number; uretimEmriId?: number }

// Stüdyodan açılan taslak sipariş Siparişler'de onaylanınca (kablolama.ts) proje ve emir onaylayanın adına, onayla aynı işlemde açılır (286 b).
// Onaylayan proje ve emir açma yetkisini taşımalıdır (yetki dolaylı yoldan genişlemez); taşımıyorsa hata onayı da geri alır.
export async function acilSiparisOnaylandi(db: Db, olay: { siparisId: number; kullanici: Kullanici }): Promise<void> {
  const d = await s.acilSiparisDenemesi(db, olay.siparisId);
  const v = d?.veri as AcilVeri | undefined;
  if (!d || !v || v.uretimEmriId != null) return;
  if (!islemVarMi(olay.kullanici, 'projeler.yaz') || !islemVarMi(olay.kullanici, 'uretim-emirleri.emir-ac')) {
    throw yetkiYok('Acil plan siparişi; onaylamak için proje ve üretim emri açma yetkisi gerekir.');
  }
  const sp = await siparisKilitliAyrinti(db, olay.siparisId);
  const satir = sp.satirlar[0];
  if (!satir) return;
  // 4612 a: emir kalemin projesinde açılır (yoksa siparişin projesi); eski siparişte bağlı ilk proje, o da yoksa yeni proje.
  const projeId = satir.proje?.id ?? sp.proje?.id ?? (await siparisinProjeleri(db, sp.id))[0]?.id ?? (await siparistenProjeAc(db, olay.kullanici, sp.id, {
    kod: sp.no.toLocaleUpperCase('tr').replace(/[^A-Z0-9._-]/g, '_').slice(0, 24), ad: `Acil sipariş ${sp.no}`, baslangic: null, bitis: null,
    aciklama: 'Plan stüdyosundaki acil sipariş denemesinden', butceTutari: null, butceParaBirimi: null,
  })).projeId;
  const e = await emreKopyala(db, olay.kullanici, v.revizyonId, {
    adet: Number(satir.miktar), teslim: satir.termin ?? sp.termin, oncelik: 1, projeId, siparisSatiriId: satir.id,
  });
  await s.degisiklikVerisiYaz(db, d.id, { ...v, uretimEmriId: e.uretimEmriId });
}

// Canlıya alırken acil sipariş denemesinin müşterisi seçilir (287 b).
export async function musteriSecenekleri(db: Db, ara: string) {
  return { firmalar: await firmaAra(db, { metin: ara, sinir: 20, yalnizAktif: true, tur: 'musteri' }) };
}

/* ---------------- onay (146, 147 a, 148 a) ---------------- */

const onayBaglami = (k: Kullanici, x: Pick<s.SenaryoSatiri, 'durum' | 'acanKisiId'>, gonderen: number | null, dortGozAcik: boolean): OnayBaglami => ({
  durum: x.durum, sahipMi: x.acanKisiId === k.id, gonderenMi: x.durum === 'onayda' && gonderen === k.id,
  studyo: islemVarMi(k, 'plan.studyo'), canliyaAlir: islemVarMi(k, 'plan.canliya-al'), dortGozAcik,
});

// PL-ONAY: geçişin kuralı kurallar.ts'tedir; yetki ve kişi reddi 403, durum reddi 409, okunan sürüm eskiyse 409. Senaryo satırı işlem
// bitene kadar kilitlidir. dortGozsuz: dört göz kapalıyken gönderen kendi taslağını onaylıyor (kayıtta işaretlenir).
async function onayGecisi(db: Db, k: Kullanici, id: number, surum: number, komut: PlanOnayKomutu) {
  const x = await s.senaryo(db, id, true);
  if (!x) throw bulunamadi('Senaryo bulunamadı.');
  const gonderen = (await s.sonOnaylar(db, [id]))[0]?.gonderenKisiId ?? null;
  const b = onayBaglami(k, x, gonderen, await sistemAyariOku(db, 'plan.dort-goz'));
  const red = onayGecisiReddi(komut, b);
  const tanim = PLAN_ONAY_KOMUTLARI[komut];
  if (red !== null) throw (tanim.kim === 'sahip' ? b.studyo : b.canliyaAlir) && x.durum !== tanim.durumdan ? cakisma(red) : yetkiYok(red);
  if (x.surum !== surum) throw eskiSurum();
  return { x, dortGozsuz: tanim.kim === 'onaylayan' && !b.dortGozAcik && b.gonderenMi };
}

// 3334 a (B-2499'u değiştirir): taslak açıldıktan sonra açılan ve taslağın hiç ele almadığı (yeri, bölmesi ve defter kaydı olmayan) iş
// onaya göndermeyi ve canlıya almayı durdurmaz. Kokpit'te plan emir emir kurulur; yeri olmayan emir Plansız kart olarak görünür.
// Bu işler canlıya yazılan kümeye girmez: canlıdaki yeri ve bölmesi olduğu gibi kalır.
function sonradanAcilanlar(b: Baglam, acilma: string, taslak: readonly YerlesimSatiri[]): number[] {
  const an = Date.parse(acilma);
  const bilinen = new Set([...taslak.map((y) => y.isEmriId), ...b.yersiz.keys(), ...b.defter.flatMap((d) => d.isEmriIdleri)]);
  return [...b.isler.values()].filter((i) => i.id > 0 && Date.parse(i.acilma) > an && !bilinen.has(i.id)).map((i) => i.id);
}

// Sahip açık taslağını onaya gönderir; taslak donar (plan yazmaları ona yazılmaz). Not isteğe bağlı.
export async function onayaGonder(db: Db, k: Kullanici, id: number, g: OnayaGonderGovdesi) {
  const { x } = await onayGecisi(db, k, id, g.surum, 'onaya-gonder');
  await s.senaryoDurumYaz(db, id, 'acik', 'onayda');
  await s.onayKaydiEkle(db, id, 'onaya_gonder', k.id, g.not || null, false, [...kapaliKisitlar(((await s.planlamaKaydi(db, `${DURUM_ANAHTARI}:planlama`))?.deger))]);
  await s.defterYaz(db, k.id, [onayDefterSatiri('onaya-gonderildi', x, { ayrinti: g.not })]);
  await onayBekliyorBildir(db, id, x.ad, k.id);
  return senaryolar(db, k);
}

// Sahip onaydaki taslağını geri çeker; taslak yeniden açık olur.
export async function onaydanCek(db: Db, k: Kullanici, id: number, surum: number) {
  const { x } = await onayGecisi(db, k, id, surum, 'onaydan-cek');
  await s.senaryoDurumYaz(db, id, 'onayda', 'acik');
  await s.onayKaydiEkle(db, id, 'onaydan_cek', k.id, null);
  await s.defterYaz(db, k.id, [onayDefterSatiri('onaydan-cekildi', x)]);
  await onayBekliyorKapat(db, id, k.id, 'geri-cekildi');
  return senaryolar(db, k);
}

// Onaylayan onaydaki taslağı nedeniyle sahibine geri gönderir; taslak açık olur, neden sahibine görünür.
export async function geriGonder(db: Db, k: Kullanici, id: number, g: GeriGonderGovdesi) {
  const { x } = await onayGecisi(db, k, id, g.surum, 'geri-gonder');
  await s.senaryoDurumYaz(db, id, 'onayda', 'acik');
  await s.onayKaydiEkle(db, id, 'geri_gonder', k.id, g.neden);
  await s.defterYaz(db, k.id, [onayDefterSatiri('geri-gonderildi', x, { neden: g.neden })]);
  // Neden yalnız taslakta görünür; bildirim ve e-postaya girmez.
  await onaySonucuBildir(db, id, x.ad, 'geri-gonderildi', k.id);
  return senaryolar(db, k);
}

// "Sil" (stüdyo kartı): senaryo kapanır (vazgeçildi); kayıt silinmez (P4).
export async function vazgec(db: Db, k: Kullanici, id: number, surum: number) {
  await acikTaslak(db, k, id, surum);
  await s.senaryoKapat(db, id, 'vazgecildi', k.id);
  return senaryolar(db, k);
}

// Verilen açık işlerin canlı plandaki bitişi (ms), Kokpit'in emir satırıyla aynı: süren iş kalanından hesaplanır (gerceklesenAralik). Bağlam
// (vardiya, kaynak, rota) yalnız planda süren iş varsa kurulur.
export async function canliIsBitisleri(db: Db, acik: readonly PlanIsEmri[]): Promise<Map<number, number>> {
  const yerler = await s.canliYerlesimleri(db, acik.map((i) => i.id));
  const surenler = new Set(acik.filter((i) => calisanKalani(i) !== null).map((i) => i.id));
  const b = yerler.some((y) => surenler.has(y.isEmriId) && !bolunmus(y)) ? await baglamKur(db, null, null) : null;
  return new Map(yerler.map((y) => {
    const a = b === null || !surenler.has(y.isEmriId) ? null : gerceklesenAralik(b, y);
    return [y.isEmriId, a === null ? y.bitis.getTime() : tarih(b!, a.bitis).getTime()];
  }));
}

// Canlı planda geciken emir sayısı, planın geciken göstergesiyle aynı: gösterge geciken için yalnız planlanacak işlere, emrin teslimine ve
// yerleşimin zamanına bakar. Kaynak, vardiya ve rota okunmaz (menü sayacı plan sayfasında sık yenilenir).
export async function canliGecikenSayisi(db: Db): Promise<number> {
  const b = { simdi: Date.now() };
  const ayar = await s.ayarOku(db, null);
  const acik = await planlanacakIsler(db, { taslakDahil: ayar.taslakEmirler });
  const tumSonlar = await emirSonlariOku(db, ayar.taslakEmirler);
  const eksikRevizyon = await girdisiEksikRevizyonlar(db, [...acik, ...tumSonlar].map((i) => i.kaynakRotaRevizyonId));
  const sonlar = tumSonlar.filter((x) => !eksikRevizyon.get(x.kaynakRotaRevizyonId));
  const isler = new Map(acik.filter((i) => !eksikRevizyon.get(i.kaynakRotaRevizyonId)).map((i) => [i.id, i]));
  const emirler = new Map<number, { id: number; teslimDk: number | null; isSayisi: number; donusDk?: number | null }>();
  for (const i of isler.values()) {
    const e = emirler.get(i.uretimEmriId) ?? { id: i.uretimEmriId, teslimDk: teslimDk(b, i.teslim), isSayisi: 0 };
    e.isSayisi += 1;
    emirler.set(i.uretimEmriId, e);
  }
  const yerler = (await s.yerlesimler(db, null)).filter((y) => isler.has(y.isEmriId)).map((y) => yerOf(b, y));
  if (sonlar.length > 0) {
    const bitis = new Map(yerler.map((y) => [y.isEmriId, b.simdi + y.bitis * DK]));
    const disSon = { sonlar, kayitlar: await donusKayitlari(db, null), fasonGun: (await hedefMotorAyari(db, null)).degerler.fasonGun };
    for (const [id, an] of emirDonusleri(disSon, (x) => bitis.get(x) ?? null, b.simdi)) {
      emirler.set(id, { ...(emirler.get(id) ?? { id, teslimDk: teslimDk(b, sonlar.find((x) => x.uretimEmriId === id)!.teslim), isSayisi: 0 }), donusDk: an === null ? null : (an - b.simdi) / DK });
    }
  }
  return gostergeler(isgal(yerler).map((y) => ({ ...y, uretimEmriId: isler.get(y.isEmriId)!.uretimEmriId, anahtar: kaynakAnahtari(y.kaynak), ad: '', istasyon: null })),
    [...emirler.values()], UFUK_DK).geciken;
}

// İkinci menünün sayıları (Reçete ve Rota sayfası plan modülünün en üst ekranıdır): rotası açık ürün, canlıda geciken emir, açık
// senaryo, düşük stoklu kart, katalogdaki operasyon. Üretim emirleri ve malzeme kartı sayısı sahipleri verince (UYUM-BORCU); bilinmeyen
// sayı yazılmaz. Yetkisi olmayan maddenin sayısı null: menü `sayfa.rota` ister, stok sayısı ayrıca stok okuma yetkisi.
export async function menuSayaclari(db: Db, k: Kullanici): Promise<Record<string, number | null>> {
  if (!islemVarMi(k, 'sayfa.rota')) return { rotalar: null, plan: null, studyo: null, stok: null, operasyonlar: null };
  const stokGorur = k.islemler.some((i) => i === 'sayfa.stok' || i.startsWith('stok.'));
  const planGorur = islemVarMi(k, 'plan.oku') || islemVarMi(k, 'plan.yaz');
  return {
    rotalar: await acikRevizyonSayisi(db), plan: planGorur ? await canliGecikenSayisi(db) : null, studyo: planGorur ? await s.acikSenaryoSayisi(db) : null,
    stok: stokGorur ? await dusukStokSayisi(db) : null, operasyonlar: (await operasyonTipleri(db)).length,
  };
}
