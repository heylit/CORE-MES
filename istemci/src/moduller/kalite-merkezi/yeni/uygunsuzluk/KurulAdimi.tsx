import { useState } from 'react';
import type { KmHataliKurulu } from '#paylasilan/sozlesme/kalite-merkezi-kurul.ts';
import { Dugme, Rozet } from '../../../../ortak/arayuz/index.ts';
import { AkisSaglayici, useBitisiBildir } from '../is-akisi.tsx';
import { KurulGeriCek, KurulKutusu, KurulPaneli } from '../kurul/KurulPaneli.tsx';
import { Bolum } from './ortak.tsx';

export function KurulAdimi({ kurul: k }: { kurul: KmHataliKurulu }) {
  const [imza, imzaYaz] = useState(false);
  const bildir = useBitisiBildir();
  const isi = k.hakkim !== null || k.geriCekebilir || k.redKabulEdebilir;
  return (
    <Bolum baslik="Ürün kararı" etkin={isi} alt={<Rozet ton={k.redBekliyor ? 'hata' : 'uyari'}>{k.redBekliyor ? 'Kurul uygun bulmadı' : 'Kurul imzası bekliyor'}</Rozet>}>
      <KurulKutusu kurul={k} />
      {isi ? (
        <div className="tc-km-u-ayir">
          <span className="tc-km-u-sira">
            {k.geriCekebilir && <KurulGeriCek kurul={k} />}
            {k.hakkim !== null && <Dugme tur="birincil" simge="check" onClick={() => { imzaYaz(true); }}>İmzala</Dugme>}
            {k.redKabulEdebilir && <Dugme tur="birincil" onClick={() => { imzaYaz(true); }}>Değerlendir</Dugme>}
          </span>
        </div>
      ) : <p className="tc-km-soluk">Bu kurulda sizden imza beklenmiyor.</p>}
      {imza && (
        <AkisSaglayici son={null}>
          <KurulPaneli kurul={k} kapat={() => { imzaYaz(false); }} bitti={(b) => { imzaYaz(false); bildir(b); return Promise.resolve(); }} />
        </AkisSaglayici>
      )}
    </Bolum>
  );
}
