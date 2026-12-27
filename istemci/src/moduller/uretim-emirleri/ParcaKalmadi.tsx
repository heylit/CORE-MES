import { Dugme, Simge, type MenuOgesi } from '../../ortak/arayuz/index.ts';
import { PARCA_KALMADI } from './gorunum.ts';

// Parçası kalmayan emrin yapılacak işi: telafi emri. Düğme İşlemler'deki maddeyle aynıdır; yetkisi olmayana görünmez, açılamıyorsa nedenini söyler.
export function ParcaKalmadiSeridi({ telafi }: { telafi: MenuOgesi | undefined }) {
  return (
    <section className="tc-emir-bekleme" data-ton="hata" role="status" aria-label="Emirde parça kalmadı">
      <Simge ad="alert" />
      <div className="tc-emir-bekleme-metin">
        <b>{PARCA_KALMADI.etiket}</b>
        <span>Önceki adımlarda parçaların hepsi hurda ya da red oldu; sıradaki adıma parça kalmadı.</span>
      </div>
      {telafi && <Dugme simge="plus" disabled={telafi.pasif === true} title={telafi.pasifNedeni} onClick={() => { telafi.sec(); }}>{telafi.baslik}</Dugme>}
    </section>
  );
}
