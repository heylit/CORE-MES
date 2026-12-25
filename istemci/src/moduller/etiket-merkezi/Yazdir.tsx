import type { YazdirCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { EtiketCizimi } from './Onizleme.tsx';

// Kart 2904: bu bilgisayara takılı etiket yazıcısına tarayıcıdan, Windows sürücüsüyle vektörel baskı. Yazıcı seçimi Windows'tadır.
// Baskıda yalnız etiket sayfaları görünür: sınıf gövdeye yalnız yazdırma süresince takılır, sayfa ölçüsü şablondan gelir ve stil yazdırma
// bitince kalkar; öteki sayfaların baskısını etkilemez.
export const BASKI_SINIFI = 'tc-etk-baskida';
export const SAYFA_STILI_KIMLIGI = 'tc-etk-sayfa';

// @page ölçüsü basılan etiketin mm ölçüsüdür (özel ölçüde girilen ölçü), kenar boşluğu yoktur: her etiket bir sayfadır.
export const sayfaKurali = (genislik: number, yukseklik: number): string => `@page { size: ${String(genislik)}mm ${String(yukseklik)}mm; margin: 0; }`;

// Her etiket `adet` kez, art arda sayfa olur; baskıda 1 mm = 1 mm.
export function BaskiSayfalari({ baski }: { baski: YazdirCevabi }) {
  const { genislik, yukseklik, ad } = baski.sablon;
  const boyut = { width: `${String(genislik)}mm`, height: `${String(yukseklik)}mm` };
  return (
    <div className="tc-etk-baski" aria-hidden="true">
      {baski.sayfalar.flatMap((ogeler, i) => Array.from({ length: baski.adet }, (_, j) => (
        <div key={`${String(i)}-${String(j)}`} className="tc-etk-baski-sayfa">
          <EtiketCizimi genislik={genislik} yukseklik={yukseklik} ad={ad} ogeler={ogeler} sinif="tc-etk-baski-etiket" boyut={boyut} />
        </div>
      )))}
    </div>
  );
}

// Sayfalar çizildikten sonra pencereyi açar; kapanınca (afterprint) `bitti` çağrılır. Dönen işlev sınıfı ve sayfa stilini kaldırır.
export function baskiyiKur(baski: YazdirCevabi, bitti: () => void): () => void {
  const stil = document.createElement('style');
  stil.id = SAYFA_STILI_KIMLIGI;
  stil.textContent = sayfaKurali(baski.sablon.genislik, baski.sablon.yukseklik);
  document.head.append(stil);
  document.body.classList.add(BASKI_SINIFI);
  window.addEventListener('afterprint', bitti);
  try { window.print(); } catch { bitti(); }
  return () => {
    window.removeEventListener('afterprint', bitti);
    document.body.classList.remove(BASKI_SINIFI);
    stil.remove();
  };
}
