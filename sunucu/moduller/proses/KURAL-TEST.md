# KURAL-TEST: proses

Belge 4406 (CAPP K2, operasyon kuralları) ile açıldı; yalnız PRS-K2 kurallarını kapsar.
Saf: `sunucu/moduller/proses/kurallar.test.ts`. Uç (gerçek PostgreSQL): `sunucu/moduller/proses/kural.test.ts`, `sunucu/moduller/proses/oneri.test.ts`. İstemci: `istemci/src/moduller/proses/OperasyonKurallariSayfasi.test.tsx`.
Kısıtlar: göç `20261212180000_proses_operasyon_kurali.sql`.

| Kural | Test | Kısıt / tetikleyici |
|---|---|---|
| PRS-K2-1 | saf: "PRS-K2-1: her koşul türünde eksik ve fazla parametre reddedilir, doğrusu geçer", "PRS-K2-1: değer listesi, L/D sınırı ve metin uzunluğu"; uç: "PRS-K2-1 parametre: yanlış eşik ya da değer 400 ve alanı; satır yazılmaz"; göç: "göç: koşula göre eşik ve değer zorunlu ya da yasak (proses_operasyon_kurali_parametre)" | `proses_operasyon_kurali_parametre`, `proses_operasyon_kurali_esik`, `proses_operasyon_kurali_deger`, `proses_operasyon_kurali_kosul` |
| PRS-K2-2 | saf: "PRS-K2-2: pasif tiple yeni kural ve başka pasif tipe taşıma reddedilir; tipi kalkmış kural yalnız pasif yapılarak kaydedilir"; uç: "PRS-K2-2 pasif tip: yeni kural ve aktif kaydet 400; aynı tipli kural pasif yapılarak kaydedilir"; liste: "liste: sıra ve kimlikle; pasif kural ve pasif tip işaretli döner" | FK `proses_operasyon_kurali_tip` (olmayan tip) |
| PRS-K2-3 | uç: "PRS-K2-3 sürüm: kaydet sürümü artırır, pasif yapar; eski sürümle 409; olmayan kural 404" | `UPDATE ... WHERE id = $ AND surum = $eski` |
| Tekrar | uç: "tekrar: aynı istek kimliğiyle iki ekle tek satır yazar" | istek kimliği deposu |
| PRS-K2-4 | saf: "sınırda eşitlik tutar: L/D ≥, çap ≤ ve ≥, iç radyüs ≤", "kör / geçiş ayrımı; geçişi bilinmeyen delik kör ve geçişte atlanır, \"hepsi\"de sayılır (Risk k2)", "çok grupta tutan kural tek sonuç verir, neden en uç değerle; ölçüsü bilinmeyen delik tutmaz ve hata vermez (Test 1, 7)", "diş adayı, pah, havşa ve tip; özellik yoksa tutmaz", "şekil verisi yoksa şekil kuralı değerlendirilmedi (tutmadı değil); tip ayrı okunur (Risk k1)", "metin Türkçe harf ve büyük/küçük farkı gözetmez, ilk tutan alanı söyler; sertifika formdaki seçimden"; uç: "analiz durumları ayrı (Test 3): ...", "metin ve sertifika sorgudan (Test 4): ...", "çok grup tek öneri (Test 1), aynı tip iki kural iki öneri (Test 2); ..." | yok (hesap; sonuç saklanmaz) |
