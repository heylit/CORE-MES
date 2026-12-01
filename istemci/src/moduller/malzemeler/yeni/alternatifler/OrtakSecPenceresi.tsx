import { useState } from 'react';
import { Dugme, DurumKutusu, Pencere, Rozet, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { ApiHatasi, hataIletisi } from '../../../../ortak/veri/api.ts';
import type { KatalogKarti } from '../tipler.ts';
import { ortakOzetMetni } from './OrtakKartlar.tsx';
import { TUR_ADI } from './tablo.ts';
import { useOrtakKartBagla, useOrtakKartlar } from './veri.ts';

// 4089 a: malzeme kartından tek ortak kartı bu malzemeye bağlar (elle bağlama; Ortak kartlar sekmesindeki Bağla ile aynı komut).
export function OrtakSecPenceresi({ ana, bagli, kapat }: { ana: KatalogKarti; bagli: ReadonlySet<number>; kapat: () => void }) {
  const ortak = useOrtakKartlar();
  const bagla = useOrtakKartBagla();
  const { bildir } = useBildirim();
  const [secili, seciliYaz] = useState<number | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  const adaylar = (ortak.data?.kartlar ?? []).filter((o) => !bagli.has(o.id));
  const gonder = () => {
    const o = adaylar.find((x) => x.id === secili);
    if (!o) { hataYaz('Bir ortak kart seçin.'); return; }
    bagla.mutate({ id: o.id, surum: o.surum, hedefler: [{ no: ana.no, surum: ana.surum }], genisOnay: false }, {
      onSuccess: () => { bildir('tamam', `${o.ad} bu malzemeye bağlandı`); kapat(); },
      onError: (e) => hataYaz(e instanceof ApiHatasi && e.govde.alan === 'genisOnay'
        ? `${hataIletisi(e, 'Bağlanamadı')} Geniş kartı Ortak kartlar sekmesinden bağlayın.` : hataIletisi(e, 'Bağlanamadı')),
    });
  };
  return (
    <Pencere
      acik
      kapat={kapat}
      baslik="Ortak kart bağla"
      alt={(
        <div className="tc-mk-pencere-alt">
          <span className="tc-kalt-sag">
            <Dugme onClick={kapat}>Vazgeç</Dugme>
            <Dugme tur="birincil" disabled={secili === null} yukleniyor={bagla.isPending} onClick={gonder}>Bağla</Dugme>
          </span>
        </div>
      )}
    >
      <div className="tc-alt-form">
        <p className="tc-alt-not">Bağlanan ortak kart bu malzemede bir alternatif kartı olur ve ortak kart değişince burada da değişir.</p>
        {ortak.isPending ? <DurumKutusu durum="yukleniyor" /> : ortak.isError ? <DurumKutusu durum="hata" yenile={() => { void ortak.refetch(); }} />
          : adaylar.length === 0 ? <p className="tc-alt-soluk">Bağlanacak ortak kart yok. Ortak kartlar Malzemeler › İkame ve alternatifler › Ortak kartlar sekmesinde yazılır.</p> : (
            <fieldset className="tc-kalt-cipler tc-kalt-dikey" aria-label="Ortak kartlar">
              {adaylar.map((o) => (
                <button key={o.id} type="button" className="tc-kalt-cip" aria-pressed={secili === o.id} onClick={() => seciliYaz(o.id)}>
                  <b>{o.ad}</b> <Rozet ton="pasif" gorunum="cizgi">{TUR_ADI[o.tur]}</Rozet> <span className="tc-alt-soluk">{ortakOzetMetni(o)}</span>
                </button>
              ))}
            </fieldset>
          )}
        {hata && <p className="tc-kalt-hata" role="alert">{hata}</p>}
      </div>
    </Pencere>
  );
}
