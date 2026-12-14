import { useState } from 'react';
import type { TeslimEmirSecimiAyrintisi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, Pencere, Secim } from '../../ortak/arayuz/index.ts';
import { ApiHatasi } from '../../ortak/veri/api.ts';
import { miktarMetni } from './gorunum.ts';

// 4494 D1: emirsiz partinin statülü parçası emirlere ayrılmışsa ve gönderimde emir yoksa (ya da emrin payı aşılırsa) sunucu emir uydurmaz,
// seçenekleri döner. Seçenekler yalnız satırda payı olan emirlerdir; emir seçilince miktar o emrin payına iner. "Emirsiz gönder" açık işarettir.
export type EmirSecimi = TeslimEmirSecimiAyrintisi['emirSecimi'];
export function emirSecimiBilgisi(hata: unknown): EmirSecimi | null {
  if (!(hata instanceof ApiHatasi) || hata.govde.kod !== 'DOGRULAMA') return null;
  const e = (hata.govde as { ayrinti?: Partial<TeslimEmirSecimiAyrintisi> }).ayrinti?.emirSecimi;
  return e && Array.isArray(e.secenekler) && e.secenekler.length > 0 ? e : null;
}
const EMIRSIZ = 'emirsiz';

export function EmirSecimiPenceresi({ bilgi, miktar, yukleniyor, sec, vazgec }: {
  bilgi: EmirSecimi | null; miktar: string | null; yukleniyor: boolean; sec: (s: { uretimEmriId: number; miktar: string } | 'emirsiz') => void; vazgec: () => void;
}) {
  const [deger, setDeger] = useState('');
  const secili = bilgi?.secenekler.find((x) => String(x.uretimEmriId) === deger);
  const gidecek = secili === undefined || miktar === null ? miktar : (Number(miktar) > Number(secili.pay) ? secili.pay : miktar);
  const kapat = () => { setDeger(''); vazgec(); };
  return (
    <Pencere acik={bilgi !== null} kapat={kapat} baslik="Hangi emir için?"
      alt={(
        <>
          <Dugme onClick={kapat} disabled={yukleniyor} data-ilk-odak>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="upload" disabled={deger === ''} yukleniyor={yukleniyor}
            onClick={() => { if (deger === EMIRSIZ) sec('emirsiz'); else if (secili && gidecek !== null) sec({ uretimEmriId: secili.uretimEmriId, miktar: gidecek }); setDeger(''); }}>
            Gönder
          </Dugme>
        </>
      )}>
      {bilgi && (
        <div className="tc-stok-form">
          <p className="tc-stok-not">Bu parça emirlere ayrılmış. Hangi emir için gönderildiğini seçin; emir sizin yerinize seçilmez.</p>
          <Secim etiket="Emir" bosSecenek="Emir seçin" value={deger} onChange={(o) => setDeger(o.target.value)} required
            secenekler={[
              ...bilgi.secenekler.map((x) => ({ deger: String(x.uretimEmriId), baslik: `${x.emirNo ?? `#${x.uretimEmriId}`} · ayrılan ${miktarMetni(x.pay)}` })),
              { deger: EMIRSIZ, baslik: `Emirsiz gönder · ayrılmamış ${miktarMetni(bilgi.emirsizKalan)}` },
            ]} />
          {secili && gidecek !== miktar && <p className="tc-stok-bilgi" role="status">Emrin payı {miktarMetni(secili.pay)}; {miktarMetni(gidecek)} gönderilir.</p>}
        </div>
      )}
    </Pencere>
  );
}
