import { Suspense, type ComponentType } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DurumKutusu, Sekmeler } from '../../../../ortak/arayuz/index.ts';
import { BOLUMLU_SAYFALAR, bolumOku, type BolumluSayfa as Sayfa, type PlanlamaEkranOzellikleri, type SayfaninBolumu } from '../gorunumler.ts';

// Bölümlü sayfanın kabuğu (3038 Kapasite kalıbı, 4246): üstte bölüm sekmeleri, altında açık bölümün ekranı. Bölümler eski sayfaların
// kendisidir, yalnız yerleri değişti; bölüm adresin sorgusundadır, sekme değişince adres değişir (tarayıcı geri tuşu önceki bölüme döner).
export interface BolumluSayfaOzellikleri<S extends Sayfa> {
  sayfa: S;
  // Sekme şeridinin ekran okuyucu adı.
  etiket: string;
  bolumler: Readonly<Record<SayfaninBolumu<S>, ComponentType<PlanlamaEkranOzellikleri>>>;
  o: PlanlamaEkranOzellikleri;
  sinif?: string;
}

export function BolumluSayfa<S extends Sayfa>({ sayfa, etiket, bolumler, o, sinif }: BolumluSayfaOzellikleri<S>) {
  const [sorgu] = useSearchParams();
  const bolum = bolumOku(sayfa, sorgu);
  const Bolum: ComponentType<PlanlamaEkranOzellikleri> = bolumler[bolum];
  return (
    <div className={sinif ? `tc-py-bolumlu ${sinif}` : 'tc-py-bolumlu'} data-bolum={bolum}>
      <Sekmeler<SayfaninBolumu<S>> etiket={etiket} secili={bolum} sec={(b) => { o.git(b); }}
        sekmeler={BOLUMLU_SAYFALAR[sayfa].map(({ anahtar, baslik, simge }) => ({ anahtar: anahtar as SayfaninBolumu<S>, baslik, simge }))} />
      <Suspense fallback={<DurumKutusu durum="yukleniyor" />}>
        <Bolum {...o} />
      </Suspense>
    </div>
  );
}
