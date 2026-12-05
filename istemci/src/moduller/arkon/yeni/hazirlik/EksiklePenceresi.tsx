import { useState } from 'react';
import { Dugme, Pencere } from '../../../../ortak/arayuz/index.ts';
import { GEREKCE_SINIRI, gerekceGecerli } from './kurallar.ts';

// 4212: tek pakette eksikle gönderim. Aşılan eksikler listelenir, gerekçe zorunludur; gerekçe, kişi ve an yayın geçmişine yazılır.
export function EksiklePenceresi({ baslik, eksikler, kapat, gonder }: {
  baslik: string; eksikler: readonly string[] | null; kapat: () => void; gonder: (gerekce: string) => void;
}) {
  const [gerekce, gerekceYaz] = useState('');
  const kapan = () => { gerekceYaz(''); kapat(); };
  return (
    <Pencere
      acik={eksikler !== null} kapat={kapan} baslik={`Eksikle gönder · ${baslik}`}
      alt={(
        <>
          <Dugme tur="ikincil" onClick={kapan}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="next" disabled={!gerekceGecerli(gerekce)} onClick={() => { const g = gerekce.trim(); gerekceYaz(''); gonder(g); }}>Eksikle gönder</Dugme>
        </>
      )}
    >
      <div className="tc-ay2-toplu-ic">
        <section className="tc-ay2-toplu-grup" aria-label="Aşılacak eksikler">
          <h3 data-ton="hold">Aşılacak eksikler<b>{eksikler?.length ?? 0}</b></h3>
          <ul>{(eksikler ?? []).map((e) => <li key={e}>{e}</li>)}</ul>
        </section>
        <label className="tc-ay2-toplu-gerekce tc-ay2-toplu-kutu">
          <span>Gerekçe (zorunlu, kayda geçer)</span>
          <textarea maxLength={GEREKCE_SINIRI} value={gerekce} onChange={(o) => gerekceYaz(o.target.value)} />
        </label>
        <p className="tc-ay2-soluk tc-ay2-toplu-not">İş terminalde &quot;Eksikle gönderildi&quot; işaretiyle görünür; gerekçe, kişi ve saat yayın geçmişine yazılır.</p>
      </div>
    </Pencere>
  );
}
