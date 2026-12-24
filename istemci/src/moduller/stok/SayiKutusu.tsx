import { Dugme, Girdi } from '../../ortak/arayuz/index.ts';
import { kutuAdi } from './parca-adedi.ts';
import { sayiAdimi, type Sayilan } from './teslim-onayi-kurallar.ts';

// Onay kutusunun sayısı: eksi, artı ya da yazarak. Artı satırdaki sayıda durur.
export function SayiKutusu({ ad, on, x, girdi, kapali, yaz }: { ad: string; on: string; x: Sayilan; girdi: string; kapali: boolean; yaz: (girdi: string) => void }) {
  const eksi = sayiAdimi(girdi, -1, x), arti = sayiAdimi(girdi, 1, x);
  return (
    <span className="tc-stok-onay-sayi" role="group" aria-label={ad}>
      <Dugme simge="minus" aria-label="Azalt" disabled={kapali || eksi === null} onClick={() => { if (eksi !== null) yaz(eksi); }} />
      <Girdi etiket={kutuAdi(on, x)} inputMode="decimal" autoComplete="off" disabled={kapali} value={girdi} onChange={(o) => yaz(o.target.value)} />
      <Dugme simge="plus" aria-label="Artır" disabled={kapali || arti === null} onClick={() => { if (arti !== null) yaz(arti); }} />
    </span>
  );
}
