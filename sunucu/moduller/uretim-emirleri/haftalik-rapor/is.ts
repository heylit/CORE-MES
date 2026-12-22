import type { Db } from '#cekirdek/db.ts';
import { bildirimGonder, bildirimYazildiMi } from '../../bildirim/disari.ts';
import { kisilerinIslemleri } from '../../kisiler/disari.ts';
import { haftaninUretimHedefi, hedefOkuyabilir } from './hedef.ts';
import { gecenHafta, hedefOrani, raporBildirimi, raporKaynagi, raporZamaniGeldi } from './kurallar.ts';
import { haftalikRapor } from './rapor.ts';
import { HAFTALIK_RAPOR_OKUMA } from './uclar.ts';

const TUR = 'uretim-emirleri.haftalik-rapor';

// 4318: Pazartesi 07:00'den (tesis saati) sonraki ilk tur geçen haftanın raporunu bildirir; hafta başına bir kez. Olay kapalıysa
// ya da alıcı yoksa yazılmaz, sonraki tur yeniden dener (olay hafta içinde açılırsa o haftanın raporu gider).
// Alıcı türü alan (arkon.yonetici ya da Kim alır seçimi) ve raporu okuyabilen kişidir (Risk h1): okuyamayan seçilse de almaz.
export async function haftalikRaporuBildir(db: Db, an: Date = new Date()): Promise<{ hafta: string; alici: number } | null> {
  if (!raporZamaniGeldi(an)) return null;
  const aralik = gecenHafta(an);
  const { hafta } = aralik;
  const kaynakKimlik = raporKaynagi(hafta);
  if (await bildirimYazildiMi(db, TUR, kaynakKimlik)) return null;
  const okuma: readonly string[] = HAFTALIK_RAPOR_OKUMA.biri;
  const okuyanlar = [...await kisilerinIslemleri(db)].filter(([, islemler]) => islemler.some((i) => okuma.includes(i)));
  if (okuyanlar.length === 0) return { hafta, alici: 0 };
  const r = await haftalikRapor(db, { hafta }, an);
  const hedef = await haftaninUretimHedefi(db, aralik, an);
  // Hedef oranı yalnız Günlük hedef'i okuyabilenin metnindedir.
  let alici = 0;
  for (const hedefli of [true, false]) {
    const kisiler = okuyanlar.filter(([, islemler]) => hedefOkuyabilir(islemler) === hedefli).map(([id]) => id);
    if (kisiler.length === 0) continue;
    alici += await bildirimGonder(db, {
      tur: TUR, kayitNo: null, ...raporBildirimi(hafta, r.ozet, hedefli && hedef !== null ? hedefOrani(hedef) : null), kaynakKimlik,
      yol: `/uretim-emirleri/haftalik-rapor?hafta=${hafta}`, yalnizKisiler: true, kisiler,
    });
  }
  return { hafta, alici };
}
