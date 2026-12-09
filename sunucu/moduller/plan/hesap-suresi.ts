import type { Db } from '#cekirdek/db.ts';
import { PLAN_AYARLARI } from '#paylasilan/ayarlar/plan.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';

// 4299 a: bütün plan hesapları (değerlendirme türleri, sunucunun kuyruk turu, teklif denemesi) tek süre sınırını Sistem Ayarları'ndan alır.
// Satır yoksa ya da değer geçersizse ayarlar modülü varsayılanı verir.
const TANIM = PLAN_AYARLARI['plan.hesap-suresi-sn'];
export const HESAP_SURESI_MS = TANIM.varsayilan * 1000;
// Süren bir hesabın kaydı en az bu kadar tutulur (taslak dizmesi): ayar ne olursa olsun hesap bundan uzun sürmez.
export const HESAP_SURESI_EN_COK_MS = TANIM.enCok * 1000;

export async function hesapSuresiMs(db: Db): Promise<number> {
  return ((await sistemAyariOku(db, 'plan.hesap-suresi-sn')) ?? TANIM.varsayilan) * 1000;
}

const saniye = (ms: number): string => String(Math.max(1, Math.round(ms / 1000)));
// Kuyrukta sırası gelmeden süresi dolan hesap: önündeki hesap sürüyordur; bu hesap hiç başlamadı.
export const KUYRUK_DOLU = 'Başka bir plan hesabı sürüyor; o bitince yeniden deneyin.';
export const sureDoldu = (ms: number): string =>
  `Plan hesabı ${saniye(ms)} sn'de bitmedi. Kısıtları azaltın ya da Sistem Ayarları'nda Plan hesap süresini artırın.`;
