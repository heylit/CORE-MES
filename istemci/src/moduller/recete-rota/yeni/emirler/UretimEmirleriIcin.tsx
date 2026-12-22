import { useState, type ReactNode } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Dugme, DurumKutusu, Menu, Pencere, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { RrSaglayici } from '../ReceteRotaYeni.tsx';
import { sekmeAdresi, type SekmeAnahtari, type YonlenenAnahtar } from '../sekmeler.ts';
import { anahtarlar, useRrVerisi, type RrVerisi } from '../veri.ts';
import { useRrYetkisi } from '../yetki.ts';
import type { AdimTablosuYuvasi } from '../../../uretim-emirleri/disari.ts';
import { EmirAdimBolumu, EmirIslemDugmeleri, EmirMalzemeBolumu } from './EmirAyrintisi.tsx';
import { EmirExcelMenusu, ExcelMenusu, type ExcelPenceresiTuru } from './ExcelGirisi.tsx';
import { useEmirKomutu } from './komut.ts';
import { YeniEmirFormu } from './UretimEmirleri.tsx';
import './emirler.css';

// Üretim emrinin ana yeri Üretim Emirleri'dir (3003 a): emir orada açılır ve yönetilir. Form, plan ve işlemler bu modülün köprüsüyle
// çalışır (rota, plan ve komut sırası burada); Üretim Emirleri bunları disari.ts'ten çizer. Yetki aynıdır: emir açma rotalı üründe
// rota.emre-kopyala, rotasızda uretim-emirleri.rotasiz-ac; asıl denetim sahiplerin ucundadır.

// Başka bölüme geçiş (ör. "Rotasını kur") Reçete ve Rota'nın o sekmesini açar.
function useSekmeyeGit() {
  const yonlen = useNavigate();
  return (anahtar: SekmeAnahtari | YonlenenAnahtar) => {
    const hedef = sekmeAdresi(anahtar);
    if (hedef !== null) void yonlen(hedef);
  };
}

// Sayfa başına tek köprü: düğme, Excel ve işlemler aynı kaynak sürümleriyle ve aynı komut sırasıyla çalışır.
// Köprü oturumdaki işlemlerle kurulur: oturum gelmeden çizilmez.
export function EmirAlani({ children }: { children: ReactNode }) {
  return useYetki().hazir ? <RrSaglayici>{() => children}</RrSaglayici> : null;
}

export interface EmirAcmaOzellikleri {
  // Pencere açık mı; kapat ve açılınca emrin kayıt numarası (Üretim Emirleri ayrıntısının adresi).
  acik: boolean;
  kapat: () => void;
  ilkUrun: string | null;
  // 3296: başlamış emirden ayrılamayan parti için form türü ve adedi dolu açılır.
  ilkTur?: string | null;
  ilkAdet?: string | null;
  // 3578: farklı rotalı parti için rota da dolu açılır (formun Rota alanı).
  ilkRota?: string | null;
}

export function YeniEmirPenceresi({ acik, kapat, ilkUrun, ilkTur = null, ilkAdet = null, ilkRota = null }: EmirAcmaOzellikleri) {
  const yetki = useRrYetkisi();
  const veri = useRrVerisi(acik && yetki.oku);
  const komut = useEmirKomutu();
  const istemci = useQueryClient();
  const yonlen = useNavigate();
  const sekmeyeGit = useSekmeyeGit();
  const d = veri.data?.durum;
  const acildi = (id: string) => {
    const kayitNo = istemci.getQueryData<RrVerisi>(anahtarlar.veri)?.durum.emirler?.orders.find((x) => x.id === id)?.kayitNo;
    kapat();
    void yonlen(kayitNo === undefined ? '/uretim-emirleri' : `/uretim-emirleri/${String(kayitNo)}`);
  };
  return (
    <Pencere acik={acik} kapat={kapat} baslik="Yeni üretim emri" tur="yan">
      {veri.isPending && <DurumKutusu durum="yukleniyor" />}
      {veri.isError && <DurumKutusu durum="hata" mesaj="Ürün ve rota listesi alınamadı." yenile={() => { void veri.refetch(); }} />}
      {d && !d.emirler && <DurumKutusu durum="bos" mesaj="Üretim emirlerini okuma yetkiniz yok; emir açılamaz." />}
      {d?.emirler && (
        <div className="tc-rr3" data-parca="R3">
          {komut.uyari && (
            <div className="tc-rr3-uyari-kutu" role="alert">
              <b>İşlem yapılamadı.</b>
              <span>{komut.uyari.metin}</span>
              <Dugme onClick={komut.uyariKapat}>Tamam</Dugme>
            </div>
          )}
          <YeniEmirFormu durum={d} yetki={yetki} komut={komut} git={(a) => { kapat(); sekmeyeGit(a); }} ilkUrun={ilkUrun} ilkTur={ilkTur} ilkAdet={ilkAdet} ilkRota={ilkRota} acildi={acildi} vazgec={kapat} />
        </div>
      )}
    </Pencere>
  );
}

// Bu dosyanın bileşenleri EmirAlani içinde çizilir.

// Excel'den toplu emir açma ve güncelleme de emrin ana yerindedir.
export function EmirExcelDugmesi() {
  const yetki = useRrYetkisi();
  const [pencere, setPencere] = useState<ExcelPenceresiTuru | null>(null);
  const veri = useRrVerisi(pencere !== null && yetki.oku);
  const d = veri.data?.durum;
  if (!(yetki.rotaEmreKopyala || yetki.emirDuzenle)) return null;
  return (
    <>
      <ExcelMenusu acabilir={yetki.rotaEmreKopyala} guncelleyebilir={yetki.emirDuzenle} sec={setPencere} />
      {pencere !== null && d?.emirler && (
        <EmirExcelMenusu durum={d} acabilir={yetki.rotaEmreKopyala} guncelleyebilir={yetki.emirDuzenle} acilis={pencere} kapandi={() => { setPencere(null); }} />
      )}
    </>
  );
}

// 4710: emir Üretim Emirleri'nde düzenlenince bu modülün aynı emri okuyan önbelleği bayattır (adım adı, makine, sürüm).
export const emirOkumasiniYenile = (istemci: QueryClient): Promise<void> => istemci.invalidateQueries({ queryKey: anahtarlar.veri });

// Emir sayfasının (Üretim Emirleri) parçaları (3039): başlıktaki işlemler, "Adımlar" ve "Malzeme" sekmeleri. Hepsi aynı köprüyle çalışır.
export type EmirParcasiTuru = 'islemler' | 'adimlar' | 'malzeme';
// Adım tablosunu Üretim Emirleri çizer (3581: statü, hazırlık, ayrıntı); bu modül satırları verir. Verilmezse eski adım listesi çizilir.
export type SatirEki = AdimTablosuYuvasi;

// ekOgeler: Üretim Emirleri'nin kendi işlemleri (3050 a "Beklet"), baglantilar: emri başka ekranda açan maddeleri; "İşlemler" menüsüne girer.
export function EmirParcasi({ kayitNo, parca, satirEki, ekOgeler, baglantilar }: {
  kayitNo: number; parca: EmirParcasiTuru; satirEki?: SatirEki; ekOgeler?: readonly MenuOgesi[]; baglantilar?: readonly MenuOgesi[];
}) {
  const yetki = useRrYetkisi();
  const veri = useRrVerisi(yetki.oku);
  const komut = useEmirKomutu();
  const yonlen = useNavigate();
  const sekmeyeGit = useSekmeyeGit();
  const d = veri.data?.durum;
  if (!yetki.oku) return null;
  if (veri.isPending) return parca === 'islemler' ? null : <DurumKutusu durum="yukleniyor" />;
  // Emrin bu modülde karşılığı yoksa (kartsız eski emir) işlem menüsü çizilmez; bağlantılar yine erişilir kalır.
  const yalnizBaglanti = parca === 'islemler' && baglantilar !== undefined && baglantilar.length > 0
    ? <Menu etiket="Emri başka ekranda aç" metin="Bağlantılar" simge="expand" ogeler={baglantilar} /> : null;
  if (veri.isError) return parca === 'islemler' ? yalnizBaglanti : <DurumKutusu durum="hata" mesaj="Emrin adımları alınamadı." yenile={() => { void veri.refetch(); }} />;
  const emir = d?.emirler?.orders.find((x) => x.kayitNo === kayitNo) ?? null;
  if (!d || !emir) return yalnizBaglanti;
  const kayitNoBul = (id: string) => d.emirler?.orders.find((x) => x.id === id)?.kayitNo;
  const ortak = {
    durum: d, emir, yetki, komut, git: sekmeyeGit,
    emirAc: (id: string) => { const k = kayitNoBul(id); if (k !== undefined) void yonlen(`/uretim-emirleri/${String(k)}`); },
  };
  const uyari = komut.uyari && (
    <div className="tc-rr3-uyari-kutu" role="alert">
      <b>{komut.uyari.eskiSurum ? 'Emir başka yerde değişti.' : 'İşlem yapılamadı.'}</b>
      <span>{komut.uyari.metin}{komut.uyari.eskiSurum ? ' Ekran güncel emirle yenilendi; işlemi yeniden yapın.' : ''}</span>
      <Dugme onClick={komut.uyariKapat}>Tamam</Dugme>
    </div>
  );
  if (parca === 'islemler') return <>{uyari}<EmirIslemDugmeleri {...ortak} ekOgeler={ekOgeler} baglantilar={baglantilar} /></>;
  return (
    <div className="tc-rr3" data-parca="R3">
      {uyari}
      {parca === 'adimlar' ? <EmirAdimBolumu {...ortak} satirEki={satirEki} /> : <EmirMalzemeBolumu {...ortak} />}
    </div>
  );
}
