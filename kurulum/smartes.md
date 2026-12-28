# SmartES bağlantısı kurulumu (kart #778; ADR 0013)

Sunucu SmartFactory MES'in (SmartES) kurum içindeki SOAP servisine doğrudan bağlanır. İstek ancak iki koşul birlikteyken çıkar:
Sistem Ayarları'nda "SmartES bağlantısı" anahtarı açık (varsayılan kapalı) VE `TMIV2_SMARTES_ADRESI` tanımlı. Biri eksikse istek atılmaz,
sunucu açılır; SmartES sayfasındaki "Bağlantı durumu" ve `/saglik/ayrinti` nedeni gösterir.

## Ortam değişkenleri

| Değişken | İçerik |
|---|---|
| `TMIV2_SMARTES_ADRESI` | Servisin `.asmx` adresi, `http://` ya da `https://` ile; yalnız kurum içi (özel IP ya da tek parçalı sunucu adı). |
| `TMIV2_SMARTES_AD_ALANI` | İsteğe bağlı; servisin XML ad alanı. Verilmezse `http://tempuri.org/`. Adres olmadan verilirse sunucu açılmaz. |

Değerler `.env` dosyasına (depoya girmez) ya da sunucu servisinin ortamına yazılır; depoya, karta, belgeye girmez.

## Açmadan önce

1. TMI SmartES'teki "ERP'ye aktarıldı" (IsErp) işaretini koymaz (346 a); bu işareti kullanan eski bağlantı olduğu gibi sürer.
2. SmartES > Kod eşlemeleri sayfasında istasyon ve makine kodlarını girin. İş emri yalnız eşlenmiş istasyona gider.
3. Servisin WSDL'ini (`?WSDL`) açıp şu adları ve parametrelerini doğrulayın; farklıysa bildirin (kod tek dosyada değişir: `sunucu/moduller/smartes/kurallar.ts`):
   - Okuma: `WorkOrdersStatusList` (üretim); `DownTimeStatusListWithoutWorkOrder` (duruş; `START_DATETIME`, `END_DATETIME`, `WORKSTATION_CODE`,
     `MACHINE_CODE`, `INCLUDE_ACTIVES`); `ActiveMachinesList` ve ardından makine başına `AlarmsList` (`MachineID`, `StartDatetime`, `EndDatetime`).
     Alarm satırında kimlik yoktur; kayıt makine + `ALARMTYPE` + `ALARMNO` + `START_DATETIME` ile tekildir.
   - İşaretlemeden okuma: `WsWorkordersRejectStatusList` (hurda), `WarehouseStatusList` (ambar), `QualityControlStatusList` (kalite).
   - Yazma: `WorkOrdersCreateUpdate`. Operasyon açılmaz (`OperationCreateUpdate` çağrılmaz): operasyon kodu önek + adım no (TRN20) olarak `OperationList`te aranır, yoksa iş emri beklemede kalır. `SetErpOkRed` çağrılmaz (346 a). İş emrinde çarpan belgedeki yazımla `Multipler`
     adıyla ve her zaman 1 gider; `QuantityUpdate` miktar önceki gönderimden farklıysa true, değilse false; kapatmada false.
     `QuantityUpdate` olmadan SmartES'in miktarı değiştirmeyebileceği bir varsayımdır; ilk gönderimde doğrulayın.
   - Tanım: `WorkStationList` ve `WorkStationCreateUpdate`, `StocksList` ve `StockCreateUpdate`.
   - `DownTimeList` ve `RejectsList` hareket değil, yalnız tanım (ad, renk, grup) döner; kullanılmaz.
   Liste satırlarının alan adlarını da doğrulayın (ilk okumadan sonra satırın ham hâli veritabanında `ham` sütunundadır).
4. Anahtarı açın. İlk okuma son 24 saati alır; sonra 5 dakikada bir (duruş, alarm, kalite, hurda ve ambar 15 dakikada bir) okunur.

## Ne yazar

SmartES'teki üretim verisi silinmez, değiştirilmez. Yazılan yalnız: planlı iş emrinin açılması ve
güncellenmesi, biten ya da iptal edilen işin SmartES'te kapatılması. Üretim emrindeki SmartES menüsünden, yalnız kişi isteyince,
iş pasife alınır; CORE'un açtığı ve hiç üretimi olmayan iş yönetici isteğiyle silinir (ADR 0013).
"SmartES: beklemedeki emrin işini pasife alma" ayarı açıksa beklemedeki emrin başlamamış işi de pasife alınır ve bekletme kalkınca açılır.

## İş emri gönderimi: elle ya da otomatik

"SmartES: iş emri gönderimi" ayarı varsayılan `Elle`dir: yeni iş emri ve değişiklik, biri üretim emrindeki SmartES rozetinden ya da
listedeki "SmartES'e gitmeyen" süzgecinden Gönder demeden gitmez. Biten ve iptal edilen iş iki kipte de kendiliğinden kapanır. İleri tarihli ya da bir aydan eski planlı iş de kapanır; SmartES'te bulunamayanın nedeni adımın rozetinde yazar.

- Sürüm kurulunca: gönderilmeyi bekleyen işler ve bekleyen değişiklikler artık kendiliğinden gitmez; "SmartES'e gitmeyen" süzgecinde durur, oradan topluca gönderilir. SmartES'te açık olan işler açık kalır.
- Kurulum anında SmartES'te açık duran, CORE'da bitmiş, iptal ya da silinmiş eski işler kendiliğinden kapanmaz: SmartES > İş emri gönderimi'nde "SmartES'te açık kalan eski işler" bölümünde listelenir, seçilenler "SmartES'te kapat" ile kapanır (onar onar, birkaç turda). Kurulumdan sonra biten işler kendiliğinden kapanır; kurulumdan hemen önce bitip daha kapanmamış iş de listeye düşebilir.
- `Otomatik`e dönünce: bekleyen bütün işler ve değişiklikler ilk turda (en geç 5 dakika) gider. Dönmeden önce o süzgece bakın.

## Beklemedeki emir

- Beklemedeki emrin başlamamış adımı iki kipte de gönderilmez. Bekletmeden önce verilmiş Gönder isteği bekletme kalkınca bugünkü değerle gider.
- Gönderilmiş ama başlamamış işin SmartES'te de beklemesi bir ayardır ve kapalı gelir. Açmadan önce SmartES'e gönderilmiş bir deneme işini menüden pasife alın, sonra yeniden açın; SmartES iki seferde de doğru görünüyorsa ayarı açın. Bir günden uzun süredir açık çalışması olan bir iş varsa emrini bekletip işin SmartES'te açık kaldığına da bakın: CORE çalışan işi pasife almamalıdır. Birden çok makineli bir işle de deneyin: SmartES makine alanını birden çok değerle döndürürse CORE o işi yazmaz, "okunamayan alan: makine" nedeni görünür ve iş SmartES'te elle pasife alınır.
- Ayar açılınca o an beklemede olan bütün emirlerin başlamamış işleri en geç 5 dakikada pasif olur. Kapatılırsa yeni iş pasife alınmaz; pasife alınmış olanlar bekletme kalkınca yine açılır.
- Dokunulmayanlar: başlamış adım, SmartES'te çalışması süren iş, SmartES'ten elle eşlenen ya da alınan iş, kişinin kendisinin pasife aldığı iş.
- SmartES bir işi pasife almaz ya da açmazsa nedeni rozetin yanında yazar ve sistem yeniden dener. Acele iş SmartES'ten elle açılır.
- Eski sürüme dönmeden önce ayarı kapatın ve beklemedeki emirleri devam ettirip işlerin SmartES'te açıldığına bakın: eski sürüm bekletme için pasife alınmış işi kendiliğinden açmaz.

## Eşleme, pasife alma ve silme

- İlk kullanımda deneme emriyle başlayın: CORE'da deneme emri açın, gönderin, SmartES'te göründüğünü doğrulayın; "SmartES'te pasife al" deyip SmartES'te pasif olduğuna bakın; sonra "SmartES'ten sil" deyip SmartES listesinden kalktığına bakın. Biri beklenen gibi olmazsa gerçek emirde kullanmayın.
- Pasife alınan ya da silinen iş, üretim emrinden Gönder ile yeniden açılır.
- Eski sürüme dönmeden önce "SmartES bağlantısı" anahtarını kapatın. Eski sürüm eşlemeyi, koparmayı ve kapatma isteğini bilmez: eşlenen adımı kendi numarasıyla ikinci iş olarak açabilir, koparılan adımı yeniden gönderebilir. Dönmeden önce şu listeyi alın ve anahtarı, bu adımlara elle bakmadan açmayın:

```sql
SELECT o.is_emri_id, o.tur, o.smartes_is_emri_no, o.zaman FROM smartes_bag_olayi o ORDER BY o.is_emri_id, o.zaman;
SELECT is_emri_id, islem, durum FROM smartes_istek WHERE islem <> 'gonder' ORDER BY id;
```
