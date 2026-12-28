import { useState } from 'react';
import { Girdi } from '../../../ortak/arayuz/index.ts';
import { terminGunu, terminTarihi } from '../merkez/calc.ts';
import { alanHatasi } from '../merkez/teklif-yazimi.ts';
import { numIn, parseNum } from '../merkez/util.ts';

/** Termin gününün tarih hâli: tarih yazılınca gün, gün yazılınca tarih dolar. Kaydedilen gündür, teklif tarihinden sayılır. */
export function TerminTarihi({ baz, gun, okunur, yaz }: { baz: string; gun: string; okunur: boolean; yaz: (gun: string) => void }) {
  // Yıl hane hane yazılırken tarih geçicidir ("0002-12-05"); hesaplanan değer yazılanın üstüne konursa yazı kesilir.
  const [yazilan, yazilanYaz] = useState<string | null>(null);
  const hesaplanan = gun.trim() && alanHatasi('lead', gun) === null ? terminTarihi(baz, parseNum(gun)) : '';
  return <Girdi etiket="Termin tarihi" type="date" ipucu="Teklif tarihinden sayılır" value={yazilan ?? hesaplanan} readOnly={okunur} onBlur={() => { yazilanYaz(null); }}
    onChange={(e) => { yazilanYaz(e.target.value); yaz(numIn(terminGunu(baz, e.target.value))); }} />;
}
