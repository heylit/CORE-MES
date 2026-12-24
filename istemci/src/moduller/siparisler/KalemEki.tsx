import { useLayoutEffect, useRef, useState } from 'react';

interface Ozellikler {
  // Sütun adı ve oradaki değerin tamamı; değer yalnız kutusuna sığmadığında yazılır.
  sigmazsa: readonly (readonly [sutun: string, metin: string])[];
  // Sütunda kısaltılan, her zaman yazılması gereken bilgi (seçilen proje, kilit nedeni).
  notlar?: readonly string[];
}

const olc = (kalem: Element, sutun: string): boolean => {
  const o = kalem.querySelector<HTMLElement>(`[data-sutun="${sutun}"] :is(input, .tc-spk-aciklama)`);
  if (o === null) return false;
  if (!(o instanceof HTMLInputElement) || o.value !== '' || o.placeholder === '') return o.scrollWidth > o.clientWidth;
  // Yer tutucunun taşması scrollWidth'e girmez; değer gibi ölçülür.
  o.value = o.placeholder;
  const tasar = o.scrollWidth > o.clientWidth;
  o.value = '';
  return tasar;
};

// Kalemin altındaki küçük satır: dar sütunda kesilen değer üstüne gelmeden, dokunmatikte de okunur. Yazacak şey yoksa yer tutmaz.
export function KalemEki({ sigmazsa, notlar = [] }: Ozellikler) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [sigmayan, sigmayanYaz] = useState('');
  useLayoutEffect(() => {
    const kalem = ref.current?.closest('li');
    if (kalem == null) return;
    const bak = () => { sigmayanYaz(sigmazsa.filter(([s]) => olc(kalem, s)).map(([s]) => s).join(' ')); };
    bak();
    if (typeof ResizeObserver === 'undefined') return;
    const izleyen = new ResizeObserver(bak);
    izleyen.observe(kalem);
    return () => { izleyen.disconnect(); };
  });
  const sutunlar = sigmayan.split(' ');
  const parcalar = [...sigmazsa.filter(([s, m]) => m !== '' && sutunlar.includes(s)).map(([, m]) => m), ...notlar];
  return <p ref={ref} className="tc-spk-ek" hidden={parcalar.length === 0}>{parcalar.join(' · ')}</p>;
}
