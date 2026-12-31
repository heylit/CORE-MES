import { kayitNoktasi, type Db, type Veritabani } from '#cekirdek/db.ts';
import { TD_DURUM_ADLARI, type TdDurumu } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { korumaliSil } from '#cekirdek/kullanim-yerleri.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { DenetimSecimi, IkiliCevap } from '#cekirdek/uc.ts';
import type { KmGirisKarari, KmTedarikciDurumu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KmOnayliListeSatiri } from '#paylasilan/sozlesme/kalite-merkezi-kategori-onayi.ts';
import type {
  AcilisCevabi, AlternatifIzniYazimi, KabulSiniri, KabulZarfiCevabi, KalemZarflariCevabi, AyarlarKaydi as Ayarlar, Ayarlar as AyarlarCikisi, Talep as TalepCikisi, TalepKaydi as Talep, ButceKullanimiCevabi, DegerlendirmeCevabi, DisOperasyonAyrintisiCevabi, KartAyrintilariCevabi, KartAyrintisi, DisOperasyonlarCevabi, FasonSureleriCevabi, SiparisBelgeleriCevabi, SiparisBelgesi, SiparisBelgesiYazimi, AyarlarKaydetYazimi, HizliAcYazimi, TalebimiDuzenleYazimi, TalebimGuncellemeYazimi, KatalogKaydetYazimi, KatalogKaydi, MalzemeSecenekleriCevabi, SatinAlmaOzetiCevabi, SiparisCikisi, SiparisFaturalariCevabi, SiparisFaturasiYazimi, SiparisKalemiDegistirYazimi, SiparisKapatYazimi, SiparisLogoBekletYazimi, TeslimYontemiYazimi, OdemePlaniYazimi, SiparisTakibiCevabi, TalepDurumu, TalepKaydetYazimi, TalepTuru,
  IptaliGeriAlCevabi, IptaliGeriAlYazimi, Kalite, KararOnayiYazimi, SiparisGrubu, SiparisGrubuAyirYazimi, SiparisGrubuBirlestirYazimi, ProjeSecenekleriCevabi, TalepKategorileriCevabi, TalepAyirYazimi, ParcaliOnayaGonderYazimi, KismiOnayYazimi, ParcaliOnayaGonderCevabi, TalepBirlestirYazimi, AcikEmirlerCevabi, Onay, MusteridenBeklenen, OnTalepleriCevabi, OnTalepYoksayYazimi, TedarikTermini, TedarikTerminiKaydetYazimi, ErtelemeNotuYazimi, TedarikTerminleriCevabi, TerminTakipSatiri, GuncelKgFiyatiSatiri, KgFiyatiGecmisiCevabi, KgFiyatiIptalYazimi, KgFiyatiSatiri, KgFiyatlariCevabi, KgStokDegeri, StokAyriGrubu, StokYokIstekleriCevabi, TaleplerimCevabi, Talebim, TalepSureci, TalepYazimi, Tedarikci, TedarikciKaydetYazimi, TeklifEki, TeklifEkiYazimi, TeklifEkleriCevabi,
} from '#paylasilan/sozlesme/satin-alma.ts';
import {
  STOK_AYRI_GRUPLARI, TALEP_CIZIMI_AZAMI_BAYT, TEKLIF_EKI_AZAMI_BAYT, siparisVerGovdesi, talepKaydetGovdesi, type CizimSeciciCevabi, type CizimSeciciSorgusu, type ProjeCizimi, type SeciciDosyalariCevabi, type SeciciKlasorlerCevabi, type TalepCizimi,
  type TalepCizimiSecimi, type TalepCizimleriCevabi,
} from '#paylasilan/sozlesme/satin-alma.ts';
import type { KdvSecenekleriCevabi, SiparisDegistirYazimi, SiparisOnerisi, SiparisOnerisiGeriAlYazimi, SiparisOnerisiKararYazimi, SiparisVerYazimi, TalepOnayiKararYazimi, TeklifFirmasiBaglaYazimi, KalemFormBilgileriYazimi } from '#paylasilan/sozlesme/satin-alma.ts';
import { siparisDegisikligiOgesi, siparisDegistirGovdesi } from '#paylasilan/sozlesme/satin-alma.ts';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import type { TakvimKaydi } from '#paylasilan/sozlesme/takvim.ts';
import { firmaAdlari, karneOlayiKaldir, karneOlayiYaz, karneOzetleri } from '../musteri-tedarikci/disari.ts';
import type { AlternatifSonucu, KalemAlternatifKarti, TeklifAlternatifi, KalemBagiCikisi, OnayliListeCevabi, TeslimDurumu } from '#paylasilan/sozlesme/satin-alma.ts';
import { numaraAl, sistemAyariOku } from '../ayarlar/disari.ts';
import { etkinVekaletler, etkinVekiller, kisiAdlari, kisilerinIslemleri, kisiVarMi, kisininRolleri, rolIslemiVar, rolSecenekleri, vekaletVerenleri } from '../kisiler/disari.ts';
import { eskiTutarKapali, eskiTutarKapaliYili, eskiTutarYazimi, yilinAlimButcesi } from '../finans/disari.ts';
import { alacakliSiparisler, alisBelgeleri, belgelerinSiparisleri, birimMaliyetleri, alisBelgesiEslesmeTutari, belgeSiparisBagla, siparisAvansAlacagiYaz, genelKdvOranlari, kdvSecenekleri, kurCiftiGetir, kurCiftleri, oranlar, siparisOdemePlaniKaldir, siparisOdemePlaniYaz, siparisOtomatikPlaniVarMi, siparisPlanlari } from '../finans/disari.ts';
import type { AvansAlacagiSonucu, FaizTuru } from '../finans/disari.ts';
import { ORAN_KULLANIMLARI, yillikFaizdenAylik } from '#paylasilan/sozlesme/finans.ts';
import { firmaAra, firmaKategoriAnahtarlari, firmaOzeti, firmaOzetleri, tedarikciOlabilirMi, tumFirmalar, type FirmaOzeti } from '../musteri-tedarikci/disari.ts';
import { type AlternatifBaglamlari, alternatifKartiAc, alternatifKartiSecenekleri, alternatifKartiSinirlari, anaKartNitelikleri, dondurulmusUyum, sinirCoz, teklifAdayi, alternatifZarfiOku, zarfDegerlendir, kategoriAgaci, kullanilanKaliteler, onayBekleyenKartAra, onaysizKartDurumlari, type OnaysizKartDurumu, malzemeAra, malzemeKategorileri, malzemeMaliyetBilgileri, malzemeOzetleri, malzemeSatinAlmaAyrintilari, tamKodluKartlar, musterininKartlari } from '../malzemeler/disari.ts';
import { dosyaTutamagi } from '../dosya/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { teklifIstekFormu } from './teklif-istek-formu.ts';
import {
  bagliBelgelerinGuncelRevizyonlari, bagliBelgeninYayindakiCizimi, belgeAcVeBagla, kaydaBagliBelgeler, kayitlaraBagliBelgeler, kayittakiBelgeDosyasi, kayittanKaldir, kisininMalzemeCizimleri, kisininSecebildigiCizimler,
  kisininYayindakiCizimi, revizyonKodlari, type BagliBelge,
} from '../belge-merkezi/disari.ts';
import { kisininGorebildigiDosya, kisininKayitKlasoruDosyalari, kisininKlasorDosyalari, kisininSecebildigiKlasorler, satinAlmaTalebiArsivle, satinAlmaTalebineDosyaEkle } from '../ortak-dosyalar/disari.ts';
import {
  talepEmirSecenekleri, dieAc, dieIptal, dieListesi, dieOku, emirDurumlari, emirlerinIsEmriIdleri, emirlerinProjeleri, ihtiyaciBitenEmirler, emirMusteriTerminleri, emirNolari, fasonFirmasiniSiparisIptalindeBosalt, fasonFirmasiniSiparistenYaz, fasonGecmisi, fasonGonderimleri, fasonIsEmirleri, isEmriOzetleri, uretimEmriOzetleri,
  bilesenIkamesiGeriAl, emirMalzemeIhtiyaci, ikameIcinEmriKilitle, kosulluIkameYap, uretimEmriOzeti, UST_KAYIT_ISLEM, ustKayitAtalari,
} from '../uretim-emirleri/disari.ts';
import { operasyonTipleri } from '../istasyonlar/disari.ts';
import { emirBaglami, kalemBaglamlari, kalemEmirleri } from './alternatif-baglami.ts';
import { siparisFazlalari } from './fazla.ts';
import { hizmetParcaHalleri, siparisFasonlari, siparisFasonToplamlari } from './siparis-fason.ts';
import { siparisIzleri, talepIzleri, teklifIzleri } from './kayit-izi.ts';
import { bildirimGonder, bildirimKapat, kalanGun, kararMetni, kisiIsEpostalari, type EpostaEki, type KademeKaydi } from '../bildirim/disari.ts';
import { olayAlanlari } from '#paylasilan/sozlesme/bildirim-kural-sabitleri.ts';
import { departmanListesi, resmiTatilGunleri } from '../ik/disari.ts';
import { projeGetir, projeSecenekleri, projeSiparisMalzemeleri } from '../projeler/disari.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import { fasonYolu } from '#paylasilan/fason-kontrol.ts';
import { kapanisMetni, statuKapanisi } from '#paylasilan/siparis-kapanisi.ts';
import { iadeDusumu, iadeSonucu, type IadeLotu } from '#paylasilan/iade-beklentisi.ts';
import {
  IADE_ILETILERI, iadeBeklemeEngeli, teslimKaydiVarMi, ILETILER, ISLEM, type KurKilidiIsi, emirAcikMi, kilitliDurum, formKalemiKilitliMi, basamakEsigiReddi, teklifIstegiKalemReddi, basamakKilidiReddi, tedarikciyeGidenAyrinti, kalemAyrintisiniKoru, kilittenSonraOnayliMi, oneriReddi, kurKilidiIsi, kurKilidiReddi, degisiklikReddi, gecikmeGunu, fasonKalani, sonDonusGecikmesi, agirlikliGecikme, degisiklikTuru, dortGozSonucu, onayKademesiReddi, talepOnayiHali, talepOnayindaKayitReddi, talepOnayiDortGozu, talepOnayiVekaletDortGozu, talepStatusu, tamTalepStatusu, onayKisisiIzleri, talebinOnaylari, siparisOnaylari, onayLimitRolleri, onayLimitleriDegistiMi, onayLimitiReddi, terminsizSiparisReddi, terminTakibi, finanstanEklenenKurlar, aylikFaiz, fiyatIzleri, kullanilanParaBirimleri, gecisVarMi, gorunenDurum, kalemKapanislari, siparisinKapanisi, kararDegistiMi, kararGecerliOnayliMi, kayitsizFirmaReddi, kayitsizTeklifler, firmaBaglamaReddi, kararOnayliMi, talepFisiGiderMi,
  KARTSIZ_KATEGORI, TALEP_TURU_KARTLARI, onaysizKartReddi, satinAlinabilirKartReddi, satinAlmaAdimiDegisti, kartBirimiReddi, hizliBaslik, hizliKalemReddi, kartKopyasi, kartsizSiparisReddi, katalogKartiReddi, logoGuncellenecekSiparisler, logoIptalGeriAlmaReddi, logodanIptalEngeli, logodanAlinanKayitReddi, logodanAlinanSiparisReddi, logoSiparisDegisikligiReddi, siparisliKalemReddi, siparisFaturaFirmasi, faturaEslesmeUyarilari, siparisKalemiDegisikligiReddi, siparisKapatmaReddi, siparisBekletmeReddi, talebinAlimlari, ondalikKiyas, siparisReddi, talebim, kalemSiparisTerminleri, kalemKarsiligi, talebimDuzenlenirMi, talebimKalemReddi, guncellemeReddi, guncellemeIptalleri, ikinciAlimRiski,
  fasonPlanGunleri, type FasonPlanGunleri, fasonKalemReddi, fasonOnTalepAdaylari, hizliBagReddi, planOnTalepAdaylari, uygulananKartReddi, type KalemBagi, type KalemEmirHali, emirIptaliGosterilirMi, emirleKapatilirMi, baskasininTalebi, kalemGeleni, kalemBekleyenleri, musteriTerminli, surecIzni, talepOlaylari, sebepSec, talepSebebi, teklifOzeti,
  fasonKirilimlari, fasonSureOrnekleri, fasonSuresiTahmini, fasonTerminUyumu, talepEdenDurumu, talepEdenGovdeDurumu, talepEdenGorunumu, avansAsimi, gerceklesenKosul, planGerceklesenFarki, talepKartiReddi, tamGorurMu, fiyatGorurMu, fiyatsizAyar, fiyatsizGorunum, talasFiyatiGorurMu, teklifKuru, teslimDurumu, gkkKalitesi, gkkSonucu, odemePlaniHedefi, varsayilanOdemePlani,
  askidakiTedarikciReddi, birimFiyati, kaliteSiparisReddi, siparisSecimIzi, teklifSecimIzi, TEKLIF_SECIM_KAYIT_YOK, karneTeslimOlayi, stokTutari, uygulananKgFiyati, yeniSiparisFirmalari, yeniSiparisler,
  iptalOncesiTuret, iptalGeriAlmaHareketi, bilinmeyenKgSatirlari, kgEskimeHatirlatmalari, kgFiyatiEskiMi, kgFiyatiKartta, kgFiyatiYasi, kgSapanMi, kgSapmasi, kgSonAlislari, ondalikCarp, ondalikTopla, birlestirmeReddi, birlesmeProjesiReddi, birlesikTalep, emirHareketi, projeHareketi, projeReddi, siparisDagilimi, type SiparisDagilimi, type DagilimSatiri, genelGiderOrani, satirYolu, type SatirYolu, belgeGenelGiderOrani, eslemeListesiHatasi, eslemeSurumu, type EslemeDurumu, ayirmaReddi, parcaliGonderimReddi, kismiOnayReddi, siradakiEkliNo, kaynakKalemiReddi, BIRLESIK_KALEM_SINIRI, KUR_KILIDI, HATIRLATMA_ADLARI, type HatirlatmaAyarlari, type HatirlatmaTalebi, haftaIciGunleri, incelemeDurumu, hatirlatmaAnahtari, hatirlatmaFarki, hatirlatmalar,
  kararTeklifIdleri,
} from './kurallar.ts';
import { icerigiOnayli, izi, ONAY_KALDIRMA_ONEKI, onayiKaldirildi, onaysizDuzenleyenler, yenidenOnay, talepOnayiReddi } from './kurallar.ts';
import {
  adetMi, cizimFiyatiEskitirMi, cizimIcerikReddi, ilkOnayiBekliyor, degisenKalemReddi, donusDurumu, fiyatOnayiVarMi, fiyatsizKalemReddi, guncellemeAcikMi, KILIT_NEDENLERI, kalemDegisimleri, kalemKilidi, kilitliKalemReddi, onayKaldirmaReddi,
  onayliIcerikReddi, satinAlmayiUydur, talepDegisiminiYaz, type KilitliKalem,
} from './onay-kaldirma-kurallar.ts';
import {
  beklemedenOnayReddi, bekleyenOnay, cizimPlanlamayiGeriAlirMi, kategoriPlanlamayiAtlarMi, onayAdimlari, onaySirasiReddi, planlamaOnayi, type OnaySirasi,
} from './planlama-onayi-kurallar.ts';
import type { FiyatGecerliYazimi, OnayiKaldirYazimi, TalepDegisimi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { BirimKarsiligi, FiyatIzi, KalemKabulu, KalemOzelligi } from './kurallar.ts';
import { LOGODAN_TALEP_ONEKI, talepLogodanMi } from './kurallar.ts';
import { talepFirmalari, firmaAdListesi, SIPARIS_RET_ONEKI, firmaKartiSec, siparisBekliyorMu, talepOnayiYolu, kendiYetkisi, onTalepBagiVar, onTalepGorur, PROJE_OKUMA_ISLEMLERI, onayFormuBandi, proformaDosyaAdi, vekaletDortGozu, vekaletSec, vekaletleYazamazReddi } from './kurallar.ts';
import { SIPARIS_GRUBU_ILETILERI, ertelemeNotuMetni, ihtiyacKaymaBildirimleri, ihtiyacKaymaMetni, eslemeSayilirMi, grupBaslikFarki, grupBasligiDegisenler, logodakiGrupAyirmaReddi, kalemTerminEmriTuret, logoIcerigiDegisenler, satisBagReddi, siparisGrubuAyirmaReddi, siparisGrubuReddi } from './kurallar.ts';
import { PROJE_CIZIMI_EN_COK, projeCizimiMi, talepProjesi, alternatifIzniReddi, cizimIzni, merkezCizimiAdi, talepCizimiKaldirmaReddi, talepCizimiTaleptenMi, alternatifKararReddi, alternatifSiparisReddi, kartBekleyenAlternatifler, alternatifOlcuReddi, alternatifSonucuHesapla, dondurulmusKart, kartliAlternatifSonucu, sartliAlternatifler, kabulReddi, kabulYazimi, kabulZarfi as daraltilmisZarf, emirSatinAlmaDurumlari, fasonSiparisTarihiSec, kopyaOzelligi, tedarikAsamasi } from './kurallar.ts';
import { gecerliBirimFiyat, type EmirSatinAlmaDurumu, type FasonSiparisTarihi, type GecerliBirimFiyat } from './kurallar.ts';
import { SIPARIS_ILETILERI, oneriHareketi, oneriKosuluEskiMi, siparisDuzeniKur, siparisHareketi, siparisOnayiGerekirMi, type SiparisDuzeni, type SiparisKosulu } from './siparis-kurallar.ts';
import { MASRAF_ILETILERI, kararliTeklifler, kopyaGruplari, masrafiEsitle } from './bolunen-masraf-kurallar.ts';
import { MASRAF_TASINDI, masrafTasindiMi, onayliTeklifReddi, siparisListesiReddi } from './onayli-teklif-kurallar.ts';
import { DEGISIKLIK_ILETILERI, degisiklikHareketi, degisiklikOnayNedenleri, siparisDegisikligiKur, type DegisecekSiparis, type SiparisDegisikligiPlani } from './siparis-kurallar.ts';
import { birimDepartmanlari, butceKullanimi, butceSatirlari, degerlendir, esitVadeOrtami, gerekenBasamak, kalemHarcamalari, kararTutari, tedarikciBasarimi, teklifHesabi, type ButceSatiri } from './hesap-kurallar.ts';
import { SIPARIS_DUZENLEME_ILETILERI, iptalIziUyarisi, siparisDuzenlemeReddi, siparisDuzenlemeUyarilari, type SiparisDuzenlemeOlgusu } from './kurallar.ts';
import { belgeGonderimGecmisi } from '../bildirim/disari.ts';
import type { DuzenlemeyeAcCevabi, OnayButcesiCevabi, DuzenlemeyeAcYazimi, SiparisDuzenlemesiCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { onayEpostasi, siparisEpostasi, siparisKalemleri, type OnayEpostasiGirdisi } from './onay-epostasi-kurallar.ts';
import { alimSiniri, asimMetni, asimReddi, bekleyenButceleri, BUTCE_ONAYI, butceDenetimiVar, dayanakYaz, oncekiTaahhut, type AlimSiniri, type ButceIslemi } from './butce-siniri.ts';
import type { ButceSinirSatiri } from './butce-kurallar.ts';
import {
  acilabilirKategoriler, acilisKategorisiniDenetle, bekleyenGorevleriDevret, hazirKategori, kategorininGenelProjesi, kategoriSorumlulari, planlamaOnayiIster, talepGoreviGoruldu, talepGoreviniAc, talepGoreviniKapat, talepOnKodu,
} from './kategori/servis.ts';
import * as s from './sorgular.ts';
import { siparisDegerlendirmesiKur } from './siparis-degerlendirme.ts';
import { DEGERLENDIRME_ILETILERI, anlikPuan, degerlendirmeReddi, donemBasi, siparisPuani } from './siparis-degerlendirme-kurallar.ts';
import { ANLIK_PUAN_AYI, type SiparisDegerlendirmesi, type SiparisDegerlendirYazimi } from '#paylasilan/sozlesme/satin-alma-siparis-degerlendirmesi.ts';
import { alimBildir } from './alim-olayi.ts';
import { degisenFasonIsEmirleri, degisenMalzemeler, terminBildir } from './termin-olayi.ts';
import { ondalikMetinSemasi } from '#paylasilan/ondalik.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { KARNE_EN_AZ_TESLIM } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { IsEmriSartnamesi } from '#paylasilan/sozlesme/rota.ts';
import { kalemSartnamesi } from './kalem-sartnamesi-kurallar.ts';

const ad = (harita: Map<number, string>, id: number | null) => (id === null ? null : harita.get(id) ?? null);

// Ondalık metin sade biçimde gider (sondaki sıfırlar ve nokta atılır): ekran sayıyla çalışıp geri yazdığında aynı metin döner,
// kayıt karşılaştırması biçim farkını değişiklik sanmaz. Sayıya çevrilmez.
export function sade(d: string): string;
export function sade(d: string | null): string | null;
export function sade(d: string | null): string | null {
  if (d === null || !d.includes('.')) return d;
  return d.replace(/0+$/, '').replace(/\.$/, '');
}

// 2876: talep başına güncelleme grubu (kök önce); grubu olmayan talep haritada yoktur. Durum görünen durumdur: "teslim alındı" yazılmaz,
// siparişlerden türetilir (SAT-38); bilinmeyen siparişteki üyenin durumu yalın kurulumla türetilir (grup okumadan, döngü yok).
async function guncellemeGruplari(db: Db, idler: readonly string[], bilinen: ReadonlyMap<string, Talep> = new Map()): Promise<Map<string, NonNullable<Talep['guncellemeGrubu']>>> {
  const uyeler = idler.length === 0 ? [] : await s.guncellemeGruplariOku(db, idler);
  const eksik = uyeler.filter((u) => u.durum === 'siparis_verildi' && !bilinen.has(u.id)).map((u) => u.id);
  const gorunen = new Map(bilinen);
  if (eksik.length > 0) for (const t of await talepleriYalinKur(db, await s.talepSatirlariIdlerle(db, eksik))) gorunen.set(t.id, t);
  const kokune = new Map<string, NonNullable<Talep['guncellemeGrubu']>>();
  for (const u of uyeler) {
    const l = kokune.get(u.kokId) ?? [];
    const uye = u.durum === 'siparis_verildi' ? gorunen.get(u.id) : undefined;
    const kapanis = uye === undefined ? null : statuKapanisi(talepStatusu(uye));
    l.push({ id: u.id, no: u.no, durum: uye?.durum ?? (u.durum as TalepDurumu), kok: u.id === u.kokId, ...(kapanis === null ? {} : { kapanis }) });
    kokune.set(u.kokId, l);
  }
  return new Map([...kokune.values()].flatMap((l) => l.map((u) => [u.id, l] as const)));
}

// Veritabanı satırlarından istemcinin bütününü kurar.
async function talepleriKur(db: Db, satirlar: s.TalepSatiri[]): Promise<Talep[]> {
  return (await birlesmeyleKur(db, satirlar)).talepler;
}
// 2414 a: kaynak talep birleşik talebi (birlesme), birleşik talep kaynaklarını taşır. Birleşik talepler de kurulur: talep edenin kaynak
// görünümü kalemlerini oradan alır.
async function birlesmeyleKur(db: Db, satirlar: s.TalepSatiri[]): Promise<{ talepler: Talep[]; birlesenler: Map<string, Talep> }> {
  const talepler = await talepleriYalinKur(db, satirlar);
  const birlesenIdler = [...new Set(satirlar.flatMap((t) => (t.birlesenTalepId === null ? [] : [t.birlesenTalepId])))];
  const birlesenSatirlari = await s.talepSatirlariIdlerle(db, birlesenIdler);
  const birlesenYalin = await talepleriYalinKur(db, birlesenSatirlari);
  const tumu = [...talepler, ...birlesenYalin];
  const kaynakKalemleri = await s.kalemKaynaklariOku(db, tumu.map((t) => t.id));
  const kaynakSatirlari = await s.talepSatirlariIdlerle(db, [...new Set(kaynakKalemleri.map((x) => x.kaynakTalepId))]);
  const adlar = await kisiAdlari(db, kaynakSatirlari.map((r) => r.talepEdenKisiId).filter((x): x is number => x !== null));
  const kaynakEmirleri = await emirNolari(db, kaynakSatirlari.flatMap((r) => (r.uretimEmriId === null ? [] : [r.uretimEmriId])));
  const kaynaklariKur = (t: Talep): Talep['kaynaklar'] => {
    const kendi = kaynakKalemleri.filter((x) => x.talepId === t.id);
    return [...new Set(kendi.map((x) => x.kaynakTalepId))].map((kid) => {
      const r = kaynakSatirlari.find((x) => x.id === kid);
      const ilk = kendi.find((x) => x.kaynakTalepId === kid)!;
      return {
        talepId: kid, no: r?.no ?? '', talepEdenAdi: r === undefined ? null : ad(adlar, r.talepEdenKisiId),
        kalemIdleri: kendi.filter((x) => x.kaynakTalepId === kid).map((x) => x.kalemId), ihtiyacTarihi: ilk.kaynakIhtiyacTarihi, birim: ilk.kaynakBirim,
        uretimEmriNo: r?.uretimEmriId == null ? null : kaynakEmirleri.get(r.uretimEmriId) ?? null,
      };
    });
  };
  const birlesenler = new Map(birlesenYalin.map((t) => [t.id, { ...t, birlesme: null, kaynaklar: kaynaklariKur(t) }]));
  const gruplar = await guncellemeGruplari(db, talepler.map((t) => t.id), new Map(talepler.map((t) => [t.id, t])));
  const ayrilma = await s.ayrilmaBaglariOku(db, talepler.map((t) => t.id));
  const ayrilmaKur = (id: string): NonNullable<Talep['ayrilma']> | undefined => {
    const l = ayrilma.filter((x) => x.talepId === id);
    if (l.length === 0) return undefined;
    const k = l.find((x) => x.yon === 'kaynak');
    return { ayrildigi: k === undefined ? null : { id: k.id, no: k.no }, ayrilanlar: l.filter((x) => x.yon === 'ayrilan').map((x) => ({ id: x.id, no: x.no, kalemSayisi: x.kalemSayisi })) };
  };
  return {
    talepler: talepler.map((t, i) => {
      const b = satirlar[i]!.birlesenTalepId;
      const bt = b === null ? undefined : birlesenler.get(b);
      const grup = gruplar.get(t.id);
      return { ...t, birlesme: bt === undefined ? null : { talepId: bt.id, no: bt.no, durum: bt.durum }, kaynaklar: kaynaklariKur(t),
        ...(grup === undefined ? {} : { guncellemeGrubu: grup }), ...(ayrilmaKur(t.id) === undefined ? {} : { ayrilma: ayrilmaKur(t.id)! }) };
    }),
    birlesenler,
  };
}

async function talepleriYalinKur(db: Db, satirlar: s.TalepSatiri[]): Promise<Talep[]> {
  if (satirlar.length === 0) return [];
  const a = await s.altKayitlariOku(db, satirlar.map((t) => t.id));
  const oneriler = await s.siparisOnerileriOku(db, satirlar.map((t) => t.id));
  const degisiklikler = await s.siparisDegisiklikleriOku(db, satirlar.map((t) => t.id));
  const talepOnaylari = await s.talepOnaylariOku(db, satirlar.map((t) => t.id));
  const kisiler = await kisiAdlari(db, [
    ...satirlar.map((t) => t.talepEdenKisiId), ...a.onaylar.map((o) => o.kisiId), ...talepOnaylari.map((o) => o.kisiId), ...a.hareketler.map((h) => h.kisiId), ...oneriler.map((o) => o.onerenKisiId),
    ...degisiklikler.flatMap((d) => [d.yapanKisiId, d.onaylayanKisiId]),
    ...a.senaryolar.map((x) => x.kisiId), ...a.kararlar.map((k) => k.kararVerenKisiId),
  ].filter((x): x is number => x !== null));
  const vekaletler = await vekaletVerenleri(db, [...a.onaylar.map((o) => o.vekaletId), ...degisiklikler.map((d) => d.vekaletId), ...talepOnaylari.map((o) => o.vekaletId)]
    .filter((x): x is number => x !== null));
  const vekaleten = (id: number | null): string | null => (id === null ? null : vekaletler.get(id)?.verenAdi ?? null);
  // SAT-37, SAT-38: teslim satın almanın kendi tablosundadır, stok mal kabulde yazar (SH1 a). Kalite, teslimin mal kabul satırlarının
  // GKK kararından türer (3876); karar verilmemiş satır sayılmaz, bağ yoksa ya da hiç karar yoksa boş.
  const emirNolariHaritasi = await emirNolari(db, satirlar.flatMap((t) => (t.uretimEmriId === null ? [] : [t.uretimEmriId])));
  const projeler = await projeOzetleri(db, satirlar.flatMap((t) => (t.projeId === null ? [] : [t.projeId])));
  const toplamlar = new Map((await s.teslimToplamlari(db, a.siparisSatirlari.map((x) => x.id))).map((x) => [x.siparisSatiriId, x]));
  const grup = <T extends { talepId: string }>(l: T[], id: string) => l.filter((x) => x.talepId === id);
  const kalitesi = await siparisKaliteleri(db, a.siparisSatirlari.map((x) => x.id));
  const fazlalar = await siparisFazlalari(db, a.siparisSatirlari.map((x) => x.id));
  const degerlendirmeler = new Map((await s.siparisDegerlendirmeleriOku(db, a.siparisler.map((x) => x.id))).map((d) => [d.siparisId, d]));
  const degerlendirenler = await kisiAdlari(db, [...degerlendirmeler.values()].map((d) => d.degerlendirenKisiId));
  const onaysizlar = new Map((await s.onaysizTedarikciGerekceleriOku(db, a.siparisler.map((x) => x.id))).map((o) => [o.siparisId, o]));
  const gerekceYazanlar = await kisiAdlari(db, [...onaysizlar.values()].map((o) => o.kisiId));
  const bugun = tesisGunu(new Date());
  const genelKdvler = await genelKdvOranlari(db, [...new Set(a.siparisler.map((x) => x.siparisTarihi ?? bugun))]);
  const alternatifKodlari = await malzemeOzetleri(db, [...new Set(a.siparisSatirlari.flatMap((r) => (r.alternatifNo === null || r.anaNo === null ? [] : [r.alternatifNo, r.anaNo])))]);
  const ikameNotu = (r: (typeof a.siparisSatirlari)[number]) => {
    const kod = r.alternatifNo === null ? undefined : alternatifKodlari.get(r.alternatifNo)?.kod;
    const istenenKod = r.anaNo === null ? undefined : alternatifKodlari.get(r.anaNo)?.kod;
    return kod === undefined || istenenKod === undefined ? {} : { ikame: { kod, istenenKod } };
  };
  const siparisKur = (x: (typeof a.siparisler)[number], talepIptal = false): SiparisCikisi => {
    const satirlar = a.siparisSatirlari.filter((r) => r.talepId === x.talepId && r.teklifId === x.teklifId).map((r) => {
      const t = toplamlar.get(r.id);
      const teslimAlinan = t === undefined ? null : sade(t.toplam);
      const miktar = sade(r.miktar);
      return {
        id: r.id, kalemId: r.kalemId, miktar, birim: r.birim, teslimAlinan,
        iadeEdilen: t?.iade == null ? null : sade(t.iade), iadeBekleme: t?.iadeBekleme ?? null,
        sonTeslimTarihi: t?.sonTarih ?? null, fazlaTeslim: fazlalar.get(r.id)?.ozet.fazla ?? null, fazla: fazlalar.get(r.id)?.ozet ?? null, parcaRevizyonu: r.parcaRevizyonu,
        beklenenTeslim: r.beklenenTeslim, notlar: r.notlar, ...ikameNotu(r),
      };
    });
    return {
      id: x.id, grup: x.grupId === null || x.grupNo === null ? null : { id: x.grupId, no: x.grupNo, logo: x.grupLogo },
      teklifId: x.teklifId, no: x.no, siparisNo: x.siparisNo, siparisTarihi: x.siparisTarihi, beklenenTeslim: x.beklenenTeslim, vadeBaslangici: x.vadeBaslangici,
      teslimYeri: x.teslimYeri, tedarikciAdresi: x.tedarikciAdresi, tedarikciNotu: x.tedarikciNotu, icNot: x.icNot,
      degisiklikNo: x.degisiklikNo, kdvOrani: x.kdvOrani === null ? null : sade(x.kdvOrani), genelKdvOrani: sade(genelKdvler.get(x.siparisTarihi ?? bugun) ?? null),
      degisiklikler: degisiklikler.filter((d) => d.talepId === x.talepId && d.teklifId === x.teklifId).map(({ talepId: _t, teklifId: _q, ozet, vekaletId, ...d }) => ({
        ...d, ozet: degisiklikOzeti(ozet), vekaletenAdi: vekaleten(vekaletId), onceTutar: sade(d.onceTutar), sonraTutar: sade(d.sonraTutar),
        yapanAdi: ad(kisiler, d.yapanKisiId), onaylayanAdi: d.onaylayanKisiId === null ? null : ad(kisiler, d.onaylayanKisiId),
      })),
      satirlar, teslimDurumu: teslimDurumu(satirlar), kapanis: siparisinKapanisi(x.logoKapatmaDurumu !== null, satirlar), ...kalitesi(satirlar.map((r) => r.id)),
      degerlendirme: siparisDegerlendirmesiKur({
        beklenir: x.degerlendirmeBeklenir, iptal: talepIptal || x.logoIptalDurumu !== null, gercekTeslim: teslimDurumu(satirlar), kapatildi: x.logoKapatmaDurumu !== null,
        satirlar, termin: x.beklenenTeslim, kalite: kalitesi(satirlar.map((r) => r.id)).kalite,
      }, degerlendirmeler.get(x.id) ?? null, degerlendirenler),
      onaysizTedarikci: ((o) => (o === undefined ? null : {
        durum: o.durum === TEKLIF_SECIM_KAYIT_YOK ? null : o.durum as TdDurumu, gerekce: o.gerekce, kisiAdi: gerekceYazanlar.get(o.kisiId) ?? null, zaman: o.zaman,
      }))(onaysizlar.get(x.id)),
      logo: x.logoDurumu === null ? null
        : { durum: x.logoDurumu, kayitNo: x.logoKayitNo, hata: x.logoHata, iptalDurumu: x.logoIptalDurumu, iptalHata: x.logoIptalHata,
          guncellemeDurumu: x.logoGuncellemeDurumu, guncellemeHata: x.logoGuncellemeHata, kapatmaDurumu: x.logoKapatmaDurumu, kapatmaHata: x.logoKapatmaHata,
          bekletmeIstegi: x.logoBekletmeIstegi, bekletmeDurumu: x.logoBekletmeDurumu, bekletmeHata: x.logoBekletmeHata, logodanAlindi: x.logodanAlindi },
    };
  };
  const at = <T extends { talepId: string }>({ talepId: _t, ...r }: T) => r;
  const bagSatirlari = satirlar.length === 0 ? [] : await s.kalemBaglariOku(db, satirlar.map((t) => t.id));
  const baglar = await kalemBaglariKur(db, bagSatirlari);
  const karsiliklar = await kalemKarsiliklari(db, [{ kalemler: a.kalemler.map((k) => ({ ...k, miktar: sade(k.miktar) })) }]);
  const ozellikler = await kalemOzellikleri(db, [{ kalemler: a.kalemler }]);
  const isaretler = await kalemAlternatifKartlari(db, satirlar.map((t) => t.id));
  const kalemTerminleri = satirlar.length === 0 ? [] : await s.kalemTerminEmirleriOku(db, satirlar.map((t) => t.id));
  const formBilgileri = satirlar.length === 0 ? [] : await s.kalemFormBilgileriOku(db, satirlar.map((t) => t.id));
  const kopyalar = satirlar.length === 0 ? [] : await s.kartKopyalariToplu(db, satirlar.map((t) => t.id));
  const cizimSayilari = await teklifTutamagi.bagSayilari(db, satirlar.map((t) => talepCizimiKaydi(t.id)));
  const iptalIzleri = await s.siparisIptalIzleriOku(db, satirlar.map((t) => t.id));
  const izKisileri = await kisiAdlari(db, iptalIzleri.map((x) => x.kisiId));
  const emirHalleri = await kalemEmirHalleri(db, satirlar.map((t) => t.id));
  const siparisteki = new Set(satirlar.flatMap((t) => (t.durum === 'siparis_verildi' ? [t.id] : [])));
  const emirDurumu = await emirDurumlari(db, a.kalemler.flatMap((x) => (siparisteki.has(x.talepId) && emirHalleri.has(x.id) ? [emirHalleri.get(x.id)!.id] : [])));
  return satirlar.map((t) => {
    const k = a.kararlar.find((x) => x.talepId === t.id) ?? null;
    // "Teslim alındı" yazılmaz; bütün siparişler stokta tam kabul edilince görünür (SAT-38).
    const durum = gorunenDurum(t.durum as TalepDurumu, k === null ? [] : grup(a.siparisler, t.id).map((x) => { const sip = siparisKur(x); return { teslimDurumu: sip.teslimDurumu, kapanis: sip.kapanis ?? null }; }));
    const iptalEmirler = !emirIptaliGosterilirMi(durum) ? [] : grup(a.kalemler, t.id).flatMap((x) => { const e = emirHalleri.get(x.id); return e?.iptal ? [{ kalemId: x.id, emirNo: e.no }] : []; });
    const emirliKalemler = iptalEmirler.length === 0 ? [] : grup(a.kalemler, t.id).flatMap((x) => (emirHalleri.has(x.id) ? [x.id] : []));
    const kalemEmirleri = durum !== 'siparis_verildi' ? [] : grup(a.kalemler, t.id).flatMap((x) => {
      const e = emirHalleri.get(x.id);
      return e === undefined ? [] : [{ kalemId: x.id, emirNo: e.no, hal: e.iptal ? 'iptal' as const : emirDurumu.get(e.id) === 'bitti' ? 'bitti' as const : 'acik' as const }];
    });
    const izler = iptalIzleri.filter((x) => x.talepId === t.id);
    return {
      ...(izler.length === 0 ? {} : {
        iptalEdilenSiparisler: izler.map((x) => ({
          no: x.no, tedarikciAdi: x.tedarikciAdi, paraBirimi: x.paraBirimi, tutar: sade(x.tutar), satirSayisi: x.satirSayisi, logoKayitNo: x.logoKayitNo,
          logoIptalDurumu: x.logoIptalDurumu, logoIptalHata: x.logoIptalHata, gerekce: x.gerekce, kisiAdi: izKisileri.get(x.kisiId) ?? null, zaman: x.zaman,
        })),
        siparisIptalUyarisi: iptalIziUyarisi(izler),
      }),
      id: t.id, no: t.no, baslik: t.baslik, birim: t.birim, talepEdenKisiId: t.talepEdenKisiId, talepEdenAdi: ad(kisiler, t.talepEdenKisiId),
      acanKisiId: t.acanKisiId, oncelik: t.oncelik as Talep['oncelik'], ihtiyacTarihi: t.ihtiyacTarihi, notlar: t.notlar,
      teslimYontemi: t.teslimYontemi, uretimEmriId: t.uretimEmriId,
      uretimEmriNo: t.uretimEmriId === null ? null : emirNolariHaritasi.get(t.uretimEmriId) ?? null,
      projeId: t.projeId, proje: t.projeId === null ? null : projeler.get(t.projeId) ?? null, ...(t.genelProje ? { genelProje: true } : {}), kategori: t.kategori,
      durum, ...(iptalEmirler.length === 0 ? {} : { iptalEmirler, emirliKalemler }), ...(kalemEmirleri.length === 0 ? {} : { kalemEmirleri }),
      iptalNedeni: t.iptalNedeni,
      agirliklar: t.agirlikMaliyet === null ? null
        : { maliyet: t.agirlikMaliyet, termin: t.agirlikTermin ?? 0, tedarikci: t.agirlikTedarikci ?? 0, garanti: t.agirlikGaranti ?? 0 },
      kalemler: grup(a.kalemler, t.id).map((k) => ({ ...at(k), miktar: sade(k.miktar) })),
      kalemBaglari: baglar.get(t.id) ?? [],
      sebep: sebepSec({
        fason: bagSatirlari.some((b) => b.talepId === t.id && b.isEmriId !== null), satis: bagSatirlari.some((b) => b.talepId === t.id && b.satisSiparisSatiriId != null),
        emir: t.uretimEmriId !== null || kalemTerminleri.some((x) => x.talepId === t.id && x.uretimEmriId !== null),
      }),
      kalemKarsiliklari: grup(a.kalemler, t.id).flatMap((k) => { const c = karsiliklar.get(k.id); return c === undefined ? [] : [{ kalemId: k.id, ...c }]; }),
      kalemOzellikleri: grup(a.kalemler, t.id).flatMap((k) => { const o = ozellikler.get(k.id); return o === undefined ? [] : [{ kalemId: k.id, ...o }]; }),
      kalemAlternatifleri: grup(a.kalemler, t.id).flatMap((k) => { const l = isaretler.get(k.id); return l === undefined ? [] : [{ kalemId: k.id, kartlar: l }]; }),
      kalemTerminleri: kalemTerminleri.flatMap((x) => (x.talepId === t.id && x.ihtiyacTarihi !== null ? [{ kalemId: x.kalemId, ihtiyacTarihi: x.ihtiyacTarihi }] : [])),
      kalemFormBilgileri: formBilgileri.filter((x) => x.talepId === t.id).map(at),
      siparisOzellikleri: kopyalar.filter((c) => c.talepId === t.id).map((c) => ({ kalemId: c.kalemId, teklifId: c.teklifId, ...kopyaOzelligi(c.ayrinti) })),
      teklifIstekleri: grup(a.istekler, t.id).map(at),
      teklifler: grup(a.teklifler, t.id).map((q) => ({
        ...at(q), kur: sade(q.kur), iskontoYuzdesi: sade(q.iskontoYuzdesi), nakliye: sade(q.nakliye), digerMasraf: sade(q.digerMasraf), baskaMasraf: sade(q.baskaMasraf ?? null),
        avansYuzdesi: sade(q.avansYuzdesi), ilkToplam: sade(q.ilkToplam),
        fiyatlar: a.fiyatlar.filter((f) => f.talepId === t.id && f.teklifId === q.id).map((f) => ({
          kalemId: f.kalemId, birimFiyat: sade(f.birimFiyat), iskontoYuzdesi: sade(f.iskontoYuzdesi), terminGun: f.terminGun, enAzMiktar: sade(f.enAzMiktar),
          vadeGun: f.vadeGun, teslimSekli: f.teslimSekli,
          basamaklar: a.basamaklar.filter((b) => b.talepId === t.id && b.teklifId === q.id && b.kalemId === f.kalemId)
            .map((b) => ({ esik: sade(b.esik), birimFiyat: sade(b.birimFiyat) })),
          // 3593: dayanılan alternatif kartı sütundadır (set silinince boş); dondurulan sınır sonuçla gelir.
          alternatif: f.alternatif === null ? null : { ...f.alternatif, ...(f.alternatifSiniri === null ? {} : { kartId: f.alternatifSetiId }) },
          alternatifSonucu: f.alternatifSonuc === null ? null : {
            sonuc: f.alternatifSonuc, nedenler: f.alternatifNedenler ?? [], izin: f.alternatifIzin,
            izinKisiId: f.alternatifIzinKisiId, izinZaman: f.alternatifIzinZaman, izinNotu: f.alternatifIzinNotu, kartNo: f.alternatifKartNo,
            ...(f.alternatifSiniri === null ? {} : { kart: { ...f.alternatifSiniri, setId: f.alternatifSetiId } }),
          },
          ...(f.talepDegisimi === null ? {} : { talepDegisimi: f.talepDegisimi }),
        })),
      })),
      karar: k === null ? null : {
        mod: k.mod, teklifId: k.teklifId, gerekce: k.gerekce, kararVerenKisiId: k.kararVerenKisiId, kararVerenAdi: ad(kisiler, k.kararVerenKisiId), kararTarihi: k.kararTarihi, ogrenilenler: k.ogrenilenler,
        bolunme: grup(a.bolunmeler, t.id).map(at),
        oneriler: grup(a.oneriler, t.id).map(at),
        sabitKurlar: grup(a.sabitKurlar, t.id).map(({ paraBirimi, kur, aylikFaizYuzdesi }) => ({ paraBirimi: paraBirimi as 'TRY', kur: sade(kur), aylikFaizYuzdesi: sade(aylikFaizYuzdesi) })),
        siparisler: grup(a.siparisler, t.id).map((x) => siparisKur(x, t.durum === 'iptal')),
        kurKilidi: k.kurKilidi,
      },
      siparisOnerisi: ((o) => (o === undefined ? null : {
        tur: o.tur, onayliTutar: sade(o.onayliTutar), yeniTutar: sade(o.yeniTutar), yeniFirmalar: o.yeniFirmalar, gerekce: o.gerekce,
        onerenKisiId: o.onerenKisiId, onerenAdi: ad(kisiler, o.onerenKisiId), zaman: o.zaman,
        govde: o.tur === 'siparis-ver' ? siparisOnerisiGovdesi(o.govde) : null,
        degisiklik: o.tur === 'siparis-degistir' ? degisiklikOnerisiCikisi(o.govde) : null,
        butceAsimi: (o.govde as { butceAsimi?: string | null }).butceAsimi ?? null,
      }))(oneriler.find((o) => o.talepId === t.id)),
      onaylar: grup(a.onaylar, t.id).map(({ vekaletId, ...o }) => ({ ...at(o), kisiAdi: ad(kisiler, o.kisiId), vekaletenAdi: vekaleten(vekaletId) })),
      hareketler: grup(a.hareketler, t.id).map((h) => ({ ...at(h), kisiAdi: ad(kisiler, h.kisiId) })),
      ...((x) => (x.length === 0 ? {} : { talepOnaylari: x }))(talepOnaylari.filter((o) => o.talepId === t.id)
        .map(({ talepId: _t, vekaletId, onayKaldirma, asama, ...o }) => ({ ...o, ...(asama === null ? {} : { asama }), kisiAdi: ad(kisiler, o.kisiId), vekaletenAdi: vekaleten(vekaletId), ...(onayKaldirma === null ? {} : { onayKaldirma }) }))),
      senaryolar: grup(a.senaryolar, t.id).map((x) => ({
        id: x.id, ad: x.ad, kisiId: x.kisiId, kisiAdi: ad(kisiler, x.kisiId), olusturma: x.olusturma,
        paylar: a.paylar.filter((p) => p.talepId === t.id && p.senaryoId === x.id).map(({ kalemId, teklifId, miktar }) => ({ kalemId, teklifId, miktar: sade(miktar) })),
        dengeler: a.dengeler.filter((d) => d.talepId === t.id && d.senaryoId === x.id).map(({ kalemId, denge }) => ({ kalemId, denge: sade(denge) })),
      })),
      surum: t.surum, olusturma: t.olusturma, guncelleme: t.guncelleme,
      cizimSayisi: cizimSayilari.get(talepCizimiKaydi(t.id)) ?? 0, rfqNo: t.rfqNo,
      logodanAlindi: talepLogodanMi(t.logoBagli, grup(a.hareketler, t.id), grup(a.siparisler, t.id)),
    };
  }).map((t) => ({ ...t, statu: talepStatusu(t), siparisOnaylari: siparisOnaylari(t) }));
}

// 2611 a: talepteki projelerin kodu ve adı (projeler modülünden); bulunamayan proje haritada yoktur, çıktıda null olur (kod uydurulmaz). Proje sayısı küçüktür; bütün liste tek sorguyla okunur.
interface ProjeKodAdi { id: number; kod: string; ad: string }
async function firmaliProjeler(db: Db, idler: readonly number[]): Promise<Map<number, { proje: ProjeKodAdi; firmaId: number | null }>> {
  if (idler.length === 0) return new Map();
  const istenen = new Set(idler);
  return new Map((await projeSecenekleri(db, { yalnizAktif: false })).filter((p) => istenen.has(p.id)).map((p) => [p.id, { proje: { id: p.id, kod: p.kod, ad: p.ad }, firmaId: p.firmaId }]));
}
async function projeOzetleri(db: Db, idler: readonly number[]): Promise<Map<number, ProjeKodAdi>> {
  return new Map([...await firmaliProjeler(db, idler)].map(([id, x]) => [id, x.proje]));
}

// 2611 a: proje yalnız emirsiz talepte; yeni seçilen proje aktif olmalı.
async function projeyiDenetle(db: Db, t: TalepYazimi, eskiProjeId: number | null, emirliKalem?: boolean): Promise<void> {
  if (t.projeId == null) return;
  // 3462 a (Risk K3): emirli talep projeye bağlanmaz kuralı kalemin kendi emrine de uyar (talep düzeyindeki kısıt bunu göremez).
  if (emirliKalem ?? (await s.kalemTerminEmirleriOku(db, [t.id])).some((x) => x.uretimEmriId !== null && t.kalemler.some((k) => k.id === x.kalemId))) {
    throw dogrulama(ILETILER.projeEmirli, 'projeId');
  }
  const p = t.projeId === eskiProjeId || t.uretimEmriId !== null ? null : await projeGetir(db, t.projeId);
  const red = projeReddi(t, eskiProjeId, p?.durum === 'aktif');
  if (red !== null) throw dogrulama(red, 'projeId');
}

const genelProjeyeMi = async (db: Db, projeId: number | null | undefined): Promise<boolean> => projeId != null && (await projeGetir(db, projeId))?.genel === true;

// 5441: proje müşterisi ve malzemesiyle de aranır. Müşteri ve siparişin malzemeleri proje listesinin okuma yetkisini ister
// (`GET /projeler` ile aynı); süzgeç sunucudadır, yetkisiz kişi görmediği müşteriyi aramayla da bulamaz.
export async function talepProjeSecenekleri(db: Db, k: Kullanici): Promise<ProjeSecenekleriCevabi> {
  const projeler = await projeSecenekleri(db, { yalnizAktif: true });
  const okur = PROJE_OKUMA_ISLEMLERI.some((i) => islemVarMi(k, i));
  const musteriler = okur ? await firmaAdlari(db, projeler.flatMap((p) => (p.firmaId === null ? [] : [p.firmaId]))) : null;
  const siparisten = okur ? await projeSiparisMalzemeleri(db, projeler) : new Map<number, number[]>();
  const kartlar = await malzemeOzetleri(db, [...siparisten.values()].flat());
  const emirler = await talepEmirSecenekleri(db);
  const emirProjeleri = await emirlerinProjeleri(db, emirler.map((e) => e.id));
  const malzemeler = new Map(projeler.map((p) => [p.id, new Map<string, string>()]));
  for (const e of emirler) malzemeler.get(emirProjeleri.get(e.id) ?? 0)?.set(e.parcaNo, e.parcaAd);
  for (const [projeId, l] of siparisten) for (const no of l) { const m = kartlar.get(no); if (m) malzemeler.get(projeId)?.set(m.kod, m.ad ?? ''); }
  return { projeler: projeler.map((p) => ({
    id: p.id, kod: p.kod, ad: p.ad, ...(musteriler === null ? {} : { musteri: p.firmaId === null ? null : musteriler.get(p.firmaId) ?? null }),
    malzemeler: [...malzemeler.get(p.id)!].map(([kod, ad]) => ({ kod, ad })),
  })) };
}

export async function talepKategoriSecenekleri(db: Db, k: Kullanici): Promise<TalepKategorileriCevabi> {
  return { ...await acilabilirKategoriler(db, k), birimler: await s.birimAdlariOku(db) };
}

// 4425 E5: belge PDF'i (belge-pdf.ts) talebi kayıttaki hâliyle okur; görünüm süzgeci orada uygulanır.
export async function talepOku(db: Db, id: string): Promise<Talep | null> {
  return (await talepleriKur(db, await s.talepSatirlariOku(db, null, id)))[0] ?? null;
}

// SAT-41: tedarikçi, aktif ve türü musteri-tedarikci kuralına göre tedarikçi olabilen firmadır.
const tedarikciOlabilir = (f: FirmaOzeti | null): boolean => f !== null && f.aktif && tedarikciOlabilirMi(f.tur);

// Firma kartı finanstadır (SA1); finansta yetkili alanı yok, boş döner (sıfır uydurulmaz).
async function tedarikcileriKur(db: Db, firmaId: number | null = null): Promise<Tedarikci[]> {
  const satirlar = await s.tedarikcileriOku(db, firmaId);
  const firmalar = await firmaOzetleri(db, satirlar.map((t) => t.firmaId));
  const kategoriler = await s.tedarikciKategorileriOku(db, firmaId);
  const degerlendirmeler = await s.degerlendirmeleriOku(db, firmaId);
  const kisiler = await kisiAdlari(db, degerlendirmeler.map((d) => d.kisiId).filter((x): x is number => x !== null));
  const kalite = await kaliteDurumlari(db, satirlar.map((t) => t.firmaId));
  const kart = await firmaKategoriAnahtarlari(db, satirlar.map((t) => t.firmaId));
  return satirlar.map((t) => {
    const f = firmalar.get(t.firmaId);
    return {
      firmaId: t.firmaId, ad: f?.ad ?? '', vergiNo: f?.vergiNo ?? null, yetkili: null, telefon: f?.telefon ?? null,
      eposta: f?.ePosta ?? null, sehir: f?.il ?? null, cariKodu: f?.logoCariKodu || f?.kod || null, firmaAktif: f?.aktif ?? false, firmaSurum: f?.surum ?? null, durum: t.durum, kaliteDurumu: kalite.get(t.firmaId) ?? null, puan: t.puan, notlar: t.notlar,
      kategoriler: kategoriler.filter((k) => k.firmaId === t.firmaId).map((k) => k.kategori),
      kartKategorileri: kart.get(t.firmaId) ?? [],
      degerlendirmeler: degerlendirmeler.filter((d) => d.firmaId === t.firmaId).map(({ firmaId: _f, ...d }) => ({ ...d, kisiAdi: ad(kisiler, d.kisiId) })),
      surum: t.surum, olusturma: t.olusturma,
    };
  });
}

// SA2 b, 249 a: kod, ad ve birim yalnız malzeme kartındadır (adsız kartta ad stok kodudur). Kategori kartta yalnız sarf, demirbaş ve
// hizmette vardır; olmayanda kalemde saklanan değer gösterilir. Kart bağı yabancı anahtarla zorunludur.
async function katalogKur(db: Db, id: string | null = null): Promise<KatalogKaydi[]> {
  const adlar = await s.takmaAdlariOku(db);
  const satirlar = await s.katalogOku(db, id);
  const kartlar = await malzemeOzetleri(db, satirlar.map((k) => k.malzemeNo));
  return satirlar.map((k) => {
    const kart = kartlar.get(k.malzemeNo);
    const kod = kart?.kod ?? `#${k.malzemeNo}`;
    return {
      ...k, kod, ad: kart?.ad ?? kod, kategori: kart?.kategoriAdi ?? k.kategori, birim: kart?.birim ?? '',
      takmaAdlari: adlar.filter((a) => a.katalogId === k.id).map((a) => a.takmaAd),
    };
  }).sort((a, b) => a.kod.localeCompare(b.kod, 'tr-TR'));
}

// SAT-53, SAT-65, #375: açılış satın almanın ekranıdır; yalnız talep açabilen 403 alır (uç yetkisi), kendi taleplerini
// ana sayfadaki uçtan görür. Tam gören (oku, yaz, onayla) her şeyi; yalnız ayar yetkisi olan kendi taleplerini talep eden gibi görür.
export async function acilis(db: Db, k: Kullanici): Promise<AcilisCevabi> {
  const tam = tamGorurMu(k.islemler);
  const { talepler, birlesenler } = await birlesmeyleKur(db, await s.talepSatirlariOku(db, tam ? null : k.id));
  const tedarikciler = tam ? await tedarikcileriKur(db) : [];
  const form = k.islemler.includes(ISLEM.yaz) || k.islemler.includes(ISLEM.onayla) ? await teklifIstekFormu(db) : null;
  return {
    kullanici: { id: k.id, ad: k.ad, eposta: (await kisiIsEpostalari(db, [k.id])).get(k.id) ?? null },
    talepler: tam ? talepler.map((t) => gorunen(k, t)) : talepler.map((t) => kaynakGorunumu(t, k.id, birlesenler)),
    tedarikciler,
    firmaKartlari: tam ? await firmaKartlari(db, new Set(tedarikciler.map((x) => x.firmaId))) : [],
    katalog: await katalogKur(db),
    ayarlar: ayarGorunumu(k, await butceliAyar(db)),
    // teklifi satın almayı yazan ister; formu o basar. Onay formunu onaylayan da basar: ona şablon değil yalnız bant gider (4454 D3).
    ...(form ? { onayFormuBandi: onayFormuBandi(form.icerik) } : {}),
    ...(form && k.islemler.includes(ISLEM.yaz) ? { teklifIstekFormu: form } : {}),
    ...(tam ? { siparisFasonlari: await siparisFasonToplamlari(db), siparisIzleri: await siparisIzleri(db, talepler), teklifIzleri: await teklifIzleri(db, talepler) } : {}),
  };
}
const ayarGorunumu = (k: Kullanici, a: AyarlarCikisi): AyarlarCikisi => (fiyatGorurMu(k.islemler) ? a : fiyatsizAyar(a));

// 4947: yılın birim bütçeleri. Onaylı yıl bütçesi varsa departmanından okunur; yoksa eski tutar geçerlidir.
interface YilinBirimButceleri { kaynak: ButceKullanimiCevabi['kaynak']; birimler: { ad: string; yillikButce: string | null }[]; sirketGeneli: string | null; birimsizDepartman: string | null }
async function yilinBirimButceleri(db: Db, yil: number, birimler: Ayarlar['birimler'], departmanlar: readonly { no: number; ad: string }[]): Promise<YilinBirimButceleri> {
  const onayli = await yilinAlimButcesi(db, yil);
  if (onayli !== null) {
    const departman = birimDepartmanlari(birimler, departmanlar);
    const tutar = new Map(onayli.birimler.map((b) => [b.birimNo, b.tutar])), eslenen = new Set(departman.values());
    const birimsiz = onayli.birimler.filter((b) => b.birimNo !== null && !eslenen.has(b.birimNo)).reduce((t, b) => t + Math.round(Number(b.tutar) * 100), 0);
    return {
      kaynak: { tur: 'yil', onay: onayli.onay }, sirketGeneli: tutar.get(null) ?? null, birimsizDepartman: birimsiz === 0 ? null : (birimsiz / 100).toFixed(2),
      birimler: birimler.map((b) => { const no = departman.get(b.ad); return { ad: b.ad, yillikButce: no === undefined ? null : tutar.get(no) ?? null }; }),
    };
  }
  // Bitmemiş yılın tutarı yazılabildiği sürece yazılan tutar geçerlidir; kayıt yalnız giriş kapalıyken ve bitmiş yılda okunur.
  const yazilabilir = yil >= Number((await s.bugun(db)).slice(0, 4)) && await eskiTutarKapaliYili(db, yil) === null;
  const kayit = yazilabilir ? [] : await s.butceKaydi(db, yil);
  const bos = { sirketGeneli: null, birimsizDepartman: null };
  return kayit.length > 0 ? { kaynak: { tur: 'kayit', onay: null }, ...bos, birimler: kayit } : { kaynak: { tur: 'eski', onay: null }, ...bos, birimler };
}
async function butceliAyar(db: Db): Promise<AyarlarCikisi> {
  const a = await ayarlariKur(db);
  const yil = Number((await s.bugun(db)).slice(0, 4));
  const departmanlar = await departmanListesi(db);
  const b = await yilinBirimButceleri(db, yil, a.birimler, departmanlar);
  const departman = birimDepartmanlari(a.birimler, departmanlar), butce = new Map(b.birimler.map((x) => [x.ad, x.yillikButce]));
  return {
    ...a, departmanlar, birimler: a.birimler.map((x) => ({ ...x, departmanNo: departman.get(x.ad) ?? null, gecerliButce: butce.get(x.ad) ?? null })),
    butceDurumu: { yil, kaynak: b.kaynak, kapaliYil: await eskiTutarKapaliYili(db, yil), sirketGeneli: b.sirketGeneli, birimsizDepartman: b.birimsizDepartman },
  };
}
// Bitmiş yılın kaydı bir kez alınır: sonradan yazılan tutar onun değildir.
export async function butceKaydiAl(db: Db, onaylananYil: number, bugun: string): Promise<void> {
  const yil = onaylananYil - 1;
  if (yil < Number(bugun.slice(0, 4)) && (await s.butceKaydiYillari(db)).includes(yil)) return;
  await s.butceKaydiAl(db, yil);
}

// Teklif seçicisi kayıtlı tedarikçilerin yanında firma kartlarını da sunar; sunucu da kayıtsız aktif tedarikçi firmayı kabul eder.
// Sınır, açılış cevabını tüm firma listesi kadar şişirmemek içindir; ada göre ilk 200 gelir.
const FIRMA_KARTI_SINIRI = 200;
async function firmaKartlari(db: Db, kayitli: ReadonlySet<number>): Promise<AcilisCevabi['firmaKartlari']> {
  const firmalar = (await tumFirmalar(db)).filter((f) => f.aktif && tedarikciOlabilirMi(f.tur) && !kayitli.has(f.id));
  const kart = await firmaKategoriAnahtarlari(db, firmalar.map((f) => f.id));
  return firmaKartiSec(firmalar.map((f) => ({ id: f.id, ad: f.ad, kartKategorileri: kart.get(f.id) ?? [] })), FIRMA_KARTI_SINIRI);
}

// SA3 a, 937 b: güncel kur ve faiz finanstan, bugünün ya da öncesinin son kaydı; finansta yoksa boş (sıfır uydurulmaz).
// 2238-1 c, 2238-3 c (ORAN_KULLANIMLARI): satın alma maliyeti finansın satış kuruyla; vade kredi faiziyle puanlanır, mevduat
// faizi yanında verilir. Oran yıllıktır; satın almanın hesabı aylık yüzdeyle sürer (yıllık / 12, sabit kur sütunu 3 basamak).
// Eski tek kur ve faiz tablolarına düşülmez: yeni tabloda yoksa boş (sıfır uydurulmaz).
const kurlar = (db: Db, gun: string) => kurCiftleri(db, gun, ORAN_KULLANIMLARI.satinAlmaMaliyeti.kur);
const kurGetir = (db: Db, pb: string, gun: string) => kurCiftiGetir(db, pb, gun, ORAN_KULLANIMLARI.satinAlmaMaliyeti.kur);
async function faizler(db: Db, gun: string, tur: FaizTuru = ORAN_KULLANIMLARI.satinAlmaVadesi.faizler[0]): Promise<Map<string, { aylikYuzde: string }>> {
  return new Map([...(await oranlar(db, tur, gun))].map(([pb, o]) => [pb, { aylikYuzde: yillikFaizdenAylik(Number(o.yillikYuzde)).toFixed(3) }]));
}

export async function ayarlariKur(db: Db): Promise<Ayarlar> {
  const a = await s.ayarlariOku(db);
  const bugun = await s.bugun(db);
  const finans = await kurlar(db, bugun);
  const finansFaizi = await faizler(db, bugun);
  const mevduat = await faizler(db, bugun, ORAN_KULLANIMLARI.satinAlmaVadesi.faizler[1]);
  // Finansın para birimleri yalnız hiç kaydedilmemiş ayarlara önerilir; kaydedilmiş listeden kaldırılan para birimi geri gelmez (borç 38).
  const oneri = a.surum === 1 ? finanstanEklenenKurlar(a.kurlar.map((k) => k.paraBirimi), new Set(finans.keys())) : [];
  const listeler = [...a.kurlar, ...oneri];
  const satirlar = listeler.map((k) => ({ ...k, aylikFaizYuzdesi: aylikFaiz(finansFaizi.get(k.paraBirimi)?.aylikYuzde), mevduatAylikFaizYuzdesi: aylikFaiz(mevduat.get(k.paraBirimi)?.aylikYuzde), kur: sade(finans.get(k.paraBirimi)?.kur ?? null) }));
  const tarihler = listeler.filter((k) => k.paraBirimi !== 'TRY').flatMap((k) => finans.get(k.paraBirimi)?.tarih ?? []).sort();
  // Şirket adı satın almanın değildir (1942 a): Sistem Ayarları > Firma adı'ndan okunur, burada değiştirilmez.
  const sirket = await sistemAyariOku(db, 'kabuk.kurum-adi');
  // 2397-6: rol adı sahibinden (kisiler); rolleri göremeyen satın almacı basamağın rolünü adıyla görür.
  const rolAdlari = a.onayLimitleri.some((l) => l.rolId != null) ? new Map((await rolSecenekleri(db)).map((r) => [r.id, r.ad])) : new Map<number, string>();
  // 3442-7b: basamağa yazılı kişiler adıyla (sahibinden); adı okunamayan kişi kimliğiyle kalır, sessizce düşmez.
  const kisiAd = await kisiAdlari(db, [...new Set(a.onayLimitleri.flatMap((l) => l.kisiIdleri))]);
  const onayLimitleri = a.onayLimitleri.map(({ kisiIdleri, ...l }) => ({
    ...l, rolAdi: l.rolId == null ? null : (rolAdlari.get(l.rolId) ?? null), kisiler: kisiIdleri.map((id) => ({ id, ad: kisiAd.get(id) ?? `Kişi #${id}` })),
  }));
  return { ...a, birimler: a.birimler as Ayarlar['birimler'], onayLimitleri, sirket, kurlar: satirlar, kurTarihi: tarihler[0] ?? null, dortGoz: await sistemAyariOku(db, 'satin-alma.dort-goz'),
    onayKademesi: await sistemAyariOku(db, 'satin-alma.onay-kademesi') };
}

// Birim boş olabilir (departmansız talep); doluysa ayarlardaki listede olmalı.
async function birimiDenetle(db: Db, birim: string | null): Promise<void> {
  if (birim !== null && !(await s.birimVarMi(db, birim))) throw gecersiz(ILETILER.birimYok(birim));
}

// Üretim emri boş bırakılabilir; yeni bağlanan emir açık olmalı. Bağı değişmeyen talep, emri sonradan kapansa da düzenlenir.
// 4391 (kullanıcı karar metni): partilere dağıtılmış ana emre (üst kayıt) yeni talep bağı kurulmaz, partilerden birine bağlanır.
async function emriDenetle(db: Db, emirId: number | null, eskiEmirId: number | null): Promise<void> {
  if (emirId === null || emirId === eskiEmirId) return;
  if ((await uretimEmriOzeti(db, emirId))?.ustKayit === true) throw cakisma(UST_KAYIT_ISLEM);
  if (!emirAcikMi((await emirDurumlari(db, [emirId])).get(emirId))) throw dogrulama(ILETILER.emirKapali, 'uretimEmriId');
}

export async function acikEmirSecenekleri(db: Db): Promise<AcikEmirlerCevabi> {
  const emirler = await talepEmirSecenekleri(db);
  const emirProjeleri = await emirlerinProjeleri(db, emirler.map((e) => e.id));
  const projeler = await projeOzetleri(db, [...emirProjeleri.values()]);
  const terminler = await emirMusteriTerminleri(db, emirler.map((e) => e.id));
  return { emirler: emirler.map((e) => ({ ...e, proje: talepProjesi({ uretimEmriId: e.id }, projeler, emirProjeleri), musteriTermini: terminler.get(e.id) ?? null })) };
}

// 4507 (madde 1): Talepler ve talep sayfası projeyi gösterir; emirli talepte emrin projesi.
type ProjeKaynagi = { id: string; projeId?: number | null; uretimEmriId: number | null };
// `firmaId` projenin müşterisidir; yalnız projeleri okuyana yazılır (talepFirmaAlanlari).
async function talepProjeleri(db: Db, talepler: readonly ProjeKaynagi[]): Promise<Map<string, { proje: ProjeKodAdi; firmaId: number | null } | null>> {
  const emirProjeleri = await emirlerinProjeleri(db, talepler.flatMap((t) => (t.uretimEmriId === null ? [] : [t.uretimEmriId])));
  const projeler = await firmaliProjeler(db, [...talepler.flatMap((t) => (t.projeId == null ? [] : [t.projeId])), ...emirProjeleri.values()]);
  return new Map(talepler.map((t) => [t.id, talepProjesi(t, projeler, emirProjeleri)]));
}
const kalemMusteriTerminleri = (db: Db, talepler: readonly Talebim[]): Promise<Map<number, string>> =>
  emirMusteriTerminleri(db, talepler.flatMap((b) => b.kalemler.flatMap((k) => (k.uretimEmriId == null ? [] : [k.uretimEmriId]))));
async function projeli(db: Db, t: ProjeKaynagi, b: Talebim): Promise<Talebim> {
  return { ...musteriTerminli(b, await kalemMusteriTerminleri(db, [b])), proje: (await talepProjeleri(db, [t])).get(t.id)?.proje ?? null };
}

async function talepEdeniDenetle(db: Db, k: Kullanici, id: number | null): Promise<number> {
  const talepEden = id ?? k.id;
  if (talepEden !== k.id && !(await kisiVarMi(db, talepEden))) throw dogrulama(ILETILER.kisiYok, 'talepEdenKisiId');
  return talepEden;
}

// SAT-01, SAT-06: numara sunucuda verilir; talep başkası adına açılabilir. Talep eden (yaz yok) yalnız taslak ya da teklif istenen
// hâlde, teklifsiz ve kararsız açar.
// Fiyat izi (S2) yazmadan sonra veritabanından okunan hâlle kurulur: kayda istemcinin değil saklananın değeri girer.
// İz yazıcısı zorunludur; fiyatı değişen kayıt izsiz geçemez.
type FiyatIziYazici = (satirlar: readonly FiyatIzi[]) => void;

function fiyatIziniYaz(izYaz: FiyatIziYazici, eski: Talep | null, sonra: Talep): Talep {
  const satirlar = fiyatIzleri(eski, sonra);
  if (satirlar.length > 0) izYaz(satirlar);
  return sonra;
}

// SAT-41: yeni teklif ya da firması değişen teklif aktif bir tedarikçi firmayla kurulur. Eski teklifin sonradan pasifleşen firması korunur:
// aynı talep yeniden kaydedilince geçmiş teklif reddedilmez. Firma kimliği satın alma tedarikçisiyle finans firmasında aynıdır (SA1).
async function teklifFirmalariniDenetle(db: Db, gelen: TalepYazimi['teklifler'], eskiler: ReadonlyMap<string, { firmaId: number | null }>): Promise<void> {
  const yeniler = gelen.flatMap((q) => (q.firmaId !== null && eskiler.get(q.id)?.firmaId !== q.firmaId ? [q.firmaId] : []));
  if (yeniler.length === 0) return;
  const firmalar = await firmaOzetleri(db, yeniler);
  if (yeniler.some((id) => !tedarikciOlabilir(firmalar.get(id) ?? null))) throw gecersiz(ILETILER.firmaPasif);
  // Kayıtsız firma teklif alınca Tedarikçiler'e puansız eklenir (2157-1 a: orta puan uydurulmaz); var olan kayıt değişmez.
  for (const firmaId of new Set(yeniler)) await s.tedarikciEkle(db, { firmaId, puan: null, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null });
}

// 4508 D4: teklif isteği de satın alma tedarikçisine bağlıdır (yabancı anahtar). Tedarikçi ekle penceresinde firma kartından ya da Logo'dan
// alınan firma seçilir; istek eklenince firma, teklif gibi, Tedarikçiler'e puansız eklenir. Var olan isteğin firması yeniden denetlenmez.
async function istekFirmalariniHazirla(db: Db, gelen: TalepYazimi['teklifIstekleri'], eskiler: readonly { firmaId: number }[]): Promise<void> {
  const bilinen = new Set(eskiler.map((i) => i.firmaId));
  const yeniler = [...new Set(gelen.map((i) => i.firmaId).filter((id) => !bilinen.has(id)))];
  if (yeniler.length === 0) return;
  const firmalar = await firmaOzetleri(db, yeniler);
  if (yeniler.some((id) => !tedarikciOlabilir(firmalar.get(id) ?? null))) throw gecersiz(ILETILER.firmaPasif);
  for (const firmaId of yeniler) await s.tedarikciEkle(db, { firmaId, puan: null, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null });
}

// B-001, B-010: kararı veren ve karar tarihi, senaryonun kişisi ve zamanı sunucunundur. Karar özü değişmediyse önceki kişi ve tarih
// korunur; yeni senaryo oturumdaki kişiyi ve sunucunun saatini alır, var olan senaryonun kişisi ve zamanı değişmez.
// SA3 a: döviz teklifinin kuru da burada yerleşir (kurallar `teklifKuru`); finansta o günün kuru yoksa kullanıcıdan istenir.
async function sunucuAlanlari(db: Db, k: Kullanici, t: TalepYazimi, eski: Talep | null, kararVereniKoru = false): Promise<TalepYazimi> {
  const eskiKarar = eski?.karar ?? null;
  const karar = t.karar === null ? null : eskiKarar !== null && (kararVereniKoru || !kararDegistiMi(eskiKarar, t.karar))
    ? { ...t.karar, kararVerenKisiId: eskiKarar.kararVerenKisiId, kararTarihi: eskiKarar.kararTarihi }
    : { ...t.karar, kararVerenKisiId: k.id, kararTarihi: await s.bugun(db) };
  const eskiSenaryolar = new Map((eski?.senaryolar ?? []).map((x) => [x.id, x]));
  const senaryolar = t.senaryolar.map((x) => {
    const e = eskiSenaryolar.get(x.id);
    return e ? { ...x, kisiId: e.kisiId, olusturma: e.olusturma } : { ...x, kisiId: k.id, olusturma: '' };
  });
  const eskiTeklifler = new Map((eski?.teklifler ?? []).map((q) => [q.id, q]));
  await teklifFirmalariniDenetle(db, t.teklifler, eskiTeklifler);
  await istekFirmalariniHazirla(db, t.teklifIstekleri, eski?.teklifIstekleri ?? []);
  const teklifler: TalepYazimi['teklifler'] = [];
  for (const q of t.teklifler) {
    const kaynak = teklifKuru(q, eskiTeklifler.get(q.id));
    if (kaynak.tur === 'hazir') { teklifler.push({ ...q, kur: kaynak.kur }); continue; }
    const kur = await kurGetir(db, kaynak.paraBirimi, kaynak.tarih);
    if (kur === null) throw dogrulama(ILETILER.kurYok(kaynak.paraBirimi, kaynak.tarih), 'teklifler');
    teklifler.push({ ...q, kur: kur.kur });
  }
  const gonderiliyor = t.durum === 'onayda' && eski?.durum !== 'onayda';
  const kilitli = karar === null ? null : { ...karar, oneriler: (gonderiliyor ? karar.oneriler : eskiKarar?.oneriler) ?? [], ...(await kurKilidiniKur(db, kurKilidiIsi(eski?.durum ?? null, t.durum, eskiKarar?.kurKilidi ?? null), teklifler, eskiKarar)) };
  // Ayarlar hiç kaydedilmemişse teklifin para birimi satırı yoktur; yazmadan önce eklenir (finansın kuruna dokunulmaz).
  await s.paraBirimleriniEkle(db, kullanilanParaBirimleri({ teklifler, karar: kilitli }));
  return { ...t, karar: kilitli, senaryolar, teklifler };
}

// 1096 a: sabit kur ve faiz sunucuda kurulur. Döviz teklifinin kuru finansın bugünkü kurudur, finansta yoksa o para birimindeki
// ilk teklifin kendi günündeki kuru; TRY 1. Faiz finansın bugünkü oranıdır, yoksa boş (vade hesaba katılmaz, söylenir).
type KurKilidi = Pick<NonNullable<TalepYazimi['karar']>, 'sabitKurlar' | 'kurKilidi'>;
async function kurKilidiniKur(db: Db, is: KurKilidiIsi, teklifler: TalepYazimi['teklifler'], eski: Talep['karar'] | null): Promise<KurKilidi> {
  if (is === 'kaldir') return { sabitKurlar: [], kurKilidi: null };
  if (is === 'koru') return { sabitKurlar: eski?.sabitKurlar ?? [], kurKilidi: eski?.kurKilidi ?? null };
  const bugun = await s.bugun(db);
  const finans = await kurlar(db, bugun);
  const faiz = await faizler(db, bugun);
  const sabitKurlar: KurKilidi['sabitKurlar'] = [];
  for (const q of teklifler) {
    if (sabitKurlar.some((x) => x.paraBirimi === q.paraBirimi)) continue;
    const kur = q.paraBirimi === 'TRY' ? '1' : sade(finans.get(q.paraBirimi)?.kur ?? null) ?? q.kur;
    if (kur !== null) sabitKurlar.push({ paraBirimi: q.paraBirimi, kur, aylikFaizYuzdesi: aylikFaiz(faiz.get(q.paraBirimi)?.aylikYuzde) });
  }
  return { sabitKurlar, kurKilidi: is === 'kilitle' ? new Date().toISOString() : null };
}

// 1096 a: onaydan siparişe geçerken kilit 7 günü ya da kur %3 sapmayı aşmamış ve onay kilitten sonra verilmiş olmalı.
async function kurKilidiniDenetle(db: Db, eski: Talep, yeni: TalepDurumu, yeniOnaylar: readonly Pick<Onay, 'sonuc'>[]): Promise<void> {
  const kilit = eski.karar?.kurKilidi ?? null;
  if (kilit === null || eski.durum !== 'onayda' || (yeni !== 'siparis_verildi' && yeni !== 'teslim_alindi')) return;
  if (!kilittenSonraOnayliMi(kilit, eski.onaylar, yeniOnaylar)) throw gecersiz(ILETILER.kilittenOnceOnay);
  const finans = await kurlar(db, await s.bugun(db));
  const guncel = new Map([...finans.entries()].map(([p, k]) => [p, k.kur] as const));
  const red = kurKilidiReddi(kilit, eski.karar?.sabitKurlar ?? [], guncel, Date.now());
  if (red !== null) throw gecersiz(red);
}

// SAT-75: kaleme yeni bağlanan katalog kaleminin kartı satın alınabilir türde olmalı. Bağı değişmeyen kalem denetlenmez
// (kart sonradan değişse de eski talep düzenlenir); katalog kalemi bulunamazsa ya da kartsızsa karar burada verilmez.
// 257 a: kartı ya da birimi değişen kalem kartın birimiyle girilir; yeni bağlanan kart satın alınabilir olmalıdır.
type KalemOzu = { id: string; katalogId: string | null; ad: string; birim: string };
async function kalemKartlariniDenetle(db: Db, kalemler: readonly KalemOzu[], eskiler: readonly KalemOzu[]): Promise<void> {
  const eski = new Map(eskiler.map((x) => [x.id, x]));
  const yeniBaglar = new Set(kalemler.flatMap((x) => (x.katalogId !== null && eski.get(x.id)?.katalogId !== x.katalogId ? [x.katalogId] : [])));
  const idler = [...new Set(kalemler.flatMap((x) => (x.katalogId !== null && (yeniBaglar.has(x.katalogId) || eski.get(x.id)?.birim !== x.birim) ? [x.katalogId] : [])))];
  if (idler.length === 0) return;
  const baglar = await s.katalogMalzemeNolari(db, idler);
  const nolar = baglar.flatMap((x) => (x.no === null ? [] : [x.no]));
  const kartlar = await malzemeOzetleri(db, nolar);
  const taslaklar = await onaysizKartDurumlari(db, nolar);
  const kartBirimi = new Map<string, string>();
  for (const b of baglar) {
    const kart = b.no === null ? undefined : kartlar.get(b.no);
    const red = kart === undefined || !yeniBaglar.has(b.id) ? null : onaysizKartReddi(kart, taslaklar.get(b.no!), satinAlinabilirKartReddi);
    if (red !== null) throw dogrulama(red, 'kalemler');
    kartBirimi.set(b.id, kart?.birim ?? '');
  }
  const red = kartBirimiReddi(kalemler, eskiler, kartBirimi);
  if (red !== null) throw gecersiz(red);
}

function istekKalemleriniDenetle(t: Parameters<typeof teklifIstegiKalemReddi>[0], eski: Parameters<typeof teklifIstegiKalemReddi>[1]): void {
  const red = teklifIstegiKalemReddi(t, eski);
  if (red !== null) throw red.bicim ? dogrulama(red.ileti, 'teklifIstekleri') : gecersiz(red.ileti);
}

// 4416 a: talep onayı açıkken yeni talep onaya düşer (Logo'dan ve güncelleme talebi dahil; hepsi bu yoldan açılır). Açılışta teklif, teklif
// isteği ve karar taşınmaz: onaysız talepte satın alma adımı yetkisiz yazmadır (Durdur).
async function acilisOnayi<T extends TalepYazimi>(db: Db, t: T): Promise<T> {
  if (!(await sistemAyariOku(db, 'satin-alma.talep-onayi'))) return t;
  if (t.teklifler.length > 0 || t.teklifIstekleri.length > 0 || t.karar !== null) throw gecersiz(ILETILER.talepOnayinda);
  return { ...t, durum: 'talep_onayda' };
}

// Onaya düşen talebin ilk kaydı açanın gönderimidir; her açılış yolu bunu yazar.
async function acilisGonderiminiYaz(db: Db, k: Kullanici, t: TalepYazimi, no: string): Promise<void> {
  if (t.durum !== 'talep_onayda') return;
  await onayaGonder(db, k, { ...t, no });
}
// 1. onayı (planlama) isteyen kategoride talep önce Planlama Müdürü'ne gider, 2. onaycı 1. onaydan sonra haber alır. Hangi onayın istendiği
// gönderim satırında kalır: ayar sonradan değişse de yoldaki talebin yolu değişmez. Gönderenin 1. onay yetkisi olsa da onay kendiliğinden
// yazılmaz: kendi satırını Onaylar'da görür (bildirimGonder) ve kararı ayrıca verir.
async function onayaGonder(db: Db, k: Kullanici, t: BildirilenTalep & Pick<TalepYazimi, 'kategori'>): Promise<void> {
  const ister = await planlamaOnayiIster(db, t.kategori ?? null);
  await s.talepOnayiEkle(db, t.id, 'gonder', k.id, '', null, false, null, ister ? 'planlama_bekliyor' : null);
  await talepOnayiniBildir(db, k, t, ister ? 'planlama' : 'onay');
}
// 4420 E2: talep onayı satın alma onayının bildirim türlerini kullanır (alıcı ve anahtar aynı; tür varsayılan kapalı). Kaynak kimliği
// ":talep-onayi" ile ayrılır: aynı talebin sonraki seçim onayı ayrı görevdir.
type BildirilenTalep = Pick<TalepYazimi, 'id' | 'baslik' | 'oncelik' | 'ihtiyacTarihi' | 'kalemler' | 'uretimEmriId'> & { no: string };
const taleplerimYolu = (id: string) => `/taleplerim?talep=${encodeURIComponent(id)}` as const;
const talepOnayiKaynagi = (id: string) => `${id}:talep-onayi`;
// 1. ve 2. onay ayrı görevdir. Karar ikisini de kapatır: 1. onay beklenmeden verilen 2. onayda planlamanın görevi de biter.
const ONAY_GOREVI = {
  planlama: { tur: 'satin-alma.planlama-onayi-bekliyor', islem: ISLEM.planlamaOnayi, baslik: '1. onay (planlama) bekleyen talep', kaynak: (id: string) => `${id}:planlama-onayi` },
  onay: { tur: 'satin-alma.talep-onay-bekliyor', islem: ISLEM.onayla, baslik: 'Onay bekleyen talep', kaynak: talepOnayiKaynagi },
} as const;
type GorevKarari = NonNullable<Parameters<typeof bildirimKapat>[1]['karar']>;
async function talepOnayiGorevleriniKapat(db: Db, id: string, karar: GorevKarari, hangileri: readonly OnaySirasi[] = ['planlama', 'onay']): Promise<void> {
  for (const x of hangileri) await bildirimKapat(db, { tur: ONAY_GOREVI[x].tur, kaynakKimlik: ONAY_GOREVI[x].kaynak(id), karar });
}
// SAT-EP-1: onay e-postasının ayrıntısı; kalem kodu karttan, işlemi yapan ve üretim emri numarası sahibinden okunur.
async function epostaKodlari(db: Db, kalemler: readonly { katalogId: string | null }[]): Promise<Map<string, string>> {
  const baglar = await s.katalogMalzemeNolari(db, [...new Set(kalemler.flatMap((x) => (x.katalogId === null ? [] : [x.katalogId])))]);
  const kartlar = await malzemeOzetleri(db, baglar.flatMap((x) => (x.no === null ? [] : [x.no])));
  return new Map(baglar.flatMap((x) => { const kart = x.no === null ? undefined : kartlar.get(x.no); return kart === undefined ? [] : [[x.id, kart.kod] as const]; }));
}
const yapanAdi = async (db: Db, k: Kullanici): Promise<string | null> => (await kisiAdlari(db, [k.id])).get(k.id) ?? null;
async function onayEpostaEki(db: Db, k: Kullanici, g: Pick<OnayEpostasiGirdisi, 'varyant' | 'talep' | 'firmalar' | 'bagliKayit'>): Promise<EpostaEki> {
  return { ayrinti: onayEpostasi({ ...g, kodlar: await epostaKodlari(db, g.talep.kalemler), yapan: await yapanAdi(db, k) }) };
}
const talepSahipleri = (t: Pick<Talep, 'acanKisiId' | 'talepEdenKisiId'>): number[] => [...new Set([t.acanKisiId, ...(t.talepEdenKisiId === null ? [] : [t.talepEdenKisiId])])];
// SAT-EP-2: satın almacının "sipariş bekliyor" görevi talebin hâlinden eşitlenir; sipariş verilince, öneri onaya düşünce, talep iptal
// edilince ya da onaydan dönünce kapanır, öneri reddedilince yeniden açılır.
async function siparisGoreviniEsitle(db: Db, k: Kullanici, once: Talep, sonra: Talep): Promise<void> {
  const acik = siparisBekliyorMu(sonra);
  if (acik === siparisBekliyorMu(once)) return;
  const kaynakKimlik = `${sonra.id}:siparis-bekliyor`;
  if (!acik) { await bildirimKapat(db, { tur: 'satin-alma.siparis-bekliyor', kaynakKimlik }); return; }
  await bildirimGonder(db, {
    tur: 'satin-alma.siparis-bekliyor', kayitNo: sonra.no, baslik: `Sipariş bekleyen talep: ${sonra.no}`, metin: sonra.baslik,
    yol: `/satin-alma/talepler?talep=${encodeURIComponent(sonra.id)}`, kaynakKimlik, haric: k.id,
    eposta: await onayEpostaEki(db, k, { varyant: null, talep: sonra, firmalar: await kararFirmalari(db, sonra) }),
  });
}
// 5046: satın almanın onaya gönderdiği önerinin (tedarikçi seçimi, sipariş, sipariş değişikliği) sonucu önerene gider; karar veren almaz.
async function oneriSonucunuBildir(db: Db, k: Kullanici, t: Pick<Talep, 'id' | 'no' | 'baslik'>, g: { ne: string; anahtar: string; sonuc: 'onay' | 'ret'; onerenKisiId: number; neden: string | null }): Promise<void> {
  await bildirimGonder(db, {
    tur: g.sonuc === 'onay' ? 'satin-alma.oneri-onaylandi' : 'satin-alma.oneri-reddedildi', kayitNo: t.no,
    baslik: `${g.sonuc === 'onay' ? 'Onaylanan' : 'Reddedilen'} ${g.ne}: ${t.no}`, metin: kararMetni(t.baslik, g.neden),
    yol: `/satin-alma/talepler?talep=${encodeURIComponent(t.id)}`, kaynakKimlik: `${t.id}:${g.anahtar}`, kisiler: [g.onerenKisiId], haric: k.id,
  });
}
async function siparisVerildiBildir(db: Db, k: Kullanici, t: Talep): Promise<void> {
  const siparisler = t.karar?.siparisler ?? [];
  await bildirimGonder(db, {
    tur: 'satin-alma.siparis-verildi', kayitNo: t.no, baslik: `Siparişi verilen talep: ${t.no}`, metin: t.baslik, yol: taleplerimYolu(t.id),
    kaynakKimlik: `${t.id}:siparis-verildi:${String(t.onaylar.length)}`, kisiler: talepSahipleri(t), haric: k.id,
    eposta: { ayrinti: siparisEpostasi({
      siparisler, kalemler: t.kalemler, firmalar: await teklifFirmalari(db, t.teklifler, siparisler.map((x) => x.teklifId)),
      kodlar: await epostaKodlari(db, t.kalemler), yapan: await yapanAdi(db, k),
    }) },
  });
}
async function talepOnayiniBildir(db: Db, k: Kullanici, t: BildirilenTalep, sira: OnaySirasi): Promise<void> {
  const g = ONAY_GOREVI[sira];
  await bildirimGonder(db, {
    tur: g.tur, kayitNo: t.no, baslik: `${g.baslik}: ${t.no}`, metin: t.baslik, yol: talepOnayiYolu(t.id),
    kaynakKimlik: g.kaynak(t.id), haric: k.id, kisiler: await etkinVekiller(db, g.islem),
    alanlar: olayAlanlari(g.tur, { oncelik: t.oncelik, ihtiyaca_kalan_gun: kalanGun(t.ihtiyacTarihi, Date.now()) }),
    eposta: await onayEpostaEki(db, k, { varyant: 'talep', talep: t, bagliKayit: t.uretimEmriId === null ? null : (await emirNolari(db, [t.uretimEmriId])).get(t.uretimEmriId) ?? null }),
  });
}

// 4533 a, 4701 a: kalemlerinden birinin kartı hiç onaylanmadıysa (onay bekliyor, geri çekildi ya da reddedildi) talep onayı, satın alma adımı
// (teklif isteği, teklif, karar), sipariş ve birleştirme durur. Gerekçe (Durdur): kart reddedilirse teklif ve sipariş geçersiz karta bağlanır.
// Sipariş önerisi onayı ve parçalı onaya gönderme talep kaydından (talepKaydet) geçer; kapı orada tutar, ayrıca denetlenmez.
async function kartBeklemesiniDenetle(db: Db, kalemler: readonly { katalogId: string | null }[]): Promise<void> {
  const idler = [...new Set(kalemler.flatMap((x) => (x.katalogId === null ? [] : [x.katalogId])))];
  if (idler.length === 0) return;
  const nolar = (await s.katalogMalzemeNolari(db, idler)).flatMap((x) => (x.no === null ? [] : [x.no]));
  const taslaklar = await onaysizKartDurumlari(db, nolar);
  if (taslaklar.size === 0) return;
  const kartlar = await malzemeOzetleri(db, [...taslaklar.keys()]);
  const kod = (no: number) => kartlar.get(no)?.kod ?? String(no);
  const red = [...taslaklar].find(([, d]) => d === 'reddedildi');
  if (red !== undefined) throw cakisma(ILETILER.kartReddedildi(kod(red[0])));
  throw cakisma(ILETILER.kartOnayBekliyor([...taslaklar.keys()].map(kod)));
}

// Tam talep formu: satın alma kategorisiz de açar (Logo'dan gelen ve birleşen talep gibi); öteki talep açanda kategori zorunludur.
export async function talepFormdanAc(db: Db, k: Kullanici, g: TalepYazimi, izYaz: FiyatIziYazici): Promise<TalepCikisi> {
  const kategori = g.kategori ?? null;
  if (kategori !== null || !k.islemler.includes(ISLEM.yaz)) await acilisKategorisiniDenetle(db, k, kategori, null);
  return talepAc(db, k, g, izYaz);
}
// siparisNo, talepNo: siparişe ya da talebe önceden ayrılmış numara (4763). talepOnayisiz: sipariş Logo'da verilmiştir (logodanSiparisAc); talep onayı satın alma adımından öncedir, verilmiş siparişe uygulanmaz (4542).
export async function talepAc(db: Db, k: Kullanici, gelen: TalepYazimi, izYaz: FiyatIziYazici, secenek: { talepOnayisiz?: true; siparisNo?: string; talepNo?: string } = {}): Promise<TalepCikisi> {
  if (!k.islemler.includes(ISLEM.yaz) && (!talepEdenDurumu(gelen.durum) || gelen.teklifler.length > 0 || gelen.karar !== null)) {
    throw yetkiYok(ILETILER.yalnizTaslak);
  }
  // B-002: açılış taslaktan geçiştir; onaya ve siparişe açılışta geçilmez.
  if (!gecisVarMi('taslak', gelen.durum)) throw gecersiz(ILETILER.acilisDurumu);
  if (!secenek.talepOnayisiz && (gelen.karar?.siparisler ?? []).length > 0) throw gecersiz(ILETILER.onaysizSiparis);
  const esikRed = basamakEsigiReddi(gelen);
  if (esikRed !== null) throw gecersiz(esikRed);
  istekKalemleriniDenetle(gelen, null);
  // Talep onayı reddi firma denetiminden önce gelir: onaya düşecek talepte istek yazılmaz, firma denetlenmez.
  const t = await sunucuAlanlari(db, k, secenek.talepOnayisiz ? gelen : await acilisOnayi(db, gelen), null);
  await kalemKartlariniDenetle(db, t.kalemler, []);
  if (satinAlmaAdimiDegisti(null, t)) await kartBeklemesiniDenetle(db, t.kalemler);
  const talepEden = await talepEdeniDenetle(db, k, t.talepEdenKisiId);
  await birimiDenetle(db, t.birim);
  await emriDenetle(db, t.uretimEmriId, null);
  await projeyiDenetle(db, t, null);
  const no = secenek.talepNo ?? await talepNoAyir(db, t.kategori ?? null), genelProje = await genelProjeyeMi(db, t.projeId);
  await kisitKorumali({}, () => s.talepEkle(db, t, no, talepEden, k.id, genelProje), { CAKISMA: ILETILER.talepVar });
  await acilisGonderiminiYaz(db, k, t, no);
  await s.altKayitlariYaz(db, t, secenek.siparisNo === undefined ? siparisNoVerici(db) : () => Promise.resolve(secenek.siparisNo!), rfqNoVerici(db));
  await istekSecimIziniYaz(db, k, t.id, t.teklifIstekleri, []);
  await siparisRevizyonlariniYaz(db, t.id);
  for (const h of t.hareketler) await s.hareketEkle(db, t.id, h.id, h.metin, k.id);
  return gorunen(k, fiyatIziniYaz(izYaz, null, (await talepOku(db, t.id))!));
}

// #375: talep edenin eline geçen her talep onun görünümüyle döner (teklif, fiyat, tedarikçi, karar yok).
// 3401-1 a: tam gören ama fiyat görmeyen (planlama) fiyatsız görünümü alır.
// 3574-1: onay bekleyen sipariş fiyat taşır; yalnız fiyat gören tam okuyucuya gelir.
// 3574-2a (S5): sipariş değişikliği geçmişi fiyat ve tutar taşır; fiyat görmeyen okuyucuya gelmez.
// 4658 D2: iptal izinin tutarı da fiyattır.
const izTutarsiz = <T extends { iptalEdilenSiparisler?: Talep['iptalEdilenSiparisler'] }>(t: T): T =>
  (t.iptalEdilenSiparisler === undefined ? t : { ...t, iptalEdilenSiparisler: t.iptalEdilenSiparisler.map((x) => ({ ...x, tutar: null })) });
const gecmissiz = <T extends { karar: Talep['karar']; iptalEdilenSiparisler?: Talep['iptalEdilenSiparisler'] }>(t: T): T =>
  izTutarsiz(t.karar === null ? t : { ...t, karar: { ...t.karar, siparisler: t.karar.siparisler.map(({ degisiklikler: _d, ...x }) => (x.onaysizTedarikci == null ? x : { ...x, onaysizTedarikci: { ...x.onaysizTedarikci, gerekce: null } })) } });
const gorunen = (k: Kullanici, t: Talep): TalepCikisi =>
  (tamGorurMu(k.islemler) ? (fiyatGorurMu(k.islemler) ? t : gecmissiz({ ...fiyatsizGorunum(t, k.id), siparisOnerisi: null })) : gecmissiz({ ...talepEdenGorunumu(t, k.id), siparisOnerisi: null }));
// 2414 a madde 6: birleştirilmiş kaynak talep, talep edene kendi kalemleriyle (birleşik talepten süzülmüş) görünür.
const kaynakGorunumu = (t: Talep, kisiId: number, birlesenler: ReadonlyMap<string, Talep>): Talep =>
  gecmissiz({ ...talepEdenGorunumu(t, kisiId, t.birlesme == null ? undefined : birlesenler.get(t.birlesme.talepId)), siparisOnerisi: null });

// #375: ana sayfadaki "Taleplerim" (kapsam "benim"): yalnız kişinin açtığı ya da adına açılan talepler, yeniden eskiye.
// 4414 (C1, 2): Talepler (kapsam "hepsi") bütün talepleri gösterir; başkasının talebi izin listesinden kurulur (herkesGorunumu).
export async function taleplerim(db: Db, k: Kullanici, sinir: number, kapsam: 'benim' | 'hepsi' = 'benim', sonra?: string): Promise<TaleplerimCevabi> {
  const ayrac = sonra?.indexOf('|') ?? -1;
  const { satirlar, toplam, devamVar } = await s.talepSayfasiOku(db, kapsam === 'hepsi' ? null : k.id, sinir,
    sonra === undefined ? null : { olusturma: sonra.slice(0, ayrac), no: sonra.slice(ayrac + 1) });
  const son = satirlar.at(-1);
  const { talepler, birlesenler } = await birlesmeyleKur(db, satirlar);
  const butun = [...talepler, ...birlesenler.values()];
  const baglar = await kalemBagGorunumu(db, butun.map((t) => t.id));
  const gorunenler = talepler.map((t) => kaynakGorunumu(t, k.id, birlesenler));
  const karsiliklar = await kalemKarsiliklari(db, gorunenler);
  const ozellikler = await kalemOzellikleri(db, gorunenler);
  const kabuller = await kalemKabulleri(db, gorunenler);
  // Şartlı alternatifler görünümden önce (teklifli tam talepten) alınır; birleştirilmiş kaynak talepte teklif birleşik taleptedir.
  const sartli = new Map(talepler.flatMap((t) => [...sartliAlternatifler(t)]));
  // Sipariş termini ve gelen yalnız tarih ve miktardır (fiyat yok); birleştirilmiş kaynak talepte sipariş birleşik taleptedir.
  const siparisTerminleri = kalemSiparisTerminleri(butun);
  const gelenler = await kalemGelenleri(db, butun);
  const bekleyenler = kalemBekleyenleri(butun);
  const kapanislar = kalemKapanislari(butun.flatMap((t) => t.karar?.siparisler ?? []));
  const projeler = await talepProjeleri(db, talepler);
  const incelemeler = await talepIncelemeleri(db, talepler);
  const sayilar = await s.talepSayilari(db, talepler.map((t) => t.id));
  const dortGoz = await sistemAyariOku(db, 'satin-alma.dort-goz');
  const izler = await talepIzleri(db, talepler);
  const taban = gorunenler.map((t) => talebim(t, baglar, karsiliklar, ozellikler, kabuller, sartli, siparisTerminleri, gelenler, bekleyenler, kapanislar));
  const musteriTerminleri = await kalemMusteriTerminleri(db, taban);
  const duzenlemeler = await duzenlemeEkleri(db, k, talepler);
  const sorumlular = await kategoriSorumlulari(db, talepler.map((t) => t.kategori ?? null));
  const firmaAlanlari = await talepFirmaAlanlari(db, k, talepler, birlesenler, projeler);
  return {
    talepler: talepler.map((t, i) => {
      const sorumlu = sorumlular.get(t.kategori ?? '');
      const b = { ...musteriTerminli(taban[i]!, musteriTerminleri), ...duzenlemeler.get(t.id), onayAdimlari: onayAdimlari(t.talepOnaylari ?? []),
        statu: tamTalepStatusu(t, t.birlesme == null ? undefined : birlesenler.get(t.birlesme.talepId)), ...talepEkAlanlari(t, gorunenler[i]!, k, birlesenler, baglar, dortGoz), proje: projeler.get(t.id)?.proje ?? null, ...firmaAlanlari.get(t.id),
        inceleme: incelemeler.get(t.id) ?? null, ...(sayilar.has(t.id) ? { sayi: sayilar.get(t.id)! } : {}) };
      return { ...(b.benim ? b : baskasininTalebi(b, k.islemler)), iz: izler[i]!, onaylar: talebinOnaylari(t.talepOnaylari ?? []),
        satinAlmaSorumlusu: sorumlu === undefined ? null : { ad: sorumlu.ad, benim: sorumlu.id === k.id } };
    }),
    toplam, ...(devamVar && son !== undefined ? { sonraki: `${son.olusturma}|${son.no}` } : {}),
  };
}
// 5449: Talepler'de tedarikçi ve müşteri adıyla aramak için. Alan yalnız yetkilide kurulur, sonradan süzülmez: talebin sahibi de yetkisizse
// almaz. Tedarikçiyi süreç penceresinde firmayı gören, müşteriyi projeleri okuyan görür (5441 ile aynı).
async function talepFirmaAlanlari(db: Db, k: Kullanici, talepler: readonly Talep[], birlesenler: ReadonlyMap<string, Talep>,
  projeler: ReadonlyMap<string, { firmaId: number | null } | null>): Promise<Map<string, Pick<Talebim, 'tedarikciler' | 'musteri'>>> {
  const firmaGorur = surecIzni(k.islemler, false).firma;
  const projeOkur = PROJE_OKUMA_ISLEMLERI.some((i) => islemVarMi(k, i));
  const iptaller = firmaGorur ? await s.siparisIptalIzleriOku(db, talepler.map((t) => t.id)) : [];
  const firmalar = new Map(!firmaGorur ? [] : talepler.map((t) => {
    const birlesen = t.birlesme == null ? undefined : birlesenler.get(t.birlesme.talepId);
    const kendi = birlesen === undefined ? null : new Set(birlesen.kaynaklar?.find((x) => x.talepId === t.id)?.kalemIdleri ?? []);
    return [t.id, talepFirmalari(birlesen ?? t, iptaller.filter((x) => x.talepId === t.id), kendi)] as const;
  }));
  const musterisi = (t: Talep): number | null => (projeOkur ? projeler.get(t.id)?.firmaId ?? null : null);
  const adlar = await firmaAdlari(db, [...new Set([...[...firmalar.values()].flat().map((x) => x.firmaId), ...talepler.map(musterisi)].filter((x) => x !== null))]);
  return new Map(talepler.map((t) => {
    const musteriId = musterisi(t);
    return [t.id, { ...(firmaGorur ? { tedarikciler: firmaAdListesi(firmalar.get(t.id) ?? [], adlar) } : {}),
      ...(projeOkur ? { musteri: musteriId === null ? null : adlar.get(musteriId) ?? null } : {}) }];
  }));
}
// 5124: kişinin bu talepte onayı kaldırıp kaldıramayacağı ve bütün alanları düzenleyip düzenleyemeyeceği; liste ve düzenleme cevabı aynı kuraldan okur.
const talepSahibiMi = (t: Pick<Talep, 'acanKisiId' | 'talepEdenKisiId'>, k: Kullanici): boolean => t.acanKisiId === k.id || t.talepEdenKisiId === k.id;
const onayiKaldirir = (k: Kullanici): boolean => kendiYetkisi(k, ISLEM.yaz) || kendiYetkisi(k, ISLEM.onayla);
async function duzenlemeEkleri(db: Db, k: Kullanici, talepler: readonly Talep[]): Promise<Map<string, Partial<Talebim>>> {
  const onayAyari = await sistemAyariOku(db, 'satin-alma.talep-onayi');
  const yaz = k.islemler.includes(ISLEM.yaz);
  const logodakiler = onayiKaldirir(k) ? await s.fisiLogodaTalepler(db, talepler.map((t) => t.id)) : new Set<string>();
  const turler = await talepTurleri(db, talepler);
  const duzenler = (t: Talep) => k.islemler.includes(ISLEM.talepAc) && talebimDuzenlenirMi(t, { sahip: talepSahibiMi(t, k), yaz, onayAyari });
  const cevrilen = talepler.filter((t) => t.kalemler.some((x) => !adetMi(x.birim)) && duzenler(t));
  const adetler = cevrilen.length === 0 ? new Map<string, number>()
    : await fasonAdetleri(db, cevrilen.flatMap((t) => t.kalemler), await s.kalemBaglariOku(db, cevrilen.map((t) => t.id)));
  return new Map(talepler.map((t) => {
    const kalkti = t.durum === 'talep_onayda' ? onayiKaldirildi(t.talepOnaylari ?? []) : null;
    const yeniden = t.durum === 'talep_onayda' ? yenidenOnay(t.talepOnaylari ?? []) : null;
    const neden = onayiKaldirir(k)
      ? onayKaldirmaReddi(t, { onayAyari, fisLogoda: logodakiler.has(t.id), guncellemeAcik: guncellemeAcikMi(t.guncellemeGrubu, t.id) }) : undefined;
    const acik = duzenler(t);
    const fasonlar = t.kalemler.flatMap((x) => { const adet = adetler.get(x.id); return adet === undefined ? [] : [[x.id, adet] as const]; });
    return [t.id, {
      duzenlenebilir: acik,
      ...(kalkti === null ? {} : { onayiKaldirildi: { ...kalkti, surdur: !onayAyari } }),
      ...(yeniden === null ? {} : { yenidenOnay: yeniden }),
      ...(neden === undefined ? {} : { onayKaldirma: { neden, fiyatOnayi: fiyatOnayiVarMi(t) } }),
      ...(!acik ? {} : { duzenleme: {
        tur: turler.get(t.id) ?? 'malzeme', birim: t.birim, talepEdenKisiId: t.talepEdenKisiId, talepEdenDegisir: yaz, uretimEmriId: t.uretimEmriId, projeId: t.projeId ?? null,
        teklifVar: t.teklifler.length > 0, istekGitti: t.teklifIstekleri.some((r) => r.gonderim !== null),
        ...(fasonlar.length === 0 ? {} : { fasonAdetleri: Object.fromEntries(fasonlar) }),
      } }),
    }];
  }));
}
// Talebin türü saklanmaz: fason bağı fason, alınan hizmet kartı ya da kartsız hizmet kalemi hizmet, gerisi malzeme talebidir.
async function talepTurleri(db: Db, talepler: readonly Talep[]): Promise<Map<string, TalepTuru>> {
  const baglar = talepler.length === 0 ? [] : await s.kalemBaglariOku(db, talepler.map((t) => t.id));
  const fason = new Set(baglar.filter((b) => b.isEmriId !== null || b.dieId !== null).map((b) => b.talepId));
  const nolar = new Map((await s.katalogMalzemeNolari(db, [...new Set(talepler.flatMap((t) => t.kalemler.flatMap((x) => (x.katalogId === null ? [] : [x.katalogId]))))])).map((r) => [r.id, r.no]));
  const kartlar = await malzemeOzetleri(db, [...nolar.values()].flatMap((n) => (n === null ? [] : [n])));
  const hizmetMi = (x: Talep['kalemler'][number]) => (x.katalogId === null ? x.kategori === KARTSIZ_KATEGORI.hizmet : kartlar.get(nolar.get(x.katalogId) ?? -1)?.tur === 'hizmet');
  return new Map(talepler.map((t) => [t.id, fason.has(t.id) ? 'fason' : t.kalemler.some(hizmetMi) ? 'hizmet' : 'malzeme']));
}
// 4665: taslak talep İşlemde; onay bekleyen talep süre dolunca İşleme alınmadı. Süre "talep onayı bekleme süresi" ayarından (iş günü),
// sayım son onaya gönderimden (gönder kaydı; kaydı olmayan eski talepte durum zamanından). İşleme alan kaydı (4507) ayrıca taşınır.
async function talepIncelemeleri(db: Db, talepler: readonly Pick<Talep, 'id' | 'durum'>[]): Promise<Map<string, NonNullable<Talebim['inceleme']>>> {
  const ilgili = talepler.filter((t) => t.durum === 'taslak' || t.durum === 'talep_onayda');
  if (ilgili.length === 0) return new Map();
  const satirlar = await s.talepIncelemeleriOku(db, ilgili.map((t) => t.id));
  const onayda = ilgili.filter((t) => t.durum === 'talep_onayda').map((t) => t.id);
  const sonKayit = new Map<string, { tur: string; zaman: string }>();
  for (const o of await s.talepOnaylariOku(db, onayda)) if (o.onayKaldirma !== 'duzenleme') sonKayit.set(o.talepId, o);
  const durumu = new Map(ilgili.map((t) => [t.id, t.durum]));
  const gonderGunu = (r: (typeof satirlar)[number]) => {
    const o = sonKayit.get(r.talepId);
    return tesisGunu(o?.tur === 'gonder' ? new Date(o.zaman) : r.durumZamani);
  };
  const bugun = await s.bugun(db);
  const ilk = satirlar.map(gonderGunu).reduce((a, b) => (b < a ? b : a), bugun);
  const isGunleri = haftaIciGunleri(ilk, bugun, new Set((await resmiTatilGunleri(db, ilk, bugun)).map((x) => x.tarih)));
  const sure = await sistemAyariOku(db, 'satin-alma.hatirlatma-taslak-bekliyor');
  const adlar = await kisiAdlari(db, satirlar.flatMap((r) => (r.inceleyenKisiId === null ? [] : [r.inceleyenKisiId])));
  return new Map(satirlar.flatMap((r) => {
    const durum = durumu.get(r.talepId)!;
    const o = sonKayit.get(r.talepId);
    const d = incelemeDurumu({ durum, onayBekliyor: o === undefined || o.tur === 'gonder', gonderGunu: gonderGunu(r) }, bugun, sure, isGunleri);
    return d === null ? [] : [[r.talepId, { ...d, inceleyenAdi: r.inceleyenKisiId === null ? null : (adlar.get(r.inceleyenKisiId) ?? null), zaman: r.incelemeZamani?.toISOString() ?? null }]];
  }));
}
// Rolünde satin-alma.yaz olan (bayraklı rolün bütün işlemleri ve ek işlem sayılmaz) ya da vekaletle alan kişi işleme alır (Risk T2-1, T2-2).
async function isleyenMi(db: Db, k: Kullanici): Promise<boolean> {
  return (k.vekaletIslemleri ?? []).includes('satin-alma.yaz') || await rolIslemiVar(db, k.id, 'satin-alma.yaz');
}
export async function talepIncele(db: Db, k: Kullanici, id: string): Promise<{ islendi: boolean }> {
  if ((await s.talepIncelemeleriOku(db, [id])).length === 0) throw bulunamadi(ILETILER.talepYok);
  if (!(await isleyenMi(db, k))) return { islendi: false };
  await talepGoreviGoruldu(db, id, k.id);
  if (!(await s.talepIncele(db, id, k.id))) return { islendi: false };
  await s.hareketEkle(db, id, randomUUID(), `İşleme alındı: ${k.ad}`, k.id);
  return { islendi: true };
}
// Satın almanın kendi açtığı ya da birleştirdiği talep açılışta işlemdedir. Satın almanın görevi talep onaydan geçince düşer; onay
// istenmeyen talepte açılışta.
export async function acilistaIncele<T extends { id: string; no: string; durum: TalepDurumu; kategori?: string | null | undefined }>(db: Db, k: Kullanici, t: T): Promise<T> {
  if (await isleyenMi(db, k)) await s.talepIncele(db, t.id, k.id);
  if (t.durum === 'taslak') await talepGoreviniAc(db, t, { acan: k.id, yapan: k.id });
  return t;
}
async function kalemGelenleri(db: Db, talepler: readonly Talep[]): Promise<Map<string, string | null>> {
  const satirlar = await s.gelenSatirlari(db, talepler.map((t) => t.id));
  return new Map(talepler.flatMap((t) => t.kalemler).map((x) => [x.id, kalemGeleni(x.birim, satirlar.filter((r) => r.kalemId === x.id))]));
}
// 4414: Talepler satırının talep eden, öncelik, sebep, teklif sayıları, RFQ ve sipariş numarası; birleştirilmiş kaynakta birleşik talepten.
// 4417: kararOnayli talebin kendi durumu ve onaylarından; sipariş kuralı (siparisReddi) da aynı kararOnayliMi ile ölçer.
function talepEkAlanlari(
  t: Talep, gorunen: Pick<Talep, 'uretimEmriId' | 'kalemler'>, k: Kullanici, birlesenler: ReadonlyMap<string, Talep>, baglar: ReadonlyMap<string, KalemBagi>, dortGoz: boolean,
): Partial<Talebim> {
  const birlesen = t.birlesme == null ? undefined : birlesenler.get(t.birlesme.talepId);
  const kaynak = birlesen ?? t;
  const kendi = birlesen === undefined ? null : new Set(birlesen.kaynaklar?.find((x) => x.talepId === t.id)?.kalemIdleri ?? []);
  const sahip = talepSahibiMi(t, k);
  const degistiren = dortGoz && !sahip && t.durum === 'talep_onayda' && onaysizDuzenleyenler(t.talepOnaylari ?? []).includes(k.id);
  const siparisler = (kaynak.karar?.siparisler ?? []).filter((x) => kendi === null || x.satirlar.some((r) => kendi.has(r.kalemId)));
  return {
    talepEdenAdi: t.talepEdenAdi, benim: sahip, oncelik: t.oncelik,
    // 4577: dört göz açıkken açan ya da talep eden "Talebi onayla" görmez (sunucu talep eden geçmişini de reddeder).
    kendiOnaylayamaz: (dortGoz && sahip) || degistiren, ...(degistiren ? { degistirenOnaylayamaz: true } : {}),
    ...(dortGoz && t.durum === 'talep_onayda' && planlamaOnayi(t.talepOnaylari ?? [])?.kisiId === k.id ? { planlayanOnaylayamaz: true } : {}),
    sebep: talepSebebi(gorunen, (id) => baglar.get(id)), teklifOzeti: teklifOzeti(kaynak), rfqNo: t.rfqNo ?? birlesen?.rfqNo ?? null,
    kararOnayli: t.durum === 'onayda' && kararGecerliOnayliMi(t),
    siparisler: siparisler.map((x) => ({ no: x.no, teslimDurumu: x.teslimDurumu, kapanis: x.kapanis ?? null })),
  };
}

// 4414 (C1): talebin süreci (Talepler'de talep sayfası): teklif istenen firmalar, siparişler ve kayıttan türetilen geçmiş.
// Alanlar surecIzni'ne göre dolar (firma, tedarikçi, fiyat, not); kapalı alan null gelir. Birleştirilmiş kaynak talepte teklif ve sipariş
// birleşik taleptendir, yalnız kaynağın kalemleriyle.
export async function talepSureci(db: Db, k: Kullanici, id: string): Promise<TalepSureci> {
  const satirlar = await s.talepSatirlariOku(db, null, id);
  if (satirlar.length === 0) throw bulunamadi(ILETILER.talepYok);
  const { talepler, birlesenler } = await birlesmeyleKur(db, satirlar);
  const t = talepler[0]!;
  const birlesen = t.birlesme == null ? undefined : birlesenler.get(t.birlesme.talepId);
  const kaynak = birlesen ?? t;
  const kendi = birlesen === undefined ? null : new Set(birlesen.kaynaklar?.find((x) => x.talepId === t.id)?.kalemIdleri ?? []);
  const benim = t.acanKisiId === k.id || t.talepEdenKisiId === k.id;
  const izin = surecIzni(k.islemler, benim);
  const tutarlar = izin.fiyat ? new Map((await s.surecTutarlari(db, kaynak.id)).map((x) => [x.teklifId, x])) : new Map<string, { toplam: string | null; siparisTutari: string | null }>();
  const teklifler = kaynak.teklifler.filter((q) => q.kaynak !== 'siparis' && (kendi === null || q.fiyatlar.some((f) => kendi.has(f.kalemId))));
  const karar = kaynak.karar;
  const secilen = new Set(karar === null ? [] : karar.mod === 'tek' ? [karar.teklifId] : karar.bolunme.filter((b) => kendi === null || kendi.has(b.kalemId)).map((b) => b.teklifId));
  const adlar = izin.firma ? await firmaAdlari(db, kaynak.teklifIstekleri.map((r) => r.firmaId)) : new Map<number, string>();
  const firmalar = new Map<string, NonNullable<TalepSureci['teklifler']>['firmalar'][number]>();
  const anahtar = (firmaId: number | null, ad: string) => (firmaId === null ? `ad:${ad.trim().toLocaleLowerCase('tr')}` : `firma:${firmaId}`);
  for (const r of kaynak.teklifIstekleri) {
    firmalar.set(anahtar(r.firmaId, ''), { sira: firmalar.size + 1, ad: izin.firma ? adlar.get(r.firmaId) ?? null : null, gonderim: r.gonderim,
      fiyatVerdi: false, teklifTarihi: null, secildi: izin.firma ? false : null, toplam: null, paraBirimi: null });
  }
  for (const q of teklifler) {
    const a = anahtar(q.firmaId, q.tedarikciAdi);
    const onceki = firmalar.get(a);
    firmalar.set(a, { sira: onceki?.sira ?? firmalar.size + 1, ad: izin.firma ? q.tedarikciAdi : null, gonderim: onceki?.gonderim ?? null,
      fiyatVerdi: q.fiyatlar.length > 0, teklifTarihi: q.teklifTarihi, secildi: izin.firma ? secilen.has(q.id) : null,
      toplam: izin.fiyat ? tutarlar.get(q.id)?.toplam ?? null : null, paraBirimi: izin.fiyat ? q.paraBirimi : null });
  }
  const sonTarihler = kaynak.teklifIstekleri.flatMap((r) => (r.sonTarih === null ? [] : [r.sonTarih])).sort();
  const ozet = teklifOzeti({ teklifIstekleri: kaynak.teklifIstekleri, teklifler });
  const kalemAdi = new Map(kaynak.kalemler.map((x) => [x.id, x.ad]));
  const siparisler = (karar?.siparisler ?? []).filter((x) => kendi === null || x.satirlar.some((r) => kendi.has(r.kalemId))).map((x) => {
    const q = kaynak.teklifler.find((y) => y.id === x.teklifId);
    return {
      no: x.no, teslimDurumu: x.teslimDurumu, kapanis: x.kapanis ?? null, siparisTarihi: x.siparisTarihi ?? null, termin: x.beklenenTeslim || null,
      tedarikci: izin.tedarikci ? q?.tedarikciAdi ?? null : null,
      tutar: izin.fiyat ? tutarlar.get(x.teklifId)?.siparisTutari ?? null : null, paraBirimi: izin.fiyat ? q?.paraBirimi ?? null : null,
      satirlar: x.satirlar.filter((r) => kendi === null || kendi.has(r.kalemId)).map((r) => ({
        kalem: kalemAdi.get(r.kalemId) ?? '', miktar: r.miktar, gelen: r.teslimAlinan, birim: r.birim, termin: r.beklenenTeslim || x.beklenenTeslim || null,
        kapanis: siparisinKapanisi((x.kapanis ?? null) !== null, [r]),
      })),
    };
  });
  return {
    talepId: t.id, satinAlmaGorur: izin.satinAlma, fiyatGorur: izin.fiyat,
    teklifler: ozet === null ? null : { rfqNo: t.rfqNo ?? birlesen?.rfqNo ?? null, soruldu: ozet.soruldu, fiyatVeren: ozet.fiyatVeren, sonTarih: sonTarihler.at(-1) ?? null, firmalar: [...firmalar.values()] },
    siparisler,
    gecmis: talepOlaylari({ ...t, teklifIstekleri: kaynak.teklifIstekleri, teklifler, karar, onaylar: kaynak.onaylar }, izin, k.id),
  };
}

// SAT-79 (2871-1 a): talep eden kendi taslağını Taleplerim'den düzenler. Yalnız sahibi (açan ya da adına açılan) ve yalnız teklif istenmeden önce;
// var olan kalemin kartı, adı ve birimi değişmez (miktar ve açıklama değişir), yeni kalem hızlı açmadaki gibi karttan ya da adıyla gelir.
// Kayıt talepKaydet'ten geçer: değişiklik sınıfı, sürüm, kart ve geçiş denetimleri aynıdır; cevap talep edenin görünümüdür (#375).
// 5124: onaysız talebi (onayı kaldırılmış, reddedilmiş ya da onaya hiç girmemiş) satın alma da düzenler; `tam` gövdede kalemin kartı, uygulanan
// malzemesi ve emri ile talebin başlığı, bölümü, talep edeni, önceliği, emri ve projesi de değişir. Teklif, istek ve karar durur (satinAlmayiUydur).
export async function talebimiDuzenle(db: Db, k: Kullanici, id: string, g: TalebimiDuzenleYazimi, izYaz: FiyatIziYazici): Promise<Talebim> {
  if (!(await s.talepKilitle(db, id))) throw bulunamadi(ILETILER.talepYok);
  const eski = (await talepOku(db, id))!;
  const yaz = k.islemler.includes(ISLEM.yaz);
  const sahip = talepSahibiMi(eski, k);
  if (!sahip && !yaz) throw yetkiYok(ILETILER.talebimSahibiDegil);
  if (g.surum !== eski.surum) throw eskiSurum();
  const onayAyari = await sistemAyariOku(db, 'satin-alma.talep-onayi');
  if (icerigiOnayli(eski, onayAyari)) throw gecersiz(ILETILER.talepDuzenlenmez);
  if (!talebimDuzenlenirMi(eski, { sahip, yaz, onayAyari })) throw gecersiz(ILETILER.talebimDuzenlenmez);
  const tam = g.tam === true;
  if (tam && !yaz && g.talepEdenKisiId !== undefined && g.talepEdenKisiId !== eski.talepEdenKisiId) throw yetkiYok(ILETILER.talepEdenDegismez);
  const baglar = await s.kalemBaglariOku(db, [id]);
  const bagli = new Set(baglar.map((b) => b.kalemId));
  const kalemRed = talebimKalemReddi(eski.kalemler.map((x) => ({ id: x.id, miktar: x.miktar, bagli: !tam && bagli.has(x.id) })), g.kalemler);
  if (kalemRed !== null) throw gecersiz(kalemRed);
  const kayitli = new Map((await s.kalemTerminEmirleriOku(db, [id])).map((x) => [x.kalemId, x]));
  const kilitliler = tam ? await kilitliKalemler(db, eski, baglar) : [];
  if (tam) {
    const fasonlar = new Set(kilitliler.flatMap((x) => (x.kilit === 'fason' ? [x.id] : [])));
    const fasonKartlari = await malzemeOzetleri(db, [...new Set(g.kalemler.flatMap((x) => (x.id !== null && fasonlar.has(x.id) && x.malzemeNo !== null ? [x.malzemeNo] : [])))]);
    const kilitRed = kilitliKalemReddi(kilitliler, g.kalemler, new Map([...fasonKartlari].map(([no, x]) => [no, x.birim ?? ''])), await fasonAdetleri(db, eski.kalemler, baglar));
    if (kilitRed !== null) throw dogrulama(kilitRed.ileti, `kalemler.${String(kilitRed.sira)}`);
    await uygulananlariDenetle(db, eski, g.kalemler);
  }
  const kalemler = await talebimKalemleri(db, k, eski, g.kalemler, false, tam ? kilitliler : undefined);
  const varOlan = new Map(eski.kalemler.map((x) => [x.id, x]));
  const kartiDegisen = new Set(kalemler.filter((x) => varOlan.has(x.id) && varOlan.get(x.id)!.katalogId !== x.katalogId).map((x) => x.id));
  // Kartı değişen kalemin eski kabul sınırı ve işaretli kartları yeni karta ait değildir; yenisi gelmezse boşalır.
  const kabulGelen = g.kalemler.map((x) => (x.id !== null && kartiDegisen.has(x.id) ? { ...x, kabul: x.kabul ?? null, alternatifKartlari: x.alternatifKartlari ?? [] } : x));
  const turev = tam ? await tamTerminEmri(db, eski, g, kayitli, kilitliler) : await duzenlemeTerminEmri(db, eski, g.kalemler, g.ihtiyacTarihi);
  const emri = (i: number) => turev.talep.uretimEmriId ?? turev.kalemler[i]!.uretimEmriId;
  const kabuller = await gelenKabuller(db, eski, kabulGelen, kalemler, false);
  const alternatifler = await gelenAlternatifler(db, eski, kabulGelen, kalemler, false, eski.uretimEmriId ?? null, tam ? { emir: emri, kartiDegisen } : undefined);
  const uygulananlar = new Map(baglar.map((b) => [b.kalemId, b]));
  const yeniBaglar: s.KalemBagSatiri[] = !tam ? [] : g.kalemler.flatMap((x, i) => {
    const b = uygulananlar.get(kalemler[i]!.id);
    return (b?.uygulananMalzemeNo ?? null) === x.uygulananMalzemeNo ? []
      : [{ kalemId: kalemler[i]!.id, uygulananMalzemeNo: x.uygulananMalzemeNo, isEmriId: b?.isEmriId ?? null, dieId: b?.dieId ?? null, satisSiparisSatiriId: b?.satisSiparisSatiriId ?? null }];
  });
  const eskiKabuller = await kalemKabulleri(db, [eski]);
  const kartNolari = (x: readonly KalemAlternatifKarti[]) => izi(x.map((y) => [y.setId, y.ozet]));
  const fiyat = new Set([
    ...kartiDegisen, ...yeniBaglar.map((b) => b.kalemId),
    ...kabuller.filter((x) => izi(x.kabul) !== izi(eskiKabuller.get(x.kalemId)?.kabul ?? null)).map((x) => x.kalemId),
    ...alternatifler.filter((x) => kartNolari(x.kartlar) !== kartNolari(eskiKabuller.get(x.kalemId)?.alternatifKartlari ?? [])).map((x) => x.kalemId),
  ]);
  const termin = new Set(kalemler.filter((x, i) => varOlan.has(x.id)
    && (kayitli.get(x.id)?.ihtiyacTarihi ?? eski.ihtiyacTarihi) !== (turev.kalemler[i]!.ihtiyacTarihi ?? turev.talep.ihtiyacTarihi)).map((x) => x.id));
  const kalemIdleri = kalemler.map((x) => x.id);
  await talepKaydet(db, k, id, {
    ...eski, baslik: (tam ? g.baslik : undefined) ?? talebimBasligi(eski, kalemler), ihtiyacTarihi: turev.talep.ihtiyacTarihi, uretimEmriId: turev.talep.uretimEmriId,
    notlar: g.aciklama, kalemler, surum: g.surum, kategori: g.kategori === undefined ? eski.kategori ?? null : g.kategori,
    ...(!tam ? {} : {
      birim: g.birim === undefined ? eski.birim : g.birim || null, talepEdenKisiId: g.talepEdenKisiId ?? eski.talepEdenKisiId, oncelik: g.oncelik ?? eski.oncelik,
      projeId: g.projeId === undefined ? eski.projeId ?? null : g.projeId,
    }),
  }, izYaz, undefined, undefined, {
    fiyat, termin, kabuller: new Map(kabuller.map((x) => [x.kalemId, x.kabul])), emirliKalem: kalemIdleri.some((_, i) => emri(i) !== null),
    altKayitlardanSonra: async () => {
      await kalemTerminEmriYaz(db, id, kalemIdleri, turev.kalemler);
      await duzenlemeRezerveYaz(db, id, id, g.kalemler, kalemIdleri, turev);
      await s.kalemKabulleriYaz(db, id, kabuller);
      await s.kalemAlternatifKartlariYaz(db, id, alternatifler);
      await s.kalemBaglariYaz(db, id, yeniBaglar);
    },
  });
  const son = (await talepOku(db, id))!;
  if (g.gonder === true && son.durum === 'talep_onayda') {
    await talebiOnayaGonder(db, k, id, son.surum);
    return talebimCevabi(db, k, (await talepOku(db, id))!);
  }
  return talebimCevabi(db, k, son);
}
async function talebimCevabi(db: Db, k: Kullanici, t: Talep): Promise<Talebim> {
  return projeli(db, t, {
    ...talebim(gorunen(k, t), await kalemBagGorunumu(db, [t.id]), await kalemKarsiliklari(db, [t]), await kalemOzellikleri(db, [t]), await kalemKabulleri(db, [t]),
      sartliAlternatifler(t), kalemSiparisTerminleri([t]), undefined, undefined, kalemKapanislari(t.karar?.siparisler ?? [])),
    statu: tamTalepStatusu(t), ...(await duzenlemeEkleri(db, k, [t])).get(t.id),
  });
}
// 5124: tam düzenlemede kalemin kayıttaki hâli ve bağının neyi kilitlediği.
async function kilitliKalemler(db: Db, t: Talep, baglar: readonly Awaited<ReturnType<typeof s.kalemBaglariOku>>[number][]): Promise<KilitliKalem[]> {
  const nolar = new Map((await s.katalogMalzemeNolari(db, [...new Set(t.kalemler.flatMap((x) => (x.katalogId === null ? [] : [x.katalogId])))])).map((r) => [r.id, r.no]));
  const kaynakta = new Set((t.kaynaklar ?? []).flatMap((x) => x.kalemIdleri));
  return t.kalemler.map((x) => {
    const b = baglar.find((y) => y.kalemId === x.id);
    const kilit = kalemKilidi(b, kaynakta.has(x.id));
    return {
      id: x.id, ad: x.ad, birim: x.birim, miktar: x.miktar, malzemeNo: x.katalogId === null ? null : nolar.get(x.katalogId) ?? null, uygulananNo: b?.uygulananMalzemeNo ?? null,
      kilit, kartKilitli: kilit === 'satis' || kilit === 'birlesik' || (kilit === 'fason' && b!.isEmriId === null),
    };
  });
}
// 5124: uygulanan malzeme yalnız hizmet kaleminde ve fiziksel kartla; değişmeyen eski bağ denetlenmez.
async function uygulananlariDenetle(db: Db, eski: Talep, gelen: TalebimiDuzenleYazimi['kalemler']): Promise<void> {
  const onceki = new Map((await s.kalemBaglariOku(db, [eski.id])).map((b) => [b.kalemId, b.uygulananMalzemeNo]));
  const kartlar = await malzemeOzetleri(db, [...new Set(gelen.flatMap((x) => [x.malzemeNo, x.uygulananMalzemeNo]).filter((x): x is number => x !== null))]);
  const hizmetTalebi = (await talepTurleri(db, [eski])).get(eski.id) !== 'malzeme';
  for (const [i, x] of gelen.entries()) {
    if (x.uygulananMalzemeNo === null || (x.id !== null && onceki.get(x.id) === x.uygulananMalzemeNo && x.malzemeNo === null)) continue;
    const hizmet = x.malzemeNo === null
      ? (eski.kalemler.find((y) => y.id === x.id && y.katalogId === null)?.kategori ?? (hizmetTalebi ? KARTSIZ_KATEGORI.hizmet : '')) === KARTSIZ_KATEGORI.hizmet
      : kartlar.get(x.malzemeNo)?.tur === 'hizmet';
    const red = hizmet ? uygulananKartReddi(kartlar.get(x.uygulananMalzemeNo)) : ILETILER.uygulananYalnizHizmette;
    if (red !== null) throw dogrulama(red, `kalemler.${String(i)}.uygulananMalzemeNo`);
  }
}
// 5124: tam düzenlemede termin ve emir gövdeden; gelmeyen var olan kalem kendininkini korur. Fason ve birleştirilmiş kalemin emri bağının emridir.
async function tamTerminEmri(
  db: Db, eski: Talep, g: TalebimiDuzenleYazimi, kayitli: ReadonlyMap<string, { ihtiyacTarihi: string | null; uretimEmriId: number | null }>, kilitliler: readonly KilitliKalem[],
): Promise<ReturnType<typeof kalemTerminEmriTuret>> {
  const varsayilanEmir = g.uretimEmriId === undefined ? eski.uretimEmriId : g.uretimEmriId;
  const eskiEmir = (id: string) => kayitli.get(id)?.uretimEmriId ?? eski.uretimEmriId;
  const degerler = g.kalemler.map((x, i) => {
    const kilitli = kilitliler.find((y) => y.id === x.id);
    const sabit = kilitli !== undefined && (kilitli.kilit === 'fason' || kilitli.kilit === 'birlesik');
    if (sabit && x.uretimEmriId !== undefined && x.uretimEmriId !== eskiEmir(kilitli.id)) {
      throw dogrulama(ILETILER.baglantiliKalem(kilitli.ad, KILIT_NEDENLERI[kilitli.kilit!]), `kalemler.${String(i)}`);
    }
    return {
      ihtiyacTarihi: x.ihtiyacTarihi !== undefined ? x.ihtiyacTarihi : kayitli.get(x.id ?? '')?.ihtiyacTarihi ?? g.ihtiyacTarihi,
      uretimEmriId: sabit ? eskiEmir(kilitli.id) : x.uretimEmriId !== undefined ? x.uretimEmriId : x.id !== null && g.uretimEmriId === undefined ? eskiEmir(x.id) : varsayilanEmir,
    };
  });
  const turev = kalemTerminEmriTuret(degerler, { ihtiyacTarihi: g.ihtiyacTarihi, uretimEmriId: varsayilanEmir });
  const bilinen = new Set([eski.uretimEmriId, ...[...kayitli.values()].map((x) => x.uretimEmriId)]);
  for (const e of new Set(degerler.map((x) => x.uretimEmriId))) if (!bilinen.has(e)) await emriDenetle(db, e, null);
  return turev;
}

// SAT-79, SAT-80: talep edenin gönderdiği kalemler. Kimlikli kalem eski talebin kalemidir: kartı, adı ve birimi eskiden alınır, miktar ve açıklama
// yenidir (güncelleme talebinde yeni kimlikle kopyalanır). Kimliksiz kalem hızlı açmadaki gibi karttan (satın alınabilir kart) ya da adıyla gelir.
async function talebimKalemleri(
  db: Db, k: Kullanici, eski: Talep, gelen: TalebimiDuzenleYazimi['kalemler'], kopya: boolean, tam?: readonly KilitliKalem[],
): Promise<TalepYazimi['kalemler']> {
  const kayitta = new Map((tam ?? []).map((x) => [x.id, x]));
  // 5124: tam düzenlemede var olan kalemin kartı, adı ya da birimi değiştiyse kalem yeni kalem gibi karttan ya da adıyla kurulur, kimliği kalır.
  const yenidenKurulur = (x: TalebimiDuzenleYazimi['kalemler'][number]): boolean => {
    const e = x.id === null ? undefined : kayitta.get(x.id);
    return x.id === null || (e !== undefined && (x.malzemeNo !== e.malzemeNo || (x.malzemeNo === null && (x.ad !== e.ad || x.birim !== e.birim))));
  };
  gelen.forEach((x, i) => {
    const red = yenidenKurulur(x) ? hizliKalemReddi(x) : null;
    if (red !== null) throw dogrulama(red, `kalemler.${i}`);
  });
  const kurulan = gelen.filter(yenidenKurulur);
  const nolar = [...new Set(kurulan.flatMap((x) => (x.malzemeNo === null ? [] : [x.malzemeNo])))];
  const fasonNolari = new Set(kurulan.flatMap((x) => (x.id !== null && x.malzemeNo !== null && kayitta.get(x.id)?.kilit === 'fason' ? [x.malzemeNo] : [])));
  const kartlar = await malzemeOzetleri(db, nolar);
  const taslaklar = await onaysizKartDurumlari(db, nolar);
  for (const no of nolar) {
    const red = onaysizKartReddi(kartlar.get(no), taslaklar.get(no), satinAlinabilirKartReddi) ?? (fasonNolari.has(no) ? talepKartiReddi(kartlar.get(no), 'fason') : null);
    if (red !== null) throw dogrulama(red, 'kalemler');
  }
  if (nolar.length > 0) await s.katalogEklemeKilidi(db);
  const katalog = new Map((await s.katalogBaglari(db, nolar)).map((b) => [b.no, b.id]));
  for (const no of nolar.filter((n) => !katalog.has(n))) {
    katalog.set(no, (await katalogKaydet(db, k, { id: randomUUID(), malzemeNo: no, ozellik: '', notlar: '', takmaAdlari: [], surum: null })).id);
  }
  const kartsizKategori = tam === undefined ? eski.kalemler.find((x) => x.katalogId === null)?.kategori ?? KARTSIZ_KATEGORI.malzeme
    : KARTSIZ_KATEGORI[(await talepTurleri(db, [eski])).get(eski.id) ?? 'malzeme'];
  return gelen.map((x) => {
    const var_ = yenidenKurulur(x) ? undefined : eski.kalemler.find((e) => e.id === x.id)!;
    if (var_ !== undefined) {
      const { id, katalogId, ad, birim, kategori } = var_;
      return { id: kopya ? randomUUID() : id, katalogId, ad, birim, kategori, miktar: sade(x.miktar), ozellik: x.aciklama };
    }
    const kk = x.malzemeNo === null ? null : kartKopyasi(kartlar.get(x.malzemeNo)!);
    return {
      id: x.id ?? randomUUID(), katalogId: x.malzemeNo === null ? null : katalog.get(x.malzemeNo)!, ad: kk?.ad ?? x.ad, ozellik: x.aciklama,
      miktar: sade(x.miktar), birim: kk?.birim ?? x.birim, kategori: kk?.kategori ?? kartsizKategori,
    };
  });
}
// 3462 a: yalnız talepten farklı değeri olan kalem yazılır; düzenlemede eski farkın silinmesi için bütün kalemler gönderilir.
async function kalemTerminEmriYaz(db: Db, talepId: string, kalemIdleri: readonly string[], degerler: readonly { ihtiyacTarihi: string | null; uretimEmriId: number | null }[]): Promise<void> {
  await s.kalemTerminEmirleriYaz(db, talepId, kalemIdleri.map((kalemId, i) => ({ kalemId, ...degerler[i]! })));
}
// 4680: düzenleme ve güncellemede "Emre rezerve et" işareti; gelmezse var olan kalem kayıttaki işaretini korur, yeni kalem işaretlidir.
// Emirsiz kalemde kaldırma yazılmaz (açılıştaki gibi): sonradan emre bağlanırsa işaretlidir.
async function duzenlemeRezerveYaz(
  db: Db, talepId: string, eskiTalepId: string, gelen: TalebimiDuzenleYazimi['kalemler'], kalemIdleri: readonly string[], turev: ReturnType<typeof kalemTerminEmriTuret>,
): Promise<void> {
  const kaldirilan = new Set((await s.rezerveEdilmeyenKalemler(db, [eskiTalepId])).map((x) => x.kalemId));
  await s.kalemRezerveSecimleriYaz(db, talepId, gelen.map((x, i) => ({
    kalemId: kalemIdleri[i]!,
    emreRezerve: (turev.talep.uretimEmriId ?? turev.kalemler[i]!.uretimEmriId) === null || (x.emreRezerve ?? !(x.id !== null && kaldirilan.has(x.id))),
  })));
}
// 3462 a: düzenleme ve güncelleme. Kalem termini gelmezse kendi termini olan kalem onu korur, öteki formun terminini alır; emir
// açılıştan sonra değişmez (var olan kalem kendi emrini, yeni kalem talebin emrini taşır).
async function duzenlemeTerminEmri(db: Db, eski: Talep, gelen: TalebimiDuzenleYazimi['kalemler'], ihtiyacTarihi: string | null): Promise<ReturnType<typeof kalemTerminEmriTuret>> {
  const kendi = new Map((await s.kalemTerminEmirleriOku(db, [eski.id])).map((x) => [x.kalemId, x]));
  return kalemTerminEmriTuret(gelen.map((x) => {
    const k = x.id === null ? undefined : kendi.get(x.id);
    const varOlan = x.id !== null;
    return {
      ihtiyacTarihi: x.ihtiyacTarihi !== undefined ? x.ihtiyacTarihi : (k?.ihtiyacTarihi ?? ihtiyacTarihi),
      uretimEmriId: varOlan ? (k?.uretimEmriId ?? eski.uretimEmriId) : eski.uretimEmriId,
    };
  }), { ihtiyacTarihi, uretimEmriId: eski.uretimEmriId });
}

// Başlık hızlı açmanın ürettiği başlıksa kalemlerle yenilenir; elle yazılmış başlık korunur.
const talebimBasligi = (eski: Talep, kalemler: TalepYazimi['kalemler']): string =>
  (eski.baslik === hizliBaslik(eski.kalemler.map((x) => x.ad)) ? hizliBaslik(kalemler.map((x) => x.ad)) : eski.baslik);

// SAT-80 (2876, 2871-1 b): teklif toplanırken sahibi güncelleme talebi açar. Eski talep, teklifleri ve tedarikçiye giden istekler değişmez;
// yeni talep taslak açılır, eski talebin birim, emir, proje, öncelik ve talep edenini alır ve kök talebe bağlanır (zincir yok). İki talebin
// geçmişine birbirinin numarası yazılır. Eski talebin sürümü, sahibin gördüğü hâlin güncel olduğunu denetler (409).
export async function guncellemeAc(db: Db, k: Kullanici, id: string, g: TalebimGuncellemeYazimi, izYaz: FiyatIziYazici): Promise<Talebim> {
  const eski = await talepOku(db, id);
  if (eski === null) throw bulunamadi(ILETILER.talepYok);
  if (eski.acanKisiId !== k.id && eski.talepEdenKisiId !== k.id) throw yetkiYok(ILETILER.talebimSahibiDegil);
  const red = guncellemeReddi(eski, (await s.kalemBaglariOku(db, [id])).length > 0);
  if (red !== null) throw gecersiz(red);
  if (g.surum !== eski.surum) throw eskiSurum();
  const kalemRed = talebimKalemReddi(eski.kalemler.map((x) => ({ id: x.id, miktar: x.miktar, bagli: false })), g.kalemler);
  if (kalemRed !== null) throw gecersiz(kalemRed);
  if (g.kategori !== undefined && (g.kategori ?? null) !== (eski.kategori ?? null)) await acilisKategorisiniDenetle(db, k, g.kategori, (await talepTurleri(db, [eski])).get(id) ?? null);
  const kalemler = await talebimKalemleri(db, k, eski, g.kalemler, true);
  const kabuller = await gelenKabuller(db, eski, g.kalemler, kalemler, true);
  const alternatifler = await gelenAlternatifler(db, eski, g.kalemler, kalemler, true, eski.uretimEmriId ?? null);
  const turev = await duzenlemeTerminEmri(db, eski, g.kalemler, g.ihtiyacTarihi);
  const t: TalepYazimi = {
    id: g.id, baslik: talebimBasligi(eski, kalemler), birim: eski.birim, talepEdenKisiId: eski.talepEdenKisiId, oncelik: eski.oncelik,
    ihtiyacTarihi: turev.talep.ihtiyacTarihi, notlar: g.aciklama, durum: 'taslak', iptalNedeni: '', agirliklar: null, kalemler, teklifIstekleri: [],
    teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [], uretimEmriId: turev.talep.uretimEmriId, projeId: eski.projeId ?? null,
    kategori: g.kategori === undefined ? eski.kategori ?? null : g.kategori,
  };
  const acilan = await talepAc(db, k, t, izYaz);
  await kalemTerminEmriYaz(db, g.id, kalemler.map((x) => x.id), turev.kalemler);
  await duzenlemeRezerveYaz(db, g.id, id, g.kalemler, kalemler.map((x) => x.id), turev);
  await s.kalemKabulleriYaz(db, g.id, kabuller);
  await s.kalemAlternatifKartlariYaz(db, g.id, alternatifler);
  const kok = (await s.talepSatirlariIdlerle(db, [id]))[0]!.guncellenenTalepId ?? id;
  await s.guncellenenTalepYaz(db, g.id, kok);
  await cizimleriTasi(db, id, g.id, false);
  await s.hareketEkle(db, id, randomUUID(), `Güncelleme talebi açıldı: ${acilan.no}`, k.id);
  await s.hareketEkle(db, g.id, randomUUID(), `${eski.no} talebinin güncellemesi olarak açıldı.`, k.id);
  const son = (await talepOku(db, g.id))!;
  return talebimCevabi(db, k, son);
}

// 3437 a (dilim 2): talep eden kartın alternatif zarfını kabul sınırı olarak görür ve yalnız daraltır.
// 4280 D5: kalem emre bağlıysa koşulu tutmayan alternatif kartı listede yoktur; emirsizde koşullu kart "belirsiz" gelir.
export async function kabulZarfi(db: Db, no: number, uretimEmriId: number | null): Promise<KabulZarfiCevabi> {
  return { zarf: await alternatifZarfiOku(db, no), alternatifKartlari: await alternatifKartiSecenekleri(db, no, 'talep', await emirBaglami(db, uretimEmriId)) };
}
// Kalemlerin kartı ve kabul sınırı (kartlı kalemde); varsayılan sınır null.
async function kalemKabulleri(db: Db, talepler: readonly { id: string; kalemler: readonly { id: string; katalogId: string | null }[] }[]): Promise<Map<string, KalemKabulu>> {
  const kalemler = talepler.flatMap((t) => t.kalemler).filter((x) => x.katalogId !== null);
  if (kalemler.length === 0) return new Map();
  const nolar = new Map((await s.katalogMalzemeNolari(db, [...new Set(kalemler.map((x) => x.katalogId!))])).map((r) => [r.id, r.no]));
  const idler = [...new Set(talepler.map((t) => t.id))];
  const sinirlar = new Map((await s.kalemKabulleriOku(db, idler)).map((r) => [r.kalemId, r]));
  const isaretler = await kalemAlternatifKartlari(db, idler);
  return new Map(kalemler.flatMap((x) => {
    const no = nolar.get(x.katalogId!);
    if (no == null) return [];
    const r = sinirlar.get(x.id);
    const kabul = r === undefined ? null : kabulYazimi({ yalnizAyni: r.yalnizAyni, sartliKabul: r.sartliKabul, kaliteler: r.kaliteler, durumlar: r.durumlar, payMm: r.payMm });
    return [[x.id, { malzemeNo: no, kabul, alternatifKartlari: isaretler.get(x.id) ?? [] }] as const];
  }));
}
// Gelen kalemlerin yazılacak sınırları; zarfa göre denetlenir (talep eden yalnız daraltır). Kimlikli kalemde sınır gelmezse var olan korunur
// (güncelleme talebinde yeni kaleme kopyalanır).
async function kabulleriDenetle(db: Db, kalemler: readonly { sira: number; malzemeNo: number | null; kabul: KabulSiniri | null }[]): Promise<void> {
  const zarflar = new Map<number, Awaited<ReturnType<typeof alternatifZarfiOku>>>();
  for (const x of kalemler) {
    const y = kabulYazimi(x.kabul);
    if (y === null) continue;
    if (x.malzemeNo === null) throw dogrulama(ILETILER.kabulKartsiz, `kalemler.${x.sira}.kabul`);
    if (!zarflar.has(x.malzemeNo)) zarflar.set(x.malzemeNo, await alternatifZarfiOku(db, x.malzemeNo));
    const red = kabulReddi(zarflar.get(x.malzemeNo)!, y);
    if (red !== null) throw dogrulama(red, `kalemler.${x.sira}.kabul`);
  }
}
async function gelenKabuller(
  db: Db, eski: Talep, gelen: TalebimiDuzenleYazimi['kalemler'], kalemler: TalepYazimi['kalemler'], kopya: boolean,
): Promise<{ kalemId: string; kabul: KabulSiniri | null }[]> {
  const eskiler = await kalemKabulleri(db, [eski]);
  const yeniNolar = new Map((await s.katalogMalzemeNolari(db, [...new Set(kalemler.flatMap((x) => (x.katalogId === null ? [] : [x.katalogId])))])).map((r) => [r.id, r.no]));
  const satirlar = gelen.map((x, i) => {
    const kalem = kalemler[i]!;
    const malzemeNo = kalem.katalogId === null ? null : (yeniNolar.get(kalem.katalogId) ?? null);
    const kabul = x.kabul !== undefined ? x.kabul : x.id === null ? null : (eskiler.get(x.id)?.kabul ?? null);
    return { sira: i, malzemeNo, kabul, kalemId: kalem.id, gonderildi: x.kabul !== undefined };
  });
  await kabulleriDenetle(db, satirlar.filter((x) => x.gonderildi));
  return satirlar.filter((x) => x.gonderildi || (kopya && x.kabul !== null)).map((x) => ({ kalemId: x.kalemId, kabul: kabulYazimi(x.kabul) }));
}

// 3593: kalem başına işaretli alternatif kartları (işaretlendiği hâliyle).
async function kalemAlternatifKartlari(db: Db, talepIdleri: readonly string[]): Promise<Map<string, KalemAlternatifKarti[]>> {
  const m = new Map<string, KalemAlternatifKarti[]>();
  if (talepIdleri.length === 0) return m;
  for (const r of await s.kalemAlternatifKartlariOku(db, talepIdleri)) {
    m.set(r.kalemId, [...(m.get(r.kalemId) ?? []), { setId: r.setId, ad: r.ad, tur: r.tur, ozet: r.ozet }]);
  }
  return m;
}
// 3593 (3572 a dilim 2): talep eden yalnız kartın talepte kullanılan alternatif kartlarını işaretler; liste dışı kart reddedilir. Yazılan
// ad, tür ve özet kayıt anındaki hâlidir. Gelmeyen alan var olan kalemde eski işaretleri korur (güncelleme talebinde yeni kaleme kopyalanır).
// 4280 D5: seçenekler kalemin emrine göre süzülür (kalemin emri, yoksa talebin); koşul dışı kart işaretlenemez.
async function gelenAlternatifler(
  db: Db, eski: Talep | null,
  gelen: readonly { id?: string | null; alternatifKartlari?: readonly number[] | undefined; alternatifKartlariYenile?: readonly number[] | undefined; uretimEmriId?: number | null | undefined }[],
  kalemler: TalepYazimi['kalemler'], kopya: boolean, talepEmri: number | null, tam?: { emir: (sira: number) => number | null; kartiDegisen: ReadonlySet<string> },
): Promise<{ kalemId: string; kartlar: KalemAlternatifKarti[] }[]> {
  const kayitliEmri = eski === null ? null : await kalemEmirleri(db, { id: eski.id, uretimEmriId: talepEmri });
  const eskiler = eski === null ? new Map<string, KalemAlternatifKarti[]>() : await kalemAlternatifKartlari(db, [eski.id]);
  const nolar = new Map((await s.katalogMalzemeNolari(db, [...new Set(kalemler.flatMap((x) => (x.katalogId === null ? [] : [x.katalogId])))])).map((r) => [r.id, r.no]));
  const secenekler = new Map<string, Awaited<ReturnType<typeof alternatifKartiSecenekleri>>>();
  const sonuc: { kalemId: string; kartlar: KalemAlternatifKarti[] }[] = [];
  for (const [i, x] of gelen.entries()) {
    const kalem = kalemler[i]!;
    const varOlan = x.id == null || tam?.kartiDegisen.has(x.id) === true ? undefined : eskiler.get(x.id);
    if (x.alternatifKartlari === undefined) {
      if (kopya && varOlan !== undefined && varOlan.length > 0) sonuc.push({ kalemId: kalem.id, kartlar: varOlan });
      continue;
    }
    const malzemeNo = kalem.katalogId === null ? null : (nolar.get(kalem.katalogId) ?? null);
    if (x.alternatifKartlari.length > 0 && malzemeNo === null) throw dogrulama(ILETILER.alternatifKartiKartsiz, `kalemler.${i}.alternatifKartlari`);
    const emir = tam !== undefined ? tam.emir(i) : kayitliEmri === null ? (x.uretimEmriId ?? talepEmri) : kayitliEmri(x.id ?? null);
    const anahtar = `${String(malzemeNo)}|${String(emir)}`;
    if (malzemeNo !== null && !secenekler.has(anahtar)) secenekler.set(anahtar, await alternatifKartiSecenekleri(db, malzemeNo, 'talep', await emirBaglami(db, emir)));
    const liste = malzemeNo === null ? [] : secenekler.get(anahtar)!;
    const kartlar = x.alternatifKartlari.map((id) => {
      const s_ = liste.find((o) => o.id === id);
      // Daha önce işaretli kart işaretlendiği hâliyle kalır (kart sonra değişse, talepten çıkarılsa da); yalnız "yenile" bugünkü özeti yazar.
      const onceki = varOlan?.find((o) => o.setId === id);
      if (onceki !== undefined && (s_ === undefined || !(x.alternatifKartlariYenile ?? []).includes(id))) return onceki;
      if (s_ === undefined) throw dogrulama(ILETILER.alternatifKartiListeDisi, `kalemler.${i}.alternatifKartlari`);
      return { setId: s_.id, ad: s_.ad, tur: s_.tur, ozet: s_.ozet };
    });
    sonuc.push({ kalemId: kalem.id, kartlar });
  }
  return sonuc;
}

// 3437 a (dilim 3a): teklif formu kalemlerin daraltılmış zarfını okur; zarfsız (hammadde dışı ya da kalitesiz) kalem listede yoktur.
export async function kalemZarflari(db: Db, id: string): Promise<KalemZarflariCevabi> {
  const t = await talepOku(db, id);
  if (t === null) throw bulunamadi(ILETILER.talepYok);
  const kabuller = await kalemKabulleri(db, [t]);
  const baglamlar = await kalemBaglamlari(db, t);
  const kalemler: KalemZarflariCevabi['kalemler'] = [];
  for (const x of t.kalemler) {
    const kk = kabuller.get(x.id);
    if (kk === undefined) continue;
    const zarf = await alternatifZarfiOku(db, kk.malzemeNo);
    if (zarf === null) continue;
    // 3593: işaretli alternatif kartlarının bugünkü çözülmüş sınırı; işaretlendiğinden beri değişen kart "degisti" ile gelir.
    // 4280 D5: her kart kalemin emrine göre koşul sonucuyla gelir; işaretli olmayan "satın almada önerilsin" kartları öneri olarak eklenir.
    const isaretli = kk.alternatifKartlari.filter((a) => a.setId !== null);
    const b = baglamlar.get(x.id)!;
    const kosullar = new Map((await alternatifKartiSecenekleri(db, kk.malzemeNo, 'talep', { ...b, gecmeyenDahil: true })).map((o) => [o.id, o.kosul]));
    const oneriler = (await alternatifKartiSecenekleri(db, kk.malzemeNo, 'satin_alma', b)).filter((o) => !isaretli.some((a) => a.setId === o.id));
    const sinirlar = await alternatifKartiSinirlari(db, kk.malzemeNo, [...isaretli.map((a) => a.setId!), ...oneriler.map((o) => o.id)]);
    const ana = await anaKartNitelikleri(db, kk.malzemeNo);
    kalemler.push({
      kalemId: x.id, malzemeNo: kk.malzemeNo, kabul: kk.kabul, zarf: daraltilmisZarf(zarf, kk.kabul), ...(ana === null ? {} : { islem: [...ana.islemler] }),
      alternatifKartlari: [
        ...isaretli.flatMap((a) => {
          const g = sinirlar.get(a.setId!);
          const kosul = kosullar.get(a.setId!);
          return g === undefined ? [] : [{ setId: g.setId, ad: a.ad, tur: a.tur, ozet: a.ozet, degisti: g.ozet !== a.ozet, ...(kosul === undefined ? {} : { kosul }), sinir: sinirCoz(g) }];
        }),
        ...oneriler.flatMap((o) => {
          const g = sinirlar.get(o.id);
          return g === undefined ? [] : [{ setId: g.setId, ad: g.ad, tur: g.tur, ozet: g.ozet, degisti: false, oneri: true, ...(o.kosul === undefined ? {} : { kosul: o.kosul }), sinir: sinirCoz(g) }];
        }),
      ],
    });
  }
  return { kalemler };
}
// Teklif satırındaki alternatifin sonucu kaydederken kalemin kabul sınırıyla yeniden hesaplanır; ekrandan gelen sonuç yazılmaz.
// 5124: kartı değişen kalemde önceki izin ve kart dayanağı düşer; yeni karta uymayan alternatif satırdan kalkar.
async function alternatifleriHesapla(db: Db, t: TalepYazimi, eski: Talep, kartiDegisen: ReadonlySet<string> = new Set(),
  yeniKabuller?: ReadonlyMap<string, KabulSiniri | null>): Promise<TalepYazimi> {
  if (!t.teklifler.some((q) => q.fiyatlar.some((f) => f.alternatif))) {
    return { ...t, teklifler: t.teklifler.map((q) => ({ ...q, fiyatlar: q.fiyatlar.map((f) => ({ ...f, alternatif: null, alternatifSonucu: null })) })) };
  }
  const kabuller = await kalemKabulleri(db, [t]);
  const zarflar = new Map<number, Awaited<ReturnType<typeof alternatifZarfiOku>>>();
  const isaretler = await kalemAlternatifKartlari(db, [eski.id]);
  const anaIslemleri = new Map<number, readonly string[] | null>();
  let baglamlar: Map<string, AlternatifBaglamlari> | null = null;
  const uyum = (k: NonNullable<AlternatifSonucu['kart']>, a: TeklifAlternatifi) => dondurulmusUyum(k, teklifAdayi(k.ana, a));
  const teklifler: TalepYazimi['teklifler'] = [];
  for (const [i, q] of t.teklifler.entries()) {
    const fiyatlar: typeof q.fiyatlar = [];
    for (const [j, gelen] of q.fiyatlar.entries()) {
      const kartDegisti = kartiDegisen.has(gelen.kalemId);
      const f = kartDegisti && gelen.alternatif ? { ...gelen, alternatif: { ...gelen.alternatif, kartId: null } } : gelen;
      if (!f.alternatif) { fiyatlar.push({ ...f, alternatif: null, alternatifSonucu: null }); continue; }
      const alan = `teklifler.${String(i)}.fiyatlar.${String(j)}.alternatif`;
      const ad = t.kalemler.find((x) => x.id === f.kalemId)?.ad ?? f.kalemId;
      const kk = kabuller.get(f.kalemId);
      if (kk !== undefined && !zarflar.has(kk.malzemeNo)) zarflar.set(kk.malzemeNo, await alternatifZarfiOku(db, kk.malzemeNo));
      const zarf = kk === undefined ? null : zarflar.get(kk.malzemeNo) ?? null;
      if (kartDegisti && (zarf === null || alternatifOlcuReddi(zarf, f.alternatif, ad) !== null)) { fiyatlar.push({ ...f, alternatif: null, alternatifSonucu: null }); continue; }
      if (zarf === null) throw dogrulama(ILETILER.alternatifZarfsiz(ad), alan);
      const red = alternatifOlcuReddi(zarf, f.alternatif, ad);
      if (red !== null) throw dogrulama(red, alan);
      const o = eski.teklifler.find((x) => x.id === q.id)?.fiyatlar.find((x) => x.kalemId === f.kalemId);
      const onceki = o === undefined || kartDegisti ? null : { alternatif: o.alternatif ?? null, alternatifSonucu: o.alternatifSonucu ?? null };
      // 3593: alternatif kartıyla gelen satır (S3, S6): aynı alternatifte dondurulan sınır kalır; yeni seçimde kart kalemde işaretli ve
      // işaretlendiğinden beri değişmemiş olmalı, bugünkü sınırı satıra dondurulur.
      let kart = dondurulmusKart(f.alternatif, onceki);
      const uyarilar: string[] = [];
      if (kart === null && f.alternatif.kartId != null) {
        const kartId = f.alternatif.kartId;
        const isaret = (isaretler.get(f.kalemId) ?? []).find((x) => x.setId === kartId);
        // 4280 D5 (karar a): işaretli olmayan kart, kalemin emrine göre koşulu tutan "satın almada önerilsin" kartıysa öneri olarak dondurulur.
        baglamlar ??= await kalemBaglamlari(db, { id: eski.id, uretimEmriId: eski.uretimEmriId, kalemler: t.kalemler });
        const b = baglamlar.get(f.kalemId) ?? await emirBaglami(db, eski.uretimEmriId);
        const oneri = isaret === undefined && (await alternatifKartiSecenekleri(db, kk!.malzemeNo, 'satin_alma', b)).some((o) => o.id === kartId);
        const setId = isaret?.setId ?? (oneri ? kartId : undefined);
        const g = setId == null ? undefined : (await alternatifKartiSinirlari(db, kk!.malzemeNo, [setId])).get(setId);
        if (g === undefined) throw dogrulama(ILETILER.alternatifKartiIsaretsiz(ad), alan);
        if (isaret !== undefined && g.ozet !== isaret.ozet) throw dogrulama(ILETILER.alternatifKartiDegisti(ad, isaret.ad), alan);
        // Risk e4: koşul dışı kalmış işaretli kart reddedilmez (3593 işaret kalır), sonuçta uyarı olarak görünür.
        if (isaret !== undefined) {
          const k = (await alternatifKartiSecenekleri(db, kk!.malzemeNo, 'talep', { ...b, gecmeyenDahil: true })).find((o) => o.id === kartId)?.kosul;
          if (k?.sonuc === 'gecmez') uyarilar.push(ILETILER.alternatifKosulDisi(g.ad));
        }
        kart = {
          setId: g.setId, ad: g.ad, tur: g.tur, ozet: g.ozet, nitelikler: g.nitelikler,
          ana: { ...g.ana, standartlar: [...g.ana.standartlar], islemler: [...g.ana.islemler], olcu: { ...g.ana.olcu } }, ...(oneri ? { oneri: true } : {}),
        };
      }
      if (kart !== null) {
        const r = kartliAlternatifSonucu(kart, f.alternatif, ad, uyum, onceki, uyarilar);
        if (typeof r === 'string') throw dogrulama(r, alan);
        fiyatlar.push({ ...f, alternatifSonucu: r });
        continue;
      }
      if (f.alternatif.islem != null && !anaIslemleri.has(kk!.malzemeNo)) anaIslemleri.set(kk!.malzemeNo, (await anaKartNitelikleri(db, kk!.malzemeNo))?.islemler ?? null);
      fiyatlar.push({ ...f, alternatifSonucu: alternatifSonucuHesapla(zarf, yeniKabuller?.has(f.kalemId) === true ? yeniKabuller.get(f.kalemId)! : kk!.kabul, f.alternatif, zarfDegerlendir, onceki, anaIslemleri.get(kk!.malzemeNo) ?? null) });
    }
    teklifler.push({ ...q, fiyatlar });
  }
  return { ...t, teklifler };
}

// 3437 a (dilim 3b-1): talep eden (açan ya da adına açılan) şartlı alternatifi onaylar ya da reddeder; izin gördüğü alternatife bağlıdır.
// Birleştirilmiş kaynak talebin sahibi burada karar vermez (teklif birleşik taleptedir; varsayım, DEVIR).
export async function alternatifIzni(db: Db, k: Kullanici, id: string, g: AlternatifIzniYazimi): Promise<Talebim> {
  // Kurallar kilit altında denetlenir ve sürüm artar: eski sürümle kayıt izni sessizce silemez, onayla yarışan ret yazılamaz (409).
  if (!(await s.talepKilitle(db, id))) throw bulunamadi(ILETILER.talepYok);
  const t = await talepOku(db, id);
  if (t === null) throw bulunamadi(ILETILER.talepYok);
  if (t.acanKisiId !== k.id && t.talepEdenKisiId !== k.id) throw yetkiYok(ILETILER.talebimSahibiDegil);
  const red = alternatifIzniReddi(t, g);
  if (red !== null) throw gecersiz(red);
  const izin = g.karar === 'onay' ? 'soru' : 'ret';
  if (await s.alternatifIzniYaz(db, id, g.teklifId, g.kalemId, g.alternatif, izin, k.id, g.notu) === 0) throw gecersiz(ILETILER.alternatifIzniYok);
  // 4280 D5 (karar a): onaylanan satın alma önerisi kalemin kabul listesine (işaretli kartlar) dondurulduğu özetiyle girer.
  const oneri = t.teklifler.find((q) => q.id === g.teklifId)?.fiyatlar.find((x) => x.kalemId === g.kalemId)?.alternatifSonucu?.kart;
  if (g.karar === 'onay' && oneri?.oneri === true && oneri.setId !== null) {
    const varOlan = (await kalemAlternatifKartlari(db, [id])).get(g.kalemId) ?? [];
    if (!varOlan.some((x) => x.setId === oneri.setId)) {
      await s.kalemAlternatifKartlariYaz(db, id, [{ kalemId: g.kalemId, kartlar: [...varOlan, { setId: oneri.setId, ad: oneri.ad, tur: oneri.tur, ozet: oneri.ozet }] }]);
    }
  }
  await s.talepSurumuArttir(db, id, t.surum);
  const ad = t.kalemler.find((x) => x.id === g.kalemId)?.ad ?? '';
  await s.hareketEkle(db, id, randomUUID(), `${ad}: şartlı alternatif ${g.karar === 'onay' ? 'onaylandı' : 'reddedildi'}${g.notu === '' ? '' : ` (${g.notu})`}`, k.id);
  const son = (await talepOku(db, id))!;
  return talebimCevabi(db, k, son);
}

// 3437 a (dilim 3b-2): karar bu kayıtta onaylanınca seçilen alternatiflerin kartı açılır (ONAYDA, açan onaylayan kişi) ya da aynı nitelikli
// kart bulunur; numara teklif satırına yazılır, sipariş satırı oradan alır. Kart onaylanana kadar mal kabul yapılamaz (aktif kart kuralı).
async function alternatifKartlariniAc(db: Db, k: Kullanici, id: string, t: TalepYazimi): Promise<TalepYazimi> {
  const kartNolari = t.teklifler.flatMap((q) => q.fiyatlar.flatMap((f) => (f.alternatifSonucu?.kartNo == null ? [] : [f.alternatifSonucu.kartNo])));
  const iptaller = new Set([...(await malzemeOzetleri(db, kartNolari))].flatMap(([no, o]) => (o.onayDurumu === 'iptal' ? [no] : [])));
  const bekleyen = kartBekleyenAlternatifler(t, iptaller);
  if (bekleyen.length === 0) return t;
  const kabuller = await kalemKabulleri(db, [t]);
  const kartlar = new Map<string, number>();
  for (const b of bekleyen) {
    const kk = kabuller.get(b.kalemId);
    const ad = t.kalemler.find((x) => x.id === b.kalemId)?.ad ?? '';
    if (kk === undefined) throw gecersiz(ILETILER.alternatifZarfsiz(ad));
    const r = await alternatifKartiAc(db, k, kk.malzemeNo, b.alternatif, b.kart ?? null);
    kartlar.set(`${b.teklifId}/${b.kalemId}`, r.no);
    const kod = (await malzemeOzetleri(db, [r.no])).get(r.no)?.kod ?? String(r.no);
    await s.hareketEkle(db, id, randomUUID(), r.yeni ? `${ad}: alternatif malzeme kartı açıldı, malzeme onayı bekliyor: ${kod}` : `${ad}: var olan alternatif kart kullanıldı: ${kod}`, k.id);
  }
  return { ...t, teklifler: t.teklifler.map((q) => ({ ...q, fiyatlar: q.fiyatlar.map((f) => {
    const no = kartlar.get(`${q.id}/${f.kalemId}`);
    return no === undefined || !f.alternatifSonucu ? f : { ...f, alternatifSonucu: { ...f.alternatifSonucu, kartNo: no } };
  }) })) };
}

// 3437-3b-3b (Risk plan 2): siparişe geçen alternatifli satır emrin bileşenini alternatif karta geçirir (ikame); satır kalkınca ya da talep
// iptal olunca, alternatifle teslim yoksa ikame geri alınır ve emir yeniden istenen kartı bekler. Teslimden sonra iptalde ikame kalır, kalan
// ihtiyaç alternatif kartla tamamlanır (varsayım). Kayıt öncesi ve sonrası satırlar karşılaştırılır; aynı satır yeniden kaydedilince değişmez.
async function alternatifIkameleriniEsitle(
  db: Db, k: Kullanici, id: string, talepNo: string, oncekiDurum: TalepDurumu, onceki: readonly s.AlternatifSiparisSatiri[],
): Promise<void> {
  // Önceki satırlar talep satırı yazılmadan önce okunur ama talebin durumu daha önce yazılmış olabilir: önceki durum kayıttan önceki talebinkidir.
  const once = onceki.map((x) => ({ ...x, talepDurumu: oncekiDurum }));
  const acik = (l: readonly s.AlternatifSiparisSatiri[]) => l.filter((x) => x.talepDurumu === 'siparis_verildi' && x.emirId !== null && !x.fason);
  const anahtar = (x: s.AlternatifSiparisSatiri) => `${String(x.satirId)}:${String(x.emirId)}:${String(x.alternatifNo)}`;
  const sonra = await s.alternatifSiparisSatirlari(db, id);
  const yeni = new Set(acik(sonra).map(anahtar));
  for (const x of acik(once)) {
    if (yeni.has(anahtar(x)) || Number(x.teslim) > 0) continue;
    if (await bilesenIkamesiGeriAl(db, k.id, { uretimEmriId: x.emirId!, alternatifNo: x.alternatifNo, kaynakOnEki: 'Satın alma ' })) {
      const emirNo = (await emirNolari(db, [x.emirId!])).get(x.emirId!) ?? String(x.emirId);
      const anaKod = (await malzemeOzetleri(db, [x.anaNo])).get(x.anaNo)?.kod ?? String(x.anaNo);
      await s.hareketEkle(db, id, randomUUID(), `${x.ad}: alternatif sipariş iptal edildi; ${emirNo} emri yeniden ${anaKod} malzemesini bekler.`, k.id);
    }
  }
  const eski = new Set(acik(once).map(anahtar));
  const gelen = sonra.filter((x) => x.talepDurumu === 'siparis_verildi' && !eski.has(anahtar(x)));
  if (gelen.length === 0) return;
  // Emirler artan sırayla kilitlenir (iki kayıt birbirini beklemez); kullanım ve ihtiyaç kilitten sonra okunur (Risk D1).
  for (const e of [...new Set(gelen.flatMap((x) => (x.emirId === null || x.fason ? [] : [x.emirId])))].sort((a, b) => a - b)) await ikameIcinEmriKilitle(db, e);
  const kartlar = await malzemeOzetleri(db, gelen.flatMap((x) => [x.anaNo, x.alternatifNo]));
  const emirler = await emirNolari(db, gelen.flatMap((x) => (x.emirId === null ? [] : [x.emirId])));
  for (const x of gelen) {
    const emirNo = x.emirId === null ? '' : emirler.get(x.emirId) ?? String(x.emirId);
    let ihtiyac: string | null = null;
    let kullanilan = '0';
    if (x.emirId !== null && !x.fason) {
      if (emirKartKullanimiCozucu === null) throw gecersiz(ILETILER.alternatifEmirdeKullanildi(x.ad, emirNo));
      const l = ((await emirMalzemeIhtiyaci(db, x.emirId)) ?? []).filter((m) => m.malzemeNo === x.anaNo);
      ihtiyac = l.length === 0 ? null : ondalikTopla(l.map((m) => m.brut));
      const u = await emirKartKullanimiCozucu(db, x.emirId, x.anaNo);
      kullanilan = ondalikTopla([u.netSarf, u.rezerve]);
    }
    const alt = kartlar.get(x.alternatifNo);
    const red = alternatifSiparisReddi({
      ad: x.ad, emirNo, fason: x.fason, emirVar: x.emirId !== null, kart: alt && { kod: alt.kod, onayDurumu: alt.onayDurumu, birim: alt.birim },
      anaBirim: kartlar.get(x.anaNo)?.birim ?? null, siparisBirimi: x.birim, miktar: x.miktar, ihtiyac, kullanilan,
    });
    if (red !== null) throw gecersiz(red);
    // 4104: alternatif kartla kabul edildiyse emrin ikame kaydına kartın kimliği ve dondurulan ad · özeti geçer (4103).
    const kart = x.kartAdi === null ? null : { setId: x.kartSetId, metin: [x.kartAdi, x.kartOzeti].filter((v) => v !== null && v !== '').join(' · ') };
    // 4280 D4 (madde 11): set kartında koşul emrin bağlamıyla yeniden denetlenir; geçmezse sipariş geçer, alternatif stokta kalır.
    const r = await kosulluIkameYap(db, k.id, { uretimEmriId: x.emirId!, anaNo: x.anaNo, alternatifNo: x.alternatifNo, kaynak: `Satın alma ${talepNo}`, kart });
    await s.hareketEkle(db, id, randomUUID(), r.yapildi
      ? `${x.ad}: ${emirNo} emrinde ${kartlar.get(x.anaNo)?.kod ?? ''} yerine alternatif ${alt!.kod} kullanılır.`
      : ILETILER.alternatifEmreUymuyor(x.ad, emirNo, alt!.kod, r.neden), k.id);
  }
}

// SAT-81 (2871-2 a): gruptaki talep siparişe geçince öteki açık talepler aynı işlemde iptal olur; gerekçe iptal nedenine ve geçmişe yazılır.
// İptal genel kayıttan geçer (onay bildirimi kapanır, Logo iptali işaretlenir) ve "İptali geri al" ile geri alınır.
async function guncellemeGrubunuKapat(db: Db, k: Kullanici, siparisteki: Talep, izYaz: FiyatIziYazici): Promise<void> {
  const grup = (await s.guncellemeGruplariOku(db, [siparisteki.id]));
  for (const u of guncellemeIptalleri(grup, siparisteki.id)) {
    const o = (await talepOku(db, u.id))!;
    const neden = ILETILER.guncellemeIptali(siparisteki.no);
    const hareket = { id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: `${neden} Talep kendiliğinden iptal edildi; iptal geri alınabilir.` };
    await talepKaydet(db, k, o.id, { ...o, durum: 'iptal', iptalNedeni: neden, hareketler: [...o.hareketler, hareket], surum: o.surum }, izYaz);
  }
}

// SAT-78 (2871): kalemlerin kg ile stok birimi karşılığı; 3100: kg stoklu kartta parça karşılığı. Kart bilgisi malzemelerden toplu okunur
// (talep sayısından bağımsız iki sorgu).
type KarsilikKalemi = { id: string; katalogId: string | null; miktar: string | null; birim: string };
async function kalemKarsiliklari(db: Db, talepler: readonly { kalemler: readonly KarsilikKalemi[] }[]): Promise<Map<string, BirimKarsiligi>> {
  const kalemler = talepler.flatMap((t) => t.kalemler).filter((x) => x.katalogId !== null && x.miktar !== null);
  if (kalemler.length === 0) return new Map();
  const nolar = new Map((await s.katalogMalzemeNolari(db, [...new Set(kalemler.map((x) => x.katalogId!))])).map((r) => [r.id, r.no]));
  const bilgiler = await malzemeMaliyetBilgileri(db, [...nolar.values()].flatMap((n) => (n === null ? [] : [n])));
  return new Map(kalemler.flatMap((x) => {
    const no = nolar.get(x.katalogId!);
    const c = kalemKarsiligi(x.miktar, x.birim, no == null ? undefined : bilgiler.get(no));
    return c === null ? [] : [[x.id, c] as const];
  }));
}

// 3121: kalemin kartından kalite, durum, işlem ve ölçü (kartın bugünkü hâli); kartsız ya da iptal kartlı kalem haritada yok. İki sorgu.
async function kalemOzellikleri(db: Db, talepler: readonly { kalemler: readonly { id: string; katalogId: string | null }[] }[]): Promise<Map<string, KalemOzelligi>> {
  const kalemler = talepler.flatMap((t) => t.kalemler).filter((x) => x.katalogId !== null);
  if (kalemler.length === 0) return new Map();
  const nolar = new Map((await s.katalogMalzemeNolari(db, [...new Set(kalemler.map((x) => x.katalogId!))])).map((r) => [r.id, r.no]));
  const kartNolari = [...nolar.values()].flatMap((n) => (n === null ? [] : [n]));
  const kartlar = await malzemeSatinAlmaAyrintilari(db, kartNolari);
  // 4550: teklif formu kalemin kodu yerinde kartın stok kodunu basar.
  const kodlar = await malzemeOzetleri(db, kartNolari);
  return new Map(kalemler.flatMap((x) => {
    const no = nolar.get(x.katalogId!);
    const a = no == null ? undefined : kartlar.get(no);
    if (a === undefined) return [];
    const { kayitsiz: _, ...o } = kopyaOzelligi(a);
    const aciklamalar = a.aciklamalar.filter((y) => y.trim() !== '');
    return [[x.id, { ...o, ...(aciklamalar.length ? { aciklamalar } : {}), kod: kodlar.get(no!)?.kod ?? null }] as const];
  }));
}

// 2881: revizyonu olmayan parçada alan hiç gelmez (eski bağ biçimi değişmez).
const revizyonAlani = (r: string | undefined): { revizyon?: string } => (r === undefined ? {} : { revizyon: r });
// 2429: talep ve açılış verisi kalem bağlarını taşır; adlar sahiplerinden (malzeme kartı, iş emri, firma). Okunamayan numarayla gelir.
async function kalemBaglariKur(db: Db, satirlar: Awaited<ReturnType<typeof s.kalemBaglariOku>>): Promise<Map<string, KalemBagiCikisi[]>> {
  if (satirlar.length === 0) return new Map();
  const uygulananlar = [...new Set(satirlar.flatMap((r) => (r.uygulananMalzemeNo === null ? [] : [r.uygulananMalzemeNo])))];
  const kartlar = await malzemeOzetleri(db, uygulananlar);
  // 2881: teklif isteme metni parçanın o anki yürürlükteki revizyonunu yazar (değişiklik yönetimi).
  const revizyonlar = uygulananlar.length === 0 ? new Map<number, string>() : await parcaRevizyonuCozucu(db, uygulananlar);
  const isler = await isEmriOzetleri(db, satirlar.flatMap((r) => (r.isEmriId === null ? [] : [r.isEmriId])));
  const firmaId = (id: number) => { const k = isler.get(id)?.kaynak; return k?.tur === 'fason' ? k.id : null; };
  const firmalar = await firmaOzetleri(db, [...new Set([...isler.keys()].flatMap((id) => { const f = firmaId(id); return f === null ? [] : [f]; }))]);
  const sartnameler = isler.size === 0 ? new Map<number, IsEmriSartnamesi[]>() : await isEmriSartnamesiCozucu(db, [...isler.keys()]);
  const haller = await hizmetParcaHalleri(db, [...isler.keys()]);
  const m = new Map<string, KalemBagiCikisi[]>();
  for (const r of satirlar) {
    const kart = r.uygulananMalzemeNo === null ? undefined : kartlar.get(r.uygulananMalzemeNo);
    const ie = r.isEmriId === null ? null : (isler.get(r.isEmriId) ?? null);
    const f = r.isEmriId === null ? null : firmaId(r.isEmriId);
    const sartname = r.isEmriId === null ? [] : sartnameler.get(r.isEmriId) ?? [];
    const hal = r.isEmriId === null ? undefined : haller.get(r.isEmriId);
    const bag: KalemBagiCikisi = {
      kalemId: r.kalemId,
      uygulanan: r.uygulananMalzemeNo === null ? null
        : { no: r.uygulananMalzemeNo, kod: kart?.kod ?? null, ad: kart?.ad ?? null, ...revizyonAlani(revizyonlar.get(r.uygulananMalzemeNo)) },
      fason: r.isEmriId === null ? null : {
        isEmriId: r.isEmriId, uretimEmriId: ie?.uretimEmriId ?? null, emirNo: ie?.emirNo || null, opNo: ie?.opNo ?? null, adim: ie?.ad ?? null,
        firmaId: f, firmaAdi: f === null ? null : (firmalar.get(f)?.ad ?? null),
        ...(sartname.length === 0 ? {} : { sartnameler: sartname.map(kalemSartnamesi) }),
        ...(hal === undefined ? {} : { parcaHali: hal }),
      },
    };
    m.set(r.talepId, [...(m.get(r.talepId) ?? []), bag]);
  }
  return m;
}

// 4898: kalemin emri ve iptali; fason kalemde fason iş emrinin emri. Emirsiz kalem haritada yoktur. Sorgu sayısı talep sayısıyla artmaz.
async function kalemEmirHalleri(db: Db, talepIdleri: readonly string[]): Promise<Map<string, KalemEmirHali>> {
  const baglar = talepIdleri.length === 0 ? [] : await s.kalemEmirBaglariOku(db, talepIdleri);
  if (baglar.length === 0) return new Map();
  const isler = await isEmriOzetleri(db, baglar.flatMap((b) => (b.isEmriId === null ? [] : [b.isEmriId])));
  const emri = (b: (typeof baglar)[number]): number | null => (b.isEmriId === null ? b.emirId : isler.get(b.isEmriId)?.uretimEmriId ?? b.emirId);
  const idler = baglar.map(emri).filter((x): x is number => x !== null);
  const [nolar, bitenler] = [await emirNolari(db, idler), await ihtiyaciBitenEmirler(db, idler)];
  return new Map(baglar.flatMap((b) => {
    const id = emri(b);
    return id === null ? [] : [[b.kalemId, { id, no: nolar.get(id) ?? `#${id}`, iptal: bitenler.has(id) }] as const];
  }));
}
// 4898: emir iptal edildi (iptalle aynı işlemde). Talep başına okunmamış tek bildirim: aynı talebin ikinci emri iptal olunca metni yenilenir.
const EMIR_IPTAL_HABERI = 'satin-alma.emir-iptal' as const;
export async function emirIptalYansit(db: Db, o: { uretimEmriId: number; kisiId: number }): Promise<void> {
  const isEmirleri = (await emirlerinIsEmriIdleri(db, [o.uretimEmriId])).get(o.uretimEmriId) ?? [];
  const idler = (await s.emreBagliTalepler(db, o.uretimEmriId, isEmirleri)).map((r) => r.id);
  for (const t of await talepleriYalinKur(db, await s.talepSatirlariIdlerle(db, idler))) {
    const emirler = [...new Set((t.iptalEmirler ?? []).map((x) => x.emirNo))];
    if (emirler.length === 0) continue;
    await bildirimGonder(db, { tur: EMIR_IPTAL_HABERI, kayitNo: t.no, baslik: `${t.no}: üretim emri iptal edildi`, metin: `${emirler.join(', ')} iptal edildi. Talep açık kaldı.`,
      yol: `/satin-alma/talepler?talep=${encodeURIComponent(t.id)}`, kaynakKimlik: t.id, haric: o.kisiId });
  }
}
// 4898: emir iptal penceresinde kapatılabilen talepler ve sürümleri. Yetki denetlemez; çağıran emir iptal yetkisiyle gelir.
export async function emirleKapatilabilirTalepler(db: Db, talepIdleri: readonly string[], kapananEmirler: readonly number[]): Promise<Map<string, number>> {
  const haller = await kalemEmirHalleri(db, talepIdleri);
  const kapanan = new Set(kapananEmirler);
  const talepler = await talepleriYalinKur(db, await s.talepSatirlariIdlerle(db, talepIdleri));
  return new Map(talepler.filter((t) => emirleKapatilirMi(t, t.kalemler.map((x) => haller.get(x.id)), kapanan)).map((t) => [t.id, t.surum]));
}
export async function talepleriEmirIcinKilitle(db: Db, talepIdleri: readonly string[]): Promise<void> { await s.talepleriKilitle(db, talepIdleri); }
// 4898: emir iptalinin satın alma yazımı. Emri iptal eden kişinin satın alma yetkisi aranmaz; komut yalnız "iptal" yazar ve kapatılabilirliği
// kilitten sonra kendisi denetler. Genel kayıttan geçmez: ayrılmış talep eden ya da kapanmış birim emrin iptalini durdurmaz. Teklifi, kararı
// ve siparişi olmayan talepte iptalin öteki yan işleri doğmaz; "İptali geri al" genel iptaldeki gibi çalışır.
export async function emirleTalepleriKapat(
  db: Db, k: Kullanici, g: { emirNo: string; kapananEmirler: readonly number[]; talepler: readonly { id: string; surum: number }[] },
): Promise<void> {
  const idler = g.talepler.map((t) => t.id);
  await s.talepleriKilitle(db, idler);
  const uygun = await emirleKapatilabilirTalepler(db, idler, g.kapananEmirler);
  if (g.talepler.some((t) => uygun.get(t.id) !== t.surum)) throw cakisma(ILETILER.emirleKapanmaz);
  const neden = ILETILER.emirleKapandi(g.emirNo);
  for (const { id, surum } of g.talepler) {
    const gelislerOnce = await gelisOncesi(db, id);
    if ((await s.talepIptalYaz(db, id, surum, neden)) === null) throw cakisma(ILETILER.emirleKapanmaz);
    await talepDieleriniKapat(db, k, (await s.kalemBaglariOku(db, [id])).map((b) => b.dieId));
    await s.talepIptaliniLogoyaIsaretle(db, id);
    await satinAlmaTalebiArsivle(db, k.id, id, true);
    await gelisFarkiniBildir(db, id, gelislerOnce);
    await s.hareketEkle(db, id, randomUUID(), `${neden} Talep emirle birlikte kapatıldı; iptal geri alınabilir.`, k.id);
    await talepGoreviniKapat(db, id);
    await talepOnayiGorevleriniKapat(db, id, { sonuc: 'geri-cekildi', kisiId: k.id });
    await bildirimKapat(db, { tur: EMIR_IPTAL_HABERI, kaynakKimlik: id });
  }
}
async function emirIptalHaberiniEsitle(db: Db, t: Pick<Talep, 'id' | 'iptalEmirler'>): Promise<void> {
  if ((t.iptalEmirler ?? []).length === 0) await bildirimKapat(db, { tur: EMIR_IPTAL_HABERI, kaynakKimlik: t.id });
}

// 898 a: kalem bağlarının görünen hâli; adlar sahiplerinden (malzeme kartı, iş emri). Silinmiş kart ya da iş emri numarayla yazılır.
async function kalemBagGorunumu(db: Db, talepIdleri: readonly string[]): Promise<Map<string, KalemBagi>> {
  const satirlar = talepIdleri.length === 0 ? [] : await s.kalemBaglariOku(db, talepIdleri);
  const kartlar = await malzemeOzetleri(db, satirlar.flatMap((r) => (r.uygulananMalzemeNo === null ? [] : [r.uygulananMalzemeNo])));
  const ozetler = await isEmriOzetleri(db, satirlar.flatMap((r) => (r.isEmriId === null ? [] : [r.isEmriId])));
  const uygulananNolar = [...new Set(satirlar.flatMap((r) => (r.uygulananMalzemeNo === null ? [] : [r.uygulananMalzemeNo])))];
  const revizyonlar = uygulananNolar.length === 0 ? new Map<number, string>() : await parcaRevizyonuCozucu(db, uygulananNolar);
  const isler = new Map(satirlar.flatMap((r) => (r.isEmriId === null ? [] : [r.isEmriId])).map((id) => {
    const o = ozetler.get(id);
    return [id, o === undefined ? `#${id}` : `${o.emirNo} · Op ${o.opNo}`] as const;
  }));
  const haller = await hizmetParcaHalleri(db, [...ozetler.keys()]);
  const m = new Map<string, KalemBagi>(satirlar.map((r) => {
    const kart = r.uygulananMalzemeNo === null ? undefined : kartlar.get(r.uygulananMalzemeNo);
    const hal = r.isEmriId === null ? undefined : haller.get(r.isEmriId);
    return [r.kalemId, {
      uygulanan: r.uygulananMalzemeNo === null ? null : kart ? `${kart.kod} · ${kart.ad ?? ''}`.trim() : `#${r.uygulananMalzemeNo}`,
      uygulananRevizyon: r.uygulananMalzemeNo === null ? null : revizyonlar.get(r.uygulananMalzemeNo) ?? null,
      uygulananKod: kart?.kod ?? null, uygulananAd: kart?.ad ?? null, uygulananNo: r.uygulananMalzemeNo,
      ...((x) => (x === null ? {} : { kilit: x }))(kalemKilidi(r, false)),
      ...(hal === undefined ? {} : { parcaHali: hal }),
      fasonAdim: r.isEmriId === null ? null : isler.get(r.isEmriId)!,
      satis: r.satisSiparisSatiriId !== null,
    }];
  }));
  const satisBaglari = satirlar.flatMap((r) => (r.satisSiparisSatiriId == null ? [] : [[r.kalemId, r.satisSiparisSatiriId] as const]));
  if (satisBaglari.length > 0 && satisKalemCozucu !== null) {
    const terminler = new Map((await satisKalemCozucu(db)).map((x) => [x.siparisSatiriId, x.termin]));
    for (const [kalemId, satirId] of satisBaglari) {
      const musteriTermini = terminler.get(satirId);
      if (musteriTermini != null) m.set(kalemId, { ...m.get(kalemId)!, musteriTermini });
    }
  }
  const kendi = talepIdleri.length === 0 ? [] : await s.kalemTerminEmirleriOku(db, talepIdleri);
  const nolar = await emirNolari(db, [...new Set(kendi.flatMap((r) => (r.uretimEmriId === null ? [] : [r.uretimEmriId])))]);
  for (const r of kendi) {
    m.set(r.kalemId, { ...(m.get(r.kalemId) ?? { uygulanan: null, fasonAdim: null }),
      kendi: { ihtiyacTarihi: r.ihtiyacTarihi, uretimEmriId: r.uretimEmriId, uretimEmriNo: r.uretimEmriId === null ? null : nolar.get(r.uretimEmriId) ?? `#${r.uretimEmriId}` } });
  }
  for (const r of talepIdleri.length === 0 ? [] : await s.rezerveEdilmeyenKalemler(db, talepIdleri)) {
    m.set(r.kalemId, { ...(m.get(r.kalemId) ?? { uygulanan: null, fasonAdim: null }), rezerveEdilmez: true });
  }
  for (const [kalemId, emir] of await kalemEmirHalleri(db, talepIdleri)) m.set(kalemId, { ...(m.get(kalemId) ?? { uygulanan: null, fasonAdim: null }), emir });
  return m;
}

// 898 a: ön talep yalnız planlı ya da başlamış emrin fason adımıdır; taslak emir henüz yayımlanmamıştır.
async function acikFasonlar(db: Db) {
  const l = await fasonIsEmirleri(db);
  const durumlar = await emirDurumlari(db, l.map((x) => x.uretimEmriId));
  return l.filter((x) => emirAcikMi(durumlar.get(x.uretimEmriId)));
}

// 898 a: fason ön talepler (açık, bağsız, yoksayılmamış, gönderilmemiş) ve hâlâ açık adımların yoksayma kararları. Talep açabilen herkes
// görür (903 a: yeni işlem yok); fiyat ve tedarikçi seçimi yoktur, firma rotadakidir; firmasız adım (2874) firma bekler. Dal 2: plan ihtiyacı fason adımların ardından gelir.
export async function onTalepleri(db: Db, k: Kullanici): Promise<OnTalepleriCevabi> {
  if (!onTalepGorur(k.islemler)) return { onTalepler: [], yoksayilanlar: [], musteridenBeklenenler: [] };
  const fason = await fasonOnTalepleri(db);
  const plan = await planOnTalepleri(db);
  const siparis = await siparisOnTalepleri(db);
  const kartlar = await malzemeOzetleri(db, plan.yoksaylar.map((y) => y.malzemeNo));
  const kisiler = await kisiAdlari(db, [...fason.yoksaylar, ...plan.yoksaylar].map((y) => y.kisiId));
  const ad = (x: { emirNo: string; opNo: number; adim: string | null }) => `${x.emirNo} · Op ${x.opNo}${x.adim ? ` ${x.adim}` : ''}`;
  const kartAdi = (no: number) => { const k = kartlar.get(no); return k ? `${k.kod}${k.ad ? ` ${k.ad}` : ''}` : String(no); };
  return {
    onTalepler: [...fason.onTalepler, ...plan.onTalepler, ...siparis.onTalepler],
    musteridenBeklenenler: [...plan.musteridenBeklenenler, ...siparis.musteridenBeklenenler],
    yoksayilanlar: [
      ...fason.yoksaylar.map((y) => ({
        id: y.id, kaynak: 'fason' as const, baslik: ad(fason.acik.get(y.isEmriId)!), neden: y.neden, kisiAdi: kisiler.get(y.kisiId) ?? null, zaman: y.zaman,
      })),
      ...plan.yoksaylar.map((y) => ({
        id: y.id, kaynak: 'plan' as const, baslik: kartAdi(y.malzemeNo), neden: y.neden, kisiAdi: kisiler.get(y.kisiId) ?? null, zaman: y.zaman,
      })),
    ],
  };
}
// 5591: işe bağlı ama adetten başka birimle alınan kalemin işinin bugünkü adedi; işi kapanan kalem haritada yoktur.
async function fasonAdetleri(
  db: Db, kalemler: readonly { id: string; birim: string }[], baglar: readonly { kalemId: string; isEmriId: number | null }[],
): Promise<Map<string, number>> {
  const baska = new Set(kalemler.filter((x) => !adetMi(x.birim)).map((x) => x.id));
  const isler = baglar.flatMap((b) => (b.isEmriId !== null && baska.has(b.kalemId) ? [[b.kalemId, b.isEmriId] as const] : []));
  if (isler.length === 0) return new Map();
  const adetler = new Map((await acikFasonlar(db)).map((x) => [x.isEmriId, x.adet]));
  return new Map(isler.flatMap(([kalemId, isEmriId]) => { const adet = adetler.get(isEmriId); return adet === undefined ? [] : [[kalemId, adet] as const]; }));
}
// Emir verilirse yalnız o emrin adımları (5442: talepte emir seçilince önerilen hizmet). Yetkiyi çağıran denetler.
export async function fasonOnTalepleri(db: Db, emirId?: number) {
  const adaylar = (await acikFasonlar(db)).filter((x) => emirId === undefined || x.uretimEmriId === emirId);
  const acik = new Map(adaylar.map((x) => [x.isEmriId, x]));
  const bagli = await s.fasonBagliIsEmirleri(db, [...acik.keys()]);
  const yoksaylar = (await s.fasonYoksaylari(db)).filter((y) => acik.has(y.isEmriId));
  // 3980: ön talebin parçası fason adımından dönen karttır (girdili emirde önceki adımın parçası), emrin ürünü değil.
  const donenler = fasonDonenKartCozucu === null ? new Map<number, number>() : await fasonDonenKartCozucu(db, adaylar.map((x) => x.isEmriId));
  const planGunleri = await fasonPlanGunleriOku(db, adaylar.map((x) => x.isEmriId));
  const liste = fasonOnTalepAdaylari(adaylar, bagli, new Set(yoksaylar.map((y) => y.isEmriId)), planGunleri)
    .map((x) => ({ ...x, malzemeNo: donenler.get(x.isEmriId) ?? x.malzemeNo }));
  const haller = await hizmetParcaHalleri(db, liste.map((x) => x.isEmriId));
  const terminler = await emirMusteriTerminleri(db, liste.map((x) => x.uretimEmriId));
  const kartlar = await malzemeOzetleri(db, liste.flatMap((x) => (x.malzemeNo === null ? [] : [x.malzemeNo])));
  const firmalar = await firmaOzetleri(db, [...new Set(liste.flatMap((x) => (x.firmaId === null ? [] : [x.firmaId])))]);
  const onTalepler = liste.map((x) => {
    const kart = x.malzemeNo === null ? undefined : kartlar.get(x.malzemeNo);
    const musteriTermini = terminler.get(x.uretimEmriId);
    return {
      kaynak: 'fason' as const, isEmriId: x.isEmriId, uretimEmriId: x.uretimEmriId, emirNo: x.emirNo, opNo: x.opNo, adim: x.adim,
      parca: kart && x.malzemeNo !== null ? { no: x.malzemeNo, kod: kart.kod, ad: kart.ad ?? '' } : null, urun: x.urun,
      ...((h) => (h === undefined ? {} : { parcaHali: h }))(haller.get(x.isEmriId)),
      miktar: x.adet, birim: 'adet', gerekenTarih: planGunleri.get(x.isEmriId)?.donus ?? null, terminGun: x.terminGun,
      gidis: planGunleri.get(x.isEmriId)?.gidis ?? null, ...(musteriTermini === undefined ? {} : { musteriTermini }),
      firmaAdi: x.firmaId === null ? null : (firmalar.get(x.firmaId)?.ad ?? null), ...(x.firmaId === null ? { firmaBekleniyor: true } : {}),
      firmada: x.gonderilen !== null && x.gonderilen > 0 ? Math.max(0, x.gonderilen - (x.donen ?? 0) - (x.hurda ?? 0)) : null,
    };
  });
  return { onTalepler, yoksaylar, acik };
}
// 3429-3 F3: satış siparişinin "Satın al" kalemleri. Siparişler satın almayı ithal etmez, satın alma da siparişleri; kaynak kablolamada
// kaydedilir. Kayıtsız süreçte satış ön talebi yoktur ve hızlı açma satış kalemini reddeder (ön talepte değil).
export interface SatisSiparisiKalemi { siparisSatiriId: number; siparisId: number; siparisNo: string; firmaId: number; malzemeNo: number; miktar: string; termin: string | null }
export type SatisSiparisiKalemCozucusu = (db: Db) => Promise<readonly SatisSiparisiKalemi[]>;
let satisKalemCozucu: SatisSiparisiKalemCozucusu | null = null;
export function satisSiparisiKalemCozucusuKaydet(c: SatisSiparisiKalemCozucusu | null): void { satisKalemCozucu = c; }
// İptal edilmemiş talepteki kalem bağı tutar: o kalem ön talep olmaz. Yalnız ticari mal (Risk D1 b): gelen mal kabulde bekleyen emirlere
// dağıtılabilir; satış kalemine ayırma 3429-3 F4'tedir, o gelene kadar üretimde kullanılabilen kart ön talep olmaz.
const SATIS_ON_TALEP_TURLERI: readonly string[] = ['ticari_mal'];
async function satisOnTalepAdaylari(db: Db): Promise<readonly SatisSiparisiKalemi[]> {
  if (satisKalemCozucu === null) return [];
  const l = await satisKalemCozucu(db);
  const bagli = new Set((await s.satisSatiriTalepleri(db, l.map((x) => x.siparisSatiriId))).map((r) => r.satirId));
  const kartlar = await malzemeOzetleri(db, [...new Set(l.map((x) => x.malzemeNo))]);
  return l.filter((x) => !bagli.has(x.siparisSatiriId) && SATIS_ON_TALEP_TURLERI.includes(kartlar.get(x.malzemeNo)?.tur ?? ''));
}
async function siparisOnTalepleri(db: Db) {
  const l = await satisOnTalepAdaylari(db);
  const kartlar = await malzemeOzetleri(db, [...new Set(l.map((x) => x.malzemeNo))]);
  const musteriler = await firmaAdlari(db, l.map((x) => x.firmaId));
  const { sahipler, sahipAdi } = await kartSahipleriniOku(db, l.map((x) => x.malzemeNo));
  const musteridenBeklenenler = l.flatMap((x): MusteridenBeklenen[] => {
    const k = kartlar.get(x.malzemeNo);
    if (!k || !sahipler.has(x.malzemeNo)) return [];
    return [{ malzeme: { no: x.malzemeNo, kod: k.kod, ad: k.ad ?? '' }, musteriAdi: sahipAdi(x.malzemeNo), miktar: Number(x.miktar), birim: k.birim ?? '', gerekenTarih: x.termin, isler: [x.siparisNo] }];
  });
  const onTalepler = l.flatMap((x) => {
    const k = kartlar.get(x.malzemeNo);
    if (!k || sahipler.has(x.malzemeNo)) return [];
    return [{
      kaynak: 'siparis' as const, siparisSatiriId: x.siparisSatiriId, siparisId: x.siparisId, siparisNo: x.siparisNo,
      musteriAdi: musteriler.get(x.firmaId) ?? null, malzeme: { no: x.malzemeNo, kod: k.kod, ad: k.ad ?? '' }, miktar: sade(x.miktar),
      birim: k.birim ?? '', gerekenTarih: null, ...(x.termin === null ? {} : { musteriTermini: x.termin }),
    }];
  });
  return { onTalepler, musteridenBeklenenler };
}
// Müşterinin göndereceği kart satın alınmaz; adı listede kimden bekleneceğini söyler.
async function kartSahipleriniOku(db: Db, nolar: readonly number[]) {
  const sahipler = await musterininKartlari(db, nolar);
  const adlar = await firmaAdlari(db, [...new Set(sahipler.values())]);
  return { sahipler, sahipAdi: (no: number): string | null => adlar.get(sahipler.get(no) ?? -1) ?? null };
}
// 3429-3 F3 (SIP-19, SIP-44): satış kalemine bağlı talepler. Kilit iptal edilmemiş her talepte, iptal reddi yalnız açık (teslim alınmamış) talepte.
export async function satisSatiriBagliKalemler(db: Db, satirIdleri: readonly number[]): Promise<ReadonlySet<number>> {
  return new Set((await s.satisSatiriTalepleri(db, satirIdleri)).map((r) => r.satirId));
}
export async function satisSatiriAcikTalepNolari(db: Db, satirIdleri: readonly number[]): Promise<string[]> {
  return [...new Set((await s.satisSatiriTalepleri(db, satirIdleri)).filter((r) => r.durum !== 'teslim_alindi').map((r) => r.no))];
}
// Sipariş iptali talep açmayla aynı kalem kilidini alır (Risk N2): ikisi aynı anda gelirse biri ötekini bekler. Akış okuması kilitsizdir.
export async function satisSatiriAcikTalepleriKilitle(db: Db, satirIdleri: readonly number[]): Promise<string[]> {
  await s.satisBagKilidi(db, satirIdleri);
  return satisSatiriAcikTalepNolari(db, satirIdleri);
}

// 4890: plan ihtiyacı okunduğu anda canlı plandan hesaplanır; canlıya almada yazılan tablo gelen malı, sarfı ve kapanan emri bilmez, depoya giren
// malzeme yeniden istenirdi. Plan satın almayı ithal eder, bağı kablolama kurar. Bağ yoksa hata: boş ya da eski liste gerçek eksiği gizlerdi.
export type PlanIhtiyaciCozucusu = (db: Db) => Promise<readonly (Omit<s.PlanIhtiyaciYazimi, 'miktar'> & { miktar: number | string })[]>;
let planIhtiyaciCozucu: PlanIhtiyaciCozucusu | null = null;
export function planIhtiyaciCozucusuKaydet(cozucu: PlanIhtiyaciCozucusu | null): void { planIhtiyaciCozucu = cozucu; }
async function guncelPlanIhtiyaclari(db: Db): Promise<s.PlanIhtiyaciSatiri[]> {
  if (planIhtiyaciCozucu === null) throw new Error('Plan ihtiyacı bağı kurulmamış (sunucu/kablolama/satin-alma.ts).');
  return (await planIhtiyaciCozucu(db)).map((i) => ({ ...i, miktar: String(i.miktar), emirler: [...i.emirler], dagilim: [...(i.dagilim ?? [])] }));
}
// Plan ihtiyacının ön talepleri ve hâlâ ihtiyaçta olan malzemelerin yoksayma kararları.
async function planOnTalepleri(db: Db) {
  const ihtiyaclar = await guncelPlanIhtiyaclari(db);
  const nolar = ihtiyaclar.map((i) => i.malzemeNo);
  const kartlar = await malzemeOzetleri(db, nolar);
  const yoksaylar = (await s.planYoksaylari(db)).filter((y) => nolar.includes(y.malzemeNo));
  const { sahipler, sahipAdi } = await kartSahipleriniOku(db, nolar);
  const hepsi = planOnTalepAdaylari({
    ihtiyaclar,
    birimler: new Map(nolar.map((n) => [n, kartlar.get(n)?.birim ?? null])),
    siparisler: await s.malzemeGelisleriOku(db, nolar),
    talepler: await s.acikTalepMiktarlari(db, nolar),
    emreBagli: [...(await s.emreBagliSiparisMiktarlari(db, nolar)), ...(await s.emreBagliTalepMiktarlari(db, nolar))],
    yoksaylar: new Map(yoksaylar.filter((y) => !sahipler.has(y.malzemeNo)).map((y) => [y.malzemeNo, y.miktar])),
  });
  const adaylar = hepsi.filter((a) => !sahipler.has(a.malzemeNo));
  const beklenenler = hepsi.filter((a) => sahipler.has(a.malzemeNo));
  return {
    adaylar,
    beklenenler,
    musteridenBeklenenler: beklenenler.flatMap((a): MusteridenBeklenen[] => {
      const k = kartlar.get(a.malzemeNo);
      return k ? [{ malzeme: { no: a.malzemeNo, kod: k.kod, ad: k.ad ?? '' }, musteriAdi: sahipAdi(a.malzemeNo), miktar: a.miktar, birim: k.birim ?? '', gerekenTarih: a.gerekenTarih, isler: a.emirler }] : [];
    }),
    yoksaylar,
    onTalepler: adaylar.flatMap((a) => {
      const k = kartlar.get(a.malzemeNo);
      if (!k) return [];
      return [{
        kaynak: 'plan' as const, malzeme: { no: a.malzemeNo, kod: k.kod, ad: k.ad ?? '' }, miktar: a.miktar, birim: k.birim ?? '',
        gerekenTarih: a.gerekenTarih, emirler: a.emirler, dagilim: a.dagilim, stokBilinmiyor: a.stokBilinmiyor, hesap: a.hesap,
        ...(a.hazirParca === undefined ? {} : { hazirParca: a.hazirParca }),
      }];
    }),
  };
}
// 3175: emrin ihtiyaç tablosunun satın alma sütunu. Emre bağlı talep kalemleri (2893 D2 okuması) ve bu emri anan plan ön talebi;
// fiyat ve tedarikçi yok. Yetki denetlemez; çağıran satın alma ya da açık sipariş okumasını denetler.
// 4391: partide üst kayıt atasına (dağıtımdan önce) bağlanmış talep ve sipariş kalemi de okunur; yalnız görünüm, kalem bölünmez.
export async function emrinSatinAlmaDurumlari(db: Db, uretimEmriId: number, emirNo: string): Promise<Map<number, EmirSatinAlmaDurumu>> {
  const emirler = [uretimEmriId, ...((await ustKayitAtalari(db, [uretimEmriId])).get(uretimEmriId) ?? [])];
  const kalemler = await s.emirTedarikDurumlariOku(db, emirler, []);
  // 4216 A: kırılımı olan satırda emrin payı kalmadıysa (açık talep ya da sipariş karşıladı) emir ön talepte sayılmaz.
  const plan = await planOnTalepleri(db);
  const buEmrin = (l: typeof plan.adaylar) => l
    .filter((a) => (a.dagilim.length > 0 ? a.dagilim.some((d) => d.emirId === uretimEmriId) : a.emirler.includes(emirNo))).map((a) => a.malzemeNo);
  return emirSatinAlmaDurumlari(kalemler.filter((k) => k.uretimEmriId !== null && emirler.includes(k.uretimEmriId)), buEmrin(plan.adaylar), buEmrin(plan.beklenenler));
}
// Yalnız açık fason adım ya da gösterilen plan ihtiyacı yoksayılır. Fasonda ikinci kez yoksaymak ilk kararı bozmaz; planda karar o anki
// kalanla yenilenir.
export async function onTalepYoksay(db: Db, k: Kullanici, g: OnTalepYoksayYazimi): Promise<{ tamam: true }> {
  if (!onTalepGorur(k.islemler)) throw yetkiYok(ILETILER.onTalepSatinAlmaya);
  if (g.kaynak === 'plan') {
    const a = (await planOnTalepleri(db)).adaylar.find((x) => x.malzemeNo === g.malzemeNo);
    if (!a) throw dogrulama(ILETILER.planOnTalepYok, 'malzemeNo');
    await s.planYoksayYaz(db, { malzemeNo: g.malzemeNo, miktar: a.kalan, neden: g.neden, kisiId: k.id });
    return { tamam: true };
  }
  if (!(await acikFasonlar(db)).some((x) => x.isEmriId === g.isEmriId)) throw dogrulama(ILETILER.fasonOnTalepYok, 'isEmriId');
  await s.fasonYoksayEkle(db, { isEmriId: g.isEmriId, neden: g.neden, kisiId: k.id });
  return { tamam: true };
}
// 4905 a: plan ihtiyacı kalmayan malzemenin yoksayma kararı biter; ihtiyaç yeniden doğunca ön talepte tam görünür. Eksik sürerken açık talep ya da
// siparişin kalanı sıfırlaması kararı bitirmez. Fason karar iş emrinindir, adım kapanınca listeden düşer.
const bitenYoksaymalar = async (db: Db, ihtiyactakiler: Iterable<number>): Promise<s.PlanYoksaySatiri[]> => {
  const kalan = new Set(ihtiyactakiler);
  return (await s.planYoksaylari(db)).filter((y) => !kalan.has(y.malzemeNo));
};
const YOKSAYMA_BITISI_DENETIM_YOLU = '/is/satin-alma-yoksayma-bitisi';
// Kararı kimin ne zaman verdiği uç denetiminde, sistemin bitirdiği burada: kişisiz satır, silinen kararın kendisiyle.
async function yoksaymalariBitir(db: Db, bitenler: readonly s.PlanYoksaySatiri[], neden: 'canliya-alma' | 'ihtiyac-bitti'): Promise<void> {
  const silinen = new Set(await s.planYoksaylariSil(db, bitenler));
  if (silinen.size === 0) return;
  await denetimYaz(db, {
    kisiId: null, yontem: 'POST', yol: YOKSAYMA_BITISI_DENETIM_YOLU, modul: 'satin-alma', yetki: 'satin-alma.on-talep',
    parametre: { neden }, govde: { silinen: bitenler.filter((y) => silinen.has(y.id)) },
  });
}
// İhtiyaç tek görüntüden hesaplanır: arada taşınan stok ihtiyacı bir an bitmiş gösterip kararı silmesin. Yoksayma yoksa hesap yapılmaz.
export async function bitenYoksaymalariKapat(vt: Pick<Veritabani, 'tx' | 'okumaTx'>): Promise<void> {
  const bitenler = await vt.okumaTx(async (db) => ((await s.planYoksaylari(db)).length === 0 ? [] : bitenYoksaymalar(db, (await guncelPlanIhtiyaclari(db)).map((i) => i.malzemeNo))));
  if (bitenler.length > 0) await vt.tx((db) => yoksaymalariBitir(db, bitenler, 'ihtiyac-bitti'));
}
export async function onTalepGeriAl(db: Db, k: Kullanici, id: number): Promise<{ tamam: true }> {
  if (!onTalepGorur(k.islemler)) throw yetkiYok(ILETILER.onTalepSatinAlmaya);
  if (!(await s.onTalepYoksaySil(db, id))) throw bulunamadi(ILETILER.onTalepYoksayYok);
  return { tamam: true };
}

// 2874-1 a: sipariş verilince firması seçilmemiş fason adımın firması siparişin tedarikçisidir. Bir adıma iki tedarikçiden sipariş
// verildiyse firma seçilmez (hangisi olduğu uydurulmaz); adım "firma bekleniyor" kalır, emir ekranından seçilir.
async function fasonFirmalariniYaz(db: Db, k: Kullanici, talepId: string): Promise<void> {
  const satirlar = await s.siparisFasonFirmalari(db, talepId);
  for (const x of satirlar) {
    if (satirlar.filter((y) => y.isEmriId === x.isEmriId).length !== 1) continue;
    await fasonFirmasiniSiparistenYaz(db, k.id, x.isEmriId, x.firmaId);
  }
}

// 898 a: talebe çevrilen fason adım açık, bağsız olmalı; denetim ile yazma arası iş emri başına kilitlidir. Uygulanan kart fiziksel karttır.
async function hizliBaglariDenetle(db: Db, g: HizliAcYazimi): Promise<void> {
  const isler = g.kalemler.flatMap((x) => (x.isEmriId === null ? [] : [x.isEmriId]));
  await s.fasonBagKilidi(db, isler);
  const acik = isler.length === 0 ? new Map<number, number>()
    : new Map((await acikFasonlar(db)).map((x) => [x.isEmriId, x.uretimEmriId]));
  const bagli = await s.fasonBagliIsEmirleri(db, isler);
  const red = hizliBagReddi(g.tur, g.kalemler, g.uretimEmriId, (i) => (bagli.has(i) ? undefined : acik.get(i)));
  if (red !== null) throw dogrulama(red, 'kalemler');
  const uygulananlar = [...new Set(g.kalemler.flatMap((x) => (x.uygulananMalzemeNo === null ? [] : [x.uygulananMalzemeNo])))];
  const kartlar = await malzemeOzetleri(db, uygulananlar);
  for (const no of uygulananlar) {
    const kartRed = uygulananKartReddi(kartlar.get(no));
    if (kartRed !== null) throw dogrulama(kartRed, 'kalemler');
  }
}

// #375: ana sayfadan talep. Kişi her zaman oturumdaki kişidir; kart seçilen kalem kataloğa bağlanır (katalogda yoksa karttan açılır),
// kartsız kalem "kart bekliyor" kalır. Talep taslak açılır: satın almanın iş kutusundadır, talep eden düzeltip silebilir.
// Numara ayardaki kalıptan gelir. Talep ve sipariş numarası Logo fiş numarası olur; sığmayan kalıp kayıt açtırmaz.
const LOGO_FIS_NO_EN_COK = 16;
async function belgeNo(db: Db, anahtar: 'satin-alma.talep-no' | 'satin-alma.siparis-no',
  varMi: (no: string) => Promise<boolean>, alanlar?: Readonly<Record<string, string>>): Promise<string> {
  const no = await numaraAl(db, anahtar, { varMi, ...(alanlar === undefined ? {} : { alanlar }) });
  if (no.length > LOGO_FIS_NO_EN_COK) throw gecersiz(ILETILER.numaraUzun);
  return no;
}
// 4763: eksikli Logo talebine ayrılan numara; talep açılınca bu numarayı alır. Numara kategorinin ön koduyla başlar, kategorisiz yol
// (Logo, kategorileri farklı taleplerin birleşimi) ST ile sürer.
export const talepNoAyir = async (db: Db, kategori: string | null = null): Promise<string> =>
  belgeNo(db, 'satin-alma.talep-no', (x) => s.talepNoVarMi(db, x), { ONKOD: await talepOnKodu(db, kategori) });
const siparisNoVerici = (db: Db) => () => belgeNo(db, 'satin-alma.siparis-no', (x) => s.siparisNoVarMi(db, x));
// 4414 (B1): RFQ numarası Logo'ya gitmez; uzunluğu yalnız sütun kısıtı sınırlar.
const rfqNoVerici = (db: Db) => () => numaraAl(db, 'satin-alma.rfq-no', { varMi: (x) => s.rfqNoVarMi(db, x) });

// 2428-1: fason talebi her kalem için dış işlem emri açar, taleple aynı işlemde (biri düşerse talep de açılmaz). Emrin adımında var olan
// belge bağlanır, ikincisi açılmaz; partide yeni belge açılır: parça uygulanan kart, işlem kalemin hizmet kartı, termin talebin ihtiyaç tarihi.
async function fasonDieleriAc(db: Db, k: Kullanici, g: HizliAcYazimi, terminler: readonly (string | null)[]): Promise<(number | null)[]> {
  const idler: (number | null)[] = [];
  for (const [i, x] of g.kalemler.entries()) {
    const aciklama = x.aciklama === '' ? null : x.aciklama;
    const acilan = x.isEmriId !== null
      ? await dieAc(db, k.id, { kaynak: 'emir', isEmriId: x.isEmriId, aciklama }, { acilis: 'talep', varsaVer: true })
      : await dieAc(db, k.id, {
        kaynak: 'parti', malzemeNo: x.uygulananMalzemeNo!, partiId: x.partiId!, konumId: x.konumId, operasyonTipiId: null, hizmetNo: x.malzemeNo,
        adet: Number(x.miktar), firmaId: null, planlananGidis: null, termin: terminler[i] ?? null, aciklama,
      }, { acilis: 'talep' });
    idler.push(acilan.id);
  }
  return idler;
}

// 4047: talepten açılan partideki belge talebe aittir; talep iptal edilir, silinir ya da kalem çıkarılırsa belge açıkta kalmasın diye iptal
// edilir. Gidişi olan belgede parça firmadadır, dönüşle kapanır; emre bağlı belge adımla kapanır (UE-DIE-5). İkisine dokunulmaz.
async function talepDieleriniKapat(db: Db, k: Kullanici, dieIdleri: readonly (number | null)[]): Promise<void> {
  for (const id of new Set(dieIdleri.flatMap((x) => (x === null ? [] : [x])))) {
    const d = await dieOku(db, id);
    if (d.kaynak.tur !== 'parti' || d.acilis !== 'talep' || d.durum !== 'acik') continue;
    await dieIptal(db, k.id, id, d.surum);
  }
}

// 4047: iptali geri alınan talepte kalemin iptal edilmiş parti belgesi aynı bilgilerle yeniden açılır ve kaleme bağlanır; iptal edilmiş
// belge geçmiş olarak kalır, yeniden açılmaz.
async function talepDieleriniYenile(db: Db, k: Kullanici, talepId: string): Promise<void> {
  const yeniler: s.KalemBagSatiri[] = [];
  for (const b of await s.kalemBaglariOku(db, [talepId])) {
    if (b.dieId === null) continue;
    const d = await dieOku(db, b.dieId);
    if (d.kaynak.tur !== 'parti' || d.acilis !== 'talep' || d.durum !== 'iptal' || d.malzeme === null || d.adet === null) continue;
    const acilan = await dieAc(db, k.id, {
      kaynak: 'parti', malzemeNo: d.malzeme.no, partiId: d.kaynak.partiId, konumId: d.kaynak.konumId, operasyonTipiId: d.operasyonTipi?.id ?? null,
      hizmetNo: d.hizmet?.no ?? null, adet: d.adet, firmaId: d.firmaId, planlananGidis: d.planlananGidis, termin: d.termin, aciklama: d.aciklama,
    }, { acilis: 'talep' });
    yeniler.push({ ...b, dieId: acilan.id });
  }
  await s.kalemBaglariYaz(db, talepId, yeniler);
}

export async function hizliAc(db: Db, k: Kullanici, g: HizliAcYazimi, izYaz: FiyatIziYazici): Promise<Talebim> {
  if (onTalepBagiVar(g.kalemler) && !onTalepGorur(k.islemler)) throw yetkiYok(ILETILER.onTalepSatinAlmaya);
  // Fason, satış ve plan ön talebinde ihtiyacı sistem çıkarmıştır: açanın rolü sorulmaz, seçilmemişse kategori hazır gelir.
  const onTalepten = onTalepBagiVar(g.kalemler);
  const kategori = g.kategori ?? (onTalepten ? await hazirKategori(db, g.tur === 'malzeme' ? 'URT' : 'DOP') : null);
  if (kategori !== null || !onTalepten) await acilisKategorisiniDenetle(db, k, kategori, g.tur, onTalepten);
  g.kalemler.forEach((x, i) => {
    const red = hizliKalemReddi(x);
    if (red !== null) throw dogrulama(red, `kalemler.${i}`);
  });
  const fasonRed = fasonKalemReddi(g.tur, g.kalemler);
  if (fasonRed !== null) throw dogrulama(fasonRed.ileti, `kalemler.${fasonRed.sira}`);
  await hizliBaglariDenetle(db, g);
  const satislar = g.kalemler.flatMap((x) => (typeof x.satisSiparisSatiriId === 'number' ? [x.satisSiparisSatiriId] : []));
  const satisNolari: string[] = [];
  if (satislar.length > 0) {
    await s.satisBagKilidi(db, satislar);
    const bekleyen = new Map((await satisOnTalepAdaylari(db)).map((x) => [x.siparisSatiriId, x]));
    const satisRed = satisBagReddi(g.tur, g.kalemler, (id) => bekleyen.get(id)?.malzemeNo);
    if (satisRed !== null) throw dogrulama(satisRed, 'kalemler');
    satisNolari.push(...new Set(satislar.map((id) => bekleyen.get(id)!.siparisNo)));
  }
  const nolar = [...new Set(g.kalemler.flatMap((x) => (x.malzemeNo === null ? [] : [x.malzemeNo])))];
  const kartlar = await malzemeOzetleri(db, nolar);
  const taslaklar = g.tur === 'fason' ? new Map<number, OnaysizKartDurumu>() : await onaysizKartDurumlari(db, nolar);
  for (const no of nolar) {
    const red = onaysizKartReddi(kartlar.get(no), taslaklar.get(no), (x) => talepKartiReddi(x, g.tur));
    if (red !== null) throw dogrulama(red, 'kalemler');
  }
  if (nolar.length > 0) await s.katalogEklemeKilidi(db);
  const baglar = new Map((await s.katalogBaglari(db, nolar)).map((b) => [b.no, b.id]));
  for (const no of nolar.filter((n) => !baglar.has(n))) {
    const yeni = await katalogKaydet(db, k, { id: randomUUID(), malzemeNo: no, ozellik: '', notlar: '', takmaAdlari: [], surum: null });
    baglar.set(no, yeni.id);
  }
  const kalemler: TalepYazimi['kalemler'] = g.kalemler.map((x) => {
    const kart = x.malzemeNo === null ? null : kartlar.get(x.malzemeNo)!;
    const kopya = kart === null ? null : kartKopyasi(kart);
    return {
      id: randomUUID(), katalogId: x.malzemeNo === null ? null : baglar.get(x.malzemeNo)!, ad: kopya?.ad ?? x.ad, ozellik: x.aciklama,
      miktar: sade(x.miktar), birim: kopya?.birim ?? x.birim, kategori: kopya?.kategori ?? KARTSIZ_KATEGORI[g.tur],
    };
  });
  const turev = kalemTerminEmriTuret(g.kalemler, { ihtiyacTarihi: g.ihtiyacTarihi, uretimEmriId: g.uretimEmriId });
  // 4507 (madde 1): kalemlerden biri emre bağlıysa proje emirden gelir; talep projesi seçilmez (projeyiDenetle kalem emirlerini yazımdan önce göremez).
  if (g.projeId != null && turev.kalemler.some((x) => x.uretimEmriId !== null)) throw dogrulama(ILETILER.projeEmirli, 'projeId');
  // Emirli talepte proje emirdedir; ön talebi sistem çıkarmıştır, projesizliği onu durdurmaz.
  const projeIster = !onTalepten && turev.talep.uretimEmriId === null && turev.kalemler.every((x) => x.uretimEmriId === null);
  const projeId = g.projeId ?? (projeIster ? await kategorininGenelProjesi(db, k.id, kategori) : null);
  if (projeIster && projeId === null) throw dogrulama(ILETILER.projeZorunlu, 'projeId');
  for (const e of new Set(g.kalemler.map((x) => (x.uretimEmriId !== undefined ? x.uretimEmriId : g.uretimEmriId)))) await emriDenetle(db, e, null);
  const t: TalepYazimi = {
    id: g.id, baslik: hizliBaslik(kalemler.map((x) => x.ad)), birim: null, talepEdenKisiId: k.id, oncelik: 'normal', ihtiyacTarihi: turev.talep.ihtiyacTarihi,
    notlar: g.aciklama, durum: 'taslak', iptalNedeni: '', agirliklar: null, kalemler, teklifIstekleri: [], teklifler: [], karar: null,
    onaylar: [], hareketler: [], senaryolar: [], uretimEmriId: turev.talep.uretimEmriId, projeId, kategori,
  };
  await kabulleriDenetle(db, g.kalemler.map((x, i) => ({ sira: i, malzemeNo: x.malzemeNo, kabul: x.kabul ?? null })));
  const alternatifler = await gelenAlternatifler(db, null, g.kalemler, kalemler, false, g.uretimEmriId);
  const acilan = await talepAc(db, k, t, izYaz);
  await s.kalemAlternatifKartlariYaz(db, t.id, alternatifler);
  await kalemTerminEmriYaz(db, t.id, kalemler.map((x) => x.id), turev.kalemler);
  // 4680: işaret emre bağlı kalemindir; emirsiz kalemde yazılmaz (talebe sonradan emir bağlanırsa kalem işaretlidir).
  await s.kalemRezerveSecimleriYaz(db, t.id, g.kalemler.flatMap((x, i) => (
    x.emreRezerve === false && (turev.talep.uretimEmriId ?? turev.kalemler[i]!.uretimEmriId) !== null ? [{ kalemId: kalemler[i]!.id, emreRezerve: false }] : [])));
  await s.kalemKabulleriYaz(db, t.id, g.kalemler.flatMap((x, i) => {
    const kabul = kabulYazimi(x.kabul ?? null);
    return kabul === null ? [] : [{ kalemId: kalemler[i]!.id, kabul }];
  }));
  const dieler = g.tur === 'fason' ? await fasonDieleriAc(db, k, g, turev.kalemler.map((x) => x.ihtiyacTarihi ?? turev.talep.ihtiyacTarihi)) : g.kalemler.map(() => null);
  await s.kalemBaglariYaz(db, t.id, g.kalemler.flatMap((x, i) => (x.uygulananMalzemeNo === null && x.isEmriId === null && dieler[i] === null && (x.satisSiparisSatiriId ?? null) === null ? []
    : [{ kalemId: kalemler[i]!.id, uygulananMalzemeNo: x.uygulananMalzemeNo, isEmriId: x.isEmriId, dieId: dieler[i] ?? null, satisSiparisSatiriId: x.satisSiparisSatiriId ?? null }])));
  if (satisNolari.length > 0) await s.hareketEkle(db, t.id, randomUUID(), `Satış siparişi kaleminden açıldı: ${satisNolari.join(', ')}`, k.id);
  return projeli(db, acilan, talebim(acilan, await kalemBagGorunumu(db, [t.id]), await kalemKarsiliklari(db, [acilan]), await kalemOzellikleri(db, [acilan]), await kalemKabulleri(db, [acilan]), sartliAlternatifler(acilan)));
}

// E-13: Kalite Merkezi stok üzerinden satın almayı ithal eder; tedarikçi onay durumunu sunucu açılışında kablolama kaydeder (ADR 0006).
// Kayıtsız süreçte (çözücüyü kurmayan araç ya da test) kalite durumu bilinmez: denetlenmez ve gösterimde null'dır.
// 2424: fason adımın planlanan gidişi ve dönüşü canlı plandaki başlangıcı ile bitişidir (tesis günü). Plan satın almayı okuduğu için bağı kablolama kurar;
// bağ yoksa ya da adım canlıda değilse boş.
export type PlanlananGidisCozucusu = (db: Db, isEmriIdleri: readonly number[]) => Promise<readonly { isEmriId: number; baslangic: string; bitis: string }[]>;
let planlananGidisCozucu: PlanlananGidisCozucusu | null = null;
export function planlananGidisCozucusuKaydet(cozucu: PlanlananGidisCozucusu | null): void { planlananGidisCozucu = cozucu; }
export const canliYerlesimler = async (db: Db, isEmriIdleri: readonly number[]): Promise<readonly { isEmriId: number; baslangic: string; bitis: string }[]> =>
  (planlananGidisCozucu === null || isEmriIdleri.length === 0 ? [] : planlananGidisCozucu(db, isEmriIdleri));
async function fasonPlanGunleriOku(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, FasonPlanGunleri>> {
  if (planlananGidisCozucu === null || isEmriIdleri.length === 0) return new Map();
  return fasonPlanGunleri(await planlananGidisCozucu(db, isEmriIdleri), (z) => tesisGunu(new Date(z)));
}
// 3980: fason adımından dönen kart stoktadır (stok satın almayı ithal eder); bağ yoksa emrin ürünü kalır.
export type FasonDonenKartCozucusu = (db: Db, isEmriIdleri: readonly number[]) => Promise<ReadonlyMap<number, number>>;
let fasonDonenKartCozucu: FasonDonenKartCozucusu | null = null;
export function fasonDonenKartCozucusuKaydet(cozucu: FasonDonenKartCozucusu | null): void { fasonDonenKartCozucu = cozucu; }
// 2426: stok satın almayı ithal eder; firmanın fason kutusu çözücüyle gelir (sunucu/kablolama.ts).
export type FasonKonumuCozucusu = (db: Db, firmaIdler: readonly number[]) => Promise<ReadonlyMap<number, number>>;
let fasonKonumuCozucu: FasonKonumuCozucusu | null = null;
export function fasonKonumuCozucusuKaydet(cozucu: FasonKonumuCozucusu | null): void { fasonKonumuCozucu = cozucu; }
// 3876: GKK kararı Kalite Merkezi'ndedir ve Kalite Merkezi satın almayı ithal eder; mal kabul satırı başına karar kablolamayla gelir
// (kalite-merkezi/disari girisOzetleri). Bağ yoksa kalite boş kalır.
export type GkkKarariCozucusu = (db: Db, malKabulSatirIdleri: readonly number[]) => Promise<ReadonlyMap<number, { karar: KmGirisKarari | null; hataliMiktar: string | null }>>;
let gkkKarariCozucu: GkkKarariCozucusu | null = null;
export function gkkKarariCozucusuKaydet(cozucu: GkkKarariCozucusu | null): void { gkkKarariCozucu = cozucu; }
// 4046: GKK'sı ya da hatalı miktar kararı bekleyen mal kabul satırları da Kalite Merkezi'ndedir; bağ yoksa bekleyen sayılmaz.
export type GkkDurumuCozucusu = (db: Db, malKabulSatirIdleri: readonly number[]) => Promise<ReadonlyMap<number, 'gkk_bekliyor' | 'karar_bekliyor' | 'kapandi'>>;
let gkkDurumuCozucu: GkkDurumuCozucusu | null = null;
export function gkkDurumuCozucusuKaydet(cozucu: GkkDurumuCozucusu | null): void { gkkDurumuCozucu = cozucu; }
async function siparisKaliteleri(db: Db, siparisSatirIdleri: readonly number[]): Promise<(satirIdleri: readonly number[]) => { kalite: Kalite | null; gkkBekleyen: number }> {
  if ((gkkKarariCozucu === null && gkkDurumuCozucu === null) || siparisSatirIdleri.length === 0) return () => ({ kalite: null, gkkBekleyen: 0 });
  const baglar = await s.siparisSatiriMalKabulleri(db, siparisSatirIdleri);
  const satirlar = [...new Set(baglar.map((b) => b.malKabulSatirId))];
  const kararlar = gkkKarariCozucu === null ? new Map() : await gkkKarariCozucu(db, satirlar);
  const durumlar = gkkDurumuCozucu === null ? new Map() : await gkkDurumuCozucu(db, satirlar);
  return (satirIdleri) => {
    const ilgili = baglar.filter((b) => satirIdleri.includes(b.siparisSatiriId)).map((b) => b.malKabulSatirId);
    const sonuclar = ilgili.flatMap((id) => {
      const g = kararlar.get(id);
      const sonuc = g === undefined ? null : gkkSonucu(g);
      return sonuc === null ? [] : [sonuc];
    });
    const gkkBekleyen = new Set(ilgili.filter((id) => { const d = durumlar.get(id); return d !== undefined && d !== 'kapandi'; })).size;
    return { kalite: gkkBekleyen > 0 ? null : gkkKalitesi(sonuclar), gkkBekleyen };
  };
}

export type KaliteDurumuCozucusu = (db: Db, firmaIdler: readonly number[]) => Promise<ReadonlyMap<number, KmTedarikciDurumu>>;
let kaliteDurumuCozucu: KaliteDurumuCozucusu | null = null;
export function kaliteDurumuCozucusuKaydet(cozucu: KaliteDurumuCozucusu | null): void { kaliteDurumuCozucu = cozucu; }
const kaliteDurumlari = async (db: Db, firmaIdler: readonly number[]): Promise<ReadonlyMap<number, KmTedarikciDurumu>> =>
  kaliteDurumuCozucu === null || firmaIdler.length === 0 ? new Map() : kaliteDurumuCozucu(db, firmaIdler);

// 4513 madde 7 b: sipariş reddi tedarikçi değerlendirme durumundan (kalite-merkezi tedarikciDegerlendirmeDurumlari, kablolama).
export type DegerlendirmeDurumuCozucusu = (db: Db, firmaIdler: readonly number[]) => Promise<ReadonlyMap<number, TdDurumu>>;
let degerlendirmeDurumuCozucu: DegerlendirmeDurumuCozucusu | null = null;
export function degerlendirmeDurumuCozucusuKaydet(cozucu: DegerlendirmeDurumuCozucusu | null): void { degerlendirmeDurumuCozucu = cozucu; }
const degerlendirmeDurumlari = async (db: Db, firmaIdler: readonly number[]): Promise<ReadonlyMap<number, TdDurumu>> =>
  degerlendirmeDurumuCozucu === null || firmaIdler.length === 0 ? new Map() : degerlendirmeDurumuCozucu(db, firmaIdler);
const durumAdi = (d: TdDurumu | undefined): string => (d === undefined ? '' : TD_DURUM_ADLARI[d]);

// 4508 D6: yeni istek firmasının değerlendirme durumu "uyarı" ise iz yazılır. Kablolama yoksa durum bilinmez; iz uydurulmaz.
async function istekSecimIziniYaz(db: Db, k: Kullanici, talepId: string, gelen: readonly { firmaId: number }[], eskiler: readonly { firmaId: number }[]): Promise<void> {
  if (degerlendirmeDurumuCozucu === null) return;
  const bilinen = new Set(eskiler.map((i) => i.firmaId));
  const yeniler = [...new Set(gelen.map((i) => i.firmaId).filter((id) => !bilinen.has(id)))];
  if (yeniler.length === 0) return;
  const durumlar = await degerlendirmeDurumlari(db, yeniler);
  await s.teklifIstegiSecimIziYaz(db, talepId, yeniler.flatMap((firmaId) => {
    const durum = teklifSecimIzi(durumlar.get(firmaId));
    return durum === null ? [] : [{ firmaId, durum }];
  }), k.id);
}

// 3279 a: onaylı listenin Kalite parçası kablolamayla bağlanır (kalite-merkezi onayliListe). Bağ yoksa liste "Kalite bilgisi alınamadı"
// der; kimse onaylı sayılmaz.
export type OnayliListeCozucusu = (db: Db) => Promise<ReadonlyMap<number, KmOnayliListeSatiri>>;
let onayliListeCozucu: OnayliListeCozucusu | null = null;
export function onayliListeCozucusuKaydet(cozucu: OnayliListeCozucusu | null): void { onayliListeCozucu = cozucu; }

// 3279 a: firmalar satın alma tedarikçileri ile Kalite kaydı ya da kararı olanların birleşimi; malzeme eşlemesi katalog kartlarıdır.
// 3279-2 a: projenin müşterisi ve adı; müşterisi olmayan ya da firması bulunamayan proje listede yoktur (ad uydurulmaz).
async function projeMusterileri(db: Db): Promise<OnayliListeCevabi['projeMusterileri']> {
  const projeler = (await projeSecenekleri(db, { yalnizAktif: false })).flatMap((p) => (p.firmaId === null ? [] : [{ projeId: p.id, musteriFirmaId: p.firmaId }]));
  const adlar = await firmaAdlari(db, projeler.map((p) => p.musteriFirmaId));
  return projeler.flatMap((p) => { const ad = adlar.get(p.musteriFirmaId); return ad === undefined ? [] : [{ ...p, musteriAd: ad }]; });
}

export async function onayliListe(db: Db): Promise<OnayliListeCevabi> {
  const tedarikciler = new Set((await s.tedarikcileriOku(db)).map((t) => t.firmaId));
  const kalite = onayliListeCozucu === null ? null : await onayliListeCozucu(db);
  const idler = [...new Set([...tedarikciler, ...(kalite?.keys() ?? [])])];
  const adlar = await firmaOzetleri(db, idler);
  const gorunen = idler.filter((id) => adlar.has(id) || tedarikciler.has(id));
  const siparis = new Map((await s.sonYilSiparisSayilari(db, tesisGunu(Date.now()))).map((x) => [x.firmaId, x.sayi]));
  const karne = await karneOzetleri(db, gorunen);
  const sonYil = (id: number) => {
    const k = karne.get(id);
    return { siparis: siparis.get(id) ?? 0, teslim: k?.teslim.toplam ?? 0, zamanindaYuzde: k?.teslim.oran ?? null, yetersizVeri: (k?.teslim.toplam ?? 0) < KARNE_EN_AZ_TESLIM };
  };
  const firmalar = gorunen
    .map((id) => ({ firmaId: id, ad: adlar.get(id)?.ad ?? `#${id}`, satinAlmaTedarikcisi: tedarikciler.has(id), kalite: kalite?.get(id) ?? null, sonYil: sonYil(id) }))
    .sort((a, b) => a.ad.localeCompare(b.ad, 'tr-TR'));
  const kartlar = await malzemeKategorileri(db, (await s.katalogOku(db)).map((k) => k.malzemeNo));
  return {
    kaliteBagli: kalite !== null,
    firmalar,
    kategoriler: (await kategoriAgaci(db)).map((d) => ({ tur: d.tur, kod: d.kod, ad: d.ad, ustAd: d.ustAd, aktif: d.aktif })),
    malzemeKategorileri: [...kartlar].flatMap(([malzemeNo, k]) => (k === null ? [] : [{ malzemeNo, tur: k.tur, kod: k.kod }])),
    projeMusterileri: await projeMusterileri(db),
  };
}

// SAT-76, E-13 (236 a): tedarikçinin Kalite Merkezi onayı "Aday" ya da "Askıda" ise yeni sipariş verilmez. Durum firma kimliğiyle okunur;
// satın almanın eski durum sütunu bakılmaz. Ad firma kartından okunur; kartı olmayan firmanın kimliği yazılır.
async function askidakiTedarikciyiDenetle(db: Db, eski: Talep, yeni: TalepYazimi): Promise<void> {
  const yeniler = yeniSiparisFirmalari(eski, yeni);
  if (yeniler.length === 0) return;
  const durumlar = await degerlendirmeDurumlari(db, yeniler);
  const reddedilen = yeniler.filter((id) => kaliteSiparisReddi(durumlar.get(id)));
  if (reddedilen.length === 0) return;
  const firmalar = await firmaOzetleri(db, reddedilen);
  const red = askidakiTedarikciReddi(reddedilen.map((id) => `${firmalar.get(id)?.ad ?? `#${id}`} (${durumAdi(durumlar.get(id))})`));
  if (red !== null) throw gecersiz(red);
}

// 4921 (4872 madde 17 a): onaylı olmayan ya da değerlendirmesi olmayan tedarikçiye yeni sipariş gerekçeyle verilir; engel değildir. Gerekçe
// yoksa sipariş hangi yoldan gelirse gelsin reddedilir. Durum bilinmiyorsa (kablolama yok) istenmez, iz de uydurulmaz.
interface TedarikciGerekcesi { teklifId: string; gerekce: string; kisiId: number; zaman: string | null }
interface OnaysizTedarikciIzi { teklifId: string; firmaId: number; firmaAdi: string; durum: string; gerekce: TedarikciGerekcesi | null }
async function onaysizTedarikciler(db: Db, siparisler: readonly { teklifId: string; firmaId: number | null }[], gerekceler: readonly TedarikciGerekcesi[]): Promise<OnaysizTedarikciIzi[]> {
  if (degerlendirmeDurumuCozucu === null) return [];
  const durumlar = await degerlendirmeDurumlari(db, [...new Set(siparisler.flatMap((x) => (x.firmaId === null ? [] : [x.firmaId])))]);
  const izler = siparisler.flatMap((x) => {
    const durum = x.firmaId === null ? null : siparisSecimIzi(durumlar.get(x.firmaId));
    return x.firmaId === null || durum === null ? [] : [{ teklifId: x.teklifId, firmaId: x.firmaId, durum }];
  });
  const adlar = await firmaOzetleri(db, izler.map((x) => x.firmaId));
  return izler.map((x) => {
    const g = gerekceler.find((y) => y.teklifId === x.teklifId && y.gerekce !== '') ?? null;
    return { ...x, firmaAdi: adlar.get(x.firmaId)?.ad ?? `#${x.firmaId}`, gerekce: g };
  });
}
const izDurumAdi = (x: { durum: string }): string => (x.durum === TEKLIF_SECIM_KAYIT_YOK ? 'değerlendirme yok' : TD_DURUM_ADLARI[x.durum as TdDurumu]);
const gerekcesizler = (izler: readonly OnaysizTedarikciIzi[]): string[] =>
  [...new Set(izler.filter((x) => x.gerekce === null).map((x) => `${x.firmaAdi} (${izDurumAdi(x)})`))];
async function onaysizTedarikciIzleriniYaz(db: Db, talepId: string, izler: readonly OnaysizTedarikciIzi[]): Promise<void> {
  for (const x of izler) {
    if (x.gerekce === null) continue;
    const { gerekce, kisiId, zaman } = x.gerekce;
    const p = await s.onaysizTedarikciGerekcesiYaz(db, { talepId, teklifId: x.teklifId, firmaId: x.firmaId, durum: x.durum, gerekce, kisiId, zaman });
    await s.hareketEkle(db, talepId, randomUUID(), `Onaylı olmayan tedarikçiye sipariş ${p?.no ?? ''}: ${x.firmaAdi} (${izDurumAdi(x)}). Gerekçe: ${gerekce}`.slice(0, 1000), kisiId);
  }
}

// SAT-07, SAT-30, SAT-45, SAT-64: değişiklik sınıflanır, gereken işlem aranır, durum geçişi ve dört göz denetlenir; sonra sürümle yazılır.
// 3574-1: sipariş verme komutu kaydı bu yoldan yazar. Kararı sunucu kurduğu için onaylı karar kilidi ve kayıt sınıfının yetkisi
// komutun kendisinde denetlenmiştir; karar veren korunur; satır ayrıntısı alt kayıtlardan hemen sonra yazılır.
// duzenlemeyeAcma (4658 D2): siparişteki talep değerlendirmeye döner; Logo'daki sipariş karardan çıkar (iptali izden gider).
// logodaIptal (4763): sipariş Logo'da iptal edildi ya da silindi; Logo'dan alınan siparişi CORE'da yalnız bu yol iptal eder.
interface SiparisDuzeniSecenegi {
  altKayitlardanSonra: () => Promise<void>; duzenlemeyeAcma?: true; logodaIptal?: true; tedarikciGerekceleri?: readonly TedarikciGerekcesi[]; oneridenMi?: boolean;
  // Sipariş kararı kendi yolunda verilir: bütçeyi aşınca vekalet yeniden seçilir ya da sipariş onaya düşer.
  butce?: ButceKarari;
}
// Bütçe sınırı bulununca çağrılır; aşımı onaylayamıyorsa reddeder, vekaletle onaylıyorsa vekaleti döner.
type ButceKarari = (sinir: AlimSiniri) => Promise<{ vekaletId: number | null; dortGozsuz?: boolean }>;
const kendiButceKarari = (db: Db, k: Kullanici): ButceKarari => async ({ asanlar }) => {
  if (asanlar.length > 0 && !kendiYetkisi(k, BUTCE_ONAYI)) throw await asimReddi(db, asanlar);
  return { vekaletId: null };
};
// icerikDuzeni (5124): bütün alanların düzenlenmesi (talebimiDuzenle). Yetki ve aşama orada denetlenmiştir; gövdede yalnız talebin kendi alanları
// geçerlidir, teklif, istek, karar ve senaryo kayıttan alınıp yeni kalemlere uydurulur. Kümeler kalem satırında olmayan değişikliği taşır.
// Kalemin termini, emri, bağı ve sınırları altKayitlardanSonra ile yazılır; geliş farkı ve geçmiş yeni hâli okur.
interface IcerikDuzeni {
  fiyat: ReadonlySet<string>; termin: ReadonlySet<string>; kabuller: ReadonlyMap<string, KabulSiniri | null>; emirliKalem: boolean; altKayitlardanSonra: () => Promise<void>;
}
export async function talepKaydet(db: Db, k: Kullanici, id: string, g: TalepKaydetYazimi, izYaz: FiyatIziYazici, iptaldenDonus?: TalepDurumu,
  siparisDuzeni?: SiparisDuzeniSecenegi, icerikDuzeni?: IcerikDuzeni, kismiOnay?: { kademeTutari: number | null }): Promise<TalepCikisi> {
  if (g.id !== id) throw dogrulama('Kimlik adresle aynı olmalı.', 'id');
  const eski = await talepOku(db, id);
  if (eski === null) throw bulunamadi(ILETILER.talepYok);
  birlesmisiReddet(eski);
  const { surum, ...gelen } = g;
  const yeni = kalemAyrintisiniKoru(eski, {
    ...gelen, ...(icerikDuzeni === undefined ? {} : satinAlmayiUydur(eski, gelen.kalemler)), projeId: gelen.projeId === undefined ? eski.projeId ?? null : gelen.projeId,
    kategori: gelen.kategori === undefined ? eski.kategori ?? null : gelen.kategori,
  });
  const kaynakRed = kaynakKalemiReddi(eski, yeni.kalemler);
  if (kaynakRed !== null) throw gecersiz(kaynakRed);
  const kendiTaslagi = (eski.acanKisiId === k.id || eski.talepEdenKisiId === k.id) && talepEdenGovdeDurumu(eski.durum, yeni.durum);
  // Talep eden adsız teklifleri görür; değişikliği kendi gördüğü hâlle karşılaştırılır (SAT-53).
  // 3401-1 a: fiyat görmeyen tam okuyucuda eski ve gelen gövde aynı fiyatsız süzgeçten geçip kıyaslanır; gizli alan değişiklik sayılmaz, yazılmaz.
  const fiyatsiz = tamGorurMu(k.islemler) && !fiyatGorurMu(k.islemler);
  const kiyas = fiyatsiz ? fiyatsizGorunum(eski, k.id) : tamGorurMu(k.islemler) ? eski : talepEdenGorunumu(eski, k.id);
  const degisiklik = degisiklikTuru(kiyas, fiyatsiz ? fiyatsizGorunum(yeni, k.id) as unknown as TalepYazimi : yeni);
  const red = siparisDuzeni === undefined && icerikDuzeni === undefined ? degisiklikReddi(degisiklik, k.islemler, kendiTaslagi) : null;
  if (red !== null) throw yetkiYok(red);
  // 2413 a: iptalden çıkış yalnız iptaliGeriAl'ın verdiği hedefe; genel kayıt iptalden çıkamaz.
  const gecer = iptaldenDonus === undefined ? gecisVarMi(eski.durum, yeni.durum) : eski.durum === 'iptal' && yeni.durum === iptaldenDonus;
  if (!gecer) throw gecersiz(ILETILER.gecisYok);
  if (eski.durum === 'siparis_verildi' && yeni.durum === 'degerlendirme' && siparisDuzeni?.duzenlemeyeAcma !== true) throw gecersiz(SIPARIS_DUZENLEME_ILETILERI.komut);
  if (eski.durum === 'talep_onayda' && yeni.durum !== 'iptal') {
    const onayRed = talepOnayindaKayitReddi(talepOnayiHali(eski.talepOnaylari ?? []), icerikDuzeni === undefined && degisiklik.satinAlma);
    if (onayRed !== null) throw gecersiz(onayRed);
  }
  // 5124: onaysız talebin içeriği yalnız talebimiDuzenle ile değişir; bağlı kalem kilidi, talep eden kuralı ve düzenleyenin kaydı oradadır.
  // İptal ederken ya da iptaldeyken de: içerik iptal ve geri alma arasında değişip onaya gitmesin.
  if (siparisDuzeni === undefined && icerikDuzeni === undefined && (eski.durum === 'talep_onayda' || (eski.durum === 'iptal' && ['bekliyor', 'ret'].includes(talepOnayiHali(eski.talepOnaylari ?? []) ?? '')))
    && degisiklikTuru(eski, { ...yeni, durum: eski.durum, iptalNedeni: eski.iptalNedeni }).govde) throw gecersiz(ILETILER.onaysizIcerik);
  // 5124: onaylı talebin içeriği yalnız onayı kaldırılarak değişir.
  if (siparisDuzeni === undefined && icerikDuzeni === undefined && icerigiOnayli(eski, await sistemAyariOku(db, 'satin-alma.talep-onayi'))) {
    const icerikRed = onayliIcerikReddi(eski, yeni);
    if (icerikRed !== null) throw gecersiz(icerikRed);
  }
  // Yalnız değişen kategori denetlenir: eski talep kapalı ya da kuralsız kategorisiyle kaydedilebilir.
  if ((yeni.kategori ?? null) !== (eski.kategori ?? null)) {
    await acilisKategorisiniDenetle(db, k, yeni.kategori ?? null, (await talepTurleri(db, [eski])).get(id) ?? null);
    await kategoriPlanlamasiniDenetle(db, eski, yeni.kategori ?? null);
  }
  // Boş gelen talep eden mevcut olanı korur: kaydeden kişiye sessizce dönmez.
  const talepEden = await talepEdeniDenetle(db, k, yeni.talepEdenKisiId ?? eski.talepEdenKisiId);
  await birimiDenetle(db, yeni.birim);
  if (icerikDuzeni === undefined) await emriDenetle(db, yeni.uretimEmriId, eski.uretimEmriId);
  await projeyiDenetle(db, yeni, eski.projeId ?? null, icerikDuzeni?.emirliKalem);
  // 2624 b, Veri 4: emirli kaynaktan kalemi olan birleşik talebin kalemi emirden gider; projeye de bağlanırsa iki kez sayılır.
  if (yeni.projeId != null && (eski.kaynaklar ?? []).some((x) => x.uretimEmriNo !== null)) throw dogrulama(ILETILER.projeEmirli, 'projeId');
  // Talep edenin bütününde başkalarının teklifleri yoktur: talep eden yalnız gövdeyi değiştirdiyse teklif ve karar korunur.
  // "Teslim alındı" türetilmiş durumdur: veritabanına "sipariş verildi" yazılır (SAT-38).
  const kartiDegisen = new Set(yeni.kalemler.filter((x) => { const e = eski.kalemler.find((y) => y.id === x.id); return e !== undefined && e.katalogId !== x.katalogId; }).map((x) => x.id));
  const hesapli: TalepYazimi = await alternatifleriHesapla(db, icerikDuzeni !== undefined || k.islemler.includes(ISLEM.yaz) || (tamGorurMu(k.islemler) && fiyatGorurMu(k.islemler))
    ? yeni : { ...yeni, teklifler: eski.teklifler, teklifIstekleri: eski.teklifIstekleri, karar: eski.karar, senaryolar: eski.senaryolar }, eski, kartiDegisen, icerikDuzeni?.kabuller);
  // Sipariş düzeni kalemi firmalara böler ve fiyatı kendisi yazar; bölünen miktar talep değişikliği değildir.
  const kalemDegisimi = siparisDuzeni !== undefined ? new Map<string, TalepDegisimi>() : kalemDegisimleri(eski.kalemler, hesapli.kalemler, icerikDuzeni);
  const temel: TalepYazimi = talepDegisiminiYaz(eski, hesapli, kalemDegisimi, yeni);
  // B-002: onay yalnız onaydaki, kararı verilmiş talebe eklenir; onaylı karar ret gelmeden değişmez; sipariş onaylı karar ister.
  const yeniOnaylar = yeni.onaylar.filter((x) => !eski.onaylar.some((o) => o.id === x.id));
  if ((icerikDuzeni === undefined && satinAlmaAdimiDegisti(eski, temel)) || yeniOnaylar.length > 0) await kartBeklemesiniDenetle(db, temel.kalemler);
  if (yeniOnaylar.length > 0 && (eski.durum !== 'onayda' || temel.karar === null)) {
    throw gecersiz(ILETILER.onayDurumu);
  }
  const oneriRed = oneriReddi(yeniOnaylar, k.islemler.includes(ISLEM.oneriGonder), new Set(temel.kalemler.map((x) => x.id)), new Set(temel.teklifler.map((x) => x.id)));
  if (oneriRed !== null) throw oneriRed.yetki ? yetkiYok(oneriRed.ileti) : gecersiz(oneriRed.ileti);
  // 4658: onaylı karar onayda ya da siparişteyken değişmez; değerlendirmeye alınınca (Düzenle) değişir ve yeniden onay ister.
  if (siparisDuzeni === undefined && kararDegistiMi(eski.karar, temel.karar) && kilitliDurum(eski.durum) && kararGecerliOnayliMi(eski)) throw gecersiz(ILETILER.onayliKararDegismez);
  // 3574-1 R4: onay bekleyen sipariş varken sipariş kaydetle verilmez (öneri ya onaylanır ya reddedilir).
  if (siparisDuzeni === undefined && eski.siparisOnerisi != null && temel.durum === 'siparis_verildi' && eski.durum !== 'siparis_verildi') throw gecersiz(SIPARIS_ILETILERI.bekleyenVar);
  const basamakRed = basamakKilidiReddi(eski.durum, eski, temel) ?? basamakEsigiReddi(temel);
  if (basamakRed !== null) throw gecersiz(basamakRed);
  istekKalemleriniDenetle(temel, eski);
  const siparisRed = siparisReddi(eski.durum, temel.durum, temel.karar !== null, [...eski.onaylar, ...yeniOnaylar])
    ?? kayitsizFirmaReddi(eski, temel, yeniOnaylar.some((o) => o.sonuc === 'onay'))
    ?? kartsizSiparisReddi(eski.durum, temel.durum, temel.kalemler)
    ?? terminsizSiparisReddi(eski, temel)
    ?? siparisliKalemReddi(eski, temel.kalemler)
    ?? (siparisDuzeni?.logodaIptal === true ? null : logodanAlinanKayitReddi(eski, temel))
    ?? (siparisDuzeni?.duzenlemeyeAcma === true ? null : logoSiparisDegisikligiReddi(eski, temel))
    ?? logoIptalGeriAlmaReddi(eski, temel.durum)
    ?? (icerikDuzeni === undefined ? alternatifKararReddi(temel) : null)
    ?? degisenKalemReddi(eski, temel, yeniOnaylar.some((o) => o.sonuc === 'onay')) ?? fiyatsizKalemReddi(eski, temel);
  if (siparisRed !== null) throw gecersiz(siparisRed);
  await kurKilidiniDenetle(db, eski, temel.durum, yeniOnaylar);
  await askidakiTedarikciyiDenetle(db, eski, temel);
  // İptalden dönen sipariş yeni bir alım kararı değildir; gerekçesi varsa kaydındadır.
  const onaysizlar = iptaldenDonus !== undefined ? []
    : await onaysizTedarikciler(db, yeniSiparisler(eski, temel), siparisDuzeni?.tedarikciGerekceleri ?? []);
  const gerekcesiz = gerekcesizler(onaysizlar);
  if (gerekcesiz.length > 0) throw gecersiz((siparisDuzeni?.oneridenMi === true ? ILETILER.oneriTedarikciDegisti : ILETILER.onaysizTedarikciGerekcesi)(gerekcesiz));
  await kalemKartlariniDenetle(db, temel.kalemler, eski.kalemler);
  const sunucudan = await sunucuAlanlari(db, k, temel, eski, siparisDuzeni !== undefined || icerikDuzeni !== undefined);
  // Yeniden onayda (onay kaydı silinmez, son onay yine "onay") kart da bu kayıtta eklenen onayla açılır; kartı iptal edilmiş satır (N1) yeni kart alır.
  const buKayittaOnaylandi = sunucudan.durum !== 'iptal' && yeniOnaylar.some((x) => x.sonuc === 'onay') && kararOnayliMi([...eski.onaylar, ...yeniOnaylar]);
  const kartli = buKayittaOnaylandi ? await alternatifKartlariniAc(db, k, id, sunucudan) : sunucudan;
  const yazilacak: TalepYazimi = kartli.durum === 'teslim_alindi' ? { ...kartli, durum: 'siparis_verildi' } : kartli;
  // 2540 (Veri 2, Maliyet): tedarikçi alacağı olan sipariş (düşüldü dahil) karar değişikliğiyle silinmez; para kaydı sessizce kaybolmaz.
  const kalanlar = new Set((yazilacak.karar?.siparisler ?? []).map((x) => x.teklifId));
  const silinen = (eski.karar?.siparisler ?? []).map((x) => x.teklifId).filter((x) => !kalanlar.has(x));
  if ((await alacakliSiparisler(db, id, silinen)).length > 0) throw cakisma(ALACAKLI_SIPARIS_SILINMEZ);
  // 4509: değerlendirilmiş sipariş kararla silinmez (RESTRICT de durdurur; ileti nedenini söyler).
  if (silinen.length > 0 && await s.degerlendirilmisSiparisVar(db, id, [...kalanlar])) throw cakisma(DEGERLENDIRME_ILETILERI.silinemez);
  // 4217 D4 (Risk 5): açık gruptaki sipariş iptal edilmez ve karardan kaldırılmaz; önce grup ayrılır.
  if ((yazilacak.durum === 'iptal' && eski.durum !== 'iptal') || silinen.length > 0) {
    const gruptaki = (await s.talebinGruptakiSiparisleri(db, id)).find((x) => yazilacak.durum === 'iptal' || silinen.includes(x.teklifId));
    if (gruptaki !== undefined) throw gecersiz(SIPARIS_GRUBU_ILETILERI.uyeDegismez(gruptaki.no, gruptaki.grupNo));
  }
  // 4217 D2b-1 (Risk 1): açık gruptaki siparişin fiş başlığı (firma, para birimi, kur, iskonto) Logo durumundan bağımsız değişmez.
  const gruptakiler = await s.talebinGruptakiSiparisleri(db, id);
  const basligiDegisen = grupBasligiDegisenler(eski, yazilacak, gruptakiler.map((x) => x.teklifId));
  const basligiDegisenUye = gruptakiler.find((x) => basligiDegisen.includes(x.teklifId));
  if (basligiDegisenUye !== undefined) throw gecersiz(SIPARIS_GRUBU_ILETILERI.uyeBaslik(basligiDegisenUye.no, basligiDegisenUye.grupNo));
  // 4217 D2b (Risk 10): Logo'ya grupla gitmiş siparişin Logo içeriği değişmez (düzenleme grup düzeyinde sonraki iş).
  const grupLogodaki = gruptakiler.filter((x) => x.grupLogoda);
  if (grupLogodaki.length > 0) {
    const degisen = logoIcerigiDegisenler(eski, yazilacak, grupLogodaki.map((x) => x.teklifId));
    const logodaki = grupLogodaki.find((x) => degisen.includes(x.teklifId));
    if (logodaki !== undefined) throw gecersiz(SIPARIS_GRUBU_ILETILERI.uyeLogoda(logodaki.no, logodaki.grupNo));
  }
  // 5270: özgül redler (Logo, irsaliye, grup, siparişli kalem) önce söylenir; komutların (sipariş ver, değiştir, düzenlemeye aç) kendi kuralı vardır.
  const teklifRed = siparisDuzeni === undefined ? onayliTeklifReddi(eski, temel) ?? siparisListesiReddi(eski, temel) : null;
  if (teklifRed !== null) throw gecersiz(teklifRed);
  const gelislerOnce = await gelisOncesi(db, id), taahhutOnce = await oncekiTaahhut(db, id);
  const onceKararli = kararliTeklifler(eski), sonraKararli = kararliTeklifler(yazilacak);
  const kararliDegisti = onceKararli.length !== sonraKararli.length || onceKararli.some((x) => !sonraKararli.includes(x));
  // İptaldeki parçaya masraf geri yazılmaz; dönünce kararı değişmese de yeniden bakılır.
  const parcalar = kararliDegisti || iptaldenDonus !== undefined ? await bolunenParcalariKilitle(db, id) : [];
  const genelProje = await genelProjeyeMi(db, yazilacak.projeId);
  await surumluGuncelle({
    guncelle: () => s.talepGuncelle(db, yazilacak, talepEden, surum, genelProje),
    varMi: () => s.talepVarMi(db, id),
    bulunamadiIletisi: ILETILER.talepYok,
  });
  if (eski.durum === 'talep_onayda' && yazilacak.durum !== 'talep_onayda') await talepOnayiGorevleriniKapat(db, id, { sonuc: 'geri-cekildi', kisiId: k.id });
  if (eski.durum === 'taslak' && yazilacak.durum !== 'taslak') await talepGoreviniKapat(db, id);
  // 221 a: onaya yeni düşen talep onaylayanlara bildirilir; onaydayken yeniden kaydetmek yeni bildirim açmaz.
  if (yazilacak.durum === 'onayda' && eski.durum !== 'onayda') {
    await bildirimGonder(db, {
      tur: 'satin-alma.talep-onay-bekliyor', kayitNo: eski.no, baslik: `Onay bekleyen tedarikçi kararı: ${eski.no}`, metin: yazilacak.baslik, yol: `/satin-alma/onaylar?talep=${encodeURIComponent(id)}`, kaynakKimlik: id, haric: k.id, kisiler: await etkinVekiller(db, ISLEM.onayla),
      alanlar: olayAlanlari('satin-alma.talep-onay-bekliyor', { oncelik: yazilacak.oncelik, ihtiyaca_kalan_gun: kalanGun(yazilacak.ihtiyacTarihi, Date.now()) }),
      eposta: await onayEpostaEki(db, k, { varyant: 'teklif', talep: yazilacak, firmalar: await kararFirmalari(db, yazilacak), bagliKayit: `${String(yazilacak.teklifler.length)} teklif` }),
    });
  }
  const guncellenecek = logoGuncellenecekSiparisler(eski, yazilacak);
  // 2642 b, Veri 2: faturaya eşlenmiş satır (kaldırılmış eşleme dahil) ve onun siparişi silinmez (RESTRICT).
  const oncekiSatirlar = await s.siparisSatirIdleri(db, id);
  const oncekiAlternatifler = await s.alternatifSiparisSatirlari(db, id);
  const kalanKalemler = new Set(yazilacak.kalemler.map((x) => x.id));
  const iptaleGirdi = yazilacak.durum === 'iptal' && eski.durum !== 'iptal';
  const kapanacakDieler = (await s.kalemBaglariOku(db, [id])).filter((b) => iptaleGirdi || !kalanKalemler.has(b.kalemId)).map((b) => b.dieId);
  await kisitKorumali({ satin_alma_fatura_eslemesi_satir: ILETILER.eslemeliSatir }, () => s.altKayitlariYaz(db, yazilacak, siparisNoVerici(db), rfqNoVerici(db)));
  // Bütçe, onay basamağı ve ödeme planı aşağıda bu masrafla okunur.
  await bolunenMasrafiEsitle(db, k, id, parcalar, onceKararli, sonraKararli, iptaldenDonus !== undefined);
  // 4508 D5: form yeniden verilince gitmemiş kalemler (ve hiç gitmemiş istek) bugünün gönderimini alır; ilk günler kalır (e-posta yoluyla aynı).
  await istekSecimIziniYaz(db, k, id, yazilacak.teklifIstekleri, eski.teklifIstekleri);
  if (icerikDuzeni !== undefined) {
    await icerikDuzeni.altKayitlardanSonra();
    await yenidenGonderilecekYaz(db, k, id, eski, yazilacak, kalemDegisimi);
  }
  if (eski.durum === 'talep_onayda' && yazilacak.durum === 'talep_onayda' && icerikDuzeni !== undefined) await duzenleyeniYaz(db, k, eski);
  for (const r of yazilacak.teklifIstekleri) if (r.kalemleriGonderildi) await s.teklifIstegiGonderildi(db, id, r.firmaId, tesisGunu(Date.now()));
  await talepDieleriniKapat(db, k, kapanacakDieler);
  if (eski.durum === 'iptal' && yazilacak.durum !== 'iptal') await talepDieleriniYenile(db, k, id);
  if (siparisDuzeni !== undefined) await siparisDuzeni.altKayitlardanSonra();
  await onaysizTedarikciIzleriniYaz(db, id, onaysizlar);
  await alternatifIkameleriniEsitle(db, k, id, eski.no, eski.durum, oncekiAlternatifler);
  await siparisRevizyonlariniYaz(db, id, oncekiSatirlar);
  await teklifEkleriniBirak(db, id, eski.teklifler.filter((q) => !yazilacak.teklifler.some((y) => y.id === q.id)).map((q) => q.id));
  await tedarikciEkleriniEsitle(db, id, eski, yazilacak.teklifler);
  await s.siparisGuncellemesiniIsaretle(db, id, guncellenecek);
  const siparisteMi = (d: TalepDurumu) => d === 'siparis_verildi' || d === 'teslim_alindi';
  if (siparisteMi(yazilacak.durum) && !siparisteMi(eski.durum)) {
    await s.siparisleriLogoyaIsaretle(db, id, ILETILER.logoKayitsizTedarikci);
    await varsayilanPlanlariYaz(db, k, id);
    await fasonFirmalariniYaz(db, k, id);
    await guncellemeGrubunuKapat(db, k, eski, izYaz);
  } else if (siparisteMi(yazilacak.durum)) await otomatikPlanlariYenile(db, k, id);
  if (yazilacak.durum === 'iptal' && eski.durum !== 'iptal') {
    await s.siparisIptaliniLogoyaIsaretle(db, id);
    // Sipariş satırları iptalde kalır (geri alınabilir); finanstaki beklenen ödeme kalmamalı. Geri alınınca varsayılan plan yeniden kurulur.
    if (siparisteMi(eski.durum)) for (const x of eski.karar?.siparisler ?? []) await siparisOdemePlaniKaldir(db, { talepId: id, teklifId: x.teklifId });
  }
  // Sipariş bilgisi (beklenen teslim, tedarikçi) ya da durum değişmiş olabilir: alım satırları her kayıtta eşitlenir.
  if (siparisteMi(yazilacak.durum) || siparisteMi(eski.durum)) await alimlariBildir(db, k, id);
  if (siparisteMi(yazilacak.durum)) await kartKopyalariniAl(db, id);
  // 4947: bütçe, alımın yazılmış hâliyle denetlenir. Ret alımı durdurur, bütçeden tutar almaz.
  const onaylaniyor = yeniOnaylar.at(-1)?.sonuc === 'onay';
  const sinir = taahhutOnce === null || yeniOnaylar.at(-1)?.sonuc === 'ret' ? null : await alimSiniri(db, id, taahhutOnce, { varsay: onaylaniyor });
  const dayanak = (islem: ButceIslemi, vekaletId: number | null) => (sinir === null ? undefined : dayanakYaz(db, sinir, { talepId: id, kisiId: k.id, vekaletId, islem }));
  if (sinir !== null && !onaylaniyor) {
    const karar = await (siparisDuzeni?.butce ?? kendiButceKarari(db, k))(sinir);
    await dayanak(iptaldenDonus !== undefined ? 'iptal_donusu' : siparisteMi(yazilacak.durum) && !siparisteMi(eski.durum) ? 'siparis' : 'kayit', karar.vekaletId);
  }
  let kademeTutari: number | null | undefined = kismiOnay?.kademeTutari;
  let kararVekaleti: VekaletKarari | null = null;
  for (const o of yeniOnaylar) {
    const asanlar = o === yeniOnaylar.at(-1) ? sinir?.asanlar ?? [] : [];
    // Dört göz yazılan kararın sahibine bakar (B-001): istemcinin gönderdiği ya da eski karar değil.
    // Geçmiş bu kaydın talep edenini de içerir (talep güncellemesi yazdı): kendini çıkaran da yeni atanan da onaylayamaz.
    const talepEdenler = [eski.acanKisiId, ...(eski.talepEdenKisiId === null ? [] : [eski.talepEdenKisiId]), ...(await s.talepEdenGecmisi(db, id))];
    if (!kendiYetkisi(k, ISLEM.onayla) || await asimiVekaletleMi(db, k, asanlar)) {
      const v = await vekaletleKarar(db, k, {
        kararVeren: yazilacak.karar?.kararVerenKisiId ?? null, talepEdenler, sonuc: o.sonuc, denetim: true,
        tutar: async () => (kademeTutari ??= await kararTlToplami(db, id)), asanlar,
      });
      await s.onayEkle(db, id, o, k.id, v.dortGozsuz, v.vekaletId);
      kararVekaleti = v;
      if (o === yeniOnaylar.at(-1)) await dayanak('onay', v.vekaletId);
      continue;
    }
    const sonuc = dortGozSonucu(k.id, yazilacak.karar?.kararVerenKisiId ?? null, await sistemAyariOku(db, 'satin-alma.dort-goz'), talepEdenler, o.sonuc);
    if (sonuc === 'red') throw yetkiYok(ILETILER.dortGoz);
    if (sonuc === 'talepEdenRed') throw yetkiYok(ILETILER.dortGozTalepEden);
    if (await sistemAyariOku(db, 'satin-alma.onay-kademesi')) {
      const kademe = onayKademesiReddi(true, o.sonuc, kademeTutari ??= await kararTlToplami(db, id), await s.onayLimitleri(db),
        await kisininRolleri(db, k.id), k.id);
      if (kademe !== null) throw yetkiYok(kademe);
    }
    if (asanlar.length > 0) await kendiButceKarari(db, k)(sinir!);
    await s.onayEkle(db, id, o, k.id, sonuc === 'dortGozsuz');
    if (o === yeniOnaylar.at(-1)) await dayanak('onay', null);
  }
  const sonOnay = yeniOnaylar.at(-1);
  // 2432: onaydaki talebin kararı verilince (onay, ret) ya da talep onaydan çıkınca onaylayanlardaki görev kapanır.
  if (eski.durum === 'onayda' && (yazilacak.durum !== 'onayda' || sonOnay !== undefined)) {
    await bildirimKapat(db, {
      tur: 'satin-alma.talep-onay-bekliyor', kaynakKimlik: id, karar: sonOnay === undefined ? { sonuc: 'geri-cekildi', kisiId: k.id } : gorevKarari(k, sonOnay.sonuc, kararVekaleti),
    });
  }
  // 3256-2: onaylı talep planın gelişidir; karşılaştırma onay kaydı yazıldıktan sonra okunur, yoksa onay ve ret olay yaymaz.
  await gelisFarkiniBildir(db, id, gelislerOnce);
  // TMI A2: karar talebi açana ve talep edene haber verilir; ret gerekçesi metindedir. Karar veren kendisi almaz.
  if (sonOnay !== undefined) {
    const ret = sonOnay.sonuc === 'ret';
    // 3696: öneriyle geri gönderme talep edene yalnız "geri gönderildi" der; gerekçe ve önerilen tedarikçi satın alma ile onaylayanda kalır.
    const geriGonderildi = ret && !!sonOnay.oneri;
    await bildirimGonder(db, {
      tur: ret ? 'satin-alma.talep-reddedildi' : 'satin-alma.talep-onaylandi', kayitNo: eski.no,
      baslik: `${geriGonderildi ? 'Geri gönderilen' : ret ? 'Reddedilen' : 'Onaylanan'} talep: ${eski.no}`,
      metin: geriGonderildi ? `${yazilacak.baslik}. Karar satın almaya geri gönderildi.` : ret && sonOnay.notlar ? `${yazilacak.baslik}. Gerekçe: ${sonOnay.notlar}` : yazilacak.baslik,
      yol: taleplerimYolu(id), kaynakKimlik: `${id}:${eski.onaylar.length + yeniOnaylar.length}`,
      kisiler: talepSahipleri(eski), haric: k.id, eposta: await onayEpostaEki(db, k, { varyant: 'teklif', talep: yazilacak }),
    });
    // 5046: onayda satın almacıya zaten "sipariş bekliyor" işi düşer; ret ise seçimi yapana nedeniyle gider (talep sahibi olarak alıyorsa ikinci kez değil).
    const secen = yazilacak.karar?.kararVerenKisiId ?? eski.karar?.kararVerenKisiId ?? null;
    if (ret && secen !== null && !talepSahipleri(eski).includes(secen)) {
      await oneriSonucunuBildir(db, k, { id, no: eski.no, baslik: yazilacak.baslik }, { ne: 'tedarikçi seçimi', anahtar: 'secim', sonuc: 'ret', onerenKisiId: secen, neden: sonOnay.notlar });
    }
  }
  // Onayı kaldırılan talebin eski fiyat onayı fiş göndermiş sayılmaz: fişi kuyruktan çıkmıştı, yeni onayla yeniden girer.
  const kaldirma = (eski.talepOnaylari ?? []).filter((o) => o.onayKaldirma === 'kaldirma').at(-1)?.zaman;
  if (talepFisiGiderMi(kaldirma === undefined ? eski.onaylar : eski.onaylar.filter((o) => Date.parse(o.zaman) > Date.parse(kaldirma)), yeniOnaylar, yazilacak.durum)) await s.talebiLogoyaIsaretle(db, id);
  if (yazilacak.durum === 'iptal' && eski.durum !== 'iptal') await s.talepIptaliniLogoyaIsaretle(db, id);
  // 4517 a: iptal edilen talebin Ortak Dosyalar klasörü arşive kalkar, iptalden dönünce geri gelir (klasörü yoksa bir şey yapılmaz).
  if ((yazilacak.durum === 'iptal') !== (eski.durum === 'iptal')) await satinAlmaTalebiArsivle(db, k.id, id, yazilacak.durum === 'iptal');
  const eskiHareketler = new Set(eski.hareketler.map((h) => h.id));
  for (const h of yeni.hareketler.filter((x) => !eskiHareketler.has(x.id))) await s.hareketEkle(db, id, h.id, h.metin, k.id);
  if (masrafTasindiMi(eski, temel)) await s.hareketEkle(db, id, randomUUID(), MASRAF_TASINDI, k.id);
  const sonra = (await talepOku(db, id))!;
  // 4509: iptal ve iptalden dönüş değerlendirme görevini kapatır ya da yeniden açar.
  if (sonra.durum !== eski.durum) await degerlendirmeGorevleriniEsitle(db, sonra, bekleyenSiparisler(eski));
  await siparisGoreviniEsitle(db, k, eski, sonra);
  if (siparisteMi(sonra.durum) && !siparisteMi(eski.durum)) await siparisVerildiBildir(db, k, sonra);
  await emirIptalHaberiniEsitle(db, sonra);
  if (sonra.uretimEmriId !== eski.uretimEmriId) {
    await s.hareketEkle(db, id, randomUUID(), emirHareketi(eski.uretimEmriNo, sonra.uretimEmriNo), k.id);
  }
  if ((sonra.projeId ?? null) !== (eski.projeId ?? null)) {
    const etiket = (p: Talep['proje']) => (p == null ? null : `${p.kod} ${p.ad}`.trim());
    await s.hareketEkle(db, id, randomUUID(), projeHareketi(etiket(eski.proje), etiket(sonra.proje)), k.id);
  }
  return gorunen(k, fiyatIziniYaz(izYaz, eski, (await talepOku(db, id))!));
}

// 5124: firmalara gitmiş istekte değişen ve yeni kalem yeniden gönderilecek olur; ilk gönderim günü geçmişe yazılır.
async function yenidenGonderilecekYaz(db: Db, k: Kullanici, id: string, eski: Talep, yeni: Pick<TalepYazimi, 'kalemler' | 'teklifIstekleri'>, degisen: ReadonlyMap<string, TalepDegisimi>): Promise<void> {
  if (!yeni.teklifIstekleri.some((r) => r.gonderim !== null)) return;
  const eskiler = new Set(eski.kalemler.map((x) => x.id));
  const yeniler = yeni.kalemler.filter((x) => !eskiler.has(x.id));
  const ilkGun = new Map((await s.istekleriYenidenGonder(db, id, [...[...degisen].filter(([, d]) => d === 'fiyat').map(([x]) => x), ...yeniler.map((x) => x.id)])).map((x) => [x.kalemId, x.gonderim]));
  const gun = (x: string) => x.split('-').reverse().join('.');
  const adlar = yeni.kalemler.flatMap((x) => (!eskiler.has(x.id) ? [`${x.ad} (yeni kalem)`] : ilkGun.has(x.id) ? [`${x.ad} (ilk gönderim ${gun(ilkGun.get(x.id)!)})`] : []));
  if (adlar.length > 0) await s.hareketEkle(db, id, randomUUID(), `Yeniden gönderilecek: ${adlar.join(', ')}`.slice(0, 1000), k.id);
}
// 5124: onaysız talebin içeriğini değiştiren, yeniden onayda talep eden sayılır. Reddedilen talebini düzelten sahibi zaten talep edendir.
async function duzenleyeniYaz(db: Db, k: Kullanici, eski: Talep): Promise<void> {
  const kalkti = onayiKaldirildi(eski.talepOnaylari ?? []);
  if (kalkti === null && talepSahibiMi(eski, k)) return;
  await s.talepOnayiEkle(db, eski.id, 'ret', k.id, (kalkti?.gerekce ?? talepOnayiReddi(eski.talepOnaylari ?? [])) || 'Talep düzenlendi', null, false, 'duzenleme');
}

// Borç 36, 3574-2a (S3): siparişteki tek kalemin miktar ya da birim değişikliği "Siparişi değiştir" servisinin dar hâlidir; aynı sınıflama,
// kilitler ve dört göz geçerlidir (artış ve birim değişikliği öneri olur). Uç eski istemci kırılmasın diye kalır.
export async function siparisKalemiDegistir(db: Db, k: Kullanici, id: string, g: SiparisKalemiDegistirYazimi): Promise<TalepCikisi> {
  vekaletleYazamaz(k);
  const eski = await talepOku(db, id);
  if (eski === null) throw bulunamadi(ILETILER.talepYok);
  const red = siparisKalemiDegisikligiReddi(eski, g);
  if (red !== null) throw gecersiz(red);
  const sip = eski.karar!.siparisler.find((x) => x.satirlar.some((r) => r.kalemId === g.kalemId))!;
  const mevcut = await degisecekSiparis(db, eski, sip.teklifId);
  // Teslim yöntemi talebindir ve boş olabilir; bu uç onu değiştirmez, göndermez.
  const { teslimYontemi: _yontem, ...baslik } = mevcut.baslik;
  return siparisDegistir(db, k, id, {
    teklifId: sip.teklifId,
    satirlar: mevcut.satirlar.map((r) => ({
      kalemId: r.kalemId, miktar: r.kalemId === g.kalemId ? g.miktar : r.miktar, birim: r.kalemId === g.kalemId ? g.birim : r.birim,
      birimFiyat: r.birimFiyat ?? '0', beklenenTeslim: r.beklenenTeslim, notlar: r.notlar, iptal: false,
    })),
    baslik, gerekce: g.gerekce, teyitKisi: '', teyitTarihi: null, surum: g.surum,
  }, () => {});
}

// ---- 3574-2a: siparişi değiştir. Değişiklik bütünüyle onaysız uygulanır ya da bütünüyle öneri olur (R4); öneri onaylanana kadar sipariş
// eski hâliyle geçerlidir. Uygulanan her değişiklik siparişe numara (R1, R2) verir ve geçmişe yazılır.
const degisiklikOgeleri = z.array(siparisDegisikligiOgesi);
const degisiklikOzeti = (x: unknown) => degisiklikOgeleri.parse(x);
// Öneri kaydı: istenen son hâl, öneri anındaki öğeler ve teslimler (onayda arada teslim girdiyse öneri olduğu gibi uygulanmaz, R4).
const degisiklikOnerisiKaydi = z.object({
  yazim: siparisDegistirGovdesi.omit({ surum: true }),
  ozet: degisiklikOgeleri,
  onayNedenleri: z.array(z.string()),
  degisiklikNo: z.number().int(),
  teslimler: z.record(z.string(), z.string().nullable()),
});
function degisiklikOnerisiCikisi(govde: unknown): NonNullable<SiparisOnerisi['degisiklik']> {
  const g = degisiklikOnerisiKaydi.parse(govde);
  return { teklifId: g.yazim.teklifId, ozet: g.ozet, onayNedenleri: g.onayNedenleri, teyitKisi: g.yazim.teyitKisi, teyitTarihi: g.yazim.teyitTarihi, degisiklikNo: g.degisiklikNo };
}
type DegistirGovdesi = Omit<SiparisDegistirYazimi, 'surum'>;

async function degisecekSiparis(db: Db, t: Talep, teklifId: string): Promise<DegisecekSiparis> {
  const sip = (t.karar?.siparisler ?? []).find((x) => x.teklifId === teklifId);
  const q = t.teklifler.find((x) => x.id === teklifId);
  if (sip === undefined || q === undefined) throw gecersiz(DEGISIKLIK_ILETILERI.siparisYok);
  const faturali = await s.faturaliSiparisKalemleri(db, t.id, teklifId);
  const baska = new Set((t.karar?.siparisler ?? []).filter((x) => x.teklifId !== teklifId).flatMap((x) => x.satirlar.map((r) => r.kalemId)));
  return {
    no: sip.no ?? sip.siparisNo, talepDurumu: t.durum, logo: sip.logo, baskaSiparisteKalemler: baska,
    baslik: { vadeGun: q.vadeGun, kdvOrani: sip.kdvOrani ?? null, teslimYeri: sip.teslimYeri ?? '', tedarikciAdresi: sip.tedarikciAdresi ?? '', teslimYontemi: t.teslimYontemi, teslimSekli: q.teslimSekli.trim(), tedarikciNotu: sip.tedarikciNotu ?? '', icNot: sip.icNot ?? '' },
    satirlar: sip.satirlar.map((r) => {
      const f = q.fiyatlar.find((x) => x.kalemId === r.kalemId);
      return {
        kalemId: r.kalemId, kalemAdi: t.kalemler.find((x) => x.id === r.kalemId)?.ad ?? r.kalemId, miktar: r.miktar, birim: r.birim,
        birimFiyat: f?.birimFiyat ?? null, beklenenTeslim: r.beklenenTeslim ?? null, notlar: r.notlar ?? '', teslimAlinan: r.teslimAlinan, iadeEdilen: r.iadeEdilen ?? null,
        faturali: faturali.has(r.kalemId), kademeli: (f?.basamaklar?.length ?? 0) > 0, vadeGun: f?.vadeGun ?? null, teslimSekli: f?.teslimSekli ?? null,
      };
    }),
  };
}
// Tutar (TL, KDV hariç) kararın hesabıyla, değişiklikten önce ve sonra; taban siparişin geçerli hâlidir.
async function degisiklikTutarlari(db: Db, eski: Talep, g: DegistirGovdesi, p: SiparisDegisikligiPlani): Promise<{ once: number | null; sonra: number | null }> {
  const sil = new Set(p.silinecekKalemler);
  const satir = new Map(p.satirlar.map((x) => [x.kalemId, x]));
  const yeni: Talep = {
    ...eski,
    kalemler: eski.kalemler.filter((x) => !sil.has(x.id)).map((x) => { const y = satir.get(x.id); return y === undefined ? x : { ...x, miktar: y.miktar, birim: y.birim }; }),
    teklifler: eski.teklifler.map((q) => (q.id !== g.teklifId ? q : {
      ...q, vadeGun: g.baslik.vadeGun,
      fiyatlar: q.fiyatlar.filter((f) => !sil.has(f.kalemId)).map((f) => { const y = satir.get(f.kalemId); return y === undefined ? f : { ...f, birimFiyat: y.birimFiyat, vadeGun: y.vadeGun }; }),
    })),
    karar: eski.karar === null ? null : { ...eski.karar, bolunme: eski.karar.bolunme.filter((b) => !sil.has(b.kalemId)) },
  };
  return { once: await kararTutariHesapla(db, eski), sonra: await kararTutariHesapla(db, yeni) };
}
const teslimAnlik = (d: DegisecekSiparis): Record<string, string | null> => Object.fromEntries(d.satirlar.map((r) => [r.kalemId, r.teslimAlinan]));

interface DegisiklikUygulamasi {
  sonuc: 'onaysiz' | 'onaylandi'; yapanKisiId: number; onaylayanKisiId: number | null; dortGozsuz: boolean; oneriZamani: string | null; kararNotu: string;
  vekaletId?: number | null;
  butce?: ButceKarari;
}
async function degisikligiUygula(db: Db, k: Kullanici, eski: Talep, g: DegistirGovdesi, p: SiparisDegisikligiPlani,
  tutar: { once: number | null; sonra: number | null }, u: DegisiklikUygulamasi, izYaz: FiyatIziYazici): Promise<TalepCikisi> {
  const id = eski.id;
  const gelislerOnce = await gelisOncesi(db, id), taahhutOnce = await oncekiTaahhut(db, id);
  for (const r of p.satirlar) await s.siparisKalemiYaz(db, id, r.kalemId, r.miktar, r.birim);
  await s.teklifFiyatlariYaz(db, id, g.teklifId, p.satirlar.map((r) => ({ kalemId: r.kalemId, birimFiyat: r.birimFiyat })));
  await s.siparisSatirBilgileriYaz(db, id, p.satirlar.map((r) => ({ teklifId: g.teklifId, kalemId: r.kalemId, beklenenTeslim: r.beklenenTeslim, notlar: r.notlar })));
  const silinecek = new Set(p.silinecekKalemler);
  const silinenDieler = (await s.kalemBaglariOku(db, [id])).filter((b) => silinecek.has(b.kalemId)).map((b) => b.dieId);
  await kisitKorumali({ satin_alma_fatura_eslemesi_satir: ILETILER.eslemeliSatir }, () => s.talepKalemleriniSil(db, id, p.silinecekKalemler));
  await talepDieleriniKapat(db, k, silinenDieler);
  await s.teklifKalemKosullariYaz(db, id, g.teklifId, p.satirlar);
  if (p.ozet.some((x) => x.alan === 'vadeGun' && x.kalemId === null)) await s.teklifVadesiYaz(db, id, g.teklifId, g.baslik.vadeGun);
  if (g.baslik.teslimYontemi !== undefined && p.ozet.some((x) => x.alan === 'teslimYontemi')) await s.siparisinTeslimYontemiYaz(db, id, g.baslik.teslimYontemi);
  if (g.baslik.teslimSekli !== undefined && p.ozet.some((x) => x.alan === 'teslimSekli' && x.kalemId === null)) await s.teklifTeslimSekliYaz(db, id, g.teklifId, g.baslik.teslimSekli);
  const no = await s.siparisBasligiYaz(db, id, g.teklifId, g.baslik);
  const sinir = taahhutOnce === null ? null : await alimSiniri(db, id, taahhutOnce, { varsay: false });
  const butce = sinir === null ? null : await (u.butce ?? kendiButceKarari(db, k))(sinir), vekaletId = butce?.vekaletId ?? u.vekaletId ?? null;
  if (sinir !== null) await dayanakYaz(db, sinir, { talepId: id, kisiId: k.id, vekaletId, islem: 'degisiklik' });
  await s.siparisDegisikligiEkle(db, {
    id: randomUUID(), talepId: id, teklifId: g.teklifId, degisiklikNo: no, sonuc: u.sonuc, ozet: p.ozet, onceTutar: tutarMetni(tutar.once), sonraTutar: tutarMetni(tutar.sonra),
    gerekce: g.gerekce, teyitKisi: g.teyitKisi, teyitTarihi: g.teyitTarihi, yapanKisiId: u.yapanKisiId, onaylayanKisiId: u.onaylayanKisiId,
    kararNotu: u.kararNotu, dortGozsuz: butce?.dortGozsuz ?? u.dortGozsuz, oneriZamani: u.oneriZamani, vekaletId,
  });
  // Yan etkiler yalnız uygulamada (S7): Logo düzenlemesi, planın gelişi, ödeme planı, alım satırları, fiyat izi.
  if (p.logoIcerigiDegisti) await s.siparisGuncellemesiniIsaretle(db, id, [g.teklifId]);
  if (p.gelisDegisti) await gelisFarkiniBildir(db, id, gelislerOnce);
  await otomatikPlanlariYenile(db, k, id);
  await alimlariBildir(db, k, id);
  const sip = eski.karar!.siparisler.find((x) => x.teklifId === g.teklifId)!;
  await s.hareketEkle(db, id, randomUUID(), degisiklikHareketi({ siparisNo: sip.no ?? sip.siparisNo, no, sonuc: u.sonuc, ozet: p.ozet, gerekce: g.gerekce }), k.id);
  return gorunen(k, fiyatIziniYaz(izYaz, eski, (await talepOku(db, id))!));
}

// 4415 a (SAT-V1..V5): onayla yalnız vekaletle gelmişse karar etkin vekaletlerden birinin vereni adına verilir. Dört göz ve kademe
// verenle (kademe verenin rolleri ve kişi noyla), vekilin kendi belgesi ayardan bağımsız denetlenir; ilk geçen vekalet yazılır.
// denetim false (sipariş önerisi reti gibi bugün denetimsiz yollar): yalnız vekalet seçilir. Kendi yetkisi olan bu yola girmez.
interface VekaletKarari { vekaletId: number; verenId: number; verenAdi: string; dortGozsuz: boolean }
// 4455: onay geçmişinin satırı; vekaletle verilen karar vereni adınadır.
const gorevKarari = (k: Kullanici, sonuc: 'onay' | 'ret', v: VekaletKarari | null) =>
  ({ sonuc: sonuc === 'onay' ? 'onaylandi' : 'reddedildi', kisiId: k.id, vekaletenId: v?.verenId ?? null }) as const;
async function vekaletleKarar(
  db: Db, k: Kullanici, b: { kararVeren: number | null; talepEdenler: readonly number[]; sonuc: 'onay' | 'ret'; tutar: () => Promise<number | null>; denetim: boolean;
    talepOnayi?: OnaySirasi; asanlar?: readonly ButceSinirSatiri[] },
): Promise<VekaletKarari> {
  const adaylar = await etkinVekaletler(db, k.id, ONAY_GOREVI[b.talepOnayi ?? 'onay'].islem);
  if (adaylar.length === 0) throw yetkiYok(ILETILER.vekaletYok);
  // 4416 a (Risk k2): talep onayında tutar basamağı yoktur. 4577: talep onayında dört göz de ayara bağlıdır (kendi kuralıyla).
  const dortGoz = b.denetim && await sistemAyariOku(db, 'satin-alma.dort-goz');
  const kademeAcik = b.denetim && b.talepOnayi === undefined && await sistemAyariOku(db, 'satin-alma.onay-kademesi');
  const asimRet = b.sonuc === 'ret' || (b.asanlar ?? []).length === 0 ? null : await asimMetni(db, b.asanlar!);
  const islemler = asimRet === null ? null : await kisilerinIslemleri(db);
  const sonuclar: { aday: VekaletKarari; ret: string | null }[] = [];
  for (const a of adaylar) {
    const dg = !b.denetim ? { dortGozsuz: false }
      : b.talepOnayi !== undefined ? talepOnayiVekaletDortGozu(k.id, a.verenId, b.talepEdenler, dortGoz, b.sonuc)
        : vekaletDortGozu(k.id, a.verenId, b.kararVeren, dortGoz, b.talepEdenler, b.sonuc);
    let ret = 'ret' in dg ? dg.ret : null;
    if (ret === null && kademeAcik) {
      ret = onayKademesiReddi(true, b.sonuc, await b.tutar(), await s.onayLimitleri(db), await kisininRolleri(db, a.verenId), a.verenId);
    }
    if (ret === null && islemler !== null && !(islemler.get(a.verenId) ?? []).includes(BUTCE_ONAYI)) ret = asimRet;
    sonuclar.push({ aday: { vekaletId: a.id, verenId: a.verenId, verenAdi: a.verenAdi, dortGozsuz: 'dortGozsuz' in dg && dg.dortGozsuz }, ret });
    if (ret === null) break;
  }
  const secim = vekaletSec(sonuclar);
  if ('ret' in secim) throw yetkiYok(secim.ret);
  return secim.aday;
}
// Aşımı onaylama yetkisi, bu yetkisi olan kişiden alınmış etkin vekaletle de gelir.
async function butceVekiliMi(db: Db, k: Kullanici): Promise<boolean> {
  const adaylar = await etkinVekaletler(db, k.id, ISLEM.onayla);
  if (adaylar.length === 0) return false;
  const islemler = await kisilerinIslemleri(db);
  return adaylar.some((v) => (islemler.get(v.verenId) ?? []).includes(BUTCE_ONAYI));
}
// Kendi onay yetkisi aşıma yetmeyen kişi (izindeki Genel Müdür'ün vekili müdür), aşan alımı vekaletle onaylar.
const asimiVekaletleMi = async (db: Db, k: Kullanici, asanlar: readonly ButceSinirSatiri[]): Promise<boolean> =>
  asanlar.length > 0 && !kendiYetkisi(k, BUTCE_ONAYI) && await butceVekiliMi(db, k);
const vekaletenEki = (v: VekaletKarari | null): string => (v === null ? '' : ` (vekaleten ${v.verenAdi} adına)`);
// Risk k1: ret uçları (sipariş değiştir, öneriyi geri al, kalem değiştir) vekaletle girilmez.
function vekaletleYazamaz(k: Kullanici): void {
  const ret = vekaletleYazamazReddi(k);
  if (ret !== null) throw yetkiYok(ret);
}

// Doğrudan uygulanan sipariş ve değişiklik bütçeyi aşıyorsa işaretlenir ve reddedilir; çağıran yazıyı geri alıp onaya düşürür.
function asimiYakala(db: Db, k: Kullanici): { karar: ButceKarari; metin: () => string | null } {
  let metin: string | null = null;
  return { metin: () => metin, karar: async (sinir) => {
    if (sinir.asanlar.length > 0 && !kendiYetkisi(k, BUTCE_ONAYI)) metin = await asimMetni(db, sinir.asanlar);
    return kendiButceKarari(db, k)(sinir);
  } };
}

// Onaya giden öneri bütçeyi de aşıyor mu: uygulanıp geri alınarak bakılır, onaylayan aşımı karar vermeden görür. Uygulanamayan önerinin
// nedeni onayda çıkar.
async function onerininAsimi(db: Db, uygula: (karar: ButceKarari) => Promise<unknown>): Promise<string | null> {
  if (!await butceDenetimiVar(db)) return null;
  let metin: string | null = null;
  // Ara nokta yalnız iş kuralı reddini yutar; süre aşımı ve kilitlenme öneriyi de durdurur.
  const geriAl = gecersiz('Öneri yalnız denendi.');
  await kayitNoktasi(db, async () => {
    await uygula(async ({ asanlar }) => { if (asanlar.length > 0) metin = await asimMetni(db, asanlar); throw geriAl; });
    throw geriAl;
  });
  return metin;
}

// S1 a, S2 a: onaysız sınıfı satin-alma.yaz uygular; onaya düşeni öneri yapar. Dört göz kapalıyken onay yetkilisi (onay kademesi
// tutarı karşılıyorsa) kendi değişikliğini doğrudan uygular, kayıt "dört gözsüz" işaretlidir.
export async function siparisDegistir(db: Db, k: Kullanici, id: string, g: SiparisDegistirYazimi, izYaz: FiyatIziYazici): Promise<TalepCikisi> {
  vekaletleYazamaz(k);
  await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, id, g.surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok });
  const eski = (await talepOku(db, id))!;
  birlesmisiReddet(eski);
  if ((await s.siparisOnerileriOku(db, [id])).length > 0) throw gecersiz(DEGISIKLIK_ILETILERI.bekleyenVar);
  const { surum: _surum, ...govde } = g;
  const mevcut = await degisecekSiparis(db, eski, g.teklifId);
  if (kayitsizTeklifler(eski, [g.teklifId]).length > 0) throw gecersiz(ILETILER.kayitsizSiparisDegismez);
  const plan = siparisDegisikligiKur(mevcut, govde);
  if (typeof plan === 'string') throw gecersiz(plan);
  const logodanRed = logodanAlinanSiparisReddi(eski, g.teklifId, plan.ozet.map((x) => x.alan));
  if (logodanRed !== null) throw gecersiz(logodanRed);
  // 257 a: birimi değişen kartlı kalem kartın birimiyle girilir.
  const birimler = new Map(govde.satirlar.filter((r) => !r.iptal).map((r) => [r.kalemId, r.birim]));
  const eskiKalemler = eski.kalemler.filter((x) => birimler.has(x.id));
  await kalemKartlariniDenetle(db, eskiKalemler.map((x) => ({ ...x, birim: birimler.get(x.id)! })), eskiKalemler);
  const tutar = await degisiklikTutarlari(db, eski, govde, plan);
  const nedenler = degisiklikOnayNedenleri(plan, tutar.once, tutar.sonra);
  // SAT-V3: vekaletle gelen onay doğrudan uygulamaz; değişiklik öneriye düşer.
  const onayli = kendiYetkisi(k, ISLEM.onayla);
  const dortGoz = await sistemAyariOku(db, 'satin-alma.dort-goz');
  // Bütçeyi aşan ve kişinin onaylayamadığı değişiklik uygulanmamış sayılır, öneriye döner.
  let butceAsimi: string | null = null;
  const uygula = async (u: DegisiklikUygulamasi): Promise<TalepCikisi | null> => {
    const asim = asimiYakala(db, k);
    const sonuc = await kayitNoktasi(db, () => degisikligiUygula(db, k, eski, govde, plan, tutar, { ...u, butce: asim.karar }, izYaz));
    if (sonuc.tamam) return sonuc.deger;
    butceAsimi = asim.metin();
    if (butceAsimi === null) throw sonuc.hata;
    nedenler.push('Bütçe aşımı');
    return null;
  };
  const kademeRed = !onayli || nedenler.length === 0 || !(await sistemAyariOku(db, 'satin-alma.onay-kademesi')) ? null
    : onayKademesiReddi(true, 'onay', tutar.sonra, await s.onayLimitleri(db), await kisininRolleri(db, k.id), k.id);
  if (nedenler.length === 0) {
    const uygulanan = await uygula({ sonuc: 'onaysiz', yapanKisiId: k.id, onaylayanKisiId: null, dortGozsuz: false, oneriZamani: null, kararNotu: '' });
    if (uygulanan !== null) return uygulanan;
  } else if (onayli && !dortGoz && kademeRed === null) {
    const uygulanan = await uygula({ sonuc: 'onaylandi', yapanKisiId: k.id, onaylayanKisiId: k.id, dortGozsuz: true, oneriZamani: null, kararNotu: '' });
    if (uygulanan !== null) return uygulanan;
  }
  if (butceAsimi === null) {
    butceAsimi = await onerininAsimi(db, (butce) => degisikligiUygula(db, k, eski, govde, plan, tutar,
      { sonuc: 'onaylandi', yapanKisiId: k.id, onaylayanKisiId: k.id, dortGozsuz: false, oneriZamani: null, kararNotu: '', butce }, izYaz));
    if (butceAsimi !== null) nedenler.push('Bütçe aşımı');
  }
  const sip = eski.karar!.siparisler.find((x) => x.teklifId === g.teklifId)!;
  const oneri = {
    talepId: id, tur: 'siparis-degistir' as const,
    govde: { yazim: govde, ozet: plan.ozet, onayNedenleri: nedenler, degisiklikNo: (sip.degisiklikNo ?? 0) + 1, teslimler: teslimAnlik(mevcut), butceAsimi },
    onayliTutar: tutarMetni(tutar.once), yeniTutar: tutarMetni(tutar.sonra), yeniFirmalar: [], gerekce: govde.gerekce, onerenKisiId: k.id,
  };
  if (!(await s.siparisOnerisiEkle(db, oneri))) throw cakisma(DEGISIKLIK_ILETILERI.bekleyenVar);
  await s.hareketEkle(db, id, randomUUID(), degisiklikHareketi({ siparisNo: sip.no ?? sip.siparisNo, no: null, sonuc: 'oneri', ozet: plan.ozet, gerekce: govde.gerekce }), k.id);
  await bildirimGonder(db, {
    tur: 'satin-alma.talep-onay-bekliyor', kayitNo: eski.no, baslik: `Onay bekleyen sipariş değişikliği: ${eski.no}`, metin: eski.baslik,
    yol: `/satin-alma/onaylar?talep=${encodeURIComponent(id)}`, kaynakKimlik: `${id}:siparis-degisikligi`, haric: k.id, kisiler: await etkinVekiller(db, ISLEM.onayla),
    alanlar: olayAlanlari('satin-alma.talep-onay-bekliyor', { oncelik: eski.oncelik, ihtiyaca_kalan_gun: kalanGun(eski.ihtiyacTarihi, Date.now()) }),
    eposta: await onayEpostaEki(db, k, {
      varyant: 'siparis-degisikligi', bagliKayit: sip.no ?? sip.siparisNo, firmalar: await teklifFirmalari(db, eski.teklifler, [g.teklifId]),
      talep: { ...eski, kalemler: siparisKalemleri(eski.kalemler, govde.satirlar.filter((x) => !x.iptal)) },
    }),
  });
  return gorunen(k, (await talepOku(db, id))!);
}

// R4, R5: onayda öneri yeniden kurulur ve bütünüyle uygulanır; arada teslim girdiyse ya da tutar öneridekini aşıyorsa reddedilir.
// Retle öneri silinir, geçmişe numarasız "reddedildi" yazılır; ret notu zorunlu.
// jsonb anahtar sırasını korumaz (kısa anahtar önce); öneri kaydı ile güncel plan sıradan bağımsız karşılaştırılır.
function kanonik(x: unknown): string {
  return JSON.stringify(x, (_k, v: unknown) => (v !== null && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));
}
async function degisiklikOnerisiKarari(db: Db, k: Kullanici, eski: Talep, o: s.SiparisOnerisiOkuma, g: SiparisOnerisiKararYazimi, izYaz: FiyatIziYazici): Promise<TalepCikisi> {
  const id = eski.id;
  const kayit = degisiklikOnerisiKaydi.parse(o.govde);
  const kapat = (v: VekaletKarari | null) => bildirimKapat(db, { tur: 'satin-alma.talep-onay-bekliyor', kaynakKimlik: `${id}:siparis-degisikligi`, karar: gorevKarari(k, g.sonuc, v) });
  const sip = (eski.karar?.siparisler ?? []).find((x) => x.teklifId === kayit.yazim.teklifId);
  const siparisNo = sip === undefined ? kayit.yazim.teklifId : sip.no ?? sip.siparisNo;
  const vekaletli = !kendiYetkisi(k, ISLEM.onayla);
  if (g.sonuc === 'ret') {
    if (g.notlar === '') throw dogrulama('Ret notu zorunlu.', 'notlar');
    const v = vekaletli ? await vekaletleKarar(db, k, { kararVeren: o.onerenKisiId, talepEdenler: [], sonuc: 'ret', tutar: async () => null, denetim: false }) : null;
    await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, id, g.surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok });
    await s.siparisOnerisiSil(db, id);
    await s.siparisDegisikligiEkle(db, {
      id: randomUUID(), talepId: id, teklifId: kayit.yazim.teklifId, degisiklikNo: null, sonuc: 'reddedildi', ozet: kayit.ozet, onceTutar: o.onayliTutar, sonraTutar: o.yeniTutar,
      gerekce: kayit.yazim.gerekce, teyitKisi: kayit.yazim.teyitKisi, teyitTarihi: kayit.yazim.teyitTarihi, yapanKisiId: o.onerenKisiId, onaylayanKisiId: k.id,
      kararNotu: g.notlar, dortGozsuz: false, oneriZamani: o.zaman, vekaletId: v?.vekaletId ?? null,
    });
    await s.hareketEkle(db, id, randomUUID(), degisiklikHareketi({ siparisNo, no: null, sonuc: 'reddedildi', ozet: kayit.ozet, gerekce: kayit.yazim.gerekce, not: g.notlar }), k.id);
    await kapat(v);
    await oneriSonucunuBildir(db, k, eski, { ne: 'sipariş değişikliği', anahtar: 'siparis-degisikligi', sonuc: 'ret', onerenKisiId: o.onerenKisiId, neden: g.notlar });
    return gorunen(k, (await talepOku(db, id))!);
  }
  const talepEdenler = [eski.acanKisiId, ...(eski.talepEdenKisiId === null ? [] : [eski.talepEdenKisiId]), ...(await s.talepEdenGecmisi(db, id))];
  const sonuc = vekaletli ? 'normal' : dortGozSonucu(k.id, o.onerenKisiId, await sistemAyariOku(db, 'satin-alma.dort-goz'), talepEdenler, 'onay');
  if (sonuc === 'red') throw yetkiYok(ILETILER.dortGoz);
  if (sonuc === 'talepEdenRed') throw yetkiYok(ILETILER.dortGozTalepEden);
  await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, id, g.surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok });
  const guncel = (await talepOku(db, id))!;
  const mevcut = await degisecekSiparis(db, guncel, kayit.yazim.teklifId);
  const plan = siparisDegisikligiKur(mevcut, kayit.yazim);
  if (typeof plan === 'string') throw gecersiz(`${DEGISIKLIK_ILETILERI.oneriDegisti} ${plan}`);
  const ayni = kanonik(plan.ozet) === kanonik(kayit.ozet) && kanonik(teslimAnlik(mevcut)) === kanonik(kayit.teslimler);
  if (!ayni) throw gecersiz(DEGISIKLIK_ILETILERI.oneriDegisti);
  const tutar = await degisiklikTutarlari(db, guncel, kayit.yazim, plan);
  if (o.yeniTutar !== null && (tutar.sonra === null || tutar.sonra > Number(o.yeniTutar) + 0.005)) throw gecersiz(DEGISIKLIK_ILETILERI.oneriTutarAsti);
  const vekaletSecimi = (asanlar: readonly ButceSinirSatiri[]) =>
    vekaletleKarar(db, k, { kararVeren: o.onerenKisiId, talepEdenler, sonuc: 'onay', tutar: async () => tutar.sonra, denetim: true, asanlar });
  let v = vekaletli ? await vekaletSecimi([]) : null;
  if (!vekaletli && await sistemAyariOku(db, 'satin-alma.onay-kademesi')) {
    const kademe = onayKademesiReddi(true, 'onay', tutar.sonra, await s.onayLimitleri(db), await kisininRolleri(db, k.id), k.id);
    if (kademe !== null) throw yetkiYok(kademe);
  }
  await s.siparisOnerisiSil(db, id);
  const cikis = await degisikligiUygula(db, k, guncel, kayit.yazim, plan, tutar, {
    sonuc: 'onaylandi', yapanKisiId: o.onerenKisiId, onaylayanKisiId: k.id, dortGozsuz: v === null ? sonuc === 'dortGozsuz' : v.dortGozsuz, oneriZamani: o.zaman,
    kararNotu: g.notlar, vekaletId: v?.vekaletId ?? null,
    butce: async (sinir) => (vekaletli || await asimiVekaletleMi(db, k, sinir.asanlar) ? (v = await vekaletSecimi(sinir.asanlar)) : kendiButceKarari(db, k)(sinir)),
  }, izYaz);
  await kapat(v);
  await oneriSonucunuBildir(db, k, eski, { ne: 'sipariş değişikliği', anahtar: 'siparis-degisikligi', sonuc: 'onay', onerenKisiId: o.onerenKisiId, neden: null });
  return cikis;
}

// S8: bekleyen sipariş değişikliğini yalnız öneren geri çeker; geçmişe numarasız "geri alındı" yazılır, sipariş değişmez.
export async function siparisOnerisiGeriAl(db: Db, k: Kullanici, id: string, g: SiparisOnerisiGeriAlYazimi): Promise<TalepCikisi> {
  vekaletleYazamaz(k);
  const eski = await talepOku(db, id);
  if (eski === null) throw bulunamadi(ILETILER.talepYok);
  const [o] = await s.siparisOnerileriOku(db, [id]);
  if (o === undefined || o.tur !== 'siparis-degistir') throw bulunamadi(DEGISIKLIK_ILETILERI.degisiklikOnerisiYok);
  if (o.onerenKisiId !== k.id) throw yetkiYok(DEGISIKLIK_ILETILERI.yalnizOneren);
  const kayit = degisiklikOnerisiKaydi.parse(o.govde);
  await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, id, g.surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok });
  await s.siparisOnerisiSil(db, id);
  await s.siparisDegisikligiEkle(db, {
    id: randomUUID(), talepId: id, teklifId: kayit.yazim.teklifId, degisiklikNo: null, sonuc: 'geri-alindi', ozet: kayit.ozet, onceTutar: o.onayliTutar, sonraTutar: o.yeniTutar,
    gerekce: kayit.yazim.gerekce, teyitKisi: kayit.yazim.teyitKisi, teyitTarihi: kayit.yazim.teyitTarihi, yapanKisiId: k.id, onaylayanKisiId: null,
    kararNotu: '', dortGozsuz: false, oneriZamani: o.zaman,
  });
  const sip = (eski.karar?.siparisler ?? []).find((x) => x.teklifId === kayit.yazim.teklifId);
  await s.hareketEkle(db, id, randomUUID(), degisiklikHareketi({ siparisNo: sip === undefined ? '' : sip.no ?? sip.siparisNo, no: null, sonuc: 'geri-alindi', ozet: kayit.ozet, gerekce: kayit.yazim.gerekce }), k.id);
  await bildirimKapat(db, { tur: 'satin-alma.talep-onay-bekliyor', kaynakKimlik: `${id}:siparis-degisikligi`, karar: { sonuc: 'geri-cekildi', kisiId: k.id } });
  return gorunen(k, (await talepOku(db, id))!);
}

// ---- 3574-1: sipariş satırları. Sipariş verme tek komuttur: paylar, yeni firma, birim fiyat, satır termini ve firma başlığı birlikte
// gelir (R1: tek işlem). S1 a: onaylı tutarı aşan ya da onaylı kararda olmayan firmaya giden sipariş uygulanmaz, onaya düşer (R4).
function siparisOnerisiGovdesi(govde: unknown): NonNullable<SiparisOnerisi['govde']> {
  return siparisVerGovdesi.omit({ surum: true }).parse(govde);
}
// 4467 D6: öneri anındaki teklif koşulu (sunucunun sakladığı; D6'dan önceki önerilerde yok).
const kosulOncesiSemasi = z.record(z.string(), z.object({
  avansYuzdesi: z.string(), vadeGun: z.number(), iskontoYuzdesi: z.string(), nakliye: z.string(), nakliyeDahil: z.boolean(), teslimSekli: z.string(),
}));
function oneriKosulOncesi(govde: unknown): Record<string, SiparisKosulu> | null {
  const k = typeof govde === 'object' && govde !== null && 'kosulOncesi' in govde ? govde.kosulOncesi : undefined;
  return k === undefined ? null : kosulOncesiSemasi.parse(k);
}
// Bağlı kalemler bölünmez (R1): fason, emir, satış siparişi bağı; birleşen talepten gelen kalem; kabul sınırı olan kalem.
async function bagliKalemler(db: Db, t: Talep): Promise<Set<string>> {
  const kabul = (await s.kalemKabulleriOku(db, [t.id])).filter((x) => x.yalnizAyni || x.sartliKabul || x.kaliteler !== null || x.durumlar !== null || x.payMm !== null);
  return new Set([...(t.kalemBaglari ?? []).map((b) => b.kalemId), ...(t.kaynaklar ?? []).flatMap((x) => x.kalemIdleri), ...kabul.map((x) => x.kalemId),
    ...await s.logoyaGitmisKalemler(db, t.id)]);
}
// Kararın TL tutarı (KDV hariç), değerlendirmenin hesabıyla; talebin verilen hâli için (kaydedilmeden önce de).
async function kararTutariHesapla(db: Db, t: Talep): Promise<number | null> {
  if (t.karar === null) return null;
  const ayar = await ayarlariKur(db);
  const { kur, aylikFaizi } = kararKurlari(t, ayar);
  const ortam = {
    kur, aylikFaiz: aylikFaizi, agirliklar: t.agirliklar ?? ayar.agirliklar, ihtiyacTarihi: t.ihtiyacTarihi, bazTarih: await s.bugun(db),
    tedarikciPuani: () => tedarikciBasarimi(null, null, null),
  };
  const esit = esitVadeOrtami(t.teklifler, ortam);
  const tutar = kararTutari(t.karar, t.kalemler, t.teklifler.map((q) => teklifHesabi(q, t.kalemler, esit)));
  return tutar === null || !Number.isFinite(tutar.tlToplam) ? null : Math.round(tutar.tlToplam * 100) / 100;
}
async function siparisDuzeniHazirla(db: Db, eski: Talep, govde: NonNullable<SiparisOnerisi['govde']>) {
  const yeniFirmaIdleri = govde.siparisler.flatMap((x) => (x.yeniFirma === null ? [] : [x.yeniFirma.firmaId]));
  const firmalar = await firmaOzetleri(db, yeniFirmaIdleri);
  // R2: "başka firma" onaylı tedarikçi kuralından geçer (pasif ya da tedarikçi olamayan firma, Kalite Merkezi'nde aday ya da askıda).
  if (yeniFirmaIdleri.some((id) => !tedarikciOlabilir(firmalar.get(id) ?? null))) throw gecersiz(ILETILER.firmaPasif);
  const durumlar = await degerlendirmeDurumlari(db, yeniFirmaIdleri);
  const askida = yeniFirmaIdleri.filter((id) => kaliteSiparisReddi(durumlar.get(id)));
  const askiRed = askida.length === 0 ? null : askidakiTedarikciReddi(askida.map((id) => `${firmalar.get(id)?.ad ?? `#${id}`} (${durumAdi(durumlar.get(id))})`));
  if (askiRed !== null) throw gecersiz(askiRed);
  const duzen = siparisDuzeniKur(eski, govde, {
    yeniKimlik: randomUUID, bugun: await s.bugun(db), firmaAdi: (id) => firmalar.get(id)?.ad ?? null, bagliKalemler: await bagliKalemler(db, eski),
  });
  if (typeof duzen === 'string') throw gecersiz(duzen);
  const yeni: Talep = { ...eski, kalemler: duzen.yazim.kalemler, teklifler: duzen.yazim.teklifler, karar: { ...eski.karar!, ...duzen.yazim.karar!, siparisler: eski.karar!.siparisler } };
  return { duzen, onayliTutar: await kararTutariHesapla(db, eski), yeniTutar: await kararTutariHesapla(db, yeni) };
}
const tutarMetni = (x: number | null): string | null => (x === null ? null : x.toFixed(2));

async function siparisiUygula(db: Db, k: Kullanici, eski: Talep, duzen: SiparisDuzeni, surum: number, izYaz: FiyatIziYazici, metin: string,
  kdvler: readonly SiparisKdvSecimi[], gerekceler: { liste: readonly TedarikciGerekcesi[]; oneriden: boolean }, butce: ButceKarari): Promise<TalepCikisi> {
  const hareket = { id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin };
  return talepKaydet(db, k, eski.id, { ...eski, ...duzen.yazim, hareketler: [...eski.hareketler, hareket], surum }, izYaz, undefined, {
    tedarikciGerekceleri: gerekceler.liste, oneridenMi: gerekceler.oneriden, butce,
    altKayitlardanSonra: async () => {
      await s.teklifKaynaginiYaz(db, eski.id, duzen.yeniTeklifler);
      await s.kalemAyrintisiniKopyala(db, eski.id, duzen.kalemKopyalari);
      await s.siparisSatirBilgileriYaz(db, eski.id, duzen.satirBilgileri);
      // 4467 D3: oran sipariş satırı açıldıktan sonra ve varsayılan ödeme planı kurulmadan önce yazılır (plan bu oranla kurulur).
      for (const x of kdvler) if (x.kdvOrani !== null) await s.siparisKdvOraniYaz(db, eski.id, x.teklifId, x.kdvOrani);
    },
  });
}
const tedarikciGerekceleri = (l: readonly { teklifId: string; tedarikciGerekcesi: string }[], kisiId: number, zaman: string | null): TedarikciGerekcesi[] =>
  l.map((x) => ({ teklifId: x.teklifId, gerekce: x.tedarikciGerekcesi, kisiId, zaman }));
// 4467 D3: siparişte seçilen KDV oranı sipariş günündeki geçerli oranlardan biri olmalıdır (ödeme planı yolundaki denetimle aynı, 2132-7).
interface SiparisKdvSecimi { teklifId: string; siparisTarihi: string; kdvOrani: string | null }
async function siparisKdvleriniDenetle(db: Db, secimler: readonly SiparisKdvSecimi[]): Promise<void> {
  for (const x of secimler) {
    if (x.kdvOrani === null) continue;
    const g = await kdvSecenekleri(db, x.siparisTarihi);
    if (!g.oranlar.some((o) => Number(o) === Number(x.kdvOrani))) throw gecersiz(ILETILER.planKdvGecersiz);
  }
}
export async function siparisKdvSecenekleri(db: Db, tarih: string): Promise<KdvSecenekleriCevabi> {
  const g = await kdvSecenekleri(db, tarih);
  return { genel: g.genel === null ? null : sade(g.genel), oranlar: g.oranlar.map((x) => sade(x)) };
}

// S2 a: siparişi satin-alma.yaz verir; onaysız sınıftaki sipariş doğrudan uygulanır, onaya düşen öneri olarak bekler.
export async function siparisVer(db: Db, k: Kullanici, id: string, g: SiparisVerYazimi, izYaz: FiyatIziYazici): Promise<TalepCikisi> {
  const eski = await talepOku(db, id);
  if (eski === null) throw bulunamadi(ILETILER.talepYok);
  birlesmisiReddet(eski);
  if (eski.durum === 'talep_onayda') throw gecersiz(ILETILER.talepKalkmisOnay);
  if ((await s.siparisOnerileriOku(db, [id])).length > 0) throw gecersiz(SIPARIS_ILETILERI.bekleyenVar);
  await kartBeklemesiniDenetle(db, eski.kalemler);
  const { surum, gerekce, ...govde } = g;
  const kdvler = govde.siparisler.map((x) => ({ teklifId: x.teklifId, siparisTarihi: x.siparisTarihi, kdvOrani: x.kdvOrani }));
  await siparisKdvleriniDenetle(db, kdvler);
  const { duzen, onayliTutar, yeniTutar } = await siparisDuzeniHazirla(db, eski, { ...govde, gerekce });
  // 4661 a: onaya düşecek öneri de kayıtlı olmayan firmayla kurulmaz (onayı uygulamada talepKaydet yine reddeder).
  const kayitsizRed = kayitsizFirmaReddi(eski, { ...eski, ...duzen.yazim }, false);
  if (kayitsizRed !== null) throw gecersiz(kayitsizRed);
  let butceAsimi: string | null = null;
  const uygula = (butce: ButceKarari) => siparisiUygula(db, k, eski, duzen, surum, izYaz, siparisHareketi({ bolunenler: duzen.bolunenler, kosul: duzen.kosulDegisiklikleri }), kdvler,
    { liste: tedarikciGerekceleri(govde.siparisler, k.id, null), oneriden: false }, butce);
  if (!siparisOnayiGerekirMi({ onayliTutar, yeniTutar, yeniFirmalar: duzen.yeniFirmalar, kosulDegisiklikleri: duzen.kosulDegisiklikleri })) {
    const asim = asimiYakala(db, k);
    const sonuc = await kayitNoktasi(db, () => uygula(asim.karar));
    if (sonuc.tamam) return sonuc.deger;
    butceAsimi = asim.metin();
    if (butceAsimi === null) throw sonuc.hata;
    if (gerekce === '') throw dogrulama(SIPARIS_ILETILERI.butceGerekcesi, 'gerekce');
  }
  if (gerekce === '') throw dogrulama(SIPARIS_ILETILERI.gerekceZorunlu, 'gerekce');
  // 4921: tedarikçi gerekçesini öneren yazar; onaylayan görür, sipariş verilince öneren adına kayda geçer.
  const gerekcesiz = gerekcesizler(await onaysizTedarikciler(db, yeniSiparisler(eski, { ...eski, ...duzen.yazim }), tedarikciGerekceleri(govde.siparisler, k.id, null)));
  if (gerekcesiz.length > 0) throw gecersiz(ILETILER.onaysizTedarikciGerekcesi(gerekcesiz));
  butceAsimi ??= await onerininAsimi(db, uygula);
  // R4: öneri ayrı kayıttır; talep onaya kadar eski hâlinde kalır. Sürüm artar (aynı anda gelen kayıt eski sürümle reddedilir).
  await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, id, surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok });
  // 4467 D6: teklif yalnız onayda yazılır; teklifin öneri anındaki koşulu saklanır, onayda farklıysa öneri eskidir (Risk U4).
  const oneri = { talepId: id, tur: 'siparis-ver' as const, govde: { ...govde, gerekce, kosulOncesi: duzen.kosulOncesi, butceAsimi }, kosul: duzen.kosulDegisiklikleri, onayliTutar: tutarMetni(onayliTutar), yeniTutar: tutarMetni(yeniTutar), yeniFirmalar: duzen.yeniFirmalar, gerekce, onerenKisiId: k.id };
  if (!(await s.siparisOnerisiEkle(db, oneri))) throw cakisma(SIPARIS_ILETILERI.bekleyenVar);
  await s.hareketEkle(db, id, randomUUID(), oneriHareketi(oneri), k.id);
  await bildirimGonder(db, {
    tur: 'satin-alma.talep-onay-bekliyor', kayitNo: eski.no, baslik: `Onay bekleyen sipariş: ${eski.no}`, metin: eski.baslik,
    yol: `/satin-alma/onaylar?talep=${encodeURIComponent(id)}`, kaynakKimlik: `${id}:siparis`, haric: k.id, kisiler: await etkinVekiller(db, ISLEM.onayla),
    alanlar: olayAlanlari('satin-alma.talep-onay-bekliyor', { oncelik: eski.oncelik, ihtiyaca_kalan_gun: kalanGun(eski.ihtiyacTarihi, Date.now()) }),
    eposta: await onayEpostaEki(db, k, {
      varyant: 'siparis', firmalar: await teklifFirmalari(db, duzen.yazim.teklifler, govde.siparisler.map((x) => x.teklifId)),
      talep: { ...eski, kalemler: siparisKalemleri(eski.kalemler, govde.paylar) },
    }),
  });
  const sonra = (await talepOku(db, id))!;
  await siparisGoreviniEsitle(db, k, eski, sonra);
  return gorunen(k, sonra);
}

// 4441 a madde 7: Teklif Talep Formu "Düzenle" panelinin kalem bilgisi (istenen teslim, forma özel açıklama). Sürümlü yazma; kilitli ya da iptal
// edilmiş talepte yazılmaz. Gelen her kalem talepte olmalı (kısmi yazma yok); gelmeyen kalem değişmez.
export async function kalemFormBilgileriniYaz(db: Db, k: Kullanici, id: string, g: KalemFormBilgileriYazimi): Promise<TalepCikisi> {
  await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, id, g.surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok });
  const eski = (await talepOku(db, id))!;
  if (formKalemiKilitliMi(eski.durum)) throw gecersiz(ILETILER.formKalemiKilitli);
  const satirlar = [...new Map(g.kalemler.map((x) => [x.kalemId, x] as const)).values()];
  if (satirlar.some((x) => !eski.kalemler.some((it) => it.id === x.kalemId))) throw dogrulama(ILETILER.formKalemiYok, 'kalemler');
  await s.kalemFormBilgileriYaz(db, id, satirlar);
  return gorunen(k, (await talepOku(db, id))!);
}

// R4, R5: onayda öneri yeniden doğrulanır ve bütünüyle uygulanır (kısmi uygulama yok); dört göz ve onay kademesi geçerlidir.
// 4416 a: tek adımlı talep onayı. Karar gönderilen içeriğe verilir: sürüm kilidi aynı işlemde alınır, sonra son kaydın gönderim olduğu
// denetlenir (eski sürüm ya da ikinci karar 409/422). Onaylayan kendi yetkisiyle ya da vekaletle gelir; açan, talep eden ve talep eden
// geçmişi dört göz ayarı açıkken onaylayamaz; kapalıyken onaylar, kayıt dört gözsüz işaretlenir (4577). Onay talebi satın almaya (taslak)
// geçirir; ret durumu değiştirmez, talep sahibinde kalır.
// 1. onay planlamanındır ve talebi 2. onaya geçirir; 2. onaycı 1. onayı beklemeden yalnız gerekçeyle onaylar, kayıtta kalır.
export async function talepOnayiKarari(db: Db, k: Kullanici, id: string, g: TalepOnayiKararYazimi): Promise<TalepCikisi> {
  const notlar = g.notlar.trim();
  if (g.sonuc === 'ret' && notlar === '') throw dogrulama(ILETILER.retNotu, 'notlar');
  await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, id, g.surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok });
  const eski = (await talepOku(db, id))!;
  const bekleyen = eski.durum === 'talep_onayda' ? bekleyenOnay(eski.talepOnaylari ?? []) : null;
  if (bekleyen === null) throw gecersiz(ILETILER.talepOnayiSirasi);
  const siraRed = onaySirasiReddi(g.asama, bekleyen);
  if (siraRed !== null) throw gecersiz(siraRed);
  const sira = g.asama ?? 'onay';
  if (!k.islemler.includes(ONAY_GOREVI[sira].islem)) throw yetkiYok(sira === 'planlama' ? ILETILER.planlamaYetkisi : ILETILER.ikinciOnayYetkisi);
  const beklemeden = sira === 'onay' && bekleyen === 'planlama' && g.sonuc === 'onay';
  const gerekceRed = beklemedenOnayReddi({ sira, bekleyen, sonuc: g.sonuc, notlar });
  if (gerekceRed !== null) throw dogrulama(gerekceRed, 'notlar');
  if (g.sonuc === 'onay' && sira === 'onay') await kartBeklemesiniDenetle(db, eski.kalemler);
  const { vekalet, dortGozsuz } = await talepOnayiYetkisi(db, k, eski, sira, g.sonuc);
  const planlama = sira === 'planlama';
  await s.talepOnayiEkle(db, id, planlama && g.sonuc === 'onay' ? 'gonder' : g.sonuc, k.id, notlar, vekalet?.vekaletId ?? null, dortGozsuz, null, planlama ? 'planlama' : null);
  await talepOnayiGorevleriniKapat(db, id, gorevKarari(k, g.sonuc, vekalet));
  if (g.sonuc === 'ret' || !planlama) {
    if (g.sonuc === 'onay') await satinAlmayaGecir(db, k, eski);
    await talepKararSonucunuBildir(db, k, eski, g.sonuc, notlar);
  } else {
    await talepOnayiniBildir(db, k, eski, 'onay');
  }
  const ne = `${planlama ? '1. onay (planlama)' : 'Talep'} ${g.sonuc === 'onay' ? (planlama ? 'verildi' : 'onaylandı') : (planlama ? 'verilmedi, talep reddedildi' : 'reddedildi')}`;
  await s.hareketEkle(db, id, randomUUID(), `${ne}${vekaletenEki(vekalet)}${beklemeden ? '; planlama onayı beklenmedi' : ''}${notlar === '' ? '' : `: ${notlar}`}`.slice(0, 1000), k.id);
  return gorunen(k, (await talepOku(db, id))!);
}
// Kararı veren kendi yetkisiyle ya da vekaletle gelir. Dört göz açıkken 2. onayı 1. onayı veren (ve adına verilen) veremez.
async function talepOnayiYetkisi(db: Db, k: Kullanici, eski: Talep, sira: OnaySirasi, sonuc: 'onay' | 'ret'): Promise<{ vekalet: VekaletKarari | null; dortGozsuz: boolean }> {
  const sahipler = [eski.acanKisiId, ...(eski.talepEdenKisiId === null ? [] : [eski.talepEdenKisiId]), ...(await s.talepEdenGecmisi(db, eski.id))];
  const defter = await s.talepOnaylariOku(db, [eski.id]);
  const degistirenler = onaysizDegistirenler(defter);
  const dortGozAcik = await sistemAyariOku(db, 'satin-alma.dort-goz');
  const onayda = sonuc === 'onay' && dortGozAcik && !sahipler.includes(k.id);
  if (onayda && degistirenler.includes(k.id)) throw yetkiYok(ILETILER.degistirenOnaylayamaz);
  const p = sira === 'onay' ? planlamaOnayi(defter) : null;
  const verenAdina = p?.vekaletId == null ? undefined : (await vekaletVerenleri(db, [p.vekaletId])).get(p.vekaletId)?.verenId;
  const planlayanlar = p === null ? [] : [p.kisiId, ...(verenAdina === undefined ? [] : [verenAdina])];
  if (onayda && planlayanlar.includes(k.id)) throw yetkiYok(ILETILER.planlayanOnaylayamaz);
  const talepEdenler = [...sahipler, ...degistirenler, ...planlayanlar];
  if (!kendiYetkisi(k, ONAY_GOREVI[sira].islem)) {
    const vekalet = await vekaletleKarar(db, k, { kararVeren: null, talepEdenler, sonuc, tutar: async () => null, denetim: true, talepOnayi: sira });
    return { vekalet, dortGozsuz: vekalet.dortGozsuz };
  }
  const dg = talepOnayiDortGozu(k.id, talepEdenler, dortGozAcik, sonuc);
  if ('ret' in dg) throw yetkiYok(dg.ret);
  return { vekalet: null, dortGozsuz: dg.dortGozsuz };
}
async function talepKararSonucunuBildir(db: Db, k: Kullanici, eski: Talep, sonuc: 'onay' | 'ret', notlar: string): Promise<void> {
  const ret = sonuc === 'ret';
  await bildirimGonder(db, {
    tur: ret ? 'satin-alma.talep-reddedildi' : 'satin-alma.talep-onaylandi', kayitNo: eski.no, baslik: `${ret ? 'Onayda reddedilen' : 'Onaylanan'} talep: ${eski.no}`,
    metin: ret ? `${eski.baslik}. Gerekçe: ${notlar}` : `${eski.baslik}. Talep satın almaya geçti.`, yol: taleplerimYolu(eski.id),
    kaynakKimlik: `${talepOnayiKaynagi(eski.id)}:${(eski.talepOnaylari ?? []).length + 1}`,
    kisiler: talepSahipleri(eski), haric: k.id, eposta: await onayEpostaEki(db, k, { varyant: 'talep', talep: eski }),
  });
}

// Onayı biten talep kaldığı yere döner; satın almada yeni işse görevi kategorinin sorumlusuna düşer.
async function satinAlmayaGecir(db: Db, k: Kullanici, eski: Talep): Promise<void> {
  const donus = donusDurumu(eski);
  await s.talepOnayiDurumuYaz(db, eski.id, donus);
  if (donus === 'taslak') await talepGoreviniAc(db, eski, { acan: eski.acanKisiId, yapan: k.id });
}

// 5124: onay kalktıktan (ya da ret sonrası) talebin içeriğini değiştirenler.
const onaysizDegistirenler = (defter: readonly s.TalepOnayiSatiri[]): number[] =>
  onaysizDuzenleyenler(defter.map((x) => ({ tur: x.tur, kisiId: x.kisiId, onayKaldirma: x.onayKaldirma ?? undefined })));
async function kategoriPlanlamasiniDenetle(db: Db, eski: Talep, yeniKategori: string | null): Promise<void> {
  if (!(await sistemAyariOku(db, 'satin-alma.talep-onayi')) || !(await planlamaOnayiIster(db, yeniKategori))) return;
  // Birleşik talebin kendi onay defteri yoktur; onayı kaynaklarındadır.
  const kaynaklar = (eski.talepOnaylari ?? []).length > 0 ? [] : (eski.kaynaklar ?? []).map((x) => x.talepId);
  const onaylilar = kaynaklar.length > 0 ? await talepleriKur(db, await s.talepSatirlariIdlerle(db, kaynaklar)) : [eski];
  for (const t of onaylilar) {
    const defter = t.talepOnaylari ?? [];
    if (talepOnayiHali(defter) !== 'onay') continue;
    if (kategoriPlanlamayiAtlarMi({ onayli: true, planlamaVerildi: planlamaOnayi(defter) !== null, eskiIster: await planlamaOnayiIster(db, t.kategori ?? null), yeniIster: true })) {
      throw gecersiz(kaynaklar.length > 0 ? ILETILER.kaynakPlanlamaIster(t.no) : ILETILER.kategoriPlanlamaIster);
    }
  }
}

// 5124: onaylanmış talebin onayı kaldırılır. Teklif, istek ve karar durur; talep onayında, sahibinde ve satın almada bekler, yeniden onaylanınca
// kaldığı yere döner. Yetki kişinin kendi rolünden gelir (vekaletle kaldırılmaz, talebin sahibi olmak yetmez).
export async function onayiKaldir(db: Db, k: Kullanici, id: string, g: OnayiKaldirYazimi): Promise<TalepCikisi> {
  if (!onayiKaldirir(k)) throw yetkiYok(ILETILER.vekaletleYazilmaz);
  const parcalar = await bolunenParcalariKilitle(db, id);
  await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, id, g.surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok });
  const eski = (await talepOku(db, id))!;
  const red = onayKaldirmaReddi(eski, {
    onayAyari: await sistemAyariOku(db, 'satin-alma.talep-onayi'), fisLogoda: (await s.fisiLogodaTalepler(db, [id])).has(id), guncellemeAcik: guncellemeAcikMi(eski.guncellemeGrubu, id),
  });
  if (red !== null) throw gecersiz(red ?? ILETILER.onayKaldirilamaz);
  const gelislerOnce = await gelisOncesi(db, id);
  await s.talepOnayiEkle(db, id, 'ret', k.id, g.gerekce, null, false, 'kaldirma');
  await s.onayiKaldirildiYaz(db, id);
  await bolunenMasrafiEsitle(db, k, id, parcalar, kararliTeklifler(eski), []);
  await s.bekleyenTalepFisiniKaldir(db, id);
  if (eski.durum === 'onayda') await bildirimKapat(db, { tur: 'satin-alma.talep-onay-bekliyor', kaynakKimlik: id, karar: { sonuc: 'geri-cekildi', kisiId: k.id } });
  if (eski.durum === 'taslak') await talepGoreviniKapat(db, id);
  await gelisFarkiniBildir(db, id, gelislerOnce);
  await s.hareketEkle(db, id, randomUUID(), `${ONAY_KALDIRMA_ONEKI}: ${g.gerekce}`.slice(0, 1000), k.id);
  const onaylayan = (eski.talepOnaylari ?? []).filter((x) => x.tur === 'onay').at(-1)?.kisiId;
  await bildirimGonder(db, {
    tur: 'satin-alma.talep-reddedildi', kayitNo: eski.no, baslik: `Onayı kaldırılan talep: ${eski.no}`, metin: `${eski.baslik}. Gerekçe: ${g.gerekce}`,
    yol: taleplerimYolu(id), kaynakKimlik: `${talepOnayiKaynagi(id)}:${(eski.talepOnaylari ?? []).length + 1}`,
    kisiler: [...new Set([...talepSahipleri(eski), ...(onaylayan === undefined ? [] : [onaylayan])])], haric: k.id,
  });
  const sonra = (await talepOku(db, id))!;
  await siparisGoreviniEsitle(db, k, eski, sonra);
  return gorunen(k, sonra);
}
// 5124: talep değişti ama firmanın fiyatı aynı; işaret kişi ve zamanla (hareket) kalkar.
export async function fiyatGecerli(db: Db, k: Kullanici, id: string, teklifId: string, g: FiyatGecerliYazimi): Promise<TalepCikisi> {
  await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, id, g.surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok });
  const t = (await talepOku(db, id))!;
  birlesmisiReddet(t);
  if (t.durum === 'talep_onayda') throw gecersiz(ILETILER.talepKalkmisOnay);
  const kalkan = new Set(await s.talepDegisimiKaldir(db, id, teklifId, g.kalemIdleri));
  if (kalkan.size === 0) throw gecersiz(ILETILER.fiyatGecerliYok);
  const firma = t.teklifler.find((q) => q.id === teklifId)?.tedarikciAdi ?? '';
  await s.hareketEkle(db, id, randomUUID(), `Eski fiyat geçerli: ${firma}, ${t.kalemler.filter((x) => kalkan.has(x.id)).map((x) => x.ad).join(', ')}`.slice(0, 1000), k.id);
  return gorunen(k, (await talepOku(db, id))!);
}

// 4557: fiyat kararının onayı ya da reti Talepler tablosundan tek komutla. Talep sunucuda okunur, onay kaydı ve hareket eklenir ve bugünkü
// kaydet yolundan geçer (kilit, dört göz, vekalet, limit, sipariş reddi orada); ikinci bir kural kopyası yoktur. Ret kararı değerlendirmeye döndürür.
export async function kararOnayiVer(db: Db, k: Kullanici, id: string, g: KararOnayiYazimi, izYaz: FiyatIziYazici): Promise<TalepCikisi> {
  const notlar = g.notlar.trim();
  if (g.sonuc === 'ret' && notlar === '') throw dogrulama(ILETILER.retNotu, 'notlar');
  const t = await talepOku(db, id);
  if (t === null) throw bulunamadi(ILETILER.talepYok);
  if (t.durum !== 'onayda' || t.karar === null || kararGecerliOnayliMi(t)) throw gecersiz(ILETILER.kararOnayiSirasi);
  const ret = g.sonuc === 'ret';
  return talepKaydet(db, k, id, onayGovdesi(t, g.surum, { id: randomUUID(), sonuc: g.sonuc, notlar }, ret ? `Reddedildi: ${notlar}` : `Onaylandı${notlar ? `: ${notlar}` : ''}`), izYaz);
}
const onayGovdesi = (t: Talep, surum: number, o: Pick<Onay, 'id' | 'sonuc' | 'notlar'>, metin: string): TalepKaydetYazimi => talepKaydetGovdesi.parse({
  ...t, surum, durum: o.sonuc === 'ret' ? 'degerlendirme' : t.durum,
  onaylar: [...t.onaylar, { ...o, zaman: '', kisiId: null, kisiAdi: null, dortGozsuz: false }],
  hareketler: [...t.hareketler, { id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: metin.slice(0, 1000) }],
});

// Onaylayan kalemlerin bir kısmını onaylar; kalanlar numaranın ekiyle, seçimleri ve retin notuyla satın almaya döner. Onay olağan kaydet
// yolundan geçer. Basamak ayırmadan ÖNCEKİ aile toplamına bakar: sınırı aşan kararı kalem çıkararak kimse onaylayamaz.
export async function kismiOnayVer(db: Db, k: Kullanici, id: string, g: KismiOnayYazimi, izYaz: FiyatIziYazici): Promise<ParcaliOnayaGonderCevabi> {
  const eski = await talepOku(db, id);
  if (eski === null) throw bulunamadi(ILETILER.talepYok);
  if (g.surum !== eski.surum) throw eskiSurum();
  const red = kismiOnayReddi(eski, g.donenKalemIdleri, await s.talepLogoyaGirdiMi(db, id));
  if (red !== null) throw gecersiz(red);
  const notlar = g.notlar.trim();
  await bolunenParcalariKilitle(db, id, true);
  await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, id, g.surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok });
  const kademeTutari = await kararTlToplami(db, id);
  const donen = new Set(g.donenKalemIdleri);
  const karar = eski.karar!;
  const kalanSecimler = kararTeklifIdleri({ ...karar, bolunme: karar.bolunme.filter((b) => !donen.has(b.kalemId)) });
  const { no } = await talebiAyir(db, k, eski, g.ayrilanTalepId, g.donenKalemIdleri, kalanSecimler, true);
  // Bütün kalemleri dönen tedarikçinin masrafı artık bu kararda değildir; ailenin öteki açık parçalarına geri yazılır.
  await bolunenMasrafiEsitle(db, k, id, await bolunenParcalariKilitle(db, id), kararTeklifIdleri(karar), kalanSecimler);
  const kaynak = (await talepOku(db, id))!;
  const onay = { id: randomUUID(), sonuc: 'onay' as const, notlar: '' };
  const onaylanan = await talepKaydet(db, k, id, onayGovdesi(kaynak, kaynak.surum, onay,
    `${kaynak.kalemler.length} kalem onaylandı; ${donen.size} kalem ${no} talebiyle satın almaya döndü. Neden: ${notlar}`), izYaz, undefined, undefined, undefined, { kademeTutari });
  await s.donenParcayaRetYaz(db, onay.id, g.ayrilanTalepId, notlar);
  await s.hareketEkle(db, g.ayrilanTalepId, randomUUID(), `Onaylanmadı, satın almaya döndü: ${notlar}`.slice(0, 1000), k.id);
  const ayrilan = (await talepOku(db, g.ayrilanTalepId))!;
  await bildirimGonder(db, {
    tur: 'satin-alma.talep-reddedildi', kayitNo: no, baslik: `Geri gönderilen talep: ${no}`, metin: `${ayrilan.baslik}. Karar satın almaya geri gönderildi.`,
    yol: taleplerimYolu(ayrilan.id), kaynakKimlik: `${ayrilan.id}:1`, kisiler: talepSahipleri(ayrilan), haric: k.id,
  });
  const secen = karar.kararVerenKisiId;
  if (secen !== null && !talepSahipleri(ayrilan).includes(secen)) {
    await oneriSonucunuBildir(db, k, ayrilan, { ne: 'tedarikçi seçimi', anahtar: 'secim', sonuc: 'ret', onerenKisiId: secen, neden: notlar });
  }
  return { kaynak: onaylanan, ayrilan: gorunen(k, ayrilan) };
}

// 4416 a: reddedilen talebi açan ya da talep eden düzeltip yeniden gönderir; gönderim yeni kayıttır, ret izi kalır.
export async function talebiOnayaGonder(db: Db, k: Kullanici, id: string, surum: number): Promise<TalepCikisi> {
  await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, id, surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok });
  const eski = (await talepOku(db, id))!;
  if (!talepSahibiMi(eski, k) && !k.islemler.includes(ISLEM.yaz)) throw yetkiYok(ILETILER.onayaGonderSahip);
  if (eski.durum !== 'talep_onayda' || talepOnayiHali(eski.talepOnaylari ?? []) !== 'ret') throw gecersiz(ILETILER.onayaGonderRetsiz);
  // 5124: onayı kaldırılmışken ayar kapatıldıysa onaylayacak adım yoktur; talep onay beklemeden kaldığı yere döner.
  if (onayiKaldirildi(eski.talepOnaylari ?? []) !== null && !(await sistemAyariOku(db, 'satin-alma.talep-onayi'))) {
    await satinAlmayaGecir(db, k, eski);
    await s.hareketEkle(db, id, randomUUID(), 'Talep onayı ayarı kapalı; talep onay beklemeden sürdürüldü', k.id);
    return gorunen(k, (await talepOku(db, id))!);
  }
  await onayaGonder(db, k, eski);
  await s.hareketEkle(db, id, randomUUID(), 'Talep yeniden onaya gönderildi', k.id);
  return gorunen(k, (await talepOku(db, id))!);
}

export async function siparisOnerisiKarari(db: Db, k: Kullanici, id: string, g: SiparisOnerisiKararYazimi, izYaz: FiyatIziYazici): Promise<TalepCikisi> {
  const eski = await talepOku(db, id);
  if (eski === null) throw bulunamadi(ILETILER.talepYok);
  const [o] = await s.siparisOnerileriOku(db, [id]);
  if (o === undefined) throw bulunamadi(SIPARIS_ILETILERI.oneriYok);
  if (o.tur === 'siparis-degistir') return degisiklikOnerisiKarari(db, k, eski, o, g, izYaz);
  const oneren = (await kisiAdlari(db, [o.onerenKisiId])).get(o.onerenKisiId) ?? `#${o.onerenKisiId}`;
  const kapat = (v: VekaletKarari | null) => bildirimKapat(db, { tur: 'satin-alma.talep-onay-bekliyor', kaynakKimlik: `${id}:siparis`, karar: gorevKarari(k, g.sonuc, v) });
  const vekaletli = !kendiYetkisi(k, ISLEM.onayla);
  if (g.sonuc === 'ret') {
    const v = vekaletli ? await vekaletleKarar(db, k, { kararVeren: o.onerenKisiId, talepEdenler: [], sonuc: 'ret', tutar: async () => null, denetim: false }) : null;
    await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, id, g.surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok });
    await s.siparisOnerisiSil(db, id);
    await s.hareketEkle(db, id, randomUUID(), `${SIPARIS_RET_ONEKI} (öneren ${oneren})${vekaletenEki(v)}${g.notlar === '' ? '' : `: ${g.notlar}`}`.slice(0, 1000), k.id);
    await kapat(v);
    await oneriSonucunuBildir(db, k, eski, { ne: 'sipariş önerisi', anahtar: 'siparis', sonuc: 'ret', onerenKisiId: o.onerenKisiId, neden: g.notlar });
    const sonra = (await talepOku(db, id))!;
    await siparisGoreviniEsitle(db, k, eski, sonra);
    return gorunen(k, sonra);
  }
  const talepEdenler = [eski.acanKisiId, ...(eski.talepEdenKisiId === null ? [] : [eski.talepEdenKisiId]), ...(await s.talepEdenGecmisi(db, id))];
  const sonuc = vekaletli ? 'normal' : dortGozSonucu(k.id, o.onerenKisiId, await sistemAyariOku(db, 'satin-alma.dort-goz'), talepEdenler, 'onay');
  if (sonuc === 'red') throw yetkiYok(ILETILER.dortGoz);
  if (sonuc === 'talepEdenRed') throw yetkiYok(ILETILER.dortGozTalepEden);
  const oneriGovdesi = siparisOnerisiGovdesi(o.govde);
  const kdvler = oneriGovdesi.siparisler.map((x) => ({ teklifId: x.teklifId, siparisTarihi: x.siparisTarihi, kdvOrani: x.kdvOrani }));
  await siparisKdvleriniDenetle(db, kdvler);
  const { duzen, onayliTutar, yeniTutar } = await siparisDuzeniHazirla(db, eski, oneriGovdesi);
  const kayitsizRed = kayitsizFirmaReddi(eski, { ...eski, ...duzen.yazim }, false);
  if (kayitsizRed !== null) throw gecersiz(kayitsizRed);
  const oneriKosulu = oneriKosulOncesi(o.govde);
  if (oneriKosulu !== null && oneriKosuluEskiMi(oneriKosulu, duzen.kosulOncesi)) throw gecersiz(SIPARIS_ILETILERI.oneriKosulDegisti);
  if (o.yeniTutar !== null && (yeniTutar === null || yeniTutar > Number(o.yeniTutar) + 0.005)) throw gecersiz(SIPARIS_ILETILERI.oneriTutarDegisti);
  const vekaletSecimi = (asanlar: readonly ButceSinirSatiri[]) =>
    vekaletleKarar(db, k, { kararVeren: o.onerenKisiId, talepEdenler, sonuc: 'onay', tutar: async () => yeniTutar, denetim: true, asanlar });
  let v = vekaletli ? await vekaletSecimi([]) : null;
  if (!vekaletli && await sistemAyariOku(db, 'satin-alma.onay-kademesi')) {
    const kademe = onayKademesiReddi(true, 'onay', yeniTutar, await s.onayLimitleri(db), await kisininRolleri(db, k.id), k.id);
    if (kademe !== null) throw yetkiYok(kademe);
  }
  await s.siparisOnerisiSil(db, id);
  const metin = siparisHareketi({ bolunenler: duzen.bolunenler, kosul: duzen.kosulDegisiklikleri, onay: { oneren, onayliTutar: tutarMetni(onayliTutar), yeniTutar: tutarMetni(yeniTutar) } });
  await siparisiUygula(db, k, eski, duzen, g.surum, izYaz, metin, kdvler, { liste: tedarikciGerekceleri(oneriGovdesi.siparisler, o.onerenKisiId, o.zaman), oneriden: true },
    async (sinir) => (vekaletli || await asimiVekaletleMi(db, k, sinir.asanlar) ? (v = await vekaletSecimi(sinir.asanlar)) : kendiButceKarari(db, k)(sinir)));
  await s.onayEkle(db, id, { id: randomUUID(), sonuc: 'onay', notlar: `Sipariş onayı${g.notlar === '' ? '' : `: ${g.notlar}`}`.slice(0, 2000) }, k.id,
    v === null ? sonuc === 'dortGozsuz' : v.dortGozsuz, v?.vekaletId ?? null);
  await kapat(v);
  await oneriSonucunuBildir(db, k, eski, { ne: 'sipariş önerisi', anahtar: 'siparis', sonuc: 'onay', onerenKisiId: o.onerenKisiId, neden: null });
  return gorunen(k, (await talepOku(db, id))!);
}

// Kart #1310, 959 b: malzemeyi tedarikçi mi getirir, biz mi alırız. Siparişten önce de sonra da değişebilir; sevkiyattaki alım kaleminin
// taşıması aynı kayıttır (son yazan kalır).
export async function teslimYontemiDegistir(db: Db, k: Kullanici, id: string, g: TeslimYontemiYazimi): Promise<TalepCikisi> {
  const once = await talepOku(db, id);
  if (once !== null) birlesmisiReddet(once);
  await surumluGuncelle({ guncelle: () => s.teslimYontemiYaz(db, id, g.teslimYontemi, g.surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok });
  await alimlariBildir(db, k, id);
  return gorunen(k, (await talepOku(db, id))!);
}
// 3256-1: kayıt talebin plana giden gelişini (açık siparişin günü ya da kalanı) değiştirdiyse plan canlı planı "eskidi" işaretler.
// 3349: talebin fason iş emirlerinin firma tarihi (planın dönüş günü) de karşılaştırılır; kalem silinmiş olabileceği için iş emirleri önce
// ve sonra okunanların birleşimidir.
interface GelisOncesi { gelisler: s.TalepGelisiOkuma[]; isEmirleri: number[]; fason: Map<number, FasonSiparisTarihi> }
async function fasonTarihleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, FasonSiparisTarihi>> {
  if (isEmriIdleri.length === 0) return new Map();
  return fasonSiparisTarihiSec((await s.emirTedarikDurumlariOku(db, [], isEmriIdleri)).flatMap((x) => {
    const asama = tedarikAsamasi(x);
    return asama === null ? [] : [{ isEmriId: x.isEmriId, asama, termin: asama === 'siparis' ? x.beklenenTeslim : null, siparisNo: null }];
  }));
}
async function gelisOncesi(db: Db, id: string): Promise<GelisOncesi> {
  const isEmirleri = await s.talepIsEmirleriOku(db, id);
  return { gelisler: await s.talepGelisleriOku(db, id), isEmirleri, fason: await fasonTarihleri(db, isEmirleri) };
}
async function gelisFarkiniBildir(db: Db, id: string, once: GelisOncesi): Promise<void> {
  const isEmirleri = [...new Set([...once.isEmirleri, ...(await s.talepIsEmirleriOku(db, id))])];
  const onceki = new Map([...once.fason].filter(([k]) => isEmirleri.includes(k)));
  await terminBildir(db, {
    malzemeNolar: degisenMalzemeler(once.gelisler, await s.talepGelisleriOku(db, id)),
    isEmriIdler: degisenFasonIsEmirleri(onceki, await fasonTarihleri(db, isEmirleri)),
  });
}
async function alimlariBildir(db: Db, k: Kullanici, id: string): Promise<void> {
  const t = (await talepOku(db, id))!;
  await alimBildir(db, { talepId: id, talepNo: t.no, alimlar: talebinAlimlari(t), kisiId: k.id });
}

// 4217 D2b (Risk 10): Logo'ya grupla gitmiş siparişin kapatması ve bekletmesi grup düzeyindedir (henüz yok); talep kilitliyken reddedilir.
async function logodakiGrupUyesiReddi(db: Db, talepId: string, teklifId: string): Promise<void> {
  const u = await s.siparisinLogodakiGrubu(db, talepId, teklifId);
  if (u !== null) throw gecersiz(SIPARIS_GRUBU_ILETILERI.uyeLogoda(u.no, u.grupNo));
}
// "Kalanı kapat" (#205 S2 b): talep önce kilitlenir (teslimle sıraya girer); kapatma Logo kuyruğuna girer, gerekçe harekete yazılır.
export async function siparisKapat(db: Db, k: Kullanici, id: string, g: SiparisKapatYazimi): Promise<TalepCikisi> {
  await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, id, g.surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok });
  const eski = (await talepOku(db, id))!;
  await logodakiGrupUyesiReddi(db, id, g.teklifId);
  const red = logodanAlinanSiparisReddi(eski, g.teklifId) ?? siparisKapatmaReddi(eski, g.teklifId);
  if (red !== null) throw gecersiz(red);
  const gelislerOnce = await gelisOncesi(db, id);
  const bekleyenler = bekleyenSiparisler(eski);
  if (!(await s.siparisiKapatmayaIsaretle(db, id, g.teklifId))) throw gecersiz(ILETILER.kapatmaVar);
  await gelisFarkiniBildir(db, id, gelislerOnce);
  const sip = eski.karar!.siparisler.find((x) => x.teklifId === g.teklifId)!;
  await s.hareketEkle(db, id, randomUUID(), `Sipariş ${sip.no ?? sip.siparisNo} kalanı kapatıldı: ${g.gerekce}`, k.id);
  // 2472: plan aynı işlemde gerçekleşen teslim değerine iner; notlar tutar taşır, yazarı kapatan kişidir (talep eden görmez).
  await otomatikPlanlariYenile(db, k, id, 'gerçekleşen teslim değerine göre');
  await kapanisPlanNotlari(db, k, id, g.teklifId);
  const sonra = (await talepOku(db, id))!;
  await degerlendirmeGorevleriniEsitle(db, sonra, bekleyenler);
  return gorunen(k, sonra);
}
// 4509: siparişin değerlendirmesi. Sipariş yalnız kendi kimliğiyle gelir; talep görünürlüğü talep okumasıyla aynı (talep eden kararı görmez).
async function degerlendirilecekSiparis(db: Db, siparisId: number, kilitle: boolean) {
  const h = await s.siparisDegerlendirmeHedefi(db, siparisId, kilitle);
  if (h === null) throw bulunamadi(DEGERLENDIRME_ILETILERI.yok);
  const t = (await talepOku(db, h.talepId))!;
  const sip = t.karar?.siparisler.find((x) => x.id === siparisId);
  if (sip === undefined) throw bulunamadi(DEGERLENDIRME_ILETILERI.yok);
  return { h, t, sip };
}
export async function siparisDegerlendirmesiOku(db: Db, k: Kullanici, siparisId: number): Promise<SiparisDegerlendirmesi> {
  const { t, sip } = await degerlendirilecekSiparis(db, siparisId, false);
  const g = gorunen(k, t).karar?.siparisler.find((x) => x.id === siparisId);
  if (g?.degerlendirme === undefined) throw bulunamadi(DEGERLENDIRME_ILETILERI.yok);
  return sip.degerlendirme!;
}
// Puan sunucuda hesaplanır; eski ve yeni puan talep geçmişine yazılır.
export async function siparisDegerlendir(db: Db, k: Kullanici, siparisId: number, g: SiparisDegerlendirYazimi): Promise<{ puan: number; surum: number }> {
  const { h, sip } = await degerlendirilecekSiparis(db, siparisId, true);
  if (h.talepDurumu === 'iptal' || h.logoIptalDurumu !== null) throw gecersiz(DEGERLENDIRME_ILETILERI.iptal);
  if (sip.satirlar.every((r) => r.teslimAlinan === null)) throw gecersiz(DEGERLENDIRME_ILETILERI.teslimYok);
  const red = degerlendirmeReddi(g.olcutler, g.notlar);
  if (red !== null) throw gecersiz(red);
  const eski = sip.degerlendirme?.kayit ?? null;
  if ((eski === null) !== (g.surum === null) || (eski !== null && eski.surum !== g.surum)) throw eskiSurum();
  const puan = siparisPuani(g.olcutler);
  const yazilan = await s.siparisDegerlendirmesiYaz(db, { siparisId, ...g.olcutler, puan, notlar: g.notlar.trim(), kisiId: k.id, surum: g.surum });
  if (yazilan === null) throw eskiSurum();
  const ad = sip.no ?? sip.siparisNo;
  await bildirimKapat(db, { tur: DEGERLENDIRME_GOREVI, kaynakKimlik: String(siparisId) });
  await s.hareketEkle(db, h.talepId, randomUUID(), eski === null ? `Sipariş ${ad} değerlendirildi: puan ${puan}` : `Sipariş ${ad} değerlendirmesi düzeltildi: puan ${eski.puan} -> ${puan}`, k.id);
  return { puan, surum: yazilan.surum };
}
// 4509 (madde 9): değerlendirme görevi. İşlem öncesi ve sonrası durum karşılaştırılır: yeni bekleyen sipariş görev açar (bir kez;
// okunan görev her teslimde yeniden açılmaz), artık beklemeyen kapanır. Alıcı kararı veren satın almacı; türü almıyorsa satın-alma.yaz taşıyanlar.
const DEGERLENDIRME_GOREVI = 'satin-alma.siparis-degerlendirme-bekliyor' as const;
const bekleyenSiparisler = (t: Talep | null): Set<number> =>
  new Set((t?.karar?.siparisler ?? []).filter((x) => x.degerlendirme?.bekliyor === true).map((x) => x.id!));
async function degerlendirmeBekleyenleri(db: Db, talepId: string): Promise<Set<number>> {
  return bekleyenSiparisler(await talepOku(db, talepId));
}
async function degerlendirmeGorevleriniEsitle(db: Db, talep: string | Talep, once: ReadonlySet<number>): Promise<void> {
  const t = typeof talep === 'string' ? (await talepOku(db, talep))! : talep;
  await emirIptalHaberiniEsitle(db, t);
  for (const x of t.karar?.siparisler ?? []) {
    const id = x.id!;
    const simdi = x.degerlendirme?.bekliyor === true;
    if (!simdi && once.has(id)) await bildirimKapat(db, { tur: DEGERLENDIRME_GOREVI, kaynakKimlik: String(id) });
    if (!simdi || once.has(id)) continue;
    const olay = { tur: DEGERLENDIRME_GOREVI, kayitNo: x.no ?? x.siparisNo, baslik: `${x.no ?? x.siparisNo}: sipariş değerlendirme bekliyor`, yol: '/satin-alma/siparisler' as const, kaynakKimlik: String(id) };
    const veren = t.karar!.kararVerenKisiId;
    if (veren === null || (await bildirimGonder(db, { ...olay, yalnizKisiler: true, kisiler: [veren] })) === 0) await bildirimGonder(db, olay);
  }
}

// Tedarikçi değerlendirme sayfası (4513) ve teklif ekranı için: son ANLIK_PUAN_AYI aydaki sipariş puanlarının ham ortalaması; yoksa null.
export async function siparisAnlikPuanlari(db: Db, firmaIdler: readonly number[], bugun: string, ay: number = ANLIK_PUAN_AYI): Promise<Map<number, { puan: number; siparisSayisi: number } | null>> {
  const kayitlar = await s.anlikPuanKayitlari(db, firmaIdler, donemBasi(bugun, ay));
  return new Map(firmaIdler.map((f) => [f, anlikPuan(kayitlar.filter((x) => x.firmaId === f), bugun, ay)]));
}

// 2966-1 b, 2972-2 a: yalnız Logo'daki durum değişir, CORE'da sipariş sürer (düzenleme, mal kabul). İstek kuyruğa girer; Logo'ya ancak
// iki anahtar açıkken gider. Talep kilitlenir (kapatma ve iptalle aynı sıraya girer).
export async function siparisLogoBeklet(db: Db, k: Kullanici, id: string, g: SiparisLogoBekletYazimi): Promise<TalepCikisi> {
  await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, id, g.surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok });
  const eski = (await talepOku(db, id))!;
  await logodakiGrupUyesiReddi(db, id, g.teklifId);
  const red = logodanAlinanSiparisReddi(eski, g.teklifId) ?? siparisBekletmeReddi(eski, g.teklifId, g.istek);
  if (red !== null) throw gecersiz(red);
  if (!(await s.siparisiBekletmeyeIsaretle(db, id, g.teklifId, g.istek))) throw gecersiz(ILETILER.bekletmeSirada);
  const sip = eski.karar!.siparisler.find((x) => x.teklifId === g.teklifId)!;
  await s.hareketEkle(db, id, randomUUID(), `Sipariş ${sip.no ?? sip.siparisNo}: ${g.istek === 'beklet' ? "Logo'da bekletme" : "Logo'da serbest bırakma"} istendi.`, k.id);
  return gorunen(k, (await talepOku(db, id))!);
}
// 2472: avans gerçekleşen değeri aşarsa (M2: KDV dahil, sipariş dövizinde) ve değişmeyen (elle ya da faturalı) plan gerçekleşen değerden
// farklıysa talebin geçmişine not düşer. Alacak kaydı finansındır; burada yazılmaz.
async function kapanisPlanNotlari(db: Db, k: Kullanici, talepId: string, teklifId: string): Promise<void> {
  const talep = (await talepOku(db, talepId))!;
  const sip = talep.karar?.siparisler.find((x) => x.teklifId === teklifId);
  const kosul = (await s.siparisOdemeKosullari(db, talepId)).find((x) => x.teklifId === teklifId);
  if (sip === undefined || kosul === undefined) return;
  const kdv = (await siparisKdvleri(db, talepId)).get(teklifId)?.oran ?? null;
  const paraBirimi = talep.teklifler.find((q) => q.id === teklifId)?.paraBirimi ?? 'TRY';
  const otomatik = await siparisOtomatikPlaniVarMi(db, { talepId, teklifId });
  const plan = (await siparisPlanlari(db, [{ talepId, teklifId }])).get(`${talepId}:${teklifId}`)?.satirlar ?? [];
  const asim = avansAlacagiTutari(kosul, kdv, otomatik, plan);
  const alacak = await avansAlacaginiYaz(db, k, talep, teklifId, asim);
  if (asim !== null) {
    const nasil = otomatik ? 'plandaki avans gerçekleşen değere indirildi, ' : '';
    const kayit = alacak === 'acildi' || alacak === 'guncellendi' ? ' (finansta teyit bekliyor)' : '';
    await s.hareketEkle(db, talepId, randomUUID(), `Sipariş ${siparisNumarasi(sip)}: avans gerçekleşen teslim değerini ${sade(asim)} ${paraBirimi} aşıyor; ${nasil}avans ödendiyse fark tedarikçiden alacaktır${kayit}.`, k.id);
  }
  if (otomatik) return;
  const fark = planGerceklesenFarki(kosul, kdv, plan.map((x) => x.tutar));
  if (fark !== null) {
    await s.hareketEkle(db, talepId, randomUUID(), `Sipariş ${siparisNumarasi(sip)}: ödeme planı gerçekleşen teslim değerinden ${sade(fark)} ${paraBirimi} farklı; planı gözden geçirin.`, k.id);
  }
}

const ALACAKLI_SIPARIS_SILINMEZ = 'Bu siparişin tedarikçi alacağı var; önce finansta alacağı kapatın ya da düşürün.';
// 2540 (Maliyet C1): aşan avans KDV dahil, sipariş dövizinde. Otomatik planda siparişin avansı, elle ya da faturalı planda planın avans
// satırları gerçekleşen değerle karşılaştırılır; aşım yoksa null.
function avansAlacagiTutari(kosul: s.SiparisOdemeKosulu, kdv: string | null, otomatik: boolean, plan: readonly { tur: string; tutar: string }[]): string | null {
  if (!kosul.kapali) return null;
  if (otomatik || plan.length === 0) return avansAsimi(kosul, kdv);
  const fark = planGerceklesenFarki(kosul, kdv, plan.filter((x) => x.tur === 'avans').map((x) => x.tutar));
  return fark !== null && ondalikKiyas(fark, '0') > 0 ? fark : null;
}
// Güvenlik K3: tedarikçi alacağını yalnız kapatma ve kapalı siparişin teslim düzeltmesi yazar; tutar burada hesaplanır.
// Açılmış (teyit edilmiş) ya da kapanmış alacak değişmez; fark geçmişe not düşer.
async function avansAlacaginiYaz(db: Db, k: Kullanici, talep: Talep, teklifId: string, tutar: string | null): Promise<AvansAlacagiSonucu> {
  const hedef = odemePlaniHedefi(talep, teklifId);
  const sip = talep.karar?.siparisler.find((x) => x.teklifId === teklifId);
  if ('red' in hedef || sip === undefined) return 'yok';
  const sonuc = await siparisAvansAlacagiYaz(db, k.id, { siparis: { talepId: talep.id, teklifId }, siparisNo: siparisNumarasi(sip), firmaId: hedef.firmaId, paraBirimi: hedef.paraBirimi, tutar });
  if (sonuc === 'korundu') {
    await s.hareketEkle(db, talep.id, randomUUID(), `Sipariş ${siparisNumarasi(sip)}: avans aşımı ${tutar === null ? 'kalmadı' : `${sade(tutar)} ${hedef.paraBirimi} oldu`}; finanstaki alacak kaydı değişmedi, gözden geçirin.`, k.id);
  }
  return sonuc;
}
// Kapalı siparişte teslim geri alınınca ya da düzeltilince alacak gerçekleşen değere göre yenilenir (kapatmadaki tanımla aynı).
async function kapaliAlacaklariYenile(db: Db, k: Kullanici, talepId: string): Promise<void> {
  const kosullar = (await s.siparisOdemeKosullari(db, talepId)).filter((x) => x.kapali);
  if (kosullar.length === 0) return;
  const talep = (await talepOku(db, talepId))!;
  const kdvler = await siparisKdvleri(db, talepId);
  for (const kosul of kosullar) {
    const otomatik = await siparisOtomatikPlaniVarMi(db, { talepId, teklifId: kosul.teklifId });
    const plan = (await siparisPlanlari(db, [{ talepId, teklifId: kosul.teklifId }])).get(`${talepId}:${kosul.teklifId}`)?.satirlar ?? [];
    await avansAlacaginiYaz(db, k, talep, kosul.teklifId, avansAlacagiTutari(kosul, kdvler.get(kosul.teklifId)?.oran ?? null, otomatik, plan));
  }
}

// D6 b: siparişin tedarikçisinin alış faturaları; bu siparişe ve başka siparişe bağlı olanlar işaretli. Tutar gelmez (FNS-48).
async function siparisFirmasi(db: Db, talepId: string, teklifId: string): Promise<{ firmaId: number; talep: Talep }> {
  const talep = await talepOku(db, talepId);
  if (talep === null) throw bulunamadi(ILETILER.talepYok);
  const f = siparisFaturaFirmasi(talep, teklifId);
  if ('red' in f) throw gecersiz(f.red);
  return { firmaId: f.firmaId, talep };
}
async function faturaListesi(db: Db, firmaId: number, talepId: string, teklifId: string): Promise<SiparisFaturalariCevabi> {
  return {
    faturalar: (await alisBelgeleri(db, firmaId)).map((b) => {
      const bagli = b.satinAlmaSiparisi?.talepId === talepId && b.satinAlmaSiparisi.teklifId === teklifId;
      return { id: b.id, belgeNo: b.belgeNo, belgeTarihi: b.belgeTarihi, aciklama: b.aciklama, bagli, baskaSipariste: b.satinAlmaSiparisi !== null && !bagli };
    }),

    uyarilar: [],
  };
}
export async function siparisFaturalari(db: Db, talepId: string, teklifId: string): Promise<SiparisFaturalariCevabi> {
  const { firmaId } = await siparisFirmasi(db, talepId, teklifId);
  return faturaListesi(db, firmaId, talepId, teklifId);
}
// Bağı finansın komutu yazar; satın alma siparişin tedarikçisini verir, başka siparişe bağlı faturayı üstüne yazdırmaz.
// Bağlama ve kaldırma talebin geçmişine yazılır.
export async function siparisFaturasiYaz(db: Db, k: Kullanici, talepId: string, g: SiparisFaturasiYazimi): Promise<SiparisFaturalariCevabi> {
  const { firmaId, talep } = await siparisFirmasi(db, talepId, g.teklifId);
  await s.faturaBagKilidi(db, g.belgeId);
  const mevcut = (await faturaListesi(db, firmaId, talepId, g.teklifId)).faturalar.find((f) => f.id === g.belgeId);
  if (g.bagla && mevcut?.baskaSipariste) throw gecersiz(ILETILER.faturaBaskaSipariste);
  if (!g.bagla && !mevcut?.bagli) throw gecersiz(ILETILER.faturaBagliDegil);
  if (g.bagla && mevcut?.bagli) return faturaListesi(db, firmaId, talepId, g.teklifId);
  await belgeSiparisBagla(db, k.id, { belgeId: g.belgeId, siparisFirmaId: firmaId, siparis: g.bagla ? { talepId, teklifId: g.teklifId } : null });
  const ad = mevcut?.belgeNo ?? `#${g.belgeId}`;
  const teklif = talep.teklifler.find((x) => x.id === g.teklifId);
  const tedarikci = teklif?.tedarikciAdi ?? '';
  const uyarilar = g.bagla ? await faturaUyarilari(db, talep, g.teklifId, g.belgeId, firmaId) : [];
  // Uyarı geçmişe de yazılır: toast kaybolur, eşleşme farkı sonradan da görülmelidir.
  await s.hareketEkle(db, talepId, randomUUID(), `${g.bagla ? 'Fatura bağlandı' : 'Fatura bağı kaldırıldı'}: ${ad}${tedarikci ? ` (${tedarikci})` : ''}${uyarilar.length > 0 ? `. ${uyarilar.join(' ')}` : ''}`, k.id);
  return { ...(await faturaListesi(db, firmaId, talepId, g.teklifId)), uyarilar };
}
async function faturaUyarilari(db: Db, talep: Talep, teklifId: string, belgeId: number, firmaId: number): Promise<string[]> {
  const sip = talep.karar?.siparisler.find((x) => x.teklifId === teklifId);
  const kosul = (await s.siparisOdemeKosullari(db, talep.id)).find((x) => x.teklifId === teklifId);
  // 2480: kalanı kapatılmış siparişin faturası gerçekleşen teslim değeriyle karşılaştırılır (KDV hariç, ödeme planıyla aynı tanım).
  const toplam = kosul === undefined ? null : gerceklesenKosul(kosul).toplam;
  const paraBirimi = talep.teklifler.find((x) => x.id === teklifId)?.paraBirimi ?? '';
  return faturaEslesmeUyarilari({ toplam, paraBirimi, satirlar: sip?.satirlar ?? [], kapali: kosul?.kapali ?? false }, await alisBelgesiEslesmeTutari(db, belgeId, firmaId));
}

// Kart #1124: siparişin ödeme planı ve takip satırları. Plan finanstadır (beklenen ödeme); fatura finansta girilir, siparişe bağlanır.
// 2132-7: siparişin KDV oranı elle seçilen, yoksa sipariş günündeki (yoksa bugünkü) genel orandır; seçenekler o günün geçerli oranlarıdır.
async function siparisKdvleri(db: Db, talepId: string): Promise<Map<string, { oran: string | null; elle: boolean; secenekler: string[] }>> {
  const bugun = tesisGunu(new Date());
  const sonuc = new Map<string, { oran: string | null; elle: boolean; secenekler: string[] }>();
  for (const k of await s.siparisOdemeKosullari(db, talepId)) {
    const g = await kdvSecenekleri(db, k.siparisTarihi ?? bugun);
    sonuc.set(k.teklifId, { oran: sade(k.kdvOrani ?? g.genel), elle: k.kdvOrani !== null, secenekler: g.oranlar.map((x) => sade(x)) });
  }
  return sonuc;
}
async function takipKur(db: Db, talep: Talep, fiyatli = true): Promise<SiparisTakibiCevabi> {
  const siparisler = talep.karar?.siparisler ?? [];
  const planlar = await siparisPlanlari(db, siparisler.map((x) => ({ talepId: talep.id, teklifId: x.teklifId })));
  const kdvler = await siparisKdvleri(db, talep.id);
  const fasonlar = await siparisFasonlari(db, talep.id);
  return {
    siparisler: siparisler.map((x) => {
      const p = planlar.get(`${talep.id}:${x.teklifId}`) ?? { satirlar: [], faturalar: [] };
      const kdv = kdvler.get(x.teklifId) ?? { oran: null, elle: false, secenekler: [] };
      return {
        teklifId: x.teklifId, satirIdleri: x.satirlar.map((r) => r.id), paraBirimi: talep.teklifler.find((q) => q.id === x.teklifId)?.paraBirimi ?? 'TRY',
        kdvOrani: kdv.oran, kdvElle: kdv.elle, kdvSecenekleri: kdv.secenekler,
        odemePlani: fiyatli ? p.satirlar.map((r) => ({ ...r, tutar: sade(r.tutar) })) : [],
        faturalar: p.faturalar.map(({ belgeNo, belgeTarihi, vade }) => ({ belgeNo, belgeTarihi, vade })),
        fason: fasonlar.get(x.teklifId) ?? null,
      };
    }),
  };
}
export async function siparisTakibi(db: Db, talepId: string, islemler: readonly string[]): Promise<SiparisTakibiCevabi> {
  const talep = await talepOku(db, talepId);
  if (talep === null) throw bulunamadi(ILETILER.talepYok);
  return takipKur(db, talep, fiyatGorurMu(islemler));
}
// 1094 b: teklif karşılaştırmasının sunucudaki hesabı (hesap-kurallar.ts). Onaydaki ya da siparişteki kararın sabit kuru ve faizi
// kullanılır; değilse finansın bugünkü kuru (yoksa teklifin kendi günündeki kuru) ve faizi. Tedarikçi başarımı D1'de yalnız
// satın almanın 1-5 puanıdır; zamanında teslim ve kalite oranı ayrı işte gelir.
const para = (x: number | null): string | null => (x === null || !Number.isFinite(x) ? null : x.toFixed(2));
const ondalik = (x: number): string => sade(x.toFixed(6));
// 2397 b: onay basamağı yazılmış kararın TL tutarından (değerlendirmeyle aynı hesap, kilitliyse sabit kur); kur eksikse boş.
/** Kararsız parçanın alt sınırı: her kalemin teklifler arasındaki en düşük TL tutarı (vade etkisi dahil); fiyatsız kalem sayılmaz. */
function enDusukKalemToplami(d: DegerlendirmeCevabi): number {
  const enAz = new Map<string, number>();
  for (const q of d.teklifler) {
    if (q.disarida) continue;
    for (const r of q.satirlar) {
      if (r.bugunkuDegerTl === null) continue;
      const v = Number(r.bugunkuDegerTl);
      if (!enAz.has(r.kalemId) || v < enAz.get(r.kalemId)!) enAz.set(r.kalemId, v);
    }
  }
  return [...enAz.values()].reduce((a, v) => a + v, 0);
}
// Parçaların kararı aynı anda değişirse ikisi de masrafı ötekinde sanmasın: aile tek sıradan geçer (kilit talep satırından önce alınır).
// `ayirma`: ilk ayırmada aile henüz yoktur, talebin kendisi köktür; aynı kökten iki ayırma aynı eki almasın.
async function bolunenParcalariKilitle(db: Db, id: string, ayirma = false): Promise<string[]> {
  const kok = (await s.ayrilmaAilesi(db, id))[0]?.id ?? (ayirma ? id : undefined);
  if (kok === undefined) return [];
  await islemKilidiAl(db, `satin-alma-bolunen:${kok}`);
  return (await s.ayrilmaAilesi(db, id)).map((x) => x.id);
}
async function bolunenMasrafiEsitle(db: Db, k: Kullanici, id: string, parcalar: readonly string[], once: readonly string[], sonra: readonly string[], iptaldenDondu = false): Promise<void> {
  if (parcalar.length === 0) return;
  const giren = sonra.filter((x) => !once.includes(x)), cikti = iptaldenDondu || once.some((x) => !sonra.includes(x));
  const sonuclar = kopyaGruplari(await s.bolunenMasraflar(db, parcalar)).map((g) => masrafiEsitle(id, g, giren, cikti));
  const yazimlar = sonuclar.flatMap((x) => x.yazimlar);
  for (const m of yazimlar) await s.bolunenMasrafiYaz(db, m);
  for (const t of new Set(yazimlar.map((m) => m.talepId))) if (t !== id) await s.talepSurumunuYurut(db, t);
  const yazilan = new Set<string>();
  for (const h of sonuclar.flatMap((x) => x.hareketler)) {
    if (yazilan.has(`${h.talepId} ${h.metin}`)) continue;
    yazilan.add(`${h.talepId} ${h.metin}`);
    await s.hareketEkle(db, h.talepId, randomUUID(), h.metin, k.id);
  }
}
async function kararTlToplami(db: Db, talepId: string): Promise<number | null> {
  const k = (await degerlendirme(db, talepId)).karar;
  if (k === null) return null;
  // 3590 (S5, N1 b): ayrılan parçalar onay basamağını aşamaz; basamak ailenin iptal olmayan parçalarının toplamından. Kararı olmayan
  // parça kalemlerinin en düşük teklif tutarıyla sayılır: toplam eşiği aşacaksa ilk parçadan itibaren üst basamak istenir.
  let toplam = Number(k.tlToplam);
  for (const u of await s.ayrilmaAilesi(db, talepId)) {
    if (u.id === talepId || u.durum === 'iptal') continue;
    const d = await degerlendirme(db, u.id);
    if (d.karar !== null) toplam += Number(d.karar.tlToplam);
    else toplam += enDusukKalemToplami(d);
  }
  return toplam;
}
// Kararın kuru: kilitli durumda (sipariş verilmiş) kararın sabit kuru (1096 a, 2454 T1), değilse finansın güncel kuru; ikisi de yoksa teklifin kuru.
function kararKurlari(t: Talep, ayar: Ayarlar): { sabit: NonNullable<Talep['karar']>['sabitKurlar'] | null;
  kur: (q: { paraBirimi: string; kur: string | null }) => number | null; aylikFaizi: (pb: string) => number | null } {
  const sabit = t.karar !== null && kilitliDurum(t.durum) && t.karar.sabitKurlar.length > 0 ? t.karar.sabitKurlar : null;
  const guncel = new Map<string, Ayarlar['kurlar'][number]>(ayar.kurlar.map((k) => [k.paraBirimi, k]));
  const kur = (q: { paraBirimi: string; kur: string | null }): number | null => {
    const d = sabit !== null ? sabit.find((x) => x.paraBirimi === q.paraBirimi)?.kur ?? null : guncel.get(q.paraBirimi)?.kur ?? null;
    const n = Number(d ?? q.kur);
    return (d ?? q.kur) !== null && n > 0 ? n : null;
  };
  const aylikFaizi = (pb: string): number | null => {
    const d = sabit !== null ? sabit.find((x) => x.paraBirimi === pb)?.aylikFaizYuzdesi ?? null : guncel.get(pb)?.aylikFaizYuzdesi ?? null;
    return d === null ? null : Number(d);
  };
  return { sabit, kur, aylikFaizi };
}

// 2454: talebin bütçe satırları (kalem başına birim, yıl, TL). Kararsız talepte boş.
function talepButceSatirlari(t: Talep, ayar: Ayarlar, bugun: string): ButceSatiri[] {
  if (t.karar === null) return [];
  // T1: sipariş verilmiş talepte kur sabittir: kararın sabit kuru, yoksa teklifin kendi gününün kuru (SA3 a); finansın bugünkü kuru
  // yalnız ikisi de yoksa. Kullanım bugünkü kurla oynamaz.
  const { sabit, kur: guncelKur, aylikFaizi } = kararKurlari(t, ayar);
  const kur = (q: { paraBirimi: string; kur: string | null }): number | null => {
    if (q.paraBirimi === 'TRY') return 1;
    const d = sabit?.find((x) => x.paraBirimi === q.paraBirimi)?.kur ?? q.kur;
    return d !== null && Number(d) > 0 ? Number(d) : guncelKur(q);
  };
  const hesaplar = t.teklifler.map((q) => teklifHesabi(q, t.kalemler, { kur, aylikFaiz: aylikFaizi }));
  const kaynakBirimi = new Map((t.kaynaklar ?? []).flatMap((k) => k.kalemIdleri.map((id) => [id, k.birim] as const)));
  return butceSatirlari({
    harcamalar: kalemHarcamalari(t.karar, t.kalemler, hesaplar),
    kalemBirimi: (id) => kaynakBirimi.get(id) ?? t.birim,
    kararTarihi: t.karar.kararTarihi,
    siparisler: t.karar.siparisler.map((p) => ({ teklifId: p.teklifId, siparisTarihi: p.siparisTarihi, kapali: p.logo?.kapatmaDurumu != null, satirlar: p.satirlar })),
    bugun,
  });
}
async function yilinButceSatirlari(db: Db, yil: number, ayar: Ayarlar, haric: string | null): Promise<ButceSatiri[]> {
  const bugun = await s.bugun(db);
  const idler = (await s.butceTalepIdleri(db, yil)).filter((id) => id !== haric);
  const talepler = await talepleriKur(db, await s.talepSatirlariIdlerle(db, idler));
  return talepler.flatMap((t) => talepButceSatirlari(t, ayar, bugun));
}
// 2454: birim başına yılın bütçe kullanımı (siparişi verilmiş talepler; tam görenler).
export async function butceKullanimiOku(db: Db, yil: number): Promise<ButceKullanimiCevabi> {
  const ayar = await ayarlariKur(db);
  const b = await yilinBirimButceleri(db, yil, ayar.birimler, await departmanListesi(db));
  return { yil, kaynak: b.kaynak, sirketGeneli: b.sirketGeneli, birimsizDepartman: b.birimsizDepartman, birimler: butceKullanimi(await yilinButceSatirlari(db, yil, ayar, null), yil, b.birimler) };
}

// 4557: kararın seçtiği teklif(ler)in tedarikçi adı; kayıtsız (elle) tedarikçi teklifteki adıyla.
type FirmaliTeklif = { id: string; firmaId: number | null; tedarikciAdi: string };
const kararFirmalari = (db: Db, t: { teklifler: readonly FirmaliTeklif[]; karar: Parameters<typeof kararTeklifIdleri>[0] }): Promise<string[]> =>
  teklifFirmalari(db, t.teklifler, kararTeklifIdleri(t.karar));
async function teklifFirmalari(db: Db, hepsi: readonly FirmaliTeklif[], idler: readonly string[]): Promise<string[]> {
  const teklifler = idler.flatMap((id) => { const q = hepsi.find((x) => x.id === id); return q ? [q] : []; });
  const adlar = await firmaAdlari(db, teklifler.flatMap((q) => (q.firmaId === null ? [] : [q.firmaId])));
  return teklifler.map((q) => (q.firmaId === null ? (q.tedarikciAdi || 'Kayıtsız tedarikçi') : adlar.get(q.firmaId) ?? 'Tedarikçi'));
}
export async function degerlendirme(db: Db, talepId: string): Promise<DegerlendirmeCevabi> {
  const t = await talepOku(db, talepId);
  if (t === null) throw bulunamadi(ILETILER.talepYok);
  const ayar = await ayarlariKur(db);
  const { sabit, kur, aylikFaizi } = kararKurlari(t, ayar);
  const puanlar = new Map((await s.tedarikcileriOku(db, null)).map((x) => [x.firmaId, x.puan] as const));
  const siparisGunleri = (t.karar?.siparisler ?? []).flatMap((x) => (x.siparisTarihi === null ? [] : [x.siparisTarihi])).sort();
  const agirliklar = t.agirliklar ?? ayar.agirliklar;
  const ortam = {
    kur, aylikFaiz: aylikFaizi, agirliklar, ihtiyacTarihi: t.ihtiyacTarihi, bazTarih: siparisGunleri[0] ?? (await s.bugun(db)),
    tedarikciPuani: (firmaId: number | null) => tedarikciBasarimi(firmaId === null ? null : puanlar.get(firmaId) ?? null, null, null),
  };
  const esit = esitVadeOrtami(t.teklifler, ortam);
  // R2 (3574-1): siparişte açılan firmanın kaydı karşılaştırmaya ve öneriye girmez; kararın tutarına girer.
  const d = degerlendir(t.kalemler, t.teklifler.filter((q) => q.kaynak !== 'siparis'), esit);
  const tutar = t.karar === null ? null : kararTutari(t.karar, t.kalemler, t.teklifler.map((q) => teklifHesabi(q, t.kalemler, esit)));
  const kilitUyarisi = sabit === null || t.durum !== 'onayda' ? null
    : kurKilidiReddi(t.karar?.kurKilidi ?? null, sabit, new Map(ayar.kurlar.map((k) => [k.paraBirimi, k.kur] as const)), Date.now());
  return {
    kurKaynagi: sabit !== null ? 'sabit' : 'guncel', kurKilidi: t.karar?.kurKilidi ?? null, kilitUyarisi, agirliklar,
    teklifler: d.satirlar.map((x) => ({
      teklifId: x.hesap.teklifId, firmaId: x.firmaId, disarida: x.disarida, kur: x.hesap.kur === null ? null : ondalik(x.hesap.kur),
      toplam: para(x.hesap.toplam)!, tlToplam: para(x.hesap.tlToplam), bugunkuDeger: para(x.hesap.bugunkuDeger), vadeKazanci: para(x.hesap.vadeKazanci),
      vadeHesabaKatilmadi: x.hesap.vadeHesabaKatilmadi, kapsanan: x.hesap.kapsanan, tumKalemler: x.tumKalemler, termin: x.hesap.termin, gecikmeGun: x.gecikme,
      puan: Math.round(x.puan * 10) / 10,
      kriterPuani: {
        maliyet: Math.round(x.kriterPuani.maliyet * 10) / 10, termin: x.kriterPuani.termin === null ? null : Math.round(x.kriterPuani.termin * 10) / 10,
        tedarikci: x.kriterPuani.tedarikci === null ? null : Math.round(x.kriterPuani.tedarikci * 10) / 10, garanti: Math.round(x.kriterPuani.garanti * 10) / 10,
      },
      satirlar: x.hesap.satirlar.map((r) => ({ kalemId: r.kalemId, alinanMiktar: ondalik(r.alinanMiktar), tutar: para(r.tutar)!, bugunkuDegerTl: para(r.bugunkuDegerTl), termin: r.termin })),
    })),
    sira: d.sira, oneri: d.oneri,
    bolme: d.bolme === null ? null : {
      atama: d.bolme.plan.atama, bugunkuDeger: para(d.bolme.plan.toplam)!, tekTedarikci: para(d.bolme.tekToplam), kazanc: para(d.bolme.kazanc), onerilir: d.bolme.onerilir,
    },
    karar: tutar === null ? null : {
      tlToplam: para(tutar.tlToplam)!, bugunkuDeger: para(tutar.bugunkuDeger)!, basamak: gerekenBasamak(tutar.tlToplam, ayar.onayLimitleri),
      firmalar: await kararFirmalari(db, t),
    },
    butce: await talepButcesi(db, t, ayar),
  };
}
// 2454 onay kırılımı: talebin kalemlerinin birimleri; kullanılan, bu talep hariç kararın yılındaki kullanım; buAlim bu talebin o birime
// düşen tutarı (hesaplanamayan kalem girmez). VARSAYIM: yıl kararın tarihinden (yoksa bugün); bölünmüş siparişler de o yıla gösterilir.
// Onaylar ekranı: bekleyen kararların bütçedeki yeri ve bu kişinin aşımı onaylayıp onaylayamayacağı (kendi yetkisi ya da Genel Müdür'ün vekaleti).
export async function onayButcesi(db: Db, k: Kullanici): Promise<OnayButcesiCevabi> {
  return { asimiOnaylar: kendiYetkisi(k, BUTCE_ONAYI) || await butceVekiliMi(db, k), talepler: await bekleyenButceleri(db) };
}
async function talepButcesi(db: Db, t: Talep, ayar: Ayarlar): Promise<DegerlendirmeCevabi['butce']> {
  const bugun = await s.bugun(db);
  const satirlar = talepButceSatirlari(t, ayar, bugun);
  if (satirlar.length === 0) return [];
  const yil = Number((t.karar?.kararTarihi ?? bugun).slice(0, 4));
  const butceler = (await yilinBirimButceleri(db, yil, ayar.birimler, await departmanListesi(db))).birimler;
  const kullanim = new Map(butceKullanimi(await yilinButceSatirlari(db, yil, ayar, t.id), yil, butceler).map((b) => [b.birim, b]));
  const birimler = [...new Set(satirlar.map((x) => x.birim))];
  return birimler.map((birim) => {
    const b = kullanim.get(birim);
    const buAlim = satirlar.filter((x) => x.birim === birim && x.tl !== null).reduce((top, x) => top + x.tl!, 0);
    return { birim, butce: b?.butce ?? null,
      kullanilan: b?.kullanilan ?? '0.00', yil, buAlim: (Math.round(buAlim * 100) / 100).toFixed(2) };
  }).sort((a, b) => (a.birim === null ? 1 : b.birim === null ? -1 : a.birim.localeCompare(b.birim, 'tr')));
}
// 1105 a: yeni sipariş satırının kalemi kartlıysa kartın o anki ayrıntısı kopyalanır; kopya bir kez alınır, değişmez.
// 5637: kod ve ad da kopyalanır; Sipariş Emri onları basar. Alternatifle verilen satırda kopya alternatif karttır.
async function kartKopyalariniAl(db: Db, talepId: string): Promise<void> {
  const satirlar = await s.kopyasizSiparisSatirlari(db, talepId);
  if (satirlar.length === 0) return;
  const kartlar = await malzemeSatinAlmaAyrintilari(db, satirlar.map((x) => x.malzemeNo));
  const ozetler = await malzemeOzetleri(db, satirlar.map((x) => x.malzemeNo));
  await s.kartKopyalariniYaz(db, satirlar.flatMap((x) => {
    const a = kartlar.get(x.malzemeNo), o = ozetler.get(x.malzemeNo);
    return a === undefined ? [] : [{ satirId: x.satirId, malzemeNo: x.malzemeNo, kartSurumu: a.surum, ayrinti: { ...a, kod: o?.kod ?? null, ad: o?.ad ?? null } }];
  }));
}

// 1104 a: kalemin kart ayrıntısı; siparişi verilmiş kalemde tedarikçiye giden alanlar siparişteki kopyadandır (1105 a).
export async function kartAyrintilari(db: Db, talepId: string): Promise<KartAyrintilariCevabi> {
  const t = await talepOku(db, talepId);
  if (t === null) throw bulunamadi(ILETILER.talepYok);
  const katalog = new Map((await katalogKur(db)).map((x) => [x.id, x.malzemeNo] as const));
  const nolar = new Map(t.kalemler.map((x) => [x.id, x.katalogId === null ? null : katalog.get(x.katalogId) ?? null] as const));
  const kartlar = await malzemeSatinAlmaAyrintilari(db, [...nolar.values()].filter((x): x is number => x !== null));
  const kopyalar = await s.kartKopyalariOku(db, talepId);
  return {
    kalemler: t.kalemler.map((x) => {
      const no = nolar.get(x.id) ?? null;
      const guncel: KartAyrintisi | null = no === null ? null : kartlar.get(no) ?? null;
      const siparisler = kopyalar.filter((c) => c.kalemId === x.id).map((c) => ({
        teklifId: c.teklifId, kopya: c.ayrinti as KartAyrintisi, zaman: c.zaman, kartDegisti: guncel === null || guncel.surum !== c.kartSurumu,
      }));
      return { kalemId: x.id, malzemeNo: no, guncel, siparisler, tedarikciye: tedarikciyeGidenAyrinti(siparisler[0]?.kopya ?? guncel) };
    }),
  };
}

const siparisNumarasi = (x: { no?: string | null; siparisNo: string }): string => x.no ?? x.siparisNo;
// SAT-73: talep önce kilitlenip sürümü artar (plan değişikliği talebin değişikliğidir), sonra plan finansa yazılır ve geçmişe girer.
export async function odemePlaniYaz(db: Db, k: Kullanici, talepId: string, g: OdemePlaniYazimi): Promise<SiparisTakibiCevabi> {
  await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, talepId, g.surum), varMi: () => s.talepVarMi(db, talepId), bulunamadiIletisi: ILETILER.talepYok });
  const talep = (await talepOku(db, talepId))!;
  const hedef = odemePlaniHedefi(talep, g.teklifId);
  if ('red' in hedef) throw gecersiz(hedef.red);
  const sip = talep.karar!.siparisler.find((x) => x.teklifId === g.teklifId)!;
  // 2132-7: oran gelirse siparişe yazılır (o günün geçerli oranlarından biri olmalı); gelmezse siparişteki seçim değişmez.
  let kdvMetni = '';
  if (g.kdvOrani !== undefined) {
    const kdv = (await siparisKdvleri(db, talepId)).get(g.teklifId);
    if (!kdv?.secenekler.some((x) => Number(x) === Number(g.kdvOrani))) throw gecersiz(ILETILER.planKdvGecersiz);
    await s.siparisKdvOraniYaz(db, talepId, g.teklifId, g.kdvOrani);
    kdvMetni = ` (KDV %${sade(g.kdvOrani)} dahil)`;
  }
  await siparisOdemePlaniYaz(db, k.id, { siparis: { talepId, teklifId: g.teklifId }, siparisNo: siparisNumarasi(sip), firmaId: hedef.firmaId, paraBirimi: hedef.paraBirimi, satirlar: g.satirlar });
  await s.hareketEkle(db, talepId, randomUUID(), `Sipariş ${siparisNumarasi(sip)} ödeme planı güncellendi${kdvMetni}: ${g.satirlar.map((x) => `${x.vade} ${x.tutar} ${hedef.paraBirimi}`).join(', ')}`, k.id);
  return takipKur(db, (await talepOku(db, talepId))!);
}
// SAT-74: siparişe çevrilirken planı olmayan her siparişe tekliften plan kurulur; tedarikçisi finansta kayıtlı olmayan ya da toplamı
// sıfır olan sipariş plansız kalır (ödeme planı sonra elle girilir).
async function varsayilanPlanlariYaz(db: Db, k: Kullanici, talepId: string): Promise<void> {
  const talep = (await talepOku(db, talepId))!;
  const mevcut = await siparisPlanlari(db, (talep.karar?.siparisler ?? []).map((x) => ({ talepId, teklifId: x.teklifId })));
  const kdvler = await siparisKdvleri(db, talepId);
  for (const kosul of await s.siparisOdemeKosullari(db, talepId)) {
    if ((mevcut.get(`${talepId}:${kosul.teklifId}`)?.satirlar.length ?? 0) > 0) continue;
    const hedef = odemePlaniHedefi(talep, kosul.teklifId);
    const plan = varsayilanOdemePlani(kosul, tesisGunu(new Date()), kdvler.get(kosul.teklifId)?.oran ?? null);
    const sip = talep.karar?.siparisler.find((x) => x.teklifId === kosul.teklifId);
    if ('red' in hedef || plan.length === 0 || sip === undefined) continue;
    await siparisOdemePlaniYaz(db, k.id, { siparis: { talepId, teklifId: kosul.teklifId }, siparisNo: siparisNumarasi(sip), firmaId: hedef.firmaId, paraBirimi: hedef.paraBirimi, satirlar: plan, kaynak: 'otomatik' });
  }
}
// 2132-6 a: tekliften kurulmuş (otomatik), faturası bağlanmamış plan; beklenen teslim, sipariş tarihi ya da mal kabul değişince
// tekliften yeniden kurulur. Elle yazılmış plan değişmez. Değişen plan talebin geçmişine yazılır.
async function otomatikPlanlariYenile(db: Db, k: Kullanici, talepId: string, neden = 'teslim tarihine göre'): Promise<void> {
  const talep = (await talepOku(db, talepId))!;
  const siparisler = talep.karar?.siparisler ?? [];
  const mevcut = await siparisPlanlari(db, siparisler.map((x) => ({ talepId, teklifId: x.teklifId })));
  const kdvler = await siparisKdvleri(db, talepId);
  for (const kosul of await s.siparisOdemeKosullari(db, talepId)) {
    const sip = siparisler.find((x) => x.teklifId === kosul.teklifId);
    const hedef = odemePlaniHedefi(talep, kosul.teklifId);
    if (sip === undefined || 'red' in hedef || !(await siparisOtomatikPlaniVarMi(db, { talepId, teklifId: kosul.teklifId }))) continue;
    const plan = varsayilanOdemePlani(kosul, tesisGunu(new Date()), kdvler.get(kosul.teklifId)?.oran ?? null);
    const eski = (mevcut.get(`${talepId}:${kosul.teklifId}`)?.satirlar ?? []).map((x) => ({ ...x, tutar: sade(x.tutar) }));
    // 2472: kapalı siparişte gerçekleşen değer sıfırsa (teslim yok, avans yok) beklenen ödeme kalmaz: plan kaldırılır.
    if (plan.length === 0 && kosul.kapali && eski.length > 0) {
      await siparisOdemePlaniKaldir(db, { talepId, teklifId: kosul.teklifId });
      await s.hareketEkle(db, talepId, randomUUID(), `Sipariş ${siparisNumarasi(sip)} ödeme planı kaldırıldı: gerçekleşen teslim değeri yok`, k.id);
      continue;
    }
    if (plan.length === 0 || JSON.stringify(eski) === JSON.stringify(plan.map((x) => ({ ...x, tutar: sade(x.tutar) })))) continue;
    await siparisOdemePlaniYaz(db, k.id, { siparis: { talepId, teklifId: kosul.teklifId }, siparisNo: siparisNumarasi(sip), firmaId: hedef.firmaId, paraBirimi: hedef.paraBirimi, satirlar: plan, kaynak: 'otomatik' });
    await s.hareketEkle(db, talepId, randomUUID(), `Sipariş ${siparisNumarasi(sip)} ödeme planı ${neden} yeniden kuruldu: ${plan.map((x) => `${x.vade} ${x.tutar} ${hedef.paraBirimi}`).join(', ')}`, k.id);
  }
}

// SAT-66: yalnız taslak silinir (tetikleyici); satın alma her taslağı, talep eden kendi taslağını siler.
export async function talepSil(db: Db, k: Kullanici, id: string, surum: number): Promise<{ tamam: true }> {
  const eski = await talepOku(db, id);
  if (eski === null) throw bulunamadi(ILETILER.talepYok);
  const kendi = eski.acanKisiId === k.id || eski.talepEdenKisiId === k.id;
  if (!k.islemler.includes(ISLEM.yaz) && !(kendi && k.islemler.includes(ISLEM.talepAc))) throw yetkiYok();
  birlesmisiReddet(eski);
  if ((eski.kaynaklar ?? []).length > 0) throw gecersiz(ILETILER.birlesikSilinmez);
  // Tetikleyici yine son sözdür; burada açık ileti verilir, tetikleyicinin genel 422 iletisi kullanıcıya yol göstermez.
  if (eski.durum !== 'taslak') throw gecersiz(ILETILER.yalnizTaslakSilinir);
  const dieler = (await s.kalemBaglariOku(db, [id])).map((b) => b.dieId);
  // 2876 (Veri): güncelleme talebinin kökü silinmez (RESTRICT); kök taslağa dönemez, kısıt yine de açık iletiyle karşılanır.
  await kisitKorumali({ satin_alma_talep_guncellenen: ILETILER.guncellemesiOlanSilinmez, satin_alma_talep_onayi_talep_fk: ILETILER.talepOnayiOlanSilinmez },
    () => surumluGuncelle({ guncelle: () => s.talepSil(db, id, surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok }));
  await talepDieleriniKapat(db, k, dieler);
  await teklifEkleriniBirak(db, id, eski.teklifler.map((q) => q.id));
  for (const x of eski.teklifIstekleri) await teklifTutamagi.bagKaldir(db, tedarikciEkiKaydi(id, x.firmaId), null);
  await teklifTutamagi.bagKaldir(db, talepCizimiKaydi(id), null);
  return { tamam: true };
}

// SAT-41, SAT-42: tedarikçi finansta kayıtlı aktif bir firmadır (firma finansta açılır, burada seçilir; kullanıcı kararı S1,
// 07.10.2026); firma alanları finansta yazılır, burada yalnız satın almaya özgü olanlar.
export async function tedarikciKaydet(db: Db, k: Kullanici, t: TedarikciKaydetYazimi): Promise<Tedarikci> {
  if (t.surum === null) {
    if (!tedarikciOlabilir(await firmaOzeti(db, t.firmaId))) throw gecersiz(ILETILER.firmaPasif);
    if ((await s.tedarikciEkle(db, t)) === null) throw cakisma(ILETILER.tedarikciVar);
  } else {
    const surum = t.surum;
    await surumluGuncelle({ guncelle: () => s.tedarikciGuncelle(db, t, surum), varMi: () => s.tedarikciVarMi(db, t.firmaId), bulunamadiIletisi: ILETILER.tedarikciYok });
  }
  await s.tedarikciAltlariniYaz(db, t, k.id);
  return (await tedarikcileriKur(db, t.firmaId))[0]!;
}


// Silinmek istenen kayda başka tablo bağlıysa modülün iletisi döner (bağlayan yabancı anahtar başka modülde olabilir: türe göre yedek).
const bagliyken = <T>(is: () => Promise<T>): Promise<T> => kisitKorumali({}, is, { BAGIMLI_KAYIT: ILETILER.bagliKayit });

// Tedarikçi eklerken firma seçimi: finansın aktif tedarikçi firmaları adla aranır; zaten tedarikçi olanlar işaretlenir.
export async function firmaSecenekleri(db: Db, ara: string): Promise<{ id: number; ad: string; tedarikci: boolean }[]> {
  const bulunan = await firmaAra(db, { metin: ara, sinir: FIRMA_SECENEK_SINIRI, yalnizAktif: true, tur: 'tedarikci' });
  const tedarikciler = new Set((await s.tedarikcileriOku(db)).map((t) => t.firmaId));
  return bulunan.map((f) => ({ id: f.id, ad: f.ad, tedarikci: tedarikciler.has(f.id) }));
}
const FIRMA_SECENEK_SINIRI = 50;

// SA2 b: kataloğa bağlanacak kart malzemelerin aktif kartlarından aranır; kataloğa bağlı olan kalem kimliğiyle döner.
// #1192: talep türüne göre (malzeme: fiziksel kartlar, hizmet: alınan hizmet); boş arama ilk sayfayı verir.
export async function malzemeSecenekleri(db: Db, ara: string, tur: TalepTuru = 'malzeme'): Promise<MalzemeSecenekleriCevabi['malzemeler']> {
  const izin = TALEP_TURU_KARTLARI[tur];
  // 5441: kodu yazılanın aynısı olan kart listenin sınırına takılmaz ve işaretli gelir; form yalnız onu kendiliğinden seçer.
  const once = await tamKodluKartlar(db, ara);
  const aktifler = (await malzemeAra(db, {
    metin: ara === '' ? null : ara, turler: izin.turler, ...(izin.hizmetYonu ? { hizmetYonu: izin.hizmetYonu } : {}), sayfa: 1, sayfaBoyu: FIRMA_SECENEK_SINIRI, yalnizAktif: true, once,
  })).satirlar;
  // 4533 a, 4701 a: Logo'dan alınıp onay bekleyen kart ve onaydaki hizmet kartı da seçilir (talep onayı kart onayını bekler). Fason talebi
  // aynı anda dış işlem emri açar; parça onaysız hizmetle firmaya gidebileceği için orada aranmaz.
  const bekleyenler = tur === 'fason' ? [] : await onayBekleyenKartAra(db, { metin: ara, turler: izin.turler, hizmetYonu: izin.hizmetYonu, once, sinir: FIRMA_SECENEK_SINIRI });
  const onayBekleyen = new Set(bekleyenler.map((m) => m.id));
  const hepsi = [...aktifler, ...bekleyenler.filter((m) => !aktifler.some((x) => x.id === m.id))];
  const bulunan = [...once.flatMap((no) => hepsi.filter((m) => m.id === no)), ...hepsi.filter((m) => !once.includes(m.id))];
  const baglar = new Map((await s.katalogBaglari(db, bulunan.map((m) => m.id))).map((b) => [b.no, b.id]));
  const agirliklar = await malzemeMaliyetBilgileri(db, bulunan.map((m) => m.id));
  const foyler = await malzemeSatinAlmaAyrintilari(db, bulunan.map((m) => m.id));
  return bulunan.map((m) => ({
    no: m.id, kod: m.kod, ad: m.ad ?? m.kod, birim: m.birim, kategori: m.kategoriAdi, katalogId: baglar.get(m.id) ?? null, tur: m.tur,
    stokBirimi: agirliklar.get(m.id)?.stokBirimi ?? null, birimKg: agirliklar.get(m.id)?.birimKg ?? null,
    // Aile yalnız hammadde kartında dolu gelir (malzemeler katalogMaliyetSatirlari).
    hammadde: (agirliklar.get(m.id)?.aile ?? null) !== null,
    ayrinti: ((f) => (f === undefined ? [] : kopyaOzelligi(f).ayrinti))(foyler.get(m.id)),
    ...(onayBekleyen.has(m.id) ? { onayBekliyor: true } : {}), ...(once.includes(m.id) ? { tamKod: true } : {}),
  }));
}

// Silmeyi engelleyen kayıtlar yerleriyle ve sayılarıyla iletiye eklenir (4632 a).
export async function tedarikciSil(db: Db, firmaId: number): Promise<{ tamam: true }> {
  const silindi = await korumaliSil(db, { tablo: 'satin_alma_tedarikci', id: firmaId, ileti: ILETILER.bagliKayit, sil: async () => (await s.tedarikciSil(db, firmaId)) !== null });
  if (!silindi) throw bulunamadi(ILETILER.tedarikciYok);
  return { tamam: true };
}

// SAT-58 (SA2 b), SAT-59: yeni kart malzemelerin sayfasında açılır; burada var olan aktif malzeme kartı kataloğa bağlanır
// (talep eden de bağlar). Düzenleme satın almanın. Kartı değişmeyen kalem, kart sonradan pasifleşse de düzenlenir.
export async function katalogKaydet(db: Db, k: Kullanici, g: KatalogKaydetYazimi): Promise<KatalogKaydi> {
  const yetkili = k.islemler.includes(ISLEM.yaz) || (g.surum === null && k.islemler.includes(ISLEM.talepAc));
  if (!yetkili) throw yetkiYok();
  const kart = (await malzemeOzetleri(db, [g.malzemeNo])).get(g.malzemeNo);
  const ayniKart = g.surum !== null && (await s.katalogMalzemeNosu(db, g.id)) === g.malzemeNo;
  const taslak = (await onaysizKartDurumlari(db, [g.malzemeNo])).get(g.malzemeNo);
  const red = ayniKart && kart !== undefined ? null : onaysizKartReddi(kart, taslak, (x) => katalogKartiReddi(x) ?? satinAlinabilirKartReddi(x));
  if (red !== null) throw dogrulama(red, 'malzemeNo');
  const yazim = { ...g, kategori: kartKopyasi(kart!).kategori };
  if (g.surum === null) {
    await s.katalogEklemeKilidi(db);
    if ((await s.katalogEkle(db, yazim)) === null) throw cakisma('Bu kimlikle bir katalog kalemi zaten var.');
  } else {
    const surum = g.surum;
    await surumluGuncelle({ guncelle: () => s.katalogGuncelle(db, yazim, surum), varMi: () => s.katalogVarMi(db, g.id), bulunamadiIletisi: ILETILER.katalogYok });
  }
  await s.takmaAdlariYaz(db, g.id, g.takmaAdlari);
  return (await katalogKur(db, g.id))[0]!;
}

export async function katalogSil(db: Db, id: string, surum: number): Promise<{ tamam: true }> {
  const sil = async (): Promise<boolean> => {
    await surumluGuncelle({ guncelle: () => s.katalogSil(db, id, surum), varMi: () => s.katalogVarMi(db, id), bulunamadiIletisi: ILETILER.katalogYok });
    return true;
  };
  await korumaliSil(db, { tablo: 'satin_alma_katalog', id, ileti: ILETILER.bagliKayit, sil });
  return { tamam: true };
}

// 3442-7b a: basamağa yeni yazılan kişi satın alma onaylama yetkisi taşımalı (yetkisiz kişi basamakta işe yaramaz, yanlış güven verir).
// Zaten yazılı kişinin yetkisi sonradan alınmışsa öteki ayarların kaydı durmaz; o kişi onay ucunda reddedilir.
async function onayKisileriniDenetle(db: Db, eski: readonly { kisiIdleri: readonly number[] }[], yeni: readonly { kisiIdleri: readonly number[] }[]): Promise<void> {
  const onceki = new Set(eski.flatMap((l) => l.kisiIdleri));
  const yeniKisiler = [...new Set(yeni.flatMap((l) => l.kisiIdleri))].filter((id) => !onceki.has(id));
  if (yeniKisiler.length === 0) return;
  const islemler = await kisilerinIslemleri(db);
  const yetkisiz = yeniKisiler.filter((id) => !(islemler.get(id) ?? []).includes('satin-alma.onayla'));
  if (yetkisiz.length === 0) return;
  const adlar = await kisiAdlari(db, yetkisiz);
  throw dogrulama(ILETILER.onayKisisiYetkisiz(yetkisiz.map((id) => adlar.get(id) ?? `Kişi #${id}`).join(', ')), 'onayLimitleri');
}
// 3442-7b: basamağa yazılabilecek kişiler: satın alma onaylama yetkisi taşıyanlar (ad sırasıyla).
export async function onayKisiSecenekleri(db: Db): Promise<{ kisiler: { id: number; ad: string }[] }> {
  const ids = [...await kisilerinIslemleri(db)].filter(([, l]) => (l as readonly string[]).includes('satin-alma.onayla')).map(([id]) => id);
  const adlar = await kisiAdlari(db, ids);
  return { kisiler: ids.map((id) => ({ id, ad: adlar.get(id) ?? `Kişi #${id}` })).sort((a, b) => a.ad.localeCompare(b.ad, 'tr')) };
}

// 2397-5 a: onay basamağı harcama denetimidir; basamağı, eşiği ve rolü yalnız yönetici (ayarlar.yaz) değiştirir, öteki ayarlar satın almada.
const YONETICI_AYARI = 'ayarlar.yaz' satisfies Islem;
export async function ayarlarKaydet(db: Db, k: Kullanici, g: AyarlarKaydetYazimi, denetimEki?: (satirlar: readonly Record<string, string | number | null>[]) => void): Promise<AyarlarCikisi> {
  const buYil = Number((await s.bugun(db)).slice(0, 4));
  const kapaliYil = await eskiTutarYazimi(db, buYil);
  const eski = await s.onayLimitleri(db);
  const eskiBirimler = new Map((await s.ayarlariOku(db)).birimler.map((b) => [b.ad, b] as const));
  // Fiyat görmeyen ayar sahibi bütçeyi ve limiti ne görür ne yazar: gönderdiği değer yok sayılır, kayıtlı değer korunur.
  if (!fiyatGorurMu(k.islemler)) {
    g = { ...g, onayLimitleri: eski.map((l) => ({ ...l, rolId: l.rolId ?? null, kisiIdleri: [...l.kisiIdleri] })) as AyarlarKaydetYazimi['onayLimitleri'], birimler: g.birimler.map((b) => ({ ...b, yillikButce: eskiBirimler.get(b.ad)?.yillikButce ?? '0' })) };
  }
  // Ayar tek parça kaydedilir: tutarı değişmeyen kayıt (limit, kategori, birim adı) onaylı yılda da geçer.
  if (kapaliYil !== null && g.birimler.some((b) => Number(b.yillikButce) !== Number(eskiBirimler.get(b.ad)?.yillikButce ?? 0))) throw eskiTutarKapali(kapaliYil);
  const birimler = g.birimler.map((b) => ({ ...b, departmanNo: b.departmanNo === undefined ? eskiBirimler.get(b.ad)?.departmanNo ?? null : b.departmanNo }));
  const departmanlar = birimler.flatMap((b) => (b.departmanNo === null ? [] : [b.departmanNo]));
  if (new Set(departmanlar).size !== departmanlar.length) throw dogrulama('Aynı departman iki birime eşlenemez.', 'birimler');
  const acik = new Set((await departmanListesi(db)).map((d) => d.no));
  if (birimler.some((b) => b.departmanNo !== null && b.departmanNo !== eskiBirimler.get(b.ad)?.departmanNo && !acik.has(b.departmanNo))) throw dogrulama('Departman bulunamadı ya da kapatılmış.', 'birimler');
  const onayLimitleri = onayLimitRolleri(eski, g.onayLimitleri);
  if (onayLimitleriDegistiMi(eski, onayLimitleri) && !k.islemler.includes(YONETICI_AYARI)) throw yetkiYok(ILETILER.onayLimitiYonetici);
  const red = onayLimitiReddi(onayLimitleri);
  if (red !== null) throw dogrulama(red, 'onayLimitleri');
  await onayKisileriniDenetle(db, eski, onayLimitleri);
  // Risk 3442-7b K2: kişi satırları her kayıtta baştan yazılır; yetki verme izi denetim kaydında eklenen ve çıkan kişi olarak kalır.
  const izler = onayKisisiIzleri(eski, onayLimitleri);
  if (izler.length > 0) denetimEki?.(izler);
  const a = { ...g, birimler, onayLimitleri };
  await surumluGuncelle({ guncelle: () => s.ayarGuncelle(db, a), varMi: async () => true });
  await bagliyken(() => s.ayarListeleriniYaz(db, a));
  // Onayı geri alınmış yıl yeniden onaylanmadan takvim yılı biterse kayıt son yazılan tutarı taşır.
  if (kapaliYil === null) for (const yil of await s.butceKaydiYillari(db)) if (yil >= buYil) await s.butceKaydiAl(db, yil);
  return ayarGorunumu(k, await butceliAyar(db));
}

// SAT-37: stokun mal kabul belgesi için teslim bekleyen sipariş satırları (fiyatsız). Kimlik verilirse yalnız o satırlar.
// Kalıp `kisiAdlari` ile aynı: boş dizide sorgu yok, olmayan kimlik sonuçta yok.
// SH1 a: stok mal kabul işleminin içinde çağırır (çağıranın işlemi; yetki stok ucundadır). Kişi oturumdan, zaman sunucudan. an: malın daha önce
// geldiği an; yalnız sonradan siparişe bağlanan dönüşte verilir (4859).
// Kalanı aşan miktar reddedilmez, sipariş satırında fazla teslim görünür. Aynı mal kabul satırı ikinci kez yazılmaz.
// Kalanı kapatılmış siparişe yalnız aynı işlemde geri alınmış teslimin düzeltmesi yazılır (B-5).
// 3332-2 a: miktar sipariş satırının birimindedir; stokMiktar mal kabulün stok birimindeki miktarıdır (birimler aynıysa verilmez).
export async function teslimIsle(db: Db, k: Kullanici, g: { siparisSatirId: number; miktar: string; malKabulSatirId: number; stokMiktar?: string; an?: string }, duzeltme: TeslimDuzeltmesi | null = null): Promise<void> {
  if (!ondalikMetinSemasi.safeParse(g.miktar).success || ondalikKiyas(g.miktar, '0') <= 0) throw gecersiz(ILETILER.teslimMiktari);
  if (g.stokMiktar !== undefined && (!ondalikMetinSemasi.safeParse(g.stokMiktar).success || ondalikKiyas(g.stokMiktar, '0') <= 0)) throw gecersiz(ILETILER.teslimMiktari);
  const hedef = await s.teslimHedefiKilitle(db, g.siparisSatirId);
  if (hedef === null) throw gecersiz(ILETILER.teslimSiparisYok);
  if (hedef.talepDurumu !== 'siparis_verildi') throw gecersiz(ILETILER.teslimDurumu);
  // 4217 D2b-2 (Risk R1): grubu ayrılan (Logo fişi iptal ediliyor) siparişe teslim yazılmaz.
  const ayrilan = await s.siparisSatirininAyrilanGrubu(db, g.siparisSatirId);
  if (ayrilan !== null) throw gecersiz(SIPARIS_GRUBU_ILETILERI.uyeAyriliyor(ayrilan.no, ayrilan.grupNo));
  const asilAn = duzeltme?.satirAnlari.get(teslimAnahtari(g)) ?? duzeltme?.anlar.get(g.siparisSatirId) ?? null;
  if (hedef.kapali && asilAn === null) throw gecersiz(ILETILER.kapaliSipariseTeslim);
  if ((await s.malKabulNetleri(db, g.malKabulSatirId)).length > 0) throw cakisma(ILETILER.teslimTekrar);
  const d = duzeltme ?? yeniTeslimDuzeltmesi();
  if (!d.talepler.has(hedef.talepId)) d.talepler.set(hedef.talepId, await degerlendirmeBekleyenleri(db, hedef.talepId));
  d.satirlar.add(g.siparisSatirId);
  await s.teslimEkle(db, { siparisSatirId: g.siparisSatirId, malKabulSatirId: g.malKabulSatirId, miktar: g.miktar, kisiId: k.id, an: g.an ?? asilAn ?? duzeltme?.belgeAni ?? null,
    stokMiktar: g.stokMiktar === undefined || ondalikKiyas(g.stokMiktar, g.miktar) === 0 ? null : g.stokMiktar });
  if (duzeltme === null) await teslimDuzeltmesiniBitir(db, k, d);
}

// 4853: mal kabul düzeltmesi üç adımdır: eski satırların teslimi geri alınır, doğru satırlar teslimIsle ile yazılır, sonda bitirilir. Karne, ödeme
// planı, alacak ve değerlendirme görevi yalnız sonda yenilenir: arada teslim sıfır göründüğü için kapalı siparişin otomatik planı kalkar, bir
// daha kurulmazdı. Mal asıl gününde geldi: doğru kayıt asıl teslimin anını taşır, siparişi değişen satır belgenin son teslim anını. Aynı mal kabul
// satırına yazılan doğru kayıt kendi anını alır (satirAnlari): birlikte düzeltilen ayrı günlerin teslimleri tek güne toplanmaz (4839).
// geriAlinan sipariş satırı başına net teslimdir (sipariş biriminde); aşım sorusu düzeltmeyi onunla karşılaştırır (4820).
export interface TeslimDuzeltmesi {
  anlar: Map<number, string>; satirAnlari: Map<string, string>; belgeAni: string | null; satirlar: Set<number>; talepler: Map<string, Set<number>>; geriAlinan: { siparisSatirId: number; miktar: string }[];
}
const yeniTeslimDuzeltmesi = (): TeslimDuzeltmesi => ({ anlar: new Map(), satirAnlari: new Map(), belgeAni: null, satirlar: new Set(), talepler: new Map(), geriAlinan: [] });
const teslimAnahtari = (t: { malKabulSatirId: number; siparisSatirId: number }): string => `${String(t.malKabulSatirId)}:${String(t.siparisSatirId)}`;
// Eski satırların teslimi ters kayıtla geri alınır; kayıt silinmez.
export async function teslimleriGeriAl(db: Db, k: Kullanici, malKabulSatirIdleri: readonly number[]): Promise<TeslimDuzeltmesi> {
  const d = yeniTeslimDuzeltmesi();
  const ters = (x: string): string => (x.startsWith('-') ? x.slice(1) : `-${x}`);
  const enSon = (a: string | null, b: string): string => (a === null || Date.parse(b) > Date.parse(a) ? b : a);
  for (const malKabulSatirId of malKabulSatirIdleri) {
    const netler = await s.malKabulNetleri(db, malKabulSatirId);
    if (netler.length === 0) throw gecersiz(ILETILER.teslimGeriAlinacakYok);
    for (const n of netler) {
      const hedef = await s.teslimHedefiKilitle(db, n.siparisSatiriId);
      if (hedef !== null && !d.talepler.has(hedef.talepId)) d.talepler.set(hedef.talepId, await degerlendirmeBekleyenleri(db, hedef.talepId));
      await s.teslimEkle(db, { siparisSatirId: n.siparisSatiriId, malKabulSatirId, miktar: ters(n.net), stokMiktar: ondalikKiyas(n.stokNet, n.net) === 0 ? null : ters(n.stokNet), kisiId: k.id, an: n.an });
      d.satirlar.add(n.siparisSatiriId);
      d.geriAlinan.push({ siparisSatirId: n.siparisSatiriId, miktar: n.net });
      d.anlar.set(n.siparisSatiriId, enSon(d.anlar.get(n.siparisSatiriId) ?? null, n.an));
      d.satirAnlari.set(teslimAnahtari({ malKabulSatirId, siparisSatirId: n.siparisSatiriId }), n.an);
      d.belgeAni = enSon(d.belgeAni, n.an);
    }
  }
  return d;
}
export async function teslimDuzeltmesiniBitir(db: Db, k: Kullanici, d: TeslimDuzeltmesi): Promise<void> {
  for (const id of d.satirlar) await karneTesliminiYenile(db, id);
  for (const [t, bekleyenler] of d.talepler) {
    await otomatikPlanlariYenile(db, k, t);
    await kapaliAlacaklariYenile(db, k, t);
    await degerlendirmeGorevleriniEsitle(db, t, bekleyenler);
  }
}
// 4829: tedarikçiye iade edilen lotun siparişteki karşılığı; siparişe bağlı teslimi olmayan mal kabul satırı haritada yoktur.
export async function iadeBeklentileri(db: Db, malKabulSatirIdleri: readonly number[]): Promise<Map<number, IadeLotu>> {
  if (malKabulSatirIdleri.length === 0) return new Map();
  return new Map((await s.iadeLotlari(db, malKabulSatirIdleri)).map((l) => [l.malKabulSatirId, {
    siparisMiktari: sade(l.siparisMiktari), siparisNeti: sade(l.siparisNeti), lotNeti: sade(l.lotNeti), lotStogu: sade(l.lotStogu), birim: l.birim, engel: iadeBeklemeEngeli(l),
  }]));
}
// İadenin siparişe yazılışı iki adımdır: önce sipariş kilitlenip seçim denetlenir, sonra kalite kararı yazılır, en son eksi teslim. Karne ve
// değerlendirme görevi sonda okunduğunda karar da eksi teslim de yerindedir. Çağıranın işlemindedir; yetkiyi çağıran korur.
export interface IadeYazimi { secim: boolean | null; yaz: (() => Promise<void>) | null }
export async function iadeHazirla(db: Db, k: Kullanici, g: { malKabulSatirId: number; hatali: string; yenisiBeklenir: boolean | null }): Promise<IadeYazimi> {
  const [n] = await s.malKabulNetleri(db, g.malKabulSatirId);
  if (n === undefined) {
    if (g.yenisiBeklenir !== null) throw dogrulama(IADE_ILETILERI.siparissiz, 'yenisiBeklenir');
    return { secim: null, yaz: null };
  }
  const hedef = await s.teslimHedefiKilitle(db, n.siparisSatiriId);
  await s.siparisSatirininAyrilanGrubu(db, n.siparisSatiriId);
  const lot = (await iadeBeklentileri(db, [g.malKabulSatirId])).get(g.malKabulSatirId);
  if (hedef === null || lot === undefined) return { secim: null, yaz: null };
  const { hal } = iadeSonucu(lot, g.hatali);
  if (hal === 'engel' && g.yenisiBeklenir === true) throw cakisma(lot.engel!);
  if (hal === 'sorulur' && g.yenisiBeklenir === null) throw dogrulama(IADE_ILETILERI.secimYok, 'yenisiBeklenir');
  const dusum = iadeDusumu(lot, g.hatali, g.yenisiBeklenir ?? true);
  return {
    secim: hal === 'sorulur' ? g.yenisiBeklenir : null,
    yaz: dusum === null ? null : async () => {
      const d = yeniTeslimDuzeltmesi();
      d.talepler.set(hedef.talepId, await degerlendirmeBekleyenleri(db, hedef.talepId));
      d.satirlar.add(n.siparisSatiriId);
      await s.teslimEkle(db, { siparisSatirId: n.siparisSatiriId, malKabulSatirId: g.malKabulSatirId, miktar: `-${dusum.miktar}`, kisiId: k.id, an: n.an, iade: true,
        stokMiktar: ondalikKiyas(dusum.stokMiktar, dusum.miktar) === 0 ? null : `-${dusum.stokMiktar}` });
      await teslimDuzeltmesiniBitir(db, k, d);
    },
  };
}
// 4820: sipariş satırlarının net teslimi (sipariş biriminde); teslimi olmayan satır haritada yok.
export async function siparisNetTeslimleri(db: Db, siparisSatirIdler: readonly number[]): Promise<Map<number, string>> {
  return new Map((await s.teslimToplamlari(db, siparisSatirIdler)).map((x) => [x.siparisSatiriId, x.toplam]));
}

// 4839: yanlış birimle yazılmış teslimlerin okunması ve düzeltilmesi (stok, Eski kayıtlar). Neti sıfır olan satır gelmez.
export async function teslimKayitlari(db: Db, malKabulSatirIdleri: readonly number[]): Promise<s.TeslimKaydi[]> {
  return malKabulSatirIdleri.length === 0 ? [] : s.teslimKayitlariOku(db, malKabulSatirIdleri);
}
export const siparisTeslimleriniKilitle = async (db: Db, siparisSatirIdleri: readonly number[]): Promise<void> => { await s.siparisTalepleriniKilitle(db, siparisSatirIdleri); };
// Mal kabul düzeltmesinin yolu (4853): ters ve doğru kayıt asıl teslimin anını taşır, bağlı hesaplar sonda bir kez yenilenir.
export async function teslimleriDuzelt(db: Db, k: Kullanici, satirlar: readonly { malKabulSatirId: number; siparisSatirId: number; miktar: string; stokMiktar: string }[]): Promise<void> {
  await s.siparisTalepleriniKilitle(db, satirlar.map((x) => x.siparisSatirId));
  const d = await teslimleriGeriAl(db, k, satirlar.map((x) => x.malKabulSatirId));
  for (const x of satirlar) await teslimIsle(db, k, x, d);
  await teslimDuzeltmesiniBitir(db, k, d);
}

// Kart 1474 (1259 c): sipariş satırının teslimi tedarikçi karnesine olay olarak, aynı işlemde gider; olay satır başına tektir ve
// her teslimde yeniden yazılır. Termin teslim anındaki beklenen teslimdir. Termini olmayan, kayıtsız tedarikçili ya da net teslimi
// kalmamış satırın olayı yoktur (varsa kalkar). Teslim günü son artı teslimin tesis günüdür; net miktar sipariş miktarına ulaştıysa tamdır.
async function karneTesliminiYenile(db: Db, siparisSatirId: number): Promise<void> {
  const anahtar = `siparis-satiri:${siparisSatirId}`;
  const b = await s.karneTeslimBilgisi(db, siparisSatirId);
  const olay = b === null ? null : karneTeslimOlayi(b);
  if (b === null || olay === null) { await karneOlayiKaldir(db, { kaynak: 'satin-alma', anahtar }); return; }
  await karneOlayiYaz(db, { kaynak: 'satin-alma', anahtar, firmaId: olay.firmaId, zaman: olay.zaman, tur: 'teslim', termin: olay.termin, teslimGunu: tesisGunu(Date.parse(olay.zaman)), tam: olay.tam });
}

async function hizmetKartlari(db: Db, nolar: readonly number[]): Promise<number[]> {
  return [...await malzemeOzetleri(db, [...new Set(nolar)])].flatMap(([no, k]) => (k.tur === 'hizmet' ? [no] : []));
}
// Stok değeri için (stok isteği): malzeme no -> son alış fiyatı; teslimi olmayan malzeme haritada yoktur.
export interface SonAlisFiyati { birimFiyat: string; paraBirimi: string; tryBirimFiyat: string | null; zaman: string }
export async function sonAlisFiyatlari(db: Db, malzemeNolar: readonly number[]): Promise<Map<number, SonAlisFiyati>> {
  if (malzemeNolar.length === 0) return new Map();
  return sonAlisHaritasi(await s.sonAlisFiyatlariOku(db, [...new Set(malzemeNolar)], await hizmetKartlari(db, malzemeNolar)));
}
function sonAlisHaritasi(l: readonly s.SonAlisFiyatiSatiri[]): Map<number, SonAlisFiyati> {
  return new Map(l.map(({ malzemeNo, ...x }) => [malzemeNo, { ...x, birimFiyat: sade(x.birimFiyat), tryBirimFiyat: x.tryBirimFiyat === null ? null : sade(x.tryBirimFiyat) }]));
}
// Plan motoru: açık siparişte gelecek malzeme, termin sırasıyla (tarihsiz en sonda). Miktar kalemin birimiyle; fiyat yok.
// satirId gelişin kararlı anahtarıdır (sipariş satırı; onaylı talepte kalemin eksi sayı kimliği); tedarikciAdi teklifteki addır.
export interface MalzemeGelisi { tarih: string | null; miktar: string; birim: string; siparisNo: string; satirId: number; tedarikciAdi: string | null }
export async function malzemeGelisTarihleri(db: Db, malzemeNolar: readonly number[]): Promise<Map<number, MalzemeGelisi[]>> {
  const tekil = [...new Set(malzemeNolar)];
  const m = new Map<number, MalzemeGelisi[]>();
  if (tekil.length === 0) return m;
  for (const { malzemeNo, ...x } of await s.malzemeGelisleriOku(db, tekil)) m.set(malzemeNo, [...(m.get(malzemeNo) ?? []), { ...x, miktar: sade(x.miktar) }]);
  return m;
}
// Ağırlıklı ortalama net alış fiyatı (plan, malzeme izi, kg fiyatları ekranı); istenen her malzeme haritadadır, teslimi olmayanın fiyatı boş.
export interface OrtalamaAlisFiyati { tryBirimFiyat: string | null; teslimSayisi: number }
export async function ortalamaAlisFiyatlari(db: Db, malzemeNolar: readonly number[]): Promise<Map<number, OrtalamaAlisFiyati>> {
  if (malzemeNolar.length === 0) return new Map();
  const l = await s.ortalamaAlisFiyatlariOku(db, [...new Set(malzemeNolar)], await hizmetKartlari(db, malzemeNolar));
  return new Map(l.map(({ malzemeNo, tryBirimFiyat, teslimSayisi }) => [malzemeNo, { tryBirimFiyat: sade(tryBirimFiyat), teslimSayisi }]));
}
// 2613 2/2, 2720-1, 2733 a: proje maliyetinin gerçekleşen malzemesi için emre ya da projeye bağlı siparişin birim fiyatı (stok biriminde, TRY,
// iskontolu, KDV hariç, masrafsız) ve net teslim miktarı (stok biriminde; siparişe kadar sipariş fiyatı). Bağlı teslimli sipariş yoksa çift listede yoktur; öncelik tüketen taraftadır.
export type SiparisBirimFiyati = s.SiparisBirimFiyatiSatiri;
export async function siparisBirimFiyatlari(db: Db, istek: { emirIdleri: readonly number[]; projeIdleri: readonly number[]; malzemeNolar: readonly number[] }): Promise<SiparisBirimFiyati[]> {
  const tekil = (l: readonly number[]) => [...new Set(l)];
  if (istek.malzemeNolar.length === 0 || (istek.emirIdleri.length === 0 && istek.projeIdleri.length === 0)) return [];
  const l = await s.siparisBirimFiyatlariOku(db, tekil(istek.emirIdleri), tekil(istek.projeIdleri), tekil(istek.malzemeNolar));
  return l.map((x) => ({ ...x, tryBirimFiyati: sade(x.tryBirimFiyati), teslimMiktari: sade(x.teslimMiktari) }));
}
// Stok değerlemesi (1382 d): mal kabul satırı -> net TRY birim fiyatı; teslimi olmayan satır haritada yoktur, karşılığı olmayanın fiyatı boş.
export async function malKabulFiyatlari(db: Db, malKabulSatirIdler: readonly number[]): Promise<Map<number, string | null>> {
  if (malKabulSatirIdler.length === 0) return new Map();
  const l = await s.malKabulFiyatlariOku(db, [...new Set(malKabulSatirIdler)]);
  return new Map(l.map((x) => [x.malKabulSatirId, x.tryBirimFiyat === null ? null : sade(x.tryBirimFiyat)]));
}
export async function siparisVerilisleri(db: Db, idler: readonly number[]): Promise<Map<number, s.SiparisVerilisi>> {
  return idler.length === 0 ? new Map() : new Map((await s.siparisVerilisleriOku(db, [...new Set(idler)])).map((x) => [x.id, x]));
}
export function siparisSatirlari(db: Db, idler?: readonly number[]): Promise<s.SiparisSatiriOkuma[]> {
  if (idler !== undefined && idler.length === 0) return Promise.resolve([]);
  return s.siparisSatirlariOku(db, idler === undefined ? null : [...new Set(idler)]).then((l) => l.map((x) => ({ ...x, miktar: sade(x.miktar), kalanMiktar: sade(x.kalanMiktar) })));
}

// İkinci menü sayıları (şartname): yetkisi olmayan maddenin sayısı boş; hesaplanmayan (iş kutusu, raporlar, ayarlar) boş, sıfır uydurulmaz.
// Ana sayfa pano kartları: onay bekleyen onaylayana, iş sayıları satın almayı yazana, açık sipariş satın almayı okuyana.
export async function panoOzeti(db: Db, k: Kullanici): Promise<SatinAlmaOzetiCevabi> {
  const var_ = (i: (typeof k.islemler)[number]) => k.islemler.includes(i);
  const okur = var_(ISLEM.oku) || var_(ISLEM.yaz);
  // Depo mal kabulü stokta yapar (`stok.giris`); teslim bekleyen satır sayısını satın almayı okumadan görür.
  const kabulEder = var_('stok.giris');
  const bos = {
    onayBekleyen: null, planlamaBekleyen: null, acikTalep: null, teslimBekleyenSatir: null, acikSiparis: null, acikSiparisTutari: null, gecikenTeslim: null, buHaftaGelecekTeslim: null,
    siparisVerilecek: null, kararVerilecek: null, ihtiyaciGecen: null, gecikenEnEskiGun: null, ihtiyaciGecenEnEskiGun: null,
  };
  if (!var_(ISLEM.onayla) && !var_(ISLEM.planlamaOnayi) && !var_(ISLEM.yaz) && !okur && !kabulEder) return bos;
  const n = await s.panoSayilari(db);
  // 2425: iş kutusunun sayımları talebin tamamını görene (tamGorurMu) verilir; talep eden ve depo görmez.
  const tam = tamGorurMu(k.islemler);
  return {
    ...bos,
    ...(tam ? {
      gecikenTeslim: n.gecikenTeslim, buHaftaGelecekTeslim: n.buHaftaGelecekTeslim, siparisVerilecek: n.siparisVerilecek, kararVerilecek: n.kararVerilecek,
      ihtiyaciGecen: n.ihtiyaciGecen, gecikenEnEskiGun: n.gecikenEnEskiGun, ihtiyaciGecenEnEskiGun: n.ihtiyaciGecenEnEskiGun,
      teslimler: await s.yakinTeslimler(db),
    } : {}),
    onayBekleyen: var_(ISLEM.onayla) ? n.onayBekleyen : null,
    planlamaBekleyen: var_(ISLEM.planlamaOnayi) ? n.planlamaBekleyen : null,
    acikTalep: var_(ISLEM.yaz) ? n.acikTalep : null,
    teslimBekleyenSatir: var_(ISLEM.yaz) || kabulEder ? n.teslimBekleyenSatir : null,
    acikSiparis: okur ? n.acikSiparis : null,
    acikSiparisTutari: okur && fiyatGorurMu(k.islemler) && n.acikSiparisTutari !== null ? sade(n.acikSiparisTutari) : null,
  };
}
// Sertifika ve rapor sipariş satırına bağlanır: belge Çizimler'de açılır, yayınlanır ve satıra bağlanır; dosya satırın ucundan
// verilir (okuma yetkisi satın almanındır). Stok mal kabulde satırın belgelerini disari.ts ile okur.
const BELGE_HEDEFI = 'satin-alma';
const SATIR_YOK = 'Sipariş satırı bulunamadı.';
const BELGE_YOK = 'Belge bu sipariş satırına bağlı değil.';
const belgeOzeti = ({ id, ad, tur, harf, revKodu }: BagliBelge): SiparisBelgesi => ({ id, ad, tur, harf, revKodu });
async function satirOlmali(db: Db, satirId: number): Promise<void> {
  if (!(await s.siparisSatiriVarMi(db, satirId))) throw bulunamadi(SATIR_YOK);
}
export async function siparisBelgeleri(db: Db, satirId: number): Promise<SiparisBelgeleriCevabi> {
  await satirOlmali(db, satirId);
  return { belgeler: (await kaydaBagliBelgeler(db, BELGE_HEDEFI, satirId)).map(belgeOzeti) };
}
export async function siparisBelgesiEkle(
  db: Db, k: Kullanici, satirId: number, g: SiparisBelgesiYazimi, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<SiparisBelgeleriCevabi> {
  await satirOlmali(db, satirId);
  await belgeAcVeBagla(db, k, { ad: g.ad, tur: g.tur, ozet: g.ozet, dosyaAdi: g.dosyaAdi }, BELGE_HEDEFI, satirId, denetimEki);
  return siparisBelgeleri(db, satirId);
}
export async function siparisBelgesiKaldir(db: Db, satirId: number, belgeId: number): Promise<SiparisBelgeleriCevabi> {
  await satirOlmali(db, satirId);
  if (!(await kayittanKaldir(db, belgeId, BELGE_HEDEFI, satirId))) throw bulunamadi(BELGE_YOK);
  return siparisBelgeleri(db, satirId);
}
export async function siparisBelgesiDosyasi(db: Db, satirId: number, belgeId: number): Promise<IkiliCevap> {
  const dosya = await kayittakiBelgeDosyasi(db, BELGE_HEDEFI, satirId, belgeId);
  if (dosya === null) throw bulunamadi(BELGE_YOK);
  return dosya;
}
// Stok mal kabulü için: satır başına bağlı belgeler; belgesi olmayan satır haritada yoktur.
export async function siparisSatiriBelgeleri(db: Db, satirIdler: readonly number[]): Promise<Map<number, SiparisBelgesi[]>> {
  const m = await kayitlaraBagliBelgeler(db, BELGE_HEDEFI, satirIdler);
  return new Map([...m].map(([id, l]) => [id, l.map(belgeOzeti)]));
}
// 3404: tedarikçinin PDF teklifi teklifin ekidir. Dosya ortak depodadır, bağ satın almanın tutamağıyla "teklif:<talep>:<teklif>" kaydına
// yazılır; göç gerekmez. Teklif silinince bağ talep kaydında kaldırılır. Okuma kapısı teklif fiyatını okuyan uçla aynıdır (uclar.ts).
const teklifTutamagi = dosyaTutamagi('satin-alma');
const TEKLIF_EKI_SINIRI = { turler: ['pdf'] as const, azamiBayt: TEKLIF_EKI_AZAMI_BAYT };
const TEKLIF_YOK = 'Teklif bulunamadı.';
const EK_YOK = 'Dosya bu teklife bağlı değil.';
export const teklifEkiKaydi = (talepId: string, teklifId: string): string => `teklif:${talepId}:${teklifId}`;
const teklifEkiOzeti = (d: { ozet: string; ad: string; boyut: number; zaman: string }): TeklifEki => ({ ozet: d.ozet, ad: d.ad, boyut: d.boyut, zaman: d.zaman });
async function teklifOlmali(db: Db, talepId: string, teklifId: string): Promise<void> {
  if (!(await s.teklifVarMi(db, talepId, teklifId))) throw bulunamadi(TEKLIF_YOK);
}
const ekListesi = async (db: Db, talepId: string, teklifId: string): Promise<TeklifEkleriCevabi> =>
  ({ ekler: (await teklifTutamagi.bagliDosyalar(db, teklifEkiKaydi(talepId, teklifId))).map(teklifEkiOzeti) });
// Teklif denetimi her uçta bir kez, işin başında yapılır; yazan uç cevabı denetimsiz listeden verir.
export async function teklifEkleri(db: Db, talepId: string, teklifId: string): Promise<TeklifEkleriCevabi> {
  await teklifOlmali(db, talepId, teklifId);
  return ekListesi(db, talepId, teklifId);
}
// 4517 a: eklenen proforma talebin Ortak Dosyalar "Satın alma" klasörüne de yazılır; yazılamazsa ek yine bağlanır (açılamayan listesine düşer).
// Talepten kaldırılan ek klasörde kalır (iz).
export async function teklifEkiBagla(
  db: Db, k: Kullanici, talepId: string, teklifId: string, g: TeklifEkiYazimi, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<TeklifEkleriCevabi> {
  await teklifOlmali(db, talepId, teklifId);
  await teklifTutamagi.dosyaBagla(db, k, { ozet: g.ozet, kayit: teklifEkiKaydi(talepId, teklifId), ad: g.dosyaAdi, belgeTuru: null }, TEKLIF_EKI_SINIRI);
  const t = await talepOku(db, talepId);
  if (t !== null) {
    const tedarikci = t.teklifler.find((x) => x.id === teklifId)?.tedarikciAdi ?? 'Tedarikçi';
    await satinAlmaTalebineDosyaEkle(db, k, { id: t.id, no: t.no }, { ad: proformaDosyaAdi(tedarikci, g.dosyaAdi), ozet: g.ozet }, denetimEki);
  }
  return ekListesi(db, talepId, teklifId);
}
export async function teklifEkiKaldir(db: Db, talepId: string, teklifId: string, ozet: string): Promise<TeklifEkleriCevabi> {
  await teklifOlmali(db, talepId, teklifId);
  if ((await teklifTutamagi.bagKaldir(db, teklifEkiKaydi(talepId, teklifId), ozet)).length === 0) throw bulunamadi(EK_YOK);
  return ekListesi(db, talepId, teklifId);
}
export async function teklifEkiDosyasi(db: Db, talepId: string, teklifId: string, ozet: string): Promise<IkiliCevap> {
  const akis = await teklifTutamagi.dosyaAkisi(db, teklifEkiKaydi(talepId, teklifId), ozet);
  if (akis === null) throw bulunamadi(EK_YOK);
  return akis;
}
// 5675: teklifi girilmemiş tedarikçinin proforması talepteki isteğine bağlıdır; ilk teklifi yazılınca teklifin eki olur, tedarikçi
// talepten çıkınca bağı düşer. Araya giren teklif varsa dosya doğrudan ona bağlanır.
const tedarikciEkiKaydi = (talepId: string, firmaId: number): string => `teklif:${talepId}:firma-${String(firmaId)}`;
const FIRMA_YOK = 'Tedarikçi bu talepte yok.';
async function tedarikciTalebi(db: Db, talepId: string, firmaId: number): Promise<Talep> {
  const t = await talepOku(db, talepId);
  if (t === null || !t.teklifIstekleri.some((x) => x.firmaId === firmaId)) throw bulunamadi(FIRMA_YOK);
  return t;
}
const tedarikciEkListesi = async (db: Db, talepId: string, firmaId: number): Promise<TeklifEkleriCevabi> =>
  ({ ekler: (await teklifTutamagi.bagliDosyalar(db, tedarikciEkiKaydi(talepId, firmaId))).map(teklifEkiOzeti) });
export async function tedarikciEkleri(db: Db, talepId: string, firmaId: number): Promise<TeklifEkleriCevabi> {
  await tedarikciTalebi(db, talepId, firmaId);
  return tedarikciEkListesi(db, talepId, firmaId);
}
export async function tedarikciEkiBagla(
  db: Db, k: Kullanici, talepId: string, firmaId: number, g: TeklifEkiYazimi, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<TeklifEkleriCevabi> {
  // Teklif kaydıyla sıraya girer: kayıt ekleri taşıdıktan sonra buraya dosya düşmez.
  await s.talepKilitle(db, talepId);
  const t = await tedarikciTalebi(db, talepId, firmaId), teklif = t.teklifler.find((q) => q.firmaId === firmaId);
  if (teklif) return teklifEkiBagla(db, k, talepId, teklif.id, g, denetimEki);
  await teklifTutamagi.dosyaBagla(db, k, { ozet: g.ozet, kayit: tedarikciEkiKaydi(talepId, firmaId), ad: g.dosyaAdi, belgeTuru: null }, TEKLIF_EKI_SINIRI);
  const ad = (await firmaOzetleri(db, [firmaId])).get(firmaId)?.ad ?? 'Tedarikçi';
  await satinAlmaTalebineDosyaEkle(db, k, { id: t.id, no: t.no }, { ad: proformaDosyaAdi(ad, g.dosyaAdi), ozet: g.ozet }, denetimEki);
  return tedarikciEkListesi(db, talepId, firmaId);
}
export async function tedarikciEkiDosyasi(db: Db, talepId: string, firmaId: number, ozet: string): Promise<IkiliCevap> {
  const akis = await teklifTutamagi.dosyaAkisi(db, tedarikciEkiKaydi(talepId, firmaId), ozet);
  if (akis === null) throw bulunamadi(EK_YOK);
  return akis;
}
async function tedarikciEkleriniTasi(db: Db, eskiKayit: string, yeniKayit: string | null, birak: boolean): Promise<void> {
  if (yeniKayit !== null) for (const b of await teklifTutamagi.bagliDosyalar(db, eskiKayit)) await teklifTutamagi.kayittanKaydaBagla(db, eskiKayit, yeniKayit, b.ozet, b.ekleyenId);
  if (birak) await teklifTutamagi.bagKaldir(db, eskiKayit, null);
}
/** Talep yazıldıktan sonra: teklifi yeni giren tedarikçinin dosyaları teklife geçer, isteği kalkanınki düşer. İstek, son kalemi silinince kendiliğinden de kalkar; bu yüzden liste kayıttan okunur. */
async function tedarikciEkleriniEsitle(db: Db, talepId: string, eski: Pick<Talep, 'teklifler' | 'teklifIstekleri'>, teklifler: readonly { id: string; firmaId: number | null }[]): Promise<void> {
  const adaylar = eski.teklifIstekleri.filter((x) => !eski.teklifler.some((q) => q.firmaId === x.firmaId));
  if (adaylar.length === 0) return;
  const kalan = new Set(await s.istekFirmalari(db, talepId));
  for (const { firmaId } of adaylar) {
    const q = teklifler.find((x) => x.firmaId === firmaId);
    if (q || !kalan.has(firmaId)) await tedarikciEkleriniTasi(db, tedarikciEkiKaydi(talepId, firmaId), q ? teklifEkiKaydi(talepId, q.id) : null, true);
  }
}
// 3442-2: talebin çizimi (PDF, 20 MB). Talep eden açarken ya da taslakta ekler; satın alma her adımda görür ve ekler (kurallar.cizimIzni).
const TALEP_CIZIMI_SINIRI = { turler: ['pdf'] as const, azamiBayt: TALEP_CIZIMI_AZAMI_BAYT };
export const talepCizimiKaydi = (talepId: string): string => `talep:${talepId}:cizim`;
async function cizimTalebi(db: Db, k: Kullanici, id: string, istenen: 'oku' | 'yaz'): Promise<Talep> {
  const t = await talepOku(db, id);
  if (t === null) throw bulunamadi(ILETILER.talepYok);
  const sahip = talepSahibiMi(t, k);
  const duzenlenir = talebimDuzenlenirMi(t, { sahip, yaz: false, onayAyari: await sistemAyariOku(db, 'satin-alma.talep-onayi') });
  if (!cizimIzni(k.islemler, sahip, duzenlenir || ilkOnayiBekliyor(t), istenen)) throw yetkiYok(istenen === 'oku' ? ILETILER.cizimGoremez : ILETILER.cizimEklenemez);
  return t;
}
async function cizimIcerikDenetle(db: Db, k: Kullanici, t: Talep, islem: 'ekle' | 'kaldir'): Promise<void> {
  const red = cizimIcerikReddi(t, await sistemAyariOku(db, 'satin-alma.talep-onayi'), islem, talepSahibiMi(t, k));
  if (red !== null) throw gecersiz(red);
}
// 5124: çizim değişince firmaların fiyatı ve gönderilen istek eskir; onayı kaldırılmış talepte çizimi değiştiren de talebi düzenlemiş sayılır.
async function cizimDegisti(db: Db, k: Kullanici, t: Talep): Promise<void> {
  if (!cizimFiyatiEskitirMi(t)) return;
  const kalemIdleri = t.kalemler.map((x) => x.id);
  await s.talepDegisimiYaz(db, t.id, kalemIdleri);
  const gidenler = await s.istekleriYenidenGonder(db, t.id, kalemIdleri);
  if (gidenler.length > 0) await s.hareketEkle(db, t.id, randomUUID(), 'Çizim değişti; teklif isteği yeniden gönderilecek', k.id);
  if (t.durum !== 'talep_onayda') return;
  await duzenleyeniYaz(db, k, t);
  // Onaylayan, ekranında görmediği çizimi onaylamasın: bekleyen talebin sürümü artar, eski ekrandan verilen karar düşer.
  if (talepOnayiHali(t.talepOnaylari ?? []) !== 'bekliyor') return;
  await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, t.id, t.surum), varMi: () => s.talepVarMi(db, t.id), bulunamadiIletisi: ILETILER.talepYok });
  if (!cizimPlanlamayiGeriAlirMi(t.talepOnaylari ?? [], k.id)) return;
  await s.talepOnayiEkle(db, t.id, 'gonder', k.id, '', null, false, null, 'planlama_bekliyor');
  await talepOnayiGorevleriniKapat(db, t.id, { sonuc: 'geri-cekildi', kisiId: k.id }, ['onay']);
  await talepOnayiniBildir(db, k, t, 'planlama');
  await s.hareketEkle(db, t.id, randomUUID(), 'Çizim değişti; 1. onay (planlama) yeniden bekleniyor', k.id);
}
// 3571: satır kaynağıyla (Yüklendi, Çizim Merkezi, Ortak Dosyalar), talepten mi ve kaldırılabilir mi. Klasör yolu yalnız ekleyene (K-b);
// "Yeni revizyon var" talebin çizimlerini gören herkese, yalnız talebe bağlı belge için (karar 3571 a: rol değişmez).
async function cizimListesi(db: Db, k: Kullanici, t: Talep): Promise<TalepCizimleriCevabi> {
  const baglar = await teklifTutamagi.bagliDosyalar(db, talepCizimiKaydi(t.id));
  const kaynaklar = new Map((await s.cizimKaynaklari(db, t.id)).map((x) => [x.ozet, x]));
  const kaldirmalar = await s.cizimKaldirmalari(db, t.id);
  const onayAyari = await sistemAyariOku(db, 'satin-alma.talep-onayi');
  const adlar = await kisiAdlari(db, [...baglar.map((b) => b.ekleyenId), ...kaldirmalar.map((x) => x.kaldiranId)]);
  const guncel = await bagliBelgelerinGuncelRevizyonlari(db, [...kaynaklar.values()].flatMap((x) => (x.belgeId === null ? [] : [x.belgeId])));
  // Aynı belgenin daha yeni revizyonu talepte zaten bağlıysa eski satır "Yeni revizyon var" demez (güncelleme eskisini bırakmış olabilir).
  const bagliRevizyonlar = new Set([...kaynaklar.values()].flatMap((x) => (x.revizyonId === null ? [] : [x.revizyonId])));
  const kodlar = await revizyonKodlari(db, [...kaynaklar.values()].flatMap((x) => (x.belgeId === null ? [] : [{ belgeId: x.belgeId, ozet: x.ozet }])));
  return {
    cizimler: baglar.map((b) => {
      const x = kaynaklar.get(b.ozet);
      const talepten = talepCizimiTaleptenMi(b.ekleyenId, t, x?.kaynakTalepId != null);
      const yeni = x?.belgeId == null ? undefined : guncel.get(x.belgeId);
      const kaynak: TalepCizimi['kaynak'] = x === undefined || x.kaynakTur === 'yuklendi' ? { tur: 'yuklendi' }
        : x.kaynakTur === 'cizim-merkezi' ? {
          tur: 'cizim-merkezi', belgeId: x.belgeId!, revizyonId: x.revizyonId!, revKodu: kodlar.get(`${String(x.belgeId)}:${x.ozet}`) ?? null,
          yeniRevizyon: yeni === undefined || bagliRevizyonlar.has(yeni.revizyonId) ? null : yeni,
        }
        : { tur: 'ortak-dosyalar', klasorYolu: x.ekleyenId === k.id ? x.klasorYolu : null };
      return {
        ...teklifEkiOzeti(b), kaynak, talepten, kaynakTalepNo: x?.kaynakTalepNo ?? null, ekleyenAd: adlar.get(b.ekleyenId) ?? null,
        kaldirmaReddi: cizimIcerikReddi(t, onayAyari, 'kaldir', talepSahibiMi(t, k)) ?? talepCizimiKaldirmaReddi(t, talepten),
      };
    }),
    kaldirilanlar: kaldirmalar.map((x) => ({ ad: x.ad, kaldiranAd: adlar.get(x.kaldiranId) ?? null, zaman: x.zaman })),
  };
}
export async function talepCizimleri(db: Db, k: Kullanici, id: string): Promise<TalepCizimleriCevabi> {
  return cizimListesi(db, k, await cizimTalebi(db, k, id, 'oku'));
}
export async function talepCizimiBagla(db: Db, k: Kullanici, id: string, g: TeklifEkiYazimi): Promise<TalepCizimleriCevabi> {
  const t = await cizimTalebi(db, k, id, 'yaz');
  await cizimIcerikDenetle(db, k, t, 'ekle');
  await teklifTutamagi.dosyaBagla(db, k, { ozet: g.ozet, kayit: talepCizimiKaydi(id), ad: g.dosyaAdi, belgeTuru: null }, TALEP_CIZIMI_SINIRI);
  await s.cizimKaynagiSil(db, id, g.ozet);
  await cizimDegisti(db, k, t);
  return cizimListesi(db, k, t);
}
// 3571: kaynağın kimliğiyle seçim. Kaynak modül kişinin okuma yetkisini kendisi denetler; görünmeyen kayıt 404 (varlık sızdırılmaz).
// Özet ve ad yalnız kaynağın dönüşünden alınır, sonra kaynaktan bağlanır (tür ve boyut talep çizimi sınırıyla).
export async function talepCizimiSec(db: Db, k: Kullanici, id: string, g: TalepCizimiSecimi): Promise<TalepCizimleriCevabi> {
  const t = await cizimTalebi(db, k, id, 'yaz');
  await cizimIcerikDenetle(db, k, t, 'ekle');
  await kaynaktanCizimBagla(db, k, id, g);
  await cizimDegisti(db, k, t);
  return cizimListesi(db, k, t);
}
async function merkezCiziminiBagla(db: Db, k: Kullanici, talepId: string, c: { belgeId: number; revizyonId: number; ad: string; ozet: string }): Promise<string> {
  await teklifTutamagi.kaynaktanBagla(db, { ozet: c.ozet, kayit: talepCizimiKaydi(talepId), ad: merkezCizimiAdi(c.ad), belgeTuru: null }, k.id, TALEP_CIZIMI_SINIRI);
  await s.cizimKaynagiYaz(db, talepId, {
    ozet: c.ozet, kaynakTur: 'cizim-merkezi', belgeId: c.belgeId, revizyonId: c.revizyonId, dosyaId: null, surumSirasi: null, klasorYolu: null, kaynakTalepId: null, ekleyenId: k.id,
  });
  return c.ozet;
}
async function kaynaktanCizimBagla(db: Db, k: Kullanici, talepId: string, g: TalepCizimiSecimi): Promise<string> {
  const kayit = talepCizimiKaydi(talepId);
  if (g.kaynak === 'cizim-merkezi') {
    const c = await kisininYayindakiCizimi(db, k, g.belgeId, g.revizyonId);
    if (c === null) throw bulunamadi(ILETILER.cizimKaynakYok);
    return merkezCiziminiBagla(db, k, talepId, c);
  }
  const d = await kisininGorebildigiDosya(db, k, g.dosyaId, g.surumSirasi);
  if (d === null) throw bulunamadi(ILETILER.cizimKaynakYok);
  await teklifTutamagi.kaynaktanBagla(db, { ozet: d.ozet, kayit, ad: d.ad.slice(-120), belgeTuru: null }, k.id, TALEP_CIZIMI_SINIRI);
  await s.cizimKaynagiYaz(db, talepId, {
    ozet: d.ozet, kaynakTur: 'ortak-dosyalar', belgeId: null, revizyonId: null, dosyaId: d.dosyaId, surumSirasi: d.surumSirasi, klasorYolu: d.klasorYolu, kaynakTalepId: null, ekleyenId: k.id,
  });
  return d.ozet;
}
// Bağ ve kaynak satırı aynı transaction'da kalkar (K3). Satın alma talep edenin çizimini kaldırırsa talep eden notu görür.
export async function talepCizimiKaldir(db: Db, k: Kullanici, id: string, ozet: string): Promise<TalepCizimleriCevabi> {
  const t = await cizimTalebi(db, k, id, 'yaz');
  const bag = (await teklifTutamagi.bagliDosyalar(db, talepCizimiKaydi(id))).find((b) => b.ozet === ozet);
  if (bag === undefined) throw bulunamadi(ILETILER.cizimYok);
  const x = (await s.cizimKaynaklari(db, id)).find((r) => r.ozet === ozet);
  const talepten = talepCizimiTaleptenMi(bag.ekleyenId, t, x?.kaynakTalepId != null);
  await cizimIcerikDenetle(db, k, t, 'kaldir');
  const red = talepCizimiKaldirmaReddi(t, talepten);
  if (red !== null) throw gecersiz(red);
  await teklifTutamagi.bagKaldir(db, talepCizimiKaydi(id), ozet);
  await s.cizimKaynagiSil(db, id, ozet);
  if (talepten && t.acanKisiId !== k.id && t.talepEdenKisiId !== k.id) await s.cizimKaldirmaYaz(db, id, bag.ad, k.id);
  await cizimDegisti(db, k, t);
  return cizimListesi(db, k, t);
}
// Yeni yayındaki revizyon bağlanır; eskisi kaldırılabiliyorsa aynı transaction'da kalkar, değilse (teklif isteğinde gitti) kalır.
export async function talepCizimiGuncelle(db: Db, k: Kullanici, id: string, ozet: string): Promise<TalepCizimleriCevabi> {
  const t = await cizimTalebi(db, k, id, 'yaz');
  const bag = (await teklifTutamagi.bagliDosyalar(db, talepCizimiKaydi(id))).find((b) => b.ozet === ozet);
  const satirlar = await s.cizimKaynaklari(db, id);
  const x = satirlar.find((r) => r.ozet === ozet);
  if (bag === undefined) throw bulunamadi(ILETILER.cizimYok);
  if (x?.kaynakTur !== 'cizim-merkezi' || x.belgeId === null) throw gecersiz(ILETILER.cizimGuncellenmez);
  // Karar 3571 a: belge bu talebe bağlı olduğu için yazabilen (satın alma dahil) Çizim Merkezi'ni okuyamasa da günceller.
  const yeni = await bagliBelgeninYayindakiCizimi(db, x.belgeId);
  if (yeni === null) throw bulunamadi(ILETILER.cizimKaynakYok);
  if (satirlar.some((r) => r.belgeId === x.belgeId && r.revizyonId === yeni.revizyonId)) throw cakisma(ILETILER.cizimGuncel);
  const yeniOzet = await merkezCiziminiBagla(db, k, id, yeni);
  const talepten = talepCizimiTaleptenMi(bag.ekleyenId, t, x.kaynakTalepId !== null);
  if (yeniOzet !== ozet && talepCizimiKaldirmaReddi(t, talepten) === null) {
    await teklifTutamagi.bagKaldir(db, talepCizimiKaydi(id), ozet);
    await s.cizimKaynagiSil(db, id, ozet);
  }
  await cizimDegisti(db, k, t);
  return cizimListesi(db, k, t);
}
export async function talepCizimiDosyasi(db: Db, k: Kullanici, id: string, ozet: string): Promise<IkiliCevap> {
  await cizimTalebi(db, k, id, 'oku');
  const akis = await teklifTutamagi.dosyaAkisi(db, talepCizimiKaydi(id), ozet);
  if (akis === null) throw bulunamadi(ILETILER.cizimYok);
  return akis;
}
// Risk K1: birleşen ya da güncellenen talebin çizimleri hedef talebe kayıttan kayda bağlanır (aynı özet, kopya yok); kaynak satırı
// taşınır. Birleşmede satır kaynak talebi gösterir ("Talepten · <no>"), güncellemede göstermez.
async function cizimleriTasi(db: Db, kaynakId: string, hedefId: string, birlesme: boolean): Promise<void> {
  const kaynaklar = new Map((await s.cizimKaynaklari(db, kaynakId)).map((x) => [x.ozet, x]));
  for (const b of await teklifTutamagi.bagliDosyalar(db, talepCizimiKaydi(kaynakId))) {
    await teklifTutamagi.kayittanKaydaBagla(db, talepCizimiKaydi(kaynakId), talepCizimiKaydi(hedefId), b.ozet, b.ekleyenId);
    const x = kaynaklar.get(b.ozet);
    const kaynakTalepId = birlesme ? (x?.kaynakTalepId ?? kaynakId) : (x?.kaynakTalepId ?? null);
    if (x === undefined && kaynakTalepId === null) continue;
    await s.cizimKaynagiYaz(db, hedefId, {
      ozet: b.ozet, kaynakTur: x?.kaynakTur ?? 'yuklendi', belgeId: x?.belgeId ?? null, revizyonId: x?.revizyonId ?? null, dosyaId: x?.dosyaId ?? null,
      surumSirasi: x?.surumSirasi ?? null, klasorYolu: x?.klasorYolu ?? null, kaynakTalepId, ekleyenId: b.ekleyenId,
    });
  }
}
// Ayrılan kaynak talebin taşınan çizimleri birleşik talepten kalkar; kaynak talepte zaten durur.
async function tasinanCizimleriBirak(db: Db, birlesikId: string, kaynakIdler: readonly string[]): Promise<void> {
  for (const x of await s.cizimKaynaklari(db, birlesikId)) {
    if (x.kaynakTalepId === null || !kaynakIdler.includes(x.kaynakTalepId)) continue;
    await teklifTutamagi.bagKaldir(db, talepCizimiKaydi(birlesikId), x.ozet);
    await s.cizimKaynagiSil(db, birlesikId, x.ozet);
  }
}
// 3571 seçici okumaları: yalnız çizim yazabilen (satın almayı yazan ya da talep açan) açar; kaynak kişinin kendi yetkisiyle süzer.
async function projeCizimleri(db: Db, k: Kullanici, projeler: readonly number[]): Promise<ProjeCizimi[]> {
  const sonuc: ProjeCizimi[] = [];
  for (const id of projeler) {
    const dosyalar = (await kisininKayitKlasoruDosyalari(db, k, 'proje', id))?.filter(projeCizimiMi) ?? [];
    const p = dosyalar.length === 0 ? null : await projeGetir(db, id);
    if (p === null) continue;
    sonuc.push(...dosyalar.map((d) => ({ dosyaId: d.dosyaId, surumSirasi: d.surumSirasi, ad: d.ad, klasorYolu: d.altYol, projeKodu: p.kod, dar: d.dar })));
  }
  return sonuc.slice(0, PROJE_CIZIMI_EN_COK);
}
export async function cizimSecicisi(db: Db, k: Kullanici, q: CizimSeciciSorgusu): Promise<CizimSeciciCevabi> {
  const ara = q.ara === undefined || q.ara === '' ? null : q.ara;
  const bulunan = await kisininSecebildigiCizimler(db, k, ara);
  if (bulunan === null && !k.islemler.includes('sayfa.ortak-dosyalar')) throw bulunamadi(ILETILER.cizimKaynakYok);
  let nolar = q.malzeme === undefined ? [] : q.malzeme.split(',').map(Number);
  let emirler = q.emir === undefined ? [] : q.emir.split(',').map(Number);
  let projeler = q.proje === undefined ? [] : [Number(q.proje)];
  if (q.talep !== undefined) {
    const t = await cizimTalebi(db, k, q.talep, 'yaz');
    const katalog = t.kalemler.flatMap((x) => (x.katalogId === null ? [] : [x.katalogId]));
    nolar = [...nolar, ...(katalog.length === 0 ? [] : await s.katalogMalzemeNolari(db, katalog)).flatMap((r) => (r.no === null ? [] : [r.no]))];
    nolar = [...nolar, ...(await s.kalemBaglariOku(db, [t.id])).flatMap((b) => (b.uygulananMalzemeNo === null ? [] : [b.uygulananMalzemeNo]))];
    emirler = [...emirler, ...[t.uretimEmriId, ...(await s.kalemTerminEmirleriOku(db, [t.id])).map((x) => x.uretimEmriId)].flatMap((e) => (e == null ? [] : [e]))];
    if (t.projeId != null) projeler = [...projeler, t.projeId];
  }
  // Emrin parçası kalemde zaten yazıyorsa öneri kalemin adıyla kalır; emir numarası yalnız emirden gelen parçada görünür.
  const emirdenGelen = new Map<number, string>();
  for (const e of (await uretimEmriOzetleri(db, emirler)).values()) if (e.malzemeNo !== null && !nolar.includes(e.malzemeNo)) emirdenGelen.set(e.malzemeNo, e.emirNo);
  const oneriler = await kisininMalzemeCizimleri(db, k, [...new Set([...nolar, ...emirdenGelen.keys()])]);
  projeler = [...new Set([...projeler, ...(await emirlerinProjeleri(db, emirler)).values()])];
  return {
    projeCizimleri: await projeCizimleri(db, k, projeler),
    oneriler: [...oneriler.entries()].flatMap(([no, l]) => l.map((c) => ({
      belgeId: c.belgeId, revizyonId: c.revizyonId, ad: c.ad, revKodu: c.revKodu, pdf: c.dosyaTuru === 'pdf', malzemeNo: no, kullanim: c.kullanim, emirNo: emirdenGelen.get(no) ?? null,
    }))),
    bulunan: (bulunan ?? []).map((b) => ({ belgeId: b.id, revizyonId: b.revizyonId, ad: b.ad, revKodu: b.revKodu, pdf: b.dosyaTuru === 'pdf', malzemeNo: null, kullanim: null, emirNo: null })),
  };
}
export async function seciciKlasorleri(db: Db, k: Kullanici): Promise<SeciciKlasorlerCevabi> {
  const l = await kisininSecebildigiKlasorler(db, k);
  if (l === null) throw bulunamadi(ILETILER.cizimKaynakYok);
  return { klasorler: l };
}
export async function seciciDosyalari(db: Db, k: Kullanici, klasorId: number, ara: string | undefined): Promise<SeciciDosyalariCevabi> {
  const l = await kisininKlasorDosyalari(db, k, klasorId, ara ?? null);
  if (l === null) throw bulunamadi(ILETILER.cizimKaynakYok);
  return { dosyalar: l.map((d) => ({ dosyaId: d.dosyaId, ad: d.ad, surumSirasi: d.surumSirasi, boyut: d.boyut, pdf: /\.pdf$/i.test(d.ad), dar: d.dar })) };
}
// Silinen teklifin ekleri bağsız kalır; dosya modülü bağsız dosyayı kendi süresinde temizler.
async function teklifEkleriniBirak(db: Db, talepId: string, teklifIdler: readonly string[]): Promise<void> {
  for (const id of teklifIdler) await teklifTutamagi.bagKaldir(db, teklifEkiKaydi(talepId, id), null);
}

// Dış operasyonlar (kart #542): fason iş emirleri üretim emirlerinden; firma adı finanstan, gecikme kuraldan.
// 2428: her satır dış işlem emrini (no, durum) taşır; stoktaki partinin belgeleri ayrı listededir (emir satırlarının hesabı aynen kalır).
export async function disOperasyonlar(db: Db): Promise<DisOperasyonlarCevabi> {
  const liste = await fasonIsEmirleri(db);
  const dieler = await dieListesi(db);
  const emirBelgesi = new Map(dieler.flatMap((d) => (d.kaynak.tur === 'emir' ? [[d.kaynak.isEmriId, d] as const] : [])));
  const partiler = dieler.filter((d) => d.kaynak.tur === 'parti');
  const firmalar = await firmaOzetleri(db, [...new Set([...liste, ...partiler].flatMap((x) => (x.firmaId === null ? [] : [x.firmaId])))]);
  const sonrakiFirmalar = await firmaOzetleri(db, [...new Set(liste.flatMap((x) => (x.sonrakiFirmaId === null ? [] : [x.sonrakiFirmaId])))]);
  const gun = await s.bugun(db);
  // 1849 (C17): gidiş kaydıyla aynı sıra kuralı; ekran sırası gelmemiş adımda "Gönder"i kapatır, sunucu yine reddeder.
  const gonderim = await fasonGonderimleri(db, liste.map((x) => ({ isEmriId: x.isEmriId, uretimEmriId: x.uretimEmriId, adet: x.adet })));
  const plan = await fasonPlanGunleriOku(db, liste.map((x) => x.isEmriId));
  const satirlar = new Map((await s.fasonSiparisSatirlari(db, liste.map((x) => x.isEmriId))).map((r) => [r.isEmriId, r]));
  const partiSatirlari = new Map((await s.dieSiparisSatirIdleri(db, partiler.map((d) => d.id))).map((r) => [r.dieId, r.id]));
  const firmaIdleri = [...new Set(liste.flatMap((x) => (x.firmaId === null ? [] : [x.firmaId])))];
  const kutular = fasonKonumuCozucu === null || firmaIdleri.length === 0 ? new Map<number, number>() : await fasonKonumuCozucu(db, firmaIdleri);
  const haller = await hizmetParcaHalleri(db, liste.map((x) => x.isEmriId));
  return {
    hazir: true,
    operasyonlar: liste.map(({ ilkGidis, donusler, kontrolTuru, sonrakiFason, sonrakiFirmaId, ...x }) => {
      const yol = fasonYolu(kontrolTuru, sonrakiFason);
      const kalan = fasonKalani(x.adet, x.gonderilen, x.donen, x.hurda);
      const belge = emirBelgesi.get(x.isEmriId);
      const siparisSatiri = satirlar.get(x.isEmriId);
      // 3257 a: siparişe girilen teslim tarihi esastır, yoksa adımın termin günü; plan da böyle okur.
      const termin = siparisSatiri?.termin ?? x.termin;
      return {
        ...x, termin, teslimYeri: yol.dogrudanSonrakiFirmaya ? (sonrakiFirmaId === null ? 'Sonraki firma' : (sonrakiFirmalar.get(sonrakiFirmaId)?.ad ?? 'Sonraki firma')) : 'TMI', kaynaktaMuayene: kontrolTuru === 'kaynakta',
        gerceklesenGidis: ilkGidis, firmaAdi: x.firmaId === null ? null : (firmalar.get(x.firmaId)?.ad ?? null), ...(x.firmaId === null ? { firmaBekleniyor: true } : {}),
        planlananGidis: plan.get(x.isEmriId)?.gidis ?? null, siparisSatirId: siparisSatiri?.id ?? null,
        siparis: siparisSatiri === undefined ? null : { id: siparisSatiri.siparisId, no: siparisSatiri.siparisNo },
        fasonKonumId: x.firmaId === null ? null : (kutular.get(x.firmaId) ?? null),
        gecikmeGun: gecikmeGunu(termin, x.ilkDonus, gun), gecikmeSonDonus: sonDonusGecikmesi(termin, x.sonDonus, kalan, gun),
        gecikmeAgirlikli: agirlikliGecikme(termin, donusler, kalan, gun), sirada: gonderim.get(x.isEmriId)?.siradaki ?? false,
        dieId: belge?.id ?? null, dieNo: belge?.no ?? null, durum: belge?.durum ?? null,
        ...((h) => (h === undefined ? {} : { parcaHali: h }))(haller.get(x.isEmriId)),
      };
    }),
    partiOperasyonlari: partiler.map((d) => {
      const donusler = d.hareketler.filter((h) => h.yon === 'donus');
      const kalan = fasonKalani(d.adet ?? 0, d.gonderilen, d.donen, d.hurda);
      return {
        ...d, firmaAdi: d.firmaId === null ? null : (firmalar.get(d.firmaId)?.ad ?? null), siparisSatirId: partiSatirlari.get(d.id) ?? null,
        gecikmeGun: sonDonusGecikmesi(d.termin, donusler.at(-1)?.zaman ?? null, kalan, gun),
      };
    }),
  };
}
// 2428: dış işlem emri ayrıntısı ve satın alma bağı. Belge üretimden okunur (yoksa 404); bağlı kalemler ve sipariş satırları satın almanındır.
export async function disOperasyonAyrintisi(db: Db, dieId: number): Promise<DisOperasyonAyrintisiCevabi> {
  const d = await dieOku(db, dieId);
  const isEmriId = d.kaynak.tur === 'emir' ? d.kaynak.isEmriId : null;
  const firma = d.firmaId === null ? null : (await firmaOzetleri(db, [d.firmaId])).get(d.firmaId);
  const talepKalemleri = (await s.dieTalepKalemleri(db, d.id, isEmriId)).map((x) => ({ ...x, miktar: x.miktar === null ? null : sade(x.miktar) }));
  const siparisSatirlari = (await s.dieSiparisSatirlari(db, d.id, isEmriId)).map((x) => ({ ...x, miktar: sade(x.miktar) }));
  return { disIslemEmri: d, firmaAdi: firma?.ad ?? null, talepKalemleri, siparisSatirlari };
}
// Fason grafikleri: gerçekleşen geçmiş (son `sonGun` günde başlayan) kırılımda ve firma bazında termin uyumu; adlar kendi sahibinden.
export async function fasonSureleri(db: Db, sonGun: number): Promise<FasonSureleriCevabi> {
  const gecmis = await fasonGecmisi(db, { sonGun });
  const kirilimlar = fasonKirilimlari(fasonSureOrnekleri(gecmis));
  const uyum = fasonTerminUyumu(gecmis);
  const firmalar = await firmaOzetleri(db, [...new Set([...kirilimlar.map((k) => k.firmaId), ...uyum.map((u) => u.firmaId)])]);
  const malzemeler = await malzemeOzetleri(db, kirilimlar.flatMap((k) => (k.malzemeNo === null ? [] : [k.malzemeNo])));
  const tipler = await operasyonTipleri(db, { pasiflerDahil: true });
  const tipAdi = new Map(tipler.map((t) => [t.id, t.ad]));
  return {
    sureler: kirilimlar.map((k) => ({
      ...k, malzemeAdi: k.malzemeNo === null ? null : (malzemeler.get(k.malzemeNo)?.ad ?? malzemeler.get(k.malzemeNo)?.kod ?? null),
      operasyonAdi: tipAdi.get(k.operasyonTipiId) ?? null, firmaAdi: firmalar.get(k.firmaId)?.ad ?? null,
    })),
    terminUyumu: uyum.map((u) => ({ ...u, firmaAdi: firmalar.get(u.firmaId)?.ad ?? null })),
  };
}

// Plan için fason süresi tahmini (sorgularla aynı sırada, takvim günü); veri yoksa null. Yetki denetlemez, yalnız okur; geçmişi tek okumada alır.
export async function fasonSuresiTahminleri(
  db: Db, sorgular: readonly { malzemeNo: number; operasyonTipiId: number | null; firmaId: number; adet: number }[],
): Promise<(number | null)[]> {
  if (!sorgular.some((q) => q.operasyonTipiId !== null)) return sorgular.map(() => null);
  const tek = (l: Set<number>): number | undefined => (l.size === 1 ? [...l][0] : undefined);
  const gecmis = await fasonGecmisi(db, { firmaId: tek(new Set(sorgular.map((q) => q.firmaId))), malzemeNo: tek(new Set(sorgular.map((q) => q.malzemeNo))) });
  const ornekler = fasonSureOrnekleri(gecmis);
  return sorgular.map((q) => (q.operasyonTipiId === null ? null : fasonSuresiTahmini(ornekler, { ...q, operasyonTipiId: q.operasyonTipiId })));
}
export async function menuSayaclari(db: Db, k: Kullanici): Promise<Record<string, number | null>> {
  const var_ = (i: (typeof k.islemler)[number]) => k.islemler.includes(i);
  const n = await s.menuSayilari(db);
  // 4417: "Bugün" (is-kutusu) maddesi kalktı; anahtarı yok. Stok'un aynı adlı sayacı stok modülünündür.
  return {
    'dis-operasyonlar': null,
    // Talepler listesini okuma ucu talep açma işlemi ister; listeyi açamayana sayısı da gitmez.
    talepler: var_(ISLEM.oku) && var_(ISLEM.talepAc) ? n.acik : null,
    onaylar: var_(ISLEM.onayla) ? n.onayda : null,
    malzemeler: var_(ISLEM.oku) ? n.katalog : null,
    tedarikciler: var_(ISLEM.oku) ? n.tedarikci : null,
    raporlar: null,
    ayarlar: null,
  };
}


// ---- Logo bağlantısı (#205 karar 1): yalnız logo modülü çağırır; yetki denetlemez, çağıranın işlemini kullanır.
export interface LogoyaGidecekSiparis {
  id: number; no: string; tarih: string; firmaId: number; paraBirimi: string; kur: string | null; iskontoYuzdesi: string; termin: string | null;
  durum: 'bekliyor' | 'hata';
  // 3315: talebin projesi; Logo'ya proje koduyla açılır.
  projeId: number | null;
  satirlar: { satirId: number; stokKodu: string | null; hizmet: boolean; miktar: string; birim: string; birimFiyat: string }[];
}
// Düzenlemede Logo'daki kayıt ve satır numaraları da gelir; numarası boş satır Logo'ya yeni eklenir. Kaldırılan satırlar açık listededir.
export interface LogoyaGuncellemeGidecekSiparis extends Omit<LogoyaGidecekSiparis, 'satirlar'> {
  logoKayitNo: string; kaldirilanSatirRefleri: string[];
  satirlar: (LogoyaGidecekSiparis['satirlar'][number] & { logoSatirRef: string | null })[];
}
// Kuyruktaki (bekliyor ve hata) siparişler en eskiden; kayıtsız tedarikçinin siparişi gelmez. Stok kodu malzeme kartındandır.
export async function logoyaGidecekSiparisler(db: Db, sinir: number): Promise<LogoyaGidecekSiparis[]> {
  return (await logoKuyrugu(db, sinir, 'gonderim')).map(({ logoKayitNo: _k, kaldirilanSatirRefleri: _s, bekletmeIstegi: _b, ...x }) => ({ ...x, satirlar: x.satirlar.map(({ logoSatirRef: _r, ...r }) => r) }));
}
export async function logoyaGuncellemeGidecekSiparisler(db: Db, sinir: number): Promise<LogoyaGuncellemeGidecekSiparis[]> {
  return (await logoKuyrugu(db, sinir, 'guncelleme')).map(({ bekletmeIstegi: _b, ...x }) => ({ ...x, logoKayitNo: x.logoKayitNo! }));
}
// 2966-1 b: Logo'da beklet / serbest bırak; gövde düzenlemeyle aynıdır, istek ayrıca gelir.
export interface LogoyaBekletmeGidecekSiparis extends LogoyaGuncellemeGidecekSiparis { istek: 'beklet' | 'serbest' }
export async function logoyaBekletmeGidecekSiparisler(db: Db, sinir: number): Promise<LogoyaBekletmeGidecekSiparis[]> {
  return (await logoKuyrugu(db, sinir, 'bekletme')).flatMap(({ bekletmeIstegi, ...x }) =>
    (bekletmeIstegi === null ? [] : [{ ...x, logoKayitNo: x.logoKayitNo!, istek: bekletmeIstegi }]));
}
export async function siparisLogoBekletmeSonucu(db: Db, id: number, istek: 'beklet' | 'serbest', sonuc: { tamam: true } | { hata: string }): Promise<void> {
  await s.siparisLogoBekletmeSonucuYaz(db, id, istek, 'hata' in sonuc ? logoHatasi(sonuc.hata) : null);
}
async function logoKuyrugu(db: Db, sinir: number, kuyruk: 'gonderim' | 'guncelleme' | 'bekletme') {
  const siparisler = await s.logoyaGidecekSiparislerOku(db, sinir, kuyruk);
  const kalemler = await s.logoSiparisKalemleriOku(db, siparisler.map((x) => x.id));
  const kartlar = await malzemeOzetleri(db, kalemler.flatMap((k) => (k.malzemeNo === null ? [] : [k.malzemeNo])));
  return siparisler.map((x) => ({
    ...x, kur: sade(x.kur), iskontoYuzdesi: sade(x.iskontoYuzdesi),
    satirlar: kalemler.filter((k) => k.siparisId === x.id).map((k) => {
      const kart = k.malzemeNo === null ? undefined : kartlar.get(k.malzemeNo);
      return {
        satirId: k.satirId, stokKodu: kart?.kod ?? null, hizmet: kart?.tur === 'hizmet', miktar: sade(k.miktar), birim: k.birim, birimFiyat: sade(k.birimFiyat),
        logoSatirRef: k.logoSatirRef,
      };
    }),
  }));
}
const logoHatasi = (h: string): string => (h.trim() === '' ? 'Logo hata metni vermedi.' : h.trim().slice(0, 2000));
// Başarıda kayıt ve satır numaraları yazılır; aynı sonuç ikinci kez gelirse değişmez. Sipariş yoksa ya da başka kayıt numarasıyla
// gönderilmişse ya da satır siparişte yoksa hata atılır (çağıranın işlemi geri sarar).
export async function siparisLogoSonucu(db: Db, id: number, sonuc: { kayitNo: string; satirlar: { satirId: number; logoSatirRef: string }[]; yer?: s.LogoYeri } | { hata: string }): Promise<void> {
  if ('hata' in sonuc) { await s.siparisLogoHatasiYaz(db, id, logoHatasi(sonuc.hata)); return; }
  // 4217 D2b (Risk 7): gruptaki siparişe tek başına sonuç gelirse sessiz geri sarma değil, açık ileti (kontrollü gönderimle bakılır).
  if (await s.siparisGruptaMi(db, id)) throw gecersiz(`Sipariş ${String(id)} bir sipariş grubunda; Logo kaydı grubun fişidir. Logo'da kontrol edilmeli (kontrollü gönderim).`);
  const sip = await s.siparisLogoBasarisiYaz(db, id, sonuc.kayitNo, sonuc.yer);
  // 4658 D2: gönderimi sürerken düzenlemeye açılan siparişin kaydı izine yazılır, iptali kuyruğa girer.
  if (sip === null && (await s.iptalIzineLogoBasarisiYaz(db, id, sonuc.kayitNo, sonuc.yer)) !== null) return;
  if (sip === null) throw gecersiz(`Sipariş ${id} bulunamadı ya da başka bir Logo kaydıyla gönderilmiş.`);
  for (const r of sonuc.satirlar) {
    if (!(await s.siparisSatiriLogoRefYaz(db, sip, r.satirId, r.logoSatirRef))) throw gecersiz(`Sipariş satırı ${r.satirId} bu siparişte yok.`);
  }
}
// 4217 D2b: sipariş grubunun tek fişi. Kimlik grubun sayı kimliği, numara grup no; satırlar üyelerin satırları (sipariş sırasıyla), başlık
// alanları üyelerde aynıdır (kural); farklı çıkarsa grup gitmez, hata yazılır. Termin üyelerin en erkeni (satır termini başlıktan gider).
export async function logoyaGidecekSiparisGruplari(db: Db, sinir: number): Promise<LogoyaGidecekSiparis[]> {
  const gruplar = await s.logoyaGidecekGruplarOku(db, sinir);
  if (gruplar.length === 0) return [];
  const uyeler = await s.grupUyeLogoBasliklari(db, gruplar.map((g) => g.id));
  const kalemler = await s.logoSiparisKalemleriOku(db, uyeler.map((u) => u.id));
  const kartlar = await malzemeOzetleri(db, kalemler.flatMap((k) => (k.malzemeNo === null ? [] : [k.malzemeNo])));
  const cikti: LogoyaGidecekSiparis[] = [];
  for (const g of gruplar) {
    const u = uyeler.filter((x) => x.grupId === g.id);
    if (u.length === 0) continue;
    if (grupBaslikFarki(u)) { await s.siparisGrubuLogoHatasiYaz(db, g.sayiId, SIPARIS_GRUBU_ILETILERI.kurIskonto); continue; }
    const terminler = u.flatMap((x) => (x.termin === null ? [] : [x.termin])).sort();
    cikti.push({
      id: g.sayiId, no: g.no, tarih: g.tarih, firmaId: g.firmaId, paraBirimi: g.paraBirimi, kur: sade(u[0]!.kur), iskontoYuzdesi: sade(u[0]!.iskontoYuzdesi),
      termin: terminler[0] ?? null, durum: g.durum, projeId: g.projeId,
      satirlar: u.flatMap((x) => kalemler.filter((k) => k.siparisId === x.id)).map((k) => {
        const kart = k.malzemeNo === null ? undefined : kartlar.get(k.malzemeNo);
        return { satirId: k.satirId, stokKodu: kart?.kod ?? null, hizmet: kart?.tur === 'hizmet', miktar: sade(k.miktar), birim: k.birim, birimFiyat: sade(k.birimFiyat) };
      }),
    });
  }
  return cikti;
}
// Başarıda grubun kayıt numarası ve üye satırlarının Logo numaraları yazılır, üyelerin tek başına kuyruğu düşer; aynı sonuç ikinci kez
// değiştirmez. Grup yoksa, ayrıldıysa ya da başka numarayla gönderilmişse ya da satır grupta yoksa hata atılır (çağıranın işlemi geri sarar).
export async function siparisGrubuLogoSonucu(db: Db, sayiId: number, sonuc: { kayitNo: string; satirlar: { satirId: number; logoSatirRef: string }[]; yer?: s.LogoYeri } | { hata: string }): Promise<void> {
  if ('hata' in sonuc) { await s.siparisGrubuLogoHatasiYaz(db, sayiId, logoHatasi(sonuc.hata)); return; }
  const g = await s.siparisGrubuLogoBasarisiYaz(db, sayiId, sonuc.kayitNo, sonuc.yer);
  if (g === null) throw gecersiz(`Sipariş grubu ${String(sayiId)} bulunamadı, ayrılmış ya da başka bir Logo kaydıyla gönderilmiş.`);
  for (const r of sonuc.satirlar) {
    if (!(await s.grupSatiriLogoRefYaz(db, g.id, r.satirId, r.logoSatirRef))) throw gecersiz(`Sipariş satırı ${String(r.satirId)} bu grupta yok.`);
  }
  await s.grupUyeleriniLogoKuyrugundanCikar(db, g.id);
}
// 4217 D2b (Risk 7): Logo giden izi (niyet, deneme ya da kayıt) kablolamayla gelir; bağ yokken iz yok sayılır (Logo modülü kapalı).
export type SiparisLogoIzCozucusu = (db: Db, belge: 'siparis' | 'siparis-grubu', idler: readonly number[]) => Promise<Set<number>>;
let siparisLogoIzCozucu: SiparisLogoIzCozucusu = async () => new Set();
export function siparisLogoIzCozucusuKaydet(cozucu: SiparisLogoIzCozucusu): void { siparisLogoIzCozucu = cozucu; }
// Düzenleme başarısında yeni satırların Logo numaraları yazılır. Sipariş bu arada iptal kuyruğuna girdiyse sonuç yok sayılır (iptal gider).
export async function siparisLogoGuncellemeSonucu(db: Db, id: number, sonuc: { satirlar: { satirId: number; logoSatirRef: string }[] } | { hata: string }): Promise<void> {
  const sip = await s.siparisLogoGuncellemeSonucuYaz(db, id, 'hata' in sonuc ? logoHatasi(sonuc.hata) : null);
  if (sip === null || 'hata' in sonuc) return;
  for (const r of sonuc.satirlar) {
    if (!(await s.siparisSatiriLogoRefYaz(db, sip, r.satirId, r.logoSatirRef))) throw gecersiz(`Sipariş satırı ${r.satirId} bu siparişte yok.`);
  }
}
// ---- Logo talep fişi ve karşılama (#205 S3 b, kart #790): yalnız logo modülü çağırır; yetki denetlemez, çağıranın işlemini kullanır.
export interface LogoyaGidecekTalep {
  id: number; no: string; tarih: string; ihtiyacTarihi: string | null; durum: 'bekliyor' | 'hata';
  // 3315: talebin projesi; Logo'ya proje koduyla gider.
  projeId: number | null;
  // 4667: kalemin kartı hizmet kartıysa true; Logo'da talep satırı hizmet türüyle yazılır.
  satirlar: { satirId: number; stokKodu: string | null; hizmet: boolean; miktar: string; birim: string }[];
}
// 4540 (6): Logo rozeti için talebin Logo kayıt numarası (sayı kimliğiyle).
export function talepLogoKayitNolari(db: Db, sayilar: readonly number[]): Promise<Map<number, string>> {
  return s.talepLogoKayitNolari(db, sayilar);
}
export async function logoyaGidecekTalepler(db: Db, sinir: number): Promise<LogoyaGidecekTalep[]> {
  const talepler = await s.logoyaGidecekTaleplerOku(db, sinir);
  const kalemler = await s.logoTalepKalemleriOku(db, talepler.map((x) => x.id));
  const kartlar = await malzemeOzetleri(db, kalemler.flatMap((k) => (k.malzemeNo === null ? [] : [k.malzemeNo])));
  return talepler.map((x) => ({
    ...x,
    satirlar: kalemler.filter((k) => k.talepId === x.id).map((k) => {
      const kart = k.malzemeNo === null ? undefined : kartlar.get(k.malzemeNo);
      return { satirId: k.satirId, stokKodu: kart?.kod ?? null, hizmet: kart?.tur === 'hizmet', miktar: sade(k.miktar), birim: k.birim };
    }),
  }));
}
export async function talepLogoSonucu(db: Db, id: number, sonuc: { kayitNo: string; satirlar: { satirId: number; logoSatirRef: string }[]; yer?: s.LogoYeri } | { hata: string }): Promise<void> {
  if ('hata' in sonuc) { await s.talepLogoHatasiYaz(db, id, logoHatasi(sonuc.hata)); return; }
  const t = await s.talepLogoBasarisiYaz(db, id, sonuc.kayitNo, sonuc.yer);
  if (t === null) throw gecersiz(`Talep ${id} bulunamadı ya da başka bir Logo kaydıyla gönderilmiş.`);
  // Fiş yoldayken onay kaldırılmış olabilir; Logo'daki kayıt eski içeriktir ve geri alınmaz.
  if (t.durum === 'talep_onayda') await s.hareketEkle(db, t.talepId, randomUUID(), `Logo fişi (${sonuc.kayitNo}) onay kaldırılmadan önceki içerikle gitti`, null);
  for (const r of sonuc.satirlar) {
    if (!(await s.talepKalemiLogoRefYaz(db, t.talepId, r.satirId, r.logoSatirRef))) throw gecersiz(`Talep satırı ${r.satirId} bu talepte yok.`);
  }
}
// 4431 D2: Logo devir bağı (logo modülünün otomatik alması, aynı transaction). Kayıt kilitlenir, kilitten sonra yeniden okunur ve eşleme yeniden
// kurulur: kilitsiz okumayla arada değişen kayıt bağlanmaz (Risk ek 2). Siparişte eşleme dışında Logo numaralı satır varsa (tamamı gelmiş satır)
// bağlanmaz: eski dönem numarası yeni dönemde başka satırdır, düzenleme ve kapatma onu kullanırdı. Bağlanamazsa null; tekil ihlal fırlar.
export interface LogoDevirBagi { coreId: number; eskiKayitNo: string; yeniKayitNo: string; yer: { firma: number; donem: number }; metin: string; kisiId: number | null }
export type LogoDevirEslemesi = (taze: s.LogoBagliAcikKayit) => readonly { satirId: number; ref: string }[] | null;
// bosalan: Logo satır numarası kalkan (siparişe geçmiş) talep kalemleri; karşılamaları kuyruktan düşer, Logo'da elle (Risk 4431 U3).
export interface LogoDevirSonucu { esleme: readonly { satirId: number; ref: string }[]; bosalan: readonly { satirId: number; eskiRef: string }[] }
export const LOGO_DEVIR_BOSALAN = (n: number) => ` ${String(n)} kalemin Logo satır bağı kalktı (siparişe geçmiş); karşılaması Logo'da elle yapılır.`;
export async function siparisLogoDevriniBagla(db: Db, firmaId: number, g: LogoDevirBagi, esle: LogoDevirEslemesi): Promise<LogoDevirSonucu | null> {
  if (!(await s.siparisLogoBaginiKilitle(db, g.coreId, g.eskiKayitNo))) return null;
  const [taze] = await s.logoBagliAcikSiparisler(db, firmaId, g.coreId);
  const esleme = taze === undefined ? null : esle(taze);
  if (esleme === null || (await s.eslemeDisiLogoSatiriVar(db, g.coreId, esleme.map((x) => x.satirId)))) return null;
  const p = await s.siparisLogoDevriYaz(db, g.coreId, g.yeniKayitNo, g.yer);
  if (p === null) return null;
  await s.siparisSatirLogoRefleriniYaz(db, p.talepId, p.teklifId, esleme);
  await s.hareketEkle(db, p.talepId, randomUUID(), g.metin, g.kisiId);
  return { esleme, bosalan: [] };
}
export async function talepLogoDevriniBagla(db: Db, g: LogoDevirBagi, esle: LogoDevirEslemesi): Promise<LogoDevirSonucu | null> {
  if (!(await s.talepLogoBaginiKilitle(db, g.coreId, g.eskiKayitNo))) return null;
  const [taze] = await s.logoBagliAcikTalepler(db, g.coreId);
  const esleme = taze === undefined ? null : esle(taze);
  if (esleme === null) return null;
  const t = await s.talepLogoDevriYaz(db, g.coreId, g.yeniKayitNo, g.yer);
  if (t === null) return null;
  const bosalan = await s.talepKalemiLogoRefleriniYaz(db, t.talepId, esleme);
  await s.hareketEkle(db, t.talepId, randomUUID(), bosalan.length === 0 ? g.metin : `${g.metin}${LOGO_DEVIR_BOSALAN(bosalan.length)}`, g.kisiId);
  return { esleme, bosalan };
}
export interface LogoyaGidecekKarsilama extends s.LogoBagDamgasi {
  siparisSatirId: number; siparisKayitNo: string; talepSatirRef: string; siparisSatirRef: string; miktar: string; stokKodu: string; birim: string; firmaId: number;
  talepLogoFirma: number | null; talepLogoDonem: number | null; talepLogoZamani: Date | null;
}
// Stok kodu olmayan kartın satırı gelmez (Logo malzemesiz karşılama yapmaz).
export async function logoyaGidecekKarsilamalar(db: Db, sinir: number): Promise<LogoyaGidecekKarsilama[]> {
  const satirlar = await s.logoyaGidecekKarsilamalarOku(db, sinir);
  const kartlar = await malzemeOzetleri(db, satirlar.map((x) => x.malzemeNo));
  return satirlar.flatMap(({ malzemeNo, ...x }) => {
    const kod = kartlar.get(malzemeNo)?.kod ?? null;
    return kod === null ? [] : [{ ...x, miktar: sade(x.miktar), stokKodu: kod }];
  });
}
export const talepLogoyaGonderilmeyecek = (db: Db, idler: readonly number[]): Promise<void> => s.taleplerLogoyaGonderilmeyecek(db, idler);
export async function karsilamaLogoSonucu(db: Db, siparisSatirId: number, sonuc: { karsilamaRef: string } | { hata: string }): Promise<void> {
  if ('hata' in sonuc) { await s.karsilamaLogoHatasiYaz(db, siparisSatirId, logoHatasi(sonuc.hata)); return; }
  if (!(await s.karsilamaLogoBasarisiYaz(db, siparisSatirId, sonuc.karsilamaRef))) {
    throw gecersiz(`Sipariş satırı ${siparisSatirId} bulunamadı ya da başka bir Logo karşılamasıyla gönderilmiş.`);
  }
}
export interface LogoyaKapatmaGidecekSiparis extends s.LogoBagDamgasi { id: number; no: string; logoKayitNo: string; satirRefleri: string[] }
export function logoyaKapatmaGidecekSiparisler(db: Db, sinir: number): Promise<LogoyaKapatmaGidecekSiparis[]> {
  return s.logoyaKapatmaGidecekSiparislerOku(db, sinir);
}
export async function siparisLogoKapatmaSonucu(db: Db, id: number, sonuc: { tamam: true } | { hata: string }): Promise<void> {
  await s.siparisLogoKapatmaSonucuYaz(db, id, 'hata' in sonuc ? logoHatasi(sonuc.hata) : null);
}
export function logoyaIptalGidecekSiparisler(db: Db, sinir: number): Promise<({ id: number; no: string; logoKayitNo: string } & s.LogoBagDamgasi)[]> {
  return s.logoyaIptalGidecekSiparislerOku(db, sinir);
}
export async function siparisLogoIptalSonucu(db: Db, id: number, sonuc: { tamam: true } | { hata: string }): Promise<void> {
  await s.siparisLogoIptalSonucuYaz(db, id, 'hata' in sonuc ? logoHatasi(sonuc.hata) : null);
}

// Kart #435: stoğun karşılayamadığı istekler iş kutusunda salt okunur görünür. Stok satın almayı ithal ettiği için satın alma stoğu
// ithal edemez (ADR 0006): kaynak stoktan gelir, sunucu açılışında kablolama kaydeder. Kayıtsız süreç sessizce boş dönmez, açık hata atar.
const STOK_YOK_SINIRI = 100;
export interface StokYokKaynagi {
  id: number; no: string; malzemeId: number; miktar: string; birim: string | null; uretimEmriId: number | null; acilma: string;
}
// 1647: sipariş satırı ilk yazıldığında kalemin malzemesinin yürürlükteki parça revizyonunu taşır. Revizyonun sahibi değişiklik
// yönetimidir ve bu modülü okur; bağı kablolama.ts kurar. Bağ yoksa ya da parçanın revizyonu yoksa boş kalır; sonra yazılmaz:
// yalnız bu kayıtta açılan satır (oncekiler dışı) yazılır (2881 Test B1).
export type ParcaRevizyonuCozucusu = (db: Db, malzemeNolari: readonly number[]) => Promise<Map<number, string>>;
let parcaRevizyonuCozucu: ParcaRevizyonuCozucusu = async () => new Map();
export function parcaRevizyonuCozucusuKaydet(cozucu: ParcaRevizyonuCozucusu): void { parcaRevizyonuCozucu = cozucu; }
// 5314: fason kalemin iş emrine sabitlenen şartnameler; rota bu modülle aynı katta olduğundan bağı kablolama kurar.
export type IsEmriSartnamesiCozucusu = (db: Db, isEmriIdleri: readonly number[]) => Promise<Map<number, IsEmriSartnamesi[]>>;
let isEmriSartnamesiCozucu: IsEmriSartnamesiCozucusu = async () => new Map();
export function isEmriSartnamesiCozucusuKaydet(cozucu: IsEmriSartnamesiCozucusu): void { isEmriSartnamesiCozucu = cozucu; }
async function siparisRevizyonlariniYaz(db: Db, talepId: string, oncekiler: readonly number[] = []): Promise<void> {
  const satirlar = await s.revizyonsuzSiparisSatirlari(db, talepId, oncekiler);
  if (satirlar.length === 0) return;
  const revizyonlar = await parcaRevizyonuCozucu(db, satirlar.map((x) => x.malzemeNo));
  await s.siparisSatiriRevizyonlariYaz(db, satirlar.flatMap((x) => {
    const r = revizyonlar.get(x.malzemeNo);
    return r === undefined ? [] : [{ id: x.id, parcaRevizyonu: r }];
  }));
}

export type StokYokCozucusu = (db: Db, sinir: number) => Promise<StokYokKaynagi[]>;
let stokYokCozucu: StokYokCozucusu | null = null;
export function stokYokCozucusuKaydet(cozucu: StokYokCozucusu): void { stokYokCozucu = cozucu; }

export async function stokYokIstekleri(db: Db): Promise<StokYokIstekleriCevabi> {
  if (stokYokCozucu === null) throw new Error('Stok yok isteği çözücüsü kayıtlı değil (sunucu/kablolama.ts).');
  const ham = await stokYokCozucu(db, STOK_YOK_SINIRI);
  const kartlar = await malzemeOzetleri(db, ham.map((i) => i.malzemeId));
  const emirler = await emirNolari(db, ham.flatMap((i) => (i.uretimEmriId === null ? [] : [i.uretimEmriId])));
  return {
    istekler: ham.map((i) => {
      const kart = kartlar.get(i.malzemeId);
      return {
        id: i.id, no: i.no, malzemeKodu: kart?.kod ?? null, malzemeAdi: kart?.ad ?? null, miktar: i.miktar, birim: i.birim,
        emirNo: i.uretimEmriId === null ? null : emirler.get(i.uretimEmriId) ?? null, acilma: i.acilma,
      };
    }),
  };
}

// ---- Kg fiyatı (SAT-77). TL karşılığı finansın bugünkü ya da önceki son kuruyla; kuru olmayan para biriminde boş.
async function kgKuru(db: Db, gun: string | null = null): Promise<s.KurDizisi> {
  const k = [...(await kurlar(db, gun ?? await s.bugun(db))).entries()];
  return { paraBirimleri: k.map(([p]) => p), kurlar: k.map(([, v]) => v.kur) };
}
async function kgFiyatiAdlari(db: Db, satirlar: s.KgFiyatiOkuma[]): Promise<KgFiyatiSatiri[]> {
  const kisiler = await kisiAdlari(db, satirlar.flatMap((x) => (x.iptal === null ? [x.kisiId] : [x.kisiId, x.iptal.kisiId])));
  return satirlar.map(({ kisiId, iptal, ...x }) => ({
    ...x, paraBirimi: x.paraBirimi as KgFiyatiSatiri['paraBirimi'], kisiAdi: ad(kisiler, kisiId),
    iptal: iptal === null ? null : { gerekce: iptal.gerekce, kisiAdi: ad(kisiler, iptal.kisiId), zaman: iptal.zaman },
  }));
}
// 2455-A: güncel satırın izleme alanları (kartta, yaş, eskime, son alış, sapma). Son alış teslimi olan kartlardan okunur; TL karşılığı ve
// farklı para birimli sapma bugünkü kurla (G1).
async function kgIzleme(db: Db, fiyatlar: s.KgFiyatiOkuma[], kur: s.KurDizisi, kullanilan: readonly { kaliteKodu: string; form: string | null }[]): Promise<GuncelKgFiyatiSatiri[]> {
  const bugun = tesisGunu(new Date());
  const eskime = await sistemAyariOku(db, 'satin-alma.kg-fiyati-eskime-gun');
  const esik = await sistemAyariOku(db, 'satin-alma.kg-fiyati-sapma-esigi');
  const nolar = await s.teslimliMalzemeNolari(db);
  const bilgiler = await malzemeMaliyetBilgileri(db, nolar);
  const alislar = await sonAlisFiyatlari(db, nolar);
  const kartlar = [...bilgiler].flatMap(([no, b]) => (b.kaliteKodu === null ? [] : [{
    kaliteKodu: b.kaliteKodu, form: b.form, stokBirimi: b.stokBirimi, birimKg: b.birimKg, sonAlis: alislar.get(no) ?? null,
  }]));
  const son = kgSonAlislari(fiyatlar, kartlar);
  const kurOf = new Map(kur.paraBirimleri.map((p, i) => [p, kur.kurlar[i]!]));
  const adli = await kgFiyatiAdlari(db, fiyatlar);
  return adli.map((f, i) => {
    const a = son.get(fiyatlar[i]!);
    const doviz = a?.kgFiyati ?? null;
    const sonAlisParaBirimi = a === undefined || doviz === null ? null : a.paraBirimi as KgFiyatiSatiri['paraBirimi'];
    const k = sonAlisParaBirimi === null ? undefined : kurOf.get(sonAlisParaBirimi);
    const sonAlisKgFiyati = doviz === null || k === undefined ? null : ondalikCarp(doviz, k);
    const yasGun = kgFiyatiYasi(f.gecerlilik, bugun);
    const sapmaYuzde = kgSapmasi({ kgFiyati: f.kgFiyati, paraBirimi: f.paraBirimi, tryKgFiyati: f.tryKgFiyati, sonAlisKgFiyatiDoviz: doviz, sonAlisParaBirimi, sonAlisKgFiyati });
    return {
      ...f, kartta: kgFiyatiKartta(f.kaliteKodu, f.form, kullanilan), yasGun, eskiMi: kgFiyatiEskiMi(yasGun, eskime),
      sonAlisKgFiyatiDoviz: doviz, sonAlisParaBirimi, sonAlisKgFiyati, sapmaYuzde, sapanMi: kgSapanMi(sapmaYuzde, esik),
    };
  });
}
// 214 a, 3401-1 a: talaşın satış fiyatı yalnız finans.maliyet-oku'ya; satın alma rolleri de boş (null) görür.
export function talasSuz<T extends { talasKgFiyati: string | null; tryTalasKgFiyati: string | null }>(satirlar: readonly T[], islemler: readonly string[]): T[] {
  return satirlar.map((x) => (talasFiyatiGorurMu(islemler) ? x : { ...x, talasKgFiyati: null, tryTalasKgFiyati: null }));
}
export async function kgFiyatlari(db: Db, islemler: readonly string[]): Promise<KgFiyatlariCevabi> {
  const kur = await kgKuru(db);
  const fiyatlar = await s.guncelKgFiyatlari(db, kur);
  const kullanilan = await kullanilanKaliteler(db);
  const fiyatsizKaliteler = kullanilan.filter((k) => uygulananKgFiyati(fiyatlar, k.kaliteKodu, k.form) === null);
  const stokDegeri = islemler.includes('finans.oku') ? await kgStokDegeri(db) : null;
  return { fiyatlar: talasSuz(await kgIzleme(db, fiyatlar, kur, kullanilan), islemler), fiyatsizKaliteler, stokDegeri };
}

// 3437-3b-3b: emrin bir kartından net sarfı ve ayrılmış (rezerve) miktarı; stok satın almayı ithal ettiği için bağ kablolamadadır.
// Bağlı değilse alternatifli sipariş verilmez (kullanım bilinmeden ikame yapılmaz).
export type EmirKartKullanimiCozucusu = (db: Db, emirId: number, malzemeNo: number) => Promise<{ netSarf: string; rezerve: string }>;
let emirKartKullanimiCozucu: EmirKartKullanimiCozucusu | null = null;
export function emirKartKullanimiCozucusuKaydet(cozucu: EmirKartKullanimiCozucusu | null): void { emirKartKullanimiCozucu = cozucu; }

// Stok satın almayı ithal ettiği için satın alma stoğu ithal edemez: miktarı sunucu açılışında kablolama kaydeder (stokYokCozucusu gibi).
// Stok bütün kartların bakiyesini değer grubuyla verir (228 a, stok/disari bizimDegerGruplari); satın alma hammaddeyi süzer.
export type StokMiktariCozucusu = (db: Db) => Promise<readonly { malzemeId: number; grup: 'kullanilabilir' | StokAyriGrubu; toplam: string }[]>;
let stokMiktariCozucu: StokMiktariCozucusu | null = null;
export function stokMiktariCozucusuKaydet(cozucu: StokMiktariCozucusu | null): void { stokMiktariCozucu = cozucu; }

const HAMMADDE_SAYFASI = 200;
async function hammaddeNolari(db: Db): Promise<number[]> {
  const nolar: number[] = [];
  for (let sayfa = 1; ; sayfa += 1) {
    const l = (await malzemeAra(db, { metin: null, turler: ['hammadde'], sayfa, sayfaBoyu: HAMMADDE_SAYFASI })).satirlar;
    nolar.push(...l.map((m) => m.id));
    if (l.length < HAMMADDE_SAYFASI) return nolar;
  }
}
// SAT-77: hammadde stok değeri iki fiyatla: güncel kg fiyatı (birim fiyatı bilinmeyen kalem dışarıda kalır) ve ortalama alış fiyatı.
async function kgStokDegeri(db: Db): Promise<KgStokDegeri> {
  const ayriBos = { kgFiyatiyla: null, alisFiyatiyla: null };
  const bos: KgStokDegeri = {
    kgFiyatiyla: null, alisFiyatiyla: null, kgFiyatsizKalem: 0, alisFiyatsizKalem: 0, ayriToplam: ayriBos,
    ayriGruplar: STOK_AYRI_GRUPLARI.map((grup) => ({ grup, ...ayriBos })), satirlar: [],
  };
  if (stokMiktariCozucu === null) return bos;
  const hammadde = new Set(await hammaddeNolari(db));
  const hepsi = (await stokMiktariCozucu(db)).filter((b) => hammadde.has(b.malzemeId));
  const musterinin = await musterininKartlari(db, hepsi.map((b) => b.malzemeId));
  const bakiyeler = hepsi.filter((b) => !musterinin.has(b.malzemeId));
  const nolar = [...new Set(bakiyeler.map((b) => b.malzemeId))];
  if (nolar.length === 0) return bos;
  const kg = await malzemeKgFiyatlari(db, nolar);
  const alis = await ortalamaAlisFiyatlari(db, nolar);
  const kgTutari = (l: readonly { malzemeId: number; toplam: string }[]) => stokTutari(l.map((b) => ({ miktar: b.toplam, tryBirimFiyati: kg.get(b.malzemeId)?.tryBirimFiyati ?? null })));
  const alisTutari = (l: readonly { malzemeId: number; toplam: string }[]) => stokTutari(l.map((b) => ({ miktar: b.toplam, tryBirimFiyati: alis.get(b.malzemeId)?.tryBirimFiyat ?? null })));
  const kullanilabilir = bakiyeler.filter((b) => b.grup === 'kullanilabilir');
  const ayri = bakiyeler.filter((b) => b.grup !== 'kullanilabilir');
  const kgToplam = kgTutari(kullanilabilir);
  const alisToplam = alisTutari(kullanilabilir);
  const gruplar = new Map<string, { kaliteKodu: string; form: string | null; nolar: Set<number> }>();
  for (const [no, f] of kg) {
    const anahtar = `${f.kaliteKodu}|${f.form ?? ''}`;
    const g = gruplar.get(anahtar) ?? { kaliteKodu: f.kaliteKodu, form: f.form, nolar: new Set<number>() };
    g.nolar.add(no);
    gruplar.set(anahtar, g);
  }
  return {
    kgFiyatiyla: kgToplam.tutar, alisFiyatiyla: alisToplam.tutar, kgFiyatsizKalem: kgToplam.fiyatsizKalem, alisFiyatsizKalem: alisToplam.fiyatsizKalem,
    ayriToplam: { kgFiyatiyla: kgTutari(ayri).tutar, alisFiyatiyla: alisTutari(ayri).tutar },
    ayriGruplar: STOK_AYRI_GRUPLARI.map((grup) => {
      const l = ayri.filter((b) => b.grup === grup);
      return { grup, kgFiyatiyla: kgTutari(l).tutar, alisFiyatiyla: alisTutari(l).tutar };
    }),
    satirlar: [...gruplar.values()].map((g) => ({ kaliteKodu: g.kaliteKodu, form: g.form, tutar: kgTutari(kullanilabilir.filter((b) => g.nolar.has(b.malzemeId))).tutar })),
  };
}
// Malzemenin birim fiyatı ve stokun güncel değeri (SAT-77): kartın kalite + formuna uygulanan güncel kg fiyatı ve stok birimi başına
// karşılığı. Kalitesi ya da fiyatı olmayan kart haritada yoktur; birim ağırlığı bilinmeyen kartta birim fiyat boştur.
export interface MalzemeKgFiyati {
  kaliteKodu: string; form: string | null; kgFiyati: string; paraBirimi: KgFiyatiSatiri['paraBirimi']; tryKgFiyati: string | null; gecerlilik: string;
  birimFiyati: string | null; tryBirimFiyati: string | null; talasKgFiyati: string | null; tryTalasKgFiyati: string | null;
}
export async function malzemeKgFiyatlari(db: Db, malzemeNolar: readonly number[]): Promise<Map<number, MalzemeKgFiyati>> {
  return new Map([...(await kgFiyatlariHesapla(db, malzemeNolar, null))].map(([no, { tryTalasBirimFiyati: _, ...f }]) => [no, f]));
}
// Malzemenin tek birim fiyatı (4675, kural gecerliBirimFiyat): proje maliyeti, plan ve Reçete ve Rota aynı sayıyı okur. Yanında kg fiyatı
// (talaş değeri ve başvuru için) döner; son alıştan gelen fiyatta kg fiyatı boştur, talaş düşülemez. Hiç fiyatı olmayan malzeme haritada
// yoktur. Son alış yalnız ilk iki basamağı sonuç vermeyen kartlar için okunur. Yetki denetlemez.
export interface MalzemeBirimFiyati extends GecerliBirimFiyat { kg: MalzemeKgFiyati | null }
export async function malzemeBirimFiyatlari(db: Db, malzemeNolar: readonly number[]): Promise<Map<number, MalzemeBirimFiyati>> {
  const sonuc = new Map<number, MalzemeBirimFiyati>();
  if (malzemeNolar.length === 0) return sonuc;
  const finans = await birimMaliyetleri(db, 'malzeme');
  const kg = await malzemeKgFiyatlari(db, malzemeNolar);
  const kur = new Map([...(await kurlar(db, await s.bugun(db)))].map(([p, k]) => [p, k.kur]));
  // Müşterinin malına bedel ödenmez: karta fiyat yazılmış olsa da sıfırdır (5459).
  const musterinin = await musterininKartlari(db, malzemeNolar);
  const fiyatsiz: number[] = [];
  for (const no of new Set(malzemeNolar)) {
    const f = kg.get(no) ?? null;
    if (musterinin.has(no)) { sonuc.set(no, { tryBirimFiyati: '0', kaynak: 'musteri', kg: f }); continue; }
    const m = finans.get(no);
    const g = gecerliBirimFiyat(m, kur, f?.tryBirimFiyati ?? null);
    if (g.tryBirimFiyati === null) fiyatsiz.push(no);
    if (f !== null || m !== undefined) sonuc.set(no, { ...g, kg: f });
  }
  if (fiyatsiz.length === 0) return sonuc;
  const alislar = sonAlisHaritasi(await s.sonAlisFiyatlariOku(db, fiyatsiz, await hizmetKartlari(db, fiyatsiz), true));
  for (const [no, a] of alislar) {
    const f = kg.get(no) ?? null;
    const g = gecerliBirimFiyat(finans.get(no), kur, f?.tryBirimFiyati ?? null, { tryBirimFiyat: a.tryBirimFiyat, gun: tesisGunu(Date.parse(a.zaman)) });
    if (g.tryBirimFiyati !== null) sonuc.set(no, { ...g, kg: f });
  }
  return sonuc;
}
// Stok değerlemesi (1382 d): verilen gün (boşsa bugün) geçerli kg fiyatı ve o günün kuruyla stok birimi başına TRY fiyatı; hurda
// talaş kg fiyatıyla değerlenir. Fiyatı olmayan kart haritada yoktur; birim ağırlığı bilinmeyen kartta fiyatlar boştur.
export interface DegerlemeKgFiyati { tryBirimFiyati: string | null; tryTalasBirimFiyati: string | null }
export async function degerlemeKgFiyatlari(db: Db, malzemeNolar: readonly number[], gun: string | null): Promise<Map<number, DegerlemeKgFiyati>> {
  return new Map([...(await kgFiyatlariHesapla(db, malzemeNolar, gun))].map(([no, f]) => [no, { tryBirimFiyati: f.tryBirimFiyati === null ? null : sade(f.tryBirimFiyati), tryTalasBirimFiyati: f.tryTalasBirimFiyati === null ? null : sade(f.tryTalasBirimFiyati) }]));
}
async function kgFiyatlariHesapla(db: Db, malzemeNolar: readonly number[], gun: string | null): Promise<Map<number, MalzemeKgFiyati & { tryTalasBirimFiyati: string | null }>> {
  const sonuc = new Map<number, MalzemeKgFiyati & { tryTalasBirimFiyati: string | null }>();
  if (malzemeNolar.length === 0) return sonuc;
  const bilgiler = await malzemeMaliyetBilgileri(db, [...malzemeNolar]);
  if (bilgiler.size === 0) return sonuc;
  const fiyatlar = await s.guncelKgFiyatlari(db, await kgKuru(db, gun), gun);
  for (const [no, b] of bilgiler) {
    if (b.kaliteKodu === null) continue;
    const f = uygulananKgFiyati(fiyatlar, b.kaliteKodu, b.form);
    if (f === null) continue;
    sonuc.set(no, {
      kaliteKodu: f.kaliteKodu, form: f.form, kgFiyati: f.kgFiyati, paraBirimi: f.paraBirimi as KgFiyatiSatiri['paraBirimi'], tryKgFiyati: f.tryKgFiyati, gecerlilik: f.gecerlilik,
      talasKgFiyati: f.talasKgFiyati, tryTalasKgFiyati: f.tryTalasKgFiyati,
      birimFiyati: birimFiyati(f.kgFiyati, b.stokBirimi, b.birimKg), tryBirimFiyati: birimFiyati(f.tryKgFiyati, b.stokBirimi, b.birimKg),
      tryTalasBirimFiyati: birimFiyati(f.tryTalasKgFiyati, b.stokBirimi, b.birimKg),
    });
  }
  return sonuc;
}
export async function kgFiyatiGecmisi(db: Db, kaliteKodu: string, form: string | null, islemler: readonly string[]): Promise<KgFiyatiGecmisiCevabi> {
  return { girisler: talasSuz(await kgFiyatiAdlari(db, await s.kgFiyatiGecmisi(db, await kgKuru(db), kaliteKodu, form)), islemler) };
}
// 2455-2 a, V3: toplu yüklemede hepsi ya da hiçbiri; kartlarda olmayan kalite + form satır numarasıyla reddedilir.
export async function kgFiyatlariEkle(db: Db, k: Kullanici, satirlar: readonly s.KgFiyatiYazimi[]): Promise<KgFiyatlariCevabi> {
  const bilinmeyen = bilinmeyenKgSatirlari(satirlar, await kullanilanKaliteler(db));
  if (bilinmeyen.length > 0) throw gecersiz(ILETILER.kgBilinmeyen(bilinmeyen));
  await s.kgFiyatlariEkle(db, k.id, satirlar);
  return kgFiyatlari(db, k.islemler);
}
// 2455-A: iptal yeni satır yazar; iptal edilen giriş güncelden düşer (bir önceki giriş geçerli olur), geçmişte işaretli kalır.
export async function kgFiyatiIptalEt(db: Db, k: Kullanici, id: number, g: KgFiyatiIptalYazimi): Promise<KgFiyatlariCevabi> {
  const r = await kisitKorumali({}, () => s.kgFiyatiIptalEt(db, id, k.id, g.gerekce), { CAKISMA: ILETILER.kgZatenIptal });
  if (r === 'yok') throw bulunamadi(ILETILER.kgFiyatiYok);
  if (r === 'iptal-satiri') throw gecersiz(ILETILER.kgIptalSatiri);
  if (r === 'zaten-iptal') throw gecersiz(ILETILER.kgZatenIptal);
  return kgFiyatlari(db, k.islemler);
}

// 533 a: tedarik termini satın almanındır; satın alma ekranı ve planlama ekranı aynı komutla yazar (yetki uçta). Kişi ve zaman
// sunucudan. Geçmiş tarih kabul edilir: geç kalan termin planda işi bekletir, girişi reddetmek gecikmeyi saklardı.
const terminCikisi = ({ kisiId: _, ...t }: s.TedarikTerminiOkuma): TedarikTermini => t;
export async function tedarikTerminiKaydet(db: Db, k: Kullanici, g: TedarikTerminiKaydetYazimi): Promise<{ termin: TedarikTermini }> {
  const yazim = { malzemeNo: g.malzemeNo, termin: g.termin, aciklama: g.aciklama };
  if (g.surum === null) {
    if (!(await malzemeOzetleri(db, [g.malzemeNo])).has(g.malzemeNo)) throw dogrulama(ILETILER.terminMalzemesiYok, 'malzemeNo');
    const yeni = await s.tedarikTerminiEkle(db, yazim, k.id);
    if (yeni === null) throw cakisma(ILETILER.terminVar);
    if (yeni.termin !== null) await terminBildir(db, { malzemeNolar: [g.malzemeNo], isEmriIdler: [] });
    return { termin: terminCikisi(yeni) };
  }
  const surum = g.surum;
  const onceki = (await s.tedarikTerminleriOku(db, [g.malzemeNo]))[0];
  const satir = await surumluGuncelle({
    guncelle: () => s.tedarikTerminiGuncelle(db, yazim, surum, k.id), varMi: () => s.tedarikTerminiVarMi(db, g.malzemeNo), bulunamadiIletisi: ILETILER.terminMalzemesiYok,
  });
  // 3256-1: açıklamanın değişmesi planı eskitmez; yalnız termin günü.
  if (onceki?.termin !== satir.termin) await terminBildir(db, { malzemeNolar: [g.malzemeNo], isEmriIdler: [] });
  return { termin: terminCikisi(satir) };
}
// 4321 D2b: not yalnız talebin geçmişine eklenir (talep sürümü artmaz: kaydın alanları değişmez, açık düzenleme formu 409 almaz).
export async function ertelemeNotuYaz(db: Db, k: Kullanici, g: ErtelemeNotuYazimi): Promise<{ tamam: true }> {
  const sip = await s.acikSiparisNo(db, g.talepId, g.teklifId);
  if (sip === null) throw bulunamadi(ILETILER.ertelemeSiparisiYok);
  await s.hareketEkle(db, g.talepId, randomUUID(), ertelemeNotuMetni(sip.no, g.onerilenTarih, g.not), k.id);
  return { tamam: true };
}
export async function tedarikTerminleriListesi(db: Db): Promise<TedarikTerminleriCevabi> {
  const satirlar = await s.tedarikTerminleriOku(db, null);
  const malzemeler = await malzemeOzetleri(db, satirlar.map((t) => t.malzemeNo));
  const adlar = await kisiAdlari(db, satirlar.flatMap((t) => (t.kisiId === null ? [] : [t.kisiId])));
  // Sipariş verilmiş malzeme "termin bekleniyor" görünmesin: açık siparişin beklenen teslimi satırda gösterilir (TMI A3).
  const gelisler = await malzemeGelisTarihleri(db, satirlar.map((t) => t.malzemeNo));
  const bugun = await s.bugun(db);
  return {
    takip: await terminTakibiKur(db, satirlar.map(terminCikisi), bugun),
    terminler: satirlar.map((t) => {
      const m = malzemeler.get(t.malzemeNo);
      return {
        ...terminCikisi(t), malzemeKodu: m?.kod ?? '', malzemeAdi: m?.ad ?? '', kisiAdi: t.kisiId === null ? null : adlar.get(t.kisiId) ?? null,
        siparisler: gelisler.get(t.malzemeNo) ?? [],
      };
    }),
    bugun,
  };
}
// 2433: ihtiyaç canlı plandan (2433-2 a), karşılayan açık talep ve sipariş, elle termin yalnız siparişsiz malzemede (2433-3 a).
async function terminTakibiKur(db: Db, elleTerminler: readonly TedarikTermini[], bugun: string): Promise<TerminTakipSatiri[]> {
  const planlar = await guncelPlanIhtiyaclari(db);
  const kalemler = await s.terminKalemleriOku(db);
  const kartlar = await malzemeOzetleri(db, [...planlar.map((p) => p.malzemeNo), ...elleTerminler.map((t) => t.malzemeNo),
    ...kalemler.flatMap((k) => (k.malzemeNo === null ? [] : [k.malzemeNo]))]);
  const ozetler = await isEmriOzetleri(db, kalemler.flatMap((k) => (k.isEmriId === null ? [] : [k.isEmriId])));
  return terminTakibi({
    bugun, planlar, elleTerminler, erkenEsikGun: await sistemAyariOku(db, 'satin-alma.erken-geliyor-gun'),
    izler: new Map((await s.ihtiyacIzleriOku(db)).map((i) => [i.malzemeNo, { son: i.sonGereken, onceki: i.oncekiGereken!, zaman: i.degisim.toISOString() }])),
    kaymaEsikGun: await sistemAyariOku(db, 'satin-alma.ihtiyac-kayma-gun'),
    kalemler: kalemler.map((k) => ({ ...k, talepDurumu: k.talepDurumu as TalepDurumu, miktar: sade(k.miktar) })),
    kartlar: new Map([...kartlar].map(([no, k]) => [no, { kod: k.kod, ad: k.ad, birim: k.birim, tur: k.tur }])),
    isEmirleri: new Map([...ozetler].map(([id, o]) => [id, `${o.emirNo} · Op ${o.opNo}`])),
  }).map((t) => ({ ...t, ihtiyacMiktari: sade(t.ihtiyacMiktari) }));
}
// Plan okuması: satırı olmayan malzeme haritada yoktur (termin bekliyor, ilk giriş sürümsüz yazılır).
export async function tedarikTerminleri(db: Db, malzemeNolar: readonly number[]): Promise<Map<number, TedarikTermini>> {
  const tekil = [...new Set(malzemeNolar)];
  if (tekil.length === 0) return new Map();
  return new Map((await s.tedarikTerminleriOku(db, tekil)).map((t) => [t.malzemeNo, terminCikisi(t)]));
}
// Plan "olması gereken" tarihi tam liste olarak bildirir; listede olmayanın gereken tarihi boşalır, termin kalır. Bilinmeyen
// malzeme ya da aynı malzemenin iki kez gelmesi çağıranın hatasıdır, yazılmaz.
// 898 a, 902 a: plan canlıya alınınca malzeme eksiği tam liste olarak yazılır. Bilinmeyen malzeme reddedilir (plan katalogda olanı yollar).
export async function planIhtiyaclariniYaz(db: Db, l: readonly s.PlanIhtiyaciYazimi[]): Promise<void> {
  const nolar = l.map((i) => i.malzemeNo);
  if (new Set(nolar).size !== nolar.length) throw gecersiz(ILETILER.planIhtiyaciTekrar);
  const kartlar = await malzemeOzetleri(db, nolar);
  const yok = nolar.filter((n) => !kartlar.has(n));
  if (yok.length > 0) throw gecersiz(`${ILETILER.terminMalzemesiYok} (${yok.join(', ')})`);
  const degisenler = await s.ihtiyacIziniYaz(db, l);
  await s.planIhtiyaclariYaz(db, l);
  await yoksaymalariBitir(db, await bitenYoksaymalar(db, nolar), 'canliya-alma');
  await ihtiyacKaymasiniBildir(db, degisenler);
}
// 4321 a (D3): satın almacıya termin takibi, malzemenin açık talebinin sahibine Taleplerim; iki tür ayrıdır çünkü bildirim yolu alıcının
// açabildiği ekran olmalı (BIL-6) ve talep sahibi termin takibini görmeyebilir. Bildirim kapalı olsa da gün işaretlenir (tekrar denenmez).
async function ihtiyacKaymasiniBildir(db: Db, degisenler: readonly s.IhtiyacIziDegisimi[]): Promise<void> {
  const kaymalar = ihtiyacKaymaBildirimleri(degisenler, await sistemAyariOku(db, 'satin-alma.ihtiyac-kayma-gun'));
  if (kaymalar.length === 0) return;
  const nolar = kaymalar.map((k) => k.malzemeNo);
  const kartlar = await malzemeOzetleri(db, nolar);
  const sahipler = await s.ihtiyacTalepSahipleri(db, nolar);
  for (const k of kaymalar) {
    const kart = kartlar.get(k.malzemeNo);
    const { baslik, metin } = ihtiyacKaymaMetni(kart === undefined ? `#${k.malzemeNo}` : kart.ad ? `${kart.kod} ${kart.ad}` : kart.kod, k);
    const kaynakKimlik = `${k.malzemeNo}:${k.son}`;
    await bildirimGonder(db, { tur: 'satin-alma.ihtiyac-kaydi', kayitNo: null, baslik, metin, yol: '/satin-alma/siparisler?bolum=termin', kaynakKimlik });
    const kisiler = sahipler.filter((x) => x.malzemeNo === k.malzemeNo).map((x) => x.kisiId);
    if (kisiler.length > 0) await bildirimGonder(db, { tur: 'satin-alma.talep-ihtiyaci-kaydi', kayitNo: null, baslik, metin, yol: '/taleplerim', kaynakKimlik, kisiler });
  }
  await s.ihtiyacBildirildiIsaretle(db, nolar);
}
export async function tedarikIhtiyaclariniYaz(db: Db, ihtiyaclar: readonly { malzemeNo: number; gerekenTarih: string }[]): Promise<void> {
  const nolar = ihtiyaclar.map((i) => i.malzemeNo);
  if (new Set(nolar).size !== nolar.length) throw gecersiz('Aynı malzeme ihtiyaç listesinde iki kez var.');
  const kartlar = await malzemeOzetleri(db, nolar);
  const yok = nolar.filter((n) => !kartlar.has(n));
  if (yok.length > 0) throw gecersiz(`${ILETILER.terminMalzemesiYok} (${yok.join(', ')})`);
  await s.gerekenTarihleriYaz(db, ihtiyaclar);
}

// Takvim (891): siparişin beklenen teslim günü; tedarikçi firma adıdır, firmasız teklifte yazılan ad. Teslim durumu satırlardan
// türer; tamamı teslim alınan ve kalanı kapatılan biter. Yetki denetlemez; çağıran satin-alma.oku'yu denetler.
const TAKVIM_TESLIM_DURUMU: Readonly<Record<TeslimDurumu, string>> = { bekleniyor: 'Bekleniyor', kismi: 'Kısmi teslim', tamam: 'Teslim alındı' };
export async function takvimKayitlari(db: Db, baslangic: string, bitis: string): Promise<TakvimKaydi[]> {
  const satirlar = await s.takvimSiparisleri(db, baslangic, bitis);
  const adlar = await firmaAdlari(db, [...new Set(satirlar.flatMap((x) => (x.firmaId === null ? [] : [x.firmaId])))]);
  return satirlar.map((x): TakvimKaydi => {
    const durum = teslimDurumu(x.satirlar);
    const kapanis = siparisinKapanisi(x.kapali, x.satirlar);
    return {
      kaynak: 'satin-alma', kimlik: String(x.id), tarih: x.beklenenTeslim, no: x.no,
      baslik: x.no ? `Sipariş ${x.no}` : x.talepBasligi,
      ilgili: x.firmaId === null ? x.tedarikciAdi || null : (adlar.get(x.firmaId) ?? (x.tedarikciAdi || null)), durum: kapanis === null ? TAKVIM_TESLIM_DURUMU[durum] : kapanisMetni(kapanis, x.satirlar.map((r) => ({ miktar: r.miktar, gelen: r.teslimAlinan, birim: r.birim }))),
      bitti: durum === 'tamam' || kapanis !== null,
    };
  });
}

// 2432: hatırlatma turu. Adaylar okunur, kural istenenleri verir; yeni olan açılır ve gönderilir, koşulu kalkan kapanır.
// 2452 (vardiya takvimi) ve 2453 (yalnız seçilen kişiler) gelene kadar iş günü tesisin hafta içi günleridir (UYUM-BORCU).
// 3405-1 a: onay bekleyen, siparişi verilmeyen, cevapsız teklif ve teslim hatırlatmaları kademeli uyarıya taşındı; burada üretilmez.
// Eski türün açık bildirimi aynı kaynak kimliğiyle kalır, kaydı kapanınca kademeli uyarı kapatır (Risk K5); iz satırı burada kapanır.
const ISGUNU_GERI_EN_COK = 400;
const TASINAN_HATIRLATMALAR: ReadonlySet<string> = new Set(['onay-bekliyor', 'siparis-bekliyor', 'teklif-cevapsiz', 'teslim-yaklasiyor', 'teslim-gecikti', 'teslim-gecikti-yonetici']);
const KALAN_HATIRLATMALAR = ['ihtiyac-yaklasiyor', 'taslak-bekliyor', 'teklif-gecerlilik', 'degerlendirme-bekliyor'] as const;
const tasinanTurMu = (tur: string): boolean => TASINAN_HATIRLATMALAR.has(tur.replace('satin-alma.hatirlatma-', ''));

async function hatirlatmaTalepleri(db: Db): Promise<HatirlatmaTalebi[]> {
  return (await s.hatirlatmaTalepleriOku(db)).map((r) => ({
    talepId: r.talepId, talepEdenId: r.talepEdenId, no: r.no, durum: r.durum, ihtiyacTarihi: r.ihtiyacTarihi, durumAni: r.durumZamani.toISOString(), durumGunu: tesisGunu(r.durumZamani), incelendi: r.incelendi,
    talepOnayiBekliyor: r.sonTalepOnayi === null || r.sonTalepOnayi.tur === 'gonder', planlamaBekliyor: r.sonTalepOnayi?.asama === 'planlama_bekliyor',
    sonGonderim: r.sonTalepOnayi?.tur === 'gonder' ? { an: new Date(r.sonTalepOnayi.zaman).toISOString(), gun: tesisGunu(new Date(r.sonTalepOnayi.zaman)) } : null,
    teklifIstegiVar: r.teklifIstegiVar, kararVar: r.kararVar, kararOnayli: r.kararVar && r.sonOnay?.sonuc === 'onay',
    sonOnay: r.sonOnay === null ? null : { id: r.sonOnay.id, gun: tesisGunu(new Date(r.sonOnay.zaman)) },
    kurKilidiBitisi: r.kurKilidi === null ? null : tesisGunu(new Date(r.kurKilidi.getTime() + KUR_KILIDI.gun * 86_400_000)),
    istekler: r.istekler, teklifler: r.teklifler, siparisler: r.siparisler,
  }));
}

export async function hatirlatmalariYenile(db: Db, simdi: Date = new Date()): Promise<{ acilan: number; kapanan: number }> {
  await bekleyenGorevleriDevret(db);
  const bugun = tesisGunu(simdi);
  const ayar: Partial<Record<(typeof HATIRLATMA_ADLARI)[number], number | null>> = {};
  for (const a of HATIRLATMA_ADLARI) ayar[a] = null;
  for (const a of KALAN_HATIRLATMALAR) ayar[a] = await sistemAyariOku(db, `satin-alma.hatirlatma-${a}`);
  const talepler = await hatirlatmaTalepleri(db);
  const enGeri = tesisGunu(new Date(simdi.getTime() - ISGUNU_GERI_EN_COK * 86_400_000));
  const baslangic = [...talepler.map((t) => t.durumGunu), ...talepler.flatMap((t) => (t.sonGonderim === null ? [] : [t.sonGonderim.gun])), ...talepler.flatMap((t) => t.istekler.map((r) => r.gonderim))]
    .reduce((a, b) => (b < a ? b : a), bugun);
  const ilk = baslangic < enGeri ? enGeri : baslangic;
  const tatiller = new Set((await resmiTatilGunleri(db, ilk, bugun)).map((t) => t.tarih));
  const kullanilan = await kullanilanKaliteler(db);
  const kgGuncel = (await s.guncelKgFiyatlari(db, { paraBirimleri: [], kurlar: [] })).map((f) => ({ ...f, kartta: kgFiyatiKartta(f.kaliteKodu, f.form, kullanilan) }));
  const istenen = [
    ...hatirlatmalar(talepler, ayar as HatirlatmaAyarlari, bugun, haftaIciGunleri(ilk, bugun, tatiller)),
    ...kgEskimeHatirlatmalari(kgGuncel, await sistemAyariOku(db, 'satin-alma.kg-fiyati-eskime-gun'), bugun),
  ];
  const kayitlar = await s.hatirlatmaKayitlari(db);
  const { acilacak, kapanacak } = hatirlatmaFarki(istenen, new Set(kayitlar.map((k) => k.anahtar)), kayitlar.filter((k) => k.acik && !tasinanTurMu(k.tur)));
  for (const k of kapanacak) await bildirimKapat(db, { tur: k.tur as Parameters<typeof bildirimKapat>[1]['tur'], kaynakKimlik: k.kaynakKimlik });
  await s.hatirlatmaKapat(db, [...kapanacak.map((k) => k.anahtar), ...kayitlar.filter((k) => k.acik && tasinanTurMu(k.tur)).map((k) => k.anahtar)]);
  let acilan = 0;
  const talepNo = new Map(talepler.map((t) => [t.talepId, t.no]));
  for (const o of acilacak) {
    if (!await s.hatirlatmaEkle(db, hatirlatmaAnahtari(o), o.tur, o.talepId)) continue;
    await bildirimGonder(db, { tur: o.tur, kayitNo: o.talepId === null ? null : talepNo.get(o.talepId) ?? null, baslik: o.baslik, yol: o.yol, kaynakKimlik: o.kaynakKimlik, ...(o.onaycilara ? { kisiler: await etkinVekiller(db, ONAY_GOREVI[o.onaycilara].islem) } : {}) });
    acilan += 1;
  }
  return { acilan, kapanan: kapanacak.length };
}

// 3405-1 a: kademeli uyarı kaynakları. Kayıt kimliği 2432'nin kaynak kimliğidir (talep ve dönem): eski türün açık bildirimi yeni
// kayıtla eşleşir. K2-K3 satın almaya (yazan ya da onaylayan), K4-K5 satın alma yöneticisine (ayar yetkisi). Kayıt no talep ya da
// sipariş numarasıdır; tedarikçi adı uygulama içi metne de girmez (Risk K3).
export type SatinAlmaKademeKaynagi = 'satin-alma.talep-onay' | 'satin-alma.siparis-verilmedi' | 'satin-alma.teklif-cevapsiz' | 'satin-alma.teslim';
async function islemSahipleri(db: Db): Promise<(islem: string) => number[]> {
  const islemler = [...await kisilerinIslemleri(db)];
  return (islem) => islemler.filter(([, l]) => (l as readonly string[]).includes(islem)).map(([k]) => k);
}
export function satinAlmaKademeOkuyucusu(kaynak: SatinAlmaKademeKaynagi): (db: Db) => Promise<KademeKaydi[]> {
  return async (db) => {
    const talepler = await hatirlatmaTalepleri(db);
    const sahip = await islemSahipleri(db);
    const yazan = sahip('satin-alma.yaz');
    const yonetici = sahip('satin-alma.ayar');
    const l: KademeKaydi[] = [];
    for (const t of talepler) {
      if (kaynak === 'satin-alma.talep-onay' && t.durum === 'onayda' && !t.kararOnayli) {
        l.push({ kayit: `${t.talepId}:${t.durumAni}`, no: t.no, baslik: `${t.no}: onay bekliyor`, yol: `/satin-alma/onaylar?talep=${encodeURIComponent(t.talepId)}`, baslangic: t.durumGunu, sahip: t.talepEdenId,
          yapanlar: sahip('satin-alma.onayla'), yoneticiler: yonetici });
      }
      if (kaynak === 'satin-alma.siparis-verilmedi' && t.durum === 'onayda' && t.kararOnayli && t.sonOnay !== null) {
        l.push({ kayit: `${t.talepId}:${t.sonOnay.id}`, no: t.no, baslik: `${t.no}: onaylandı, sipariş verilmedi`, yol: `/satin-alma/talepler?talep=${encodeURIComponent(t.talepId)}`,
          baslangic: t.sonOnay.gun, sahip: t.talepEdenId, yapanlar: yazan, yoneticiler: yonetici });
      }
      if (kaynak === 'satin-alma.teklif-cevapsiz' && (t.durum === 'teklif_isteniyor' || t.durum === 'degerlendirme')) {
        for (const r of t.istekler) {
          if (r.teklifVar) continue;
          l.push({ kayit: `${t.talepId}:${String(r.firmaId)}:${r.gonderim}`, no: t.no, baslik: `${t.no}: teklif isteği cevapsız`, yol: `/satin-alma/talepler?talep=${encodeURIComponent(t.talepId)}`,
            baslangic: r.gonderim, sahip: t.talepEdenId, yapanlar: yazan, yoneticiler: yonetici });
        }
      }
      if (kaynak === 'satin-alma.teslim' && t.durum === 'siparis_verildi') {
        for (const p of t.siparisler) {
          if (p.beklenenTeslim === null) continue;
          const no = p.siparisNo ?? t.no;
          l.push({ kayit: `${t.talepId}:${p.teklifId}:${p.beklenenTeslim}`, no, baslik: `${no}: teslim bekleniyor`, yol: `/satin-alma/talepler?talep=${encodeURIComponent(t.talepId)}`,
            sonGun: p.beklenenTeslim, sahip: t.talepEdenId, yapanlar: yazan, yoneticiler: yonetici });
        }
      }
    }
    return l;
  };
}

// 2413 a: iptal edilmiş talep gerekçeyle iptalden önceki durumuna döner; dönüş genel kaydın bütün kurallarından geçer (sipariş onaylı
// karar ister, Logo iptali gitmişse geri alınmaz, siparişe dönüşte ödeme planı yeniden kurulur). Sürüm tutmazsa 409.
export async function iptaliGeriAl(db: Db, k: Kullanici, id: string, g: IptaliGeriAlYazimi, izYaz: FiyatIziYazici): Promise<IptaliGeriAlCevabi> {
  const eski = await talepOku(db, id);
  if (eski === null) throw bulunamadi(ILETILER.talepYok);
  if (eski.durum !== 'iptal') throw gecersiz(ILETILER.iptalDegil);
  // K8: ayırmayla boşalıp iptal edilen birleşik talep canlanmaz.
  if (eski.kalemler.length === 0) throw gecersiz(ILETILER.kalemsizGeriAlinmaz);
  const kayitli = await s.iptalOncesiDurum(db, id);
  const durum = kayitli ?? iptalOncesiTuret(eski);
  const hareket = { id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: iptalGeriAlmaHareketi(eski.iptalNedeni, g.gerekce, kayitli === null) };
  // 2876 (Maliyet N1): grubun başka talebi siparişte ya da teslim alınmışsa geri alma serbesttir (2871-2 a) ama ikinci alım olabilir; geçmişe uyarı yazılır.
  const siparisteki = ikinciAlimRiski((await guncellemeGruplari(db, [id])).get(id) ?? [], id);
  const uyari = siparisteki.length === 0 ? [] : [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: ILETILER.grupSipariste(siparisteki) }];
  const talep = await talepKaydet(db, k, id, { ...eski, durum, iptalNedeni: '', hareketler: [...eski.hareketler, hareket, ...uyari], surum: g.surum }, izYaz, durum);
  const bekleyen = durum === 'talep_onayda' ? bekleyenOnay(eski.talepOnaylari ?? []) : null;
  if (bekleyen !== null) await talepOnayiniBildir(db, k, eski, bekleyen);
  return { talep, durum, turetildi: kayitli === null };
}

// 4661 a: kayıtlı olmayan tedarikçinin teklifi kayıtlı firmaya bağlanır. Karar, onay ve kur kilidi değişmez (onaylı kararda firma sipariş
// verilirken bağlanır, onay düşmez). Siparişi verilmiş teklifte ilk siparişin yan işleri (Logo kuyruğu, ödeme planı, fason adımının firması,
// alım satırları) aynı fonksiyonlarla kurulur; her biri var olanı yeniden yazmaz.
export async function teklifFirmasiBagla(db: Db, k: Kullanici, id: string, teklifId: string, g: TeklifFirmasiBaglaYazimi): Promise<TalepCikisi> {
  await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, id, g.surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok });
  const eski = (await talepOku(db, id))!;
  birlesmisiReddet(eski);
  const firma = (await firmaOzetleri(db, [g.firmaId])).get(g.firmaId) ?? null;
  if (!tedarikciOlabilir(firma)) throw gecersiz(ILETILER.firmaPasif);
  const fasonKalemler = new Set((await s.kalemBaglariOku(db, [id])).filter((b) => b.isEmriId !== null || b.dieId !== null).map((b) => b.kalemId));
  const red = firmaBaglamaReddi(eski, teklifId, firma!, fasonKalemler);
  if (red !== null) throw gecersiz(red);
  const onceki = eski.teklifler.find((q) => q.id === teklifId)!;
  await s.tedarikciEkle(db, { firmaId: firma!.id, puan: null, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null });
  if ((await s.teklifFirmasiniBagla(db, id, teklifId, firma!.id, firma!.ad)) === null) throw cakisma(ILETILER.firmaBaglanamaz);
  await tedarikciEkleriniEsitle(db, id, eski, [{ id: teklifId, firmaId: firma!.id }]);
  await s.hareketEkle(db, id, randomUUID(), `${onceki.tedarikciAdi.trim() || 'Adsız tedarikçi'}, ${firma!.ad} firmasına bağlandı`.slice(0, 1000), k.id);
  if (eski.durum === 'siparis_verildi' && (eski.karar?.siparisler ?? []).some((x) => x.teklifId === teklifId)) {
    await s.kayitsizSiparisiLogoyaIsaretle(db, id, teklifId, ILETILER.logoKayitsizTedarikci);
    await varsayilanPlanlariYaz(db, k, id);
    await fasonFirmalariniYaz(db, k, id);
    await alimlariBildir(db, k, id);
  }
  return gorunen(k, (await talepOku(db, id))!);
}

// K5: birleştirilmiş kaynak talep yerinde durur ama değişmez; değişiklik birleşik talepte yapılır.
function birlesmisiReddet(t: Talep): void {
  if (t.birlesme != null) throw gecersiz(ILETILER.birlesmis(t.birlesme.no));
}

// 2414 a: kaynaklar tek işlemde kilitlenir (K7), koşullar denetlenir, birleşik talep açılır ve kalemler ona taşınır. Kaynakların açanları
// ve talep edenleri birleşik talebin talep eden geçmişine girer (dört göz); okuma erişimine girmez (K3).
export async function talepleriBirlestir(db: Db, k: Kullanici, g: TalepBirlestirYazimi): Promise<Talep> {
  const bulunan = await s.talepleriKilitle(db, g.talepIdleri);
  if (bulunan.length !== g.talepIdleri.length) throw bulunamadi(ILETILER.talepYok);
  const kaynaklar = await talepleriKur(db, await s.talepSatirlariIdlerle(db, g.talepIdleri));
  for (const t of kaynaklar) {
    const red = birlestirmeReddi(t);
    if (red !== null) throw gecersiz(red);
  }
  if (kaynaklar.reduce((n, t) => n + t.kalemler.length, 0) > BIRLESIK_KALEM_SINIRI) throw gecersiz(ILETILER.birlesmeKalemSiniri);
  await kartBeklemesiniDenetle(db, kaynaklar.flatMap((t) => t.kalemler));
  const projeRed = birlesmeProjesiReddi(kaynaklar);
  if (projeRed !== null) throw gecersiz(projeRed);
  const yeni = birlesikTalep(g.id, kaynaklar);
  const no = await talepNoAyir(db, yeni.kategori ?? null);
  await kisitKorumali({}, () => s.talepEkle(db, yeni, no, k.id, k.id, kaynaklar[0]?.genelProje === true), { CAKISMA: ILETILER.talepVar });
  await s.kalemleriBirlesenTalebeTasi(db, g.id, g.talepIdleri);
  await s.talepEdenGecmisiniKopyala(db, g.id, g.talepIdleri);
  for (const kid of g.talepIdleri) await cizimleriTasi(db, kid, g.id, true);
  await s.hareketEkle(db, g.id, randomUUID(), `Talepler birleştirildi: ${kaynaklar.map((t) => t.no).join(', ')}`, k.id);
  for (const t of kaynaklar) await s.hareketEkle(db, t.id, randomUUID(), `${no} talebinde birleştirildi.`, k.id);
  for (const t of kaynaklar) await talepGoreviniKapat(db, t.id);
  return (await talepOku(db, g.id))!;
}

// 2414 a: verilen kaynaklar (boşsa hepsi) kalemleriyle geri döner. Son kaynak da çıkınca birleşik talep silinmez, iptal edilir.
export async function talepAyir(db: Db, k: Kullanici, id: string, g: TalepAyirYazimi): Promise<Talep> {
  await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, id, g.surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok });
  const t = (await talepOku(db, id))!;
  const red = ayirmaReddi(t, g.talepIdleri);
  if (red !== null) throw gecersiz(red);
  const kaynaklar = t.kaynaklar ?? [];
  const ayrilan = g.talepIdleri ?? kaynaklar.map((x) => x.talepId);
  await s.talepleriKilitle(db, ayrilan);
  await s.kalemleriKaynagaDondur(db, id, ayrilan);
  await tasinanCizimleriBirak(db, id, ayrilan);
  const nolar = kaynaklar.filter((x) => ayrilan.includes(x.talepId)).map((x) => x.no);
  await s.hareketEkle(db, id, randomUUID(), `Talepler ayrıldı: ${nolar.join(', ')}`, k.id);
  for (const kid of ayrilan) await s.hareketEkle(db, kid, randomUUID(), `${t.no} talebinden ayrıldı.`, k.id);
  if (ayrilan.length === kaynaklar.length) await s.kalemsizTalebiIptalEt(db, id, 'Bütün kaynak talepler ayrıldı.');
  return (await talepOku(db, id))!;
}

// Ayrılan parça kök talebin numarasını ekiyle taşır, sayaçtan numara harcamaz. Ek Logo'nun sınırına sığmazsa yeni numara alınır, iş durmaz.
// Çağıran aileyi kilitlemiştir: aynı ek iki kez verilmez.
async function ayrilanTalepNo(db: Db, eski: Pick<Talep, 'id' | 'no' | 'kategori'>): Promise<string> {
  const kokNo = (await s.ayrilmaAilesi(db, eski.id))[0]?.no ?? eski.no;
  const no = siradakiEkliNo(kokNo, await s.kokluTalepNolari(db, kokNo));
  return no.length > LOGO_FIS_NO_EN_COK ? talepNoAyir(db, eski.kategori ?? null) : no;
}
async function talebiAyir(db: Db, k: Kullanici, eski: Talep, yeniId: string, kalemIdleri: readonly string[], secilenTeklifler: readonly string[], kararKalir = false): Promise<{ no: string }> {
  const no = await ayrilanTalepNo(db, eski);
  await kisitKorumali({}, () => s.ayrilanTalepEkle(db, eski.id, yeniId, no), { CAKISMA: ILETILER.talepVar });
  const eslem = await s.kalemleriAyrilanTalebeTasi(db, eski.id, yeniId, kalemIdleri, secilenTeklifler, kararKalir);
  for (const m of eslem) {
    for (const b of await teklifTutamagi.bagliDosyalar(db, teklifEkiKaydi(eski.id, m.eski))) {
      await teklifTutamagi.kayittanKaydaBagla(db, teklifEkiKaydi(eski.id, m.eski), teklifEkiKaydi(yeniId, m.yeni), b.ozet, b.ekleyenId);
    }
  }
  await cizimleriTasi(db, eski.id, yeniId, false);
  // 5124: ayrılan kalemler onaylanmış talebindir; onay kaydı da taşınır, içerikleri onaysız değişmez.
  await s.talepOnaylariniKopyala(db, eski.id, yeniId);
  const ayrilan = (await talepOku(db, yeniId))!, kalan = await talepOku(db, eski.id);
  for (const { firmaId } of eski.teklifIstekleri) {
    if (eski.teklifler.some((q) => q.firmaId === firmaId)) continue;
    const gider = ayrilan.teklifIstekleri.some((x) => x.firmaId === firmaId), durur = kalan?.teklifIstekleri.some((x) => x.firmaId === firmaId) === true;
    await tedarikciEkleriniTasi(db, tedarikciEkiKaydi(eski.id, firmaId), gider ? tedarikciEkiKaydi(yeniId, firmaId) : null, !durur);
  }
  await s.hareketEkle(db, yeniId, randomUUID(), `${eski.no} talebinden ayrıldı (${kalemIdleri.length} kalem: ${ayrilan.kalemler.map((y) => y.ad).join(', ')}).`, k.id);
  if (eslem.some((m) => m.masrafKaldi)) await s.hareketEkle(db, yeniId, randomUUID(), MASRAF_ILETILERI.baskaKararda(eski.no), k.id);
  return { no };
}

// 3590 (P1, S1-S9): seçilen kalemler bu kararla onaya gider; kalanlar teklif fiyatlarıyla yeni talebe ayrılır. Tek işlem: sürüm kilidi,
// ayırma, karar ve onaya gönderme ya hep birlikte yazılır ya hiç. Onaya gönderme olağan kaydet yolundan geçer (yetki, dört göz, kur, bildirim).
export async function parcaliOnayaGonder(db: Db, k: Kullanici, id: string, g: ParcaliOnayaGonderYazimi, izYaz: FiyatIziYazici): Promise<ParcaliOnayaGonderCevabi> {
  const eski = await talepOku(db, id);
  if (eski === null) throw bulunamadi(ILETILER.talepYok);
  if (g.surum !== eski.surum) throw eskiSurum();
  const red = parcaliGonderimReddi(eski, g.kalanKalemIdleri, g.karar, await s.talepLogoyaGirdiMi(db, id));
  if (red !== null) throw gecersiz(red);
  await bolunenParcalariKilitle(db, id, true);
  await surumluGuncelle({ guncelle: () => s.talepSurumuArttir(db, id, g.surum), varMi: () => s.talepVarMi(db, id), bulunamadiIletisi: ILETILER.talepYok });
  const { no } = await talebiAyir(db, k, eski, g.ayrilanTalepId, g.kalanKalemIdleri, kararTeklifIdleri(g.karar));
  const kaynak = (await talepOku(db, id))!;
  const hareket = { id: randomUUID(), zaman: new Date().toISOString(), kisiId: k.id, kisiAdi: null,
    metin: `Kalan ${g.kalanKalemIdleri.length} kalem ${no} talebine ayrıldı; ${kaynak.kalemler.length} kalem onaya gönderildi.` };
  const gonderilen = await talepKaydet(db, k, id, { ...kaynak, karar: g.karar, durum: 'onayda', hareketler: [...kaynak.hareketler, hareket], surum: kaynak.surum }, izYaz);
  return { kaynak: gonderilen, ayrilan: gorunen(k, (await talepOku(db, g.ayrilanTalepId))!) };
}

// 2611 a, 2637 a, 2638 (Veri 2): emir ve proje tutarı ile genel gider oranı aynı dağılımdan (satirYolu) okunur. Kart türü malzeme
// kartından (malzemeOzetleri pasif ve iptal kartı da döner; bulunamayan kartın yolu bilinmiyor), emrin projesi üretim emrinden gelir.
export interface DagitilmisSiparis { talepId: string; teklifId: string; paraBirimi: string; dagilim: SiparisDagilimi; satirlar: (s.YolSatiri & { yol: SatirYolu })[]; girdiler: DagilimSatiri[]; masraf: number; baskaMasraf: number }
export async function dagitilmisSiparisler(db: Db, f: s.YolFiltresi): Promise<DagitilmisSiparis[]> {
  return yollariDagit(db, await s.siparisYolSatirlari(db, f));
}
export async function yollariDagit(db: Db, satirlar: readonly s.YolSatiri[]): Promise<DagitilmisSiparis[]> {
  if (satirlar.length === 0) return [];
  const kartlar = await malzemeOzetleri(db, [...new Set(satirlar.flatMap((r) => (r.malzemeNo === null ? [] : [r.malzemeNo])))]);
  const projeliEmirler = await emirlerinProjeleri(db, [...new Set(satirlar.flatMap((r) => (r.emirId === null ? [] : [r.emirId])))]);
  const siparisler = new Map<string, s.YolSatiri[]>();
  for (const r of satirlar) {
    const a = `${r.talepId}/${r.teklifId}`;
    siparisler.set(a, [...(siparisler.get(a) ?? []), r]);
  }
  return [...siparisler.values()].map((l) => {
    const ilk = l[0]!;
    const girdiler = l.map((r) => ({
      fason: r.fason, kartTuru: r.malzemeNo === null ? null : (kartlar.get(r.malzemeNo)?.tur ?? null),
      kartBulunamadi: r.malzemeNo !== null && !kartlar.has(r.malzemeNo),
      emirId: r.emirId, emirProjeli: r.emirId !== null && projeliEmirler.has(r.emirId), projeId: r.projeId,
      mal: Number(r.mal), miktar: Number(r.miktar), teslim: Number(r.teslim),
    }));
    const masraf = Number(ilk.masraf), baskaMasraf = Number(ilk.baskaMasraf), dagilim = siparisDagilimi(girdiler, masraf, baskaMasraf);
    return { talepId: ilk.talepId, teklifId: ilk.teklifId, paraBirimi: ilk.paraBirimi, dagilim, satirlar: l.map((r, i) => ({ ...r, yol: satirYolu(girdiler[i]!) })), girdiler, masraf, baskaMasraf };
  });
}
function hedefTutarlari(siparisler: readonly DagitilmisSiparis[], yol: 'emir' | 'proje', istenen: ReadonlySet<number>): Map<number, { tutar: string; paraBirimi: string }[]> {
  const toplam = new Map<number, Map<string, number>>();
  for (const p of siparisler) {
    for (const h of p.dagilim.hedefler.filter((x) => x.yol === yol && istenen.has(x.hedefId))) {
      const m = toplam.get(h.hedefId) ?? new Map<string, number>();
      m.set(p.paraBirimi, (m.get(p.paraBirimi) ?? 0) + h.deger);
      toplam.set(h.hedefId, m);
    }
  }
  return new Map([...toplam].map(([id, m]) => [id, [...m].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([paraBirimi, t]) => ({ tutar: (Math.round(t * 100) / 100).toFixed(2), paraBirimi }))]));
}

// 2611 a, Maliyet C1: proje başına, para birimi başına projeye giden alım değeri (KDV hariç, sipariş para biriminde; N1: proje maliyeti
// bugünün kuruyla çevirir). Yalnız proje yolundaki satırlar ve masraf payları. Değeri olmayan proje haritada yoktur.
export async function projeSatinAlmaTutarlari(db: Db, projeIdler: readonly number[]): Promise<Map<number, { tutar: string; paraBirimi: string }[]>> {
  const tekil = [...new Set(projeIdler)];
  if (tekil.length === 0) return new Map();
  return hedefTutarlari(await dagitilmisSiparisler(db, { projeIdler: tekil }), 'proje', new Set(tekil));
}

// 2638 (Maliyet K1): üretim emri başına, para birimi başına emre yazılan hizmet alımı (emir yolu: emirli talepte fason olmayan hizmet ya da
// kartsız satır, emrin projesi varsa). KDV hariç, sipariş para biriminde. Değeri olmayan emir haritada yoktur.
export async function emirHizmetTutarlari(db: Db, emirIdler: readonly number[]): Promise<Map<number, { tutar: string; paraBirimi: string }[]>> {
  const tekil = [...new Set(emirIdler)];
  if (tekil.length === 0) return new Map();
  return hedefTutarlari(await dagitilmisSiparisler(db, { emirIdler: tekil }), 'emir', new Set(tekil));
}

// 2637 a, Mimar K1: Finans genel gider önerisinde siparişli belgenin oranını buradan çeker (kablolama, genelGiderOraniCozucusu). Anahtar
// 'talepId:teklifId'; değer 0-1 (altı ondalık), malı olmayan siparişte null; satırı olmayan sipariş haritada yoktur (bilinmiyor).
export async function siparisGenelGiderOranlari(db: Db, siparisler: readonly { talepId: string; teklifId: string }[]): Promise<Map<string, number | null>> {
  const tekil = [...new Map(siparisler.map((x) => [`${x.talepId}:${x.teklifId}`, x])).values()];
  if (tekil.length === 0) return new Map();
  return new Map((await dagitilmisSiparisler(db, { siparisler: tekil })).map((p) => [`${p.talepId}:${p.teklifId}`, p.dagilim.genelGiderOrani]));
}

// 2642 b: Finans'ın verdiği belge bilgisi (belgelerinSiparisleri); satın alma finans_belge'yi okumaz.
export interface EslemeBelgesi { belgeId: number; belgeNo?: string | null; firmaId?: number | null; talepId: string; teklifId: string; kdvHaricTutar: string; paraBirimi: string; iptal: boolean }
export const siparisAnahtari = (x: { talepId: string; teklifId: string }): string => `${x.talepId}:${x.teklifId}`;
export const anahtardanSiparis = (a: string): { talepId: string; teklifId: string } => {
  const [talepId = '', teklifId = ''] = a.split(':');
  return { talepId, teklifId };
};

// 4217 D4: belgenin sipariş kümesi. Sipariş açık bir gruptaysa grubun üyeleri (sıra sipariş kimliği), değilse yalnız kendisi; `uyeler` boş
// küme grup yok demektir (eslemeSayilirMi). `nolar` yalnız gruptaki siparişlerde doludur (eşleme ekranının sipariş başlığı).
export interface SiparisKumesi { anahtarlar: string[]; uyeler: ReadonlySet<string>; nolar: ReadonlyMap<string, string>; grupNo: string | null }
export async function belgeSiparisKumeleri(db: Db, belgeler: readonly { talepId: string; teklifId: string }[]): Promise<Map<string, SiparisKumesi>> {
  const satirlar = await s.acikGrupUyeleri(db, belgeler);
  const kumeler = new Map<string, SiparisKumesi>();
  for (const b of belgeler) {
    const a = siparisAnahtari(b);
    const uyeler = satirlar.filter((x) => siparisAnahtari(x) === a);
    const anahtarlar = uyeler.map((x) => `${x.uyeTalepId}:${x.uyeTeklifId}`);
    kumeler.set(a, uyeler.length === 0
      ? { anahtarlar: [a], uyeler: new Set(), nolar: new Map(), grupNo: null }
      : { anahtarlar, uyeler: new Set(anahtarlar), nolar: new Map(uyeler.map((x) => [`${x.uyeTalepId}:${x.uyeTeklifId}`, x.uyeNo])), grupNo: uyeler[0]!.grupNo });
  }
  return kumeler;
}
// Kümenin siparişleri tek liste: satırlar sırayla birleşir, masraflar toplanır (grup tek para birimlidir, kurallar siparisGrubuReddi). Eşlenmemiş
// kalan grup toplamının oranıyla dağılır (Risk 4).
export function birlesikSiparis(kume: readonly string[], siparisler: ReadonlyMap<string, DagitilmisSiparis>): Pick<DagitilmisSiparis, 'paraBirimi' | 'satirlar' | 'girdiler' | 'masraf'> | undefined {
  const l = kume.flatMap((a) => { const p = siparisler.get(a); return p === undefined ? [] : [p]; });
  if (l.length === 0) return undefined;
  return { paraBirimi: l[0]!.paraBirimi, satirlar: l.flatMap((p) => p.satirlar), girdiler: l.flatMap((p) => p.girdiler), masraf: l.reduce((t, p) => t + p.masraf, 0) };
}

// 2642 b, 2646 a: belge başına genel gider oranı ve eşleme durumu; iptal belge haritada yok (Finans da sormaz). Eşleme belgenin güncel
// siparişinde değilse sayılmaz (Veri 1).
export async function belgeOranlariHesapla(db: Db, belgeler: readonly EslemeBelgesi[]): Promise<Map<number, { oran: number | null; esleme: EslemeDurumu }>> {
  const gecerli = belgeler.filter((b) => !b.iptal);
  if (gecerli.length === 0) return new Map();
  const kumeler = await belgeSiparisKumeleri(db, gecerli);
  const tumu = [...new Set([...kumeler.values()].flatMap((k) => k.anahtarlar))].map(anahtardanSiparis);
  const siparisler = new Map((await dagitilmisSiparisler(db, { siparisler: tumu })).map((p) => [siparisAnahtari(p), p]));
  const eslemeler = await s.faturaEslemeleri(db, gecerli.map((b) => b.belgeId));
  return new Map(gecerli.map((b) => {
    const kume = kumeler.get(siparisAnahtari(b))!;
    const p = birlesikSiparis(kume.anahtarlar, siparisler);
    const yollar = new Map((p?.satirlar ?? []).map((r) => [r.satirId, r.yol]));
    const kendi = eslemeler.filter((e) => e.belgeId === b.belgeId && e.kaldirilma === null);
    const sayilir = (e: s.EslemeSatiri): boolean => eslemeSayilirMi(siparisAnahtari(e), siparisAnahtari(b), kume.uyeler);
    const sayilanSatirlar = new Set(kendi.filter(sayilir).map((e) => e.siparisSatiriId));
    const eslenen = new Set((p?.satirlar ?? []).flatMap((r, i) => (sayilanSatirlar.has(r.satirId) ? [i] : [])));
    return [b.belgeId, belgeGenelGiderOrani({
      belgeTutari: b.kdvHaricTutar, kalanOrani: p === undefined ? null : genelGiderOrani(p.girdiler, p.masraf, eslenen),
      eslemeler: kendi.map((e) => ({ tutar: e.tutar, yol: sayilir(e) ? (yollar.get(e.siparisSatiriId) ?? null) : null })),
    })];
  }));
}

export interface FaturaEslemesiOkuma {
  belgeId: number; belgeNo: string | null; firmaAdi: string | null; belgeTutari: string; paraBirimi: string; siparisParaBirimi: string | null; surum: number;
  grup: { no: string; siparisSayisi: number } | null;
  satirlar: { siparisSatiriId: number; kalemAdi: string; miktar: string; birim: string; siparisTutari: string; yol: SatirYolu; tutar: string | null; baskaBelgelerden: string | null; siparisNo: string | null }[];
  bayat: { siparisSatiriId: number; tutar: string }[];
  eslenmemisKalan: string; oran: number | null; esleme: EslemeDurumu;
}
// 2642 b: eşleme ekranının verisi. Yetki ucundadır (Güvenlik K2: fiyat var).
export async function faturaEslemesiOku(db: Db, b: EslemeBelgesi): Promise<FaturaEslemesiOkuma> {
  const kume = (await belgeSiparisKumeleri(db, [b])).get(siparisAnahtari(b))!;
  const siparisler = new Map((await dagitilmisSiparisler(db, { siparisler: kume.anahtarlar.map(anahtardanSiparis) })).map((x) => [siparisAnahtari(x), x]));
  const p = birlesikSiparis(kume.anahtarlar, siparisler);
  const tum = await s.faturaEslemeleri(db, [b.belgeId]);
  const etkin = tum.filter((e) => e.kaldirilma === null);
  const satirlar = p?.satirlar ?? [];
  // Maliyet (21:15Z): yalnız bu belgeyle aynı para birimindeki belgeler toplanır; başka para birimi katılmaz.
  const baskaSatirlar = await s.satirlarinBaskaEslemeleri(db, b.belgeId, satirlar.map((r) => r.satirId));
  const baskaBelgeler = await belgelerinSiparisleri(db, [...new Set(baskaSatirlar.map((x) => x.belgeId))]);
  const baskaKurus = new Map<number, number>();
  for (const x of baskaSatirlar) {
    const o = baskaBelgeler.get(x.belgeId);
    if (o === undefined || o.iptal || o.paraBirimi !== b.paraBirimi) continue;
    baskaKurus.set(x.siparisSatiriId, (baskaKurus.get(x.siparisSatiriId) ?? 0) + Math.round(Number(x.tutar) * 100));
  }
  const baska = new Map([...baskaKurus].map(([k, v]) => [k, (v / 100).toFixed(2)]));
  const sayilan = etkin.filter((e) => eslemeSayilirMi(siparisAnahtari(e), siparisAnahtari(b), kume.uyeler) && satirlar.some((r) => r.satirId === e.siparisSatiriId));
  const kurus = (x: string): number => Math.round(Number(x) * 100);
  const oran = (await belgeOranlariHesapla(db, [b])).get(b.belgeId) ?? { oran: null, esleme: 'yok' as const };
  // Arayüz K9: başlıkta belge no ve tedarikçi (firma adı sahibinden).
  const firmaAdi = b.firmaId === null || b.firmaId === undefined ? null : ((await firmaAdlari(db, [b.firmaId])).get(b.firmaId) ?? null);
  return {
    belgeId: b.belgeId, belgeNo: b.belgeNo ?? null, firmaAdi, belgeTutari: b.kdvHaricTutar, paraBirimi: b.paraBirimi, siparisParaBirimi: p?.paraBirimi ?? null, surum: eslemeSurumu(tum),
    grup: kume.grupNo === null ? null : { no: kume.grupNo, siparisSayisi: kume.anahtarlar.length },
    satirlar: satirlar.map((r) => ({
      siparisSatiriId: r.satirId, kalemAdi: r.kalemAdi, miktar: r.miktar, birim: r.birim, siparisTutari: (Math.round(Number(r.mal) * 100) / 100).toFixed(2), yol: r.yol,
      tutar: sayilan.find((e) => e.siparisSatiriId === r.satirId)?.tutar ?? null, baskaBelgelerden: baska.get(r.satirId) ?? null,
      siparisNo: kume.nolar.get(siparisAnahtari(r)) ?? null,
    })),
    bayat: etkin.filter((e) => !sayilan.includes(e)).map((e) => ({ siparisSatiriId: e.siparisSatiriId, tutar: e.tutar })),
    eslenmemisKalan: ((kurus(b.kdvHaricTutar) - sayilan.reduce((t, e) => t + kurus(e.tutar), 0)) / 100).toFixed(2),
    ...oran,
  };
}

// 2642 b: tam liste kaydı; çağıran belgeyi Finans'ın kilidiyle aynı işlemde vermiştir (Mimar K1). Bayat eşlemeler de kaldırılır: liste
// belgenin bütün etkin eşlemesidir. Sürüm eskiyse 409.
export async function faturaEslemesiKaydet(db: Db, kisiId: number, b: EslemeBelgesi, g: { satirlar: readonly { siparisSatiriId: number; tutar: string }[]; surum: number }): Promise<void> {
  if (b.iptal) throw gecersiz(ILETILER.eslemeIptal);
  // Risk 3: grup, eşleme satırlarına dokunmadan önce paylaşımlı kilitlenir; küme kilitten sonra okunur.
  await s.siparisGrubunuPaylasimliKilitle(db, b);
  const kume = (await belgeSiparisKumeleri(db, [b])).get(siparisAnahtari(b))!;
  const tum = await s.faturaEslemeleri(db, [b.belgeId]);
  if (eslemeSurumu(tum) !== g.surum) throw cakisma(ILETILER.eslemeSurum);
  const kumede = new Set(kume.anahtarlar);
  const siparisSatirlari = new Set((await s.siparisYolSatirlari(db, { siparisler: kume.anahtarlar.map(anahtardanSiparis) }))
    .filter((r) => kumede.has(siparisAnahtari(r))).map((r) => r.satirId));
  const hata = eslemeListesiHatasi(g.satirlar, siparisSatirlari, b.kdvHaricTutar);
  if (hata) throw gecersiz(hata);
  const etkin = tum.filter((e) => e.kaldirilma === null);
  const yeni = new Map(g.satirlar.map((x) => [x.siparisSatiriId, x.tutar]));
  const kalan = etkin.filter((e) => yeni.get(e.siparisSatiriId) !== undefined && Number(yeni.get(e.siparisSatiriId)) === Number(e.tutar)
    && eslemeSayilirMi(siparisAnahtari(e), siparisAnahtari(b), kume.uyeler));
  await s.faturaEslemesiKaldir(db, etkin.filter((e) => !kalan.includes(e)).map((e) => e.id), kisiId);
  for (const x of g.satirlar) {
    if (!kalan.some((e) => e.siparisSatiriId === x.siparisSatiriId)) await s.faturaEslemesiEkle(db, { belgeId: b.belgeId, siparisSatiriId: x.siparisSatiriId, tutar: x.tutar, kisiId });
  }
}

// 2642 b: belge Finans'tan okunur; kaydetmede Finans aynı işlemde kilitler (Mimar K1). Finans yalnız siparişli belgeyi döner: siparişsiz
// ve bulunmayan belge aynı 422'dir (belgenin varlığı fiyat değildir ama ayrı uç gerekmez).
async function eslemeBelgesi(db: Db, belgeId: number, kilitle: boolean): Promise<EslemeBelgesi> {
  const b = (await belgelerinSiparisleri(db, [belgeId], { kilitle })).get(belgeId);
  if (b === undefined) throw gecersiz(ILETILER.eslemeSiparissiz);
  return { belgeId, ...b };
}
export async function faturaEslemesiGetir(db: Db, belgeId: number): Promise<FaturaEslemesiOkuma> {
  const b = await eslemeBelgesi(db, belgeId, false);
  if (b.iptal) throw gecersiz(ILETILER.eslemeIptal);
  return faturaEslemesiOku(db, b);
}
export async function faturaEslemesiYaz(db: Db, kisiId: number, belgeId: number, g: { satirlar: readonly { siparisSatiriId: number; tutar: string }[]; surum: number }): Promise<FaturaEslemesiOkuma> {
  const b = await eslemeBelgesi(db, belgeId, true);
  await faturaEslemesiKaydet(db, kisiId, b, g);
  return faturaEslemesiOku(db, b);
}
// 2642 b, 2646 a: Finans genel gider önerisi bunu çözücüyle çeker (kablolama). Bulunmayan, siparişsiz ve iptal belge haritada yoktur.
export async function belgeGenelGiderOranlari(db: Db, belgeIdler: readonly number[]): Promise<Map<number, { oran: number | null; esleme: EslemeDurumu }>> {
  const tekil = [...new Set(belgeIdler)];
  if (tekil.length === 0) return new Map();
  const bilgi = await belgelerinSiparisleri(db, tekil, { kilitle: false });
  return belgeOranlariHesapla(db, [...bilgi].map(([belgeId, b]) => ({ belgeId, ...b })));
}

// 4268 (karar a): Logo talep fişinden alınan taslak talep. Kart uygunluğu, katalog bağı ve açılış hızlı açmadaki gibidir (malzeme talebi);
// talep açılınca Logo kaydına ve satırlarına bağlanır, Logo'ya gönderilmez. Uygunluk önizlemede logo modülünde de bu işlevle sorulur.
export interface LogodanTalep {
  logoKayitNo: number; logoNo: string; logoTarihi: string | null; projeId: number | null;
  // 4667: hizmet true ise kalem Logo'nun hizmet satırıdır; kart alınan hizmet kartı olmalıdır (yoksa malzeme talebine uygun kart).
  kalemler: readonly { malzemeNo: number; miktar: string; logoSatirRef: number; hizmet?: boolean }[];
  // 4419 S3: otomatik almada harekete ve nota yazılır (ör. "Logo otomatik alma (anahtarı açan)"); elle almada yok.
  kaynak?: string;
  // 4429: Logo kaydının firma ve dönemi (bağ damgası); bilinmiyorsa boş.
  yer?: s.LogoYeri;
  // 4763: eksikli belgeye önceden ayrılan CORE talep numarası.
  ayrilanNo?: string;
}
export async function logoTalepKartReddleri(db: Db, nolar: readonly number[], tur: 'malzeme' | 'hizmet' = 'malzeme'): Promise<Map<number, string | null>> {
  const kartlar = await malzemeOzetleri(db, [...new Set(nolar)]);
  return new Map([...new Set(nolar)].map((no) => [no, talepKartiReddi(kartlar.get(no), tur)]));
}
export interface LogoTalepBagi { talepId: string; sayiId: number; no: string; firma: number | null; donem: number | null; zaman: Date | null }
// 4429: aynı kayıt numarası farklı dönemlerde birden çok talebe bağlı olabilir; çağıran dönemle süzer.
export async function logoKaydinaBagliTalepler(db: Db, kayitNolari: readonly number[]): Promise<Map<number, LogoTalepBagi[]>> {
  if (kayitNolari.length === 0) return new Map();
  const sonuc = new Map<number, LogoTalepBagi[]>();
  for (const r of await s.logoKaydinaBagliTalepler(db, kayitNolari.map(String))) {
    const k = Number(r.kayitNo);
    sonuc.set(k, [...(sonuc.get(k) ?? []), { talepId: r.talepId, sayiId: r.sayiId, no: r.no, firma: r.firma, donem: r.donem, zaman: r.zaman }]);
  }
  return sonuc;
}
export async function logodanTalepAc(
  db: Db, k: Kullanici, g: LogodanTalep, izYaz: FiyatIziYazici,
): Promise<{ id: string; no: string; kalemSayisi: number; sayiId: number }> {
  if (!islemVarMi(k, ISLEM.yaz)) throw yetkiYok(ILETILER.yetkiYok);
  if (g.kalemler.length === 0) throw gecersiz('Logo fişinde alınacak satır yok.');
  const kalemler = await logodanKalemler(db, k, g.kalemler);
  const notlar = `${LOGODAN_TALEP_ONEKI}${g.logoNo}${g.logoTarihi === null ? '' : `, ${g.logoTarihi.split('-').reverse().join('.')}`}${g.kaynak === undefined ? '' : ` (${g.kaynak})`}.`;
  const t: TalepYazimi = {
    id: randomUUID(), baslik: `Logo talebi ${g.logoNo}`.slice(0, 160), birim: null, talepEdenKisiId: k.id, oncelik: 'normal', ihtiyacTarihi: null,
    notlar, durum: 'taslak', iptalNedeni: '', agirliklar: null, kalemler, teklifIstekleri: [], teklifler: [], karar: null,
    onaylar: [], hareketler: [], senaryolar: [], uretimEmriId: null, projeId: g.projeId,
  };
  const acilan = await talepAc(db, k, t, izYaz, g.ayrilanNo === undefined ? {} : { talepNo: g.ayrilanNo });
  const kayitNo = String(g.logoKayitNo);
  const bagli = await kisitKorumali({}, () => s.talepLogodanBagYaz(db, t.id, kayitNo, g.yer), { CAKISMA: LOGODAN_TALEP_ILETILERI.alinmis });
  if (!bagli) throw cakisma(LOGODAN_TALEP_ILETILERI.alinmis);
  for (const [i, x] of g.kalemler.entries()) await s.talepKalemiLogodanRefYaz(db, t.id, kalemler[i]!.id, String(x.logoSatirRef));
  await s.hareketEkle(db, t.id, randomUUID(), notlar, k.id);
  return { id: t.id, no: acilan.no, kalemSayisi: kalemler.length, sayiId: (await s.talepSayiKimligi(db, t.id))! };
}
export const LOGODAN_TALEP_ILETILERI = {
  alinmis: 'Bu Logo talep fişi CORE\'a daha önce alınmış.',
  talepYok: 'Talep bulunamadı ya da Logo\'dan alınmamış.',
  taslakDegil: 'Talep onaya gönderildi ya da işleme alındı; Logo\'dan kalem eklenmez. Kalan kalem için ayrı talep açın.',
  iptalEdilmez: 'Talep onaya gönderildi ya da işleme alındı.',
  kalemEklendi: (no: string, adlar: string, kaynak: string) => `Talebe Logo'daki eksik kalem eklendi: ${no}, ${adlar} (${kaynak}).`,
  iptalEdildi: (no: string, neden: string, kaynak: string) => `Talep iptal edildi: ${no}. ${neden} (${kaynak}).`,
  baglandi: (no: string, logoNo: string) => `Talep Logo kaydına bağlandı: ${no}, Logo numarası ${logoNo}.`,
  bagYok: 'Talep Logo kaydı olmayan taleplerden değil; listeyi yenileyin.',
} as const;

// 4763: eksiği giderilen Logo satırları taslak talebe eklenir; talepte olan Logo satırı ikinci kez eklenmez. Onaya gönderilen talebin kalemi
// değişmez: onay verilen kalem kümesi büyümüş olurdu. ret: hiçbir satır eklenmedi.
export interface LogodanKalemSonucu { talepId: string; no: string; bagli: ReadonlySet<number>; eklenen: number[]; ret: string | null }
export async function logodanTalepKalemiEkle(
  db: Db, k: Kullanici, sayiId: number, g: { kalemler: LogodanTalep['kalemler']; kaynak: string },
): Promise<LogodanKalemSonucu> {
  if (!islemVarMi(k, ISLEM.yaz)) throw yetkiYok(ILETILER.yetkiYok);
  const t = await s.logodanAlinanTalebiKilitle(db, sayiId);
  if (t === null) throw cakisma(LOGODAN_TALEP_ILETILERI.talepYok);
  const bagli = new Set(t.logoSatirRefleri.map(Number));
  const eklenecek = g.kalemler.filter((x) => !bagli.has(x.logoSatirRef));
  const ret = t.durum === 'taslak' ? null : LOGODAN_TALEP_ILETILERI.taslakDegil;
  const donus = (eklenen: number[]): LogodanKalemSonucu => ({ talepId: t.id, no: t.no, bagli: new Set([...bagli, ...eklenen]), eklenen, ret });
  if (ret !== null || eklenecek.length === 0) return donus([]);
  const kalemler = await logodanKalemler(db, k, eklenecek);
  await s.logodanTalepKalemleriniEkle(db, t.id, kalemler.map((x, i) => ({ ...x, logoSatirRef: String(eklenecek[i]!.logoSatirRef) })));
  await s.hareketEkle(db, t.id, randomUUID(), LOGODAN_TALEP_ILETILERI.kalemEklendi(t.no, kalemler.map((x) => x.ad).join(', '), g.kaynak).slice(0, 2000), k.id);
  return donus(eklenecek.map((x) => x.logoSatirRef));
}
export const logodanAlinanTalepSatirlari = async (db: Db, sayiId: number): Promise<Set<number>> =>
  new Set(((await s.logodanAlinanTalebiKilitle(db, sayiId))?.logoSatirRefleri ?? []).map(Number));

// 4763: Logo'da iptal edilen ya da silinen fişin talebi. Yalnız taslak talep iptal olur; ötekinde talep değişmez, engel nedenini söyler.
export async function logodanTalepIptal(db: Db, k: Kullanici, sayiId: number, neden: string, kaynak: string): Promise<{ engel: string | null }> {
  const kilitli = await s.logodanAlinanTalebiKilitle(db, sayiId);
  const t = kilitli === null ? null : await talepOku(db, kilitli.id);
  if (kilitli === null || t === null) throw cakisma(LOGODAN_TALEP_ILETILERI.talepYok);
  if (t.durum === 'iptal') return { engel: null };
  if (t.durum !== 'taslak' || t.teklifler.length > 0) return { engel: LOGODAN_TALEP_ILETILERI.iptalEdilmez };
  const hareket = { id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: LOGODAN_TALEP_ILETILERI.iptalEdildi(kilitli.no, neden, kaynak).slice(0, 1000) };
  await talepKaydet(db, k, kilitli.id, { ...t, durum: 'iptal', iptalNedeni: neden, hareketler: [...t.hareketler, hareket] } as TalepKaydetYazimi, () => undefined);
  return { engel: null };
}

// 4763: çift sayım şüphesinde kişi Logo fişini var olan talebe bağlar; gönderim sonucu gibi yazılır, CORE bu talebi Logo'ya bir daha göndermez.
export async function talebiLogoKaydinaBagla(
  db: Db, k: Kullanici, sayiId: number, g: { logoKayitNo: string; logoNo: string; yer: s.LogoYeri },
): Promise<{ no: string }> {
  if (!islemVarMi(k, ISLEM.yaz)) throw yetkiYok(ILETILER.yetkiYok);
  const talep = await s.logoBagsizTalebiKilitle(db, sayiId);
  if (talep === null) throw cakisma(LOGODAN_TALEP_ILETILERI.bagYok);
  await kisitKorumali({}, () => talepLogoSonucu(db, sayiId, { kayitNo: g.logoKayitNo, satirlar: [], yer: g.yer }), { CAKISMA: LOGODAN_TALEP_ILETILERI.alinmis });
  await s.hareketEkle(db, talep.id, randomUUID(), LOGODAN_TALEP_ILETILERI.baglandi(talep.no, g.logoNo).slice(0, 2000), k.id);
  return { no: talep.no };
}

// 4419 S1 (Madde 1 a, 3 a): Logo'da açılmış satın alma siparişi CORE'a sipariş olarak alınır. Sipariş Logo'da verilmiştir: CORE onay basamağı
// uygulanmaz, talep taslaktan doğrudan "sipariş verildi" olur. Sipariş Logo kaynaklı işaretlenir, Logo'ya hiç yazılmaz (LOGOYA_YAZILIR);
// sabit kur siparişin Logo kurudur. Sipariş girişinin yan etkileri (ödeme planı, alım bildirimi, kart kopyası) talep kaydıyla aynıdır.
// Çağıran transaction'ı açar; aynı Logo kaydı ikinci kez alınamaz (satin_alma_siparis_logo_kayit_no_tek).
export interface LogodanSiparis {
  firmaId: number; logoKayitNo: number; logoNo: string; tarih: string; paraBirimi: 'TRY' | 'USD' | 'EUR'; kur: string | null; projeId: number | null;
  satirlar: readonly { malzemeNo: number; miktar: string; birimFiyat: string; logoSatirRef: number; termin: string | null }[];
  // 4763: eksikli belgeye önceden ayrılan CORE sipariş numarası.
  ayrilanNo?: string;
  // Talebin notuna eklenir (ör. Logo'da belge indirimi var).
  notlar?: readonly string[];
  // Harekete yazılır (ör. "Logo otomatik alma (anahtarı açan)").
  kaynak: string;
  // 4429: Logo kaydının firma ve dönemi (bağ damgası; aynadan).
  yer?: s.LogoYeri;
}
export const LOGODAN_SIPARIS_ILETILERI = {
  alinmis: 'Bu Logo satın alma siparişi CORE\'a daha önce alınmış.',
  satirYok: 'Logo siparişinde alınacak satır yok.',
  firmaYok: 'Tedarikçi CORE\'da bulunamadı.',
  kurYok: (para: string) => `${para} siparişte Logo kuru yok.`,
  siparisYok: 'Sipariş bulunamadı ya da Logo\'dan alınmamış; Logo satırı eklenmez.',
  teslimAlindi: 'Sipariş teslim alındı; kapanmış siparişe satır eklenmez.',
  kapali: 'Sipariş açık değil; kapanmış siparişe satır eklenmez.',
  faturali: 'Siparişe fatura bağlı; faturalı siparişe satır eklenmez.',
  terminDoldu: (no: string, kaynak: string) => `Siparişin boş terminleri Logo'dan dolduruldu: ${no} (${kaynak}).`,
  iptalEdildi: (no: string, neden: string, kaynak: string) => `Sipariş iptal edildi: ${no}. ${neden} (${kaynak}).`,
  baglandi: (no: string, logoNo: string) => `Sipariş Logo kaydına bağlandı: ${no}, Logo numarası ${logoNo}.`,
  bagYok: 'Sipariş bu tedarikçinin Logo kaydı olmayan siparişlerinden değil; listeyi yenileyin.',
  satirEklendi: (no: string, adlar: string, kaynak: string) => `Siparişe Logo'daki eksik satır eklendi: ${no}, ${adlar} (${kaynak}).`,
  hareket: (logoNo: string, kaynak: string) => `Logo'dan alındı: satın alma siparişi ${logoNo} (${kaynak}). Sipariş Logo'da verildi; CORE onayı yok, Logo'ya geri yazılmaz.`,
} as const;
// Logo satırlarının talep kalemleri (kart kopyası ve katalog bağıyla), satır sırasıyla.
async function logodanKalemler(db: Db, k: Kullanici, satirlar: readonly { malzemeNo: number; miktar: string; hizmet?: boolean }[]): Promise<TalepYazimi['kalemler']> {
  const nolar = [...new Set(satirlar.map((x) => x.malzemeNo))];
  const kartlar = await malzemeOzetleri(db, nolar);
  for (const x of satirlar) {
    const red = talepKartiReddi(kartlar.get(x.malzemeNo), x.hizmet === true ? 'hizmet' : 'malzeme');
    if (red !== null) throw dogrulama(red, 'kalemler');
  }
  await s.katalogEklemeKilidi(db);
  const baglar = new Map((await s.katalogBaglari(db, nolar)).map((b) => [b.no, b.id]));
  for (const no of nolar.filter((n) => !baglar.has(n))) {
    baglar.set(no, (await katalogKaydet(db, k, { id: randomUUID(), malzemeNo: no, ozellik: '', notlar: '', takmaAdlari: [], surum: null })).id);
  }
  return satirlar.map((x) => {
    const kopya = kartKopyasi(kartlar.get(x.malzemeNo)!);
    return { id: randomUUID(), katalogId: baglar.get(x.malzemeNo)!, ad: kopya.ad, ozellik: '', miktar: sade(x.miktar), birim: kopya.birim, kategori: kopya.kategori };
  });
}
// Terminsiz satır varsa siparişin beklenen teslimi boştur: boş satır termini siparişinkiyle okunur, başka satırın tarihi ona yazılmış olurdu.
const logodanBeklenenTeslim = (terminler: readonly (string | null)[]): string | null =>
  (terminler.some((x) => x === null) ? null : ([...terminler] as string[]).sort()[0] ?? null);
// 4763: eksikli Logo siparişine ayrılan numara (siparişlerin ortak sayacından); sipariş açılınca bu numarayı alır.
export const siparisNoAyir = (db: Db): Promise<string> => siparisNoVerici(db)();

export async function logodanSiparisAc(db: Db, k: Kullanici, g: LogodanSiparis, izYaz: FiyatIziYazici): Promise<{ talepId: string; talepNo: string; siparisId: number; siparisNo: string }> {
  if (!islemVarMi(k, ISLEM.yaz)) throw yetkiYok(ILETILER.yetkiYok);
  if (g.satirlar.length === 0) throw gecersiz(LOGODAN_SIPARIS_ILETILERI.satirYok);
  if (g.paraBirimi !== 'TRY' && !(g.kur !== null && Number(g.kur) > 0)) throw gecersiz(LOGODAN_SIPARIS_ILETILERI.kurYok(g.paraBirimi));
  const firma = await firmaOzeti(db, g.firmaId);
  if (firma === null) throw gecersiz(LOGODAN_SIPARIS_ILETILERI.firmaYok);
  const kalemler = await logodanKalemler(db, k, g.satirlar);
  const teklifId = randomUUID();
  const bugun = await s.bugun(db);
  const beklenenTeslim = logodanBeklenenTeslim(g.satirlar.map((x) => x.termin));
  const notlar = `Logo'dan alındı: satın alma siparişi ${g.logoNo}, ${g.tarih.split('-').reverse().join('.')}.${(g.notlar ?? []).map((x) => ` ${x}`).join('')}`;
  const t: TalepYazimi = {
    id: randomUUID(), baslik: `Logo siparişi ${g.logoNo}`.slice(0, 160), birim: null, talepEdenKisiId: k.id, oncelik: 'normal', ihtiyacTarihi: null,
    notlar, durum: 'taslak', iptalNedeni: '', agirliklar: null, kalemler, teklifIstekleri: [],
    teklifler: [{
      id: teklifId, firmaId: g.firmaId, tedarikciAdi: firma.ad.slice(0, 160), teklifTarihi: g.tarih, gecerlilik: null, paraBirimi: g.paraBirimi,
      kur: g.paraBirimi === 'TRY' ? null : g.kur, iskontoYuzdesi: '0', nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: null,
      vadeGun: 0, avansYuzdesi: '0', garantiAy: null, teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0,
      fiyatlar: kalemler.map((x, i) => ({ kalemId: x.id, birimFiyat: sade(g.satirlar[i]!.birimFiyat) })),
    }],
    karar: {
      mod: 'tek', teklifId, bolunme: [], gerekce: 'Sipariş Logo\'da verildi.', kararVerenKisiId: k.id, kararTarihi: bugun, ogrenilenler: '', sabitKurlar: [],
      siparisler: [{ teklifId, siparisNo: g.logoNo.slice(0, 40), siparisTarihi: g.tarih, beklenenTeslim, vadeBaslangici: 'teslim', teslimYeri: '', tedarikciNotu: '', icNot: '' }],
    },
    onaylar: [], hareketler: [], senaryolar: [], uretimEmriId: null, projeId: g.projeId,
  };
  const acilan = await talepAc(db, k, t, izYaz, { talepOnayisiz: true, ...(g.ayrilanNo === undefined ? {} : { siparisNo: g.ayrilanNo }) });
  const o = (await talepOku(db, t.id))!;
  await s.altKayitlariYaz(db, {
    ...o, karar: { ...o.karar!, sabitKurlar: [{ paraBirimi: g.paraBirimi, kur: g.paraBirimi === 'TRY' ? '1' : sade(g.kur)!, aylikFaizYuzdesi: null }], kurKilidi: new Date().toISOString() },
  }, siparisNoVerici(db), rfqNoVerici(db));
  await s.teklifKaynaginiYaz(db, t.id, [teklifId]);
  await s.siparisSatirBilgileriYaz(db, t.id, kalemler.map((x, i) => ({ teklifId, kalemId: x.id, beklenenTeslim: g.satirlar[i]!.termin, notlar: '' })));
  const p = await kisitKorumali({}, () => s.siparisiLogodanIsaretle(db, t.id, teklifId, String(g.logoKayitNo),
    kalemler.map((x, i) => ({ kalemId: x.id, logoSatirRef: String(g.satirlar[i]!.logoSatirRef) })), g.yer), { CAKISMA: LOGODAN_SIPARIS_ILETILERI.alinmis });
  if (p === null) throw cakisma(LOGODAN_SIPARIS_ILETILERI.alinmis);
  await s.talebiLogodanSipariseGecir(db, t.id);
  await varsayilanPlanlariYaz(db, k, t.id);
  await alimlariBildir(db, k, t.id);
  await kartKopyalariniAl(db, t.id);
  await s.hareketEkle(db, t.id, randomUUID(), LOGODAN_SIPARIS_ILETILERI.hareket(g.logoNo, g.kaynak), k.id);
  return { talepId: t.id, talepNo: acilan.no, siparisId: p.id, siparisNo: p.no };
}

// 4763 (Risk K1, R2): eksiği giderilen Logo satırları verilmiş siparişe eklenir. Talep kilitlenir; siparişte olan Logo satırı ikinci kez
// eklenmez (tekil dizin ikinci kattır). Teslim alınmış, kapanmış ya da faturası bağlı siparişe eklenmez. Kalem, fiyat ve sipariş satırı aynı
// işlemdedir; plan gelişi, ödeme planı, alım satırları ve kart kopyası sipariş değişikliğindeki gibi yenilenir. ret: hiçbir satır eklenmedi.
export interface LogodanSatirSonucu { siparisId: number; siparisNo: string; bagli: ReadonlySet<number>; eklenen: number[]; ret: string | null }
export async function logodanSiparisSatiriEkle(
  db: Db, k: Kullanici, siparisId: number, g: { satirlar: LogodanSiparis['satirlar']; paraBirimi: string | null; kaynak: string },
): Promise<LogodanSatirSonucu> {
  if (!islemVarMi(k, ISLEM.yaz)) throw yetkiYok(ILETILER.yetkiYok);
  const p = await s.logodanAlinanSiparisiKilitle(db, siparisId);
  if (p === null) throw cakisma(LOGODAN_SIPARIS_ILETILERI.siparisYok);
  const bagli = new Set(p.logoSatirRefleri.map(Number));
  const eklenecek = g.satirlar.filter((x) => !bagli.has(x.logoSatirRef));
  const siparis = { talepId: p.talepId, teklifId: p.teklifId };
  const faturali = p.faturali || ((await siparisPlanlari(db, [siparis])).get(`${p.talepId}:${p.teklifId}`)?.faturalar.length ?? 0) > 0;
  const ret = p.paraBirimi !== g.paraBirimi ? 'para' : p.talepDurumu === 'teslim_alindi' ? LOGODAN_SIPARIS_ILETILERI.teslimAlindi
    : p.talepDurumu !== 'siparis_verildi' || p.kapali ? LOGODAN_SIPARIS_ILETILERI.kapali : faturali ? LOGODAN_SIPARIS_ILETILERI.faturali : null;
  const donus = (eklenen: number[]): LogodanSatirSonucu => ({ siparisId, siparisNo: p.no, bagli: new Set([...bagli, ...eklenen]), eklenen, ret });
  if (ret !== null || eklenecek.length === 0) return donus([]);
  const once = await gelisOncesi(db, p.talepId);
  const oncekiSatirlar = await s.siparisSatirIdleri(db, p.talepId);
  const kalemler = await logodanKalemler(db, k, eklenecek);
  await s.logodanSiparisSatirlariniEkle(db, p.talepId, p.teklifId, kalemler.map((x, i) => ({
    ...x, birimFiyat: sade(eklenecek[i]!.birimFiyat), termin: eklenecek[i]!.termin, logoSatirRef: String(eklenecek[i]!.logoSatirRef),
  })));
  // Kişinin CORE'da değiştirdiği beklenen teslim korunur; yalnız satırlardan gelen tarih yeniden hesaplanır.
  if (p.beklenenTeslim === logodanBeklenenTeslim(p.terminler)) {
    await s.siparisBeklenenTesliminiYaz(db, siparisId, logodanBeklenenTeslim([...p.terminler, ...eklenecek.map((x) => x.termin)]));
  }
  await siparisRevizyonlariniYaz(db, p.talepId, oncekiSatirlar);
  await kartKopyalariniAl(db, p.talepId);
  await gelisFarkiniBildir(db, p.talepId, once);
  await otomatikPlanlariYenile(db, k, p.talepId, 'eklenen Logo satırına göre');
  await alimlariBildir(db, k, p.talepId);
  await s.hareketEkle(db, p.talepId, randomUUID(), LOGODAN_SIPARIS_ILETILERI.satirEklendi(p.no, kalemler.map((x) => x.ad).join(', '), g.kaynak).slice(0, 2000), k.id);
  return donus(eklenecek.map((x) => x.logoSatirRef));
}

// 4763 S5: açılmış siparişte olan Logo satırları (Logo satır kaydı).
export const logodanAlinanSatirlar = async (db: Db, siparisId: number): Promise<Set<number>> =>
  new Set(((await s.logodanAlinanSiparisiKilitle(db, siparisId))?.logoSatirRefleri ?? []).map(Number));

// 4763 S5: Logo'da sonradan girilen termin, verilmiş siparişin termini boş satırına yazılır; elle girilen termin ezilmez. Döner: dolan Logo satırları.
export async function logodanSiparisTerminDoldur(db: Db, k: Kullanici, siparisId: number, terminler: ReadonlyMap<number, string>, kaynak: string): Promise<Set<number>> {
  if (!islemVarMi(k, ISLEM.yaz)) throw yetkiYok(ILETILER.yetkiYok);
  const p = await s.logodanAlinanSiparisiKilitle(db, siparisId);
  if (p === null || p.talepDurumu !== 'siparis_verildi' || p.kapali || terminler.size === 0) return new Set();
  const once = await gelisOncesi(db, p.talepId);
  const dolan = await s.logodanBosTerminleriDoldur(db, p.talepId, p.teklifId, terminler);
  if (dolan.length === 0) return new Set();
  if (p.beklenenTeslim === logodanBeklenenTeslim(p.terminler)) {
    await s.siparisBeklenenTesliminiYaz(db, siparisId, logodanBeklenenTeslim((await s.logodanAlinanSiparisiKilitle(db, siparisId))!.terminler));
  }
  await gelisFarkiniBildir(db, p.talepId, once);
  await otomatikPlanlariYenile(db, k, p.talepId, 'Logo\'dan gelen termine göre');
  await alimlariBildir(db, k, p.talepId);
  await s.hareketEkle(db, p.talepId, randomUUID(), LOGODAN_SIPARIS_ILETILERI.terminDoldu(p.no, kaynak).slice(0, 2000), k.id);
  return new Set(dolan);
}

// 4763 S5: Logo'da iptal edilen ya da silinen siparişin CORE karşılığı. Yalnız mal kabulü, faturası, ödemesi, değerlendirmesi, grubu ve
// kapatması olmayan sipariş iptal edilir; ötekinde sipariş değişmez, engel nedenini söyler. Logo'ya bir şey yazılmaz (LOGOYA_YAZILIR).
export async function logodanSiparisIptal(db: Db, k: Kullanici, siparisId: number, neden: string, kaynak: string): Promise<{ engel: string | null }> {
  const p = await s.logodanAlinanSiparisiKilitle(db, siparisId);
  const t = p === null ? null : await talepOku(db, p.talepId);
  if (p === null || t === null) throw cakisma(LOGODAN_SIPARIS_ILETILERI.siparisYok);
  if (t.durum === 'iptal') return { engel: null };
  const engel = logodanIptalEngeli(t.durum, await siparisDuzenlemeOlgulari(db, t));
  if (engel !== null) return { engel };
  const hareket = { id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: LOGODAN_SIPARIS_ILETILERI.iptalEdildi(p.no, neden, kaynak).slice(0, 1000) };
  await talepKaydet(db, k, p.talepId, { ...t, durum: 'iptal', iptalNedeni: neden, hareketler: [...t.hareketler, hareket] } as TalepKaydetYazimi, () => undefined, undefined,
    { altKayitlardanSonra: async () => {}, logodaIptal: true });
  return { engel: null };
}

// 4763 S5: çift sayım şüphesinde kişi Logo kaydını var olan siparişe bağlar; gönderim sonucu gibi yazılır, CORE bu siparişi Logo'ya bir daha
// göndermez.
export async function logoKaydinaBagla(
  db: Db, k: Kullanici, siparisId: number, g: { firmaId: number; logoKayitNo: string; logoNo: string; yer: s.LogoYeri },
): Promise<{ siparisNo: string }> {
  if (!islemVarMi(k, ISLEM.yaz)) throw yetkiYok(ILETILER.yetkiYok);
  const talepId = await s.siparisTalebi(db, siparisId);
  if (talepId !== null && (await s.talepleriKilitle(db, [talepId])).length > 0) await s.siparisleriKilitle(db, talepId);
  const siparis = (await s.logoBagsizSiparisler(db, g.firmaId)).find((x) => x.siparisId === siparisId);
  if (talepId === null || siparis === undefined) throw cakisma(LOGODAN_SIPARIS_ILETILERI.bagYok);
  await kisitKorumali({}, () => siparisLogoSonucu(db, siparisId, { kayitNo: g.logoKayitNo, satirlar: [], yer: g.yer }), { CAKISMA: LOGODAN_SIPARIS_ILETILERI.alinmis });
  await s.hareketEkle(db, talepId, randomUUID(), LOGODAN_SIPARIS_ILETILERI.baglandi(siparis.no, g.logoNo).slice(0, 2000), k.id);
  return { siparisNo: siparis.no };
}

// 2614 1/2 a: idari talepten kalemsiz taslak satın alma talebi. Açan çevirendir (K3); talep eden idari talebi açandır ve harekete yazılır.
// Yetki burada da denetlenir (K2): çevirmek satın alma talebi açmaktır. Bir idari talep bir kez çevrilir (409, mevcut talep no).
export interface IdaridenTalep { idariTalepId: number; idariTalepNo: string; baslik: string; notlar: string; talepEdenKisiId: number }
export async function idariTaleptenTalepAc(db: Db, k: Kullanici, g: IdaridenTalep): Promise<{ id: string; no: string }> {
  if (!islemVarMi(k, ISLEM.talepAc) && !islemVarMi(k, ISLEM.yaz)) throw yetkiYok(ILETILER.yetkiYok);
  const onceki = (await s.idariTalepSatinAlmalari(db, [g.idariTalepId]))[0];
  if (onceki !== undefined) throw cakisma(ILETILER.idariCevrildi(onceki.no));
  const talepEden = await talepEdeniDenetle(db, k, g.talepEdenKisiId);
  const t: TalepYazimi = await acilisOnayi(db, {
    id: randomUUID(), baslik: g.baslik.trim().slice(0, 160) || g.idariTalepNo, birim: null, talepEdenKisiId: talepEden, oncelik: 'normal',
    ihtiyacTarihi: null, notlar: g.notlar.slice(0, 4000), durum: 'taslak', iptalNedeni: '', agirliklar: null, kalemler: [], teklifIstekleri: [],
    teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [], uretimEmriId: null, projeId: null, kategori: await hazirKategori(db, 'IDR'),
  });
  const no = await talepNoAyir(db, t.kategori ?? null);
  await kisitKorumali({}, () => s.talepEkle(db, t, no, talepEden, k.id, false, g.idariTalepId), { CAKISMA: ILETILER.idariCevrildi('başka bir') });
  await acilisGonderiminiYaz(db, k, t, no);
  if (t.durum === 'taslak') await talepGoreviniAc(db, { ...t, no }, { acan: k.id, yapan: k.id });
  const ad = (await kisiAdlari(db, [talepEden])).get(talepEden) ?? `#${talepEden}`;
  await s.hareketEkle(db, t.id, randomUUID(), `İdari talep ${g.idariTalepNo} çevrildi; talep eden: ${ad}`, k.id);
  return { id: t.id, no };
}

// 2614 1/2 a: idari talep başına çevrildiği satın alma talebi; çevrilmemiş idari talep haritada yok.
export async function idariTalepSatinAlmalari(db: Db, idariIdler: readonly number[]): Promise<Map<number, { talepId: string; no: string; durum: string }>> {
  const tekil = [...new Set(idariIdler)];
  if (tekil.length === 0) return new Map();
  return new Map((await s.idariTalepSatinAlmalari(db, tekil)).map((r) => [r.idariTalepId, { talepId: r.talepId, no: r.no, durum: r.durum }]));
}

// 4217-2 D2: sipariş grubu. Üye siparişin satırı, teslimi ve finans bağı değişmez; yalnız `grup_id` yazılır. Siparişte sürüm sütunu yok:
// adaylar satır kilidiyle okunur ve koşullar kilitten sonraki hâle bakar.
async function siparisGrubuKur(db: Db, id: string): Promise<SiparisGrubu> {
  const g = await s.siparisGrubuOku(db, id);
  if (g === null) throw bulunamadi(SIPARIS_GRUBU_ILETILERI.grupYok);
  const uyeler = await s.siparisGrubuUyeleriOku(db, id);
  const hareketler = await s.siparisGrubuHareketleriOku(db, id);
  const tedarikciAdi = await s.siparisGrubuTedarikciAdi(db, id);
  const kisiler = await kisiAdlari(db, [g.olusturanKisiId, ...hareketler.map((h) => h.kisiId)]);
  return {
    id: g.id, no: g.no, firmaId: g.firmaId, tedarikciAdi, paraBirimi: g.paraBirimi as SiparisGrubu['paraBirimi'], projeId: g.projeId, durum: g.durum,
    logoDurumu: g.logoDurumu, logoKayitNo: g.logoKayitNo, logoHata: g.logoHata, logoIptalDurumu: g.logoIptalDurumu, logoIptalHata: g.logoIptalHata, olusturanKisiId: g.olusturanKisiId, olusturanAdi: kisiler.get(g.olusturanKisiId) ?? null, olusturma: g.olusturma,
    uyeler, hareketler: hareketler.map((h) => ({ ...h, kisiAdi: kisiler.get(h.kisiId) ?? null })),
  };
}
export async function siparisGrubuOku(db: Db, id: string): Promise<SiparisGrubu> {
  return siparisGrubuKur(db, id);
}
export async function siparisGrubuBirlestir(db: Db, k: Kullanici, g: SiparisGrubuBirlestirYazimi): Promise<SiparisGrubu> {
  const adaylar = await s.siparisleriGrupAdayiOlarakKilitle(db, g.siparisIdleri);
  // 4217 D2b (Risk 7): kilitten sonra Logo giden izi sorulur; işçi niyeti önceki turda yazar, gönderim sonraki turdadır.
  const izli = await siparisLogoIzCozucu(db, 'siparis', adaylar.map((a) => a.id));
  const red = siparisGrubuReddi(adaylar.map((a) => ({ ...a, logoIzi: izli.has(a.id) })), g.siparisIdleri.length);
  if (red !== null) throw gecersiz(red);
  const ilk = adaylar[0]!;
  const no = await belgeNo(db, 'satin-alma.siparis-no', async (x) => (await s.siparisNoVarMi(db, x)) || (await s.siparisGrubuNoVarMi(db, x)));
  await kisitKorumali({}, () => s.siparisGrubuEkle(db, { id: g.id, no, firmaId: ilk.firmaId!, paraBirimi: ilk.paraBirimi, projeId: ilk.projeId, kisiId: k.id }),
    { CAKISMA: SIPARIS_GRUBU_ILETILERI.numaraVar });
  if ((await s.siparisleriGrubaBagla(db, g.id, g.siparisIdleri)) !== g.siparisIdleri.length) throw cakisma(SIPARIS_GRUBU_ILETILERI.grupta('Sipariş'));
  // Üyeler Logo kuyruğundaysa (bekliyor) grup tek fiş olarak kuyruğa girer; üyeler grup_id ile kuyruktan çıkar.
  if (adaylar.some((a) => a.logoDurumu === 'bekliyor')) await s.siparisGrubuLogoyaIsaretle(db, g.id);
  const adlari = adaylar.map((a) => a.no ?? a.siparisNo);
  await s.siparisGrubuHareketiEkle(db, g.id, randomUUID(), `Siparişler gruplandı: ${adlari.join(', ')}`, k.id);
  for (const a of adaylar) await s.hareketEkle(db, a.talepId, randomUUID(), `Sipariş ${a.no ?? a.siparisNo} ${no} grubuna alındı.`, k.id);
  return siparisGrubuKur(db, g.id);
}
// 4217 D4 (Risk 2): grup ayrılınca üye satırlarındaki, belgesinin siparişi başka olan eşlemeler kaldırılmış yazılır (iz kalır); aynı
// siparişler yeniden gruplanırsa eski eşleme dirilmez. Belgenin siparişi Finans'tan kilitsiz okunur (Risk tur 2 a: Ayır belge kilidi almaz).
async function grupEslemeleriniKaldir(db: Db, kisiId: number, grupId: string): Promise<void> {
  const eslemeler = await s.grupUyeSatirEslemeleri(db, grupId);
  if (eslemeler.length === 0) return;
  const belgeler = await belgelerinSiparisleri(db, [...new Set(eslemeler.map((e) => e.belgeId))], { kilitle: false });
  const kaldirilacak = eslemeler.filter((e) => {
    const b = belgeler.get(e.belgeId);
    return b === undefined || siparisAnahtari(b) !== siparisAnahtari(e);
  });
  await s.faturaEslemesiKaldir(db, kaldirilacak.map((e) => e.id), kisiId);
}
export async function siparisGrubuAyir(db: Db, k: Kullanici, id: string, g: SiparisGrubuAyirYazimi): Promise<SiparisGrubu> {
  const grup = await s.siparisGrubuOku(db, id, true);
  if (grup === null) throw bulunamadi(SIPARIS_GRUBU_ILETILERI.grupYok);
  // 4217 D2b-2: Logo'daki grup iki aşamada ayrılır: önce fişi iptal edilir (istek kuyruğa), sonuç gelince ayırma tamamlanır. Üyeler grup
  // fişi iptal edilmeden tek başına gitmez (aynı mal Logo'da iki fişte açık kalmaz).
  if (grup.durum === 'acik' && grup.logoKayitNo !== null) {
    const red = logodakiGrupAyirmaReddi(grup, await s.grupUyesindeTeslimVar(db, id));
    if (red !== null) throw gecersiz(red);
    await s.grupAyirmaIstegiYaz(db, id, k.id, g.not);
    await s.siparisGrubuHareketiEkle(db, id, randomUUID(), `Ayırma istendi; Logo fişi iptal ediliyor${g.not === '' ? '' : ` (${g.not})`}`, k.id);
    return siparisGrubuKur(db, id);
  }
  const izli = grup.logoDurumu !== null && (await siparisLogoIzCozucu(db, 'siparis-grubu', [grup.sayiId])).size > 0;
  const red = siparisGrubuAyirmaReddi(grup, izli);
  if (red !== null) throw gecersiz(red);
  await s.siparisGrubuLogoKuyrugunuBirak(db, id);
  const uyeler = await s.siparisGrubuUyeleriOku(db, id);
  await grupEslemeleriniKaldir(db, k.id, id);
  await s.siparisleriGruptanCikar(db, id);
  await s.siparisGrubuIptalEt(db, id);
  await s.siparisGrubuHareketiEkle(db, id, randomUUID(), `Grup ayrıldı: ${uyeler.map((u) => u.no ?? u.siparisNo).join(', ')}${g.not === '' ? '' : ` (${g.not})`}`, k.id);
  for (const u of uyeler) await s.hareketEkle(db, u.talepId, randomUUID(), `Sipariş ${u.no ?? u.siparisNo} ${grup.no} grubundan ayrıldı.`, k.id);
  return siparisGrubuKur(db, id);
}
// 4217 D2b-2 (Risk R2): Logo fiş iptalini kesin reddettiyse istek geri alınır; grup Logo'da açık kalır. Logo iptalde karşılamaları önce
// kaldırmış olabilir: üye satırlarının karşılama alanları boşalır, karşılama turu yeniden yazar.
export async function siparisGrubuAyirmaGeriAl(db: Db, k: Kullanici, id: string): Promise<SiparisGrubu> {
  const grup = await s.siparisGrubuOku(db, id, true);
  if (grup === null) throw bulunamadi(SIPARIS_GRUBU_ILETILERI.grupYok);
  if ((await s.grupAyirmaGeriAlYaz(db, id)) === null) throw gecersiz(SIPARIS_GRUBU_ILETILERI.ayirmaGeriAlinamaz);
  await s.grupUyeKarsilamalariniBosalt(db, id, false);
  await s.siparisGrubuHareketiEkle(db, id, randomUUID(), 'Ayırma geri alındı; grup Logo\'da açık kalır.', k.id);
  return siparisGrubuKur(db, id);
}
// 4217 D2b-2: grubun Logo fiş iptalinin sonucu (Logo işi). Kesin ret 'hata' yazar (kendiliğinden yinelenmez); bağlantı ya da belirsiz
// sonuçta istek kuyrukta kalır. Başarıda ayırma aynı işlemde tamamlanır; ikinci başarı değiştirmez. İstek geri alınmışsa açık hata atılır
// (Logo'daki fiş iptal edilmiş olabilir; giden kutusunda görünür).
export async function siparisGrubuLogoIptalSonucu(db: Db, sayiId: number, sonuc: { tamam: true } | { hata: string }, kesin: boolean): Promise<void> {
  if ('hata' in sonuc) {
    if (kesin) await s.grupIptalHatasiYaz(db, sayiId, logoHatasi(sonuc.hata));
    return;
  }
  const g = await s.grupIptalBasarisiYaz(db, sayiId);
  if (g === null) {
    if (await s.grupIptalTamamMi(db, sayiId)) return;
    throw gecersiz(`Sipariş grubu ${String(sayiId)}: ayırma isteği yok ya da geri alındı; Logo'daki fiş iptal edilmiş olabilir, Logo'da kontrol edilmeli.`);
  }
  await grubuAyirmayiTamamla(db, g.id, g.kisiId, g.not ?? '');
}
async function grubuAyirmayiTamamla(db: Db, grupId: string, kisiId: number, not: string): Promise<void> {
  const grup = (await s.siparisGrubuOku(db, grupId, true))!;
  const uyeler = await s.siparisGrubuUyeleriOku(db, grupId);
  await grupEslemeleriniKaldir(db, kisiId, grupId);
  await s.grupUyeKarsilamalariniBosalt(db, grupId, true);
  // Risk R1 (c): istek ile iptal arasında teslim yazıldıysa üyeler kuyruğa girmez (kendiliğinden ikinci fiş yok); talep geçmişi söyler.
  const teslimli = await s.grupUyesindeTeslimVar(db, grupId);
  if (!teslimli) await s.grupUyeleriniLogoKuyrugunaAl(db, grupId);
  await s.siparisleriGruptanCikar(db, grupId);
  await s.siparisGrubuIptalEt(db, grupId);
  await s.siparisGrubuHareketiEkle(db, grupId, randomUUID(), `Logo fişi iptal edildi; grup ayrıldı: ${uyeler.map((u) => u.no ?? u.siparisNo).join(', ')}${not === '' ? '' : ` (${not})`}`, kisiId);
  for (const u of uyeler) {
    const no = u.no ?? u.siparisNo;
    await s.hareketEkle(db, u.talepId, randomUUID(), teslimli ? SIPARIS_GRUBU_ILETILERI.ayrilanTeslimli(no, grup.no) : `Sipariş ${no} ${grup.no} grubundan ayrıldı; Logo'ya tek başına gider.`, kisiId);
  }
}
export function logoyaIptalGidecekSiparisGruplari(db: Db, sinir: number): Promise<({ id: number; no: string; logoKayitNo: string; durum: 'bekliyor' } & s.LogoBagDamgasi)[]> {
  return s.logoyaIptalGidecekGruplarOku(db, sinir);
}

// ---- 4658 D2: siparişi verilmiş teklifi "Düzenlemeye aç" (kart b; Risk 7 + 6 koşul). Fason gidişi üretim emirlerindedir; kablolamayla gelir.
export type FasonGidisiCozucusu = (db: Db, isEmriIdleri: readonly number[]) => Promise<Set<number>>;
let fasonGidisiCozucu: FasonGidisiCozucusu | null = null;
export function fasonGidisiCozucusuKaydet(cozucu: FasonGidisiCozucusu | null): void { fasonGidisiCozucu = cozucu; }

async function siparisDuzenlemeOlgulari(db: Db, t: Talep): Promise<SiparisDuzenlemeOlgusu[]> {
  const siparisler = t.karar?.siparisler ?? [];
  if (siparisler.length === 0) return [];
  const teklifIdler = siparisler.map((x) => x.teklifId);
  const planlar = await siparisPlanlari(db, teklifIdler.map((teklifId) => ({ talepId: t.id, teklifId })));
  const eslemeli = await s.eslemeliSiparisler(db, t.id);
  const alacakli = new Set(await alacakliSiparisler(db, t.id, teklifIdler));
  const degerlendirilmis = await s.degerlendirilmisSiparisler(db, t.id);
  const logoIzli = await siparisLogoIzCozucu(db, 'siparis', siparisler.flatMap((x) => (x.id === undefined ? [] : [x.id])));
  const isEmirleri = await s.siparisIsEmirleri(db, t.id);
  const giden = fasonGidisiCozucu === null || isEmirleri.length === 0 ? new Set<number>() : await fasonGidisiCozucu(db, isEmirleri.map((x) => x.isEmriId));
  const olgular: SiparisDuzenlemeOlgusu[] = [];
  for (const x of siparisler) {
    const firmaId = t.teklifler.find((q) => q.id === x.teklifId)?.firmaId ?? null;
    const eposta = firmaId === null ? [] : await belgeGonderimGecmisi(db, 'siparis-emri', `${t.id}:${String(firmaId)}`);
    const logo = x.logo;
    olgular.push({
      no: x.no ?? x.siparisNo,
      teslimVar: x.satirlar.some(teslimKaydiVarMi),
      faturaVar: eslemeli.has(x.teklifId) || (planlar.get(`${t.id}:${x.teklifId}`)?.faturalar.length ?? 0) > 0,
      alacakVar: alacakli.has(x.teklifId), degerlendirildi: degerlendirilmis.has(x.teklifId),
      logodanAlindi: logo?.logodanAlindi === true, grupta: x.grup !== null,
      kapatmaVeyaBekletme: (logo?.kapatmaDurumu ?? null) !== null || (logo?.bekletmeDurumu ?? null) !== null,
      // Kayıt numarası yokken giden izi (niyet, deneme) ya da hata varsa Logo'da sipariş oluşmuş olabilir: Logo'da bakılmadan açılmaz.
      logoBelirsiz: (logo?.kayitNo ?? null) === null && ((x.id !== undefined && logoIzli.has(x.id)) || logo?.durum === 'hata'),
      fasonGitti: isEmirleri.some((i) => i.teklifId === x.teklifId && giden.has(i.isEmriId)),
      logoKayitli: (logo?.kayitNo ?? null) !== null, epostaGitti: eposta.length > 0,
    });
  }
  return olgular;
}

export async function siparisDuzenlemesi(db: Db, id: string): Promise<SiparisDuzenlemesiCevabi> {
  const t = await talepOku(db, id);
  if (t === null) throw bulunamadi(ILETILER.talepYok);
  const olgular = await siparisDuzenlemeOlgulari(db, t);
  return { engel: siparisDuzenlemeReddi(t.durum, olgular), uyarilar: siparisDuzenlemeUyarilari(olgular) };
}

// Talep ve siparişler kilitlenir, olgular kilitten sonra okunur (Risk 6); iz kopyası, ödeme planının kaldırılması ve siparişin kalkması
// (karar kaydı yolu) tek işlemdedir (Risk 3). Karar ve onay geçmişi kalır; kur kilidi kalkar, yeniden onaya gönderince yeni onay gerekir (4658 D1).
export async function siparisiDuzenlemeyeAc(db: Db, k: Kullanici, id: string, g: DuzenlemeyeAcYazimi, izYaz: FiyatIziYazici): Promise<DuzenlemeyeAcCevabi> {
  if ((await s.talepleriKilitle(db, [id])).length === 0) throw bulunamadi(ILETILER.talepYok);
  await s.siparisleriKilitle(db, id);
  const eski = await talepOku(db, id);
  if (eski === null) throw bulunamadi(ILETILER.talepYok);
  if (g.surum !== eski.surum) throw eskiSurum();
  birlesmisiReddet(eski);
  const olgular = await siparisDuzenlemeOlgulari(db, eski);
  const red = siparisDuzenlemeReddi(eski.durum, olgular);
  if (red !== null) throw gecersiz(red);
  const uyarilar = siparisDuzenlemeUyarilari(olgular);
  const izler = await s.siparisIptalIziYaz(db, id, g.gerekce, k.id);
  // Risk (D2a bakışı): fason adımın firması eski siparişin tedarikçisinde kalırsa parça yeni sipariş verilmeden eski firmaya gidebilirdi.
  let bosalan = 0;
  for (const x of await s.siparisFasonFirmalari(db, id)) if (await fasonFirmasiniSiparisIptalindeBosalt(db, k.id, x.isEmriId, x.firmaId)) bosalan += 1;
  if (bosalan > 0) uyarilar.push(SIPARIS_DUZENLEME_ILETILERI.fasonFirmaBosaldi(bosalan));
  for (const x of eski.karar?.siparisler ?? []) await siparisOdemePlaniKaldir(db, { talepId: id, teklifId: x.teklifId });
  const hareket = (metin: string) => ({ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin });
  const nolar = izler.map((x) => x.no ?? '-');
  const karar = eski.karar === null ? null : { ...eski.karar, siparisler: [] };
  const talep = await talepKaydet(db, k, id, {
    ...eski, durum: 'degerlendirme', karar, surum: g.surum,
    hareketler: [...eski.hareketler, hareket(SIPARIS_DUZENLEME_ILETILERI.hareket(nolar, g.gerekce)), ...uyarilar.map(hareket)],
  } as TalepKaydetYazimi, izYaz, undefined, { altKayitlardanSonra: async () => {}, duzenlemeyeAcma: true });
  return { talep, uyarilar };
}
