# KURAL-TEST: etiket-merkezi

| Kural | Test |
|---|---|
| EM-1 öğe etiketin dışına taşmaz, yazı kutusundan büyük olmaz | `EM-1: hazır şablonların hepsi etiketin içinde kalır` (kurallar.test.ts) |
| EM-2 mm -> nokta yuvarlama | `EM-2: milimetre yazıcı noktasına yuvarlanır` |
| EM-3 Türkçe harf sadeleştirme, QR'a dokunmaz | `EM-3: sadeleştirme yalnız Türkçe harfleri çevirir` |
| EM-4 değeri olmayan alan basılmaz | `EM-4: değeri olmayan alan basılmaz` |
| EM-5 ZPL kaçışı, metin komut açamaz | `EM-5: ZPL alanında ^, ~ ve _ kaçırılır` |
| EM-6 PPLB kaçışı, satır sonu atılır | `EM-6: PPLB metninde tırnak ve ters bölü kaçırılır` |
| EM-7 QR içeriği kod sözlüğüne uyar | `EM-7: örnek QR içerikleri kod sözlüğünde` |
| EM-8 ağ yazıcısı tek IP ve aralık içi; aralık yalnız kurum içi | `EM-8` (iki test, kurallar.test.ts), `EM-U6` |
| EM-9 doğrudan baskı ayar ve aralıkla açılır | `EM-9 ve EM-10` (kurallar.test.ts), `EM-U7` |
| EM-10 pasif, dosya, aralık dışı yazıcı ve deneme dışı şablon basılmaz | `EM-9 ve EM-10`, `EM-U7` |
| EM-11 örnek değer yalnız deneme şablonunda; kayıt yalnız kendi türündeki şablonla | `EM-11` (kurallar.test.ts), `EM-U9`, `EM-U10` |
| EM-12 bir baskıda kayıt x adet en çok 500 | `EM-12`, `EM-U9` |
| EM-13 konum etiketi stok kodu ve LOC önekli QR; 20 karakterlik kod kesilmez | `EM-13`, `EM-U9`, `EM-U10` |
| EM-14 komut dosyası yalnız kullanımdaki dosya yazıcısına, türü uyan şablonla iner | `EM-14` (kurallar.test.ts), `EM-U11` |
| EM-15 lot etiketi stokun lot satırlarını basar; boş alan basılmaz, miktar Türkçe, tarih tesis günü | `EM-15` (kurallar.test.ts), `EM-U12` |
| EM-16 istasyon etiketi istasyonun stok konum kodunu LOC önekiyle basar | `EM-16`, `EM-U12` |
| EM-18 malzeme etiketi kart no QR, ad, stok kodu basar | `EM-18`, `EM-U14` |
| EM-19 mal kabul seçimi lot şablonuyla basılır, deftere lot olarak yazılır; sınır basılan etiket sayısıyla | `EM-11` (kurallar.test.ts), `EM-U14` |
| EM-17 refakat kartı etiketi emrin refakat kartını basar; termin yoksa "yok", basım tesis günü, işlem sırası tek metin | `EM-17`, `EM-U13` |
| EM-20 refakat partisinin kartı (kart #127): emrin kartı, QR `RP:<parti>`, başlık emir no-P sıra, lot satırı (lot no, parti, döküm, sertifika); refakat şablonuyla basılır | `EM-17`, `EM-U16` |
| 2907 D4 (2887 a): refakat kartında revizyon kodu "Rev <kod>" kopya satırında ayrı kutuda (14 karaktere kadar tam), ekranlardaki kodun aynısı (belge-merkezi revKodu), basım anındaki değer; seçim 3B taslağına düşerse kartın revizyonu, o da yoksa boş (Kalite K1); kodsuz üründe ve rota harfiyle basılmaz; Kopya n/N ve karoyla çakışmaz | `EM-17`, `kurallar.test.ts` 2907 D4, `is-emri.test.ts` refakat kartı |
| EM-21 etiket listesi koddaki şablon ve kayıt türleriyle ayrışmaz: her şablon türü ve basılabilen her kayıt türü tam bir "Basılıyor" satırında; yapılacak türün şablonu yok (kart #1292) | `EM-U17` |
| Ekran: etiket listesi sahip modülü menü adıyla, durum ve başka yerdeki baskı yeriyle gösterir | `EtiketMerkezi.test.tsx` |
| Okuma yalnız sayfayı görene | `EM-U1` (etiket-merkezi.test.ts, gerçek PostgreSQL) |
| Çıktı dil, dpi, adet; adet 1-500 | `EM-U2`, `EM-U4` |
| Ekran: seçimler isteğe gider, sınır dışı adet indirmeyi kapatır | `EtiketMerkezi.test.tsx` |
| Yazıcı tanımı yetkisi, sürüm, ad tekil | `EM-U5` |
| Baskı defteri yalnız eklenir, gönderilemeyen baskı "hata" ile yazılır | `EM-U8` |
| Ekran: yalnız ağ yazıcısına gönderim, tekrar kimliği, kapalıysa neden, yetkiye göre düğmeler | `EtiketMerkezi.test.tsx` |
| Kayıttan çıktı istenen sırada, bulunamayan eksiklerde; basılan konum baskıya bağlı ve değişmez | `EM-U9`, `EM-U10` |
| Dosya yazıcısı indirmesi yazıcının diliyle, "indirildi" sonucuyla deftere; tekrar korumalı; `bas` ister | `EM-U11` |
| Lot ve istasyon kayıttan çıktı; konumsuz istasyon eksikte; basılan lot deftere bağlı | `EM-U12` |
| Malzeme karttan; mal kabul bütün lotlarından, deftere lot olarak; lot etiketinde tür adı | `EM-U14` |
| Refakat kartı emirden çıktı; olmayan emir eksikte, iptal emir 409; basılan deftere bağlı | `EM-U13` |
| Refakat partisi kartı stoktan çıktı; iptal ve olmayan kart eksikte; deftere emrin refakat kartı yazılır | `EM-U16` |
| EM-20: raf etiketi RAF önekiyle; kodla aynı ad ve bilinmeyen ölçü basılmaz (#116) | `kurallar.test.ts` EM-20 |
| Raf Fabrika Haritası'ndan; bölüm ve bölme/kat gözlerden; pasif ve olmayan raf eksikte; deftere raf; seçim ucu ve kayıt çıktısı `oku` ister | `EM-U15` |
| Ekran: konum ve raf seçimi toplu ve tek tek, adrese yazılır; konum listesi stok okuması ister; okuması olmayan kartı görmez | `EtiketMerkezi.test.tsx` (#116) |
| Ekran: stok adresi seçili konumlarla açılır, çıkarma adresi günceller, bozuk adres örneğe döner | `EtiketMerkezi.test.tsx`, `kayit-secimi.test.ts` |
| EM-21: hatalı parça etiketi kayıttan; durum karardan (yoksa "Karar bekliyor"); QR parçanın emri (`UE:`) | `kurallar.test.ts` EM-7, `EM-U18` |
| Hatalı parça kaydı Üretim Emirleri'nden; olmayan eksikte; lot şablonu basmaz; deftere `hatali-parca` olarak kayıt kimliği; `oku` olmayan 403 | `EM-U18` |
| EM-22: kalite durum etiketi bakiye satırından; durum satırdan, stok hal adlarıyla; QR lot (`LOT:`) | `kurallar.test.ts` EM-7, `EM-U19` |
| Kalite durumu stoktan (`disari.ts kaliteEtiketleri`); olmayan, lotsuz, boş satır eksikte; lot şablonu basmaz; deftere `kalite-durum` olarak bakiye satırı; `oku` olmayan 403 | `EM-U19` |
| EM-23: sevk koli etiketi Sevkiyat kaleminden; koli başına bir etiket (n/N); koli içi adet elle, yoksa kalemin adedi; QR kalemin emri (`UE:`), emirsizde yok | `kurallar.test.ts` EM-7, `EM-U20`, `EtiketMerkezi.test.tsx` |
| EM-23 ek (5313): müşteri sipariş no emrin siparişinden, revizyon emre seçilenden, lot sevkin kendi çıkışından (çıkmamışsa sevke uygun lotlardan); kayıt yoksa alan ve başlığı basılmaz, çok lotta "Birden çok lot"; QR değişmez; en uzun değer kesilmez | `EM-U46`, `serit.test.ts` 5313, `stok/urun-sevki.test.ts` 5313, `stok/kurallar.test.ts` 5313 |
| EM-23 ek (5323): sevk kolisinde müşteri, kalemin ya da varış noktasının firması; ikisi de yoksa (araca konmamış sevk) emrin siparişindeki müşteri; siparişsiz emirde boş; seçerek basmanın listesi aynı adı gösterir | `EM-U47`, `liste.test.ts` |
| EM-24: koli sayısı yalnız sevk kolisinde (başka türde 400); kayıt x koli x adet sınırı; deftere kalem bir kez | `EM-U20` |
| EM-25: piktogram yazıcıda kutu komutuyla basılır (ZPL `^GB`, PPLB `LO`; bit eşlem yok); ters yazı ZPL `^FR`, PPLB `R`; önizleme aynı biçimleri çizer | `kurallar.test.ts` EM-25, `piktogram.test.ts`, `etiket-piktogramlari.test.ts`, `EtiketMerkezi.test.tsx` |
| EM-26: koşullu öğe (`kosul`) alanı boşsa basılmaz; tanınmayan piktogram değeri basılmaz | `kurallar.test.ts` EM-26 |
| EM-27 (2907, 2907-1 a): refakat kartında 10 işlem satırı (no, ad, yer, işaret; satır aralığı 7 mm); adım başına imza ve elle kayıt kutusu yok (2932); adet kutusu "EMİR ADEDİ"; fazlası son satırda "+N işlem daha"; boş satır kaldıysa çıkış satırı; işaret yalnız fasonda ve çıkışta; lot no siyah bantta, "Parti" yalnız tedarikçi partisi, bölünmüş emir satırı yalnız alt partide | `kurallar.test.ts` EM-17, EM-27, `EM-U16` |
| EM-28: kalite ve hatalı parça kararı karoyla (bekliyor çizgili, kabul beyaz, şartlı/rework/hurda/red siyah); redde kalın çerçeve; sevk kolisinde koli içi girilmeden çok kolide başlık "KALEM TOPLAMI" | `kurallar.test.ts` EM-28, `EM-U18`, `EM-U20` |
| Her şablonun sağ üstünde türün piktogramı; etiket listesinde her türün piktogramı | `kurallar.test.ts`, `EtiketMerkezi.test.tsx` |
| EM-30 (2223-1 a): bekleyen etiketler kaynak kayıttan türetilir (tablo yok); 30 gün geriye; mal kabulde kabulden sonra basılmamış lotlar, kalite durumunda durumu değiştiren yer içi hareketten sonra basılmamış bakiye satırı; kabul girişi kalite bekleyeni açmaz (897 b); `oku` ister | `kurallar.test.ts` EM-30, `EM-U21` |
| EM-31 (2223-4 a): basılmayacak işareti (`etiket_merkezi_atlanan`, yalnız ekleme, kişi ve zamanla) olaydan sonra verildiyse kayıt Basılacaklar'dan düşer; olay işaretten sonraysa yeniden bekler; `bas` ister | `kurallar.test.ts` EM-31, `EM-U22` |
| EM-32 (2223-2 a): depodan emre verilen lotun refakat kartı (açık, birleşmemiş, lotlu refakat partisi; olay lota bağlanma ya da açılış) emrin kartı o andan sonra basılmadıysa bekler; başlık emir no-P sıra | `kurallar.test.ts` EM-32, `EM-U23` |
| EM-33 (2223-2 a): hatalı parça ayrılınca ve rework, hurda ya da red kararıyla bekler; kabul ve şartlı kabul beklemez; olay karar anı yoksa ayrılma anı; Üretim Emirleri'nin son kayıt listesinden süzülür. 4877: bir kısmına karar verilince ayrılan her kararda, kalan son ayrılma anıyla yeniden bekler | `kurallar.test.ts` EM-33, 4877, `EM-U23` |
| EM-34 (2885, 2885-1 a): QR'ın taşıdığı kod bütün etiketlerde QR'ın altına okunur yazı olarak basılır (elle giriş için); altında boş yer varsa QR boyutu değişmez, yoksa QR kendi kutusunda yazı satırı kadar küçülür | `kurallar.test.ts` EM-34 |
| EM-35 (kart 2904): tarayıcıdan vektörel yazdırma yazıcı tanımı istemez; her etiketin öğeleri önizlemeyle aynı yerleşimden (sade değil) döner, deftere yazıcısız `yazdirildi` yazılır, kayıt bağları indirmedeki gibi; bekleyen `gonderildi` ile aynı kuralla düşer; defter kısıtı yazıcısız satırı yalnız bu sonuçta kabul eder | `EM-U24`, `EM-U25` |
| EM-36 (kart 2904): baskı sayfası şablonun mm ölçüsünde, kenar boşluksuz, her etiket adet kez ayrı sayfa; ekran ölçeği uygulanmaz; QR yol olarak (görüntü yok); gövde sınıfı ve @page stili yalnız yazdırma süresince | `EtiketMerkezi.test.tsx` (vektörel yazdırma) |
| EM-37 (3011 a): standart dışı ölçüde tasarım orantılı ölçeklenir (k = en küçük oran) ve ortalanır; yerleşim aynı kalır; ölçü en 10-110, boy 10-300 mm, en çok bir ondalık; dört baskı yoluna (önizleme, indir, ağ yazıcısı, vektörel) aynı ölçü gider; dosya adı ölçüyü taşır; ölçü cihazda şablon başına tutulur | `kurallar.test.ts` EM-37, `EM-U26`, `EM-U26b`, `ozel-olcu.test.ts`, `EtiketMerkezi.test.tsx` EM-U27-U32, `ekran-testleri/etiket-merkezi.spec.ts` |
| EM-38 (3011 a): QR karesi 0,25 mm ya da en küçük yazı 1 mm altına inerse baskı reddedilir (400, en küçük ölçüyle); QR karesi 0,38 mm ya da yazı 1,5 mm altında uyarı verilir, baskı açık kalır; reddedilen baskı deftere yazılmaz | `kurallar.test.ts` EM-38, `EM-U26`, `EM-U30` |
| EM-39 (3071): satır genişliği Archivo harf genişliğiyle ölçülür (normal ve kalın; hiçbir harf 0,6 oranından dar sayılmaz, PPLB için); kutuya sözcük bölmeden sığmayan metin 0,1 mm adımla en çok %60 küçülür; yine sığmayan ad tasarım boyunda kesilir; kod 1,5 mm'ye kadar küçülmeye devam eder, o da yetmezse daha çok harf gösteren boyda kalır; kesilen son satır paragrafın kalanıyla dolar; sayı ile birimi ("6 bölme × 4 kat" dahil) satır sonunda ayrılmaz; QR alt yazısı ölçülen genişlikle ortalanır; hazır şablonlarda metin kutudan taşmaz, simge ve QR ile çakışmaz (standart ve 100x100) | `kurallar.test.ts` EM-39 |
| EM-40 (3074 a): yazıcı denemesi ana etiketten sonra ek etiketler basar: PPLB'de iki kod sayfası (I8,6 = 857 ve I8,E = 1254) ile Türkçe satır, yazı 1-5 için 5 mm cetvelli harf adımı, siyah zeminde ters yazı (R ve LE), sonunda varsayılan kod sayfası (I8,0); ZPL'de ^A0 harf adımı cetveli. Kod sayfası seçen (I8 satırı olan) komut ağ, USB ve indirmede tek baytla, diğer komutlar bugünkü gibi UTF-8 gider | `kurallar.test.ts` 3074 a, `EM-U3`, `EM-U7`, `web-usb.test.ts` 3074 a |
| EM-41 (3124 a): malzeme etiketi (100x50, lot türü varsayılanı; kalite durumu türünde eşi) lotun her dolu bakiye satırı için ayrı basılır, durum bakiyeden okunur; bant: serbest SERBEST, şartlı ŞARTLI KABUL (şart GKK notundan), red RED (GKK reddinde "Tedarikçiye iade"), GKK'lı karar bekliyor HATALI, mal kabulün GKK'ya gönderdiği karar bekliyor MAL KABUL, öteki KARAR BEKLİYOR; hatalı ve red kalın çerçeve; stoğu kalmamış lotta bant ve basım saati basılmaz; GKK satırı GKK özetinden (no, gün, sonuç, NCR), GKK'sız mal kabulde girişte olana göre "Bekliyor" ya da "Gerekmez"; tedarikçi siparişten (fiyat okunmaz); deftere lot bir kez; eski lot ve kalite şablonları bugünkü gibi basar | `kurallar.test.ts` EM-41, `EM-U41` (aynı lot bir belgede iki satırdaysa lot bir kez, eksi bakiye düşer, lot seçiminde ilk mal kabul), `EM-U41b` (bağsız GKK çözücüsünde basılmaz) |
| EM-42 (3598 D4): refakat kartı yeni basımlarda parti kimliğiyle deftere yazılır; bir partinin basımı aynı emrin ötekini kapatmaz; eski emir düzeyli satır verilişten sonra yazıldıysa partiyi kapatmaya devam eder (kurallar.test.ts EM-42, etiket-merkezi.test.ts EM-U45) |
| EM-43 (3598): "çıkmadı" yalnız başarılı sayılan, kayıtlı, işaretsiz ve Basılacaklar penceresindeki baskıda anlamlıdır; işaretli baskı basılmış sayılmaz (kurallar.test.ts EM-43, etiket-merkezi.test.ts EM-U44) |
| EM-44 (4706): malzeme kartı teslim şablonuyla (100x100 form tablosu) basılır, deftere üretim lotunun kart kimliğiyle ve kendi türüyle yazılır; malzeme kartı, refakat kartı ya da lotun sonraki teslim etiketi basıldıysa kart beklemez; okuması olmayan operatör de basar (kurallar.test.ts 4706, stok/malzeme-karti.test.ts) |
| EM-46 (4871): soran istekte son 10 dakikada basılmış kayıt varsa hiçbiri basılmaz (ONAY_GEREKLI, numara, saat, kişi, yazıcı); sorulmadan basılan istek eskisi gibi basar; aynı kaydı aynı anda basan ikinci kişi birincinin yazıcı cevabını bekler | `basim-guvenligi.test.ts` |
| EM-47 (4871): teslim, malzeme kartı, üretim etiketi ve hatalı parçada tekrar basımın sırası ve zamanı etikete `basimIzi` alanıyla verilir (hatalı ve "Çıkmadı" işaretli basım sayılmaz, hatalı parçada karar sonrası sayı baştan başlar); lot, kalite durumu, koli ve açılışta yalnız basım zamanı | `kurallar.test.ts` 4871 |
| EM-48 (4871): seçilip basılmayan kayıt cevapta numarası ve nedeniyle döner; iptal edilen teslimin etiketi basılmaz | `basim-guvenligi.test.ts` |
| EM-49 (4871): tek arama kutusu önekli koddan yalnız gösterdiği kaydı, düz metinden bütün türleri bulur (en çok 8); kayıt yoksa nedenini yazar; bulmak basmaz | `bul.test.ts`, istemci `EtiketBas.test.tsx` |
| EM-50 (4871): yerleşim seçilmez; türün ölçü başına tek tasarımı vardır, cihazın yazıcısı ölçü başınadır; eski tür başına seçimden geçişte teslim etiketinin yazıcısı kalır | `kurallar.test.ts` 4871, istemci `cihaz-yazicisi.test.ts` |
| EM-51 (4871): mal kabulde Basılacaklar satırı ve basım cevabı lot değil çıkacak kâğıdı sayar (lotun dolu bakiye satırı başına bir, dolu satırı yoksa lota bir) | `etiket-merkezi.test.ts` EM-U41, istemci `EtiketBas.test.tsx` |
| EM-52 (4871): hatalı parçada karardan, kalite durumu etiketinde durum değişiminden önceki basım "az önce basıldı" sayılmaz; sonraki sorulur | `etiket-merkezi.test.ts` EM-U21, EM-U23 |
| EM-53 (4871): üretim etiketinin kodu malzeme kodunu değil emrin o malzemedeki üretim etiketlerini bulur; emri göremeyen bulamaz | `dar-basma.test.ts` 4652 D2 |
| EM-54 (5346): hatalı parçanın lotuna malzeme kartı da refakat kartı da basılmaz; numarası ya da eski kartı arama kutusunda hatalı parça etiketini açar. Seçilen lot kartlarının hiçbiri basılamıyorsa cevap her birinin nedenini yazar, baskı kaydı açılmaz | `stok/malzeme-karti.test.ts` 5346 K7, K24, E17, `bul.test.ts` |
| EM-55 (5353): seçerek basmanın listesi yalnız basılabilen kaydı verir: kullanımdaki raf ve yer, teslim yeri açılmış aktif makine, aktif malzeme kartı (hizmet yok), depoda bakiyesi olan lot (üretim lotu, hatalı ayrılan ve birleşen yok); istasyon yeri, zimmet, yoldaki ve bilemedeki yerler Yer listesinde yoktur; ilk 200 kayıt ve toplam döner; sorgu sayısı kayıtla büyümez | `liste.test.ts` |
| EM-56 (5353): "hiç basılmayan" yalnız sayılan baskıya bakar: hata veren, "Çıkmadı" denen ve kalite durumu türüyle basılan sayılmaz, mal kabul belgesinden basılan sayılır | `liste.test.ts`, `etiket-merkezi.test.ts` EM-U41 |
| EM-57 (5353): seçim tür başına en çok 200 kayıttır, süzgeç ve tür değişince durur; düğme, 20 sorusu ve 500 sınırı kayıt değil etiket sayar; az önce basılan sorulur; okutulan kod listede varsa işaretlenir, yoksa nedeni yazılır; aynı seçim aynı istek kimliğiyle yeniden gider | istemci `SecerekBas.test.tsx` |
| EM-58 (5353): Windows yazdırmada kâğıt A4 seçilebilir; etiket gerçek ölçüsünde, bölünmeden, 4 mm kenar payıyla dizilir; sayfa sayısı tasarımın güncel ölçüsünden hesaplanır; sığmayan etikette Bas kapanır, küçültülmez; refakat kartı (100x150) dizilmez; rulo seçiliyse her etiket ayrı sayfadır | istemci `a4.test.ts`, `Yazicilar.test.tsx`, `SecerekBas.test.tsx`, `cihaz-yazicisi.test.ts`, `ekran-testleri/etiket-merkezi.spec.ts` |
| EM-59 (5346 D5): hatalı etiketinin hali bekliyor (Basılacaklar'dadır), basıldı (son ayrılma ya da karardan sonra) ya da basılmadı; terminal bunu okur. Basılamayan hatalı lot cevapta etiketinin kaydını da söyler, Etiket bas sayfası o etiketi tek dokunuşla açar | `kurallar.test.ts` 5346 D5, `stok/malzeme-karti.test.ts` 5346 K7, istemci `EtiketBas.test.tsx` 5346 |
| EM-60 (5353): üretim lotu ve hatalı parça listesi yalnız kişinin emir aramasında gördüğü emirlerin kayıtlarını verir; toplam ve süzgeç adları da öyledir; emir araması yetkisi olmayan boş liste görür | `liste.test.ts` T23 |
| EM-61 (5353): hatalı ya da stoğu olmayan üretim lotu listede durur ama işaretlenemez, nedeni satırda yazar; neden basımın reddiyle aynı okumadan gelir | `liste.test.ts`, istemci `SecerekBas.test.tsx` |
| EM-62 (5353): koli listesi müşteri adı taşıdığı için `sevkiyat.oku` ister, yoksa 403; ekranda tür görünmez. Koli tek tek basılır, hepsini seç yoktur; okutulan koli koli sayısını sorar | `etiket-merkezi.test.ts`, istemci `SecerekBas.test.tsx` |
| EM-63 (5353): hatalı parça listesinde kararı beklenen ile tamir, hurda ve red kayıtları vardır, kabul edilenler yoktur; okutulan kod birden çok kayda uyarsa hiçbiri işaretlenmez | `liste.test.ts`, istemci `SecerekBas.test.tsx` |
| 4891 a: okuması olmayan operatör hatalı parça etiketini basar, indirir, yazdırır; listeden düşüremez, Etiket Merkezi okumaları kapalı kalır | `kurallar.test.ts` 4404 k6, `dar-basma.test.ts` 4891 a |
| 5047 Yazıcı listesinde son düzenleyen yazıcının satırından, açan değişiklik defterinden (hiç düzenlenmemişse satırdan); yazıcının adresi deftere yazılmaz | `etiket-merkezi.test.ts` `5047: ...`; istemci `EtiketMerkezi.test.tsx` `5047: ...` |
