import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { SuzgecDegerleriCevabi } from '#paylasilan/sozlesme/belge-listesi.ts';
import { secimCoz, secimMetni, type RevizyonGorunumu, type SuzgecSutunu } from '#paylasilan/sozlesme/belge-listesi-sabitleri.ts';
import type { TabloIzgarasi } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { sorguMetni } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { IZ_ANAHTARI, REVIZYON_ADI, turDegeriAdi } from './belge-sutunlari.tsx';

export const BOS_SUZGEC = { ara: '', turler: '', revizyonDurumu: '', baglar: '', bagMetni: '', kisiler: '', kisiMetni: '' };
export type BelgeSuzgeci = typeof BOS_SUZGEC;
type Alan = keyof BelgeSuzgeci;

// Tablo sütunu -> sorgudaki seçim ve metin alanı. Metni olmayan sütunun değerleri azdır, hepsi listededir.
const SUTUNLAR: Readonly<Record<string, { sutun: SuzgecSutunu; secim: Alan; metin?: Alan; ad?: (deger: string) => string }>> = {
  tur: { sutun: 'tur', secim: 'turler', ad: turDegeriAdi },
  revizyon: { sutun: 'revizyon', secim: 'revizyonDurumu', ad: (d) => REVIZYON_ADI[d as RevizyonGorunumu] ?? d },
  malzeme: { sutun: 'malzeme', secim: 'baglar', metin: 'bagMetni' },
  [IZ_ANAHTARI]: { sutun: 'kisi', secim: 'kisiler', metin: 'kisiMetni' },
};

export type BelgeListeSorgusu = Partial<BelgeSuzgeci> & { grup: string; alt?: string };

function useDegerler(sutun: SuzgecSutunu, sorgu: BelgeListeSorgusu, gerekli: boolean): SuzgecDegerleriCevabi | undefined {
  const istek = { ...sorgu, sutun };
  return useQuery({
    queryKey: anahtarlar.suzgecDegerleri(istek),
    queryFn: () => api.get<SuzgecDegerleriCevabi>(`/cizimler/suzgec-degerleri${sorguMetni(istek)}`),
    enabled: gerekli,
    placeholderData: keepPreviousData,
  }).data;
}

// Sütun süzgeçleri sunucuda bütün listeye uygulanır; değerler sütunun süzgecine bakılırken ya da seçimin adı gerekince istenir.
export function useBelgeSuzgeci(sorgu: BelgeListeSorgusu, suzgecler: BelgeSuzgeci, degistir: (degisen: Partial<BelgeSuzgeci>) => void): NonNullable<TabloIzgarasi['suzgec']> {
  const [bakilan, bakilanYaz] = useState<Readonly<Partial<Record<SuzgecSutunu, number>>>>({});
  const bak = (s: SuzgecSutunu, fark: number) => { bakilanYaz((o) => ({ ...o, [s]: (o[s] ?? 0) + fark })); };
  const gerekli = (s: SuzgecSutunu, adli: boolean): boolean => (bakilan[s] ?? 0) > 0 || adli;
  const veri: Record<SuzgecSutunu, SuzgecDegerleriCevabi | undefined> = {
    tur: useDegerler('tur', sorgu, gerekli('tur', false)),
    revizyon: useDegerler('revizyon', sorgu, gerekli('revizyon', false)),
    malzeme: useDegerler('malzeme', sorgu, gerekli('malzeme', suzgecler.baglar !== '')),
    kisi: useDegerler('kisi', sorgu, gerekli('kisi', suzgecler.kisiler !== '')),
  };
  return {
    degerler: { malzeme: suzgecler.bagMetni, [IZ_ANAHTARI]: suzgecler.kisiMetni },
    degistir: (anahtar, metin) => { const alan = SUTUNLAR[anahtar]?.metin; if (alan) degistir({ [alan]: metin }); },
    sunucu: (anahtar) => {
      const s = SUTUNLAR[anahtar];
      if (!s) return undefined;
      const cevap = veri[s.sutun];
      const adlar = new Map(cevap?.degerler.map((d) => [d.deger, d.ad]));
      return {
        degerler: cevap?.degerler ?? null, toplam: cevap?.toplam ?? 0, fazla: cevap?.fazla ?? 0,
        ad: (deger) => s.ad?.(deger) ?? adlar.get(deger) ?? '…',
        secim: suzgecler[s.secim] === '' ? null : secimCoz(suzgecler[s.secim]),
        sec: (secim) => { degistir({ [s.secim]: secim === null ? '' : secimMetni({ haric: secim.haric, degerler: [...secim.degerler] }) }); },
        metinsiz: s.metin === undefined,
        acildi: () => { bak(s.sutun, 1); return () => { bak(s.sutun, -1); }; },
      };
    },
  };
}
