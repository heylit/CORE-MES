import { lazy, Suspense, useMemo, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { MenuOgesi } from '../../ortak/arayuz/index.ts';
import { EmirAyrintisi, UretimEmirleri, type IsAcmaYuvalari } from '../uretim-emirleri/disari.ts';
import { useEmirAcabilir, useRrYetkisi } from './yeni/yetki.ts';
import type { EmirParcasiTuru, SatirEki } from './yeni/emirler/UretimEmirleriIcin.tsx';

// Üretim emrinin ana yeri Üretim Emirleri'dir (3003 a). Liste ve ayrıntı ekranı Üretim Emirleri modülünündür; yeni emir ve ek adım formu,
// Excel ve emrin plan ve işlemleri bu modülün köprüsüyle çalışır. Üretim Emirleri alt kattadır (ADR 0006): bu parçaları ona burada parametre
// olarak veririz, o bu modülü tanımaz. Parçalar ilk kullanımda indirilir; izleyen kişinin açılışı ağırlaşmaz.
const parcalar = () => import('./yeni/emirler/UretimEmirleriIcin.tsx');
const EmirAlani = lazy(async () => ({ default: (await parcalar()).EmirAlani }));
const YeniEmirAlani = lazy(async () => ({ default: (await parcalar()).YeniEmirAlani }));
const EkAdimAlani = lazy(async () => ({ default: (await parcalar()).EkAdimAlani }));
const ReworkDoldurma = lazy(async () => ({ default: (await parcalar()).ReworkDoldurma }));
const ReworkOnerisi = lazy(async () => ({ default: (await parcalar()).ReworkOnerisi }));
const EmirExcelDugmesi = lazy(async () => ({ default: (await parcalar()).EmirExcelDugmesi }));
const EmirParcasi = lazy(async () => ({ default: (await parcalar()).EmirParcasi }));

const sar = (icerik: ReactNode) => <Suspense fallback={null}><EmirAlani>{icerik}</EmirAlani></Suspense>;
const oldugunca = (icerik: ReactNode) => icerik;
const YUVASIZ: IsAcmaYuvalari = {};

// Reçete ve Rota'yı okuyamayan kişi (kalite, terminal) iş açma penceresini köprüsüz açar: rework görünür, ek adım görünmez.
function useIsAcmaYuvalari(oku: boolean): IsAcmaYuvalari {
  const istemci = useQueryClient();
  return useMemo(() => (oku ? {
    ekAdim: (g) => <EkAdimAlani {...g} />,
    reworkDoldur: (g) => <ReworkDoldurma {...g} />,
    reworkOnayla: (g) => <ReworkOnerisi {...g} />,
    yenile: () => { void parcalar().then((m) => m.emirOkumasiniYenile(istemci)); },
  } : YUVASIZ), [oku, istemci]);
}

export function UretimEmirleriSayfasi() {
  const acabilir = useEmirAcabilir();
  const oku = useRrYetkisi().oku;
  const isAcma = useIsAcmaYuvalari(oku);
  return (
    <UretimEmirleri emirAcma={{
      acabilir,
      ustDugmeler: <EmirExcelDugmesi />,
      sar: oku ? sar : oldugunca,
      yeniEmir: (i, kapat) => <YeniEmirAlani kapat={kapat} ilkUrun={i.urun} ilkTur={i.tur ?? null} ilkAdet={i.adet ?? null} ilkRota={i.rota ?? null} />,
      isAcma,
    }} />
  );
}

// Emir sayfası (3039): başlıktaki işlemler, "Adımlar" ve "Malzeme" sekmeleri bu modülün köprüsüyle çizilir; sayfa başına tek köprü.
// Reçete ve Rota'yı okuyamayan kişi Üretim Emirleri'nin kendi adım ilerlemesini görür.
export function EmirAyrintiSayfasi() {
  const oku = useRrYetkisi().oku;
  const isAcma = useIsAcmaYuvalari(oku);
  const parca = (kayitNo: number, tur: EmirParcasiTuru, satirEki?: SatirEki, ekOgeler?: readonly MenuOgesi[], baglantilar?: readonly MenuOgesi[]) => (
    <EmirParcasi kayitNo={kayitNo} parca={tur} satirEki={satirEki} ekOgeler={ekOgeler} baglantilar={baglantilar} />
  );
  return (
    <EmirAyrintisi parcalar={oku ? {
      sar,
      islemler: (id, ekOgeler, baglantilar) => parca(id, 'islemler', undefined, ekOgeler, baglantilar),
      adimlar: (id, ek) => parca(id, 'adimlar', ek),
      malzeme: (id) => parca(id, 'malzeme'),
      uyarilar: (id, tur) => parca(id, tur),
      yenile: isAcma.yenile,
      isAcma,
    } : undefined} />
  );
}
