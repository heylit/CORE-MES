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
| IY-7 Limitler soldan sağa artar | `paylasilan/imza-yetkisi-denetim.ts` `isHatalari`; sunucu kaydederken ve yayımlarken, ekran yazarken koşar | `paylasilan/imza-yetkisi-denetim.test.ts`; `taslak.test.ts` T22, T23 |
| IY-8 En üstteki onaylayanın limiti yoktur | aynı | aynı |
| IY-9 En az bir rol onaylar | aynı | aynı |
| IY-10 (uyarı) Vekilin limiti kendi limitini geçmiyorsa vekalet işe yaramaz | `isUyarilari` | aynı test; `taslak.test.ts` T22 uyarılı iş kaydedilir |
| IY-11 (uyarı) Limitsiz asılın alt vekili sınırsız onaylar; şablonda çift imzalı işin eşiği boş | `isUyarilari` | aynı test |
| IYR-6 Taslağa yazan her komut taslağın sürümünü ister; eskisi 409 | `sorgular.ts` `taslakSurumunuArtir` | `taslak.test.ts` T21, T25 |
| IYR-7 Taslak son yayının kopyasıdır; hiç yayın yoksa limitsiz şablondur | `servis.ts` `taslakOlustur`, `kurallar.ts` `sonYayin`, `sablonIsleri` | `taslak.test.ts` T20, T25 |
| IYR-8 Değişikliksiz taslak yalnız karar no'su gelmişse yayımlanır; işsiz ya da eksik işli taslak yayımlanmaz | `kurallar.ts` `yayimHatasi` | `taslak.test.ts` T20, T23, T24 |
| IYR-9 PDF ekrandaki cevabın aynısını basar; cevap ya da iş yoksa PDF yoktur | istemci `cikti.ts` (ekran da buradan okur) | `pdf-dugmesi.test.tsx` T18, T27; `pdf-ciz.test.ts` T27, T28 |
| IYR-10 Yürürlükte olmayan revizyonun PDF'i her sayfada bunu yazar | istemci `pdf-ciz.ts` | `pdf-ciz.test.ts` T28 |
| IYR-11 Taslakta eksik iş varsa yönetici sayısını sayfada görür: "Taslakta N iş eksik, tamamla" (4974) | istemci `ImzaYetkileri.tsx` | `taslak.test.tsx` "taslağa götüren düğme (4974)" |
