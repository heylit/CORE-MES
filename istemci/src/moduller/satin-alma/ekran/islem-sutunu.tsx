import type { ReactNode } from 'react';
import { Simge, type Sutun } from '../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import './islem-sutunu.css';

// 4547: Satın Alma listelerinin (Talepler, Siparişler, Teklifler, Onaylar) işlem sütunu tek biçimdedir: son sütun, geniş ekranda sağda
// yapışık, hücrede satırın sıradaki işi yazılı düğme; ikincil iş yalnız simge. Satıra basmak ayrıntıyı açar; düğme satır tıklamasını yutmaz.
export interface SatirIslemi {
  etiket: string;
  simge: SimgeAdi;
  yap: () => void;
  // Yalnız simge çizilir; etiket erişilebilir ad ve ipucudur.
  yalnizSimge?: boolean;
  // Aynı adlı düğmeler satırlarda ayırt edilsin diye erişilebilir ad (ör. "Onayla: ST-2026-001").
  ad?: string;
  // 4557: geri dönüşü olan karar (Reddet) onayla aynı mavi bağlantı olmasın; kırmızı yazılır.
  ton?: 'ret';
}

export function IslemDugmeleri({ islemler }: { islemler: readonly (SatirIslemi | null | false | undefined)[] }) {
  const dolu = islemler.filter((x): x is SatirIslemi => !!x);
  if (dolu.length === 0) return null;
  return (
    <span className="sa-islem">
      {dolu.map((x) => (
        <button key={x.etiket} type="button" className="sa-islem-dugme" data-ton={x.ton} {...(x.yalnizSimge || x.ad ? { 'aria-label': x.ad ?? x.etiket } : {})} {...(x.yalnizSimge ? { title: x.etiket } : {})}
          onClick={(e) => { e.stopPropagation(); x.yap(); }}>
          <Simge ad={x.simge} boyut="k" />{!x.yalnizSimge && <span>{x.etiket}</span>}
        </button>
      ))}
    </span>
  );
}

export function islemSutunu<S>(islemler: (satir: S) => readonly (SatirIslemi | null | false | undefined)[]): Sutun<S> {
  return { anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag', csv: false, hucre: (s): ReactNode => <IslemDugmeleri islemler={islemler(s)} /> };
}
