import type { ElleDuzeltmeGovdesi, ElleHareketCevabi, ElleHareketGovdesi } from '#paylasilan/sozlesme/elle-hareket.ts';
import { api } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi, yenidenDenenebilirMi } from '../../ortak/veri/istek-kimligi.ts';

// Elle giriş ve düzeltme uçları tekrar korumalıdır: kimliksiz istek reddedilir (kart 4269). Kimlik taslağa aittir;
// sonucu bilinmeyen hatada (ağ, 5xx, zaman aşımı) aynı taslak aynı kimlikle yeniden gider, sayım iki kez yazılmaz.
export type ElleKomut =
  | { tur: 'hareket'; emirId: number; govde: ElleHareketGovdesi }
  | { tur: 'duzeltme'; emirId: number; govde: ElleDuzeltmeGovdesi };

export function elleKomutYolu(k: ElleKomut): string {
  return `/adimli-emirler/${String(k.emirId)}/${k.tur === 'hareket' ? 'elle-hareket' : 'elle-duzeltme'}`;
}

export function elleKomutGonder(k: ElleKomut, istekKimligi: string): Promise<ElleHareketCevabi> {
  return tekrarKorumaliGonder((deneme) => api.post<ElleHareketCevabi>(elleKomutYolu(k), k.govde, deneme), { istekKimligi });
}

// Hatadan sonra taslağın kimliği: sonucu bilinmiyorsa korunur, sunucu kesin reddettiyse yenilenir.
export function hatadanSonraKimlik(hata: unknown, kimlik: string): string {
  return yenidenDenenebilirMi(hata) ? kimlik : yeniIstekKimligi();
}
