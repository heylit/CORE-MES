import { useEffect, useMemo, useState } from 'react';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { kaynakKur, stokOku, type PlanKaynagi, type StokKaynagi } from './kaynak.ts';
import { alimPlani, bitenler, malzemePlani, motorGirdisi, planIslemleri, tabanMs, tahsisEt, type MalzemePlaniHesabi } from './kurallar.ts';
import { malzemeListesi, type MalzemeListeSatiri } from './liste.ts';
import { useTalepTakibi } from './TopluPlan.tsx';

export interface MalzemeDurumu {
  taban: number; k: PlanKaynagi; plan: MalzemePlaniHesabi; liste: MalzemeListeSatiri[];
  // Malzemenin ekrandaki kodu, adı ve birimi; stok bilinmiyorsa null (sıfır uydurulmaz).
  kod: (no: string) => string; ad: (no: string) => string; birim: (no: string) => string; stok: (no: string) => number | null;
  // Stoğun kabulde ya da işin adıyla fasonda duran kısmı.
  yolda: (no: string) => number;
}
export interface MalzemeOkumasi {
  // Stok ya da açık siparişler okunuyor.
  okunuyor: boolean;
  // Plan yoksa ya da stok okunuyorsa null.
  d: MalzemeDurumu | null;
  // Açık talepler (malzeme no -> miktar): okunuyorsa undefined, okunamadıysa null.
  talepler: ReadonlyMap<string, number> | null | undefined;
  // Birimi farklı olduğu için eksikten düşülmeyen açık talepler (malzeme no -> miktar yazısı).
  dusulemeyen: ReadonlyMap<string, string>;
}

// Yeni düzenin sayfalarının ortak malzeme okuması; hesap malzeme planının kural dosyasındadır.
export function useMalzemeOkumasi({ calisma: c, depo }: Pick<PlanlamaEkranOzellikleri, 'calisma' | 'depo'>, simdi: number): MalzemeOkumasi {
  const [stok, stokYaz] = useState<StokKaynagi | null | undefined>(undefined); const { talepler, dusulemeyen } = useTalepTakibi();
  // Plan yeniden okununca stok ve verilen de okunur: yeni çalışma eski kalanla hesaplanmasın.
  useEffect(() => {
    let bitti = false;
    void stokOku().then((s) => { if (!bitti) stokYaz(s); });
    return () => { bitti = true; };
  }, [depo.durum]);
  const d = useMemo((): MalzemeDurumu | null => {
    const baslangic = c?.D.meta?.baslangic; const taban = baslangic ? tabanMs(baslangic) : null; const islemler = c === null ? [] : planIslemleri(c.plan);
    if (c === null || stok === undefined || taban === null || islemler.length === 0) return null;
    const k = kaynakKur(c.D, taban, stok); const kartlar = new Map(k.malzemeler.map((m) => [m.kod, m]));
    const g = motorGirdisi({ D: c.D, malzemeler: k.malzemeler, alimlar: k.alimlar, islemler, biten: bitenler(depo.durum?.emirler ?? depo.receteRotaKaydi, c.D), simdi, taban, kalan: k.kalan });
    const t = tahsisEt(g, taban); const plan = malzemePlani(g, taban, t);
    return {
      taban, k, plan, liste: malzemeListesi(alimPlani(g, taban, t), plan.satirlar, simdi),
      kod: (no) => stok?.kartlar?.get(no)?.kod ?? no, ad: (no) => kartlar.get(no)?.ad ?? '', birim: (no) => kartlar.get(no)?.birim ?? '',
      stok: (no) => (k.nereden === 'sahip' && !k.kartsiz.includes(no) ? kartlar.get(no)?.stok ?? null : null), yolda: k.yolda,
    };
  }, [c, depo, stok, simdi]);
  return { okunuyor: stok === undefined, d, talepler, dusulemeyen };
}
