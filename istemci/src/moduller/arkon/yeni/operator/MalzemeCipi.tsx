import { Simge } from '../../../../ortak/arayuz/index.ts';
import { durumMetni, useIsMalzemeDurumu } from '../../baglanti.ts';

// İşin malzeme durumu terminalde (618, 615-1 b): eksik, istendi, gelen; dokununca Malzeme görünümü açılır.
// Sayım panelin "Bu iş" bölümüyle aynıdır (stok/is-malzeme-durumu.ts). Rotada girdi yoksa ya da yetki yoksa çip çıkmaz.
export function MalzemeCipi({ istasyon, emirId, ac }: { istasyon: string; emirId: number | null; ac: () => void }) {
  const { durum, istasyonId } = useIsMalzemeDurumu(istasyon, emirId);
  if (!durum || durum.girdi === 0 || istasyonId === null || emirId === null) return null;
  const { metin, ton } = durumMetni(durum);
  return (
    <button type="button" className="tc-ay1-malzeme-cip" data-ton={ton} onClick={ac}>
      <Simge ad="box" boyut="k" /><span>Malzeme</span><b>{metin}</b>
    </button>
  );
}
