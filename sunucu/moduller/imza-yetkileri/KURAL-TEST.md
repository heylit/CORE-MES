# Kural - test: imza-yetkileri

| Kural | Kod | Test |
|---|---|---|
| IYR-1 Yürürlükteki revizyon, kurul karar no'lu ve yürürlük günü bugün ya da geçmiş olan en yeni yayındır; yoksa null | `kurallar.ts` `revizyonlariSec` | `kurallar.test.ts`; `imza-yetkileri.test.ts` T5 |
| IYR-2 Taslağı ve karar no'suz yayını yalnız `kisiler.rol-yonet` sahibi görür | `kurallar.ts` `duzenleyebilirMi`, `herkeseAcikMi`; `servis.ts` | `kurallar.test.ts`; `imza-yetkileri.test.ts` T5, T6 |
| IYR-3 Yayımlanan revizyon, işleri ve hücreleri değişmez; en çok bir taslak olur | göç `imza_yetkileri_tablolar` tetikleyicileri ve `imza_yetkisi_revizyonu_tek_taslak` | `imza-yetkileri.test.ts` T2, T3, T4 |
| IYR-4 Sınır ve vekil yalnız onaylayan hücrede (birinci imza yalnız vekil taşır); sınır sıfırdan büyük, boş sınır sınırsız | göç kısıtları | `imza-yetkileri.test.ts` T2 |
| IYR-5 Karar no varsa yürürlük tarihi zorunlu | `imza_yetkisi_revizyonu_karar_yururluk` | `imza-yetkileri.test.ts` T2 |
