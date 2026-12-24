import { useState } from 'react';
import { AramaKutusu } from './AramaKutusu.tsx';
import { useKartAramasi } from './kart-aramasi.tsx';
import { KART_ONAY_IPUCU, type SecilenKart } from './MalzemeSecici.tsx';

interface Ozellikler {
  etiket: string;
  deger: SecilenKart | null;
  // `eski`: kullanıcının seçtiği, yürürlükte olmayan revizyon; seçim ailenin yürürlükteki kartına yönlendiyse dolu (3438 a).
  degistir: (kart: SecilenKart, eski?: SecilenKart) => void;
  ilerle: () => void;
  hata?: string;
}

// Sipariş kaleminin kartı adıyla da aranır; kodu yanındaki kutudadır (KalemKodu). Sipariş kalemi kartsız olamaz ve buraya yazılan
// metin kaydedilmez: kart, listeden yenisi seçilene kadar kalır, kutudan çıkınca seçili kartın adı geri yazılır.
export function KartArama({ etiket, deger, degistir, ilerle, hata }: Ozellikler) {
  const [yazilan, yazilanYaz] = useState<string | null>(null);
  const metin = yazilan ?? deger?.ad ?? '';
  const arama = useKartAramasi({ metin, aranmaz: yazilan === null || yazilan === deger?.ad, kart: deger, sec: (k, eski) => { yazilanYaz(null); degistir(k, eski); }, yururluktekiniSec: true });
  const ipucu = deger !== null
    ? (yazilan === null ? (deger.onayBekliyor === true ? KART_ONAY_IPUCU : undefined) : `Seçmezseniz ${deger.ad} kalır.`)
    : metin.trim() !== '' ? 'Listeden seçin; yazılan metin kaydedilmez.' : undefined;
  return (
    <>
      <AramaKutusu
        etiket={etiket}
        genis
        placeholder="Ad yazın, listeden seçin"
        metin={metin}
        yaz={yazilanYaz}
        bayat={arama.bayat}
        girildi={ilerle}
        cikildi={() => { if (deger !== null) yazilanYaz(null); }}
        secenekler={arama.secenekler}
        sec={arama.secimYap}
        {...(arama.durum === 'hata' ? { not: 'Kartlar alınamadı.' } : arama.durum === 'araniyor' ? { not: 'Aranıyor' } : arama.durum === 'yok' ? { not: 'CORE\'da satılabilir kart bulunamadı.' } : {})}
        yan={arama.logoBolumu}
        {...(hata === undefined ? {} : { hata })}
        {...(ipucu === undefined ? {} : { ipucu })}
      />
      {arama.logoPenceresi}
    </>
  );
}
