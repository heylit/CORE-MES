# Kural - test: imza-yetkileri

| Kural | Kod | Test |
|---|---|---|
| IYR-1 Yürürlükteki revizyon, kurul karar no'lu ve yürürlük günü bugün ya da geçmiş olan en yeni yayındır; yoksa null | `kurallar.ts` `revizyonlariSec` | `kurallar.test.ts`; `imza-yetkileri.test.ts` T5 |
| IYR-2 Taslağı ve karar no'suz yayını yalnız `kisiler.rol-yonet` sahibi görür | `kurallar.ts` `duzenleyebilirMi`, `herkeseAcikMi`; `servis.ts` | `kurallar.test.ts`; `imza-yetkileri.test.ts` T5, T6 |
| IYR-3 Yayımlanan revizyon, işleri ve hücreleri değişmez; en çok bir taslak olur | göç `imza_yetkileri_tablolar` tetikleyicileri ve `imza_yetkisi_revizyonu_tek_taslak` | `imza-yetkileri.test.ts` T2, T3, T4 |
| IYR-4 Sınır ve vekil yalnız onaylayan hücrede (birinci imza yalnız vekil taşır); sınır sıfırdan büyük, boş sınır sınırsız | göç kısıtları | `imza-yetkileri.test.ts` T2 |
| IYR-5 Karar no varsa yürürlük tarihi zorunlu | `imza_yetkisi_revizyonu_karar_yururluk` | `imza-yetkileri.test.ts` T2 |
| IY-1 Tutarı karşılayan ilk onaylayan imzalar; tutar limite eşitse o rol, bir kuruş fazlası sonraki rol | `paylasilan/imza-yetkisi-hesap.ts` `imzaYolu` | `paylasilan/imza-yetkisi-hesap.test.ts` T10 |
| IY-2 Çift imza eşiğinin üstünde ikinci imza Finans Müdürü'nün, yoksa Muhasebe Müdürü'nündür; tam eşikte tek imza | aynı dosya `ciftImzaMi`, `ikinciImza` | aynı test T11 |
| IY-3 Alt seviyedeki vekil limitin yarısına kadar onaylar; hücrede vekil limiti yazılıysa o geçer | `vekilSiniri` | T12 |
| IY-4 Asıl ve vekil yoksa iş üst role gider; vekili olmayan rol beklenir | `ustRol` | T13 |
| IY-5 Son 30 günün aynı konulu işleri tutara eklenir; yazılmadıysa eklenmez ve ekran bunu söyler | `toplamDeger`; istemci `KimImzalar.tsx` | T14; `gorunumler.test.tsx` T14 |
| IY-6 Bir kişi iki imza atmaz | `ikinciImza` | T15 |
