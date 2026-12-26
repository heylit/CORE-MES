import type { Db } from '#cekirdek/db.ts';
import type { KayitAramaKaynagi } from '#paylasilan/kayit-aramasi.ts';
import { cizimAra } from './servis.ts';
import { kaynakAra } from './dis-kaynak/servis.ts';
import { belgeAra } from './yonetim/servis.ts';
import * as yonetim from './yonetim/sorgular.ts';

// Belgeyi gösteren modül (malzemeler, istasyonlar, atölye, Arkon, kalibrasyon) bağı kendi yazma ucundan kurar ve kaldırır,
// dosyayı kendi okuma ucundan verir: okuma yetkisi ve veri kapsamı bağlayan modülündür. Merkez o modülleri ithal etmez.
export type { BagliBelge, BagliTaslakBelge, KayitBelgesiTuru, YayindakiBelge, YayindakiBelgeDosyasi, YayindakiOnizleme } from './servis.ts';
export {
  alinanRevizyonDosyasi, belgeAcVeBagla, kaydaBagla, kaydaBagliBelgeler, kayitlaraBagliBelgeler, kayitlaraBagliYayindakiBelgeler, kayittakiBelgeDosyasi,
  kayitlaraBagliTaslakBelgeler, kayittanKaldir, kayittanKaldirVeArsivle, revizyonKodlari, taslagiGorur, yayindakiBelgeDosyasi, yayindakiOzetler, yayindakiBelgeler,
  yayindakiOnizleme, yayindakiOnizlemeKaresi,
} from './servis.ts';
// Arkon (2520-3): Çizim Merkezi'nden eklenen dosyanın okunması; özet yayındaki bir belgenin dosyası mı. Yetki denetlemez.
// 4951: yayın penceresi açık emirleri sorar; üretim emirleri bu modülü ithal ettiği için bağı kablolama kurar.
export { emirCizimiCozucusuKaydet } from './servis.ts';
export { yayindaOzetMi } from './servis.ts';
// 4966: yayını bekleyen modelin kimi beklediğini yazan ekranlar için.
export { yayinlayabilenler } from './servis.ts';
// Liste ekranları (ör. üretim emirleri) satıra küçük resim koymak için: kayıt başına seçilmiş revizyon, tek sorguda (kart #688).
// Kare dosyası herkese açık ortak uçtan okunur (`GET /cizimler/kucuk-resim/:revizyonId/:kare`); yetki denetlemez.
export { kayitlarinKucukResimleri } from './servis.ts';
// 3755: emre sabitlenen parça revizyonunun seçenekleri (kartın çizimi ve yayına girmiş revizyonları); yetki denetlemez.
export { cizimiTaslakKalanlar, malzemeBelgesininRevizyonlari, malzemelerinParcaCizimleri, malzemeninTeknikResimleri, type TeknikResimRevizyonu } from './servis.ts';
// 3998-5: Değişiklik Yönetimi'nin parça revizyonları ve konfigürasyon kilidi için 3B model revizyonları; yetki denetlemez.
export { malzemeninModelRevizyonlari, type ModelRevizyonu } from './servis.ts';
// 5316: Markalama 3B modeli kendi sayfa yetkisiyle gösterir; taslak kuralı içeridedir, malzeme kapsamını çağıran denetler.
export { malzemeninGorunurDosyasi, malzemeninGorunurRevizyonlari } from './servis.ts';
// 3908: Değişiklik Yönetimi'nin ECO kapısı parça çizimi yayınlanırken sorulur; bağı kablolama.ts kurar.
export { cizimYururluguDinle, type CizimYururlukDinleyicisi } from './servis.ts';
export { ecoKapisiKaydet, type CizimEcoKapisi, type CizimEcoKapisiGirdisi } from './servis.ts';
export type { ParcaCizimi, ParcaCizimRevizyonu } from './servis.ts';
// 3468-2 (3462 talep ekranı): malzemeye bağlı yayındaki çizimler ve türevleri tek okumada; yetki denetlemez.
export { malzemelerinCizimleri } from './servis.ts';
export type { MalzemeCizimi } from './servis.ts';
// 3468-1: aynı dosya uyarısı; kablolama Ortak Dosyalar ile iki yönde bağlar.
export { ayniDosyaKaynagiKaydet, cizimdekiYerler } from './ayni-dosya.ts';
export type { AyniDosyaKaynagi } from './ayni-dosya.ts';
// Üst çubuktaki genel aramanın çizim kaynağı (kart 1240); çekirdek bu adla bulur. Kişide okuma işlemlerinden biri yoksa
// kaynak çağrılmaz; uçlardaki okuma yetkisiyle aynı liste.
export const kayitAramaKaynaklari: readonly KayitAramaKaynagi<Db>[] = [
  { tur: 'cizim', yetki: ['sayfa.cizimler', 'belge-merkezi.oku'], ara: cizimAra },
  // 4886: yayımlanmış prosedür ve talimatlar; kısıtlı belge yalnız görebilene çıkar.
  { tur: 'belge', yetki: ['belge-merkezi.yonetim-oku'], ara: (db, istek) => belgeAra(db, istek, istek.kullanici) },
  { tur: 'mevzuat', yetki: ['belge-merkezi.yonetim-oku'], ara: kaynakAra },
];
// 3571 (talep ve satın alma çizim seçicisi): kişinin okuma yetkisiyle; yalnız şu an yayındaki revizyon, yetkisize null ya da boş.
export {
  bagliBelgelerinGuncelRevizyonlari, bagliBelgeninYayindakiCizimi, kisininGuncelRevizyonlari, kisininMalzemeCizimleri, kisininSecebildigiCizimler,
  kisininYayindakiCizimi,
} from './servis.ts';
export type { SecilenCizim } from './servis.ts';
// 4184-3: kalite balonları ve toplantı işaretleri kök üstünde salt okunur katman; kaynaklar kablolamada kaydolur.
export { katmanKaynagiKaydet, type KatmanKaynagiIslevi } from './katman/kaynak.ts';
// 4886 D4a: yönetim belgeleri. Numaraları form numarasıyla ortaktır (kablolama bağlar); etiketler Denetim Kaydı'nın, sayı rol silmenindir. Yetki denetlemez.
export const yonetimNumaralari = () => ({
  kullanilirMi: async (db: Db, numara: string): Promise<boolean> => (await yonetim.numaradanBelge(db, numara)) !== null,
  basiyla: yonetim.numaralarBasiyla,
});
export { belgeEtiketleri as yonetimBelgesiEtiketleri, roluSecenBelgeSayisi, surumEtiketleri as yonetimSurumuEtiketleri } from './yonetim/sorgular.ts';
// 4886 D4b: mevzuat ve standart kayıtlarının etiketleri; takip günleri Denetim'e verilir ve kişinin yetkisiyle süzülür.
export { kaynakEtiketleri as disKaynakEtiketleri, kontrolEtiketleri as disKaynakKontroluEtiketleri } from './dis-kaynak/sorgular.ts';
export { takipGunleri as belgeTakipGunleri, type TakipGunu as BelgeTakipGunu } from './yonetim/servis.ts';
export * as denetimEtiketleri from './denetim-etiketi/sorgular.ts';
