import type { YazdirCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { A4, a4Duzeni } from './a4.ts';
import { EtiketCizimi } from './Onizleme.tsx';

// Kart 2904: bu bilgisayara takılı etiket yazıcısına tarayıcıdan, Windows sürücüsüyle vektörel baskı. Yazıcı seçimi Windows'tadır.
// Baskıda yalnız etiket sayfaları görünür: sınıf gövdeye yalnız yazdırma süresince takılır, sayfa ölçüsü şablondan gelir ve stil yazdırma
// bitince kalkar; öteki sayfaların baskısını etkilemez.
export const BASKI_SINIFI = 'tc-etk-baskida';
export const SAYFA_STILI_KIMLIGI = 'tc-etk-sayfa';

// @page ölçüsü basılan etiketin mm ölçüsüdür (özel ölçüde girilen ölçü), kenar boşluğu yoktur: her etiket bir sayfadır.
export const sayfaKurali = (genislik: number, yukseklik: number): string => `@page { size: ${String(genislik)}mm ${String(yukseklik)}mm; margin: 0; }`;

// Her etiket `adet` kez, art arda sayfa olur; A4 kâğıtta bir sayfaya sığdığı kadar dizilir. Baskıda 1 mm = 1 mm.
export function BaskiSayfalari({ baski, a4 }: { baski: YazdirCevabi; a4: boolean }) {
  const { genislik, yukseklik, ad } = baski.sablon;
  const boyut = { width: `${String(genislik)}mm`, height: `${String(yukseklik)}mm` };
  const duzen = a4 ? a4Duzeni(baski.sablon) : null;
  if (duzen !== null) {
    const etiketler = baski.sayfalar.flatMap((ogeler) => Array.from({ length: baski.adet }, () => ogeler));
    return (
      <div className="tc-etk-baski" aria-hidden="true">
        {Array.from({ length: Math.ceil(etiketler.length / duzen.sayi) }, (_, s) => (
          <div key={s} className="tc-etk-a4">
            {etiketler.slice(s * duzen.sayi, (s + 1) * duzen.sayi).map((ogeler, i) => (
              <div key={i} className="tc-etk-a4-goz"><EtiketCizimi genislik={genislik} yukseklik={yukseklik} ad={ad} ogeler={ogeler} sinif="tc-etk-baski-etiket" boyut={boyut} /></div>
            ))}
          </div>
        ))}
      </div>
    );
  }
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
export function baskiyiKur(baski: YazdirCevabi, a4: boolean, bitti: () => void): () => void {
  const stil = document.createElement('style');
  stil.id = SAYFA_STILI_KIMLIGI;
  const { genislik, yukseklik } = baski.sablon;
  const duzen = a4 ? a4Duzeni(baski.sablon) : null;
  stil.textContent = duzen === null ? sayfaKurali(genislik, yukseklik)
    : `${sayfaKurali(A4.en, A4.boy)} .tc-etk-a4 { grid-template-columns: repeat(${String(duzen.sutun)}, ${String(genislik)}mm); grid-auto-rows: ${String(yukseklik)}mm; }`;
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
