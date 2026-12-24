import { uc } from '#cekirdek/uc.ts';
import { tezgahAyrintisiCevabi, tezgahBaglantisiDurumCevabi, tezgahParametresi, tezgahTakimTablosuCevabi, tezgahTuruCevabi, tezgahTuruGovdesi } from '#paylasilan/sozlesme/tezgah-baglantisi.ts';
import {
  denemeSorgusu, makineKoduParametresi, makineSeridiCevabi, terminalDurdurGovdesi, terminalDurumCevabi, terminalFireGovdesi, terminalKomutCevabi, terminalSayimOnayGovdesi, terminalYenidenDeneCevabi, tezgahAlanSecimiGovdesi, tezgahAlarmKaynagiGovdesi, tezgahDurusCevabi, tezgahEslemeCevabi, tezgahEslemeGovdesi, tezgahGecisCevabi, tezgahOeeCevabi, tezgahSayimCevabi, tezgahSayimYazimiCevabi,
} from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { ortamIstemcisi } from './baglanti.ts';
import * as deneme from './deneme-servis.ts';
import { lsv2Bellegi, turBellegi } from './isler.ts';
import { kipOku } from './sayim-yazimi.ts';
import * as servis from './servis.ts';
import { makineSeridi } from './serit.ts';
import { terminalDurumu, terminalKomutu, yenidenDene } from './terminal-komut.ts';

// Deneme ekranı okunan değerleri gösterir; yazmalar tezgâh türü seçimi, eşleme ve örnek terminal komutlarıdır. Sayfa işlemi hiçbir role verilmez (yalnız yönetici).
export const uclar = [
  uc({
    yontem: 'GET',
    yol: '/tezgah-baglantisi/durum',
    yetki: { biri: ['sayfa.tezgah-baglantisi'] },
    cevap: tezgahBaglantisiDurumCevabi,
    isle: ({ db }) => servis.durum(db, ortamIstemcisi, turBellegi, new Date(), { bellek: lsv2Bellegi }),
  }),
  uc({
    yontem: 'GET',
    yol: '/tezgah-baglantisi/tezgahlar/:cihazAdi',
    yetki: { biri: ['sayfa.tezgah-baglantisi'] },
    parametre: tezgahParametresi,
    cevap: tezgahAyrintisiCevabi,
    isle: ({ db, parametre }) => servis.ayrinti(db, parametre.cihazAdi, new Date(), turBellegi),
  }),
  uc({
    yontem: 'GET',
    yol: '/tezgah-baglantisi/tezgahlar/:cihazAdi/takim-tablosu',
    yetki: { biri: ['sayfa.tezgah-baglantisi'] },
    parametre: tezgahParametresi,
    cevap: tezgahTakimTablosuCevabi,
    isle: ({ db, parametre }) => servis.takimTablosu(db, parametre.cihazAdi),
  }),
  uc({
    yontem: 'POST',
    yol: '/tezgah-baglantisi/tezgahlar/:cihazAdi/tur',
    yetki: { biri: ['sayfa.tezgah-baglantisi'] },
    parametre: tezgahParametresi,
    govde: tezgahTuruGovdesi,
    cevap: tezgahTuruCevabi,
    isle: ({ db, parametre, govde }) => servis.turAta(db, parametre.cihazAdi, govde.tur),
  }),
  // Deneme sayfası (kart 3811): eşleme ve makine başına deneme ayarları; yalnız bu modülün tablosuna yazar.
  uc({
    yontem: 'GET',
    yol: '/tezgah-baglantisi/deneme/sayim-yazimi',
    yetki: { biri: ['sayfa.tezgah-baglantisi'] },
    cevap: tezgahSayimYazimiCevabi,
    isle: async ({ db }) => ({ kip: await kipOku(db) }),
  }),
  uc({
    yontem: 'GET',
    yol: '/tezgah-baglantisi/deneme/esleme',
    yetki: { biri: ['sayfa.tezgah-baglantisi'] },
    cevap: tezgahEslemeCevabi,
    isle: ({ db }) => deneme.esleme(db),
  }),
  uc({
    yontem: 'POST',
    yol: '/tezgah-baglantisi/deneme/esleme/:cihazAdi/kaydet',
    yetki: { biri: ['sayfa.tezgah-baglantisi'] },
    parametre: tezgahParametresi,
    govde: tezgahEslemeGovdesi,
    cevap: tezgahEslemeCevabi,
    isle: ({ db, kullanici, parametre, govde }) => deneme.eslemeKaydet(db, kullanici, parametre.cihazAdi, govde),
  }),
  // 4624 bölüm 2: beş değerin okunacağı öğe (null otomatik); yalnız bu modülün eşleme tablosuna yazar, yetki eşlemeyle aynı.
  uc({
    yontem: 'POST',
    yol: '/tezgah-baglantisi/deneme/esleme/:cihazAdi/alanlar',
    yetki: { biri: ['sayfa.tezgah-baglantisi'] },
    parametre: tezgahParametresi,
    govde: tezgahAlanSecimiGovdesi,
    cevap: tezgahEslemeCevabi,
    isle: ({ db, kullanici, parametre, govde }) => deneme.alanSecimiKaydet(db, kullanici, parametre.cihazAdi, govde.secimler),
  }),
  // Alarmı okunamayan tezgâhta geçişte alarmın alınacağı kaynak (4128); yalnız bu modülün eşleme tablosuna yazar.
  uc({
    yontem: 'POST',
    yol: '/tezgah-baglantisi/deneme/esleme/:cihazAdi/alarm-kaynagi',
    yetki: { biri: ['sayfa.tezgah-baglantisi'] },
    parametre: tezgahParametresi,
    govde: tezgahAlarmKaynagiGovdesi,
    cevap: tezgahEslemeCevabi,
    isle: ({ db, kullanici, parametre, govde }) => deneme.alarmKaynagiKaydet(db, kullanici, parametre.cihazAdi, govde.alarmKaynagi),
  }),
  // Gölge hesaplar: yalnız okur, hiçbir tabloya yazmaz.
  uc({
    yontem: 'GET',
    yol: '/tezgah-baglantisi/deneme/sayim',
    yetki: { biri: ['sayfa.tezgah-baglantisi'] },
    sorgu: denemeSorgusu,
    cevap: tezgahSayimCevabi,
    isle: ({ db, sorgu }) => deneme.sayim(db, sorgu.pencere),
  }),
  uc({
    yontem: 'GET',
    yol: '/tezgah-baglantisi/deneme/durus',
    yetki: { biri: ['sayfa.tezgah-baglantisi'] },
    sorgu: denemeSorgusu,
    cevap: tezgahDurusCevabi,
    isle: ({ db, sorgu }) => deneme.durus(db, sorgu.pencere),
  }),
  uc({
    yontem: 'GET',
    yol: '/tezgah-baglantisi/deneme/oee',
    yetki: { biri: ['sayfa.tezgah-baglantisi'] },
    sorgu: denemeSorgusu,
    cevap: tezgahOeeCevabi,
    isle: ({ db, kullanici, sorgu }) => deneme.oee(db, kullanici, sorgu.pencere),
  }),
  uc({
    yontem: 'GET',
    yol: '/tezgah-baglantisi/deneme/gecis',
    yetki: { biri: ['sayfa.tezgah-baglantisi'] },
    // Pencere her zaman son 7 gündür; ekranın gönderdiği pencere yok sayılır.
    sorgu: denemeSorgusu,
    cevap: tezgahGecisCevabi,
    isle: ({ db }) => deneme.gecis(db),
  }),
  // 4400: makine başına "OEE'yi tezgâhtan al" geçişi; yalnız bu modülün geçiş tablosuna yazar. Gövde yok: an sunucunundur.
  uc({
    yontem: 'POST',
    yol: '/tezgah-baglantisi/deneme/gecis/:cihazAdi/oee-ac',
    yetki: { biri: ['sayfa.tezgah-baglantisi'] },
    parametre: tezgahParametresi,
    cevap: tezgahGecisCevabi,
    isle: ({ db, kullanici, parametre }) => deneme.oeeGecisiAc(db, kullanici, parametre.cihazAdi),
  }),
  uc({
    yontem: 'POST',
    yol: '/tezgah-baglantisi/deneme/gecis/:cihazAdi/oee-kapat',
    yetki: { biri: ['sayfa.tezgah-baglantisi'] },
    parametre: tezgahParametresi,
    cevap: tezgahGecisCevabi,
    isle: ({ db, kullanici, parametre }) => deneme.oeeGecisiKapat(db, kullanici, parametre.cihazAdi),
  }),
  // 4399: Üretim Terminali tezgâh şeridi; terminalin yetkisiyle yalnız okur (yeni işlem yok).
  uc({
    yontem: 'GET',
    yol: '/tezgah-baglantisi/makine-seridi/:makineKodu',
    yetki: { biri: ['sayfa.tezgah-baglantisi', 'terminal.uret'] },
    parametre: makineKoduParametresi,
    cevap: makineSeridiCevabi,
    isle: ({ db, parametre }) => makineSeridi(db, parametre.makineKodu),
  }),
  // Örnek makine terminali (4289): üretim emrine Üretim Terminali'nin yetkisiyle yazar (yeni işlem yok); tezgâha hiçbir şey gönderilmez.
  uc({
    yontem: 'GET',
    yol: '/tezgah-baglantisi/terminal/:cihazAdi',
    yetki: { biri: ['sayfa.tezgah-baglantisi', 'terminal.uret'] },
    parametre: tezgahParametresi,
    cevap: terminalDurumCevabi,
    isle: ({ db, parametre }) => terminalDurumu(db, parametre.cihazAdi),
  }),
  uc({
    yontem: 'POST',
    yol: '/tezgah-baglantisi/terminal/:cihazAdi/sayim-onayla',
    tekrarKorumali: true,
    yetki: 'terminal.uret',
    parametre: tezgahParametresi,
    govde: terminalSayimOnayGovdesi,
    cevap: terminalKomutCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => terminalKomutu(db, kullanici, parametre.cihazAdi, 'sayim-onayla', govde, denetimEki),
  }),
  uc({
    yontem: 'POST',
    yol: '/tezgah-baglantisi/terminal/:cihazAdi/fire',
    tekrarKorumali: true,
    yetki: 'terminal.uret',
    parametre: tezgahParametresi,
    govde: terminalFireGovdesi,
    cevap: terminalKomutCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => terminalKomutu(db, kullanici, parametre.cihazAdi, 'fire', govde, denetimEki),
  }),
  uc({
    yontem: 'POST',
    yol: '/tezgah-baglantisi/terminal/:cihazAdi/durdur',
    tekrarKorumali: true,
    yetki: 'terminal.uret',
    parametre: tezgahParametresi,
    govde: terminalDurdurGovdesi,
    cevap: terminalKomutCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => terminalKomutu(db, kullanici, parametre.cihazAdi, 'durdur', govde, denetimEki),
  }),
  uc({
    yontem: 'POST',
    yol: '/tezgah-baglantisi/terminal/:cihazAdi/devam',
    tekrarKorumali: true,
    yetki: 'terminal.uret',
    parametre: tezgahParametresi,
    cevap: terminalKomutCevabi,
    isle: ({ db, kullanici, parametre, denetimEki }) => terminalKomutu(db, kullanici, parametre.cihazAdi, 'devam', null, denetimEki),
  }),
  uc({
    yontem: 'POST',
    yol: '/tezgah-baglantisi/terminal/:cihazAdi/bitir',
    tekrarKorumali: true,
    yetki: 'terminal.uret',
    parametre: tezgahParametresi,
    cevap: terminalKomutCevabi,
    isle: ({ db, kullanici, parametre, denetimEki }) => terminalKomutu(db, kullanici, parametre.cihazAdi, 'bitir', null, denetimEki),
  }),
  // 4289 D3: Doğrudan kipte bekleyen makinenin yazımı hemen yeniden denenir (deneme beklemesi sıfırlanır).
  uc({
    yontem: 'POST',
    yol: '/tezgah-baglantisi/terminal/:cihazAdi/yeniden-dene',
    tekrarKorumali: true,
    yetki: 'terminal.uret',
    parametre: tezgahParametresi,
    cevap: terminalYenidenDeneCevabi,
    isle: ({ db, parametre }) => yenidenDene(db, parametre.cihazAdi),
  }),
];
