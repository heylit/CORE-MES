import { Dugme } from '../../ortak/arayuz/index.ts';

// 4763: listede Logo'dan eksik gelenlerin çipleri; yalnız karşılığı varken ya da seçiliyken çizilir, basılı çipe basmak süzgeci kaldırır.
// Senkron öncesi belgeler listede yoktur; çipi ayrı tabloyu açar, sunucu kümesi değildir.
export function LogoCipleri<D extends string>({ cipler, secili, sec, kumeler, senkronOncesi }: {
  cipler: readonly { deger: D; baslik: string }[]; secili: D | ''; sec: (d: D | '') => void;
  kumeler: readonly { deger: string; sayi: number }[]; senkronOncesi: number;
}) {
  const sayi = (d: D): number => (d === 'gecmis' ? senkronOncesi : kumeler.find((k) => k.deger === d)?.sayi ?? 0);
  const gorunen = cipler.filter((c) => c.deger === secili || sayi(c.deger) > 0);
  if (gorunen.length === 0) return null;
  return (
    <div className="tc-tablo-cipler" role="group" aria-label="Logo'dan eksik gelenler">
      {gorunen.map((c) => (
        <Dugme key={c.deger} aria-pressed={secili === c.deger} onClick={() => { sec(secili === c.deger ? '' : c.deger); }}>
          {`${c.baslik} ${String(sayi(c.deger))}`}
        </Dugme>
      ))}
    </div>
  );
}
