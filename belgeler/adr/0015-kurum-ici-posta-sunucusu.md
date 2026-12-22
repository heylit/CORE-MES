# ADR 0015 — Bildirimlerin kurum içi posta sunucusundan e-postayla gönderilmesi

Durum: kabul (kullanıcı kararları 223 a, 19.10.2026; 274 a, 20.10.2026); dış posta servisi eki 3397-4 a (17.11.2026); satın alma belgesi
eki 4425 a (13.12.2026); olay ayrıntısı eki 4686 a (22.12.2026). Kodu
`bildirim/posta.ts` (3397). Kurgu belgesi depo dışındadır.

## Bağlam

Kırmızı çizgi "telemetri ve dış servis çağrısı yok" diyor; istisna kurum içi üç servistir: Logo köprüsü (ADR 0011), SmartES (ADR 0013) ve
etiket yazıcısı (ADR 0014). Onay bekleyen işler (satın alma, sipariş, izin, kalite kararı) masa başında olmayan onaycıya yalnız uygulama
içi zil ve mesajla ulaşmıyor. Kullanıcı kararı 223 a: bildirimler şirket içindeki posta sunucusu üzerinden e-postayla da gidebilsin.

## Karar

1. **Kurum içi posta sunucusu ayrı tutulur.** Sunucunun kurum içindeki posta sunucusuna SMTP bağlantısı "dış servis çağrısı" sayılmaz.
   İnternete çıkan her çağrı, telemetri ve CDN yasağı aynen sürer.
2. **Posta sunucusuyla tek modül konuşur.** Yalnız `bildirim` modülünün göndericisi (`node:net` ve `node:tls`) bağlanır; başka modül
   `disari.ts` ile yalnız kuyruğa yazar, bağlanamaz.
3. **Adres yalnız ortam değişkenindedir ve yalnız IP'dir** (`TMIV2_POSTA_SUNUCUSU`, `<ip>:<kapı>` biçiminde). Adres kurum içi bloklarda
   olmalıdır (ADR 0014'teki liste); değilse sunucu açılmaz ve hata değeri yazmaz. Ad çözülmez.
4. **Alıcı alanı kısıtlıdır.** E-posta yalnız `TMIV2_POSTA_ALAN_ADI` listesindeki şirket alan adlarına gider; yanlış yazılmış dış adrese
   gönderilmez. Adres İK'daki iş e-postasından alınır; İK kaydı olmayan kişiye e-posta gitmez.
5. **Bağlantı varsayılan kapalıdır.** Gönderim ancak değişken tanımlıyken VE Sistem Ayarları'ndaki `bildirim.eposta` açıkken çıkar;
   değilse kuyruk birikir, gönderilmez.
6. **Her deneme yalnız eklenen deftere yazılır** (kişi, olay, sonuç, neden). Hata metni sunucu adresini ve parolayı taşımaz. İçerikte ek
   ve dış görsel yoktur. Gömülü görsel yalnız şablon simgesi ve, şablonda açıksa, Sistem Ayarları'ndaki kurum logosudur (PNG, iletinin
   içinde; dış adresten resim çekilmez; varsayılan kapalı; kullanıcı kararı kart 3435-2 logo a, 19.11.2026).
   Toplantı davetinde (3448) başlık, tarih-saat, yer, bağlı kayıt no ve düzenleyen yazılır; gündem ve takvim eki (.ics) yoktur
   (kullanıcı kararı kart 3448 onay a, 19.11.2026).
7. **Yeni paket yok.** SMTP konuşması Node'un kendi modülleriyle yazılır; paket istenirse ayrı yazılı onay gerekir.

## Ek: dış posta servisi (3397-3, 3397-4 a; 17.11.2026)

Firma postası dışarıda barındırılabilir (bulut posta servisi). Kullanıcı kararı: kip Sistem Ayarları'ndan seçilir, varsayılan dış servis.
Madde 1 ve 3 bu kipte şöyle genişler; diğer maddeler aynen geçer.

1. **Üç kip** (`bildirim.eposta-kipi`): kurum içi posta sunucusu, yerel aktarıcı (dış servise bilgi işlemin kurduğu kurum içi aktarıcı)
   ve dış posta servisi. İlk ikisi `TMIV2_POSTA_SUNUCUSU` (madde 3) kullanır; üçüncüsü yalnız `TMIV2_POSTA_DIS_SUNUCUSU`.
2. **Dış adres tek ve yalnız ortamdadır:** `<alan adı>:465` ya da `<alan adı>:587`; IP ve başka kapı kabul edilmez. Arayüzden adres
   yazılmaz; değişken yoksa dış kip seçili olsa da hiçbir ileti gitmez.
3. **Şifre ve kimlik zorunlu:** 465'te doğrudan TLS, 587'de STARTTLS; sunucu STARTTLS sunmazsa parola ve ileti gönderilmez. Sertifika
   sistemin güven deposuyla ve sunucu adıyla doğrulanır (kurum içi sertifika otoritesi bu kipte kullanılmaz). Kullanıcı ve parola zorunlu.
4. **Madde 4, 5 ve 6 aynen:** alıcı yalnız şirket alan adları, kanal varsayılan kapalı (`bildirim.eposta`), gövde yalnız gereken alanlar,
   gömülü küçük simge ve şablonda açıksa gömülü kurum logosu dışında ek ve dış görsel yok.
5. **Dış istek kodu yalnız `posta.ts`'tedir** (`npm run sinir` kural j). Geri alma: kip kurum içine çekilir, değişken silinir.

Bedeli: posta içeriği (konu, olay adı, kayıt no) firma dışındaki servise çıkar. Bu, firmanın zaten kullandığı posta servisidir; yeni bir
üçüncü taraf eklenmez.

## Ek 2: satın alma belgesi e-postası (4425 a; 13.12.2026)

Satın almacı Teklif Talep Formu'nu ve Sipariş Emri'ni PDF ekiyle tedarikçiye sistemden, kendi e-posta hesabıyla gönderir. Bildirim
e-postası aynen kalır; aşağıdaki maddeler yalnız bu iki belge içindir.

1. **Madde 4 genişler: tek dış alıcı.** Kime yalnız o belgenin firma kartındaki adrestir; sunucu firmayı belgenin kaydından çözer, istemci
   adres göndermez. CC yalnız şirket alan adları ve o adres. Başka dış adrese gönderilmez.
2. **Gönderen kişinin kendisidir.** SMTP kullanıcısı İK'daki iş e-postası, parola kişinin. Parola veritabanında aes-256-gcm ile şifreli
   durur (ek doğrulama verisi kişi kimliği); anahtar yalnız `TMIV2_POSTA_HESAP_ANAHTARI`'ndadır, yoksa özellik kapalıdır. Parola hiçbir
   cevapta, kayıtta ve hata metninde yer almaz; yönetici kişi adına girebilir, göremez. Kişi parolası yalnız şifreli bağlantıda gider
   ('yok' güvenlik kipinde gönderilmez). Pasife alınan ya da satın alma yazma işlemi kalkan kişinin hesabı silinir.
3. **Madde 6 genişler: ek var.** PDF, resim (PNG, JPEG), Office ve zip; tür içerikten denetlenir, toplam 20 MB. Belge PDF'i sunucuda
   üretilir. Defter kim, kime, CC, belge no ve sürümü, PDF özeti, ek adları ve boyutları ile sonucu tutar; konu, metin ve ek içeriği
   gönderim sonuçlanınca silinir.
4. **Varsayılan kapalı** (`bildirim.belge-epostasi`); bağlantı yalnız seçili kipin posta adresine (madde 3, ek 1), madde 2 ve 7 aynen.

Bedeli: belge ve ekleri firma dışına, yalnız o belgenin tedarikçisine çıkar; kişi parolası şifreli de olsa sunucuda durur.

## Ek 3: Kime pencerede yazılır (4452 b; 14.12.2026)

Ek 2 madde 1 değişir: Kime, gönderen kişinin pencerede yazdığı tek adrestir; pencere firma kartındaki adresle dolu açılır, yazılmazsa
sunucu firma kartındaki adresi kullanır, ikisi de yoksa gönderilmez. Adres sunucuda tek satır ve e-posta biçiminde denetlenir. Kart
adresinden farklıysa pencere ve onay uyarır, gönderimi engellemez; defter gidilen adresi tutar. CC kuralı, gönderen hesabı, ekler ve
varsayılan kapalılık aynen. Otomatik bildirim ve onay e-postalarının alıcısı değişmez (kişiden ve onaycıdan gelir).

Bedeli: yanlış ya da firma dışı bir adrese belge gidebilir; sınır yetki (`satin-alma.yaz`), onay penceresindeki uyarı ve defterdir.

## Ek 4: satış teklifi e-postası (4516 a, 4519 a; 16.12.2026)

Ek 2 ve ek 3 satış teklifine de uygulanır: teklif formu penceresindeki "E-posta" ile satış teklifi, gönderen kişinin kendi hesabıyla
pencerede yazılan tek Kime adresine (varsayılan müşteri kartındaki adres) gider. Ek, ekranda görünen formun PDF'idir; istemci çizer ve
yükler, sunucu yükleyenin kendisi olduğunu denetler. Şablon Sistem Ayarları > Belge e-postası > Satış teklifi'ndedir. Hesap satın almada
ya da satışta (`satin-alma.yaz`, `siparisler.yaz`) yazan kişiye açılır, yalnız kendi hesabıdır (4519 a); gönderim `siparisler.yaz` ve
fiyat görme (`siparisler.fiyat-oku`) ister, arşivdeki teklif gönderilmez. CC kuralı, ekler, defter ve varsayılan kapalılık aynen.

Bedeli: teklif ve fiyatları firma dışına, yalnız pencerede yazılan müşteri adresine çıkar; sınır yetki, onay penceresi ve defterdir.

## Ek 5: olay e-postasında kayıt ayrıntısı (4686 a; 22.12.2026)

Bildirim e-postası olayın kendi şablonuyla gider ve kaydın ayrıntısını taşır. Kullanıcı kararı 4686 a: firma ve kalemler e-postada, fiyat
yalnız uygulamada. "Gövde yalnız gereken alanlar" kuralı (ek 1 madde 4) aşağıdaki kapalı listeyle belirlenir.

1. **Alan listesi kapalıdır:** firma, bağlı kayıt no, tarih, öncelik, işlemi yapan, sonuç ve en çok 10 kalem (malzeme kodu, adı ve en çok
   üç kısa sütun: miktar, tarih, lot, kalite gibi); fazlası sayıyla yazılır. Fiyat, tutar, not ve gerekçe alanı yoktur; listede olmayan
   alan reddedilir (`eposta-ayrinti.ts`).
2. **Firma yalnız onu uygulamada görebilen alıcıya yazılır.** Yetki gönderim anında okunur: kuyrukta beklerken yetkisi kalkan alıcıya, üst
   kademeye ve günlük özete aynı süzgeç uygulanır.
3. **Dış posta servisi kipinde firma ve kalemler varsayılan olarak gitmez,** yalnız kalem sayısı yazılır. Yönetici
   `bildirim.eposta-dis-ayrinti` ayarını onay penceresiyle açarsa gider. Kurum içi sunucu ve yerel aktarıcıda her zaman yazılır.
4. **Ayrıntı saklanmaz:** kuyruk satırıyla silinir, gönderilemeden bekleyende 7 gün sonra silinir; gönderim defterine yazılmaz.
5. Madde 4 aynen: bildirim e-postası yalnız şirket alan adlarına gider; müşteriye ve tedarikçiye olay e-postası yoktur.

Bedeli: ayar açılırsa firma ve malzeme adları firmanın dış posta servisinden geçer; giden e-postanın içeriği sonradan geri alınamaz. Geri
alma: ayar kapatılır, bekleyen satırlar da ayrıntısız gider.

## Kırmızı çizgi metni

Posta istisnası CLAUDE.md kırmızı çizgiler bölümündedir (3397); dış servis eki aynı satıra yazılıdır.

## Sonuçlar

- Masa başında olmayan onaycıya bildirim ulaşır. Bedeli sunucudan iç ağa yeni bir çıkış yoludur; sınırı modülün testleri tutar
  (aralık dışı adres, değişken yok, ad verilmiş, ayar kapalı, alan dışı alıcı, ulaşılamayan sunucu).
- Posta sunucusu ve hesabı bilgi işlemde kurulur; sistem hesabının parolası yalnız `.env`'dedir. Belge e-postasında kişi parolası
  veritabanında şifreli, anahtarı `.env`'dedir (ek 2).

## Vazgeçilenler

- **E-posta olmasın (223 b):** onaycı masa başında değilken iş bekler.
- **Posta paketi (nodemailer):** yeni bağımlılık; ihtiyaç duyulan SMTP alt kümesi küçüktür.
- **Ad ile adres:** DNS çözümü aralık denetimini aşmanın yolu olur.
