# Güvenlik denetimi (takvim)

Yazma ucu yok (1161 a). Tek okuma ucu; kaynaklar yalnız kaynak modülün `disari.ts` okumasıdır. Testler `takvim.test.ts`, `kurallar.test.ts`.

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| GET /takvim | takvim.oku | aralık 1-93 gün, bitiş başlangıçtan önce değil; her kaynak kendi okuma işlemini ister (1163 a), işlemi olmayan kaynak okunmaz ve cevapta adı da geçmez; izin `ik.oku`/`ik.izin-oku` yoksa yalnız kişinin kendi izni (1191 a); proje bitişi ve kilometre taşı `sayfa.projeler` ya da `projeler.oku` ister, bütçe dönmez (TAK-1) | yönetici bütün bağlı kaynakları okur; yalnız takvim.oku olan planlı duruşu görür, finans.oku verilince vergi eklenir; ik.izin-oku verilince bütün izinler | operatör 403; ters ve uzun aralık 400; İK yetkisiz kişi başkasının iznini görmez |

Rol dağılımı (4426 a, b): `sayfa.takvim` ve `takvim.oku` yerleşik rollerden yalnız Planlama ve Proje ile Planlama Müdürü'ndedir (göç 20261212224800, `araclar/yetki-beklentisi/takvim.ts`); izinli test "4426 a, b" (ek işlemsiz giriş, kaynaklar yöneticininkinin alt kümesi).

Başkasının adı yalnız izin kaynağında ve yalnız `ik.oku` ya da `ik.izin-oku` olana döner. İznin türünü `ik.oku` olan ve kişinin kendisi görür; kişinin yöneticisi rapor dışındaki türü, öteki okuyan yalnız "İzinli" görür (IK-90).
