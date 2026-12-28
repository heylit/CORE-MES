import { useState, type ReactNode } from 'react';
import type { FasonIsi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, Rozet } from '../../ortak/arayuz/index.ts';
import { isSatirindanGonderim, useFasonGonder } from './FasonGonder.tsx';
import { FasonTasimaPenceresi, type FasonTasimaYeri } from './FasonTasima.tsx';
import { FasonTeslimAlPenceresi } from './FasonTeslimAl.tsx';
import { fasonBekledigi, fasonDugmesi, fasonDugmeYazisi, fasonEylemleri, fasonMiktari, type FasonEylemi } from './fason-isi-kurallar.ts';

// Depo işlerindeki pencerelerin aynısı; okutulan parçanın yeri verilirse "Teslim al" ve "Sevkiyat alanına al" o yerden başlar.
// kod: okutulan etiketin kodu; "Teslim al" onu okutulmuş sayar.
export function useFasonIsiPenceresi(kod?: string): { ac: (e: FasonEylemi, yer?: FasonTasimaYeri) => void; pencere: ReactNode } {
  const gonderim = useFasonGonder();
  const [acik, setAcik] = useState<{ e: FasonEylemi; yer: FasonTasimaYeri | undefined } | null>(null);
  const kapat = () => setAcik(null);
  return {
    ac: (e, yer) => {
      if (e.ne !== 'gonder') { setAcik({ e, yer }); return; }
      const g = isSatirindanGonderim(e.is, e.kalemId);
      if (g !== null) gonderim.ac(g);
    },
    pencere: <>
      {gonderim.pencere}
      {acik?.e.ne === 'teslim-al' && <FasonTeslimAlPenceresi isEmriId={acik.e.is.isEmriId} kapat={kapat} {...(acik.yer && 'konumId' in acik.yer ? { konumId: acik.yer.konumId } : {})} {...(kod === undefined ? {} : { okutulanKod: kod })} />}
      {acik?.e.ne === 'alana-al' && <FasonTasimaPenceresi isEmriId={acik.e.is.isEmriId} kapat={kapat} {...(acik.yer ? { yer: acik.yer } : {})} />}
    </>,
  };
}

// 5415 D10: malzeme ve üretim etiketi okutulunca parçanın fason işi; depo kartında (DepoKarti) aynı bilgi blokta durur.
export function FasonIsleri({ isler, salt, kod }: { isler: readonly FasonIsi[]; salt: boolean; kod: string }) {
  const pencere = useFasonIsiPenceresi(kod);
  // Açık pencere listeden bağımsızdır: okuma yenilenirken iş cevaptan düşerse yazılan adet ve neden silinmez.
  return (<>
    {isler.length > 0 && <section className="tc-stok-form" aria-label="Fason işi">
      {isler.map((is) => {
        const bekledigi = fasonBekledigi(is);
        return (
          <div key={is.anahtar} className="tc-stok-form">
            <p className="tc-stok-okut-ozet"><Rozet ton={is.ton}>{is.durum}</Rozet>{fasonMiktari(is) !== null && <strong>{fasonMiktari(is)}</strong>}{is.nereden !== null && <span>{is.nereden}</span>}</p>
            <p>{is.emir?.opNo == null ? '' : `OP ${String(is.emir.opNo)} için `}fasona gidecek{is.nereye === null ? '' : <>: <strong>{is.nereye}</strong></>}</p>
            {bekledigi !== null && <p className="tc-stok-not" role="status">{bekledigi}</p>}
            {!salt && <div className="tc-stok-eylem">
              {fasonEylemleri(is).map((e, i) => { const d = fasonDugmesi(e); return <Dugme key={`${e.ne}-${String(e.kalemId)}`} {...(i === 0 ? { tur: 'birincil' as const } : {})} simge={d.simge} onClick={() => pencere.ac(e)}>{fasonDugmeYazisi(e)}</Dugme>; })}
            </div>}
          </div>
        );
      })}
    </section>}
    {pencere.pencere}
  </>);
}
