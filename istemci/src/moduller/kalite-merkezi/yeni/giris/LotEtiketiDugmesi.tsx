import { Link } from 'react-router-dom';
import { etiketMerkeziAdresi } from '#paylasilan/etiket-sabitleri.ts';
import { Dugme } from '../../../../ortak/arayuz/index.ts';
import { Simge } from '../../../../ortak/arayuz/Simge.tsx';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { useDogrudanBasim } from '../../../etiket-merkezi/disari.ts';

// 3713, 4871: kapanan GKK'nın lot etiketi bu cihazın yazıcısına doğrudan basılır; yazıcı seçili değilse Etiket Merkezi lot seçili açılır.
// Etiket Merkezi sayfasını açamayan kişi düğmeyi görmez. Bağlantı düğme gibi çizilir (düğme sınıfları); içinde düğme öğesi yoktur.
export function LotEtiketiDugmesi({ partiId, lotNo, ikon = false }: { partiId: number; lotNo: string | null; ikon?: boolean }) {
  const izinli = (useOturum().data?.islemler ?? []).includes('sayfa.etiket-merkezi');
  const { yazici, bas, basiyor } = useDogrudanBasim('lot');
  if (!izinli) return null;
  const ad = `${lotNo ?? 'Lot'} etiketini bas`;
  if (yazici !== null) {
    return (
      <Dugme tur={ikon ? 'ikincil' : 'birincil'} simge="printer" yukleniyor={basiyor} aria-label={ad} title={`${ad} · ${yazici.yaziciAd}`}
        className={ikon ? 'tc-km-gkk-ikon-dugme' : undefined} onClick={(e) => { e.stopPropagation(); bas([partiId]); }}>{ikon ? null : 'Etiketi bas'}</Dugme>
    );
  }
  return (
    <Link
      to={etiketMerkeziAdresi('lot', [partiId])} aria-label={ad} title={ad} onClick={(e) => { e.stopPropagation(); }}
      className={ikon ? 'tc-dugme tc-dugme-ikincil tc-dugme-normal tc-km-gkk-etiket-dugme tc-km-gkk-ikon-dugme' : 'tc-dugme tc-dugme-birincil tc-dugme-normal tc-km-gkk-etiket-dugme'}
    >
      <Simge ad="printer" />{ikon ? null : 'Etiketi bas'}
    </Link>
  );
}
