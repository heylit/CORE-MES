import type { IsMalzemeleriCevabi } from '#paylasilan/sozlesme/stok.ts';

// İşin malzemesi yeter mi, ne kadarı eksik: terminal, Okut paneli ve üretim emri aynı hesabı ve aynı önbelleği okur. Üretim emri stok modülünü
// ithal edemez (stok onu okur, modül döngüsü); hesap bu yüzden ortaktadır.
export const TESLIM_KUTUSU = ['stok', 'teslim-kutusu'] as const;
export const isMalzemeleriAnahtari = (istasyonId: number) => [...TESLIM_KUTUSU, 'is-malzemeleri', istasyonId] as const;

type IsMalzemesi = IsMalzemeleriCevabi['isler'][number]['malzemeler'][number];
// Emre elle verilen malzeme istasyondan çıkmıştır, bakiyede görünmez; kalan işi istasyondakiyle birlikte karşılar (4675).
export const eldekiMalzeme = (m: Pick<IsMalzemesi, 'istasyonda' | 'emreVerilen'>): number => Number(m.istasyonda) + Number(m.emreVerilen ?? '0');
export const malzemeYetiyor = (m: Pick<IsMalzemesi, 'gereken' | 'istasyonda' | 'emreVerilen'>): boolean => Number(m.gereken) <= eldekiMalzeme(m) + 1e-9;
// Sunucunun yazacağı miktar (isMalzemesiIste): istek, eldekiyle yoldakinin ve başkasının istediğinin (5250) karşılamadığı kadardır.
export const isteMiktari = (m: Pick<IsMalzemesi, 'gereken' | 'istasyonda' | 'emreVerilen' | 'yolda' | 'istenen'>): string =>
  (Math.max(0, Math.round((Number(m.gereken) - eldekiMalzeme(m) - Number(m.yolda ?? '0') - Number(m.istenen ?? '0')) * 1000)) / 1000).toFixed(3);

// Stok üç ondalığa yukarı yuvarlanır; o kadarlık fark tam parçayı "2,997 adet" göstermesin.
export function parcaSayisi(miktar: string | number, birAdet: number): number {
  const n = Number(miktar) / birAdet;
  const tam = Math.round(n);
  return Math.abs(n - tam) <= Math.min(0.49, Math.max(0.01, 0.0011 / birAdet)) ? tam : Math.round(n * 1000) / 1000;
}

// malzemeId ve birAdet (4646): rotadaki Malzeme iste en kısıtlı girdiyi adetle ister.
export interface MalzemeYetmesi {
  adetlik: number; kalanAdet: number; miktar: string; birim: string | null; kod: string | null; ad: string | null; malzemeId: number; birAdet: string;
}
// Çalışan adım önce; yoksa ilk adım. Girdinin bir adetlik miktarı sıfır ya da okunamıyorsa o girdi hesaba girmez.
export function malzemeYetmesi(isler: IsMalzemeleriCevabi['isler']): MalzemeYetmesi | null {
  const is = isler.find((x) => x.calisiyor) ?? isler[0];
  if (!is) return null;
  let en: MalzemeYetmesi | null = null;
  for (const m of is.malzemeler) {
    const bir = Number(m.birAdet);
    const var_ = eldekiMalzeme(m);
    if (!Number.isFinite(bir) || bir <= 0 || !Number.isFinite(var_)) continue;
    // Kalan işin miktarı toplamdan bir kez yuvarlanır; bir adetliğe bölmek hepsi burada olan malzemeyi birkaç parça eksik gösterir.
    const yeter = Math.max(0, Math.floor((m.tasinan ? parcaSayisi(var_, bir) : var_ / bir) + 1e-9));
    const adetlik = malzemeYetiyor(m) ? Math.max(is.kalanAdet, yeter) : yeter;
    if (en === null || adetlik < en.adetlik) en = { adetlik, kalanAdet: is.kalanAdet, miktar: m.emreVerilen === undefined ? m.istasyonda : var_.toFixed(3), birim: m.birim, kod: m.kod, ad: m.ad, malzemeId: m.malzemeId, birAdet: m.birAdet };
  }
  return en;
}
