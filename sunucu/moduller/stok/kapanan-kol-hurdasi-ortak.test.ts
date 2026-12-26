import { before } from 'node:test';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5209 testlerinin ortak işi: malzemesi ilk adımda verilen üç adımlı iş ve partileri. Testler süre sınırına yaklaşmasın diye iki dosyadadır.
export function kapananKolOrtami(vt: string) {
  const o = hataliElleOrtami(vt);
  const { kanalSec, kur, dagit, verildi, sayimYaz, basla, bitir } = o;
  before(() => { kanalSec('terminal'); });
  const rota = (ham: string) => [{ op: 10, ham, oncul: [] }, { op: 20, oncul: [10] }, { op: 30, oncul: [20], ikinci: '2' }];
  // Stok işin bütün ihtiyacından 10 kg fazladır; elle verilen de bu stoktan çıktığı için sonda 10 kg kalır.
  const ac = async (ham: string, elle: string, paylar: [number, number], onculsuz = false): Promise<{ ham: number; a: number; b: number }> => {
    const adet = paylar[0] + paylar[1];
    const k = await kur({ adimlar: rota(ham).map(({ oncul, ...x }) => (onculsuz ? x : { ...x, oncul })), adet, stok: String(Number(ham) * adet + 10) });
    await verildi(k, elle);
    const [a, b] = await dagit(k.id, paylar) as [number, number];
    return { ham: k.ham, a, b };
  };
  const adim = async (id: number, op: number, ...ek: number[]): Promise<void> => {
    await basla(id, op);
    for (const n of ek) await sayimYaz(id, n);
    await bitir(id);
  };
  return { ...o, rota, ac, adim };
}
