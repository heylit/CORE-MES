# ADR 0037 — Bir iş sayısı tek işlevde hesaplanır; ayrı kalan hesabın eşitliği denenir

Durum: kabul (kart 5247; kullanıcı kararı 26.12.2026: 5247 a). ADR 0018'in tek kaynak ilkesini (madde 1 ve 4) bütün iş sayılarına genişletir; ADR 0006'yı
tamamlar.

## Bağlam

- Modül sınırı, bir modülün başka modülün tablosunu okumasını önler (ADR 0006); aynı sayının iki modülde ya da hem sunucuda hem
  ekranda ayrı kurallarla hesaplanmasını önlemez.
- Aynı malzeme için üç ekran üç ayrı eksik gösterdi (kart 5195). Aynı işin kalan adedi üç ekranda üç ayrı formülle bulundu; biri
  ayrılan hatalıyı iki kez düştü (kart 5253). Sipariş onayı, satırları yuvarlamadan topladığı için kayıttan kuruş farkı verdi
  (kart 5254). Vardiya OEE'sinin parçaları terminalde ve OEE sayfasında farklı çıktı (kart 5251).
- Tek kaynak ilkesi plan motorunda yazılıdır (ADR 0018). Malzeme ihtiyacında ortak işlev ve rastgele eşitlik testi (kart 5151),
  finans kaydında veritabanı, sunucu ve ekranın paylaştığı tek KDV kuralı (`paylasilan/finans-motor/kdv.ts`) kuruldu.

## Seçenekler

- **a) Farkı görüldükçe düzeltmek:** her düzeltme iki hesabı bir kez daha eşitler; ikisi yine ayrı değişir.
- **b) Bütün hesapları tek hesap modülünde toplamak:** modüllerin kendi verisinin ve kuralının sahibi olmasını bozar.
- **c) Sahibi belli tek işlev; ayrı kalan hesap için eşitlik testi.**

## Karar

1. **Her iş sayısının tek sahibi ve tek işlevi vardır (c).** Malzeme ihtiyacı, kalan adet, stok değeri, maliyet, termin ve OEE
   sahibi modülün `kurallar.ts` dosyasında hesaplanır. Başka modül sonucu `disari.ts` ile alır, yeniden hesaplamaz.
2. **Bir ad, bir tanım.** Aynı adla gösterilen sayı aynı işlevden gelir. İki tanım gerekiyorsa adları ayrılır: sağlam hedefine kalan
   ile işlenecek kalan iki ayrı sayıdır.
3. **Ekran iş sayısı hesaplamaz.** İstemci sunucunun verdiği sayıyı biçimler. Kaydetmeden önce anlık gösterim gerekiyorsa işlev
   `paylasilan/` altındadır ve sunucu aynı işlevi kullanır.
4. **Para satırda kuruşa yuvarlanır, sonra toplanır.** Ekranın ve basılan belgenin toplamı kaydın toplamıdır; yuvarlanmamış çarpımlar
   toplanmaz.
5. **Ayrı kalan hesabın eşitliği denenir.** Hız ya da ekran gereği iki hesap kalıyorsa ikisi aynı rastgele girdilerle
   karşılaştırılır (ADR 0025 madde 7); fark testi kırar.
6. **İki hesabın farkı bir hesap silinerek kapanır.** Silinemiyorsa madde 5'in testi aynı teslimde yazılır.

## Sonuçlar

- Var olan ekranlar bir kerede taranmaz; bir ekranın sayısına dokunan iş onu tek kaynağa geçirir.
- İlk uygulamalar Okut'taki kalan adet (kart 5253), sipariş onayının toplamı (kart 5254) ve Üretim Terminali'nin Analiz panelidir
  (kart 5251); üçü de sayıyı kaydın hesabından okur.
- Denetim: gece denetçisi sunucunun söylediği stok, sevk ve fatura kalanını kayıttan yeniden hesaplar (`k12-uc-sayi-ayni.ts`); yeni
  tek kaynağa geçen sayı bu yoklamaya ya da madde 5'in testine eklenir.

## Vazgeçilenler

- **a:** fark kapanır, iki hesap kalır.
- **b:** sahiplik ve modül sınırı kararıyla çelişir (ADR 0001, ADR 0006).

## Doğrulanmadı

- İki yerde hesaplanan sayıların tam listesi çıkarılmadı; araç bunu bulamaz, ekran ekran bakılır.
- Satın alma sipariş emri KDV'yi satır satır, satış ve finans belge toplamından yuvarlar; hangisinin kalacağı muhasebeyle
  belirlenmedi.
