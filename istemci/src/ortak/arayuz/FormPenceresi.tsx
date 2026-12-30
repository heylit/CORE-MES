import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useHataOdagi, type FormDurumu } from '../veri/form.ts';
import { useAyrilmaUyarisi } from '../rota/ayrilma-uyarisi.tsx';
import { Dugme } from './Dugme.tsx';
import { KayitHatasi } from './KayitHatasi.tsx';
import { OnayPenceresi } from './OnayPenceresi.tsx';
import { OzetliForm, eksikNotu, type FormOzetSatiri } from './OzetliForm.tsx';
import { Pencere } from './Pencere.tsx';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import './form-penceresi.css';

interface Ozellikler<D extends object> {
  acik: boolean;
  kapat: () => void;
  baslik: string;
  form: FormDurumu<D>;
  kaydetMetni?: string;
  // Kayıt başkasınca değişince (sürüm çakışması) gösterilen "Kaydı yenile" düğmesinin işi: ekran kaydı yeniden okur ve
  // `form.sifirla(yeni)` çağırır. Verilmezse düğme çizilmez, ileti kalır.
  yenile?: () => void;
  // Kaydın yalnız bir parçasını yazan form: çakışan değişiklik başka yerdeyse ileti yeniden kaydetmeyi söyler.
  yazilanDurur?: boolean;
  // Verilmezse form, pencere açıldığındaki değerleriyle karşılaştırılır.
  kirli?: boolean;
  // Verilirse form özetli düzende çizilir (5502): sonuç, eksikler ve kaydetme düğmesi alt çubuktadır; alanlar `FormKarti` içinde verilir.
  // `yanda`: özet geniş ekranda satırlarıyla yanda durur. `kisa`: az alanlı form telefonda ekranı kaplamaz.
  ozetli?: { simge: SimgeAdi; sonuc: string; satirlar: readonly FormOzetSatiri[]; yanda?: boolean; kisa?: boolean };
  children: ReactNode;
}

const ayni = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// Yan pencerede form: Kaydet ve Vazgeç altta, sunucu hatası üstte. Kaydedilmemiş değişiklik varken kapatma
// (Vazgeç, Esc, kapatma düğmesi, perde) önce sorar; gönderim sürerken pencere kapanmaz.
export function FormPenceresi<D extends object>({
  acik, kapat, baslik, form, kaydetMetni = 'Kaydet', yenile, yazilanDurur = false, kirli, ozetli, children,
}: Ozellikler<D>) {
  const kimlik = useId();
  const [acilis, acilisYaz] = useState<D | null>(null);
  const [soruyor, soruyorYaz] = useState(false);
  const [yenileme, yenilemeYaz] = useState(0);
  const formKok = useRef<HTMLFormElement>(null);
  useHataOdagi(form.hataNo, formKok);

  // Açılıştaki değer, pencere her açıldığında ve kayıt yenilenince yeniden alınır; ekran açmadan önce `form.sifirla(kayit)` çağırmış olabilir.
  useEffect(() => {
    if (acik) acilisYaz(form.degerler);
    else { acilisYaz(null); soruyorYaz(false); }
  // Yalnız açılış ve yenileme anı okunur; sonraki değişiklik kirliliği belirler.
  }, [acik, yenileme]);

  const degisti = kirli ?? (acilis !== null && !ayni(acilis, form.degerler));
  useAyrilmaUyarisi(baslik, acik && degisti);
  const kapatmayiIste = () => {
    if (form.gonderiliyor) return;
    if (degisti) soruyorYaz(true);
    else kapat();
  };

  const kayitHatasi = <KayitHatasi ileti={form.genelHata} yenile={form.eskiSurum && yenile ? () => { yenile(); yenilemeYaz((n) => n + 1); } : undefined} yazilanDurur={yazilanDurur} />;
  return (
    <>
      {ozetli !== undefined ? (
        <Pencere acik={acik} kapat={kapatmayiIste} baslik={baslik} tur={ozetli.kisa === true ? 'orta' : 'yan'} formlu simge={ozetli.simge} yaziSorusu={false}>
          <OzetliForm altta={ozetli.yanda !== true} ozet={{ baslik, sonuc: ozetli.sonuc, satirlar: ozetli.satirlar, ...eksikNotu(ozetli.satirlar, form.hataNo > 0) }}
            gonder={form.gonder} vazgec={kapatmayiIste} suruyor={form.gonderiliyor} hataNo={form.hataNo} kaydetAdi={kaydetMetni}>
            {kayitHatasi}
            {children}
          </OzetliForm>
        </Pencere>
      ) : <Pencere
        acik={acik} kapat={kapatmayiIste} baslik={baslik} tur="yan" yaziSorusu={false}
        alt={(
          <>
            <Dugme onClick={kapatmayiIste} disabled={form.gonderiliyor}>Vazgeç</Dugme>
            <Dugme tur="birincil" type="submit" form={kimlik} yukleniyor={form.gonderiliyor} tamam={form.kaydedildi}>{kaydetMetni}</Dugme>
          </>
        )}
      >
        {kayitHatasi}
        <form ref={formKok} id={kimlik} className="tc-fpencere-form" aria-label={baslik} noValidate onSubmit={form.gonder}>
          {children}
        </form>
      </Pencere>}
      <OnayPenceresi
        acik={acik && soruyor} baslik="Kaydedilmemiş değişiklikler" onayMetni="Kaydetmeden çık" tehlikeli
        onayla={() => { soruyorYaz(false); kapat(); }} vazgec={() => { soruyorYaz(false); }}
      >
        <p>Yaptığınız değişiklikler kaydedilmedi. Çıkarsanız silinir.</p>
      </OnayPenceresi>
    </>
  );
}
