import { approvalState } from '../merkez/calc.ts';
import { onaylayabilir, viewApproval } from '../merkez/roles.ts';
import { canWrite } from '../merkez/store.ts';
import { firmaKartAdi } from '../merkez/teklif-kaydi.ts';
import { teklifSatiri } from '../merkez/teklif-listesi.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { fiyatKilitli, todayStr } from '../merkez/util.ts';
import { KararOnayi } from './KararOnayi.tsx';
import { TeklifKarsilastirma } from './TeklifKarsilastirma.tsx';

/** Onaylayanın karar sayfası: üstte ne alınıyor ve kaça, altında satın almanınkiyle aynı karşılaştırma tablosu ve karar çubuğu. */
export function OnaySayfasi({ r }: { r: PurchaseRequest }) {
  const kilit = fiyatKilitli(), firmalar = teklifSatiri(r, todayStr(), !kilit, firmaKartAdi)?.firmalar ?? [], { ust, alt } = viewApproval(r);
  const bekliyor = r.status === 'approval' && approvalState(r).state === 'pending' && canWrite() && onaylayabilir() && !kilit;
  return (
    <div className="sa-ekran sa-onay-sayfasi">
      <div dangerouslySetInnerHTML={{ __html: ust }} />
      {firmalar.length > 0 && (bekliyor ? <KararOnayi r={r} firmalar={firmalar} /> : <TeklifKarsilastirma r={r} rol={kilit ? 'fiyatsiz' : 'okur'} firmalar={firmalar} />)}
      {alt !== '' && <div dangerouslySetInnerHTML={{ __html: alt }} />}
    </div>
  );
}
