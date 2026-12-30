import { useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { DurumKutusu } from '../../../ortak/arayuz/DurumKutusu.tsx';
import { Sekmeler } from '../../../ortak/arayuz/Sekmeler.tsx';
import type { MenuOgesi } from '../../../ortak/arayuz/Menu.tsx';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { useBakilacakIsVar } from '../../../ortak/arayuz/bakilacak-isler-yuvasi.tsx';
import { AletTurleri, OlcuAletleri } from '../../kalibrasyon/disari.ts';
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
import { UstEylemDugmeleri } from './UstEylem.tsx';
import './kalite-merkezi-yeni.css';

// Üretim olayından doğmayan, elle başlatılan işler (4877); ötekiler kendi görünümünün düğmesindedir. Yazma yetkisi olan görür.
const YENI_ISLER: readonly { anahtar: string; baslik: string; gorunum: KmGorunum; gecis?: KmGecis }[] = [
  { anahtar: 'ncr', baslik: 'Uygunsuzluk ya da müşteri şikâyeti bildir', gorunum: 'uygunsuzluklar', gecis: { ac: 'yeni' } },
  { anahtar: 'olcum', baslik: 'Emirsiz ölçüm', gorunum: 'muayeneler', gecis: { ac: 'yeni' } },
  { anahtar: 'lot', baslik: 'Lot kabul', gorunum: 'lot-kabul', gecis: { ac: 'yeni' } },
  { anahtar: 'resim', baslik: 'Resim ya da model yükle', gorunum: 'resimler' },
];

// Ctrl K komutu ve kayıt araması (1238, 1230 a) adresle gelir: `?ac=<kimlik>` kaydı açar, `?yeni=1` yeni kaydı açar. Ön değer yalnız
// "Yeni" listesinin (tur, kod) ve üretim emrindeki "Uygunsuzluk aç"ın (parcaNo, parcaAdi) verdiği alanlardır; kayıt
// ekranda onaylanır. Görünüm geçişi işleyince bu alanlar adresten düşer.
const ADRES_ON_ALANLARI = ['tur', 'kod', 'parcaNo', 'parcaAdi'] as const;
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
  // Liste yalnız sekmesinin durabileceği bölümde okunur; öteki bölümler stoka istek atmaz.
  const bakilacakBolumu = tanim !== undefined && bolumSekmeleri(tanim.anahtar, islem.var, true).some((s) => s.sekme === 'bakilacak');
  const bakilacak = useBakilacakIsVar(yetki.hazir && yetki.oku && bakilacakBolumu);

  const git = (g: KmGorunum, gecis?: KmGecis) => { void gitAdres(gorunumYolu(g), { state: gecis ?? null }); };
  const gecis = useMemo(() => (konum.state as KmGecis | null) ?? adrestenGecis(konum.search), [konum.state, konum.search]);
  const gecisTamam = () => { void gitAdres({ pathname: konum.pathname, search: gecissizSorgu(konum.search) }, { replace: true, state: null }); };

  const yeniYer = tanim ? undefined : eskiAdresinYeri(gorunum, konum.search, islem.var);
  if (yeniYer !== undefined) return yetki.hazir ? <Navigate to={yeniYer} replace /> : <DurumKutusu durum="yukleniyor" />;
  if (!tanim) return <DurumKutusu durum="bos" mesaj="Böyle bir görünüm yok." />;
  if (!yetki.hazir || yukleniyor) return <DurumKutusu durum="yukleniyor" />;
  if (!yetki.oku) return <DurumKutusu durum="bos" mesaj="Kalite Merkezi'ni görme yetkiniz yok." />;
  if (hata || !veri) return <DurumKutusu durum="hata" mesaj={hataIletisi(hata, 'Kalite kayıtları alınamadı.')} />;
  const yer = tasinanYer(tanim.anahtar, gecis, islem.var);
  // Yeni alet formunun adresi (`?yeni=1`) geçiş olarak da okunur; gidilecek yer zaten burasıysa yönlenmez.
  if (yer !== null && yer !== `${konum.pathname}${konum.search}`) return <Navigate to={yer} replace />;

  const yeniIsler: MenuOgesi[] = YENI_ISLER.map((i) => ({
    anahtar: i.anahtar, baslik: i.baslik, sec: () => { git(i.gorunum, i.gecis); },
  }));
  const Ekran = tanim.ekran;
  const atolyeDegistir = () => {
    tercihYaz({ shop: !atolye });
    atolyeYaz(!atolye);
  };

  // Resim ve modeller (3907): çizim sayfayı kaplar; sekmeler, Büyük yazı ve Yeni görünümün kendi araç şeridindedir, ayrı satır çizilmez.
  const acilan = bolumSekmeleri(tanim.anahtar, islem.var, bakilacak.isVar);
  const sekmeler = acilan.length > 1
    ? <Sekmeler etiket="Bölümün sayfaları" secili={tanim.anahtar} sec={(g) => { git(g); }} sekmeler={acilan} />
    : null;
  const ustEylem = tanim.kendiUstu ? { atolyeDegistir, yeni: yetki.yaz ? yeniIsler : null, sekmeler } : undefined;

  const yeni = yetki.yaz && !tanim.yenisiKendinde ? yeniIsler : null;

  return (
    <div className={`tc-km${atolye ? ' tc-km-atolye' : ''}${tanim.kendiUstu ? ' tc-km-kendi-ustu' : ''}`}>
      {!tanim.kendiUstu && (sekmeler !== null || yeni !== null || !tanim.menusuListede) && (
        <div className="tc-km-ust">
          {sekmeler}
          <div className="tc-km-ust-eylem">
            <UstEylemDugmeleri atolye={atolye} atolyeDegistir={tanim.menusuListede ? null : atolyeDegistir} yeni={yeni} />
          </div>
        </div>
      )}
      {bakilacak.alinamadi && tanim.sekme !== 'bakilacak' && <DurumKutusu durum="hata" mesaj="Bakılacak işler listesi alınamadı." />}
      <div className="tc-km-govde">
        <KmMenusuSaglayici veri={veri} yetki={yetki} atolye={atolye} atolyeDegistir={atolyeDegistir}>
          <Ekran key={tanim.anahtar} veri={veri} yetki={yetki} gecis={gecis} gecisTamam={gecisTamam} git={git} atolye={atolye} ustEylem={ustEylem} />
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
          etiket="Bölümün sayfaları" secili={secili} sekmeler={bolumSekmeleri(secili, islem.var, false)}
          sec={(g) => { void gitAdres(gorunumYolu(g)); }}
        />
      </div>
      <div className="tc-km-govde">{secili === 'cihazlar' ? <OlcuAletleri /> : <AletTurleri />}</div>
    </div>
  );
}

// Kalite Merkezi ekranı (199 b, 582): sayfayı gören herkes açar. Beş bölüm kabuğun ikinci menü şeridindedir; ekran açık bölümün
// sayfalarını sekme olarak çizer (4877). Teknik resim Üretim Hazırlık'la aynı çizim ortamında açılır (2032 a).
export function KaliteMerkeziYeni() {
  const islem = useYetki();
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
