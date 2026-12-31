import { useState } from 'react';
import { BilgiListesi, CokSatir, Dugme, KayitHatasi, Pencere, Secim } from '../../../../ortak/arayuz/index.ts';
import { eskiSurumHatasiMi, hataIletisi } from '../../../../ortak/veri/api.ts';
import { trd } from '../bicim.ts';
import { SonIs, useAcilisKilidi, useKapatmaSorusu, useTekYazim, useVeSiradaki, type PanelAkisi } from '../is-akisi.tsx';
import type { FormKaydi } from '../tipler.ts';
import { useKmKomutu } from '../veri.ts';

const ONAY = 'Onayla', IADE = 'Düzeltme için iade et';

// Karar ve not Formlar'daki onayla aynıdır. Onaylayan ve onay günü sunucuda oturumdaki kişi ve tesisin günüdür; istemci göndermez.
export function FormOnayi({ kayit, formuAc, kapat, bitti }: PanelAkisi & { kayit: FormKaydi; formuAc: () => void }) {
  const komut = useKmKomutu();
  const kilitli = useAcilisKilidi();
  const veSiradaki = useVeSiradaki();
  const tek = useTekYazim();
  const [karar, kararYaz] = useState(ONAY);
  const [not, notYaz] = useState('');
  const [mesgul, mesgulYaz] = useState(false);
  const [hata, hataYaz] = useState<string | null>(null);
  const ad = kayit.kod ?? kayit.ad ?? 'Form';
  const yazildi = not.trim() !== '' || karar !== ONAY;
  const cikis = useKapatmaSorusu(yazildi, kapat);
  const forma = useKapatmaSorusu(yazildi, formuAc);

  const kaydet = async () => {
    if (kilitli || !tek.al()) return;
    const { onaylayan: _o, onayTarih: _t, ...govde } = kayit as FormKaydi & { onayTarih?: string };
    const onay = karar === ONAY;
    mesgulYaz(true);
    hataYaz(null);
    try {
      await komut.kaydet('frm', { ...govde, onayNot: not, durum: onay ? 'Onaylandı' : 'Taslak' });
      await bitti({ ileti: `${ad}: ${onay ? 'Form onaylandı' : 'Form düzeltme için iade edildi'}` });
    } catch (e) {
      const m = hataIletisi(e, 'Form onaylanamadı.');
      if (eskiSurumHatasiMi(e)) await bitti({ ileti: `${ad}: ${m}`, ton: 'uyari' }); else hataYaz(m);
    } finally {
      tek.birak();
      mesgulYaz(false);
    }
  };

  return (
    <>
      <Pencere acik tur="yan" baslik={`Form onayı · ${ad}`} kapat={() => { if (!mesgul) cikis.kapat(); }} yaziSorusu={false}
        alt={(
          <>
            <Dugme simge="file" disabled={mesgul} onClick={forma.kapat}>Formu aç</Dugme>
            <Dugme tur="birincil" disabled={kilitli} yukleniyor={mesgul} onClick={() => { void kaydet(); }}>{veSiradaki(karar === ONAY ? 'Onayla' : 'İade et')}</Dugme>
          </>
        )}>
        <div className="tc-km1-panel">
          <SonIs yazildi={yazildi} />
          <BilgiListesi satirlar={[['Form', kayit.ad ?? null], ['Dolduran', kayit.dolduran ?? null], ['Tarih', kayit.tarih ? trd(kayit.tarih) : null], ['Parça', kayit.parcaNo ?? null], ['İş emri', kayit.emir ?? null]]} />
          <Secim etiket="Karar" value={karar} onChange={(o) => { kararYaz(o.target.value); }} secenekler={[ONAY, IADE].map((k) => ({ deger: k, baslik: k }))} />
          <CokSatir etiket="Not" rows={2} value={not} onChange={(o) => { notYaz(o.target.value); }} />
          <KayitHatasi ileti={hata} />
        </div>
      </Pencere>
      {cikis.soru}
      {forma.soru}
    </>
  );
}
