# ADR 0003 — İşlem tabanlı yetki ve giriş beklemesi

Durum: kabul edildi (06.10.2026). ADR 0002'nin 2., 7. ve 8. maddelerini ve 4. maddesindeki kilit
kuralını değiştirir. 4. maddenin okuma uçları için hükmünü ADR 0007 değiştirir. 8. maddedeki saklama süresini "Ek: giriş denemesi saklama" değiştirir. 7. maddedeki "hesap kilidi yoktur" hükmünü
"Ek: hesap ve cihaz kilidi" değiştirir (1534 a, 01.11.2026; karar 14.10.2026). 3. maddedeki "Kişiye özel yetki yoktur" hükmünü
"Ek: kişiye verilen ve kişiden alınan işlem" değiştirir (3172 a, 13.11.2026). Rolün ekrandan açılması "Ek: ekrandan açılan rol"dedir (4692, 22.12.2026).

## Bağlam

Sayfa + düzey + yetenek modeli üç ayrı soruyu tek ölçüye bağlıyordu: menüde ne görünür, hangi veri
okunur, hangi eylem yapılır. Sayfası olmayan ama veri işlemi olan kullanıcı (kayıt giren ama stok
sayfasını görmeyen operatör) tarif edilemiyordu; kişiye özel satırlar rolü eziyordu; yönetici kodda
ayrı bir daldı. Hesap kilidi ise kullanıcı adını bilen herkese o kişiyi 15 dakika dışarıda bırakma
imkânı veriyordu.

## Karar

1. **Yetki birimi işlemdir:** `<modül>.<eylem>` (`saglik.ayrinti-oku`). Modülün işlemleri
   `paylasilan/islemler/<modül>.ts` dosyasındadır; `paylasilan/islemler.ts` hepsini toplar.
2. **Uç üç türden birini bildirir:** kayıtlı bir veri işlemi, `'acik'` (kimlik istemez) ya da
   `'oturum'` (yalnız giriş ister). Kayıtlı olmayan işlem derlenmez ve tanım anında hata verir.
   Yetki denetimi doğrulamadan önce koşar.
3. **Yetki yalnız rollerle verilir.** Bir kişi birden çok rol alır; yetkisi rollerinin birleşimidir.
   Kişiye özel yetki yoktur. Rol-işlem matrisi veritabanındadır (`rol_islemi`); kayıtlı olmayan
   satır yetki vermez.
4. **Menü ayrı işlemdir.** Her sayfa kendi `sayfa.<ad>` işlemini taşır; menü bunlardan süzülür. Veri
   işlemi menüyü, sayfa işlemi veriyi getirmez; uç `sayfa.*` isteyemez. Alt yol üst sayfanın
   işlemine bağlıdır.
5. **Yönetici kodda özel durum değildir.** Roldeki `yonetici` bayrağı "kayıtlı bütün işlemler"
   demektir; işlemler kimlik yüklenirken verilir, `rol_islemi` satırı gerekmez. Yetki denetimi ve
   istemci yalnız işlem listesine bakar. Kayıtlı her işlemin yöneticide olduğunu bir test ölçer.
6. **Girişi olan kişinin en az bir rolü olur;** kural veritabanında tetikleyiciyle tutulur.
   Kullanımdaki rol silinemez.
7. **Hesap kilidi yoktur; bekleme vardır.** Aynı kullanıcı adı ve aynı IP için art arda n hatalı
   denemeden sonra 2^(n-1) saniye beklenir (1, 2, 4, 8…; en çok 60). Bekleme dolmadan gelen deneme
   parolaya bakılmadan 401 ile reddedilir, kalan süreyi söyler; kaydedilmez ve sayılmaz. Doğru giriş
   o çiftin sayacını sıfırlar. Aynı çiftten aynı anda yalnız bir deneme yürür: kilidi alamayan istek
   veritabanı bağlantısı tutarak beklemez, kullanıcıya ve parolaya bakılmadan, kayıt yazılmadan 429
   `COK_ISTEK` döner. Kilit anahtarı kriptografik özettir (çakışan ad üretilemesin diye).
8. **Deneme kayıtları 30 gün sonra silinir;** silme parolaya bakılan giriş denemesi sırasında koşar. `giris_denemesi`
   veritabanında korunur: güncelleme ve boşaltma reddedilir, silme yalnız 30 günden eski satırda
   kabul edilir. `denetim_kaydi` yalnız ekleme kabul etmeyi sürdürür.
9. **İstemci, sunucu iletisi olan her hatada o iletiyi gösterir;** 500'ün iletisi geneldir. Sunucuya
   ulaşılamadığında ekran kendi iletisini gösterir.

## Sonuçlar

- On bir yerleşik rol vardır (06.10.2026): yönetici, müdür, kalite, planlama ve proje, operatör, insan
  kaynakları, satın alma, muhasebe ve finans, idari işler, CAM, depo. Yalnız yönetici bayraklıdır; müdür
  kişi ve rol yönetimi ile sistem ayrıntısı dışındaki var olan işlemleri alır; depo ek rol olarak verilir.
  Onaylı rol x işlem matrisi göçle yüklenir (`20261006092612_kisiler_roller.sql`).
- Yeni işlem modülün işlem dosyasına eklenir; yönetici dışındaki rollere göçle verilir.
- Yetenek dosyası ve sayfa düzeyi kalktı. Eski dört yeteneğin karşılığı olan işlemler, ait oldukları
  modüller yazılırken kaydedilir.
- İstasyona bağlı kullanıcının kapsamı işlem değil veri süzgecidir; ilgili modülle gelir.
- Sunucu vekil arkasındaysa bütün istekler tek IP görünür ve bekleme herkesi birlikte etkiler;
  yayın kurulumunda gerçek istemci adresi sunucuya iletilmelidir.

## Açık konular

- Depocu ve istasyon sorumlusu rolleri ile okuma işlemlerinin birleştirilmesi: stok ve istasyon
  modülleri yazılırken.
- Alan daraltma (role göre gizlenen alan): ilk daraltılacak alanı olan modül yazılırken.
- Rol ve kişi yönetimi uçları ve ekranı; "en az bir yönetici kalır" kuralı onlarla girer.

## Ek: cihaz profili (30.10.2026, kart #1358; kararlar 1339 a, 1341 a, 1347 a, 1355 a, 1356 a, 1361 a)

Telefon ve ortak cihaz sisteme rolünün tamamıyla girmez. Kişinin yetkisi **rolü ile bulunduğu cihazın profilinin kesişimidir**;
yönetici de dahildir: telefonda ele geçen parola dar kalır.

- **Profiller:** Tam (bugünkü davranış, sınır yok), İstasyon (ortak cihaz: kart + PIN, çıkışta kalan yerel veri) ve Telefon. İstasyon
  ve Telefon'un açık sayfa listesini yönetici düzenler; ilk liste Üretim Terminali, kuyruk ve Stok Merkezi'dir (QR okutma).
- **Cihazı sunucu tanır:** istemcinin beyanı (tarayıcı adı, ekran genişliği) bir ayarla değiştiği için kullanılmaz. Profil ortak
  cihaz kaydının (kart #739) HttpOnly çerezinden her istekte okunur; kayıtlı cihaz atanmış profilini, kayıtsız cihaz ayardaki profili
  alır. Kısıt yalnız kayıtsız cihaz en dar profile düşerse gerçektir (1341 a): ayar geçiş için Tam başlar, ofis bilgisayarları
  kaydedilince Telefon'a çevrilir. Çerezi silinen ofis bilgisayarı Telefon'a düşer ve yeniden kaydedilir.
- **Profil yönetimi yalnız Tam profilli cihazdan:** profil sayfaları, cihaza profil atama ve kayıtsız cihaz ayarı. Telefondan kendini
  kaydeden yönetici profil seçemez; cihaz profilsiz kalır ve kayıtsız cihaz profilini alır.
- **Denetim yerleri:** oturum işlem listesindeki sayfa işlemlerini profile göre süzer (menü ve sayfa yetkili uçlar birlikte daralır).
  Veri işlemleri süzülmez; Telefon'un modül sınırı ve dosya türü kapısı (PDF, 3B, DXF, çizim önizlemesi; 1339 a) çekirdekteki uç
  katmanındadır. Talimat fotoğraf ve videoları telefonda yalnız görüntülenir (1355 a); dosya tarayıcıya indiği için bu kesin engel değildir.
- **Telefonda okunan belgeler** (4886, 25.12.2026): Telefon profilinde Belge Merkezi'nin prosedür ve talimat listesi ile belge bilgileri
  okunur; dosya, yazma ve modülün öteki uçları kapalı kalır. Şirketin yüklenen formları aynı listenin parçasıdır, onların da listesi ve
  bilgileri okunur (5680 a, 30.12.2026). Kişinin kendi kayıtlı liste görünümleri de okunur (5240, 27.12.2026):
  yalnız telefonda açık listeler için, yalnız okuma.
- **İstasyonda boşta süre 15 dk** (1356 a). Terminal sürekli sorduğu için ekran açıkken sunucu sayacı dolmaz; istemci kendi boşta
  çıkışını yapar, sunucudaki süre ekran kapandığında kalan yedektir.

Sonuç: ekran fotoğrafı engellenmez; PDF/3B kısıtı dosyanın cihaza inmesini önler, görüntünün kopyalanmasını önlemez.

## Ek: giriş denemesi saklama (30.10.2026, kart #1376; karar 1373 a)

8. maddedeki 30 gün saklama süresi **365 gün** olur: "kim, ne zaman girdi" sorusu geriye bir yıl cevaplanır. Silme yine parolaya
bakılan giriş denemesi sırasında koşar. Veritabanı koruması değişmez (30 günden genç satır silinmez, güncelleme ve boşaltma
reddedilir); saklama süresi korumadan uzun kaldığı sürece temizlik korumaya takılmaz.

Sonuç: giriş denemesi kullanıcı adı ve cihaz adresi taşır; bu kişisel veri bir yıl durur (kullanıcı kararı). Oturumdaki cihaz
adresinin 30 gün sonra boşaltılması (386 a, 398 a) ayrı kuraldır, değişmez.

## Ek: hesap ve cihaz kilidi (karar 14.10.2026 ve soru 66; ADR'ye yazımı 1534 a, 01.11.2026)

7. maddedeki artan bekleme kullanıcı adı ve IP çiftine göredir; farklı cihazlardan dağıtık deneme ve ortak tabletten adları sırayla deneme
onu aşar. Bu yüzden beklemeye iki sınır eklendi:

- **Hesap kilidi.** Bir kullanıcı adına bütün cihazlardan, son başarılı girişten ve son kilidin başından beri art arda 10 hatalı deneme adı
  15 dakika kilitler. Ad yabancı anahtar değildir: olmayan ad da kilitlenir, kilit hesabın varlığını ele vermez. Kilitler
  `GET /oturum/kilitler` ile görülür, `POST /oturum/kilitler/:id/ac` ile açılır (`kisiler.rol-yonet`).
- **Cihaz sınırı.** Bir cihazdan bütün adlara 15 dakikalık pencerede 20 hatalı deneme o cihazı pencerenin en eski denemesi düşene kadar
  girişe kapatır. Başarılı giriş sayacı sıfırlamaz. Sayılar varsayımdır.
- Sınırlar parola, PIN ve kart + PIN girişinde ortaktır (ADR 0012 eki).
- Kod: `sunucu/moduller/oturum/kurallar.ts` (`HESAP_KILIDI_ESIGI`, `CIHAZ_SINIRI`), göç `20261014220800_oturum_hesap_kilidi.sql`.

Sonuç: hesap kilidi, adı bilen herkese o kişiyi 15 dakika dışarıda bırakma imkânı verir (Bağlam'da kilidin kaldırılma gerekçesi); kilit
açma yetkisi ve dağıtık denemeye karşı koruma bunun karşılığıdır.

## Ek: kişiye verilen ve kişiden alınan işlem (13.11.2026; kart #1233, kart 3166; kararlar 3166 a, 3172 a)

3. maddedeki "kişiye özel yetki yoktur" hükmü kişiye ek işlemle (#1233) fiilen değişmişti; kişiden işlem alma (3166 a) ile kural olarak yazıldı:

- **Kişinin işlemleri** rollerinin işlemleri, artı kişiye verilen ek işlemler (`kisi_islemi`), eksi kişiden alınan işlemlerdir (`kisi_islem_kisiti`).
- Alma rol matrisini (`rol_islemi`) değiştirmez; yalnız o kişiyi etkiler. Kimlik her istekte yüklendiği için açık oturumdan hemen düşer.
- Ek işlem kısıta üstün gelmez: ikisi birden varsa kişi yapamaz; ek yeniden verilince kısıt kalkar.
- Bayraklı rolde kısıt etkisizdir; bayraklı kişiye kısıt konamaz.
- Devredilmez işlemler (`kisiler.rol-yonet`, `kisiler.parola-degistir`, `kisiler.oturum-kapat`, `guvenlik.oku`, `guvenlik.yonet`) kişiye verilmez, kişiden alınmaz.
- Yalnız bayraklı rol sahibi verir ve alır (`kisiler.rol-yonet`); her verme ve alma denetim kaydına yazılır.
- Kod: `sunucu/moduller/kisiler/kurallar.ts#kisitReddi`, `sunucu/moduller/kisiler/sorgular.ts#kisitsiz`, göçler `20261014094901_kisiler_kisi_islemi.sql`, `20261113135700_kisiler_islem_kisiti.sql`.

Sonuç: yetki rol tablosundan tek başına okunmaz; kimin neye yetkili olduğunu `npm run yetki-matrisi` (kişi ekleri ve alınanlarla) gösterir.
Bilinen boşluk: rol değişince kişiden alınan işlem kayıtta kalır; yeni rolde aynı işlem varsa orada da alınmış sayılır (ayrı kart adayı).

## Ek: ekrandan açılan rol (22.12.2026; kart 4692)

Yerleşik roller göçle gelir. Bunlara ek olarak rol, Ayarlar > Yetkiler ekranından da açılır:

- **Kim:** yalnız bayraklı rolü taşıyan kişi açar, düzenler ve siler (`kisiler.rol-yonet` ve sunucuda ayrıca bayrak denetimi). Rol açmak yetki dağıtmaktır; matrisi değiştirmekle aynı kişidedir.
- **Ne açılır:** boş rol ya da var olan rolün kopyası. Kopya o anda kayıtlı işlemleri alır; sonra iki rol birbirinden bağımsızdır, kaynağa sonradan eklenen işlem kopyaya geçmez. Ekran aradaki farkı gösterir.
- **Yönetici bayrağı ekrandan verilemez.** Açılan rolde `yonetici` ve `yerlesik` SQL'de sabit false'tur, gövdede gelen bayrak 400 olur; bayraklı rol kopyalanmaz.
- **Görünüm yetki değildir.** Menü ve ana sayfa rol koduna bakar; kopya, kaynağın yerleşik kodunu `gorunum_kodu` olarak taşır. Sunucuda hiçbir yetki kararı bu alana bakmaz.
- **Ad ve kod:** ad bütün rollerde tekildir. Kod `ozel_<ad>_<numara>` biçimindedir, ad değişince değişmez, silinen rolün kodu yeniden verilmez.
- **Silme:** yerleşik rolün adı değişmez, kendisi silinmez. Özel rol bir kişide ya da bir ayarda (onay basamağı, bildirim, klasör, form, sorumluluk matrisi, mesai dışı muafiyet) duruyorsa silinmez ve yerleri yazılır. Rolü gösteren anahtarlar bu yüzden satırı kendiliğinden silmez.
- Kopyalanmayan: rolün başka ekranlardaki seçimleri (yukarıdaki ayarlar).
- Kod: `sunucu/moduller/kisiler/ozel-rol/kurallar.ts`, `sunucu/moduller/kisiler/ozel-rol/servis.ts`, göç `20261222112000_kisiler_ozel_rol.sql`.

Sonuç: rol listesi artık kodda bilinen kümeyle sınırlı değildir; rol koduna bakan yeni kural özel rolü de düşünmelidir (`gorunumRolKodlari` ya da işlem). Göçle yerleşik role verilen yeni işlem özel role kendiliğinden gelmez.
