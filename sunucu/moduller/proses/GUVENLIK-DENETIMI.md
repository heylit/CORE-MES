# GUVENLIK-DENETIMI: proses

Belge 4406 (CAPP K2, operasyon kuralları) ile açıldı; yalnız aşağıdaki uçları kapsar. Modülün öteki uçları (pano, ön rota, PFMEA, NC, SOP) henüz bu belgede değildir.
Uçlar `uclar.ts`'te `uc({...})` ile. Kural yazma yeni işlem açmaz: ön rotayı yazan (`proses.on-rota-yaz`) yazar, çünkü kural yalnız ön rota formuna öneri getirir.

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `GET /proses/operasyon-kurallari` | `proses.oku` | yalnız okuma; pasif tipli kural işaretle döner | `kural.test.ts` "yetki: ... okuyan boş tabloda boş liste alır" | aynı test (operatör 403, oturumsuz 401) |
| `POST /proses/operasyon-kurallari/ekle` | `proses.on-rota-yaz`, tekrar korumalı | PRS-K2-1 parametre (400, alan), PRS-K2-2 pasif ya da olmayan tip (400); kişi ve zaman sunucudan | `kural.test.ts` "yazma yetkisi: ..." | aynı test (kalite ve operatör 403, oturumsuz 401) |
| `POST /proses/operasyon-kurallari/:id/kaydet` | `proses.on-rota-yaz`, tekrar korumalı | PRS-K2-3 sürüm (409), olmayan kural 404, PRS-K2-1, PRS-K2-2 | `kural.test.ts` "PRS-K2-3 sürüm: ..." | "yazma yetkisi: ..." (kalite 403) |
| `GET /proses/operasyon-onerileri` | `proses.oku` | yalnız okuma, hiçbir şey yazmaz; olmayan kart 404; sorgu metinleri 120/500/1000 harf ve sertifika listeyle sınırlı (Risk k4) | `oneri.test.ts` "yetki ve kart: ..." | aynı test (operatör 403, oturumsuz 401, olmayan kart 404); "metin ve sertifika sorgudan" (bilinmeyen sertifika 400) |

Kural silinmez; geri dönüş pasif yapmaktır (aktif alanı kaydet ucunda).
