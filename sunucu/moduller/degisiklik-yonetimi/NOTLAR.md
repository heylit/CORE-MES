# Değişiklik yönetimi notları

Koddan okunamayanlar: neden, vazgeçilen yol, tuzak. En çok 30 satır.

- Etki kaynağı `KAYNAKLARDAN_ETKI`'dir (1644). Kaynağı null dönen çözücüyle yayınlanmış ECO'da `kararKaynagiBagli` false, kararlar koşulu 'bilinmiyor' kalır. Testler sahte kaynağı servisi doğrudan çağırarak verir.
- Kapanışta 'eksik' de 'bilinmiyor' da durdurur (K16 a). Seri ve üretim kanıtı kapanis-kaniti.ts'te: emre sabitlenen rota ve çizim revizyonu değişen öğeyle karşılaştırılır; emre sabitlenmeyen öğe (NC, kontrol planı, PFMEA, markalama, model) yayından sonra başlayan işte yeni sayılır, çünkü tezgâh güncel sürümü okur.
- Kapanış kanıtı saklanmaz, her okumada hesaplanır: kapandıktan sonra eski revizyonla seri markalanırsa kapanmış ECO'da koşul açık görünür; durum değişmez.
- Bileşeni stoktan gelen son ürün serisinde bileşenin revizyonu bilinmez; ECO ancak yönetici gerekçesiyle kapanır (DY-29). Vazgeçilen yol: bilinmeyeni uyumlu saymak (imza olmayan kanıtı onaylardı).
- Otomatik kararlar yayınlayan kişi adına yazılır: karar satırı kişi ister ve sistemin kişisi yok.
- Numara `ECR-`/`ECO-` ve dört hane kimliktir; yıla göre sıfırlanmaz (prototip numarası yıl taşımıyordu).
- Çevrim talebin açılışından emrin kapanışına kadardır; CCB onayından müşteri onayına geçen iş günleri düşülür (prototip hedef metni "müşteri onay süresi hariç"). `acilis` bu yüzden talebin açılış günüdür.
- İş günü pazartesi-cuma; tatil takvimi yok (bağlamada).
- Malzemeye yabancı anahtar yok (Aşama 2 ayrı göç); kişiye var (`kisi` çekirdek tablosu).
- Seri listesi ucu satırsız ve toplamı null döner: seri kaydı (markalama) bağlı değil; sıfır uydurulmaz.
- Vazgeçilen yol: karar önerisini istemcide hesaplamak; izinli kodlar satıra yazılır ki kısıt (`_verilen_izinli`) veritabanında da tutsun.
- Hata gövdesi düzdür (`{ kod, mesaj, alan }`); doğrulama 400, iş kuralı ihlali de `dogrulama` ile 400.
- Kurul imzaları ayrı tablodadır, talebin gecmis'ine de satır düşer; dördüncü imzanın `ccb_onay` satırı sonuçtur, imza anlamı taşımaz. Göçten önce tek kararla kapanan talepte imza satırı yoktur ve uydurulmaz (`kurul: null`).
- Kurul imzası sürüm istemez: birimler aynı anda imzalar, birinin imzası öbürünün ekranını eskitmesin. Yarışı talep satırının kilidi ve teklikler çözer; imza yine sürümü artırır ki geri çekme eski ekranla geçmesin.
- Yetkilisi olmayan birime sonradan yetkili atanınca bildirim gitmez; görev listesi hakkı o an okuduğu için iş onun listesinde görünür.
- Yürürlük kaydının parçasında malzeme kartına yabancı anahtar yoktur: kart iptali silme denemesiyle sınanır, kendiliğinden yazılan iz yanlış açılmış kartın iptalini engellerdi.
- Uyarır sorusu 409 `ONAY_GEREKLI`, Durdurur 409 `CAKISMA` döner; ikisi de aynı ayrıntıyı (`emirsiz-yururluk`) taşır, istemci metne değil buna bakar. Soracak ekranı olmayan yol (malzeme açılışındaki çizim rafı) Uyarır'da da taslak bırakır.
- "Onayla ve yürürlüğe al" Durdurur'da onayı yazar, yürürlüğü yazmaz (`yururlukEngeli`); Uyarır'da vazgeçilirse onay da yazılmaz.
- NC programı, PFMEA, kontrol planı ve markalama kapısı yazımdan sonra, aynı işlemde sorulur: yeni sürümün donmuş içeriği eskisiyle karşılaştırılabilsin. Kapı fırlatınca yazım bütünüyle geri alınır; dört ekran da uyarıyı görüp aynı okunan sürümle yeniden gönderebilir.
- Aynı dört türde ayara yalnız öğe parçanın son kilitli konfigürasyonundaysa bakılır (3998). Kilitte olmayan ikinci NC programı ya da markalama tanımı bu yüzden Durdurur'da da serbesttir; konfigürasyona sonra değişiklik emriyle girer.
