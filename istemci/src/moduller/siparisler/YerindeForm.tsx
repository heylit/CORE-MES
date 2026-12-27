import { useRef, useState, type ReactNode } from 'react';
import { Dugme, OnayPenceresi } from '../../ortak/arayuz/index.ts';
import { useAyrilmaUyarisi } from '../../ortak/rota/ayrilma-uyarisi.tsx';
import { useHataOdagi, type FormDurumu } from '../../ortak/veri/form.ts';

interface Ozellikler<D extends object> {
  // Formun ekran okuyucu adı (kartın başlığıyla aynı).
  baslik: string;
  form: FormDurumu<D>;
  vazgec: () => void;
  kaydetMetni?: string;
  // Kaydetin yanındaki ek düğmeler (ör. GO/NO-GO'da "Kararı ver"); ek birincil düğme taşıyorsa kaydet ikincil çizilir.
  ek?: ReactNode;
  kaydetIkincil?: boolean;
  // 4001-8 a: geçmiş aşamayı düzenlerken formun üstündeki uyarı.
  uyari?: string | null;
  // Kaydı bu arada başkası değiştirdiyse "Kaydı yenile"nin işi: form güncel kayıtla yeniden açılır.
  yenile?: (() => void) | undefined;
  children: ReactNode;
}

const ayni = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// 4001-1 a: RFQ kartları pencere açmadan yerinde düzenlenir. Kart forma döner; Kaydet ve Vazgeç kartın altındadır ve uzun formda ekranın altına yapışır. Kaydedilmemiş
// değişiklikle vazgeçmek önce sorar; gönderim sürerken vazgeçilmez. Sunucu hatası formun üstünde, alan hataları alanda görünür.
export function YerindeForm<D extends object>({ baslik, form, vazgec, kaydetMetni = 'Kaydet', ek, kaydetIkincil = false, uyari = null, yenile, children }: Ozellikler<D>) {
  const kok = useRef<HTMLFormElement>(null);
  const [acilis] = useState(() => form.degerler);
  const [soruyor, soruyorYaz] = useState(false);
  useHataOdagi(form.hataNo, kok);
  const degisti = !ayni(acilis, form.degerler);
  useAyrilmaUyarisi(baslik, degisti);
  const vazgecIste = () => {
    if (form.gonderiliyor) return;
    if (!degisti) vazgec();
    else soruyorYaz(true);
  };
  return (
    <>
    <form ref={kok} className="tc-sp-yerinde" aria-label={baslik} noValidate onSubmit={form.gonder}>
      {uyari !== null && <p className="tc-sp-bildirim" role="status">{uyari}</p>}
      {form.genelHata !== null && (
        <div className="tc-sp-yerinde-hata" role="alert">
          <p>{form.genelHata}</p>
          {form.eskiSurum && yenile && <Dugme simge="rotate" onClick={yenile}>Kaydı yenile</Dugme>}
        </div>
      )}
      {children}
      <div className="tc-sp-yerinde-alt">
        <Dugme onClick={vazgecIste} disabled={form.gonderiliyor}>Vazgeç</Dugme>
        <Dugme {...(kaydetIkincil ? {} : { tur: 'birincil' as const })} type="submit" simge="check" yukleniyor={form.gonderiliyor}>{kaydetMetni}</Dugme>
        {ek}
      </div>
    </form>
    <OnayPenceresi
        acik={soruyor} baslik="Kaydedilmemiş değişiklikler" onayMetni="Kaydetmeden çık" tehlikeli
        onayla={() => { soruyorYaz(false); vazgec(); }} vazgec={() => { soruyorYaz(false); }}
      >
        <p>Yaptığınız değişiklikler kaydedilmedi. Çıkarsanız silinir.</p>
    </OnayPenceresi>
    </>
  );
}
