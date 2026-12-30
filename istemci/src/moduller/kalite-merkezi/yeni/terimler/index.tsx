import { useState } from 'react';
import { Dugme, Girdi, SayfaBasligi, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import type { EkranOzellikleri, KmSayaci } from '../sekmeler.ts';
import { useKmKomutu } from '../veri.ts';
import { terimAra } from './sozluk.ts';
import './terimler.css';

export const TerimlerSayaci: KmSayaci = null;

// Ekranlardaki terim açıklamalarını açıp kapatmak firma ayarıdır (settings/genel); ayar yazmak yöneticinin işidir.
export function TerimListesi({ veri, yetki }: Pick<EkranOzellikleri, 'veri' | 'yetki'>) {
  const komut = useKmKomutu();
  const { bildir } = useBildirim();
  const [sorgu, sorguYaz] = useState('');
  const [yaziyor, yaziyorYaz] = useState(false);
  const kapali = veri.ayarlar.terimKapali === true;
  const liste = terimAra(sorgu);

  const degistir = async () => {
    yaziyorYaz(true);
    try {
      await komut.ayarKaydet({ ...veri.ayarlar, terimKapali: !kapali });
      bildir('tamam', kapali ? 'Terim açıklamaları açıldı' : 'Ekranlardaki terim açıklamaları kapatıldı');
    } catch (h) {
      bildir('hata', hataIletisi(h, 'Ayar kaydedilemedi.'));
    } finally {
      yaziyorYaz(false);
    }
  };

  return (
    <div className="tc-km1-terimler">
      <div className="tc-km1-terim-ust">
        <div className="tc-km1-terim-ara"><Girdi etiket="Terim ara" type="search" placeholder="Terim ya da açıklama" value={sorgu} onChange={(o) => { sorguYaz(o.target.value); }} /></div>
        {yetki.ayar && <Dugme simge="eye" yukleniyor={yaziyor} onClick={() => { void degistir(); }}>{kapali ? 'Ekranlardaki açıklamaları aç' : 'Ekranlardaki açıklamaları gizle'}</Dugme>}
      </div>
      {liste.length === 0 && <p className="tc-km-soluk">“{sorgu.trim()}” için terim yok.</p>}
      <dl className="tc-km1-sozluk">
        {liste.map(([k, v]) => (
          <div key={k} className="tc-km1-terim">
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export const Terimler = (ozellikler: EkranOzellikleri) => <><SayfaBasligi baslik="Terimler" simge="book" /><TerimListesi {...ozellikler} /></>;
