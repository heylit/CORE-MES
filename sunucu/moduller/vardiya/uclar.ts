import { uc } from '#cekirdek/uc.ts';
import {
  calismaTakvimiCevabi, calismaTakvimiSorgusu, fazlaMesaiCevabi, fazlaMesaiGovdesi, fazlaMesaiGuncelleGovdesi, fazlaMesaiIptalGovdesi, fazlaMesaiListeCevabi, fazlaMesaiListeSorgusu,
  fazlaMesaiParametresi, gunlukMesaiCevabi, gunlukMesaiSorgusu, haftaUygulaGovdesi, kisiParametresi, kisiVardiyasiGovdesi, kisiVardiyasiTopluGovdesi, matrisGovdesi, matrisKopyalaGovdesi, matrisTopluGovdesi, planliDurusCevabi,
  planliDurusGovdesi, planliDurusGuncelleGovdesi, planliDurusKaldirCevabi, planliDurusKaldirGovdesi, planliDurusListeCevabi, planliDurusListeSorgusu, planliDurusParametresi,
  takvimCevabi, takvimGunuGovdesi, vardiyaPersoneliCevabi, tarihParametresi, vardiyaGovdesi, vardiyaGuncelleGovdesi,
  duzeltmeGeriAlGovdesi, duzeltmeGovdesi, duzeltmeListeCevabi, duzeltmeOzetiCevabi, duzeltmeOzetiGovdesi, duzeltmeParametresi, takvimSorgusu,
  ileriDegisiklikGovdesi, ileriIptalGovdesi, ileriListeCevabi, vardiyaParametresi, departmanParametresi, departmanVardiyasiGovdesi, ofisMesaisiCevabi, vardiyaGunleriGovdesi, varsayilanVardiyaGovdesi,
} from '#paylasilan/sozlesme/vardiya.ts';
import * as duzeltme from './duzeltme.ts';
import * as ileri from './ileri.ts';
import * as servis from './servis.ts';

// Okuma oturumla açıktır: takvimi plan, rota Kaynaklar ekranı ve operatör ekranı okur; kişi takvimi izin taşır ve VR-27 ile süzülür. Yazmalar `vardiya.yaz`; geçmiş tarih servis içinde
// `vardiya.gecmis-yaz` ister (uç tek işlem isteyebilir). Yazma komutları takvimin tamamını döner: ekran tek sorguyla yenilenir.
// 2452-1 a: vardiya tanımı, kapalı günler ve kişi, departman ve tesis vardiyası İK'nın da işidir; matris ve fazla mesai yalnız `vardiya.yaz`.
const TANIM = { biri: ['vardiya.yaz', 'vardiya.tanim-yaz'] } as const;

export const uclar = [
  uc({ yontem: 'GET', yol: '/vardiya-takvimi', yetki: 'oturum', sahiplik: 'yok', sorgu: takvimSorgusu, cevap: takvimCevabi, isle: ({ db, sorgu }) => servis.takvim(db, sorgu.tarih) }),
  uc({
    yontem: 'GET', yol: '/calisma-takvimi', yetki: 'oturum', sahiplik: 'kendi', sorgu: calismaTakvimiSorgusu, cevap: calismaTakvimiCevabi,
    isle: async ({ db, kullanici, sorgu }) => ({
      takvim: await servis.kaynakTakvimiOku(db, kullanici, { tur: sorgu.tur, id: sorgu.id }, { baslangic: sorgu.baslangic, bitis: sorgu.bitis }),
    }),
  }),
  // Günlük Mesai sayfası (sayfa.mesai) kişi adlarıyla günün planlı çalışmasını okur.
  uc({
    yontem: 'GET', yol: '/gunluk-mesai', yetki: { biri: ['sayfa.mesai'] }, sorgu: gunlukMesaiSorgusu, cevap: gunlukMesaiCevabi,
    isle: ({ db, sorgu }) => servis.gunlukMesai(db, sorgu.tarih),
  }),
  // Kişi adları döner: yalnız vardiya sayfasını gören ya da vardiya yazan okur.
  uc({
    yontem: 'GET', yol: '/vardiya-personeli', yetki: { biri: ['sayfa.vardiya', 'vardiya.yaz'] }, cevap: vardiyaPersoneliCevabi,
    isle: ({ db }) => servis.vardiyaPersoneli(db),
  }),
  uc({
    yontem: 'POST', yol: '/vardiyalar', yetki: TANIM, tekrarKorumali: true, govde: vardiyaGovdesi, cevap: takvimCevabi,
    isle: ({ db, kullanici, govde }) => servis.vardiyaEkle(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/vardiyalar/:id/guncelle', yetki: TANIM, parametre: vardiyaParametresi, govde: vardiyaGuncelleGovdesi, cevap: takvimCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.vardiyaGuncelle(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: '/vardiya-matrisi/degistir', yetki: 'vardiya.yaz', govde: matrisGovdesi, cevap: takvimCevabi,
    isle: ({ db, kullanici, govde }) => servis.matrisYaz(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/vardiya-matrisi/hafta-uygula', yetki: 'vardiya.yaz', govde: haftaUygulaGovdesi, cevap: takvimCevabi,
    isle: ({ db, kullanici, govde }) => servis.haftaUygula(db, kullanici, govde.kaynakIsMerkeziId),
  }),
  // Toplu komutlar (kart #1305): tek transaction, hepsi ya da hiçbiri; kapsam dışı kayıtlar 403 ayrıntısında döner.
  uc({
    yontem: 'POST', yol: '/vardiya-matrisi/toplu-yaz', yetki: 'vardiya.yaz', govde: matrisTopluGovdesi, cevap: takvimCevabi,
    isle: ({ db, kullanici, govde }) => servis.matrisTopluYaz(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/vardiya-matrisi/kopyala', yetki: 'vardiya.yaz', govde: matrisKopyalaGovdesi, cevap: takvimCevabi,
    isle: ({ db, kullanici, govde }) => servis.matrisKopyala(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/takvim-gunleri', yetki: TANIM, govde: takvimGunuGovdesi, cevap: takvimCevabi,
    isle: ({ db, kullanici, govde }) => servis.gunYaz(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/takvim-gunleri/:tarih/kaldir', yetki: TANIM, parametre: tarihParametresi, cevap: takvimCevabi,
    isle: ({ db, kullanici, parametre }) => servis.gunSil(db, kullanici, parametre.tarih),
  }),
  uc({
    yontem: 'POST', yol: '/takvim-gunleri/temizle', yetki: TANIM, cevap: takvimCevabi,
    isle: ({ db, kullanici }) => servis.tatilleriTemizle(db, kullanici),
  }),
  uc({
    yontem: 'POST', yol: '/kisi-vardiyalari/:kisiId/belirle', yetki: TANIM, parametre: kisiParametresi, govde: kisiVardiyasiGovdesi, cevap: takvimCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.kisiVardiyasiBelirle(db, kullanici, parametre.kisiId, govde),
  }),
  uc({
    yontem: 'POST', yol: '/kisi-vardiyalari/toplu-belirle', yetki: TANIM, govde: kisiVardiyasiTopluGovdesi, cevap: takvimCevabi,
    isle: ({ db, kullanici, govde }) => servis.kisiVardiyasiTopluBelirle(db, kullanici, govde),
  }),
  // 2452: ofis mesaisi. Okuma adlı olduğu için yazanlara ve İK okuruna açıktır; yazma tesis geneli (iş merkezi kısıtı olmayan kişi).
  uc({
    yontem: 'GET', yol: '/vardiya-ofis', yetki: { biri: ['vardiya.yaz', 'vardiya.tanim-yaz', 'ik.oku'] }, cevap: ofisMesaisiCevabi,
    isle: ({ db }) => servis.ofisMesaisi(db),
  }),
  uc({
    yontem: 'POST', yol: '/vardiya-gunleri/degistir', yetki: TANIM, govde: vardiyaGunleriGovdesi, cevap: takvimCevabi,
    isle: ({ db, kullanici, govde }) => servis.vardiyaGunleriBelirle(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/departman-vardiyalari/:departmanNo/belirle', yetki: TANIM, parametre: departmanParametresi, govde: departmanVardiyasiGovdesi, cevap: takvimCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.departmanVardiyasiBelirle(db, kullanici, parametre.departmanNo, govde.vardiyaId),
  }),
  uc({
    yontem: 'POST', yol: '/vardiya-varsayilani/belirle', yetki: TANIM, govde: varsayilanVardiyaGovdesi, cevap: takvimCevabi,
    isle: ({ db, kullanici, govde }) => servis.varsayilanVardiyaBelirle(db, kullanici, govde.vardiyaId),
  }),
  // VR-35 (4931): geçmiş günün düzenini düzeltme. Hedefin kendi yazma yetkisi (VR-33) ve kapsamı serviste. Gerekçe ve yazan yalnız listededir;
  // oturumla açık takvim onları taşımaz.
  uc({
    yontem: 'GET', yol: '/vardiya-duzeltmeleri', yetki: { biri: ['sayfa.vardiya', 'vardiya.yaz', 'vardiya.gecmis-yaz'] }, cevap: duzeltmeListeCevabi,
    isle: ({ db, kullanici }) => duzeltme.duzeltmeListesi(db, kullanici),
  }),
  uc({
    yontem: 'POST', yol: '/vardiya-duzeltmeleri/ozet', yetki: 'vardiya.gecmis-yaz', govde: duzeltmeOzetiGovdesi, cevap: duzeltmeOzetiCevabi,
    isle: ({ db, kullanici, govde }) => duzeltme.duzeltmeOzeti(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/vardiya-duzeltmeleri', yetki: 'vardiya.gecmis-yaz', tekrarKorumali: true, govde: duzeltmeGovdesi, cevap: duzeltmeListeCevabi,
    isle: ({ db, kullanici, govde }) => duzeltme.duzeltmeYaz(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/vardiya-duzeltmeleri/:id/geri-al', yetki: 'vardiya.gecmis-yaz', parametre: duzeltmeParametresi, govde: duzeltmeGeriAlGovdesi, cevap: duzeltmeListeCevabi,
    isle: ({ db, kullanici, parametre, govde }) => duzeltme.duzeltmeGeriAl(db, kullanici, parametre.id, govde.gerekce),
  }),
  // VR-36 (4931): ileri tarihli değişiklik. Yetki bugünkü komutlarındır; matris satırı yalnız `vardiya.yaz` ile (serviste). Yazanın adı yalnız listededir.
  uc({
    yontem: 'GET', yol: '/vardiya-ileri-degisiklikleri', yetki: { biri: ['sayfa.vardiya', 'vardiya.yaz', 'vardiya.tanim-yaz'] }, cevap: ileriListeCevabi,
    isle: ({ db, kullanici }) => ileri.ileriListesi(db, kullanici),
  }),
  uc({
    yontem: 'POST', yol: '/vardiya-ileri-degisiklikleri', yetki: TANIM, tekrarKorumali: true, govde: ileriDegisiklikGovdesi, cevap: ileriListeCevabi,
    isle: async ({ db, kullanici, govde }) => { await ileri.ileriDegisiklikYaz(db, kullanici, govde); return ileri.ileriListesi(db, kullanici); },
  }),
  uc({
    yontem: 'POST', yol: '/vardiya-ileri-degisiklikleri/iptal', yetki: TANIM, govde: ileriIptalGovdesi, cevap: ileriListeCevabi,
    isle: async ({ db, kullanici, govde }) => { await ileri.ileriDegisiklikIptal(db, kullanici, govde); return ileri.ileriListesi(db, kullanici); },
  }),
  // Planlı duruş (kart #519): okuma oturumla açık (takvim gibi); yazma `vardiya.durus-yaz`, kapsam ve kurallar serviste.
  uc({
    yontem: 'GET', yol: '/planli-duruslar', yetki: 'oturum', sahiplik: 'yok', sorgu: planliDurusListeSorgusu, cevap: planliDurusListeCevabi,
    isle: ({ db, sorgu }) => servis.planliDurusListesi(db, sorgu),
  }),
  uc({
    yontem: 'POST', yol: '/planli-duruslar', yetki: 'vardiya.durus-yaz', tekrarKorumali: true, govde: planliDurusGovdesi, cevap: planliDurusCevabi,
    isle: async ({ db, kullanici, govde }) => ({ durus: await servis.planliDurusOlustur(db, kullanici, govde) }),
  }),
  uc({
    yontem: 'POST', yol: '/planli-duruslar/:id/guncelle', yetki: 'vardiya.durus-yaz', parametre: planliDurusParametresi, govde: planliDurusGuncelleGovdesi,
    cevap: planliDurusCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({ durus: await servis.planliDurusDegistir(db, kullanici, parametre.id, govde) }),
  }),
  uc({
    yontem: 'POST', yol: '/planli-duruslar/:id/kaldir', yetki: 'vardiya.durus-yaz', parametre: planliDurusParametresi, govde: planliDurusKaldirGovdesi,
    cevap: planliDurusKaldirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await servis.planliDurusKaldir(db, kullanici, parametre.id, govde.surum);
      return { kaldirildi: true as const };
    },
  }),
  // Fazla mesai planı (kart #1324): kişi listesi döndüğü için okuma vardiya sayfasını göreninde; yazma `vardiya.yaz`, kapsam ve geçmiş serviste.
  uc({
    yontem: 'GET', yol: '/fazla-mesai', yetki: { biri: ['sayfa.vardiya', 'vardiya.yaz'] }, sorgu: fazlaMesaiListeSorgusu, cevap: fazlaMesaiListeCevabi,
    isle: async ({ db, sorgu }) => ({ fazlaMesailer: await servis.fazlaMesaiListesi(db, sorgu.baslangic, sorgu.bitis) }),
  }),
  uc({
    yontem: 'POST', yol: '/fazla-mesai', yetki: 'vardiya.yaz', tekrarKorumali: true, govde: fazlaMesaiGovdesi, cevap: fazlaMesaiCevabi,
    isle: async ({ db, kullanici, govde }) => ({ fazlaMesai: await servis.fazlaMesaiOlustur(db, kullanici, govde) }),
  }),
  uc({
    yontem: 'POST', yol: '/fazla-mesai/:id/guncelle', yetki: 'vardiya.yaz', parametre: fazlaMesaiParametresi, govde: fazlaMesaiGuncelleGovdesi, cevap: fazlaMesaiCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({ fazlaMesai: await servis.fazlaMesaiDegistir(db, kullanici, parametre.id, govde) }),
  }),
  uc({
    yontem: 'POST', yol: '/fazla-mesai/:id/iptal', yetki: 'vardiya.yaz', parametre: fazlaMesaiParametresi, govde: fazlaMesaiIptalGovdesi, cevap: fazlaMesaiCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({ fazlaMesai: await servis.fazlaMesaiIptal(db, kullanici, parametre.id, govde.surum) }),
  }),
];
