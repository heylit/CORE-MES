import { useState } from 'react';
import { isHatalari, isUyarilari, revizyonFarklari } from '#paylasilan/imza-yetkisi-denetim.ts';
import type { ImzaIsi, ImzaRevizyonu } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { Dugme, FiltreCipleri, OnayPenceresi, Rozet, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { ButunIsler } from './ButunIsler.tsx';
import { IsFormu } from './IsFormu.tsx';
import { BelgeFormu, YayimPenceresi } from './TaslakPencereleri.tsx';
import { anahtarOku, useImzaYazma, useTaslakYazma } from './yazma.ts';

type AcikPencere = { tur: 'is'; is: ImzaIsi | null } | { tur: 'belge' } | { tur: 'yayim' } | { tur: 'birak' } | null;
type Suzgec = 'hepsi' | 'eksik' | 'uyari';

const DURUM: Sutun<ImzaIsi> = {
  anahtar: 'durum', baslik: 'Durum', kartta: true, csv: (is) => isHatalari(is).concat(isUyarilari(is)).join(' ') || 'Tamam',
  hucre: (is) => {
    const hatalar = isHatalari(is);
    if (hatalar.length > 0) return <Rozet ton="hata">Eksik</Rozet>;
    return isUyarilari(is).length > 0 ? <Rozet ton="uyari">Uyarı</Rozet> : <Rozet ton="tamam">Tamam</Rozet>;
  },
};

// Taslakta yalnız tablo vardır: limitleri eksik işten "kim imzalar" cevabı çıkmaz.
export function TaslakEkrani({ taslak, onceki, don }: { taslak: ImzaRevizyonu; onceki: ImzaRevizyonu | null; don: () => void }) {
  const { bildir } = useBildirim();
  const yaz = useImzaYazma();
  const yazma = useTaslakYazma(taslak);
  const [pencere, pencereYaz] = useState<AcikPencere>(null);
  const [suzgec, suzgecYaz] = useState<Suzgec>('hepsi');
  const [mesgul, mesgulYaz] = useState(false);
  const eksik = taslak.isler.filter((i) => isHatalari(i).length > 0);
  const uyarili = taslak.isler.filter((i) => isUyarilari(i).length > 0 && !eksik.includes(i));
  const fark = revizyonFarklari(onceki, taslak).length;
  const kapat = () => { pencereYaz(null); };
  const bitti = (ileti: string) => { kapat(); bildir('tamam', ileti); };
  const kos = (is: () => Promise<unknown>, tamam: string, hata: string, sonra?: () => void) => {
    mesgulYaz(true);
    is().then(() => { bildir('tamam', tamam); sonra?.(); }, (e: unknown) => { bildir('hata', hataIletisi(e, hata)); }).finally(() => { mesgulYaz(false); });
  };
  return (
    <div className="iy">
      <p className="iy-kunye">
        <Rozet ton="uyari">Taslak</Rozet>
        <span>Revizyon {taslak.no}. {fark === 0 ? 'Henüz değişiklik yok' : `${String(fark)} değişiklik var`}; yayımlanana kadar yalnız düzenleme yetkisi olanlar görür. Değiştirmek için tablodan işe basın.</span>
      </p>
      <div className="iy-eylemler">
        <Dugme simge="plus" onClick={() => { pencereYaz({ tur: 'is', is: null }); }}>İş ekle</Dugme>
        <Dugme simge="book" onClick={() => { pencereYaz({ tur: 'belge' }); }}>Belge ve kurallar</Dugme>
        <Dugme simge="back" disabled={!yazma.geriAlinabilir || mesgul} onClick={() => { kos(yazma.geriAl, 'Son değişiklik geri alındı.', 'Geri alınamadı.'); }}>Geri al</Dugme>
        <Dugme simge="trash" onClick={() => { pencereYaz({ tur: 'birak' }); }}>Taslağı bırak</Dugme>
        {onceki !== null && <Dugme onClick={don}>Yayındakine dön</Dugme>}
        <Dugme tur="birincil" simge="check" onClick={() => { pencereYaz({ tur: 'yayim' }); }}>İncele ve yayımla</Dugme>
      </div>
      <FiltreCipleri
        etiket="Taslaktaki işler" secili={suzgec} sec={suzgecYaz}
        secenekler={[{ deger: 'hepsi', baslik: `Bütün işler (${String(taslak.isler.length)})` }, { deger: 'eksik', baslik: `Eksik (${String(eksik.length)})` }, { deger: 'uyari', baslik: `Uyarı (${String(uyarili.length)})` }]}
      />
      <ButunIsler
        isler={suzgec === 'eksik' ? eksik : suzgec === 'uyari' ? uyarili : taslak.isler} durum={DURUM}
        isAc={(id) => { const is = taslak.isler.find((i) => i.id === id); if (is) pencereYaz({ tur: 'is', is }); }}
      />
      {pencere?.tur === 'is' && <IsFormu taslak={taslak} is={pencere.is} bolum={taslak.isler[0]?.bolum ?? ''} yazma={yazma} kapat={kapat} bitti={bitti} />}
      {pencere?.tur === 'belge' && <BelgeFormu taslak={taslak} yazma={yazma} kapat={kapat} bitti={bitti} />}
      {pencere?.tur === 'yayim' && <YayimPenceresi taslak={taslak} onceki={onceki} kapat={kapat} bitti={(ileti) => { bitti(ileti); don(); }} />}
      <OnayPenceresi
        acik={pencere?.tur === 'birak'} baslik="Taslak bırakılsın mı?" onayMetni="Bırak ve sil" tehlikeli yukleniyor={mesgul} vazgec={kapat}
        onayla={() => { kos(() => yaz('/taslak/birak', anahtarOku(taslak)), 'Taslak bırakıldı.', 'Taslak bırakılamadı.', () => { kapat(); don(); }); }}
      >
        <p>{fark === 0 ? '' : `${String(fark)} değişiklik silinir. `}{onceki === null ? 'Yayımlanmış revizyon yok; sayfa boş kalır.' : `Revizyon ${String(onceki.no)} aynen kalır.`}</p>
      </OnayPenceresi>
    </div>
  );
}
