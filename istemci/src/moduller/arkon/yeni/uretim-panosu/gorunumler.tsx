import { useContext, useState, type ReactNode } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { GorunumSekmeleri, type Sutun, type useIzgaraListesi } from '../../../../ortak/arayuz/index.ts';
import { anahtarlar } from '../../../../ortak/veri/anahtarlar.ts';
import type { Siralama } from '../../../../ortak/veri/liste-durumu.ts';
import { duzenCoz, useGizliSutunlar, useKayitliGorunumler, useTabloDuzeni } from '../../../../ortak/veri/tablo-tercihi.ts';
import type { Satir } from './kurallar.ts';

// 4714: Hazırlık kümesinin adıyla kaydedilen görünümleri (süzgeç, sıralama, arama, gizli sütun, düzen). Şerit yalnız kayıtlı görünüm
// varken ya da kaydetme istenince çizilir; öteki kümelere karışmaz.
const TABLO = 'uretim-tablosu-hazirlik';
const nesneMi = (d: unknown): d is Record<string, unknown> => typeof d === 'object' && d !== null && !Array.isArray(d);
const siralamaMi = (d: unknown): d is Siralama => nesneMi(d) && typeof d['alan'] === 'string' && (d['yon'] === 'artan' || d['yon'] === 'azalan');

export function useHazirlikGorunumleri(acik: boolean, sutunlar: readonly Sutun<Satir>[], izgara: ReturnType<typeof useIzgaraListesi<Satir>>): { serit: ReactNode; kaydet: (() => void) | null } {
  const [gizli, gizle] = useGizliSutunlar(TABLO);
  const [duzen, duzenYaz] = useTabloDuzeni(TABLO);
  const kisi = useContext(QueryClientContext)?.getQueryData<Kullanici | null>(anahtarlar.oturum)?.id ?? null;
  const [kayitli] = useKayitliGorunumler(TABLO, kisi);
  const [istendi, istendiYaz] = useState(false);
  if (!acik) return { serit: null, kaydet: null };
  const simdiki = () => ({ suzgec: izgara.izgara.suzgec!.degerler, siralama: izgara.siralama, arama: izgara.arama?.deger ?? '', gizli: [...gizli], duzen });
  const uygula = (d: unknown) => {
    if (!nesneMi(d)) return;
    izgara.suzgeciTemizle();
    if (nesneMi(d['suzgec'])) for (const [k, v] of Object.entries(d['suzgec'])) if (typeof v === 'string') izgara.izgara.suzgec!.degistir(k, v);
    if (typeof d['arama'] === 'string') izgara.arama?.degistir(d['arama']);
    izgara.siralamaDegistir(siralamaMi(d['siralama']) ? d['siralama'] : null);
    // Hazır görünüm sütun düzenine dokunmaz; kayıtlı görünüm kendi düzenini geri kurar.
    if (Array.isArray(d['gizli'])) { const yeni = new Set<unknown>(d['gizli']); for (const s of sutunlar.slice(1)) if (yeni.has(s.anahtar) !== gizli.has(s.anahtar)) gizle(s.anahtar, yeni.has(s.anahtar)); }
    if (nesneMi(d['duzen'])) duzenYaz(duzenCoz(JSON.stringify(d['duzen'])));
  };
  const seritte = istendi || kayitli.length > 0;
  return {
    serit: seritte ? <GorunumSekmeleri etiket="Hazırlık: kayıtlı görünümler" tablo={TABLO} hazir={[{ ad: 'Tümü', deger: {} }]} simdiki={simdiki} uygula={uygula} /> : null,
    kaydet: seritte || kisi === null ? null : () => istendiYaz(true),
  };
}
