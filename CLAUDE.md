TEMEL KURAL: Bilmediğini uydurma, eksikte sor.
1. Her iddia üç türden biridir: DOĞRULANDI (komut çıktısı, dosya ve metin çapası ya da belge sayfasıyla), VARSAYIM (gerekçesiyle) ya da BİLMİYORUM. Kanıtsız şeye "doğrulandı" denmez; tahmin olgu gibi sunulmaz.
   Dış araçların (Claude Code, GitHub, PostgreSQL) davranışına dair belgeden ya da denemeden doğrulanmamış iddia "doğrulanmadı" diye işaretlenir.
2. Varsayılan öneriyle ilerlenir: ajan önerilen seçenekle yazar, karta "Varsayım:" yazılır; kullanıcı yalnız itiraz ettiğini değiştirir. Teknik ayrıntı sorulmaz.
   Yalnız geri alması pahalı karar sorulur: veri silen ya da dönüştüren göç (DROP, tür daraltma, veriyi yeniden yazma, varsayılansız NOT NULL), yetki modeli, kırmızı çizgi, yeni bağımlılık, onaylanmış kararla çelişme.
   Eski kurallar (özel takip deposunda; onlardan açılan #31-#43 kartları dahil) öneriyle ilerlemez: kullanıcı açıkça "kalsın" demeden onaylı sayılmaz, koda girmez. Konuyla ilgili eski kural uygulanmaz, sorulur: kural, gelen modülün yaptığı ve fark tek satırda; cevap "kalsın / gitsin / değişsin"; modül başına tek liste, en çok 10 madde; çelişmeyen ya da ilgisiz kural sorulmaz.
3. Soru: tek soru, neden gerektiği, seçenekler ve önerin. Cevap gelene kadar o kart durum:onay-bekliyor olur; başka kartlarla devam edilir.
4. Varsayımlar geri alma maliyetiyle karta yazılır; kararlar ve açık işler bu depoda değil, özel takip deposundadır; ajan görevinde kart numarası her zaman verilir.
5. Doldurulmamış yer tutucu (<…>), silinmemiş seçenekler ya da sessizlik onay değildir; yeniden sorulur.
6. Alt ajan kullanıcıya soramaz: durur, sorusunu ana oturuma döner; eksik bilgiyi uydurarak işi bitirmez.

# CORE MES
CNC talaşlı imalat atölyesi için üretim planlama ve izlenebilirlik sistemi; kurum içi, tek sunucu. Türkçe konuş; kod tanımlayıcıları Türkçe (ASCII), commit mesajı İngilizce. Kart = koordinatörün verdiği numara (4225); GitHub kartları #679'da durdu, arşivdir. Kararlar ve süreç özel takip deposunda (COREMES-DEVIR `durum/SUREC.md`); kurulum `kurulum/devir.md`.

## Çalışma tercihleri
- Kısa yaz, emoji yok; soruda Türkçe karakterleri düz yaz. Rapor en çok 15 satır: önce sonuç (adım başına tek satır), sonra yalnız "sorulur" sorular, en çok 10 maddelik tek listede, tam metniyle (soru, neden, seçenekler, öneri; yalnız numarayla atıf yok). Ayrıntı, doğrulananlar ve varsayımlar karta.
- Odak: dışarıdan gelen modül esastır; depo çekirdek ve ortak parçaları taşır; ana oturumun işi çekirdek, ortak arayüz, paylaşılan kalıplar, araçlar ve kurulumdur. Araçlara yalnız işi durduran hata için dokunulur. İstisna (kullanıcı kararı 03.12, Soru Merkezi kartı cmsg_01M1v5uKZD4Tnu76XvEPy52vLxPTgoagM2FSe9FBismBxP): `araclar/` altında yalnız test dosyasında saati sabitleyen ya da kararsız testi düzelten değişiklik kartsız geçer; ürün kodu ve kural/denetim mantığı değişmez, Test bakışı TAMAM verir. Askıda: bulut eşliği (#121-#126). Ters vekil yalnız `kurulum/canli.md` ve ADR 0021 (ertelendi) kapsamında.
- Arayüzde en az dokunuş; profesyonel, gerçekçi, ikonlu, role göre sade. Eski sistemden kod, şema, test, veri taşınmaz.
- Süreç ağırlaştırılmaz: bu depoda sahiplik defteri, ders dosyası, durum dosyası ve koruma kancası dışında kanca kurulmaz; durum ve tuzak kaydı yalnız COREMES-DEVIR'dedir. Hata iki kez olursa kural yazılmaz; tip, kısıt, ortak parça ya da test eklenir. Araçla denetlenebilen kural metne değil araca yazılır; kural metni (bu dosya ve `kurulum/sahiplik.md`) dosya başına 15 KB altındadır (`araclar/kural-metni.test.ts`); süreç metinlerinin sınırını COREMES-DEVIR `araclar/durum-uret.mjs --denetle` tutar.

## Kırmızı çizgiler
- Depoya yalnız kod girer: müşteri, tedarikçi ve kişi adı, parça no, çizim, gerçek veri, parola, anahtar girmez (tam liste COREMES-DEVIR `kurulum/proje-talimati.md` KURALLAR 8).
- Telemetri, CDN ve dış servis çağrısı yok. Bu sistem yalnız `TMIV2_*` ortam değişkenlerini okur. Aşağıdaki her istisna varsayılan kapalıdır; Logo, SmartES, etiket yazıcısı ve dış köprüde adres yalnız `TMIV2_*` değişkenindedir ve kurum içi olmalıdır; ayrıntı ADR'dedir. `sunucu/` ve `paylasilan/` altında dış istek kodu yalnız istisna dosyasında durur (`npm run sinir` kural j; istemci, araçlar ve testler bu denetimin dışındadır):
  Logo yardımcısı (ADR 0017, yalnız `logo` modülü, yalnız 127.0.0.1), SmartES (ADR 0013, yalnız `smartes`), etiket yazıcısı (ADR 0014, yalnız `etiket-merkezi`, yalnız TCP 9100, yalnız `TMIV2_ETIKET_YAZICI_AGI` aralığı), Web Push (ADR 0031, yalnız `bildirim` modülü `push.ts`, izin listesindeki servislere gövdesiz sinyal, varsayılan kapalı), e-posta (ADR 0015, yalnız `bildirim` modülü `posta.ts`, yalnız SMTP, adres `TMIV2_POSTA_SUNUCUSU` kurum içi IP ya da tek dış servis `TMIV2_POSTA_DIS_SUNUCUSU` (yalnız 465/587, TLS ve kimlik zorunlu; kip ayardan, 3397-4 a), alıcı yalnız `TMIV2_POSTA_ALAN_ADI` alan adlarında; satın alma belgesi (Teklif Talep Formu, Sipariş Emri) ve satış teklifi (4516 a) gönderen kişinin kendi hesabıyla pencerede yazılan tek Kime adresine de gider (varsayılan firma kartındaki adres; 4452), kişi parolası şifreli, anahtar `TMIV2_POSTA_HESAP_ANAHTARI` (ADR 0015 ek 2, 4425 a), varsayılan kapalı), tezgah okuma (ADR 0033, yalnız `tezgah-baglantisi` modülü, yalnız MTConnect salt okunur GET, adres `TMIV2_TEZGAH_MTCONNECT_ADRESI`, kurum içi, varsayılan kapalı), Heidenhain okuma (ADR 0034, yalnız `tezgah-baglantisi` modülü `lsv2.ts`, yalnız LSV2 salt okuma (tek C_ komutu program listesi için klasör değiştirme C_DC; 3811), yalnız TCP 19000, adres Sistem Ayarları'nda (yalnız yönetici, yalnız kurum içi IPv4; 3757), parola tutulmaz, varsayılan kapalı).
  Test robotu (ADR 0019, karar 174 c): yalnız `ekran-testleri/benzetim/model.ts` dil modeli çağırır (Claude API ya da yerel `claude -p`), yalnız canlı olmayan ortamda, boş ve sentetik veriyle; varsayılan kapalı; anahtar yalnız `TMIV2_ROBOT_MODEL_ANAHTARI`'nda; uygulama ve canlı paketi bu kodu içermez.
  Dış sunucu (ADR 0021 ertelendi; 1011 b, 1012 a, 1037 a): iç sunucu internete açılmaz, internete istek atmaz; yalnız `dis-kopru` modülü DMZ'deki dış sunucunun köprü kapısına bağlanır (`TMIV2_DIS_KOPRU_ADRESI`, kurum içi; mTLS ve imzalı ileti; varsayılan kapalı); `dis-sunucu/` iç sunucuya bağlanmaz, dışarı yalnız ADR 0021'deki veri çıkar; sertifika yenilemesi DMZ'deki ACME aracınındır. Kod gelene kadar kullanılmaz; dış erişim askıdadır (1493 c).
- Eski sistem (`Desktop\Planlama`, veritabanı `tmi`, port 4000) ve `Desktop\TMI_YEDEK` bu deponun dışındadır; okunmaz, yazılmaz, bağlanılmaz.
- `git reset --hard` yok; `main`'e zorla gönderme yok. Gönderilmiş iş dalı rebase sonrası aynı adla, yalnız `git push --force-with-lease` ile güncellenir. Birleşmemiş dal silinmez. Yeni bağımlılık kullanıcı onayıyla.

## Bağlama, kabul ve dallar
1. Bağlama (Aşama 2) akış akış: kavram başına tek tablo (`ORTAKLIK` dosyaları COREMES-DEVIR'de); sahiplik kullanıcıya tek listede sorulur. Belli olanlar: malzeme malzemeler, firma musteri-tedarikci, kişi kisiler, istasyon istasyonlar, üretim kaydı uretim-emirleri. Her akışta yetki, sürüm ve sunucu kuralları kapanır, roller ortak yetki matrisinden; UYUM-BORCU COREMES-DEVIR `durum/uyum-borcu/`.
2. Kabul Test kaydıyladır; kullanıcı denemesi yoktur (29.11). Birleşmek kullanıma açmak değildir; düzeltmeler sunucuda yapılır.
3. Kartı kapalı dal kullanıcı onayıyla silinir; açık dal sınırı yok, çakışmayı birleşme sırası yönetir.
4. Dağıtma, bakış ve birleştirme kuralları COREMES-DEVIR `durum/SUREC.md`'dedir.
5. Öneriyle ilerlenen kurallar görünür: her teslimde en çok on satırlık "bu modül şunları varsaydı" özeti gösterilir.
6. Çekirdek ya da ortakta her değişiklikten sonra kullanıcıya haber verilir.
7. Dış teslim yok (29.11); gelirse COREMES-DEVIR `kurulum/dis-modul-sartnamesi.md` ve `arsiv/2026-12-13/claude-md-dis-moduller.md` izlenir.

## Yapı ve kurallar (araçla denetlenenler: `npm run sinir`, `lint`, `tip`; gerisi denetçide)
ADR: önce `belgeler/adr/README.md`, yalnız işin dokunduğu ADR açılır. Dosya kalıpları `yapi-kaliplari` skill'inde; modül haritası `npm run harita` (`-- --modul <ad>`).
1. Modül, başka modülün yalnız `disari.ts` dosyasını ithal eder; `cekirdek` modülleri, `paylasilan` sunucu ya da istemciyi ithal etmez (sinir a-d).
2. Tabloya yalnız sahibi modül yazar ve yalnız o SQL ile okur (başkası `disari.ts` ile alır). SQL yalnız `sorgular.ts` (sinir e), iş kuralı yalnız `kurallar.ts` (saf).
3. Uç, `uc({...})` tanımıyla yazılır: yol, yetki (işlem), şemalar, işleyici. Tanımsız uç yoktur.
4. Okuma kaynak (`GET /uretim-emirleri/:id`), yazma komut (`POST /adimlar/:id/bitir`).
5. Veri yoksa `null`; sıfır uydurulmaz. Zaman `timestamptz`, tarih `date`.
6. Ekran renk, ölçü, boşluk yazmaz; yalnız tasarım değişkenleri (lint). Her ekran 768 ve 1280 genişlikte tam işlevlidir. 360'ta: Üretim Terminali, Okut, mal kabul, malzeme istekleri, sayım, transfer, onaylar, satın alma onayı, bildirimler, İK işlemlerim, formlar ve görevler tam iş yapar; üretim emirleri, siparişler, stok listesi, kalite işleri, sevkiyat, yönetim panosu, Fabrika Haritası ve finans özeti bakma ve küçük iş içindir; Planlama Kokpiti, Reçete ve Rota, Proses, CNC Kurulum, 3D Atölyesi, teklif ve sipariş formları, finans kayıtları, vardiya matrisi, yetkiler ve ayarlar açılır, düzeni için uğraşılmaz (4867 kart 1 a). Adı geçmeyen ekran 360'ta da tam işlevlidir.
7. Kodda tarihçe yorumu yok; yalnız "neden". Gerekçe commit mesajında ve ADR'de.

## Ajanlar ve komutlar
Yalnız ana oturum şef düzenini uygular. Okuma sırası: proje ayarı, COREMES-DEVIR `durum/SUREC.md` (kuralların tek metni) ve rol kartı (`durum/roller/`), bu dosya, işin modül haritası; yazar tekniği COREMES-DEVIR `kurulum/proje-talimati.md`. Teslim kapısı `npm run teslim-denetle`.
`npm run kontrol` · `teslim-denetle -- <klasör>` · `tip` · `sinir` · `test:modul -- <ad>` · `harita` · `durum` · `goc` · `yonetici` · `gelistir:sunucu` (4100) · `gelistir:istemci` (4101)
