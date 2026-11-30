# Modul haritasi: plan
Otomatik bolum dosyada tutulmaz (3981 a): CORE-MES'te `npm run harita -- --modul plan --kisa` koddan o anki ozeti basar (dosyalar, uclar, islemler, tablolar, son gocler, ortak bagimliliklar). Ayrinti: `npm run harita -- --modul plan`.
Bu dosyada yalniz elle yazilan bilgi durur. Yazar teslimde degisen maddeyi ayni yamada gunceller.

## Bilinen tuzaklar
- Para tasiyan yeni olay adi IZ_PARA_OLAYLARI'na da girer (maliyet-gizleme.ts); girmezse maliyet-gizleme-olaylari.test.ts kirmizi (3967).
- Ayrinti suzmesi ad tabanlidir; tek istisna eski 'Mesai kurali' + "kisiEk:" satiri (maliyet-gizleme.ts olayGizliMi, 3973).
- Bekleyen kalem ayrintisi deftere kopyalanir (degisiklik-defteri-kurallar.ts defterSatirlari); okuma ve araOku okuyana gore suzer (3947).
- kisi-<id> el tezgahi: GEVSEK.tvardiya vardiyasini silmez (motor/girdi.js ve istemci motor/kurallar.ts aynasi); ek mesai ve durus acilmaz (3920, 3921).
- normalVardiyadaMi sunucu (atolye-komutlari-kurallar.ts) ve istemci (planlama/maliyet/kurallar.ts) iki kopya; ikisi birlikte degisir.
- Malzeme gelisi yalniz satin alma siparisi ve onayli talep (planlama-servis.ts:430, motor/girdi.js:753); ayri yari mamul emri gelis sayilmaz, cok katmanli emir bekler.
