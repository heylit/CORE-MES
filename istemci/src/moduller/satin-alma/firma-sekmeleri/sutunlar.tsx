import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { TdListeCevabi, TdListeSatiri } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { FirmaSatiri } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { Sutun } from '../../../ortak/arayuz/Tablo.tsx';
import { api } from '../../../ortak/veri/api.ts';
import './sutunlar.css';
import { DurumRozeti, TD_LISTE_ANAHTARI, puanMetni, tarihMetni } from '../tedarikciler/degerlendirme/ortak.tsx';

// En yakın geçerlilik sınırı: sonraki değerlendirme ya da şartlı onayın DF bitişi; ikisi yoksa null.
export function onayGecerliligi(s: TdListeSatiri): { tarih: string; neden: string } | null {
  const adaylar = [
    s.sonrakiDegerlendirme === null ? null : { tarih: s.sonrakiDegerlendirme, neden: 'değerlendirme' },
    s.dfBitis === null ? null : { tarih: s.dfBitis, neden: 'DF' },
  ].filter((a) => a !== null);
  return adaylar.reduce<{ tarih: string; neden: string } | null>((en, a) => (en === null || a.tarih < en.tarih ? a : en), null);
}

// 4524 D1: 4513 değerlendirme listesi (onay, ilk puan, 4509 sipariş puanı, belge) firma listesine sütun olarak gelir. Görmeyen kullanıcıda sütun yok.
export function useDegerlendirmeSutunlari(satirlar: readonly FirmaSatiri[], islemler: readonly Islem[]): Sutun<FirmaSatiri>[] {
  const gorur = islemler.includes('kalite-merkezi.tedarikci-gor');
  const q = useQuery({
    queryKey: TD_LISTE_ANAHTARI, enabled: gorur,
    queryFn: () => api.get<TdListeCevabi>('/kalite-merkezi/tedarikci-degerlendirmeleri'),
  });
  // Yalnız yuvanın verdiği (müşteri olmayan) satırlar veri alır; Tümü görünümündeki müşteri satırı boş kalır.
  const harita = useMemo(() => {
    const idler = new Set(satirlar.map((s) => s.id));
    return new Map((q.data?.firmalar ?? []).filter((f) => idler.has(f.id)).map((f) => [f.id, f]));
  }, [q.data, satirlar]);
  if (!gorur) return [];
  const al = (f: FirmaSatiri) => harita.get(f.id) ?? null;
  // Liste 1280'de tablo kalsın diye üç sütun: onay (rozet + geçerlilik), puan (ilk / sipariş), belge bitişi; CSV ayrı alanlar.
  return [
    {
      anahtar: 'td-onay', baslik: 'Onay', kartTamSatir: true,
      hucre: (f) => {
        const s = al(f); const g = s === null ? null : onayGecerliligi(s);
        return <span className="sa-fs-onay"><DurumRozeti durum={s?.durum ?? null} />{g !== null && <small>{tarihMetni(g.tarih)} ({g.neden})</small>}</span>;
      },
      csv: (f) => { const s = al(f); const g = s === null ? null : onayGecerliligi(s); return g === null ? '' : `${g.tarih} (${g.neden})`; },
    },
    {
      anahtar: 'td-puan', baslik: 'İlk / sipariş puanı', hizala: 'sag', mono: true, kartTamSatir: true,
      hucre: (f) => `${puanMetni(al(f)?.ilkPuan ?? null)} / ${puanMetni(al(f)?.anlikPuan ?? null)}`,
    },
    { anahtar: 'td-belge', baslik: 'Belge bitişi', hucre: (f) => tarihMetni(al(f)?.belgeBitis ?? null) },
  ];
}
