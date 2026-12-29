export { denetimYaz } from './servis.ts';
// 4970: kaydın iç numarası yerine görünen numara ya da ad; bağları kablolama/denetim.ts kurar.
export { kayitEtiketiKaydet, type EtiketAnahtarTuru, type KayitEtiketiOkuyucusu } from './kayit-etiketleri.ts';
// Güvenlik Merkezi koruma durumu: kaydın yazılır ve değiştirilemez olduğu, son kaydın zamanı. Yetki denetlemez: çağıran uç denetler.
export { denetimDurumu, type DenetimDurumuSatiri } from './sorgular.ts';
// Değişiklik akışı (1962): okuyan modülün tablo ve alan sözlüğüyle eski/yeni değer defteri. Yetki denetlemez: çağıran uç denetler.
export { degisiklikAkisi, type DegisiklikAkisiIstegi, type DegisiklikAkisiSatiri } from './servis.ts';
// Listelerin "Açan / düzenleyen" sütunu (5047), açanı ya da düzenleyeni satırda tutmayan tablolar için. Yetki denetlemez: çağıran uç denetler.
export { defterIzleri } from './servis.ts';
// Aynı tanım bütün tabloda (5361): kişinin son düzenlediği kayıtlar (liste süzgeci), her kaydın son düzenleyeni (süzgecin değer listesi; düzenlenmemiş
// kayıtta null, defterde olmayan kayıt listede yok) ve defterde olmayanlar. `defterIzleri` yalnız görünen sayfa içindir. Yetki denetlemez.
export { defterdeOlmayanlar, sonDuzenlenenler } from './servis.ts';
export { sonDuzenleyenler } from './sorgular.ts';
// 3689-2: bir komutun bir kayda yazdığı gövdeler, yeniden eskiye (numune planı geçmişi). Yetki denetlemez: çağıran uç denetler.
export { komutGecmisi, type KomutKaydi } from './servis.ts';
// 5522: bir komutun son günlerdeki gövdeleri (stokun gece sayaçları). Yetki denetlemez: çağıran uç denetler.
export { komutGovdeleri } from './sorgular.ts';
// 4248 G4c: Üretim akışının Gönderim satırları (paket yayını ve geri çekilmesi, Arkon'un denetim ekinden). Yetki denetlemez: çağıran uç denetler.
export { uretimAkisiPaketYayinlari, type PaketYayinSatiri } from './uretim-akisi/sorgular.ts';
