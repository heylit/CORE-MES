// Olayı üreten modül kendi transaction'ında çağırır; okuma dışarı açılmaz (kişinin bildirimi yalnız kendi oturumundan okunur).
// `yalnizKisiler: true` alıcıyı verilen kişilerle türü alanların kesişimine daraltır (2453); boş liste sıfır alıcıdır.
export { bildirimGonder } from './servis.ts';
export type { BildirimOlayi } from './servis.ts';
// Kaynak kaydın kararı verilince o kayda bağlı açık bildirimi bütün alıcılarda kapatır; kararı yazanın transaction'ında.
export { bildirimKapat } from './servis.ts';
export type { BildirimKapanisi } from './servis.ts';
// Arkon çağrı kaydı açılınca çağırır (298 a); alıcı Sistem Ayarları > Bildirim yönetimi'ndeki ekip rolleridir.
export { cagriEkibindeMi, ekipCagrisiBildir } from './servis.ts';
export type { EkipCagrisi } from './servis.ts';
// İstasyona elle bildirim (2147): etkin istasyonları ve o günkü atamalarını kablolama verir (istasyonlar bu modülü ithal eder).
export { istasyonCozucusuKaydet } from './yayin.ts';
export type { IstasyonCozucusu, YayinIstasyonu } from './yayin.ts';
// E-posta (3397): kişinin iş e-postasını İK verir; bağ kablolamada kurulur (İK bu modülü ithal eder).
export { epostaAdresCozucusuKaydet, epostaAyarOkuyucusuKaydet, epostaDevret, epostaGiderMi, epostaLogoOkuyucusuKaydet, kisiIsEpostalari } from './eposta.ts';
export type { AyarOkuyucusu, EpostaAdresCozucusu, EpostaEki } from './eposta.ts';
// Kademeli uyarı (3405): kaynak modül açık kayıtlarını verir, bağı kablolama kurar (kaynak bu modülü ithal eder). Kayıt türü buradadır.
// Motoru dışarıdan koşturmak yalnız kaynak modülün testi içindir (iş kendi zamanlayıcısıyla koşar).
export { kademeKaynagiKaydet, enYuksekKademeler, kademeleriIlerlet, kademeTatilCozucusuKaydet, kayitKademeGecmisi } from './kademe.ts';
export type { KademeKaydi, KademeOkuyucusu, TatilCozucusu } from './kademe.ts';
// İş günü farkı motorun saydığıdır: kaynak modül ekranda gösterdiği bekleme gününü aynı kuralla sayar (3416-1).
export { kararMetni } from './kurallar.ts';
export { isGunuFarki } from './kurallar.ts';
// 4319: verilen anda açık gecikmeler (kök neden, kaynak grubu); sayılar ve satırlar yalnız okuyanın kaynağı okuyabildiklerinden.
// 4318 haftalık rapor ve 4324 OTD okur; satır ayrıntısı ve neden Bildirim Merkezi > Açık takipler'dedir.
export { gecikmeOzeti } from './gecikme.ts';
export type { GecikmeOzeti, GecikmeOzetiSatiri, GecikmeOzetiSecenekleri } from './gecikme.ts';
// 3478: olaylar varsayılan kapalıdır. Modül testleri 3478'den önceki gibi açık olaylarla çalışmak için bunu çağırır ("Önceki hale
// dön" ile aynı yazım); uygulama kodu çağırmaz.
export { butunOlaylariVeEskiKademeleriAc } from './olay-anahtari.ts';
// 3478-3: kural alanı "... kalan gün" olayı yayan modülde bu kuralla sayılır (tesis günü; bugün 0, dün -1).
export { kalanGun } from './kurallar.ts';
// 4318: dönemsel olay (hafta başına rapor) daha önce yazıldı mı; okunmuş satır da sayılır.
export { bildirimYazildiMi, gorevAcikMi } from './gonderim.ts';
// Belge e-postası (4425): satın alma belgeyi, firmayı ve Kime'yi (firma kartındaki adres) kendi kaydından sunucuda çözer, PDF'i üretir
// ve gönderimi kendi transaction'ında kuyruğa alır; gönderen oturum kişisidir. Geçmiş ve pencere hazırlığı okunur.
export { belgeEpostasiHazirligi, belgeEpostasiKuyrugaAl, belgeGonderimGecmisi, belgeTaslagiKur } from './belge-eposta/gonderim.ts';
export { belgeSablonuIcerigi } from './belge-eposta/servis.ts';
export type { BelgeGonderimIstegi } from './belge-eposta/gonderim.ts';
// Rolü alıcı seçen bildirim kuralı sayısı (4692): ekrandan rol silme sorar. Yetki denetlemez; yalnız sayı döner.
export { roluSecenKuralSayisi } from './sorgular/kural/sorgular.ts';
