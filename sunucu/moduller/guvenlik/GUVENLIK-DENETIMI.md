# guvenlik: güvenlik denetimi

| Konu | Durum | Kanıt |
|---|---|---|
| Yetki | Her uç `uc({...})` ile işlem ister: okuma `guvenlik.oku`, her yazma kendi ucunda `guvenlik.yonet`; sayaç ucu oturum ister ve yetkisize sayı vermez | `uclar.ts`; test `G-19` |
| Kimin yaptığı | Onaylayan, kapatan kişi ve zaman sunucudan; gövde `strict`, kişi alanı kabul etmez | `servis.ts durumDegistir`; test `onay ve kapanış` |
| Eşzamanlılık | Onay ve kapanış `surum` ister; satır `FOR UPDATE` kilitlenir; eski sürüm 409 | `sorgular.ts alarmKilitle`; test aynı |
| Değişmezlik | Kapanan alarm değişmez, durum geri dönmez, kaynak değişmez, açık alarm silinmez, TRUNCATE red; tarama defteri yalnız eklenir | göç tetikleyicileri; test `G-10, G-13` |
| Gizli bilgi | Alarmda parola, oturum anahtarı ya da özeti yok; kaynak yalnız kullanıcı adı, IP, kişi kimliği | göç (sütun yok); test `G-14` |
| Kilit açma | Kendi ucunda `guvenlik.yonet`; açan kişi sunucudan; oturum tablosuna yalnız oturum `disari.ts` ile | `uclar.ts`; test `hesap kilidi` |
| Oturum kapatma | Oturum kimlikle kapanır, anahtar ya da özet dışarı çıkmaz; kendi oturumu kapatılamaz | oturum `disari.ts oturumuKapat`; test `oturumlar` |
| Denetim kaydı | Yazma uçları denetim kaydına düşer (yol kalıbı ve `parametre.id`) | test `onay ve kapanış` |
| Arama | Giriş listesinde arama `strpos`, LIKE joker karakteri yorumlanmaz | oturum `sorgular.ts denemeSatirlari`; test `guvenlik-okumalari` |
| Tarama | Tek kopya (advisory kilit); zamanlayıcı işi | `sorgular.ts taramaKilidiAl`; test `G-15`, `zamanlanmış iş` |
| Sunucu durumu | Salt okuma, `guvenlik.oku`; son hatalarda yalnız ileti, hata türü ve iletisi, zaman ve hata kodu (istek gövdesi ve başlığı yok); okunamayan kaynak "bilinmiyor"; ağ sürücüsündeki disk 2 sn'de bırakılır | `servis.ts sunucuDurumu`; test `sunucu durumu` |
| Dış çağrı | Yok: e-posta, SMS, telemetri, CDN yok; kritik alarm uygulama içi bildirim ve Windows olay günlüğüdür (1365 a) | kod; bildirim türü e-postası kapalı |
| Reddedilen istek kaydı | Kayıtta parola, çerez, gövde ve sorgu dizgesi yok; kayıtlı uçta yol kalıbı, yok adreste temizlenmiş ve 200 karakterle kesilmiş yol; tablo yalnız eklenir, 90 gün | çekirdek `red-kaydi.ts`; göç `20261030164000`; test `saklama` |
| Otomatik yanıt | Var (4119 a; 1362 a'nın yerine): adres taraması yapan cihaz (yalnız oturumsuz istekler sayılır; oturumlu kişinin var olmayan adresi kişisiyle yazılır, 4119 N2) 60 dk bütün isteklerden, bir cihazdan çok adla giriş deneyen cihaz 30 dk girişten engellenir; yetki reddi serisindeki kişinin oturumları kapanır ve kişi 15 dk giremez (kural 3, varsayılan yalnız kaydet; kişi kuralına cihaz ve VPN muafiyeti uygulanmaz, son etkin yönetici engellenmez; engelin reddi yetki reddi defterine yazılmaz); kişi başına 24 saat ve 7 gün birikimli seri yalnız kaydedilir ve alarm açar (4119 eki 4); kişi 15 dk'da 50'den çok kayıt silerse silme komutları en çok 24 saat durur, öbür işi sürer (kural 5a, varsayılan yalnız kaydet; 24 saatte 150 ve 7 günde 300 silme yalnız kaydedilir; sayım çekirdekte bellekte, `cekirdek/toplu-islem.ts`); 15 dk'da 100'den çok dosya indirme ve rolünün ortalamasının 5 katını (en az 2000) geçen 24 saatlik okuma yalnız kaydedilir ve alarm açar (4119 dilim 4 A, eki 5; liste ve tablo dışa aktarımı istemcide üretildiği için sunucu yalnız dosyayı görür; `cekirdek/okuma-hacmi.ts`); her kural Sistem Ayarları'nda Kapalı / Yalnız kaydet / Engelle. Kayıtlı ortak cihaz (çerezle), VPN aralığı, sunucu ve vekil adresi ile son etkin yöneticinin açık oturumlu cihazı cihaz engelinden muaftır (4119 eki 2). Engellenene tek genel ileti gider (403, neden/eşik/süre yok, yalnız başvuru kodu G-xxxx; 4119 eki 1); ayrıntı yalnız Güvenlik Merkezi'nde. Engel yöneticiden tek tuşla kalkar | `servis.ts cihazEngelleriniYaz`, `cekirdek/cihaz-engeli.ts`, `engel.test.ts` |
| Yetki sertleştirmesi | Güvenlik ayarlarını yalnız `guvenlik.yonet` değiştirir (ayar yazma yetkisi yetmez, 403). Rol yönetme yetkisi veren rolü yalnız tüm yetkileri olan kişi atar. Rol, rolün yetkileri, kişiye ek yetki ya da güvenlik ayarı değiştiren kişiye 24 saatlik pencerede yüksek önemli `yetki-degisimi` alarmı (kaynak denetim değişiklik kaydı); `kisi_islem_kisiti` değişikliği kayıtta olmadığından kapsam dışı | `ayar-tanimi.ts yazmaIslemi`, ayarlar `servis.ts ayarYazmaYetkisiniDenetle`, kişiler `kurallar.ts atamaReddi`, `kurallar.ts yetkiDegisimiBulgulari`; test `yetki-sertlestirme.test.ts`, kişiler `rol-atama.test.ts` |
| Kişi engeli girişi | Kişi engeli parola doğrulandıktan sonra sorulur: yanlış parolayla engel öğrenilmez; atılan hata işlemi geri alır, oturum açılmaz | oturum `uclar.ts kisiEngeliniDenetle`; test `yetki-reddi-engeli.test.ts` |
| Olay günlüğü | Windows'un kendi `eventcreate` aracı, kurum içi, dışarı çağrı değil; hata için dakikada en çok bir olay, kritik güvenlik alarmı ayrı kimlikle (200) her yeni alarmda | çekirdek `olay-gunlugu.ts` |
| Gerçek veri | Testlerde uydurma ad ve 10.0.0.0/8 adresleri | testler |

Açık risk (tarif notu): VPN adres paylaştırırsa (NAT) birçok kişi aynı IP'den gelir; G-03 yanlış alarm, G-20 körleşir.
Muafiyet ayarı boş başlar; VPN'in adres verme biçimi doğrulanmadı. `UYUM-BORCU.md` madde 4.

Açık risk (1369): reddedilen istekler süreç belleğinde en çok bir tarama turu (60 sn) bekler; sunucu bu arada durursa o olaylar kaybolur.
Tampon 5000 olayla sınırlıdır; dolarsa en eskisi düşer. Arayüz kapısının kendi sunduğu (API dışı) adreslere gelen istekler kaydedilmez.

Kurulum notu (Risk N3): ortak kullanılan ofis bilgisayarları Sistem Ayarları > Ortak cihazlar'dan kayıtlı cihaz yapılmalıdır; kayıtsız ortak bilgisayar cihaz engeline (adres taraması, çok adla giriş) muaf değildir ve engellenirse o bilgisayardaki herkes durur.
