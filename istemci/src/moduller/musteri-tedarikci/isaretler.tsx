import type { ReactNode } from 'react';
import type { FirmaTuru } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { Rozet } from '../../ortak/arayuz/index.ts';
import { iliskisi } from './firma-suzgeci.ts';

// Firmayla ilişki: fason zaten tedarikçidir, ikisi birden yazılmaz. `uyari` onayı sorunlu tedarikçidir (firma-yuvasi.ts useUyari).
export function IliskiRozetleri({ f, uyari = null }: { f: { tur: FirmaTuru; fason: boolean }; uyari?: ReactNode }) {
  const i = iliskisi(f);
  return (
    <span className="tc-mt-iliskiler">
      {i.musteri && <Rozet gorunum="cizgi" ton="bilgi">Müşteri</Rozet>}
      {i.tedarikci && !i.fason && <Rozet gorunum="cizgi" ton="tamam">Tedarikçi</Rozet>}
      {i.fason && <Rozet gorunum="cizgi" ton="uyari">Fason</Rozet>}
      {i.tedarikci && uyari}
    </span>
  );
}

// Satırın kendisi kartı açar; bağlantıya basınca kart açılmaz.
const dur = (o: { stopPropagation: () => void }) => { o.stopPropagation(); };
export const TelefonBagi = ({ no }: { no: string }) => <a className="tc-mt-bag mono" href={`tel:${no.replace(/[^\d+]/g, '')}`} onClick={dur}>{no}</a>;
export const PostaBagi = ({ adres }: { adres: string }) => <a className="tc-mt-bag" href={`mailto:${adres}`} onClick={dur}>{adres}</a>;
