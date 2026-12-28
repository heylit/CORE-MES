import { useEffect, useState, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { MasaustuBaglami } from '../grafik/kucuk.tsx';
import { Simge } from '../Simge.tsx';
import { masaustuWidgetlari, seritWidgetlari, type Dizilim } from './dizilim.ts';
import { GizliKaynaklar, enEski, enYeni, useKaynakDurumlari, useKaynakVerileri, widgetDurumu } from './kaynak-verisi.tsx';
import { SeritOgesi, Tuslar, Widget, saatMetni } from './WidgetIcerik.tsx';
import { ESKI_MS } from './yenileme.ts';

// Bu yükseklikte ızgaraya yer yoktur: pencere tek satır sayı olur. Tuşlar çizilmez; adsız simge hangi işi açtığını söylemez.
const TEK_SATIR_BOYU = 130;

function useTekSatir(pencere: Window): boolean {
  const [tek, tekYaz] = useState(pencere.innerHeight <= TEK_SATIR_BOYU);
  useEffect(() => {
    const olc = () => { tekYaz(pencere.innerHeight <= TEK_SATIR_BOYU); };
    olc();
    pencere.addEventListener('resize', olc);
    return () => { pencere.removeEventListener('resize', olc); };
  }, [pencere]);
  return tek;
}

// Yenileme durunca yeni veri gelmez, ekran da kendiliğinden çizilmez: eskidiği saate bakarak anlaşılır.
const SAATE_BAKMA_MS = 30_000;
function useSimdi(pencere: Window): number {
  const [simdi, simdiYaz] = useState(Date.now);
  useEffect(() => {
    const zaman = pencere.setInterval(() => { simdiYaz(Date.now()); }, SAATE_BAKMA_MS);
    return () => { pencere.clearInterval(zaman); };
  }, [pencere]);
  return simdi;
}

// Masaüstü penceresinin içeriği: öteki programların üstünde, herkesin göreceği yerdedir. Tutar, firma ve kişi adı yazılmaz; neyin
// gizlendiği de sayılmaz, herkeste aynı sabit yazı durur.
export function MasaustuIcerigi({ pencere, dizilim }: { pencere: Window; dizilim: Dizilim }) {
  const tekSatir = useTekSatir(pencere);
  const veri = useKaynakVerileri();
  const durumlar = useKaynakDurumlari();
  const simdi = useSimdi(pencere);
  const widgetlar = masaustuWidgetlari(dizilim.cizilen);
  const cizilen = tekSatir ? seritWidgetlari(widgetlar) : widgetlar;
  // Basılan sayfa ana pencerede açılır; o da öne gelir.
  const oneGetir = (o: MouseEvent) => { if ((o.target as Element).closest('a') !== null) window.focus(); };
  const saat = enYeni(durumlar);
  const eski = enEski(cizilen, durumlar);
  const eskidi = eski > 0 && simdi - eski >= ESKI_MS;
  // Tek satırda sayılara yer kalsın diye yalnız saat görünür.
  const eskiYazisi = `Son yenileme ${saatMetni(eski)}. Yenilemek için basın.`;
  return (
    <MasaustuBaglami.Provider value>
      <div className="tc-wg-masa" data-tek-satir={tekSatir || undefined} onClick={oneGetir}>
        <GizliKaynaklar widgetlar={cizilen} bildir={veri.bildir} />
        {eskidi && (
          <p className="tc-wg-masa-eski" role="status" title={tekSatir ? eskiYazisi : undefined}>
            <Simge ad="alert" boyut="k" />{tekSatir ? <><span aria-hidden="true">{saatMetni(eski)}</span><span className="tc-wg-okunur">{eskiYazisi}</span></> : <span>{eskiYazisi}</span>}
          </p>
        )}
        {tekSatir ? (
          cizilen.map((w) => <Link key={w.anahtar} className="tc-wg-masa-oge" to={w.yol}><SeritOgesi tanim={w} veri={veri} /></Link>)
        ) : (
          <>
            <Tuslar tuslar={dizilim.tuslar} veriler={veri.veriler} />
            <div className="tc-wg-izgara">
              {cizilen.map((w) => <Widget key={w.anahtar} tanim={w} genis={dizilim.genisler.has(w.anahtar)} veri={veri} durum={widgetDurumu(w, durumlar)} />)}
            </div>
            <p className="tc-wg-masa-alt"><span>Bazı işler yalnız programda görünür.</span>{saat > 0 && <span className="mono" title="Son yenileme">{saatMetni(saat)}</span>}</p>
          </>
        )}
      </div>
    </MasaustuBaglami.Provider>
  );
}
