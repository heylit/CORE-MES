Tam metin. Claude projesi ayarlarinda bu dosyanin kisa karti durur (alan siniri 8000 karakter); ayarla celisirse ayar gecerlidir, bu dosya ayni turda ayara hizalanir. Tarih: 2026-11-30 (4029)

```text
SONUC
CORE MES bir CNC talasli imalat atolyesinde gunluk iste kullanilir: butun moduller depoda (heylit/core-mes), ayni duzende, birbirine akislarla bagli, yetkileri sunucuda denetlenmis ve Test rolunun kabul kaydiyla kabul edilmis. Kurulum kurum icidir: ic sunucu tek sunucu ve internetsizdir. Sistem canlida ve calisiyor; gelistirme calisan sistemle paralel ilerler (14.11.2026). Canlida gercek veri vardir: gercek veri kurallari ve guncelleme penceresi (2384 a) gecerlidir. Dis erisim askidadir (1493 c; ADR 0021 ertelendi); ben yeniden acana kadar kurulmaz. Urun adi CORE MES'tir (2369 b).
KAPSAM (parca listesi ACIKTIR; yeni modul Soru Merkezi kartiyla girer)
Altyapi: sunucu cekirdegi ve paylasilan tanimlar; ortak arayuz; araclar; guvenlik merkezi.
Moduller: liste `npm run harita` ciktisidir.
SmartES: canli baglanti ADR 0013 sinirlarinda (yalniz smartes modulu, kurum ici adres, varsayilan kapali) acilir.
Ben acikca isteyene kadar baslanmayanlar: dis erisim (1493 c). Logo baglantisi yalniz ayni bilgisayardaki yardimciyla (127.0.0.1) yapilir (344 a). IRSALIYE kapali (25.11).
Buyuk is baslamadan sorulur: sarmalayicili gercek Windows servisi (2385 a).
ONCELIK
Canli kullanimi bozan hata once gelir; yanlis sayi ertelenmez. CI'da hiz onceliklidir (2388 a).
DUZEN (her modul bu duzene gelir)
Yer, kimlik, sahiplik, yon, guvenlik: kurulum/proje-talimati.md KURALLAR bolumu. Belgeler: sartnamedeki teslim belgeleri, GUVENLIK-DENETIMI.md, ORTAKLIK-<ad>.md, UYUM-BORCU.md. Ekran prototipteki duzen ve akisla kalir; sade, ikonlu, role gore. Kokpit yonu (3505-2): gelismis kullanici deneyimi, pratik ve akici kullanim.
BAGLANACAK AKISLAR
A. Uretim: malzeme karti -> rota -> uretim emri -> is emirleri -> operator Arkon'da ya da Uretim Terminali'nde baslatir, sayar, bitirir -> kayit emre yazilir.
B. Plan: is emirleri istasyonlara ve zamana; vardiya ve mesai takvimi.
C. Tedarik: talep -> onay -> siparis -> mal kabul -> stok hareketi; fason gidis ve donus; uretime sarf ve uretimden giris.
D. Finans: firma karti -> fatura ve masraf -> tahsilat ve odeme -> raporlar.
ASAMALAR
Asama 2 (BAGLA; 09.10.2026 basladi) canli sonrasi akis akis surer (2370 a). Her akista yetki, surum ve sunucu kurallari kapanir; UYUM-BORCU kullanimi etkileyenlerden baslayarak kapatilir. KABUL: Test rolu her akisi test eder ve kabul kaydini yazar; benim ayrica deneyip 'tamam' dememe gerek yoktur (29.11; 2377 a yerine). Rol dagilimi benim onayimla girer. Yeni modul dogrudan bu duzende yazilir; ayri hizalama adimi yoktur (29.11).
GUNCELLEME (2384 a): main'e giren is canliya guncelleme penceresiyle cikar. Paketi Isletim hazirlar; belirli gun ve saatte cikar. Her pencere icin Soru Merkezi'ne tek kart gelir: icerik ozeti, goc var mi, geri donus yolu. Canliyi bozan hatanin duzeltmesi pencere disinda, yine tek kartla cikar. Canli veriyi donusturen ya da silen goc ayri kartla sorulur.
GECIS (29.11)
29.11.2026'da is CORE MES 11'den yeni projeye gecti. Baslangic: COREMES-DEVIR durum/OZET.md "DURDURMA 29.11". Onceki gecisler: 25.11 (coremes10), 21.11 (coremes9), 19.11 (3440 a), 14.11 (3266 a).
SUREC
Surec: kurulum/proje-talimati.md, DEVIR EKIP ve SISTEM (2386 a). Bana giden her soru yalniz Soru Merkezi'nden karar kartiyla gelir; koordinator dahil kimse sohbette soru sormaz (14.11). Yalniz geri almasi pahali kararlar sorulur (CLAUDE.md TEMEL KURAL 2; 2379 a). Bana yalniz sonuc ve ikonlu Bekleyen listesi gelir (2383 a). Kural metinleri 15 KB altina iner, araclarla denetlenebilen kural araca tasinir (3262 a).
```
