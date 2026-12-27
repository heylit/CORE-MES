# Kural -> test (malzeme-izi)

Testler: `kurallar.test.ts` (saf), `malzeme-izi.test.ts` ve `roller.test.ts` (gerçek PostgreSQL), `../plan/malzeme-gidecek.test.ts` ve `../stok/verilen-ortak.test.ts` (Gidecek, gerçek PostgreSQL), `istemci/src/moduller/malzeme-izi/Malzeme360.test.tsx`. Kısıt yok (modülün tablosu yok).

| Kural | Test |
|---|---|
| MIZ-1 Bakiye satırının hâli (1278 a), öncelikle: hurda konumu; karar bekliyor; red ya da karantina; şartlı; kabul; fason, yolda, sevkiyat; statülü ya da istasyonda üretimde; emre ayrılmış rezerve; kalan serbest | `raftaki serbest satır serbest; emre ayrılmışsa rezerve`; `kalite kararı konumdan önce gelir...`; `hurda konumu her şeyden önce...`; `statülü ya da istasyondaki parça üretimde, rezerveden önce` |
| MIZ-2 Stok grupları sabit sırayla; sıfır grup yazılmaz | `sabit sırayla, sıfır grup yazılmaz, aynı grup toplanır` |
| MIZ-3 İhtiyaç özeti MRP satırının kendi sayılarıdır (`/plan/mrp-ihtiyaci` ile aynı); bilinmeyen eksik null | `ihtiyaç yoksa özet yok...`; `iki satırda ihtiyaç...`; `MIZ-G1 ...`, `MIZ-G3 ...`; bölünmüş, birleşen, dağıtılmış işte `stok/verilen*.test.ts` ve `ust-kayit-ihtiyaci.test.ts` (`satirlar`) |
| MIZ-4 Gidecek: iş başına tek satır, gün sırasıyla; verilen düşer, ayrılan iki kez sayılmaz; alt ürünün açılımı üst işin numarasıyla; toplamı özetteki toplam | `iş başına tek satır...`; `sıra: günü belli olan...`; `MIZ-G1 ...` - `MIZ-G4 ...` |
| MIZ-G5 İhtiyaç yetkisi yoksa hesap koşmaz; bağ yoksa "okunamadı", sıfır değil | `MIZ-G5 ...`; ekranda `malzemeler/yeni/sayfa/stok-ihtiyac.test.tsx` |
| MIZ-U1 Uç sayfa işlemiyle açılır; bakiyesiz kartta stok null, sıfır uydurulmaz | `MIZ-U1 ...` |
| MIZ-U2 Olmayan ve hizmet kartı 404; arama hizmet listelemez | `MIZ-U2 ...` |
| MIZ-U3 Fiyat yalnız finans.oku ile | `MIZ-U3 ...`; ekranda (malzeme kartı, Ticari) `ortalama ve son alış; fiyat yoksa "—"...`, `finans yetkisi olmayanda hiç çizilmez...` |
| MIZ-R1 Müdür, planlama, satın alma, kalite ve depo sayfayı ve bağlantılarını açar; MIZ-R2 öteki roller 403; MIZ-R3 fiyat finans.oku olmayanın, tedarikçi adı `stok.giris` ya da `satin-alma.oku` olmayanın cevabında hiç yoktur; MIZ-R5 ihtiyaç yalnız `plan.planlama-oku` ile | `MIZ-R1 ...`, `MIZ-R2 ...`, `MIZ-R3 ...`, `MIZ-R4 ...`, `MIZ-R5 ...` |
| MIZ-U4 Stok grupları yalnız istenen kartın bakiyesinden okunur (stok `degerGrubuToplamlari` malzeme süzgeci) | `MIZ-U4 ...` |
