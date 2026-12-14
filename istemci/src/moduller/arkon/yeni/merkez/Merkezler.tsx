import { Suspense, lazy, type ComponentType } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DurumKutusu, Sekmeler } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import type { ArkonEkranOzellikleri } from '../sayfalar.ts';
import { planKuyruguSaltMi } from '../sayfalar.ts';
import { useArkon } from '../veri/baglam.ts';
import './merkez.css';

// 4487: Üretim Hazırlık dört sayfadır. Üretim ve Raporlar bugünkü sayfaları sekme olarak taşır; sekme kendi Arkon sayfa
// yetkisiyle görünür, seçili sekme adresin `bolum` parametresindedir (eski adresler rotalar.tsx'te buraya yönlenir).
export const BOLUM = 'bolum';

export interface Bolum {
  anahtar: string;
  baslik: string;
  simge: SimgeAdi;
  ekran: ComponentType;
  // Bu sekmeyi açan Arkon sayfa anahtarı (cekirdek/yetki.ts SAYFA_YETKISI) ya da TMI işlemi.
  sayfa?: string;
  islem?: string;
}

const yukle = <M extends Record<string, unknown>>(f: () => Promise<M>, ad: keyof M & string) =>
  lazy(async () => ({ default: (await f())[ad] as ComponentType }));
const pano = () => import('../pano/PanoSayfasi.tsx');
const kuyruk = () => import('../pano/PlanKuyrugu.tsx');
const anomali = () => import('../pano/AnomaliSayfasi.tsx');
const bakim = () => import('../kalite/BakimSayfasi.tsx');
const raporlar = () => import('../kalite/RaporlarSayfasi.tsx');
const yansima = () => import('../../TmiYansimalari.tsx');

const PlanKuyruguEkrani = yukle(kuyruk, 'PlanKuyruguSayfasi');
const KuyrukEkrani = yukle(kuyruk, 'KuyrukSayfasi');

export const URETIM_BOLUMLERI: readonly Bolum[] = [
  { anahtar: 'pano', baslik: 'Pano', simge: 'grid', ekran: yukle(pano, 'PanoSayfasi'), sayfa: 'pano' },
  { anahtar: 'kuyruk', baslik: 'Kuyruk', simge: 'list', ekran: PlanKuyruguEkrani, sayfa: 'planlama' },
  { anahtar: 'sapmalar', baslik: 'Sapmalar', simge: 'alert', ekran: yukle(anomali, 'AnomaliSayfasi'), sayfa: 'anomali' },
  { anahtar: 'bakim', baslik: 'Bakım', simge: 'wrench', ekran: yukle(bakim, 'BakimSayfasi'), sayfa: 'bakim' },
];
export const RAPOR_BOLUMLERI: readonly Bolum[] = [
  { anahtar: 'raporlar', baslik: 'Raporlar', simge: 'chart', ekran: yukle(raporlar, 'RaporlarSayfasi'), sayfa: 'raporlar' },
  { anahtar: 'aktarim', baslik: "CORE'a yazılamayanlar", simge: 'alert', ekran: yukle(yansima, 'TmiYansimalari'), islem: 'arkon.yansima-oku' },
];

export function useGorunenBolumler(bolumler: readonly Bolum[]): Bolum[] {
  const { sayfaGorunur } = useArkon();
  const islemler = useOturum().data?.islemler ?? [];
  // Plan Kuyruğu'nu yalnız Kuyruk yetkisiyle gören salt okunur Kuyruk'u görür (4082).
  const kuyrukSalt = planKuyruguSaltMi(islemler, sayfaGorunur('planlama'));
  return bolumler.flatMap((b) => {
    if (b.anahtar === 'kuyruk' && kuyrukSalt) return [{ ...b, ekran: KuyrukEkrani }];
    const acik = b.islem !== undefined ? (islemler as readonly string[]).includes(b.islem) : b.sayfa !== undefined && sayfaGorunur(b.sayfa);
    return acik ? [b] : [];
  });
}

export function BolumluSayfa({ etiket, bolumler }: { etiket: string; bolumler: readonly Bolum[] }) {
  const gorunen = useGorunenBolumler(bolumler);
  const [arama, aramaYaz] = useSearchParams();
  const istenen = arama.get(BOLUM);
  const secili = gorunen.find((b) => b.anahtar === istenen) ?? gorunen[0];
  if (secili === undefined) return <DurumKutusu durum="bos" mesaj="Bu sayfada size açık bölüm yok." />;
  const sec = (a: string) => aramaYaz((x) => { const y = new URLSearchParams(x); y.set(BOLUM, a); return y; });
  const Ekran = secili.ekran;
  return (
    <div className="tc-uh-merkez">
      {gorunen.length > 1 ? (
        <div className="tc-uh-merkez-sekmeler">
          <Sekmeler etiket={etiket} kimlik={`uh-${etiket}`} sekmeler={gorunen.map((b) => ({ anahtar: b.anahtar, baslik: b.baslik, simge: b.simge }))} secili={secili.anahtar} sec={sec} />
        </div>
      ) : null}
      <div className="tc-uh-merkez-govde" role="tabpanel">
        <Suspense fallback={<DurumKutusu durum="yukleniyor" />}><Ekran /></Suspense>
      </div>
    </div>
  );
}

const HazirlikEkrani = lazy(async () => ({ default: (await import('../hazirlik/Hazirlik.tsx')).Hazirlik }));
const OnayEkrani = yukle(() => import('../kalite/OnaySayfasi.tsx'), 'OnaySayfasi');

// Hazırlık: İşler (paket tablosu) ve Kalite onayı (bugünkü Kalite onayları sayfası, aynı veri kaynağı).
export function HazirlikMerkezi(o: ArkonEkranOzellikleri) {
  const Isler = () => <HazirlikEkrani {...o} />;
  const bolumler: readonly Bolum[] = [
    { anahtar: 'isler', baslik: 'İşler', simge: 'layers', ekran: Isler, sayfa: 'hazirlik-isler' },
    { anahtar: 'kalite', baslik: 'Kalite onayı', simge: 'check', ekran: OnayEkrani, sayfa: 'kalite' },
  ];
  return <BolumluSayfa etiket="Hazırlık" bolumler={bolumler} />;
}

export function Uretim(_o: ArkonEkranOzellikleri) { return <BolumluSayfa etiket="Üretim" bolumler={URETIM_BOLUMLERI} />; }
export function Raporlar(_o: ArkonEkranOzellikleri) { return <BolumluSayfa etiket="Raporlar" bolumler={RAPOR_BOLUMLERI} />; }
