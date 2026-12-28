import { Suspense, useContext, useMemo, type ComponentType, type ReactNode } from 'react';
import { UNSAFE_NavigationContext, createPath, parsePath, type To } from 'react-router-dom';
import { DurumKutusu } from '../../ortak/arayuz/index.ts';
import type { AyarEkrani } from '../../ortak/rota/ayar-ekranlari.ts';
import { YaziKutusu } from './AyarSatiri.tsx';
import { BaglantiHazirligi } from './BaglantiHazirligi.tsx';
import { PostaHesaplari } from './BelgeEpostasi.tsx';
import { EskiKayitlar } from './EskiKayitlar.tsx';
import { FirmaKodlari } from './FirmaKodlari.tsx';
import { GorunumAyarlari } from './GorunumAyarlari.tsx';
import { Guncelleme } from './Guncelleme.tsx';
import { KurumLogosu, SurumBilgisi } from './KurumAyarlari.tsx';
import { MesaiDisiKarti } from './MesaiDisiKarti.tsx';
import { NumaraKurallari } from './NumaraKurallari.tsx';
import { OrtakCihazlar } from './OrtakCihazlar.tsx';
import { PanelKorumasi } from './PanelKorumasi.tsx';
import { SayfaAyarlari } from './SayfaAyarlari.tsx';
import { SayfaYetkileri } from './SayfaYetkileri.tsx';
import type { AyarKaydi } from './useAyarKaydi.tsx';
import { VeriTemizleme } from './VeriTemizleme.tsx';
import { Yedekler } from './Yedekler.tsx';
import { Yetkiler } from './Yetkiler.tsx';
import { KALITE_ALANLARI, KALITE_FORMLARI, secimSorgusu, type Konu, type PanelAdi } from './yerlesim.ts';

function NumaraPaneli() {
  return (
    <>
      <p className="tc-ayar-aciklama">
        Firma kodu ({'{FIRMA}'}) Firma kodları konusunda tanımlanır; kalıpta varsa her firmanın sırası ayrıdır, firma kodu boş kayıt
        varsayılan kodu alır, {'{FIRMA}'} boş kalırsa yanındaki tire de düşer. Kalıbı değiştirmek yalnız yeni kayıtları etkiler.
      </p>
      <NumaraKurallari />
    </>
  );
}

// Beş formun aynı beş alanı tek tabloda; her kutu kendi ayarını yazar.
function KaliteBasliklari({ kayit }: { kayit: AyarKaydi }) {
  return (
    <div className="tc-ayd-kap">
      <div className="tc-ayd-tablo" role="table" aria-label="Formların doküman numaraları">
        <div role="row" className="tc-ayd-tablo-satir tc-ayd-tablo-ust">
          <span role="columnheader">Form</span>{KALITE_ALANLARI.map(([alan, ad]) => <span key={alan} role="columnheader">{ad}</span>)}
        </div>
        {KALITE_FORMLARI.map(([form, ad]) => (
          <div role="row" className="tc-ayd-tablo-satir" key={form}>
            <b role="rowheader">{ad}</b>
            {KALITE_ALANLARI.map(([alan, alanAdi]) => {
              const ayar = kayit.ayarlar.get(`kalite-merkezi.${form}-${alan}`);
              return (
                <div role="cell" key={alan} data-alan={alanAdi} data-ayar={ayar?.anahtar}>
                  {ayar?.tur === 'metin' && <YaziKutusu ayar={ayar} kayit={kayit} />}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

const PANELLER: Readonly<Record<Exclude<PanelAdi, 'kalite-basliklari'>, ComponentType>> = {
  'logo-resmi': KurumLogosu, gorunum: GorunumAyarlari, sayfalar: SayfaAyarlari, numaralar: NumaraPaneli,
  // Konuyu yalnız ayar yazarı görür.
  'firma-kodlari': () => <FirmaKodlari yazar />,
  hazirlik: BaglantiHazirligi, 'posta-hesaplari': PostaHesaplari, 'rol-yetkileri': Yetkiler, 'kisi-yetkileri': SayfaYetkileri, cihazlar: OrtakCihazlar, mesai: MesaiDisiKarti,
  guncelleme: Guncelleme, yedekler: Yedekler, temizlik: VeriTemizleme, 'eski-kayitlar': EskiKayitlar, surum: SurumBilgisi,
};

// Panelin kendi adres yazımı bir gidiş değildir: sayfa konuya yeniden kaymaz.
export const panelYazdiMi = (durum: unknown): boolean => typeof durum === 'object' && durum !== null && 'ayarPaneli' in durum;
const isaretle = (durum: unknown): object => ({ ...(typeof durum === 'object' ? durum : null), ayarPaneli: true });

// Modülün ayar ekranı kendi sekmesini ya da süzgecini adrese yazar; bazısı sorguyu baştan kurar (Satın Alma). Bölüm ve konu o yazmada
// adreste kalsın ki sayfa yerinde dursun, yenileme ve geri tuşu aynı yere dönsün.
function PanelGezinmesi({ bolum, konu, children }: { bolum: string; konu: string; children: ReactNode }) {
  const ust = useContext(UNSAFE_NavigationContext);
  const deger = useMemo(() => {
    const yerinde = (hedef: To): To => {
      const h = typeof hedef === 'string' ? parsePath(hedef) : hedef;
      if (h.pathname !== undefined && h.pathname !== window.location.pathname) return hedef;
      const sorgu = new URLSearchParams(h.search);
      if (sorgu.has('bolum')) return hedef;
      sorgu.delete('ayar');
      for (const [ad, d] of Object.entries(secimSorgusu({ bolum, konu }))) sorgu.set(ad, d);
      return createPath({ pathname: window.location.pathname, search: `?${sorgu.toString()}`, hash: h.hash });
    };
    const navigator = Object.create(ust.navigator) as typeof ust.navigator;
    navigator.push = (hedef, durum, secenek) => { ust.navigator.push(yerinde(hedef), isaretle(durum), secenek); };
    navigator.replace = (hedef, durum, secenek) => { ust.navigator.replace(yerinde(hedef), isaretle(durum), secenek); };
    return { ...ust, navigator };
  }, [ust, bolum, konu]);
  return <UNSAFE_NavigationContext.Provider value={deger}>{children}</UNSAFE_NavigationContext.Provider>;
}

// Modülün ayar ekranı burada da, kendi sayfasında da aynı bileşendir; değer kopyalanmaz, uçlar ve yazma yetkisi modülündür.
export function KonuPaneli({ bolum, konu, kayit, ekranlar }: { bolum: string; konu: Konu; kayit: AyarKaydi; ekranlar: readonly AyarEkrani[] }) {
  if (konu.panel === 'kalite-basliklari') return <KaliteBasliklari kayit={kayit} />;
  const Panel = konu.panel !== undefined ? PANELLER[konu.panel] : ekranlar.find((e) => e.anahtar === konu.ekran)?.ekran;
  if (Panel === undefined) return null;
  return (
    <PanelKorumasi ad={konu.ad} ekran={konu.ekran}>
      <PanelGezinmesi bolum={bolum} konu={konu.anahtar}>
        <Suspense fallback={<DurumKutusu durum="yukleniyor" />}><Panel /></Suspense>
      </PanelGezinmesi>
    </PanelKorumasi>
  );
}
