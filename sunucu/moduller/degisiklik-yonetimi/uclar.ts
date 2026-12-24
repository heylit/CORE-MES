import { uc } from '#cekirdek/uc.ts';
import { DEGISIKLIK_YONETIMI_ISLEMLERI } from '#paylasilan/islemler/degisiklik-yonetimi.ts';
import { ECN_BOLUM_ISLEMLERI, KURUL_BIRIM_ISLEMLERI } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import {
  ccbGovdesi, etkiAnaliziGovdesi, degisiklikListeCevabi, degisikliklerSorgusu, etkiOnizlemeCevabi, etkiOnizlemeSorgusu, ogeAdaylariCevabi, ecnTeyitGovdesi, emirCevabi, geriCekGovdesi, emirListeCevabi, emirlerSorgusu, faiOnayGovdesi, geriGonderGovdesi, gorevlerimCevabi, gorevlerimSorgusu, idParametresi,
  izlenebilirlikCevabi, izlenebilirlikSorgusu, kalemKaydetGovdesi, kapatGovdesi, kararGovdesi, konfigurasyonCevabi, malzemeParametresi,
  musteriOnayiGovdesi, olayListeCevabi, olaylarSorgusu, parcaAdaylariCevabi, parcaRevizyonlariCevabi, parcaAdaylariSorgusu, raporCevabi, raporSorgusu, seriListeCevabi, serilerSorgusu, siniflandirGovdesi,
  sonUrunlerCevabi, surumGovdesi, talepAcGovdesi, talepCevabi, talepListeCevabi, taleplerSorgusu, yayinlaGovdesi, yururlukKabulGovdesi, yururlukKaydiCevabi, yururlukKayitlariCevabi, yururlukKayitlariSorgusu,
} from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import {
  ccbKarari, degisiklikler, etkiOnizleme, ogeAdaylari, ecnTeyit, emirAc, emirCevabi as emirOku, emirleriListele, etkiAnalizi, faiOnayla, geriCek, geriGonder, gorevlerim, izlenebilirlik, kalemKaydet, kapat,
  ilkKilit, kararVer, konfigurasyon, musteriOnayi, olaylar, parcaAdaylari, parcaRevizyonlari, raporlar, seriler, siniflandir, sonUrunler, talepAc, talepCevabi as talepOku,
  talepleriListele, taslakAc, topluKarar, yayinaGonder, yayinla,
} from './servis.ts';
import { yururlukImzasi, yururlukKabulu, yururlukKaydi, yururlukKayitlari } from './yururluk/servis.ts';

// Okuma modülün işlemlerinden biriyle açılır (S0 uç listesi; yalnız görecek role degisiklik-yonetimi.oku); her adım kendi işlemini ister (1122 a).
const [ilk, ...diger] = DEGISIKLIK_YONETIMI_ISLEMLERI;
const OKUMA = { biri: [ilk, ...diger] } as const;
const KOK = '/degisiklik-yonetimi';
// ECN teyidi (3832): uca bölüm işlemlerinden biri yeter; gövdedeki bölümün işlemini servis ayrıca ister.
const ECN_TEYIDI = { biri: [ECN_BOLUM_ISLEMLERI.uretim, ECN_BOLUM_ISLEMLERI.kalite, ECN_BOLUM_ISLEMLERI.takimhane, ECN_BOLUM_ISLEMLERI.satin_alma, ECN_BOLUM_ISLEMLERI.depo] } as const;
// Kurul imzası (4952): uca birim işlemlerinden biri yeter; gövdedeki birimin yetkilisi olmayı servis ister.
const KURUL_IMZASI = { biri: [KURUL_BIRIM_ISLEMLERI.kalite, KURUL_BIRIM_ISLEMLERI.planlama, KURUL_BIRIM_ISLEMLERI.uretim, KURUL_BIRIM_ISLEMLERI.tasarim, 'degisiklik-yonetimi.ccb-karar'] } as const;

export const uclar = [
  uc({
    // Ekip kapsamı aynı okuma yetkisiyle: kayıtlar talep ve emir listelerinde zaten okunur; kişi adı ve atama yok.
    yontem: 'GET', yol: `${KOK}/gorevlerim`, yetki: OKUMA, sorgu: gorevlerimSorgusu, cevap: gorevlerimCevabi,
    isle: ({ db, kullanici, sorgu }) => gorevlerim(db, kullanici, sorgu.kapsam),
  }),
  uc({
    yontem: 'GET', yol: `${KOK}/talepler`, yetki: OKUMA, sorgu: taleplerSorgusu, cevap: talepListeCevabi,
    isle: ({ db, sorgu }) => talepleriListele(db, sorgu),
  }),
  uc({
    yontem: 'GET', yol: `${KOK}/talepler/:id`, yetki: OKUMA, parametre: idParametresi, cevap: talepCevabi,
    isle: ({ db, kullanici, parametre }) => talepOku(db, parametre.id, kullanici),
  }),
  uc({
    yontem: 'GET', yol: `${KOK}/yururluk-kayitlari`, yetki: OKUMA, sorgu: yururlukKayitlariSorgusu, cevap: yururlukKayitlariCevabi,
    isle: ({ db, sorgu }) => yururlukKayitlari(db, sorgu),
  }),
  uc({
    yontem: 'GET', yol: `${KOK}/yururluk-kayitlari/:id`, yetki: OKUMA, parametre: idParametresi, cevap: yururlukKaydiCevabi,
    isle: ({ db, kullanici, parametre }) => yururlukKaydi(db, kullanici, parametre.id),
  }),
  uc({
    yontem: 'POST', yol: `${KOK}/yururluk-kayitlari/:id/imza`, yetki: KURUL_IMZASI, parametre: idParametresi, govde: ccbGovdesi, cevap: yururlukKaydiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => yururlukImzasi(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: `${KOK}/yururluk-kayitlari/:id/kabul`, yetki: 'degisiklik-yonetimi.yayinla', parametre: idParametresi, govde: yururlukKabulGovdesi, cevap: yururlukKaydiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => yururlukKabulu(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'GET', yol: `${KOK}/parca-adaylari`, yetki: 'degisiklik-yonetimi.talep-ac', sorgu: parcaAdaylariSorgusu, cevap: parcaAdaylariCevabi,
    isle: ({ db, sorgu }) => parcaAdaylari(db, sorgu.ara),
  }),
  uc({
    // Sürümsüz yeni kayıt açar: yinelenen istek ikinci talep açmasın.
    yontem: 'POST', yol: `${KOK}/talepler/ac`, yetki: 'degisiklik-yonetimi.talep-ac', tekrarKorumali: true, govde: talepAcGovdesi, cevap: talepCevabi,
    isle: ({ db, kullanici, govde }) => talepAc(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: `${KOK}/talepler/:id/siniflandir`, yetki: 'degisiklik-yonetimi.siniflandir', parametre: idParametresi, govde: siniflandirGovdesi,
    cevap: talepCevabi, isle: ({ db, kullanici, parametre, govde }) => siniflandir(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: `${KOK}/talepler/:id/etki-analizi`, yetki: 'degisiklik-yonetimi.siniflandir', parametre: idParametresi, govde: etkiAnaliziGovdesi,
    cevap: talepCevabi, isle: ({ db, kullanici, parametre, govde }) => etkiAnalizi(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: `${KOK}/talepler/:id/ccb`, yetki: KURUL_IMZASI, parametre: idParametresi, govde: ccbGovdesi,
    cevap: talepCevabi, isle: ({ db, kullanici, parametre, govde }) => ccbKarari(db, kullanici, parametre.id, govde),
  }),
  // DY-26: yeni işlem yok; talep açma işlemi ve servis "yalnız açan" kuralı.
  uc({
    yontem: 'POST', yol: `${KOK}/talepler/:id/geri-cek`, yetki: 'degisiklik-yonetimi.talep-ac', parametre: idParametresi, govde: geriCekGovdesi,
    cevap: talepCevabi, isle: ({ db, kullanici, parametre, govde }) => geriCek(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: `${KOK}/talepler/:id/musteri-onayi`, yetki: 'degisiklik-yonetimi.musteri-onayi', parametre: idParametresi,
    govde: musteriOnayiGovdesi, cevap: talepCevabi, isle: ({ db, kullanici, parametre, govde }) => musteriOnayi(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: `${KOK}/talepler/:id/emir-ac`, yetki: 'degisiklik-yonetimi.emir-ac', parametre: idParametresi, govde: surumGovdesi,
    cevap: emirCevabi, isle: ({ db, kullanici, parametre, govde }) => emirAc(db, kullanici, parametre.id, govde.surum),
  }),
  uc({
    yontem: 'GET', yol: `${KOK}/emirler`, yetki: OKUMA, sorgu: emirlerSorgusu, cevap: emirListeCevabi,
    isle: ({ db, sorgu }) => emirleriListele(db, sorgu),
  }),
  uc({
    yontem: 'GET', yol: `${KOK}/emirler/:id`, yetki: OKUMA, parametre: idParametresi, cevap: emirCevabi,
    isle: ({ db, kullanici, parametre }) => emirOku(db, parametre.id, kullanici),
  }),
  uc({
    yontem: 'POST', yol: `${KOK}/emirler/:id/taslak-ac`, yetki: 'degisiklik-yonetimi.revizyon-hazirla', parametre: idParametresi, govde: surumGovdesi,
    cevap: emirCevabi, isle: ({ db, kullanici, parametre, govde }) => taslakAc(db, kullanici, parametre.id, govde.surum),
  }),
  uc({
    yontem: 'POST', yol: `${KOK}/emirler/:id/kalem-kaydet`, yetki: 'degisiklik-yonetimi.revizyon-hazirla', parametre: idParametresi,
    govde: kalemKaydetGovdesi, cevap: emirCevabi, isle: ({ db, kullanici, parametre, govde }) => kalemKaydet(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: `${KOK}/emirler/:id/yayina-gonder`, yetki: 'degisiklik-yonetimi.revizyon-hazirla', parametre: idParametresi, govde: surumGovdesi,
    cevap: emirCevabi, isle: ({ db, kullanici, parametre, govde }) => yayinaGonder(db, kullanici, parametre.id, govde.surum),
  }),
  uc({
    // S0 varsayım 2: yayın onayından geri gönderme yayınlayanındır.
    yontem: 'POST', yol: `${KOK}/emirler/:id/geri-gonder`, yetki: 'degisiklik-yonetimi.yayinla', parametre: idParametresi, govde: geriGonderGovdesi,
    cevap: emirCevabi, isle: ({ db, kullanici, parametre, govde }) => geriGonder(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: `${KOK}/emirler/:id/yayinla`, yetki: 'degisiklik-yonetimi.yayinla', parametre: idParametresi, govde: yayinlaGovdesi,
    cevap: emirCevabi, isle: ({ db, kullanici, parametre, govde }) => yayinla(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: `${KOK}/emirler/:id/karar`, yetki: 'degisiklik-yonetimi.karar-ver', parametre: idParametresi, govde: kararGovdesi,
    cevap: emirCevabi, isle: ({ db, kullanici, parametre, govde }) => kararVer(db, kullanici, parametre.id, govde, 'degisiklik-yonetimi.karar-ver'),
  }),
  uc({
    yontem: 'POST', yol: `${KOK}/emirler/:id/toplu-karar`, yetki: 'degisiklik-yonetimi.karar-ver', parametre: idParametresi, govde: surumGovdesi,
    cevap: emirCevabi, isle: ({ db, kullanici, parametre, govde }) => topluKarar(db, kullanici, parametre.id, govde.surum),
  }),
  uc({
    yontem: 'POST', yol: `${KOK}/emirler/:id/mrb-karar`, yetki: 'degisiklik-yonetimi.mrb-karar', parametre: idParametresi, govde: kararGovdesi,
    cevap: emirCevabi, isle: ({ db, kullanici, parametre, govde }) => kararVer(db, kullanici, parametre.id, govde, 'degisiklik-yonetimi.mrb-karar'),
  }),
  uc({
    yontem: 'POST', yol: `${KOK}/emirler/:id/fai-onayla`, yetki: 'degisiklik-yonetimi.fai-onayla', parametre: idParametresi, govde: faiOnayGovdesi,
    cevap: emirCevabi, isle: ({ db, kullanici, parametre, govde }) => faiOnayla(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: `${KOK}/emirler/:id/kapat`, yetki: 'degisiklik-yonetimi.kapat', parametre: idParametresi, govde: kapatGovdesi,
    cevap: emirCevabi, isle: ({ db, kullanici, parametre, govde }) => kapat(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: `${KOK}/emirler/:id/ecn-teyit`, yetki: ECN_TEYIDI, parametre: idParametresi, govde: ecnTeyitGovdesi,
    cevap: emirCevabi, isle: ({ db, kullanici, parametre, govde }) => ecnTeyit(db, kullanici, parametre.id, govde),
  }),
  // 3908: talep, emir ve ECN tek listede; "benim" süzgeci oturumdaki kişinin işlemleriyle.
  uc({
    yontem: 'GET', yol: `${KOK}/degisiklikler`, yetki: OKUMA, sorgu: degisikliklerSorgusu, cevap: degisiklikListeCevabi,
    isle: ({ db, kullanici, sorgu }) => degisiklikler(db, kullanici, sorgu),
  }),
  uc({
    yontem: 'GET', yol: `${KOK}/etki-onizleme`, yetki: OKUMA, sorgu: etkiOnizlemeSorgusu, cevap: etkiOnizlemeCevabi,
    isle: ({ db, sorgu }) => etkiOnizleme(db, sorgu.malzeme),
  }),
  // Seçici yalnız revizyonu hazırlayan içindir; adaylar sahibi modüllerin kayıtlarıdır, yetkiyi bu işlem verir.
  uc({
    yontem: 'GET', yol: `${KOK}/oge-adaylari/:malzemeId`, yetki: 'degisiklik-yonetimi.revizyon-hazirla', parametre: malzemeParametresi, cevap: ogeAdaylariCevabi,
    isle: ({ db, parametre }) => ogeAdaylari(db, parametre.malzemeId),
  }),
  uc({ yontem: 'GET', yol: `${KOK}/son-urunler`, yetki: OKUMA, cevap: sonUrunlerCevabi, isle: ({ db }) => sonUrunler(db) }),
  uc({
    yontem: 'GET', yol: `${KOK}/parca-revizyonlari/:malzemeId`, yetki: OKUMA, parametre: malzemeParametresi, cevap: parcaRevizyonlariCevabi,
    isle: ({ db, parametre }) => parcaRevizyonlari(db, parametre.malzemeId),
  }),
  // 3998 b: ECO'suz ilk kilit ayrı işlemdir; gövde yok, ikinci istek konfigürasyon var diye 409 alır.
  uc({
    yontem: 'POST', yol: `${KOK}/parca-revizyonlari/:malzemeId/ilk-kilit`, yetki: 'degisiklik-yonetimi.konfigurasyon-kilitle', parametre: malzemeParametresi,
    cevap: parcaRevizyonlariCevabi, isle: ({ db, kullanici, parametre }) => ilkKilit(db, kullanici, parametre.malzemeId),
  }),
  uc({
    yontem: 'GET', yol: `${KOK}/konfigurasyon/:malzemeId`, yetki: OKUMA, parametre: malzemeParametresi, cevap: konfigurasyonCevabi,
    isle: ({ db, parametre }) => konfigurasyon(db, parametre.malzemeId),
  }),
  uc({
    yontem: 'GET', yol: `${KOK}/seriler`, yetki: OKUMA, sorgu: serilerSorgusu, cevap: seriListeCevabi, isle: ({ sorgu }) => seriler(sorgu),
  }),
  uc({
    yontem: 'GET', yol: `${KOK}/izlenebilirlik`, yetki: OKUMA, sorgu: izlenebilirlikSorgusu, cevap: izlenebilirlikCevabi,
    isle: ({ db, sorgu }) => izlenebilirlik(db, sorgu),
  }),
  uc({ yontem: 'GET', yol: `${KOK}/raporlar`, yetki: OKUMA, sorgu: raporSorgusu, cevap: raporCevabi, isle: ({ db, sorgu }) => raporlar(db, sorgu) }),
  uc({ yontem: 'GET', yol: `${KOK}/olaylar`, yetki: OKUMA, sorgu: olaylarSorgusu, cevap: olayListeCevabi, isle: ({ db, sorgu }) => olaylar(db, sorgu) }),
];
