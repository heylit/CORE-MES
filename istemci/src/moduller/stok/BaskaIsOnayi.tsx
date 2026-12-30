import type { ReactNode } from 'react';
import type { BaskaIsAyrintisi, BaskaIsOnayi, BaskaIsPayi } from '#paylasilan/sozlesme/stok.ts';
import { OnayPenceresi } from '../../ortak/arayuz/index.ts';
import { ApiHatasi } from '../../ortak/veri/api.ts';

// 5279, 5594: verilen hammadde başka iş için getirildiyse ya da depoda onun için duruyorsa sunucu yazmadan sorar (ONAY_GEREKLI, ayrıntı `baskaIs`). Metin sunucunundur: işi ve
// miktarı o bilir.
export interface BaskaIsSorusu { metin: string; eylem: BaskaIsAyrintisi['eylem']; isler: readonly BaskaIsPayi[] }
export function baskaIsBilgisi(hata: unknown): BaskaIsSorusu | null {
  if (!(hata instanceof ApiHatasi) || hata.govde.kod !== 'ONAY_GEREKLI') return null;
  const a = (hata.govde as { ayrinti?: Partial<BaskaIsAyrintisi> }).ayrinti;
  return Array.isArray(a?.baskaIs) && a.baskaIs.length > 0 ? { metin: hata.govde.mesaj, eylem: a.eylem ?? 'gonder', isler: a.baskaIs } : null;
}

// Onay kişinin pencerede gördüğü iş ve miktardır; o arada artmışsa sunucu yeniden sorar.
export const baskaIsOnayla = (isler: readonly BaskaIsPayi[]): BaskaIsOnayi =>
  isler.map((x) => ({ uretimEmriId: x.uretimEmriId, miktar: x.miktar, ...(x.malzemeId === undefined ? {} : { malzemeId: x.malzemeId }) }));
const ONAY_METNI = { al: 'Yine de al', gonder: 'Yine de gönder', ver: 'Yine de ver' } as const satisfies Record<BaskaIsAyrintisi['eylem'], string>;

export function BaskaIsPenceresi({ acik, eylem = 'gonder', yukleniyor, onayla, vazgec, children }: {
  acik: boolean; eylem?: BaskaIsSorusu['eylem']; yukleniyor: boolean; onayla: () => void; vazgec: () => void; children: ReactNode;
}) {
  return (
    <OnayPenceresi acik={acik} baslik="Başka işin malzemesi" onayMetni={ONAY_METNI[eylem]} tehlikeli
      yukleniyor={yukleniyor} onayla={onayla} vazgec={vazgec}>
      {children}
    </OnayPenceresi>
  );
}

// Sepetten toplu gönderimde soran satırlar; ötekiler gitmiştir.
export function SoranSatirlar({ satirlar }: { satirlar: readonly { id: number; ad: string; neden: string }[] }) {
  return <ul className="tc-stok-kontrol">{satirlar.map((x) => <li key={x.id}><strong className="tc-stok-kontrol-ne">{x.ad}</strong><span className="tc-stok-kontrol-not">{x.neden}</span></li>)}</ul>;
}
