import type { ReactNode } from 'react';
import { FormBolumu, FormKarti } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';

/** Aynı alanlar özetli formda kartta, kaydın kendi sayfasında (yerinde düzenleme, alt alta bölümler) sayfanın bölümünde çizilir. */
export function OzetliBolum({ ozetli, simge, baslik, not, id, children }: { ozetli: boolean; simge: SimgeAdi; baslik: string; not?: string; id?: string; children: ReactNode }) {
  if (ozetli) {
    const kart = <FormKarti simge={simge} baslik={baslik} not={not}>{children}</FormKarti>;
    return id === undefined ? kart : <div id={id} className="tc-sp-bolum">{kart}</div>;
  }
  const bolum = <FormBolumu baslik={not === undefined ? baslik : `${baslik} · ${not}`}>{children}</FormBolumu>;
  return id === undefined ? bolum : <section id={id} className="tc-sp-bolum" aria-label={baslik}>{bolum}</section>;
}
