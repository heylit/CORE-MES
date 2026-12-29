import { useQuery } from '@tanstack/react-query';
import type { HamOnerisiCevabi } from '#paylasilan/sozlesme/rota.ts';
import { Dugme } from '../../../../ortak/arayuz/index.ts';
import { yerlesikKaliteYogunlugu } from '../../../malzemeler/disari.ts';
import { miktar, sayi } from '../bicim.ts';
import { useHamOnerisi } from '../veri.ts';
import { hamGirdisiVar, hamOneriMiktari, kartaDusenParca, onerilebilirKartlar, turKisa, type Adim, type Malzeme } from './kurallar.ts';

const NEDEN: Partial<Record<NonNullable<HamOnerisiCevabi['neden']>, string>> = {
  'analiz-yok': '3B modelin analizi henüz yok; hammadde önerisi analizden sonra gelir.',
  'stok-listesi-yok': '3B analizi var ama ölçülü aktif hammadde kartı yok.',
  'sigan-yok': '3B analizine göre parçaya sığan hammadde kartı yok.',
};
const FORM_ADI = { cubuk: 'Çubuk', altigen: 'Altıgen', lama: 'Lama', levha: 'Levha', blok: 'Blok', boru: 'Boru', disk: 'Disk' } as const;
const olcuMetni = (o: Record<string, number>): string => Object.entries(o).map(([k, v]) => `${k} ${sayi(v)}`).join(' · ');

interface Ozellikler {
  urunId: string;
  adimlar: readonly Adim[];
  malzeme: ReadonlyMap<string, Malzeme>;
  ekle: (m: Malzeme, n: number) => void;
}

// 1726 a: yalnız düzenlemede ve ürünün rotasında ham madde girdisi yokken; öneri kendiliğinden eklenmez. 1727 a: miktar kartın
// biriminden hesaplanır, bilinmiyorsa boş (0) eklenir ve kullanıcı yazar. Model yoksa hiçbir şey gösterilmez.
export function HamOnerisi({ urunId, adimlar, malzeme, ekle }: Ozellikler) {
  const gerekli = !hamGirdisiVar(adimlar, malzeme);
  const { data } = useHamOnerisi(urunId, gerekli);
  // 1741: sunucu yerleşik kalitenin yoğunluğunu bilmez (null); hammadde kartında seçilen kalitenin (aile, kod) yoğunluğu
  // Malzemeler'in kalite tablosundan okunur. Tabloda da yoksa miktar boş kalır ve kullanıcı yazar.
  const eksik = [...new Set((data?.oneriler ?? []).filter((o) => o.yogunluk === null && o.aile !== null && o.kaliteKodu !== null)
    .map((o) => `${o.aile ?? ''}|${o.kaliteKodu ?? ''}`))].sort();
  const { data: yerlesik } = useQuery({
    queryKey: ['recete-rota', 'yerlesik-kalite-yogunlugu', eksik],
    enabled: gerekli && eksik.length > 0,
    staleTime: Infinity,
    queryFn: async () => new Map(await Promise.all(eksik.map(async (k) => {
      const [aile = '', kod = ''] = k.split('|');
      return [k, await yerlesikKaliteYogunlugu(aile, kod)] as const;
    }))),
  });
  if (!gerekli || data === undefined || data.model === null) return null;
  const kartlar = onerilebilirKartlar(data.oneriler, malzeme);
  if (kartlar.length === 0) {
    const neden = data.neden === null ? null : NEDEN[data.neden];
    return neden ? <p className="tc-rr1-ipucu">{neden}</p> : null;
  }
  return (
    <div className="tc-rr1-qt tc-rr1-oneriler" role="group" aria-label="Önerilen hammadde">
      <p className="tc-rr1-ipucu">Önerilen hammadde: {data.model.belgeAdi}{data.model.revKodu ? ` (Rev ${data.model.revKodu})` : ''} 3B analizinden, en az talaş önce.</p>
      {kartlar.map(({ oneri, kart }) => {
        const yogunluk = oneri.yogunluk ?? yerlesik?.get(`${oneri.aile ?? ''}|${oneri.kaliteKodu ?? ''}`) ?? null;
        const n = hamOneriMiktari({ ...oneri, yogunluk, kesmeMm: data.kesmeMm }, kart.unit);
        const parca = n !== null && n < 1 && kart.unit?.trim().toLocaleLowerCase('tr') === 'adet' ? kartaDusenParca({ ...oneri, kesmeMm: data.kesmeMm }) : null;
        return (
          <div key={kart.id} className="tc-rr1-qtr">
            <span className="tc-rr1-qtn">
              <span className={`tc-rr1-slot tc-rr1-slot-${kart.type}`}>{turKisa(kart.type)}</span>
              <b>{kart.code}</b> <small>{FORM_ADI[oneri.form]} {olcuMetni(oneri.olcu)}</small>
            </span>
            <small>{n === null ? 'Miktar: siz yazın' : miktar(n, kart.unit)}{parca !== null && ` · 1 adetten ${String(parca)} parça`}</small>
            <Dugme simge="plus" aria-label={`${kart.code} önerisini giren olarak ekle`} onClick={() => { ekle(kart, n ?? 0); }}>Ekle</Dugme>
          </div>
        );
      })}
    </div>
  );
}
