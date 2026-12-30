import { BilgiListesi, Dugme, Pencere } from '../../../../ortak/arayuz/index.ts';
import { trd } from '../bicim.ts';
import type { Gorev } from './gorevler.ts';
import { KATEGORILER } from './kategoriler.ts';

// Başka sayfada biten iş (kalibrasyon, resim hazırlığı, belge): satır yine pencere açar, işin yerini düğme söyler.
export function GorevPaneli({ gorev: g, yap, kapat }: { gorev: Gorev; yap: () => void; kapat: () => void }) {
  return (
    <Pencere acik tur="orta" baslik={`${KATEGORILER[g.kategori].ad} · ${g.konu}`} kapat={kapat}
      alt={<><Dugme onClick={kapat}>Kapat</Dugme><Dugme tur="birincil" onClick={yap}>{g.eylemMetni}</Dugme></>}>
      <BilgiListesi satirlar={[
        ['Durum', g.alt || null],
        ...([['Kayıt', g.kayit], ['Parça', g.parca], ['Lot', g.lot], ['Miktar', g.miktar], ['Kimde', g.kisi], ['Termin', g.termin && trd(g.termin)]] as const).filter(([, d]) => d),
      ]} />
    </Pencere>
  );
}
