# GUVENLIK-DENETIMI: proses

Belge 4406 (CAPP K2, operasyon kuralları) ile açıldı; yalnız aşağıdaki uçları kapsar (4407 süre önerisi ucu eklendi). Modülün öteki uçları (pano, ön rota, PFMEA, NC, SOP) henüz bu belgede değildir.
Uçlar `uclar.ts`'te `uc({...})` ile. Kural yazma yeni işlem açmaz: ön rotayı yazan (`proses.on-rota-yaz`) yazar, çünkü kural yalnız ön rota formuna öneri getirir.

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `GET /proses/operasyon-kurallari` | `proses.oku` | yalnız okuma; pasif tipli kural işaretle döner | `kural.test.ts` "yetki: ... okuyan boş tabloda boş liste alır" | aynı test (operatör 403, oturumsuz 401) |
| `POST /proses/operasyon-kurallari/ekle` | `proses.on-rota-yaz`, tekrar korumalı | PRS-K2-1 parametre (400, alan), PRS-K2-2 pasif ya da olmayan tip (400); kişi ve zaman sunucudan | `kural.test.ts` "yazma yetkisi: ..." | aynı test (kalite ve operatör 403, oturumsuz 401) |
| `POST /proses/operasyon-kurallari/:id/kaydet` | `proses.on-rota-yaz`, tekrar korumalı | PRS-K2-3 sürüm (409), olmayan kural 404, PRS-K2-1, PRS-K2-2 | `kural.test.ts` "PRS-K2-3 sürüm: ..." | "yazma yetkisi: ..." (kalite 403) |
| `GET /proses/kesme-degerleri` | `proses.oku` | yalnız okuma | `kesme.test.ts` "yetki: ..." (kalite okur) | aynı test (operatör 403, oturumsuz 401) |
| `POST /proses/kesme-degerleri/ekle` | `proses.on-rota-yaz`, tekrar korumalı | PRS-K5-1 kapsam ve sınırlar (400, alan), aynı kapsamda aktif satır 409; kişi ve zaman sunucudan | `kesme.test.ts` "ekle ve kaydet: ..." | "yetki: ..." (kalite 403, oturumsuz 401) |
| `POST /proses/kesme-degerleri/:id/kaydet` | `proses.on-rota-yaz`, tekrar korumalı | sürüm (409), olmayan satır 404, PRS-K5-1, aktifleştirmede tekillik 409 | `kesme.test.ts` "ekle ve kaydet: ..." | "yetki: ..." (kalite 403) |
| `GET /proses/operasyon-onerileri` | `proses.oku` | yalnız okuma, hiçbir şey yazmaz; olmayan kart 404; sorgu metinleri 120/500/1000 harf ve sertifika listeyle sınırlı (Risk k4) | `oneri.test.ts` "yetki ve kart: ..." | aynı test (operatör 403, oturumsuz 401, olmayan kart 404); "metin ve sertifika sorgudan" (bilinmeyen sertifika 400) |

| `GET /proses/sure-onerileri` | `proses.oku` | yalnız okuma, hiçbir şey yazmaz; olmayan kart 404; tip listesi en çok ön rota operasyon sınırı kadar; ölçüm ve kaynak parça (kod, OP, ölçüm) `recete-rota.oku` ister, yoksa öneri null ve neden `yetki-yok`; talaştan tahmin `geometri.oku` ister, yoksa null | `sure-onerisi.test.ts` "öneri ucu: ...", "hesap: ..." | "öneri ucu: ..." (operatör 403, oturumsuz 401, olmayan kart 404); "yetki (T8): ..." |
| `GET /proses/takim-onerileri` | `proses.oku` | yalnız okuma, hiçbir şey yazmaz; olmayan kart 404, tanınmayan malzeme grubu 400; takımın yalnız kodu, adı, çapı, raftaki kullanılabilir adedi, malzeme grubu yazılı mı ve bilenir mi bilgisi döner; Takımhane uçları kapalı kalır (4409 D2, kullanıcı 23.12) | `takim-onerisi.test.ts` "T27 cevap ..." (proses mühendisi) | "yetki: ..." (403, oturumsuz 401); "T27 ..." Takımhane ucu 403 |

Önerilen süre (`onerilenAyarDk`, `onerilenBirimDk`) ön rota kaydet ve ekle gövdesinde istemci beyanıdır (4407 Risk 3): sunucu yalnız biçim ve sınır
denetler, yeniden hesaplamaz; yetki ön rotayı yazanınkidir (`proses.on-rota-yaz`), yeni işlem yok.

Kural silinmez; geri dönüş pasif yapmaktır (aktif alanı kaydet ucunda).
