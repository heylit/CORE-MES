import type { AcilisSecenekleri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { AramaliSecim, BilgiListesi, type AramaliSecenek, type BilgiSatiri } from '../../../../ortak/arayuz/index.ts';
import { sayi, tarih } from '../bicim.ts';
import type { OneriAdayi } from './oneri.ts';

type Proje = AcilisSecenekleri['projeler'][number];
type Satir = Proje['satirlar'][number];

// 4483: uzun listeler (ürün, proje, sipariş satırı) yazarak aranır. Ortak seçici etiketi kendisi çizmez; form alanlarıyla aynı
// etiket ve ipucu düzeni burada verilir. Düğmenin erişilebilir adı etikettir.
export function AramaliAlan({ etiket, zorunlu, ipucu, ...secim }: Parameters<typeof AramaliSecim>[0] & { zorunlu?: boolean; ipucu?: string }) {
  return (
    <div className="tc-alan">
      <span className="tc-alan-etiket">
        {etiket}
        {zorunlu && <span className="tc-alan-zorunlu" aria-hidden="true"> *</span>}
      </span>
      <AramaliSecim etiket={etiket} {...secim} />
      {ipucu && <p className="tc-alan-alt">{ipucu}</p>}
    </div>
  );
}

// Açılış seçenekleri yalnız onaylı siparişin satırlarını verir; taslak siparişteki ürün de burada yok sayılır.
const ONAYLI_SIPARIS_YOK = 'Bu ürünün onaylı siparişi yok';
export const PROJESIZ_ACMA = 'Projesiz açmak için emir türünü Stoğa üretim seçin.';

const satirSayisi = (n: number): string => (n === 0 ? ONAYLI_SIPARIS_YOK : n === 1 ? '1 uygun satır' : `${String(n)} uygun satır`);

export const projeSecenekleri = (projeler: readonly Proje[]): AramaliSecenek[] => projeler.map((p) => ({
  deger: String(p.id),
  baslik: `${p.kod} · ${p.ad}`,
  alt: [p.firmaAd ?? null, satirSayisi(p.satirlar.length)].filter(Boolean).join(' · '),
}));

// Seçenek satırı kısa kalır; aramada bakılan ikinci satır sipariş ve müşteri numarasını taşır.
export const satirAltMetni = (x: Satir, tekSiparis: boolean): string | undefined => {
  const parca = [tekSiparis ? x.siparisNo : null, x.musteriSiparisNo ? `Müşteri no ${x.musteriSiparisNo}` : null].filter(Boolean);
  return parca.length === 0 ? undefined : parca.join(' · ');
};

// Seçilen proje ve satırın özeti: kodun ardındaki ad, firma, sipariş ve termin seçimin hemen altında görünür.
export function SecimOzeti({ proje, satir, oneri }: { proje: Proje; satir: Satir | undefined; oneri: OneriAdayi | null }) {
  const satirlar: BilgiSatiri[] = [
    ['Proje', proje.ad],
    ['Firma', proje.firmaAd ?? null],
  ];
  if (proje.satirlar.length === 0) {
    satirlar.push(['Sipariş', ONAYLI_SIPARIS_YOK]);
  } else if (satir === undefined) {
    satirlar.push(['Sipariş satırı', `${satirSayisi(proje.satirlar.length)}; birini seçin`]);
  } else {
    satirlar.push(
      ['Sipariş', satir.siparisNo],
      ['Müşteri sipariş no', satir.musteriSiparisNo ?? null],
      ['Kalem', `Satır ${String(satir.satirNo)} · ${sayi(Number(satir.adet))} adet${oneri === null ? '' : ` · kalan ${String(oneri.kalan)}`}`],
      ['Termin', satir.termin === null ? null : tarih(satir.termin)],
    );
  }
  return (
    <div data-genis="" data-parca="secim-ozeti" role="group" aria-label="Seçilen proje ve sipariş">
      <BilgiListesi satirlar={satirlar} />
    </div>
  );
}
