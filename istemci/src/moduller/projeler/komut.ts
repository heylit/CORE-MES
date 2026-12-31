import { useRef } from 'react';
import type { Islem } from '#paylasilan/islemler.ts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { ApiHatasi, eskiSurumHatasiMi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi, yenidenDenenebilirMi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';

// Tekrar korumalı komutun kimliği pencere açıkken korunur: sonucu bilinmeyen gönderimden (ağ, zaman aşımı, 5xx) sonra aynı
// kimlikle yeniden gider, kayıt iki kez yazılmaz. Sunucunun reddettiği (4xx) gönderimden sonra yenilenir: düzeltilmiş gövde
// eski kimliğin saklanan ret cevabına takılmaz.
export function useIstekKimligi() {
  const kimlik = useRef<string | null>(null);
  return {
    al: () => (kimlik.current ??= yeniIstekKimligi()),
    hataSonrasi: (hata: unknown) => { if (!yenidenDenenebilirMi(hata)) kimlik.current = null; },
  };
}

// Görev açan formun kimliği pencere başınadır: ilk denemenin cevabı kaybolduysa görev açılmış olabilir. Kimlik yenilenseydi değiştirilip
// yeniden basılan form ikinci görevi açardı; değişmemiş form aynı görevi alır, değişmiş form nedenini yazar.
export function useGorevKimligi(): <T>(gonder: (istekKimligi: string) => Promise<T>) => Promise<T> {
  const kimlik = useRef<string | null>(null);
  const cevapsiz = useRef(false);
  return async (gonder) => {
    kimlik.current ??= yeniIstekKimligi();
    try {
      return await gonder(kimlik.current);
    } catch (h) {
      if (yenidenDenenebilirMi(h)) {
        cevapsiz.current = true;
        throw new ApiHatasi(0, { kod: 'SUNUCU', mesaj: 'Cevap gelmedi; görev açılmış olabilir. Değiştirmeden yeniden basarsanız ikinci görev açılmaz.' });
      }
      if (!cevapsiz.current) kimlik.current = null;
      else if (h instanceof ApiHatasi && h.govde.kod === 'GECERSIZ' && h.govde.mesaj.includes('istek kimliği')) {
        throw new ApiHatasi(0, { kod: 'GECERSIZ', mesaj: 'Cevabı gelmeyen ilk deneme yazılmış; yeni görev açılmadı. Formu kapatın, görevi listeden denetleyin.' });
      }
      throw h;
    }
  };
}

// Yönetim yazmaları projenin yönetim görünümünü döner; liste ve başlık da statü ve ilerleme gösterdiği için tazelenir.
export function useYonetimKomutu<D>(
  projeId: number,
  gonder: (veri: D, istekKimligi: string) => Promise<ProjeYonetimiCevabi>,
  bitti: () => void,
) {
  const istemci = useQueryClient();
  const kimlik = useIstekKimligi();
  return useMutation({
    mutationFn: (veri: D) => gonder(veri, kimlik.al()),
    onSuccess: async (cevap) => {
      istemci.setQueryData(anahtarlar.yonetim(projeId), cevap);
      await istemci.invalidateQueries({ queryKey: ['projeler', 'liste'] });
      await istemci.invalidateQueries({ queryKey: anahtarlar.ayrinti(projeId) });
      // 4205 D2/D3: APQP satırları görevden okunur; görev yazılınca açık APQP sekmesi yenilenir.
      await istemci.invalidateQueries({ queryKey: anahtarlar.apqp(projeId) });
      bitti();
    },
    onError: (hata) => {
      kimlik.hataSonrasi(hata);
      // Cevabı kaybolan yazma sunucuda yapılmış olabilir: ekran eski listede kalmasın.
      if (eskiSurumHatasiMi(hata) || yenidenDenenebilirMi(hata)) void istemci.invalidateQueries({ queryKey: anahtarlar.yonetim(projeId) });
    },
  });
}

export function useIslemVar(islem: Islem): boolean {
  return useOturum().data?.islemler.includes(islem) === true;
}

export const bosIseNull = (m: string): string | null => (m.trim() === '' ? null : m.trim());
// Boş alan null'dır; sayıya çevrilemeyen metin NaN gider ve sunucu şeması reddeder.
export const sayiYaDaNull = (m: string): number | null => (m === '' ? null : Number(m));
