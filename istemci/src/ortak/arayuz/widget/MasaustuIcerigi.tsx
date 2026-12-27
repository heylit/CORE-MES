import { useEffect, useState, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { MasaustuBaglami } from '../grafik/kucuk.tsx';
import { Simge } from '../Simge.tsx';
import { masaustuWidgetlari, seritWidgetlari, type Dizilim } from './dizilim.ts';
import { GizliKaynaklar, enYeni, useKaynakDurumlari, useKaynakVerileri, widgetDurumu } from './kaynak-verisi.tsx';
import { SeritOgesi, Tuslar, Widget, saatMetni } from './WidgetIcerik.tsx';

// Bu yükseklikte ızgaraya yer yoktur: pencere tek satır sayı olur.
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

// Masaüstü penceresinin içeriği: öteki programların üstünde, herkesin göreceği yerdedir. Tutar, firma ve kişi adı yazılmaz; neyin
// gizlendiği de sayılmaz, herkeste aynı sabit yazı durur.
export function MasaustuIcerigi({ pencere, dizilim }: { pencere: Window; dizilim: Dizilim }) {
  const tekSatir = useTekSatir(pencere);
  const veri = useKaynakVerileri();
  const durumlar = useKaynakDurumlari();
  const widgetlar = masaustuWidgetlari(dizilim.cizilen);
  const cizilen = tekSatir ? seritWidgetlari(widgetlar) : widgetlar;
  // Basılan sayfa ana pencerede açılır; o da öne gelir.
  const oneGetir = (o: MouseEvent) => { if ((o.target as Element).closest('a') !== null) window.focus(); };
  const saat = enYeni(durumlar);
  return (
    <MasaustuBaglami.Provider value>
      <div className="tc-wg-masa" data-tek-satir={tekSatir || undefined} onClick={oneGetir}>
        <GizliKaynaklar widgetlar={cizilen} bildir={veri.bildir} />
        {tekSatir ? (
          <>
            {cizilen.map((w) => <Link key={w.anahtar} className="tc-wg-masa-oge" to={w.yol}><SeritOgesi tanim={w} veri={veri} /></Link>)}
            {dizilim.tuslar.map((k) => <Link key={k.anahtar} className="tc-wg-arac" to={k.yol} aria-label={k.baslik} title={k.baslik}><Simge ad={k.simge} boyut="k" /></Link>)}
          </>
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
