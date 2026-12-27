# denetim-hazirlik: kural ve test eşlemesi

Dosyalar: `sunucu/moduller/denetim-hazirlik/kurallar.test.ts` (saf, 13), `sunucu/moduller/denetim-hazirlik/denetim-hazirlik.test.ts` (gerçek PostgreSQL, 18),
istemci: `istemci/src/moduller/denetim-hazirlik/yeni/**/*.test.ts(x)`. Eski çerçevenin testleri (`DenetimHazirlikCercevesi.test.tsx`, `cerceve-kopru.test.ts`)
çerçeveyle birlikte 1418'de kalktı; BD-12 ve BD-13 çerçeveye aitti.

| Kural | Kısıt / yer | Test |
|---|---|---|
| BD-1 Belge yolu koleksiyon/kimlik çiftleridir; izinsiz karakter ve tek parçalı belge reddedilir | `denetim_hazirlik_belge_yol_bicimi`, `_yol_butun` | `BD-K1`, `BD-09` |
| BD-2 `data/users/<kişi>` altı yalnız o kişiye açık | servis (`erisebilirMi`) | `BD-K2`, `BD-06` |
| BD-2b Var olan belgeyi yalnız oluşturan değiştirir (ortak kök hariç). BD-15 sonrası uçtan erişilen her yol ya ortak kökte ya kişinin kendi alanındadır; kural ikinci savunma olarak servistedir | servis (`degistirebilirMi`) | `BD-K9`, `BD-13` |
| BD-3 Tam yazma gövdeyi değiştirir, birleştirme iç içe alanı korur, olmayan belgeye birleştirme 404 | servis | `BD-K3`, `BD-01`, `BD-02` |
| BD-4 Beklenen sürüm tutmazsa yazma 409 | servis (satır kilidi) | `BD-03` |
| BD-5 Sorgu koşulu, sırası ve sınırı sunucuda | servis (`sorgula`) | `BD-K4`, `BD-K5`, `BD-04` |
| BD-6 Her yazma ve silme damgayı ilerletir | `denetim_hazirlik_surum` sayacı | `BD-01`, `BD-05` |
| BD-7 Okuma `oku` ya da `yaz`, yazma `yaz`, kurulum `yonet` ister (ortak kaydı silen ya da boşaltan yazma için BD-16) | uç yetkisi | `BD-07`, `BD-11` |
| BD-8 Kilit başkasına geçerliyken verilmez | servis (`kilitAlinirMi`) | `BD-K6`, `BD-08` |
| BD-9 Ek en çok 700 KB, boyut içerikle aynı | `denetim_hazirlik_ek_boyut` | `BD-10`, `BD-10b` |
| BD-17 (GG-1) Ek türü içerikten bulunur (`dosya` `ekMime`), bildirilen tür saklanmaz; HTML, SVG ve tanınmayan içerik `application/octet-stream`; okurken de içerikten (eski satırlar). Köprü (1418'de kalktı) Blob'a yalnız güvenli türü verirdi | servis, `dosya/kurallar.ts` | `ek türü içerikten bulunur ...`, `BD-10`, `BD-10c` |
| BD-18 (GG-1) Kişi başına ek toplamı 50 MB, modül toplamı 1 GiB (VARSAYIM); denetim ve ekleme tek kilit altında | servis (`ekKotaReddi`), `pg_advisory_xact_lock` | `BD-K12`, `BD-10e` |
| BD-19 (GG-1) Eki yükleyen ya da eki (`/_blob/<kimlik>`) anan ve okuyanın açabildiği prototip belgesi okutur; okunamayan ek olmayan ek gibi 404 | servis (`ekOkunurMu`) | `BD-K13`, `BD-10d` |
| BD-20 (1809, DH-3) Yeni belge açma kotası: kişi başına 20, modülde 500 belge (VARSAYIM); var olanın güncellenmesi sayılmaz; denetim ve ekleme tek kilit altında; aşan 413 | servis (`belgeKotaReddi`), `pg_advisory_xact_lock` | `BD-K15`, `BD-20` |
| BD-21 (1809, DH-3) Yazma (ve kilit gövdesi) belgeye yalnız kişinin okuyabildiği eki yeni anma olarak sokabilir; okunamayan ya da olmayan ek 404; belgede zaten olan anma denetlenmez; bir yazmada en çok 50 yeni anma | servis (`yeniAnmalar`, `ekOkunurMu`) | `BD-K14`, `BD-10f` |
| BD-22 (1809, DH-3) Kilit sahibi kişi kimliğiyle saklanır; başka kişi aynı sahip adını vererek geçerli kilidi alamaz | servis (`kilitSahibi`) | `BD-K16`, `BD-08b` |
| BD-10 Başlangıç belgeleri yalnız işaret belgesi yokken bir kez | servis | `BD-K8`, `BD-11` |
| KAPANDI (1809, DH-6) BD-11 Oda ucu kaldırıldı: TS ekranı kullanmıyordu ve okuma ucunda süreç belleğine yazıyordu | - | - |
| KAPANDI (1418) BD-12 Çerçeve dışarıya istek atamaz, yazı tipi gömülüdür | çerçeve kalktı; TS ekranı yalnız modülün uçlarına gider | - |
| BD-13 Kayıt sürüm denetimiyle yazılır; çatışmada yazma durur ve kişiye söylenir | `yeni/veri.ts` | `başkası yazdıysa yazma durur ve kişiye söylenir` |
| BD-14 Yetkisiz kişi uçlara gitmez | ekran + uç | `okuma yetkisi olan kişide de açılır; giriş işlemi olmayana yetki iletisi, uca istek gitmez` |
| BD-15 (B7) Genel depo ucu yalnız prototipin önekli yerel depo anahtarına (`yerel/kalite-denetim*`, kişisel kökte `data/users/<kişi>/yerel/anahtarlar/kalite-denetim*`) yazar, siler, kilitler ve okur; sorgu yalnız bu iki koleksiyonda; öteki yol 403 | servis (`izinliBelgeMi`, `izinliKoleksiyonMu`) | `BD-K10`, `BD-15` |
| BD-16 (226 a) Ortak kayıtta profil sayısını düşüren (profil silme, "Tümünü sil"), dolu kaydı boşaltan ya da okunamaz kılan yazma, kilit gövdesi ve dolu kaydın silinmesi `denetim-hazirlik.yonet` ister (yalnız yönetici); olağan düzenleme, profil ekleme ve kopyalama yazara açık. "Dolu" prototipin `isEmptyProfile` tanımıdır. Ekranda bu düğmeler (profil sil, seçerek sıfırla, tümünü sil, yedek yükle) yönetici olmayana gösterilmez | servis (`yonetimGerekirMi`), ekran (`yeni/yonetim.ts`) | `BD-K11`, `BD-16`, `yöneticide yıkıcı işlemler izinli, yazarda değil` |
| 4881: denetim bitince "Uygun değil" her bulgu için aynı işlemde bir DÖF açılır (tam metin, sorumlu, takip tarihi); DÖF açılamazsa denetim bitmez; takip tarihi geçmiş bulgu varken ekran bitirtmez | `sunucu/denetim-bulgu-dofu.test.ts` "K1, K6, K13", "K10", "K17", `ic-denetimler.test.ts`; istemci `yeni/denetimler/index.test.tsx` |
| 4881: denetim sayfası ve yazdırılan rapor DÖF'ün bugünkü durumunu gösterir; eski denetimin bulgusunda DÖF boş kalır, uydurulmaz | "K7, K11, K18"; istemci `yeni/denetimler/index.test.tsx` |
| 4881 D4: yıllık plan onayı o günkü planın değişmez kopyasını yazar; ekleme, çıkarma, erteleme farktır, başlamak, bitmek ve ad değişikliği değildir; onaysız plan denetimi durdurmaz | `sunucu/moduller/denetim-hazirlik/denetim-plani/denetim-plani.test.ts` "A1, A2…", "T-a…", "A16, T-m"; `denetim-plani/kurallar.test.ts` |
| 4881 D4: ekrandaki plan arada değiştiyse onay yazılmaz, aynı anda gelen iki onaydan biri yazılır; onay, kopya ve kademe satırı veritabanında da değişmez ve silinmez | `denetim-plani.test.ts` "A3, A14, T-p", "A4, A17", "T-g"; istemci `yeni/denetimler/YillikPlan.test.tsx` "T-p" |
| 4881 D4: planı yalnız `denetim-hazirlik.plan-onayla` iznini taşıyan onaylar, okuyan görür | `denetim-plani.test.ts` "A5, T-n"; `sunucu/moduller/kisiler/denetim-plani-onayi-goc.test.ts`; istemci "T-n" |
| 4881 D4: Eksikler onaysız planı 1 Nisan'dan ya da ilk denetimden sonra, üç yıldır denetlenmeyen bölümü "eksik", programda biten denetimi olmayan bölümü "görülemiyor" gösterir | `eksikler/plan-kurallari.test.ts`; `denetim-plani.test.ts` "Eksikler" |
| 4881 D4: denetçi kademesi dayanağıyla eklenir, geçmişi durur, hiçbir seçimi engellemez | `denetim-plani.test.ts` "D4b"; istemci "denetçi kademesi" |

Prototipin kendi iş kuralları (ekranda kalanlar) `UYUM-BORCU.md`'dedir; bunlar için sunucu testi yoktur.
