import { useState } from 'react';
import { BilgiListesi, Dugme, OnayPenceresi, Pencere } from '../../../../ortak/arayuz/index.ts';
import { trd } from '../bicim.ts';
import type { Gorev } from './gorevler.ts';
import { KATEGORILER } from './kategoriler.ts';

// Başka sayfada biten iş (kalibrasyon, resim hazırlığı, belge): satır yine pencere açar, işin yerini düğme söyler. `sil` yalnız silebilen kişiye
// verilir.
export function GorevPaneli({ gorev: g, yap, sil, kapat }: { gorev: Gorev; yap: () => void; sil?: (() => Promise<void>) | undefined; kapat: () => void }) {
  // Kişi, soruyu gördüğü kaydı siler; soru dururken kayıt değişirse silme reddedilir.
  const [siliniyor, siliniyorYaz] = useState<{ sil: () => Promise<void> } | null>(null);
  const [mesgul, mesgulYaz] = useState(false);
  const silinsin = async () => { mesgulYaz(true); try { await siliniyor?.sil(); } finally { mesgulYaz(false); siliniyorYaz(null); } };
  return (
    <>
      <Pencere acik tur="orta" baslik={`${KATEGORILER[g.kategori].ad} · ${g.konu}`} kapat={kapat}
        alt={<>{sil && <Dugme tur="tehlike" simge="trash" onClick={() => { siliniyorYaz({ sil }); }}>Sil</Dugme>}<Dugme onClick={kapat}>Kapat</Dugme><Dugme tur="birincil" onClick={yap}>{g.eylemMetni}</Dugme></>}>
        <BilgiListesi satirlar={[
          ['Durum', g.alt || null],
          ...([['Kayıt', g.kayit], ['Parça', g.parca], ['Lot', g.lot], ['Miktar', g.miktar], ['Kimde', g.kisi], ['Termin', g.termin && trd(g.termin)]] as const).filter(([, d]) => d),
        ]} />
      </Pencere>
      <OnayPenceresi acik={siliniyor !== null} baslik="Kaydı sil" tehlikeli onayMetni="Sil" yukleniyor={mesgul} onayla={() => { void silinsin(); }} vazgec={() => { siliniyorYaz(null); }}>
        <p><b>{g.kayit}</b> kalıcı olarak silinecek. Bağlı kayıtlardaki referanslar kalır.</p>
      </OnayPenceresi>
    </>
  );
}
