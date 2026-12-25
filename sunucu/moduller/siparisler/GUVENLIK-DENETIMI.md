# Güvenlik denetimi: siparisler

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `GET /siparisler` | `siparisler.oku` | sayfalı, sıralama eşlemeden, arama joker kaçırılır | `yetki`, `numara ... liste` | `yetki` (operatör 403, girişsiz 401) |
| `GET /siparisler/:id` | `siparisler.oku` | yoksa 404 | `yetki` | `yetki` |
| `GET /siparisler/teslim-performansi` (4324 D1) | `siparisler.oku` | yalnız okuma; fiyat yok; dönem tarihleri şemayla (ters dönem 400), firma süzgeci isteğe bağlı | `teslim-performansi.test.ts` | `teslim-performansi.test.ts` (operatör 403, ters dönem 400) |
| `POST /siparisler/teslim-performansi/kok-neden` (4324 D4) | `siparisler.yaz` | yalnız kök neden tablosuna yazar; satır anahtarı sunucuda çözülür (ölçülen sipariş, yoksa 404), kod listesi şemayla, "diğer" açıklamalı; fiyat yok | `teslim-performansi.test.ts` | `teslim-performansi.test.ts` (operatör 403, taslak 404, bilinmeyen kod 400) |
| `GET /siparisler?malzemeNo=`, `GET /siparisler/teklifler?malzemeNo=` (3854) | `siparisler.oku` | aynı uç, isteğe bağlı kart süzgeci; yalnız okumayı daraltır, fiyat gizleme aynı | `malzeme-suzgeci.test.ts` | geçersiz numara 400 (`malzeme-suzgeci.test.ts`), yetki uçla aynı |
| `POST /siparisler/ekle` | `siparisler.yaz` | tekrar korumalı; SIP-01, 02, 07, 08, 09; açan ve zaman sunucudan | `SIP-01`, `SIP-02`, `tutarlar` | `yetki` (kayıt sayısı değişmez), `SIP-01`, `SIP-02`, `SIP-07`, `SIP-08` |
| `POST /siparisler/:id/guncelle` | `siparisler.yaz` | satır kilidi, SIP-03, sürüm; güncelleyen ve zaman sunucudan | `SIP-03 ve sürüm` | `SIP-03 ve sürüm` (409, 422) |
| `POST /siparisler/:id/onayla` | `siparisler.onayla` | SIP-04, sürüm; onaylayan ve zaman sunucudan | `SIP-03 ve sürüm` | `yetki`, `SIP-04` |
| `POST /siparisler/:id/kapat` | `siparisler.onayla` | SIP-04, sürüm; SIP-41 eksikte gerekçe (eksik sunucuda hesaplanır) | `SIP-04`, `akis/siparis-akisi.test.ts` SIP-41 | `SIP-04`, SIP-41 (gerekçesiz 400) |
| `POST /siparisler/:id/iptal` | `siparisler.onayla` | SIP-04, neden zorunlu, sürüm | `SIP-04` | `SIP-04` (nedensiz 400, kapanmış 422) |
| `POST /siparisler/:id/onay-geri-al` | `siparisler.onayla` | SIP-19, gerekçe zorunlu (denetim kaydında gövdeyle), sürüm; yalnız onaylı | `SIP-19` | `SIP-15` (403, 404), `SIP-19` (nedensiz 400, taslakta 422) |
| `GET /siparisler/teklifler`, `/:id` | `siparisler.oku` | sayfalı, arama joker kaçırılır; yoksa 404 | `TKL` testleri | `teklif.test.ts` `yetki` |
| `POST /siparisler/teklifler/ekle` | `siparisler.yaz` | tekrar korumalı; SIP-01, SIP-02; açan ve zaman sunucudan | `SIP-01 ve SIP-02 teklifte de` | `yetki`, `SIP-01 ve SIP-02 teklifte de` |
| `POST .../:id/guncelle` | `siparisler.yaz` | kilit, TKL-03, sürüm | `TKL-03 ve TKL-04` | `TKL-03 ve TKL-04` (422) |
| `POST .../:id/surum-ver` | `siparisler.yaz` | kilit, TKL-04, TKL-05, sürüm; fiyat yalnız eklenir | `TKL-03 ve TKL-04` | `yetki`, `TKL-03 ve TKL-04` (400), `red notla` (422) |
| `POST .../:id/revizyon-iste`, `/reddet` | `siparisler.yaz` | TKL-05, not zorunlu, sürüm | `TKL-03 ve TKL-04`, `red notla` | `red notla` (400) |
| `POST .../:id/kabul` | `siparisler.yaz` | TKL-05, sürüm var mı, sürüm | `TKL-05 ve TKL-06` | `TKL-05 ve TKL-06` (422, 400), `TKL-03 ve TKL-04` (409) |
| `POST .../:id/satirlar/:satirId/kart-bagla` | `siparisler.yaz` | TKL-06, SIP-02, sürüm | `TKL-05 ve TKL-06` | `TKL-05 ve TKL-06` (400, 422) |
| `POST .../:id/siparise-donustur` | `siparisler.yaz` | tekrar korumalı; TKL-05, TKL-06, TKL-07 ve sipariş kuralları; sipariş taslak açılır | `TKL-05 ve TKL-06` | `TKL-05 ve TKL-06` (422) |
| `POST /siparisler/rfq/:id/teklif-hazirla` (3829 dilim 4a) | `siparisler.yaz` | RFQ satır kilidi, yalnız GO (SIP-RFQ-9), sürüm; teklif bugünkü teklif açma kurallarıyla (firma, kart, birim, numara) aynı transaction'da açılır ve bağlanır; fiyat yazılmaz | `rfq-teklif.test.ts` `SIP-RFQ-9` | `SIP-RFQ-9 yetki` (CAM, kalite 403), ikinci çağrı 422, eski sürüm 409, GO olmayan 422 |
| `GET /siparisler/rfq/:id/belgeler` (3829 dilim 4b) | `siparisler.oku` ya da `siparisler.rfq-degerlendir` | Dosyalar Ortak Dosyalar seçicisiyle kişinin kendi düzeyiyle (ADR 0030); sayfa izni ya da klasör görünürlüğü yoksa `belgeler: null`; görünmeyen alt klasör yok sayılır | `rfq-belgeleri.test.ts` `SIP-RFQ-11` | CAM Anlaşmalar'ı görmez, satış görür |
| `POST /siparisler/rfq/:id/belge-etiketle` (3829 dilim 4b) | `siparisler.rfq-yaz` | RFQ satır kilidi; iptal 422; dosya kişinin RFQ klasöründe gördükleri arasında değilse 404 (varlık sızmaz); yalnız siparisler tablosuna yazar | `rfq-belgeleri.test.ts` `SIP-RFQ-11` | CAM 403, başka RFQ'nun dosyası 404, geçersiz tür ve 21 karakter 400 |
| `GET /siparisler/teklifler/:id/belgeler` (3829 dilim 4b) | `siparisler.oku` | Teklif izi okuyanın bugün RFQ klasöründe gördüğü dosyalarla süzülür; sonradan eklenen sayısı da aynı süzgeçten | `rfq-belgeleri.test.ts` `SIP-RFQ-12` | Anlaşmalar'ı görmeyen okuyucuya gizli belge adı gitmez |
| `GET /siparisler/odeme-secenekleri` (4341) | `siparisler.oku` ya da `ayarlar.yaz` | yalnız okuma; pasifler de döner (ayar ekranı), seçici aktifleri süzer | `odeme.test.ts` `T10 ...` | `T10 ...` (operatör 403) |
| `POST /siparisler/odeme-secenekleri/ekle` (4341) | `ayarlar.yaz` | ODM-1, ODM-2; sıra sunucuda; açan sunucudan | `odeme.test.ts` `ekleme ...` | `T10 ...` (satış 403), `T6 ...` (409), `ODM-2 ...` (400) |
| `POST /siparisler/odeme-secenekleri/:id/guncelle` (4341) | `ayarlar.yaz` | ODM-1, ODM-2, sürüm; silme yok, pasife alınır; güncelleyen sunucudan | `odeme.test.ts` `ekleme ...` | `T10 ...` (403), eski sürüm 409, olmayan 404 |
| `GET /siparisler`, `/siparisler/birlesik`, `/siparisler/teklifler`, `/siparisler/teklifler/birlesik` araması (5045) | `siparisler.oku` | yalnız okuma; desen kaçırılmış, parametreli SQL; malzeme, firma ve projenin yalnız kodu ve adı eşlenir, fiyatla arama yok; teklif tutarı `siparisler.fiyat-oku` olmayana null | `liste-arama.test.ts` `T7 ve T8 ...` | okuma işlemi olmayan dört uçta 403, fiyatsız kişide tutar null |

| Genel arama kaynağı (`disari.ts` `kayitAramaKaynaklari`, çekirdek `GET /arama`) | `siparisler.oku` (çekirdek denetler) | yalnız okuma; desen kaçırılmış, parametreli SQL; fiyat alanı yok | `arama.test.ts` `sipariş no ...` | `arama.test.ts` `tek kaynak: ...` (yetki listeyle aynı), `% ve _ ...` |

Kullanıcı metni (açıklama, ödeme koşulu, iptal nedeni) ekranda React ile kaçırılarak basılacak (ekran sonraki parça). Yalnız ekranda kalan kural: yok.
Denetim kaydı: bütün yazmalar `uc()` üzerinden, tam gövdeyle. Veri kapsamı: sipariş iş merkezine bağlı değil.
