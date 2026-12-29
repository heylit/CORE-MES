import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { KapasiteUrunu, PlanAdediCevabi, PlanAdediGovdesi } from '#paylasilan/sozlesme/urun-kapasitesi.ts';
import { useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api, eskiSurumHatasiMi, hataIletisi } from '../../../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../../../ortak/veri/korumali-komut.ts';
import type { PlanAyi } from './kurallar.ts';

const BASKASI = 'Başkası değiştirdi; sayılar yenilendi. Yazdığınızı yine istiyorsanız yeniden kaydedin.';
interface Geri { metin: string; surum: number; aylar: PlanAyi[] }
interface Istek { govde: PlanAdediGovdesi; ay: string | null; geriMetni: string | null }

// Ürünün aylık planını yazar. Kayıt, yenilenen sayılar gelene dek sürer: kutu eski sayıyı bir an bile göstermez.
export function usePlanYazma(u: KapasiteUrunu) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [hata, hataYaz] = useState<{ ay: string | null; metin: string } | null>(null);
  const [geri, geriYaz] = useState<Geri | null>(null);
  const yenile = () => istemci.invalidateQueries({ queryKey: ['plan', 'urun-kapasitesi'] });
  const komut = useKorumaliKomut<Istek, PlanAdediCevabi>({
    gonder: (i, d) => api.post<PlanAdediCevabi>('/plan/urun-kapasitesi/plan-adedi', i.govde, d),
    onSuccess: async ({ surum }, { geriMetni }) => {
      hataYaz(null);
      // Geri alma önceki planı kendi dayanağıyla yazar; arada başkası yazdıysa sürüm tutmaz.
      geriYaz(geriMetni === null ? null : { metin: geriMetni, surum, aylar: u.plan?.aylar ?? [] });
      await yenile();
    },
    onError: async (h, { ay }) => {
      const eski = eskiSurumHatasiMi(h), metin = eski ? BASKASI : hataIletisi(h, 'Plan adedi kaydedilemedi.');
      hataYaz({ ay, metin });
      if (ay === null) bildir('hata', metin);
      if (eski) { geriYaz(null); await yenile(); }
    },
  });
  const yolla = (surum: number | null, aylar: readonly PlanAyi[], ay: string | null, geriMetni: string | null, bitti?: () => void): void => {
    komut.mutate({ govde: { malzemeNo: u.id, surum, aylar: aylar.map((a) => ({ ...a })) }, ay, geriMetni }, { onSuccess: () => { bitti?.(); } });
  };
  const surum = u.plan?.surum ?? null;
  return {
    suruyor: komut.isPending, hata, geri,
    hataSil: () => { hataYaz(null); },
    ayYaz: (ay: string, aylar: readonly PlanAyi[], bitti: () => void) => { yolla(surum, aylar, ay, null, bitti); },
    gonder: (aylar: readonly PlanAyi[], geriMetni: string) => { yolla(surum, aylar, null, geriMetni); },
    geriAl: () => { if (geri !== null) yolla(geri.surum, geri.aylar, null, null); },
  };
}
export type PlanYazma = ReturnType<typeof usePlanYazma>;
