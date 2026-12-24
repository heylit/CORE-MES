import type { Db } from '#cekirdek/db.ts';
import type { KayitAramaKaynagi } from '#paylasilan/kayit-aramasi.ts';
import { cizimAra } from './servis.ts';

// Belgeyi gösteren modül (malzemeler, istasyonlar, atölye, Arkon, kalibrasyon) bağı kendi yazma ucundan kurar ve kaldırır,
// dosyayı kendi okuma ucundan verir: okuma yetkisi ve veri kapsamı bağlayan modülündür. Merkez o modülleri ithal etmez.
export type { BagliBelge, BagliTaslakBelge, KayitBelgesiTuru, YayindakiBelge, YayindakiBelgeDosyasi, YayindakiOnizleme } from './servis.ts';
export {
  alinanRevizyonDosyasi, belgeAcVeBagla, kaydaBagla, kaydaBagliBelgeler, kayitlaraBagliBelgeler, kayitlaraBagliYayindakiBelgeler, kayittakiBelgeDosyasi,
  kayitlaraBagliTaslakBelgeler, kayittanKaldir, kayittanKaldirVeArsivle, revizyonKodlari, taslagiGorur, yayindakiBelgeDosyasi, yayindakiOzetler, yayindakiBelgeler,
  yayindakiOnizleme, yayindakiOnizlemeKaresi,
} from './servis.ts';
// Arkon (2520-3): Çizim Merkezi'nden eklenen dosyanın okunması; özet yayındaki bir belgenin dosyası mı. Yetki denetlemez.
export { yayindaOzetMi } from './servis.ts';
// 4966: yayını bekleyen modelin kimi beklediğini yazan ekranlar için.
export { yayinlayabilenler } from './servis.ts';
// Liste ekranları (ör. üretim emirleri) satıra küçük resim koymak için: kayıt başına seçilmiş revizyon, tek sorguda (kart #688).
// Kare dosyası herkese açık ortak uçtan okunur (`GET /cizimler/kucuk-resim/:revizyonId/:kare`); yetki denetlemez.
export { kayitlarinKucukResimleri } from './servis.ts';
// 3755: emre sabitlenen parça revizyonunun seçenekleri (kartın çizimi ve yayına girmiş revizyonları); yetki denetlemez.
export { malzemelerinParcaCizimleri, malzemeninTeknikResimleri, type TeknikResimRevizyonu } from './servis.ts';
// 3998-5: Değişiklik Yönetimi'nin parça revizyonları ve konfigürasyon kilidi için 3B model revizyonları; yetki denetlemez.
export { malzemeninModelRevizyonlari, type ModelRevizyonu } from './servis.ts';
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
];
// 3571 (talep ve satın alma çizim seçicisi): kişinin okuma yetkisiyle; yalnız şu an yayındaki revizyon, yetkisize null ya da boş.
export {
  bagliBelgelerinGuncelRevizyonlari, bagliBelgeninYayindakiCizimi, kisininGuncelRevizyonlari, kisininMalzemeCizimleri, kisininSecebildigiCizimler,
  kisininYayindakiCizimi,
} from './servis.ts';
export type { SecilenCizim } from './servis.ts';
// 4184-3: kalite balonları ve toplantı işaretleri kök üstünde salt okunur katman; kaynaklar kablolamada kaydolur.
export { katmanKaynagiKaydet, type KatmanKaynagiIslevi } from './katman/kaynak.ts';
