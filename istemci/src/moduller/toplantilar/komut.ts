import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Toplanti } from '#paylasilan/sozlesme/toplantilar.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';

// Bütün komutlar güncel toplantıyı döner: ekran cevabı yerine koyar, listeler tazelenir.
export function useToplantiKomutu(id: number) {
  const istemci = useQueryClient();
  const [hata, hataYaz] = useState<string | null>(null);
  const komut = useMutation({
    mutationFn: ({ yol, govde, istekKimligi }: { yol: string; govde: unknown; istekKimligi?: string }) => (istekKimligi === undefined
      ? api.post<Toplanti>(`/toplantilar/${String(id)}${yol}`, govde)
      : tekrarKorumaliGonder((deneme) => api.post<Toplanti>(`/toplantilar/${String(id)}${yol}`, govde, deneme), { istekKimligi })),
    onMutate: () => { hataYaz(null); },
    onSuccess: async (t) => {
      istemci.setQueryData(anahtarlar.ayrinti(id), t);
      await istemci.invalidateQueries({ queryKey: anahtarlar.kok });
    },
    onError: (e) => { hataYaz(hataIletisi(e, 'İşlem yapılamadı')); },
  });
  return {
    gonder: (yol: string, govde: unknown, istekKimligi?: string, tamam?: () => void) => {
      komut.mutate({ yol, govde, ...(istekKimligi === undefined ? {} : { istekKimligi }) }, { onSuccess: () => tamam?.() });
    },
    yukleniyor: komut.isPending, hata, temizle: () => { hataYaz(null); },
  };
}
