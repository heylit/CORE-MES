import { uc } from '#cekirdek/uc.ts';
import {
  erpKoduDoldurCevabi, erpKoduOzetiCevabi, logoGecisCevabi, logoGecisSorgusu, logoGeriAlCevabi, logoGeriAlGovdesi, logoTopluAlGovdesi, logoTopluBaglaGovdesi, logoTopluCevabi, logoyaGonderCevabi, logoyaGonderGovdesi, logoGecisKartiCevabi,
  katalogAyarKaydetGovdesi, katalogAyarParametresi, katalogAyarlariCevabi, katalogKartiKaydetCevabi, katalogKartiKaydetGovdesi, katalogOnayaGonderCevabi, katalogOnayaGonderGovdesi, katalogKartiRotasiCevabi,
  katalogKartlariCevabi, katalogKartlariSorgusu, katalogKimlikCevabi, katalogKodSiralariCevabi, katalogKimlikParametresi, katalogSablonlariCevabi, katalogSablonuKaydetGovdesi, katalogSurumluKayitCevabi,
  demirbasMakineSecenekleriCevabi, demirbasTeknikCevabi, demirbasTeknikKaydetGovdesi,
  firmaSecenekleriCevabi, firmaSecenekleriSorgusu, malzemeMusterileriCevabi, logoDurumuCevabi, logoKodKontrolCevabi, logoKodKontrolGovdesi, logoGelenCevabi, logoGelenParametresi, logoGelenSorgusu, logodanAlCevabi, logodanAlGovdesi,
  arsivKaliciSilGovdesi, arsivKartiCevabi, arsivKartlariCevabi, katalogKartiIptalCevabi,
  logoEslestirCevabi, logoEslestirGovdesi, logoKartSurumCevabi, logoKartSurumGovdesi, logoYeniKodCevabi, malzemeSecimCevabi, malzemeSecimSorgusu, logoSeciciAramaCevabi, logoSeciciAramaSorgusu, logoKarsiligiKaydetGovdesi, malzemelerOzetiCevabi, olcuAletiSecenekleriCevabi, olcuBirimleriCevabi,
} from '#paylasilan/sozlesme/malzemeler.ts';
import { smartesKoduCevabi, smartesKoduYazGovdesi } from '#paylasilan/sozlesme/malzemeler.ts';
import {
  alternatifKomutCevabi, alternatifKuraliKaldirGovdesi, alternatifKuraliKaydetGovdesi, alternatifKuraliParametresi, alternatifTanimlariCevabi,
  durumMuadiliKaldirGovdesi, durumMuadiliKaydetGovdesi, esdegerBaglaGovdesi, esdegerKaldirGovdesi, kabulSiniriKaldirGovdesi, kabulSiniriKaydetGovdesi,
  kabulSiniriParametresi, kaliteMuadiliKaldirGovdesi, kaliteMuadiliKaydetGovdesi, grupSinirlariCevabi, kartAlternatifleriCevabi, kartZarfiCevabi, kartZarfiParametresi,
  alternatifSetiKaldirGovdesi, alternatifOnayiEkleGovdesi, alternatifOnayiEkleCevabi, alternatifOnayiIptalGovdesi, alternatifSetiKopyalaCevabi, alternatifSetiKopyalaGovdesi, alternatifSetiKaydetCevabi, alternatifSetiKaydetGovdesi, alternatifSetiParametresi, alternatifSirasiGovdesi, onerilmesinGovdesi,
  seciliAlternatifKaldirGovdesi, seciliAlternatifKaydetGovdesi, setOnizlemeCevabi, setOnizlemeSorgusu,
  alternatifSetiAyirGovdesi, ortakKartBaglaCevabi, ortakKartBaglaGovdesi, ortakKartKaldirGovdesi, ortakKartKaydetCevabi, ortakKartKaydetGovdesi,
  ortakKartlarCevabi, ortakKartParametresi, kosulSecenekleriCevabi, kosulSecenekleriSorgusu, alternatifListesiCevabi,
} from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import * as alternatif from './alternatif/servis.ts';
import { katalogKaydiAlanlari } from './kurallar.ts';
import * as servis from './servis.ts';
import * as altKart from './alt-kart/servis.ts';
import { altKartaBaglaGovdesi, altKartAilesiCevabi, altKartIslemCevabi } from '#paylasilan/sozlesme/malzeme-alt-kart.ts';

// Kart ve şablon kaydetme uçları bütün içeriği gövdede taşır; denetim kaydına gövde yerine özet girer (kullanıcı kararı 07.10.2026, #227 madde 23).
// Ekran prototiptir, veri burada. Okuma uçları malzemeler sayfasının işlemini ister (kullanıcı kararı Ç1 = A); başka modüller kartı disari.ts ile okur.
const OKUMA = { biri: ['sayfa.malzemeler'] } as const;
// Ortak malzeme seçicisini çağıran modüller (karar 1321 b): malzemeler ve bugün malzeme seçen stok, markalama, siparişler ve Arkon.
// Seçiciyi alan modül (A5) işlemini buraya ekler. Formlar: formu dolduran bağlı alanda malzemeyi kod ve adıyla seçer (4016-3 b).
const SECIM_OKUMA = { biri: ['sayfa.malzemeler', 'malzemeler.yaz', 'sayfa.stok', 'sayfa.markalama', 'sayfa.siparisler', 'sayfa.arkon', 'formlar.doldur'] } as const;
// 4463 (kart a, 05:17Z): seçicilerde Logo araması seçiciyi kullanan herkese; malzemeler dışındaki seçicilerin yazma işlemleri açıkça.
// Yalnız kod, ad, birim seti ve CORE durumu döner; CORE'a almak (ekle, al) malzemeler.yaz'da kalır.
const LOGO_SECICI_ARAMA = {
  biri: [...SECIM_OKUMA.biri, 'satin-alma.talep-ac', 'recete-rota.yaz', 'proses.on-rota-yaz', 'proses.nc-yaz', 'proses.sop-yaz', 'proses.pfmea-yaz', 'kalite-merkezi.yaz'],
} as const;

export const uclar = [
  // Ortak seçici (kart #1319): yalnız kart no, stok kodu, ad ve aktiflik döner.
  uc({
    yontem: 'GET', yol: '/malzemeler/secim-ara', yetki: SECIM_OKUMA, sorgu: malzemeSecimSorgusu, cevap: malzemeSecimCevabi,
    isle: ({ db, sorgu }) => servis.malzemeSecimAra(db, sorgu),
  }),
  // 4463: Logo'ya bekleyebildiği için transaction dışında; CORE durumu cevaptan hemen önce okunur.
  uc({
    yontem: 'GET', yol: '/malzeme-secici-logo', yetki: LOGO_SECICI_ARAMA, txDisi: true, sorgu: logoSeciciAramaSorgusu, cevap: logoSeciciAramaCevabi,
    isle: ({ db, kullanici, sorgu }) => servis.logoSeciciAramasi(db, kullanici.id, sorgu.q),
  }),
  // Pano kartı: oturumu olan sorar, her sayı kendi işlemiyle dolar (stok özetiyle aynı yol).
  uc({ yontem: 'GET', yol: '/malzemeler/ozet', yetki: 'oturum', sahiplik: 'yok', cevap: malzemelerOzetiCevabi, isle: ({ db, kullanici }) => servis.malzemelerOzeti(db, kullanici.islemler) }),
  uc({ yontem: 'GET', yol: '/malzeme-katalogu-kartlari', yetki: OKUMA, sorgu: katalogKartlariSorgusu, cevap: katalogKartlariCevabi, isle: ({ db, sorgu }) => servis.katalogKartlariniGetir(db, sorgu) }),
  uc({
    yontem: 'POST', yol: '/malzeme-katalogu-kartlari/:kimlik/kaydet', yetki: 'malzemeler.yaz', parametre: katalogKimlikParametresi,
    govde: katalogKartiKaydetGovdesi, cevap: katalogKartiKaydetCevabi, denetim: 'govdesiz',
    // Onaya gönderme, onay, ret ve pasife alma ayrı uç değil, bu gövdededir: kimin neye çevirdiği defterden okunsun.
    // `talep`: gövde bekleyen bir değişiklik talebi taşıyor mu (içeriği yazılmaz); talep, uygulanması ve düz düzenleme üçü de aktif yazımdır.
    denetimOzeti: (govde) => {
      const talep = govde.kayit['talep'];
      const alanlar = katalogKaydiAlanlari(govde.kayit, govde.ozet);
      const gecerli = !('alan' in alanlar);
      return {
        tur: gecerli ? alanlar.tur : null, onay_durumu: gecerli ? alanlar.onayDurumu : null, surum: govde.surum,
        talep: typeof talep === 'object' && talep !== null,
      };
    },
    isle: ({ db, kullanici, parametre, govde }) => servis.katalogKartiKaydet(db, kullanici, parametre.kimlik, govde),
  }),
  uc({
    yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/malzeme-katalogu-kartlari/onaya-gonder', yetki: 'malzemeler.yaz',
    govde: katalogOnayaGonderGovdesi, cevap: katalogOnayaGonderCevabi,
    isle: ({ db, kullanici, govde }) => servis.katalogKartlariniOnayaGonder(db, kullanici, govde),
  }),
  uc({
    yontem: 'GET', yol: '/malzeme-katalogu-kartlari/:kimlik/rota', yetki: OKUMA, parametre: katalogKimlikParametresi, cevap: katalogKartiRotasiCevabi,
    isle: ({ db, parametre }) => servis.katalogKartiRotasi(db, parametre.kimlik),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-katalogu-kartlari/:kimlik/iptal', yetki: 'malzemeler.yaz', parametre: katalogKimlikParametresi, cevap: katalogKartiIptalCevabi,
    isle: ({ db, kullanici, parametre }) => servis.katalogKartiIptal(db, kullanici, parametre.kimlik),
  }),
  // Demirbaş teknik bilgisi (1595): sınırlar, enerji ve serbest özellikler; kartı okuyan görür, kartı yazan girer. Fiyat burada yok (finans, 1599 a).
  uc({
    yontem: 'GET', yol: '/malzeme-katalogu-kartlari/:kimlik/demirbas-teknik', yetki: OKUMA, parametre: katalogKimlikParametresi, cevap: demirbasTeknikCevabi,
    isle: ({ db, parametre }) => servis.demirbasTeknikOku(db, parametre.kimlik),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-katalogu-kartlari/:kimlik/demirbas-teknik/kaydet', yetki: 'malzemeler.yaz', parametre: katalogKimlikParametresi,
    govde: demirbasTeknikKaydetGovdesi, cevap: demirbasTeknikCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.demirbasTeknikKaydet(db, kullanici, parametre.kimlik, govde),
  }),
  uc({ yontem: 'GET', yol: '/malzeme-demirbas-makineleri', yetki: 'malzemeler.yaz', cevap: demirbasMakineSecenekleriCevabi, isle: ({ db }) => servis.demirbasMakineSecenekleri(db) }),
  // 3747: yalnız Sistem Ayarları'nın Numara kuralları sekmesi okur; sekmeyle aynı yetki.
  // 4530: kartın SmartES stok kodu; yazma ERP kodu gibi malzemeler.yaz.
  uc({
    yontem: 'GET', yol: '/malzeme-katalogu-kartlari/:kimlik/smartes-kodu', yetki: OKUMA, parametre: katalogKimlikParametresi, cevap: smartesKoduCevabi,
    isle: ({ db, parametre }) => servis.smartesKoduGetir(db, parametre.kimlik),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-katalogu-kartlari/:kimlik/smartes-kodu', yetki: 'malzemeler.yaz', parametre: katalogKimlikParametresi,
    govde: smartesKoduYazGovdesi, cevap: smartesKoduCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.smartesKoduYaz(db, kullanici.id, { kimlik: parametre.kimlik }, govde.smartesKodu, govde.surum),
  }),
  uc({ yontem: 'GET', yol: '/malzeme-katalogu-kod-siralari', yetki: 'ayarlar.yaz', cevap: katalogKodSiralariCevabi, isle: ({ db }) => servis.katalogKodSiralari(db) }),
  uc({ yontem: 'GET', yol: '/malzeme-katalogu-sablonlari', yetki: OKUMA, cevap: katalogSablonlariCevabi, isle: ({ db, kullanici }) => servis.katalogSablonlariniGetir(db, kullanici) }),
  uc({
    yontem: 'POST', yol: '/malzeme-katalogu-sablonlari/:kimlik/kaydet', yetki: 'malzemeler.yaz', parametre: katalogKimlikParametresi,
    govde: katalogSablonuKaydetGovdesi, cevap: katalogSurumluKayitCevabi, denetim: 'govdesiz',
    isle: ({ db, kullanici, parametre, govde }) => servis.katalogSablonuKaydet(db, kullanici, parametre.kimlik, govde.sablon, govde.surum),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-katalogu-sablonlari/:kimlik/kaldir', yetki: 'malzemeler.yaz', parametre: katalogKimlikParametresi, cevap: katalogKimlikCevabi,
    isle: ({ db, kullanici, parametre }) => servis.katalogSablonuKaldir(db, kullanici, parametre.kimlik),
  }),
  uc({
    yontem: 'GET', yol: '/malzeme-katalogu-ayarlari', yetki: OKUMA, cevap: katalogAyarlariCevabi,
    isle: ({ db, kullanici }) => servis.katalogAyarlariniGetir(db, kullanici),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-katalogu-ayarlari/:anahtar/kaydet', yetki: 'malzemeler.tanim-yaz', parametre: katalogAyarParametresi,
    govde: katalogAyarKaydetGovdesi, cevap: katalogSurumluKayitCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.katalogAyariKaydet(db, kullanici, parametre.anahtar, govde.deger, govde.surum),
  }),
  // Tedarikçi seçimi (kart #466): kartı yazan, finanstaki firmayı adıyla arar.
  uc({
    yontem: 'GET', yol: '/malzeme-firma-secenekleri', yetki: 'malzemeler.yaz', sorgu: firmaSecenekleriSorgusu, cevap: firmaSecenekleriCevabi,
    isle: async ({ db, sorgu }) => ({ firmalar: await servis.firmaSecenekleri(db, sorgu.ara) }),
  }),
  // Müşteri adını yalnız kartı yazan ya da müşterileri gören okur; öteki roller kartta adı görmez.
  uc({
    yontem: 'GET', yol: '/malzeme-musterileri', yetki: { biri: ['malzemeler.yaz', 'musteri-tedarikci.oku'] }, cevap: malzemeMusterileriCevabi,
    isle: async ({ db }) => ({ musteriler: await servis.kartMusterileri(db) }),
  }),
  uc({ yontem: 'GET', yol: '/malzeme-olcu-aletleri', yetki: OKUMA, cevap: olcuAletiSecenekleriCevabi, isle: ({ db }) => servis.olcuAletiSecenekleri(db) }),
  // Ölçü birimi listesi (kart #163, SH4 a); listeyi prototipin Ayarlar ekranı düzenler (ayar kaydı, ML2 b).
  uc({ yontem: 'GET', yol: '/malzeme-birimleri', yetki: OKUMA, cevap: olcuBirimleriCevabi, isle: ({ db }) => servis.olcuBirimleriniGetir(db) }),
  // Logo'ya gönderime hazırlık (kart #232): durum salt okunur; karşılığı malzeme tanımlarını yazan doldurur (yeni işlem yok, kullanıcı kararı 08.10.2026).
  uc({ yontem: 'GET', yol: '/malzeme-logo-durumu', yetki: OKUMA, cevap: logoDurumuCevabi, isle: ({ db, kullanici }) => servis.logoDurumunuGetir(db, kullanici) }),
  // Logo'dan gelen kartlar (2116): liste okuyana açık; almak, bağlamak ve Logo'dakini almak kart yazma işlemiyle (yeni işlem yok).
  uc({
    yontem: 'GET', yol: '/malzeme-logo-kartlari', yetki: OKUMA, sorgu: logoGelenSorgusu, cevap: logoGelenCevabi,
    isle: ({ db, sorgu }) => servis.logodanGelenler(db, sorgu),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-logo-kartlari/kod-kontrol', yetki: 'malzemeler.yaz', govde: logoKodKontrolGovdesi, cevap: logoKodKontrolCevabi,
    isle: ({ db, govde }) => servis.logoKodlariniDenetle(db, govde.kodlar),
  }),
  // 3068: Logo geçişi; aynı okuma işlemiyle (yeni veri işlemi yok), toplu işlem adaylığı satırda.
  uc({
    yontem: 'GET', yol: '/malzeme-logo-gecisi', yetki: OKUMA, sorgu: logoGecisSorgusu, cevap: logoGecisCevabi,
    isle: ({ db, sorgu }) => servis.logoGecisi(db, sorgu),
  }),
  // 3068 a: toplu işlemler tek kart işlemlerinin yetkisiyle (malzemeler.yaz); geri alma yalnız CORE'da, Logo'ya istek gitmez.
  uc({
    yontem: 'POST', yol: '/malzeme-logo-gecisi/toplu-bagla', yetki: 'malzemeler.yaz', tekrarKorumali: true, govde: logoTopluBaglaGovdesi, cevap: logoTopluCevabi,
    isle: ({ db, kullanici, govde }) => servis.logoTopluBagla(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-logo-gecisi/toplu-al', yetki: 'malzemeler.yaz', tekrarKorumali: true, govde: logoTopluAlGovdesi, cevap: logoTopluCevabi,
    isle: ({ db, kullanici, govde }) => servis.logoTopluAl(db, kullanici, govde),
  }),
  // 3632: katalog kartında Logo açıklama farkı ve gönderim durumu (okuma; Logo'ya istek yok).
  uc({
    yontem: 'GET', yol: '/malzeme-logo-gecisi/kart/:kimlik', yetki: OKUMA, parametre: katalogKimlikParametresi, cevap: logoGecisKartiCevabi,
    isle: ({ db, parametre }) => servis.logoGecisKarti(db, parametre.kimlik),
  }),
  // 3632: CORE'daki açıklamaları Logo'ya elle gönder; kartı var olan ad güncellemesi kuyruğuna alır (yeni işlem yok, kart yazma yetkisi).
  uc({
    yontem: 'POST', yol: '/malzeme-logo-gecisi/logoya-gonder', yetki: 'malzemeler.yaz', tekrarKorumali: true, govde: logoyaGonderGovdesi, cevap: logoyaGonderCevabi,
    isle: ({ db, govde, denetimEki }) => servis.logoyaGonder(db, govde, denetimEki),
  }),
  // 3474-3: boş ERP kodları Logo'daki kodla doldurulur; kart yazma işlemiyle (yeni işlem yok), Logo'ya istek gitmez.
  uc({ yontem: 'GET', yol: '/malzeme-logo-gecisi/erp-kodlari', yetki: OKUMA, cevap: erpKoduOzetiCevabi, isle: ({ db }) => servis.erpKoduOzeti(db) }),
  uc({
    yontem: 'POST', yol: '/malzeme-logo-gecisi/erp-kodlari-doldur', yetki: 'malzemeler.yaz', tekrarKorumali: true, cevap: erpKoduDoldurCevabi,
    isle: ({ db, kullanici }) => servis.erpKodlariniDoldur(db, kullanici),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-logo-gecisi/geri-al', yetki: 'malzemeler.yaz', tekrarKorumali: true, govde: logoGeriAlGovdesi, cevap: logoGeriAlCevabi,
    isle: ({ db, kullanici, govde }) => servis.logoGecisiGeriAl(db, kullanici, govde.islem),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-logo-kartlari/:ref/al', yetki: 'malzemeler.yaz', parametre: logoGelenParametresi, govde: logodanAlGovdesi, cevap: logodanAlCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.logodanKartAl(db, kullanici, parametre.ref, govde),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-logo-kartlari/:ref/bagla', yetki: 'malzemeler.yaz', parametre: logoGelenParametresi, govde: logoKartSurumGovdesi, cevap: logoKartSurumCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.logoKartiBagla(db, kullanici, parametre.ref, govde.surum),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-logo-kartlari/:ref/eslestir', yetki: 'malzemeler.yaz', parametre: logoGelenParametresi, govde: logoEslestirGovdesi, cevap: logoEslestirCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.logoKartiEslestir(db, kullanici, parametre.ref, govde.stokKodu),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-logo-kartlari/:ref/farki-al', yetki: 'malzemeler.yaz', parametre: logoGelenParametresi, govde: logoKartSurumGovdesi, cevap: logoKartSurumCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.logoFarkiniAl(db, kullanici, parametre.ref, govde.surum),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-logo-kartlari/:ref/yeni-koda-gec', yetki: 'malzemeler.yaz', parametre: logoGelenParametresi, govde: logoKartSurumGovdesi,
    cevap: logoYeniKodCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.logoKartiYeniKodaGec(db, kullanici, parametre.ref, govde.surum),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-logo-karsiliklari/kaydet', yetki: 'malzemeler.tanim-yaz', govde: logoKarsiligiKaydetGovdesi, cevap: katalogKimlikCevabi,
    isle: ({ db, kullanici, govde }) => servis.logoKarsiligiKaydet(db, kullanici, govde),
  }),
  // Arşiv (2114c): silinen kartlar ve bağları sayfayı okuyana açık; geri getirme ve kalıcı silme yalnız onaycıda (2114-4 a).
  uc({ yontem: 'GET', yol: '/malzeme-arsivi', yetki: OKUMA, cevap: arsivKartlariCevabi, isle: ({ db }) => servis.arsivKartlariniGetir(db) }),
  uc({
    yontem: 'GET', yol: '/malzeme-arsivi/:kimlik', yetki: OKUMA, parametre: katalogKimlikParametresi, cevap: arsivKartiCevabi,
    isle: ({ db, parametre }) => servis.arsivKartiniGetir(db, parametre.kimlik),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-arsivi/:kimlik/geri-getir', yetki: 'malzemeler.onayla', parametre: katalogKimlikParametresi, cevap: katalogKimlikCevabi,
    isle: ({ db, kullanici, parametre }) => servis.arsivdenGeriGetir(db, kullanici, parametre.kimlik),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-arsivi/:kimlik/kalici-sil', yetki: 'malzemeler.onayla', parametre: katalogKimlikParametresi, govde: arsivKaliciSilGovdesi,
    cevap: katalogKimlikCevabi, isle: ({ db, parametre, govde }) => servis.arsivdenKaliciSil(db, parametre.kimlik, govde.stokKodu),
  }),
  // 3437: İkame ve alternatifler. Okuma sayfayı okuyana açık; kurallar ve muadiller tanım yazanın (yeni yetki işlemi yok, 3437 a).
  uc({ yontem: 'GET', yol: '/malzeme-alternatifleri', yetki: OKUMA, cevap: alternatifTanimlariCevabi, isle: ({ db }) => alternatif.alternatifTanimlari(db) }),
  uc({
    yontem: 'GET', yol: '/malzeme-alternatifleri/zarf/:no', yetki: OKUMA, parametre: kartZarfiParametresi, cevap: kartZarfiCevabi,
    isle: ({ db, parametre }) => alternatif.kartZarfi(db, parametre.no),
  }),
  // 3463: kartın Alternatifler bölümü. Sınır ve eşdeğer bağ tanım yazanın (3463-1 K4 cevabına kadar yeni işlem yok).
  uc({
    yontem: 'GET', yol: '/malzeme-alternatifleri/kart/:no', yetki: OKUMA, parametre: kartZarfiParametresi, cevap: kartAlternatifleriCevabi,
    isle: ({ db, kullanici, parametre }) => alternatif.kartAlternatifleri(db, parametre.no, alternatif.onayAyrintisiGorur(kullanici)),
  }),
  uc({ yontem: 'GET', yol: '/malzeme-alternatifleri/siniri', yetki: OKUMA, cevap: grupSinirlariCevabi, isle: ({ db }) => alternatif.grupSinirlari(db) }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/siniri/kaydet', yetki: 'malzemeler.tanim-yaz', govde: kabulSiniriKaydetGovdesi, cevap: alternatifKomutCevabi,
    isle: ({ db, kullanici, govde }) => alternatif.kabulSiniriKaydet(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/siniri/:id/kaldir', yetki: 'malzemeler.tanim-yaz', parametre: kabulSiniriParametresi,
    govde: kabulSiniriKaldirGovdesi, cevap: alternatifKomutCevabi, isle: ({ db, parametre, govde }) => alternatif.kabulSiniriKaldir(db, parametre.id, govde.surum),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/esdeger/bagla', yetki: 'malzemeler.tanim-yaz', govde: esdegerBaglaGovdesi, cevap: alternatifKomutCevabi,
    isle: ({ db, kullanici, govde }) => alternatif.esdegerBagla(db, kullanici, govde.kartNo, govde.esdegerNo),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/esdeger/kaldir', yetki: 'malzemeler.tanim-yaz', govde: esdegerKaldirGovdesi, cevap: alternatifKomutCevabi,
    isle: ({ db, govde }) => alternatif.esdegerKaldir(db, govde.kartNo),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/kurallar/kaydet', yetki: 'malzemeler.tanim-yaz', govde: alternatifKuraliKaydetGovdesi, cevap: alternatifKomutCevabi,
    isle: ({ db, kullanici, govde }) => alternatif.alternatifKuraliKaydet(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/kurallar/:id/kaldir', yetki: 'malzemeler.tanim-yaz', parametre: alternatifKuraliParametresi,
    govde: alternatifKuraliKaldirGovdesi, cevap: alternatifKomutCevabi, isle: ({ db, parametre, govde }) => alternatif.alternatifKuraliKaldir(db, parametre.id, govde.surum),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/kalite-muadilleri/kaydet', yetki: 'malzemeler.tanim-yaz', govde: kaliteMuadiliKaydetGovdesi, cevap: alternatifKomutCevabi,
    isle: ({ db, kullanici, govde: { kalite, ...g } }) => alternatif.muadilKaydet(db, kullanici, 'kalite', { deger: kalite, ...g }),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/kalite-muadilleri/kaldir', yetki: 'malzemeler.tanim-yaz', govde: kaliteMuadiliKaldirGovdesi, cevap: alternatifKomutCevabi,
    isle: ({ db, govde }) => alternatif.muadilKaldir(db, 'kalite', govde.kalite, govde.muadil, govde.surum),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/durum-muadilleri/kaydet', yetki: 'malzemeler.tanim-yaz', govde: durumMuadiliKaydetGovdesi, cevap: alternatifKomutCevabi,
    isle: ({ db, kullanici, govde: { durum, ...g } }) => alternatif.muadilKaydet(db, kullanici, 'durum', { deger: durum, ...g }),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/durum-muadilleri/kaldir', yetki: 'malzemeler.tanim-yaz', govde: durumMuadiliKaldirGovdesi, cevap: alternatifKomutCevabi,
    isle: ({ db, govde }) => alternatif.muadilKaldir(db, 'durum', govde.durum, govde.muadil, govde.surum),
  }),
  // 3572 a: kartta elle alternatif setleri ve kartlar. Yazım tanım yazanın (malzemeler.tanim-yaz; yeni işlem yok, K1).
  uc({
    yontem: 'GET', yol: '/malzeme-alternatifleri/kart/:no/set-onizleme', yetki: OKUMA, parametre: kartZarfiParametresi, sorgu: setOnizlemeSorgusu,
    cevap: setOnizlemeCevabi, isle: ({ db, parametre, sorgu }) => alternatif.setOnizleme(db, parametre.no, sorgu.nitelikler),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/setler/kaydet', yetki: 'malzemeler.tanim-yaz', govde: alternatifSetiKaydetGovdesi, cevap: alternatifSetiKaydetCevabi,
    isle: ({ db, kullanici, govde }) => alternatif.setKaydet(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/setler/:id/kaldir', yetki: 'malzemeler.tanim-yaz', parametre: alternatifSetiParametresi,
    govde: alternatifSetiKaldirGovdesi, cevap: alternatifKomutCevabi, isle: ({ db, parametre, govde }) => alternatif.setKaldir(db, parametre.id, govde.surum),
  }),
  uc({
    yontem: 'GET', yol: '/malzeme-alternatifleri/kosul-secenekleri', yetki: 'malzemeler.tanim-yaz', sorgu: kosulSecenekleriSorgusu,
    cevap: kosulSecenekleriCevabi, isle: ({ db, sorgu }) => alternatif.kosulSecenekleri(db, sorgu.ara),
  }),
  // 4280 (M2 b): müşteri onayı tanım yetkisiyle girilir ve iptal edilir; yeni işlem yok.
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/setler/:id/onay-ekle', yetki: 'malzemeler.tanim-yaz', parametre: alternatifSetiParametresi,
    govde: alternatifOnayiEkleGovdesi, cevap: alternatifOnayiEkleCevabi, isle: ({ db, kullanici, parametre, govde }) => alternatif.onayEkle(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/onaylar/:id/iptal', yetki: 'malzemeler.tanim-yaz', parametre: alternatifSetiParametresi,
    govde: alternatifOnayiIptalGovdesi, cevap: alternatifKomutCevabi, isle: ({ db, kullanici, parametre, govde }) => alternatif.onayIptal(db, kullanici, parametre.id, govde.surum),
  }),
  // 3593 (S8): alternatif kartını aynı form ve ailedeki kartlara kopyala; yazım aynı tanım yetkisiyle, tek işlemde.
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/setler/:id/kopyala', yetki: 'malzemeler.tanim-yaz', parametre: alternatifSetiParametresi,
    govde: alternatifSetiKopyalaGovdesi, cevap: alternatifSetiKopyalaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => alternatif.setKopyala(db, kullanici, parametre.id, govde),
  }),
  // 4089 a: ortak alternatif kartı; elle bağlama, Ayır. Yazım aynı tanım yetkisiyle (yeni işlem yok), her komut tek işlemde.
  // 4629: İkame ve alternatifler sayfasının tek listesi (kendi alternatifler ve ortak kartlar).
  uc({ yontem: 'GET', yol: '/malzeme-alternatifleri/liste', yetki: OKUMA, cevap: alternatifListesiCevabi, isle: ({ db }) => alternatif.alternatifListesi(db) }),
  uc({ yontem: 'GET', yol: '/malzeme-alternatifleri/ortak-kartlar', yetki: OKUMA, cevap: ortakKartlarCevabi, isle: ({ db }) => alternatif.ortakKartlar(db) }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/ortak-kartlar/kaydet', yetki: 'malzemeler.tanim-yaz', govde: ortakKartKaydetGovdesi, cevap: ortakKartKaydetCevabi,
    isle: ({ db, kullanici, govde }) => alternatif.ortakKartKaydet(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/ortak-kartlar/:id/kaldir', yetki: 'malzemeler.tanim-yaz', parametre: ortakKartParametresi,
    govde: ortakKartKaldirGovdesi, cevap: alternatifKomutCevabi, isle: ({ db, kullanici, parametre, govde }) => alternatif.ortakKartKaldir(db, kullanici, parametre.id, govde.surum),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/ortak-kartlar/:id/bagla', yetki: 'malzemeler.tanim-yaz', parametre: ortakKartParametresi,
    govde: ortakKartBaglaGovdesi, cevap: ortakKartBaglaCevabi, isle: ({ db, kullanici, parametre, govde }) => alternatif.ortakKartBagla(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/setler/:id/ayir', yetki: 'malzemeler.tanim-yaz', parametre: alternatifSetiParametresi,
    govde: alternatifSetiAyirGovdesi, cevap: alternatifKomutCevabi, isle: ({ db, kullanici, parametre, govde }) => alternatif.setAyir(db, kullanici, parametre.id, govde.surum),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/secili/kaydet', yetki: 'malzemeler.tanim-yaz', govde: seciliAlternatifKaydetGovdesi, cevap: alternatifKomutCevabi,
    isle: ({ db, kullanici, govde }) => alternatif.seciliKaydet(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/secili/onerilmesin', yetki: 'malzemeler.tanim-yaz', govde: onerilmesinGovdesi, cevap: alternatifKomutCevabi,
    isle: ({ db, kullanici, govde }) => alternatif.onerilmesin(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/secili/kaldir', yetki: 'malzemeler.tanim-yaz', govde: seciliAlternatifKaldirGovdesi, cevap: alternatifKomutCevabi,
    isle: ({ db, govde }) => alternatif.seciliKaldir(db, govde.anaNo, govde.alternatifNo, govde.surum),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-alternatifleri/sira', yetki: 'malzemeler.tanim-yaz', govde: alternatifSirasiGovdesi, cevap: alternatifKomutCevabi,
    isle: ({ db, govde }) => alternatif.siraKaydet(db, govde),
  }),
  // 3438 a: revizyon ve alternatif alt kartları. Bağ kart yazımıdır (malzemeler.yaz); yürürlüğe alma ürün tanımını değiştirir, onaycıdadır.
  uc({
    yontem: 'GET', yol: '/malzeme-katalogu-kartlari/:kimlik/alt-kartlar', yetki: OKUMA, parametre: katalogKimlikParametresi, cevap: altKartAilesiCevabi,
    isle: ({ db, parametre }) => altKart.aileGetir(db, parametre.kimlik),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-katalogu-kartlari/:kimlik/revizyon-olarak-bagla', yetki: 'malzemeler.yaz', parametre: katalogKimlikParametresi,
    govde: altKartaBaglaGovdesi, cevap: altKartIslemCevabi,
    isle: ({ db, kullanici, parametre, govde }) => altKart.altKartaBagla(db, kullanici, parametre.kimlik, { ...govde, tur: 'revizyon' }),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-katalogu-kartlari/:kimlik/alt-bagi-kaldir', yetki: 'malzemeler.yaz', parametre: katalogKimlikParametresi,
    cevap: altKartIslemCevabi, isle: ({ db, kullanici, parametre }) => altKart.altBaginiKaldir(db, kullanici, parametre.kimlik),
  }),
  uc({
    yontem: 'POST', yol: '/malzeme-katalogu-kartlari/:kimlik/yururluge-al', yetki: 'malzemeler.onayla', parametre: katalogKimlikParametresi,
    cevap: altKartIslemCevabi, isle: ({ db, kullanici, parametre }) => altKart.yururlugeAl(db, kullanici, parametre.kimlik),
  }),
];
