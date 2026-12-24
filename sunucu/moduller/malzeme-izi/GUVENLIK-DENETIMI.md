# GUVENLIK-DENETIMI: malzeme-izi (kart 1296)

Modül yalnız okur; yazma ucu, tablo ve göç yoktur (1277 a). İki uç `uclar.ts`'te `uc({...})` ile tanımlı. Başka modülün verisi yalnız
sahiplerinin `disari.ts` işlevleriyle okunur (malzemeler, stok, satin-alma, kalite-merkezi). Sayfayı müdür, planlama, satın alma, kalite ve depo açar (4927 MZ-1).

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `GET /malzeme-izi/malzemeler` | `sayfa.malzeme-izi` | yalnız stoklanan türler (hizmet yok); sayfa boyu 50 | MIZ-U2, MIZ-R1 | MIZ-U1 (operatör 403), MIZ-R2 (kapalı bütün roller 403) |
| `GET /malzeme-izi/malzemeler/:id` | `sayfa.malzeme-izi` | olmayan ve hizmet kartı 404; fiyat yalnız `finans.oku` ile, yoksa fiyat sorgusu atılmaz | MIZ-U1, MIZ-R1 | MIZ-U1 (operatör 403), MIZ-R2 (kapalı bütün roller 403), MIZ-U2 (404), MIZ-U3 ve MIZ-R3 (para null, cevapta fiyat yok) |

Yalnız ekranda kalan kural: yok. Kullanıcı metni React ile kaçırılarak basılır.
Açık konu: yok.
