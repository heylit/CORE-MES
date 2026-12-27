import { useState } from 'react';
import { ISTASYON_KISI_SECEN_ISLEMLER, type Islem } from '#paylasilan/islemler.ts';
import { Link, Navigate, useLocation, useNavigationType, useParams } from 'react-router-dom';
import { DurumKutusu, Kart, Rozet } from '../../ortak/arayuz/index.ts';
import { maddeGorunurMu } from '#paylasilan/sayfalar.ts';
import { IKINCI_MENU_TANIMLARI, menuMaddeleri, type MenuMaddesi } from '../../ortak/rota/ikinci-menu.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { OperasyonTipleri } from './OperasyonTipleri.tsx';
import { Personel } from './Personel.tsx';
import { Sorumluluk } from './Sorumluluk.tsx';
import { saatMetni } from './tesis.ts';
import { tesisAdresi } from './tesisSatirlari.ts';
import { TesisTablosu } from './TesisTablosu.tsx';
import { kisilerHazir, tesisHazir, useTesisVerisi, useTesisYaz, type TesisVerisi } from './tesisVerisi.ts';
import { Yetkinlik } from './Yetkinlik.tsx';
import './istasyonlar.css';

// Bölümler ikinci menünün maddeleridir (`paylasilan/sayfalar/istasyonlar.ts`); menüyü kabuk çizer, bölümü adres seçer.
// Kök adresin maddesi `genel` bölümüdür; ötekilerin adı yolun son parçasıdır.
const KOK = '/istasyonlar';
const MENU = IKINCI_MENU_TANIMLARI.find((m) => m.kok === KOK);
const BOLUMLER: ReadonlyMap<string, MenuMaddesi> = new Map(
  (MENU === undefined ? [] : menuMaddeleri(MENU)).map((m) => [m.yol === KOK ? 'genel' : m.yol.slice(KOK.length + 1), m]),
);
// Eski adresler (yer imi, paylaşılan bağlantı) yeni bölüme gider: ekipler ve kişi kısıtları Personel'in içindedir.
// Eski iş merkezi ve makine adresleri `tesisAdresi` ile Tesis tablosunun süzgecine gider.
const TASINAN: Record<string, string> = { ekipler: 'personel?sekme=ekipler', 'kisi-kisitlari': 'personel' };

// Vardiya modülü bu modülün istasyon seçimini ithal eder; burada onun ekranı ithal edilirse modüller döngüye girer (sınır kuralı f).
// Düzen bu yüzden vardiya modülünün kendi ekranında yazılır; burada özet ve bağlantı vardır (BASKA-MODUL-ISTEKLERI 15).
function VardiyaBolumu({ v, sayfaVar }: { v: TesisVerisi; sayfaVar: boolean }) {
  if (v.takvim === undefined) return <DurumKutusu durum="yukleniyor" />;
  if (v.takvim === null) return <DurumKutusu durum="hata" mesaj="Vardiya bilgisi alınamadı; Vardiya sayfasını görme yetkiniz olmayabilir." />;
  const t = v.takvim;
  return (
    <div className="tc-ist-bolum">
      <div className="tc-ist-arac">
        <p className="tc-ist-ipucu">Vardiyalar, haftalık düzen ve tatil günleri İnsan Kaynakları menüsünde yazılır; kişinin vardiyası Personel bölümünde seçilir.</p>
        {sayfaVar && <div className="tc-ist-arac-sag"><Link to="/vardiya">Vardiya düzenini aç</Link></div>}
      </div>
      <section className="tc-ist-panel" aria-label="Vardiya tanımları">
        <h3 className="tc-ist-alt-baslik">Vardiya tanımları</h3>
        {t.vardiyalar.length === 0 ? <p className="tc-ist-ipucu">Vardiya tanımlı değil.</p> : (
          <div className="tc-ist-cipler">
            {t.vardiyalar.map((x) => (
              <span key={x.id} className={`tc-ist-cip${x.aktif ? '' : ' tc-ist-soluk'}`}>
                <b>{x.ad}</b> {x.baslangic}-{x.bitis}, net {saatMetni(x.netDakika)} sa{!x.aktif && <Rozet ton="pasif">Pasif</Rozet>}
              </span>
            ))}
          </div>
        )}
      </section>
      <section className="tc-ist-panel" aria-label="Haftalık çalışma">
        <h3 className="tc-ist-alt-baslik">Haftalık çalışma</h3>
        <div className="tc-ist-cipler">
          {t.isMerkezleri.filter((m) => m.aktif).map((m) => (
            <span key={m.id} className="tc-ist-cip"><span className="tc-ist-mono">{m.kod}</span> {m.ad}: {saatMetni(m.haftalikDakika)} sa</span>
          ))}
        </div>
      </section>
    </div>
  );
}

export function Istasyonlar() {
  const oturum = useOturum();
  const { bolum: adresteki } = useParams();
  const islemler = oturum.data?.islemler ?? [];
  // Her bölümün düğmeleri kendi eylemine bağlıdır (3165 a); sunucu ayrıca reddeder.
  const var_ = (i: Islem): boolean => islemler.includes(i);
  const yaz = {
    istasyon: var_('istasyonlar.istasyon-yaz'), merkez: var_('istasyonlar.is-merkezi-yaz'), makine: var_('istasyonlar.makine-yaz'),
    kisiAta: var_('istasyonlar.kisi-ata'), ekip: var_('istasyonlar.ekip-yaz'), yetkinlik: var_('istasyonlar.yetkinlik-yaz'), tanim: var_('istasyonlar.tanim-yaz'),
  };
  const kisiSecer = ISTASYON_KISI_SECEN_ISLEMLER.some(var_);
  // Operasyon tipleri ve sorumluluk kendi verisini okur; tesis verisi orada istenmez.
  const v = useTesisVerisi(kisiSecer, adresteki !== 'operasyon-tipleri' && adresteki !== 'sorumluluk');
  const y = useTesisYaz();
  const { search, key } = useLocation();
  const gezinme = useNavigationType();
  const sorgu = new URLSearchParams(search);
  // Bağlantıyla geliş geçmişe kayıt ekler, sayfanın kendi süzgeci ve araması yerinde yazar. Her gelişte tablo baştan kurulur: önceki arama ya da
  // sütun süzgeci gelinen kaydı gizlemesin, aynı bağlantıya ikinci basış da kaydı göstersin.
  const [varis, varisYaz] = useState(key);
  if (gezinme !== 'REPLACE' && varis !== key) varisYaz(key);
  // Adresteki istasyona ya da makineye bir kez gidilir: sonradan pasife alınan kayıt, kişi bakarken süzgeci değiştirmez.
  const gelis = `${varis}|${adresteki ?? ''}|${sorgu.get('istasyon') ?? ''}|${sorgu.get('makine') ?? ''}`;
  const [bakilan, bakilanYaz] = useState<string | null>(null);

  if (!oturum.data) return null;
  const tasinan = adresteki === undefined ? undefined : TASINAN[adresteki];
  if (tasinan !== undefined) return <Navigate to={`/istasyonlar/${tasinan}`} replace />;
  const beklenen = bakilan === gelis ? null : tesisAdresi(adresteki, sorgu, v);
  if (beklenen !== null && (!(sorgu.has('istasyon') || sorgu.has('makine')) || !v.yukleniyor)) return <Navigate to={beklenen} replace />;
  if (bakilan !== gelis && !v.yukleniyor) bakilanYaz(gelis);
  // Kök adres Tesis tablosudur; aynı bölüm ikinci adresle (/istasyonlar/genel) açılmaz.
  const bolum = adresteki ?? 'genel';
  const tanim = BOLUMLER.get(bolum);
  if (tanim === undefined || adresteki === 'genel') return <p role="alert">İstasyonlarda böyle bir bölüm yok.</p>;
  if (!maddeGorunurMu(tanim, islemler)) return <p role="alert">Bu bölümü açma yetkiniz yok.</p>;
  const bekleyen = v.hata ? <DurumKutusu durum="hata" yenile={v.yenile} /> : <DurumKutusu durum="yukleniyor" />;
  return (
    // Bölüm adı ikinci menüde seçili madde olarak yazar; kartta yinelenmez. Ekran okuyucu için bölge adı kalır.
    <Kart>
      <div className="tc-ist-sayfa" role="region" aria-label={tanim.baslik}>
        {bolum === 'genel' && (tesisHazir(v)
          ? <TesisTablosu key={varis} v={v} y={y} sablonYazabilir={yaz.tanim} islemler={islemler}
              yetki={{ istasyon: yaz.istasyon, merkez: yaz.merkez, makine: yaz.makine, makineDurumu: yaz.makine || var_('istasyonlar.makine-durumu') }} />
          : bekleyen)}
        {bolum === 'personel' && (kisilerHazir(v)
          ? <Personel v={v} y={y} ekipYazabilir={yaz.ekip}
              yetki={{ ata: yaz.kisiAta, yetkinlik: yaz.yetkinlik, kisit: yaz.kisiAta || var_('arkon.amir'), vardiya: var_('vardiya.yaz'), kisiAc: var_('ik.personel-yaz'), benId: oturum.data.id }} />
          : bekleyen)}
        {bolum === 'yetkinlik' && (kisilerHazir(v) ? <Yetkinlik v={v} y={y} yazabilir={yaz.yetkinlik} /> : bekleyen)}
        {bolum === 'sorumluluk' && <Sorumluluk />}
        {bolum === 'vardiyalar' && <VardiyaBolumu v={v} sayfaVar={islemler.includes('sayfa.vardiya')} />}
        {bolum === 'operasyon-tipleri' && <OperasyonTipleri yazabilir={yaz.tanim} />}
      </div>
    </Kart>
  );
}
