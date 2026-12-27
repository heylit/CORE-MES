import { Suspense, lazy, useEffect, useRef, type ComponentType, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AramaKutusu, DurumKutusu, Simge } from '../../../../ortak/arayuz/index.ts';
import { useAdresAramasi } from '../../../../ortak/veri/adres-aramasi.ts';
import { ayarYolu, type AyarYeri, type PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { Sayfa, useGenis } from '../ortak/sayfa/Sayfa.tsx';
import type { BolumAnahtari } from './bolumler.ts';
import { YER_GRUPLARI, yerListesi, yerOku } from './yerler.ts';
import './ayarlar.css';

// Ayarlar ve raporlar (5121): planın raporları, ayarları, verisi, maliyetleri ve geçmişi tek sayfanın yerleridir. Solda aranabilir liste,
// sağda açık yer; dar ekranda önce liste, seçince yer. Açık yer adrestedir (`?yer=`).
type Ekran = ComponentType<PlanlamaEkranOzellikleri>;
const yukle = <M extends Record<string, unknown>>(al: () => Promise<M>, ad: keyof M & string): Ekran => lazy(async () => ({ default: (await al())[ad] as Ekran }));
const PlanlamaAyarlari = lazy(async () => ({ default: (await import('./Sayfa.tsx')).PlanlamaAyarlari }));
const VeriVeKisitlar = lazy(async () => ({ default: (await import('../ic/veri/index.tsx')).VeriVeKisitlar }));
const ayar = (bolum: BolumAnahtari): Ekran => (o) => <PlanlamaAyarlari {...o} bolum={bolum} />;
type VeriYeri = Parameters<typeof VeriVeKisitlar>[0]['bolum'];
const veri = (bolum: VeriYeri): Ekran => (o) => <VeriVeKisitlar {...o} bolum={bolum} />;

const EKRANLAR: Readonly<Record<AyarYeri, Ekran>> = {
  eksik: yukle(() => import('../../veri-sagligi/VeriSagligi.tsx'), 'VeriSagligi'), saglik: yukle(() => import('../../plan-sagligi/PlanSagligi.tsx'), 'PlanSagligi'),
  analiz: yukle(() => import('../../analiz/PlanAnalizi.tsx'), 'PlanAnalizi'),
  zaman: ayar('zaman'), tampon: ayar('tampon'), kisit: ayar('kisitlar'), oncelik: ayar('oncelik'), motor: ayar('motor'), sistem: ayar('sistem'), kontrol: ayar('kontrol'),
  fason: yukle(() => import('../siparis/FasonSuresi.tsx'), 'FasonSuresi'),
  denetim: veri('denetim'), tezgahlar: veri('tezgahlar'), rotalar: veri('rotalar'), takvim: veri('takvim'), personel: veri('personel'), malzeme: veri('malzeme'), aparat: veri('fason'),
  matris: veri('ayar'), katalog: veri('kisitlar'), defter: veri('defter'), iz: veri('iz'),
  maliyet: yukle(() => import('../maliyet/index.tsx'), 'BirimMaliyetler'), 'plan-maliyeti': yukle(() => import('../maliyet/index.tsx'), 'PlaninMaliyeti'), gider: yukle(() => import('../maliyet/index.tsx'), 'GenelGider'),
};

export function AyarlarVeRaporlar(o: PlanlamaEkranOzellikleri) {
  const [sorgu] = useSearchParams(); const genis = useGenis('(min-width: 900px)'); const [ara, araYaz] = useAdresAramasi('ayar-ara');
  const istenen = yerOku(sorgu.get('yer')); const yer = istenen ?? (genis ? YER_GRUPLARI[0]!.yerler[0]! : null);
  const { islemVar } = o.yetki; const acik = yer !== null && (yer.islem === undefined || islemVar(yer.islem));
  const gruplar = yerListesi(islemVar, ara); const kap = useRef<HTMLDivElement>(null);
  // Yer değişince odak açılan yerin başlığına, dar ekranda listeye dönünce son yerin bağına gider.
  const son = useRef<AyarYeri | null>(istenen?.k ?? null); const k = istenen?.k ?? null;
  useEffect(() => {
    if (son.current === k) return;
    const onceki = son.current; son.current = k;
    (k === null ? kap.current?.querySelector<HTMLElement>(`nav a[href$="yer=${onceki ?? ''}"]`) : kap.current?.querySelector<HTMLElement>('.tc-ypa-ic > h2'))?.focus();
  }, [k]);
  // Seçili satır kendi içinde kayan listede görünür kalır.
  useEffect(() => {
    const liste = kap.current?.querySelector('.tc-ypa-kay'); const satir = liste?.querySelector('a[aria-current="page"]');
    if (!genis || !liste || !satir) return;
    const l = liste.getBoundingClientRect(), a = satir.getBoundingClientRect();
    // Yalnız liste kayar, sayfa yerinde kalır.
    if (a.bottom > l.bottom || a.top < l.top) liste.scrollTop += a.top - l.top - l.height / 2;
  }, [k, genis]);
  let ic: ReactNode = null;
  if (yer !== null) {
    const Ekran = EKRANLAR[yer.k];
    ic = acik ? <Suspense fallback={<DurumKutusu durum="yukleniyor" />}><Ekran {...o} /></Suspense> : <DurumKutusu durum="hata" mesaj="Bu sayfayı görme yetkiniz yok." />;
  }
  return (
    <Sayfa baslik="Ayarlar ve raporlar" o={o}>
      <div className="tc-ypa" ref={kap}>
        {(genis || yer === null) && (
          <nav className="tc-ypa-liste" aria-label="Ayarlar ve raporlar">
            <AramaKutusu etiket="Ayar ya da rapor ara" deger={ara} degistir={araYaz} />
            <div className="tc-ypa-kay">
              {gruplar.length === 0 && <p className="tc-yp-soluk" role="status">Aramaya uyan ayar yok.</p>}
              {gruplar.map((g) => (
                <section key={g.ad} aria-label={g.ad}>
                  <h2>{g.ad}</h2>
                  <ul>{g.yerler.map((y) => <li key={y.k}><Link to={ayarYolu(y.k)} aria-current={y.k === yer?.k ? 'page' : undefined}><b>{y.ad}</b><small>{y.ne}</small></Link></li>)}</ul>
                </section>
              ))}
            </div>
          </nav>
        )}
        {yer !== null && (
          <section className="tc-ypa-ic" key={yer.k} aria-label={yer.ad} data-yer={yer.k}>
            {!genis && <Link className="tc-ypa-geri" to="/plan/ayarlar"><Simge ad="chev-left" boyut="k" />Listeye dön</Link>}
            {acik && <h2 tabIndex={-1}>{yer.ad}</h2>}
            {ic}
          </section>
        )}
      </div>
    </Sayfa>
  );
}
