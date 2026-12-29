import { PARCA_EN_COK, bolunemezNedeni } from './ElleBol.tsx';
import { KAYNAKSIZ, adimPaylari, fasonAdimiMi, fasonMu, ilkBosluk, tasimaSaati, type KokpitEmri, type KokpitIsi, type KokpitModeli } from './kurallar.ts';

// 4288: Plan sırasında açılan emrin adım satırları. Her adımda kaynak seçilir (istasyon makineliyse makine, insanlıysa kişi; kişinin
// el tezgâhı "kisi-" önekli tezgâhtır, insanlı istasyonda adayların hepsi kişidir) ve adımın kaç parçaya bölüneceği seçilir.
// Kaynak seçimi tahtadaki taşımanın aynısıdır (o kaynakta öncülden sonraki ilk boşluk, taşıma kilitler); bölme Planda böl panelini açar.

export const KISI_ONEKI = 'kisi-';
export type KaynakTuru = 'makine' | 'kisi' | 'fason' | 'yok';

export interface AdimKaynagi { id: string; ad: string }
export interface AdimSatiri {
  id: string; no: number; ad: string;
  istasyon: string | null;
  tur: KaynakTuru;
  adaylar: readonly AdimKaynagi[];
  // Adımın şimdiki kaynağı; plansız ya da bölünmüş adımda null.
  kaynak: string | null;
  // Bölünmüş adımın payları (kaynak adı ve adet); bölünmemişte boş.
  paylar: readonly { kaynak: string; adet: number | null }[];
  S: number | null; C: number | null;
  durum: 'plansiz' | 'bekliyor' | 'basladi' | 'bitti';
  // Kaynak seçilemiyorsa nedeni (satırda ipucu); seçilebiliyorsa null.
  kaynakNedeni: string | null;
  // Parça sayısı seçilemiyorsa nedeni; seçilebiliyorsa null.
  bolNedeni: string | null;
  // Seçilebilecek en çok parça: adet, aday sayısı ve Planda böl sınırının küçüğü.
  enCokParca: number;
  parca: number;
}

export const kaynakTuru = (adaylar: string[]): KaynakTuru => {
  if (adaylar.length === 0) return 'yok';
  if (fasonAdimiMi({ adaylar })) return 'fason';
  const l = adaylar.filter((t) => !fasonMu(t));
  return l.every((t) => t.startsWith(KISI_ONEKI)) ? 'kisi' : 'makine';
};
export const KAYNAK_ADI: Readonly<Record<KaynakTuru, string>> = { makine: 'Makine', kisi: 'Kişi', fason: 'Fason', yok: KAYNAKSIZ };

type Model = Pick<KokpitModeli, 'isler' | 'tezgahlar'>;

export function adimSatirlari(m: Model, e: KokpitEmri, yazabilir: boolean): AdimSatiri[] {
  const t = new Map(m.tezgahlar.map((x) => [x.id, x]));
  const adi = (id: string): string => { const x = t.get(id); return x ? (x.ad && x.ad !== x.kod && !id.startsWith(KISI_ONEKI) ? `${x.kod} · ${x.ad}` : x.kod) : id; };
  const plansizEmir = e.durum === 'plansiz';
  return e.adimlar.map((a, i): AdimSatiri => {
    const x: KokpitIsi | undefined = m.isler[a.id];
    const paylar = adimPaylari(m, a.id);
    const bolunmus = paylar.length > 1;
    // Adayı sonradan kalkan adımın türü planda durduğu kaynaktan okunur.
    const tur = kaynakTuru(a.adaylar.length === 0 && x ? [x.m] : a.adaylar);
    const adaylar = a.adaylar.filter((y) => !fasonMu(y)).map((y) => ({ id: y, ad: adi(y) }));
    const durum: AdimSatiri['durum'] = !x ? 'plansiz' : x.bitti ? 'bitti' : x.basladi ? 'basladi' : 'bekliyor';
    const ilk = a.adaylar.find((y) => !fasonMu(y));
    const istasyon = tur === 'fason' ? null : (ilk ? t.get(ilk)?.grupAdi ?? null : null);
    const yazamaz = !yazabilir ? 'Planı yalnız yazabilen kişi değiştirir' : null;
    const kaynakNedeni = yazamaz ?? (tur === 'fason' ? 'Fason adım' : tur === 'yok' ? KAYNAKSIZ : plansizEmir || !x ? 'Önce emri yerleştirin' : x.bitti ? 'Biten adım' : bolunmus ? 'Bölünmüş adımın kaynakları Böl panelinde' : adaylar.length < 2 ? `Tek ${KAYNAK_ADI[tur].toLocaleLowerCase('tr-TR')} var` : null);
    const enCokParca = Math.max(1, Math.min(PARCA_EN_COK, e.adet, adaylar.length));
    const bolNedeni = yazamaz ?? (tur === 'fason' ? 'Fason adım' : tur === 'yok' ? KAYNAKSIZ : plansizEmir || !x ? 'Önce emri yerleştirin' : bolunemezNedeni(x, e.adet) ?? (enCokParca < 2 ? `Tek ${KAYNAK_ADI[tur].toLocaleLowerCase('tr-TR')} var; bölünecek yer yok` : null));
    return {
      id: a.id, no: i + 1, ad: a.ad, istasyon, tur, adaylar,
      kaynak: x && !bolunmus ? x.m : null,
      paylar: bolunmus ? paylar.map((y) => ({ kaynak: adi(y.m), adet: y.pay?.adet ?? null })) : [],
      S: paylar.length ? Math.min(...paylar.map((y) => y.S)) : null,
      C: paylar.length ? Math.max(...paylar.map((y) => y.C)) : null,
      durum, kaynakNedeni, bolNedeni, enCokParca, parca: Math.max(1, paylar.length),
    };
  });
}

// Seçilen kaynakta adımın başlayacağı saat: öncül adımların bitişinden sonra o kaynaktaki ilk boşluk (Hamleler turAdaylari ile aynı).
export function kaynakBaslangici(m: Pick<KokpitModeli, 'isler' | 'acik' | 'simdi'>, e: KokpitEmri, isId: string, kaynak: string): number | null {
  const x = m.isler[isId];
  if (!x) return null;
  let onceki = m.simdi;
  for (const a of e.adimlar) {
    if (a.id === isId) break;
    const y = m.isler[a.id];
    if (y) onceki = Math.max(onceki, ...adimPaylari(m, a.id).map((p) => p.C));
  }
  return tasimaSaati(ilkBosluk(m as KokpitModeli, kaynak, x.C - x.S, onceki, x.id), m.simdi);
}
