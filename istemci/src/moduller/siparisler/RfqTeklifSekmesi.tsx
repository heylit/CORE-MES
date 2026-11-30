import { Link } from 'react-router-dom';
import type { RfqAyrintisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { Dugme, Kart } from '../../ortak/arayuz/index.ts';

// Teklif sekmesi: GO'dan teklif hazırlama ve açılan teklifin bağlantısı.
export function RfqTeklifSekmesi({ rfq, teklifAcar, hazirla }: { rfq: RfqAyrintisi; teklifAcar: boolean; hazirla: () => void }) {
  return (
    <Kart
      baslik="Teklif"
      sag={teklifAcar && rfq.durum === 'go' && <Dugme tur="birincil" simge="file" onClick={() => hazirla()}>Teklif hazırla</Dugme>}
    >
      {rfq.teklifId === null
        ? <p className="tc-sp-ipucu">{rfq.durum === 'go' ? 'GO verildi; teklif bu RFQ\'dan hazırlanır.' : 'GO kararından sonra açılır.'}</p>
        : (
          <dl className="tc-sp-rfq-bilgi">
            <div><dt>Teklif</dt><dd><Link className="tc-sp-rfq-baglanti" to={`/siparisler/teklifler/${String(rfq.teklifId)}`}>{rfq.teklifNo}</Link></dd></div>
            <div><dt>Belge izi</dt><dd>Teklifin her sürümünde hangi belge sürümüne dayandığı teklif sayfasındadır.</dd></div>
          </dl>
        )}
    </Kart>
  );
}
