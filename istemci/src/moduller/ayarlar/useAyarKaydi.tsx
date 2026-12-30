import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Ayar, AyarDegistirGovdesi, AyarlarCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import type { EpostaDurumuCevabi } from '#paylasilan/sozlesme/bildirim-eposta.ts';
import { OnayPenceresi, useBildirim } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import type { AyarDegeri } from './ayar-yazisi.ts';
import { ANAHTAR as EPOSTA_ANAHTARI, BELGE_ANAHTARI } from './eposta-ortak.ts';
import { gorulenDeger } from './gorulen.ts';
import { ONAY_ISTEYENLER, onayMetni } from './onay-metinleri.ts';

// Sunucunun reddettiği değer: ileti, kutuda o değer durdukça altında kalır.
export interface Red { deger: AyarDegeri; ileti: string }

export const AYAR_YAZMA = ['ayarlar', 'degistir'] as const;

export interface AyarKaydi {
  ayarlar: ReadonlyMap<string, Ayar>;
  mesgul: boolean;
  red: (anahtar: string) => Red | null;
  yaz: (anahtar: string, deger: AyarDegeri) => void;
  // "Varsayılana dön": satırın kendi yazma yolu (aynı onay, aynı sürüm denetimi, aynı iz). `sonraki`, satır listeden düşerse odağın gideceği yer.
  geriDon: (anahtar: string, varsayilan: AyarDegeri, sonraki: string | null) => void;
}

const kontrolu = (anahtar: string | null): HTMLElement | null =>
  (anahtar === null ? null : document.querySelector<HTMLElement>(`[data-ayar="${anahtar}"] :is(input, select, [role="switch"])`));

// Ayarı başka bir sorgudan okuyan ekranlar değişikliği hemen görsün.
const bagliSorgular = (anahtar: string): readonly (readonly unknown[])[] => [
  ...(anahtar === 'kabuk.kurum-adi' ? [ortakAnahtarlar.kurum] : []),
  ...(/^kabuk\.(hareket|acilis|acilis-suresi|gecis-hizi|etki-.+)$/.test(anahtar) ? [ortakAnahtarlar.gorunum] : []),
  ...(anahtar.startsWith('bildirim.eposta') ? [EPOSTA_ANAHTARI.durum] : []),
  // Stok modülünün bütün sorguları: Depo işleri, iş kutusu ve özet sayıları.
  ...(anahtar === 'stok.sayim-hatirlatma-gun' ? [['stok']] : []),
  ...(anahtar === 'bildirim.belge-epostasi' ? [BELGE_ANAHTARI.hesaplar] : []),
];

// Ayar listesinin tek okuma ve yazma yolu. Listeyi okumak `ayarlar.yaz` ister: işlemi olmayana hiç istek gitmez, çünkü her ret
// Güvenlik Merkezi'ne yazılır.
export function useAyarKaydi(): { kayit: AyarKaydi; liste: ReturnType<typeof useAyarListesi>; pencere: ReactNode } {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const islemler = useOturum().data?.islemler;
  const liste = useAyarListesi();
  const [bekleyen, bekleyenYaz] = useState<{ anahtar: string; deger: AyarDegeri; metin: string } | null>(null);
  // Art arda iki basış, düğme kilitlenmeden önce gelir: ikinci istek gönderilmez.
  const gidiyor = useRef(false);

  // Ekranın gördüğü değer `beklenen` olarak gider; başka yönetici arada değiştirdiyse sunucu 409 verir ve liste yenilenir.
  const degistir = useMutation({
    mutationKey: AYAR_YAZMA,
    mutationFn: ({ anahtar, deger }: { anahtar: string; deger: AyarDegeri }) =>
      api.post<Ayar>(`/ayarlar/${encodeURIComponent(anahtar)}/degistir`, { deger, beklenen: gorulenDeger(istemci, anahtar) } satisfies AyarDegistirGovdesi),
    onSuccess: (guncel) => {
      istemci.setQueryData<AyarlarCevabi>(anahtarlar.liste, (onceki) =>
        onceki && { ayarlar: onceki.ayarlar.map((a) => (a.anahtar === guncel.anahtar ? guncel : a)) });
      for (const queryKey of bagliSorgular(guncel.anahtar)) void istemci.invalidateQueries({ queryKey });
      bildir('tamam', 'Ayar kaydedildi.');
    },
    onError: (hata) => {
      bildir('hata', hataIletisi(hata, 'Ayar kaydedilemedi.'));
      if (hata instanceof ApiHatasi && hata.durum === 409) void istemci.invalidateQueries({ queryKey: anahtarlar.liste });
    },
    onSettled: () => { gidiyor.current = false; },
  });
  const { mutate, isPending, isError, error, variables } = degistir;

  const gonder = useCallback((anahtar: string, deger: AyarDegeri) => { gidiyor.current = true; mutate({ anahtar, deger }); }, [mutate]);
  const yaz = useCallback((anahtar: string, deger: AyarDegeri) => {
    if (gidiyor.current) return;
    if (!ONAY_ISTEYENLER.includes(anahtar)) { gonder(anahtar, deger); return; }
    gidiyor.current = true;
    const durumOku = islemler?.includes('bildirim.eposta-yonet') === true
      ? istemci.fetchQuery({ queryKey: EPOSTA_ANAHTARI.durum, queryFn: () => api.get<EpostaDurumuCevabi>('/bildirimler/eposta/durum') }).catch(() => null)
      : Promise.resolve(null);
    void durumOku.then((durum) => {
      const metin = onayMetni(anahtar, deger, { durum, oku: (a) => gorulenDeger(istemci, a) ?? null });
      if (metin === null) { gonder(anahtar, deger); return; }
      gidiyor.current = false;
      bekleyenYaz({ anahtar, deger, metin });
    });
  }, [gonder, islemler, istemci]);

  const donen = useRef<{ anahtar: string; sonraki: string | null } | null>(null);
  const geriDon = useCallback((anahtar: string, varsayilan: AyarDegeri, sonraki: string | null) => {
    donen.current = { anahtar, sonraki };
    yaz(anahtar, varsayilan);
  }, [yaz]);
  // Basılan düğme değer yazılınca kalkar: odak satırın kutusuna, satır da listeden düştüyse sıradakine, o da yoksa aramaya geçer.
  useEffect(() => {
    if (isPending || donen.current === null || gidiyor.current) return;
    const { anahtar, sonraki } = donen.current;
    donen.current = null;
    (kontrolu(anahtar) ?? kontrolu(sonraki) ?? document.querySelector<HTMLElement>('.tc-ayd-ara input'))?.focus();
  }, [isPending, liste.data]);

  const ayarlar = useMemo(() => new Map((liste.data?.ayarlar ?? []).map((a) => [a.anahtar, a])), [liste.data]);
  const kayit = useMemo<AyarKaydi>(() => ({
    ayarlar, mesgul: isPending, yaz, geriDon,
    red: (anahtar) => (isError && variables.anahtar === anahtar && !(error instanceof ApiHatasi && error.durum === 409)
      ? { deger: variables.deger, ileti: hataIletisi(error, 'Ayar kaydedilemedi.') } : null),
  }), [ayarlar, isPending, yaz, geriDon, isError, error, variables]);

  return {
    kayit, liste,
    pencere: (
      <OnayPenceresi
        acik={bekleyen !== null} baslik={ayarlar.get(bekleyen?.anahtar ?? '')?.baslik ?? 'Ayar'} onayMetni="Onayla"
        onayla={() => { if (bekleyen !== null) gonder(bekleyen.anahtar, bekleyen.deger); bekleyenYaz(null); }}
        vazgec={() => { bekleyenYaz(null); }}
      >
        {bekleyen?.metin}
      </OnayPenceresi>
    ),
  };
}

export function useAyarListesi() {
  const yazar = useOturum().data?.islemler.includes('ayarlar.yaz') === true;
  return useQuery({ queryKey: anahtarlar.liste, queryFn: () => api.get<AyarlarCevabi>('/ayarlar'), enabled: yazar });
}
