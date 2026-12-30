import { useMemo } from 'react';
import type { Komut } from '../../rota/komutlar.ts';
import { Simge } from '../Simge.tsx';
import { TUS_SINIRI, WIDGET_SINIRI, kaydedilecek, kaydir, yerineBirak, type Dizilim, type WidgetSecimi, type WidgetTanimi } from './dizilim.ts';
import type { TusEylemleri, WidgetEylemleri } from './WidgetIcerik.tsx';

// Kişinin dizilimini değiştiren basışlar; sayfa içi panel ve masaüstü penceresi aynı kuralla yazar.
export interface DuzenlemeGirdisi {
  dizilim: Dizilim;
  // Bu yüzeyde çizilebilen widget'lar. Çizilemeyen seçim yazarken kayıtta kalır.
  widgetlar: readonly WidgetTanimi[];
  komutlar: readonly Komut[];
  // Programda duran bütün anahtarlar (yetkiden bağımsız): kayıttan yalnız kalkmış olan atılır.
  bilinen: { widgetlar: ReadonlySet<string>; tuslar: ReadonlySet<string> };
  secim: WidgetSecimi;
  secimYaz: (secim: WidgetSecimi) => void;
}

export interface Duzenleme {
  widget: WidgetEylemleri;
  tus: TusEylemleri;
  ekle: (w: WidgetTanimi) => void;
  eklenebilir: readonly WidgetTanimi[];
  eklenebilirTuslar: readonly Komut[];
  // Hazır dizilimdeyse null.
  sifirla: (() => void) | null;
}

export function useDuzenleme({ dizilim, widgetlar, komutlar, bilinen, secim, secimYaz }: DuzenlemeGirdisi): Duzenleme {
  return useMemo(() => {
    const cizilenler = dizilim.cizilen.map((w) => w.anahtar);
    const tuslar = dizilim.tuslar.map((k) => k.anahtar);
    const genisler = dizilim.genisler;
    const yaz = (sira: readonly string[], genis: ReadonlySet<string> = genisler) => {
      secimYaz({
        ...secim, genis: [...genis].filter((a) => bilinen.widgetlar.has(a)).slice(0, WIDGET_SINIRI),
        secim: kaydedilecek(secim.secim, widgetlar.map((w) => w.anahtar), sira, bilinen.widgetlar, WIDGET_SINIRI),
      });
    };
    const tuslariYaz = (sira: readonly string[]) => {
      secimYaz({ ...secim, tuslar: kaydedilecek(secim.tuslar, komutlar.map((k) => k.anahtar), sira, bilinen.tuslar, TUS_SINIRI) });
    };
    return {
      widget: {
        tasi: (a, yon) => { yaz(kaydir(cizilenler, a, yon)); },
        birak: (a, hedef) => { yaz(yerineBirak(cizilenler, a, hedef)); },
        boy: (a) => { yaz(cizilenler, new Set(genisler.has(a) ? [...genisler].filter((x) => x !== a) : [...genisler, a])); },
        cikar: (a) => { yaz(cizilenler.filter((x) => x !== a)); },
      },
      tus: {
        cikar: (a) => { tuslariYaz(tuslar.filter((x) => x !== a)); },
        ekle: (a) => { tuslariYaz([...tuslar, a]); },
      },
      ekle: (w) => { yaz([...cizilenler, w.anahtar], w.genis ? new Set([...genisler, w.anahtar]) : genisler); },
      eklenebilir: widgetlar.filter((w) => !cizilenler.includes(w.anahtar)),
      eklenebilirTuslar: dizilim.tusSecenekleri.filter((k) => !tuslar.includes(k.anahtar)),
      sifirla: secim.secim === null && secim.tuslar === null ? null : () => { secimYaz({ secim: null, tuslar: null, genis: [] }); },
    };
  }, [dizilim, widgetlar, komutlar, bilinen, secim, secimYaz]);
}

export function Galeri({ duzenleme }: { duzenleme: Duzenleme }) {
  const { eklenebilir, ekle } = duzenleme;
  return (
    <div className="tc-wg-galeri" role="group" aria-label="Eklenebilir widget’lar">
      <h3>Eklenebilir</h3>
      {eklenebilir.length === 0 ? <small>Yetkinizdeki bütün widget’lar burada.</small> : eklenebilir.map((w) => (
        <button key={w.anahtar} type="button" aria-label={`${w.ad}: ekle`} onClick={() => { ekle(w); }}><Simge ad="plus" boyut="k" />{w.ad}</button>
      ))}
    </div>
  );
}

export function HazirDizilim({ sifirla }: { sifirla: () => void }) {
  return <button type="button" className="tc-wg-sifirla" onClick={sifirla}><Simge ad="rotate" boyut="k" />Hazır dizilime dön</button>;
}
