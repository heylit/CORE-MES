# Kural ve test eşlemesi (bu turda yazılanlar)

| Kural | İzinli test | Reddedilen test |
|---|---|---|
| Başlamamış emre sayım bekler, başlayınca yazılır | yansima.test.ts "başlamadan gelen sayım reddedilmez, bekler" | yansima.test.ts "başlamayan emre sayım yazılmaz: başlama kaydı gelmezse bekler" |
| Sıralama saf kuralı | kurallar.test.ts `yansimaSirasi` (öne alma) | aynı test: arada başka olay varsa öne alınmaz |
| Bakım planını yalnız bakım ve yönetici yazar | guvenlik.test.ts "periyodik bakım planını yalnız bakım ve yönetici yazar" (maint 200, amir lastAt 200) | aynı test: amir plan 403, belge değişmez |
| Yayın ve geri çekme yalnız planlama, hazırlık, yönetici | guvenlik.test.ts "paketi yayınlamak ve geri çekmek..." | aynı test: kalite 403 |
| 4713: iş paketinde kalite onayı yoktur; eski onay kaydı ve eski onay ayarı yayını durdurmaz | guvenlik.test.ts "4713: eski onay kaydı ve eski onay ayarı..." (planlama ve hazırlık yayınlar, kayıtlı alanlar aynen kalır) | guvenlik.test.ts "4713: paketin eski onay alanlarını..." (gelen değer düşer; kalite, amir, operatör, bakım 403); kurallar.test.ts "4713: paketin eski onay alanları..." |
| Sonuç sayımı yalnız operatör, amir, yönetici | guvenlik.test.ts "operatör sonucundaki sayım ve durumu..." | aynı test: hazırlık ve kalite 403 |
| AR-BI-1: biten işin (sonuç `state: 'done'`) sayım ve durumu yönetici dahil değişmez (kart #1194) | guvenlik.test.ts "AR-BI-1: ..." (bitmeden sayım değişir; bittikten sonra ölçüm ve not yazılır); istemci biten-is.test.ts (sayaç yalnız biten ve boş işte kapalı) | aynı test: operatör, amir, yönetici için sağlam ±1, hurda ±1, baseGood, durum 403. Mutasyon: `bitmisIsReddi` hep false dönünce test kırmızı (DOĞRULANDI, yerelde) |
| AR-BI-2: TMI'de biten emrin paketi okumada `tmi.bitti` taşır; terminal işi biten işlere alır, sayacı kapatır (kart #1194) | yansima.test.ts "AR-BI-2: ..." (liste ve tek okuma bitti, okunan sürümle yazım yazildi); istemci biten-is.test.ts (tmiBitti, bitenleriAyir) | aynı test: açık emrin paketi bayrak taşımaz |
| Hurda -1 TMI'ye düzeltme olarak yansır (kart #1194) | yansima.test.ts ilk test (hurda 2, sonra nedensiz -1: TMI hurda 1) | uretim-emirleri UE-HD-1 |
| #243 listesi `arkon.yansima-oku` ile | yansima.test.ts "TMI'ye yazılamayanlar listesi" (yönetici 200, süzgeç, sayfa) | aynı test: işlemsiz operatör 403; istemci TmiYansimalari.test.tsx |
| Kuyruk öğesi yalnız sahibinin oturumunda gider | istemci kuyruk.test.ts (aynı kişi, sahipsiz eski öğe) | aynı dosya: başka kişi gönderilmez |
| Sunucu reddi bildirilir | istemci baglanti.test.ts (400/403/413/429 yazımda ileti) | aynı dosya: GET, 401, 404, 409, günlük, oturum susar |
| Sözleşme: `uretim-emirleri/disari.ts` | uretim-emirleri-sozlesme.test.ts (7 test, her fonksiyon izinli) | aynı dosya: YETKI_YOK, kapsam dışı, CAKISMA, DOGRULAMA |
| #243 listesinde veri kapsamı, kişi ve iç hata yok | yansima.test.ts "listesinde veri kapsamı" (kendi iş merkezi görünür, kapsamsız kişi hepsini görür) | aynı test: kapsam dışı ve konumsuz kayıt yok, sayı süzülü, `kisi` ve `sonHata` yok |
| Bekleyen sayım olayları tıkamaz | yansima.test.ts "ertelenen sayım olayları biriktirmez" (başlamadan sonra sayımlar sırayla yazılır) | aynı test: planlı emre duraklatma reddedildi; "başlamayan emre sayım yazılmaz" |
| queued duraklatmadır | yansima.test.ts "kuyruğa alma (queued) duraklatmadır" (duraklar, istasyon yeni emri başlatır) | aynı test: kuyruğa almadan ikinci emir reddedilir; yetkisiz kişinin kuyruğa alması reddedildi |
| Dolu ölçüm yalnız kalite ve yöneticide | guvenlik.test.ts "numune isteğinde operatör ve amir boş ölçüm alanını doldurur" | aynı test: operatör, amir ve hazırlık değiştirme ve silmede 403 |
| Silmede sürüm zorunlu | guvenlik.test.ts "silmede sürüm zorunludur" (doğru sürüm 200); istemci baglanti.test.ts (taban gider) | aynı test: sürümsüz 400, eski sürüm 409 |
| Arızada açan çağrıyı açandır | guvenlik.test.ts "çağrıdan açılan arızada açan" | aynı test: çağrısız ve kaydı olmayan çağrıda yazan kişi |
| İletiler kapsamla süzülür | guvenlik.test.ts "iletiler kapsamla süzülür" (kendi iş merkezi, kod taşımayan ve silinmiş paket iletisi gelir; kapsamsız kişi hepsini alır) | aynı test: başka iş merkezinin çağrısı, numunesi, paketi, iş emri no'su ve tanımsız kod gelmez; kapsam dışına gönderim 403 |
| Gerçek PCD çizimi geçer | guvenlik.test.ts "gerçek flanş çizimi" (paket yazılır, aynen okunur) | aynı test: PCD çemberine `onload` 400 |
| Saklanmış güvensiz çizim okumada dönmez | guvenlik.test.ts "yazım denetiminden önce saklanmış güvensiz çizim" (temiz belge aynen); kurallar.test.ts "okumada güvensiz çizim ayıklanır" | aynı testler: hazır sonuç atılır, öteki svg boş, liste ve çakışma cevabı da süzülü, saklanan satır değişmez |
| Aynı sayım iki kez yazılmaz (yeniden deneme) | yansima.test.ts "aynı satır iki kez denendi, emirde tek sayım var" (yazdıktan sonra hata veren 5 deneme TMI'de iz bırakmaz; yeniden deneme yazar) | aynı test: ikinci yeniden deneme 409; "eşzamanlı iki istekte" biri 409, tek sayım |
| Yalnız `hatali` ve yalnız işlemle yeniden kuyruğa | yansima.test.ts "izni ve ret" (işlemli kişi alır); kurallar.test.ts `yenidenDenemeReddi`; istemci TmiYansimalari.test.tsx (düğme yalnız hatalı satırda) | aynı test: operatör ve hazırlık 403, reddedildi, bekliyor, eşlenemedi 409; istemci: işlemsiz kişide düğme yok |
| Durum kaydında sıra koruması | yansima.test.ts "sıra koruması" (sonrası yazılmamış duraklat yazılır) | aynı test: sonraki durdur yazılmışsa 409, emir durdu kalır |
| Yeniden denemede veri kapsamı | yansima.test.ts "veri kapsamı listedekiyle aynı" (kendi iş merkezi yazılır) | aynı test: başka iş merkezinin satırı 404, satır ve emir değişmez |
| Okuma uçları sayfa.arkon ister | arkon.test.ts "uç tanımı" (7 okuma ucu `biri: sayfa.arkon`); "her uç" rollü kişi 200 | aynı test: sayfası olmayan Arkon rollü kişi 7 okuma ucunda 403 |
| Kişi listesi yalnız kisiler.oku olana | arkon.test.ts "Arkon kişi listesi" (yönetici ve kisiler.oku eklenmiş operatör bütün listeyi alır) | aynı test: operatör yalnız kendini, rolsüz 403 |
| Kişi listesinde pasif ve girişsiz kişi yok (toplu rol okuması) | arkon.test.ts "pasif ve girişsiz" (aktif ve yeniden aktif yapılan kişi listede) | aynı test: pasife alınan ve girişsiz Arkon rollü kişi listede yok |
| Bekleyen yansıma istek olmadan yeniden denenir; her deneme satırda zaman ve sonuç bırakır | yansima.test.ts "arka plan işi: bekleyen satır yeni kayıt gelmeden yazılır", "emir kilidi" (kilit bırakılınca yazılır) | aynı testler: aralığı dolmamış satır ve kilidi tutulan emir denenmez |
| İz bırakmayan TMI yazımı olmaz | yansima.test.ts "iz bırakmayan yazım olmaz" (iz yazılınca komut kalır) | aynı test: iz yazılamazsa (kısıt sınıfı hata) TMI sayımı geri alınır |
| TMI içinde Arkon yalnız TMI'ye bağlanır (TD) | istemci baglanti.test.ts "başka sunucuya istek gitmez" (aynı kökenin dosyası, sanal adres) | aynı test: başka köken 403, gönderilmez; "adres ayarı her açılışta" |
| İş değiştirmede çalışan eski iş duraklatılır (TA1, T1) | istemci is-gecisi.test.ts "çalışan işten başka işe"; yansima.test.ts "iş değiştirme (TA1)" (paused sonra running, ikisi yazıldı) | is-gecisi.test.ts: çalışmayan, aynı ve boş iş duraklatılmaz; yansima.test.ts: duraklatmasız ikinci başlatma reddedilir |
| TMI'ye yazılamayanlar listesinde beklenen türler gizlenir, tür başına sayılır, silinmez (TA2) | yansima.test.ts "ayıklanır (TA2)" (görünür satırlar listede; gösterilince türüyle gelir); istemci TmiYansimalari.test.tsx "gizlenen türler sayısıyla" | aynı testler: gizli satır varsayılan listede yok, tabloda duruyor |
| Bitmiş emre yeniden gelen bitirme ret değildir (T2) | yansima.test.ts "bitmiş emre yeniden gelen bitirme (T2)" | aynı test: planlı emre bitirme "reddedildi", emir değişmez |
| STEP okuyucunun `unsafe-eval` izni yalnız çalışan cevabındadır (TBw) | istemci sun.test.ts "STEP okuyucu çalışanı (TBw)" (kendi zorlayıcı ilkesi); step-calisani.test.ts (istek ve sonuç eşleme) | aynı testler: okuyucu dosyası, başka kütüphane ve sayfa izni almaz; çalışan açılamazsa kurulum düşer |
| Adımı olmayan paket yayınlanamaz (T5) | guvenlik.test.ts "adımı olmayan paket yayınlanamaz (T5)" (adımlı yayınlanır, sürümü değişmeyen düzenleme geçer) | aynı test: taslaktan yayın, yönetici dahil, yeni paket ve adımsız yeni sürüm 400; paket değişmez |
| Örnek düğmesi yalnız verisi sayfada olan örnekte (TB2) | istemci ornekler.test.ts (verisi olan örnek ve yerleşik çizim) | aynı test: verisi olmayan örnek ve eksik ikili örnek yok |
| PDF betik çalıştırmadan açılır (CVE-2024-4367 önlemi) | istemci pdf-guvenlik.test.ts (`pdfOpen` pdfjs'e `isEvalSupported: false` verir) | aynı test: seçenek kalkınca ya da açılınca kırmızı (mutasyonla ölçüldü) |

Mutasyon: sayım ertelemesi satırı silinince 3 test, `alanYetkisiReddi` çağrısı silinince 4 test kırmızı (DOĞRULANDI, yerelde).

2. tur mutasyonları (DOĞRULANDI, yerelde): kapsam izinli koşulu silinince 1, bekleyen sayımda durunca 2, ters sırada yazınca 1, ret türü ayrımı kalkınca 1, dolu ölçüm denetimi kapanınca 1, sürümsüz silme kabul edilince 1, açan çözümü kalkınca 1 test kırmızı.

3. tur mutasyonları (DOĞRULANDI, yerelde): ileti okuma süzgeci kalkınca 1, gönderim denetimi kalkınca 1, kod taşımayan ileti de süzülünce 1, tek okumada çizim denetimi kalkınca 1, hazır sonuç atılmayıp yalnız svg boşalınca 2, ayıklanan gövde kullanılmayınca 1 test kırmızı.

3. tur N2 mutasyonları (DOĞRULANDI, yerelde): `hatali` koşulu (kural ve UPDATE) kalkınca 3, satır kilidi ve UPDATE koşulu kalkınca 1 (eşzamanlı), kapsam kalkınca 1, sıra koruması kalkınca 1, işleme kalkınca 5 test kırmızı; istemcide durum koşulu kalkınca 2, işlem koşulu kalkınca 1 test kırmızı.

3. tur N3 mutasyonları (DOĞRULANDI, yerelde): `kisiler.oku` denetimi kalkınca 1, bir okuma ucu `oturum`a dönünce 1 test kırmızı.

P1 mutasyonu (DOĞRULANDI, yerelde): `pdf.ts`'ten `isEvalSupported: false` silinince 1 test kırmızı.

#299 mutasyonları (DOĞRULANDI, yerelde): iş turu boş bırakılınca 3 test kırmızı; iz yazımı kayıt noktasına alınıp hatası yutulunca "iz bırakmayan yazım olmaz" testi kırmızı.

TD mutasyonları (DOĞRULANDI, yerelde): köken denetimi kalkınca 1, adresin yeniden yazımı kalkınca 1 test kırmızı.

TA1 mutasyonu (DOĞRULANDI, yerelde): `gecisteDuraklatilir` hep false dönünce 1 istemci testi kırmızı.

TA2 ve T2 mutasyonları (DOĞRULANDI, yerelde): gizlenenler hep gösterilince 1, bitmiş emir koşulu kalkınca 2 sunucu testi kırmızı.

TBw mutasyonları (DOĞRULANDI, yerelde): ilke koşulu bütün `.js` cevaplarına genişletilince 1, çalışan hatası yutulunca 1 istemci testi kırmızı.

TB2 ve T5 mutasyonları (DOĞRULANDI, yerelde): yayın reddi çağrısı kalkınca 1 sunucu testi kırmızı. Mevcut yayın testlerinin paketlerine bir adım eklendi (adımsız yayın artık reddedilir).

| Kural (bağımsız denetim, DN1) | İzinli test | Reddedilen test |
|---|---|---|
| B-005 depo okuması rol başınadır | guvenlik.test.ts "depo okuması rol başınadır" (tabloda olan rol 200) | aynı test: maint operatöre, gauges bakıma, draws planlama, hazırlık ve yönetici dışına 403, gövde dönmez |
| 4904 operatör ölçü aletini okur: yalnız seçebileceği alet; no, tür, vade | arkon.test.ts "4904" (geçerli alet, altı alan) | aynı test: vadesi geçmiş, kayıtsız ve kullanım dışı alet, geçmiş, sertifika, kişi gitmez; yazma 403 |

B-005 kırmızı (DOĞRULANDI, yerelde): düzeltmeden önce aynı test "actual 200, expected 403" ile düştü.
| B-006 ilk parça onayı olmadan ilk Başlat yok | guvenlik.test.ts "ilk parça kalite onayı olmadan ilk Başlat reddedilir" (kalite onayından sonra 200, yeniden başlatma 200), "ilk parça kapısı kapalı pakette..." (kapalı kural, montaj, tezgahta ölçüm, paketsiz kayıt); kurallar.test.ts "ilk parça ölçüleri", "ilk parça eksiği" | aynı testler: onaysız 403 ve kayıt yazılmaz, operatörün sonuç belgesine yazdığı ölçüm 403, operatörün onaylı istek yazması 403, son karar red ise eksik |

B-006 ilk parça mutasyonu (DOĞRULANDI, yerelde): kapı çağrısı kapatılınca 2 sunucu testi kırmızı.
| B-006 kritik ölçüde ikinci kontrol | guvenlik.test.ts "kritik ölçüde ikinci kontrol kuralı olan pakette..." (işaretle, kritiksiz istekte, kuralsız pakette ve redde 200); kurallar.test.ts "ikinci kontrol yalnız kurallı pakette" | aynı testler: işaretsiz onay 400 ve belge yazılmaz; işaret `true` değilse eksik |

B-006 ikinci kontrol: test düzeltmeden önce "actual 200, expected 400" ile düştü; denetim kapatılınca yine kırmızı (DOĞRULANDI, yerelde).

| Kural (CSP a) | İzinli test | Reddedilen test |
|---|---|---|
| CSP a: ana sayfa zorlayıcı kipte | istemci sun.test.ts "sayfa cevabı zorlayıcı başlığı taşır" | aynı dosya: yalnız-rapor başlığı yok; "STEP okuyucu çalışanı (TBw)": ana sayfa ve öteki kütüphane `unsafe-eval` almaz |

CSP a kırmızı (DOĞRULANDI, yerelde): test değişikliğinden sonra, kod değişmeden 2 istemci testi kırmızı.

| Kural (ikinci tarayıcı turu, AR2) | İzinli test | Reddedilen test |
|---|---|---|
| Y1 iptal edilen emrin paketi ve kaydı | yansima.test.ts "TMI'de iptal edilen emrin paketi..." (açık emrin paketi listede, olayı yazılır) | aynı test: iptal edilenin paketi listede ve tek okumada yok, yazım 403, olay ve sayım 403 ve kayıt yok; "uretim_emri okuması ... süre aşımına düşerse" (okunamazsa kayıt alınır) |
| Y2 iş değiştirmede çalışan iş duraklar, kaydı ezilmez | istemci is-gecisi.test.ts (etkin olmayan çalışan iş duraklatılır; farklı paketlerin kaydı birbirini iptal etmez) | aynı dosya: hedef iş ve çalışmayan iş duraklatılmaz; aynı pakette son kayıt kalır |

AR2 kırmızı (DOĞRULANDI, yerelde): Y1 testi düzeltmeden önce listede iptal paketiyle düştü; ret kapatılınca yine kırmızı. Y2 testleri yeni dosyalar yokken düştü; her düzeltme geri alınınca 1 istemci testi kırmızı.

| Kural (kod değerlendirme A3) | İzinli test | Reddedilen test |
|---|---|---|
| KD-003 açık emrin paketi için emir okunmaz, kapanmış emirlerin durumu tek sorguda; taslak yazımında açık emirler listelenmez | yansima.test.ts "KD-003" (açık paketler listede, iki kapanmış emir tek toplu sorguda, tek tek okuma yok, kendi taslağına yazım) | aynı test: başka iş merkezinin taslağına yazım 403 |
| KD-004 budanmış aralıkta `$reload` | guvenlik.test.ts "KD-004" (imlecin kendi satırı silinmişse iletiler gelir; yeni imleç döngü yapmaz); kurallar.test.ts "KD-004 kural" | aynı testler: imleçten sonraki satırlar silinmişse yalnız `$reload` |
| KD-005 süzgeçli kayıt okuması dizinli | yansima.test.ts "KD-005" (plan dizini kullanır) | aynı test: tür taraması yok |
| KD-006 geri alınan işlemenin nedeni görünür | yansima.test.ts "KD-006" (hata kalkınca arka plan turu yazar) | aynı test: deneme sayılmaz; erteleme işareti ezilmez |
| KD-007 istek yalnız kendi emrini işler | yansima.test.ts "KD-007" (kendi emri işlenir; arka plan turu başka emri işler) | aynı test: istek başka emrin hazır bekleyenini işlemez |
| KD-017 kayıt zamanıyla eski koddan kimlik | kayit-kimlik.test.ts "istasyon kodu TMI'de değişince" (önceki zamanlı eski kod çözülür, kırpma ve küçük harf) | aynı test: sonraki zamanlı eski kod boş; "kodsuz satır tesis okuması yapmaz" |

A3 kırmızı (DOĞRULANDI, yerelde): her düzeltme tek tek geri alınınca ilgili test kırmızı (KD-003 iki ayrı geri alma, KD-004, KD-005 göç dosyası kaldırılınca, KD-006, KD-007, KD-017).

## Menü rolleri (#357)

| Kural | İzinli | Reddedilen |
|---|---|---|
| Menü maddesi yalnız sayfayı açabilen Arkon rolünde görünür | kurallar.test.ts "ikinci menü" (her Arkon işlemi için görünen maddeler = matristeki page.* anahtarları) | aynı test: eski menüyle (`sayfa.arkon`) kırmızı |

## Vardiyalar TMI'den (A7, #517)

| Kural | İzinli | Reddedilen |
|---|---|---|
| A7-V1: kv/shifts Vardiya modülünün aktif vardiyalarından üretilir | kurallar.test.ts "A7-V1"; arkon.test.ts "A7-V1" (GET) | arkon.test.ts "A7-V1" ve "ayar yazımı" (yazma ve silme 403); kurallar.test.ts "TMI ayarı" (`tmiYonetir`) |

## Ölçü aletleri TMI'den (A7, #518)

| Kural | İzinli | Reddedilen |
|---|---|---|
| A7-K1: gauges Kalibrasyon modülünden üretilir | kurallar.test.ts "A7-K1"; arkon.test.ts "A7-K1" (liste ve tek belge) | arkon.test.ts "A7-K1" (yazma, silme 403; kayıtlı Arkon aleti gelmez); guvenlik.test.ts depo yazımı ve silmesi (her rol 403); kurallar.test.ts "depo yazımı" (`tmiYonetir`) |
| A5: Arkon'dan emir açılmaz; emir dışı yeni paket kaydedilmez (kart #541) | guvenlik.test.ts "A5: yeni yerel paket..." (var olan yerel paket 200, TMI taslağının ilk kaydı 200 ve "oluşturuldu"); kurallar.test.ts "A5 yerel paket" | aynı testler: yazan dört rolde 403 ve belge yok, kanonik olmayan `tmi-ue-0012` 403 |
| A5: köprü yalnız listedeki TMI sayfasını açar | istemci baglanti.test.ts "emir açma hedefi Rota > Üretim emirleri sayfasını açar" | aynı dosya: bilinmeyen hedef, `__proto__`, `toString` false; gezinme yoksa false |
| AR-SO-1: son olaylar yalnız Arkon ya da harita sayfasını görene, kişinin iş merkezi kapsamında (kart #1122) | kayit-kimlik.test.ts "son olaylar ucu" (Arkon ve harita 200, kişi adı) | aynı test: işlemsiz 403, kapsam dışı olay dönmez, sayi=201 400; arkon.test.ts "her uç" |
| 1148-1: operatör yalnız yetkili olduğu iş merkezinin işini görür ve açar | yansima.test.ts "veri kapsamı, Arkon katmanı" (kendi emri yazılır); uretim-emirleri-sozlesme.test.ts "kapsam" | aynı testler: başka iş merkezinin emrine 403, Arkon kaydı yok; guvenlik.test.ts "kayıt eklemede iş merkezi..." |
| 1148-2: makineli istasyonda seçilen makinede başlar, seçmezse atanmış makinede (yoksa istasyon yerinde) | yansima.test.ts "makine seçimi"; kurallar.test.ts "yansıma kararı: çalışmaya geçiş seçilen makineleri taşır"; makine-secimi.test.ts "kayıtta seçim..." | yansima.test.ts "makine seçimi" (bilinmeyen, başka istasyonun, biçimsiz seçim); kurallar.test.ts "makine seçimi: ... geçersiz" |
| 1148-3: dolu makinede ya da o makinede başlamış aynı işte başlatma hata verir, dolu cevap kimin hangi işi başlattığını söyler | yansima.test.ts "dolu makine" (makineDolu ayrıntısı) | aynı test: iş başlamaz, yansıma reddedildi; aynı iş için devralma önerisi yok |
| 1148-4: onaylanırsa öteki iş durur ve onun için başlar (makine-devral) | yansima.test.ts "makine devralma", "devralma reddedilmiş kaydı çözer"; istemci MakineDevralPenceresi.test.tsx (onay); baglanti.test.ts "terminal: makine dolu" | yansima.test.ts "makine devralma": eski kullanım 409, terminal.uret'siz 403, oturumsuz 401; Vazgeç işi başlatmaz (MakineDevralPenceresi.test.tsx); arkon.test.ts "her uç" |
| 1148-5: bir kişi birden çok makine başlatabilir | yansima.test.ts "makine seçimi" (iki makine tek kişide) | aynı test: aynı makinede ikinci iş dolu cevabı |
| 1148-6: insanlı istasyonda başkası çalışırken uyarı, kişinin kendi çalışması başlar; ikinci kişi yalnız uyarı alır | yansima.test.ts "insanlı istasyonda çalışan işe başlatma katılımdır"; kurallar.test.ts "katılım yolu" | aynı testler: ekip dışı reddedilir, aynı kişi ikinci çalışma açamaz, makinelide reddedilir |
| 1148-7: kişi yalnız kendi çalışmasını durdurur ve bitirir | yansima.test.ts "kişi yalnız kendi çalışmasını duraklatır ve bitirir" | aynı test: katılımsız kişi duraklatamaz/durduramaz/bitiremez, başkası çalışırken `stopped` reddedilir |
| 393-1: terminal seçicisi planın makinesini "plan" etiketiyle, başka emre önümüzdeki 4 saatte ayrılmış makineyi kilit, saat ve emir no ile gösterir; kilitli makine seçilemez. Ayrım uretim-emirleri başlatma denetimiyle aynı kuraldan gelir | makine-ayrimi.test.ts "planın makinesi döner..." (boş makinede başlatma 200), "ayrılmış makinenin kendi emri..."; istemci makine-secici.test.tsx, makine-secimi.test.ts "ayrılmış makine kilitlidir..." | makine-ayrimi.test.ts: kilitli makinede başlatma 409; aynı emrin adımı ve boş makine kilitli değil; makine-secici.test.tsx kilitli makineye dokunuş seçmez; makine-secimi.test.ts kilit seçimden ve kayıttan düşer |
| 393-2: ayrım okuması yalnız Arkon rolü ve terminal sayfası olana, yalnız kapsamındaki istasyonun emri için | makine-ayrimi.test.ts "reddedilen..." (kapsamındaki istasyon 200) | aynı test: rolsüz 403, sayfasız 403, oturumsuz 401, kapsam dışı 403, bozuk emir 400 |



## Üretim anomalisi (kart #1149)

| Kural | İzinli | Reddedilen / işaretleyen |
|---|---|---|
| AR-AN-1: eşik boyunca (net aktif dakika) giriş yoksa işaret | anomali.test.ts "AR-AN-1: giriş yok süresi eşiğe varınca işaret..." (eşik dahil); anomali-akis.test.ts "AR-AN-1: son girişten beri planlı net aktif süre..." (gerçek sayım ve plan) | aynı testler: eşiğin altı, planı olmayan kaynak, bilinmeyen süre ya da boş eşik işaret vermez; "öğle molası giriş yok süresine sayılmaz"; dünkü giriş bugünü kısaltmaz, plan henüz başlamadıysa işaret yok; "planlı pencereyle kesilen aralıklar birleşir" |
| AR-AN-2: gün içinde üretilen < plandaki adet ise işaret | anomali.test.ts "AR-AN-2: üretilen plandakinin altındaysa işaret..." (eşit ve üstü normal); anomali-akis.test.ts "AR-AN-2/3: o gün başlayan işin sağlam sayımı...", "istasyon ve makinenin üretileni günün net sayımıdır..." | aynı testler: eksik üretim işaretlenir; tolerans, boş tolerans; dünkü sayım istasyona ve makineye girmez; önceki gün başlamış işte makinenin üretileni açık kullanımından bulunur (#1182) |
| AR-AN-3: oran = toplam üretilen / toplam plan | anomali.test.ts "AR-AN-3: oran ...", "toplam oran yalnız ikisi de bilinen satırlarla kurulur"; anomali-akis.test.ts "AR-AN-3: toplam oran..." | aynı testler: plan sıfır ya da biri bilinmiyorsa oran null |
| Beklenen = net aktif süre kesişimi / birim süre x verim, iş emri adedini aşmaz | anomali.test.ts "beklenen adet: yerleşim ile şu ana kadarki net sürenin kesişimi..."; anomali-akis.test.ts "AR-AN-2/3/4: planlanan sürede hiç üretilmediyse..." (gerçek vardiya ve plan) | anomali.test.ts "birim süre bilinmiyorsa null"; anomali-akis.test.ts "birim süresi bilinmeyen iş emri...", "vardiyası olmayan kaynakta net süre yoktur" |
| AR-AN-4: makine ve kişi bazında üretebilirdi / üretti | anomali.test.ts "AR-AN-4: makine ya da kişi..."; anomali-akis.test.ts "AR-AN-4: çok makineli kişide beklenen..." (kişinin üretileni kendi girdiği günün sayımı: 70, sonra 90 ile normal) | aynı testler: eksik üretim "isaret", kırılımı olmayan "bilinmiyor"; başkasının ve dünkü girişi kişiye sayılmaz |
| AR-AN-4: çok makineli kişide beklenen makinelerinin beklenenleri toplamı (VARSAYIM) | anomali.test.ts "çok makineli kişide beklenen ..."; anomali-akis.test.ts aynı test (60 + 30 = 90) | aynı testler: bir parça bilinmiyorsa kişininki de null |
| İzinli kişi beklenene girmez | anomali-akis.test.ts "...izinli kişi beklenene girmez" (izin iptal edilince yeniden beklenir) | aynı test: izinli kişi beklenen 0 ve "izinli", tek kişili makine istasyon beklenenine girmez; anomali.test.ts "izinli kişi: makineye atananların hepsi izinliyse..." |
| Eşikler Ayarlar'dan, boş eşik kuralı kapatır, sınır dışı değer yazılmaz | anomali-akis.test.ts "eşikler Ayarlar'dan okunur" (varsayılan, değişen, boş) | aynı test: 0 dakika ve %101 400, hazırlık rolü ayar yazamaz 403 |
| `GET /arkon/anomaliler` `arkon.hazirlik`, `arkon.planlama` ya da `arkon.yonetici` ile | anomali-akis.test.ts "uç: yetkili 200..." (yönetici ve hazırlık 200, sözleşmeye uyar), "uç: sayfayı gören üç işlemden biri yeter" (üçü de 200) | aynı testler: Arkon operatörü, kalite, bakım ve yalnız `sayfa.arkon` olan 403, oturumsuz 401; arkon.test.ts "uç tanımı" ve "her uç" bu ucu bilerek dışarıda tutar |
| Veri kapsamı: iş merkezi kısıtlı kişi kapsam dışı istasyon, makine ve kişi satırlarını görmez | anomali-akis.test.ts "veri kapsamı: iş merkezi kısıtlı kişi..." (kapsamdaki satır gelir) | aynı test: kapsam dışı istasyon, makine ve kişi satırı yok, toplam kapsamdaki istasyonla tutar |
| Pano yalnız sayıyı gösterir, bilinmeyen tire | istemci anomali.test.ts "sayılar...", "istasyon işareti...", "işaretli istasyon önce gelir..." | aynı dosya: hüküm yoksa "hepsi normal" denmez (null), "kapalı kural" adıyla söylenir |
| Köprü `/anomaliler` yalnız GET'i TMI ucuna çevirir | istemci anomali.test.ts "köprü: Arkon /anomaliler isteği..." | aynı test: POST 404 |

## Üretim Hazırlık: canlı plan ayarı ve gönderim (kart #1257)

| Kural | Uygulayan test | Çürüten test |
|---|---|---|
| Ayar kapalıyken (varsayılan) plansız iş başlar ve TMI'ye yazılır | yansima.test.ts "canlı plan ayarı kapalıyken (varsayılan)..."; kurallar.test.ts "canlı plan ayarı (kart #1257)..." | yansima.test.ts "iş emri paketi: plan canlı değilse..." (ayar açıkken 400) |
| Ekran süzgeci ayarı plan durumundan okur; etiket bilgi olarak kalır | istemci tmi-plan.test.ts "ayar kapalıyken (kart #1257)..." | aynı test: `zorunlu: true` iken düşmez |
| Plan dışı gönderim nedeni ve "görünmez" notu | istemci tmi-plan.test.ts "gönderim uyarısı..." | aynı test: canlı ve eşleşen işte uyarı yok |
| İstasyonsuz TMI işi yayınlanamaz | kurallar.test.ts "istasyonsuz ve rotasız iş emri paketi..."; yansima.test.ts "rotasız emrin adımları..." (400) | aynı testler: taslak ve eski yerel paket serbest |
| Rotasız emrin adımı paket olur, plan durumu yoktur, ayar açıkken de başlar | yansima.test.ts "rotasız emrin adımları Hazırlık'ta paket olur..."; uretim-emirleri is-emri.test.ts "UE-RA-0..3" (`rotasizIsEmirleri`) | is-emri.test.ts aynı test: plan rotasız adımı almaz |

## Anomali gün kaydı ve dönem istatistiği (kart #1306)

| Kural | İzinli / geçen | Reddedilen / karşı örnek |
|---|---|---|
| AR-AN-5: dönem aralığı (hafta Pazartesi, ay takvim ayı) | anomali.test.ts "AR-AN-5: dönem aralığı..." | aynı test: Pazar önceki haftaya, yıl sınırı, artık yıl |
| AR-AN-6: performans = standart süre / çalışılan süre | anomali.test.ts "AR-AN-6..." | aynı test: çalışılan yok ya da sıfır: null |
| AR-AN-7: açık gün kapanış anından sonra kesinleşir, kesin gün değişmez | anomali.test.ts "AR-AN-7..."; anomali-akis.test.ts "gün kapanışı..." | aynı testler: gecikmeden önce kapanmaz; kesin güne satır yazma, günü değiştirme ve silme reddedilir; bugünkü gün açık kalır |
| AR-AN-8: dönem toplamı Σ üretilen / Σ beklenen | anomali.test.ts "AR-AN-8..."; anomali-akis.test.ts "istatistik: hafta toplamı..." | aynı testler: günlük oranların ortalaması alınmaz; kaydı olmayan gün null |
| AR-AN-9: beklenenin tavanı kalan adettir | anomali.test.ts "AR-AN-9..."; anomali-akis.test.ts "AR-AN-9..." | aynı testler: fazla üretimde kalan 0; kalanı bitiren istasyon eksik sayılmaz |
| AR-AN-10: plan dışı sayım orana girmez | anomali.test.ts "AR-AN-10..."; anomali-akis.test.ts "AR-AN-10..." | aynı testler: plan sayımı toplamı aşmaz; iş emri sayımı bilinmiyorsa plan dışı null; istatistikte kalır |
| AR-AN-11: mesai = vardiya net aralıkları, izinli gün hariç | anomali.test.ts "AR-AN-11..." | aynı test: takvimi bilinmeyen kişide null; bugün şimdiye kadar |
| AR-AN-12: emek verimi = standart süre / mesai | anomali.test.ts "AR-AN-12..."; anomali-akis.test.ts "AR-AN-12..." | aynı testler: mesai 0 ya da izinli gün: null; hazırlık kişi kırılımını görmez |
| 783 a: beklenen adet yerleşimin ilk ayarını düşer | anomali.test.ts "ilk ayar net süreden düşülür" | aynı test: ayar sürerken 0, eksiye düşmez, eksi ayar yok sayılır |
| AR-AN-13: geç giriş (766 a: ayar başı, yoksa başlama); plan anı tespitte donar | anomali-zaman.test.ts "AR-AN-13..."; anomali-zaman-akis.test.ts "AR-AN-13, 15, 16..." ve "AR-AN-17..." (yeniden planda plan anı 8:00 kalır) | aynı testler: eşik boşken olay yok (770 b), eşiğe eşit işaret yok, plandan önce giriş gecikme değil |
| AR-AN-14: girdi (istek, teslim, bekleyen adımda önceki adım) plan başlangıcında yoksa geç teslim | anomali-zaman.test.ts "AR-AN-14..."; anomali-zaman-akis.test.ts "AR-AN-14..." (gelince geliş anıyla kapanır) | aynı testler: girdisi olmayan işte kural yok; iptal ve red girdi sayılmaz |
| AR-AN-15: tek adım ardıl etkisi (767 a), kök olaya bağlı | anomali-zaman.test.ts "AR-AN-15..."; anomali-zaman-akis.test.ts (bekleyen adım ve tezgahtaki sonraki iş) | aynı testler: bağımsız adım ve kaymayan kök etki vermez; ardıl girince olay kapanır |
| AR-AN-16: teslim riski yalnız bir kök olay doğurduysa | anomali-zaman.test.ts "AR-AN-16..."; anomali-zaman-akis.test.ts (780 dk) | aynı test: teslimsiz emirde risk yok; bilinmeyen tahminde null |
| AR-AN-17: olay bir kez açılır, sürerken güncellenir, kapanan değişmez | anomali-zaman.test.ts "AR-AN-17..."; anomali-zaman-akis.test.ts "kapanan olay bir daha değişmez" | aynı testler: sıfır dakika olay açılmaz |
| AR-AN-18 (784 a): toplu giriş net süreye sığmazsa uyarı | anomali-zaman.test.ts "AR-AN-18..."; anomali-zaman-akis.test.ts "AR-AN-18..." (12 dk kayıtlı duruş düşülür, 32 dk aşım) | aynı testler: sığan giriş ve ikinci tur olay açmaz; birim süre ya da önceki giriş bilinmiyorsa hüküm yok |
| AR-EK-1 (2421 c): plan bitişi geçmiş bitmemiş iş, bitişten net dakikayla plan gerisi; plan yeniden canlıya alınmasa da görünür | eksik-is/kurallar.test.ts "AR-EK-1..."; eksik-is/eksik-is-akis.test.ts "AR-EK-1, 2, 3, 4, 5, 6..." | aynı testler: eşik dolmadan, vardiya bilinmeden, kalan adet yokken, gece beklemesinde işaret yok |
| AR-EK-2 (2421 c): vardiyası ve açık işi olan istasyonda üst üste girişsiz iş günü | eksik-is/kurallar.test.ts "AR-EK-2..."; eksik-is-akis.test.ts "AR-EK-1, 2..." ve "AR-EK-7..." (giriş gelince kapanır) | aynı testler: tatil, planlı duruş, kayıtlı duruş ve açık işsiz gün sayılmaz, bilinmeyen vardiya zinciri keser |
| AR-EK-3 (2421 c): başlamış, tezgahta açık olmayan iş son hareketinden vardiya saatiyle yarım kalır | eksik-is/kurallar.test.ts "AR-EK-3..."; eksik-is-akis.test.ts "AR-EK-1, 2, 3..." | aynı testler: açık kullanımda, başlamamışta, eşik dolmadan, vardiya bilinmeden, gece ve hafta sonu bekleyişinde işaret yok |
| AR-EK-4 (2421 c): canlı planda yerleşmemiş açık iş emrin açılışından vardiya saatiyle (kaynak, yoksa istasyon, yoksa tesis takvimi) | eksik-is/kurallar.test.ts "AR-EK-4..."; eksik-is-akis.test.ts "AR-EK-1...4...", "AR-EK-7..." (kural kapanınca kapanır) | aynı testler: yerleşmiş işte ve takvim bilinmeden işaret yok |
| AR-EK-5 (2421 c): teslim günü geçen emir gün farkıyla; gelmediyse plandaki son bitiş teslimden sonraysa plana göre geciken | eksik-is/kurallar.test.ts "AR-EK-5..."; eksik-is-akis.test.ts | aynı testler: teslim günü içinde ve teslimsizde işaret yok |
| AR-EK-6 (2421 c): plan gerisi varken vardiya saatiyle (tesis takvimi) eşikten eski canlı plan bayattır; hiç canlıya alınmamış plan açık işte bayattır | eksik-is/kurallar.test.ts "AR-EK-6..."; eksik-is-akis.test.ts | aynı test: plan gerisi yokken ve tesis takvimi bilinmeden işaret yok |
| AR-EK-7 (2421 c): olay açılır, sürerken güncellenir, giderilince kapanır; konu başına tek açık olay (arkon_eksik_is_olayi_acik_tekil); kapanınca hatırlatma da kapanır | eksik-is/kurallar.test.ts "AR-EK-7..."; eksik-is-akis.test.ts "bildirim olay başına bir kez...", "AR-EK-7..." | aynı testler: ikinci tur yeni olay ve bildirim açmaz |
| AR-EK-8 (2769, 2756 b): sıra dışı başlayan açık adım, önceki adımın sayımı yetişene kadar açıktır; değer sayılmamış en az adettir, akışlıda devir eksiği kalan adettedir; ayar kapanınca kapanır | eksik-is/kurallar.test.ts "AR-EK-8..."; eksik-is-akis.test.ts "AR-EK-8..."; uretim-emirleri/paralel-adim.test.ts "2768..." (öncülün güncel sayımı) | aynı testler: kayıt yoksa, önceki adım yetişince ve olay öncülde değil |
| AR-EK-9 (2567): biten iş emrinin (emir açık olsa da) terminal ölçümüne girmeyen hâli (ayar basılmadı, sayım yok, sağlam sayım yok, adım rotada yok) ve iş emirsiz biten emir bitişten gün farkıyla "Süre ölçülmedi"; nedenleri rota verir (rota/disari.ts olcumAtlamalari, iş emri bitince yazılan ölçümle aynı işlev RT-83); son 14 gün | eksik-is/kurallar.test.ts "AR-EK-9..."; eksik-is-akis.test.ts "AR-EK-9 (2567)..." | aynı testler: nedensiz, eşiksiz, eşik dolmadan ve bitişi bilinmeyen işte işaret yok; kural kapanınca olay kapanır |
| 781 a: plan sapması (bitiş kayması, süre aşımı) plan modülünden okunur, Arkon eşikle olaya çevirir | anomali-zaman.test.ts "plan sapması...", "süre aşımı..."; anomali-zaman-akis.test.ts "plan sapması..." (60 dk kayma, 60 dk aşım, ikinci tur yinelenmez) | aynı testler: eşik boşsa ya da eşiğe eşitse olay yok; okunamayan değerde açık olay son değeri korur |
| 769 a: açılan olay iş emri ve tür başına bir bildirim; alıcı türün işlemi | anomali-zaman.test.ts "769 a..."; anomali-zaman-akis.test.ts "769 a..." (hazırlık geç girişi, yönetici etki ve riski alır; toplu uyarısı bildirimde) | aynı testler: gerçekleşmiş halde açılan gecikme bildirilmez; ikinci tur yeni bildirim açmaz; açık olayın bildirim anı yazılı |
| Biten iş emrinin beklenen adedi kayıttan kalır | anomali.test.ts "gün kaydı..."; anomali-akis.test.ts "gün kaydı: plandan düşen..." | aynı test: kaydı yoksa düşer |
| Kişinin beklenen adedi makinedeki payıdır | anomali.test.ts "AR-AN-4: kişinin beklenen adedi..."; anomali-akis.test.ts "kişinin beklenen adedi makinedeki payıdır..." | aynı testler: iki makineye bakan tek kişi iki makinenin toplamı |
| Kişi kırılımı yalnız `arkon.anomali-kisi` ile | anomali-akis.test.ts "kişi kırılımı yalnız..." (yönetici ve işlemi verilen kişi görür) | aynı test: hazırlık bugünde ve istatistikte null; operatör 403, oturumsuz 401, bozuk dönem ve tarih 400 |
| 298-1: açılan ekip çağrısı eşlemedeki rollere TMI bildirimi olur; çağıran almaz; kabul, yükseltme, kapatma ve yinelenen kayıt yeni bildirim açmaz | cagri-bildirimi.test.ts "açılan ayarcı çağrısı..."; kurallar.test.ts "298: ..." | aynı testler: kalite ve çağıran almaz, tekrar sayısı 1; tanınmayan ekip bildirim açmaz; kurallar.test.ts ack/esc/done/cancel, yersiz, kimliksiz null. Mutasyon: faz denetimi ve tetik kaldırılınca kırmızı (yerelde) |
| AR-15: Bakım arızası açılınca makine arızalı, kapanınca çalışır (15.6) | ariza-makine-durumu.test.ts "bakımcı arıza açınca...", "makine kodu boşsa istasyonun tek makinesi" | aynı dosya: iki makineli istasyonda değişmez; açık başka arıza ya da elle bakım varken kapanış çalışır yapmaz; makine durumu yetkisi olmayanda değişmez |
| 12.9: kayıt yazmasının 409 reddi TMI bildirimi olur | istemci baglanti.test.ts "kayıt yazmasının 409 reddi söylenir" | aynı test: belge çakışması 409 ve günlük satırı söylenmez |
| 15.4: açık çağrı kayıttan geri gelir | istemci acik-cagri.test.ts "açık çağrı döner" | aynı dosya: kapanan, başka makinenin, ekibi bilinmeyen ve 12 saatten eski çağrı gelmez |
| 19.1: eski merkez çiziminde başlatma görevi uyarı olur, rozet değişir | istemci cizim-merkezi.test.ts "Terminalde eski çizim" | aynı test: güncel çizimde ve başlatmayan görevde değişmez |
| Soru 197 a: merkez çizimi durumunu paketi okuyan her Arkon rolü sorar | merkez-kontrol-okuma.test.ts "operatör ve amir kontrolü okur" | aynı test: Arkon rolü olmayan 403; operatör ve amir merkez listesinde 403 |

| 527: kuyruk sırası Hazırlık'ındır; plan değişmez, taslak açılmaz | yansima.test.ts "kuyruk sırası: Hazırlık istasyon kuyruğunu sıralar..." | aynı test: işlemsiz 403, kapsam dışı 403, geçersiz 400, eski ekran 409, kilitli iş 409. Mutasyon: eski ekran denetimi kaldırılınca kırmızı (yerelde) |
| 527: Hazırlık sırası işin bugünkü istasyonunda geçerlidir | yansima.test.ts "kuyruk sırası: plan işi başka istasyona alınca..." | aynı test: başka istasyona alınan işte `tmi.kuyruk` yok |
| 527: plan sırasına dön istasyonun Hazırlık sırasını siler | yansima.test.ts "kuyruk sırası: Hazırlık..." (silinen 2) | aynı test: işlemsiz 403; sıra yokken 409 |
| 527: plan saati paket kimliğiyle, parça kendi yeri | kurallar.test.ts "plan saatleri paket kimliğiyle..." | aynı test: ek yoksa gövde aynı nesne |
| 798 (27.10.2026, 564 5 a'nın yerine): numune isteği Kalite Merkezi numunesidir. Yeni açık istekte `numuneIste` aynı işlemde çağrılır, `kmNumune` ve ilk parça kapısındaki kalite ölçüsünde `ilkParca` sunucudan damgalanır (`istekKmPlani`, `servis.ts istegiKmyeBagla`); bağsız ölçü ya da Kalite Merkezi reddi isteği durdurmaz, `kmUyari` yazılır (796 a). İlk parça numunesinin Arkon kararı yöneticide de 403; periyodik karar `numuneKarari` ile yazılır, ikinci karar 409 (ilk gelen geçerli). Terminal ölçüsü `POST /arkon/numuneler/:kimlik/olcum` (`olcumYaz`, kaynak rolden); tezgah ölçümü (`results.meas`) `kmOlcumGruplari` ile Kalite Merkezi'ne gider. Kalite Merkezi'nde verilen karar `arkon-km-karar-aynasi` işiyle isteğe aynalanır (`kmKarariniAynala`) | "798: numune isteği ...", "798: istek kararı ...", "798, 796 a: tezgah ölçümü ..." (`kurallar.test.ts`); "798, 795 a, 796 a: ...", "K1, T1, 521 1 a, G1, 798: ...", "131 b, 229 a, 798, ...", "denetim #12, 798: ..." (`yansima.test.ts`); "B-006, 129, 131 b, 798, ..." (`guvenlik.test.ts`) |
| 564 2 a (26.10.2026): tipi kalite olan istasyonun iş emri paketine Kalite Merkezi'nin lot planı (`muayenePlaniOner`, lot = adım adedi) `tmi.aql` olarak damgalanır; durdurulmuş sıkılıkta yalnız `durduruldu` gelir; kabul ve ret sayısı Majör sınıfından (`tmiAqlPlani`) | "564 2 a: kalite istasyonu lot planı ..." (`kurallar.test.ts`) |
| 564 1 b (26.10.2026): numune isteği emrin bu adımdan sonraki ilk kalite tipli adımının istasyonuna gider (`kaliteIstasyonuSec`, stok `numuneTeslimi` `hedefIstasyonId` ile yolda teslim, kalite "Teslim al" ile alır); istek `kaliteIstasyonu` ile işaretlenir, bu alan ve teslim bağı yalnız sunucudan (`numuneTesliminiKoru`); kalite adımı yoksa eski kutu yolu | "564 1 b: numune emrin ...", "numune teslim bağı ..." (`kurallar.test.ts`), "564 1 b, 6 a, 600 a: ..." (`yansima.test.ts`) |
| 608 b (26.10.2026): rotada bu adımdan sonra kalite adımı yoksa numune atölyedeki tek aktif kalite tipli istasyona gider (`tekKaliteIstasyonu`, kaynak istasyon sayılmaz); kalite istasyonu yoksa ya da birden çoksa stok "Kalite numune" kutusu | "608 b: rotada kalite adımı yoksa ..." (`kurallar.test.ts`); bütünleşik test yok: ortak test veritabanında başka testlerin kalite istasyonları "tek" koşulunu belirsiz kılar |
| 564 6 a, 600 a (26.10.2026): kalite istasyonu terminalinin lot Kabul/Red'i sonuç belgesinin `lotKarari` alanıdır; Kalite Merkezi `lotKarariYaz` ile lot kaydı açılır (kaynak `arkon`, anahtar paket ve karar anı), karar AQL planı ve bulunan sayılardan çıkar, terminalin kararı tutmazsa yazım durur (kayıt kalmaz); Red stokta istasyondaki parçayı redde geçirir (`istasyonLotKarari`), bölünmüş işte yalnız o parçanın lotunu (`paketSayilani`, 4823); yalnız kalite karar rolleri, yalnız kalite tipli istasyondaki TMI paketi; verilmiş karar Arkon'da değişmez, Arkon ayrı karar tutmaz | "564 6 a, 600 a: kalite istasyonu lot kararı ..." (`kurallar.test.ts`), "564 1 b, 6 a, 600 a: ...", "4823: ..." (`yansima.test.ts`), istemci `operator/KaliteGorunumu.test.tsx`, `operator/kurallar.test.ts` "600 a" |
| 4816: reddedilen lot ayıklanıp yeniden karara girer. İstek gördüğü ret kaydını (`yeniden`) ve lot adedini (`N`) taşır, biri tutmazsa yazılmaz; adet sunucunundur (`sunulanAdet`: lotta duran, hurdası ve ilk parça kararı ret ya da bekleyen dışında) ve terminale planıyla `tmi.yenidenSunum` olarak gider; karar yeni lot kaydıdır (`yenidenSunum`), önceki kararlar `oncekiLotKararlari`nda kalır ve istemciden değişmez; kabulde lotun kendi retleri stokta kalkar (stok STK-4816) | "564 6 a, 600 a: kalite istasyonu lot kararı ..." (`kurallar.test.ts`), "4816: ..." (`yansima.test.ts`), istemci `operator/KaliteGorunumu.test.tsx` "4816", `kuyruk.test.ts` "4816" |
| 639 (26.10.2026; 626 a, 647 a, 648 a, 649 a): iş emri paketinin komutu kendi adımına gider; sıra dışı başlatma reddedilmez, uyarıyla başlar; önceki adımın teslim etmediği sayım uyarıyla yazılır; ikinci adım ilk adım bitmeden bitmez; iki açık adımda duraklatma ve devam yalnız paketin adımında; bitmiş adımın paketi eşlenmez | "iş emri paketi (639): ..." (`yansima.test.ts`), "paralel adım (kart 639)" (`kurallar.test.ts`) |
| 639h (27.10.2026; 847 b, 647 a): adım önceki adımın teslim etmediği parçayı saydıysa (uretim-emirleri açık adımın `eksik` alanı eksi) iş emri paketi fazla sayılan adedi `tmi.eksi` olarak taşır (`eksiAlaniniEkle`); artı, sıfır ve bilinmeyen eksik alan yazmaz; önceki adım teslim edince alan kalkar; operatör kartında açık işte "Eksi bakiye · N fazla sayıldı" çipi | "639h: eksi eksik ..." (`kurallar.test.ts`), "iş emri paketi (639): ..." (`yansima.test.ts`), "paralel adımda eksi bakiye (639h)" (`eksi-bakiye.test.ts`), "639h: fazla sayan adımın kartında ..." (`Parcalar.test.tsx`) |
| 731 (26.10.2026; 726 a, 730 a): Arkon dosyasının türü ilk baytlardan bulunur (`dosyaTuruBul`: PDF, PNG, JPEG, WEBP, GLB, STEP; öteki türsüz); arka plan indirme ucu aynı okuma kuralıyla açılır ve indirme denetimine yazılmaz | "dosya türü ilk baytlardan ..." (`kurallar.test.ts`), "dosya parça parça yüklenir ..." (`arkon.test.ts`) |
| 744 a, 756 a (27.10.2026): ilk parça kararı ve kilidi adım başınadır; iş emri paketinin kapısı ve `tmi.ilkParca` adımın Kalite Merkezi kararıdır (`adimIlkParcaKararlari`), adımsız eski karar hiçbir adımın değildir; Arkon Kabul/Red'i kararı paketin adımına yazar; rotada ilk parçası "yok" adımda Arkon kapısı ve TMI kilidi yoktur, taslağın kuralı `firstPiece: false` olur (şablonun öteki kuralları kalır); TMI kilidi yalnız "her kurulumda" ve talaşlı ya da istasyonsuz adımda (`ilkParcaGereksinimi`) | "744 a: adımın ilk parça seçimi ..." (`kurallar.test.ts`), "744 a: Op 10 onaylı emirde Op 20 ...", "denetim #12, 744 a, 756 a: ..." (`yansima.test.ts`) | aynı testler: Op 20 sağlamı Op 10 onayıyla sayılmaz (karar bekler), adımsız karar adımın kararı olmaz, talaşlı olmayan adım kilitlenmez. Mutasyon: TMI'ye `ilkParca` verilmeyince "744 a: Op 10 ..." kırmızı (DOĞRULANDI, yerelde) |
| 2520-3 (09.11.2026): merkezden alma rolü olan kişi (pkgs yazarı) Çizim Merkezi'nde etkin belgenin yayındaki dosyasını `GET /arkon/dosyalar/:ozet` ile okur; paket yazmayan rol, taslak ve arşivdeki dosya 404 | arkon.test.ts "2520-3" (izinli: hazırlık okur; yasak: operatör, taslak, arşiv) |
| 3392 a (17.11.2026): ortak cihazın istasyon ve makine bağı yalnız istasyon yönetimi (prod.station) olan Arkon rolüyle yazılır; istasyon kapsamda, makine o istasyonun olmalı; iz (`arkon_cihaz_bagi`) yalnız eklenir. Terminalde bağlı makine her işte seçimin kaynağıdır, plan farkında başlatma tek dokunuşla onaylanır; Bitir her seferinde, öbür kayıtlar 20 dk dokunulmazsa kişi kartı ister | `cihaz-bagi.test.ts` (amir bağlar, makinesiz bağ); istemci `cihaz-yeri.test.tsx`, `Operator.test.tsx` "3392 a: ..." | `cihaz-bagi.test.ts`: operatör 403, başka istasyonun makinesi ve bilinmeyen istasyon 400, biçimsiz cihaz 400, güncelleme ve silme reddedilir; `cihaz-yeri.test.tsx`: başka kişinin kartı devam ettirmez |
| 4870: ölçü düzeltme izi (sonuç belgesi `olcuIzleri`) oturumdaki kişiyle damgalanır, kayıtlı iz silinmez ve değişmez, ölçüm sayılmaz | guvenlik.test.ts "4870: ölçü düzeltme izini..." (iki cihazın izi kalır) | aynı test: sahte kişi ezilir, değiştirme etkisiz, biçimsiz iz 400 |
| 5193: paket listesinin sorgu sayısı iş sayısıyla büyümez; rota harfi (alt parçada alt parçanınki), çalışmanın sahibi ve muayene planı her pakette kendi işinindir | `sunucu/paket-listesi-okuma.test.ts` (üç test) | `sunucu/toplu-okuma-buyumesi.test.ts` (sorgu sayısı) |
| 5356: Bakım ekranının planlı duruşu nedeni numarayla değil değişmeyen anahtarla (`k: 'bakim'`) bulur; karşılığı yoksa ya da pasifse nedensiz yazılır | `bakim-durusu.test.ts`, istemci `kalite/ekran.test.tsx` "5356" | plansız neden 400; numara, ad ve kategori değişince (`durus-nedenleri/anahtar-goc.test.ts`) |
| 5338 (canlı üretim): makinenin hâli tek kuraldan (`makineDurumu`), sırayla arıza, çalışıyor, planlı duruş, bakımda, durdu, duraklı, kayıtsız, vardiya dışı, iş yok; her rolde aynıdır, arızanın içeriği kayda bakamayana gitmez | uretim-panosu-kurallar.test.ts "5338: dokuz hâl..."; uretim-panosu-saha.test.ts "hâl: ...", "arıza: ..." | aynı testler: kapalı bölümden iz yok |
| 5338: son sayım geri alınan adedi en yeni sayımdan düşer, gün sınırında kesilmez; "Sayım yok" uyarısı ayarı, vardiyanın molasını, planlı duruşu, uzun çevrimi ve yeni çalışmayı bilir | uretim-panosu-saha.test.ts "geri alınan adet...", "gece yarısı..."; uretim-panosu-saha-kurallar.test.ts "sınır 90 dakikadır..." | "bütün sayımlar geri alınınca sayım yoktur...", "kalite kararı ve geçmiş giriş sayım değildir" |
| 5338: kişinin süresi, sayımı, izin nedeni ve sırası cevapta yoktur; makinesi kayıtta belli değilse yazılmaz; proje adı yalnız projeleri okuyana | uretim-panosu-saha.test.ts "cevabın kişi alanları...", "proje adı..." | aynı testler: alan adları tek tek sayılır, ad bütün metinde aranır |
| 5338: çizelge makinenindir; duruş iş yalnız öteki makinede devam edince biter, gece yarısını aşan duruş gerçek saatiyle gelir | uretim-panosu-saha.test.ts "bugün iki kez durup...", "dün 23.40..." | "uçlar: kapsam dışı, pasif ve olmayan 404; ... operatör 403; oturumsuz 401" |
| 5338: tezgâh ya da SmartES taze "çalışıyor" okuması verirken açık iş yoksa makine "kayıtsız çalışıyor"dur; duran iş duran kalır, sinyal ayrıca bildirilir; eskimişliği kaynak ayıklar, okuyucunun kendi hatasında pano sinyalsiz açılır, sorgu hatası asıl nedeniyle döner | uretim-panosu-saha.test.ts "tezgâh sinyali" | aynı testler: bağsız, duran ve eskimiş okuma; "kapsam: başka iş merkezinin sinyali gelmez" |
| 5338: açık işi olan istasyonun bütün terminalleri 15-20 dakika susunca "Terminalden haber yok" yazar; sessizlik vardiyanın başından önce başlamaz; vardiyası bitmiş ya da hiç haber vermemiş istasyon ve yedi gündür susan cihaz sayılmaz; haber hatası nabzı düşürmez | uretim-panosu-saha-kurallar.test.ts "terminalden haber yok"; uretim-panosu-saha.test.ts "terminalden haber"; istemci cihaz-nabzi.test.ts "terminal açılmış sekmede..." | aynı testler: bağsız cihaz, terminali açamayan kişi, başka iş merkezi, bozuk kimlik |
| 5338 (ekran): beş sayının toplamı kart sayısıdır; kişinin girdiği mola ve duraklatma nedeni kişi kartında, kişi penceresinde ve tam ekranda yazılmaz; tam ekranda işi olmayan kişinin adı ve proje yoktur | istemci canli/kurallar.test.ts, canli/Canli.test.tsx | aynı testler: cevapta neden varken ekranın bütün metninde aranır |
