# NOTLAR: geometri

- Hesap ayrı Node sürecindedir (1427 a): `surec.ts` fork eder, `hesap-sureci.ts` occt-import-js ile okur. IPC `serialization: 'advanced'`:
  dosya baytları kopyalanır ama metne çevrilmez. Port açılmaz.
- Süreç ve kanal `unref` edilir; iş sürerken kanal `ref` edilir. Böylece sunucu kapanışını beklemez, test süreci iş ortasında çıkmaz.
- Döndürülmüş kutu genel en küçük kutu değildir: aday eksen (model eksenleri ve yüzey ana bileşenleri) sabit tutulup dik düzlemde döner
  kumpas yapılır. Bir ekseni adaylardan birine hizalı parçada (prizmatik, döner, ekstrüzyon) kesindir. Vazgeçilen: yalnız ana bileşen
  (kutu gibi parçada eğik sonuç verdi).
- Hacim ve alan üçgen ağındandır: yuvarlatılmış yüzeyde ağ inceliğine bağlı yaklaşıktır (10 mm yuvarlatılmış küpte 946 mm3); ekran "yaklaşık" yazar.
- Kapalılık, aynı konumdaki köşeler birleştirilerek her kenarın iki üçgende olmasıyla anlaşılır (OCCT yüz başına köşe çoğaltır).
- Analiz revizyon başınadır ve özeti taşır: özet değişmişse (aynı revizyon kimliği başka içerik) ekran analizi göstermez.
- Turda geçici hatayla kuyruğa dönen iş aynı turda yeniden alınmaz (`siradakiIsiAl` `haric`).
- Kesin yüz türü (1984; 1923 b, 1983 a): aynı süreçte libcascade (tek iş parçacıklı derleme) dosyayı ikinci kez okur ve her B-rep yüzünün
  türünü, alanını, yarıçapını, eksenini `geometri_yuz`'a yazar. Ölçüler (kutu, hacim, alan) hâlâ occt-import-js ağındandır; libcascade
  okuyamazsa ya da yüz sayısı `YUZ_EN_COK`'u aşarsa analiz yine biter, yüz özeti null kalır. İki wasm aynı süreçte: ilk iş birkaç saniye
  yükleme alır, bellek NIST AP242 modellerinde 0,6-0,9 GB ölçüldü (eşik 2 GB).
- Emscripten nesneleri çöp toplayıcıyla serbest kalmaz: yüz döngüsünde oluşturulan her nesne `delete` ile bırakılır.
- Özellik tanıma (2044, 1923 b): aynı libcascade okumasında yüz komşuluğu (`TopExp.MapShapesAndAncestors`) ve kenar türü
  (`ChFi3d.DefineConnectType`: içbükey, dışbükey, teğet; 1 dereceden küçük kırılma teğet) çıkar; kural `kurallar.ts`
  `ozellikleriTani` saftır. Yüz sırası şeklin yüz dizinindedir (`TopExp.MapShapes`, aynı yüz bir kez); `geometri_yuz.sira` ve
  `geometri_ozellik.yuzler` bu sıradır. Delik derinliği girişten dibe eksen boyudur; çapraz delikle kesilen ya da iki duvardan geçen aynı
  çaplı delik tek delik sayılır (matkap tek geçer); boşluğa bakan uçta dip varsa iki ayrı kör deliktir (4914). Eğik delik de tanınır (eksen yönünden bağımsız; `GEO-OZ9`). Tanınmayan: diş, tolerans (PMI); düzlem pah yalnız iki düzlem arasında. Ölçüler yalnız sentetik modelle denendi; gerçek dosyada oran bilinmiyor.
- Cep ve kanal (4408): aynı okumadan iki ek bilgi alınır: kenarın düzlem yüzün dış sınırında olup olmadığı (`BRepTools.OuterWire`) ve
  yüzün köşe noktaları (derinlik ve boy bunların izdüşümüdür). Satırlar eski beş türden sonra yazılır; süre, kalibrasyon ve imza yalnız
  `temelOzellikler`'i okur, yeni tür eklenince de öyle kalmalıdır. Tanıma değişirse `TANIMA_SURUMU` artırılır: eski modeller kuyruk boşken
  yeniden okunur, analiz ve yüz satırları değişmez (yüzey işaretleri yüz sırasına bağlıdır). 5.436 yüzlü sentetik parçada toplam okuma
  yaklaşık yüzde 3 uzadı. Tanınmayan: boydan boya cep, eğimli duvar, eğri ya da pahlı taban, T kanal,
  bütün yüzleri bspline yazılmış dosya (özet null döner). `ic` cep ve kanalda "delik içinde"dir (göbekteki kama kanalı): karşılıklı iki
  duvarın ağzı iç silindirde ve silindir ağzın karşısını kapatıyor. Konik delik ve kare boşluk bunun dışındadır; dibinden kendinden
  geniş delik geçen dış kanal da yanlışlıkla "delik içinde" sayılır. Yeniden okuma bütün özellik satırlarını yeniler (4914 delik düzeltmesi
  eski modellere de iner); delik, pah ya da radyüs sayısı değiştiyse imza silinir, sonraki imza turu yazar. Gerçek dosyada oran bilinmiyor.
- Montaj ağacı (kart 2109, M1; 2101-1 b): occt-import-js'in aynı okumasından (`root`), ek okuma ve paket yok. Düğümler montajdır, parçalar
  düğümün ağlarıdır; ağ konumları dünya koordinatındadır (yerleşim uygulanmış; paketin CAx-IF as1 örneğiyle ve `montajStep` ile denendi).
  Alt düğümü olmayan tek ağlı düğüm parçanın kendisidir: bazı yazıcılar parçayı düğüm yapar ve ağa genel ad verir (as1_pe_203'te ağ adı
  "SOLID"). Tersi de var: birden çok ağlı düğümde ağ adları genel kalabilir. Bileşen listesi okumada hesaplanır (ad ve döndürülmüş kutu,
  hacim). Alt montajın kendisi bileşen listesinde satır değildir; adedi ağaçtan sayılır. Yerleşim dönüşümü (matris) tutulmaz; patlatma
  (2098 H3) için dünya kutusu var. Ölçüler yalnız öneri (2101-2 b): gerçek montaj dosyasıyla denenmedi.
- Dosya sağlık raporu (kart 2143, 2140-1 a): aynı libcascade okumasında `ShapeAnalysis_FreeBounds` (0,001 mm dikiş) açık kenar ve sınırı,
  `BRepCheck_Analyzer` şekil ve (şekil geçersizse) yüz geçerliliğini, `BRep_Tool.Tolerance` en büyük kenar toleransını, kenar boyu kısa kenarı,
  STEP'te `FileUnits` dosya birimini verir; IGES birimi global bölümden saf kuralla okunur. Ölçüm okuyucunun kendi onarımından sonradır:
  STEP okuyucusu (FromSTEP sırası) yüzeyi kenardan kaymış yüzü geçerli yapar ama kenar toleransını kayma kadar büyütür (5 mm kaymada 5 mm
  ölçüldü); bu yüzden tolerans bulgudur. Onarımdan sonra geçersiz kalan yüzü üreten sentetik dosya bulunamadı: geçersiz yüz yolu yalnız saf
  kural testiyle denendi. Değerlendirme (`saglikDegerlendir`) okumada yapılır, eşikler kayıtta değil kuraldadır. Sağlık ölçümü yüz
  sınırından (`YUZ_EN_COK`) bağımsızdır. Gerçek dosyayla denenmedi.
- Talaştan süre (3278; 1195 c): saf kural, okumada hesaplanır, tabloya yazılmaz. Parça hacmi ağ hacmidir (yaklaşık); ham ilk stok önerisi,
  yoksa döndürülmüş kutu + pay. Katsayılar kaynakla ve VARSAYIM olarak `kurallar.ts`'te; kalibrasyon (gerçekleşen süre) ve ISO grubunun
  kaliteden okunması sonraki dilim. Kurgu DEVIR dışı proje dosyasında (`devir-heylit/3278/KURGU.md`).
- Süre kartı rota karşılaştırması (3278 görünüm d): talaşlı adımlar rotanın `disari.ts`'inden çözücüyle gelir, bağ `kablolama.ts`'te (ADR 0006
  madde 6). Yalnız işlem süresi karşılaştırılır (hazırlık ve değişim hariç); fark hesaplanmaz, kalibrasyonun girdisidir.
- Şekil imzası (4405, CAPP K1; 1196 a değişti): `geometri_sekil_imzasi` analizden türer, `geometri-imza` işi (60 sn, tur başına 200) yazar.
  Vektör 13 boyut: b/a, c/a, log boy, doluluk, yüzey yoğunluğu (ölçü), dönel, dört yüz grubu alan payı, delik/pah/radyüs sayısı (log).
  Ağırlıklar VARSAYIM (gerçek aileyle denenmedi); kural değişince `IMZA_SURUMU` artar, eski imzalar kendiliğinden yeniden yazılır.
  Analiz aynı revizyonda yeniden hesaplanınca `analiz_zamani` eskir. Aday listesi her istekte bellekte sıralanır (kart sayısı binlerde varsayıldı).
- Özellik özeti (4406, CAPP K2): `malzemeOzellikOzeti` proses ön rotasının operasyon önerisine şekil girdisidir; kayıt tutmaz. "Tanıma yapıldı"
  `ozellikCevabi` ile aynı kaynaktır (analiz bu dosyanın ve yüz özeti var); yoksa özet null ve durum `ozellik-yok` (Risk k1: `ozellikSayilari`
  iki durumda da `{}` döner, `?? 0` kalıbı burada kullanılmaz). Parça tipi süre başlangıç katsayısıyla aynı `parcaTipi` işlevinden (ham pay ayardan).
- Süre özeti (4407, CAPP K3): `malzemeSureOzeti` proses süre önerisinin parça toplamı kontrol satırıdır; operasyona yazılmaz (1195 c). Model seçimi
  `malzemeOzellikOzeti` ile aynı; tahmin `sureTahminiOku` ile aynı (pay ayardan, ISO sınıftan ya da P). Kalibre aralık varsa o, yoksa başlangıç
  katsayılarıyla aralık (kalibre false, n 0); talaş hesaplanamazsa null. Yetki denetlemez, çağıran geometri.oku ister.
