import { ISTASYON_KISI_SECEN_ISLEMLER } from '#paylasilan/islemler.ts';
import { uc } from '#cekirdek/uc.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import {
  eksikBilgiOzetiCevabi, hesapAcCevabi, hesapGovdesi, kisiSecimCevabi, kisiSecimSorgusu, kisiDuzenleGovdesi, kisiEkIslemleriCevabi, kisiIslemKisitiGovdesi, kisiGovdesi, kisiParametresi, kisiTopluKaydetCevabi, kisiTopluKaydetGovdesi, kisiSemasi, kisiZimmetleriCevabi, kisilerCevabi, parolaGovdesi, pinVerCevabi, rolGovdesi,
  pinVerGovdesi, rolIslemiGovdesi, sinirliHesapGovdesi, rolDuzenleGovdesi, rolEkleCevabi, rolEkleGovdesi, rolIslemleriCevabi, rolParametresi, rollerCevabi, surumGovdesi, tamamCevabi,
  raciCevabi, raciFaaliyetGovdesi, raciFaaliyetGuncelleGovdesi, raciFaaliyetSemasi, raciKapsamSorgusu, raciKaydetGovdesi,
} from '#paylasilan/sozlesme/kisiler.ts';
import {
  baskasinaPinVer, baskasininOturumlariniKapat, baskasininParolasiniDegistir, eksikBilgiOzeti, hesapAc, kisiAktifYap, kisiDuzenle, kisiEkIslemiDegistir, kisiIslemKisitiDegistir, kisiEkIslemleriGetir, kisiEkleGetir, kisileriGetir, kisiTopluKaydet, kisiSecimAra,
  icHesapYap, kisiPasifeAl, kisiZimmetleri, sinirliHesapYap, rolAl, rolAta, rolIslemiDegistir, rolIslemleriGetir, rolleriGetir,
  raciFaaliyetiEkle, raciFaaliyetiGuncelle, raciGetir, raciKaydet,
} from './servis.ts';
import {
  VEKALET_ISLEMLERI, vekaletEkleCevabi, vekaletEkleGovdesi, vekaletIptalGovdesi, vekaletParametresi, vekaletSecenekleriCevabi, vekaletSemasi, vekaletlerCevabi,
} from '#paylasilan/sozlesme/kisiler.ts';
import { rolAc, rolDuzenle, rolKaldir } from './ozel-rol/servis.ts';
import * as vekalet from './vekalet/servis.ts';

// Ortak kişi seçicisini çağıran modüller (karar 1321 b): kişiler, bugün kişi seçen istasyonlar (atama), mesaj ve Arkon.
// Seçiciyi alan modül (A5) işlemini buraya ekler.
const SECIM_OKUMA = { biri: ['kisiler.oku', ...ISTASYON_KISI_SECEN_ISLEMLER, 'sayfa.mesaj', 'sayfa.arkon'] } as const;

// 4421: vekalet uçları onaycıya ve satın alma yöneticisine açıktır; kim adına ve hangi satır, servis denetler.
// 4456 a: devredilebilir onayı taşıyan, satın alma yöneticisi ya da rol yöneticisi; satır görünürlüğü serviste.
const VEKALET = { biri: [...VEKALET_ISLEMLERI, 'satin-alma.ayar', 'kisiler.rol-yonet'] } as const;

const bayrakGorur = (kullanici: Kullanici): boolean => kullanici.islemler.includes('kisiler.rol-yonet');

export const uclar = [
  // 4421 (karar 4415 a): onay vekaleti. Onaycı verdiği ve aldığını, satın alma yöneticisi hepsini görür.
  uc({
    yontem: 'GET',
    yol: '/kisiler/vekaletler',
    yetki: VEKALET,
    cevap: vekaletlerCevabi,
    isle: ({ db, kullanici }) => vekalet.vekaletler(db, kullanici),
  }),
  uc({
    yontem: 'GET',
    yol: '/kisiler/vekaletler/secenekler',
    yetki: VEKALET,
    cevap: vekaletSecenekleriCevabi,
    isle: ({ db, kullanici }) => vekalet.vekaletSecenekleri(db, kullanici),
  }),
  // KIS-V4/V5/V7: onaycı kendi adına ve kendi onaylarını, rol yöneticisi herkes adına; seçilen her onay bir satır; çakışan 409.
  uc({
    yontem: 'POST',
    yol: '/kisiler/vekaletler/ekle',
    yetki: VEKALET,
    govde: vekaletEkleGovdesi,
    cevap: vekaletEkleCevabi,
    isle: ({ db, kullanici, govde }) => vekalet.vekaletEkle(db, kullanici, govde),
  }),
  // KIS-V6: silinmez; veren ya da yönetici planlı ya da etkin vekaleti iptal eder.
  uc({
    yontem: 'POST',
    yol: '/kisiler/vekaletler/:id/iptal',
    yetki: VEKALET,
    parametre: vekaletParametresi,
    govde: vekaletIptalGovdesi,
    cevap: vekaletSemasi,
    isle: ({ db, kullanici, parametre, govde }) => vekalet.vekaletIptal(db, kullanici, parametre.id, govde),
  }),
  // Ortak seçici (kart #1320).
  uc({
    yontem: 'GET',
    yol: '/kisiler/secim-ara',
    yetki: SECIM_OKUMA,
    sorgu: kisiSecimSorgusu,
    cevap: kisiSecimCevabi,
    isle: ({ db, sorgu }) => kisiSecimAra(db, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/kisiler',
    yetki: 'kisiler.oku',
    cevap: kisilerCevabi,
    isle: async ({ db, kullanici }) => ({ kisiler: await kisileriGetir(db, bayrakGorur(kullanici), kullanici.id) }),
  }),
  // Ana sayfa kartı: listeyi okuyabilen sayısını da okur.
  uc({
    yontem: 'GET',
    yol: '/kisiler/eksik-bilgi-ozeti',
    yetki: 'kisiler.oku',
    cevap: eksikBilgiOzetiCevabi,
    isle: ({ db }) => eksikBilgiOzeti(db),
  }),
  uc({
    yontem: 'GET',
    yol: '/roller',
    yetki: 'kisiler.oku',
    cevap: rollerCevabi,
    isle: async ({ db, kullanici }) => ({ roller: await rolleriGetir(db, bayrakGorur(kullanici)) }),
  }),
  uc({
    yontem: 'GET',
    yol: '/rol-islemleri',
    // Matris bütün yetkili rolü ele verir; onu yalnız rol yöneten görür (kullanıcı kararı 11.10.2026, kart #586).
    yetki: 'kisiler.rol-yonet',
    cevap: rolIslemleriCevabi,
    isle: ({ db, kullanici }) => rolIslemleriGetir(db, bayrakGorur(kullanici)),
  }),
  uc({
    yontem: 'POST',
    yol: '/kisiler',
    yetki: 'kisiler.yaz',
    govde: kisiGovdesi,
    cevap: kisiSemasi,
    // Çift tıklama ya da cevabı yitirilen yeniden gönderim ikinci kişiyi açmaz (sicil boşken kısıt tutmaz).
    tekrarKorumali: true,
    isle: ({ db, kullanici, govde }) => kisiEkleGetir(db, govde, bayrakGorur(kullanici)),
  }),
  uc({
    yontem: 'POST',
    yol: '/kisiler/toplu-kaydet',
    yetki: 'kisiler.yaz',
    govde: kisiTopluKaydetGovdesi,
    cevap: kisiTopluKaydetCevabi,
    // Aynı dosyanın ikinci gönderimi kişileri ikinci kez açmaz.
    tekrarKorumali: true,
    isle: ({ db, kullanici, govde }) => kisiTopluKaydet(db, kullanici.id, govde, bayrakGorur(kullanici)),
  }),
  uc({
    yontem: 'POST',
    yol: '/kisiler/:id/duzenle',
    yetki: 'kisiler.yaz',
    parametre: kisiParametresi,
    govde: kisiDuzenleGovdesi,
    cevap: kisiSemasi,
    isle: ({ db, kullanici, parametre, govde }) =>
      kisiDuzenle(db, kullanici.id, parametre.id, govde, bayrakGorur(kullanici), govde.surum),
  }),
  uc({
    yontem: 'GET',
    yol: '/kisiler/:id/zimmetler',
    // Yalnız pasife alabilen okur: soru onun önündedir.
    yetki: 'kisiler.yaz',
    parametre: kisiParametresi,
    cevap: kisiZimmetleriCevabi,
    isle: ({ db, parametre }) => kisiZimmetleri(db, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/kisiler/:id/pasife-al',
    yetki: 'kisiler.yaz',
    parametre: kisiParametresi,
    govde: surumGovdesi,
    cevap: kisiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => kisiPasifeAl(db, kullanici.id, parametre.id, bayrakGorur(kullanici), govde.surum),
  }),
  uc({
    yontem: 'POST',
    yol: '/kisiler/:id/aktif-yap',
    yetki: 'kisiler.yaz',
    parametre: kisiParametresi,
    govde: surumGovdesi,
    cevap: kisiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => kisiAktifYap(db, kullanici.id, parametre.id, bayrakGorur(kullanici), govde.surum),
  }),
  uc({
    yontem: 'POST',
    yol: '/kisiler/:id/hesap-ac',
    yetki: 'kisiler.rol-yonet',
    parametre: kisiParametresi,
    govde: hesapGovdesi,
    cevap: hesapAcCevabi,
    // Tekrar korumalı değildir (Risk 4245 a): koruma ilk cevabı veritabanında düz saklar, geçici PIN orada açık kalırdı.
    isle: async ({ db, kullanici, parametre, govde }) => {
      const { kisi, geciciPin } = await hesapAc(db, kullanici.id, parametre.id, govde, true, govde.surum);
      return { ...kisi, geciciPin };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/kisiler/:id/parola-degistir',
    yetki: 'kisiler.parola-degistir',
    parametre: kisiParametresi,
    govde: parolaGovdesi,
    cevap: tamamCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await baskasininParolasiniDegistir(db, kullanici.id, parametre.id, govde.yeniParola, govde.surum);
      return { tamam: true as const };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/kisiler/:id/oturumlari-kapat',
    yetki: 'kisiler.oturum-kapat',
    parametre: kisiParametresi,
    govde: surumGovdesi,
    cevap: tamamCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await baskasininOturumlariniKapat(db, kullanici.id, parametre.id, govde.surum);
      return { tamam: true as const };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/kisiler/:id/pin-ver',
    yetki: 'kisiler.parola-degistir',
    parametre: kisiParametresi,
    govde: pinVerGovdesi,
    cevap: pinVerCevabi,
    // Tekrar korumalı değildir (Risk 4245 a): koruma ilk cevabı veritabanında düz saklar, geçici PIN orada açık kalırdı.
    isle: async ({ db, kullanici, parametre, govde }) => ({ pin: await baskasinaPinVer(db, kullanici.id, parametre.id, govde.surum) }),
  }),
  uc({
    yontem: 'POST',
    yol: '/kisiler/:id/rol-ata',
    yetki: 'kisiler.rol-yonet',
    parametre: kisiParametresi,
    govde: rolGovdesi,
    cevap: kisiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => rolAta(db, kullanici.id, parametre.id, govde.rolId, govde.surum),
  }),
  uc({
    yontem: 'POST',
    yol: '/kisiler/:id/rol-al',
    yetki: 'kisiler.rol-yonet',
    parametre: kisiParametresi,
    govde: rolGovdesi,
    cevap: kisiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => rolAl(db, kullanici.id, parametre.id, govde.rolId, govde.surum),
  }),
  // Sınırlı hesap (kart 2158): aç ya da bitişini uzat; iç hesaba geri al.
  uc({
    yontem: 'POST',
    yol: '/kisiler/:id/sinirli-hesap',
    yetki: 'kisiler.rol-yonet',
    parametre: kisiParametresi,
    govde: sinirliHesapGovdesi,
    cevap: kisiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => sinirliHesapYap(db, kullanici.id, parametre.id, govde, govde.surum),
  }),
  uc({
    yontem: 'POST',
    yol: '/kisiler/:id/ic-hesap',
    yetki: 'kisiler.rol-yonet',
    parametre: kisiParametresi,
    govde: surumGovdesi,
    cevap: kisiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => icHesapYap(db, kullanici.id, parametre.id, govde.surum),
  }),
  uc({
    yontem: 'POST',
    yol: '/roller/:id/islem-degistir',
    // Uç rol yönetene açıktır; değişikliği yalnız bayraklı kişi yapabilir (kural servis katmanında, kart #684).
    yetki: 'kisiler.rol-yonet',
    parametre: rolParametresi,
    govde: rolIslemiGovdesi,
    cevap: rolIslemleriCevabi,
    isle: ({ db, kullanici, parametre, govde }) => rolIslemiDegistir(db, kullanici.id, parametre.id, govde.islem, govde.verildi),
  }),
  // KS-12 (4692): rol ekrandan açılır, düzenlenir, silinir. Uçlar rol yönetene açıktır; değişikliği yalnız bayraklı kişi yapar (servis).
  uc({
    yontem: 'POST',
    yol: '/roller',
    yetki: 'kisiler.rol-yonet',
    govde: rolEkleGovdesi,
    cevap: rolEkleCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, govde, denetimEki }) => rolAc(db, kullanici.id, govde, denetimEki),
  }),
  uc({
    yontem: 'POST',
    yol: '/roller/:id/duzenle',
    yetki: 'kisiler.rol-yonet',
    parametre: rolParametresi,
    govde: rolDuzenleGovdesi,
    cevap: rolIslemleriCevabi,
    isle: ({ db, kullanici, parametre, govde }) => rolDuzenle(db, kullanici.id, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/roller/:id/sil',
    yetki: 'kisiler.rol-yonet',
    parametre: rolParametresi,
    cevap: rolIslemleriCevabi,
    isle: ({ db, kullanici, parametre, denetimEki }) => rolKaldir(db, kullanici.id, parametre.id, denetimEki),
  }),
  // Kişiye rolünün üstüne ek işlem (kart #1233). Liste kimin neye fiilen sahip olduğunu ele verir; matris gibi yalnız rol yönetene açık.
  uc({
    yontem: 'GET',
    yol: '/kisi-ek-islemleri',
    yetki: 'kisiler.rol-yonet',
    cevap: kisiEkIslemleriCevabi,
    isle: ({ db }) => kisiEkIslemleriGetir(db),
  }),
  uc({
    yontem: 'POST',
    yol: '/kisiler/:id/ek-islem-degistir',
    // Uç rol yönetene açıktır; değişikliği yalnız bayraklı kişi yapar (KS-4, servis katmanında).
    yetki: 'kisiler.rol-yonet',
    parametre: kisiParametresi,
    govde: rolIslemiGovdesi,
    cevap: kisiEkIslemleriCevabi,
    isle: ({ db, kullanici, parametre, govde }) => kisiEkIslemiDegistir(db, kullanici.id, parametre.id, govde.islem, govde.verildi),
  }),
  // Rolden gelen işlemi tek kişiden alma (kart 3166). Ek işlemle aynı yetki: yeni işlem açılmaz.
  uc({
    yontem: 'POST',
    yol: '/kisiler/:id/islem-kisiti-degistir',
    // Uç rol yönetene açıktır; değişikliği yalnız bayraklı kişi yapar (KS-11, servis katmanında).
    yetki: 'kisiler.rol-yonet',
    parametre: kisiParametresi,
    govde: kisiIslemKisitiGovdesi,
    cevap: kisiEkIslemleriCevabi,
    isle: ({ db, kullanici, parametre, govde }) => kisiIslemKisitiDegistir(db, kullanici.id, parametre.id, govde.islem, govde.alindi),
  }),
  // Sorumluluk matrisi (RACI, 3974 b): bilgi amaçlıdır. Personeli gören okur, yalnız raci-yaz düzenler.
  uc({
    yontem: 'GET',
    yol: '/raci',
    yetki: 'kisiler.oku',
    sorgu: raciKapsamSorgusu,
    cevap: raciCevabi,
    isle: ({ db, sorgu }) => raciGetir(db, sorgu.isMerkeziId ?? null, sorgu.istasyonId ?? null),
  }),
  uc({
    yontem: 'POST',
    yol: '/raci/kaydet',
    yetki: 'kisiler.raci-yaz',
    govde: raciKaydetGovdesi,
    cevap: raciCevabi,
    isle: ({ db, kullanici, govde }) => raciKaydet(db, kullanici.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/raci/faaliyetler',
    yetki: 'kisiler.raci-yaz',
    govde: raciFaaliyetGovdesi,
    cevap: raciFaaliyetSemasi,
    isle: ({ db, govde }) => raciFaaliyetiEkle(db, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/raci/faaliyetler/:id/guncelle',
    yetki: 'kisiler.raci-yaz',
    parametre: kisiParametresi,
    govde: raciFaaliyetGuncelleGovdesi,
    cevap: raciFaaliyetSemasi,
    isle: ({ db, parametre, govde }) => raciFaaliyetiGuncelle(db, parametre.id, govde),
  }),
];
