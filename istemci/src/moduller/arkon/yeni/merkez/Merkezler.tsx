import { Suspense, lazy, useMemo, type ComponentType } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { Dugme, DurumKutusu, Sekmeler, panelKimligi, sekmeKimligi } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { useTema } from '../../../../ortak/veri/tema.ts';
import { MerkezSeridiBaglami } from '../ortak/merkezSeridi.ts';
import { SaatSeridi } from '../ortak/SaatSeridi.tsx';
import { IsMerkeziSuzgeci, useYerelSecim } from '../pano/ortak.tsx';
import { TASINAN_BOLUMLER } from '../adresler.ts';
import type { ArkonEkranOzellikleri } from '../sayfalar.ts';
import { planKuyruguSaltMi, sekmeAcikMi } from '../sayfalar.ts';
import { useArkon } from '../veri/baglam.ts';
import './merkez.css';

// 4487: Üretim Hazırlık dört sayfadır. Üretim ve Raporlar bugünkü sayfaları sekme olarak taşır; sekme kendi Arkon sayfa
// yetkisiyle görünür, seçili sekme adresin `bolum` parametresindedir (eski adresler rotalar.tsx'te buraya yönlenir).
export const BOLUM = 'bolum';

export interface Bolum {
  anahtar: string;
  baslik: string;
  simge: SimgeAdi;
  ekran: ComponentType<ArkonEkranOzellikleri>;
  // Sekmenin kural anahtarı: TMI işlem kapısı (paylasilan/sayfalar/arkon.ts ARKON_SEKME_KAPILARI) ve Arkon sayfa yetkisi
  // (cekirdek/yetki.ts SAYFA_YETKISI) bu anahtarla sorulur.
  sayfa: string;
  // Tesis (iş merkezi) çipleri ortak şeritte yalnız tesise göre süzen sekmede görünür.
  tesis?: boolean;
}

const yukle = <M extends Record<string, unknown>>(f: () => Promise<M>, ad: keyof M & string) =>
  lazy(async () => ({ default: (await f())[ad] as ComponentType<ArkonEkranOzellikleri> }));
const tablo = () => import('../uretim-panosu/UretimPanosu.tsx');
const kuyruk = () => import('../pano/PlanKuyrugu.tsx');
const anomali = () => import('../pano/AnomaliSayfasi.tsx');
const bakim = () => import('../kalite/BakimSayfasi.tsx');
const hedef = () => import('../hedef/GunlukHedef.tsx');
const raporlar = () => import('../kalite/RaporlarSayfasi.tsx');
const yansima = () => import('../../TmiYansimalari.tsx');

const PlanKuyruguEkrani = yukle(kuyruk, 'PlanKuyruguSayfasi');
const IsPanosuEkrani = yukle(kuyruk, 'IsPanosuSayfasi');
const KuyrukEkrani = yukle(kuyruk, 'KuyrukSayfasi');

const IS_PANOSU = 'is-panosu';
const SIRA = 'kuyruk';
export const URETIM_BOLUMLERI: readonly Bolum[] = [
  { anahtar: 'tablo', baslik: 'Tablo', simge: 'grid', ekran: yukle(tablo, 'UretimPanosu'), sayfa: 'pano', tesis: true },
  { anahtar: IS_PANOSU, baslik: 'İş panosu', simge: 'layers', ekran: IsPanosuEkrani, sayfa: 'planlama', tesis: true },
  { anahtar: SIRA, baslik: 'Sıra', simge: 'list', ekran: PlanKuyruguEkrani, sayfa: 'planlama', tesis: true },
];
export const RAPOR_BOLUMLERI: readonly Bolum[] = [
  { anahtar: 'raporlar', baslik: 'Özet', simge: 'chart', ekran: yukle(raporlar, 'RaporlarSayfasi'), sayfa: 'raporlar' },
  { anahtar: 'hedef', baslik: 'Günlük hedef', simge: 'target', ekran: yukle(hedef, 'GunlukHedef'), sayfa: 'pano', tesis: true },
  { anahtar: 'sapmalar', baslik: 'Sapmalar', simge: 'alert', ekran: yukle(anomali, 'AnomaliSayfasi'), sayfa: 'anomali' },
  { anahtar: 'guvenilirlik', baslik: 'Makine güvenilirliği', simge: 'wrench', ekran: yukle(bakim, 'GuvenilirlikSayfasi'), sayfa: 'bakim' },
  { anahtar: 'aktarim', baslik: "CORE'a yazılamayanlar", simge: 'alert', ekran: yukle(yansima, 'TmiYansimalari'), sayfa: 'aktarim' },
];

export function useGorunenBolumler(bolumler: readonly Bolum[]): Bolum[] {
  const { sayfaGorunur } = useArkon();
  const islemler = useOturum().data?.islemler ?? [];
  // Yalnız Kuyruk yetkisiyle gören (4082) Sıra'yı görmez, iş panosu kendi işleriyle açılır (4705).
  const kuyrukSalt = planKuyruguSaltMi(islemler, sayfaGorunur('planlama'));
  return bolumler.flatMap((b) => {
    if (kuyrukSalt && b.anahtar === SIRA) return [];
    if (kuyrukSalt && b.anahtar === IS_PANOSU) return [{ ...b, ekran: KuyrukEkrani, tesis: false }];
    return sekmeAcikMi(b.sayfa, islemler, sayfaGorunur) ? [b] : [];
  });
}

// Ortak şerit: bağlantı, saat ve vardiya, tema; tesis çipleri sekme değişince aynı seçimle kalır. Şerit sekme gövdesinin dışındadır,
// sekme değişince yeniden kurulmaz.
function OrtakSerit({ secili, wc, wcYaz }: { secili: Bolum; wc: string; wcYaz: (v: string) => void }) {
  const { tema, degistir } = useTema();
  return (
    <>
      <div className="tc-uh-merkez-saat" role="group" aria-label="Bağlantı ve vardiya">
        <SaatSeridi />
        <Dugme simge={tema === 'dark' ? 'sun' : 'moon'} onClick={degistir} aria-label="Tema değiştir" title="Tema değiştir" />
      </div>
      {secili.tesis ? <div className="tc-uh-merkez-tesis"><IsMerkeziSuzgeci deger={wc} degistir={wcYaz} /></div> : null}
    </>
  );
}

// `serit`: 'tam' bağlantı, saat, vardiya ve temayı sekmelerin yanında bir kez çizer (Üretim, Raporlar); 'sade' çizmez
// (Hazırlık: İşler sekmesi bağlantı durumunu kendi başlığında taşır, saat yoktur). İkisinde de sekme ekranları kendi bantlarını çizmez.
export type SeritTuru = 'tam' | 'sade';
export function BolumluSayfa({ etiket, bolumler, ozellikler, serit }: { etiket: string; bolumler: readonly Bolum[]; ozellikler: ArkonEkranOzellikleri; serit?: SeritTuru }) {
  const [wc, wcYaz] = useYerelSecim('uretimWc', '');
  const baglam = useMemo(() => ({ wc, wcYaz }), [wc, wcYaz]);
  const gorunen = useGorunenBolumler(bolumler);
  const [arama, aramaYaz] = useSearchParams();
  const istenen = arama.get(BOLUM);
  // Sıra'nın adresi (/kuyruk yer imi) Sıra'yı görmeyen kişide iş panosunu açar.
  const secili = gorunen.find((b) => b.anahtar === istenen) ?? (istenen === SIRA ? gorunen.find((b) => b.anahtar === IS_PANOSU) : undefined) ?? gorunen[0];
  if (secili === undefined) return <DurumKutusu durum="bos" mesaj="Bu sayfada size açık bölüm yok." />;
  const sec = (a: string) => aramaYaz((x) => { const y = new URLSearchParams(x); y.set(BOLUM, a); return y; });
  const Ekran = secili.ekran;
  const sekmeAdi = `uh-${etiket}`;
  const govde = (
    <div className="tc-uh-merkez-govde" role="tabpanel" id={gorunen.length > 1 ? panelKimligi(sekmeAdi, secili.anahtar) : undefined} aria-labelledby={gorunen.length > 1 ? sekmeKimligi(sekmeAdi, secili.anahtar) : undefined}>
      <Suspense fallback={<DurumKutusu durum="yukleniyor" />}><Ekran {...ozellikler} /></Suspense>
    </div>
  );
  return (
    <div className="tc-uh-merkez" data-bolum={secili.anahtar} data-bolumler={gorunen.map((b) => b.anahtar).join(' ')} data-serit={serit}>
      {gorunen.length > 1 || serit === 'tam' ? (
        <div className="tc-uh-merkez-sekmeler">
          {gorunen.length > 1 ? <Sekmeler etiket={etiket} kimlik={sekmeAdi} sekmeler={gorunen.map((b) => ({ anahtar: b.anahtar, baslik: b.baslik, simge: b.simge }))} secili={secili.anahtar} sec={sec} /> : null}
          {serit === 'tam' ? <OrtakSerit secili={secili} wc={wc} wcYaz={wcYaz} /> : null}
        </div>
      ) : null}
      {serit ? <MerkezSeridiBaglami.Provider value={baglam}>{govde}</MerkezSeridiBaglami.Provider> : govde}
    </div>
  );
}

// Hazırlık: İşler (paket tablosu). Bölüm listesi modül düzeyindedir: ekran bileşeninin kimliği her çizimde aynı kalır, paket ekranının durumu sıfırlanmaz.
export const HAZIRLIK_BOLUMLERI: readonly Bolum[] = [
  { anahtar: 'isler', baslik: 'İşler', simge: 'layers', ekran: yukle(() => import('../hazirlik/Hazirlik.tsx'), 'Hazirlik'), sayfa: 'hazirlik-isler' },
];

export function HazirlikMerkezi(o: ArkonEkranOzellikleri) { return <BolumluSayfa etiket="Hazırlık" bolumler={HAZIRLIK_BOLUMLERI} ozellikler={o} serit="sade" />; }
export function Uretim(o: ArkonEkranOzellikleri) {
  const { search, hash } = useLocation();
  const raporlar = useGorunenBolumler(RAPOR_BOLUMLERI);
  const eski = new URLSearchParams(search).get(BOLUM) ?? '';
  const [yol, yeni] = (TASINAN_BOLUMLER[eski] ?? '').split('?') as [string, string?];
  // Yeni yeri de açılamayan kişi yönlenmez, Üretim'in ilk açık sekmesinde kalır.
  if (yeni !== undefined && (eski === 'bakim' || raporlar.some((b) => b.anahtar === eski))) {
    const sorgu = new URLSearchParams(search);
    for (const [a, d] of new URLSearchParams(yeni)) sorgu.set(a, d);
    return <Navigate replace to={{ pathname: yol, search: sorgu.toString(), hash }} />;
  }
  return <BolumluSayfa etiket="Üretim" bolumler={URETIM_BOLUMLERI} ozellikler={o} serit="tam" />;
}
export function Raporlar(o: ArkonEkranOzellikleri) { return <BolumluSayfa etiket="Raporlar" bolumler={RAPOR_BOLUMLERI} ozellikler={o} serit="tam" />; }
