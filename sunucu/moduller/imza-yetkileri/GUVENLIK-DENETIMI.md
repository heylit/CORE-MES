# Güvenlik denetimi: imza-yetkileri

Bilgi sayfası (4674): hiçbir onay ucu bu modülden karar almaz, modül başka modülün tablosunu okumaz. Kişi oturumdan gelir.

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| GET /imza-yetkileri | `sayfa.imza-yetkileri` (bütün roller) | düzenlemeyene yalnız kurul karar no'lu ve yürürlük günü gelmiş en yeni revizyon; `duzenleme` alanı yalnız `kisiler.rol-yonet` sahibine, ötekinin cevabında alanın kendisi yok | `T5 ve T6: ...` | `T7: oturumsuz 401, sayfa işlemi olmayan 403; ...` |
| GET /imza-yetkileri/revizyonlar | `sayfa.imza-yetkileri` | düzenlemeyene yalnız karar no'lu yayınlar | `T5 ve T6: ...` | aynı `T7` testi |

- Yetki: tek yeni işlem `sayfa.imza-yetkileri`, göçle bayraksız her role. `/onaylar` onunla da açılır; öteki maddeler `sayfa.onaylar` ister
  (`T7: her rol Onaylar ve Vekaletler'i görür; ...`). Onay ve vekalet uçlarının yetkisi değişmez (`K1`).
- Yayımlanan revizyon servis atlansa da değişmez, silinmez, boşaltılmaz: tetikleyici (`T3 ve T4`).
- Yalnız ekranda kalan kural: yok.
