# Kural - test eşlemesi (oee)

| Kural | Tanım | Test |
|---|---|---|
| OE-01 | Takvim aralıklarının yalnız pencereye düşen süresi sayılır | kurallar.test.ts "OE-01..."; oee.test.ts "OE-01, OE-02..." |
| OE-02 | OEE = sağlam standart / planlı; A, P, Q; payda yoksa null, üretimsiz planlı makinede gerçek sıfır | kurallar.test.ts "OE-02..." (iki test); oee.test.ts "OE-01, OE-02..." |
| OE-03 | TEEP aynı payın takvim süresine oranıdır | kurallar.test.ts "OE-03..." |
| OE-04 | Üst düzey ham değerlerin toplamıdır; bilinmeyen üste taşınır | kurallar.test.ts "OE-04..." |
| OE-05 | Kişi payı = makinedeki yüzde / kişinin bütün makine atamalarının yüzde toplamı (kapsam dışı ve listelenmeyen makineler dahil) | kurallar.test.ts "OE-05..."; oee.test.ts "OE-05, OE-07, OE-08...", "OE-05: kişinin payı..." |
| OE-06 | Makine maliyeti = planlı saat x istasyon saat maliyeti | kurallar.test.ts "OE-06..." |
| OE-07 | İşçilik = kişi mesaisi x pay x saat maliyeti; eksikte null | kurallar.test.ts "OE-07..."; oee.test.ts "OE-05, OE-07, OE-08..." |
| OE-08 | Birim maliyet = (makine + işçilik) / sağlam | kurallar.test.ts "OE-08..."; oee.test.ts "OE-05, OE-07, OE-08..." |
| OE-09 | `finans.maliyet-oku` yoksa tutarlar boş, oranlar aynı | kurallar.test.ts "OE-09..."; oee.test.ts "OE-09..." |
| OE-10 | `oee.oku` olmayan 403 | oee.test.ts "OE-10..." |
| Veri eksik | Sayım varken çalışma kaydı hiç yoksa ya da çalışma planlı süreden uzunsa (planlı süre eksik) performans, OEE ve TEEP hesaplanmaz, ikincisinde kullanılabilirlik de; ortalamaya girmez (kodda OE-10 adıyla) | kurallar.test.ts "OE-10:..." (üç test) |
| Standart süre yanlış | Performansı %100'ü aşan makine ortalamada kalır (kullanıcı 22.12, 4675; kodda OE-10b): OEE, TEEP ve üst toplam hızı %100 sayar, performans kayıttaki gibi görünür, makine ve özet uyarı yazar | kurallar.test.ts "OE-10b", oee.test.ts "OE-10b", Oee.test.tsx "standart süresini aşan" |
| OE-11 | Ters ya da 92 günden uzun aralık 400 | oee.test.ts "OE-11..." |
| OE-12 | İş merkezi kısıtlı kişi yalnız kendi merkezinin makinelerini görür | oee.test.ts "OE-12..." |
| OE-15 | Kalite reddi (karar `red`) hurda gibi kalite kaybıdır: kalite = sağlam / (sağlam + hurda + red); karar bekleyen orana girmez (kullanıcı kararı 643 a), adedi (ilk parça bekleyeni ve kararsız hatalı kaydı) `kararBekleyen` alanında oranın yanında döner (4804 a); hatalı ayrılan parça kararı verilince ayrıldığı makinede ve günde hurda, red ya da sağlamdır (4830 a, UE-H6) | kurallar.test.ts "OE-15...", "4804..."; oee.test.ts "OE-15, OE-16..."; uretim-emirleri/oee-verisi.test.ts |
| OE-16 | Çalışma ve sayım vardiya takvimiyle kesişir; takvim dışındaki (vardiya dışı, mola, planlı duruş) OEE'ye girmez, `vardiyaDisi` alanında ayrı döner; aralığın ucundaki sayım içeridedir (kullanıcı kararı 644 a) | kurallar.test.ts "OE-16..."; oee.test.ts "OE-15, OE-16..."; Oee.test.tsx "red adedi..." |
| OE-17 | Pencere sınırına (tesis gece yarısı) denk gelen sayım tek pencereye düşer: sınırda biten vardiya varsa o vardiyanın penceresine, yoksa başlayan pencereye; günlerin toplamı aralığa eşittir | kurallar.test.ts "OE-17..."; oee.test.ts "OE-17..." |
| OE-18 | Pasif makine yalnız pencerede çalışması ya da sayımı varsa listelenir (`aktif: false`) ve toplamlara girer; izi olmayan pasif makine listelenmez | oee.test.ts "OE-18..."; Oee.test.tsx "pasif makine..." |
| OE-19 | Dövizli istasyon ve kişi saat ücreti bugünün kuruyla (finans kur çifti, satış) TRY'ye çevrilir, proje maliyetiyle aynı; kuru olmayan ücret bilinmez (null) ve üst toplamı boş yapar | kurallar.test.ts "OE-19..."; oee.test.ts "OE-19..." |
| OE-20 | Çok günlük pencerede makine-kişi ataması her gün o gün geçerli olanla sayılır (son günle değil): işçilik günlerin toplamı (gün içinde OE-07), kişi payı günlerin takvim süresiyle ağırlıklı ortalaması; ataması olmayan gün işçilik getirmez, hiçbir gün atama yoksa ikisi de bilinmez | kurallar.test.ts "OE-20..."; oee.test.ts "OE-20..." |
| OE-21 | (4924) Makine satırında planlı süreden duruşa giden kısım, en çok süre kaybettiren beş neden ve bütün nedenlerin toplamı; duruş durdurmanın bıraktığı makineye düzeltilmiş nedeniyle yazılır; devam, bitiş, iptal ya da makinede başka işin başlamasıyla biter; makinenin çalıştığı süre kayıp değildir, aynı anda duran iki işte süre ilk durana yazılır; duraklama sayılmaz | kurallar.test.ts "OE-21..."; oee.test.ts "OE-21..."; uretim-emirleri/calisma-devral.test.ts "4924 makine duruşları"; Oee.test.tsx "4924: makine satırı açılınca..." |
| OE-22 | (4924 D3, kullanıcı 24.12) Vardiyası girilmemiş makine (takvimi yok ya da `vardiyaTanimli` false) istasyon, iş merkezi ve tesis toplamına girmez: planlı süre, adet, maliyet, işçilik; adıyla yazılır, raporda ve panolarda sayısı söylenir. Veri eksik sayılmaz. Vardiyası olup tatil olan makine girer. Üretilen adet (toplantı girdisi) bütün makinelerdendir | kurallar.test.ts "OE-22...", oee.test.ts "OE-22...", rapor.test.ts "OE-22...", OeeTekSayfa.test.tsx "OE-22..." |
| Performans alt yazısı | (4924) Standart süre yüzdeyle aynı parçalardan: çalışma x performans, hurda ve red dahil | Oee.test.tsx "4924: Performans kartının..." |
