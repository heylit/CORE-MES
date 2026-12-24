import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { BosKart } from '#paylasilan/sozlesme/nizamiye.ts';
import { useBildirim } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi, yenidenDenenebilirMi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';

// Nizamiye komutu: bitince modülün bütün okumaları tazelenir (kapı, raf, geçmiş aynı kaydı gösterir), hata bildirimle görünür.
// Tekrar korumalı uç (kayıt açan) istek kimliğiyle gider: cevabı yitirilen istek yeniden gönderilince ikinci kayıt açılmaz.
// Kendi denemeleri de tükenirse elle yeniden basış, gövde değişmediyse aynı kimlikle gider.
export function useKomut<G, C>(hataMetni: string, secenek: { tekrarKorumali?: boolean } = {}) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const bilinmeyen = useRef<{ istek: string; kimlik: string } | null>(null);
  return useMutation({
    mutationFn: async ({ yol, govde }: { yol: string; govde: G }) => {
      if (secenek.tekrarKorumali !== true) return api.post<C>(yol, govde);
      const istek = JSON.stringify([yol, govde]);
      const kimlik = bilinmeyen.current?.istek === istek ? bilinmeyen.current.kimlik : yeniIstekKimligi();
      bilinmeyen.current = null;
      try {
        return await tekrarKorumaliGonder((deneme) => api.post<C>(yol, govde, deneme), { istekKimligi: kimlik });
      } catch (hata) {
        if (yenidenDenenebilirMi(hata)) bilinmeyen.current = { istek, kimlik };
        throw hata;
      }
    },
    onSettled: () => istemci.invalidateQueries({ queryKey: anahtarlar.hepsi }),
    onError: (hata) => bildir('hata', hataIletisi(hata, hataMetni)),
  });
}

// Çift basışın ikincisi gönderilmez: düğme ancak ekran yeniden çizilince kilitlenir, iki basış ondan önce gelebilir.
export function useTekGonderim() {
  const suruyor = useRef(false);
  return { basla: (): boolean => (suruyor.current ? false : (suruyor.current = true)), bitir: () => { suruyor.current = false; } };
}

// Cevabı yitirilen giriş yazılmış olabilir ve kartı boş kart listesinden düşer: yeniden basış aynı kartla gider, sıradakine geçmez.
export function useKartSecimi() {
  const [sira, siraYaz] = useState(0);
  const [denenen, denenenYaz] = useState<BosKart | null>(null);
  return {
    kart: (bos: readonly BosKart[]): BosKart | null => denenen ?? bos[sira % bos.length] ?? null,
    baska: () => { denenenYaz(null); siraYaz((s) => s + 1); },
    hata: (hata: unknown, kart: BosKart) => denenenYaz(yenidenDenenebilirMi(hata) ? kart : null),
  };
}

// Sunucunun adını verdiği alanın iletisi (tek alan ya da doğrulama ayrıntısı): alan kırmızı olur, bildirim yine çıkar.
export function alanHatasi(hata: unknown, alan: string): string | undefined {
  if (!(hata instanceof ApiHatasi)) return undefined;
  if (hata.govde.alan === alan) return hata.govde.mesaj;
  const ayrinti: unknown = hata.govde.ayrinti;
  if (!Array.isArray(ayrinti)) return undefined;
  for (const a of ayrinti as unknown[]) {
    if (typeof a === 'object' && a !== null && (a as { alan?: unknown }).alan === alan) {
      const mesaj = (a as { mesaj?: unknown }).mesaj;
      return typeof mesaj === 'string' ? mesaj : undefined;
    }
  }
  return undefined;
}
