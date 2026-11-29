import type { ProsesOperasyonu, ProsesParcaCevabi } from '#paylasilan/sozlesme/proses.ts';
import { Rozet, Simge } from '../../ortak/arayuz/index.ts';

// 3848-6 proses akış şeması (salt okuma): yürürlükteki rotanın operasyonları sırayla kutu kutu; op başına tezgah ya da fason,
// oluşturulan (karakteristik matrisi) ve kontrol edilen (balon grubu ataması) karakteristik, talimat ve numune planı.
const sayi = (n: number | null): string => (n === null ? '—' : String(n));

function Kutu({ o }: { o: ProsesOperasyonu }) {
  return (
    <li className="tc-proses-akis-kutu" data-fason={o.fason ? '' : undefined}>
      <div className="tc-proses-akis-baslik">
        <span className="tc-proses-akis-no">OP {o.opNo}</span>
        <span className="tc-proses-akis-ad">{o.ad}</span>
      </div>
      <div className="tc-proses-akis-tezgah">
        <Simge ad={o.fason ? 'truck' : 'cpu'} boyut="k" />
        <span>{o.fason ? 'Fason' : (o.tezgah ?? 'Tezgah atanmamış')}</span>
      </div>
      <dl className="tc-proses-akis-sayilar">
        <div><dt>Oluşturur</dt><dd>{sayi(o.olusan)}</dd></div>
        <div><dt>Kontrol eder</dt><dd>{sayi(o.kontrolEdilen)}</dd></div>
      </dl>
      <div className="tc-proses-akis-rozetler">
        {o.fason ? null : <Rozet ton={o.talimat ? 'tamam' : 'pasif'}>{o.talimat ? 'Talimat var' : 'Talimat yok'}</Rozet>}
        {o.fason ? null : <Rozet ton={o.numunePlani ? 'tamam' : 'uyari'}>{o.numunePlani ? 'Numune planı var' : 'Numune planı yok'}</Rozet>}
      </div>
    </li>
  );
}

export function AkisSekmesi({ veri }: { veri: ProsesParcaCevabi }) {
  if (veri.operasyonlar.length === 0) return <p className="tc-proses-not">Yürürlükte rota yok; akış rota onaylanınca çizilir.</p>;
  return (
    <>
      <p className="tc-proses-not">
        Rota {veri.rota === null ? '' : `rev ${veri.rota.revizyon} `}operasyonları sırayla. Oluşturur: karakteristik matrisinde bu op'un oluşturduğu,
        {' '}kontrol eder: grup atamasıyla bu op'ta ölçülen karakteristik (Kalite Merkezi).
      </p>
      <ol className="tc-proses-akis" aria-label="Proses akış şeması">
        {veri.operasyonlar.map((o) => <Kutu key={o.opNo} o={o} />)}
      </ol>
    </>
  );
}
