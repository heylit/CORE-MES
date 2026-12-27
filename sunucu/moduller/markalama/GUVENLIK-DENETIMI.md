# GUVENLIK-DENETIMI: markalama (kart #806, dal 806-markalama)

Her uç `uclar.ts`'te `uc({...})` ile. Testler `markalama.test.ts` (gerçek PostgreSQL). Oturumsuz istek her uçta 401 (çekirdek).
Okuma: `{ biri: ['sayfa.markalama'] }`. Test rolleri: operatör (sayfa + seri-ver), kalite (sayfa + durum-yaz), yetkisiz (hiçbiri).
Yerleşik roller (2730-1 a+c): Markalama Görevlisi sayfa, seri-ver ve tanim-yaz taşır; yerleşik operatör hiçbirini taşımaz (MRK-U16, gerçek rollerle).

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `GET /markalama/tanimlar`, `/tanimlar/:id` | sayfa.markalama | yok (okuma) | MRK-U1 (operatör okur) | MRK-U1 (yetkisiz 403) |
| `GET /markalama/tanimlar/:id/onizleme` | sayfa.markalama | sayaç tüketilmez; emir verilirse MRK-07 | MRK-U3 | MRK-U1 |
| `GET /markalama/tanimlar/:id/emirler` | sayfa.markalama | yalnız tanımın malzemesinin açık emirleri | MRK-U3 | MRK-U1 |
| `GET /markalama/emir-ara` | sayfa.markalama | yalnız açık ve malzeme kartı olan emirler, en çok 20 | MRK-U17 | MRK-U17 (yetkisiz 403) |
| `GET /markalama/emirler/:emirId/operasyonlar` | sayfa.markalama | emrin adımları; olmayan emir 404 | MRK-U17 | MRK-U17 (404) |
| `GET /markalama/emirler/:emirId/tanim` | sayfa.markalama | MRK-14; yalnız açık emir | MRK-U17, MRK-U18 | MRK-U18 (404) |
| `GET /markalama/malzemeler/:malzemeId/operasyonlar` | sayfa.markalama | yürürlükteki rota (okuma) | MRK-U17 | MRK-U17 (yetkisiz 403) |
| `POST /markalama/tanimlar/ekle` | markalama.tanim-yaz | MRK-01, 02, 08, 15; (malzeme, op, revizyon, emir) tekil | MRK-U1, MRK-U2, MRK-U17 | MRK-U1 (yetkisiz, operatör 403), MRK-U2 (400, 409), MRK-U17 (400, 409) |
| `POST /markalama/tanimlar/:id/kaydet` | markalama.tanim-yaz | MRK-01, 02; sürüm | MRK-U2 | MRK-U2 (eski sürüm 409) |
| `POST /markalama/birimler/markala` | markalama.seri-ver, tekrar korumalı | MRK-02, 03, 07, 16; seri tekil | MRK-U3, MRK-U17 | MRK-U3 (kalite 403, başka malzemenin emri 422, seri alanı yok 422), MRK-U17 (başka emir ya da revizyon 422) |
| `POST /markalama/birimler/dogrula` | markalama.seri-ver | MRK-06 | MRK-U4 | MRK-U4 (yetkisiz 403, hurda 422, olmayan 404) |
| `POST /markalama/birimler/:id/yeniden-yazildi` | markalama.seri-ver | MRK-23 | MRK-U39 | MRK-U16 (yetkisiz 403), MRK-U39 (eski sürüm 409, red birim 409, olmayan 404) |
| `POST /markalama/birimler/:id/durum` | markalama.durum-yaz | MRK-04, 05; sürüm; satır kilidi | MRK-U5 | MRK-U5 (operatör 403, geçersiz geçiş 409, eksik ya da yersiz neden 400, eski sürüm 409) |
| `GET /markalama/birimler/:id/hurda` | markalama.durum-yaz | yalnız okuma; kilitli operasyon nedeniyle görünür | MRK-H3 | MRK-H12 (403) |
| `POST /markalama/birimler/:id/hurda/kontrol` | markalama.durum-yaz | kaydı koşup geri alır, hiçbir satır kalmaz | MRK-H14 | MRK-H12 (403) |
| `POST /markalama/birimler/:id/hurda` | markalama.durum-yaz ve emre yazarken `uretim-emirleri.uretim-ekle` (bitmiş operasyonu açarken `terminal.uret`); tekrar korumalı | MRK-19, 20, 21; sıra emir, birim; sürüm ve sayılar kilitten sonra | MRK-H1-H8 | MRK-H12 (403), MRK-H13 (400, 409), MRK-H16, H17 (eşzamanlı 409) |
| `GET /markalama/birimler`, `/birimler/:id`, `/emirler/:emirId/ozet` | sayfa.markalama | liste 500 satırla sınırlı | MRK-U4, MRK-U5 | MRK-U1 |

## Yalnız ekranda kalan
- Düğmelerin görünmesi işleme bağlıdır; durum düğmeleri MRK-04'ü yansıtır, karar sunucudadır.
- 3B model modülün iki okuma ucundan gelir (`sayfa.markalama`, 5316): yalnız malzemeye bağlı, 3B biçimindeki, eskimemiş revizyon; taslağı yalnız çizimde görebilen görür. Tanımı olmayan malzemenin modeli `markalama.tanim-yaz` ister. Çizim Merkezi uçlarının yetkisi değişmez.

## Açık konular
Rol satırı Markalama Görevlisi'nde (2730-1 a+c); `markalama.durum-yaz` hiçbir rolde değil, yalnız yöneticide. Kişi kimliği tabloda, ad yok; olayın kişisi denetim kaydı ve `kisi_id` ile.
