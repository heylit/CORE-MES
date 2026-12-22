# Güvenlik denetimi: imza-yetkileri

Bilgi sayfası (4674): hiçbir onay ucu bu modülden karar almaz, modül başka modülün tablosunu okumaz. Kişi oturumdan gelir.

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| GET /imza-yetkileri | `sayfa.imza-yetkileri` (bütün roller) | düzenlemeyene yalnız kurul karar no'lu ve yürürlük günü gelmiş en yeni revizyon; `duzenleme` alanı yalnız `kisiler.rol-yonet` sahibine, ötekinin cevabında alanın kendisi yok | `T5 ve T6: ...` | `T7: oturumsuz 401, sayfa işlemi olmayan 403; ...` |
| GET /imza-yetkileri/revizyonlar | `sayfa.imza-yetkileri` | düzenlemeyene yalnız karar no'lu yayınlar | `T5 ve T6: ...` | aynı `T7` testi |
| POST /imza-yetkileri/taslak | `kisiler.rol-yonet` | en çok bir taslak; içerik gövdeden değil son yayından ya da şablondan | `T20: ...` | `T19: ...` |
| POST /imza-yetkileri/taslak/isler | `kisiler.rol-yonet` | taslak sürümü; iş denetimi (IY-7..9); yayındaki karşılık yalnız son yayından | `T21: ...` | `T19: ...` |
| POST /imza-yetkileri/taslak/isler/:id/guncelle, .../sil | `kisiler.rol-yonet` | taslak sürümü; iş o taslağın değilse (yayındaki dahil) 404 | `T21: ...` | `T19: ...`, `T20 ve T24: ...` |
| POST /imza-yetkileri/taslak/belge | `kisiler.rol-yonet` | taslak sürümü; yalnız belge kimliği ve kural metni | `T23: ...` | `T19: ...` |
| POST /imza-yetkileri/taslak/birak | `kisiler.rol-yonet` | taslak sürümü; yalnız taslak silinir | `T20 ve T24: ...` | `T19: ...` |
| POST /imza-yetkileri/taslak/yayimla | `kisiler.rol-yonet` | taslak sürümü, istek kimliği; bütün işler sunucuda yeniden denetlenir; karar no yürürlük ister | `T23: ...` | `T19: ...`, `T23: ...` |

- Yetki: tek yeni işlem `sayfa.imza-yetkileri`, göçle bayraksız her role. `/onaylar` onunla da açılır; öteki maddeler `sayfa.onaylar` ister
  (`T7: her rol Onaylar ve Vekaletler'i görür; ...`). Onay ve vekalet uçlarının yetkisi değişmez (`K1`).
- Yayımlanan revizyon servis atlansa da değişmez, silinmez, boşaltılmaz: tetikleyici (`T3 ve T4`).
- Yetkisiz yazma cevabı taslak olsa da olmasa da aynı 403'tür.
- Yalnız ekranda kalan kural: yok; IY-10 ve IY-11 uyarıdır, kaydı durdurmaz.
