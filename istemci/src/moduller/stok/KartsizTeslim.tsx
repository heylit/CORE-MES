import { ApiHatasi } from '../../ortak/veri/api.ts';

// 4348 A1: lot emrin reçetesinde yoksa sunucu (Uyarır ayarında) elle kart açmada 409 `receteDisi` döner; istek `receteDisiOnay: true` ile
// yinelenir. Teslimle kendiliğinden açılan kartta (4595 a) 409 yoktur; uyarı cevaptaki açılan kartla gelir.
export function receteDisiMi(hata: unknown): boolean {
  return hata instanceof ApiHatasi && (hata.govde as { ayrinti?: { receteDisi?: unknown } }).ayrinti?.receteDisi === true;
}
