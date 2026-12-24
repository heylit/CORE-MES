import { useState } from 'react';
import { AramaKutusu } from './AramaKutusu.tsx';
import { useKartAramasi } from './kart-aramasi.tsx';
import type { SecilenKart } from './MalzemeSecici.tsx';

interface Ozellikler {
  etiket: string;
  tanim: string;
  tanimYaz: (tanim: string) => void;
  sec: (kart: SecilenKart) => void;
  kart: SecilenKart | null;
  ilerle: () => void;
  hata?: string;
}

// 3400-1: kalem tanımına yazınca satılabilir kartlar listelenir; seçilen kart kaleme bağlanır. Seçilmezse yazılan tanımla
// kartsız kalem kalır (siparişe dönüşmeden kart seçilir). İki harften kısa metinde aranmaz. Ayrı seçim penceresi yoktur: kartlı
// kalemde kartın adından farklı yazılan metin de aranır; listeden seçilen kart eskisinin yerine geçer, seçilmezse kart kalır.
export function KalemTanimi({ etiket, tanim, tanimYaz, sec, kart, ilerle, hata }: Ozellikler) {
  const karta = kart !== null;
  // Kartı seçili kalemin formu açtığı tanım aranmaz: kart zaten seçilidir. Kart bırakılınca ya da tanım değişince aranır.
  const [acilisTanimi] = useState(() => (karta ? tanim.trim() : null));
  const arama = useKartAramasi({ metin: tanim, aranmaz: karta && (tanim.trim() === kart.ad || tanim.trim() === acilisTanimi), kart, sec, yururluktekiniSec: false });
  const not = arama.durum === 'hata' ? 'Kartlar alınamadı; yazdığınız tanımla devam edebilirsiniz.'
    : arama.durum === 'araniyor' ? 'Aranıyor'
      : arama.durum === 'bos' ? undefined
        : karta ? 'Seçmezseniz kart kalır, tanım yazdığınız gibi gider.' : 'Seçmezseniz yazdığınız tanımla kartsız kalem olur; siparişe dönüşmeden kart seçilir.';
  return (
    <>
      <AramaKutusu
        etiket={etiket}
        genis
        zorunlu={!karta}
        placeholder={karta ? 'Boşsa malzeme adı yazılır' : 'Ad ya da tanım yazın'}
        metin={tanim}
        yaz={tanimYaz}
        secenekler={arama.secenekler}
        sec={arama.secimYap}
        bayat={arama.bayat}
        girildi={ilerle}
        yan={arama.logoBolumu}
        {...(not === undefined ? {} : { not })}
        {...(hata === undefined ? {} : { hata })}
      />
      {arama.logoPenceresi}
    </>
  );
}
