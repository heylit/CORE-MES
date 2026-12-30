import type { AcilisSecenekleri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { AramaliSecenek } from '../../../../ortak/arayuz/index.ts';
import { sayi, tarih } from '../bicim.ts';
import type { OneriAdayi } from './oneri.ts';

type Proje = AcilisSecenekleri['projeler'][number];
type Satir = Proje['satirlar'][number];

export const PROJESIZ_ACMA = 'Projesiz açmak için emir türünü Stoğa üretim seçin.';

// Bu ürünün siparişi olan proje önce gelir ve satır sayısını yazar; ötekilerin sırası değişmez. Siparişi olmayan bunu yazmaz: her
// satırda yinelenince proje adı okunmuyordu, seçilince form söyler.
export const projeSecenekleri = (projeler: readonly Proje[]): AramaliSecenek[] => [...projeler.filter((p) => p.satirlar.length > 0), ...projeler.filter((p) => p.satirlar.length === 0)].map((p) => {
  const alt = [p.satirlar.length === 0 ? null : `${String(p.satirlar.length)} sipariş satırı`, p.firmaAd ?? null].filter(Boolean).join(' · ');
  return { deger: String(p.id), baslik: `${p.kod} · ${p.ad}`, ...(alt === '' ? {} : { alt }) };
});

// Seçenek satırı kısa kalır; aramada bakılan ikinci satır sipariş ve müşteri numarasını taşır.
export const satirAltMetni = (x: Satir, tekSiparis: boolean): string | undefined => {
  const parca = [tekSiparis ? x.siparisNo : null, x.musteriSiparisNo ? `Müşteri no ${x.musteriSiparisNo}` : null].filter(Boolean);
  return parca.length === 0 ? undefined : parca.join(' · ');
};

type Bilgi = [string, string | null | undefined];
// Seçilen projenin firması, siparişi ve termini kutunun hemen altında tek akışta yazar; kutuda yazan (proje kodu ve adı, sipariş
// satırı seçiliyorsa kalan ve termin) yinelenmez.
export function SecimOzeti({ proje, satir, oneri, satirKutuda }: { proje: Proje; satir: Satir | undefined; oneri: OneriAdayi | null; satirKutuda: boolean }) {
  const bilgiler: Bilgi[] = [
    ['Firma', proje.firmaAd],
    ...(satir === undefined ? [] : [
      ['Sipariş', satir.siparisNo], ['Müşteri sipariş no', satir.musteriSiparisNo],
    ] satisfies Bilgi[]),
    ...(satir === undefined || satirKutuda ? [] : [
      ['Kalem', `Satır ${String(satir.satirNo)} · ${sayi(Number(satir.adet))} adet${oneri === null ? '' : ` · kalan ${String(oneri.kalan)}`}`],
      ['Termin', satir.termin === null ? null : tarih(satir.termin)],
    ] satisfies Bilgi[]),
  ];
  const dolu = bilgiler.filter(([, deger]) => deger != null && deger !== '');
  if (dolu.length === 0) return null;
  return (
    <div className="tc-rr3-secim" data-sol="" data-parca="secim-ozeti" role="group" aria-label="Seçilen proje ve sipariş">
      {dolu.map(([ad, deger]) => <span key={ad}><small>{ad}</small> {deger}</span>)}
    </div>
  );
}
