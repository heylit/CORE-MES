import { useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { DurumKutusu } from '../../../ortak/arayuz/DurumKutusu.tsx';
import { Dugme } from '../../../ortak/arayuz/Dugme.tsx';
import { Sekmeler } from '../../../ortak/arayuz/Sekmeler.tsx';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { AletTurleri, OlcuAletleri } from '../../kalibrasyon/disari.ts';
import { taslakYaz } from './AdimliForm.tsx';
import { bolumSekmeleri, gorunumTanimi, gorunumYolu, OLCU_ALETLERI_YOLU, type KmGecis, type KmGorunum } from './sekmeler.ts';
import { YENI_KAYIT } from './tipler.ts';
import { KaliteMerkeziCizimOrtami } from './cizim-ortami.tsx';
import { TerimIsaretleri } from './TerimIsaretleri.tsx';
import { OnizlemeSaglayici } from './Onizleme.tsx';
import { kmTercihi, tercihYaz, useKmVerisi } from './veri.ts';
import { useKmYetkisi } from './yetki.ts';
import { eskiAdresinYeri, tasinanYer } from './tasinan.ts';
import { MenuSayilari } from './bugun/bekleyenler.ts';
import { KmMenusuSaglayici } from './KmMenusu.tsx';
import './kalite-merkezi-yeni.css';

// Ctrl K komutu ve kayıt araması (1238, 1230 a) adresle gelir: `?ac=<kimlik>` kaydı açar, `?yeni=1` yeni kaydı açar. Ön değer yalnız
// "Yeni" listesinin (tur, muayeneTuru, kod) ve üretim emrindeki "Uygunsuzluk aç"ın (parcaNo, parcaAdi) verdiği alanlardır; kayıt
// ekranda onaylanır. Görünüm geçişi işleyince bu alanlar adresten düşer.
const ADRES_ON_ALANLARI = ['tur', 'muayeneTuru', 'kod', 'parcaNo', 'parcaAdi'] as const;
export function adrestenGecis(sorgu: string): KmGecis | null {
  const a = new URLSearchParams(sorgu);
  const ac = a.get('ac');
  if (ac) return { ac };
  if (a.get('yeni') !== '1') return null;
  const on = Object.fromEntries(ADRES_ON_ALANLARI.flatMap((k) => { const d = a.get(k); return d ? [[k, d]] : []; }));
  return Object.keys(on).length > 0 ? { ac: YENI_KAYIT, on } : { ac: YENI_KAYIT };
}

// Geçiş işlenince adresten yalnız onun alanları düşer; listenin süzgeci ve araması kalır.
export function gecissizSorgu(sorgu: string): string {
  const a = new URLSearchParams(sorgu);
  for (const k of ['ac', 'yeni', ...ADRES_ON_ALANLARI]) a.delete(k);
  return a.toString();
}

function Icerik() {
  const { gorunum } = useParams<{ gorunum?: string }>();
  const konum = useLocation();
  const gitAdres = useNavigate();
  const { veri, hata, yukleniyor } = useKmVerisi();
  const yetki = useKmYetkisi();
  const islem = useYetki();
  const [atolye, atolyeYaz] = useState(() => kmTercihi().shop === true);
  const tanim = gorunumTanimi(gorunum);

  const git = (g: KmGorunum, gecis?: KmGecis) => { void gitAdres(gorunumYolu(g), { state: gecis ?? null }); };
  const gecis = useMemo(() => (konum.state as KmGecis | null) ?? adrestenGecis(konum.search), [konum.state, konum.search]);
  const gecisTamam = () => { void gitAdres({ pathname: konum.pathname, search: gecissizSorgu(konum.search) }, { replace: true, state: null }); };

  if (!tanim) return yetki.hazir ? <Navigate to={eskiAdresinYeri(gorunum ?? '', konum.search, islem.var)} replace /> : <DurumKutusu durum="yukleniyor" />;
  if (!yetki.hazir || yukleniyor) return <DurumKutusu durum="yukleniyor" />;
  if (!yetki.oku) return <DurumKutusu durum="bos" mesaj="Kalite Merkezi'ni görme yetkiniz yok." />;
  if (hata || !veri) return <DurumKutusu durum="hata" mesaj={hataIletisi(hata, 'Kalite kayıtları alınamadı.')} />;
  const yer = tasinanYer(tanim.anahtar, gecis, islem.var);
  // Yeni alet formunun adresi (`?yeni=1`) geçiş olarak da okunur; gidilecek yer zaten burasıysa yönlenmez.
  if (yer !== null && yer !== `${konum.pathname}${konum.search}`) return <Navigate to={yer} replace />;

  const Ekran = tanim.ekran;
  const atolyeDegistir = () => {
    tercihYaz({ shop: !atolye });
    atolyeYaz(!atolye);
  };

  const sekmeler = bolumSekmeleri(tanim.anahtar, islem.var);
  // Çizim sayfayı kaplar (3907); Büyük yazı orada stüdyonun, listelerde listenin menüsündedir.
  const ustSatir = !tanim.kendiUstu && (sekmeler.length > 1 || !tanim.menusuListede);

  return (
    <div className={`tc-km${atolye ? ' tc-km-atolye' : ''}${tanim.kendiUstu ? ' tc-km-kendi-ustu' : ''}`}>
      {ustSatir && (
        <div className="tc-km-ust">
          {sekmeler.length > 1 && <Sekmeler etiket="Bölümün sayfaları" secili={tanim.anahtar} sec={(g) => { git(g); }} sekmeler={sekmeler} />}
          {!tanim.menusuListede && (
            <div className="tc-km-ust-eylem"><Dugme tur="ikincil" simge={atolye ? 'check' : undefined} aria-pressed={atolye} onClick={atolyeDegistir}>Büyük yazı</Dugme></div>
          )}
        </div>
      )}
      <div className="tc-km-govde">
        <KmMenusuSaglayici veri={veri} yetki={yetki} atolye={atolye} atolyeDegistir={atolyeDegistir}>
          <Ekran key={tanim.anahtar} veri={veri} yetki={yetki} gecis={gecis} gecisTamam={gecisTamam} git={git} atolye={atolye} {...(tanim.kendiUstu ? { atolyeDegistir } : {})} />
        </KmMenusuSaglayici>
      </div>
      <MenuSayilari veri={veri} yetki={yetki} />
      <TerimIsaretleri kapali={veri.ayarlar.terimKapali === true} />
    </div>
  );
}

// Sayfayı yalnız ölçü aletleriyle açan kişi (5679; sayfanın `veya` işlemi): kalite kayıtlarını okuyamaz, yalnız bu bölüm çizilir ve kalite
// uçları sorulmaz.
function YalnizOlcuAletleri() {
  const { gorunum } = useParams<{ gorunum?: string }>();
  const gitAdres = useNavigate();
  const islem = useYetki();
  const secili = gorunum === 'alet-turleri' ? 'alet-turleri' : 'cihazlar';
  if (gorunum !== secili) return <Navigate to={OLCU_ALETLERI_YOLU} replace />;
  return (
    <div className="tc-km">
      <div className="tc-km-ust">
        <Sekmeler
          etiket="Bölümün sayfaları" secili={secili} sekmeler={bolumSekmeleri(secili, islem.var)}
          sec={(g) => { void gitAdres(gorunumYolu(g)); }}
        />
      </div>
      <div className="tc-km-govde">{secili === 'cihazlar' ? <OlcuAletleri /> : <AletTurleri />}</div>
    </div>
  );
}

// Kalite Merkezi ekranı (199 b, 582): sayfayı gören herkes açar. Sayfalar kabuğun ikinci menü şeridindedir (5365). Teknik resim Üretim Hazırlık'la aynı çizim ortamında açılır (2032 a).
export function KaliteMerkeziYeni() {
  const islem = useYetki();
  // Kalkan lot formunun yarım kalmış taslağı artık sorulmaz.
  useEffect(() => { taslakYaz('lot', null); }, []);
  if (!islem.hazir) return <DurumKutusu durum="yukleniyor" />;
  if (islem.var('sayfa.kalibrasyon') && !(islem.var('sayfa.kalite-merkezi') && islem.var('kalite-merkezi.oku'))) return <YalnizOlcuAletleri />;
  return (
    <OnizlemeSaglayici>
      <KaliteMerkeziCizimOrtami>
        <Icerik />
      </KaliteMerkeziCizimOrtami>
    </OnizlemeSaglayici>
  );
}
