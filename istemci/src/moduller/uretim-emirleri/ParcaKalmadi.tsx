import type { ReactNode } from 'react';
import { Dugme, Simge, type MenuOgesi } from '../../ortak/arayuz/index.ts';
import { PARCA_KALMADI } from './gorunum.ts';

// Parçası kalmayan emrin yapılacak işi: önce telafi emri, sonra emri kapatmak (children). Telafi düğmesi İşlemler'deki maddeyle aynıdır;
// yetkisi olmayana görünmez, açılamıyorsa nedenini söyler.
export function ParcaKalmadiSeridi({ telafi, children }: { telafi: MenuOgesi | undefined; children?: ReactNode }) {
  return (
    <section className="tc-emir-bekleme" data-ton="hata" role="status" aria-label="Emirde parça kalmadı">
      <Simge ad="alert" />
      <div className="tc-emir-bekleme-metin">
        <b>{PARCA_KALMADI.etiket}</b>
        <span>Önceki adımlarda parçaların hepsi hurda ya da red oldu; sıradaki adıma parça kalmadı.</span>
      </div>
      <div className="tc-emir-serit-dugmeler">
        {telafi && <Dugme simge="rotate" disabled={telafi.pasif === true} title={telafi.pasifNedeni} onClick={() => { telafi.sec(); }}>{telafi.baslik}</Dugme>}
        {children}
      </div>
    </section>
  );
}
