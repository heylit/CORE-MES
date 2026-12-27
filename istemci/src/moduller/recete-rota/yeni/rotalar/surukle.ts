import type { RotaDuzeni } from './useRotaDuzeni.ts';

// Sürüklenen şey: hattaki adım ya da operasyon listesindeki operasyon.
export const SURUKLE_TURU = 'text/plain';
// Sürükleme sürerken biten kayıt adım kimliğini yeniden dizer (3252 b): yük satır adını taşır, bırakılınca o andaki kimliğe çevrilir.
export const surukleAdim = (duzen: RotaDuzeni, urunId: string, adimId: string) => `adim|${urunId}|${duzen.satirKimligi(urunId, adimId)}`;
export const surukleOp = (opId: string) => `op|${opId}`;
export function surukleCoz(duzen: RotaDuzeni, v: string): { tur: 'adim'; urunId: string; adimId: string } | { tur: 'op'; opId: string } | null {
  const [t, a, b] = v.split('|');
  if (t === 'adim' && a && b) {
    const adim = duzen.adimlar(a).find((x) => duzen.satirKimligi(a, x.id) === b);
    return adim ? { tur: 'adim', urunId: a, adimId: adim.id } : null;
  }
  if (t === 'op' && a) return { tur: 'op', opId: a };
  return null;
}
