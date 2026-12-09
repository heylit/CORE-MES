import * as K from '../kurallar/index.ts';
import { Foy } from '../ortak/Foy.tsx';
import { useKgFiyatlari } from '../veri.ts';
import { FoyModeli } from '../olcu-modeli/OlcuModeli.tsx';
import { useSihirbaz } from './baglam.ts';
import type { Taslak } from './durum.ts';

// Föy çizimi ortaktır (katalogdaki kart penceresiyle aynı); sihirbaz yalnız veriyi ve kg fiyatını verir. Fiyat yalnız kayıtlı kartta sorulur.
export function FoyGorunumu({ d }: { d: Taslak }) {
  const { b, kartlar, yetki } = useSihirbaz();
  const fiyatlar = useKgFiyatlari(kartlar, yetki.kgFiyatiOkur && !!d.id);
  const veri = K.foyVerisi(d, b, false);
  const kilitli = !!d.id && !yetki.kgFiyatiOkur;
  const foy = !fiyatlar || !d.id ? <Foy veri={veri} kgFiyatiKilitli={kilitli} /> : <Foy veri={veri} kgFiyati={fiyatlar.get(d.id) ?? null} />;
  // 3215 c: hammaddenin ölçüden çizilen modeli Özet adımındaki föyde; kontrol edilecek föy önce, model sonra.
  return <>{foy}<FoyModeli d={d} /></>;
}
