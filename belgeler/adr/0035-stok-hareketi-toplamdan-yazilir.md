# ADR 0035 — Stok hareketi işin toplamından yazılır; geri alma ayrı kural taşımaz

Durum: kabul (kart 5247; kullanıcı kararı 26.12.2026: 5247 a). ADR 0001'i ve ADR 0025 madde 7'yi tamamlar.

## Bağlam

- Stok yalnız eklenen `stok_hareketi` ile değişir; bakiyenin hareketlere eşitliğini veritabanı işlem sonunda denetler
  (`stok_bakiye_defter_esit`). Hangi miktarın yazılacağı ise komuta göre bulunur: sayım, hurda, kalite kararı, birleşme ve geri
  alma ayrı yollardan geçer (`sunucu/moduller/stok/servis/uretim.ts`). Aynı sayılarla biten iki iş, işlemlerin sırasına göre
  farklı stok bırakabilir.
- Kart 5247'nin denemesinde, sonu elle hesaplanmış geri alma ve karar sıralarının bir bölümü yanlış stokla bitti; yazılacak miktar
  "gereken eksi yazılmış" farkından bulununca yanlış kalmadı (ölçüm kartta).
- Birim miktar kesirliyse (10 kg'dan 6 parça) parça başına yuvarlanmış miktarların toplamı eldekini aşar; fark, yolların her
  birinde ayrı bir hoş görme payıyla (`yuvarlamaPayi`) kapatılır.
- İşe elle verilen malzeme, verildiği anda üretime sarf çıkışı olarak yazılır; iş bölününce kimin ne kadar kullandığı ayrı bir
  pay defterinden (`stok_elle_payi`) bulunur.

## Seçenekler

- **a) Her sıra için ayrı düzeltme:** değişiklik küçüktür; işlem sırasına bağımlılık sürer, her düzeltme yeni bir özel durum ekler.
- **b) Stok hesabını baştan yazmak:** tek kural verir; çalışan bütün yolların yeniden denenmesini ister, o süre boyunca iki hesap
  yaşar.
- **c) Ortak hesap, yol yol geçiş:** gereken miktar tek saf işlevden gelir; yazan yollar sırayla ona geçer.

## Karar

1. **Yazılacak miktar farktır (c).** İşin stoğunu değiştiren işlem, o adımda kararı verilmiş bütün parçaların (sağlam, kabul,
   hurda) gerektirdiği net miktarı hesaplar; yazılmış netle farkını hareket olarak ekler. Fark yoksa hareket yazılmaz.
2. **Hesap tek ve saftır.** Gereken, düşülmüş ve dönecek miktar `sunucu/moduller/stok/kurallar.ts` içindeki tek işlevden gelir.
   Girdisi adımın toplamları ve yazılmış hareketlerdir; işlemin türü ve sırası girdi değildir.
3. **Geri alma ayrı kural taşımaz.** Geri alma toplamı küçültür ve aynı hesabı koşar. Dönen miktar, çıktığı konuma ve lota ters
   hareketle döner (`cikislariGeriAl`); hareket silinmez.
4. **Kapsam iş ve ona katılmış kollardır.** Öteki partinin ya da başka işin parçası hesaba girmez; aktarma ayrı işlemdir (ADR 0036).
5. **Eksik düşülmüş sayılmaz.** Gereken miktar stokta yoksa sayımın geçip geçmeyeceğini malzeme kuralının ayarı belirler
   (`uretim-emirleri.terminal-malzeme-yok`). Hareketi hiç yazılmayan miktar (STK-5019a) düşülmüş sayılmaz, geri almada da dönmez;
   onaylı eksiyle yazılan miktar (STK-U4) düşülmüştür ve geri almada döner. Ortak hesaba geçmeden önce sayılmış işte kalmış eski
   fark kendiliğinden yazılmaz (STK-5019b); listelenir ve sayımla kapanır.
6. **Miktar adetten gelir.** Kilo, toplam adedin yuvarlanmış miktarlarının farkıdır (`adetMiktari`, `birikimliMiktar`); küsurat
   son parçayla kapanır. Parça başına yuvarlanmış miktarlar toplanmaz, yeni hoş görme payı eklenmez.
7. **Yeni özel durum eklenmez.** Yanlış çıkan işlem sırası ortak hesabın testi olur ve hesap düzeltilir. Ortak hesaba geçen yolun
   eski düzeltmesi aynı teslimde silinir.
8. **Elle verilen malzeme işin yanına taşınır (hedef).** Verme transfer, sayım sarf olur. Bu, elle verilenin hâl zincirinin dışında
   kalması kararını (2522 a) değiştirir ve Logo'ya giden sarf fişinin zamanını kaydırır; uygulaması ayrı kart ve ayrı onay ister.
   O zamana kadar 2522 a ve pay defteri geçerlidir.

## Sonuçlar

- Geçiş yol yoldur: önce geri alma ve hurda kararı, sonra kalanlar. Geçmeyen yol eski hesabıyla sürer; hangi yolun geçtiği
  modülün `KURAL-TEST.md` satırında yazar.
- Onaylı malzeme kuralları (hurdanın hangi hâlden düşeceği STK-U3, dallı adımda eksi yazılmaması STK-5019a) ortak hesabın
  içindedir, ayrı yol olarak kalmaz.
- Denetim: durum üreteci (`durum-uretici.test.ts`) her işlemden sonra gereken ile yazılanı karşılaştırır. Rastgele sıralarında
  kapalı tuttuğu türler `NOBET_KAPALI` listesindedir; yolu ortak hesaba geçen tür o listeden çıkar. Gece denetçisi harcanan
  malzemeyi ve geri almanın aynasını yoklar (`k04-hammadde-harcamasi.ts`, `k16-geri-alma-aynasi.ts`). Canlı kaydın gece
  karşılaştırması kart 5202'nindir; yalnız haber verir.

## Vazgeçilenler

- **a:** aynı kökten yeni sıra çıkmasını önlemez.
- **b:** c ile aynı kurala varır; doğru çalışan yolları da aynı anda riske sokar.
- **Farkı gece kendiliğinden yazan düzeltme:** yanlışın nedenini gizler, stok kendiliğinden değişir.

## Doğrulanmadı

- Lot seçimi, çarpan, birden çok fason, SmartES sayımı, iş iptali ve aynı anda iki istek bu hesapla denenmedi.
- Denemenin bazı koşularında fazladan bir uyarı çıktı; uyarının koşulu koda geçerken yeniden yazılır ve sınanır.
