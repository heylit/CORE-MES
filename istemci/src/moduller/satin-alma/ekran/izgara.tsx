import { useState, type ReactNode } from 'react';
import { csvHucresi, GorunumSekmeleri, sutunSuzgeciUygula, type Sutun, type TabloIzgarasi } from '../../../ortak/arayuz/index.ts';
import { duzenCoz, useGizliSutunlar, useTabloDuzeni } from '../../../ortak/veri/tablo-tercihi.ts';
import './izgara.css';

// 3906 b: Satın Alma listeleri Malzeme Kataloğu'nun veri ızgarasıyla çizilir (3881): sütun başı menüsü, sütun genişliği,
// sütun süzgeci (başlık menüsünde) ve kayıtlı görünümler. Ekran yalnız tablo adını, sütunlarını ve kendi durumunu (sekme, arama, sıralama) verir.
export type SutunSuzgeci = Readonly<Record<string, string>>;
const BOS: SutunSuzgeci = {};
const nesneMi = (d: unknown): d is Record<string, unknown> => typeof d === 'object' && d !== null && !Array.isArray(d);
const metinKaydi = (d: unknown): d is SutunSuzgeci => nesneMi(d) && Object.values(d).every((v) => typeof v === 'string');

export interface IzgaraDurumu<S> {
  // Tablo'nun `izgara` özelliği; `kip="kaydir"` ile verilir.
  izgara: TabloIzgarasi;
  // Sütun süzgecini satırlara uygular (metin, sütunun CSV değeridir).
  suz: (satirlar: readonly S[]) => S[];
  // Araç çubuğunun sağına: kayıtlı görünümler.
  araclar: ReactNode;
}

export function useSaIzgara<S>(
  tablo: string,
  sutunlar: readonly Sutun<S>[],
  ekran: { simdiki: () => Record<string, unknown>; uygula: (d: Record<string, unknown>) => void },
): IzgaraDurumu<S> {
  const [suzgec, suzgecYaz] = useState<SutunSuzgeci>(BOS);
  const [duzen, duzenYaz] = useTabloDuzeni(tablo);
  const [gizli, gizle] = useGizliSutunlar(tablo);
  // Kayıtlı görünüm: ekranın durumu, sütun süzgeci, gizli sütunlar ve sütun düzeni.
  const simdiki = () => ({ ...ekran.simdiki(), sutunSuzgeci: suzgec, gizli: [...gizli], duzen });
  const uygula = (d: unknown) => {
    if (!nesneMi(d)) return;
    ekran.uygula(d);
    if (metinKaydi(d.sutunSuzgeci)) suzgecYaz(d.sutunSuzgeci);
    if (Array.isArray(d.gizli)) {
      const yeni = new Set(d.gizli.filter((a): a is string => typeof a === 'string'));
      for (const s of sutunlar) gizle(s.anahtar, yeni.has(s.anahtar));
    }
    if (nesneMi(d.duzen)) duzenYaz(duzenCoz(JSON.stringify(d.duzen)));
  };
  return {
    izgara: {
      anahtar: tablo,
      suzgec: { degerler: suzgec, degistir: (a, v) => { suzgecYaz((o) => ({ ...o, [a]: v })); } },
    },
    suz: (satirlar) => sutunSuzgeciUygula(sutunlar, satirlar, suzgec, (s, r) => String(csvHucresi(s, r) ?? '')),
    araclar: (
      <span className="sa-izgara-arac">
        <GorunumSekmeleri etiket="Kayıtlı görünümler" tablo={tablo} hazir={[]} simdiki={simdiki} uygula={uygula} />
      </span>
    ),
  };
}
