import { ikiliCevapYaDaBos, uc } from '#cekirdek/uc.ts';
import {
  benCevabi, emirSecCevabi, emirSecGovdesi, emirlerCevabi, hazirlikCevabi, hazirlikOnayGovdesi, kayitlarCevabi, kurulumTamamCevabi,
  kurulumTamamGovdesi, silCevabi, silGovdesi, stokDusCevabi, stokDusGovdesi, stokKartiBaglaCevabi, stokKartiBaglaGovdesi, stokKartlariCevabi,
  stokKartlariSorgusu, takimOlaylariCevabi, takimOlaylariGovdesi, tezgahAyarCevabi, tezgahAyarGovdesi, tezgahlarCevabi, tezgahParametresi, yazCevabi,
  yazGovdesi, modelBaglaCevabi, modelBaglaGovdesi, modellerCevabi, modelParametresi, modelSecenekleriCevabi, modelSecenekleriSorgusu,
  hamAnaliziCevabi, kayitGecmisiCevabi, kayitGecmisiSorgusu,
} from '#paylasilan/sozlesme/cnc-kurulum.ts';
import {
  ben, emirSec, emirler, hazirlik, hazirlikOnayla, kayitlar, kurulumTamam, sil, stokDus, stokKartiBagla, stokKartlari, takimOlaylari, tezgahAyarYaz,
  tezgahlar, yaz, modelBagla, modelDosyasi, modeller, modelSecenekleri, hamAnalizi, kayitGecmisi,
} from './servis.ts';

// Çerçevedeki prototipin yerel deposu bu uçlara gelir (istemci/src/moduller/cnc-kurulum/kopru.ts). Her yazma uçtan geçer:
// yetki ve denetim kaydı uç katmanındadır.
const OKUMA = { biri: ['sayfa.cnc-kurulum', 'cnc-kurulum.oku', 'cnc-kurulum.yaz', 'cnc-kurulum.hazirlik-onayla'] } as const;

export const uclar = [
  uc({
    yontem: 'GET',
    yol: '/cnc-kurulum/ben',
    yetki: OKUMA,
    cevap: benCevabi,
    isle: ({ kullanici }) => ben(kullanici),
  }),
  uc({
    yontem: 'GET',
    yol: '/cnc-kurulum/kayitlar',
    yetki: OKUMA,
    cevap: kayitlarCevabi,
    isle: ({ db, kullanici }) => kayitlar(db, kullanici),
  }),
  uc({
    yontem: 'GET',
    yol: '/cnc-kurulum/emirler',
    yetki: OKUMA,
    cevap: emirlerCevabi,
    isle: ({ db, kullanici }) => emirler(db, kullanici),
  }),
  uc({
    yontem: 'POST',
    yol: '/cnc-kurulum/kayitlar/yaz',
    yetki: 'cnc-kurulum.yaz',
    // Prototip her değişiklikte bütün durumunu (son NC programı dahil, yüzlerce KB) yazar: gövde deftere girmez, anahtar ve
    // beklenen sürüm girer (kullanıcı kararı, 12.10.2026).
    denetim: 'govdesiz',
    denetimOzeti: (g) => ({ anahtar: g.anahtar, bicim: g.bicim, beklenenSurum: g.beklenenSurum }),
    govde: yazGovdesi,
    cevap: yazCevabi,
    isle: ({ db, kullanici, govde }) => yaz(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/cnc-kurulum/hazirlik/onayla',
    // Hazırlık onayı yalnız bu iki uçtan yazılır (kart #1583): köprü yalnız onay alanlarını gönderir; gövde küçüktür, deftere
    // tam girer. Yazma işlemi olmayan onaylayıcı buradan onaylar.
    yetki: 'cnc-kurulum.hazirlik-onayla',
    govde: hazirlikOnayGovdesi,
    cevap: yazCevabi,
    isle: ({ db, kullanici, govde }) => hazirlikOnayla(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/cnc-kurulum/hazirlik/yazar-onayla',
    // Yazma işlemi olan kişi önceden genel uçtan onaylayabiliyordu; onay hakkı aynı kalır, yolu buraya taşınır. Yazma ucu
    // tek işlem alır: aynı işleyici ikinci uçla yazma işlemine açılır.
    yetki: 'cnc-kurulum.yaz',
    govde: hazirlikOnayGovdesi,
    cevap: yazCevabi,
    isle: ({ db, kullanici, govde }) => hazirlikOnayla(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/cnc-kurulum/emir-sec',
    // Kurulum üretim emri başınadır: emir değişince kurulum emre saklanır, yeni emrinki açılır. Gövde küçüktür, deftere tam girer.
    yetki: 'cnc-kurulum.yaz',
    govde: emirSecGovdesi,
    cevap: emirSecCevabi,
    isle: ({ db, kullanici, govde }) => emirSec(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/cnc-kurulum/kurulum-tamam',
    yetki: 'cnc-kurulum.yaz',
    govde: kurulumTamamGovdesi,
    cevap: kurulumTamamCevabi,
    isle: ({ db, kullanici, govde }) => kurulumTamam(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/cnc-kurulum/takimlar/olaylar',
    // Takım değişimi ve kullanım düzeltmesi ayrı işlemdir (300 a): operatör kurulum kaydını yazmadan ömrü sıfırlar. Gövde
    // küçüktür, deftere tam girer. Düzeltme farktır: yinelenen istek ikinci kez yazılmaz. Depodan düşmesi istenen değişim 1 takım
    // (5316) ya da setteki uç kadar (5333) düşer; stok-dus işlemi istemez: kalem ve adet istekten değil deftere giren değişimden gelir.
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    yetki: 'cnc-kurulum.takim-degistir',
    govde: takimOlaylariGovdesi,
    cevap: takimOlaylariCevabi,
    isle: ({ db, kullanici, govde }) => takimOlaylari(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/cnc-kurulum/takimlar/stok-dus',
    // 164 b: stok kartına bağlı kalemin prototipte azalan adedi stoktan düşer; yinelenen istek ikinci kez düşmez.
    tekrarKorumali: true,
    yetki: 'cnc-kurulum.stok-dus',
    govde: stokDusGovdesi,
    cevap: stokDusCevabi,
    isle: ({ db, kullanici, govde }) => stokDus(db, kullanici, govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/cnc-kurulum/takimlar/stok-kartlari',
    // CNC-7 a: CNC kaydını yazan ve kartı yazan kişi (malzemeler.yaz serviste denetlenir); yalnız kart yazan CNC'ye giremez.
    yetki: 'cnc-kurulum.yaz',
    sorgu: stokKartlariSorgusu,
    cevap: stokKartlariCevabi,
    isle: ({ db, kullanici, sorgu }) => stokKartlari(db, kullanici, sorgu),
  }),
  uc({
    yontem: 'POST',
    yol: '/cnc-kurulum/takimlar/stok-karti',
    // 163 b: kalemin stok kartı bağı kart verisidir; kartı yazan kurar. CNC-7 a: o kişi CNC kaydını da yazar (malzemeler.yaz serviste).
    yetki: 'cnc-kurulum.yaz',
    govde: stokKartiBaglaGovdesi,
    cevap: stokKartiBaglaCevabi,
    isle: ({ db, kullanici, govde }) => stokKartiBagla(db, kullanici, govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/cnc-kurulum/hazirlik',
    yetki: OKUMA,
    cevap: hazirlikCevabi,
    isle: ({ db, kullanici }) => hazirlik(db, kullanici),
  }),
  uc({
    yontem: 'POST',
    yol: '/cnc-kurulum/kayitlar/sil',
    yetki: 'cnc-kurulum.yaz',
    govde: silGovdesi,
    cevap: silCevabi,
    isle: ({ db, kullanici, govde }) => sil(db, kullanici, govde.anahtar, govde.beklenenSurum),
  }),
  uc({
    yontem: 'GET',
    yol: '/cnc-kurulum/tezgahlar',
    yetki: OKUMA,
    cevap: tezgahlarCevabi,
    isle: ({ db }) => tezgahlar(db),
  }),
  uc({
    yontem: 'POST',
    yol: '/cnc-kurulum/tezgahlar/:makineId/ayar',
    // 1136 a: tezgâh ayarını bugün Tanımlar'da yazan roller yazar; yeni işlem yok. Gövde küçüktür, deftere tam girer.
    yetki: 'cnc-kurulum.yaz',
    parametre: tezgahParametresi,
    govde: tezgahAyarGovdesi,
    cevap: tezgahAyarCevabi,
    isle: ({ db, kullanici, parametre, govde }) => tezgahAyarYaz(db, kullanici, parametre.makineId, govde),
  }),
  // 3B modeller (1212 a): dosya Çizim Merkezi'ndedir; liste ve dosya sayfayı okuyana, seçici ve bağ komutu yazana açıktır.
  uc({
    yontem: 'GET',
    yol: '/cnc-kurulum/modeller',
    yetki: OKUMA,
    cevap: modellerCevabi,
    isle: ({ db }) => modeller(db),
  }),
  uc({
    yontem: 'GET',
    yol: '/cnc-kurulum/modeller/:id/dosya',
    // Bağı kaldırılmış satırda gövdesiz 204: ekran çizilen gövdeyle sürer.
    yetki: OKUMA,
    parametre: modelParametresi,
    cevap: ikiliCevapYaDaBos,
    isle: ({ db, parametre }) => modelDosyasi(db, parametre.id),
  }),
  uc({
    yontem: 'GET',
    yol: '/cnc-kurulum/model-secenekleri',
    yetki: 'cnc-kurulum.yaz',
    sorgu: modelSecenekleriSorgusu,
    cevap: modelSecenekleriCevabi,
    isle: ({ db, sorgu }) => modelSecenekleri(db, sorgu.ara),
  }),
  uc({
    yontem: 'POST',
    yol: '/cnc-kurulum/modeller/bagla',
    yetki: 'cnc-kurulum.yaz',
    govde: modelBaglaGovdesi,
    cevap: modelBaglaCevabi,
    isle: ({ db, kullanici, govde }) => modelBagla(db, kullanici, govde),
  }),
  // Ham Malzeme "Analizden al" (1705 a): ölçü sayfayı okuyana açıktır; geometri yetkisi sorulmaz (atölye modeli ucundaki kalıp).
  uc({
    yontem: 'GET',
    yol: '/cnc-kurulum/ham-analizi',
    yetki: OKUMA,
    cevap: hamAnaliziCevabi,
    isle: ({ db, kullanici }) => hamAnalizi(db, kullanici),
  }),
  // Kayıt geçmişi (CNC-7 a): okuma işlemiyle açılır; rol dağılımı rol x işlem göçünde (5.6) verilir.
  uc({
    yontem: 'GET',
    yol: '/cnc-kurulum/kayitlar/gecmis',
    yetki: 'cnc-kurulum.oku',
    sorgu: kayitGecmisiSorgusu,
    cevap: kayitGecmisiCevabi,
    isle: ({ db, sorgu }) => kayitGecmisi(db, sorgu.anahtar),
  }),
];
