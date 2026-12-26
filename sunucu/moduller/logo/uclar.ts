import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { bulunamadi, yetkiYok } from '#cekirdek/hata.ts';
import { uc } from '#cekirdek/uc.ts';
import { disDuzeltmeCevabi, disDuzeltmelerCevabi, disSiparisCevabi, disSiparisDuzeltGovdesi, disSiparisSorgusu } from '#paylasilan/sozlesme/logo.ts';
import { logoCariHazirlikCevabi, logoCariHazirlikSorgusu, logoCrmCevabi, logoCrmDenetimiCevabi, logoCrmKodCevabi, logoCrmKodSorgusu, logoCrmSorgusu, logoGidenIzlemeCevabi, logoProjeDurumuCevabi, logodakiSatirlarCevabi, logoRozetCevabi, logoRozetSorgusu, logoProjeParametresi, logoYenidenGonderCevabi, logoYenidenGonderGovdesi, gitmeyenBelgelerCevabi } from '#paylasilan/sozlesme/logo.ts';
import { logoBelirsizKontrolCevabi, logoKontrolluGonderCevabi, logoKontrolluGonderGovdesi, logoBelirsizKontrolSorgusu } from '#paylasilan/sozlesme/logo.ts';
import { logoTekKayitCevabi, logoTekKayitGovdesi, logoTekKayitSorgusu } from '#paylasilan/sozlesme/logo.ts';
import { tekKayitYaz } from './tek-kayit.ts';
import { logoTeklifDurumlariCevabi } from '#paylasilan/sozlesme/logo.ts';
import { teklifDurumlariListesi } from './teklif-durumu.ts';
import { irsaliyeGonderimDurumuCevabi, irsaliyeGonderimDurumuSorgusu, irsaliyeCevabi, irsaliyeListesiCevabi, irsaliyeListesiSorgusu, irsaliyeParametresi, siparisLogoOzetiCevabi, siparisLogoOzetiSorgusu } from '#paylasilan/sozlesme/logo.ts';
import { irsaliyeGetir, irsaliyeListesi } from './irsaliye.ts';
import { irsaliyeGonderimDurumlari } from './irsaliye-durumu.ts';
import { bekleyenAlisFaturalariCevabi, faturaEslesmeCevabi, faturaEslesmeSorgusu } from '#paylasilan/sozlesme/logo.ts';
import { bekleyenAlisListesi, faturaEslesmeListesi } from './fatura-eslesme.ts';
import { siparisLogoOzeti } from './siparis-ozeti.ts';
import { belgeBagla, belgeBaginiKaldir } from './elle-bag.ts';
import { logodanSiparisAl, logodanSiparisOnizle } from './logodan-alma.ts';
import { logodanProjeAl, logodanProjeBagla, logodanProjeOnizle } from './logodan-proje-alma.ts';
import { logodanTalepAl, logodanTalepOnizle } from './logodan-talep-alma.ts';
import { logodanTalepAlCevabi, logodanTalepAlGovdesi, logodanTalepAlmaCevabi, logodanTalepAlmaSorgusu } from '#paylasilan/sozlesme/logo.ts';
import { logodanSiparisAlCevabi, logodanSiparisAlGovdesi, logodanSiparisAlmaCevabi, logodanSiparisAlmaSorgusu } from '#paylasilan/sozlesme/logo.ts';
import { logodanProjeAlGovdesi, logodanProjeAlmaCevabi, logodanProjeAlmaSorgusu, logodanProjeBaglaGovdesi, logodanProjeCevabi } from '#paylasilan/sozlesme/logo.ts';
import { logoAynaListesiCevabi, logoAynaListesiSorgusu, logoOtomatikAlmaCevabi, logoOtomatikAlmaSorgusu, type LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import { logoAynaAlCevabi, logoAynaAlGovdesi, logoAynaAlParametresi, logoAynaIcerikCevabi, logoAynaIcerikGovdesi, logoSipariseEkleCevabi } from '#paylasilan/sozlesme/logo.ts';
import { siparisinLogodakiSatirlari } from './logodaki-durum.ts';
import { bekleyenAyrintisi, bekleyenler, siparisinLogoEksigi } from './otomatik-alma/bekleyen.ts';
import {
  logoBagAdaylariCevabi, logoBekleyenlerCevabi, logoBelgeAyrintisiCevabi, logoFarkGorulduGovdesi, logoVarOlanaBaglaCevabi, logoVarOlanaBaglaGovdesi, siparisinLogoEksigiCevabi,
  siparisinLogoEksigiParametresi,
} from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import {
  aynaListesi, bagAdaylari, coreaAl, elleTurIste, farkGoruldu, gecmisIcerikleriOku, otomatikAlmaCevabi, sipariseEkle, varOlanaBagla, yeniSiparisOlarakAl,
} from './otomatik-alma/servis.ts';
import { logoBagKaldirGovdesi, logoBelgeBagCevabi, logoBelgeBaglaGovdesi, type LogoBaglanabilirTur } from '#paylasilan/sozlesme/logo.ts';
import { projeLogoDurumu } from './proje.ts';
import { logoProjeAynasi } from './proje-aynasi.ts';
import { logoProjeAynaCevabi, logoProjeAynaSorgusu } from '#paylasilan/sozlesme/logo.ts';
import { birimSetiCevabi, birimSetiEkleGovdesi, birimSetiParametresi, birimSetleriCevabi, logoGecisKomutuCevabi, logoHazirlikCevabi, logoKontrolCevabi } from '#paylasilan/sozlesme/logo.ts';
import { logoBelgeAramaCevabi, logoBelgeAramaSorgusu, type LogoBelgeAramaTuru, logoHizmetAramaCevabi, logoMalzemeAramaCevabi, logoMalzemeAramaDurumuCevabi, logoMalzemeAramaSorgusu, logoMalzemeEkleCevabi, logoMalzemeEkleGovdesi } from '#paylasilan/sozlesme/logo.ts';
import { logoSonAlisCevabi, logoSonAlisSorgusu } from '#paylasilan/sozlesme/logo.ts';
import { sonAlisOnerileri } from './son-alis.ts';
import { logoKartAlislariCevabi, logoKartBolumuCevabi, logoKartHareketleriCevabi, logoKartHareketSorgusu, logoKartParametresi } from '#paylasilan/sozlesme/logo.ts';
import { STOK_ISLEMLERI } from '#paylasilan/islemler/stok.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import { kartBolumu } from './kart-bolumu.ts';
import { belgeIcerigiUclari } from './belge-icerigi-uclari.ts';
import { sozlukAnlikUclari } from './ek-uclar-sozluk-anlik.ts';
import { entegrasyonAkisParametresi, entegrasyonGunlukCevabi, entegrasyonGunlukSorgusu, entegrasyonKomutCevabi, entegrasyonYonetimiCevabi } from '#paylasilan/sozlesme/entegrasyon.ts';
import { baglantiTesti, gunlukListesi, simdiOku, yonetimOzeti } from './yonetim.ts';
import { disDuzeltmeAcik, ortamKoprusu, ortamOzeti } from './baglanti.ts';
import { disDuzeltmeleri, disSiparisDuzelt } from './dis-siparis.ts';
import { FIYAT_GOREN_ISLEMLER as SATIN_ALMA_FIYAT_GOREN_ISLEMLER } from '../satin-alma/disari.ts';
import { logoKartDurumlari } from '../malzemeler/disari.ts';
import { logodaBelgeAra, logodaBelgeKontrol, logodaHizmetAra, logodaKontrolluGonder, logodaMalzemeAra, logodanTekKayitOku, logodanDisSiparisOku, logodanKartAlislari, logodanKartHareketleri, projeKurulumu } from './isler.ts';
import {
  BEKLEME_NEDENLERI, belgeRozetleri, cariCrmDurumlari, cariKodCrmDurumlari, cariHazirligi, crmDenetimi, birimSetiEkle, birimSetiKaldir, birimSetleriniGetir, duranlariYenidenGonder, gecisiBitir, gidenIzleme, gitmeyenBelgeler, hazirlik, kontrol, LOGO_ARAMA_KAPALI,
  logoAramaSonucunuEkle, logoBelgeAramasiAcik, logoMalzemeAramasiAcik,
} from './servis.ts';

// 3201 a: bölümü kartı görebilen ister; stok ve hareket parçası yalnız stoğu okuyabilene (stok uçlarının okuma yetkisi; malzeme
// sayfası olup stok sayfası olmayan rol depo miktarını burada da görmez), fiyat parçası yalnız alış fiyatını görebilene.
const KART_OKUMA = { biri: ['sayfa.malzemeler'] } as const;
const KART_STOK = ['sayfa.stok', ...STOK_ISLEMLERI] as const;
const KART_FIYAT = ['satin-alma.fiyat-oku', 'satin-alma.yaz', 'finans.maliyet-oku'] as const;

// 3344: rozet, belgeyi görebilen okur; tür başına o belgenin okuma yetkisi (ucun yetkisi bunların birleşimidir).
const ROZET_YETKISI = {
  malzeme: ['sayfa.malzemeler'],
  proje: ['sayfa.projeler', 'projeler.oku'],
  'satis-siparisi': ['siparisler.oku'],
  teklif: ['siparisler.oku'],
  'satin-alma-siparisi': ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'],
  // 4540 (6): talep rozeti satın almayı görenlerde (yalnız talep açan kişi rozet sormaz; ucun yetkisi değişmez).
  talep: ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'],
} as const;
const ROZET_OKUMA = {
  biri: ['sayfa.malzemeler', 'sayfa.projeler', 'projeler.oku', 'siparisler.oku', 'satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'],
} as const;

// 3360 a: "Logo'da ara" belgeyi görebilen arar; tür başına o listenin okuma yetkisi (ucun yetkisi bunların birleşimidir).
const ARAMA_YETKISI = {
  proje: ['sayfa.projeler', 'projeler.oku'],
  'satis-siparisi': ['siparisler.oku', 'siparisler.yaz'],
  teklif: ['siparisler.oku', 'siparisler.yaz'],
  talep: ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'],
  'satin-alma-siparisi': ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'],
} as const;
const ARAMA_OKUMA = {
  biri: ['sayfa.projeler', 'projeler.oku', 'siparisler.oku', 'siparisler.yaz', 'satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'],
} as const;
// 3360-2 a: bağlamak belgeyi yazabilenin; bağı kaldırmak yöneticinin (Sistem Ayarları yazma yetkisi, yeni yetki yok).
const BAGLAMA_YETKISI: Readonly<Record<LogoBaglanabilirTur, Islem>> = { proje: 'projeler.yaz', 'satis-siparisi': 'siparisler.yaz', teklif: 'siparisler.yaz' };
// Tutar fiyat yetkisiyle: satışta siparisler.fiyat-oku; alışta satın almanın fiyat gören işlemleri (fiyat-oku, yaz ya da onayla; yalnız
// satin-alma.oku fiyatsızdır, 3401-1 a); proje ve talepte tutar yok.
const ARAMA_FIYAT_YETKISI: Readonly<Record<LogoBelgeAramaTuru, readonly Islem[]>> = {
  proje: [], 'satis-siparisi': ['siparisler.fiyat-oku'], teklif: ['siparisler.fiyat-oku'], talep: [], 'satin-alma-siparisi': SATIN_ALMA_FIYAT_GOREN_ISLEMLER,
};

// Birim seti listesi: malzemelerin "Logo gönderimi" sayfası karşılık seçerken okur (LB9 a); elle ekleme ve kaldırma yalnız yöneticide (LB11 a).
const ALMA_FIYAT_YETKISI: Islem = 'siparisler.fiyat-oku';
// 4174 onay yetkisi b: onaylayamayan Logo'dan taslak sipariş alır. Önizleme ve alma aynı kuralı kullanır.
const onayliAlir = (k: Kullanici): boolean => islemVarMi(k, 'siparisler.onayla');
// 4422: otomatik alma şeridini belgeyi görebilen okur; tutar yalnız fiyat görene. Satın alma (4419) kendi yetkilerini ekler.
const OTOMATIK_ALMA_YETKISI: Readonly<Record<LogoOtomatikAlmaTuru, readonly Islem[]>> = {
  'satis-siparisi': ['siparisler.oku', 'siparisler.yaz'],
  'satis-teklifi': ['siparisler.oku', 'siparisler.yaz'],
  'satin-alma-siparisi': ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'],
  'satin-alma-talebi': ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'],
};
const OTOMATIK_ALMA_FIYAT: Readonly<Record<LogoOtomatikAlmaTuru, readonly Islem[]>> = {
  'satis-siparisi': [ALMA_FIYAT_YETKISI],
  'satis-teklifi': [ALMA_FIYAT_YETKISI],
  'satin-alma-siparisi': SATIN_ALMA_FIYAT_GOREN_ISLEMLER,
  'satin-alma-talebi': SATIN_ALMA_FIYAT_GOREN_ISLEMLER,
};

// Türün belgelerini okuyamayan reddedilir; dönen değer fiyatını görüp görmediğidir.
function turunFiyatiniGorur(kullanici: Kullanici | null, tur: LogoOtomatikAlmaTuru): boolean {
  if (kullanici === null || !OTOMATIK_ALMA_YETKISI[tur].some((i) => islemVarMi(kullanici, i))) throw yetkiYok();
  return OTOMATIK_ALMA_FIYAT[tur].some((i) => islemVarMi(kullanici, i));
}

const OTOMATIK_ALMA_YAZMA: Readonly<Record<LogoOtomatikAlmaTuru, Islem>> = {
  'satis-siparisi': 'siparisler.yaz',
  'satis-teklifi': 'siparisler.yaz',
  'satin-alma-siparisi': 'satin-alma.yaz',
  'satin-alma-talebi': 'satin-alma.yaz',
};

// 4515 R4: "CORE'a al" türün kaydını açan işlem ve satışta fiyat görme ister (otomatik alma kişiyi aynı kuralla denetler).
const CORE_A_AL_YETKISI: Readonly<Record<LogoOtomatikAlmaTuru, readonly Islem[]>> = {
  'satis-siparisi': ['siparisler.yaz', 'siparisler.fiyat-oku'],
  'satis-teklifi': ['siparisler.yaz', 'siparisler.fiyat-oku'],
  'satin-alma-siparisi': ['satin-alma.yaz'],
  'satin-alma-talebi': ['satin-alma.yaz'],
};

export const uclar = [
  // 3445 a: Logo yönetim sayfası. Görmek sayfa işlemiyle; "Şimdi oku" ve bağlantı testi ayarlar.yaz ister (aç/kapat ve sıklık genel
  // ayar ucundan, aynı yetkiyle). Adres ve anahtar cevaba girmez.
  uc({
    yontem: 'GET',
    yol: '/logo/yonetim',
    yetki: { biri: ['sayfa.logo'] },
    cevap: entegrasyonYonetimiCevabi,
    isle: ({ db }) => yonetimOzeti(db, new Date()),
  }),
  uc({
    yontem: 'GET',
    yol: '/logo/yonetim/gunluk',
    yetki: { biri: ['sayfa.logo'] },
    sorgu: entegrasyonGunlukSorgusu,
    cevap: entegrasyonGunlukCevabi,
    isle: ({ db, sorgu }) => gunlukListesi(db, sorgu),
  }),
  // 4636 A (3a): anahtar açılmadan önce Logo'ya yazılacak teklif durumları görünür. Logo yönetimini gören görür (yeni işlem yok).
  uc({
    yontem: 'GET',
    yol: '/logo/yonetim/teklif-durumlari',
    yetki: { biri: ['sayfa.logo'] },
    cevap: logoTeklifDurumlariCevabi,
    isle: ({ db }) => teklifDurumlariListesi(db, new Date()),
  }),
  uc({
    yontem: 'POST',
    yol: '/logo/yonetim/akislar/:anahtar/simdi-oku',
    yetki: 'ayarlar.yaz',
    parametre: entegrasyonAkisParametresi,
    cevap: entegrasyonKomutCevabi,
    isle: ({ db, parametre }) => simdiOku(db, parametre.anahtar),
  }),
  // 3626: tek kayıt yeniden okuma. GET kaydı Logo'dan alır (yalnız okur, kişinin belleğinde tutar), POST aynaya yazar (köprüye gitmez).
  uc({
    yontem: 'GET',
    yol: '/logo/yonetim/akislar/:anahtar/kayit',
    yetki: 'ayarlar.yaz',
    txDisi: true,
    parametre: entegrasyonAkisParametresi,
    sorgu: logoTekKayitSorgusu,
    cevap: logoTekKayitCevabi,
    isle: ({ db, kullanici, parametre, sorgu }) => logodanTekKayitOku({ tx: (f) => f(db) }, kullanici.id, parametre.anahtar, sorgu.kod),
  }),
  uc({
    yontem: 'POST',
    yol: '/logo/yonetim/akislar/:anahtar/kayit-yaz',
    yetki: 'ayarlar.yaz',
    tekrarKorumali: true,
    parametre: entegrasyonAkisParametresi,
    govde: logoTekKayitGovdesi,
    cevap: logoTekKayitCevabi,
    isle: ({ db, kullanici, parametre, govde }) => tekKayitYaz(db, kullanici.id, parametre.anahtar, govde.kod, new Date()),
  }),
  // Test yardımcıya yalnız GET atar ve cevabını beklerken transaction açık tutmaz (köprüyü bekleyen öteki okumalar gibi).
  uc({
    yontem: 'GET',
    yol: '/logo/yonetim/baglanti-testi',
    yetki: 'ayarlar.yaz',
    txDisi: true,
    cevap: entegrasyonKomutCevabi,
    isle: ({ db }) => baglantiTesti({ tx: (f) => f(db) }),
  }),
  // 3675 D2: Logo faturası ile finans faturası karşılaştırması; yalnız okunur, finans rakamı olduğu için finans.oku ister (FNS-48).
  uc({
    yontem: 'GET',
    yol: '/logo/fatura-eslesme',
    yetki: 'finans.oku',
    sorgu: faturaEslesmeSorgusu,
    cevap: faturaEslesmeCevabi,
    isle: ({ db, sorgu }) => faturaEslesmeListesi(db, new Date(), sorgu),
  }),
  // 4947 LOG-3 a: finansa girilmeyi bekleyen alış faturaları (yalnız okuma; sayı ve liste aynı cevaptan).
  uc({
    yontem: 'GET',
    yol: '/logo/bekleyen-alis-faturalari',
    yetki: 'finans.oku',
    cevap: bekleyenAlisFaturalariCevabi,
    isle: ({ db }) => bekleyenAlisListesi(db, new Date()),
  }),
  // 3345 a: Logo irsaliyeleri, yalnız okuma (aynadan; Logo'ya istek atmaz). Fiyat ve tutar yalnız tek irsaliyede ve fiyat yetkisiyle.
  uc({
    yontem: 'GET',
    yol: '/logo/irsaliyeler',
    yetki: 'logo.irsaliye-oku',
    sorgu: irsaliyeListesiSorgusu,
    cevap: irsaliyeListesiCevabi,
    isle: ({ db, sorgu }) => irsaliyeListesi(db, new Date(), sorgu),
  }),
  // 3694: sevk durağının Logo irsaliye durumu (giden kutusundan; Logo'ya istek atmaz). Sevkiyat ekranı okur, bu yüzden sevkiyat.oku da yeter.
  // Ayar ve ölçüm kapısı kapalıyken acik=false döner ve ekran gizli kalır.
  uc({
    yontem: 'GET',
    yol: '/logo/irsaliye-gonderim-durumu',
    yetki: { biri: ['sevkiyat.oku', 'logo.irsaliye-oku'] },
    sorgu: irsaliyeGonderimDurumuSorgusu,
    cevap: irsaliyeGonderimDurumuCevabi,
    isle: ({ db, sorgu }) => irsaliyeGonderimDurumlari(db, sorgu.no),
  }),
  uc({
    yontem: 'GET',
    yol: '/logo/irsaliyeler/:firma/:donem/:kayitNo',
    yetki: 'logo.irsaliye-oku',
    parametre: irsaliyeParametresi,
    cevap: irsaliyeCevabi,
    isle: ({ db, kullanici, parametre }) => irsaliyeGetir(db, kullanici, parametre),
  }),
  // 3384 a: satın alma siparişinin Logo irsaliye ve fatura özeti (Siparişler listesi ve sipariş takibi). Yalnız okuma, fiyat yok.
  uc({
    yontem: 'GET',
    yol: '/logo/satin-alma-siparisleri/ozet',
    yetki: 'logo.irsaliye-oku',
    sorgu: siparisLogoOzetiSorgusu,
    cevap: siparisLogoOzetiCevabi,
    isle: ({ db, sorgu }) => siparisLogoOzeti(db, new Date(), sorgu.nolar),
  }),
  uc({
    yontem: 'GET',
    yol: '/logo/birim-setleri',
    yetki: { biri: ['sayfa.malzemeler', 'logo.birim-seti-yaz'] },
    cevap: birimSetleriCevabi,
    isle: ({ db }) => birimSetleriniGetir(db, ortamKoprusu),
  }),
  uc({
    yontem: 'POST',
    yol: '/logo/birim-setleri/ekle',
    yetki: 'logo.birim-seti-yaz',
    govde: birimSetiEkleGovdesi,
    cevap: birimSetiCevabi,
    isle: ({ db, kullanici, govde }) => birimSetiEkle(db, kullanici.id, govde.kod, govde.ad),
  }),
  uc({
    yontem: 'POST',
    yol: '/logo/birim-setleri/:kod/kaldir',
    yetki: 'logo.birim-seti-yaz',
    parametre: birimSetiParametresi,
    cevap: birimSetiCevabi,
    isle: ({ db, parametre }) => birimSetiKaldir(db, parametre.kod),
  }),
  // 3313: bağlantı izleme, Logo'ya gitmeyen belgeler; Sistem durumu ayrıntısıyla aynı yetki.
  uc({
    yontem: 'GET',
    yol: '/logo/giden',
    yetki: 'saglik.ayrinti-oku',
    cevap: logoGidenIzlemeCevabi,
    isle: ({ db, kullanici }) => gidenIzleme(db, new Date(), kullanici.islemler),
  }),
  // 4947 madde 23 a: satın alma ve muhasebe kendi gitmeyen belgelerini görür; yeniden gönderme uçları ayarlar.yaz'da kalır.
  uc({
    yontem: 'GET',
    yol: '/logo/gitmeyen-belgeler',
    yetki: 'logo.giden-oku',
    cevap: gitmeyenBelgelerCevabi,
    isle: ({ db, kullanici }) => gitmeyenBelgeler(db, new Date(), kullanici.islemler),
  }),
  // 3315: proje kartının Logo satırı; projeyi görebilen görür (yalnız durum ve CORE kodu, tutar yok).
  uc({
    yontem: 'GET',
    yol: '/logo/projeler/:id',
    yetki: { biri: ['sayfa.projeler', 'projeler.oku'] },
    parametre: logoProjeParametresi,
    cevap: logoProjeDurumuCevabi,
    isle: async ({ db, parametre }) => {
      const d = await projeLogoDurumu(db, parametre.id, projeKurulumu);
      if (d === null) throw bulunamadi('Proje bulunamadı.');
      return d;
    },
  }),
  uc({
    yontem: 'GET',
    yol: '/logo/belge-durumlari',
    yetki: ROZET_OKUMA,
    sorgu: logoRozetSorgusu,
    cevap: logoRozetCevabi,
    isle: ({ db, kullanici, sorgu }) => {
      if (kullanici === null || !ROZET_YETKISI[sorgu.tur].some((i) => islemVarMi(kullanici, i))) throw yetkiYok();
      return belgeRozetleri(db, sorgu.tur, sorgu.id, new Date());
    },
  }),
  // 4635 D3: siparişin satır satır Logo'daki hali; aynadan okunur, Logo'ya istek atılmaz.
  uc({
    yontem: 'GET',
    yol: '/logo/satis-siparisleri/:id/logodaki-satirlar',
    yetki: 'siparisler.oku',
    parametre: logoProjeParametresi,
    cevap: logodakiSatirlarCevabi,
    isle: async ({ db, parametre }) =>
      siparisinLogodakiSatirlari(db, parametre.id, (await belgeRozetleri(db, 'satis-siparisi', [parametre.id], new Date())).durumlar[0] ?? null),
  }),
  // 3359 ek: teklifi ya da satış siparişini görebilen okur; Logo'ya yazmaz. GET olduğu halde okuduğu CRM durumunu saklar: müşteri
  // araması yardımcıya sormadan bu kopyayı gösterir, tek okuma da onu tazeler (cari-crm).
  uc({
    yontem: 'GET',
    yol: '/logo/cari-hazirligi',
    yetki: { biri: ['siparisler.oku', 'siparisler.yaz'] },
    txDisi: true,
    sorgu: logoCariHazirlikSorgusu,
    cevap: logoCariHazirlikCevabi,
    isle: async ({ db, sorgu }) => {
      const c = await cariHazirligi({ tx: (f) => f(db) }, ortamKoprusu, sorgu.firma, sorgu.siparis);
      if (c === null) throw bulunamadi('Firma bulunamadı.');
      return c;
    },
  }),
  // 3359 a: firmayı görebilen okur; Logo'ya yazmaz, okunan durum yukarıdaki gibi saklanır.
  uc({
    yontem: 'GET',
    yol: '/logo/cari-crm',
    yetki: { biri: ['musteri-tedarikci.oku', 'musteri-tedarikci.yaz'] },
    txDisi: true,
    sorgu: logoCrmSorgusu,
    cevap: logoCrmCevabi,
    isle: ({ db, sorgu }) => cariCrmDurumlari({ tx: (f) => f(db) }, ortamKoprusu, sorgu.id),
  }),
  // Logo cari aramasında bağlanmamış carinin de CRM durumu (kullanıcı 20.11 08:15); koddan, Logo'ya yazmaz.
  uc({
    yontem: 'GET',
    yol: '/logo/cari-crm-kod',
    yetki: { biri: ['musteri-tedarikci.oku', 'musteri-tedarikci.yaz'] },
    txDisi: true,
    sorgu: logoCrmKodSorgusu,
    cevap: logoCrmKodCevabi,
    isle: ({ db, sorgu }) => cariKodCrmDurumlari({ tx: (f) => f(db) }, ortamKoprusu, sorgu.kod),
  }),
  // 3391-2 a: Logo geçişinde CRM bağı denetimi; firma yazabilen çalıştırır (düzeltmesi firma kartındadır). Logo'ya yazmaz.
  uc({
    yontem: 'GET',
    yol: '/logo/crm-denetimi',
    yetki: 'musteri-tedarikci.yaz',
    txDisi: true,
    cevap: logoCrmDenetimiCevabi,
    isle: ({ db }) => crmDenetimi({ tx: (f) => f(db) }, ortamKoprusu),
  }),
  uc({
    yontem: 'GET',
    yol: '/logo/belge-ara',
    yetki: ARAMA_OKUMA,
    txDisi: true,
    sorgu: logoBelgeAramaSorgusu,
    cevap: logoBelgeAramaCevabi,
    isle: ({ db, kullanici, sorgu }) => {
      if (kullanici === null || !ARAMA_YETKISI[sorgu.tur].some((i) => islemVarMi(kullanici, i))) throw yetkiYok();
      const fiyat = ARAMA_FIYAT_YETKISI[sorgu.tur];
      return logodaBelgeAra({ tx: (f) => f(db) }, sorgu.tur, sorgu.q, fiyat.some((i) => islemVarMi(kullanici, i)), { kisiId: kullanici.id, belge: sorgu.belge });
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/logo/belge-bagla',
    yetki: { biri: ['projeler.yaz', 'siparisler.yaz'] },
    tekrarKorumali: true,
    govde: logoBelgeBaglaGovdesi,
    cevap: logoBelgeBagCevabi,
    isle: ({ db, kullanici, govde }) => {
      if (!islemVarMi(kullanici, BAGLAMA_YETKISI[govde.tur])) throw yetkiYok();
      return belgeBagla(db, kullanici.id, govde, new Date());
    },
  }),
  // 4422: Logo'dan otomatik alma şeridi; yalnız okur, Logo'ya istek atmaz.
  uc({
    yontem: 'GET',
    yol: '/logo/ayna',
    yetki: { biri: ['siparisler.oku', 'siparisler.yaz', 'satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'] },
    sorgu: logoOtomatikAlmaSorgusu,
    cevap: logoOtomatikAlmaCevabi,
    isle: ({ db, kullanici, sorgu }) => {
      if (kullanici === null || !OTOMATIK_ALMA_YETKISI[sorgu.tur].some((i) => islemVarMi(kullanici, i))) throw yetkiYok();
      const fiyatGorur = OTOMATIK_ALMA_FIYAT[sorgu.tur].some((i) => islemVarMi(kullanici, i));
      return otomatikAlmaCevabi(db, sorgu.tur, { fiyatGorur, kopruVar: ortamKoprusu !== null, simdi: new Date() });
    },
  }),
  // 4515: listelerde salt okunur satırlar (CORE'a alınamayan fişler), sayfalı. Yetki ve fiyat şeritle aynı; Logo'ya istek atmaz.
  uc({
    yontem: 'GET',
    yol: '/logo/ayna/liste',
    yetki: { biri: ['siparisler.oku', 'siparisler.yaz', 'satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'] },
    sorgu: logoAynaListesiSorgusu,
    cevap: logoAynaListesiCevabi,
    isle: ({ db, kullanici, sorgu }) => {
      if (kullanici === null || !OTOMATIK_ALMA_YETKISI[sorgu.tur].some((i) => islemVarMi(kullanici, i))) throw yetkiYok();
      const fiyatGorur = OTOMATIK_ALMA_FIYAT[sorgu.tur].some((i) => islemVarMi(kullanici, i));
      return aynaListesi(db, sorgu.tur, { fiyatGorur, sayfa: sorgu.sayfa, sayfaBoyu: sorgu.sayfaBoyu, ara: sorgu.ara, kume: sorgu.kume });
    },
  }),
  // 4763 S2: bekleyen tek belge (kendi sayfası) ve açılmış siparişe girmemiş Logo satırları. Yetki ve fiyat listeyle aynı; Logo'ya istek atmaz.
  uc({
    yontem: 'GET',
    yol: '/logo/ayna/:tur/:logoKayitNo/belge',
    yetki: { biri: ['siparisler.oku', 'siparisler.yaz', 'satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'] },
    parametre: logoAynaAlParametresi,
    cevap: logoBelgeAyrintisiCevabi,
    isle: ({ db, kullanici, parametre }) => bekleyenAyrintisi(db, parametre.tur, parametre.logoKayitNo, turunFiyatiniGorur(kullanici, parametre.tur)),
  }),
  uc({
    yontem: 'GET',
    yol: '/logo/ayna/:tur/bekleyenler',
    yetki: { biri: ['siparisler.oku', 'siparisler.yaz', 'satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'] },
    parametre: logoOtomatikAlmaSorgusu,
    cevap: logoBekleyenlerCevabi,
    isle: ({ db, kullanici, parametre }) => bekleyenler(db, parametre.tur, turunFiyatiniGorur(kullanici, parametre.tur)),
  }),
  uc({
    yontem: 'GET',
    yol: '/logo/ayna/:tur/siparis/:siparisId/eksik',
    yetki: { biri: ['siparisler.oku', 'siparisler.yaz', 'satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'] },
    parametre: siparisinLogoEksigiParametresi,
    cevap: siparisinLogoEksigiCevabi,
    isle: ({ db, kullanici, parametre }) => siparisinLogoEksigi(db, parametre.tur, parametre.siparisId, turunFiyatiniGorur(kullanici, parametre.tur)),
  }),
  // 4458: "Logo'dan yenile"; türün turunu sıradaki uyanışa ister. Yazma yetkisi türün kaydını açan işlemdir; Logo'ya bu istek atmaz.
  uc({
    yontem: 'POST',
    yol: '/logo/ayna/:tur/simdi-al',
    yetki: { biri: ['siparisler.yaz', 'satin-alma.yaz'] },
    tekrarKorumali: true,
    parametre: logoOtomatikAlmaSorgusu,
    cevap: entegrasyonKomutCevabi,
    isle: ({ db, kullanici, parametre }) => {
      if (!islemVarMi(kullanici, OTOMATIK_ALMA_YAZMA[parametre.tur])) throw yetkiYok();
      return elleTurIste(db, parametre.tur, { kopruVar: ortamKoprusu !== null, simdi: new Date() });
    },
  }),
  // 4515 (soru 1 a): geçmiş Logo fişini kişi adına CORE'a al. Logo'dan içeriği okur (köprü); çift sayım ve olası eşleşme servis kuralında.
  uc({
    yontem: 'POST',
    yol: '/logo/ayna/:tur/:logoKayitNo/al',
    yetki: { biri: ['siparisler.yaz', 'satin-alma.yaz'] },
    tekrarKorumali: true,
    parametre: logoAynaAlParametresi,
    govde: logoAynaAlGovdesi,
    cevap: logoAynaAlCevabi,
    isle: ({ db, kullanici, parametre, govde }) => {
      if (kullanici === null || !CORE_A_AL_YETKISI[parametre.tur].every((i) => islemVarMi(kullanici, i))) throw yetkiYok();
      return coreaAl(db, ortamKoprusu, parametre.tur, parametre.logoKayitNo, { kisiId: kullanici.id, onay: govde.onay, simdi: new Date() });
    },
  }),
  // 4763: eksiği sonradan giderilen Logo satırlarını açılmış siparişe ekle. Onaylı siparişe satır eklemek onay sayılır: yetki onaylama işlemidir.
  // Taslağa senkron kendiliğinden ekler. Logo'ya istek atmaz.
  uc({
    yontem: 'POST',
    yol: '/logo/ayna/:tur/:logoKayitNo/siparise-ekle',
    yetki: 'siparisler.onayla',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: logoAynaAlParametresi,
    cevap: logoSipariseEkleCevabi,
    isle: ({ db, kullanici, parametre }) => sipariseEkle(db, parametre.tur, parametre.logoKayitNo, kullanici, new Date()),
  }),
  // 4763 S5: çift sayım şüphesiyle bekleyen belgede kişinin kararı: aynı firmanın Logo kaydı olmayan siparişine bağla ya da yeni sipariş olarak
  // al. Yetki elle almayla aynı; Logo'ya istek atmaz.
  uc({
    yontem: 'GET',
    yol: '/logo/ayna/:tur/:logoKayitNo/bag-adaylari',
    yetki: { biri: ['siparisler.yaz', 'satin-alma.yaz'] },
    parametre: logoAynaAlParametresi,
    cevap: logoBagAdaylariCevabi,
    isle: ({ db, kullanici, parametre }) => {
      if (!CORE_A_AL_YETKISI[parametre.tur].every((i) => islemVarMi(kullanici, i))) throw yetkiYok();
      return bagAdaylari(db, parametre.tur, parametre.logoKayitNo);
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/logo/ayna/:tur/:logoKayitNo/bagla',
    yetki: { biri: ['siparisler.yaz', 'satin-alma.yaz'] },
    tekrarKorumali: true,
    parametre: logoAynaAlParametresi,
    govde: logoVarOlanaBaglaGovdesi,
    cevap: logoVarOlanaBaglaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => {
      if (!CORE_A_AL_YETKISI[parametre.tur].every((i) => islemVarMi(kullanici, i))) throw yetkiYok();
      return varOlanaBagla(db, parametre.tur, parametre.logoKayitNo, govde.siparisId, kullanici, new Date());
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/logo/ayna/:tur/:logoKayitNo/yeni-siparis',
    yetki: { biri: ['siparisler.yaz', 'satin-alma.yaz'] },
    tekrarKorumali: true,
    parametre: logoAynaAlParametresi,
    cevap: logoAynaAlCevabi,
    isle: ({ db, kullanici, parametre }) => {
      if (!CORE_A_AL_YETKISI[parametre.tur].every((i) => islemVarMi(kullanici, i))) throw yetkiYok();
      return yeniSiparisOlarakAl(db, parametre.tur, parametre.logoKayitNo, { kisiId: kullanici.id, simdi: new Date() });
    },
  }),
  // 4763 S5: Logo'da değişen, silinen ya da iptal edilen siparişin uyarısını kapat ("Gördüm"); sipariş değişmez.
  uc({
    yontem: 'POST',
    yol: '/logo/ayna/:tur/siparis/:siparisId/fark-goruldu',
    yetki: { biri: ['siparisler.yaz', 'satin-alma.yaz'] },
    parametre: siparisinLogoEksigiParametresi,
    govde: logoFarkGorulduGovdesi,
    cevap: siparisinLogoEksigiCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      if (!islemVarMi(kullanici, OTOMATIK_ALMA_YAZMA[parametre.tur])) throw yetkiYok();
      await farkGoruldu(db, parametre.tur, parametre.siparisId, govde.okuma);
      return siparisinLogoEksigi(db, parametre.tur, parametre.siparisId, turunFiyatiniGorur(kullanici, parametre.tur));
    },
  }),
  // 4540 (1): görünen sayfadaki geçmiş fişlerin kalemlerini Logo'dan okut; yalnız aynaya yazar, fiş alınmaz. Listeyi görebilen ister.
  uc({
    yontem: 'POST',
    yol: '/logo/ayna/:tur/icerik-oku',
    yetki: { biri: ['siparisler.oku', 'siparisler.yaz', 'satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'] },
    parametre: logoOtomatikAlmaSorgusu,
    govde: logoAynaIcerikGovdesi,
    cevap: logoAynaIcerikCevabi,
    isle: ({ db, kullanici, parametre, govde }) => {
      if (kullanici === null || !OTOMATIK_ALMA_YETKISI[parametre.tur].some((i) => islemVarMi(kullanici, i))) throw yetkiYok();
      return gecmisIcerikleriOku(db, ortamKoprusu, parametre.tur, govde.logoKayitNolari);
    },
  }),
  // 4174 (madde 2 a): Logo'dan satış siparişi alma sipariş açma ve fiyat görme ister; onaylama yetkisi olan alırsa sipariş onaylı, olmayan
  // alırsa taslak açılır (onay yetkisi kartı b). Önizleme yalnız okur; alma tek kayıttır, kendi transaction'ında (toplu alma istemcide sırayla).
  uc({
    yontem: 'GET',
    yol: '/logo/satis-siparisi-alma',
    yetki: 'siparisler.yaz',
    txDisi: true,
    sorgu: logodanSiparisAlmaSorgusu,
    cevap: logodanSiparisAlmaCevabi,
    isle: ({ db, kullanici, sorgu }) => {
      if (!islemVarMi(kullanici, ALMA_FIYAT_YETKISI)) throw yetkiYok();
      return logodanSiparisOnizle({ tx: (f) => f(db) }, sorgu.q, onayliAlir(kullanici));
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/logo/satis-siparisi-alma/al',
    yetki: 'siparisler.yaz',
    tekrarKorumali: true,
    govde: logodanSiparisAlGovdesi,
    cevap: logodanSiparisAlCevabi,
    isle: ({ db, kullanici, govde, denetimEki }) => {
      if (!islemVarMi(kullanici, ALMA_FIYAT_YETKISI)) throw yetkiYok();
      return logodanSiparisAl(db, kullanici, govde.no, onayliAlir(kullanici), new Date(), denetimEki);
    },
  }),
  // 4174 dilim 2 (karar a): Projeler > Logo'dan al; proje yazma yetkisiyle (yeni yetki yok). Önizleme yalnız okur; alma proje açar ve
  // bağlar, bağlama yalnız bağ yazar. Logo'ya yazılmaz.
  // 4611: Projeler > "Logo'da eksik": Logo proje aynası CORE karşılığıyla (Logo'ya istek atmaz); projeyi görebilen görür, Al ayrı uçta (projeler.yaz).
  uc({
    yontem: 'GET',
    yol: '/logo/proje-ayna',
    yetki: { biri: ['sayfa.projeler', 'projeler.oku'] },
    sorgu: logoProjeAynaSorgusu,
    cevap: logoProjeAynaCevabi,
    isle: ({ db, sorgu }) => logoProjeAynasi(db, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/logo/proje-alma',
    yetki: 'projeler.yaz',
    txDisi: true,
    sorgu: logodanProjeAlmaSorgusu,
    cevap: logodanProjeAlmaCevabi,
    isle: ({ db, kullanici, sorgu }) => logodanProjeOnizle({ tx: (f) => f(db) }, sorgu.q, kullanici.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/logo/proje-alma/al',
    yetki: 'projeler.yaz',
    tekrarKorumali: true,
    govde: logodanProjeAlGovdesi,
    cevap: logodanProjeCevabi,
    isle: ({ db, kullanici, govde, denetimEki }) => logodanProjeAl(db, kullanici, govde, new Date(), denetimEki),
  }),
  uc({
    yontem: 'POST',
    yol: '/logo/proje-alma/bagla',
    yetki: 'projeler.yaz',
    tekrarKorumali: true,
    govde: logodanProjeBaglaGovdesi,
    cevap: logodanProjeCevabi,
    isle: ({ db, kullanici, govde, denetimEki }) => logodanProjeBagla(db, kullanici, govde, new Date(), denetimEki),
  }),
  // 4268 (karar a): Satın alma > Talepler > Logo'dan al; satın alma yazma yetkisiyle (yeni yetki yok). Önizleme yalnız okur; alma taslak
  // talep açar ve Logo kaydına bağlar. Logo'ya yazılmaz.
  uc({
    yontem: 'GET',
    yol: '/logo/talep-alma',
    yetki: 'satin-alma.yaz',
    txDisi: true,
    sorgu: logodanTalepAlmaSorgusu,
    cevap: logodanTalepAlmaCevabi,
    isle: ({ db, sorgu }) => logodanTalepOnizle({ tx: (f) => f(db) }, sorgu.q),
  }),
  uc({
    yontem: 'POST',
    yol: '/logo/talep-alma/al',
    yetki: 'satin-alma.yaz',
    tekrarKorumali: true,
    govde: logodanTalepAlGovdesi,
    cevap: logodanTalepAlCevabi,
    isle: ({ db, kullanici, govde, denetimEki }) => logodanTalepAl(db, kullanici, govde.logoKayitNo, denetimEki),
  }),
  uc({
    yontem: 'POST',
    yol: '/logo/belge-bag-kaldir',
    yetki: 'ayarlar.yaz',
    tekrarKorumali: true,
    govde: logoBagKaldirGovdesi,
    cevap: logoBelgeBagCevabi,
    isle: async ({ db, govde }) => { await belgeBaginiKaldir(db, govde); return { kayitNo: null }; },
  }),
  // 3360 a: listedeki "Logo'da ara" düğmesi yalnız arama açıkken görünür; yalnız ayar okunur, köprüye istek yok.
  uc({
    yontem: 'GET',
    yol: '/logo/belge-arama-durumu',
    yetki: ARAMA_OKUMA,
    cevap: logoMalzemeAramaDurumuCevabi,
    isle: async ({ db }) => ({ acik: (await logoBelgeAramasiAcik(db)) && ortamKoprusu !== null, neden: null }),
  }),
  // 3313: duran belgeyi yeniden gönderme; Sistem Ayarları'nın yazma yetkisiyle (yeni yetki yok). Kim ve ne zaman denetim kaydındadır.
  uc({
    yontem: 'POST',
    yol: '/logo/giden/yeniden-gonder',
    yetki: 'ayarlar.yaz',
    tekrarKorumali: true,
    govde: logoYenidenGonderGovdesi,
    cevap: logoYenidenGonderCevabi,
    isle: ({ db, govde }) => duranlariYenidenGonder(db, govde.belgeler, new Date()),
  }),
  // 3626: sonucu bilinmeyen belge önce Logo'da aranır (GET, yalnız okur; karar kişinin belleğinde), sonra karar uygulanır (POST, köprüye gitmez).
  uc({
    yontem: 'GET',
    yol: '/logo/giden/kontrol',
    yetki: 'ayarlar.yaz',
    txDisi: true,
    sorgu: logoBelirsizKontrolSorgusu,
    cevap: logoBelirsizKontrolCevabi,
    isle: ({ db, kullanici, sorgu }) => logodaBelgeKontrol({ tx: (f) => f(db) }, kullanici.id, sorgu),
  }),
  uc({
    yontem: 'POST',
    yol: '/logo/giden/kontrollu-gonder',
    yetki: 'ayarlar.yaz',
    tekrarKorumali: true,
    govde: logoKontrolluGonderGovdesi,
    cevap: logoKontrolluGonderCevabi,
    isle: ({ db, kullanici, govde }) => logodaKontrolluGonder(db, kullanici.id, govde, new Date()),
  }),
  // 3316: toplu okuma ekrandan istenmez; kart Logo'da canlı aranır. "Geçişi bitir" açık kalan okumaları kapatır (3078 b: ayar yazma yetkisi).
  uc({
    yontem: 'POST',
    yol: '/logo-gecisi/bitir',
    yetki: 'ayarlar.yaz',
    cevap: logoGecisKomutuCevabi,
    isle: async ({ db, kullanici }) => { await gecisiBitir(db, kullanici.id); return { tamam: true as const }; },
  }),
  // Hazırlık ve canlı kontrol yalnız sistem ayrıntısını görene (yönetici): adres ve ayar durumu gösterilir, anahtar gösterilmez.
  uc({
    yontem: 'GET',
    yol: '/logo/hazirlik',
    yetki: 'saglik.ayrinti-oku',
    cevap: logoHazirlikCevabi,
    isle: ({ db }) => hazirlik(db, ortamKoprusu, ortamOzeti),
  }),
  // Köprüye yalnız GET gider. Transaction dışında koşar: köprü 60 sn'ye kadar cevap bekletebilir, okuma transaction'ı açık kalmasın.
  uc({
    yontem: 'GET',
    yol: '/logo/hazirlik/kontrol',
    yetki: 'saglik.ayrinti-oku',
    txDisi: true,
    cevap: logoKontrolCevabi,
    isle: () => kontrol(ortamKoprusu),
  }),
  // D7 (kartlar 2986 a, 2987 a): Logo'da CORE MES dışında açılmış satın alma siparişi. Okuma fiyat ve cari kodu döndürür: yalnız düzeltme
  // yetkisinde (G1, D4b). Anahtar kapalıyken uçlar yok sayılır (404), yetki denetimi yine önce gelir.
  uc({
    yontem: 'GET',
    yol: '/logo/dis-siparis',
    yetki: 'logo.siparis-duzelt',
    txDisi: true,
    sorgu: disSiparisSorgusu,
    cevap: disSiparisCevabi,
    isle: ({ db, kullanici, sorgu }) => {
      if (!disDuzeltmeAcik()) throw bulunamadi();
      return logodanDisSiparisOku({ tx: (f) => f(db) }, kullanici.id, sorgu.no);
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/logo/dis-siparis/duzelt',
    yetki: 'logo.siparis-duzelt',
    tekrarKorumali: true,
    govde: disSiparisDuzeltGovdesi,
    cevap: disDuzeltmeCevabi,
    isle: async ({ db, kullanici, govde }) => {
      if (!disDuzeltmeAcik()) throw bulunamadi();
      return { kayit: await disSiparisDuzelt(db, kullanici.id, govde) };
    },
  }),
  uc({
    yontem: 'GET',
    yol: '/logo/dis-siparis/duzeltmeler',
    yetki: 'logo.siparis-duzelt',
    sorgu: disSiparisSorgusu,
    cevap: disDuzeltmelerCevabi,
    isle: async ({ db, sorgu }) => {
      if (!disDuzeltmeAcik()) throw bulunamadi();
      return { kayitlar: await disDuzeltmeleri(db, sorgu.no) };
    },
  }),
  // 3080 a: Logo geçişinde tek kart canlı araması; malzeme kartı açabilen arar ve bulduğunu listeye ekler. Arama köprüyü beklediği için
  // transaction dışındadır ve yalnız okur; ekleme köprüye gitmez, aynı kişinin son aramasındaki kartı okunmuş kopyaya yazar.
  uc({
    yontem: 'GET',
    yol: '/logo-gecisi/malzeme-ara',
    yetki: 'malzemeler.yaz',
    txDisi: true,
    sorgu: logoMalzemeAramaSorgusu,
    cevap: logoMalzemeAramaCevabi,
    isle: async ({ db, kullanici, sorgu }) => {
      const r = await logodaMalzemeAra({ tx: (f) => f(db) }, kullanici.id, sorgu.q);
      return r.tur === 'tamam'
        ? { durum: 'tamam' as const, ileti: r.veri.length === 0 ? 'Logo\'da bu metinle kullanımda kart yok.' : null, kartlar: r.veri.map((k) => ({ logoKayitNo: k.logoKayitNo, kod: k.kod, ad: k.ad })) }
        : { durum: r.tur, ileti: r.ileti, kartlar: [] };
    },
  }),
  // 4540 (3): talepte hizmet kalemi aranırken Logo'daki alınan hizmet kartları; talep açan arar. Yalnız okur, CORE'a yazmaz; aynı stok kodlu
  // CORE hizmet kartı varsa "coreda" (kullanıcı onu CORE listesinden seçer). Köprüyü beklediği için transaction dışındadır.
  uc({
    yontem: 'GET',
    yol: '/logo/hizmet-ara',
    yetki: { biri: ['satin-alma.talep-ac', 'satin-alma.yaz', 'malzemeler.yaz'] },
    txDisi: true,
    sorgu: logoMalzemeAramaSorgusu,
    cevap: logoHizmetAramaCevabi,
    isle: async ({ db, sorgu }) => {
      const r = await logodaHizmetAra({ tx: (f) => f(db) }, sorgu.q);
      if (r.tur !== 'tamam') return { durum: r.tur, ileti: r.ileti, kartlar: [] };
      const core = await logoKartDurumlari(db, r.veri.map((k) => k.kod));
      return {
        durum: 'tamam' as const, ileti: r.veri.length === 0 ? 'Logo\'da bu metinle kullanımda hizmet kartı yok.' : null,
        kartlar: r.veri.map((k) => ({ logoKayitNo: k.logoKayitNo, kod: k.kod, ad: k.ad, coreda: core.get(k.kod)?.hizmet === true })),
      };
    },
  }),
  // 3319: katalogdaki düğmenin durumu; yalnız ayar okunur, köprüye istek yok.
  uc({
    yontem: 'GET',
    yol: '/logo-gecisi/malzeme-arama-durumu',
    yetki: 'malzemeler.yaz',
    cevap: logoMalzemeAramaDurumuCevabi,
    isle: async ({ db }) => {
      if (!(await logoMalzemeAramasiAcik(db))) return { acik: false, neden: LOGO_ARAMA_KAPALI };
      return ortamKoprusu === null ? { acik: false, neden: BEKLEME_NEDENLERI['ortam-degiskeni-yok'] } : { acik: true, neden: null };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/logo-gecisi/malzeme-ekle',
    yetki: 'malzemeler.yaz',
    tekrarKorumali: true,
    govde: logoMalzemeEkleGovdesi,
    cevap: logoMalzemeEkleCevabi,
    isle: async ({ db, kullanici, govde }) => ({ eklenen: await logoAramaSonucunuEkle(db, kullanici.id, govde.kartlar, new Date()) }),
  }),
  // 3201 a: malzeme kartının "Logo'da" bölümü. Parçalar ve stok aynadan okunur (Logo'ya istek yok); hareket ve son alış istenince köprüden,
  // transaction dışında (köprü 60 sn bekleyebilir). Hepsi yalnız okuma.
  uc({
    yontem: 'GET',
    yol: '/logo/malzeme-karti/:kod',
    yetki: KART_OKUMA,
    parametre: logoKartParametresi,
    cevap: logoKartBolumuCevabi,
    isle: ({ db, kullanici, parametre }) => kartBolumu(db, parametre.kod, {
      stok: KART_STOK.some((i) => islemVarMi(kullanici, i)),
      fiyat: KART_FIYAT.some((i) => islemVarMi(kullanici, i)),
    }),
  }),
  uc({
    yontem: 'GET',
    yol: '/logo/malzeme-karti/:kod/hareketler',
    yetki: { biri: KART_STOK },
    txDisi: true,
    parametre: logoKartParametresi,
    sorgu: logoKartHareketSorgusu,
    cevap: logoKartHareketleriCevabi,
    isle: ({ db, parametre, sorgu }) => logodanKartHareketleri({ tx: (f) => f(db) }, parametre.kod, sorgu.once ?? null),
  }),
  uc({
    yontem: 'GET',
    yol: '/logo/malzeme-karti/:kod/son-alislar',
    yetki: { biri: KART_FIYAT },
    txDisi: true,
    parametre: logoKartParametresi,
    cevap: logoKartAlislariCevabi,
    isle: ({ db, parametre }) => logodanKartAlislari({ tx: (f) => f(db) }, parametre.kod),
  }),
  // 3384-c a: teklif ve proje maliyetindeki "Logo son alış" önerisi; maliyeti görebilen okur (3401: alış fiyatından maliyet çıkarılır). Logo'ya gitmez.
  uc({
    yontem: 'GET',
    yol: '/logo/son-alislar',
    yetki: 'finans.maliyet-oku',
    sorgu: logoSonAlisSorgusu,
    cevap: logoSonAlisCevabi,
    isle: ({ db, sorgu }) => sonAlisOnerileri(db, sorgu.malzemeler),
  }),
  ...belgeIcerigiUclari,
  ...sozlukAnlikUclari,
];
