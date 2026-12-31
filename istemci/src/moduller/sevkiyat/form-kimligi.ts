import { useRef } from 'react';
import { ApiHatasi } from '../../ortak/veri/api.ts';
import { yenidenDenenebilirMi, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';

// Kayıt açan formun kimliği kayıt başınadır: cevabı gelmeyen basış yinelenince ikinci kayıt açılmaz; pencere kayıttan sonra açık kalıyorsa
// sıradaki kayıt yeni kimlik alır.
const IS = { yalin: 'iş', belirtili: 'işi' };
export function useFormKimligi(ne: { yalin: string; belirtili: string } = IS): <T>(gonder: (kimlik: string) => Promise<T>) => Promise<T> {
  const kimlik = useRef<string | null>(null), cevapsiz = useRef(false);
  return async (gonder) => {
    kimlik.current ??= yeniIstekKimligi();
    try {
      const cevap = await gonder(kimlik.current);
      kimlik.current = null; cevapsiz.current = false;
      return cevap;
    } catch (h) {
      if (yenidenDenenebilirMi(h)) {
        cevapsiz.current = true;
        throw new ApiHatasi(0, { kod: 'SUNUCU', mesaj: `Cevap gelmedi; ${ne.yalin} yazılmış olabilir. Değiştirmeden yeniden basarsanız ikinci kez yazılmaz.` });
      }
      if (cevapsiz.current && h instanceof ApiHatasi && h.govde.kod === 'GECERSIZ' && h.govde.mesaj.includes('istek kimliği')) {
        throw new ApiHatasi(0, { kod: 'GECERSIZ', mesaj: `Cevabı gelmeyen ilk deneme yazılmış; yeni ${ne.yalin} açılmadı. Formu kapatın, ${ne.belirtili} listeden denetleyin.` });
      }
      throw h;
    }
  };
}
