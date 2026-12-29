# Telefon ve tablet denemesi

Kart 4867. Canlıda koşmaz: `TMIV2_ORTAM=test` ve bu makinedeki kendi veritabanını (`tmiv2_<ek>`) ister. Hazırlık üst klasörün `BENIOKU.md`'sindeki 1. ve 2. adımdır.

## Yan yana cihazlar
Uygulama açıkken `npm run cihaz`, sonra tarayıcıda `http://127.0.0.1:4200`. Dört cihaz, dört örnek kişi (`cihazlar.ts`); her çerçeve gerçek
uygulamadır, birinde yapılan iş ötekinde görünür. "Yan çevir" dik ile yatay arasında geçer. Uygulama HTTPS ile açıksa `.env`'deki
`TMIV2_HTTPS_SERTIFIKA` okunur. Ekran klavyesi, iPhone Safari ve kamera burada sınanmaz; onlar gerçek telefon ister.

## Otomatik tur
`npx playwright test -c ekran-testleri/benzetim/telefon --grep kısa` (1 dk) ya da `--grep uzun` (3 dk). Sonuç `TMIV2_ROBOT_SONUC` altındaki koşu
klasöründedir; yeni kusurda çıkış 1'dir ve ekran görüntüsü `ekler/`dedir. Aynı veritabanında ikinci koşuya başka `TMIV2_ROBOT_TOHUM` verin.

- Kısa: 360 dik telefon ve 1024 yan tablette dört günlük iş (sayım, mal kabul, malzeme isteği, onay).
- Uzun: bunlara ek olarak yedi rolün sayfaları, beş ekran boyunda (`sayfalar.ts`). Düzenleme sayfaları yalnız tablette ölçülür.
- Kırmızı: yana taşma, üst üste düğme, alanın üstünde asılı sabit düğme, kaydırmadan görünmeyen parça sayısı ya da İyi +1.
- Widget şeridi içeriğin üstünde yüzer: altındaki öğe sayfası ya da kendi kabı kaydırılınca da çıkmıyorsa kırmızıdır, çıkıyorsa sayısıyla sarıdır.
  Yalnız açılışta şeridin altında olan öğeye bakılır.
- Denenmedi: sayfa açılmadı (yetki yok, adres yok, hata kutusu, boş). Geçti sayılmaz, çıkış 1'dir.
- Tur görmez: kendi kabında yana kayan tablo; kaydırma bilerek konmuş olabilir.
- Sarı: 40 pikselden küçük dokunma hedefi ya da işi bitiren dokunuş `taban.ts`'e göre arttı.

`taban.ts` bugün bilinen kusurlardır; kartı kapanan satır silinir. Tur düzelen satırı "ARTIK YOK" diye söyler. Koşu klasöründeki `taban.json` o
koşunun bütün bulgularıdır; yeni satır oradan ve kart numarasıyla alınır.
