import type { ReactNode } from 'react';
import { kgFmt, YOK } from '../bicim.ts';
import { erpKodu } from '../katalog/kategori.ts';
import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import { StokMiktari, StokOkumaBilgisi, useStokMiktarlari } from '../stok-miktari.tsx';
import type { KatalogKarti } from '../tipler.ts';

// Kartın sık bakılan bilgileri. Stok yalnız okuyana çizilir; ölçü ve ağırlık yalnız türünde varsa; ERP kodu ve tedarikçi boşsa "—".
export function BilgiSeridi({ kart, b, stokGorur }: { kart: KatalogKarti; b: KuralBaglami; stokGorur: boolean }) {
  const stok = useStokMiktarlari(stokGorur ? [kart.no] : []);
  const x = kart.kayit;
  const olcu = K.dimsStr(x, b.birim === 'met', b);
  const agirlik = K.weight(x, b);
  const alanlar: [string, ReactNode][] = [
    ...(stokGorur ? [['Stok', <StokMiktari key="stok" stok={stok} no={kart.no} />] as [string, ReactNode]] : []),
    ...(olcu ? [['Ölçü', olcu] as [string, ReactNode]] : []),
    ...(agirlik ? [['Birim ağırlık', kgFmt(agirlik.kg, b.birim)] as [string, ReactNode]] : []),
    ['ERP kodu', erpKodu(x) || YOK],
    ['Tedarikçi', x.com.ted || YOK],
  ];
  return (
    <>
      <dl className="tc-ms-serit" aria-label="Kart bilgisi">{alanlar.map(([ad, deger]) => <div key={ad}><dt>{ad}</dt><dd>{deger}</dd></div>)}</dl>
      {stok.durum === 'hata' && <StokOkumaBilgisi stok={stok} />}
    </>
  );
}
