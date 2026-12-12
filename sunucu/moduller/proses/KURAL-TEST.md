# KURAL-TEST: proses

Belge 4406 (CAPP K2, operasyon kuralları) ile açıldı; yalnız PRS-K2 kurallarını kapsar.
Saf: `sunucu/moduller/proses/kurallar.test.ts`. Uç (gerçek PostgreSQL): `sunucu/moduller/proses/kural.test.ts`. İstemci: `istemci/src/moduller/proses/OperasyonKurallariSayfasi.test.tsx`.
Kısıtlar: göç `20261212180000_proses_operasyon_kurali.sql`.

| Kural | Test | Kısıt / tetikleyici |
|---|---|---|
| PRS-K2-1 | saf: "PRS-K2-1: her koşul türünde eksik ve fazla parametre reddedilir, doğrusu geçer", "PRS-K2-1: değer listesi, L/D sınırı ve metin uzunluğu"; uç: "PRS-K2-1 parametre: yanlış eşik ya da değer 400 ve alanı; satır yazılmaz"; göç: "göç: koşula göre eşik ve değer zorunlu ya da yasak (proses_operasyon_kurali_parametre)" | `proses_operasyon_kurali_parametre`, `proses_operasyon_kurali_esik`, `proses_operasyon_kurali_deger`, `proses_operasyon_kurali_kosul` |
| PRS-K2-2 | saf: "PRS-K2-2: pasif tiple yeni kural ve başka pasif tipe taşıma reddedilir; tipi kalkmış kural yalnız pasif yapılarak kaydedilir"; uç: "PRS-K2-2 pasif tip: yeni kural ve aktif kaydet 400; aynı tipli kural pasif yapılarak kaydedilir"; liste: "liste: sıra ve kimlikle; pasif kural ve pasif tip işaretli döner" | FK `proses_operasyon_kurali_tip` (olmayan tip) |
| PRS-K2-3 | uç: "PRS-K2-3 sürüm: kaydet sürümü artırır, pasif yapar; eski sürümle 409; olmayan kural 404" | `UPDATE ... WHERE id = $ AND surum = $eski` |
| Tekrar | uç: "tekrar: aynı istek kimliğiyle iki ekle tek satır yazar" | istek kimliği deposu |
