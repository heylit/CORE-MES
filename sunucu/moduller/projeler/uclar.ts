import { ikiliCevap, uc } from '#cekirdek/uc.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import {
  bitisBaglaGovdesi, firmaSecenekleriCevabi, firmaSecenekleriSorgusu, gorevEkleGovdesi, gorevGuncelleGovdesi, gorevParametresi, hazirlikAtaCevabi, hazirlikAtaGovdesi, idParametresi, kademeGecmisiCevabi,
  kilometreTasiEkleGovdesi, kilometreTasiGuncelleGovdesi, kilometreTasiParametresi, kisiSecenekleriCevabi, projeArsivdenCikarGovdesi, projeGuncelleGovdesi,
  projeListesiCevabi, projeListesiSorgusu, projeOlusturGovdesi, projeSemasi, projeSiparisCikarGovdesi, projeSiparisEkleGovdesi, projeSiparisKalemleriCevabi, projeSiparisParametresi, projeYonetimiCevabi, siparisParametresi, siparisProjeleriCevabi,
  siparisSecenekleriCevabi, siparisSecenekleriSorgusu, siparistenProjeGovdesi, statuAyariGovdesi, statuEkleGovdesi, statuGuncelleGovdesi,
  statuListesiCevabi, statuYazGovdesi, tabanYenileGovdesi,
  geriCevirGovdesi, geriGonderGovdesi, gorevAyrintisiCevabi, gorevIptalGovdesi, gorevKomutuGovdesi, gorevlerimCevabi, topluGorevIptalCevabi, topluGorevIptalGovdesi, rolSecenekleriCevabi, sablondanEkleGovdesi, sablonEkleGovdesi,
  sablonGuncelleGovdesi, sablonListesiCevabi, sablonSecenekleriCevabi,
  adimEkleGovdesi, adimIsaretleGovdesi, adimParametresi, apqpKanitGovdesi, kanitBaglaGovdesi, kanitParametresi, notEkleGovdesi,
  dagitCevabi, dagitGovdesi, dagitilmamisCevabi, dagitimCevabi, dagitimSorgusu,
} from '#paylasilan/sozlesme/projeler.ts';
import {
  bitisBagla, firmaSecenekleri, gorevDuzenle, gorevEkle, kilometreTasiDuzenle, kilometreTasiEkle, projeAc, projeArsivdenCikar, projeAyrintisi, projeDuzenle, projeListesi,
  projeSiparisKalemleri, projedenSiparisCikar, projeyeSiparisEkle, projeYonetimi, siparisProjeleri, siparisSecenekleri, siparistenProjeAc, sorumluSecenekleri, statuAyariDuzenle, statuDuzenle, statuEkle,
  statuListesi, statuYaz, tabanYenile,
  gorevAyrintisi, gorevBasla, gorevGorunurOlmali, gorevBitir, gorevGeriCevir, gorevGeriGonder, gorevIptal, gorevleriIptalEt, gorevlerim, gorevOnayla, gorevUstlen, rolSecenekleri, sablonDuzenle,
  sablonEkle, sablonListesi, sablonSecenekleri,
  adimEkle, adimIsaretle, adimSil, apqpKanitYaz, kanitBagla, kanitDosyasi, kanitKaldir, notEkle,
} from './servis.ts';
import {
  apqpAcGovdesi, apqpCevabi, apqpParametresi, kapiKarariGovdesi, kapiParametresi, kapiYenidenAcGovdesi, kunyeGovdesi, ogeGovdesi, ogeParametresi, pswGovdesi,
  sartGeriAcGovdesi, sartKapatGovdesi, sartKomutuCevabi, sartlarimCevabi, sartParametresi, seviyeGovdesi,
} from '#paylasilan/sozlesme/projeler-apqp.ts';
import type { ApqpCevabi } from '#paylasilan/sozlesme/projeler-apqp.ts';
import {
  apqpAc, apqpOku, ppapDosyasiniGizle, prosesAyrintisiniGizle, apqpSeviye, kapiKarariVer, kapiYenidenAc, kunyeYaz, ppapOgeYaz, pswYaz, sartDurumuDegistir,
  sartlarim,
} from './apqp-servis.ts';
import { dagit, dagitilmamisProjeler, dagitimOnizleme } from './dagitim.ts';
import { hazirlikGoreviAta } from './hazirlik-gorevleri.ts';
import { kademeGecmisi } from './hazirlik-kademe.ts';

// Sayfası olan rol okur; `projeler.oku` sayfasız okuma için ayrı verilebilir (başka modülün ekranı proje seçerken).
const OKUMA = { biri: ['sayfa.projeler', 'projeler.oku'] } as const;
// Bütçe tutarı yalnız maliyet görene açılır (180); işlem uçta değil alan düzeyinde denetlenir.
const maliyetGorur = (k: Kullanici): boolean => islemVarMi(k, 'finans.maliyet-oku');
// APQP teslimatlarının proses özeti (revizyon, halka ayrıntısı, bağlantı) Proses'in okumasıdır: proses.oku olmayan durumu görür, ayrıntıyı görmez.
const apqpGorunumu = async (cevap: Promise<ApqpCevabi>, k: Kullanici): Promise<ApqpCevabi> =>
  ppapDosyasiniGizle(prosesAyrintisiniGizle(await cevap, islemVarMi(k, 'proses.oku')), islemVarMi(k, 'kalite-merkezi.oku'));
// 3269: görev işleyen ve kontrol eden yalnız kendisine düşen kaydı görür; kayıt düzeyi denetim serviste.
const GOREVLERIM = { biri: ['sayfa.proje-gorevlerim', 'projeler.gorev-isle', 'projeler.gorev-kontrol'] } as const;
// 4025 A2: şartı sorumlusu (Görevlerim'den ya da projeden) ya da kapı yetkilisi kapatır; kişi denetimi serviste (sorumlu mu, apqp-kapi mi).
const SART_ISLEMI = {
  biri: ['sayfa.projeler', 'projeler.oku', 'sayfa.proje-gorevlerim', 'projeler.gorev-isle', 'projeler.gorev-kontrol', 'projeler.apqp-kapi'],
} as const;
const sartKisisi = (k: Kullanici) => ({ id: k.id, kapiYetkisi: islemVarMi(k, 'projeler.apqp-kapi') });
const GOREV_OKUMA = { biri: ['sayfa.projeler', 'projeler.oku', 'projeler.gorev-isle', 'projeler.gorev-kontrol'] } as const;
// 3458: adım listesini görev yazan da değiştirir; not görev işlemlerinden biri olanındır. Kayıt düzeyi denetim serviste.
const ADIM_LISTESI = { biri: ['projeler.gorev-isle', 'projeler.gorev-yaz'] } as const;
const NOT_YAZMA = { biri: ['projeler.gorev-isle', 'projeler.gorev-kontrol', 'projeler.gorev-yaz'] } as const;
// 3845 dilim 2: şartlı geçişte madde sorumlusu seçilir; kapı kararı veren (apqp-kapi) de seçiciyi görür. 4205 D1: APQP künyesine ekip
// yazan (apqp-yaz) da.
const ATAMA_SECICI = { biri: ['projeler.gorev-yaz', 'projeler.sablon-yaz', 'projeler.hazirlik-dagit', 'uretim-emirleri.hazirlik-ayar', 'projeler.apqp-kapi',
  'projeler.apqp-yaz'] } as const;
const gorevKomutu = (
  yol: string, yetki: 'projeler.gorev-isle' | 'projeler.gorev-kontrol',
  is: typeof gorevUstlen,
) => uc({
  yontem: 'POST', yol, yetki, parametre: gorevParametresi, govde: gorevKomutuGovdesi, cevap: gorevAyrintisiCevabi,
  isle: ({ db, kullanici, parametre, govde }) => is(db, kullanici, parametre.gorevId, govde),
});

export const uclar = [
  // 3396 a: hazırlık görevinin kademe geçmişi (ortak kademeli uyarı defterinden, 3405).
  uc({
    yontem: 'GET',
    yol: '/projeler/gorevler/:gorevId/kademeler',
    yetki: 'projeler.oku',
    parametre: gorevParametresi,
    cevap: kademeGecmisiCevabi,
    isle: async ({ db, kullanici, parametre }) => {
      await gorevGorunurOlmali(db, kullanici, parametre.gorevId);
      return kademeGecmisi(db, parametre.gorevId);
    },
  }),
  // 3396 a: hazırlık görevinin yapanını değiştirmek dağıtma işlemidir (Proje > Hazırlık yan paneli).
  uc({
    yontem: 'POST',
    yol: '/projeler/gorevler/:gorevId/hazirlik-ata',
    yetki: 'projeler.hazirlik-dagit',
    parametre: gorevParametresi,
    govde: hazirlikAtaGovdesi,
    cevap: hazirlikAtaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => hazirlikGoreviAta(db, kullanici, parametre.gorevId, govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/projeler',
    yetki: OKUMA,
    sorgu: projeListesiSorgusu,
    cevap: projeListesiCevabi,
    isle: ({ db, kullanici, sorgu }) => projeListesi(db, sorgu, maliyetGorur(kullanici)),
  }),
  // Firma seçici yalnız proje yazan kişiye açılır; firma listesi finanstan, bu modülün işlemiyle okunur.
  uc({
    yontem: 'GET',
    yol: '/projeler/firma-secenekleri',
    yetki: 'projeler.yaz',
    sorgu: firmaSecenekleriSorgusu,
    cevap: firmaSecenekleriCevabi,
    isle: async ({ db, sorgu }) => ({ firmalar: await firmaSecenekleri(db, sorgu.ara) }),
  }),
  // Sipariş seçici de proje yazana açılır (224): siparişi açan sayfası olmasa da onaylı siparişten proje açar (176 a).
  uc({
    yontem: 'GET',
    yol: '/projeler/siparis-secenekleri',
    yetki: 'projeler.yaz',
    sorgu: siparisSecenekleriSorgusu,
    cevap: siparisSecenekleriCevabi,
    isle: async ({ db, sorgu }) => ({ siparisler: await siparisSecenekleri(db, sorgu.ara, sorgu.firmaId, sorgu.bagsiz === '1') }),
  }),
  uc({
    yontem: 'GET',
    yol: '/projeler/siparis/:siparisId',
    yetki: OKUMA,
    parametre: siparisParametresi,
    cevap: siparisProjeleriCevabi,
    isle: async ({ db, kullanici, parametre }) => ({ projeler: await siparisProjeleri(db, parametre.siparisId, maliyetGorur(kullanici)) }),
  }),
  // 890 c: statü listesi okunur (liste süzgeci, pencere); değiştirmek yalnız `projeler.statu-ayar`.
  uc({
    yontem: 'GET',
    yol: '/projeler/statuler',
    yetki: OKUMA,
    cevap: statuListesiCevabi,
    isle: ({ db }) => statuListesi(db),
  }),
  uc({
    yontem: 'POST',
    yol: '/projeler/statuler',
    yetki: 'projeler.statu-ayar',
    govde: statuEkleGovdesi,
    cevap: statuListesiCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, govde }) => statuEkle(db, kullanici.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/projeler/statuler/:id/guncelle',
    yetki: 'projeler.statu-ayar',
    parametre: idParametresi,
    govde: statuGuncelleGovdesi,
    cevap: statuListesiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => statuDuzenle(db, kullanici.id, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/projeler/statu-ayari/guncelle',
    yetki: 'projeler.statu-ayar',
    govde: statuAyariGovdesi,
    cevap: statuListesiCevabi,
    isle: ({ db, kullanici, govde }) => statuAyariDuzenle(db, kullanici.id, govde),
  }),
  // Görev sorumlusu seçicisi yalnız görev ya da şablon yazana açılır.
  uc({
    yontem: 'GET',
    yol: '/projeler/sorumlu-secenekleri',
    yetki: ATAMA_SECICI,
    cevap: kisiSecenekleriCevabi,
    isle: async ({ db }) => ({ kisiler: await sorumluSecenekleri(db) }),
  }),
  uc({
    yontem: 'GET',
    yol: '/projeler/rol-secenekleri',
    yetki: ATAMA_SECICI,
    cevap: rolSecenekleriCevabi,
    isle: async ({ db }) => ({ roller: await rolSecenekleri(db) }),
  }),
  // 3269: Proje görevlerim; satırlar kişinin kendisine, rolüne ya da kontrolüne düşen görevlerdir.
  uc({
    yontem: 'GET',
    yol: '/projeler/gorevlerim/liste',
    yetki: GOREVLERIM,
    cevap: gorevlerimCevabi,
    isle: ({ db, kullanici }) => gorevlerim(db, kullanici),
  }),
  // 4025 A4: kişinin sorumlu olduğu açık kapı şartları (Görevlerim'de ayrı grup).
  uc({
    yontem: 'GET', yol: '/projeler/gorevlerim/sartlar', yetki: GOREVLERIM, cevap: sartlarimCevabi,
    isle: ({ db, kullanici }) => sartlarim(db, kullanici.id),
  }),
  uc({
    yontem: 'GET',
    yol: '/projeler/gorevler/:gorevId/ayrinti',
    yetki: GOREV_OKUMA,
    parametre: gorevParametresi,
    cevap: gorevAyrintisiCevabi,
    isle: ({ db, kullanici, parametre }) => gorevAyrintisi(db, kullanici, parametre.gorevId),
  }),
  gorevKomutu('/projeler/gorevler/:gorevId/ustlen', 'projeler.gorev-isle', gorevUstlen),
  gorevKomutu('/projeler/gorevler/:gorevId/basla', 'projeler.gorev-isle', gorevBasla),
  gorevKomutu('/projeler/gorevler/:gorevId/bitir', 'projeler.gorev-isle', gorevBitir),
  gorevKomutu('/projeler/gorevler/:gorevId/onayla', 'projeler.gorev-kontrol', gorevOnayla),
  uc({
    yontem: 'POST',
    yol: '/projeler/gorevler/:gorevId/geri-gonder',
    yetki: 'projeler.gorev-kontrol',
    parametre: gorevParametresi,
    govde: geriGonderGovdesi,
    cevap: gorevAyrintisiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => gorevGeriGonder(db, kullanici, parametre.gorevId, govde),
  }),
  // 3458-4 a: atanan kişi görevi gerekçeyle geri çevirir (kayıt düzeyi denetim serviste).
  uc({
    yontem: 'POST',
    yol: '/projeler/gorevler/:gorevId/geri-cevir',
    yetki: 'projeler.gorev-isle',
    parametre: gorevParametresi,
    govde: geriCevirGovdesi,
    cevap: gorevAyrintisiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => gorevGeriCevir(db, kullanici, parametre.gorevId, govde),
  }),
  // 3458: görevin içi. Adımı işaretleyen ve kanıtı ekleyen atanmış yapandır (servis denetler).
  uc({
    yontem: 'POST', yol: '/projeler/gorevler/:gorevId/adimlar', yetki: ADIM_LISTESI, tekrarKorumali: true,
    parametre: gorevParametresi, govde: adimEkleGovdesi, cevap: gorevAyrintisiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => adimEkle(db, kullanici, parametre.gorevId, govde),
  }),
  uc({
    yontem: 'POST', yol: '/projeler/gorevler/:gorevId/adimlar/:adimId/isaretle', yetki: 'projeler.gorev-isle',
    parametre: adimParametresi, govde: adimIsaretleGovdesi, cevap: gorevAyrintisiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => adimIsaretle(db, kullanici, parametre.gorevId, parametre.adimId, govde),
  }),
  // 4205 D2: APQP satırına bağlı görevde belge no, revizyon ve risk notu; görevi işleyebilen yazar (kayıt düzeyi serviste).
  uc({
    yontem: 'POST', yol: '/projeler/gorevler/:gorevId/apqp-kanit', yetki: 'projeler.gorev-isle', tekrarKorumali: true,
    parametre: gorevParametresi, govde: apqpKanitGovdesi, cevap: gorevAyrintisiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => apqpKanitYaz(db, kullanici, parametre.gorevId, govde),
  }),
  uc({
    yontem: 'POST', yol: '/projeler/gorevler/:gorevId/adimlar/:adimId/sil', yetki: ADIM_LISTESI,
    parametre: adimParametresi, cevap: gorevAyrintisiCevabi,
    isle: ({ db, kullanici, parametre }) => adimSil(db, kullanici, parametre.gorevId, parametre.adimId),
  }),
  uc({
    yontem: 'POST', yol: '/projeler/gorevler/:gorevId/notlar', yetki: NOT_YAZMA, tekrarKorumali: true,
    parametre: gorevParametresi, govde: notEkleGovdesi, cevap: gorevAyrintisiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => notEkle(db, kullanici, parametre.gorevId, govde),
  }),
  uc({
    yontem: 'POST', yol: '/projeler/gorevler/:gorevId/kanitlar', yetki: 'projeler.gorev-isle', tekrarKorumali: true,
    parametre: gorevParametresi, govde: kanitBaglaGovdesi, cevap: gorevAyrintisiCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => kanitBagla(db, kullanici, parametre.gorevId, govde, denetimEki),
  }),
  uc({
    yontem: 'POST', yol: '/projeler/gorevler/:gorevId/kanitlar/:ozet/kaldir', yetki: 'projeler.gorev-isle',
    parametre: kanitParametresi, cevap: gorevAyrintisiCevabi,
    isle: ({ db, kullanici, parametre, denetimEki }) => kanitKaldir(db, kullanici, parametre.gorevId, parametre.ozet, denetimEki),
  }),
  uc({
    yontem: 'GET', yol: '/projeler/gorevler/:gorevId/kanitlar/:ozet/dosya', yetki: GOREV_OKUMA,
    parametre: kanitParametresi, cevap: ikiliCevap,
    isle: ({ db, kullanici, parametre }) => kanitDosyasi(db, kullanici, parametre.gorevId, parametre.ozet),
  }),
  // 3303-1 c: görev silinmez; görev yazan iptal eder.
  uc({
    yontem: 'POST',
    yol: '/projeler/gorevler/:gorevId/iptal',
    yetki: 'projeler.gorev-yaz',
    parametre: gorevParametresi,
    govde: gorevIptalGovdesi,
    cevap: gorevAyrintisiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => gorevIptal(db, kullanici, parametre.gorevId, govde),
  }),
  // 3580: seçilenleri tek gerekçeyle iptal et; görev başına sonuç döner, silme yok.
  uc({
    yontem: 'POST',
    yol: '/projeler/gorevler/toplu-iptal',
    yetki: 'projeler.gorev-yaz',
    tekrarKorumali: true,
    govde: topluGorevIptalGovdesi,
    cevap: topluGorevIptalCevabi,
    isle: ({ db, kullanici, govde }) => gorevleriIptalEt(db, kullanici, govde),
  }),
  // 3269: görev şablonları; yazan şablon ekranını da okur. Proje açan ve görev yazan seçici için etkin şablonları görür.
  uc({
    yontem: 'GET',
    yol: '/projeler/sablonlar/liste',
    yetki: 'projeler.sablon-yaz',
    cevap: sablonListesiCevabi,
    isle: ({ db }) => sablonListesi(db),
  }),
  uc({
    yontem: 'GET',
    yol: '/projeler/sablon-secenekleri',
    yetki: { biri: ['projeler.yaz', 'projeler.gorev-yaz', 'projeler.hazirlik-dagit'] },
    cevap: sablonSecenekleriCevabi,
    isle: ({ db }) => sablonSecenekleri(db),
  }),
  uc({
    yontem: 'POST',
    yol: '/projeler/sablonlar',
    yetki: 'projeler.sablon-yaz',
    govde: sablonEkleGovdesi,
    cevap: sablonListesiCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, govde }) => sablonEkle(db, kullanici.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/projeler/sablonlar/:id/guncelle',
    yetki: 'projeler.sablon-yaz',
    parametre: idParametresi,
    govde: sablonGuncelleGovdesi,
    cevap: sablonListesiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => sablonDuzenle(db, kullanici.id, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/projeler/kilometre-taslari/:tasId/guncelle',
    yetki: 'projeler.gorev-yaz',
    parametre: kilometreTasiParametresi,
    govde: kilometreTasiGuncelleGovdesi,
    cevap: projeYonetimiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => kilometreTasiDuzenle(db, kullanici, parametre.tasId, govde),
  }),
  // PRJ-13: taban tarih yalnız bu komutla, gerekçeyle değişir; eski değer geçmişte kalır.
  uc({
    yontem: 'POST',
    yol: '/projeler/kilometre-taslari/:tasId/taban-yenile',
    yetki: 'projeler.gorev-yaz',
    parametre: kilometreTasiParametresi,
    govde: tabanYenileGovdesi,
    cevap: projeYonetimiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => tabanYenile(db, kullanici, parametre.tasId, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/projeler/gorevler/:gorevId/guncelle',
    yetki: 'projeler.gorev-yaz',
    parametre: gorevParametresi,
    govde: gorevGuncelleGovdesi,
    cevap: projeYonetimiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => gorevDuzenle(db, kullanici, parametre.gorevId, govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/projeler/:id',
    yetki: OKUMA,
    parametre: idParametresi,
    cevap: projeSemasi,
    isle: ({ db, kullanici, parametre }) => projeAyrintisi(db, parametre.id, maliyetGorur(kullanici)),
  }),
  // 3244 b: projenin siparişinden gelen kalemler; sipariş okuması proje okuma yetkisiyle yapılır, fiyat taşınmaz.
  uc({
    yontem: 'GET',
    yol: '/projeler/:id/siparis-kalemleri',
    yetki: OKUMA,
    parametre: idParametresi,
    cevap: projeSiparisKalemleriCevabi,
    isle: ({ db, parametre }) => projeSiparisKalemleri(db, parametre.id),
  }),
  // 4020 c: projeye sipariş eklenir ve çıkarılır; yazma işlemi proje düzenlemeyle aynıdır. Sipariş okuması bu ucun işlemiyle yapılır.
  uc({
    yontem: 'POST',
    yol: '/projeler/:id/siparisler/ekle',
    yetki: 'projeler.yaz',
    parametre: idParametresi,
    govde: projeSiparisEkleGovdesi,
    cevap: projeSemasi,
    isle: ({ db, kullanici, parametre, govde }) => projeyeSiparisEkle(db, kullanici.id, parametre.id, govde, maliyetGorur(kullanici)),
  }),
  uc({
    yontem: 'POST',
    yol: '/projeler/:id/siparisler/:siparisId/cikar',
    yetki: 'projeler.yaz',
    parametre: projeSiparisParametresi,
    govde: projeSiparisCikarGovdesi,
    cevap: projeSemasi,
    isle: ({ db, kullanici, parametre, govde }) => projedenSiparisCikar(db, kullanici.id, parametre.id, parametre.siparisId, govde.surum, maliyetGorur(kullanici)),
  }),
  // PRJ-18 (3244 b): bitiş siparişin terminine yeniden bağlanır; yazma işlemi proje düzenlemeyle aynıdır.
  uc({
    yontem: 'POST',
    yol: '/projeler/:id/bitis-bagla',
    yetki: 'projeler.yaz',
    parametre: idParametresi,
    govde: bitisBaglaGovdesi,
    cevap: projeSemasi,
    isle: ({ db, kullanici, parametre, govde }) => bitisBagla(db, kullanici.id, parametre.id, govde, maliyetGorur(kullanici)),
  }),
  uc({
    yontem: 'POST',
    yol: '/projeler',
    yetki: 'projeler.yaz',
    tekrarKorumali: true,
    govde: projeOlusturGovdesi,
    cevap: projeSemasi,
    isle: ({ db, kullanici, govde }) => projeAc(db, kullanici.id, govde, maliyetGorur(kullanici)),
  }),
  // Sipariş okuması bu ucun işlemiyle yapılır: proje yazan, siparişi açan sayfaya sahip olmasa da siparişten proje açar (176 a).
  uc({
    yontem: 'POST',
    yol: '/projeler/siparisten/:siparisId/ac',
    yetki: 'projeler.yaz',
    tekrarKorumali: true,
    parametre: siparisParametresi,
    govde: siparistenProjeGovdesi,
    cevap: projeSemasi,
    isle: ({ db, kullanici, parametre, govde }) => siparistenProjeAc(db, kullanici.id, parametre.siparisId, govde, maliyetGorur(kullanici)),
  }),
  // 4612 a (D3c): silinen tekliften arşive giden proje geri alınır.
  uc({
    yontem: 'POST',
    yol: '/projeler/:id/arsivden-cikar',
    yetki: 'projeler.yaz',
    parametre: idParametresi,
    govde: projeArsivdenCikarGovdesi,
    cevap: projeSemasi,
    isle: ({ db, kullanici, parametre, govde }) => projeArsivdenCikar(db, kullanici.id, parametre.id, govde, maliyetGorur(kullanici)),
  }),
  uc({
    yontem: 'POST',
    yol: '/projeler/:id/guncelle',
    yetki: 'projeler.yaz',
    parametre: idParametresi,
    govde: projeGuncelleGovdesi,
    cevap: projeSemasi,
    isle: ({ db, kullanici, parametre, govde }) => projeDuzenle(db, kullanici.id, parametre.id, govde, maliyetGorur(kullanici)),
  }),
  uc({
    yontem: 'GET',
    yol: '/projeler/:id/yonetim',
    yetki: OKUMA,
    parametre: idParametresi,
    cevap: projeYonetimiCevabi,
    isle: ({ db, kullanici, parametre }) => projeYonetimi(db, kullanici, parametre.id),
  }),
  // PRJ-11: statü kaydı yalnız eklenir; kişi ve zaman sunucudan.
  uc({
    yontem: 'POST',
    yol: '/projeler/:id/statu',
    yetki: 'projeler.statu-yaz',
    parametre: idParametresi,
    govde: statuYazGovdesi,
    cevap: projeYonetimiCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => statuYaz(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/projeler/:id/kilometre-taslari',
    yetki: 'projeler.gorev-yaz',
    parametre: idParametresi,
    govde: kilometreTasiEkleGovdesi,
    cevap: projeYonetimiCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => kilometreTasiEkle(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/projeler/:id/gorevler',
    yetki: 'projeler.gorev-yaz',
    parametre: idParametresi,
    govde: gorevEkleGovdesi,
    cevap: projeYonetimiCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => gorevEkle(db, kullanici, parametre.id, govde),
  }),
  // 3269: seçilen şablonun görevleri açık projeye eklenir (şablonsuz açılan proje sonradan şablon alır).
  uc({
    yontem: 'POST',
    yol: '/projeler/:id/sablondan-ekle',
    yetki: 'projeler.gorev-yaz',
    parametre: idParametresi,
    govde: sablondanEkleGovdesi,
    cevap: projeYonetimiCevabi,
    tekrarKorumali: true,
    // Eski "şablondan ekle" de Görevleri dağıt yolundan geçer: hazırlık satırları da açılır ve donar (Risk K2).
    isle: async ({ db, kullanici, parametre, govde }) => {
      await dagit(db, kullanici.id, parametre.id, { sablonId: govde.sablonId, ozel: [] });
      return projeYonetimi(db, kullanici, parametre.id);
    },
  }),
  // 3458 (dilim 2, 3458-2 a): Görevleri dağıt. Önizleme yazmaz; dağıt proje görevlerini açar, hazırlık satırlarını açık emirlere açar ve dondurur.
  uc({
    yontem: 'GET',
    yol: '/projeler/:id/dagitim',
    yetki: 'projeler.gorev-yaz',
    parametre: idParametresi,
    sorgu: dagitimSorgusu,
    cevap: dagitimCevabi,
    isle: ({ db, parametre, sorgu }) => dagitimOnizleme(db, parametre.id, sorgu.sablonId),
  }),
  uc({
    yontem: 'POST',
    yol: '/projeler/:id/dagit',
    yetki: 'projeler.gorev-yaz',
    parametre: idParametresi,
    govde: dagitGovdesi,
    cevap: dagitCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => dagit(db, kullanici.id, parametre.id, govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/projeler/dagitim/bekleyenler',
    yetki: 'projeler.gorev-yaz',
    cevap: dagitilmamisCevabi,
    isle: ({ db }) => dagitilmamisProjeler(db),
  }),
  // 3845 dilim 3 a: APQP kaydı. Okuma projeyi görene; aç, seviye ve PPAP öğesi apqp-yaz; faz kapısı ve PSW apqp-kapi.
  uc({
    yontem: 'GET', yol: '/projeler/:id/apqp', yetki: OKUMA, parametre: apqpParametresi, cevap: apqpCevabi,
    isle: ({ db, kullanici, parametre }) => apqpGorunumu(apqpOku(db, parametre.id), kullanici),
  }),
  uc({
    yontem: 'POST', yol: '/projeler/:id/apqp/ac', yetki: 'projeler.apqp-yaz', tekrarKorumali: true,
    parametre: apqpParametresi, govde: apqpAcGovdesi, cevap: apqpCevabi,
    isle: ({ db, kullanici, parametre, govde }) => apqpGorunumu(apqpAc(db, kullanici.id, parametre.id, govde.seviye), kullanici),
  }),
  uc({
    yontem: 'POST', yol: '/projeler/:id/apqp/seviye', yetki: 'projeler.apqp-yaz', tekrarKorumali: true,
    parametre: apqpParametresi, govde: seviyeGovdesi, cevap: apqpCevabi,
    isle: ({ db, kullanici, parametre, govde }) => apqpGorunumu(apqpSeviye(db, kullanici.id, parametre.id, govde), kullanici),
  }),
  // 4205 D1: künye (SOP, PPAP sunumu, CFT ekibi) APQP yazımıyla; yeni yetki yok.
  uc({
    yontem: 'POST', yol: '/projeler/:id/apqp/kunye', yetki: 'projeler.apqp-yaz', tekrarKorumali: true,
    parametre: apqpParametresi, govde: kunyeGovdesi, cevap: apqpCevabi,
    isle: ({ db, kullanici, parametre, govde }) => apqpGorunumu(kunyeYaz(db, kullanici.id, parametre.id, govde), kullanici),
  }),
  uc({
    yontem: 'POST', yol: '/projeler/:id/apqp/ogeler/:oge', yetki: 'projeler.apqp-yaz', tekrarKorumali: true,
    parametre: ogeParametresi, govde: ogeGovdesi, cevap: apqpCevabi,
    isle: ({ db, kullanici, parametre, govde }) => apqpGorunumu(ppapOgeYaz(db, kullanici.id, parametre.id, parametre.oge, govde), kullanici),
  }),
  uc({
    yontem: 'POST', yol: '/projeler/:id/apqp/psw', yetki: 'projeler.apqp-kapi', tekrarKorumali: true,
    parametre: apqpParametresi, govde: pswGovdesi, cevap: apqpCevabi,
    isle: ({ db, kullanici, parametre, govde }) => apqpGorunumu(pswYaz(db, kullanici.id, parametre.id, govde), kullanici),
  }),
  uc({
    yontem: 'POST', yol: '/projeler/:id/apqp/kapilar/:faz/karar', yetki: 'projeler.apqp-kapi', tekrarKorumali: true,
    parametre: kapiParametresi, govde: kapiKarariGovdesi, cevap: apqpCevabi,
    isle: ({ db, kullanici, parametre, govde }) => apqpGorunumu(kapiKarariVer(db, kullanici.id, parametre.id, parametre.faz, govde), kullanici),
  }),
  uc({
    yontem: 'POST', yol: '/projeler/:id/apqp/kapilar/:faz/yeniden-ac', yetki: 'projeler.apqp-kapi', tekrarKorumali: true,
    parametre: kapiParametresi, govde: kapiYenidenAcGovdesi, cevap: apqpCevabi,
    isle: ({ db, kullanici, parametre, govde }) => apqpGorunumu(kapiYenidenAc(db, kullanici.id, parametre.id, parametre.faz, govde), kullanici),
  }),
  // 4025 A2: kapı şartını kapatma ve gerekçeyle geri açma.
  uc({
    yontem: 'POST', yol: '/projeler/:id/apqp/kapilar/:faz/sartlar/:sira/kapat', yetki: SART_ISLEMI, tekrarKorumali: true,
    parametre: sartParametresi, govde: sartKapatGovdesi, cevap: sartKomutuCevabi,
    isle: ({ db, kullanici, parametre, govde }) =>
      sartDurumuDegistir(db, sartKisisi(kullanici), parametre.id, parametre.faz, parametre.sira, 'kapat', govde.aciklama),
  }),
  uc({
    yontem: 'POST', yol: '/projeler/:id/apqp/kapilar/:faz/sartlar/:sira/geri-ac', yetki: SART_ISLEMI, tekrarKorumali: true,
    parametre: sartParametresi, govde: sartGeriAcGovdesi, cevap: sartKomutuCevabi,
    isle: ({ db, kullanici, parametre, govde }) =>
      sartDurumuDegistir(db, sartKisisi(kullanici), parametre.id, parametre.faz, parametre.sira, 'geri-ac', govde.gerekce),
  }),
];
