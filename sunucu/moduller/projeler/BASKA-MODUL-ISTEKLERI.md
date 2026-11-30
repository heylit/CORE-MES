# Başka modül istekleri: projeler

Yok. Kullanılan var olan fonksiyonlar: `finans/disari.ts` `firmaAdlari`, `firmaAra`, `firmaVarMi`.

Bu modülün verdiği (üretim emirleri için, imzalar o konuya iletildi):
- `projeNo(db, projeId): Promise<string | null>`
- `projeGetir(db, projeId): Promise<ProjeOzeti | null>`
- `projeKoduIleBul(db, kod): Promise<ProjeOzeti | null>`
- `projeSecenekleri(db, { yalnizAktif?, firmaId? }?): Promise<ProjeOzeti[]>`
- `projeAdlari(db, idler): Promise<Map<number, string>>`

## 4025: APQP kapı şartı (takvim)

- Takvim modülü: açık kapı şartlarını son günlerinde göstermek için yeni kaynak (`apqp-sart`, grup Projeler). Okuma: aktif projede geçerli (yeniden açılmamış) kapının `durum = 'acik'` şartları; `projeler_apqp_kapi_sarti` tablosu projeler'indir, takvim `projeler/disari.ts` üzerinden alır. İstenen imza: `apqpSartTakvimi(db, baslangic, bitis): Promise<{ projeId, projeKod, faz, sira, metin, sorumluId, sonGun }[]>` (takvim işi açılınca projeler aynı işte ekler; `sorgular.acikKapiSartlari` hazır. Takvim kaynağı ve yetkisi takvim sahibinin kararıdır: öneri `projeler.oku` ya da kaydın sorumlusu).
- Bildirim: yeni olay türü gerekmedi. Açık şart var olan "Proje görevi" kademe kaynağına (`projeler.gorev`) girer (`hazirlik-kademe.ts` `projeGoreviKademeKayitlari`, kayıt `s<şart>:<son gün>`); katalog değişmedi. Bildirim sahibi ayrı kaynak isterse (`projeler.apqp-sart`, ad "APQP kapı şartı") katalog satırı bu istekle açılır.

