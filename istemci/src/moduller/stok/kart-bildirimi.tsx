import type { AcilanKart } from '#paylasilan/sozlesme/stok.ts';
import { useBildirim } from '../../ortak/arayuz/index.ts';

// 4595 a: emre giden teslimin refakat kaydı sunucuda kendiliğinden açılır ve kişiye söylenmez; sahada malzeme etiketi dolaşır, kâğıt
// refakat kartı isteğe bağlıdır (emir ayrıntısından basılır). Yalnız reçete dışı lotla açılan kart (4348 A1, Uyarır) söylenir: dönüştürme
// penceresi kalktığı için bu uyarının ekrandaki tek izi budur (Risk 4595 not 2); iz sunucuda da yazılmıştır.
export type KartTeslimi = { uretimEmriId: number | null; partiId: number | null; malzemeId: number; acilanKartlar?: readonly AcilanKart[] | undefined };
// gidiyor: teslimi gönderen söyler; geliyor: teslimi isteyen (istasyondan alan) söyler.
export type KartYonu = 'gidiyor' | 'geliyor';

function useUyariIletisi(): (kartlar: readonly AcilanKart[], yon: KartYonu) => void {
  const { bildir } = useBildirim();
  return (kartlar, yon) => {
    const uyarili = kartlar.filter((k) => k.uyari !== undefined);
    if (uyarili.length === 0) return;
    const uyari = uyarili.map((k) => k.uyari).join(' ');
    const ad = uyarili.length === 1 ? `Refakat kaydı ${uyarili[0]!.etiket}` : `Refakat kayıtları ${uyarili.map((k) => k.etiket).join(', ')}`;
    bildir('uyari', `${uyari} ${ad} bu teslimle açıldı ve ${yon}.`, { sure: 10_000 });
  };
}

// Depo teslimi (Hazırlık): cevaptaki açılan kartlardan reçete dışı uyarısı söylenir.
export function useKartBildirimi(): (t: KartTeslimi) => Promise<void> {
  const ileti = useUyariIletisi();
  return (t) => { ileti(t.acilanKartlar ?? [], 'gidiyor'); return Promise.resolve(); };
}

// İstasyondan alma, emirli ve sepet gönderimi: cevaptaki açılan kartlardan reçete dışı uyarısı söylenir.
export function useAcilanKartBildirimi(yon: KartYonu): (kartlar: readonly AcilanKart[] | undefined) => void {
  const ileti = useUyariIletisi();
  return (kartlar) => { ileti(kartlar ?? [], yon); };
}
