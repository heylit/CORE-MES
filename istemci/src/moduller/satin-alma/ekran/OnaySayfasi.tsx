import { AcilirBolum, Dugme, Rozet } from '../../../ortak/arayuz/index.ts';
import { useTelefon } from '../../../ortak/arayuz/telefon.ts';
import { ayrintidanDon } from '../merkez/bagla.ts';
import { approvalState, durumEtiketi } from '../merkez/calc.ts';
import { COMMITTED } from '../merkez/constants.ts';
import { onaylayabilir, viewApproval } from '../merkez/roles.ts';
import { canWrite } from '../merkez/store.ts';
import { firmaKartAdi } from '../merkez/teklif-kaydi.ts';
import { teklifSatiri } from '../merkez/teklif-listesi.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { eylemCalistir } from '../merkez/ui.ts';
import { fiyatKilitli, todayStr } from '../merkez/util.ts';
import { KararBasligi } from './KararBasligi.tsx';
import { KararOnayi } from './KararOnayi.tsx';
import { TeklifKarsilastirma } from './TeklifKarsilastirma.tsx';

const parca = (html: string) => <div dangerouslySetInnerHTML={{ __html: html }} />;

/** Onaylayanın karar sayfası: üstte ne alınıyor ve kaça, altında satın almanınkiyle aynı karşılaştırma tablosu ve karar çubuğu. */
export function OnaySayfasi({ r }: { r: PurchaseRequest }) {
  const telefon = useTelefon(), kilit = fiyatKilitli(), firmalar = teklifSatiri(r, todayStr(), !kilit, firmaKartAdi)?.firmalar ?? [];
  // Teklifi olan kararın başlığını bu sayfa çizer; telefonda ön tablo merkezinkidir. Teklifsiz kararda karşılaştırma tablosu yoktur.
  const genis = !telefon && firmalar.length > 0, { ust, isaretler, bilgi, olcut } = viewApproval(r, genis, firmalar.length > 0);
  const bekliyor = r.status === 'approval' && approvalState(r).state === 'pending' && canWrite() && onaylayabilir() && !kilit;
  const ayrintilar = genis ? <><AcilirBolum baslik="Onay bilgisi" simge="check" ilkAcik>{parca(bilgi)}</AcilirBolum><AcilirBolum baslik="Puan ve ölçüt tablosu" simge="flag" className="sa-oi-olcut">{parca(olcut)}</AcilirBolum></> : null;
  return (
    <div className="sa-ekran sa-onay-sayfasi">
      {firmalar.length > 0 && <KararBasligi r={r} telefon={telefon} geri={{ etiket: 'Onay bekleyenlere dön', yap: ayrintidanDon }} ek={<>
        <Rozet ton={bekliyor ? 'uyari' : approvalState(r).state === 'approved' ? 'tamam' : 'bilgi'}>{bekliyor ? telefon ? 'Onay bekliyor' : 'Onayınızı bekliyor' : durumEtiketi(r)}</Rozet>
        {COMMITTED.includes(r.status) && <Dugme simge="edit" onClick={() => { eylemCalistir('order-change'); }}>Siparişi değiştir</Dugme>}
        <Dugme simge="file" onClick={() => { eylemCalistir('approval-form'); }}>Onay formu</Dugme></>} />}
      {ust !== '' && parca(ust)}
      {firmalar.length > 0 && (bekliyor ? <KararOnayi r={r} firmalar={firmalar} ayrintilar={ayrintilar} uyarilar={isaretler ? parca(isaretler) : null} /> : <TeklifKarsilastirma r={r} rol={kilit ? 'fiyatsiz' : 'okur'} firmalar={firmalar} ayrintilar={ayrintilar} uyarilar={isaretler ? parca(isaretler) : null} />)}
      {!genis && bilgi !== '' && parca(bilgi + olcut)}
    </div>
  );
}
