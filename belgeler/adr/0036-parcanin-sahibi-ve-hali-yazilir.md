# ADR 0036 — İşin parçasının sahibi ve hâli yazılır, sayımlardan çıkarılmaz

Durum: kabul (kart 5247; kullanıcı kararı 26.12.2026: 5247 a). ADR 0025 madde 3'ün üretim akışında uygulanmasıdır; ADR 0006'yı tamamlar.

## Bağlam

- Yarı mamul stokta malzeme kartı ve işlem hâliyle (statü) durur. İşe ait payı `stok_rezerve` tutar; kaydın anahtarı malzeme, hâl
  ve emirdir (`stok_rezerve_tek`), konum ve lot yoktur. İki işin parçası aynı istasyonda durduğunda hangisinin kimin olduğu
  kayıttan okunamaz, sıradan ve sayımlardan çıkarılır.
- Bölünen işte üst iş, kol ve öteki parti aynı malzemeyi ve hâli paylaşır. Kolun payı; üstün ve kolun geçtiği yerlere, bölünmenin
  zamanına ve yoldaki teslime bakan bir öncelik sırasıyla her okumada yeniden dağıtılır (`kollariniPaylastir`). Her yeni taşıma
  durumu bu sıraya yeni bir basamak ya da istisna ekler.
- Parçanın hâli dört ayrı listeden birleştirilir: adım (`IS_EMRI_DURUMLARI`), kalite (`KALITE_DURUMLARI`), teslim
  (`TESLIM_DURUMLARI`) ve hatalı kararı (`HATALI_KARARLARI`). ADR 0025 madde 3, izinli geçişlerin `paylasilan/durum-gecis.ts`
  `GecisTablosu` ile yazılmasını ister; üretim adımı, teslim ve kalite kararı bu tabloyu kullanmaz.

## Seçenekler

- **a) Sahibi hesaplamayı sürdürmek:** göç yoktur; her yeni taşıma ve bölme durumu yeni bir çıkarım ister.
- **b) Her parçaya tekil numara:** en kesin izlenebilirliktir; atölyede her parçanın okutulmasını gerektirir.
- **c) Parça grubunun sahibini konum ve lot düzeyinde yazmak:** yalnız ekleyen göç ister; okutma artmaz.

## Karar

1. **Sahip yazılıdır (c).** İşe ait yarı mamulün her bakiye satırı (malzeme, hâl, konum, lot) emirlere paylaştırılır. Payların
   toplamı bakiyeyi aşamaz; veritabanı işlem sonunda denetler (`stok_bakiye_defter_esit` kalıbı).
2. **Sahibi yalnız sahip değiştiren işlem değiştirir:** ayırma ve kaldırma; üst iş ile kol arasında bölme, dağıtma, birleşme ve
   kolun iptali; işler arası onaylı aktarma; iş kapanınca artana dönüşme ve bitiş geri alınınca işe dönme. Yolların tam listesi
   göçle birlikte stok modülünün `KURAL-TEST.md` dosyasına yazılır; listede olmayan yol sahibi değiştirmez. Bölünen işte kolun
   var olan payı bölme anında üst işin lotundan ayrılır; yoldaki, hazırlıktaki ya da karar bekleyen lot yerine varınca ya da karar
   verilince ayrılır. Parça üretilmeden bölünen işte kolun payı, üst iş o operasyonu bitirince ayrılır (4756). Üstüne katılan
   kolun lotu ayrı kalır; parçası kendi lotuyla sayılır. Bu geçişlerin dışında taşıma, fasona gidiş ve dönüş, sayım ve kalite
   kararı sahibi değiştirmez.
3. **Başka işin parçası kendiliğinden kullanılmaz.** Kendi parçası yetmeyen iş öteki işin parçasını almaz; eksiği kendi adına kalır
   ve uyarı verilir.
4. **Hâl yazılı ve tektir.** Parçanın hâli iki bilgidir: akıştaki yeri (sırada, işlenmiş, yolda, fasonda, tekrar işlenecek, hurda)
   ve kalite durumu (`KALITE_DURUMLARI`). İkisi de aynı anda tek değer taşır. İzinli geçişler `GecisTablosu` ile
   `sunucu/moduller/stok/kurallar.ts` içinde yazılır; tabloda olmayan geçiş reddedilir, tabloya yazılmamış yeni hâl derlenmez.
   Karar bekleyen parçanın üretimde uyarıyla ilerlemesi (135) değişmez.
5. **Sonraki yer hâlden bulunur.** Terminal ve depo sonraki durağı rotadan ve parçanın bitmiş adımından bulur, durduğu
   istasyondan çıkarmaz.

## Sonuçlar

- Göç yalnız ekler. Eski kayıtların sahibi bir kez doldurulur; bulunamayan satır sahipsiz kalır ve listelenir, uydurulmaz. Göçün
  planı ve gerçek veride ölçümü ayrı kartla onaylanır; o zamana kadar pay hesabı (`kollariniPaylastir`) geçerlidir.
- Taşıma ve sayım bir satır daha kilitler; kilit sırası `siraliKilitle` düzenine eklenir.
- Denetim: gece denetçisi başka işin parçasını kullanan hareketi ve adımdaki parça dengesini yoklar
  (`k06-baska-emrin-parcasi.ts`, `k03-operasyon-dengesi.ts`). Durum üretecine iki yoklama göçle ve hâl tablosuyla aynı işte
  eklenir: tablonun her kutusu en az bir kez denenir; bölme, taşıma ve birleşmeden sonra payların toplamı bakiyeyle karşılaştırılır.

## Vazgeçilenler

- **a:** sahip bir yerde yazılı olmadıkça her yeni yol onu yeniden bulmak zorundadır.
- **b:** numara isteyen parça `markalama` modülünde birim birim izlenir; bütün parçalara genelleştirilmez.

## Doğrulanmadı

- Göçün gerçek veride kaç satırı sahipsiz bırakacağı.
- Ek kilidin sayım ve taşıma süresine etkisi.
- Payın ayrı tabloda mı, hareketin emrinden türeyen bir özetle mi tutulacağı; göç planında seçilir.
