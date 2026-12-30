// Satın alma kuralları: saf fonksiyonlar ve sabitler; veritabanı ve saat yok.
import type { FasonParcaHali } from '#paylasilan/sozlesme/fason-parca-hali.ts';
import { KUR_KILIDI, ONCELIKLER, PARA_BIRIMLERI, SIPARIS_GRUBU_EN_AZ, SIPARIS_GRUBU_EN_COK, teklifIstekFormuIcerigi, type KalemBagiCikisi, type OnayFormuBandi, type TeklifIstekFormuIcerigi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { KayitOnayi } from '#paylasilan/kayit-izi.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { istekFormunuReferansaUyarla, TEKLIF_TALEBI_REFERANSI } from '#paylasilan/satin-alma-belgeleri.ts';
import type { SiparisOdemeYontemi } from '#paylasilan/sozlesme/finans.ts';
import { TD_SECILEBILIRLIK, type TdDurumu } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import { siparisKapanisi, TALEP_KAPANIS_ADLARI, type SiparisKapanisi } from '#paylasilan/siparis-kapanisi.ts';
import { kalemVadesi } from '#paylasilan/teklif-kosulu.ts';
import type { FasonIsEmri } from '../uretim-emirleri/disari.ts';
import type { AlimSatiri, AlimTasimasi } from './alim-olayi.ts';
import type { AlternatifZarfi, ZarfSonucu } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import type { Ayarlar, TalepIncelemeDurumu, TalepSebebi, TalepSureci, AlternatifSonucu, HizliKalem, KalemAlternatifKarti, KabulSiniri, TeklifAlternatifi, KartAyrintisi, Kalite, KalemKilidi, Karar, Onay, Talebim, Talep as TalepCikisi, TalepKaydi as Talep, GorunenTalepDurumu, TalepDurumu, TalepStatusu, TalepTuru, TalepYazimi, TedarikTermini, TerminDurumu, TerminTakipSatiri, TeslimDurumu } from '#paylasilan/sozlesme/satin-alma.ts';
import { MALZEMELER_SAYFALARI } from '#paylasilan/sayfalar/malzemeler.ts';
import { gerceklesenPay, gerceklesenSiparisDegeri } from './hesap-kurallar.ts';

export const ISLEM = {
  oku: 'satin-alma.oku', talepAc: 'satin-alma.talep-ac', yaz: 'satin-alma.yaz', planlamaOnayi: 'satin-alma.planlama-onayi', onayla: 'satin-alma.onayla', ayar: 'satin-alma.ayar',
  // Fatura-sipariş bağını satın almayı yazmadan kurar (modul-test K8 a, 2077-3 a): muhasebe başka satın alma kaydı yazmaz.
  faturaBagla: 'satin-alma.fatura-bagla',
  // 3401-1 a: alış fiyatı, teklif ve sipariş tutarı, kg fiyatı, analiz ve bütçe tutarı.
  fiyatOku: 'satin-alma.fiyat-oku',
  // 3696: onaylayan kararı değiştirmez, oneriyle geri gönderir.
  oneriGonder: 'satin-alma.oneri-gonder',
} as const;
export type SatinAlmaIslemi = (typeof ISLEM)[keyof typeof ISLEM];

// Limit tablosu hiç kaydedilmemişse geçerli olan varsayılan; ekranın `merkez/constants.ts` varsayılanıyla aynıdır (testle sabit).
export const VARSAYILAN_ONAY_LIMITLERI: readonly { azamiTutar: string | null; seviye: string }[] = [
  { azamiTutar: '50000', seviye: 'Satın alma uzmanı' },
  { azamiTutar: '250000', seviye: 'Satın alma müdürü' },
  { azamiTutar: '1000000', seviye: 'Genel müdür yardımcısı' },
  { azamiTutar: null, seviye: 'Genel müdür' },
];

// 2397 b: ayar açıkken kararı onaylayan, tutarın düştüğü basamağın ya da bir üst basamağın rolünü taşımalı. Basamağın rolü boşsa
// onaylama yetkisi yeter (varsayılan basamakların rolü yoktur); yönetici rolü her basamağı onaylar. Tutar bilinmiyorsa (kur eksik) en üst basamak gerekir (temkinli).
// Ret serbesttir (dört gözle aynı gerekçe: talebi durdurur, harcama açmaz).
// 3442-7b a: basamağa yazılı kişi, rolü olmasa da o basamağı ve alttakileri onaylar. Rolü ya da kişisi olan basamak denetimlidir.
export function onayKademesiReddi(
  acik: boolean, sonuc: 'onay' | 'ret', tutar: number | null, limitler: readonly OnayLimiti[],
  roller: readonly { id: number; yonetici: boolean }[], kisiId: number,
): string | null {
  if (!acik || sonuc !== 'onay' || limitler.length === 0) return null;
  const sirali = [...limitler].sort((a, b) => azamiSirasi(a) - azamiSirasi(b));
  const j = tutar === null ? -1 : sirali.findIndex((l) => l.azamiTutar === null || tutar <= Number(l.azamiTutar));
  const i = j === -1 ? sirali.length - 1 : j;
  const basamak = sirali[i]!;
  if (!denetimli(basamak) || roller.some((r) => r.yonetici)) return null;
  const ustler = sirali.slice(i);
  const yetkili = new Set(ustler.flatMap((l) => (l.rolId === null ? [] : [l.rolId])));
  if (roller.some((r) => yetkili.has(r.id)) || ustler.some((l) => l.kisiIdleri.includes(kisiId))) return null;
  return `${ILETILER.onayKademesi} Gereken basamak: ${basamak.seviye}.`;
}

export type OnayLimiti = { azamiTutar: string | null; seviye: string; rolId: number | null; kisiIdleri: number[] };
const azamiSirasi = (l: { azamiTutar: string | null }) => (l.azamiTutar === null ? Infinity : Number(l.azamiTutar));
const denetimli = (l: OnayLimiti) => l.rolId !== null || l.kisiIdleri.length > 0;

// 2397 b: rolü göndermeyen basamak rolünü aynı adlı eski basamaktan, yoksa aynı sıradaki eski basamaktan alır. Ekran rolü
// göndermeden kaydeder; basamak adı değişince rol düşüp basamak denetimsiz kalmasın.
// 3442-7b: kişileri göndermeyen kayıt da kişileri aynı yoldan alır.
export function onayLimitRolleri(
  eski: readonly { seviye: string; rolId: number | null; kisiIdleri: readonly number[] }[],
  yeni: readonly { azamiTutar: string | null; seviye: string; rolId?: number | null | undefined; kisiIdleri?: readonly number[] | undefined }[],
): OnayLimiti[] {
  return yeni.map((l, i) => {
    const e = eski.find((x) => x.seviye === l.seviye) ?? eski[i];
    return {
      azamiTutar: l.azamiTutar, seviye: l.seviye,
      rolId: l.rolId !== undefined ? l.rolId : e?.rolId ?? null,
      kisiIdleri: [...new Set(l.kisiIdleri !== undefined ? l.kisiIdleri : e?.kisiIdleri ?? [])].sort((a, b) => a - b),
    };
  });
}

// Basamak, eşik ya da rol değişti mi (sırayla; tutar sayı olarak karşılaştırılır).
export function onayLimitleriDegistiMi(eski: readonly OnayLimiti[], yeni: readonly OnayLimiti[]): boolean {
  return eski.length !== yeni.length || eski.some((e, i) => {
    const y = yeni[i]!;
    const kisi = (l: OnayLimiti) => [...l.kisiIdleri].sort((a, b) => a - b).join(',');
    return e.seviye !== y.seviye || e.rolId !== y.rolId || kisi(e) !== kisi(y) || (e.azamiTutar === null ? y.azamiTutar !== null : y.azamiTutar === null || Number(e.azamiTutar) !== Number(y.azamiTutar));
  });
}

// Basamağa eklenen ve basamaktan çıkan kişiler (basamak adıyla); denetim kaydına gider. Basamak adıyla eşlenir, ad değişmişse sırayla.
export function onayKisisiIzleri(eski: readonly OnayLimiti[], yeni: readonly OnayLimiti[]): { islem: 'eklendi' | 'cikarildi'; basamak: string; kisiId: number }[] {
  const es = (l: OnayLimiti, i: number, liste: readonly OnayLimiti[]) => liste.find((x) => x.seviye === l.seviye) ?? liste[i];
  const iz: { islem: 'eklendi' | 'cikarildi'; basamak: string; kisiId: number }[] = [];
  yeni.forEach((l, i) => { const e = es(l, i, eski); for (const id of l.kisiIdleri) if (!e?.kisiIdleri.includes(id)) iz.push({ islem: 'eklendi', basamak: l.seviye, kisiId: id }); });
  eski.forEach((l, i) => { const y = es(l, i, yeni); for (const id of l.kisiIdleri) if (!y?.kisiIdleri.includes(id)) iz.push({ islem: 'cikarildi', basamak: l.seviye, kisiId: id }); });
  return iz.slice(0, 100);
}

// Denetimsiz (rolsüz ve kişisiz) basamak denetimli basamağın üstünde olamaz: yoksa büyük tutar küçük tutardan gevşek denetlenir.
export function onayLimitiReddi(limitler: readonly OnayLimiti[]): string | null {
  const sirali = [...limitler].sort((a, b) => azamiSirasi(a) - azamiSirasi(b));
  const ilk = sirali.findIndex(denetimli);
  return ilk !== -1 && sirali.slice(ilk).some((l) => !denetimli(l)) ? ILETILER.rolsuzUstBasamak : null;
}

export const ILETILER = {
  talepYok: 'Talep bulunamadı.',
  kgBilinmeyen: (sira: readonly number[]) => `Kalite ve form kartlarda yok (satır ${sira.slice(0, 20).join(', ')}${sira.length > 20 ? ', ...' : ''}); hiçbir fiyat kaydedilmedi.`,
  kgFiyatiYok: 'Kg fiyatı girişi bulunamadı.',
  kgIptalSatiri: 'İptal kaydı iptal edilemez.',
  kgZatenIptal: 'Bu kg fiyatı girişi zaten iptal edildi.',
  yalnizTaslakSilinir: 'Yalnız taslak talep silinir; ilerlemiş talep iptal edilir.',
  emirKapali: 'Üretim emri açık değil: yalnız planlı ya da başlamış emir seçilir.',
  projeEmirli: 'Emre bağlı talebin projesi emirden gelir; proje ayrıca seçilmez.',
  eslemeTekrar: 'Aynı sipariş satırı listede iki kez var.',
  eslemeBaskaSiparis: 'Satır bu faturanın siparişine ait değil.',
  eslemeTutar: 'Tutar sıfırdan büyük olmalı ve en çok iki ondalık taşımalı.',
  eslemeAsim: 'Eşlenen toplam fatura tutarını (KDV hariç) aşıyor.',
  eslemeSiparissiz: 'Bu fatura bir siparişe bağlı değil ya da bulunamadı.',
  eslemeIptal: 'İptal edilmiş fatura eşlenemez.',
  eslemeSurum: 'Bu fatura başka biri tarafından değiştirildi, yeniden yükleyin.',
  eslemeliSatir: 'Bu satır bir faturayla eşlendi (kaldırılmış eşleme dahil); siparişten çıkarılamaz.',
  projeZorunlu: 'Proje seçin. Proje yoksa Planlama açar; sarf, takım ve kalite taleplerinde yılın genel projesi hazır gelir.',
  projeAktifDegil: 'Proje aktif değil: yalnız aktif proje seçilir.',
  birlesmeGenelProje: 'Taleplerden biri genel projeye eski kuralla, öteki yeni kuralla yazılmış; bedelleri ayrı yerlere gider, birleştirilemez.',
  birlesmeProjesi: 'Talepler farklı projelere bağlı; aynı projenin talepleri birleştirilir.',
  idariCevrildi: (no: string) => `Bu idari talep daha önce ${no} satın alma talebine çevrildi.`,
  tedarikciYok: 'Tedarikçi bulunamadı.',
  terminMalzemesiYok: 'Malzeme kartı bulunamadı.',
  terminVar: 'Bu malzemenin termini başka biri tarafından girildi; sayfayı yenileyin.',
  ertelemeSiparisiYok: 'Açık sipariş bulunamadı; sipariş kapanmış ya da teslim alınmış olabilir.',
  katalogYok: 'Katalog kalemi bulunamadı.',
  yetkiYok: 'Bu değişiklik için yetkiniz yok.',
  gecisYok: 'Talep bu durumdan istenen duruma geçemez.',
  talebimSahibiDegil: 'Yalnız kendi açtığınız ya da adınıza açılan talebi düzenleyebilirsiniz.',
  onTalepSatinAlmaya: 'Ön talepleri görme ve talebe çevirme yetkiniz yok.',
  cizimGoremez: 'Bu talebin çizimini göremezsiniz.',
  cizimEklenemez: 'Çizim yalnız taslaktaki kendi talebinize eklenir; sonrasında satın alma ekler.',
  cizimYok: 'Dosya bu talebe bağlı değil.',
  cizimTeklifteKaldirilamaz: 'Teklif isteğiyle tedarikçiye gönderildi; kaldırılamaz.',
  cizimKaynakYok: 'Seçilen çizim ya da dosya bulunamadı ya da görme yetkiniz yok.',
  cizimGuncel: 'Çizim Merkezi\'ndeki yayındaki revizyon zaten bağlı.',
  cizimGuncellenmez: 'Yalnız Çizim Merkezi\'nden eklenen çizim güncellenir.',
  istekFormuYok: 'Teklif isteme formu kurulumda yok; göçleri uygulayın.',
  talebimDuzenlenmez: 'Talep teklif istendikten sonra düzenlenemez; teklif toplanırken güncelleme talebi açın, sonrasında değişikliği satın almaya iletin.',
  guncellemeAsamasi: 'Güncelleme talebi yalnız teklif toplanırken (teklif isteniyor ya da değerlendirmede) açılır; taslağı düzenleyin, sonrası için satın almaya iletin.',
  guncellemeBirlesik: 'Birleştirilmiş talep için güncelleme talebi açılmaz; değişikliği satın almaya iletin.',
  guncellemeBagli: 'Fason adıma ya da parçaya bağlı kalemi olan talep için güncelleme talebi açılmaz; değişikliği satın almaya iletin.',
  guncellemesiOlanSilinmez: 'Bu talebe bağlı güncelleme talebi var; silinemez, gerekirse iptal edin.',
  retNotu: 'Ret için not yazın: talep sahibi neyi düzelteceğini bilsin.',
  talepOnayiOlanSilinmez: 'Onaya gönderilmiş talep silinmez; gerekirse iptal edin.',
  talepOnayinda: 'Talep onay bekliyor; onaylanmadan teklif istenemez, karar verilemez.',
  talepOnayiSirasi: 'Bu talepte bekleyen bir talep onayı yok.',
  planlamaBekliyor: 'Bu talep 1. onayı (planlama) bekliyor; sayfayı yenileyin.',
  planlamaSirasi: 'Bu talepte bekleyen 1. onay yok; sayfayı yenileyin.',
  planlamaYetkisi: '1. onayı Planlama Müdürü ya da vekili verir.',
  ikinciOnayYetkisi: '2. onayı verme yetkiniz yok.',
  beklemedenGerekce: '1. onay gelmeden onaylamak için gerekçe yazın.',
  planlayanOnaylayamaz: '1. onayı veren 2. onayı veremez.',
  kategoriPlanlamaIster: 'Seçilen kategori planlama onayı ister, talep o onayı almadı; önce onayı kaldırın.',
  kaynakPlanlamaIster: (no: string) => `Seçilen kategori planlama onayı ister, ${no} o onayı almadı; önce o talebi birleşik talepten ayırın.`,
  kararOnayiSirasi: 'Bu talepte onay bekleyen bir fiyat kararı yok.',
  talepOnayiDuzenleme: 'Onaya gönderilen talep onay ya da ret gelene kadar değiştirilemez.',
  talepOnayiDortGoz: 'Talebi açan ya da talep eden onu onaylayamaz.',
  onayaGonderSahip: 'Talebi yalnız açan, talep eden ya da satın alma yeniden onaya gönderir.',
  onayaGonderRetsiz: 'Yalnız reddedilen ya da onayı kaldırılan talep yeniden onaya gönderilir.',
  onayKaldirilamaz: 'Bu talebin kaldırılacak bir talep onayı yok.',
  onayKaldirmaSiparis: 'Önce siparişi "Düzenlemeye aç" ile kaldırın.',
  onayKaldirmaOneri: 'Önce onay bekleyen sipariş önerisini sonuçlandırın.',
  onayKaldirmaLogo: "Talep fişi Logo'da; talep değişirse Logo'daki fişle uyuşmaz.",
  onayKaldirmaGuncelleme: 'Önce açık güncelleme talebini sonuçlandırın.',
  onayliIcerik: 'Onaylı talebin kalemi, üretim emri ve projesi değiştirilemez; önce "Onayı kaldır" deyin.',
  onayliCizim: 'Onaylı talebin çizimi değiştirilemez; önce "Onayı kaldır" deyin.',
  talepDuzenlenmez: 'Talep bu aşamada düzenlenemez; onaylı talepte önce "Onayı kaldır" deyin.',
  talepEdenDegismez: 'Talep edeni yalnız satın alma değiştirir.',
  talepKalkmisOnay: 'Talebin onayı yok; yeniden onaylanana kadar bu işlem yapılamaz.',
  degisenKalemSecilemez: (ad: string): string => `${ad}: talep değişti, fiyat eski. Fiyatı yenileyin ya da "Eski fiyat geçerli" deyin.`,
  fiyatsizKalemOnayda: (ad: string): string => `${ad}: seçilen teklifte fiyatı yok. Önce fiyat alın ya da kalemi başka firmaya verin.`,
  fiyatGecerliYok: 'Seçilen kalemlerde "Talep değişti" işareti yok. Sayfayı yenileyin.',
  baglantiliKalem: (ad: string, neden: string): string => `${ad}: ${neden}`,
  fasonAdedi: (ad: string, adet: number) => `${ad}: adetle alınan kartta miktar üretim emrinin adedidir (${String(adet)} adet).`,
  fasonAdediYok: (ad: string) => `${ad}: işi kapandığı için adetle alınan karta çevrilemez. Kalemi çıkarın ya da kartı değiştirmeyin.`,
  kilitFason: 'Miktar ve malzeme üretim emrinden gelir, değiştirilemez.',
  kilitSatis: 'Kart ve miktar satış siparişinden gelir, değiştirilemez.',
  kilitBirlesik: 'Birleştirilen talepten gelen kalem değiştirilemez; önce talebi ayırın.',
  uygulananYalnizHizmette: 'Uygulanacak malzeme yalnız hizmet kaleminde seçilir.',
  birlestirmeTalepOnayinda: (no: string): string => `${no} onay bekliyor; birleştirilemez, önce onaylanmalı.`,
  grupSipariste: (uyeler: readonly { no: string; durum: string; kapanis?: SiparisKapanisi | undefined }[]): string =>
    `Uyarı: güncelleme grubunda ${uyeler.map((x) => `${x.no} (${x.kapanis !== undefined ? TALEP_KAPANIS_ADLARI[x.kapanis].toLocaleLowerCase('tr-TR') : x.durum === 'teslim_alindi' ? 'teslim alındı' : 'sipariş verildi'})`).join(', ')}; aynı ihtiyaç için ikinci alım olabilir.`,
  emirleKapandi: (emirNo: string): string => `${emirNo} iptal edildi.`,
  emirleKapanmaz: 'Seçilen satın alma talebi bu arada değişti ya da artık bu emirle kapatılamıyor. Talebi işaretlemeden devam edebilirsiniz.',
  guncellemeIptali: (no: string): string => `Güncellemeyle karşılandı: ${no} siparişe geçti.`,
  talebimKalemYok: 'Düzenlenen kalem bu talepte yok.',
  talebimBagliKalem: 'Üretim emrinden ya da satış siparişinden gelen kalemin miktarı değişmez.',
  iptalDegil: 'Yalnız iptal edilmiş talebin iptali geri alınır.',
  birlesmis: (no: string): string => `Bu talep ${no} talebine birleştirildi; değişiklik birleşik talepte yapılır.`,
  birlesikSilinmez: 'Birleşik talep kaynakları ayrılmadan silinemez; önce kaynakları ayırın.',
  kaynakKalemiSilinmez: 'Birleştirilen talebin kalemi birleşik talepten silinemez; kalemi ayırarak kaynağına döndürün.',
  kalemsizGeriAlinmaz: 'Kalemsiz talebin iptali geri alınamaz.',
  birlesikDegil: 'Bu talep birleşik talep değil.',
  kaynakDegil: 'Seçilen talep bu birleşik talebin kaynağı değil.',
  ayirmaTeklifli: 'Teklifi ya da kararı olan birleşik talep ayrılamaz.',
  parcaliDurum: 'Kalemlerin bir kısmı yalnız teklif toplanan ya da değerlendirmedeki talepte onaya gönderilir.',
  parcaliKalemYok: 'Ayrılacak kalem bu talepte yok.',
  parcaliHepsi: 'En az bir kalem onaya gitmeli; bütün kalemler için olağan onaya gönderin.',
  parcaliKararKalemi: 'Karar, ayrılan kaleme tedarikçi atayamaz.',
  parcaliBirlesik: 'Birleşik talepte kalemler bölünerek onaya gönderilemez; önce talebi ayırın.',
  parcaliGrup: 'Güncelleme talebi açık olan talepte kalemler bölünerek onaya gönderilemez.',
  parcaliLogo: "Logo'ya gitmiş talepte kalemler bölünemez.",
  parcaliSiparis: 'Siparişi olan talepte kalemler bölünemez.',
  kismiHepsi: 'En az bir kalem onaylanmalı. Hiçbiri uygun değilse talebi reddedin.',
  kismiKalemYok: 'Geri dönecek kalem bu talepte yok.',
  kismiBirlesik: 'Birleşik talebin kalemleri ayrı ayrı onaylanamaz; bütününü onaylayın ya da reddedin.',
  kismiGrup: 'Güncelleme talebi açık olan talebin kalemleri ayrı ayrı onaylanamaz; bütününü onaylayın ya da reddedin.',
  kismiLogo: "Logo'ya gitmiş talebin kalemleri ayrı ayrı onaylanamaz; bütününü onaylayın ya da reddedin.",
  kismiSiparis: 'Siparişi olan talebin kalemleri ayrı ayrı onaylanamaz; bütününü onaylayın ya da reddedin.',
  birlesmeKalemSiniri: 'Birleşik talep en çok 200 kalem taşır.',
  dortGoz: 'Kararı veren kişi o kararı onaylayamaz.',
  onayKademesi: 'Bu tutardaki kararı onaylama basamağınız yetmiyor.',
  rolsuzUstBasamak: 'Rolü ve kişisi boş basamak, rolü ya da kişisi olan basamağın üstünde olamaz: üst basamağa da rol ya da kişi verin.',
  onayKisisiYetkisiz: (ad: string) => `${ad} satın alma onaylama yetkisi taşımıyor; basamağa yazılamaz.`,
  onayLimitiYonetici: 'Onay basamaklarını, eşiklerini ve rollerini yalnız yönetici değiştirir.',
  onaysizIcerik: 'Onaysız talebin içeriği yalnız talebin sayfasındaki "Düzenle" ile değişir.',
  degistirenOnaylayamaz: 'Bu talebi siz değiştirdiniz; başka bir yetkili onaylar.',
  dortGozTalepEden: 'Talebi açan ya da talep eden kişi o talebi onaylayamaz.',
  vekilKendiBelgesi: 'Vekaleten onayda kendi açtığınız, talep ettiğiniz, karar verdiğiniz ya da önerdiğiniz kaydı onaylayamazsınız.',
  vekaletYok: 'Bu onay için etkin vekaletiniz yok.',
  vekaletleYazilmaz: 'Vekaletle yalnız onay ve ret verilir; bu işlem için kendi satın alma yazma yetkiniz olmalı.',
  kisiYok: 'Talep eden kişi bulunamadı.',
  teslimMiktari: 'Teslim miktarı sıfırdan büyük olmalı.',
  teslimSiparisYok: 'Sipariş satırı bulunamadı.',
  teslimDurumu: 'Teslim yalnız siparişi verilmiş talebe yazılır.',
  teslimTekrar: 'Bu mal kabul satırının teslimi zaten yazılmış; önce geri alın.',
  teslimGeriAlinacakYok: 'Bu mal kabul satırının geri alınacak teslimi yok.',
  firmaPasif: 'Tedarikçi, finansta kayıtlı aktif bir tedarikçi firması olmalı.',
  // Sayfa adı malzemelerin sayfa tanımından okunur; ad değişince ileti de izler.
  kartYok: `Malzeme kartı bulunamadı; yeni kart "${MALZEMELER_SAYFALARI[0].baslik}" sayfasında açılır.`,
  kartAktifDegil: 'Kataloğa yalnız aktif malzeme kartı bağlanır.',
  kartBirimsiz: 'Malzeme kartının birimi yok; önce kartta birimi girin.',
  // 4533 a, 4701 a: Logo'dan alınan ya da yeni açılan hizmet kartı onay beklerken kaleme girer; kart onaylanana kadar talep onayı ve satın alma adımı bekler.
  kartOnayBekliyor: (kodlar: readonly string[]): string => `Kart onay bekliyor: ${kodlar.join(', ')}. Kart onaylanınca devam edilir.`,
  kartReddedildi: (kod: string): string => `${kod} kartı onayda reddedildi; kalemi başka kartla değiştirin.`,
  kurYok: (paraBirimi: string, tarih: string): string => `Finansta ${tarih} için ${paraBirimi} kuru yok; teklife o günün kurunu girin.`,
  firmaYok: 'Firma bulunamadı.',
  tedarikciVar: 'Bu firma zaten tedarikçi.',
  talepVar: 'Bu kimlikle bir talep zaten var.',
  yalnizTaslak: 'Talep eden yalnız taslak ya da teklif istenen hâlde talep açar.',
  bagliKayit: 'Kayıt kullanıldığı için silinemez.',
  acilisDurumu: 'Talep taslak, teklif istenen, değerlendirme ya da iptal durumuyla açılır.',
  onayDurumu: 'Onay ya da ret yalnız onaydaki ve kararı verilmiş talebe eklenir.',
  oneriYetkisiz: 'Oneriyle geri göndermek için yetkiniz yok.',
  oneriSonuc: 'Öneri yalnız ret kaydına eklenir; onay kararı değişmez.',
  oneriGecersiz: 'Önerideki kalem ya da teklif bu talepte yok, ya da bir kalem birden çok kez geçiyor.',
  onaysizSiparis: 'Sipariş için kararın onaylanmış olması gerekir.',
  kayitsizFirma: (adlar: readonly string[]) => `${adlar.join(', ')} kayıtlı değil. Sipariş verebilmek için önce firmayı kaydedin ya da kayıtlı firmaya bağlayın.`,
  kayitsizSiparisDegismez: 'Bu siparişin firması kayıtlı değil; değiştirmeden önce firmaya bağlayın.',
  firmaBaglanamaz: 'Bu teklifin firması zaten kayıtlı.',
  firmaBagliTeklifVar: (ad: string) => `${ad} firmasının bu talepte zaten teklifi var; ikinci teklif olarak bağlanmaz. Teklifleri birleştirin ya da birini silin.`,
  fasonFirmaDegil: (ad: string) => `${ad} fason firması olarak işaretli değil. Bu teklif fason adımı içeriyor; firmayı Müşteri ve Tedarikçi sayfasında fason işaretleyin ya da fason firması seçin.`,
  firmaBaglaIptal: 'İptal edilmiş talebin teklifi firmaya bağlanmaz.',
  terminsizSiparis: 'Siparişin beklenen teslim tarihini girin: teslim tarihi olmayan sipariş oluşturulmaz.',
  kurKilidiEski: (gun: number): string => `Onay ${gun} günden eski: kur ve faiz yeniden sabitlensin diye talebi değerlendirmeye alıp yeniden onaya gönderin.`,
  kurKaydi: (paraBirimi: string, yuzde: string): string => `${paraBirimi} kuru onaydan bu yana %${yuzde} değişti: talebi değerlendirmeye alıp yeniden onaya gönderin.`,
  kilittenOnceOnay: 'Karar yeniden onaya gönderildi; sipariş için yeni onay gerekir.',
  askidakiTedarikci: (adlar: readonly string[]): string => `Tedarikçi değerlendirmesinde Askıda, Uygun değil ya da Listeden çıkarıldı olan tedarikçiye sipariş verilmez: ${adlar.join(', ')}. Değerlendirmeyi güncelleyin ya da başka teklife karar verin.`,
  onaysizTedarikciGerekcesi: (adlar: readonly string[]): string => `Onaylı olmayan tedarikçiye sipariş gerekçe ister: ${adlar.join(', ')}. Gerekçeyi sipariş penceresinde yazın.`,
  oneriTedarikciDegisti: (adlar: readonly string[]): string => `Tedarikçinin değerlendirmesi öneriden sonra değişti ve gerekçesi yok: ${adlar.join(', ')}. Öneriyi reddedin; sipariş gerekçeyle yeniden verilsin.`,
  onayliKararDegismez: 'Onaylanmış karar değişmez; değiştirmek için önce Düzenle ile değerlendirmeye alın, sonra yeniden onaya gönderin.',
  kilitliBasamak: 'Onaydaki ya da siparişi verilmiş talepte kademeli fiyat değişmez.',
  formKalemiKilitli: 'Onaydaki, siparişi verilmiş ya da iptal edilmiş talepte teklif formunun kalem bilgisi değişmez.',
  formKalemiYok: 'Formdaki kalemlerden biri bu talepte yok; sayfayı yenileyip yeniden deneyin.',
  istekKalemsiz: 'Teklif istenen her tedarikçi için en az bir kalem seçin.',
  istekKalemiYok: 'Teklif isteğindeki kalemlerden biri bu talepte yok; sayfayı yenileyip yeniden deneyin.',
  istenmeyenFiyat: 'Bu tedarikçiden istenmeyen kaleme fiyat yazılamaz; önce kalemi teklif isteğine ekleyin.',
  istenmeyenKarar: 'Karar, tedarikçiden istenmeyen kalemi ona veremez.',
  teklifliKalemCikmaz: 'Teklifi gelmiş kalem teklif isteğinden çıkarılamaz.',
  basamakEnAz: 'Üst basamağın eşiği 1. basamaktan (en az miktar) büyük olur.',
  kartsizSiparis: (adlar: readonly string[]): string => `Kart bekleyen kalemle sipariş verilmez; önce kalemi malzeme kartına bağlayın: ${adlar.join(', ')}. Malzemeler bölümünde kartı "Kataloğa ekle" ile ekleyin, sonra "Kataloğa bağla" ile kalemi seçin.`,
  siparisliKalem: (adlar: readonly string[]): string => `Siparişi verilmiş kalemin miktarı ve birimi kaydetle değişmez, kalem silinmez: ${adlar.join(', ')}. Siparişteki "Kalemi değiştir" ile gerekçe yazarak değiştirin (onay yetkisi gerekir).`,
  faturaSiparisDurumu: 'Fatura yalnız siparişi verilmiş talepte bağlanır.',
  planSiparisDurumu: 'Ödeme planı yalnız siparişi verilmiş talepte yazılır.',
  planSiparisYok: 'Bu teklifin siparişi yok.',
  planKayitsizTedarikci: 'Tedarikçi finansta kayıtlı değil; ödeme planı finansa yazılamaz.',
  planKdvGecersiz: 'Bu KDV oranı sipariş gününde geçerli değil (Finans > Ayarlar > KDV oranları).',
  faturaSiparisYok: 'Sipariş bulunamadı.',
  faturaKayitsizTedarikci: 'Kayıtlı olmayan tedarikçinin siparişine fatura bağlanmaz; tedarikçiyi finansta kaydedip teklife seçin.',
  faturaBaskaSipariste: 'Fatura başka bir siparişe bağlı; önce oradan kaldırın.',
  eslesmeFazlaTeslim: 'Teslim alınan miktar sipariş miktarını aşıyor.',
  eslesmeEksikTeslim: 'Siparişin tamamı henüz teslim alınmadı.',
  eslesmeParaBirimi: 'Faturanın para birimi siparişinkinden farklı.',
  eslesmeTutarFazla: 'Fatura tutarı (KDV hariç) sipariş toplamından fazla.',
  eslesmeTutarEksik: 'Fatura tutarı (KDV hariç) sipariş toplamından az.',
  faturaBagliDegil: 'Fatura bu siparişe bağlı değil.',
  siparisDegisikligiDurumu: 'Kalem değişikliği yalnız siparişi verilmiş talepte yapılır.',
  siparisteKalemYok: 'Kalem siparişte yok.',
  siparisDegisikligiYok: 'Miktar ve birim aynı; değişiklik yok.',
  teslimliBirimDegismez: 'Teslim alınmış kalemin birimi değişmez.',
  kartBirimi: (ad: string, birim: string): string => `${ad}: birim malzeme kartının birimiyle girilir (${birim}); başka birimle sipariş verilmez.`,
  teslimdenAz: (teslim: string): string => `Miktar teslim alınandan (${teslim}) az olamaz.`,
  hizliKalemBos: 'Kalem için malzeme kartı seçin ya da adını yazın.',
  alternatifZarfsiz: (ad: string) => `${ad}: bu kalemde alternatif teklif edilemez (malzeme kartının kabul zarfı yok).`,
  alternatifOlcu: (ad: string, a: string) => `${ad}: "${a}" bu kartın ölçüsü değil.`,
  alternatifDisi: (ad: string, n: string) => `${ad}: seçilen teklifteki alternatif kabul sınırı dışında (${n}); seçilemez.`,
  alternatifSartli: (ad: string) => `${ad}: seçilen teklifteki alternatif şartlı; talep eden henüz onaylamadı. Talep eden Taleplerim'den onaylayınca seçilebilir.`,
  alternatifReddedildi: (ad: string) => `${ad}: seçilen teklifteki şartlı alternatifi talep eden reddetti; seçilemez.`,
  alternatifIzniYok: 'Bu şartlı alternatif artık yok ya da teklif değişti; Taleplerim\'i yenileyip yeniden bakın.',
  alternatifIzniAsamasi: 'Şartlı alternatife yalnız teklif toplanırken ve karar onaylanmadan karar verilir.',
  alternatifIzniKararda: 'Bu alternatif kararda seçili; kararınızı değiştirmek için satın almaya yazın.',
  alternatifSiparis: (ad: string) => `${ad}: alternatifin malzeme kartı henüz açılmadı; karar onaylanınca açılır, sipariş ondan sonra verilir.`,
  alternatifEmirsiz: (ad: string) => `${ad}: alternatif yalnız bir üretim emrinin ihtiyacı için sipariş edilir; bu kalem bir emre bağlı değil.`,
  alternatifFason: (ad: string) => `${ad}: fason iş emrine bağlı kalemde alternatif kullanılmaz.`,
  alternatifKartOnayda: (ad: string, kod: string) => `${ad}: alternatif kartı ${kod} malzeme onayı bekliyor; kart onaylanınca sipariş verilir.`,
  alternatifKartIptal: (ad: string, kod: string) => `${ad}: alternatif kartı ${kod} iptal edildi; kararı yeniden onaya gönderin, yeni kart açılır.`,
  alternatifBirim: (ad: string, alt: string | null, ana: string | null) => (alt === null || ana === null
    ? `${ad}: ${alt === null ? 'alternatif kartın' : 'istenen malzemenin'} stok birimi tanımlı değil; bu alternatifle sipariş verilemez.`
    : `${ad}: alternatif kartın stok birimi (${alt}) istenen malzemeninkinden (${ana}) farklı; bu alternatifle sipariş verilemez.`),
  alternatifSiparisBirimi: (ad: string, siparis: string, ana: string) => `${ad}: sipariş birimi (${siparis}) istenen malzemenin stok birimi (${ana}) değil; alternatifli sipariş stok birimiyle verilir.`,
  // 4280 D4 (madde 11): koşul dışı ya da onaysız set kartı emre bağlanmaz; sipariş geçer, alternatif stokta kalır (Risk r5: plan ana kartı ister).
  alternatifEmreUymuyor: (ad: string, emir: string, kod: string, neden: string) =>
    `${ad}: ${kod} alternatifi ${emir} emrinin koşuluna uymuyor (${neden}); emir istenen malzemeyi bekler, alternatif stokta kalır.`,
  alternatifEmirdeKullanildi: (ad: string, emir: string) => `${ad}: ${emir} emrine istenen malzemeden sarf ya da ayırma yapılmış; alternatif yalnız hiç kullanılmamış ihtiyaca gelir.`,
  alternatifEksik: (ad: string, emir: string, ihtiyac: string) => `${ad}: alternatif ${emir} emrinin bütün ihtiyacını (${ihtiyac}) karşılamalı; kısmi alternatif alınmaz.`,
  alternatifEmirdeYok: (ad: string, emir: string) => `${ad}: ${emir} emrinin bileşenlerinde istenen malzeme yok; alternatif emre bağlanamaz.`,
  kabulZarfsiz: 'Bu kartta alternatif zarfı yok; kabul sınırı yalnız "Yalnız aynı malzeme" olabilir.',
  kabulKapali: 'Bu kartta alternatif kapalı; kalem yalnız aynı malzemeyle karşılanır.',
  kabulKartsiz: 'Kabul sınırı yalnız kartı seçilmiş kalemde girilir.',
  alternatifKartiKartsiz: 'Alternatif kartı yalnız kartı seçilmiş kalemde işaretlenir.',
  alternatifKartiIsaretsiz: (ad: string) => `${ad}: bu alternatif kartı kalemde işaretli değil ve satın almada önerilmiyor (ya da bu kalemin koşulunu tutmuyor).`,
  alternatifOnerisi: 'Satın alma önerisi; talep edenin onayı gerekir',
  alternatifKosulDisi: (kart: string) => `${kart}: koşul dışı (kalemin emrine göre kart koşulu tutmuyor)`,
  alternatifKartiDegisti: (ad: string, kart: string) => `${ad}: ${kart} talepte işaretlendikten sonra değişti; talep eden kalemi yeni sınırla güncellemeden bu kartla teklif kaydedilmez.`,
  alternatifKartiDisi: (ad: string, kart: string, neden: string) => `${ad}: ${neden}, ${kart} sınırı dışında; kaydedilmez. Değeri düzeltin ya da başka kart seçin.`,
  alternatifIslemFarki: (islem: string) => `işlem ${islem || 'yok'}: işlem farkı yalnız alternatif kartıyla kabul edilir`,
  alternatifKartiListeDisi: 'Bu alternatif kartı bu malzemenin talepte kullanılan kartları arasında değil; listeyi yenileyip yeniden seçin.',
  kabulDisi: (ad: string, l: readonly string[]) => `${ad} kartın kabul sınırında yok: ${l.join(', ')}. Talepte sınır yalnız daraltılır.`,
  kabulPaysiz: 'Bu kartta kesit ölçüsü yok; ölçü payı girilmez.',
  kabulPayGenis: (enCok: number) => `Ölçü payı kartın sınırından geniş olamaz (en çok +${enCok.toLocaleString('tr-TR')} mm).`,
  kabulYalnizAyniGerekce: 'Talepte yalnız aynı malzeme istendi.',
  hizliKalemBirimsiz: 'Kartı olmayan kalemde birim zorunlu.',
  kartTuruTalepteYok: 'Bu tür kart talepte seçilemez.',
  birimYok: (ad: string): string => `Birim listede yok: ${ad}. Ayarlar'dan ekleyin ya da listeden seçin.`,
  logoyaGitmisSiparis: (nolar: readonly string[]): string => `Logo'ya gönderilmiş siparişin tedarikçisi ve para birimi değişmez, sipariş karardan çıkmaz; irsaliyesi gelmiş ya da kalanı kapatılmış siparişin satırı, miktarı, fiyatı ve termini de değişmez: ${nolar.join(', ')}.`,
  logoIptalliSiparis: 'Logo\'ya gönderilmiş sipariş iptalden geri alınmaz; yeni talep açın.',
  logodanAlinan: (nolar: readonly string[]): string => `Logo'dan alınan siparişte satır, miktar, fiyat, tedarikçi, iptal, kapatma ve bekletme Logo'da yapılır; burada yalnız termin, not ve mal kabul değişir: ${nolar.join(', ')}.`,
  logoKayitsizTedarikci: 'Tedarikçi finansta kayıtlı değil; sipariş Logo\'ya gönderilemez.',
  kapaliSipariseTeslim: 'Siparişin kalanı kapatıldı; teslim yazılamaz.',
  kapatmaSiparisYok: 'Kapatılacak sipariş bu talepte yok.',
  kapatmaDurumu: 'Yalnız siparişi verilmiş talebin siparişi kapatılır.',
  kapatmaLogoda: 'Yalnız Logo\'ya gönderilmiş sipariş kapatılır; gönderilmemiş siparişi talepten çıkarın.',
  kapatmaVar: 'Siparişin kalanı zaten kapatıldı ya da sipariş iptal edildi.',
  kapatmaKalanYok: 'Siparişin bütün satırları teslim alındı; kapatılacak kalan yok.',
  bekletmeSiparisYok: 'Logo\'da bekletilecek sipariş bu talepte yok.',
  bekletmeDurumu: 'Yalnız siparişi verilmiş talebin siparişi Logo\'da bekletilir.',
  bekletmeLogoda: 'Yalnız Logo\'ya gönderilmiş sipariş Logo\'da bekletilir.',
  bekletmeKapali: 'Kalanı kapatılmış ya da iptal edilmiş sipariş Logo\'da bekletilmez.',
  bekletmeSirada: 'Bu siparişin Logo\'da bekletme isteği zaten sırada.',
  bekletmeZaten: 'Sipariş Logo\'da zaten bekletiliyor.',
  serbestZaten: 'Sipariş Logo\'da bekletilmiyor; serbest bırakılacak bir şey yok.',
  numaraUzun: 'Numara kuralı çok uzun numara üretti; Sistem ayarlarındaki numara kuralını kısaltın.',
  bagYalnizHizmette: 'Uygulanan parça ve fason adım yalnız hizmet ve fason talebinde yazılır.',
  partiYalnizFasonda: 'Stoktaki parti yalnız fason talebinde seçilir.',
  fasonKaynakTek: 'Fason kalemi ya üretim emrinin fason adımını ya da stoktaki partiyi taşır; ikisinden biri seçilmeli.',
  fasonIslemYok: 'Stoktaki parti için yapılacak işlem (hizmet kartı) seçilmeli.',
  fasonParcaYok: 'Stoktaki parti için işlem uygulanacak parça seçilmeli.',
  fasonAdetTam: 'Stoktaki partinin fason adedi pozitif tam sayı olmalı.',
  uygulananKartYok: 'Uygulanan parça ya da malzeme kartı bulunamadı.',
  uygulananHizmet: 'Uygulanan kart bir parça ya da malzeme olmalı; hizmet kartı seçilemez.',
  fasonOnTalepYok: 'Bu fason adım için ön talep yok: emir kapandı, adım bitti ya da talebi zaten açıldı. Sayfayı yenileyin.',
  fasonEmirFarkli: 'Fason adım seçilen üretim emrinin değil.',
  fasonTekrar: 'Aynı fason adım talepte iki kez var.',
  onTalepYoksayYok: 'Yoksayma kaydı bulunamadı; sayfayı yenileyin.',
  planOnTalepYok: 'Bu malzeme için plan ön talebi yok: ihtiyaç karşılandı ya da plan değişti. Sayfayı yenileyin.',
  satisOnTalepYok: 'Bu satış siparişi kalemi için ön talep yok: onay geri alındı, yolu değişti ya da talebi zaten açıldı. Sayfayı yenileyin.',
  satisYalnizMalzemede: 'Satış siparişi kalemi yalnız malzeme talebine girer.',
  satisKartFarkli: 'Kalemin kartı satış siparişindeki kartla aynı olmalı.',
  satisTekrar: 'Aynı satış siparişi kalemi talepte iki kez var.',
  planIhtiyaciTekrar: 'Aynı malzeme plan ihtiyacı listesinde iki kez var.',
} as const;

// 4416 a: talep onayının hâli son kayıttan okunur: gönderim bekliyor, ret sahibinde (düzeltilir), onay geçmiş. Kayıt yoksa talep onayından
// geçmemiş (ayar kapalıyken açılmış) talep.
export type TalepOnayiHali = 'bekliyor' | 'ret' | 'onay';
// Son kayıt ret ise notu (sahibinde düzeltilecek), değilse boş.
// 5124: onayı kaldırılmış talep reddedilmiş sayılmaz, kendi hâliyle gösterilir (onayiKaldirildi).
interface OnayKaydi { tur: 'gonder' | 'onay' | 'ret'; onayKaldirma?: 'kaldirma' | 'duzenleme' | undefined }
export const talepOnayiReddi = (kayitlar: readonly (OnayKaydi & { notlar: string })[]): string | null => {
  const son = sonOnayKaydi(kayitlar);
  return son?.tur === 'ret' && son.onayKaldirma === undefined ? son.notlar : null;
};
// 5124: içerik kaydı ('duzenleme') karar değildir; hâl ondan önceki kayıttan okunur.
const sonOnayKaydi = <T extends OnayKaydi>(kayitlar: readonly T[]): T | undefined => kayitlar.filter((x) => x.onayKaldirma !== 'duzenleme').at(-1);
export function talepOnayiHali(kayitlar: readonly OnayKaydi[]): TalepOnayiHali | null {
  const son = sonOnayKaydi(kayitlar)?.tur;
  return son === undefined ? null : son === 'gonder' ? 'bekliyor' : son;
}
// Listenin "Onaylayan" sütunu: talep şu an onaylı değilse boş; onaylıysa son gönderimden sonraki onaylar, yeniden eskiye.
type OnayVeren = { zaman: string; kisiAdi: string | null; vekaletenAdi?: string | null | undefined };
const onayYaz = (o: OnayVeren): KayitOnayi[] => (o.kisiAdi === null ? [] : [{ ad: o.kisiAdi, zaman: o.zaman, vekaleten: o.vekaletenAdi ?? null, ne: null }]);
export function talebinOnaylari(kayitlar: readonly (OnayKaydi & OnayVeren)[]): KayitOnayi[] {
  if (talepOnayiHali(kayitlar) !== 'onay') return [];
  return kayitlar.slice(kayitlar.map((x) => x.tur).lastIndexOf('gonder') + 1).filter((x) => x.tur === 'onay').toReversed().flatMap(onayYaz);
}
// Son karar "onayı kaldır" ise kaldıran, zaman ve gerekçe; kaydedildi: ondan sonra içerik kaydedildi. Değilse boş.
export function onayiKaldirildi(kayitlar: readonly (OnayKaydi & { notlar: string; zaman: string; kisiAdi: string | null })[]):
{ kisiAdi: string | null; zaman: string; gerekce: string; kaydedildi: boolean } | null {
  const son = sonOnayKaydi(kayitlar);
  return son?.onayKaldirma !== 'kaldirma' ? null
    : { kisiAdi: son.kisiAdi, zaman: son.zaman, gerekce: son.notlar, kaydedildi: kayitlar.at(-1)?.onayKaldirma === 'duzenleme' };
}
// Onayı kaldırılmış talep yeniden onay beklerken son kaldırma; onaylayan ilk onaydan ayırt eder. İlk onayda ve karardan sonra boş.
export function yenidenOnay(kayitlar: readonly (OnayKaydi & { notlar: string; zaman: string; kisiAdi: string | null })[]):
{ kisiAdi: string | null; zaman: string; gerekce: string } | null {
  if (talepOnayiHali(kayitlar) !== 'bekliyor') return null;
  const kalkma = kayitlar.slice(kayitlar.map((x) => x.tur).lastIndexOf('onay') + 1).filter((x) => x.onayKaldirma === 'kaldirma').at(-1);
  return kalkma === undefined ? null : { kisiAdi: kalkma.kisiAdi, zaman: kalkma.zaman, gerekce: kalkma.notlar };
}
// Son onaydan sonra içeriği değiştirenler yeniden onayda talep eden gibi sayılır.
export function onaysizDuzenleyenler(kayitlar: readonly (OnayKaydi & { kisiId: number })[]): number[] {
  const sonOnay = kayitlar.map((x) => x.tur).lastIndexOf('onay');
  return [...new Set(kayitlar.slice(sonOnay + 1).filter((x) => x.onayKaldirma === 'duzenleme').map((x) => x.kisiId))];
}
// Risk k1: gönderilen içerik karar gelene kadar sabittir; yalnız ret sonrası düzeltilir. Onaysız talepte teklif, teklif isteği ve karar yoktur.
// 5124: onayı kaldırılan ya da yeniden onayda reddedilen talep tekliflerini taşır; içerik düzeltilir, teklif, istek ve karar değişmez.
export function talepOnayindaKayitReddi(hal: TalepOnayiHali | null, satinAlmaDegisti: boolean): string | null {
  if (satinAlmaDegisti) return ILETILER.talepOnayinda;
  return hal === 'ret' ? null : ILETILER.talepOnayiDuzenleme;
}
// 4577 (kullanıcı 17.12, karar b): talep onayı da `satin-alma.dort-goz` ayarına bağlıdır. Açıkken açan, talep eden ve talep eden geçmişi
// onaylayamaz; kapalıyken onaylar ve onay "dört gözsüz" işaretlenir. İşaret yalnız onaylayan talep edenlerdense yazılır (başkasının onayı
// ayar kapalıyken de olağandır). Ret ayardan bağımsız serbesttir.
export function talepOnayiDortGozu(kisiId: number, talepEdenler: readonly number[], acik: boolean, sonuc: 'onay' | 'ret'): { ret: string } | { dortGozsuz: boolean } {
  const kendi = sonuc === 'onay' && talepEdenler.includes(kisiId);
  if (!kendi) return { dortGozsuz: false };
  return acik ? { ret: ILETILER.talepOnayiDortGoz } : { dortGozsuz: true };
}
// 4577: vekaletli talep onayı. Ayar açıkken vekil de veren de talep edenlerdense reddedilir (bugünkü kural); kapalıyken ikisi de onaylar,
// biri talep edenlerdense onay dört gözsüzdür.
export function talepOnayiVekaletDortGozu(
  vekilId: number, verenId: number, talepEdenler: readonly number[], acik: boolean, sonuc: 'onay' | 'ret',
): { ret: string } | { dortGozsuz: boolean } {
  const vekil = talepOnayiDortGozu(vekilId, talepEdenler, acik, sonuc);
  if ('ret' in vekil) return { ret: ILETILER.dortGozTalepEden };
  const veren = talepOnayiDortGozu(verenId, talepEdenler, acik, sonuc);
  if ('ret' in veren) return { ret: ILETILER.dortGozTalepEden };
  return { dortGozsuz: vekil.dortGozsuz || veren.dortGozsuz };
}

// SAT-07: durum geçişleri. Aynı durumda kalmak her zaman serbest. Yalnız akışın ürettiği geçişler vardır (2413 a; SAT-68 daraltıldı):
// teklif isteği ve teklif girişi, karar ve onaya gönderme, ret ve kararı kaldırma, sipariş, iptal. İptalden dönüş yalnız gerekçeli
// "İptali geri al" komutuyladır (iptaliGeriAl); genel kayıt iptalden çıkamaz.
// "Teslim alındı" istemciyle yazılmaz: stoktaki mal kabulden türetilir (SAT-38).
// Teklif isteniyor -> onayda: ekran karar kaydedilince talebi bulunduğu açık durumdan onaya gönderir; geçiş olmasa karar kaybolurdu.
export const GECISLER: Readonly<Record<TalepDurumu, readonly TalepDurumu[]>> = {
  taslak: ['teklif_isteniyor', 'degerlendirme', 'iptal'],
  // 4416 a: talep onayı yalnız kendi ucuyla taslağa geçirir; ret durumu değiştirmez (sahibinde düzeltilir).
  talep_onayda: ['iptal'],
  teklif_isteniyor: ['degerlendirme', 'onayda', 'iptal'],
  degerlendirme: ['onayda', 'iptal'],
  onayda: ['degerlendirme', 'siparis_verildi', 'iptal'],
  // 4658 D2: "Düzenlemeye aç" komutuyla (siparisiDuzenlemeyeAc); genel kayıt bu geçişi yapamaz.
  siparis_verildi: ['degerlendirme', 'iptal'],
  teslim_alindi: [],
  iptal: [],
};

// 2413 a: iptalden önceki durum kayıtlı değilse (2413'ten önceki iptaller) veriden türetilir. Ret kararı silmez, talebi değerlendirmeye
// döndürür: son onay kaydı ret olan karar değerlendirmeye, onay kaydı olmayan karar onaya döner.
export function iptalOncesiTuret(t: Pick<Talep, 'karar' | 'onaylar' | 'teklifler' | 'teklifIstekleri'>): TalepDurumu {
  if (t.karar !== null && t.karar.siparisler.length > 0) return 'siparis_verildi';
  if (t.karar !== null) {
    const son = t.onaylar.at(-1)?.sonuc;
    return son === 'ret' ? 'degerlendirme' : 'onayda';
  }
  if (t.teklifler.length > 0) return 'degerlendirme';
  if (t.teklifIstekleri.length > 0) return 'teklif_isteniyor';
  return 'taslak';
}
export const iptalGeriAlmaHareketi = (iptalNedeni: string, gerekce: string, turetildi: boolean): string =>
  `İptal geri alındı${iptalNedeni === '' ? '' : ` (iptal nedeni: ${iptalNedeni})`}${turetildi ? ', önceki durum veriden türetildi' : ''}: ${gerekce}`.slice(0, 1000);
export const gecisVarMi = (eski: TalepDurumu, yeni: TalepDurumu): boolean => eski === yeni || GECISLER[eski].includes(yeni);

// Karşılaştırma alan sırasından bağımsızdır: sunucunun kurduğu ile istemciden ayrıştırılan nesne aynı alanları başka sırada taşır.
export function izi(deger: unknown): string {
  const sirala = (d: unknown): unknown => (Array.isArray(d) ? d.map(sirala)
    : d !== null && typeof d === 'object' ? Object.fromEntries(Object.keys(d).sort().map((k) => [k, sirala((d as Record<string, unknown>)[k])])) : d);
  return JSON.stringify(sirala(deger));
}

// Talebin kendisi (başlık, kalemler, notlar...): satın alma ya da kendi taslağında talep eden.
const govdeIzi = (t: TalepYazimi, durumHaric: boolean): string => {
  // Yalnız talebin kendi alanları; sunucunun verdiği salt okunur alanlar (no, ad, sürüm, tarihler) karşılaştırılmaz.
  const g = { baslik: t.baslik, birim: t.birim, talepEdenKisiId: t.talepEdenKisiId, oncelik: t.oncelik, ihtiyacTarihi: t.ihtiyacTarihi,
    notlar: t.notlar, iptalNedeni: t.iptalNedeni, kalemler: t.kalemler, uretimEmriId: t.uretimEmriId,
    projeId: t.projeId ?? null, kategori: t.kategori ?? null };
  return izi({ ...g, ...(durumHaric ? {} : { durum: t.durum }) });
};
// Satın almanın işi: teklif, istek, karar, senaryo, ağırlık. Siparişte yalnız satın almanın alanları (teslim bilgisi stoktan okunur).
// Küme niteliğindeki listeler (fiyat, bölünme, kur, sipariş, pay) sırasız karşılaştırılır; senaryonun kişi ve zamanı sunucunundur.
const sirali = <T>(l: readonly T[], anahtar: (x: T) => string): T[] => [...l].sort((a, b) => (anahtar(a) < anahtar(b) ? -1 : anahtar(a) > anahtar(b) ? 1 : 0));
export const satinAlmaIzi = (t: TalepYazimi): string => {
  // Karar verenin adı sunucunun çıkışa kattığı salt okunur alandır; karşılaştırmaya girerse her onay kaydı satın alma işi sayılır.
  // Öbür alanlar tek tek sayılmaz: karara sonradan eklenen alan sayılmayı unutursa yetkisiz değiştirilebilir olurdu.
  // Sabit kur, faiz ve kur kilidi de sunucunundur (1096 a): istemcinin değeri yok sayılır, karşılaştırmaya girmez. Gönderim anındaki öneri de öyledir.
  const { kararVerenAdi: _salt, kurKilidi: _kilit, sabitKurlar: _kur, oneriler: _oneri, ...karar } = (t.karar ?? {}) as NonNullable<TalepYazimi['karar']> & { kararVerenAdi?: unknown };
  const k = t.karar === null ? null : {
    ...karar,
    bolunme: sirali(karar.bolunme, (b) => b.kalemId),
    siparisler: sirali(t.karar.siparisler.map((s) => ({ teklifId: s.teklifId, siparisNo: s.siparisNo, siparisTarihi: s.siparisTarihi, beklenenTeslim: s.beklenenTeslim })), (s) => s.teklifId),
  };
  return izi({
    // 5124: "Talep değişti" işareti sunucunundur; istemcinin gönderdiği ya da göndermediği değer fark sayılmaz.
    teklifler: t.teklifler.map((q) => ({ ...q, fiyatlar: sirali(q.fiyatlar, (f) => f.kalemId).map(({ talepDegisimi: _d, ...f }) => f) })),
    // 4508: okunan "yeniden gönderilecek" sunucunundur; null ya da gelmeyen seçim "değişmedi"dir (eski istek ve eski istemci), fark sayılmaz.
    teklifIstekleri: sirali(t.teklifIstekleri, (r) => String(r.firmaId)).map(({ yenidenGonderilecek: _y, kalemIdleri, ...r }) => ({ ...r, ...(kalemIdleri == null ? {} : { kalemIdleri }) })),
    senaryolar: t.senaryolar.map((s) => ({ id: s.id, ad: s.ad, paylar: sirali(s.paylar, (p) => p.kalemId + p.teklifId), dengeler: sirali(s.dengeler, (d) => d.kalemId) })),
    agirliklar: t.agirliklar, karar: k,
  });
};

// B-001: kararın özü; kim ve ne zaman sunucunundur, sipariş, sabit kur ve öğrenilenler karardan sonra yazılır.
export function kararOzu(k: Pick<Karar, 'mod' | 'teklifId' | 'bolunme' | 'gerekce'> | null): string | null {
  return k === null ? null : izi({ mod: k.mod, teklifId: k.teklifId, bolunme: sirali(k.bolunme, (b) => b.kalemId + b.teklifId), gerekce: k.gerekce });
}
export const kararDegistiMi = (eski: Karar | null, yeni: Karar | null): boolean => kararOzu(eski) !== kararOzu(yeni);

// B-002: karar, son onay kaydı "onay" ise onaylıdır; sonradan gelen ret onayı geçersiz kılar.
// 3696: öneri yalnız ret kaydına, yalnız bu yetkiyle ve yalnız talebin kendi kalem ve tekliflerine yazılır; kalem başına tek öneri.
export function oneriReddi(
  yeniler: readonly Pick<Onay, 'sonuc' | 'oneri'>[], yetkili: boolean, kalemler: ReadonlySet<string>, teklifler: ReadonlySet<string>,
): { yetki: boolean; ileti: string } | null {
  for (const o of yeniler) {
    if (!o.oneri) continue;
    if (!yetkili) return { yetki: true, ileti: ILETILER.oneriYetkisiz };
    if (o.sonuc !== 'ret') return { yetki: false, ileti: ILETILER.oneriSonuc };
    const gorulen = new Set<string>();
    for (const a of o.oneri.atama) {
      if (!kalemler.has(a.kalemId) || !teklifler.has(a.teklifId) || gorulen.has(a.kalemId)) return { yetki: false, ileti: ILETILER.oneriGecersiz };
      gorulen.add(a.kalemId);
    }
  }
  return null;
}
export const kararOnayliMi = (onaylar: readonly Pick<Onay, 'sonuc'>[]): boolean => onaylar.at(-1)?.sonuc === 'onay';
// 4658: geçerli onay sipariş kapısının ölçüsüdür: son kayıt onay ve kur kilidinden sonra. Onaylı karar düzenlemeye açılıp yeniden
// onaya gönderilince kilit yenilenir; önceki onay sayılmaz, karar yeniden onay ister.
export const kararGecerliOnayliMi = (t: { onaylar: readonly Pick<Onay, 'sonuc' | 'zaman'>[]; karar: { kurKilidi?: string | null | undefined } | null }): boolean =>
  kararOnayliMi(t.onaylar) && kilittenSonraOnayliMi(t.karar?.kurKilidi ?? null, t.onaylar, []);
// Siparişler listesinin "Onaylayan" sütunu, yeniden eskiye: bugünkü kararın onayları (son retten ve kur kilidinden sonra) ile siparişin onaylanmış
// değişiklikleri. Düzenlemeye açılıp yeniden kurulan kararda önceki kararın onayı sayılmaz.
export function siparisinOnaylari(
  t: { onaylar: readonly (OnayVeren & Pick<Onay, 'sonuc'>)[]; karar: { kurKilidi?: string | null | undefined } | null },
  degisiklikler: readonly { sonuc: string; zaman: string; onaylayanAdi: string | null; vekaletenAdi?: string | null | undefined }[],
): KayitOnayi[] {
  const sinir = t.karar?.kurKilidi == null ? 0 : Date.parse(t.karar.kurKilidi);
  const karar = kararGecerliOnayliMi(t) ? t.onaylar.slice(t.onaylar.map((o) => o.sonuc).lastIndexOf('ret') + 1) : [];
  const degisiklik = degisiklikler.flatMap((d) => (d.sonuc === 'onaylandi' ? [{ zaman: d.zaman, kisiAdi: d.onaylayanAdi, vekaletenAdi: d.vekaletenAdi }] : []));
  return [...degisiklik, ...karar.toReversed()].filter((o) => Date.parse(o.zaman) >= sinir)
    .sort((a, z) => Date.parse(z.zaman) - Date.parse(a.zaman)).flatMap(onayYaz);
}
// Karar onaylanmış, siparişi verilmemiş satır da listededir: teklifler sipariş kaydından değil karardan da gelir. Onayı olmayan teklif yazılmaz.
export function siparisOnaylari(t: Pick<Talep, 'karar' | 'onaylar'>): { teklifId: string; onaylar: KayitOnayi[] }[] {
  const siparisler = t.karar?.siparisler ?? [];
  return [...new Set([...kararTeklifIdleri(t.karar), ...siparisler.map((s) => s.teklifId)])].flatMap((teklifId) => {
    const onaylar = siparisinOnaylari(t, siparisler.find((s) => s.teklifId === teklifId)?.degisiklikler ?? []);
    return onaylar.length === 0 ? [] : [{ teklifId, onaylar }];
  });
}
// SAT-EP-2 (4686): satın almacının sipariş görevi. Kararı onaylı, siparişi verilmemiş talep sipariş bekler; onaya düşmüş sipariş önerisi
// varken sıra onaylayandadır.
export const siparisBekliyorMu = (t: Pick<Talep, 'durum' | 'onaylar' | 'karar' | 'siparisOnerisi'>): boolean =>
  t.durum === 'onayda' && t.karar !== null && kararGecerliOnayliMi(t) && t.siparisOnerisi == null;
// #205 S3 b: karar bu kayıtta onaylanınca talep fişi Logo'ya gider; iptal edilen talebin fişi gitmez. 4416 a: talep onayındaki talep
// satın alma adımına geçmemiştir, fişi gitmez.
export const talepFisiGiderMi = (eskiOnaylar: readonly Pick<Onay, 'sonuc'>[], yeniOnaylar: readonly Pick<Onay, 'sonuc'>[], durum: TalepDurumu): boolean =>
  durum !== 'iptal' && durum !== 'talep_onayda' && !kararOnayliMi(eskiOnaylar) && kararOnayliMi([...eskiOnaylar, ...yeniOnaylar]);

// B-002: sipariş durumuna girmek (taslaktan, onaydan ya da iptalden) onaylı karar ister; zaten siparişte olan talep serbesttir.
export function siparisReddi(eski: TalepDurumu, yeni: TalepDurumu, kararVar: boolean, onaylar: readonly Pick<Onay, 'sonuc'>[]): string | null {
  const siparis = (d: TalepDurumu) => d === 'siparis_verildi' || d === 'teslim_alindi';
  if (!siparis(yeni) || siparis(eski)) return null;
  return kararVar && kararOnayliMi(onaylar) ? null : ILETILER.onaysizSiparis;
}

// 4661 a: kayıtlı olmayan firmaya (teklifte firmaId boş) sipariş verilmez; karar da onaya gönderilmez ve onaylanmaz. Firma önce
// kayıtlı firmaya bağlanır. Bu kayıtta eklenen sipariş satırı ölçülür: eski kayıtsız sipariş (kart öncesi) teslim ve iptal için yine kaydedilir.
type KayitsizKaynagi = {
  durum: TalepDurumu; teklifler: readonly { id: string; firmaId: number | null; tedarikciAdi: string }[];
  karar: { mod: 'tek' | 'bolunmus'; teklifId: string | null; bolunme: readonly { teklifId: string }[]; siparisler: readonly { teklifId: string }[] } | null;
};
export const kararTeklifIdleri = (k: KayitsizKaynagi['karar']): string[] =>
  k === null ? [] : [...new Set(k.mod === 'tek' ? (k.teklifId === null ? [] : [k.teklifId]) : k.bolunme.map((b) => b.teklifId))];
export function kayitsizTeklifler(t: Pick<KayitsizKaynagi, 'teklifler'>, teklifIdleri: readonly string[]): { id: string; ad: string }[] {
  return teklifIdleri.flatMap((id) => {
    const q = t.teklifler.find((x) => x.id === id);
    return q !== undefined && q.firmaId === null ? [{ id, ad: q.tedarikciAdi.trim() || 'Adsız tedarikçi' }] : [];
  });
}
export function kayitsizFirmaReddi(eski: KayitsizKaynagi, yeni: KayitsizKaynagi, onayEklendi: boolean): string | null {
  const eskiSiparis = new Set((eski.karar?.siparisler ?? []).map((x) => x.teklifId));
  const yeniSiparis = (yeni.karar?.siparisler ?? []).map((x) => x.teklifId).filter((id) => !eskiSiparis.has(id));
  const onayaGiris = yeni.durum === 'onayda' && eski.durum !== 'onayda';
  const ids = [...new Set([...(onayaGiris || onayEklendi ? kararTeklifIdleri(yeni.karar) : []), ...yeniSiparis])];
  const kayitsiz = kayitsizTeklifler(yeni, ids);
  return kayitsiz.length === 0 ? null : ILETILER.kayitsizFirma([...new Set(kayitsiz.map((x) => x.ad))]);
}
// 4661 a madde 5, 4: firmaya bağlama yalnız firmasız teklifte; aynı firmanın ikinci teklifi olmaz; fason adımlı kalemi taşıyan teklif fason firmaya bağlanır.
export function firmaBaglamaReddi(
  t: { durum: TalepDurumu; teklifler: readonly { id: string; firmaId: number | null; fiyatlar: readonly { kalemId: string }[] }[] },
  teklifId: string, firma: { id: number; ad: string; fason: boolean }, fasonKalemler: ReadonlySet<string>,
): string | null {
  if (t.durum === 'iptal') return ILETILER.firmaBaglaIptal;
  if (t.durum === 'talep_onayda') return ILETILER.talepKalkmisOnay;
  const q = t.teklifler.find((x) => x.id === teklifId);
  if (q === undefined || q.firmaId !== null) return ILETILER.firmaBaglanamaz;
  if (t.teklifler.some((x) => x.firmaId === firma.id)) return ILETILER.firmaBagliTeklifVar(firma.ad);
  if (!firma.fason && q.fiyatlar.some((f) => fasonKalemler.has(f.kalemId))) return ILETILER.fasonFirmaDegil(firma.ad);
  return null;
}

// 2433-4 a, 2433-6 a: teslim tarihi girilmemiş sipariş oluşmaz; siparişin tarihi de boşaltılamaz. Bugün tarihsiz kayıtlı eski
// sipariş (veritabanı değişmez) tarihsiz kalarak yeniden kaydedilir, iptalden geri de alınır; ekranda uyarıyla görünür.
type SiparisTermini = { teklifId: string; beklenenTeslim: string | null };
export function terminsizSiparisReddi(
  eski: { karar: { siparisler: readonly SiparisTermini[] } | null }, yeni: { karar: { siparisler: readonly SiparisTermini[] } | null },
): string | null {
  const eskiler = eski.karar?.siparisler ?? [];
  const tarihsiz = (yeni.karar?.siparisler ?? []).some((s) => s.beklenenTeslim === null
    && !eskiler.some((e) => e.teklifId === s.teklifId && e.beklenenTeslim === null));
  return tarihsiz ? ILETILER.terminsizSiparis : null;
}

// 1096 a: aşılan kilitte talep değerlendirmeye alınıp yeniden onaya gönderilir (yeni kilit, yeni onay). Sınırlar sözleşmede.
export { KUR_KILIDI };

// Onayın açtığı durumlar: bu durumlara karar onaydan geçmeden girilmez; dışındakilerde kilit yoktur.
export const kilitliDurum = (d: TalepDurumu): boolean => d === 'onayda' || d === 'siparis_verildi' || d === 'teslim_alindi';
// 4441 a madde 7: teklif formunun kalem bilgisi teklif aşamasına aittir; kilitli ya da iptal edilmiş talepte yazılmaz.
// 5124: talep onayında (onay bekliyor ya da onayı kaldırıldı) tedarikçiye giden form da durur.
export const formKalemiKilitliMi = (d: TalepDurumu): boolean => kilitliDurum(d) || d === 'iptal' || d === 'talep_onayda';
export type KurKilidiIsi = 'kilitle' | 'sipariste-sabitle' | 'koru' | 'kaldir';
// Kilit onaya girerken kurulur; siparişten onaya dönüş ya da iptal eski kilidi korur. Kilitsiz eski karar siparişe girerken
// o anın kuru sabitlenir (göçten önceki akış), onay denetimi değişmez.
export function kurKilidiIsi(eski: TalepDurumu | null, yeni: TalepDurumu, eskiKilit: string | null): KurKilidiIsi {
  if (yeni === 'iptal') return 'koru';
  if (!kilitliDurum(yeni)) return 'kaldir';
  if (yeni === 'onayda' && (eski === null || (!kilitliDurum(eski) && eski !== 'iptal'))) return 'kilitle';
  if (yeni !== 'onayda' && eski === 'onayda' && eskiKilit === null) return 'sipariste-sabitle';
  return 'koru';
}

export function kurKilidiReddi(
  kilit: string | null, sabit: readonly { paraBirimi: string; kur: string }[], guncel: ReadonlyMap<string, string | null>, simdiMs: number,
): string | null {
  if (kilit === null) return null;
  if (simdiMs - Date.parse(kilit) > KUR_KILIDI.gun * GUN_MS) return ILETILER.kurKilidiEski(KUR_KILIDI.gun);
  for (const s of sabit) {
    const g = guncel.get(s.paraBirimi);
    if (s.paraBirimi === 'TRY' || g === null || g === undefined) continue;
    const kayma = Math.abs(Number(g) / Number(s.kur) - 1) * 100;
    if (kayma > KUR_KILIDI.kaymaYuzdesi) return ILETILER.kurKaydi(s.paraBirimi, kayma.toFixed(1).replace('.', ','));
  }
  return null;
}

// Kilitten önceki onay yeni kilidi onaylamaz: siparişe kilitten sonra verilen onay (ya da bu kayıtta eklenen) gerekir.
export function kilittenSonraOnayliMi(kilit: string | null, onaylar: readonly Pick<Onay, 'sonuc' | 'zaman'>[], yeniler: readonly Pick<Onay, 'sonuc'>[]): boolean {
  if (kilit === null) return true;
  const sinir = Date.parse(kilit);
  return kararOnayliMi([...onaylar.filter((o) => Date.parse(o.zaman) >= sinir), ...yeniler]);
}

// 1099 a: satır ayrıntısını (iskonto, termin, en az miktar) bilmeyen ekran o alanları göndermez; gönderilmeyen alan saklananı korur.
type FiyatAyrintisi = Pick<TalepYazimi['teklifler'][number]['fiyatlar'][number], 'iskontoYuzdesi' | 'terminGun' | 'enAzMiktar' | 'vadeGun' | 'teslimSekli' | 'basamaklar'>;
// Genelle aynı değer kaleme yazılmaz: genel değişince kalem de onunla değişir.
const geneldenFarkli = <T extends number | string>(kalem: T | null, genel: T): T | null => (kalem === genel ? null : kalem);
export function kalemAyrintisiniKoru<T extends Pick<TalepYazimi, 'teklifler'>>(eski: Pick<TalepYazimi, 'teklifler'> | null, yeni: T): T {
  const eskiler = new Map((eski?.teklifler ?? []).flatMap((q) => q.fiyatlar.map((f) => [`${q.id}/${f.kalemId}`, f] as const)));
  const eskiTeklif = new Map((eski?.teklifler ?? []).map((q) => [q.id, q] as const));
  const al = <K extends keyof FiyatAyrintisi>(gelen: FiyatAyrintisi[K], onceki: FiyatAyrintisi | undefined, k: K): NonNullable<FiyatAyrintisi[K]> | null =>
    (gelen !== undefined ? gelen : onceki?.[k] ?? null) as NonNullable<FiyatAyrintisi[K]> | null;
  return {
    ...yeni,
    teklifler: yeni.teklifler.map((q) => ({
      ...q,
      // Ödeme yöntemini bilmeyen ekran kaydedince saklanan yöntem silinmez; null siler.
      odemeYontemi: q.odemeYontemi !== undefined ? q.odemeYontemi : eskiTeklif.get(q.id)?.odemeYontemi ?? null,
      // Başkasına ödenen masraf bir kez bilinince boşa dönmez: boş, "kime ödendiği bilinmiyor" demektir.
      baskaMasraf: q.baskaMasraf ?? eskiTeklif.get(q.id)?.baskaMasraf ?? null,
      fiyatlar: q.fiyatlar.map((f) => {
        const o = eskiler.get(`${q.id}/${f.kalemId}`);
        // Basamakları bilmeyen ekran (gönderilmeyen alan) kaydedince kademeli fiyat silinmez; boş liste siler.
        return { ...f, iskontoYuzdesi: al(f.iskontoYuzdesi, o, 'iskontoYuzdesi'), terminGun: al(f.terminGun, o, 'terminGun'), enAzMiktar: al(f.enAzMiktar, o, 'enAzMiktar'),
          vadeGun: geneldenFarkli(al(f.vadeGun, o, 'vadeGun'), q.vadeGun), teslimSekli: geneldenFarkli(al(f.teslimSekli, o, 'teslimSekli')?.trim() || null, q.teslimSekli),
          basamaklar: f.basamaklar ?? o?.basamaklar ?? [],
          // 3437 a: alternatifi bilmeyen ekran kaydedince teklif edilen alternatif silinmez; null siler. Sonucu sunucu yeniden yazar.
          alternatif: f.alternatif !== undefined ? f.alternatif : o?.alternatif ?? null, alternatifSonucu: o?.alternatifSonucu ?? null };
      }),
    })),
  };
}

// 2975 (Veri koşulu): sipariş ve onaylanan toplam teklif satırından canlı okunur; kilitli talepte basamak değişirse onaylanmış tutar
// sessizce değişir. Eşik ve fiyat birlikte karşılaştırılır, sıra önemsizdir.
const basamakIzi = (t: Pick<TalepYazimi, 'teklifler'>): string =>
  JSON.stringify(t.teklifler.flatMap((q) => q.fiyatlar.flatMap((f) => (f.basamaklar ?? []).map((b) => `${q.id}/${f.kalemId}/${Number(b.esik)}/${Number(b.birimFiyat)}`))).sort());
// 2974-1 a: ilk basamak satırın kendisidir ve eşiği en az miktardır; üst basamak onun altında ya da eşitinde olursa hiç seçilmez
// ama toplamı değiştirir. Ekranla aynı kural sunucuda da: korunan (gönderilmeyen) en az miktar dahil.
// 4508: seçimli teklif isteği en az bir kalem taşır ve yalnız talebin kalemlerini ister. Boş seçim iş kuralı (422), talepte hiç olmamış kalem
// bozuk istektir (400). Aynı kayıtta silinen kalem seçimde kalabilir (eski istemci): satırı yazılmaz, kalem silmeyle aynı sonuç. null ya da
// gelmeyen seçim var olan isteği korur, denetlenmez; okunduğu gibi geri gelen seçim de (teklifli isteğin kalemleri gitmişse boş kalabilir).
type IstekKalemGirdisi = Pick<TalepYazimi, 'kalemler' | 'teklifIstekleri'> & Partial<Pick<TalepYazimi, 'teklifler' | 'karar'>>;
// 4508: seçimli istekte firmanın fiyatı ve karardaki payı yalnız istenen kalemlerdedir ("İstenmedi" yalnız gösterim değil, yazmada da
// tutulur). Yazmada gelmeyen ya da null seçim var olan seçimi korur (eski istemci); yeni istek bütün kalemlerdir.
export function teklifIstegiKalemReddi(t: IstekKalemGirdisi, eski: IstekKalemGirdisi | null): { ileti: string; bicim: boolean } | null {
  const kalemler = new Set([...t.kalemler, ...(eski?.kalemler ?? [])].map((x) => x.id));
  const oncekiSecim = new Map((eski?.teklifIstekleri ?? []).map((r) => [r.firmaId, r.kalemIdleri ?? null]));
  const onceki = new Map([...oncekiSecim].map(([f, k]) => [f, k?.join(',')]));
  for (const r of t.teklifIstekleri) {
    if (r.kalemIdleri == null) continue;
    if (r.kalemIdleri.some((x) => !kalemler.has(x))) return { ileti: ILETILER.istekKalemiYok, bicim: true };
    if (r.kalemIdleri.length === 0 && onceki.get(r.firmaId) !== '') return { ileti: ILETILER.istekKalemsiz, bicim: false };
  }
  // Firmanın geçerli seçimi: gelen dizi, yoksa önceki seçim; ikisi de yoksa (eski ya da yeni istek) bütün kalemler, denetim yok.
  const secim = new Map(t.teklifIstekleri.map((r) => [r.firmaId, r.kalemIdleri ?? oncekiSecim.get(r.firmaId) ?? null]));
  const istenmez = (firmaId: number | null, kalemId: string): boolean => {
    const k = firmaId === null ? null : secim.get(firmaId) ?? null;
    return k !== null && !k.includes(kalemId);
  };
  for (const q of t.teklifler ?? []) {
    for (const f of q.fiyatlar) {
      if (!istenmez(q.firmaId, f.kalemId)) continue;
      // Önceden istenmiş, şimdi çıkarılan kalemin fiyatı varsa çıkarma reddedilir; hiç istenmemiş kaleme fiyat biçim hatasıdır.
      const once = q.firmaId === null ? undefined : oncekiSecim.get(q.firmaId);
      const cikarildi = once === null || (once !== undefined && once.includes(f.kalemId));
      return cikarildi ? { ileti: ILETILER.teklifliKalemCikmaz, bicim: false } : { ileti: ILETILER.istenmeyenFiyat, bicim: true };
    }
  }
  const firmasi = new Map((t.teklifler ?? []).map((q) => [q.id, q.firmaId]));
  if (t.karar?.mod === 'bolunmus' && t.karar.bolunme.some((b) => istenmez(firmasi.get(b.teklifId) ?? null, b.kalemId))) {
    return { ileti: ILETILER.istenmeyenKarar, bicim: true };
  }
  return null;
}

export function basamakEsigiReddi(t: Pick<TalepYazimi, 'teklifler'>): string | null {
  const ihlal = t.teklifler.some((q) => q.fiyatlar.some((f) =>
    f.enAzMiktar != null && (f.basamaklar ?? []).some((b) => ondalikKiyas(b.esik, f.enAzMiktar!) <= 0)));
  return ihlal ? ILETILER.basamakEnAz : null;
}
export function basamakKilidiReddi(eskiDurum: TalepDurumu, eski: Pick<TalepYazimi, 'teklifler'>, yeni: Pick<TalepYazimi, 'teklifler'>): string | null {
  return kilitliDurum(eskiDurum) && basamakIzi(eski) !== basamakIzi(yeni) ? ILETILER.kilitliBasamak : null;
}

export interface Degisiklik { onay: boolean; govde: boolean; satinAlma: boolean }

// SAT-64 / V-33: kaydedilen bütünün hangi işlemleri gerektirdiği. Onay eklenirken durum değişimi (ret: degerlendirme)
// onayın parçasıdır; gerisi gövde ya da satın almanın işidir. Teslim bu modülde yazılmaz.
export function degisiklikTuru(eski: TalepYazimi, yeni: TalepYazimi): Degisiklik {
  const eskiOnaylar = new Set(eski.onaylar.map((o) => o.id));
  const onay = yeni.onaylar.some((o) => !eskiOnaylar.has(o.id));
  const govde = govdeIzi(eski, onay) !== govdeIzi(yeni, onay);
  // 4508 (Risk D5): gelmeyen ya da null seçim var olan seçimi korur (yazma yolu); izde de eskisiyle doldurulur, eski istemcinin kaydı satın alma işi sayılmaz.
  const eskiSecim = new Map(eski.teklifIstekleri.map((r) => [r.firmaId, r.kalemIdleri]));
  const doldurulmus = { ...yeni, teklifIstekleri: yeni.teklifIstekleri.map((r) => (r.kalemIdleri == null ? { ...r, kalemIdleri: eskiSecim.get(r.firmaId) ?? null } : r)) };
  return { onay, govde, satinAlma: satinAlmaIzi(eski) !== satinAlmaIzi(doldurulmus) };
}

// Gereken işlemleri kullanıcının işlemleriyle karşılaştırır. Kendi taslağını düzenleyen talep eden `talep-ac` ile yetinir (SAT-82: yalnız taslak).
export function degisiklikReddi(d: Degisiklik, islemler: readonly string[], kendiTaslagi: boolean): string | null {
  if (d.onay && !islemler.includes(ISLEM.onayla)) return ILETILER.yetkiYok;
  if (d.satinAlma && !islemler.includes(ISLEM.yaz)) return ILETILER.yetkiYok;
  if (d.govde && !islemler.includes(ISLEM.yaz) && !(kendiTaslagi && islemler.includes(ISLEM.talepAc))) return ILETILER.yetkiYok;
  return null;
}

// Talep eden taslak ya da teklif istenen talebi açar (prototip: talep eden talebi gönderir).
export const talepEdenDurumu = (d: TalepDurumu): boolean => d === 'taslak' || d === 'teklif_isteniyor';
// SAT-82 (2883; 2871-1 a): talep eden talebin kendisini yalnız teklif istenmeden önce (taslak) değiştirir, teklif istemeye de taslaktan gönderir.
// Teklif toplanırken asıl talep bozulmaz; değişiklik güncelleme talebiyle gelir (2876).
export const talepEdenGovdeDurumu = (eski: TalepDurumu, yeni: TalepDurumu): boolean =>
  (eski === 'taslak' && talepEdenDurumu(yeni)) || (eski === 'talep_onayda' && yeni === 'talep_onayda');

// SAT-30: ayar açıkken kararı veren onaylayamaz; kapalıyken onay dört gözsüz işaretlenir.
// 2398 a: ayar açıkken talebi açan ya da talep eden de onaylayamaz (görevler ayrılığı). Ret serbesttir: talebi durdurur, harcama açmaz.
export function dortGozSonucu(
  kisiId: number, kararVeren: number | null, acik: boolean, talepEdenler: readonly number[], sonuc: 'onay' | 'ret',
): 'red' | 'talepEdenRed' | 'dortGozsuz' | 'normal' {
  if (!acik) return 'dortGozsuz';
  if (kararVeren !== null && kisiId === kararVeren) return 'red';
  return sonuc === 'onay' && talepEdenler.includes(kisiId) ? 'talepEdenRed' : 'normal';
}

// Onaya düşen sipariş önerisinin reti onay kaydı yazmaz, yalnız bu önekle harekete düşer; onay geçmişi (SAT-V6) reti buradan okur.
export const SIPARIS_RET_ONEKI = 'Onaya düşen sipariş reddedildi';

// 4415 a, SAT-V1: işlem kişinin kendisinde mi (rol, kişiye verilen ek işlem), yoksa yalnız vekaletle mi geliyor. Kendi yetkisi olan kendi
// adına karar verir; vekalet yazılmaz.
export function kendiYetkisi(k: { islemler: readonly string[]; vekaletIslemleri?: readonly string[] | undefined }, islem: string): boolean {
  return k.islemler.includes(islem) && !(k.vekaletIslemleri ?? []).includes(islem);
}

// SAT-V2, SAT-V3: vekalet yolunda dört göz verene ayar açıkken uygulanır; vekile onayda ayardan bağımsız uygulanır (kendi açtığı ya da talep
// ettiği talebi, kendi verdiği kararı ve önerdiği kaydı onaylayamaz). Ret serbesttir; ayar açıkken ret de olağan dört gözden geçer.
export function vekaletDortGozu(
  vekilId: number, verenId: number, kararVeren: number | null, acik: boolean, talepEdenler: readonly number[], sonuc: 'onay' | 'ret',
): { ret: string } | { dortGozsuz: boolean } {
  const vekil = dortGozSonucu(vekilId, kararVeren, acik || sonuc === 'onay', talepEdenler, sonuc);
  if (vekil === 'red' || vekil === 'talepEdenRed') return { ret: acik ? ILETILER[vekil === 'red' ? 'dortGoz' : 'dortGozTalepEden'] : ILETILER.vekilKendiBelgesi };
  const veren = dortGozSonucu(verenId, kararVeren, acik, talepEdenler, sonuc);
  if (veren === 'red') return { ret: ILETILER.dortGoz };
  if (veren === 'talepEdenRed') return { ret: ILETILER.dortGozTalepEden };
  return { dortGozsuz: veren === 'dortGozsuz' };
}

// SAT-V5: birden çok verenden vekalet varsa sıradaki (başlangıcı en eski önce) ilk geçen kullanılır; hiçbiri geçmezse ilk ret nedeni döner.
export function vekaletSec<T>(adaylar: readonly { aday: T; ret: string | null }[]): { aday: T } | { ret: string } {
  const gecen = adaylar.find((a) => a.ret === null);
  if (gecen !== undefined) return { aday: gecen.aday };
  return { ret: adaylar[0]?.ret ?? ILETILER.vekaletYok };
}

// Risk k1: satın almada `satin-alma.onayla` geçen her uç burada sınıflıdır. Kabul: vekil girer (okuma ve onay/ret). Ret: işlem yalnız
// vekaletle gelmişse (kişinin kendi yazma ya da onay yetkisi yoksa) 403 (`vekaletleYazamazReddi`). Liste dışında kalan yeni uç testi kırar.
export const VEKALET_UCLARI: { kabul: readonly string[]; ret: readonly string[] } = {
  kabul: [
    'GET /satin-alma-onay-butcesi', 'GET /satin-alma-onayli-liste', 'GET /satin-alma-acilis', 'GET /satin-alma-butce-kullanimi',
    'GET /satin-alma-talepleri/:id/degerlendirme', 'GET /satin-alma-talepleri/:id/kart-ayrintilari',
    'GET /satin-alma-talepleri/:id/tedarikciler/:firmaId/ekler', 'GET /satin-alma-talepleri/:id/tedarikciler/:firmaId/ekler/:ozet/dosya',
    'GET /satin-alma-talepleri/:id/teklifler/:teklifId/ekler', 'GET /satin-alma-talepleri/:id/teklifler/:teklifId/ekler/:ozet/dosya',
    'GET /satin-alma-talepleri/:id/cizimler', 'GET /satin-alma-talepleri/:id/cizimler/:ozet/dosya',
    'POST /satin-alma-talepleri/:id/siparis-onerisi-karari', 'POST /satin-alma-talepleri/:id/talep-onayi',
    // 4557: fiyat kararının onayı/reti; kaydet yolunun onay kuralları (vekaletle karar, dört göz, kademe) aynen işler.
    'POST /satin-alma-talepleri/:id/karar-onayi', 'POST /satin-alma-talepleri/:id/kismi-onay',
    // Logo alış belgeleri ve içerikleri (okuma; Risk k1 bilgi satırı: vekil aralıkta fiyatlı görür).
    'GET /logo/belge-durumlari', 'GET /logo/belge-ara', 'GET /logo/belge-arama-durumu', 'GET /logo/belge-icerigi-durumu', 'GET /logo/belge-icerigi/:tur/:ref',
    // Logo aynası (4423) ve sayfalı satırları (4515): Logo'daki siparişlerin salt okunur listesi; aynı okuma.
    'GET /logo/ayna', 'GET /logo/ayna/liste',
    // 4763: bekleyen belgeler, tek belgenin ayrıntısı ve siparişin Logo'da kalan satırları; listeyle aynı okuma.
    'GET /logo/ayna/:tur/bekleyenler', 'GET /logo/ayna/:tur/:logoKayitNo/belge', 'GET /logo/ayna/:tur/siparis/:siparisId/eksik',
    // 4827: sipariş satırının fazlası ve hareketleri; yalnız adet ve belge no, fiyat taşımaz.
    'GET /stok/fazla',
    // 4540: listenin gösterdiği geçmiş fişlerin kalemleri istekle okunur (fiş alınmaz, Logo'ya yazılmaz); listeyle aynı okuma.
    'POST /logo/ayna/:tur/icerik-oku',
    // Vekalet uçları: tanım yetkisi kişiler modülünde kendi işlemiyle denetlenir (KIS-V2, zincir yok).
    'GET /kisiler/vekaletler', 'GET /kisiler/vekaletler/secenekler', 'POST /kisiler/vekaletler/ekle', 'POST /kisiler/vekaletler/:id/iptal',
  ],
  ret: [
    'POST /satin-alma-talepleri/:id/siparis-degistir', 'POST /satin-alma-talepleri/:id/siparis-onerisi-geri-al',
    'POST /satin-alma-talepleri/:id/siparis-kalemi-degistir', 'POST /satin-alma-talepleri/:id/onayi-kaldir',
  ],
};
export function vekaletleYazamazReddi(k: { islemler: readonly string[]; vekaletIslemleri?: readonly string[] | undefined }): string | null {
  return kendiYetkisi(k, ISLEM.yaz) || kendiYetkisi(k, ISLEM.onayla) || !k.islemler.includes(ISLEM.onayla) ? null : ILETILER.vekaletleYazilmaz;
}

// SAT-53: talep eden yalnız kendi talebini görür. Kararda seçilen teklif açıktır; rakip teklifler sayılsın diye kalır ama adsız ve
// fiyatsızdır (tedarikçi, fiyat, tutar, not yok). Teklif istekleri ve senaryolar görünmez.
// #375: talep eden teklif, fiyat, tedarikçi ve kararı görmez (seçilen teklif dahil). Geçmiş metinleri ve onay notları tedarikçi adı
// ve fiyat taşıyabildiği için talep eden yalnız kendi yazdığı geçmişi görür; onayın sonucu görünür, notu görünmez.
// 2429-ekran b (kullanıcı 09.11): 375'in tedarikçi kısmı kalktı. Tedarikçi bilgisi (teklif istenen firmalar, kalem bağındaki fason
// firması, kararın seçtiği tedarikçiler) talep edene açıktır; teklif, fiyat ve karar (tutar, gerekçe, sabit kur) kapalı kalır.
// 2414 a (K3, K4): birleştirilmiş kaynak talepte kalemler birleşik talepten, kaynağın kalemleriyle süzülerek gelir; seçilen tedarikçiler
// yalnız bu kalemleri kapsayan karar ve tekliflerdendir. Başka kaynağın kalemi ve talep edeni görünmez; birleşik talebin kaynak listesi düşer.
type GorunumKaynagi = Pick<TalepYazimi, 'id' | 'kalemler' | 'karar' | 'onaylar' | 'hareketler'>
  & { teklifler: readonly { id: string; firmaId: number | null; tedarikciAdi: string; fiyatlar: readonly { kalemId: string }[] }[] };
export function talepEdenGorunumu<T extends GorunumKaynagi>(t: T, kisiId: number, birlesen?: Talep): T {
  const kendi = birlesen === undefined ? null : new Set(birlesen.kaynaklar?.find((x) => x.talepId === t.id)?.kalemIdleri ?? []);
  const kalemler = kendi === null ? t.kalemler : birlesen!.kalemler.filter((k) => kendi.has(k.id));
  const teklifler = kendi === null ? t.teklifler : birlesen!.teklifler.filter((q) => q.fiyatlar.some((f) => kendi.has(f.kalemId)));
  const karar = kendi === null ? t.karar : birlesen!.karar;
  const secilenIdler = karar === null ? [] : karar.mod === 'tek' ? [karar.teklifId]
    : karar.bolunme.filter((b) => kendi === null || kendi.has(b.kalemId)).map((b) => b.teklifId);
  const secilenTedarikciler = [...new Set(secilenIdler)].flatMap((id) => {
    const q = teklifler.find((x) => x.id === id);
    return q === undefined ? [] : [{ firmaId: q.firmaId, ad: q.tedarikciAdi }];
  });
  const { kaynaklar: _k, siparisOnaylari: _o, ...geri } = t as T & { kaynaklar?: unknown; siparisOnaylari?: unknown };
  // 5314: şartname metni tedarikçi belgesi içindir; talep edene gitmez (rota okuma yetkisi yoktur).
  const baglar = (x: unknown) => ((x as { kalemBaglari?: KalemBagiCikisi[] }).kalemBaglari ?? [])
    .map((b) => (b.fason?.sartnameler === undefined ? b : { ...b, fason: (({ sartnameler: _s, ...f }) => f)(b.fason) }));
  return {
    ...(geri as T),
    ...('kalemBaglari' in t ? { kalemBaglari: baglar(t) } : {}),
    ...(kendi === null ? {} : {
      kalemler, teklifIstekleri: birlesen!.teklifIstekleri, kalemBaglari: baglar(birlesen).filter((b) => kendi.has(b.kalemId)),
    }),
    secilenTedarikciler,
    teklifler: [], senaryolar: [], karar: null,
    onaylar: t.onaylar.map((o) => ({ ...o, notlar: '', oneri: null })),
    hareketler: t.hareketler.filter((h) => h.kisiId === kisiId),
  };
}

// Kullanıcı satın almanın tamamını görür mü (iş kutusu, bütün talepler, tedarikçiler)?
export const tamGorurMu = (islemler: readonly string[]): boolean =>
  islemler.includes(ISLEM.oku) || islemler.includes(ISLEM.yaz) || islemler.includes(ISLEM.onayla);

// 3401-1 a: fiyat görür = fiyat-oku, yaz ya da onayla (yazan ve onaylayan fiyatla çalışır). Yalnız oku (planlama) tam görür ama fiyatsız.
export const FIYAT_GOREN_ISLEMLER = [ISLEM.fiyatOku, ISLEM.yaz, ISLEM.onayla] as const;
export const fiyatGorurMu = (islemler: readonly string[]): boolean => FIYAT_GOREN_ISLEMLER.some((i) => islemler.includes(i));
// 3401-1 a: yıllık bütçe ve onay limiti tutarları fiyat görenedir; görmeyende bütçe boş, limit listesi boş gelir (limitsiz basamak ayırt edilmez).
export function fiyatsizAyar(a: Ayarlar): Ayarlar {
  const { butceDurumu, ...kalan } = a;
  return {
    ...kalan, ...(butceDurumu === undefined ? {} : { butceDurumu: { ...butceDurumu, sirketGeneli: null, birimsizDepartman: null } }),
    birimler: a.birimler.map((b) => ({ ad: b.ad, yillikButce: null, departmanNo: b.departmanNo ?? null, gecerliButce: null })), onayLimitleri: [],
  };
}
// finans.maliyet-oku tek başına kg fiyatını açar (215 a); satin-alma.oku açmaz.
export const KG_FIYATI_OKUR = [ISLEM.fiyatOku, ISLEM.yaz, 'finans.maliyet-oku'] as const;
// 214 a: talaşın satış fiyatı yalnız maliyeti okuyanındır; satın alma rolleri de görmez.
export const talasFiyatiGorurMu = (islemler: readonly string[]): boolean => islemler.includes('finans.maliyet-oku');

// 3401-1 a: fiyatı göremeyen tam okuyucunun (planlama) talep görünümü. Talep, kalem, tedarikçi, termin ve durum kalır; teklif fiyatları,
// iskonto, nakliye, toplam, karar gerekçesi ve sabit kur, senaryolar ve onay notları düşer (not ve gerekçe fiyat taşıyabilir).
// Geçmişte yalnız kişinin kendi yazdığı kalır (talepEdenGorunumu gibi). Kayıtta gelen gövde de aynı süzgeçten geçip eskiyle kıyaslanır.
type FiyatsizAlanlar = {
  teklifler: readonly object[]; karar: { gerekce: string; ogrenilenler: string; sabitKurlar: readonly object[] } | null; senaryolar: readonly object[];
  onaylar: readonly { notlar: string }[]; hareketler: readonly { kisiId: number | null }[];
};
export function fiyatsizGorunum<T extends FiyatsizAlanlar>(t: T, kisiId: number): T {
  const teklifler = t.teklifler.map((q) => ({
    ...q, iskontoYuzdesi: null, nakliye: null, digerMasraf: null, baskaMasraf: null, kur: null, ilkToplam: null, notlar: '', fiyatlar: [],
  }));
  return {
    ...t,
    teklifler: teklifler as unknown as T['teklifler'],
    karar: t.karar === null ? null : { ...t.karar, gerekce: '', ogrenilenler: '', sabitKurlar: [], oneriler: [] },
    senaryolar: [],
    onaylar: t.onaylar.map((o) => ({ ...o, notlar: '', oneri: null })),
    hareketler: t.hareketler.filter((h) => h.kisiId === kisiId),
  };
}

// S2 (07.10.2026): teklif fiyatı denetim kaydına ne tam gövdeyle ne gövdesiz girer; fiyatı değişen her teklif ve kalem için bir
// ek satırı yazılır. Serbest metin (not, tedarikçi adı) ve dosya eki girmez. Satır sayısı çekirdeğin ek sınırını aşarsa ilk
// satır kesildiğini ve toplamı söyler (denetim ekranında en üstte görünür), ardından ilk 99 değişiklik gelir.
export const FIYAT_IZI_SINIRI = 100;

export type FiyatIzi = Readonly<Record<string, string | number | boolean | null>>;

type TeklifFiyatlari = Pick<Talep, 'teklifler' | 'kalemler'>;

export function fiyatIzleri(eski: TeklifFiyatlari | null, yeni: TeklifFiyatlari): FiyatIzi[] {
  const satirlar: FiyatIzi[] = [];
  const eskiTeklifler = new Map((eski?.teklifler ?? []).map((q) => [q.id, q]));
  const yeniTeklifler = new Map(yeni.teklifler.map((q) => [q.id, q]));
  const miktarlar = new Map([...(eski?.kalemler ?? []), ...yeni.kalemler].map((k) => [k.id, k.miktar]));
  const teklifIdleri = [...new Set([...yeni.teklifler.map((q) => q.id), ...eskiTeklifler.keys()])];
  for (const teklifId of teklifIdleri) {
    const once = eskiTeklifler.get(teklifId);
    const sonra = yeniTeklifler.get(teklifId);
    const onceFiyat = new Map((once?.fiyatlar ?? []).map((f) => [f.kalemId, f.birimFiyat]));
    const sonraFiyat = new Map((sonra?.fiyatlar ?? []).map((f) => [f.kalemId, f.birimFiyat]));
    for (const kalemId of new Set([...sonraFiyat.keys(), ...onceFiyat.keys()])) {
      const onceki = onceFiyat.get(kalemId) ?? null;
      const yeniDeger = sonraFiyat.get(kalemId) ?? null;
      const paraBirimi = (sonra ?? once)!.paraBirimi;
      const birimDegisti = onceki !== null && yeniDeger !== null && once!.paraBirimi !== paraBirimi;
      if (onceki === yeniDeger && !birimDegisti) continue;
      satirlar.push({
        teklifId, firmaId: (sonra ?? once)!.firmaId, kalemId, miktar: miktarlar.get(kalemId) ?? null, paraBirimi,
        ...(birimDegisti ? { oncekiParaBirimi: once!.paraBirimi } : {}), onceki, yeni: yeniDeger,
      });
    }
    // 2975 (Güvenlik N1): üst basamak da fiyattır; eklenen, değişen ve silinen her basamak ayrı satır (eşik sayı olarak eşlenir).
    const basamaklar = (q: typeof once) => new Map((q?.fiyatlar ?? []).flatMap((f) =>
      (f.basamaklar ?? []).map((b) => [`${f.kalemId}/${Number(b.esik)}`, { kalemId: f.kalemId, esik: b.esik, fiyat: b.birimFiyat }] as const)));
    const onceB = basamaklar(once);
    const sonraB = basamaklar(sonra);
    for (const anahtar of new Set([...sonraB.keys(), ...onceB.keys()])) {
      const o = onceB.get(anahtar);
      const y = sonraB.get(anahtar);
      if (o !== undefined && y !== undefined && Number(o.fiyat) === Number(y.fiyat)) continue;
      const b = (y ?? o)!;
      satirlar.push({
        teklifId, firmaId: (sonra ?? once)!.firmaId, kalemId: b.kalemId, miktar: miktarlar.get(b.kalemId) ?? null,
        paraBirimi: (sonra ?? once)!.paraBirimi, basamakEsigi: b.esik, onceki: o?.fiyat ?? null, yeni: y?.fiyat ?? null,
      });
    }
  }
  if (satirlar.length <= FIYAT_IZI_SINIRI) return satirlar;
  return [{ kesildi: true, toplam: satirlar.length, yazilan: FIYAT_IZI_SINIRI - 1 }, ...satirlar.slice(0, FIYAT_IZI_SINIRI - 1)];
}
// Ondalık metinleri kayan noktaya düşmeden karşılaştırır (6 basamak ölçek; sözleşmedeki en çok 6 basamak).
const OLCEK = 6;
function tamSayiya(d: string): bigint {
  const eksi = d.startsWith('-');
  const [tam = '0', kesir = ''] = (eksi ? d.slice(1) : d).split('.');
  const v = BigInt(tam + kesir.padEnd(OLCEK, '0').slice(0, OLCEK));
  return eksi ? -v : v;
}
export const ondalikKiyas = (a: string, b: string): number => {
  const x = tamSayiya(a), y = tamSayiya(b);
  return x === y ? 0 : x < y ? -1 : 1;
};
function ondalikMetni(t: bigint): string {
  const eksi = t < 0n;
  const m = (eksi ? -t : t).toString().padStart(OLCEK + 1, '0');
  const sonuc = `${m.slice(0, -OLCEK)}.${m.slice(-OLCEK)}`.replace(/0+$/, '').replace(/\.$/, '');
  return eksi ? `-${sonuc}` : sonuc;
}
// 4829: satırda teslim kaydı var mı. Tamamı iade edilen satırın neti sıfırdır ama mal gelmiş, irsaliyesi yazılmıştır: sipariş kilitleri sürer.
export const teslimKaydiVarMi = (r: { teslimAlinan: string | null; iadeEdilen?: string | null | undefined }): boolean =>
  (r.teslimAlinan !== null && ondalikKiyas(r.teslimAlinan, '0') > 0) || (r.iadeEdilen ?? null) !== null;
// Yenisi beklenemeyen siparişin nedeni; mal kabulün yazılamadığı durumlarla aynıdır (teslimIsle).
export const IADE_ILETILERI = {
  siparissiz: 'Siparişe bağlı olmayan girişte yenisi beklenmez.',
  secimYok: 'İade edilenin yenisi beklenir mi seçilmedi; sayfayı yenileyip yeniden seçin.',
  kapali: 'Siparişin kalanı kapatılmış; yenisi beklenmez.',
  durum: 'Sipariş açık değil; yenisi beklenmez.',
  ayriliyor: (no: string, grupNo: string): string => `${no} siparişi ${grupNo} grubundan ayrılıyor; ayrılma bitince yenisi beklenir seçilebilir.`,
} as const;
export function iadeBeklemeEngeli(s: { talepDurumu: string; kapali: boolean; ayrilan: { no: string; grupNo: string } | null }): string | null {
  if (s.kapali) return IADE_ILETILERI.kapali;
  if (s.talepDurumu !== 'siparis_verildi') return IADE_ILETILERI.durum;
  return s.ayrilan === null ? null : IADE_ILETILERI.ayriliyor(s.ayrilan.no, s.ayrilan.grupNo);
}
export const ondalikTopla = (l: readonly string[]): string => ondalikMetni(l.reduce((s, d) => s + tamSayiya(d), 0n));

// Kalanı aşan teslim reddedilmez (kullanıcı kararı, 09.10.2026); sipariş satırında fazlası görünür. Fazla yoksa boş.
export function fazlaTeslim(miktar: string, teslimAlinan: string | null): string | null {
  if (teslimAlinan === null) return null;
  const fark = tamSayiya(teslimAlinan) - tamSayiya(miktar);
  return fark > 0n ? ondalikMetni(fark) : null;
}

// SAT-38: siparişin teslim durumu satırların stoktaki kabul miktarından türetilir. Hiç kabul yoksa bekleniyor; her satır tam
// (kabul >= sipariş miktarı) ise tamam; arası kısmi. Siparişte satır yoksa bekleniyor.
export function teslimDurumu(satirlar: readonly { miktar: string; teslimAlinan: string | null }[]): TeslimDurumu {
  if (satirlar.length === 0 || satirlar.every((s) => s.teslimAlinan === null || ondalikKiyas(s.teslimAlinan, '0') <= 0)) return 'bekleniyor';
  return satirlar.every((s) => s.teslimAlinan !== null && ondalikKiyas(s.teslimAlinan, s.miktar) >= 0) ? 'tamam' : 'kismi';
}

// SAT-38: kalite GKK sonucundan türetilir (mal kabulden önceki rota adımı; kullanıcı kararı). Satır başına GKK sonucu:
// hepsi uygun → sorunsuz; hepsi ret → red/iade; karışık ya da şartlı kabul → kısmi sorun. Hiç sonuç yoksa boş.
export type GkkSonucu = 'uygun' | 'sartli_kabul' | 'ret';
// 3876: mal kabul satırının GKK sonucu. Kararı olan satır kararından; hatalısız GKK kararsız kabuldür (Kalite Merkezi girisDurumu ile aynı:
// hatalısız GKK kapanır). Hatalısı olup kararı bekleyen satır henüz sonuç vermez (null).
const KARARDAN_SONUC: Readonly<Record<'kabul' | 'sartli_kabul' | 'red', GkkSonucu>> = { kabul: 'uygun', sartli_kabul: 'sartli_kabul', red: 'ret' };
export function gkkSonucu(o: { karar: 'kabul' | 'sartli_kabul' | 'red' | null; hataliMiktar: string | null }): GkkSonucu | null {
  if (o.karar !== null) return KARARDAN_SONUC[o.karar];
  return Number(o.hataliMiktar ?? '0') > 0 ? null : 'uygun';
}
export function gkkKalitesi(sonuclar: readonly GkkSonucu[]): Kalite | null {
  if (sonuclar.length === 0) return null;
  if (sonuclar.every((s) => s === 'uygun')) return 'sorunsuz';
  if (sonuclar.every((s) => s === 'ret')) return 'red_iade';
  return 'kismi_sorun';
}

// Kayıtlı durum "sipariş verildi" iken bütün siparişler bitmişse talep "teslim alındı" görünür (yazılmaz, türetilir). Kalanı kapatılan
// siparişten mal beklenmez, talep için o da bitmiştir; nasıl bittiğini statü söyler (talepStatusu).
export function gorunenDurum(kayitli: TalepDurumu, siparisler: readonly { teslimDurumu: TeslimDurumu; kapanis: SiparisKapanisi | null }[]): TalepDurumu {
  return kayitli === 'siparis_verildi' && siparisler.length > 0 && siparisler.every((s) => s.teslimDurumu === 'tamam' || s.kapanis !== null) ? 'teslim_alindi' : kayitli;
}
type TeslimSatiri = { miktar: string; teslimAlinan: string | null; iadeEdilen?: string | null | undefined };
export const siparisinKapanisi = (kapatildi: boolean, satirlar: readonly TeslimSatiri[]): SiparisKapanisi | null =>
  siparisKapanisi({ kapatildi, tamGeldi: teslimDurumu(satirlar) === 'tamam', teslimVar: satirlar.some(teslimKaydiVarMi) });
// Kalem birden çok siparişe bölünmüş olabilir. Gelmeyen miktarı kapatılan siparişte kalan ve açık siparişten artık beklenmeyen kalem kapanmıştır.
export function kalemKapanislari(siparisler: readonly { kapanis?: SiparisKapanisi | null | undefined; satirlar: readonly (TeslimSatiri & { kalemId: string })[] }[]): Map<string, SiparisKapanisi> {
  const satirlar = siparisler.flatMap((s) => s.satirlar.map((r) => ({ ...r, kapali: (s.kapanis ?? null) !== null })));
  return new Map([...new Set(satirlar.map((r) => r.kalemId))].flatMap((id) => {
    const rs = satirlar.filter((r) => r.kalemId === id);
    const eksik = rs.filter((r) => teslimDurumu([r]) !== 'tamam');
    const kapanis = siparisKapanisi({ kapatildi: eksik.every((r) => r.kapali), tamGeldi: eksik.length === 0, teslimVar: rs.some(teslimKaydiVarMi) });
    return kapanis === null ? [] : [[id, kapanis] as const];
  }));
}


// SA3 a: ayarlar hiç kaydedilmediyse (yeni kurulumda yalnız TRY vardır) ya da finansa sonradan kur girildiyse, finansta kuru olan para birimi
// ayar listesinde de görünür; finansta kuru olmayan ve listede olmayan para birimi eklenmez.
export type ParaBirimi = (typeof PARA_BIRIMLERI)[number];
export function finanstanEklenenKurlar(listede: readonly string[], finanstaKuruOlan: ReadonlySet<string>): { paraBirimi: ParaBirimi }[] {
  return PARA_BIRIMLERI.filter((p) => !listede.includes(p) && finanstaKuruOlan.has(p)).map((paraBirimi) => ({ paraBirimi }));
}

// 937 b: faizin tek kaynağı finansın faiz tablosudur; finansta o para birimi için oran yoksa boş (sıfır uydurulmaz).
export function aylikFaiz(finansta: string | undefined): string | null {
  return finansta === undefined ? null : sadeOndalik(finansta) ?? null;
}

// SA3 a: teklifte ve sabit kurda geçen para birimleri (yalnız satın almanın listesindekiler); satırı yoksa yazmadan önce eklenir.
export function kullanilanParaBirimleri(t: Pick<TalepYazimi, 'teklifler' | 'karar'>): ParaBirimi[] {
  const gecen = new Set<string>([...t.teklifler.map((q) => q.paraBirimi), ...(t.karar?.sabitKurlar ?? []).map((s) => s.paraBirimi)]);
  return PARA_BIRIMLERI.filter((p) => gecen.has(p));
}

// SA3 a: döviz teklifi kendi gününün kurunu saklar; saklanan kur finansın kuru sonradan değişse de değişmez.
// Gelen kur varsa odur; yoksa aynı para birimi ve günle saklanmış olan; o da yoksa finansın o günkü kuru istenir.
type KurluTeklif = { paraBirimi: string; teklifTarihi: string; kur: string | null };
export type TeklifKuru = { tur: 'hazir'; kur: string | null } | { tur: 'finans'; paraBirimi: string; tarih: string };
export function teklifKuru(q: KurluTeklif, eski: KurluTeklif | undefined): TeklifKuru {
  if (q.paraBirimi === 'TRY' || q.kur !== null) return { tur: 'hazir', kur: q.kur };
  if (eski !== undefined && eski.kur !== null && eski.paraBirimi === q.paraBirimi && eski.teklifTarihi === q.teklifTarihi) return { tur: 'hazir', kur: eski.kur };
  return { tur: 'finans', paraBirimi: q.paraBirimi, tarih: q.teklifTarihi };
}

// SA2 b: katalog kalemi bir malzeme kartına bağlanır. Yeni bağ ya da kart değişikliği aktif ve birimli kart ister.
// Kopya sütunlar (ad, kategori, birim) son göçe kadar karttan doldurulur; okuma karttan yapılır.
type BaglanacakKart = { kod: string; ad: string | null; birim: string | null; onayDurumu: string; kategoriAdi: string | null };
export function katalogKartiReddi(kart: BaglanacakKart | undefined): string | null {
  if (kart === undefined) return ILETILER.kartYok;
  if (kart.onayDurumu !== 'aktif') return ILETILER.kartAktifDegil;
  if (kart.birim === null || kart.birim.trim() === '') return ILETILER.kartBirimsiz;
  return null;
}
// #375, SAT-75 (#1192): talepte seçilebilen kart türleri talep türüne göre ayrılır. Liste açıkça yazılıdır ki malzemelere yeni tür
// eklenince talebe kendiliğinden girmesin. Hizmet talebi yalnız alınan hizmeti seçer; verilen hizmet satıştır.
export const TALEPTE_SECILEN_TURLER = ['hammadde', 'yarimamul', 'mamul', 'sarf', 'demirbas', 'ticari_mal'] as const;
export const TALEP_TURU_KARTLARI = {
  malzeme: { turler: TALEPTE_SECILEN_TURLER, hizmetYonu: undefined },
  hizmet: { turler: ['hizmet'] as const, hizmetYonu: 'alinan' as const },
  fason: { turler: ['hizmet'] as const, hizmetYonu: 'alinan' as const },
} satisfies Record<TalepTuru, { turler: readonly string[]; hizmetYonu: 'alinan' | undefined }>;
export function talepKartiReddi(
  kart: (BaglanacakKart & { tur: string; hizmetYonu?: string | null }) | undefined, talepTuru: TalepTuru = 'malzeme',
): string | null {
  const red = katalogKartiReddi(kart);
  if (red !== null || kart === undefined) return red;
  const izin = TALEP_TURU_KARTLARI[talepTuru];
  if (!(izin.turler as readonly string[]).includes(kart.tur)) return ILETILER.kartTuruTalepteYok;
  return izin.hizmetYonu === undefined || kart.hizmetYonu === izin.hizmetYonu ? null : ILETILER.kartTuruTalepteYok;
}
// 4533 a, 4701 a: onay bekleyen kart ("bekliyor": Logo taslağı ya da onaydaki hizmet kartı) aktif gibi denetlenir (tür, birim yine aranır);
// onayda reddedilen ve onaya gönderilmemiş taslak kart girmez.
export function onaysizKartReddi<K extends { kod: string; onayDurumu: string }>(
  kart: K | undefined, durum: 'bekliyor' | 'reddedildi' | 'taslak' | undefined, red: (k: K | undefined) => string | null,
): string | null {
  if (kart !== undefined && durum === 'reddedildi') return ILETILER.kartReddedildi(kart.kod);
  return red(kart !== undefined && durum === 'bekliyor' ? { ...kart, onayDurumu: 'aktif' } : kart);
}
// 4533 a: satın alma adımı (teklif isteği, teklif, karar) eskisinden farklı yazılıyorsa ya da talep onay öncesinden ileri bir duruma
// geçiyorsa true; onay bekleyen kartla bu adım durur. Taslak, talep onayına gönderme ve iptal serbesttir.
const KART_BEKLEMEZ: readonly TalepDurumu[] = ['taslak', 'talep_onayda', 'iptal'];
interface SatinAlmaAdimi { durum: TalepDurumu; teklifler: readonly unknown[]; teklifIstekleri: readonly unknown[]; karar: unknown }
export function satinAlmaAdimiDegisti(eski: SatinAlmaAdimi | null, yeni: SatinAlmaAdimi): boolean {
  const ileri = yeni.durum !== eski?.durum && !KART_BEKLEMEZ.includes(yeni.durum);
  if (eski === null) return ileri || yeni.teklifler.length > 0 || yeni.teklifIstekleri.length > 0 || yeni.karar !== null;
  return ileri || JSON.stringify([eski.teklifler, eski.teklifIstekleri, eski.karar]) !== JSON.stringify([yeni.teklifler, yeni.teklifIstekleri, yeni.karar]);
}
// SAT-75 (inceleme bulgusu): katalog ve tam talep uçlarında talep türü yoktur; kart iki türden birine uymalıdır
// (fiziksel kart ya da alınan hizmet). Verilen hizmet ve listede olmayan tür satın almaya girmez.
export function satinAlinabilirKartReddi(kart: Parameters<typeof talepKartiReddi>[0]): string | null {
  const malzeme = talepKartiReddi(kart, 'malzeme');
  return malzeme === null || talepKartiReddi(kart, 'hizmet') === null ? null : malzeme;
}
// #1192: kartsız kalemin kategorisi talep türünden gelir; kartlıda kategori karttandır.
export const KARTSIZ_KATEGORI: Record<TalepTuru, string> = { malzeme: '', hizmet: 'Hizmet', fason: 'Fason' };
export function hizliKalemReddi(k: Pick<HizliKalem, 'malzemeNo' | 'ad' | 'birim'>): string | null {
  if (k.malzemeNo !== null) return null;
  if (k.ad === '') return ILETILER.hizliKalemBos;
  return k.birim === '' ? ILETILER.hizliKalemBirimsiz : null;
}
// Başlık talep edenden istenmez: ilk kalemin adı ve kalan kalem sayısı.
export function hizliBaslik(adlar: readonly string[]): string {
  const ilk = (adlar[0] ?? '').slice(0, 120);
  return adlar.length > 1 ? `${ilk} ve ${adlar.length - 1} kalem daha` : ilk;
}
// SAT-76 (karar 87): askıdaki tedarikçiye yeni sipariş verilmez. Yeni sipariş: talep siparişe girerken bütün siparişler, siparişteyken
// eklenen ya da teklifinin firması değişen sipariş. Var olan sipariş tedarikçi sonradan askıya alınsa da sürer ve düzenlenir.
type SiparisKiyasi = { durum: TalepDurumu; teklifler: readonly { id: string; firmaId: number | null }[]; karar: { siparisler: readonly { teklifId: string }[] } | null };
export function yeniSiparisler(eski: SiparisKiyasi, yeni: SiparisKiyasi): { teklifId: string; firmaId: number | null }[] {
  const siparis = (d: TalepDurumu) => d === 'siparis_verildi' || d === 'teslim_alindi';
  if (!siparis(yeni.durum)) return [];
  const firma = (t: SiparisKiyasi, teklifId: string) => t.teklifler.find((q) => q.id === teklifId)?.firmaId ?? null;
  const onceki = new Set(siparis(eski.durum) ? (eski.karar?.siparisler ?? []).map((x) => `${x.teklifId}|${firma(eski, x.teklifId)}`) : []);
  return (yeni.karar?.siparisler ?? []).map((x) => ({ teklifId: x.teklifId, firmaId: firma(yeni, x.teklifId) }))
    .filter((x) => !onceki.has(`${x.teklifId}|${x.firmaId}`));
}
export const yeniSiparisFirmalari = (eski: SiparisKiyasi, yeni: SiparisKiyasi): number[] =>
  [...new Set(yeniSiparisler(eski, yeni).flatMap((x) => (x.firmaId === null ? [] : [x.firmaId])))];
export const askidakiTedarikciReddi = (adlar: readonly string[]): string | null => (adlar.length === 0 ? null : ILETILER.askidakiTedarikci(adlar));
// 236 a, 4513 madde 7 b: tedarikçi durumunun sahibi Kalite Merkezi'dir (değerlendirme). Sipariş yalnız seçilebilirliği "hayır" olan
// durumda reddedilir (Askıda, Uygun değil, Listeden çıkarıldı); Aday, Onay bekliyor ve Şartlı onaylı uyarıyla geçer. Kaydı olmayan
// firma reddedilmez.
export const kaliteSiparisReddi = (durum: TdDurumu | null | undefined): boolean =>
  durum !== null && durum !== undefined && TD_SECILEBILIRLIK[durum].siparis === 'hayir';
// 4508 D6 (4513 b, madde 7): teklif isteğinde süzgeç yok; teklif seçilebilirliği "uyarı" olan firmaya istek eklenince iz yazılır (o anki
// durum). Değerlendirmesi olmayan firma da uyarıdır ("kayit_yok"). Onaylı ve kapsam dışı firmada iz yoktur.
export const TEKLIF_SECIM_KAYIT_YOK = 'kayit_yok';
export const teklifSecimIzi = (durum: TdDurumu | undefined): string | null =>
  (durum === undefined ? TEKLIF_SECIM_KAYIT_YOK : TD_SECILEBILIRLIK[durum].teklif === 'evet' ? null : durum);
// 4921 (4872 madde 17 a): siparişte de aynı iz; seçilebilirliği "uyarı" olan ya da değerlendirmesi olmayan firmaya sipariş gerekçe ister.
// Reddedilen durumda (kaliteSiparisReddi) iz yoktur: sipariş zaten verilmez.
export const siparisSecimIzi = (durum: TdDurumu | undefined): string | null =>
  (durum === undefined ? TEKLIF_SECIM_KAYIT_YOK : TD_SECILEBILIRLIK[durum].siparis === 'uyari' ? durum : null);
// #375: kalem kartsızsa "kart bekliyor"dur; kart bağlanmadan talep siparişe dönmez (SA2 b: kopya tutulmaz, kartsız alım
// stokta teslim alınamaz ve Logo'ya gidemez).
export function kartsizSiparisReddi(eski: TalepDurumu, yeni: TalepDurumu, kalemler: readonly { ad: string; katalogId: string | null }[]): string | null {
  const siparis = (d: TalepDurumu) => d === 'siparis_verildi' || d === 'teslim_alindi';
  if (!siparis(yeni) || siparis(eski)) return null;
  const kartsiz = kalemler.filter((k) => k.katalogId === null).map((k) => k.ad);
  return kartsiz.length === 0 ? null : ILETILER.kartsizSiparis(kartsiz);
}
// Borç 36: sipariş satırı kalemin miktar ve biriminden yazılır; sipariş verilmiş talepte ya da teslimi alınmış satırda kalem değişirse
// var olan satır aynı kimlikle değişir ve teslim hesabı bozulur. Siparişteyken siparişli kalem, her durumda teslimli kalem kilitlidir.
type KilitliKalem = { id: string; ad: string; miktar: string | null; birim: string };
export function siparisliKalemReddi(eski: { durum: TalepDurumu; kalemler: readonly KilitliKalem[]; karar: { siparisler: readonly { satirlar: readonly { kalemId: string; teslimAlinan: string | null; iadeEdilen?: string | null | undefined }[] }[] } | null },
  yeniKalemler: readonly KilitliKalem[]): string | null {
  const siparisteMi = eski.durum === 'siparis_verildi' || eski.durum === 'teslim_alindi';
  const kilitli = new Set((eski.karar?.siparisler ?? []).flatMap((x) => x.satirlar)
    .filter((r) => siparisteMi || teslimKaydiVarMi(r)).map((r) => r.kalemId));
  const yeni = new Map(yeniKalemler.map((k) => [k.id, k]));
  const degisen = eski.kalemler.filter((k) => kilitli.has(k.id)).filter((k) => {
    const y = yeni.get(k.id);
    if (y === undefined || y.birim !== k.birim || (y.miktar === null) !== (k.miktar === null)) return true;
    return y.miktar !== null && k.miktar !== null && ondalikKiyas(y.miktar, k.miktar) !== 0;
  });
  return degisen.length === 0 ? null : ILETILER.siparisliKalem(degisen.map((k) => k.ad));
}
// Borç 36 (kullanıcı kararı: kayıtlı ve onaylı değişiklik): siparişteki kalem, onay yetkilisince gerekçeyle değişir. Miktar teslim
// alınandan aşağı inmez; teslimi olan kalemin birimi değişmez (teslim eski birimle sayıldı).
export function siparisKalemiDegisikligiReddi(eski: Pick<Talep, 'durum' | 'kalemler' | 'karar'>, g: { kalemId: string; miktar: string; birim: string }): string | null {
  if (eski.durum !== 'siparis_verildi' && eski.durum !== 'teslim_alindi') return ILETILER.siparisDegisikligiDurumu;
  const kalem = eski.kalemler.find((k) => k.id === g.kalemId);
  const siparisler = (eski.karar?.siparisler ?? []).filter((x) => x.satirlar.some((r) => r.kalemId === g.kalemId));
  const satirlar = siparisler.flatMap((x) => x.satirlar).filter((r) => r.kalemId === g.kalemId);
  if (kalem === undefined || satirlar.length === 0) return ILETILER.siparisteKalemYok;
  const kilitli = siparisler.filter((x) => logodaMi(x) && kilitliMi(x));
  if (kilitli.length > 0) return ILETILER.logoyaGitmisSiparis(kilitli.map((x) => x.no ?? x.teklifId));
  if (kalem.birim === g.birim && kalem.miktar !== null && ondalikKiyas(kalem.miktar, g.miktar) === 0) return ILETILER.siparisDegisikligiYok;
  const teslim = satirlar.map((r) => r.teslimAlinan ?? '0').reduce((a, b) => (ondalikKiyas(a, b) >= 0 ? a : b));
  if (satirlar.some(teslimKaydiVarMi) && kalem.birim !== g.birim) return ILETILER.teslimliBirimDegismez;
  return ondalikKiyas(g.miktar, teslim) < 0 ? ILETILER.teslimdenAz(teslim) : null;
}
// #205 karar 1, S2 b: Logo'ya gitmiş siparişin değişikliği Logo'ya düzenleme olarak gider. Tedarikçi ve para birimi değişmez, sipariş
// karardan çıkmaz; irsaliye görmüş (teslimi olan) siparişin satırı, miktarı, birim fiyatı, iskontosu ve termini de değişmez.
// 3437 a (dilim 3a): teklif edilen alternatifin aday kartı: boş nitelik istenenin aynısıdır; ölçü kartın istenen ölçüsünün üstüne yazılır.
export function alternatifAdayi(zarf: AlternatifZarfi, a: TeklifAlternatifi) {
  const olcu: Record<string, number> = Object.fromEntries(zarf.olcu.map((o) => [o.anahtar, o.istenen]));
  if (zarf.boy && zarf.boy.istenen !== null) olcu[zarf.boy.anahtar] = zarf.boy.istenen;
  return {
    no: 0, aile: null, sinif: null, form: zarf.form,
    kalite: a.kalite ?? zarf.kalite.istenen, durum: a.durum ?? zarf.durum.istenen, yuzey: a.yuzey ?? zarf.yuzey.istenen,
    olcu: { ...olcu, ...a.olcu },
  };
}
export type ZarfDegerlendirici = (z: AlternatifZarfi, aday: ReturnType<typeof alternatifAdayi>) => { sonuc: ZarfSonucu; nedenler: string[] };
// Sonuç talep edenin şartlı işareti olmadan hesaplanır; şartlı çıkan sonuç işaret varsa "talep" izniyle yazılır. Böylece onay kaydında
// iznin talepte mi (işaret) yoksa sonradan mı verildiği ayrılır.
// 3437 a (dilim 3b-1, Risk B8): talep edenin sonradan verdiği izin (soru, ret) yalnız aynı alternatif yeniden kaydedilirse korunur;
// alternatif değişince izin düşer ve yeniden sorulur.
// 3593 (Risk S7): teklif işlem yazmadıysa ana kartın işlemi sayılır; ana karttan farklı işlem kabul sınırıyla geçmez (sınır dışı).
type OncekiAlternatif = { alternatif: TeklifAlternatifi | null; alternatifSonucu: AlternatifSonucu | null } | null;
export function alternatifSonucuHesapla(
  zarf: AlternatifZarfi, k: KabulSiniri | null, a: TeklifAlternatifi, degerlendir: ZarfDegerlendirici,
  onceki: OncekiAlternatif = null, anaIslemler: readonly string[] | null = null,
): AlternatifSonucu {
  const y = kabulYazimi(k);
  const r = degerlendir(kabulZarfi(zarf, y === null ? null : { ...y, sartliKabul: false }), alternatifAdayi(zarf, a));
  const islemFarki = a.islem != null && anaIslemler !== null && !ayniIslem(a.islem, anaIslemler);
  const sonuc: AlternatifSonucu = islemFarki
    ? { sonuc: 'disi', nedenler: [ILETILER.alternatifIslemFarki(a.islem!.join(' + ')), ...r.nedenler].slice(0, 20), izin: null }
    : { sonuc: r.sonuc, nedenler: r.nedenler.slice(0, 20), izin: r.sonuc === 'sartli' && y?.sartliKabul === true ? 'talep' : null };
  return oncekiniKoru(sonuc, a, onceki);
}
const ayniIslem = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));
// 3593 (Risk S3, S5, S6): alternatif kartıyla gelen teklif. Kart kalemde işaretli olmalı; sınır kayıt anında dondurulur (yeni kart ya da
// değişen alternatif) ya da önceki satırdan aynen alınır. Sınır dışı değer kaydedilmez (red iletisi döner). İşaretli şartlı kart talep
// edenin kabulüdür (izin 'talep'). Uyum denetimi malzemelerin saf kuralıdır (uyum).
export function kartliAlternatifSonucu(
  kart: NonNullable<AlternatifSonucu['kart']>, a: TeklifAlternatifi, ad: string,
  uyum: (k: NonNullable<AlternatifSonucu['kart']>, a: TeklifAlternatifi) => { uyar: boolean; neden: string },
  onceki: OncekiAlternatif = null, uyarilar: readonly string[] = [],
): AlternatifSonucu | string {
  const u = uyum(kart, a);
  if (!u.uyar) return ILETILER.alternatifKartiDisi(ad, kart.ad, u.neden);
  // 4280 D5 (karar a): satın almanın önerdiği kart talep edenin onayına kadar şartlıdır (izin yok); kartın kendi türü şartlıysa da öyle.
  if (kart.oneri === true) {
    const nedenler = [ILETILER.alternatifOnerisi, `${kart.ad}: ${u.neden}`.slice(0, 300), ...uyarilar].slice(0, 20);
    return oncekiniKoru({ sonuc: 'sartli', nedenler, izin: null, kart }, a, onceki);
  }
  const sartli = kart.tur === 'sartli';
  const sonuc: AlternatifSonucu = { sonuc: sartli ? 'sartli' : 'icinde', nedenler: [`${kart.ad}: ${u.neden}`.slice(0, 300), ...uyarilar].slice(0, 20), izin: sartli ? 'talep' : null, kart };
  return oncekiniKoru(sonuc, a, onceki);
}
// Önceki satırın dondurulan sınırı aynı alternatifte (nitelikler, işlem ve kart aynı) kullanılır; set silinip kartId boşalmışsa da.
export function dondurulmusKart(a: TeklifAlternatifi, onceki: OncekiAlternatif): NonNullable<AlternatifSonucu['kart']> | null {
  const k = onceki?.alternatifSonucu?.kart;
  return k && onceki.alternatif && alternatifIzi(onceki.alternatif) === alternatifIzi(a) ? k : null;
}
function oncekiniKoru(sonuc: AlternatifSonucu, a: TeklifAlternatifi, onceki: OncekiAlternatif): AlternatifSonucu {
  const o = onceki?.alternatifSonucu;
  if (!o || !onceki.alternatif || alternatifIzi(onceki.alternatif) !== alternatifIzi(a)) return sonuc;
  // 3b-2: açılan kart aynı alternatifte kalır; alternatif değişince düşer.
  const kart = o.kartNo != null && sonuc.sonuc !== 'ayni' && sonuc.sonuc !== 'disi' ? { kartNo: o.kartNo } : {};
  if (sonuc.sonuc !== 'sartli' || sonuc.izin !== null || (o.izin !== 'soru' && o.izin !== 'ret')) return { ...sonuc, ...kart };
  return { ...sonuc, izin: o.izin, izinKisiId: o.izinKisiId ?? null, izinZaman: o.izinZaman ?? null, izinNotu: o.izinNotu ?? null, ...kart };
}
// Alternatifin anahtar sırasından bağımsız izi (boş nitelik ile null aynıdır).
export const alternatifIzi = (a: TeklifAlternatifi): string =>
  JSON.stringify([a.kalite ?? null, a.durum ?? null, a.yuzey ?? null, Object.entries(a.olcu).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)),
    a.islem == null ? null : [...a.islem].sort(), a.kartId ?? null]);
// Teklifte bilinmeyen ölçü anahtarı yazılmaz (motor tanımadığı anahtarı karşılaştırmaz, sonuç yanlış "aynı" çıkardı).
export function alternatifOlcuReddi(zarf: AlternatifZarfi, a: TeklifAlternatifi, ad: string): string | null {
  const bilinen = new Set([...zarf.olcu.map((o) => o.anahtar), ...(zarf.boy ? [zarf.boy.anahtar] : [])]);
  const yabanci = Object.keys(a.olcu).find((x) => !bilinen.has(x));
  return yabanci === undefined ? null : ILETILER.alternatifOlcu(ad, yabanci);
}
// Kararın seçtiği satırlar: tek teklifte teklifin bütün fiyatları, bölünmüş kararda kalemin teklifi.
export function secilenSatirlar(t: Pick<TalepYazimi, 'teklifler' | 'karar'>) {
  const k = t.karar;
  if (k === null) return [];
  return t.teklifler.flatMap((q) => q.fiyatlar
    .filter((f) => (k.mod === 'tek' ? k.teklifId === q.id : k.bolunme.some((b) => b.teklifId === q.id && b.kalemId === f.kalemId)))
    .map((f) => ({ teklifId: q.id, ...f })));
}
// Karar sınır dışı alternatifi seçemez; şartlı alternatif talep edenin izni ister; alternatifli satırın siparişi alternatif kartı bekler.
export function alternatifKararReddi(t: Pick<TalepYazimi, 'teklifler' | 'karar' | 'kalemler' | 'durum'>): string | null {
  const ad = (id: string) => t.kalemler.find((x) => x.id === id)?.ad ?? id;
  for (const f of secilenSatirlar(t)) {
    const s = f.alternatifSonucu;
    if (!s || s.sonuc === 'ayni') continue;
    if (s.sonuc === 'disi') return ILETILER.alternatifDisi(ad(f.kalemId), s.nedenler.join(', ') || 'sınır dışı');
    if (s.sonuc === 'sartli' && s.izin === null) return ILETILER.alternatifSartli(ad(f.kalemId));
    if (s.sonuc === 'sartli' && s.izin === 'ret') return ILETILER.alternatifReddedildi(ad(f.kalemId));
    // 3b-3b: sipariş yalnız kartı açılmış alternatifle; kartın durumu, emir bağı ve ihtiyaç servis denetler (alternatifSiparisReddi).
    if ((t.durum === 'siparis_verildi' || t.durum === 'teslim_alindi') && s.kartNo == null) return ILETILER.alternatifSiparis(ad(f.kalemId));
  }
  return null;
}
// 3437 a (dilim 3b-1): talep eden şartlı alternatife teklif toplanırken ve onaylı karardan önce karar verir. Teklif satırı gördüğü
// alternatifi taşımalı; talepteki işaretle verilmiş izin değişmez; kararda seçili satırın izni değişmez (karar geçersiz kalmasın).
export function alternatifIzniReddi(
  t: Pick<TalepYazimi, 'teklifler' | 'karar' | 'durum' | 'onaylar'>, g: { teklifId: string; kalemId: string; alternatif: TeklifAlternatifi },
): string | null {
  if (!['teklif_isteniyor', 'degerlendirme', 'onayda'].includes(t.durum) || (t.durum === 'onayda' && kararGecerliOnayliMi(t))) return ILETILER.alternatifIzniAsamasi;
  const f = t.teklifler.find((q) => q.id === g.teklifId)?.fiyatlar.find((x) => x.kalemId === g.kalemId);
  if (!f?.alternatif || f.alternatifSonucu?.sonuc !== 'sartli' || f.alternatifSonucu.izin === 'talep') return ILETILER.alternatifIzniYok;
  if (alternatifIzi(f.alternatif) !== alternatifIzi(g.alternatif)) return ILETILER.alternatifIzniYok;
  return secilenSatirlar(t).some((x) => x.teklifId === g.teklifId && x.kalemId === g.kalemId) ? ILETILER.alternatifIzniKararda : null;
}
// Talep edenin gördüğü şartlı alternatifler, kalem başına (fiyat ve tedarikçi yok).
export function sartliAlternatifler(
  t: { teklifler: readonly { id: string; fiyatlar: readonly { kalemId: string; alternatif?: TeklifAlternatifi | null; alternatifSonucu?: AlternatifSonucu | null }[] }[] },
): Map<string, SartliAlternatif[]> {
  const m = new Map<string, SartliAlternatif[]>();
  for (const q of t.teklifler) {
    for (const f of q.fiyatlar) {
      const s = f.alternatifSonucu;
      if (!f.alternatif || s?.sonuc !== 'sartli') continue;
      m.set(f.kalemId, [...(m.get(f.kalemId) ?? []), {
        teklifId: q.id, alternatif: f.alternatif, nedenler: s.nedenler, izin: s.izin, izinZaman: s.izinZaman ?? null, izinNotu: s.izinNotu ?? null,
      }]);
    }
  }
  return m;
}
type SartliAlternatif = NonNullable<Talebim['kalemler'][number]['sartliAlternatifler']>[number];
// 3437-3b-3b (Risk plan 2, P3 ve C1): alternatifle verilen sipariş satırı emrin bileşenini ikame eder. Satır tek emre bağlı, fason değil;
// alternatif kart aktif; iki kartın stok birimi ve sipariş birimi aynı; emirde istenen kart hiç kullanılmamış (sarf ve ayırma yok) ve sipariş
// emrin istenen kart ihtiyacının tamamını karşılar (kısmi ikame yok). İhtiyaç null: emrin bileşenlerinde istenen kart yok.
export function alternatifSiparisReddi(g: {
  ad: string; emirNo: string; fason: boolean; emirVar: boolean; kart: { kod: string; onayDurumu: string; birim: string | null } | undefined;
  anaBirim: string | null; siparisBirimi: string; miktar: string; ihtiyac: string | null; kullanilan: string;
}): string | null {
  if (g.fason) return ILETILER.alternatifFason(g.ad);
  if (!g.emirVar) return ILETILER.alternatifEmirsiz(g.ad);
  if (g.kart === undefined) return ILETILER.alternatifSiparis(g.ad);
  if (g.kart.onayDurumu === 'iptal') return ILETILER.alternatifKartIptal(g.ad, g.kart.kod);
  if (g.kart.onayDurumu !== 'aktif') return ILETILER.alternatifKartOnayda(g.ad, g.kart.kod);
  const birim = (x: string | null) => (x ?? '').trim().toLocaleLowerCase('tr');
  const [alt, ana] = [birim(g.kart.birim) === '' ? null : g.kart.birim!.trim(), birim(g.anaBirim) === '' ? null : g.anaBirim!.trim()];
  if (alt === null || ana === null || birim(alt) !== birim(ana)) return ILETILER.alternatifBirim(g.ad, alt, ana);
  if (birim(g.siparisBirimi) !== birim(ana)) return ILETILER.alternatifSiparisBirimi(g.ad, g.siparisBirimi.trim(), ana);
  if (g.ihtiyac === null) return ILETILER.alternatifEmirdeYok(g.ad, g.emirNo);
  if (ondalikKiyas(g.kullanilan, '0') > 0) return ILETILER.alternatifEmirdeKullanildi(g.ad, g.emirNo);
  if (ondalikKiyas(g.miktar, g.ihtiyac) < 0) return ILETILER.alternatifEksik(g.ad, g.emirNo, `${g.ihtiyac} ${g.anaBirim ?? ''}`.trim());
  return null;
}
// 3437 a (dilim 3b-2): karar onaylanınca kartı açılacak alternatifler (seçilen, aynı olmayan, kartı henüz olmayan satırlar).
// 3b-3b (Risk N1): kartı malzemelerde iptal edilmiş satır da yeniden kart bekler (iptaller).
export function kartBekleyenAlternatifler(
  t: Pick<TalepYazimi, 'teklifler' | 'karar'>, iptaller: ReadonlySet<number> = new Set(),
): { teklifId: string; kalemId: string; alternatif: TeklifAlternatifi; kart: AlternatifSonucu['kart'] }[] {
  return secilenSatirlar(t).flatMap((f) => (f.alternatif && f.alternatifSonucu && f.alternatifSonucu.sonuc !== 'ayni'
    && (f.alternatifSonucu.kartNo == null || iptaller.has(f.alternatifSonucu.kartNo))
    ? [{ teklifId: f.teklifId, kalemId: f.kalemId, alternatif: f.alternatif, kart: f.alternatifSonucu.kart ?? null }] : []));
}
type LogoKiyas = Pick<TalepYazimi, 'kalemler' | 'teklifler' | 'karar'>;
const sadeOndalik = (x: string | null | undefined): string | null => (x === null || x === undefined ? null : x.includes('.') ? x.replace(/0+$/, '').replace(/\.$/, '') : x);
// Logo'daki siparişin içeriği: iskonto, termin ve satırlar (kalem, miktar, birim, birim fiyat). Kapsam sipariş satırlarının kuralıyla aynı.
function logoIcerigi(t: LogoKiyas, teklifId: string, terminli = true): string {
  const q = t.teklifler.find((x) => x.id === teklifId);
  const k = t.karar;
  const kapsam = k === null ? [] : k.mod === 'tek' ? (q?.fiyatlar ?? []).map((f) => f.kalemId) : k.bolunme.filter((b) => b.teklifId === teklifId).map((b) => b.kalemId);
  const satirlar = t.kalemler.filter((x) => kapsam.includes(x.id) && x.miktar !== null)
    .map((x) => [x.id, sadeOndalik(x.miktar), x.birim, sadeOndalik(q?.fiyatlar.find((f) => f.kalemId === x.id)?.birimFiyat)])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const termin = terminli ? k?.siparisler.find((x) => x.teklifId === teklifId)?.beklenenTeslim ?? null : null;
  return JSON.stringify([sadeOndalik(q?.iskontoYuzdesi), termin, satirlar]);
}
type LogoSiparisi = {
  teklifId: string; no: string | null; logo: {
    kayitNo: string | null; iptalDurumu: string | null; kapatmaDurumu?: string | null; bekletmeIstegi?: string | null; bekletmeDurumu?: string | null; logodanAlindi?: boolean;
  } | null;
  satirlar: readonly { miktar?: string; teslimAlinan: string | null; iadeEdilen?: string | null | undefined }[];
};
const logodaMi = (x: LogoSiparisi) => (x.logo?.kayitNo ?? null) !== null;
const logodanMi = (x: LogoSiparisi) => x.logo?.logodanAlindi === true;
type KararliTalep = { karar: { siparisler: readonly LogoSiparisi[] } | null };
// 4419 Madde 1 a (açıldığı taraf ana): Logo'dan alınan siparişte CORE'da yalnız termin, not, teslim yöntemi (Logo'da karşılığı yok) ve mal kabul değişir. Kapatma, bekletme ve
// iptal Logo'da yapılır; CORE kuyruğa yazmaz (sorgulardaki LOGOYA_YAZILIR koşulu ikinci kattır).
export const LOGODAN_ALINANDA_DEGISEBILIR: ReadonlySet<string> = new Set(['termin', 'not', 'icNot', 'teslimYontemi']);
export function logodanAlinanSiparisReddi(eski: KararliTalep, teklifId: string, alanlar: readonly string[] | null = null): string | null {
  const x = (eski.karar?.siparisler ?? []).find((y) => y.teklifId === teklifId);
  if (x === undefined || !logodanMi(x)) return null;
  if (alanlar !== null && alanlar.every((a) => LOGODAN_ALINANDA_DEGISEBILIR.has(a))) return null;
  return ILETILER.logodanAlinan([x.no ?? x.teklifId]);
}
/** Talep kaydında: Logo'dan alınan sipariş karardan çıkmaz, firması, parası, satırı ve fiyatı değişmez; talep iptal edilmez. Termin serbest. */
export function logodanAlinanKayitReddi(eski: LogoKiyas & KararliTalep & { durum: TalepDurumu }, yeni: LogoKiyas & { durum: TalepDurumu }): string | null {
  const alinanlar = (eski.karar?.siparisler ?? []).filter(logodanMi);
  if (alinanlar.length === 0) return null;
  const iptal = yeni.durum === 'iptal' && eski.durum !== 'iptal';
  const degisen = alinanlar.filter((x) => {
    if (iptal || !(yeni.karar?.siparisler ?? []).some((y) => y.teklifId === x.teklifId)) return true;
    const eq = eski.teklifler.find((q) => q.id === x.teklifId);
    const yq = yeni.teklifler.find((q) => q.id === x.teklifId);
    if (eq === undefined || yq === undefined || eq.firmaId !== yq.firmaId || eq.paraBirimi !== yq.paraBirimi) return true;
    return logoIcerigi(eski, x.teklifId, false) !== logoIcerigi(yeni, x.teklifId, false);
  });
  return degisen.length === 0 ? null : ILETILER.logodanAlinan(degisen.map((x) => x.no ?? x.teklifId));
}
/** 4217 D2b: verilen siparişlerden Logo içeriği (kalem, miktar, fiyat, başlık) değişenler. Gruptaki siparişin kendi Logo kaydı yoktur
 *  (kayıt grubun fişidir); logoGuncellenecekSiparisler onu görmez, grup Logo'dayken değişiklik bununla yakalanır. */
export function logoIcerigiDegisenler(eski: LogoKiyas, yeni: LogoKiyas, teklifIdler: readonly string[]): string[] {
  return teklifIdler.filter((t) => logoIcerigi(eski, t) !== logoIcerigi(yeni, t));
}
// Grubun tek fişinin başlığı: firma, para birimi, etkin kur (sabit kur yoksa teklif kuru; TRY'de yok) ve iskonto. Gönderim sorgusuyla aynı alanlar.
function grupFisBasligi(t: LogoKiyas, teklifId: string): string {
  const q = t.teklifler.find((x) => x.id === teklifId);
  if (q === undefined) return 'yok';
  const kur = q.paraBirimi === 'TRY' ? null : (t.karar?.sabitKurlar.find((x) => x.paraBirimi === q.paraBirimi)?.kur ?? q.kur);
  return JSON.stringify([q.firmaId, q.paraBirimi, sadeOndalik(kur), sadeOndalik(q.iskontoYuzdesi)]);
}
/** 4217 D2b-1 (Risk 1): açık gruptaki siparişlerden fiş başlığı değişenler. Grup kurulurken bu alanlar eşit istenir; sonradan değişirse
 *  fiş yanlış başlıkla gider ya da Logo'daki fiş CORE'dan ayrışır. Logo durumundan bağımsızdır. */
export function grupBasligiDegisenler(eski: LogoKiyas, yeni: LogoKiyas, teklifIdler: readonly string[]): string[] {
  return teklifIdler.filter((t) => grupFisBasligi(eski, t) !== grupFisBasligi(yeni, t));
}
const irsaliyeliMi = (x: LogoSiparisi) => x.satirlar.some(teslimKaydiVarMi);
// Kalanı kapatılmış sipariş irsaliyeli gibi kilitlidir: Logo'da kapanmış satır düzenlenmez.
const kilitliMi = (x: LogoSiparisi) => irsaliyeliMi(x) || (x.logo?.kapatmaDurumu ?? null) !== null;
export function logoSiparisDegisikligiReddi(eski: LogoKiyas & { karar: { siparisler: readonly LogoSiparisi[] } | null }, yeni: LogoKiyas): string | null {
  const degisen = (eski.karar?.siparisler ?? []).filter(logodaMi).filter((x) => {
    const eq = eski.teklifler.find((q) => q.id === x.teklifId);
    const yq = yeni.teklifler.find((q) => q.id === x.teklifId);
    if (eq === undefined || yq === undefined || !(yeni.karar?.siparisler ?? []).some((y) => y.teklifId === x.teklifId)) return true;
    if (eq.firmaId !== yq.firmaId || eq.paraBirimi !== yq.paraBirimi) return true;
    return kilitliMi(x) && logoIcerigi(eski, x.teklifId) !== logoIcerigi(yeni, x.teklifId);
  });
  return degisen.length === 0 ? null : ILETILER.logoyaGitmisSiparis(degisen.map((x) => x.no ?? x.teklifId));
}
// Kayıtta içeriği değişen, Logo'da kaydı olan ve iptali kuyrukta olmayan siparişler: Logo'ya düzenleme gider.
export function logoGuncellenecekSiparisler(eski: LogoKiyas & { karar: { siparisler: readonly LogoSiparisi[] } | null }, yeni: LogoKiyas): string[] {
  const siparisler: readonly LogoSiparisi[] = eski.karar?.siparisler ?? [];
  return siparisler.filter((x) => logodaMi(x) && (x.logo?.iptalDurumu ?? null) === null)
    .filter((x) => logoIcerigi(eski, x.teklifId) !== logoIcerigi(yeni, x.teklifId)).map((x) => x.teklifId);
}
// "Kalanı kapat" (#205 S2 b): siparişi verilmiş talebin Logo'daki, iptal ya da kapatılmamış, teslim alınmamış kalanı olan siparişi.
export function siparisKapatmaReddi(eski: Pick<Talep, 'durum'> & { karar: { siparisler: readonly LogoSiparisi[] } | null }, teklifId: string): string | null {
  if (eski.durum !== 'siparis_verildi' && eski.durum !== 'teslim_alindi') return ILETILER.kapatmaDurumu;
  const x = (eski.karar?.siparisler ?? []).find((y) => y.teklifId === teklifId);
  if (x === undefined) return ILETILER.kapatmaSiparisYok;
  if (!logodaMi(x)) return ILETILER.kapatmaLogoda;
  if ((x.logo?.iptalDurumu ?? null) !== null || (x.logo?.kapatmaDurumu ?? null) !== null) return ILETILER.kapatmaVar;
  const kalanVar = x.satirlar.some((r) => r.miktar === undefined || ondalikKiyas(r.teslimAlinan ?? '0', r.miktar) < 0);
  return kalanVar ? null : ILETILER.kapatmaKalanYok;
}
// 2966-1 b, 2972-1 b: "Logo'da beklet" Logo'daki siparişi öneri durumuna çeker, "serbest bırak" geri alır; CORE'da sipariş sürer (2972-2 a).
// Hatada kalan istek yeniden verilebilir; sıradaki istek değiştirilmez (önce gitsin ya da hatası görünsün).
export function siparisBekletmeReddi(
  eski: Pick<Talep, 'durum'> & { karar: { siparisler: readonly LogoSiparisi[] } | null }, teklifId: string, istek: 'beklet' | 'serbest',
): string | null {
  if (eski.durum !== 'siparis_verildi' && eski.durum !== 'teslim_alindi') return ILETILER.bekletmeDurumu;
  const x = (eski.karar?.siparisler ?? []).find((y) => y.teklifId === teklifId);
  if (x === undefined) return ILETILER.bekletmeSiparisYok;
  if (!logodaMi(x)) return ILETILER.bekletmeLogoda;
  const l = x.logo!;
  if ((l.iptalDurumu ?? null) !== null || (l.kapatmaDurumu ?? null) !== null) return ILETILER.bekletmeKapali;
  if (l.bekletmeDurumu === 'bekliyor') return ILETILER.bekletmeSirada;
  const bekletiliyor = l.bekletmeIstegi === 'beklet' && l.bekletmeDurumu === 'gonderildi';
  const serbestGitti = l.bekletmeIstegi === 'serbest' && l.bekletmeDurumu === 'gonderildi';
  if (istek === 'beklet' && bekletiliyor) return ILETILER.bekletmeZaten;
  if (istek === 'serbest' && (l.bekletmeIstegi == null || serbestGitti)) return ILETILER.serbestZaten;
  return null;
}
// Logo'da kaydı olan sipariş iptal edilince Logo'ya iptal gider; talep iptalden geri dönerse Logo'daki iptalle ayrışır.
export function logoIptalGeriAlmaReddi(eski: Pick<Talep, 'durum' | 'karar'>, yeniDurum: TalepDurumu): string | null {
  if (eski.durum !== 'iptal' || yeniDurum === 'iptal') return null;
  return (eski.karar?.siparisler ?? []).some((x) => (x.logo?.kayitNo ?? null) !== null) ? ILETILER.logoIptalliSiparis : null;
}
export function siparisDegisikligiMetni(kalem: { ad: string; miktar: string | null; birim: string }, g: { miktar: string; birim: string; gerekce: string }): string {
  return `Sipariş değişikliği: ${kalem.ad} ${kalem.miktar ?? '-'} ${kalem.birim} yerine ${g.miktar} ${g.birim}. Gerekçe: ${g.gerekce}`;
}
// Kart #1310, 959 b: teslim yöntemi seçilmiş, siparişi verilmiş (henüz tamamı teslim alınmamış) talepte her kayıtlı tedarikçili sipariş bir
// alımdır; taşımayı yöntem verir. İstenen gün siparişin beklenen teslimi, yoksa talebin ihtiyaç günüdür. Aynı firmaya iki sipariş tek alımdır
// (en erken gün). Yöntemi seçilmemiş talep sevkiyata alım düşürmez.
// 4068: fason iş emrine bağlı kalemin sipariş satırı ayrı alımdır; depo dönen parçayı emri, uygulanan parçanın kartı ve sipariş adediyle
// bekler. Gün satırın termini, yoksa siparişin, yoksa talebin. Bağsız satırlar firma başına tek alımda kalır.
export function talebinAlimlari(
  t: Pick<Talep, 'durum' | 'teslimYontemi' | 'teklifler' | 'karar' | 'ihtiyacTarihi'> & { kalemBaglari?: TalepCikisi['kalemBaglari'] },
): AlimSatiri[] {
  if (t.teslimYontemi === null || t.durum !== 'siparis_verildi') return [];
  const tasima: AlimTasimasi = t.teslimYontemi === 'biz_alacagiz' ? 'biz' : 'firma';
  const baglar = new Map((t.kalemBaglari ?? []).flatMap((b) => (b.fason === null ? [] : [[b.kalemId, b] as const])));
  const alimlar = new Map<number, string | null>();
  const fason: AlimSatiri[] = [];
  for (const sip of t.karar?.siparisler ?? []) {
    const firmaId = t.teklifler.find((x) => x.id === sip.teklifId)?.firmaId ?? null;
    if (firmaId === null) continue;
    const satirlar = (sip as { satirlar?: { id: number; kalemId: string; miktar: string; beklenenTeslim?: string | null }[] }).satirlar ?? [];
    const bagsiz = satirlar.length === 0 || satirlar.some((x) => !baglar.has(x.kalemId));
    for (const x of satirlar) {
      const b = baglar.get(x.kalemId);
      if (b?.fason == null) continue;
      fason.push({
        firmaId, istenenTarih: x.beklenenTeslim ?? sip.beklenenTeslim ?? t.ihtiyacTarihi, tasima, siparisSatiriId: x.id,
        isEmriId: b.fason.isEmriId, uretimEmriId: b.fason.uretimEmriId, malzemeNo: b.uygulanan?.no ?? null, adet: x.miktar,
      });
    }
    if (!bagsiz) continue;
    const gun = sip.beklenenTeslim ?? t.ihtiyacTarihi;
    const onceki = alimlar.get(firmaId);
    alimlar.set(firmaId, onceki === undefined || onceki === null ? gun : gun === null || onceki < gun ? onceki : gun);
  }
  return [...[...alimlar].map(([firmaId, istenenTarih]) => ({ firmaId, istenenTarih, tasima })), ...fason];
}
// D6 b: faturanın bağlanacağı siparişin tedarikçisi (finans firması). Sipariş verilmiş talepte, var olan siparişte ve kayıtlı
// tedarikçide çalışır; ret iletisi ya da firma kimliği döner.
export function siparisFaturaFirmasi(t: Pick<Talep, 'durum' | 'teklifler' | 'karar'>, teklifId: string): { firmaId: number } | { red: string } {
  if (t.durum !== 'siparis_verildi' && t.durum !== 'teslim_alindi') return { red: ILETILER.faturaSiparisDurumu };
  if (!(t.karar?.siparisler ?? []).some((x) => x.teklifId === teklifId)) return { red: ILETILER.faturaSiparisYok };
  const firmaId = t.teklifler.find((x) => x.id === teklifId)?.firmaId ?? null;
  return firmaId === null ? { red: ILETILER.faturaKayitsizTedarikci } : { firmaId };
}
// 1839 (karar 1839 a): üç yollu eşleşme; fatura bağlanırken sipariş, teslim ve fatura karşılaştırılır. Bağ reddedilmez, uyarı
// döner: fatura kısmi teslimde ya da toplu faturada da bağlanabilir. Uyarı rakam taşımaz; fatura tutarı finans rakamıdır (FNS-48).
// Fatura tutarı okunamazsa (null) tutar karşılaştırılmaz.
export function faturaEslesmeUyarilari(
  siparis: { toplam: string | null; paraBirimi: string; satirlar: readonly { miktar: string; teslimAlinan: string | null }[]; kapali?: boolean },
  fatura: { tutar: string; paraBirimi: string } | null,
): string[] {
  const uyarilar: string[] = [];
  const s = siparis.satirlar;
  // 2480: kalanı kapatılmış siparişte eksik teslim bilerek kapatılmıştır, uyarı değildir; toplam çağıranın verdiği gerçekleşen değerdir.
  if (s.some((x) => ondalikKiyas(x.teslimAlinan ?? '0', x.miktar) > 0)) uyarilar.push(ILETILER.eslesmeFazlaTeslim);
  else if (siparis.kapali !== true && s.some((x) => ondalikKiyas(x.teslimAlinan ?? '0', x.miktar) < 0)) uyarilar.push(ILETILER.eslesmeEksikTeslim);
  if (fatura !== null && siparis.toplam !== null) {
    if (fatura.paraBirimi.trim() !== siparis.paraBirimi.trim()) uyarilar.push(ILETILER.eslesmeParaBirimi);
    else {
      const k = ondalikKiyas(fatura.tutar, siparis.toplam);
      if (k > 0) uyarilar.push(ILETILER.eslesmeTutarFazla);
      else if (k < 0) uyarilar.push(ILETILER.eslesmeTutarEksik);
    }
  }
  return uyarilar;
}
// SAT-73 (kart #1124): ödeme planı siparişi verilmiş talebin, finansta kayıtlı tedarikçili siparişine yazılır; firma ve para birimi
// siparişin teklifinden gelir, gövdede gelmez.
export function odemePlaniHedefi(t: Pick<Talep, 'durum' | 'teklifler' | 'karar'>, teklifId: string): { firmaId: number; paraBirimi: string } | { red: string } {
  if (t.durum !== 'siparis_verildi' && t.durum !== 'teslim_alindi') return { red: ILETILER.planSiparisDurumu };
  if (!(t.karar?.siparisler ?? []).some((x) => x.teklifId === teklifId)) return { red: ILETILER.planSiparisYok };
  const q = t.teklifler.find((x) => x.id === teklifId);
  return q?.firmaId == null ? { red: ILETILER.planKayitsizTedarikci } : { firmaId: q.firmaId, paraBirimi: q.paraBirimi };
}
// SAT-74 (kart #1124): siparişe çevrilirken plan tekliften kurulur: avans sipariş tarihinde, kalan beklenen teslimden (yoksa sipariş
// tarihinden) vade günü sonra; ödeme şekli banka havalesi. 2132-2 a: tutarlar KDV dahildir (ödenecek para faturanın toplamıdır);
// oran siparişte elle seçilen, yoksa finansın genel oranı (2132-7). Oran bilinmiyorsa KDV hariç kalır (sıfır uydurulmaz, KDV eklenmez).
// Avans ve toplam ayrı ayrı kuruşa yuvarlanır, kalan farktır: satırların toplamı KDV dahil toplama eşittir.
// 2132-6 a: vadeli satır mal kabul günü varsa ondan, yoksa beklenen teslimden sayılır.
// 2417: vade teslimattan sayılıyorsa her mal kabul günü kendi payıyla ayrı vadeli satırdır (gün + vade); teslim edilmemiş pay beklenen
// teslimden (yoksa sipariş tarihinden) sayılır. Siparişten sayılıyorsa tek satır: sipariş tarihi + vade. Pay toplamı 1'i aşmaz (fazla
// teslim kalanı büyütmez); kuruş farkı son satıra düşer. Aynı güne düşen satırlar birleşir.
export interface OdemeKosulu {
  toplam: string; avans: string; kalan: string; vadeGun: number; siparisTarihi: string | null; beklenenTeslim: string | null; malKabul?: string | null;
  vadeBaslangici?: 'teslim' | 'siparis'; partiler?: readonly { gun: string; oran: string }[]; tamTeslim?: boolean;
  kapali?: boolean; masraf?: string;
  // Vade, beklenen teslim ve gün başına teslim yalnız kalemlerin vadesi farklıysa okunur.
  satirlar?: readonly { mal: string; miktar: string; teslim: string; vadeGun?: number | null; beklenenTeslim?: string | null; partiler?: readonly { gun: string; miktar: string }[] }[];
  // Teklifin ödeme yöntemi; belirtilmediyse plan banka ile dolar.
  odemeYontemi?: OdemeYontemi | null;
}
export type OdemeYontemi = SiparisOdemeYontemi;
// 2463 a, 2472: kalanı kapatılmış siparişin planı gerçekleşen teslim değerine iner (bütçe kullanımıyla aynı tanım, gerceklesenPay).
// Toplam gerçekleşen değerdir; avans siparişin avansı olarak kalır (önceden ödenir), kalan farktır: avans aşarsa kalan eksidir ve vadeli
// satır yazılmaz (2480-1 a: plandaki avans gerçekleşen değere iner). Partiler gerçekleşen teslime oranlanır (payların toplamı 1); kapatılan kalan için dilim yoktur. Açık sipariş değişmez.
export function gerceklesenKosul<T extends OdemeKosulu>(k: T): T {
  if (k.kapali !== true || k.satirlar === undefined) return k;
  const deger = gerceklesenSiparisDegeri(k.satirlar.map((s) => ({ mal: Number(s.mal), miktar: Number(s.miktar), teslim: Number(s.teslim) })), Number(k.masraf ?? '0'));
  const toplam = (Math.round(deger * 100) / 100).toFixed(2);
  const net = (k.partiler ?? []).reduce((t, p) => t + Number(p.oran), 0);
  const partiler = net > 0 ? (k.partiler ?? []).map((p) => ({ gun: p.gun, oran: String(Number(p.oran) / net) })) : [];
  return { ...k, toplam, kalan: ondalikMetni(tamSayiya(toplam) - tamSayiya(k.avans)), partiler, tamTeslim: true };
}
// 2472 M2: avans gerçekleşen değeri aşıyorsa fark (KDV dahil, sipariş dövizinde); aşmıyorsa ya da sipariş açıksa null.
export function avansAsimi(k: OdemeKosulu, kdvOrani: string | null): string | null {
  if (k.kapali !== true) return null;
  const g = gerceklesenKosul(k);
  const kdvli = (x: string) => (kdvOrani === null ? x : kdvEkle(x, kdvOrani));
  const fark = tamSayiya(kdvli(g.avans)) - tamSayiya(kdvli(g.toplam));
  return fark > 0n ? ondalikMetni(fark) : null;
}
// 2472 (2132-6 a): elle ya da faturalı plan değişmez; kapanışta plan toplamının gerçekleşen değerden (KDV dahil) farkı, yoksa null.
export function planGerceklesenFarki(k: OdemeKosulu, kdvOrani: string | null, planTutarlari: readonly string[]): string | null {
  if (k.kapali !== true || planTutarlari.length === 0) return null;
  const g = gerceklesenKosul(k);
  const hedef = kdvOrani === null ? g.toplam : kdvEkle(g.toplam, kdvOrani);
  const fark = planTutarlari.reduce((t, x) => t + tamSayiya(x), 0n) - tamSayiya(hedef);
  return fark === 0n ? null : ondalikMetni(fark);
}
export function vadeDilimleri(k: Pick<OdemeKosulu, 'siparisTarihi' | 'beklenenTeslim' | 'vadeBaslangici' | 'partiler' | 'tamTeslim'>, bugun: string): { gun: string; pay: number }[] {
  const baslangic = k.siparisTarihi ?? bugun;
  if (k.vadeBaslangici === 'siparis') return [{ gun: baslangic, pay: 1 }];
  const dilimler: { gun: string; pay: number }[] = [];
  let kalan = 1;
  for (const p of k.partiler ?? []) {
    let pay = Number(p.oran);
    // Geri alınan teslim son partilerden düşer (mal geri gitti, o payın vadesi yok).
    while (pay < 0 && dilimler.length > 0) {
      const son = dilimler[dilimler.length - 1]!;
      const dus = Math.min(son.pay, -pay);
      son.pay -= dus; kalan += dus; pay += dus;
      if (son.pay <= 1e-9) dilimler.pop();
    }
    pay = Math.min(pay, kalan);
    if (!(pay > 0)) continue;
    dilimler.push({ gun: p.gun, pay });
    kalan -= pay;
  }
  // Teslimi bitmiş siparişte beklenen teslim yoktur: oran yuvarlamasından kalan pay son partiye eklenir (hayali satır yazılmaz).
  if (k.tamTeslim === true && dilimler.length > 0) { dilimler[dilimler.length - 1]!.pay += kalan; kalan = 0; }
  if (kalan > 1e-9) dilimler.push({ gun: k.beklenenTeslim ?? baslangic, pay: kalan });
  return dilimler;
}
// Kalemlerin vadesi farklıysa kalan ödeme kalem kalem dağılır: her kalemin payı kendi teslim günlerine ve kendi vadesine düşer. Masraf
// genel vadede, malın teslim oranıyla dağılır. Kapatılan siparişte pay gerçekleşen değerdir; gelmeyen kalemin satırı kalmaz.
// Kuruş birikerek yuvarlanır: toplam tam tutar, eksi satır çıkmaz.
const kalemVadesiAyriMi = (k: OdemeKosulu): boolean => (k.satirlar ?? []).some((s) => kalemVadesi(k, s) !== k.vadeGun);
function kalemVadeleriyleDagit(k: OdemeKosulu, kalanKurus: bigint, bugun: string, gunEkle: (tarih: string, gun: number) => string): Map<string, bigint> {
  const paylar = new Map<string, number>();
  const ekle = (deger: number, vadeGun: number, dilimler: readonly { gun: string; pay: number }[]) => {
    for (const d of dilimler) {
      const vade = gunEkle(d.gun, vadeGun);
      paylar.set(vade, (paylar.get(vade) ?? 0) + deger * d.pay);
    }
  };
  for (const s of k.satirlar ?? []) {
    const [mal, miktar, teslim] = [Number(s.mal), Number(s.miktar), Number(s.teslim)];
    const alinan = k.kapali === true ? teslim : miktar;
    if (!(mal > 0) || !(alinan > 0) || !(miktar > 0)) continue;
    ekle(mal * (alinan / miktar), kalemVadesi(k, s), vadeDilimleri({
      siparisTarihi: k.siparisTarihi, beklenenTeslim: s.beklenenTeslim ?? k.beklenenTeslim, vadeBaslangici: k.vadeBaslangici ?? 'teslim',
      partiler: (s.partiler ?? []).map((p) => ({ gun: p.gun, oran: String(Number(p.miktar) / alinan) })), tamTeslim: k.kapali === true || teslim >= miktar,
    }, bugun));
  }
  const masraf = Number(k.masraf ?? '0');
  if (masraf > 0) ekle(masraf, k.vadeGun, vadeDilimleri(k, bugun));
  const sirali = [...paylar].sort(([a], [b]) => a.localeCompare(b));
  const toplam = sirali.reduce((t, [, x]) => t + x, 0);
  const gunler = new Map<string, bigint>();
  let birikim = 0, yazilan = 0n;
  sirali.forEach(([vade, x], i) => {
    birikim += x;
    const buraya = i === sirali.length - 1 ? kalanKurus : BigInt(Math.round(Number(kalanKurus) * Math.min(1, birikim / toplam)));
    gunler.set(vade, buraya - yazilan);
    yazilan = buraya;
  });
  return gunler;
}
export function kdvEkle(tutar: string, oran: string): string {
  const kurus = tamSayiya(tutar) / 10n ** BigInt(OLCEK - 2);
  const c = kurus * (10_000n + tamSayiya(oran) / 10n ** BigInt(OLCEK - 2));
  const k = (c + 5_000n) / 10_000n;
  return `${k / 100n}.${(k % 100n).toString().padStart(2, '0')}`;
}
export function varsayilanOdemePlani(kosul: OdemeKosulu, bugun: string, kdvOrani: string | null): { tur: 'avans' | 'vade'; vade: string; yontem: OdemeYontemi; tutar: string }[] {
  const k = gerceklesenKosul(kosul);
  const yontem = k.odemeYontemi ?? 'banka';
  const baslangic = k.siparisTarihi ?? bugun;
  const gunEkle = (tarih: string, gun: number) => new Date(Date.parse(`${tarih}T00:00:00Z`) + gun * GUN_MS).toISOString().slice(0, 10);
  const tamAvans = kdvOrani === null ? k.avans : kdvEkle(k.avans, kdvOrani);
  const kdvliToplam = kdvOrani === null ? k.toplam : kdvEkle(k.toplam, kdvOrani);
  // 2480-1 a: kapalı siparişte plandaki avans gerçekleşen değeri aşmaz (KDV dahil, sipariş dövizinde); aşan kısım geçmiş notundadır.
  const avans = k.kapali === true && ondalikKiyas(tamAvans, kdvliToplam) > 0 ? kdvliToplam : tamAvans;
  const kalan = kdvOrani === null && k.kapali !== true ? k.kalan : ondalikMetni(tamSayiya(kdvliToplam) - tamSayiya(avans));
  const plan: { tur: 'avans' | 'vade'; vade: string; yontem: OdemeYontemi; tutar: string }[] = [];
  if (ondalikKiyas(avans, '0') > 0) plan.push({ tur: 'avans', vade: baslangic, yontem, tutar: avans });
  if (ondalikKiyas(kalan, '0') <= 0) return plan;
  const kalanKurus = tamSayiya(kalan) / 10n ** BigInt(OLCEK - 2);
  const gunler = kalemVadesiAyriMi(k) ? kalemVadeleriyleDagit(k, kalanKurus, bugun, gunEkle) : tekVadeyleDagit(k, kalanKurus, bugun, gunEkle);
  for (const [vade, kurus] of [...gunler].sort(([a], [b]) => a.localeCompare(b))) {
    if (kurus > 0n) plan.push({ tur: 'vade', vade, yontem, tutar: ondalikMetni(kurus * 10n ** BigInt(OLCEK - 2)) });
  }
  return plan;
}
function tekVadeyleDagit(k: OdemeKosulu, kalanKurus: bigint, bugun: string, gunEkle: (tarih: string, gun: number) => string): Map<string, bigint> {
  // Parti bilgisi gelmeyen çağıran (eski kurgu) son mal kabul gününü tek satır kullanır.
  const dilimler = k.partiler === undefined && k.vadeBaslangici === undefined
    ? [{ gun: k.malKabul ?? k.beklenenTeslim ?? k.siparisTarihi ?? bugun, pay: 1 }]
    : vadeDilimleri(k, bugun);
  const gunler = new Map<string, bigint>();
  let dagitilan = 0n;
  dilimler.forEach((d, i) => {
    const kurus = i === dilimler.length - 1 ? kalanKurus - dagitilan : BigInt(Math.round(Number(kalanKurus) * d.pay));
    dagitilan += kurus;
    const vade = gunEkle(d.gun, k.vadeGun);
    gunler.set(vade, (gunler.get(vade) ?? 0n) + kurus);
  });
  return gunler;
}
// Dış operasyon gecikmesi (kart #542; D3 b: dönüş ilk dönüştür). Termin yoksa bilinmez (null). Dönüş geldiyse termini
// aştığı gün, gelmediyse bugünün termini aştığı gün; zamanında olan 0. Günler İstanbul takvimiyle sayılır.
const GUN_MS = 86_400_000;
const istanbulGunu = (zaman: string): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date(zaman));
export function gecikmeGunu(termin: string | null, ilkDonus: string | null, bugun: string): number | null {
  if (termin === null) return null;
  const son = ilkDonus === null ? bugun : istanbulGunu(ilkDonus);
  return Math.max(0, Math.round((Date.parse(son) - Date.parse(termin)) / GUN_MS));
}
// 2424-a c: parçalı dönüşte iki ölçü. Kalan: gönderilen (gönderilmemişse emir adedi) eksi dönen ve hurda; kalan varsa iş bitmemiştir.
export function fasonKalani(adet: number, gonderilen: number | null, donen: number | null, hurda: number | null): number {
  return Math.max(0, Math.max(adet, gonderilen ?? 0) - (donen ?? 0) - (hurda ?? 0));
}
const asim = (termin: string, gun: string): number => Math.max(0, Math.round((Date.parse(gun) - Date.parse(termin)) / GUN_MS));
export function sonDonusGecikmesi(termin: string | null, sonDonus: string | null, kalan: number, bugun: string): number | null {
  if (termin === null) return null;
  return asim(termin, kalan > 0 || sonDonus === null ? bugun : istanbulGunu(sonDonus));
}
export function agirlikliGecikme(termin: string | null, donusler: readonly { gun: string; adet: number; hurda: number }[], kalan: number, bugun: string): number | null {
  if (termin === null) return null;
  const parcalar = [...donusler.map((d) => ({ gun: d.gun, adet: d.adet + d.hurda })), ...(kalan > 0 ? [{ gun: bugun, adet: kalan }] : [])].filter((p) => p.adet > 0);
  const toplam = parcalar.reduce((t, p) => t + p.adet, 0);
  if (toplam === 0) return null;
  return Math.round((parcalar.reduce((t, p) => t + asim(termin, p.gun) * p.adet, 0) / toplam) * 10) / 10;
}
// ---- Fason süresi tahmini ve termin uyumu (saf). Süre ilk gidişten son dönüşe takvim günüdür (ondalık).
export interface FasonSureOrnegi { malzemeNo: number | null; operasyonTipiId: number; firmaId: number; adet: number; sureGun: number }
export interface FasonSureSorgusu { malzemeNo: number; operasyonTipiId: number; firmaId: number; adet: number }
export interface FasonGecmisiSatiri { malzemeNo: number | null; operasyonTipiId: number; firmaId: number; adet: number; ilkGidis: string; sonDonus: string; terminGun: number | null }

// Süresi sıfır ya da eksi, adedi sıfır olan kayıt örnek değildir: yok sayılır, tahmine sıfır girmez.
export function fasonSureOrnekleri(gecmis: readonly FasonGecmisiSatiri[]): FasonSureOrnegi[] {
  return gecmis.flatMap((g) => {
    const sureGun = (Date.parse(g.sonDonus) - Date.parse(g.ilkGidis)) / GUN_MS;
    return Number.isFinite(sureGun) && sureGun > 0 && g.adet > 0 ? [{ malzemeNo: g.malzemeNo, operasyonTipiId: g.operasyonTipiId, firmaId: g.firmaId, adet: g.adet, sureGun }] : [];
  });
}

const ortalama = (l: readonly number[]): number => l.reduce((t, x) => t + x, 0) / l.length;

// Aynı malzeme, operasyon tipi ve firmanın geçmişinden: aynı adet varsa onların ortalaması; yoksa alt ve üst en yakın adetlerin
// ortalama süreleri arasında adede göre doğrusal ara değer; yalnız bir yan varsa en yakın adetin ortalama süresi (süre adetle orantılı büyümez, ölçeklenmez).
// Örnek yoksa ya da adet geçersizse null (sıfır uydurulmaz).
export function fasonSuresiTahmini(ornekler: readonly FasonSureOrnegi[], sorgu: FasonSureSorgusu): number | null {
  if (!(sorgu.adet > 0)) return null;
  const uygun = ornekler.filter((o) => o.malzemeNo === sorgu.malzemeNo && o.operasyonTipiId === sorgu.operasyonTipiId && o.firmaId === sorgu.firmaId);
  if (uygun.length === 0) return null;
  const adetteki = (adet: number): number => ortalama(uygun.filter((o) => o.adet === adet).map((o) => o.sureGun));
  if (uygun.some((o) => o.adet === sorgu.adet)) return adetteki(sorgu.adet);
  const altlar = uygun.filter((o) => o.adet < sorgu.adet).map((o) => o.adet);
  const ustler = uygun.filter((o) => o.adet > sorgu.adet).map((o) => o.adet);
  const alt = altlar.length === 0 ? null : Math.max(...altlar);
  const ust = ustler.length === 0 ? null : Math.min(...ustler);
  if (alt !== null && ust !== null) {
    const [s1, s2] = [adetteki(alt), adetteki(ust)];
    return s1 + ((s2 - s1) * (sorgu.adet - alt)) / (ust - alt);
  }
  return adetteki((alt ?? ust)!);
}

// Termin = ilk gidiş + termin günü; fark gerçek teslimden (son dönüş) terminin çıkarılmasıdır: artı geç, eksi erken (takvim günü, ondalık).
export function fasonTerminFarki(ilkGidis: string, terminGun: number, sonDonus: string): number {
  return (Date.parse(sonDonus) - (Date.parse(ilkGidis) + terminGun * GUN_MS)) / GUN_MS;
}

export interface FasonKirilimi { malzemeNo: number | null; operasyonTipiId: number; firmaId: number; adet: number; ornekSayisi: number; ortalamaSureGun: number }
// Gerçekleşen süreler malzeme, operasyon, firma ve adet kırılımında ortalanır; en uzun süre başta, eşitlikte anahtar sırası.
export function fasonKirilimlari(ornekler: readonly FasonSureOrnegi[]): FasonKirilimi[] {
  const gruplar = new Map<string, FasonSureOrnegi[]>();
  for (const o of ornekler) {
    const anahtar = `${o.malzemeNo ?? ''}|${o.operasyonTipiId}|${o.firmaId}|${o.adet}`;
    gruplar.set(anahtar, [...(gruplar.get(anahtar) ?? []), o]);
  }
  return [...gruplar.entries()]
    .map(([anahtar, l]) => ({ anahtar, k: { malzemeNo: l[0]!.malzemeNo, operasyonTipiId: l[0]!.operasyonTipiId, firmaId: l[0]!.firmaId, adet: l[0]!.adet, ornekSayisi: l.length, ortalamaSureGun: ortalama(l.map((o) => o.sureGun)) } }))
    .sort((a, b) => b.k.ortalamaSureGun - a.k.ortalamaSureGun || (a.anahtar < b.anahtar ? -1 : 1))
    .map((x) => x.k);
}

export interface FasonTerminUyumu { firmaId: number; ornekSayisi: number; gecKalanSayisi: number; ortalamaFarkGun: number }
// Termin günü olmayan kayıt dışarıda kalır; firma başına ortalama fark. Yalnız gösterilir, tahmine girmez.
export function fasonTerminUyumu(gecmis: readonly FasonGecmisiSatiri[]): FasonTerminUyumu[] {
  const firmalar = new Map<number, number[]>();
  for (const g of gecmis) {
    if (g.terminGun === null) continue;
    const fark = fasonTerminFarki(g.ilkGidis, g.terminGun, g.sonDonus);
    if (Number.isFinite(fark)) firmalar.set(g.firmaId, [...(firmalar.get(g.firmaId) ?? []), fark]);
  }
  return [...firmalar.entries()]
    .map(([firmaId, l]) => ({ firmaId, ornekSayisi: l.length, gecKalanSayisi: l.filter((f) => f > 0).length, ortalamaFarkGun: ortalama(l) }))
    .sort((a, b) => b.ortalamaFarkGun - a.ortalamaFarkGun || a.firmaId - b.firmaId);
}

// 898 a: kalemin bağları (uygulanan parça ve fason adım) ayrı okunur; tam talep görünümüne girmez. Bağı olmayan kalemde ikisi de null.
// kendi: 3462 a kalemin talepten farklı termini ve emri (yalnız farklı olanda gelir). rezerveEdilmez: 4680 "Emre rezerve et" kaldırılmış.
// 4898: kalemin geçerli emri ve o emrin iptaliyle ihtiyacın bitip bitmediği.
export interface KalemEmirHali { id: number; no: string; iptal: boolean }
// 4898: işaret yalnız süren taleptedir; iptal edilmiş ya da teslimi tamamlanmış talepte yapılacak iş kalmamıştır.
export const emirIptaliGosterilirMi = (d: TalepDurumu): boolean => d !== 'iptal' && d !== 'teslim_alindi';
// Emirsiz kalem sayıya girmez; iptal emirli kalem yoksa undefined.
export function emirIptaliOzeti(durum: TalepDurumu, haller: readonly (KalemEmirHali | undefined)[]): { iptal: number; emirli: number } | undefined {
  const emirli = haller.filter((h) => h !== undefined);
  const iptal = emirli.filter((h) => h.iptal).length;
  return iptal === 0 || !emirIptaliGosterilirMi(durum) ? undefined : { iptal, emirli: emirli.length };
}
// 4898: talep, emri iptal edilirken birlikte kapatılabilir mi: teklif istenmemiş ve bütün kalemleri kapanan ya da ihtiyacı zaten bitmiş
// emirlere bağlı. Biten emrin kalemi hâlâ gerekli olabilir; o talebe satın alma karar verir.
export function emirleKapatilirMi(
  t: { durum: TalepDurumu; birlesme?: unknown; teklifler: readonly unknown[]; teklifIstekleri: readonly unknown[] },
  haller: readonly (KalemEmirHali | undefined)[], kapananEmirler: ReadonlySet<number>,
): boolean {
  return (t.durum === 'taslak' || t.durum === 'talep_onayda') && t.birlesme == null && t.teklifler.length === 0 && t.teklifIstekleri.length === 0
    && haller.length > 0 && haller.every((h) => h !== undefined && (h.iptal || kapananEmirler.has(h.id)));
}
export interface KalemBagi { uygulananNo?: number | null; kilit?: KalemKilidi; uygulanan: string | null; uygulananRevizyon?: string | null; uygulananKod?: string | null; uygulananAd?: string | null; parcaHali?: FasonParcaHali; fasonAdim: string | null; kendi?: { ihtiyacTarihi: string | null; uretimEmriId: number | null; uretimEmriNo: string | null }; satis?: boolean; musteriTermini?: string; rezerveEdilmez?: boolean; emir?: KalemEmirHali }
// 3121: kalemin kartından kalite, durum, işlem ve ölçü; kartsız kalemde null.
// 3133: kalem satırında kartın dört sütunu (kalite, durum, işlem, ölçü), açıklaması ve kart föyündeki ayrıntı listesi.
export interface KalemOzelligi {
  kalite: string | null; durum: string | null; islem: string | null; olcu: string | null; aciklama: string | null;
  ayrinti: { ad: string; deger: string }[];
  // 4550: teklif formu kartın açıklamalarını ayrı satırda, stok kodunu kod yerinde basar.
  aciklamalar?: string[]; kod?: string | null;
  kart?: { tur: string; g: Record<string, unknown>; com: { ad: string | null; kod: string | null; birim: string | null; sertifika: string[] } };
  ic?: { ad: string; deger: string }[];
}
// Kart ayrıntısı (bugünkü hâl ya da siparişteki kopya, 1105 a) aynı biçimdedir. Ayrıntı listesi malzeme kartının föyündeki sırayla;
// boş alan yazılmaz. Fiyat, en az sipariş, tercih edilen tedarikçi ve kart notu satın almanın iç alanıdır, listede yoktur.
// 3121'den önce alınan kopyada işlem ve ölçü anahtarı yoktur (geriye doldurulmaz), satır `kayitsiz` döner.
// 5637'den önce alınan kopyada kod ve ad anahtarı yoktur; alanlar gelmez.
export function kopyaOzelligi(a: Record<string, unknown>): KalemOzelligi & { kayitsiz: boolean; ad?: string | null } {
  const metin = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
  const dizi = (v: unknown): string | null => (Array.isArray(v) ? metin(v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').join(', ')) : null);
  const o = { kalite: metin(a['kaliteAdi']), durum: metin(a['durum']), islem: metin(a['islem']), olcu: metin(a['olcu']), aciklama: dizi(a['aciklamalar']) };
  const satirlar: [string, string | null][] = [
    ['Kalite', o.kalite], ['Form', metin(a['formAdi'])], ['Ölçü', o.olcu], ['Açıklama', o.aciklama], ['Standart', dizi(a['standartlar'])],
    ['Tolerans', metin(a['tolerans'])], ['Durum', o.durum], ['İşlem', o.islem], ['Yüzey', metin(a['yuzey'])],
    ['İstenen sertifikalar', dizi(a['sertifikalar'])], ['Üretici ürün kodu', metin(a['ureticiUrunKodu'])], ['Menşei', metin(a['mensei'])], ['GTİP', metin(a['gtip'])],
  ];
  // 3706-2: iç alanlar ayrı listedir (ekran "tedarikçiye gitmez" diye gösterir, teklif formu okumaz).
  const ic: [string, string | null][] = [['En az sipariş', metin(a['enAzSiparis'])], ['Tercih edilen tedarikçi', metin(a['tercihTedarikci'])], ['Kart notu', metin(a['not'])]];
  const dolu = ic.flatMap(([ad, deger]) => (deger === null ? [] : [{ ad, deger }]));
  const tk = a['turKarti'];
  return {
    ...o, ayrinti: satirlar.flatMap(([ad, deger]) => (deger === null ? [] : [{ ad, deger }])), kayitsiz: !('islem' in a) || !('olcu' in a),
    ...('kod' in a ? { kod: metin(a['kod']), ad: metin(a['ad']) } : {}),
    ...(dolu.length > 0 ? { ic: dolu } : {}),
    ...(typeof tk === 'object' && tk !== null ? { kart: { tur: String(a['tur'] ?? ''), ...(tk as Omit<NonNullable<KalemOzelligi['kart']>, 'tur'>) } } : {}),
  };
}
// 3462 a: kalemin geçerli termini ve emri; kendi değeri yoksa talebinki.
function kalemTerminEmriGorunumu(t: Pick<TalepCikisi, 'ihtiyacTarihi' | 'uretimEmriId' | 'uretimEmriNo'>, kendi: KalemBagi['kendi']) {
  return {
    ihtiyacTarihi: kendi?.ihtiyacTarihi ?? t.ihtiyacTarihi,
    uretimEmriId: kendi?.uretimEmriId ?? t.uretimEmriId ?? null,
    uretimEmriNo: kendi?.uretimEmriId != null ? kendi.uretimEmriNo : t.uretimEmriNo,
  };
}
// 3706-2 A: iç bilgi (en az sipariş, tercih edilen tedarikçi, kart notu) yalnız satın alma ekranındadır; talep edenin cevabında yoktur.
const talepEdeneOzelligi = (o: KalemOzelligi | undefined): Omit<KalemOzelligi, 'ic'> | null => {
  if (o === undefined) return null;
  const { ic: _, ...acik } = o;
  return acik;
};
// Kalemin sipariş termini: sipariş satırının kendi tarihi, yoksa siparişin başlık tarihi (sorgular.ts SIPARIS_SATIRI_TERMINI ile aynı kural).
// Kalem birden çok firmaya bölünmüşse tamamı en geç paydaki günde gelir. Siparişi olmayan kalem haritada yoktur.
export function kalemSiparisTerminleri(talepler: Iterable<Pick<Talep, 'karar'>>): Map<string, { gun: string; pay: number }> {
  const m = new Map<string, { gun: string; pay: number }>();
  for (const t of talepler) {
    for (const sip of t.karar?.siparisler ?? []) {
      for (const r of sip.satirlar) {
        const gun = r.beklenenTeslim ?? sip.beklenenTeslim;
        if (gun == null || gun === '') continue;
        const onceki = m.get(r.kalemId);
        m.set(r.kalemId, { gun: onceki === undefined || gun > onceki.gun ? gun : onceki.gun, pay: (onceki?.pay ?? 0) + 1 });
      }
    }
  }
  return m;
}
// Kalemin siparişte gelmemiş kalanı, sipariş sipariş. Kalanı kapatılan ya da Logo'da iptal edilen siparişten mal beklenmez. İade edilenin yenisi
// iade gününden beklenir (sorgular.ts SIPARIS_SATIRI_GELISI ile aynı kural).
export interface KalemBekleyeni { no: string | null; miktar: string; birim: string; termin: string | null }
export function kalemBekleyenleri(talepler: Iterable<Pick<Talep, 'karar'>>): Map<string, KalemBekleyeni[]> {
  const m = new Map<string, KalemBekleyeni[]>();
  for (const sip of [...talepler].flatMap((t) => t.karar?.siparisler ?? [])) {
    if ((sip.logo?.kapatmaDurumu ?? null) !== null || (sip.logo?.iptalDurumu ?? null) !== null) continue;
    for (const r of sip.satirlar) {
      const kalan = kalanMiktar(r.miktar, r.teslimAlinan);
      if (kalan === '0') continue;
      const soz = (r.beklenenTeslim ?? sip.beklenenTeslim) || null;
      const termin = soz !== null && r.iadeBekleme != null && r.iadeBekleme > soz ? r.iadeBekleme : soz;
      m.set(r.kalemId, [...(m.get(r.kalemId) ?? []), { no: (sip.no ?? sip.siparisNo) || null, miktar: kalan, birim: r.birim, termin }]);
    }
  }
  return m;
}
export function talebim(
  t: TalepCikisi, baglar: ReadonlyMap<string, KalemBagi> = new Map(), karsiliklar: ReadonlyMap<string, BirimKarsiligi> = new Map(),
  ozellikler: ReadonlyMap<string, KalemOzelligi> = new Map(), kabuller: ReadonlyMap<string, KalemKabulu> = new Map(),
  sartli: ReadonlyMap<string, SartliAlternatif[]> = new Map(), siparisTerminleri: ReadonlyMap<string, { gun: string; pay: number }> = new Map(),
  gelenler: ReadonlyMap<string, string | null> = new Map(), bekleyenler: ReadonlyMap<string, KalemBekleyeni[]> = new Map(),
  kapanislar: ReadonlyMap<string, SiparisKapanisi> = new Map(),
): Talebim {
  const bag = (id: string): KalemBagi => baglar.get(id) ?? { uygulanan: null, fasonAdim: null };
  const kaynakta = new Set((t.kaynaklar ?? []).flatMap((x) => x.kalemIdleri));
  const emirIptali = emirIptaliOzeti(t.birlesme?.durum ?? t.durum, t.kalemler.map((k) => bag(k.id).emir));
  return {
    ...(emirIptali === undefined ? {} : { emirIptali }),
    id: t.id, no: t.no, baslik: t.baslik, durum: t.durum, statu: talepStatusu(t), talepOnayiReddi: talepOnayiReddi(t.talepOnaylari ?? []),
    ihtiyacTarihi: t.ihtiyacTarihi, olusturma: t.olusturma, uretimEmriNo: t.uretimEmriNo, birlesme: t.birlesme ?? null, kategori: t.kategori ?? null,
    surum: t.surum, aciklama: t.notlar, duzenlenebilir: talebimDuzenlenirMi(t),
    guncellenebilir: guncellemeReddi(t, t.kalemler.some((k) => bag(k.id).uygulanan !== null || bag(k.id).fasonAdim !== null)) === null,
    ...(t.guncellemeGrubu === undefined ? {} : { guncellemeGrubu: t.guncellemeGrubu }),
    kaynak: t.kalemler.some((k) => bag(k.id).fasonAdim !== null) ? 'fason' : 'elle',
    ...(t.logodanAlindi === undefined ? {} : { logodanAlindi: t.logodanAlindi }),
    kalemler: t.kalemler.map((k) => ({ id: k.id, aciklama: k.ozellik, ad: k.ad, miktar: k.miktar, birim: k.birim, kartBekliyor: k.katalogId === null,
      uygulanan: bag(k.id).uygulanan, ...(bag(k.id).uygulananRevizyon ? { uygulananRevizyon: bag(k.id).uygulananRevizyon } : {}), ...(bag(k.id).uygulananNo == null ? {} : { uygulananMalzemeNo: bag(k.id).uygulananNo! }), ...(kaynakta.has(k.id) ? { kilit: 'birlesik' as const } : bag(k.id).kilit === undefined ? {} : { kilit: bag(k.id).kilit! }), ...(bag(k.id).uygulananKod ? { uygulananKod: bag(k.id).uygulananKod, uygulananAd: bag(k.id).uygulananAd ?? null } : {}), ...(bag(k.id).parcaHali === undefined ? {} : { parcaHali: bag(k.id).parcaHali }), fasonAdim: bag(k.id).fasonAdim, ...kalemTerminEmriGorunumu(t, bag(k.id).kendi), siparisTermini: siparisTerminleri.get(k.id)?.gun ?? null, gelenMiktar: gelenler.get(k.id) ?? null, ...(kapanislar.has(k.id) ? { kapanis: kapanislar.get(k.id)! } : {}), ...(siparisTerminleri.has(k.id) ? { siparisPayAdedi: siparisTerminleri.get(k.id)!.pay } : {}), karsilik: karsiliklar.get(k.id) ?? null, malzeme: talepEdeneOzelligi(ozellikler.get(k.id)), ...kabuller.get(k.id),
      ...(bag(k.id).musteriTermini === undefined ? {} : { musteriTermini: bag(k.id).musteriTermini }),
      ...(bag(k.id).rezerveEdilmez === true ? { emreRezerve: false } : {}),
      ...(emirIptali !== undefined && bag(k.id).emir?.iptal === true ? { iptalEmirNo: bag(k.id).emir!.no, iptalBekleyen: bekleyenler.get(k.id) ?? [] } : {}),
      ...(sartli.has(k.id) ? { sartliAlternatifler: sartli.get(k.id)! } : {}) })),
  };
}

// 4702: kalemin bağlı emrinin müşteri termini; başkasının talebinde herkesGorunumu bu alanı taşımaz.
export const musteriTerminli = (b: Talebim, terminler: ReadonlyMap<number, string>): Talebim => ({
  ...b, kalemler: b.kalemler.map((k) => {
    const termin = k.uretimEmriId == null ? undefined : terminler.get(k.uretimEmriId);
    return termin === undefined ? k : { ...k, musteriTermini: termin };
  }),
});

// 4414 (C3, T28): talep sebebi. Sıra: fason adım > satış siparişi satırı bağı > üretim emri (talebin ya da kalemin) > serbest ("elle").
// Plan ihtiyacından açılan talep kayıtta iz bırakmaz; "plan" yalnız ön talep satırındadır.
export const sebepSec = (x: { fason: boolean; satis: boolean; emir: boolean }): TalepSebebi =>
  (x.fason ? 'fason' : x.satis ? 'siparis' : x.emir ? 'emir' : 'elle');
export function talepSebebi(t: { uretimEmriId: number | null; kalemler: readonly { id: string }[] }, bag: (kalemId: string) => KalemBagi | undefined): TalepSebebi {
  const baglar = t.kalemler.map((k) => bag(k.id));
  return sebepSec({
    fason: baglar.some((b) => b?.fasonAdim != null), satis: baglar.some((b) => b?.satis === true),
    emir: t.uretimEmriId !== null || baglar.some((b) => b?.kendi?.uretimEmriId != null),
  });
}

// 4708: siparişin fason hareketleri zaman sırasıyla ve her birinden sonra firmada kalan. Gidiş ile dönüş eşlenmez (kayıtta bağ yoktur).
// depodaki: gidişi yazılmış, depodan çıkmamış adet (hareket kimliğiyle); firmada kalana girmez.
export interface FasonSeferiGirdisi {
  id: number; kaynak: 'hareket' | 'aktarim'; isEmriId: number; yon: 'gidis' | 'donus'; adet: number; hurdaAdet: number | null; zaman: string;
  tersHareketId: number | null;
}
export interface FasonSeferi {
  id: number; kaynak: 'hareket' | 'aktarim'; isEmriId: number; yon: 'gidis' | 'gidis-duzeltme' | 'donus' | 'aktarim'; giden: number | null; donen: number | null;
  hurda: number | null; depoda: number; firmadaKalan: number;
}
export function fasonSeferleri(hareketler: readonly FasonSeferiGirdisi[], depodaki: ReadonlyMap<number, number>): FasonSeferi[] {
  const sirali = [...hareketler].sort((a, b) => a.zaman.localeCompare(b.zaman) || a.id - b.id);
  let kalan = 0;
  return sirali.map((h) => {
    const gidis = h.yon === 'gidis';
    const depoda = gidis && h.kaynak === 'hareket' ? depodaki.get(h.id) ?? 0 : 0;
    kalan += gidis ? h.adet - depoda : -(h.adet + (h.hurdaAdet ?? 0));
    return {
      id: h.id, kaynak: h.kaynak, isEmriId: h.isEmriId, yon: h.kaynak === 'aktarim' ? 'aktarim' : !gidis ? 'donus' : h.tersHareketId === null ? 'gidis' : 'gidis-duzeltme',
      giden: gidis ? h.adet : null, donen: gidis ? null : h.adet, hurda: gidis ? null : h.hurdaAdet, depoda, firmadaKalan: Math.max(0, kalan),
    };
  });
}

// 4414 (C1): teklif sayıları; firma adı taşımaz. Sorulan: teklif isteği gönderilen ve elle teklifi girilen firmalar (aynı firma bir kez);
// siparişte açılan firmanın kaydı (kaynak 'siparis', 3574-1 R2) sayılmaz. Tabloya eklenip henüz sorulmamış firma (boş gönderim, 4450) sayılmaz.
// Teklif istenmemiş ve teklifsiz talepte null.
type OzetTeklifi = { firmaId: number | null; tedarikciAdi: string; kaynak?: string | undefined; fiyatlar: readonly unknown[] };
const firmaAnahtari = (q: Pick<OzetTeklifi, 'firmaId' | 'tedarikciAdi'>): string =>
  (q.firmaId === null ? `ad:${q.tedarikciAdi.trim().toLocaleLowerCase('tr')}` : `firma:${q.firmaId}`);
export function teklifOzeti(t: { teklifIstekleri: readonly { firmaId: number; gonderim: string | null }[]; teklifler: readonly OzetTeklifi[] }): { soruldu: number; fiyatVeren: number } | null {
  const sorulan = new Set(t.teklifIstekleri.flatMap((r) => (r.gonderim === null ? [] : [`firma:${r.firmaId}`])));
  const veren = new Set<string>();
  for (const q of t.teklifler) {
    if (q.kaynak === 'siparis') continue;
    sorulan.add(firmaAnahtari(q));
    if (q.fiyatlar.length > 0) veren.add(firmaAnahtari(q));
  }
  return sorulan.size === 0 ? null : { soruldu: sorulan.size, fiyatVeren: veren.size };
}

// 4414 (B4, Risk k6): kalemin gelen toplamı. Yalnız kalem biriminde ve alternatif kartsız sipariş satırları toplanır; farklı birimli ya da
// alternatif kartlı satır varsa kalemde toplam yoktur (null; satır kendi biriminde Siparişler'de görünür). Hiç teslim yoksa null.
export function kalemGeleni(birim: string, satirlar: readonly { birim: string; alternatif: boolean; gelen: string | null }[]): string | null {
  if (satirlar.length === 0 || satirlar.some((r) => r.alternatif || r.birim !== birim)) return null;
  const gelen = satirlar.flatMap((r) => (r.gelen === null ? [] : [r.gelen]));
  return gelen.length === 0 ? null : ondalikTopla(gelen);
}
// Kalan sipariş miktarından gelen düşülerek bulunur ve sıfırın altına inmez (fazla teslimde 0).
export function kalanMiktar(miktar: string, gelen: string | null): string {
  if (gelen === null) return miktar;
  return ondalikKiyas(gelen, miktar) >= 0 ? '0' : ondalikTopla([miktar, `-${gelen.replace(/^-/, '')}`]);
}

// 5050: talep Logo'dan mı geldi. Kanıt, alma işleminin aynı işlemde yazdığı geçmiş satırı ile Logo bağıdır (Logo'ya gönderilen talepte bağ vardır,
// satır yoktur) ya da talebin Logo'dan alınmış siparişidir.
export const LOGODAN_TALEP_ONEKI = 'Logo\'dan alındı: talep fişi ';
export const talepLogodanMi = (logoBagli: boolean, hareketler: readonly { metin: string }[], siparisler: readonly { logodanAlindi: boolean }[]): boolean =>
  (logoBagli && hareketler.some((h) => h.metin.startsWith(LOGODAN_TALEP_ONEKI))) || siparisler.some((s) => s.logodanAlindi);

// 4414 (6, 6a): başkasının talebi listede ve süreçte izin listesinden kurulur; tam talepten ya da talep eden görünümünden yayılmaz.
// Gelen alanlar: numara, kategori, başlık, durum, öncelik, tarih, emir, sebep, talep eden, birleşme (kimlik, no, durum), kalemlerin adı, miktarı, birimi,
// terminleri ve geleni, Logo'dan gelip gelmediği, teklif sayıları, RFQ ve sipariş numarası ile teslim durumu, kararın onaylı olduğu (4417). Açıklama, sürüm (4918: kararını verecek onaycı dışında), şartlı alternatif ve izin notu,
// kart ayrıntısı, kabul, uygulanan parça ve fason adımı gelmez.
export function herkesGorunumu(b: Talebim): Talebim {
  return {
    id: b.id, no: b.no, baslik: b.baslik, durum: b.durum, ihtiyacTarihi: b.ihtiyacTarihi, olusturma: b.olusturma, uretimEmriNo: b.uretimEmriNo,
    // 4582: statü yalnız sipariş ve teslim miktarından türer (fiyat yok); başkasının satırında da merkezle aynı statü görünür.
    ...(b.statu === undefined ? {} : { statu: b.statu }),
    kaynak: b.kaynak, ...(b.sebep === undefined ? {} : { sebep: b.sebep }),
    birlesme: b.birlesme == null ? null : { talepId: b.birlesme.talepId, no: b.birlesme.no, durum: b.birlesme.durum },
    // 5449: iki alanı servis yalnız yetkili okuyucuda kurar; başkasının talebinde de aynı kural.
    ...(b.tedarikciler === undefined ? {} : { tedarikciler: b.tedarikciler }), ...(b.musteri === undefined ? {} : { musteri: b.musteri }),
    talepEdenAdi: b.talepEdenAdi ?? null, benim: false, ...(b.oncelik === undefined ? {} : { oncelik: b.oncelik }),
    // Numaranın ön kodu kategoriyi zaten söyler; onaylayan ve satın alma adını da görür.
    ...(b.kategori === undefined ? {} : { kategori: b.kategori }),
    // 4507 (madde 1): talebin projesi listede herkese görünür (kod ve ad; bedel ve müşteri yok).
    ...(b.proje === undefined ? {} : { proje: b.proje }),
    ...(b.logodanAlindi === undefined ? {} : { logodanAlindi: b.logodanAlindi }),
    ...(b.onayiKaldirildi === undefined ? {} : { onayiKaldirildi: { ...b.onayiKaldirildi, gerekce: null } }),
    ...(b.yenidenOnay === undefined ? {} : { yenidenOnay: { ...b.yenidenOnay, gerekce: null } }),
    ...(b.onayAdimlari === undefined ? {} : { onayAdimlari: b.onayAdimlari }),
    ...(b.planlayanOnaylayamaz !== true ? {} : { planlayanOnaylayamaz: true }),
    ...(b.degistirenOnaylayamaz !== true ? {} : { kendiOnaylayamaz: true, degistirenOnaylayamaz: true }),
    ...(b.inceleme === undefined ? {} : { inceleme: b.inceleme }),
    ...(b.emirIptali === undefined ? {} : { emirIptali: { iptal: b.emirIptali.iptal, emirli: b.emirIptali.emirli } }),
    teklifOzeti: b.teklifOzeti == null ? null : { soruldu: b.teklifOzeti.soruldu, fiyatVeren: b.teklifOzeti.fiyatVeren },
    rfqNo: b.rfqNo ?? null, ...(b.kararOnayli === undefined ? {} : { kararOnayli: b.kararOnayli }), siparisler: (b.siparisler ?? []).map((x) => ({ no: x.no, teslimDurumu: x.teslimDurumu, kapanis: x.kapanis ?? null })),
    kalemler: b.kalemler.map((k) => ({
      ...(k.id === undefined ? {} : { id: k.id }), ad: k.ad, miktar: k.miktar, birim: k.birim, kartBekliyor: k.kartBekliyor, uygulanan: null, fasonAdim: null,
      ihtiyacTarihi: k.ihtiyacTarihi ?? null, uretimEmriNo: k.uretimEmriNo ?? null, siparisTermini: k.siparisTermini ?? null, gelenMiktar: k.gelenMiktar ?? null,
      ...(k.kapanis === undefined ? {} : { kapanis: k.kapanis }),
      ...(k.siparisPayAdedi === undefined ? {} : { siparisPayAdedi: k.siparisPayAdedi }),
      ...(k.iptalEmirNo === undefined ? {} : { iptalEmirNo: k.iptalEmirNo }),
      ...(k.iptalBekleyen === undefined ? {} : { iptalBekleyen: k.iptalBekleyen.map((x) => ({ no: x.no, miktar: x.miktar, birim: x.birim, termin: x.termin })) }),
    })),
  };
}

// 4918: karar, görülen sürüme verilir. Onay yetkisi olan, kararını bekleyen talebin sürümünü de alır; karar beklemeyen talepte sürüm gelmez.
const talepOnayiBekler = (b: Pick<Talebim, 'durum' | 'talepOnayiReddi' | 'onayiKaldirildi'>): boolean =>
  b.durum === 'talep_onayda' && b.talepOnayiReddi == null && b.onayiKaldirildi === undefined;
const kararVerebilir = (b: Talebim, islemler: readonly string[]): boolean =>
  (islemler.includes(ISLEM.onayla) && (talepOnayiBekler(b) || (b.durum === 'onayda' && b.kararOnayli !== true)))
  || (islemler.includes(ISLEM.planlamaOnayi) && talepOnayiBekler(b) && b.onayAdimlari?.planlama.hal === 'bekliyor');
// 4507 (madde 2): başkasının talebi izin listesinden kurulur (herkesGorunumu); satın almayı okuyan (tamGorurMu) kalemin kart ayrıntısını
// ve müşteri terminini de görür, teklif ve sipariş için bilmesi gerekir. Talep açan başkasının kartını görmez.
export function baskasininTalebi(b: Talebim, islemler: readonly string[]): Talebim {
  const h = { ...herkesGorunumu(b), ...(b.surum !== undefined && (kararVerebilir(b, islemler) || b.onayKaldirma !== undefined) ? { surum: b.surum } : {}),
    ...(b.onayKaldirma === undefined ? {} : { onayKaldirma: b.onayKaldirma }) };
  if (!tamGorurMu(islemler)) return h;
  // 5124: başkasının talebini düzenleyebilen satın alma, formun ihtiyacı olan bütün alanları talep sahibi gibi alır.
  if (b.duzenleme !== undefined) return { ...b, benim: false };
  // 4540 (6): sayı kimliği Logo rozeti içindir; rozeti yalnız satın almayı gören sorar.
  return { ...h, ...(b.onayiKaldirildi === undefined ? {} : { onayiKaldirildi: b.onayiKaldirildi }), ...(b.yenidenOnay === undefined ? {} : { yenidenOnay: b.yenidenOnay }),
    ...(b.sayi === undefined ? {} : { sayi: b.sayi }), kalemler: h.kalemler.map((k, i) => {
    const { malzeme, musteriTermini } = b.kalemler[i] ?? {};
    return { ...k, ...(malzeme ? { malzeme } : {}), ...(musteriTermini === undefined ? {} : { musteriTermini }) };
  }) };
}
// 4541 a: ön talebi (fason, plan, satış ihtiyacı) ayrı yetkisi olan görür, yoksayar ve talebe çevirir; rolden bağımsızdır.
export function onTalepGorur(islemler: readonly string[]): boolean {
  return islemler.includes('satin-alma.on-talep');
}
// 5441: projenin müşterisini ve siparişteki malzemelerini gören işlemler; proje listesinin okuma yetkisiyle aynıdır.
export const PROJE_OKUMA_ISLEMLERI = ['sayfa.projeler', 'projeler.oku'] as const;
// Ön talepten gelen bağ: fason iş emri ya da satış sipariş satırı (formda yalnız ön talepten dolar).
export function onTalepBagiVar(kalemler: readonly { isEmriId?: number | null; satisSiparisSatiriId?: number | null }[]): boolean {
  return kalemler.some((x) => (x.isEmriId ?? null) !== null || (x.satisSiparisSatiriId ?? null) !== null);
}

// 4414 (6): talep sürecinde hangi alan kime açılır. Liste ve süreç aynı kuraldan okur.
// Firma adı, seçim ve tedarikçi satın almayı okuyana (tamGorurMu) ve fiyat görene (fiyat firmasız okunamaz); talebin sahibi kendi talebinde
// seçilen tedarikçiyi görür (SAT-53 b). Fiyat, tutar, onay notu, iptal nedeni ve serbest not yalnız fiyat görende; sahibi kendi yazdığını görür.
export interface SurecIzni { satinAlma: boolean; firma: boolean; tedarikci: boolean; fiyat: boolean; not: boolean }
export function surecIzni(islemler: readonly string[], benim: boolean): SurecIzni {
  const fiyat = fiyatGorurMu(islemler);
  const firma = tamGorurMu(islemler) || fiyat;
  return { satinAlma: tamGorurMu(islemler), firma, tedarikci: firma || benim, fiyat, not: fiyat };
}

// 5449: Talepler'de firmayla aramak için talebin firmaları: teklif istenen, teklif veren, sipariş verilen ve siparişi iptal edilen.
// Birleştirilmiş kaynak talepte (`kendi`) yalnız kaynağın kalemlerine dokunan istek, teklif ve sipariş sayılır.
export interface TalepFirmasi { firmaId: number | null; ad: string }
export function talepFirmalari(
  t: {
    teklifIstekleri: readonly { firmaId: number; kalemIdleri?: readonly string[] | null | undefined }[];
    teklifler: readonly { id: string; firmaId: number | null; tedarikciAdi: string; fiyatlar: readonly { kalemId: string }[] }[];
    karar: { siparisler: readonly { teklifId: string; satirlar: readonly { kalemId: string }[] }[] } | null;
  }, iptaller: readonly { firmaId: number | null; tedarikciAdi: string }[], kendi: ReadonlySet<string> | null,
): TalepFirmasi[] {
  const dokunur = (l: readonly { kalemId: string }[]) => kendi === null || l.some((x) => kendi.has(x.kalemId));
  const siparisliler = new Set((t.karar?.siparisler ?? []).filter((x) => dokunur(x.satirlar)).map((x) => x.teklifId));
  return [
    ...t.teklifIstekleri.filter((r) => r.kalemIdleri == null || dokunur(r.kalemIdleri.map((kalemId) => ({ kalemId })))).map((r) => ({ firmaId: r.firmaId, ad: '' })),
    ...t.teklifler.filter((q) => dokunur(q.fiyatlar) || siparisliler.has(q.id)).map((q) => ({ firmaId: q.firmaId, ad: q.tedarikciAdi })),
    // İptal izinin hangi kaynağa ait olduğu bilinmez; birleştirilmiş kaynakta yazılmaz.
    ...(kendi === null ? iptaller.map((x) => ({ firmaId: x.firmaId, ad: x.tedarikciAdi })) : []),
  ];
}
// Firma kartı olan bugünkü adıyla, kartsız olan teklifte yazılan adla; aynı ad bir kez, alfabetik (teklif sırası belli olmasın).
export function firmaAdListesi(l: readonly TalepFirmasi[], adlar: ReadonlyMap<number, string>): string[] {
  const tekil = new Map<string, string>();
  for (const x of l) {
    const ad = ((x.firmaId === null ? undefined : adlar.get(x.firmaId)) ?? x.ad).trim();
    const anahtar = ad.toLocaleLowerCase('tr');
    if (ad !== '' && !tekil.has(anahtar)) tekil.set(anahtar, ad);
  }
  return [...tekil.values()].sort((a, b) => a.localeCompare(b, 'tr'));
}

// 4414 (C1 Geçmiş): olaylar kayıttan türetilir ve zamana göre sıralanır. Teklif olayları firma adı taşımaz ("N firmaya", "N firmadan").
// Onay notu, iptal nedeni ve serbest hareket metni yalnız izinde not açıksa ya da metni kişinin kendisi yazdıysa gelir; değilse olay metinsiz.
export interface OlayKaynagi {
  olusturma: string; talepEdenAdi: string | null; durum: string; iptalNedeni: string; acanKisiId: number; talepEdenKisiId: number | null;
  teklifIstekleri: readonly { firmaId: number; gonderim: string | null }[];
  teklifler: readonly (OzetTeklifi & { teklifTarihi: string })[];
  karar: { kararTarihi?: string | null; kararVerenAdi: string | null; siparisler: readonly { no: string | null; siparisTarihi?: string | null; satirlar: readonly { sonTeslimTarihi: string | null }[] }[] } | null;
  onaylar: readonly { zaman: string; kisiAdi: string | null; sonuc: 'onay' | 'ret'; notlar: string; kisiId: number | null }[];
  hareketler: readonly { zaman: string; kisiId: number | null; kisiAdi: string | null; metin: string }[];
}
const IPTAL_GERI_ONEKI = 'İptal geri alındı';
export const ONAY_KALDIRMA_ONEKI = 'Onayı kaldırıldı';
export function talepOlaylari(t: OlayKaynagi, izin: Pick<SurecIzni, 'not'>, kisiId: number): TalepSureci['gecmis'] {
  const olaylar: TalepSureci['gecmis'] = [{ zaman: t.olusturma, olay: 'acildi', kisiAdi: t.talepEdenAdi, ayrinti: null }];
  const gunlere = (l: readonly string[]) => [...l.reduce((m, g) => m.set(g, (m.get(g) ?? 0) + 1), new Map<string, number>())];
  for (const [gun, n] of gunlere(t.teklifIstekleri.flatMap((r) => (r.gonderim === null ? [] : [r.gonderim])))) olaylar.push({ zaman: gun, olay: 'teklif_istendi', kisiAdi: null, ayrinti: `${n} firmaya` });
  const fiyatli = t.teklifler.filter((q) => q.kaynak !== 'siparis' && q.fiyatlar.length > 0);
  for (const [gun, n] of gunlere(fiyatli.map((q) => q.teklifTarihi))) olaylar.push({ zaman: gun, olay: 'fiyat_geldi', kisiAdi: null, ayrinti: `${n} firmadan` });
  if (t.karar?.kararTarihi) olaylar.push({ zaman: t.karar.kararTarihi, olay: 'onaya_gitti', kisiAdi: t.karar.kararVerenAdi, ayrinti: null });
  for (const o of t.onaylar) {
    const notu = o.notlar.trim() !== '' && (izin.not || o.kisiId === kisiId) ? o.notlar : null;
    olaylar.push({ zaman: o.zaman, olay: o.sonuc === 'onay' ? 'onaylandi' : 'reddedildi', kisiAdi: o.kisiAdi, ayrinti: notu });
  }
  for (const sip of t.karar?.siparisler ?? []) {
    if (sip.siparisTarihi) olaylar.push({ zaman: sip.siparisTarihi, olay: 'siparis_verildi', kisiAdi: null, ayrinti: sip.no });
    for (const gun of new Set(sip.satirlar.flatMap((r) => (r.sonTeslimTarihi === null ? [] : [r.sonTeslimTarihi])))) {
      olaylar.push({ zaman: gun, olay: 'mal_kabul', kisiAdi: null, ayrinti: sip.no });
    }
  }
  for (const h of t.hareketler) {
    const goren = izin.not || h.kisiId === kisiId;
    if (h.metin.startsWith(`${ONAY_KALDIRMA_ONEKI}: `)) {
      // Gerekçeyi talebin sahibi de okur: neyi düzelteceğini ondan öğrenir.
      const gerekce = goren || kisiId === t.acanKisiId || kisiId === t.talepEdenKisiId;
      olaylar.push({ zaman: h.zaman, olay: 'onay_kaldirildi', kisiAdi: h.kisiAdi, ayrinti: gerekce ? h.metin.slice(ONAY_KALDIRMA_ONEKI.length + 2) : null });
      continue;
    }
    const olay = h.metin.startsWith(IPTAL_GERI_ONEKI) ? 'iptal_geri' as const : 'not' as const;
    olaylar.push({ zaman: h.zaman, olay, kisiAdi: h.kisiAdi, ayrinti: goren ? h.metin : null });
  }
  if (t.durum === 'iptal') {
    const sahibi = kisiId === t.acanKisiId || kisiId === t.talepEdenKisiId;
    const son = t.hareketler.at(-1)?.zaman ?? t.olusturma;
    olaylar.push({ zaman: son, olay: 'iptal', kisiAdi: null, ayrinti: (izin.not || sahibi) && t.iptalNedeni !== '' ? t.iptalNedeni : null });
  }
  return olaylar.map((o, i) => ({ o, i })).sort((a, b) => (a.o.zaman < b.o.zaman ? -1 : a.o.zaman > b.o.zaman ? 1 : a.i - b.i)).map(({ o }) => o);
}

// SAT-79 (2871-1 a): talep eden kendi talebini yalnız teklif istenmeden önce (taslak) düzenler; birleştirilmiş kaynak talep düzenlenmez
// (kalemleri birleşik taleptedir). Sahiplik servis denetler. Teklif toplanırken güncelleme ayrı talep olarak açılır (kart 2876).
// 4416 a: talep onayında reddedilen talep de sahibince düzeltilir (sonra yeniden gönderilir).
// 5124: onaylı talep (ayar açıkken) ancak onayı kaldırılarak düzenlenir. Onayı kaldırılan ya da reddedilen talebi sahibi ve satın alma,
// onaya hiç girmemiş talebi satın alma teklif aşamasında da düzenler.
export interface DuzenleyenKisi { sahip: boolean; yaz: boolean; onayAyari: boolean }
export const icerigiOnayli = (t: Pick<Talep, 'talepOnaylari'>, onayAyari: boolean): boolean => onayAyari && talepOnayiHali(t.talepOnaylari ?? []) === 'onay';
export function talebimDuzenlenirMi(t: Pick<Talep, 'durum' | 'birlesme' | 'talepOnaylari'>, k: DuzenleyenKisi = { sahip: true, yaz: false, onayAyari: false }): boolean {
  if (t.birlesme != null || !(k.sahip || k.yaz) || icerigiOnayli(t, k.onayAyari)) return false;
  if (t.durum === 'talep_onayda') return talepOnayiHali(t.talepOnaylari ?? []) === 'ret';
  return t.durum === 'taslak' || (k.yaz && (t.durum === 'teklif_isteniyor' || t.durum === 'degerlendirme'));
}

// 4416 a: görünen statü. Sipariş öncesi durumdan; siparişte kalemlerin sipariş ve teslim hâlinden: bütün kalemler tam geldiyse Karşılandı,
// gelmeyeni kapatılıp beklenecek malı kalmadıysa kapanışı, bir teslim varsa Kısmi geldi, bütün kalemlerin sipariş satırı miktarı karşılıyorsa Siparişte, değilse Kısmi siparişte. Kalem birimi
// sipariş biriminden farklıysa miktar karşılaştırılmaz: satırın varlığı sipariş sayılır, teslim satırın kendi birimiyle ölçülür.
type StatuTalebi = Pick<TalepCikisi, 'durum' | 'kalemler' | 'talepOnaylari'> & { onaylar: readonly Pick<Onay, 'sonuc' | 'zaman'>[] } & { karar: { kurKilidi?: string | null; siparisler: readonly {
  kapanis?: SiparisKapanisi | null | undefined; satirlar: readonly (TeslimSatiri & { kalemId: string; birim: string })[] }[] } | null };
// Son gönderim 1. onayı bekliyor ya da 1. onayda reddedildi.
const planlamadaMi = (l: NonNullable<Talep['talepOnaylari']>): boolean => {
  const son = l.filter((x) => x.onayKaldirma !== 'duzenleme').at(-1);
  return son?.asama === 'planlama_bekliyor' || (son?.tur === 'ret' && son.asama === 'planlama');
};
export function talepStatusu(t: StatuTalebi): TalepStatusu {
  switch (t.durum) {
    case 'iptal': return 'iptal';
    case 'talep_onayda': return onayiKaldirildi(t.talepOnaylari ?? []) !== null ? 'onayi_kaldirildi' : planlamadaMi(t.talepOnaylari ?? []) ? 'planlama_onayinda' : 'onay_bekliyor';
    case 'taslak': return 'satin_almada';
    case 'teklif_isteniyor': case 'degerlendirme': return 'teklifte';
    // 4642: onaylanan karar siparişe çevrilene kadar "onayda" kalır; statü onayı ayrı gösterir. Ölçü sipariş kapısıyla aynıdır:
    // kur kilidinden önceki onay sayılmaz (kilittenSonraOnayliMi), yoksa statü "onaylandı" derken sipariş reddedilirdi.
    case 'onayda': return kararGecerliOnayliMi(t) ? 'teklif_onaylandi' : 'secim_onayinda';
    case 'siparis_verildi': case 'teslim_alindi': break;
  }
  const siparisler = t.karar?.siparisler ?? [];
  const satirlar = siparisler.flatMap((s) => s.satirlar);
  const kapanislar = kalemKapanislari(siparisler);
  const hal = t.kalemler.map((k) => {
    const rs = satirlar.filter((r) => r.kalemId === k.id);
    const ayniBirim = rs.every((r) => r.birim === k.birim) && k.miktar !== null;
    const siparisli = rs.length > 0 && (!ayniBirim || rs.reduce((n, r) => n + Number(r.miktar), 0) >= Number(k.miktar));
    const gelen = rs.reduce((n, r) => n + Number(r.teslimAlinan ?? 0), 0);
    return { siparisli, geldi: siparisli && teslimDurumu(rs) === 'tamam', teslimVar: gelen > 0, kapanis: kapanislar.get(k.id) ?? null };
  });
  if (hal.length === 0) return t.durum === 'teslim_alindi' ? 'karsilandi' : 'sipariste';
  if (hal.every((h) => h.geldi)) return 'karsilandi';
  if (hal.some((h) => h.kapanis !== null) && (t.durum === 'teslim_alindi' || hal.every((h) => h.geldi || h.kapanis !== null))) {
    return hal.some((h) => h.teslimVar || h.kapanis === 'kalani') ? 'kalani_kapatildi' : 'gelmeden_kapatildi';
  }
  if (hal.some((h) => h.teslimVar)) return 'kismi_geldi';
  return hal.every((h) => h.siparisli) ? 'sipariste' : 'kismi_sipariste';
}

// 4582: statü görünümden önceki tam talepten hesaplanır (talep eden görünümü kararı boşaltır; sipariş satırları kararda). Statü yalnız
// sipariş ve teslim miktarıdır, fiyat taşımaz. Birleştirilmiş kaynak talepte sipariş birleşik taleptedir: birleşik talebin durumu ve
// siparişleri kaynağın kendi kalemleriyle sayılır.
export function tamTalepStatusu(t: StatuTalebi & Pick<Talep, 'id'>, birlesen?: StatuTalebi & Pick<Talep, 'kaynaklar'>): TalepStatusu {
  if (birlesen === undefined || t.durum === 'iptal') return talepStatusu(t);
  const kendi = new Set(birlesen.kaynaklar?.find((x) => x.talepId === t.id)?.kalemIdleri ?? []);
  return talepStatusu({ durum: birlesen.durum, kalemler: birlesen.kalemler.filter((k) => kendi.has(k.id)), karar: birlesen.karar, onaylar: birlesen.onaylar });
}

// 3442-2: talebin çizimi. Satın almayı okuyan, yazan ya da onaylayan görür; talep eden (açan ya da adına açılan) kendi talebini görür.
// Ekleyip kaldırmak satın almayı yazanın her adımda, talep edenin yalnız talep düzenlenirken (taslak) işidir.
export function cizimIzni(islemler: readonly string[], sahip: boolean, duzenlenir: boolean, istenen: 'oku' | 'yaz'): boolean {
  if (islemler.includes(ISLEM.yaz)) return true;
  if (istenen === 'oku' && (islemler.includes(ISLEM.oku) || islemler.includes(ISLEM.onayla))) return true;
  if (!sahip || !islemler.includes(ISLEM.talepAc)) return false;
  return istenen === 'oku' || duzenlenir;
}
// Proje klasöründe sözleşme ve teklif gibi belgeler de durur; talebi gören herkes ekli dosyayı açtığı için yalnız çizim klasöründeki ya
// da adı çizim olan PDF önerilir. Ötekiler Ortak Dosyalar seçicisinden bilerek seçilir.
// Dosya adları büyük harfle, Türkçe karaktersiz ve alt çizgiyle de yazılır; ad bu farklar kaldırılıp aranır.
const CIZIM_ADI = /cizim|teknik[\s_-]*resim|drawing|(?<![a-z])dwg(?![a-z])/u;
const duzAd = (x: string): string => x.replace(/[Iıİ]/gu, 'i').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
export const PROJE_CIZIMI_EN_COK = 20;
export function projeCizimiMi(d: { ad: string; altYol: readonly string[] }): boolean {
  return /\.pdf$/i.test(d.ad) && [d.ad, ...d.altYol].some((x) => CIZIM_ADI.test(duzAd(x)));
}
// 3571: talepten gelen çizim, talep edenin (açan ya da adına açılan) eklediği ya da birleşen kaynak talepten taşınan çizimdir; geri
// kalanı satın almanın ekledigidir.
export const talepCizimiTaleptenMi = (ekleyenId: number, t: Pick<Talep, 'acanKisiId' | 'talepEdenKisiId'>, kaynakTalepVar: boolean): boolean =>
  kaynakTalepVar || ekleyenId === t.acanKisiId || ekleyenId === t.talepEdenKisiId;
// SAT-81 (3571 K-c): teklif isteği gönderildikten sonra talepten gelen çizim kaldırılamaz (tedarikçiye gitti); satın almanın eklediği
// çizim her adımda kaldırılır. Güncelleme de bu durumda eskisini bırakır, yenisini ekler.
export function talepCizimiKaldirmaReddi(t: Pick<Talep, 'durum' | 'teklifIstekleri'>, talepten: boolean): string | null {
  return talepten && ((t.durum !== 'taslak' && t.durum !== 'talep_onayda') || t.teklifIstekleri.length > 0) ? ILETILER.cizimTeklifteKaldirilamaz : null;
}
// Çizim Merkezi belgesinin adı indirilen dosyanın adı olur; uzantısı yoksa eklenir (bağ adı en çok 120 karakter).
export function merkezCizimiAdi(ad: string): string {
  const temiz = ad.trim();
  return (/\.pdf$/i.test(temiz) ? temiz : `${temiz.slice(0, 116)}.pdf`).slice(-120);
}
export const CIZIM_OKUYAN_ISLEMLER = [ISLEM.oku, ISLEM.yaz, ISLEM.onayla, ISLEM.talepAc] as const;
export const CIZIM_YAZAN_ISLEMLER = [ISLEM.yaz, ISLEM.talepAc] as const;
// SAT-80 (2876, 2871-1 b): teklif toplanırken (teklif isteniyor, değerlendirme) sahibi asıl talebi bozmadan güncelleme talebi açar.
// Birleştirilmiş ya da birleşik talepte ve bağlı (fason adım, uygulanan parça) kalemi olan talepte açılmaz: bağ ikinci kez kurulmasın.
// Sahiplik servis denetler.
export function guncellemeReddi(t: Pick<Talep, 'durum' | 'birlesme' | 'kaynaklar'>, bagliKalemVar: boolean): string | null {
  if (t.durum !== 'teklif_isteniyor' && t.durum !== 'degerlendirme') return ILETILER.guncellemeAsamasi;
  if (t.birlesme != null || (t.kaynaklar ?? []).length > 0) return ILETILER.guncellemeBirlesik;
  return bagliKalemVar ? ILETILER.guncellemeBagli : null;
}
// SAT-81 (2871-2 a): gruptaki bir talep siparişe geçince öteki açık talepler (siparişte ya da iptal olmayan) kendiliğinden iptal olur;
// iptal geri alınabilir. Siparişteki talep iptal edilmez (satın alma bilerek ikinci alımı yapmıştır).
export function guncellemeIptalleri<T extends { id: string; durum: string }>(grup: readonly T[], siparisteki: string): T[] {
  return grup.filter((x) => x.id !== siparisteki && !['siparis_verildi', 'teslim_alindi', 'iptal'].includes(x.durum));
}
// 2876 (Maliyet N1): iptali geri alınan talebin grubunda alımı yapılmış (siparişte ya da teslim alınmış) başka talep varsa ikinci alım olabilir.
// Malı hiç gelmeden kapatılan talep ihtiyacı karşılamamıştır, uyarı doğurmaz (5692).
export function ikinciAlimRiski<T extends { id: string; no: string; durum: string; kapanis?: SiparisKapanisi | undefined }>(grup: readonly T[], id: string): T[] {
  return grup.filter((x) => x.id !== id && x.kapanis !== 'gelmeden' && (x.durum === 'siparis_verildi' || x.durum === 'teslim_alindi'));
}
// Gelen kalemler: kimlikli olan var olan kalemdir (tekrarsız); bağlı kalemin (fason adım, satış siparişi) miktarı değişmez.
// 5124: bağlı kalem talepten çıkarılabilir; bağı kalemle kalkar, iş ön talepler listesine döner.
export function talebimKalemReddi(
  eski: readonly { id: string; miktar: string | null; bagli: boolean }[], gelen: readonly { id: string | null; miktar: string }[],
): string | null {
  const ids = gelen.flatMap((x) => (x.id === null ? [] : [x.id]));
  if (new Set(ids).size !== ids.length || ids.some((id) => !eski.some((e) => e.id === id))) return ILETILER.talebimKalemYok;
  for (const e of eski.filter((x) => x.bagli)) {
    const g = gelen.find((x) => x.id === e.id);
    if (g !== undefined && (e.miktar === null || ondalikKiyas(g.miktar, e.miktar) !== 0)) return ILETILER.talebimBagliKalem;
  }
  return null;
}

// SAT-78 (2871): kalemin kg ile kartın stok birimi arasındaki karşılığı. Kartın birim ağırlığı bütün parça ya da ambalaj başına kg'dır
// (yalnız hammaddede; çubuk, bobin, rulo). Kalem kg ise stok birimine, stok biriminde ise kg'a çevrilir; başka birimde, ağırlık bilinmiyorsa,
// stok birimi kg ya da uzunluk/alan birimiyse karşılık yoktur (uydurulmaz): metre ağırlığı sunucuda yoktur.
// İstemci talep/ortak.ts aynı listeyi taşır (istemci paylaşılan sözleşmeden değer ithal etmez).
export const OLCULU_STOK_BIRIMLERI: readonly string[] = ['mm', 'cm', 'm', 'mt', 'metre', 'mm2', 'mm²', 'cm2', 'cm²', 'm2', 'm²', 'metrekare'];
export interface BirimKarsiligi { miktar: string; birim: string }
const birimAdi = (b: string | null): string => (b ?? '').trim().toLocaleLowerCase('tr-TR');
// 2891-1: stok biriminin bir birimi kaç kg. birim_agirlik_kg bütün parça ya da ambalaj başınadır; uzunluk ve alan stoklu kartta karşılığı yoktur
// (metre ağırlığı sunucuda yok). Birim fiyat (SAT-77), kg karşılığı (SAT-78) ve proje maliyeti aynı kuralı kullanır.
export function stokBirimiBasinaKg(stokBirimi: string | null, birimKg: number | null): number | null {
  const stok = birimAdi(stokBirimi);
  if (stok === 'kg') return 1;
  // Stok birimi bilinmeyen kartta ağırlığın neye göre olduğu bilinmez (Maliyet 2891-1 notu).
  if (stok === '' || OLCULU_STOK_BIRIMLERI.includes(stok)) return null;
  return birimKg === null || !(birimKg > 0) ? null : birimKg;
}
export function birimKarsiligi(miktar: string | null, birim: string, kart: { stokBirimi: string | null; birimKg: number | null } | undefined): BirimKarsiligi | null {
  if (miktar === null || kart === undefined) return null;
  const stok = birimAdi(kart.stokBirimi);
  const kgBasina = stokBirimiBasinaKg(kart.stokBirimi, kart.birimKg);
  if (stok === '' || stok === 'kg' || kgBasina === null) return null;
  const kg = kgBasina.toFixed(OLCEK);
  if (birimAdi(birim) === 'kg') {
    const m = ondalikBol(miktar, kg);
    return m === null ? null : { miktar: m, birim: kart.stokBirimi!.trim() };
  }
  return birimAdi(birim) === stok ? { miktar: ondalikCarp(miktar, kg), birim: 'kg' } : null;
}
// 3100: kg stoklu hammaddede (çubuk, levha, boru) birim ağırlık bir parçanın (boy, levha) ağırlığıdır; kg miktarın parça karşılığı ondan çıkar.
// Ayrı kuraldır: stokBirimiBasinaKg kg stokta 1 kalır, çünkü birim fiyat ve proje maliyeti stok birimi başına kg'a dayanır. Ağırlık yoksa karşılık yok.
export function parcaKarsiligi(miktar: string | null, birim: string, kart: { stokBirimi: string | null; birimKg: number | null } | undefined): BirimKarsiligi | null {
  if (miktar === null || kart === undefined || birimAdi(kart.stokBirimi) !== 'kg' || birimAdi(birim) !== 'kg') return null;
  if (kart.birimKg === null || !(kart.birimKg > 0)) return null;
  const m = ondalikBol(miktar, kart.birimKg.toFixed(OLCEK));
  return m === null ? null : { miktar: m, birim: 'adet' };
}
// Kalemin gösterilen karşılığı: stok birimi ile kg arasında (SAT-78), yoksa kg stoklu kartta parça (3100).
export const kalemKarsiligi = (miktar: string | null, birim: string, kart: { stokBirimi: string | null; birimKg: number | null } | undefined): BirimKarsiligi | null =>
  birimKarsiligi(miktar, birim, kart) ?? parcaKarsiligi(miktar, birim, kart);

// 3709, 4702: fason adımın gidişi (firmaya çıkış) ve dönüşü canlı plandaki başlangıcı ile bitişidir (tesis günü); saklanmaz. Bölünmüş adımda
// ilk gidiş ve son dönüş alınır. Planda olmayan adım haritada yoktur: gün emrin ya da siparişin termininden türetilmez.
export interface FasonPlanGunleri { gidis: string; donus: string }
export function fasonPlanGunleri(yerlesimler: readonly { isEmriId: number; baslangic: string; bitis: string }[], gunu: (zaman: string) => string): Map<number, FasonPlanGunleri> {
  const m = new Map<number, FasonPlanGunleri>();
  for (const y of yerlesimler) {
    const [gidis, donus] = [gunu(y.baslangic), gunu(y.bitis)];
    const o = m.get(y.isEmriId);
    m.set(y.isEmriId, o === undefined ? { gidis, donus } : { gidis: gidis < o.gidis ? gidis : o.gidis, donus: donus > o.donus ? donus : o.donus });
  }
  return m;
}

// 898 a: fason ön talep. Bitmemiş fason iş emirlerinden siparişe ya da açık talebe bağlanmamış ve yoksayılmamış olanlar. 3918 b: firmaya
// siparişsiz gönderilen adım da siparişe bağlanana kadar kalır; yoksa sipariş adıma bağlanamaz, dönüş mal kabulde eşleşmez. Planda en erken
// dönmesi gereken üstte; planda olmayanlar sonda, kendi aralarında emrin teslim gününe göre.
export function fasonOnTalepAdaylari(
  adaylar: readonly FasonIsEmri[], bagli: ReadonlySet<number>, yoksayilan: ReadonlySet<number>, planGunleri: ReadonlyMap<number, FasonPlanGunleri>,
): FasonIsEmri[] {
  const donus = (x: FasonIsEmri) => planGunleri.get(x.isEmriId)?.donus ?? '9999';
  return adaylar
    .filter((x) => !bagli.has(x.isEmriId) && !yoksayilan.has(x.isEmriId))
    .sort((a, b) => donus(a).localeCompare(donus(b)) || (a.teslim ?? '9999').localeCompare(b.teslim ?? '9999') || a.emirNo.localeCompare(b.emirNo) || a.opNo - b.opNo);
}
// 898 a, Dal 2: plan ön talebi. Planın stokla karşılanamayan eksiğinden açık siparişin kalanı ve sipariş verilmemiş açık talep (kartın stok
// biriminde olanlar; başka birimdeki satır çevrilmeden düşülmez) çıkar; yoksayma o anki kalanı saklar, kalan onu aşarsa fark yeniden düşer.
export interface PlanEmirPayiGirdisi { emirId: number; emirNo: string; miktar: number; gerekenTarih: string }
export interface PlanOnTalepGirdisi {
  ihtiyaclar: readonly {
    malzemeNo: number; miktar: string; gerekenTarih: string; emirler: readonly string[]; dagilim?: readonly PlanEmirPayiGirdisi[]; stokBilinmiyor: boolean; hazirParca?: number;
  }[];
  birimler: ReadonlyMap<number, string | null>;
  siparisler: readonly { malzemeNo: number; birim: string; miktar: string }[];
  talepler: readonly { malzemeNo: number; birim: string; miktar: string }[];
  // 4216 A: siparis ve talepler toplamının üretim emrine bağlı kısmı (aynı birim süzgeci); önce kendi emrinin payından düşer.
  emreBagli?: readonly { malzemeNo: number; birim: string; emirId: number; miktar: string }[];
  yoksaylar: ReadonlyMap<number, string>;
}
export interface PlanOnTalepAdayi {
  malzemeNo: number; miktar: number; gerekenTarih: string; emirler: string[]; stokBilinmiyor: boolean;
  // 4216 A: kalanın emir kırılımı; toplamı miktardır. Kırılımı olmayan (eski) satırda boş: talep tek kalem açılır.
  dagilim: PlanEmirPayiGirdisi[];
  // Yoksaymadan önceki kalan; yoksayma bunu saklar.
  kalan: number;
  hesap: { eksik: number; siparis: number; talep: number; yoksayilan: number };
  // 5151: eksikten önce düşülmüş hazır parça adedi; yoksa alan yoktur.
  hazirParca?: number;
}
const dortHane = (n: number): number => Math.round(n * 10_000) / 10_000;

// 4216 A: düşüm emir kırılımına dağıtılır. Emre bağlı açık talep ve sipariş önce kendi emrinin payından, artanı ve bağsız olanlar en erken
// gereken emirden düşer; yoksayılan en geç emirden. Kırılımın dışında kalan pay (sınırı aşan emirler) en geç sayılır. Toplam miktara eşitlenir.
export function planDagilimi(
  dagilim: readonly PlanEmirPayiGirdisi[], eksik: number, dusum: number, emreBagli: ReadonlyMap<number, number>, yoksayilan: number, miktar: number,
): PlanEmirPayiGirdisi[] {
  if (dagilim.length === 0) return [];
  const paylar = dagilim.map((d) => ({ ...d, kalan: d.miktar }));
  let havuz = dusum;
  for (const p of paylar) {
    const bagli = Math.min(emreBagli.get(p.emirId) ?? 0, p.kalan, havuz);
    p.kalan -= bagli;
    havuz -= bagli;
  }
  for (const p of paylar) {
    const d = Math.min(p.kalan, havuz);
    p.kalan -= d;
    havuz -= d;
  }
  // Havuz kırılımı aşarsa bütün paylar sıfırdır; kırılım dışı pay yalnız yoksaymayı önce üstlenir.
  const disarida = Math.max(0, eksik - dagilim.reduce((t, d) => t + d.miktar, 0));
  let y = Math.max(0, yoksayilan - disarida);
  for (let i = paylar.length - 1; i >= 0 && y > 0; i -= 1) {
    const d = Math.min(paylar[i]!.kalan, y);
    paylar[i]!.kalan -= d;
    y -= d;
  }
  const sonuc = paylar.map((p) => ({ emirId: p.emirId, emirNo: p.emirNo, miktar: dortHane(p.kalan), gerekenTarih: p.gerekenTarih })).filter((p) => p.miktar > 0);
  // Yuvarlama artığı son paya; kırılım dışı pay kaldıysa kırılım miktardan azdır ve fark emirsiz kalemdir.
  const toplam = sonuc.reduce((t, p) => t + p.miktar, 0);
  const son = sonuc.at(-1);
  if (son !== undefined && Math.abs(toplam - miktar) < 0.001 && toplam !== miktar) son.miktar = dortHane(son.miktar + miktar - toplam);
  return sonuc;
}
export function planOnTalepAdaylari(g: PlanOnTalepGirdisi): PlanOnTalepAdayi[] {
  const ayniBirim = (no: number) => {
    const birim = g.birimler.get(no) ?? null;
    return (x: { malzemeNo: number; birim: string }) => x.malzemeNo === no && birim !== null && x.birim === birim;
  };
  const topla = (l: PlanOnTalepGirdisi['siparisler'], no: number) => l.filter(ayniBirim(no)).reduce((t, x) => t + (Number(x.miktar) || 0), 0);
  return g.ihtiyaclar.flatMap((i) => {
    const eksik = Number(i.miktar) || 0;
    const siparis = topla(g.siparisler, i.malzemeNo);
    const talep = topla(g.talepler, i.malzemeNo);
    const kalan = dortHane(eksik - siparis - talep);
    const yoksayilan = Number(g.yoksaylar.get(i.malzemeNo) ?? 0) || 0;
    const miktar = dortHane(kalan - yoksayilan);
    if (miktar <= 0) return [];
    const bagli = new Map<number, number>();
    for (const x of (g.emreBagli ?? []).filter(ayniBirim(i.malzemeNo))) bagli.set(x.emirId, (bagli.get(x.emirId) ?? 0) + (Number(x.miktar) || 0));
    return [{
      malzemeNo: i.malzemeNo, miktar, kalan, gerekenTarih: i.gerekenTarih, emirler: [...i.emirler], stokBilinmiyor: i.stokBilinmiyor,
      dagilim: planDagilimi(i.dagilim ?? [], eksik, siparis + talep, bagli, yoksayilan, miktar),
      hesap: { eksik, siparis: dortHane(siparis), talep: dortHane(talep), yoksayilan },
      ...(i.hazirParca === undefined ? {} : { hazirParca: i.hazirParca }),
    }];
  });
}
// Uygulanan parça ve fason adım yalnız hizmet ve fason talebindedir; bir fason adım bir talepte bir kez geçer ve talebin emri seçiliyse o emrindir.
export function hizliBagReddi(
  tur: TalepTuru, kalemler: readonly HizliKalem[], emirId: number | null, fasonEmri: (isEmriId: number) => number | undefined,
): string | null {
  const bagli = kalemler.filter((k) => k.uygulananMalzemeNo !== null || k.isEmriId !== null);
  if (bagli.length > 0 && tur === 'malzeme') return ILETILER.bagYalnizHizmette;
  const isler = kalemler.flatMap((k) => (k.isEmriId === null ? [] : [k.isEmriId]));
  if (new Set(isler).size !== isler.length) return ILETILER.fasonTekrar;
  for (const k of kalemler) {
    if (k.isEmriId === null) continue;
    const emir = fasonEmri(k.isEmriId);
    if (emir === undefined) return ILETILER.fasonOnTalepYok;
    // 3462 a: kalemin kendi emri varsa fason adım o emrin adımı olmalı; yoksa talebin emri.
    const kalemEmri = k.uretimEmriId !== undefined ? k.uretimEmriId : emirId;
    if (kalemEmri !== null && emir !== kalemEmri) return ILETILER.fasonEmirFarkli;
  }
  return null;
}

// 3462 a: kalemin termini ve üretim emri. Kalem değeri gelmezse (undefined) formun varsayılanı geçerlidir. Talebin termini kalemlerin en
// erkenidir (gecikme sayıları, listeler ve sıralama talebi okur); emri yalnız bütün kalemlerde aynıysa doludur. Terminler aynıysa kalem
// termin saklamaz (talebi izler); farklıysa her kalem kendi terminini açık taşır, talep tarihi sonradan değişse de kaymaz. Emir ortaksa
// kalem emir saklamaz; değilse her kalem kendi emrini (boş olabilir) taşır.
export interface KalemTerminEmri { ihtiyacTarihi: string | null; uretimEmriId: number | null }
export function kalemTerminEmriTuret(
  kalemler: readonly { ihtiyacTarihi?: string | null | undefined; uretimEmriId?: number | null | undefined }[], varsayilan: KalemTerminEmri,
): { talep: KalemTerminEmri; kalemler: KalemTerminEmri[] } {
  const gecerli = kalemler.map((k) => ({
    ihtiyacTarihi: k.ihtiyacTarihi !== undefined ? k.ihtiyacTarihi : varsayilan.ihtiyacTarihi,
    uretimEmriId: k.uretimEmriId !== undefined ? k.uretimEmriId : varsayilan.uretimEmriId,
  }));
  const tarihler = gecerli.flatMap((k) => (k.ihtiyacTarihi === null ? [] : [k.ihtiyacTarihi])).sort();
  const ihtiyacTarihi = tarihler[0] ?? null;
  // Terminler farklıysa her kalem kendi tarihini açık taşır: talep tarihi sonradan değişse de en erken kalem kaymaz (3475).
  const tekTarih = new Set(gecerli.map((k) => k.ihtiyacTarihi)).size === 1;
  const emirler = new Set(gecerli.map((k) => k.uretimEmriId));
  const uretimEmriId = emirler.size === 1 ? [...emirler][0]! : null;
  return {
    talep: { ihtiyacTarihi, uretimEmriId },
    kalemler: gecerli.map((k) => ({
      ihtiyacTarihi: tekTarih ? null : k.ihtiyacTarihi,
      uretimEmriId: uretimEmriId !== null ? null : k.uretimEmriId,
    })),
  };
}
// SAT-83 (3429-3 F3): satış siparişinden gelen kalem malzeme talebindedir, kalem başına bir kez ve siparişteki kartla açılır; kalem hâlâ
// ön talepte olmalıdır (onaylı, "Satın al", açık talebe bağsız). `bekleyen` kalemin kartını döner, ön talepte değilse undefined.
export function satisBagReddi(
  tur: TalepTuru, kalemler: readonly { malzemeNo: number | null; satisSiparisSatiriId?: number | null | undefined }[],
  bekleyen: (satirId: number) => number | undefined,
): string | null {
  const bagli = kalemler.filter((k) => (k.satisSiparisSatiriId ?? null) !== null);
  if (bagli.length === 0) return null;
  if (tur !== 'malzeme') return ILETILER.satisYalnizMalzemede;
  if (new Set(bagli.map((k) => k.satisSiparisSatiriId)).size !== bagli.length) return ILETILER.satisTekrar;
  for (const k of bagli) {
    const kart = bekleyen(k.satisSiparisSatiriId!);
    if (kart === undefined) return ILETILER.satisOnTalepYok;
    if (k.malzemeNo !== kart) return ILETILER.satisKartFarkli;
  }
  return null;
}
// SA-FAS-1 (2428): fason kalemi tek kaynak taşır: emrin fason adımı ya da stoktaki parti. Partide işlem (hizmet kartı), uygulanan parça
// ve tam sayı adet zorunludur; parti ve konum yalnız fason talebindedir. Partinin stokta varlığını gidişte stok denetler (katman sırası).
export function fasonKalemReddi(tur: TalepTuru, kalemler: readonly HizliKalem[]): { ileti: string; sira: number } | null {
  for (const [sira, k] of kalemler.entries()) {
    if (tur !== 'fason') {
      if (k.partiId !== null || k.konumId !== null) return { ileti: ILETILER.partiYalnizFasonda, sira };
      continue;
    }
    if ((k.isEmriId === null) === (k.partiId === null)) return { ileti: ILETILER.fasonKaynakTek, sira };
    if (k.partiId === null) {
      if (k.konumId !== null) return { ileti: ILETILER.partiYalnizFasonda, sira };
      continue;
    }
    if (k.malzemeNo === null) return { ileti: ILETILER.fasonIslemYok, sira };
    if (k.uygulananMalzemeNo === null) return { ileti: ILETILER.fasonParcaYok, sira };
    const adet = Number(k.miktar);
    if (!Number.isInteger(adet) || adet <= 0 || adet > 2147483647) return { ileti: ILETILER.fasonAdetTam, sira };
  }
  return null;
}
export function uygulananKartReddi(kart: { tur: string } | undefined): string | null {
  if (kart === undefined) return ILETILER.uygulananKartYok;
  return (TALEPTE_SECILEN_TURLER as readonly string[]).includes(kart.tur) ? null : ILETILER.uygulananHizmet;
}

// 257 a: kartlı kalem kartın birimiyle girilir, birim dönüşümü yoktur. Birimsiz kart ve kartsız kalem serbesttir; kartı ve birimi
// değişmeyen eski kalem denetlenmez (kural öncesi kayıt dokunulmadan kaydedilir).
type BirimliKalem = { id: string; katalogId: string | null; birim: string };
export function kartBirimiReddi(kalemler: readonly (BirimliKalem & { ad: string })[], eskiler: readonly BirimliKalem[], kartBirimi: ReadonlyMap<string, string>): string | null {
  const yalin = (x: string) => x.trim().toLocaleLowerCase('tr-TR');
  const eski = new Map(eskiler.map((x) => [x.id, x]));
  for (const k of kalemler) {
    const birim = (k.katalogId === null ? '' : kartBirimi.get(k.katalogId) ?? '').trim();
    const o = eski.get(k.id);
    if (birim === '' || (o !== undefined && o.katalogId === k.katalogId && o.birim === k.birim)) continue;
    if (yalin(k.birim) !== yalin(birim)) return ILETILER.kartBirimi(k.ad, birim);
  }
  return null;
}

export function kartKopyasi(kart: BaglanacakKart): { ad: string; kategori: string; birim: string } {
  return { ad: (kart.ad ?? kart.kod).trim().slice(0, 160).trim(), kategori: (kart.kategoriAdi ?? '').slice(0, 60), birim: (kart.birim ?? '').trim().slice(0, 20) };
}

// Talebe yeni bağlanan üretim emri açık olmalı (planlı ya da başlamış); olmayan emrin durumu yoktur (undefined) ve kapalı sayılır.
export const emirAcikMi = (durum: string | undefined): boolean => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durum ?? '');

// İki ondalık metnin çarpımı, 6 basamağa yarım yukarı yuvarlanır (kayan nokta yok).
export function ondalikCarp(a: string, b: string): string {
  const c = tamSayiya(a) * tamSayiya(b);
  const bolen = 10n ** BigInt(OLCEK);
  const yarim = (c < 0n ? -bolen : bolen) / 2n;
  return ondalikMetni((c + yarim) / bolen);
}

// SAT-77: kalite + forma uygulanan kg fiyatı: forma özel giriş varsa o, yoksa kalitenin formsuz (bütün formlar) girişi; ikisi de yoksa boş.
export function uygulananKgFiyati<T extends { kaliteKodu: string; form: string | null }>(fiyatlar: readonly T[], kaliteKodu: string, form: string | null): T | null {
  return (form === null ? undefined : fiyatlar.find((f) => f.kaliteKodu === kaliteKodu && f.form === form))
    ?? fiyatlar.find((f) => f.kaliteKodu === kaliteKodu && f.form === null) ?? null;
}

// Stok tutarı (SAT-77): stoklu kalemlerin miktar x TL birim fiyat toplamı, kuruşa yarım yukarı. Fiyatsız stoklu kalem tutara girmez,
// sayılır; hiç fiyatlı kalem yoksa tutar boştur (sıfır uydurulmaz).
export function stokTutari(kalemler: readonly { miktar: string; tryBirimFiyati: string | null }[]): { tutar: string | null; fiyatsizKalem: number } {
  let toplam = 0n, fiyatli = 0, fiyatsizKalem = 0;
  for (const k of kalemler) {
    const m = tamSayiya(k.miktar);
    if (m <= 0n) continue;
    if (k.tryBirimFiyati === null) { fiyatsizKalem += 1; continue; }
    fiyatli += 1;
    toplam += m * tamSayiya(k.tryBirimFiyati);
  }
  if (fiyatli === 0) return { tutar: null, fiyatsizKalem };
  const bolen = 10n ** BigInt(2 * OLCEK - 2);
  const kurus = (toplam + bolen / 2n) / bolen;
  return { tutar: `${kurus / 100n}.${(kurus % 100n).toString().padStart(2, '0')}`, fiyatsizKalem };
}

// Stok birimi başına fiyat: birim kg ise kg fiyatı; değilse kartın birim ağırlığıyla; ağırlık bilinmiyorsa boş (uydurulmaz).
export function birimFiyati(kgFiyati: string | null, stokBirimi: string | null, birimKg: number | null): string | null {
  if (kgFiyati === null) return null;
  if (birimAdi(stokBirimi) === 'kg') return kgFiyati;
  const kgBasina = stokBirimiBasinaKg(stokBirimi, birimKg);
  return kgBasina === null ? null : ondalikCarp(kgFiyati, kgBasina.toFixed(OLCEK));
}

// Malzemenin geçerli birim fiyatı (4675, 4897): Finans'ta girilen birim maliyet, yoksa kg fiyatından birim fiyat, yoksa Satın Alma'daki son
// teslimin fiyatı, o da yoksa bilinmiyor (null). Hepsi stok birimi başınadır; Finans maliyeti kartın birimiyle girilir, kg fiyatını birimFiyati çevirir.
// Finans maliyeti TL değilse bugünün kuruyla çevrilir; kuru yoksa kullanılamaz sayılır. Sıfır maliyet girilmiş fiyattır ("bedava").
// Son alış siparişin kendi kuruyla TL'dir (ödenen bedel); eski olabileceği için teslim günü yanında döner.
export interface GecerliBirimFiyat { tryBirimFiyati: string | null; kaynak: 'finans' | 'satin-alma' | 'son-alis' | 'musteri' | null; alisGunu?: string }
export function gecerliBirimFiyat(
  finans: { birimMaliyet: string; paraBirimi: string } | undefined, kurlar: ReadonlyMap<string, string>, kgBirimFiyati: string | null,
  sonAlis?: { tryBirimFiyat: string | null; gun: string },
): GecerliBirimFiyat {
  const kur = finans === undefined ? undefined : kurlar.get(finans.paraBirimi);
  if (finans !== undefined && finans.paraBirimi === 'TRY') return { tryBirimFiyati: finans.birimMaliyet, kaynak: 'finans' };
  if (finans !== undefined && kur !== undefined) return { tryBirimFiyati: ondalikCarp(finans.birimMaliyet, kur), kaynak: 'finans' };
  if (kgBirimFiyati !== null) return { tryBirimFiyati: kgBirimFiyati, kaynak: 'satin-alma' };
  if (sonAlis !== undefined && sonAlis.tryBirimFiyat !== null) return { tryBirimFiyati: sonAlis.tryBirimFiyat, kaynak: 'son-alis', alisGunu: sonAlis.gun };
  return { tryBirimFiyati: null, kaynak: null };
}

// 2455-A: kg fiyatı girişinin denetimi ve izlenmesi. Bölme yarım yukarı yuvarlanır; bölen sıfırsa boş.
export function ondalikBol(a: string, b: string): string | null {
  const y = tamSayiya(b);
  if (y === 0n) return null;
  const pay = tamSayiya(a) * 10n ** BigInt(OLCEK);
  const eksi = (pay < 0n) !== (y < 0n);
  const mp = pay < 0n ? -pay : pay, my = y < 0n ? -y : y;
  const t = (2n * mp + my) / (2n * my);
  return ondalikMetni(eksi ? -t : t);
}
// 2455-2 a: girilen kalite + form katalogda kullanılan bir çift olmalı. Formsuz satır kalitenin herhangi bir formuyla eşleşir.
export function kgFiyatiKartta(kaliteKodu: string, form: string | null, kullanilan: readonly { kaliteKodu: string; form: string | null }[]): boolean {
  return kullanilan.some((k) => k.kaliteKodu === kaliteKodu && (form === null || k.form === form));
}
// Bilinmeyen satırların 1'den başlayan sıra numaraları; boşsa hepsi geçerlidir.
export function bilinmeyenKgSatirlari(satirlar: readonly { kaliteKodu: string; form: string | null }[], kullanilan: readonly { kaliteKodu: string; form: string | null }[]): number[] {
  return satirlar.flatMap((s, i) => (kgFiyatiKartta(s.kaliteKodu, s.form, kullanilan) ? [] : [i + 1]));
}
// V2: yaş geçerlilik başlangıcından bugüne takvim günüdür (ileri tarihli giriş güncel listede yoktur).
export function kgFiyatiYasi(gecerlilik: string, bugun: string): number {
  return Math.max(0, gunFarki(gecerlilik, bugun));
}
// 2455-3 a: eşik boşsa eskime izlenmez.
export function kgFiyatiEskiMi(yasGun: number, esikGun: number | null): boolean {
  return esikGun !== null && yasGun >= esikGun;
}
// F-4: son alışın kg fiyatı, siparişin kendi para biriminde: stok birimi kg ise birim fiyat; değilse birim fiyat / kartın birim ağırlığı.
export function sonAlisKgFiyati(birimFiyat: string, stokBirimi: string | null, birimKg: number | null): string | null {
  if (stokBirimi !== null && stokBirimi.trim().toLocaleLowerCase('tr-TR') === 'kg') return birimFiyat;
  return birimKg === null || !(birimKg > 0) ? null : ondalikBol(birimFiyat, birimKg.toFixed(OLCEK));
}
// Fiyat satırı başına son alış: her kartın son alışı, kartın kalite + formuna uygulanan güncel satıra yazılır (uygulananKgFiyati);
// satır başına en son alış kazanır. Kg karşılığı çıkmayan alış atlanır, bir öncekine düşülmez (en son alışın fiyatı bilinmiyor demektir).
export interface KartSonAlisi {
  kaliteKodu: string; form: string | null; stokBirimi: string | null; birimKg: number | null;
  sonAlis: { birimFiyat: string; paraBirimi: string; zaman: string } | null;
}
export function kgSonAlislari<T extends { kaliteKodu: string; form: string | null }>(
  fiyatlar: readonly T[], kartlar: readonly KartSonAlisi[],
): Map<T, { kgFiyati: string | null; paraBirimi: string; zaman: string }> {
  const sonuc = new Map<T, { kgFiyati: string | null; paraBirimi: string; zaman: string }>();
  for (const k of kartlar) {
    if (k.sonAlis === null) continue;
    const f = uygulananKgFiyati(fiyatlar, k.kaliteKodu, k.form);
    if (f === null) continue;
    const onceki = sonuc.get(f);
    if (onceki !== undefined && onceki.zaman >= k.sonAlis.zaman) continue;
    sonuc.set(f, { kgFiyati: sonAlisKgFiyati(k.sonAlis.birimFiyat, k.stokBirimi, k.birimKg), paraBirimi: k.sonAlis.paraBirimi, zaman: k.sonAlis.zaman });
  }
  return sonuc;
}
// F6, G1 (V6): sapma = son alış / liste fiyatı - 1, yüzde, iki ondalık. Aynı kurla ölçülür: para birimleri aynıysa doğrudan, farklıysa
// ikisinin de bugünkü TL karşılığıyla. Biri boşsa (kur yok, ağırlık yok) boş.
export function kgSapmasi(g: {
  kgFiyati: string; paraBirimi: string; tryKgFiyati: string | null;
  sonAlisKgFiyatiDoviz: string | null; sonAlisParaBirimi: string | null; sonAlisKgFiyati: string | null;
}): string | null {
  const ayni = g.sonAlisParaBirimi === g.paraBirimi;
  const pay = ayni ? g.sonAlisKgFiyatiDoviz : g.sonAlisKgFiyati;
  const payda = ayni ? g.kgFiyati : g.tryKgFiyati;
  if (pay === null || payda === null) return null;
  const oran = ondalikBol(pay, payda);
  if (oran === null) return null;
  const yuzde = ondalikCarp(ondalikTopla([oran, '-1']), '100');
  const t = tamSayiya(yuzde), birim = 10n ** BigInt(OLCEK - 2);
  const yuvarlak = ((t < 0n ? -t : t) + birim / 2n) / birim * birim;
  return ondalikMetni(t < 0n ? -yuvarlak : yuvarlak);
}
// 2455-13 a: iki yönde |sapma| >= eşik; sapma ya da eşik boşsa sapmıyor sayılır.
export function kgSapanMi(sapmaYuzde: string | null, esikYuzde: number | null): boolean {
  if (sapmaYuzde === null || esikYuzde === null) return false;
  const t = tamSayiya(sapmaYuzde);
  return (t < 0n ? -t : t) >= tamSayiya(String(esikYuzde));
}
// 2455-6 (2432 onuncu madde): kartlarda kullanılan kalite + formun güncel girişi eşik kadar yaşlandıysa hatırlatılır. Dönem son girişin
// kimliğidir: yeni giriş (ya da iptal) eski hatırlatmayı kapatır. VARSAYIM: kartta olmayan çift hatırlatılmaz (fiyatı kullanan yok).
export function kgEskimeHatirlatmalari(
  fiyatlar: readonly { id: number; kaliteKodu: string; form: string | null; gecerlilik: string; kartta: boolean }[], esikGun: number | null, bugun: string,
): HatirlatmaOlayi[] {
  if (esikGun === null) return [];
  return fiyatlar.flatMap((f) => {
    const yas = kgFiyatiYasi(f.gecerlilik, bugun);
    if (!f.kartta || !kgFiyatiEskiMi(yas, esikGun)) return [];
    const ad = f.form === null ? f.kaliteKodu : `${f.kaliteKodu} ${f.form}`;
    return [{ tur: 'satin-alma.hatirlatma-kg-fiyati-eskidi' as const, kaynakKimlik: `kg:${f.id}`, talepId: null, baslik: `${ad}: kg fiyatı ${yas} gündür güncellenmedi`, yol: '/satin-alma/kg-fiyatlari' as const }];
  });
}

// 1104 a: teklif isteğinde ve siparişte tedarikçiye giden kart alanları, ekrandaki sırayla. Fiyat, en az sipariş, tercih edilen
// tedarikçi ve kart notu bizimdir, gitmez. Kart yoksa liste boştur.
export function tedarikciyeGidenAyrinti(a: KartAyrintisi | null): { ad: string; deger: string }[] {
  if (a === null) return [];
  const satirlar: [string, string | null][] = [
    ['Kalite', a.kaliteAdi], ['Form', a.formAdi], ['Açıklama', a.aciklamalar.join(', ') || null], ['Standart', a.standartlar.join(', ') || null],
    ['Tolerans', a.tolerans], ['Durum / ısıl işlem', a.durum], ['Yüzey', a.yuzey], ['Üretici ürün kodu', a.ureticiUrunKodu], ['Menşei', a.mensei],
    ['İstenen sertifikalar', a.sertifikalar.join(', ') || null],
  ];
  return satirlar.flatMap(([ad, deger]) => (deger === null ? [] : [{ ad, deger }]));
}

// Kart 1474: karneye gidecek teslim olayı (saf). Termin, firma ya da artı teslim yoksa ya da net teslim sıfır ya da eksiyse olay yoktur
// (null; yoksa sıfır uydurulmuş olur). Net teslim sipariş miktarına ulaşınca tamdır; fazla teslim de tamdır.
export function karneTeslimOlayi(b: { firmaId: number | null; termin: string | null; miktar: string; net: string; sonZaman: string | null }):
  { firmaId: number; termin: string; zaman: string; tam: boolean } | null {
  if (b.firmaId === null || b.termin === null || b.sonZaman === null || ondalikKiyas(b.net, '0') <= 0) return null;
  return { firmaId: b.firmaId, termin: b.termin, zaman: b.sonZaman, tam: ondalikKiyas(b.net, b.miktar) >= 0 };
}

// 2433: termin takibi. Satır ihtiyaç kalemidir; durum tek kuralla burada verilir (ekran ve plan hesaplamaz).
export interface TerminKalemi {
  kaynak: 'talep' | 'siparis';
  talepId: string; talepNo: string; talepDurumu: TalepDurumu; ihtiyacTarihi: string | null;
  kalemId: string; ad: string; birim: string; miktar: string | null; malzemeNo: number | null; isEmriId: number | null;
  teklifId: string | null; siparisNo: string | null; beklenenTeslim: string | null;
}
export interface TerminTakipGirdisi {
  bugun: string;
  planlar: readonly { malzemeNo: number; miktar: string; gerekenTarih: string; emirler: readonly string[] }[];
  elleTerminler: readonly TedarikTermini[];
  kalemler: readonly TerminKalemi[];
  kartlar: ReadonlyMap<number, { kod: string; ad: string | null; birim: string | null; tur: string }>;
  isEmirleri: ReadonlyMap<number, string>;
  // 4321: ayar satin-alma.erken-geliyor-gun; boş (null) "Erken geliyor"u kapatır.
  erkenEsikGun: number | null;
  // 4321 (D2): plan ihtiyacının gereken tarih izi (yalnız önceki tarihi olan malzeme) ve ayar satin-alma.ihtiyac-kayma-gun (boş = kapalı).
  izler: ReadonlyMap<number, IhtiyacIzi>;
  kaymaEsikGun: number | null;
}
export interface IhtiyacIzi { son: string; onceki: string; zaman: string }

// Sıra önemlidir: önce tarih sorunları, sonra miktar, sonra bilgi.
export function terminDurumu(g: {
  bugun: string; gerekenTarih: string | null; ihtiyacVar: boolean; eksik: string | null;
  siparisTarihleri: readonly (string | null)[]; talepVar: boolean; elleTermin: string | null; karsilayanTarih: string | null;
  erkenEsikGun: number | null;
}): TerminDurumu {
  const siparisVar = g.siparisTarihleri.length > 0;
  if (g.gerekenTarih !== null && g.gerekenTarih < g.bugun) return 'gecikti';
  if (g.siparisTarihleri.some((t) => t !== null && t < g.bugun)) return 'gecikti';
  if (g.siparisTarihleri.some((t) => t === null)) return 'teslim_tarihi_yok';
  if (g.gerekenTarih !== null && g.karsilayanTarih !== null && g.karsilayanTarih > g.gerekenTarih) return 'gec_kaliyor';
  if (g.ihtiyacVar && !siparisVar && !g.talepVar && g.elleTermin === null) return 'termin_bekleniyor';
  if (g.eksik !== null && ondalikKiyas(g.eksik, '0') > 0) return 'eksik';
  if (!siparisVar && g.talepVar) return 'talep_yolda';
  if (!g.ihtiyacVar) return 'plan_istemiyor';
  // 4321 a: yalnız başka sorun yokken; eşik dahil (gün farkı eşiğe eşitse erken sayılır).
  if (erkenGunu(g.gerekenTarih, g.karsilayanTarih, g.erkenEsikGun) !== null) return 'erken_geliyor';
  return 'zamaninda';
}

export function erkenGunu(gerekenTarih: string | null, karsilayanTarih: string | null, esikGun: number | null): number | null {
  if (esikGun === null || gerekenTarih === null || karsilayanTarih === null) return null;
  const fark = gunFarki(karsilayanTarih, gerekenTarih);
  return fark >= esikGun && fark > 0 ? fark : null;
}

// İz yalnız satırın bugünkü gereken tarihine aitse anlamlıdır (iz plan yazımıyla, satır aynı plan okumasıyla kurulur); fark eşik altındaysa
// ya da eşik kapalıysa kayma yok. Artı ileri (ihtiyaç gecikti), eksi öne.
export function ihtiyacKaymasi(gerekenTarih: string | null, iz: IhtiyacIzi | undefined, esikGun: number | null): TerminTakipSatiri['kayma'] {
  if (esikGun === null || gerekenTarih === null || iz === undefined || iz.son !== gerekenTarih) return null;
  const gun = gunFarki(iz.onceki, iz.son);
  return Math.abs(gun) >= esikGun ? { gun, onceki: iz.onceki, zaman: iz.zaman } : null;
}

// 4321 a (D3): bildirim eşiği rozetle aynıdır (ayar boş = kapalı, eşik dahil, iki yön); malzeme başına günde bir (Risk k5).
export function ihtiyacKaymaBildirimleri(
  degisenler: readonly { malzemeNo: number; sonGereken: string; oncekiGereken: string; bugunBildirildi: boolean }[], esikGun: number | null,
): { malzemeNo: number; gun: number; onceki: string; son: string }[] {
  if (esikGun === null) return [];
  return degisenler.flatMap((d) => {
    const gun = gunFarki(d.oncekiGereken, d.sonGereken);
    return d.bugunBildirildi || Math.abs(gun) < esikGun ? [] : [{ malzemeNo: d.malzemeNo, gun, onceki: d.oncekiGereken, son: d.sonGereken }];
  });
}
const gunAyYil = (t: string): string => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;
// 4321 D2b: talep geçmişindeki erteleme notu satırı.
export function ertelemeNotuMetni(siparisNo: string | null, onerilenTarih: string | null, not: string): string {
  const tarih = onerilenTarih === null ? '' : ` Önerilen teslim ${gunAyYil(onerilenTarih)}.`;
  return `Firmaya erteleme notu (sipariş ${siparisNo ?? 'numarasız'}):${tarih} ${not}`;
}
export function ihtiyacKaymaMetni(malzeme: string, k: { gun: number; onceki: string; son: string }): { baslik: string; metin: string } {
  const yon = k.gun > 0 ? 'ileri' : 'öne';
  return {
    baslik: `İhtiyaç tarihi ${Math.abs(k.gun)} gün ${yon} kaydı: ${malzeme}`,
    metin: `Plan bu malzemeyi ${gunAyYil(k.onceki)} yerine ${gunAyYil(k.son)} tarihinde istiyor. ${k.gun > 0 ? 'Sipariş erken gelebilir; firmaya erteleme sorulabilir.' : 'Sipariş geç kalabilir.'}`,
  };
}

export function terminTakibi(g: TerminTakipGirdisi): TerminTakipSatiri[] {
  const planlar = new Map(g.planlar.map((p) => [p.malzemeNo, p]));
  const elleler = new Map(g.elleTerminler.filter((t) => t.termin !== null).map((t) => [t.malzemeNo, t]));
  const turu = (k: TerminKalemi): TerminTakipSatiri['tur'] =>
    k.isEmriId !== null ? 'fason' : k.malzemeNo !== null && g.kartlar.get(k.malzemeNo)?.tur === 'hizmet' ? 'hizmet' : 'malzeme';
  const gruplar = new Map<string, { tur: TerminTakipSatiri['tur']; malzemeNo: number | null; kalemler: TerminKalemi[] }>();
  const grup = (anahtar: string, tur: TerminTakipSatiri['tur'], malzemeNo: number | null) => {
    if (!gruplar.has(anahtar)) gruplar.set(anahtar, { tur, malzemeNo, kalemler: [] });
    return gruplar.get(anahtar)!;
  };
  for (const k of g.kalemler) {
    const tur = turu(k);
    const malzemeSatiri = tur === 'malzeme' && k.malzemeNo !== null;
    grup(malzemeSatiri ? `malzeme:${k.malzemeNo}` : `kalem:${k.talepId}:${k.kalemId}`, tur, k.malzemeNo).kalemler.push(k);
  }
  for (const no of [...planlar.keys(), ...elleler.keys()]) grup(`malzeme:${no}`, 'malzeme', no);

  const satirlar = [...gruplar.entries()].map(([anahtar, x]): TerminTakipSatiri => {
    const kart = x.malzemeNo === null ? undefined : g.kartlar.get(x.malzemeNo);
    const plan = x.tur === 'malzeme' && x.malzemeNo !== null ? planlar.get(x.malzemeNo) : undefined;
    const ilk = x.kalemler[0];
    const birim = kart?.birim ?? ilk?.birim ?? null;
    const talepTarihleri = x.kalemler.flatMap((k) => (k.ihtiyacTarihi === null ? [] : [k.ihtiyacTarihi])).sort();
    const tekKalem = x.tur !== 'malzeme' || x.malzemeNo === null;
    const ihtiyacMiktari = plan ? plan.miktar : tekKalem ? (ilk?.miktar ?? null) : null;
    const gerekenTarih = plan ? plan.gerekenTarih : (talepTarihleri[0] ?? null);
    const siparisler = x.kalemler.filter((k) => k.kaynak === 'siparis');
    const talepler = x.kalemler.filter((k) => k.kaynak === 'talep');
    const elle = x.tur === 'malzeme' && x.malzemeNo !== null && siparisler.length === 0 ? (elleler.get(x.malzemeNo) ?? null) : null;
    const karsilanan = ihtiyacMiktari === null ? null
      : ondalikTopla(x.kalemler.filter((k) => k.miktar !== null && k.birim === (birim ?? k.birim)).map((k) => k.miktar!));
    const eksikFark = ihtiyacMiktari === null || karsilanan === null ? null : ondalikTopla([ihtiyacMiktari, `-${karsilanan}`]);
    const eksik = eksikFark === null ? null : ondalikKiyas(eksikFark, '0') > 0 ? eksikFark : '0';
    const siparisTarihleri = siparisler.map((k) => k.beklenenTeslim);
    const tarihli = siparisTarihleri.filter((t): t is string => t !== null).sort();
    const karsilayanTarih = siparisler.length > 0 ? (tarihli.at(-1) ?? null) : (elle?.termin ?? null);
    const emirler = plan ? [...plan.emirler]
      : [...new Set(x.kalemler.flatMap((k) => (k.isEmriId === null ? [] : [g.isEmirleri.get(k.isEmriId) ?? `#${k.isEmriId}`])))];
    const durum = terminDurumu({
      bugun: g.bugun, gerekenTarih, ihtiyacVar: plan !== undefined || gerekenTarih !== null, eksik, siparisTarihleri,
      talepVar: talepler.length > 0, elleTermin: elle?.termin ?? null, karsilayanTarih, erkenEsikGun: g.erkenEsikGun,
    });
    return {
      anahtar, tur: x.tur, malzemeNo: x.malzemeNo, kod: kart?.kod ?? null, ad: kart?.ad ?? ilk?.ad ?? '', birim,
      ihtiyacMiktari, gerekenTarih, emirler,
      karsilayanlar: x.kalemler.map((k) => ({
        tur: k.kaynak, talepId: k.talepId, talepNo: k.talepNo, talepDurumu: k.talepDurumu, teklifId: k.teklifId, siparisNo: k.siparisNo,
        tarih: k.kaynak === 'siparis' ? k.beklenenTeslim : k.ihtiyacTarihi, miktar: k.miktar, birim: k.birim,
      })),
      karsilanan, eksik, karsilayanTarih, elleTermin: elle,
      durum, erkenGun: durum === 'erken_geliyor' ? erkenGunu(gerekenTarih, karsilayanTarih, g.erkenEsikGun) : null,
      kayma: x.malzemeNo === null || plan === undefined ? null : ihtiyacKaymasi(gerekenTarih, g.izler.get(x.malzemeNo), g.kaymaEsikGun),
    };
  });
  return satirlar.sort((a, b) => Number(b.durum === 'gecikti') - Number(a.durum === 'gecikti')
    || (a.gerekenTarih ?? '9999-12-31').localeCompare(b.gerekenTarih ?? '9999-12-31') || a.ad.localeCompare(b.ad, 'tr') || a.anahtar.localeCompare(b.anahtar));
}

// 2432: hatırlatmalar. Tarih maddeleri takvim günü, bekleme maddeleri iş günü sayar. Her hatırlatmanın kaynak kimliği dönemi taşır
// (ihtiyaç tarihi, durumun başladığı an, teklif, beklenen teslim): koşul kalkınca kapanır, yeni dönem yeni hatırlatma açar.
export const HATIRLATMA_ADLARI = [
  'ihtiyac-yaklasiyor', 'taslak-bekliyor', 'teklif-cevapsiz', 'teklif-gecerlilik', 'degerlendirme-bekliyor', 'onay-bekliyor',
  'siparis-bekliyor', 'teslim-yaklasiyor', 'teslim-gecikti', 'teslim-gecikti-yonetici',
] as const;
export type HatirlatmaAdi = (typeof HATIRLATMA_ADLARI)[number];
// Kg fiyatı eskimesi talebe bağlı değildir ve kendi ayarını (satin-alma.kg-fiyati-eskime-gun) okur; bu yüzden listede yoktur.
export type HatirlatmaTuru = `satin-alma.hatirlatma-${HatirlatmaAdi}` | 'satin-alma.hatirlatma-planlama-onayi' | 'satin-alma.hatirlatma-kg-fiyati-eskidi';
// Boş değer o hatırlatmayı kapatır.
export type HatirlatmaAyarlari = Readonly<Record<HatirlatmaAdi, number | null>>;
// Kur kilidinin bitmesine bu kadar gün kala onaylı ama siparişsiz talep hatırlatılır (danışman maddesi 7).
export const KUR_KILIDI_UYARI_GUNU = 2;

export interface HatirlatmaTalebi {
  talepId: string;
  talepEdenId: number | null;
  no: string;
  durum: TalepDurumu;
  ihtiyacTarihi: string | null;
  // Durumun başladığı an (ISO) ve tesis günü.
  durumAni: string;
  durumGunu: string;
  // 4507: satın almada işleme alındı mı (inceleme_zamani dolu).
  incelendi: boolean;
  // 4665: talep onayında son kayıt gönderim mi (ret değil) ve son gönderim anı (ISO) ile günü; kaydı olmayan eski talepte null.
  talepOnayiBekliyor: boolean;
  // Beklenen onay 1. onay mı; süresi gönderimden, 2. onayınki 1. onayın verilişinden sayılır.
  planlamaBekliyor: boolean;
  sonGonderim: { an: string; gun: string } | null;
  // Gönderimi dolu (sorulmuş) en az bir teklif isteği; istekler de yalnız sorulmuş olanlardır (4450).
  teklifIstegiVar: boolean;
  kararVar: boolean;
  kararOnayli: boolean;
  sonOnay: { id: string; gun: string } | null;
  // Kur kilidinin bittiği tesis günü; kilit yoksa null.
  kurKilidiBitisi: string | null;
  istekler: readonly { firmaId: number; tedarikci: string; gonderim: string; teklifVar: boolean }[];
  teklifler: readonly { teklifId: string; tedarikci: string; gecerlilik: string | null }[];
  // Yalnız açık (teslimi tamamlanmamış, kapatılmamış) siparişler.
  siparisler: readonly { teklifId: string; siparisNo: string | null; beklenenTeslim: string | null }[];
}

export interface HatirlatmaOlayi {
  tur: HatirlatmaTuru;
  kaynakKimlik: string;
  talepId: string | null;
  baslik: string;
  yol: '/satin-alma/talepler' | '/satin-alma/onaylar' | '/satin-alma/kg-fiyatlari' | `/satin-alma/talepler?talep=${string}`;
  // 4665: alıcı bekleyen onayı verebilenler ve vekilleri (talep onayı bildirimiyle aynı yol).
  onaycilara?: 'planlama' | 'onay';
}

const gunSayisi = (tarih: string): number => Date.UTC(Number(tarih.slice(0, 4)), Number(tarih.slice(5, 7)) - 1, Number(tarih.slice(8, 10))) / GUN_MS;
// b - a, takvim günü.
export const gunFarki = (a: string, b: string): number => gunSayisi(b) - gunSayisi(a);
// Başlangıç gününden sonra bugüne kadar (bugün dahil) geçen iş günleri.
// 4665: "İşleme alınmadı" yalnız onay bekleyen talepte. Süre (iş günü) son onaya gönderim gününden sayılır; dolunca (N >= süre)
// İşleme alınmadı ve N. Süre dolmadıysa ya da talep reddedilip sahibindeyse yok (statü yazar). Taslak talep (onaylanmış, talep onayı
// kapalı ya da onay özelliğinden önce açılmış) her zaman İşlemde; teklif ne kadar geç istenirse istensin gecikme yazmaz.
export interface IncelemeHali { durum: TalepIncelemeDurumu; bekleyenGun: number | null; baslangic: string | null; sure: number | null }
// 4665: talep onayı talebin sayfasında verilir; onaycıya giden bildirim, e-posta ve hatırlatma oraya gider, karar sonrası Onaylar'a döner.
export const talepOnayiYolu = (talepId: string): `/satin-alma/talepler?talep=${string}` =>
  `/satin-alma/talepler?talep=${encodeURIComponent(talepId)}&donus=onaylar`;

export function incelemeDurumu(t: { durum: string; onayBekliyor: boolean; gonderGunu: string }, bugun: string, sure: number | null, isGunleri: ReadonlySet<string>):
  IncelemeHali | null {
  if (t.durum === 'taslak') return { durum: 'islemde', bekleyenGun: null, baslangic: null, sure: null };
  if (t.durum !== 'talep_onayda' || !t.onayBekliyor || sure === null || sure <= 0) return null;
  const n = isGunuFarki(t.gonderGunu, bugun, isGunleri);
  return n >= sure ? { durum: 'isleme_alinmadi', bekleyenGun: n, baslangic: t.gonderGunu, sure } : null;
}

export function isGunuFarki(baslangic: string, bugun: string, isGunleri: ReadonlySet<string>): number {
  let n = 0;
  for (const g of isGunleri) if (g > baslangic && g <= bugun) n += 1;
  return n;
}

const ACIK_SIPARIS_ONCESI: readonly TalepDurumu[] = ['taslak', 'talep_onayda', 'teklif_isteniyor', 'degerlendirme', 'onayda'];

export function hatirlatmalar(
  talepler: readonly HatirlatmaTalebi[], ayar: HatirlatmaAyarlari, bugun: string, isGunleri: ReadonlySet<string>,
): HatirlatmaOlayi[] {
  const sonuc: HatirlatmaOlayi[] = [];
  const ekle = (ad: HatirlatmaAdi, t: HatirlatmaTalebi, donem: string, baslik: string, yol: HatirlatmaOlayi['yol'] = '/satin-alma/talepler') => {
    sonuc.push({ tur: `satin-alma.hatirlatma-${ad}`, kaynakKimlik: `${t.talepId}:${donem}`, talepId: t.talepId, baslik: `${t.no}: ${baslik}`, yol });
  };
  const bekledi = (t: HatirlatmaTalebi, n: number | null) => n !== null && isGunuFarki(t.durumGunu, bugun, isGunleri) >= n;
  for (const t of talepler) {
    const n = ayar['ihtiyac-yaklasiyor'];
    if (n !== null && ACIK_SIPARIS_ONCESI.includes(t.durum) && t.ihtiyacTarihi !== null) {
      const kalan = gunFarki(bugun, t.ihtiyacTarihi);
      if (kalan <= n) ekle('ihtiyac-yaklasiyor', t, t.ihtiyacTarihi, kalan < 0 ? `ihtiyaç tarihi ${-kalan} gün geçti, sipariş yok` : `ihtiyaç tarihine ${kalan} gün kaldı, sipariş yok`);
    }
    // 4665: yalnız onay bekleyen talep, süre (iş günü) son onaya gönderimden dolunca onaycılara "N iş günüdür talep onayı bekliyor".
    // Dönem son gönderim anıdır: yeniden gönderilen talep yeni hatırlatma alır. Onaylanmış talepte teklif ne kadar geç istenirse
    // istensin "işleme alınmadı" ya da "teklif istenmedi" hatırlatması yoktur.
    const st = ayar['taslak-bekliyor'];
    if (t.durum === 'talep_onayda' && t.talepOnayiBekliyor && st !== null) {
      const g = t.sonGonderim ?? { an: t.durumAni, gun: t.durumGunu };
      const n = isGunuFarki(g.gun, bugun, isGunleri);
      if (n >= st) {
        sonuc.push({ tur: t.planlamaBekliyor ? 'satin-alma.hatirlatma-planlama-onayi' : 'satin-alma.hatirlatma-taslak-bekliyor', kaynakKimlik: `${t.talepId}:${g.an}`, talepId: t.talepId,
          baslik: `${t.no}: ${n} iş günüdür ${t.planlamaBekliyor ? '1. onay (planlama)' : '2. onay'} bekliyor`, yol: talepOnayiYolu(t.talepId), onaycilara: t.planlamaBekliyor ? 'planlama' : 'onay' });
      }
    }
    if (t.durum === 'teklif_isteniyor' || t.durum === 'degerlendirme') {
      const ni = ayar['teklif-cevapsiz'];
      if (ni !== null) {
        for (const r of t.istekler) {
          if (!r.teklifVar && isGunuFarki(r.gonderim, bugun, isGunleri) >= ni) ekle('teklif-cevapsiz', t, `${r.firmaId}:${r.gonderim}`, `${r.tedarikci} teklif vermedi`);
        }
      }
      const ng = ayar['teklif-gecerlilik'];
      if (ng !== null && !t.kararVar) {
        for (const q of t.teklifler) {
          if (q.gecerlilik === null) continue;
          const kalan = gunFarki(bugun, q.gecerlilik);
          if (kalan <= ng) ekle('teklif-gecerlilik', t, `${q.teklifId}:${q.gecerlilik}`, kalan < 0 ? `${q.tedarikci} teklifinin geçerliliği bitti, karar yok` : `${q.tedarikci} teklifinin geçerliliğine ${kalan} gün kaldı, karar yok`);
        }
      }
    }
    if (t.durum === 'degerlendirme' && bekledi(t, ayar['degerlendirme-bekliyor'])) ekle('degerlendirme-bekliyor', t, t.durumAni, 'değerlendirmede bekliyor');
    if (t.durum === 'onayda' && !t.kararOnayli && bekledi(t, ayar['onay-bekliyor'])) ekle('onay-bekliyor', t, t.durumAni, 'onay bekliyor', '/satin-alma/onaylar');
    const ns = ayar['siparis-bekliyor'];
    if (ns !== null && t.durum === 'onayda' && t.kararOnayli && t.sonOnay !== null) {
      const kilitKalan = t.kurKilidiBitisi === null ? null : gunFarki(bugun, t.kurKilidiBitisi);
      if (gunFarki(t.sonOnay.gun, bugun) >= ns || (kilitKalan !== null && kilitKalan <= KUR_KILIDI_UYARI_GUNU)) {
        ekle('siparis-bekliyor', t, t.sonOnay.id, kilitKalan !== null && kilitKalan <= KUR_KILIDI_UYARI_GUNU
          ? `onaylandı, sipariş verilmedi; kur kilidi ${kilitKalan < 0 ? 'bitti' : `${kilitKalan} gün sonra bitiyor`}` : 'onaylandı, sipariş verilmedi');
      }
    }
    if (t.durum !== 'siparis_verildi') continue;
    for (const p of t.siparisler) {
      if (p.beklenenTeslim === null) continue;
      const kalan = gunFarki(bugun, p.beklenenTeslim);
      const ad = p.siparisNo ?? 'sipariş';
      const donem = `${p.teklifId}:${p.beklenenTeslim}`;
      const ny = ayar['teslim-yaklasiyor'];
      if (ny !== null && kalan >= 0 && kalan <= ny) ekle('teslim-yaklasiyor', t, donem, kalan === 0 ? `${ad} bugün teslim bekleniyor` : `${ad} teslimine ${kalan} gün kaldı`);
      // 0 gecikmenin ilk günüdür: gecikme en az bir gündür.
      const gecikme = -kalan;
      for (const adi of ['teslim-gecikti', 'teslim-gecikti-yonetici'] as const) {
        const ng = ayar[adi];
        if (ng !== null && gecikme > 0 && gecikme >= ng) ekle(adi, t, donem, `${ad} teslimi ${gecikme} gün gecikti`);
      }
    }
  }
  return sonuc;
}

export const hatirlatmaAnahtari = (o: Pick<HatirlatmaOlayi, 'tur' | 'kaynakKimlik'>): string => `${o.tur}:${o.kaynakKimlik}`;

// Açılacaklar: istenen ama tabloda hiç olmayanlar (kapanmış anahtar yeniden açılmaz). Kapanacaklar: açık ama artık istenmeyenler.
export function hatirlatmaFarki(
  istenen: readonly HatirlatmaOlayi[], kayitli: ReadonlySet<string>, acik: readonly { anahtar: string; tur: string }[],
): { acilacak: HatirlatmaOlayi[]; kapanacak: { anahtar: string; tur: string; kaynakKimlik: string }[] } {
  const istenenler = new Map(istenen.map((o) => [hatirlatmaAnahtari(o), o]));
  return {
    acilacak: [...istenenler].filter(([a]) => !kayitli.has(a)).map(([, o]) => o),
    kapanacak: acik.filter((r) => !istenenler.has(r.anahtar)).map((r) => ({ ...r, kaynakKimlik: r.anahtar.slice(r.tur.length + 1) })),
  };
}

// 2432 V1 geçici karşılığı (2452 vardiya takvimi gelene kadar): Pazartesi-Cuma, resmî tatiller hariç.
export function haftaIciGunleri(baslangic: string, bitis: string, tatiller: ReadonlySet<string>): Set<string> {
  const gunler = new Set<string>();
  for (let g = gunSayisi(baslangic); g <= gunSayisi(bitis); g += 1) {
    const d = new Date(g * GUN_MS);
    const gun = d.toISOString().slice(0, 10);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6 && !tatiller.has(gun)) gunler.add(gun);
  }
  return gunler;
}

// 2414 a, V2 a: birleştirilecek talep taslak ya da teklif isteniyor durumundadır; teklifi, teklif isteği, kararı yoktur, başka birleşmede
// değildir, kendisi birleşik talep değildir ve kalemi vardır. Teklif satırı ve karar kalemi kalem anahtarına bağlı olduğu için taşınamaz.
export function birlestirmeReddi(t: Pick<Talep, 'no' | 'durum' | 'teklifler' | 'teklifIstekleri' | 'karar' | 'kalemler' | 'birlesme' | 'kaynaklar' | 'ayrilma'>): string | null {
  if (t.birlesme != null) return ILETILER.birlesmis(t.birlesme.no);
  if ((t.kaynaklar ?? []).length > 0) return `${t.no} birleşik talep; birleşik talep yeniden birleştirilmez.`;
  // Bölünen parçaların onay basamağı toplamlarına bakar; birleşen parça bu toplamdan çıkardı.
  if (t.ayrilma !== undefined) return `${t.no} bölünmüş talebin parçası; birleştirilemez.`;
  if (t.durum === 'talep_onayda') return ILETILER.birlestirmeTalepOnayinda(t.no);
  if (t.durum !== 'taslak' && t.durum !== 'teklif_isteniyor') return `${t.no} taslak ya da teklif isteniyor durumunda değil; birleştirilemez.`;
  if (t.teklifler.length > 0 || t.teklifIstekleri.length > 0 || t.karar !== null) return `${t.no} talebinin teklifi ya da kararı var; birleştirilemez.`;
  if (t.kalemler.length === 0) return `${t.no} talebinin kalemi yok; birleştirilemez.`;
  return null;
}
export const BIRLESIK_KALEM_SINIRI = 200;

// 2414 a madde 4: birleşik talebin alanları kaynaklardan türetilir. İhtiyaç tarihi en erken, öncelik en yüksek olandır; birim boştur
// (V4 a: harcama kalemin kaynak birimine yazılır). Üretim emri yalnız bütün kaynaklar aynı emre bağlıysa taşınır.
// 2611 a (Veri 2): kaynaklar aynı projeye bağlıdır (hepsi projesiz de olabilir); birleşik talep ortak projeyi taşır.
export function birlesmeProjesiReddi(kaynaklar: readonly Partial<Pick<Talep, 'proje' | 'genelProje'>>[]): string | null {
  if (new Set(kaynaklar.map((t) => t.proje?.id ?? null)).size > 1) return ILETILER.birlesmeProjesi;
  return new Set(kaynaklar.map((t) => t.genelProje === true)).size > 1 ? ILETILER.birlesmeGenelProje : null;
}
// 4543 a: kaynakların hepsi aynı kategorideyse birleşik talep onu alır, değilse kategorisizdir.
export function birlesikTalep(id: string, kaynaklar: readonly (Pick<Talep, 'no' | 'ihtiyacTarihi' | 'oncelik' | 'uretimEmriId'> & Partial<Pick<Talep, 'proje' | 'kategori'>>)[]): TalepYazimi {
  const tarihler = kaynaklar.flatMap((t) => (t.ihtiyacTarihi === null ? [] : [t.ihtiyacTarihi])).sort();
  const oncelik = ONCELIKLER[Math.max(...kaynaklar.map((t) => ONCELIKLER.indexOf(t.oncelik)))]!;
  const emirler = new Set(kaynaklar.map((t) => t.uretimEmriId));
  const baslik = `Birleşik talep: ${kaynaklar.map((t) => t.no).join(', ')}`;
  return {
    id, baslik: baslik.length > 160 ? `${baslik.slice(0, 159)}…` : baslik, birim: null, talepEdenKisiId: null, oncelik,
    ihtiyacTarihi: tarihler[0] ?? null, notlar: '', durum: 'taslak', iptalNedeni: '',
    uretimEmriId: emirler.size === 1 ? [...emirler][0]! : null, projeId: kaynaklar[0]?.proje?.id ?? null, agirliklar: null,
    kategori: new Set(kaynaklar.map((t) => t.kategori ?? null)).size === 1 ? kaynaklar[0]?.kategori ?? null : null,
    kalemler: [], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [],
  };
}

// Ayırma yalnız birleşik talepte ve teklif ve karar yokken (V2 a); verilen her talep bu birleşmenin kaynağıdır.
export function ayirmaReddi(t: Pick<Talep, 'kaynaklar' | 'teklifler' | 'karar'>, talepIdleri: readonly string[] | undefined): string | null {
  const kaynaklar = new Set((t.kaynaklar ?? []).map((x) => x.talepId));
  if (kaynaklar.size === 0) return ILETILER.birlesikDegil;
  if (t.teklifler.length > 0 || t.karar !== null) return ILETILER.ayirmaTeklifli;
  if ((talepIdleri ?? []).some((id) => !kaynaklar.has(id))) return ILETILER.kaynakDegil;
  return null;
}

// 3590 (S7, S8): kalemlerin bir kısmı onaya gidip kalanı ayrılırken ön koşullar. Hepsi seçilirse olağan onaya gönderme kullanılır.
export function parcaliGonderimReddi(t: Pick<Talep, 'id' | 'durum' | 'kalemler' | 'kaynaklar' | 'birlesme' | 'guncellemeGrubu' | 'karar'>,
  kalanKalemIdleri: readonly string[], karar: { mod: string; teklifId: string | null; bolunme: readonly { kalemId: string }[] }, logoyaGitti: boolean): string | null {
  if (t.durum !== 'degerlendirme' && t.durum !== 'teklif_isteniyor') return ILETILER.parcaliDurum;
  const red = ayrilmazlik(t, kalanKalemIdleri, logoyaGitti);
  if (red !== null) return ILETILER[`parcali${red}`];
  const kalan = new Set(kalanKalemIdleri);
  if (karar.bolunme.some((b) => kalan.has(b.kalemId))) return ILETILER.parcaliKararKalemi;
  return null;
}
type AyrilacakTalep = Pick<Talep, 'id' | 'kalemler' | 'kaynaklar' | 'birlesme' | 'guncellemeGrubu' | 'karar'>;
function ayrilmazlik(t: AyrilacakTalep, ayrilan: readonly string[], logoyaGitti: boolean): 'Birlesik' | 'Grup' | 'Logo' | 'Siparis' | 'KalemYok' | 'Hepsi' | null {
  if ((t.kaynaklar ?? []).length > 0 || t.birlesme != null) return 'Birlesik';
  if ((t.guncellemeGrubu ?? []).some((u) => u.id !== t.id && u.durum !== 'iptal')) return 'Grup';
  if (logoyaGitti) return 'Logo';
  if ((t.karar?.siparisler ?? []).length > 0) return 'Siparis';
  const kalemler = new Set(t.kalemler.map((k) => k.id));
  if (ayrilan.some((id) => !kalemler.has(id))) return 'KalemYok';
  return ayrilan.length >= kalemler.size ? 'Hepsi' : null;
}
export function kismiOnayReddi(t: AyrilacakTalep & Pick<Talep, 'durum' | 'onaylar'>, donen: readonly string[], logoyaGitti: boolean): string | null {
  if (t.durum !== 'onayda' || t.karar === null || kararGecerliOnayliMi(t)) return ILETILER.kararOnayiSirasi;
  const red = ayrilmazlik(t, donen, logoyaGitti);
  if (red !== null) return ILETILER[`kismi${red}`];
  const kalan = new Set(donen);
  return t.karar.mod === 'bolunmus' && t.karar.bolunme.every((b) => kalan.has(b.kalemId)) ? ILETILER.kismiHepsi : null;
}
// Parçanın eki kök numaradan sayılır (041-2'den ayrılan 041-3 olur); iptal edilen parçanın eki yeniden kullanılmaz. En çok iki hane:
// köküyle başlayan bağımsız numara (ST-2026 ile ST-2026-041) ek sayılmasın.
export function siradakiEkliNo(kokNo: string, nolar: readonly string[]): string {
  const ekler = nolar.flatMap((no) => (no.startsWith(`${kokNo}-`) && /^\d{1,2}$/.test(no.slice(kokNo.length + 1)) ? [Number(no.slice(kokNo.length + 1))] : []));
  return `${kokNo}-${String(Math.max(1, ...ekler) + 1)}`;
}

// Birleşik talepte kaynaktan gelen kalem genel kayıtla silinmez; ayırmayla kaynağına döner.
export function kaynakKalemiReddi(eski: Pick<Talep, 'kaynaklar'>, yeniKalemler: readonly { id: string }[]): string | null {
  const kalan = new Set(yeniKalemler.map((k) => k.id));
  return (eski.kaynaklar ?? []).some((x) => x.kalemIdleri.some((id) => !kalan.has(id))) ? ILETILER.kaynakKalemiSilinmez : null;
}

// 4507 (madde 1): talebin projesi kendi seçtiği proje, yoksa emrinin projesi; ikisi de yoksa null.
export function talepProjesi<P>(t: { projeId?: number | null; uretimEmriId: number | null }, projeler: ReadonlyMap<number, P>, emirProjeleri: ReadonlyMap<number, number>): P | null {
  const id = t.projeId ?? (t.uretimEmriId === null ? undefined : emirProjeleri.get(t.uretimEmriId));
  return id === undefined ? null : projeler.get(id) ?? null;
}

// 2611 a: proje yalnız emre bağlı olmayan talepte seçilir; yeni seçilen proje aktiftir (değişmeyen eski proje durumu değişse de kalır).
export function projeReddi(t: Pick<TalepYazimi, 'projeId' | 'uretimEmriId'>, eskiProjeId: number | null, projeAktif: boolean): string | null {
  if (t.projeId == null) return null;
  if (t.uretimEmriId !== null) return ILETILER.projeEmirli;
  if (t.projeId !== eskiProjeId && !projeAktif) return ILETILER.projeAktifDegil;
  return null;
}
export const projeHareketi = (eski: string | null, yeni: string | null): string => `Proje: ${eski ?? 'yok'} -> ${yeni ?? 'yok'}`;
export const emirHareketi = (eski: string | null, yeni: string | null): string => `Üretim emri: ${eski ?? 'yok'} -> ${yeni ?? 'yok'}`;

// 2637 a, 2638, 2611 a: sipariş satırının maliyet yolu; her satır tek yoldadır, hiçbiri iki kez sayılmaz ya da kaybolmaz. Sıra:
// fason (iş emrine, isEmriFasonTutarlari), stok (stoğa girer, sarfla emre), emir (kalemin emri, 2624 KALEM_EMRI; Maliyet C1: yalnız
// emrin projesi varsa), proje (talebin projesi), genel gider (kalan hizmet ve kartsız satır). Kartı bulunamayan satırın yolu bilinmiyor:
// stok varsayılmaz (Maliyet, Mimar N2).
export type SatirYolu = 'fason' | 'bilinmiyor' | 'stok' | 'emir' | 'proje' | 'genel_gider';
export interface YolGirdisi { fason: boolean; kartTuru: string | null; kartBulunamadi?: boolean; emirId: number | null; emirProjeli: boolean; projeId: number | null }
export function satirYolu(r: YolGirdisi): SatirYolu {
  if (r.fason) return 'fason';
  if (r.kartBulunamadi === true) return 'bilinmiyor';
  if (r.kartTuru !== null && r.kartTuru !== 'hizmet') return 'stok';
  if (r.emirId !== null && r.emirProjeli) return 'emir';
  if (r.projeId !== null) return 'proje';
  return 'genel_gider';
}

// Bir siparişin dağılımı. Emir ve proje yolunda değer gerçekleşen değerdir: hizmet teslim oranıyla (gerceklesenPay), kartsız satır teslim
// kaydı olamadığı için sipariş tutarıyla (2611 varsayım 7). Masraf satırın sipariş malı payı kadardır ve o hedefte değer varsa girer
// (2611 N2); başkasına ödenen masraf da o hedefin maliyetidir. Genel gider oranı (genelGiderOrani) Finans'ın belge tutarıyla çarptığı
// orandır, tedarikçinin belgesinde başkasına ödenen yoktur. Mal 0 ise oran tanımsızdır: null (Veri 1); yolu
// bilinmeyen satır varsa oran bilinemez: null. Stok yolunun masraf payı hiçbir hedefe verilmez (Maliyet N4, ayrı iş).
export interface DagilimSatiri extends YolGirdisi { mal: number; miktar: number; teslim: number }
export interface SiparisDagilimi { hedefler: { yol: 'emir' | 'proje'; hedefId: number; deger: number }[]; genelGiderOrani: number | null }
export function siparisDagilimi(satirlar: readonly DagilimSatiri[], masraf: number, baskaMasraf = 0): SiparisDagilimi {
  const teslimVar = satirlar.some((x) => x.teslim > 0);
  const tumMal = satirlar.reduce((t, x) => t + x.mal, 0);
  const hedefler = new Map<string, { yol: 'emir' | 'proje'; hedefId: number; deger: number; pay: number }>();
  for (const x of satirlar) {
    const yol = satirYolu(x);
    if (yol !== 'emir' && yol !== 'proje') continue;
    const hedefId = yol === 'emir' ? x.emirId! : x.projeId!;
    const a = `${yol}/${hedefId}`;
    const h = hedefler.get(a) ?? { yol, hedefId, deger: 0, pay: 0 };
    h.deger += x.kartTuru === null ? x.mal : gerceklesenPay(x.mal, 0, x.miktar > 0 ? x.teslim / x.miktar : 0, teslimVar);
    h.pay += tumMal > 0 ? (masraf + baskaMasraf) * x.mal / tumMal : 0;
    hedefler.set(a, h);
  }
  return {
    hedefler: [...hedefler.values()].filter((h) => h.deger > 0).map((h) => ({ yol: h.yol, hedefId: h.hedefId, deger: h.deger + h.pay })),
    genelGiderOrani: genelGiderOrani(satirlar, masraf, new Set()),
  };
}

// 2637 a, 2600 3/3 b: siparişin (ya da belgede eşlenmemiş kısmının, 2642 b Maliyet C1) genel gidere giren oranı. Finans oranı belge
// tutarıyla (mal + masraf varsayılır) çarpar. Pay: eşlenmemiş genel yol malı + masrafın genel ve fason yolundaki mal payı; fason malın
// kendisi emre gider (isEmriFasonTutarlari), masrafı emre yazılmadığı için genel gidere girer. Payda: eşlenmemiş mal + masraf. Masraf
// payı siparişin bütün malına oranlanır. Bütün malı 0, yolu bilinmeyen satırı olan ya da paydası 0 olan sipariş: null.
export function genelGiderOrani(satirlar: readonly DagilimSatiri[], masraf: number, eslenen: ReadonlySet<number>): number | null {
  const yollar = satirlar.map(satirYolu);
  const tumMal = satirlar.reduce((t, x) => t + x.mal, 0);
  if (tumMal <= 0 || yollar.includes('bilinmiyor')) return null;
  const masrafli = satirlar.reduce((t, x, i) => t + (yollar[i] === 'genel_gider' || yollar[i] === 'fason' ? x.mal : 0), 0);
  const kalan = satirlar.filter((_, i) => !eslenen.has(i));
  const kalanMal = kalan.reduce((t, x) => t + x.mal, 0);
  const kalanGenel = satirlar.reduce((t, x, i) => t + (!eslenen.has(i) && yollar[i] === 'genel_gider' ? x.mal : 0), 0);
  const payda = kalanMal + masraf;
  if (payda <= 0) return null;
  return Math.round((kalanGenel + masraf * masrafli / tumMal) / payda * 1e6) / 1e6;
}

// 2642 b, 2646 a: belgenin genel gidere giren oranı. B belgenin KDV hariç tutarı, E sayılan eşlemelerin toplamı, G genel gider yolundaki
// eşlenen tutar, S siparişin eşlenmemiş kısmının oranı (genelGiderOrani, eşlenen satırlar dışarıda; Maliyet C1: kalan çoğunlukla masraftır,
// siparişin bütün oranıyla çarpılırsa fason masrafı kaybolur). Eşleme belgenin güncel siparişinde değilse (yol null, bayat) sayılmaz (Veri 1).
// Sayılan eşleme yoksa S; varsa (G + (B - E) x S) / B. E > B, yolu bilinmeyen eşlenmiş satır ya da kalan varken S null ise oran null.
// Tutarlar kuruşla toplanır (iki ondalık), kayan nokta birikmez.
export type EslemeDurumu = 'yok' | 'kismi' | 'tam';
export interface BelgeOranGirdisi { belgeTutari: string; kalanOrani: number | null; eslemeler: readonly { tutar: string; yol: SatirYolu | null }[] }
export function belgeGenelGiderOrani(g: BelgeOranGirdisi): { oran: number | null; esleme: EslemeDurumu } {
  const kurus = (x: string): number => Math.round(Number(x) * 100);
  const sayilan = g.eslemeler.filter((x) => x.yol !== null);
  if (sayilan.length === 0) return { oran: g.kalanOrani, esleme: 'yok' };
  const b = kurus(g.belgeTutari);
  const e = sayilan.reduce((t, x) => t + kurus(x.tutar), 0);
  const kalan = b - e;
  const esleme: EslemeDurumu = kalan > 0 ? 'kismi' : 'tam';
  if (b <= 0 || kalan < 0 || sayilan.some((x) => x.yol === 'bilinmiyor') || (kalan > 0 && g.kalanOrani === null)) return { oran: null, esleme };
  const genel = sayilan.filter((x) => x.yol === 'genel_gider').reduce((t, x) => t + kurus(x.tutar), 0);
  return { oran: Math.round((genel + kalan * (g.kalanOrani ?? 0)) / b * 1e6) / 1e6, esleme };
}

// 2642 b: eşleme sürümü; kayıt silinmez, kaldırma bir kez yazılır, bu yüzden yalnız artar (Mimar notu).
export const eslemeSurumu = (l: readonly { kaldirilma: string | null }[]): number => l.length + l.filter((x) => x.kaldirilma !== null).length;

// 2642 b: kaydedilecek tam listenin denetimi (sunucu). Satır belgenin siparişinde olmalı, tekrar etmemeli, tutar pozitif ve iki ondalık;
// toplam belge tutarını aşamaz. Hata iletisi ya da null.
export function eslemeListesiHatasi(liste: readonly { siparisSatiriId: number; tutar: string }[], siparisSatirlari: ReadonlySet<number>, belgeTutari: string): string | null {
  if (new Set(liste.map((x) => x.siparisSatiriId)).size !== liste.length) return ILETILER.eslemeTekrar;
  if (liste.some((x) => !siparisSatirlari.has(x.siparisSatiriId))) return ILETILER.eslemeBaskaSiparis;
  if (liste.some((x) => !/^\d+(\.\d{1,2})?$/.test(x.tutar) || Number(x.tutar) <= 0)) return ILETILER.eslemeTutar;
  const toplam = liste.reduce((t, x) => t + Math.round(Number(x.tutar) * 100), 0);
  return toplam > Math.round(Number(belgeTutari) * 100) ? ILETILER.eslemeAsim : null;
}

// 3257 a: fason iş emrinin açık siparişlerindeki teslim tarihi; adım birden çok siparişle gittiyse en geç dönüş esastır (numara o siparişindir).
// Tarihsiz sipariş ve talep aşamasındaki kalem sayılmaz (sıra termin gününe, tahmine ya da varsayılana kalır).
// 3355: firmaId siparişin firmasıdır (plan, rotada firması olmayan fason adımı ona yerleştirir); bilinmiyorsa null.
export interface FasonSiparisTarihi { tarih: string; siparisNo: string | null; firmaId: number | null }
export function fasonSiparisTarihiSec(l: readonly { isEmriId: number | null; asama: string; termin: string | null; siparisNo: string | null; firmaId?: number | null }[]): Map<number, FasonSiparisTarihi> {
  const m = new Map<number, FasonSiparisTarihi>();
  for (const x of l) {
    if (x.isEmriId === null || x.asama !== 'siparis' || x.termin === null) continue;
    const eski = m.get(x.isEmriId);
    if (eski === undefined || x.termin > eski.tarih) m.set(x.isEmriId, { tarih: x.termin, siparisNo: x.siparisNo, firmaId: x.firmaId ?? null });
  }
  return m;
}

// 2893 D2: talep kaleminin tedarik aşaması. Siparişi yoksa talep aşamasındadır (taslaktan onaya kadar); sipariş satırı açıksa ve net
// teslim sipariş miktarına ulaşmadıysa sipariş bekleniyordur. Teslim alınan, tamamı gelen ya da kapatılan sipariş beklenmez (null).
export type TedarikAsamasi = 'talep' | 'siparis';
export function tedarikAsamasi(s: { talepDurumu: string; miktar: string | null; teslim: string; kapali: boolean }): TedarikAsamasi | null {
  if (s.talepDurumu === 'teslim_alindi' || s.talepDurumu === 'iptal') return null;
  if (s.miktar === null) return s.talepDurumu === 'siparis_verildi' ? null : 'talep';
  if (s.kapali || Number(s.teslim) >= Number(s.miktar)) return null;
  return 'siparis';
}

// 3175: emrin malzemesinin satın alma durumu, emrin ihtiyaç tablosu için. Malzeme başına tek satır, en ileri aşama: açık sipariş, yoksa açık
// talep, yoksa ön talep (plan ihtiyacı bu emri anıyor). Birden çok sipariş varsa en erken termini olan; tarihsiz en sonda. Öteki açık
// talep ve siparişler aynı sırayla `digerleri`nde; yoksa alan gelmez. Saf.
export type EmirSatinAlmaAsamasi = 'musteriden' | 'on_talep' | 'talep' | 'siparis';
export interface EmirSatinAlmaDurumu { malzemeNo: number; asama: EmirSatinAlmaAsamasi; no: string | null; talepDurumu: GorunenTalepDurumu | null; termin: string | null; digerleri?: Omit<EmirSatinAlmaDurumu, 'malzemeNo' | 'digerleri'>[] }
export function emirSatinAlmaDurumlari(
  kalemler: readonly { malzemeNo: number | null; talepNo: string; talepDurumu: string; siparisNo: string | null; beklenenTeslim: string | null; miktar: string | null; teslim: string; kapali: boolean }[],
  onTalepMalzemeleri: readonly number[],
  musteridenBeklenen: readonly number[] = [],
): Map<number, EmirSatinAlmaDurumu> {
  const sonuc = new Map<number, EmirSatinAlmaDurumu>();
  const sira = (d: EmirSatinAlmaDurumu): number => (d.asama === 'siparis' ? 2 : d.asama === 'talep' ? 1 : 0);
  const karsilastir = (a: EmirSatinAlmaDurumu, b: EmirSatinAlmaDurumu): number => {
    if (sira(a) !== sira(b)) return sira(b) - sira(a);
    if (a.termin === b.termin) return 0;
    if (a.termin === null || b.termin === null) return a.termin === null ? 1 : -1;
    return a.termin < b.termin ? -1 : 1;
  };
  const acik = new Map<number, EmirSatinAlmaDurumu[]>();
  for (const k of kalemler) {
    if (k.malzemeNo === null) continue;
    const asama = tedarikAsamasi(k);
    if (asama === null) continue;
    const d: EmirSatinAlmaDurumu = asama === 'siparis'
      ? { malzemeNo: k.malzemeNo, asama, no: k.siparisNo, talepDurumu: null, termin: k.beklenenTeslim }
      : { malzemeNo: k.malzemeNo, asama, no: k.talepNo, talepDurumu: k.talepDurumu as GorunenTalepDurumu, termin: null };
    acik.set(k.malzemeNo, [...(acik.get(k.malzemeNo) ?? []), d]);
  }
  for (const [malzemeNo, durumlar] of acik) {
    const sirali = durumlar.sort(karsilastir);
    // Aynı belgenin aynı malzemeli iki kalemi tek numaradır.
    const [ilk, ...kalan] = sirali.filter((d, i) => sirali.findIndex((x) => x.asama === d.asama && x.no === d.no) === i);
    if (ilk === undefined) continue;
    const digerleri = kalan.map(({ asama, no, talepDurumu, termin }) => ({ asama, no, talepDurumu, termin }));
    sonuc.set(malzemeNo, digerleri.length > 0 ? { ...ilk, digerleri } : ilk);
  }
  for (const [asama, nolar] of [['on_talep', onTalepMalzemeleri], ['musteriden', musteridenBeklenen]] as const) {
    for (const no of nolar) if (!sonuc.has(no)) sonuc.set(no, { malzemeNo: no, asama, no: null, talepDurumu: null, termin: null });
  }
  return sonuc;
}

// 3256-2: onaylanmış ama siparişi verilmemiş talep kaleminin plana beklenen gelişi. Sipariş henüz verilmediği için tedarik süresi en erken
// bugün başlar: geliş bugün + kararın teklifindeki termin günüdür. Termin günü yoksa geliş boştur; plan terminsiz sipariş gibi tahmin eder
// (Satın Alma tedarik termini, yoksa malzemenin tedarik günü). İhtiyaç tarihi geliş sayılmaz: malzemeyi o gün gelmiş gibi göstermek iyimserdir.
export function onayliTalepGelisi(bugun: string, terminGun: number | null): string | null {
  if (terminGun === null || !Number.isInteger(terminGun) || terminGun < 0) return null;
  return new Date(Date.parse(`${bugun}T00:00:00Z`) + terminGun * GUN_MS).toISOString().slice(0, 10);
}

// 3437 a (dilim 2): talep kaleminin kabul sınırı. Kartın zarfı (3437-1 motoru) talep edenin daraltmasıyla kesişir; daraltma yalnız daraltır:
// liste zarfın muadilleriyle kesişir, pay zarfınkinden büyük olamaz, "yalnız aynı" zarfı kapatır. Şartlı kabul, şartlı muadili talep edenin
// baştan onayıdır (satın almada ayrıca sorulmaz). Sınır yoksa (null) zarfın kendisi.
// 3593: alternatifKartlari kalemde işaretli alternatif kartlarıdır (işaretlendiği hâliyle; boş liste işaretsiz).
export interface KalemKabulu { malzemeNo: number; kabul: KabulSiniri | null; alternatifKartlari: KalemAlternatifKarti[] }
export const VARSAYILAN_KABUL: KabulSiniri = { yalnizAyni: false, sartliKabul: false, kaliteler: null, durumlar: null, payMm: null };
const varsayilanMi = (k: KabulSiniri): boolean =>
  !k.yalnizAyni && !k.sartliKabul && k.kaliteler === null && k.durumlar === null && k.payMm === null;
// Yazılacak hâl: varsayılan sınır null saklanmaz (boş sütunlar), yalnız aynıda öteki alanlar boşalır; listeler tekrarsız ve sıralı.
export function kabulYazimi(k: KabulSiniri | null): KabulSiniri | null {
  if (k === null || varsayilanMi(k)) return null;
  if (k.yalnizAyni) return { ...VARSAYILAN_KABUL, yalnizAyni: true };
  const tek = (l: readonly string[] | null) => (l === null ? null : [...new Set(l)].sort());
  return { yalnizAyni: false, sartliKabul: k.sartliKabul, kaliteler: tek(k.kaliteler), durumlar: tek(k.durumlar), payMm: k.payMm };
}
const enBuyukPay = (z: AlternatifZarfi): number => Math.max(0, ...z.olcu.map((o) => o.enCok - o.istenen));
export function kabulReddi(zarf: AlternatifZarfi | null, k: KabulSiniri | null): string | null {
  const y = kabulYazimi(k);
  if (y === null || y.yalnizAyni) return null;
  if (zarf === null) return ILETILER.kabulZarfsiz;
  if (zarf.kapali) return ILETILER.kabulKapali;
  const disi = (l: readonly string[] | null, s: readonly { deger: string }[]) => (l ?? []).filter((d) => !s.some((x) => x.deger === d));
  const k1 = disi(y.kaliteler, zarf.kalite.acik ? zarf.kalite.secenekler : []);
  if (k1.length > 0) return ILETILER.kabulDisi('Kalite', k1);
  const d1 = disi(y.durumlar, zarf.durum.acik ? zarf.durum.secenekler : []);
  if (d1.length > 0) return ILETILER.kabulDisi('Durum', d1);
  if (y.payMm !== null && zarf.olcu.length === 0) return ILETILER.kabulPaysiz;
  if (y.payMm !== null && y.payMm > enBuyukPay(zarf) + 1e-6) return ILETILER.kabulPayGenis(enBuyukPay(zarf));
  return null;
}
// Daraltılmış zarf: satın alma ve stok kontrol bu zarfla değerlendirir (3437-3, 3437-4).
export function kabulZarfi(zarf: AlternatifZarfi, k: KabulSiniri | null): AlternatifZarfi {
  const y = kabulYazimi(k);
  if (y === null) return zarf;
  if (y.yalnizAyni) return { ...zarf, kapali: true, gerekce: ILETILER.kabulYalnizAyniGerekce, kapaliKaynak: null };
  const suz = <T extends { deger: string }>(s: readonly T[], l: readonly string[] | null) => (l === null ? [...s] : s.filter((x) => l.includes(x.deger)));
  return {
    ...zarf,
    sartliAcik: zarf.sartliAcik || y.sartliKabul,
    kalite: { ...zarf.kalite, secenekler: suz(zarf.kalite.secenekler, y.kaliteler) },
    durum: { ...zarf.durum, secenekler: suz(zarf.durum.secenekler, y.durumlar) },
    olcu: y.payMm === null ? zarf.olcu : zarf.olcu.map((o) => ({ ...o, enCok: Math.min(o.enCok, Math.round((o.istenen + y.payMm!) * 1000) / 1000) })),
  };
}

// kayıtlı şablon sözleşmeye uymuyorsa (elle bozulmuş satır) boş başlıklı form basılmaz, hazır başlıkla açılır.
const BOS_ISTEK_FORMU: TeklifIstekFormuIcerigi = { baslik: 'TEKLİF TALEP FORMU', giris: TEKLIF_TALEBI_REFERANSI.giris, istenenler: [], kapanis: '', imza1: '', imza2: '', alt: '' };
// 4537: ilk şablonun değişmemiş metinleri ve boş gizlilik, uyarı, genel şartlar referans formdaki karşılığıyla okunur (kayıt değişmez).
export function istekFormuIcerigi(ham: unknown): TeklifIstekFormuIcerigi {
  const c = teklifIstekFormuIcerigi.safeParse(ham);
  return istekFormunuReferansaUyarla(c.success ? c.data : BOS_ISTEK_FORMU);
}
// 4454 D3: onay formunun bandı; doküman no ve revizyon onay formunun, gizlilik ve alt bilgi uyarısı Sipariş Emri'nin. Boş alan boş kalır.
export function onayFormuBandi(i: TeklifIstekFormuIcerigi): OnayFormuBandi {
  const se = i.siparisEmri, of = i.onayFormu;
  return { dokNo: of?.dokNo ?? '', revTarihi: of?.revTarihi ?? '', revNo: of?.revNo ?? '', gizlilik: se?.gizlilik ?? '', uyari: se?.uyari ?? '' };
}

// 4217-2 D2: sipariş grubu. Gruplanacak siparişler aynı tedarikçinin, aynı para birimi ve projesindedir (hepsi projesiz de olabilir); hiçbiri
// Logo'ya hiç gönderilmemiş (kayıt numarası yok ve gönderim hiç denenmemiş: yalnız `bekliyor` serbesttir, gruptaki sipariş kuyruktan çıkar), teslim almamış, iptal ya da kapalı değil ve başka grupta değildir.
export const SIPARIS_GRUBU_ILETILERI = {
  yok: 'Seçilen siparişlerden biri bulunamadı.',
  azCok: (en: number, cok: number) => `Grup için ${String(en)} ile ${String(cok)} arasında sipariş seçilir.`,
  grupta: (no: string) => `${no} siparişi zaten bir grupta; önce o gruptan ayrılmalı.`,
  logoIzi: (no: string) => `${no} siparişinin Logo gönderimi başlamış; gruplanamaz.`,
  kurIskonto: 'Siparişlerin kuru ve iskontosu aynı olmalı: grup Logo\'ya tek fiş olarak gider.',
  denendi: (no: string) => `${no} siparişinin Logo gönderimi denenmiş (Logo'da açılmış olabilir); gruplanamaz.`,
  logoda: (no: string) => `${no} siparişi Logo'ya gönderilmiş; gruplanamaz.`,
  teslimli: (no: string) => `${no} siparişinde teslim alınmış mal var; gruplanamaz.`,
  kapali: (no: string) => `${no} siparişi iptal edilmiş ya da kapatılmış; gruplanamaz.`,
  tedarikci: 'Siparişler aynı tedarikçinin olmalı.',
  paraBirimi: 'Siparişler aynı para biriminde olmalı.',
  proje: 'Siparişler aynı projenin olmalı (ya da hiçbiri projeye bağlı olmamalı).',
  grupYok: 'Sipariş grubu bulunamadı.',
  grupIptal: 'Bu grup zaten ayrılmış.',
  logoGrubu: 'Logo\'ya gönderilmiş grup buradan ayrılamaz; Logo iptal akışıyla kaldırılır.',
  numaraVar: 'Bu grup kimliği ya da numarası zaten kullanılıyor.',
  uyeBaslik: (no: string, grupNo: string) => `${no} siparişi ${grupNo} grubunda; tedarikçi, para birimi, kur ve iskonto grup ayrılmadan değişmez.`,
  uyeLogoda: (no: string, grupNo: string) => `${no} siparişi ${grupNo} grubuyla Logo'ya gönderildi; düzenleme, kapatma ve bekletme grup düzeyinde yapılır (henüz yok).`,
  ayirmaSuruyor: (grupNo: string) => `${grupNo} grubunun ayrılması sürüyor: Logo fişinin iptali bekleniyor.`,
  ayirmaTeslim: (grupNo: string) => `${grupNo} grubundaki siparişlere teslim alınmış; Logo'daki grup ayrılamaz (siparişler tek başına giderse teslim alınan mal Logo'da ikinci kez açık kalır).`,
  ayirmaGeriAlinamaz: 'Ayırma yalnız Logo iptali reddettiyse geri alınır.',
  uyeAyriliyor: (no: string, grupNo: string) => `${no} siparişinin grubu ${grupNo} ayrılıyor (Logo fişi iptal ediliyor); teslim iptal sonucundan sonra alınır.`,
  ayrilanTeslimli: (no: string, grupNo: string) => `${no} siparişi ${grupNo} grubundan ayrıldı; teslim alınmış mal olduğu için Logo'ya kendiliğinden gönderilmedi, Logo'da kontrol edilmeli.`,
  uyeDegismez: (no: string, grupNo: string) => `${no} siparişi ${grupNo} grubunda; talep iptal edilmeden ya da sipariş kaldırılmadan önce grup ayrılmalı.`,
} as const;

/** 4217 D4: faturanın satır eşlemesi sayılır mı. Satırın siparişi belgenin siparişi ya da o siparişin AÇIK grubundaki bir üyedir. Anahtar
 *  `talepId:teklifId`; `grupUyeleri` açık grup yoksa boştur. Eşleme oranı, okuma ve kayıt bu tek tanımı kullanır. */
export function eslemeSayilirMi(satirSiparisi: string, belgeSiparisi: string, grupUyeleri: ReadonlySet<string>): boolean {
  return satirSiparisi === belgeSiparisi || grupUyeleri.has(satirSiparisi);
}
export interface SiparisGrubuAdayi {
  no: string | null; siparisNo: string; grupId: string | null; firmaId: number | null; paraBirimi: string; projeId: number | null; talepDurumu: string;
  logoKayitNo: string | null; logoDurumu: string | null; logoDenendi: boolean; kapatildi: boolean; teslimVar: boolean;
  // 4217 D2b: başlıkta tek değer giden alanlar ve Logo giden izi (niyet ya da deneme; gönderim başlamış demektir).
  kur: string | null; iskontoYuzdesi: string; logoIzi: boolean;
}
const adayAdi = (a: Pick<SiparisGrubuAdayi, 'no' | 'siparisNo'>): string => a.no ?? (a.siparisNo === '' ? 'Sipariş' : a.siparisNo);
/** Seçilen siparişler grup kurabilir mi: null evet, değilse ilk bulunan neden. `istenen` seçilen sayıdır (okunamayan sipariş "yok" sayılır).
 *  4217 D2b: grup Logo'ya tek fiş gider; Logo gönderimi açıkken de kurulur, ama gönderimi başlamış (giden izi olan) sipariş gruplanmaz. */
export function siparisGrubuReddi(adaylar: readonly SiparisGrubuAdayi[], istenen: number): string | null {
  if (istenen < SIPARIS_GRUBU_EN_AZ || istenen > SIPARIS_GRUBU_EN_COK) return SIPARIS_GRUBU_ILETILERI.azCok(SIPARIS_GRUBU_EN_AZ, SIPARIS_GRUBU_EN_COK);
  if (adaylar.length !== istenen) return SIPARIS_GRUBU_ILETILERI.yok;
  for (const a of adaylar) {
    if (a.grupId !== null) return SIPARIS_GRUBU_ILETILERI.grupta(adayAdi(a));
    if (a.logoKayitNo !== null || a.logoDurumu === 'gonderildi') return SIPARIS_GRUBU_ILETILERI.logoda(adayAdi(a));
    if (a.logoDenendi || a.logoDurumu === 'hata') return SIPARIS_GRUBU_ILETILERI.denendi(adayAdi(a));
    if (a.logoIzi) return SIPARIS_GRUBU_ILETILERI.logoIzi(adayAdi(a));
    if (a.teslimVar) return SIPARIS_GRUBU_ILETILERI.teslimli(adayAdi(a));
    if (a.talepDurumu === 'iptal' || a.kapatildi) return SIPARIS_GRUBU_ILETILERI.kapali(adayAdi(a));
  }
  const ilk = adaylar[0]!;
  if (ilk.firmaId === null || adaylar.some((a) => a.firmaId !== ilk.firmaId)) return SIPARIS_GRUBU_ILETILERI.tedarikci;
  if (adaylar.some((a) => a.paraBirimi !== ilk.paraBirimi)) return SIPARIS_GRUBU_ILETILERI.paraBirimi;
  if (adaylar.some((a) => a.projeId !== ilk.projeId)) return SIPARIS_GRUBU_ILETILERI.proje;
  if (adaylar.some((a) => !ondalikEsit(a.kur, ilk.kur) || !ondalikEsit(a.iskontoYuzdesi, ilk.iskontoYuzdesi))) return SIPARIS_GRUBU_ILETILERI.kurIskonto;
  return null;
}
const ondalikEsit = (a: string | null, b: string | null): boolean => (a === null || b === null ? a === b : Number(a) === Number(b));
/** 4217 D2b: grubun tek fişinin başlık alanları üyelerde aynı mı (kur, iskonto); gönderimde savunma olarak yeniden bakılır. */
export function grupBaslikFarki(uyeler: readonly { kur: string | null; iskontoYuzdesi: string }[]): boolean {
  const ilk = uyeler[0];
  return ilk !== undefined && uyeler.some((u) => !ondalikEsit(u.kur, ilk.kur) || !ondalikEsit(u.iskontoYuzdesi, ilk.iskontoYuzdesi));
}
/** Grup ayrılabilir mi: null evet. Logo kaydı olan, gönderilmiş ya da giden izi (niyet, deneme) olan grup yalnız Logo iptal akışıyla
 *  kalkar (D2b-2). İzsiz grup Logo'ya hiç gitmemiştir (kuyrukta bekleyen ya da gönderim öncesi savunmayla "hata"): ayrılır, üyeler
 *  tek başına kuyruğa döner (Risk 2). */
export function siparisGrubuAyirmaReddi(g: { durum: 'acik' | 'iptal'; logoDurumu: string | null; logoKayitNo: string | null }, logoIzi = false): string | null {
  if (g.durum === 'iptal') return SIPARIS_GRUBU_ILETILERI.grupIptal;
  if (g.logoKayitNo !== null || g.logoDurumu === 'gonderildi' || logoIzi) return SIPARIS_GRUBU_ILETILERI.logoGrubu;
  return null;
}
// 4217 D2b-2 (Risk R1): Logo'daki grubun ayırma isteği. Sürerken ikinci istek yok; üyede teslim varsa ayrılmaz.
export function logodakiGrupAyirmaReddi(g: { durum: 'acik' | 'iptal'; logoIptalDurumu: string | null; no: string }, teslimVar: boolean): string | null {
  if (g.durum === 'iptal') return SIPARIS_GRUBU_ILETILERI.grupIptal;
  if (g.logoIptalDurumu === 'bekliyor') return SIPARIS_GRUBU_ILETILERI.ayirmaSuruyor(g.no);
  if (teslimVar) return SIPARIS_GRUBU_ILETILERI.ayirmaTeslim(g.no);
  return null;
}

// 4324 D4: teslim performansı satırının anahtarı ('satir:<sipariş satırı>'); başka biçim null.
export function performansAnahtariCoz(anahtar: string): number | null {
  const m = /^satir:([1-9]\d{0,9})$/.exec(anahtar);
  const id = m === null ? null : Number(m[1]);
  return id === null || id > 2_147_483_647 ? null : id;
}

// 4359: talebin kalem ve sipariş takibini açan uçların yetkisi (uclar.ts GET /satin-alma-talepleri/:id/kalem-zarflari ve /siparis-takibi;
// testle eşit tutulur).
export const SATIN_ALMA_OKUMA_ISLEMLERI = ['satin-alma.oku', 'satin-alma.yaz'] as const;

// 4441 madde 9 (referans E4): belge e-postasının CC'si gönderenin kendi iş adresiyle dolu gelir, ardından şablonun CC'leri (tekrarsız).
// Kendi adres izinli alan adında değilse eklenmez: gönderimde CC kuralı onu reddederdi.
export function hazirCc(kendi: string | null | undefined, sablonCc: readonly string[], alanAdlari: readonly string[]): string[] {
  const a = (kendi ?? '').trim().toLowerCase();
  const izinli = /^[^\s@]+@[^\s@]+$/.test(a) && alanAdlari.includes(a.slice(a.indexOf('@') + 1));
  const gorulen = new Set<string>();
  // Şablon CC elle yazılır: aynı adres farklı büyüklükte ikinci kez gelmesin.
  return [...(izinli ? [a] : []), ...sablonCc].filter((x) => {
    const anahtar = x.trim().toLowerCase();
    if (gorulen.has(anahtar)) return false;
    gorulen.add(anahtar);
    return true;
  });
}

// 4466: açılıştaki firma kartı listesi sınırlıdır; sınırı aşınca kartında kategori beyan eden firma önce alınır (Teklif iste önerisi
// onları öne koyar), gösterim yine ada göre.
export function firmaKartiSec<F extends { id: number; ad: string; kartKategorileri: readonly string[] }>(firmalar: readonly F[], sinir: number): F[] {
  const adSirasi = (a: F, b: F) => a.ad.localeCompare(b.ad, 'tr') || a.id - b.id;
  return [...firmalar]
    .sort((a, b) => Number(b.kartKategorileri.length > 0) - Number(a.kartKategorileri.length > 0) || adSirasi(a, b))
    .slice(0, sinir)
    .sort(adSirasi);
}

// 4517 a: satın alma belgelerinin Ortak Dosyalar'daki adları. Aynı talepte her tedarikçinin belgesi ayrı dosyadır (teklif formunun
// numarası talebin RFQ numarasıdır, tedarikçiler arasında ortaktır); aynı tedarikçinin yeniden üretilen belgesi yeni sürüm olur.
export const proformaDosyaAdi = (tedarikci: string, dosyaAdi: string): string => `Proforma - ${tedarikci.trim()} - ${dosyaAdi.trim()}`;
export function tedarikciliBelgeAdi(dosyaAdi: string, tedarikci: string): string {
  if (tedarikci.trim() === '') return dosyaAdi;
  const nokta = dosyaAdi.lastIndexOf('.');
  const govde = nokta > 0 ? dosyaAdi.slice(0, nokta) : dosyaAdi;
  return `${govde} - ${tedarikci.trim()}${nokta > 0 ? dosyaAdi.slice(nokta) : ''}`;
}

// 4590: talep kaleminin kabul sınırı GKK'da okunacak tek satırdır; varsayılan sınır (daraltma yok) null. Saf.
export function kabulSiniriMetni(k: KabulSiniri | null): string | null {
  const y = kabulYazimi(k);
  if (y === null) return null;
  if (y.yalnizAyni) return 'Yalnız aynı kart (muadil yok)';
  const parca = [
    y.kaliteler === null ? null : `kalite ${y.kaliteler.join(', ')}`,
    y.durumlar === null ? null : `durum ${y.durumlar.join(', ')}`,
    y.payMm === null ? null : `ölçü payı en çok +${y.payMm.toLocaleString('tr-TR')} mm`,
    y.sartliKabul ? 'şartlı muadil kabul' : null,
  ].filter((x): x is string => x !== null);
  return parca.length === 0 ? null : parca.join(' · ');
}

// ---- 4658 D2 (kart b, Risk TAMAM 7 + 6 koşul): siparişi verilmiş teklif "Düzenlemeye aç" ile değerlendirmeye döner. Eski siparişler
// iptal izine kopyalanıp kalkar, karar yeniden onaya gider, yeni sipariş yeni numarayla verilir. Durduranlardan ilki ileti olarak döner;
// uyarılar geçişi durdurmaz, pencerede gösterilir ve harekete yazılır.
export const SIPARIS_DUZENLEME_ILETILERI = {
  durum: 'Yalnız siparişi verilmiş talep düzenlemeye açılır.',
  komut: 'Siparişi verilmiş talep yalnız "Düzenlemeye aç" ile değerlendirmeye döner.',
  teslim: (no: string) => `${no} siparişine mal kabul yapılmış; düzenlemeye açılmaz. Kalanı için sipariş değişikliği ya da "Kalanı kapat" kullanın.`,
  fatura: (no: string) => `${no} siparişine fatura bağlı ya da eşlenmiş; düzenlemeye açılmaz.`,
  alacak: (no: string) => `${no} siparişinin ödemesi ya da avansı var; düzenlemeye açılmaz.`,
  degerlendirme: (no: string) => `${no} siparişi değerlendirildi; düzenlemeye açılmaz.`,
  logodan: (no: string) => `${no} siparişi Logo'dan alındı; değişiklik Logo'da yapılır.`,
  grup: (no: string) => `${no} siparişi bir sipariş grubunda; önce grup ayrılır.`,
  kapatma: (no: string) => `${no} siparişinin kalanı kapatıldı ya da Logo'da bekletildi; düzenlemeye açılmaz.`,
  logoBelirsiz: (no: string) => `${no} siparişinin Logo'ya gönderimi sürüyor ya da sonucu belirsiz; Logo'da kontrol edilmeden düzenlemeye açılmaz.`,
  fason: (no: string) => `${no} siparişinin fason parçası tedarikçiye gönderildi; düzenlemeye açılmaz (kayıt parçayı geri getirmez).`,
  fasonFirmaBosaldi: (adet: number) => `${String(adet)} fason adımının firması boşaldı (firma bekleniyor); parça yeni sipariş verilene kadar gönderilmez.`,
  logoIptali: (nolar: readonly string[]) => `Logo'daki sipariş iptal kuyruğuna girer: ${nolar.join(', ')}. Yeni sipariş, iptal Logo'da işlenmeden Logo'ya gitmez.`,
  eposta: (nolar: readonly string[]) => `Sipariş Emri tedarikçiye e-postayla gönderildi: ${nolar.join(', ')}. Tedarikçiye iptali bildirin.`,
  iptalBekleniyor: (nolar: readonly string[]) => `Önceki siparişin Logo iptali bekleniyor: ${nolar.join(', ')}. Yeni sipariş iptal işlenince Logo'ya gider.`,
  iptalHatasi: (no: string, hata: string) => `Önceki siparişin (${no}) Logo iptali başarısız: ${hata}. Yeni sipariş Logo'ya gitmez; Logo'da kontrol edin.`,
  hareket: (nolar: readonly string[], gerekce: string) => `Sipariş düzenlemeye açıldı (${nolar.join(', ')} iptal edildi, karar yeniden onaya gider): ${gerekce}`.slice(0, 1000),
} as const;

export interface SiparisDuzenlemeOlgusu {
  no: string; teslimVar: boolean; faturaVar: boolean; alacakVar: boolean; degerlendirildi: boolean; logodanAlindi: boolean; grupta: boolean;
  kapatmaVeyaBekletme: boolean; logoBelirsiz: boolean; fasonGitti: boolean; logoKayitli: boolean; epostaGitti: boolean;
}
export function siparisDuzenlemeReddi(durum: TalepDurumu, olgular: readonly SiparisDuzenlemeOlgusu[]): string | null {
  const I = SIPARIS_DUZENLEME_ILETILERI;
  // Kalanı kapatılmış ya da bütünü teslim alınmış sipariş "teslim alındı" görünür; nedeni aşağıdaki sıra söyler.
  if ((durum !== 'siparis_verildi' && durum !== 'teslim_alindi') || olgular.length === 0) return I.durum;
  const sira: readonly [keyof SiparisDuzenlemeOlgusu, (no: string) => string][] = [
    ['logodanAlindi', I.logodan], ['teslimVar', I.teslim], ['faturaVar', I.fatura], ['alacakVar', I.alacak], ['degerlendirildi', I.degerlendirme],
    ['grupta', I.grup], ['kapatmaVeyaBekletme', I.kapatma], ['fasonGitti', I.fason], ['logoBelirsiz', I.logoBelirsiz],
  ];
  for (const [alan, ileti] of sira) {
    const o = olgular.find((x) => x[alan] === true);
    if (o !== undefined) return ileti(o.no);
  }
  return null;
}
// 4763 S5: Logo'da iptal edilen ya da silinen siparişin CORE'da iptalini durduran ilk neden; yoksa null.
export const LOGODAN_IPTAL_ENGELLERI = {
  durum: 'sipariş açık değil.', teslimVar: 'siparişe mal kabul yapılmış.', faturaVar: 'siparişe fatura bağlı.', alacakVar: 'siparişin ödemesi ya da avansı var.',
  degerlendirildi: 'sipariş değerlendirilmiş.', grupta: 'sipariş bir sipariş grubunda.', kapatmaVeyaBekletme: 'siparişin kalanı kapatılmış ya da bekletilmiş.',
  fasonGitti: 'siparişin fason parçası tedarikçiye gönderilmiş.',
} as const;
export function logodanIptalEngeli(durum: TalepDurumu, olgular: readonly SiparisDuzenlemeOlgusu[]): string | null {
  for (const alan of ['teslimVar', 'faturaVar', 'alacakVar', 'degerlendirildi', 'grupta', 'kapatmaVeyaBekletme', 'fasonGitti'] as const) {
    if (olgular.some((x) => x[alan])) return LOGODAN_IPTAL_ENGELLERI[alan];
  }
  return durum === 'siparis_verildi' && olgular.length > 0 ? null : LOGODAN_IPTAL_ENGELLERI.durum;
}
export function siparisDuzenlemeUyarilari(olgular: readonly SiparisDuzenlemeOlgusu[]): string[] {
  const logoda = olgular.filter((x) => x.logoKayitli).map((x) => x.no);
  const eposta = olgular.filter((x) => x.epostaGitti).map((x) => x.no);
  return [
    ...(logoda.length === 0 ? [] : [SIPARIS_DUZENLEME_ILETILERI.logoIptali(logoda)]),
    ...(eposta.length === 0 ? [] : [SIPARIS_DUZENLEME_ILETILERI.eposta(eposta)]),
  ];
}
// Talep ekranındaki uyarı: iptal izi kuyrukta ya da hatadaysa yeni sipariş Logo'ya gitmez.
export function iptalIziUyarisi(izler: readonly { no: string | null; logoIptalDurumu: 'bekliyor' | 'gonderildi' | 'hata' | null; logoIptalHata: string | null }[]): string | null {
  const hatali = izler.find((x) => x.logoIptalDurumu === 'hata');
  if (hatali !== undefined) return SIPARIS_DUZENLEME_ILETILERI.iptalHatasi(hatali.no ?? '-', hatali.logoIptalHata ?? '');
  const bekleyen = izler.filter((x) => x.logoIptalDurumu === 'bekliyor').map((x) => x.no ?? '-');
  return bekleyen.length === 0 ? null : SIPARIS_DUZENLEME_ILETILERI.iptalBekleniyor(bekleyen);
}
