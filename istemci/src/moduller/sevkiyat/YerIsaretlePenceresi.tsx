// Elle yazılan adresin haritadaki yeri (5104 D4): aramayla ya da haritaya basarak seçilir, kaydedilince sevkiyat noktası olur.
import { useMemo, useState } from 'react';
import type { SevkiyatIsi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Dugme, Pencere, useBildirim } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { AdresArama } from './AdresArama.tsx';
import { bugun } from './bicim.ts';
import { HaritaPaneli } from './HaritaPaneli.tsx';
import { useKalemKomutu, useNoktalar } from './veri.ts';

export function YerIsaretlePenceresi({ r, kapat, tamam }: { r: SevkiyatIsi; kapat: () => void; tamam: () => void }) {
  const adres = r.firmaAd ?? '', komut = useKalemKomutu(), { bildir } = useBildirim(), noktalar = useNoktalar().data;
  const [konum, konumYaz] = useState<{ enlem: number; boylam: number; kaynak: 'arama' | 'harita' } | null>(null);
  const aktifler = useMemo(() => (noktalar ?? []).filter((n) => n.aktif), [noktalar]);
  const fabrika = aktifler.find((n) => n.tur === 'fabrika') ?? null;
  const noktaListesi = useMemo(() => aktifler.filter((n) => n.tur !== 'fabrika').map((n) => ({ id: n.id, ad: n.ad, boylam: n.boylam, enlem: n.enlem })), [aktifler]);
  const kaydet = () => {
    if (konum === null || r.kalemId === null) return;
    komut.mutate({ tur: 'yer', kalemId: r.kalemId, govde: { enlem: konum.enlem, boylam: konum.boylam } }, { onSuccess: () => { bildir('tamam', `${adres} haritada işaretlendi.`); tamam(); } });
  };
  return (
    <Pencere acik kapat={kapat} tur="yan" baslik="Yerini işaretle"
      alt={<><Dugme onClick={kapat}>Vazgeç</Dugme><Dugme tur="birincil" simge="check" disabled={konum === null} yukleniyor={komut.isPending} onClick={kaydet}>Yerini kaydet</Dugme></>}>
      <div className="tc-sevkiyat tc-si-isaretle">
        <p><b>{adres}</b></p>
        <AdresArama etiket="Yeri ara" baslangic={adres} sec={(s) => { konumYaz({ enlem: s.enlem, boylam: s.boylam, kaynak: 'arama' }); }} />
        <p className="tc-sevkiyat-ince">Aramada çıkmazsa haritada yerine basın. Aynı adrese yazılmış öteki işler de bu yeri alır; yanlışsa Noktalar sayfasında düzeltilir.</p>
        <HaritaPaneli tarih={bugun()} dakika={480} cizgiler={[]} isaretler={[]} noktalar={noktaListesi} fabrika={fabrika} trafikAcikBaslar={false}
          imlec={konum === null ? null : { enlem: konum.enlem, boylam: konum.boylam, etiket: adres }} secimKipi secimIpucu={konum === null ? 'Yerine basın' : 'Yer seçildi'}
          sigdirma={konum?.kaynak === 'arama' ? { anahtar: `${String(konum.enlem)}|${String(konum.boylam)}`, noktalar: [[konum.boylam, konum.enlem]] } : null}
          onSec={(boylam, enlem) => { konumYaz({ enlem, boylam, kaynak: 'harita' }); }} />
        {komut.isError && <p role="alert" className="tc-sevkiyat-hata">{hataIletisi(komut.error, 'Yer kaydedilemedi')}</p>}
      </div>
    </Pencere>
  );
}
