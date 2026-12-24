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
