# GUVENLIK-DENETIMI: malzeme-izi (kart 1296)

Modül yalnız okur; yazma ucu, tablo ve göç yoktur (1277 a). Üç uç `uclar.ts`'te `uc({...})` ile tanımlı. Başka modülün verisi yalnız
sahiplerinin `disari.ts` işlevleriyle okunur (malzemeler, stok, satin-alma, kalite-merkezi; MRP hesabı `kablolama/malzeme-izi.ts` çözücüsüyle). Sayfayı müdür, planlama, satın alma, kalite ve depo açar (4927 MZ-1).

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `GET /malzeme-izi/malzemeler` | `sayfa.malzeme-izi` | yalnız stoklanan türler (hizmet yok); sayfa boyu 50 | MIZ-U2, MIZ-R1 | MIZ-U1 (operatör 403), MIZ-R2 (kapalı bütün roller 403) |
| `GET /malzeme-izi/malzemeler/:id` | `sayfa.malzeme-izi` | olmayan ve hizmet kartı 404; fiyat yalnız `finans.oku` ile, yoksa fiyat sorgusu atılmaz | MIZ-U1, MIZ-R1 | MIZ-U1 (operatör 403), MIZ-R2 (kapalı bütün roller 403), MIZ-U2 (404), MIZ-U3 ve MIZ-R3 (para null, cevapta fiyat yok; kalitede tedarikçi yok) |
| `GET /malzeme-izi/malzemeler/:id/gidecek` | `sayfa.malzeme-izi` | olmayan ve hizmet kartı 404; ihtiyaç yalnız `plan.planlama-oku` ile, yoksa hesap koşmaz; serbest ve sipariş MRP'nin kendi yetki kuralıyla | MIZ-G1, MIZ-R5 | MIZ-G5 (operatör 403, kalite ihtiyaçsız), MIZ-R2 (kapalı bütün roller 403), MIZ-R5 |

Yalnız ekranda kalan kural: yok. Kullanıcı metni React ile kaçırılarak basılır.
Açık konu: yok.
