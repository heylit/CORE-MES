import type { KmHataliSatiri } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { HataliYeri } from '#paylasilan/sozlesme/hatali-yeri.ts';
import type { RozetTonu } from '../../../../ortak/arayuz/index.ts';
import { ekli, kaliteyeVerilmedi, yerRozeti } from './hatali-yeri.ts';
import { kisaAnMetni } from '../../../../ortak/veri/zaman-metni.ts';

// 5349: hatalı parçanın yeri listede rozet ve altındaki satır, formda ve karar panelinde cümle olarak yazar.
type Yerli = Pick<KmHataliSatiri, 'yer' | 'sonraki' | 'karar' | 'makine'>;
export interface YerMetni { ad: string; ton: RozetTonu; alt: string | null }
const birlestir = (...x: (string | null | undefined)[]): string | null => x.filter(Boolean).join(', ') || null;
const saati = (y: HataliYeri): string | null => (y.zaman === null ? null : kisaAnMetni(y.zaman));
const istasyonu = (k: Yerli, y: HataliYeri): string | null => y.ad ?? k.makine?.ad ?? null;

// Karardan sonra parçanın bir sonraki yeri; "ulaştı"da yalnız durduğu yer.
function sonrakiMetni(k: Yerli): YerMetni | null {
  const s = k.sonraki;
  if (s == null) return null;
  const yer = s.yer ?? 'Kalitede';
  switch (s.durum) {
    case 'istasyon-bekliyor': return { ad: yer, ton: 'uyari', alt: 'planlama istasyon seçecek' };
    case 'fason': return { ad: yer, ton: 'bilgi', alt: 'fasona gidecek' };
    case 'gonderilebilir': return { ad: yer, ton: 'bilgi', alt: birlestir(s.hedef === null ? 'istasyon seçildi' : `${s.hedef} seçildi`, 'gönderilmedi') };
    case 'yolda': return { ad: 'Yolda', ton: 'bilgi', alt: s.hedef === null ? null : ekli(s.hedef, 'yonelme') ?? s.hedef };
    case 'ulasti': return { ad: s.hedef ?? yer, ton: 'tamam', alt: null };
    case 'red': return { ad: yer, ton: 'pasif', alt: 'red, burada bekliyor' };
  }
}
export function yerMetni(k: Yerli): YerMetni | null {
  if (k.karar !== null) return sonrakiMetni(k);
  const y = k.yer ?? null;
  if (y === null) return null;
  const alt = kaliteyeVerilmedi(y) ? birlestir(istasyonu(k, y), 'teslim edilmedi') : y.durum === 'yolda' ? birlestir(y.ad, saati(y)) : y.zaman === null ? null : `teslim alındı ${saati(y)!}`;
  return { ...yerRozeti(y), alt };
}
export function yerCumlesi(k: Yerli): string | null {
  const y = k.yer ?? null;
  if (k.karar !== null || y === null) { const m = yerMetni(k); return m === null ? null : birlestir(m.ad, m.alt); }
  if (kaliteyeVerilmedi(y)) { const ad = istasyonu(k, y); return birlestir(ad === null ? 'İstasyonda' : `İstasyonda: ${ad}`, 'kaliteye teslim edilmedi'); }
  if (y.durum === 'yolda') return birlestir(y.ad === null ? 'Kaliteye yolda' : `Kaliteye yolda: ${ekli(y.ad, 'ayrilma') ?? y.ad}`, saati(y));
  return birlestir(yerRozeti(y).ad, saati(y));
}
