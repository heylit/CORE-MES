import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { KapasiteUrunu, PlanAdediCevabi, PlanAdediGovdesi } from '#paylasilan/sozlesme/urun-kapasitesi.ts';
import { useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api, eskiSurumHatasiMi, hataIletisi } from '../../../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../../../ortak/veri/korumali-komut.ts';
import { ayiYaz, type PlanAyi } from './kurallar.ts';

const BASKASI = 'Başkası değiştirdi; sayılar yenilendi. Yazdığınızı yine istiyorsanız yeniden kaydedin.';
interface Geri { metin: string; surum: number; aylar: PlanAyi[] }
interface YazilanAy { adet: number; bitti: () => void }
type Aylar = ReadonlyMap<string, YazilanAy>;
const BOS: Aylar = new Map();

// Ürünün aylık planını yazar. Kayıt sürerken yazılan aylar sıraya girer ve dönen sürümle tek istekte gider: art arda yazılan hiçbir ay yutulmaz.
// Kayıt, yenilenen sayılar gelene dek sürer: kutu eski sayıyı bir an bile göstermez.
export function usePlanYazma(u: KapasiteUrunu) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const sira = useRef(new Map<string, YazilanAy>());
  const calisiyor = useRef(false);
  const acik = useRef(true);
  useEffect(() => { acik.current = true; return () => { acik.current = false; }; }, []);
  const [suruyor, suruyorYaz] = useState(false);
  // Gönderilen ve sırada bekleyen aylar; kutunun karşılaştırdığı son değer budur.
  const [bekleyen, bekleyenYaz] = useState<Aylar>(BOS);
  const [hatalar, hatalarYaz] = useState<ReadonlyMap<string, string>>(new Map());
  const [geri, geriYaz] = useState<Geri | null>(null);
  const yenile = () => istemci.invalidateQueries({ queryKey: ['plan', 'urun-kapasitesi'] });
  const komut = useKorumaliKomut<PlanAdediGovdesi, PlanAdediCevabi>({ gonder: (g, d) => api.post<PlanAdediCevabi>('/plan/urun-kapasitesi/plan-adedi', g, d) });

  const siradakiler = (): Aylar => { const l = sira.current; sira.current = new Map(); return l; };
  const adetleri = (l: Aylar): Map<string, number> => new Map([...l].map(([ay, x]) => [ay, x.adet]));
  const yolla = async (ilkSurum: number | null, ilkAylar: readonly PlanAyi[], ilkYazilan: Aylar, ilkGeri: string | null): Promise<void> => {
    if (calisiyor.current) return;
    calisiyor.current = true;
    suruyorYaz(true);
    let surum = ilkSurum, aylar = ilkAylar, yazilan = ilkYazilan, geriMetni = ilkGeri;
    const biten: YazilanAy[] = [];
    try {
      for (;;) {
        surum = (await komut.mutateAsync({ malzemeNo: u.id, surum, aylar: aylar.map((a) => ({ ...a })) })).surum;
        biten.push(...yazilan.values());
        // Geri alma önceki planı kendi dayanağıyla yazar; arada başkası yazdıysa sürüm tutmaz.
        geriYaz(geriMetni === null ? null : { metin: geriMetni, surum, aylar: u.plan?.aylar ?? [] });
        yazilan = BOS;
        geriMetni = null;
        if (sira.current.size === 0) await yenile();
        if (sira.current.size === 0) break;
        yazilan = siradakiler();
        // Boş plan siparişten gelendir.
        aylar = ayiYaz(aylar.length > 0 ? aylar : u.aylik.map((a) => ({ ...a, adet: a.gelen })), adetleri(yazilan));
      }
    } catch (h) {
      const eski = eskiSurumHatasiMi(h), metin = eski ? BASKASI : hataIletisi(h, 'Plan adedi kaydedilemedi.');
      const uyar = (aylari: readonly string[]) => { hatalarYaz((l) => new Map([...l, ...aylari.map((ay) => [ay, metin] as const)])); };
      const kalan = [...yazilan.keys(), ...siradakiler().keys()];
      uyar(kalan);
      // Başka ürüne geçildiyse kutudaki uyarıyı gören yoktur.
      const haberVer = () => { bildir('hata', acik.current ? metin : `${u.ad}: ${metin}`); };
      if (kalan.length === 0 || !acik.current) haberVer();
      if (eski) geriYaz(null);
      if (eski || biten.length > 0) await yenile();
      // Sayılar yenilenirken yazılan ay da gönderilmedi; uyarısız kalırsa kayıtlı sanılır.
      const sonra = [...siradakiler().keys()];
      uyar(sonra);
      if (sonra.length > 0 && !acik.current) haberVer();
    }
    for (const x of biten) x.bitti();
    calisiyor.current = false;
    bekleyenYaz(BOS);
    suruyorYaz(false);
  };
  const surum = u.plan?.surum ?? null;
  return {
    suruyor, geri,
    hata: (ay: string): string | null => hatalar.get(ay) ?? null,
    hataSil: (ay: string) => { hatalarYaz((l) => new Map([...l].filter(([x]) => x !== ay))); },
    bekler: (ay: string): number | null => bekleyen.get(ay)?.adet ?? null,
    ayYaz: (ay: string, adet: number, bitti: () => void) => {
      sira.current.set(ay, { adet, bitti });
      bekleyenYaz((l) => new Map([...l, [ay, { adet, bitti }]]));
      if (calisiyor.current) return;
      const yazilan = siradakiler();
      void yolla(surum, ayiYaz(u.aylik, adetleri(yazilan)), yazilan, null);
    },
    gonder: (aylar: readonly PlanAyi[], geriMetni: string) => { void yolla(surum, aylar, BOS, geriMetni); },
    geriAl: () => { if (geri !== null) void yolla(geri.surum, geri.aylar, BOS, null); },
  };
}
export type PlanYazma = ReturnType<typeof usePlanYazma>;
