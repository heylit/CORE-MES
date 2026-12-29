import type { ReactNode } from 'react';
import { SayfaBasligi } from '../../../ortak/arayuz/index.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { gelisGunu } from '../merkez/kimlik.ts';
import { fmtDate } from '../merkez/util.ts';

/** Teklif ve onay sayfasının ortak başlığı: talebin adı, durumu ve kimliği tek yerde. */
export function KararBasligi({ r, geri, ek }: { r: PurchaseRequest; geri: { etiket: string; yap: () => void }; ek: ReactNode }) {
  const bilgiler: [string, string][] = [
    ['Talep', r.no], ['Teklif isteği', r.rfqNo ?? ''], ['Talep eden', [r.requester, r.department].filter(Boolean).join(', ')], ['Talep tarihi', gelisGunu(r) ? fmtDate(gelisGunu(r)) : ''],
    ['İhtiyaç tarihi', r.needDate ? fmtDate(r.needDate) : ''],
  ];
  return (
    <SayfaBasligi baslik={r.title} geri={geri} ek={ek}
      alt={<dl className="tk-bilgi">{bilgiler.map(([ad, deger]) => (deger ? <div key={ad}><dt>{ad}</dt><dd className={ad === 'Talep' ? 'sa-kimlik-no' : undefined}>{deger}</dd></div> : null))}</dl>} />
  );
}
