import type { AsimOnayi as AsimOnayiGovdesi, KabulAsimi } from '#paylasilan/sozlesme/stok.ts';
import { AsimOnayi } from './AsimOnayi.tsx';
import { ApiHatasi } from '../veri/api.ts';

// Mal kabulü birden çok modülün ekranı yazar (stok, Üretim akışı fason dönüşü); soru hepsinde bu penceredir.
// 4820: siparişi aşan ya da belgede kopya görünen kalemi sunucu ONAY_GEREKLI ile durdurur ve ayrıntıda sayılarını söyler.
export function kabulAsimiBilgisi(hata: unknown): readonly KabulAsimi[] | null {
  if (!(hata instanceof ApiHatasi) || hata.govde.kod !== 'ONAY_GEREKLI') return null;
  const l = (hata.govde as { ayrinti?: { kabulAsimi?: unknown } | null }).ayrinti?.kabulAsimi;
  return Array.isArray(l) && l.length > 0 ? (l as KabulAsimi[]) : null;
}

// Onay kişinin pencerede gördüğü sayıyı taşır: araya başka kabul girip fazla büyürse sunucu yeniden sorar.
export const asimOnaylari = (asimlar: readonly KabulAsimi[]): AsimOnayiGovdesi[] => asimlar.map((a) => ({ siparisSatirId: a.siparisSatirId, fazla: a.fazla, tekrar: a.tekrar }));

const KOPYA_NOTU = 'Aynı lot ve miktar birden çok satırda; aynı mal iki kez yazılmış olabilir.';

// yazilan: bu kabulden önce aynı kaydetmede yazılmış olan (Üretim akışında fasona gidiş); kişi onu yeniden girmesin.
export function KabulAsimiPenceresi({ asimlar, yazilan, yukleniyor, onayla, vazgec }: {
  asimlar: readonly KabulAsimi[] | null; yazilan?: string | undefined; yukleniyor: boolean; onayla: (onay: AsimOnayiGovdesi[]) => void; vazgec: () => void;
}) {
  const l = asimlar ?? [];
  const asan = l.some((a) => a.fazla !== null);
  return (
    <AsimOnayi acik={asimlar !== null} baslik={asan || l.length === 0 ? 'Siparişten fazla mal kabul' : 'Aynı satır birden çok kez girilmiş'}
      aciklama={`${yazilan === undefined ? '' : `${yazilan} `}Bu mal kabul henüz kaydedilmedi. Sayılar doğruysa kaydedin, değilse satırları düzeltin.`}
      sutunlar={{ onceki: 'Daha önce alınan', simdiki: 'Bu belgede' }}
      satirlar={l.map((a) => ({
        anahtar: String(a.siparisSatirId), ad: a.kalemAdi, siparis: a.siparis, onceki: a.onceki, simdiki: a.simdiki, fazla: a.fazla, birim: a.birim,
        ...(a.siparisNo === null ? {} : { alt: a.siparisNo }), ...(a.tekrar ? { not: KOPYA_NOTU } : {}),
      }))}
      onayMetni="Yine de kaydet" vazgecMetni="Düzelt" yukleniyor={yukleniyor} onayla={() => { onayla(asimOnaylari(l)); }} vazgec={vazgec} />
  );
}
