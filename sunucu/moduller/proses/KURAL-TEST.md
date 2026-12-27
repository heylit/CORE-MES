# KURAL-TEST: proses

Belge 4406 (CAPP K2, operasyon kuralları) ile açıldı; PRS-K2, PRS-K3 (4407, süre önerisi), PRS-K4 (4408, cep ve kanal koşulları) ve PRS-K5 (4409, kesme değerleri) kurallarını kapsar.
Saf: `sunucu/moduller/proses/kurallar.test.ts`. Uç (gerçek PostgreSQL): `sunucu/moduller/proses/kural.test.ts`, `sunucu/moduller/proses/oneri.test.ts`. İstemci: `istemci/src/moduller/proses/OperasyonKurallariSayfasi.test.tsx`.
Kısıtlar: göçler `20261212180000_proses_operasyon_kurali.sql` ve `..._proses_operasyon_kurali_cep.sql`.

| Kural | Test | Kısıt / tetikleyici |
|---|---|---|
| PRS-K2-1 | saf: "PRS-K2-1: her koşul türünde eksik ve fazla parametre reddedilir, doğrusu geçer", "PRS-K2-1: değer listesi, L/D sınırı ve metin uzunluğu"; uç: "PRS-K2-1 parametre: yanlış eşik ya da değer 400 ve alanı; satır yazılmaz"; göç: "göç: koşula göre eşik ve değer zorunlu ya da yasak (proses_operasyon_kurali_parametre)" | `proses_operasyon_kurali_parametre`, `proses_operasyon_kurali_esik`, `proses_operasyon_kurali_deger`, `proses_operasyon_kurali_kosul` |
| PRS-K2-2 | saf: "PRS-K2-2: pasif tiple yeni kural ve başka pasif tipe taşıma reddedilir; tipi kalkmış kural yalnız pasif yapılarak kaydedilir"; uç: "PRS-K2-2 pasif tip: yeni kural ve aktif kaydet 400; aynı tipli kural pasif yapılarak kaydedilir"; liste: "liste: sıra ve kimlikle; pasif kural ve pasif tip işaretli döner" | FK `proses_operasyon_kurali_tip` (olmayan tip) |
| PRS-K2-3 | uç: "PRS-K2-3 sürüm: kaydet sürümü artırır, pasif yapar; eski sürümle 409; olmayan kural 404" | `UPDATE ... WHERE id = $ AND surum = $eski` |
| Tekrar | uç: "tekrar: aynı istek kimliğiyle iki ekle tek satır yazar" | istek kimliği deposu |
| PRS-K2-4 | saf: "sınırda eşitlik tutar: L/D ≥, çap ≤ ve ≥, iç radyüs ≤", "kör / geçiş ayrımı; geçişi bilinmeyen delik kör ve geçişte atlanır, \"hepsi\"de sayılır (Risk k2)", "çok grupta tutan kural tek sonuç verir, neden en uç değerle; ölçüsü bilinmeyen delik tutmaz ve hata vermez (Test 1, 7)", "diş adayı, pah, havşa ve tip; özellik yoksa tutmaz", "şekil verisi yoksa şekil kuralı değerlendirilmedi (tutmadı değil); tip ayrı okunur (Risk k1)", "metin Türkçe harf ve büyük/küçük farkı gözetmez, ilk tutan alanı söyler; sertifika formdaki seçimden"; uç: "analiz durumları ayrı (Test 3): ...", "metin ve sertifika sorgudan (Test 4): ...", "çok grup tek öneri (Test 1), aynı tip iki kural iki öneri (Test 2); ..." | yok (hesap; sonuç saklanmaz) |
| PRS-K4-1 | saf: "PRS-K4-1: cep, kanal ve çevresel kanal; ..."; uç: "PRS-K4 cep ve kanal koşulları uçtan: ..." | `proses_operasyon_kurali_kosul`, `proses_operasyon_kurali_parametre` (göç testi "göç 4408: ...") |
| PRS-K4-2 | saf: "PRS-K4-2: cep derinliği / köşe radyüsü sınırda tutar; keskin köşe her eşikte tutar; ölçülemeyen cep \"tutmadı\" değildir" | yok (hesap) |
| PRS-K4-3 | saf: "PRS-K4-3: işleme yönü ve serbest yüzey sınırda tutar; ..."; sınırlar "PRS-K2-1: değer listesi, ..." | yok (yön tam sayı ve yüzde sınırı sunucu kuralında) |
| PRS-K4-4 | saf: "PRS-K4-4: eski modelde cep koşulları \"tutmadı\" değil bakılmadı; ..."; istemci: "4408: model okundu ama bir kısım kurala bakılamadıysa ..." | yok |
| PRS-K3-1 | saf: "PRS-K3-1: k'ıncı Freze adayın k'ıncı Freze adımıyla eşleşir; ..."; uç: "hesap: birim işlem ölçümünden, ayar hazırlık ölçümünden (karışmaz); k'ıncı Torna k'ıncı Torna ile; ..." | yok (hesap; öneri saklanmaz) |
| PRS-K3-2 | saf: "PRS-K3-2 ortanca: ... (T5)", "PRS-K3-2: ayar hazırlık ölçümünden, birim işlem ölçümünden; karışmaz; ...", "Risk 3: ortancası 0,00 olan birim önerisi null; ..."; uç: "boş defter (T9): ...", "hesap: ..."; rota: "hazırlık (4407): ayrı ölçümlerin son 5 ortancası; ..." | `proses_on_rota_operasyonu_onerilen_birim_dk` (> 0), `proses_on_rota_operasyonu_onerilen_ayar_dk` (>= 0): sure-onerisi.test.ts "göç: ..." |
| PRS-K3-3 | saf: "PRS-K3-3: fason ve dış kontrol adımı eşleşmez, sırayı da tüketmez; ..."; uç: "hesap: ... dış adım eşleşmez; ..." | yok |
| PRS-K3-4 | kontrol satırı istemcide (uygulanan değerlere bağlı); D3 ekran testinde | yok |
| PRS-K3-5 | saf: "PRS-K3-5 az ölçüm (T4): 2 ölçüm uyarır, 3 ölçüm uyarmaz (n < 3); ..."; uç: "hesap: ... az ölçüm ve kaynak" | yok |
| Yetki (madde 4) | uç: "yetki (T8): recete-rota.oku yoksa öneri ve kaynak yok, neden yetki-yok; geometri.oku yoksa tahmin null" | yok |
| PRS-K5-1 | saf: "PRS-K5-1: çaplı sınıfta iki uç gerekir ve uçlar eşit olabilir; ..."; uç (`kesme.test.ts`): "T20 denetim: ...", "T19 tekillik: ...", "T19 eşzamanlı iki ekle tek satır yazar; ..."; göç: "T20 göç: aynı sınırlar veritabanında da var"; istemci: `KesmeDegerleriSayfasi.test.tsx` | `proses_kesme_degeri_cap`, `_vc`, `_ilerleme`, `_kaynak`, `_malzeme`, `_sinif`, `_takim_malzemesi`, `_isleme`, `proses_kesme_degeri_kapsam_tek` |
| PRS-K5-2 | saf: "çapı okunamayan delik gereksinim kalır, ...", "freze listesi sınırlı, ..."; uç (`takim-onerisi.test.ts`): "delik grubu ve en küçük iç köşe tek gereksinim; ...", "T29 şekil durumları ayrı; ..." | yok (hesap; öneri saklanmaz) |
| PRS-K5-3 | saf: "T11 matkap payı ...", "T16 iç köşe R5: ...", "T17 kartta yazılı malzeme grubu ..."; uç: "Z4, T28 raftaki adet: ..." | yok |
| PRS-K5-4 | saf: "T18 aralığı tutan bütün değerler döner, ..."; uç: "pasif kesme değeri önerilmez; ..."; ekran: takımın malzemesi seçilmeden değer nota yazılmaz (`TakimOnerisiPenceresi.test.tsx`) | yok |
| PRS-K5-5 | saf: "T21 devir ve ilerleme hızı: ..." | yok |
| PRS-IZ-1 (5047) | uç (`liste-izi.test.ts`): "PRS-IZ-1: beş liste kaydı açanı ve son düzenleyeni verir"; ekran: `kayit-izi.test.tsx` | yok (okuma) |
| PRS-IZ-2 (5047) ön rota listesinde onaylayan sütunu seçimden açılır; taslakta boş | ekran: `kayit-izi.test.tsx` "Ön rota: Onaylayan seçimden açılır" | yok (okuma) |
