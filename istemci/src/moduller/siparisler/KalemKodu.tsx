import { useEffect, useRef, useState } from 'react';
import { AramaKutusu } from './AramaKutusu.tsx';
import { ayniKod, useKartAramasi } from './kart-aramasi.tsx';
import { KART_ONAY_IPUCU, type SecilenKart } from './MalzemeSecici.tsx';

// Kod karta bağlanmadan kayıt yapılmaz: kutuda yeni kod yazarken eski kart ya da kartsız kalem gitmesin.
export const KOD_BAGLANMADI = 'Kod karta bağlanmadı; listeden seçin ya da kodu silin.';
const ILETI = {
  yok: 'Bu kodda satılabilir kart yok; listeden seçin ya da kodu silin.',
  'birden-cok': 'Bu kodda birden çok kart var; listeden seçin.',
  hata: 'Kod kontrol edilemedi; Enter ile yeniden deneyin.',
} as const;

interface Ozellikler {
  etiket: string;
  kart: SecilenKart | null;
  // Yazılıp henüz karta çözülmemiş kod; null ise kutu seçili kartın kodunu gösterir.
  yazilan: string | null;
  yaz: (kod: string | null) => void;
  sec: (kart: SecilenKart, eski?: SecilenKart) => void;
  // Kutu boşaltılınca: teklifte kart bırakılır; verilmezse (sipariş) kart kalır ve kodu geri yazılır.
  birak?: () => void;
  // Enter: odak miktara geçer, kod arkada çözülür.
  ilerle: () => void;
  // Excel'den birden çok satır; true dönerse kutuya yazılmaz.
  cokluYapistir?: (metin: string) => boolean;
  yururluktekiniSec?: boolean;
  zorunlu?: boolean;
  // Ad kutusu onay bekleyen kartı zaten yazıyorsa false: uyarı aynı kalemde yinelenmez.
  onayNotu?: boolean;
  // Kartsız kalemin kayıtlı kodu (müşterinin parça kodu): kutu gösterir, üstüne yazılmadıkça kart aranmaz.
  kayitli?: string;
  // Arama bitti, kart yok. true: kod yazıldığı gibi kabul edilir, hata yazılmaz.
  bulunamadi?: (kod: string) => boolean;
  hata?: string;
}

// Malzeme kodu kutusu: yapıştırılan ya da yazılıp kutudan çıkılan kod tam eşleşirse kart kendiliğinden seçilir.
// Yarım kod kart seçmez (4606): eşleşme yoksa yazılan kalır, kutu bunu söyler ve form kaydı durdurur.
export function KalemKodu({ etiket, kart, yazilan, yaz, sec, birak, ilerle, cokluYapistir, yururluktekiniSec = false, zorunlu = false, kayitli = '', bulunamadi, onayNotu = true, hata }: Ozellikler) {
  const metin = yazilan ?? (kart === null ? kayitli : kart.kod ?? '');
  const arama = useKartAramasi({ metin, aranmaz: yazilan === null || ayniKod(kart?.kod, metin), kart, sec, yururluktekiniSec });
  const [sonuc, sonucYaz] = useState<{ kod: string; ileti: string } | null>(null);
  const sonYazilan = useRef(yazilan);
  sonYazilan.current = yazilan;
  const son = useRef(bulunamadi);
  son.current = bulunamadi;
  const cizili = useRef(true);
  useEffect(() => { cizili.current = true; return () => { cizili.current = false; }; }, []);

  const coz = (kod: string) => {
    if (kod.trim() === '') return;
    if (ayniKod(kart?.kod, kod)) { yaz(null); return; }
    // Yapıştırma ile kutudan çıkma aynı anda çözebilir; metin arada değiştiyse geç gelen cevap yok sayılır.
    const gecerli = () => cizili.current && sonYazilan.current?.trim() === kod.trim();
    void arama.koduSec(kod, gecerli)
      .then((s) => {
        if (s === 'yok' && kart === null && son.current?.(kod.trim()) === true) return;
        if (s === 'yok' || s === 'birden-cok') sonucYaz({ kod: kod.trim(), ileti: ILETI[s] });
      })
      .catch(() => { if (gecerli()) sonucYaz({ kod: kod.trim(), ileti: ILETI.hata }); });
  };
  // Yapıştırılan tablodan gelen kalem kodu yazılı doğar; kart arkada çözülür.
  useEffect(() => { if (yazilan !== null) coz(yazilan); }, []);
  const ileti = yazilan !== null && sonuc !== null && sonuc.kod === yazilan.trim() ? sonuc.ileti : hata;
  return (
    <>
      <AramaKutusu
        etiket={etiket}
        genis
        kodKutusu
        zorunlu={zorunlu}
        placeholder="Kod"
        metin={metin}
        yaz={(m) => { yaz(m); }}
        yapistirildi={(m) => { yaz(m); sonYazilan.current = m; coz(m); }}
        {...(cokluYapistir === undefined ? {} : { hamYapistir: cokluYapistir })}
        girildi={() => {
          // Bağlantı hatasından sonra aynı koda Enter yeniden dener.
          if (sonuc?.ileti === ILETI.hata && yazilan !== null) coz(yazilan); else ilerle();
        }}
        bayat={arama.bayat}
        cikildi={() => {
          if (yazilan === null) return;
          if (yazilan.trim() !== '') { coz(yazilan); return; }
          yaz(null);
          if (kart !== null || kayitli !== '') birak?.();
        }}
        secenekler={arama.secenekler}
        sec={arama.secimYap}
        {...(arama.durum === 'hata' ? { not: 'Kartlar alınamadı.' } : arama.durum === 'araniyor' ? { not: 'Aranıyor' } : arama.durum === 'yok' ? { not: 'CORE\'da satılabilir kart bulunamadı.' } : {})}
        yan={arama.logoBolumu}
        {...(ileti === undefined ? {} : { hata: ileti })}
        {...(onayNotu && kart?.onayBekliyor === true && yazilan === null ? { ipucu: KART_ONAY_IPUCU } : {})}
      />
      {arama.logoPenceresi}
    </>
  );
}
