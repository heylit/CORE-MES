import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { DurumKutusu } from '../../../ortak/arayuz/DurumKutusu.tsx';
import type { MenuOgesi } from '../../../ortak/arayuz/Menu.tsx';
import { useGenisEkran } from '../../../ortak/arayuz/telefon.ts';
import { useBildirim } from '../../../ortak/arayuz/Bildirim.tsx';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { gorunumTanimi, gorunumYolu, STUDYO_YOLU, type KmGecis, type KmGorunum } from './sekmeler.ts';
import { YENI_KAYIT } from './tipler.ts';
import { ArsivGorunumuSaglayici } from './ArsivGorunumu.tsx';
import { KaliteMerkeziCizimOrtami } from './cizim-ortami.tsx';
import { TerimIsaretleri } from './TerimIsaretleri.tsx';
import { OnizlemeSaglayici } from './Onizleme.tsx';
import { kmTercihi, tercihYaz, useKmVerisi } from './veri.ts';
import { useKmYetkisi } from './yetki.ts';
import { UstEylemDugmeleri } from './UstEylem.tsx';
import './kalite-merkezi-yeni.css';

// Uygulamanın "Yeni" hızlı kayıt sayfası (NEW_ACTS): yazma yetkisi olana tek düğme ve açılır liste.
const YENI_ISLER: readonly { anahtar: string; baslik: string; gorunum: KmGorunum; gecis?: KmGecis; eski?: string }[] = [
  { anahtar: 'giris', baslik: 'Giriş muayenesi', gorunum: 'muayeneler', gecis: { ac: 'yeni', on: { tur: 'Giriş' } } },
  { anahtar: 'lot', baslik: 'Lot kabul (AQL)', gorunum: 'lot-kabul', gecis: { ac: 'yeni' } },
  { anahtar: 'fai', baslik: 'İlk parça (FAI)', gorunum: 'muayeneler', gecis: { ac: 'yeni', on: { tur: 'FAI' } } },
  { anahtar: 'final', baslik: 'Proses / final muayene', gorunum: 'muayeneler', gecis: { ac: 'yeni', on: { tur: 'Final' } } },
  { anahtar: 'ncr', baslik: 'Uygunsuzluk (NCR)', gorunum: 'uygunsuzluklar', gecis: { ac: 'yeni' } },
  { anahtar: 'dof', baslik: 'DÖF / 8D', gorunum: 'dof', gecis: { ac: 'yeni' } },
  { anahtar: 'kf08', baslik: 'FOD kontrol listesi', gorunum: 'formlar', gecis: { ac: 'yeni', on: { kod: 'KF-08' } } },
  { anahtar: 'kf16', baslik: 'Proses denetimi', gorunum: 'formlar', gecis: { ac: 'yeni', on: { kod: 'KF-16' } } },
  { anahtar: 'kf19', baslik: 'Ürün durum etiketi', gorunum: 'formlar', gecis: { ac: 'yeni', on: { kod: 'KF-19' } } },
  { anahtar: 'aql', baslik: 'AQL planı belirle', gorunum: 'lot-kabul', gecis: { ac: 'plan' } },
  { anahtar: 'balon', baslik: 'Teknik resim balonla', gorunum: 'resimler', eski: STUDYO_YOLU },
  { anahtar: 'kal', baslik: 'Kalibrasyon kaydı', gorunum: 'cihazlar' },
  { anahtar: 'formlar', baslik: 'Diğer formlar', gorunum: 'formlar' },
];

// Ctrl K komutu ve kayıt araması (1238, 1230 a) adresle gelir: `?ac=<kimlik>` kaydı açar, `?yeni=1` yeni kaydı açar. Ön değer yalnız
// "Yeni" listesinin verdiği alanlardır (tur, kod); kayıt ekranda onaylanır. Görünüm geçişi işleyince adres sorgusuz kalır.
const ADRES_ON_ALANLARI = ['tur', 'kod'] as const;
export function adrestenGecis(sorgu: string): KmGecis | null {
  const a = new URLSearchParams(sorgu);
  const ac = a.get('ac');
  if (ac) return { ac };
  if (a.get('yeni') !== '1') return null;
  const on = Object.fromEntries(ADRES_ON_ALANLARI.flatMap((k) => { const d = a.get(k); return d ? [[k, d]] : []; }));
  return Object.keys(on).length > 0 ? { ac: YENI_KAYIT, on } : { ac: YENI_KAYIT };
}

function Icerik() {
  const { gorunum } = useParams<{ gorunum?: string }>();
  const konum = useLocation();
  const gitAdres = useNavigate();
  const { veri, hata, yukleniyor } = useKmVerisi();
  const yetki = useKmYetkisi();
  const [atolye, atolyeYaz] = useState(() => kmTercihi().shop === true);
  const tanim = gorunumTanimi(gorunum);
  const genis = useGenisEkran();

  const git = (g: KmGorunum, gecis?: KmGecis) => { void gitAdres(gorunumYolu(g), { state: gecis ?? null }); };
  const gecis = useMemo(() => (konum.state as KmGecis | null) ?? adrestenGecis(konum.search), [konum.state, konum.search]);
  const gecisTamam = () => { void gitAdres(konum.pathname, { replace: true, state: null }); };

  // Eski sayfadaki gibi (openSettings: need('ayar')): ayar yetkisi olmayana Ayarlar açılmaz, uyarı çıkar, kişi Bugün'de kalır.
  const { bildir } = useBildirim();
  const ayarKapali = yetki.hazir && yetki.oku && tanim?.anahtar === 'ayarlar' && !yetki.ayar;
  useEffect(() => {
    if (!ayarKapali) return;
    bildir('hata', 'Bu işlem için yetkiniz yok (ayarları değiştirme).');
    void gitAdres(gorunumYolu('bugun'), { replace: true });
  }, [ayarKapali, bildir, gitAdres]);

  if (!tanim) return <DurumKutusu durum="bos" mesaj="Böyle bir görünüm yok." />;
  if (!yetki.hazir || yukleniyor || ayarKapali) return <DurumKutusu durum="yukleniyor" />;
  if (!yetki.oku) return <DurumKutusu durum="bos" mesaj="Kalite Merkezi'ni görme yetkiniz yok." />;
  if (hata || !veri) return <DurumKutusu durum="hata" mesaj={hataIletisi(hata, 'Kalite kayıtları alınamadı.')} />;

  const yeniIsler: MenuOgesi[] = YENI_ISLER.map((i) => ({
    anahtar: i.anahtar, baslik: i.baslik, sec: () => (i.eski ? void gitAdres(i.eski) : git(i.gorunum, i.gecis)),
  }));
  const Ekran = tanim.ekran;
  const atolyeDegistir = () => {
    tercihYaz({ shop: !atolye });
    atolyeYaz(!atolye);
  };

  // Resim ve modeller (3907): çizim sayfayı kaplar; Atölye modu ve Yeni görünümün kendi araç şeridindedir, ayrı satır çizilmez.
  const ustEylem = tanim.kendiUstu ? { atolyeDegistir, yeni: yetki.yaz ? yeniIsler : null } : undefined;

  const baslikta = genis && tanim.ustBaslikta === true;
  const ustDugmeler = <UstEylemDugmeleri atolye={atolye} atolyeDegistir={atolyeDegistir} yeni={yetki.yaz ? yeniIsler : null} />;

  return (
    <div className={`tc-km${atolye ? ' tc-km-atolye' : ''}${tanim.kendiUstu ? ' tc-km-kendi-ustu' : ''}${baslikta ? ' tc-km-ust-baslikta' : ''}`}>
      {tanim.kendiUstu || baslikta ? null : (
        <div className="tc-km-ust">
          <div className="tc-km-ust-eylem">
            {ustDugmeler}
          </div>
        </div>
      )}
      <div className="tc-km-govde">
        <Ekran key={tanim.anahtar} veri={veri} yetki={yetki} gecis={gecis} gecisTamam={gecisTamam} git={git} atolye={atolye} ustEylem={ustEylem} ustDugmeler={baslikta ? ustDugmeler : undefined} />
      </div>
      <TerimIsaretleri kapali={veri.ayarlar.terimKapali === true} />
    </div>
  );
}

// Kalite Merkezi ekranı (199 b, 582): sayfayı gören herkes açar. Gezinme kabuğun ikinci menü şeridindedir; ekran kendi bölüm
// sekmesini çizmez (553 1 a). Teknik resim Üretim Hazırlık'la aynı çizim ortamında açılır (2032 a).
export function KaliteMerkeziYeni() {
  return (
    <OnizlemeSaglayici>
      <ArsivGorunumuSaglayici>
        <KaliteMerkeziCizimOrtami>
          <Icerik />
        </KaliteMerkeziCizimOrtami>
      </ArsivGorunumuSaglayici>
    </OnizlemeSaglayici>
  );
}
