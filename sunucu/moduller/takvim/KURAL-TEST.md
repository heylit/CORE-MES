# Kural - test eşlemesi (takvim)

| Kural | Tanım | Test |
|---|---|---|
| TK-K1 | Okuma işlemi olmayan kaynak görünmez; emir kaynakları `sayfa.uretim-emirleri` ile açılır; bağlanmamış kaynak (şu an yok) yetkisi varsa `bekleyenler`'de | kurallar.test.ts "TK-K1..."; takvim.test.ts "TK-02", "TK-03" |
| TK-K2 | Kayıtlar tarih, kaynak sırası, kimlik sırasıyla gelir | kurallar.test.ts "TK-K2..."; takvim.test.ts "TK-02" |
| TK-01 | takvim.oku yoksa 403; ters ya da 93 günden uzun aralık 400 | takvim.test.ts "TK-01" |
| TK-03 | Kaynak yetkisi verilince kaynak eklenir (1163 a) | takvim.test.ts "TK-03" |
| TK-K3 | İzin (1191 a): ik.oku ya da ik.izin-oku bütün izinleri, öteki kişi kendi iznini görür | kurallar.test.ts "TK-K3..."; takvim.test.ts "TK-04"; ik/disari.test.ts "takvim (891)..." |
| TAK-3, TAK-4 (4974) | Arama ve gizlenen kaynaklar adreste durur, bilinmeyen kaynak adı yok sayılır; tarih bugünün yılından farklıysa yıl yazar; arama kutusu hızlı yazılan harfi yutmaz, menüden aramasız gelince boşalır | istemci Takvim.test.tsx "TAK-3..."; ekran-testleri/takvim-arama.spec.ts; tarih.test.ts "tarih metni..." |
