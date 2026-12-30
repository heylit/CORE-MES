import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, eskiSurumHatasiMi, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yenidenDenenebilirMi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';

// Her yazma komutu aynı biçimdedir: gönder, bütün modül verisini tazele, hatada iletiyi forma bırak.
// `istekKimligi` yalnız sunucuda tekrar korumalı uçla verilir: her gönderim (yeniden deneme, çift tıklama, hatadan sonra
// yeniden kaydet) aynı kimlikle gider, sunucu komutu en çok bir kez uygular.
export function useKomut<C>(yol: string, tamam: (cevap: C) => void, hataMetni = 'İşlem yapılamadı', istekKimligi?: string) {
  const istemci = useQueryClient();
  const [hata, hataYaz] = useState<string | null>(null);
  // Bir denemenin cevabı gelmediyse kayıt yazılmış olabilir; sonraki ret bunu unutturmaz.
  const [cevapsiz, cevapsizYaz] = useState(false);
  const gidiyor = useRef(false);
  const komut = useMutation({
    mutationFn: (govde?: unknown) => (istekKimligi === undefined
      ? api.post<C>(yol, govde)
      : tekrarKorumaliGonder((deneme) => api.post<C>(yol, govde, deneme), { istekKimligi })),
    onMutate: () => { hataYaz(null); },
    onSuccess: async (cevap) => {
      await istemci.invalidateQueries({ queryKey: anahtarlar.kok });
      tamam(cevap);
    },
    onError: (e) => {
      hataYaz(hataIletisi(e, hataMetni));
      if (yenidenDenenebilirMi(e)) cevapsizYaz(true);
      if (eskiSurumHatasiMi(e)) void istemci.invalidateQueries({ queryKey: anahtarlar.kok });
    },
    onSettled: () => { gidiyor.current = false; },
  });
  // Bekleme durumu bir sonraki çizimde gelir; aynı anda gelen iki basış (Ctrl+Enter ve düğme) onu göremez.
  const gonder = (govde?: unknown) => {
    if (gidiyor.current) return;
    gidiyor.current = true;
    komut.mutate(govde);
  };
  return { gonder, yukleniyor: komut.isPending, hata, cevapsiz, sonHataCevapsiz: komut.isError && yenidenDenenebilirMi(komut.error) };
}
