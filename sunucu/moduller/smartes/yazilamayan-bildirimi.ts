import { kayitNoktasi, type Db, type Veritabani } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { yazilamayanAdedi } from '#paylasilan/sozlesme/uretim-kaynagi-sabitleri.ts';
import { bildirimGonder, bildirimKapat } from '../bildirim/disari.ts';
import { isEmriOzetleri } from '../uretim-emirleri/disari.ts';
import { emirYazilamayanlari } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4761: yazılamayan sayımı olan emir, 15 dakika düzelmezse "Yeniden dene"yi kullanabilenlere bir kez bildirilir; yazılamayan kaydı kalmayınca
// bildirim herkeste kapanır. Sayım turundan ayrı iştir: bildirim hatası sayımı geri almaz. SmartES'e istek atmaz.
export const SAYIM_YAZILAMADI_TURU = 'smartes.sayim-yazilamadi' as const;
export const YAZILAMAYAN_BEKLEME_MS = 15 * 60_000;

// Bir emrin hatası ötekileri durdurmaz: yazıları (bildirildi işareti dahil) geri alınır, sonraki turda yeniden denenir.
async function guvenli(db: Db, gunluk: Gunluk | undefined, is: () => Promise<boolean>): Promise<boolean> {
  try {
    const r = await kayitNoktasi(db, is);
    if (r.tamam) return r.deger;
    gunluk?.uyar('SmartES yazılamayan sayım bildirimi yazılamadı', r.hata);
  } catch (hata) {
    gunluk?.uyar('SmartES yazılamayan sayım bildirimi yazılamadı', hata);
  }
  return false;
}

export function yazilamayanBildirimTuru(vt: Pick<Veritabani, 'tx'>, simdi: Date, gunluk?: Gunluk): Promise<{ bildirilen: number; kapanan: number }> {
  return vt.tx(async (db) => {
    const satirlar = await s.yazilamayanSayimlar(db, null);
    const emirler = emirYazilamayanlari(satirlar, await isEmriOzetleri(db, [...new Set(satirlar.map((x) => x.isEmriId))]));
    // Artan sıra: üst üste binen iki tur aynı satırları aynı sırada kilitler.
    const idler = [...emirler.keys()].sort((a, b) => a - b);
    await s.takilanEmirleriYaz(db, idler, simdi);
    const sinir = new Date(simdi.getTime() - YAZILAMAYAN_BEKLEME_MS);
    const sonuc = { bildirilen: 0, kapanan: 0 };
    for (const id of idler) {
      const e = emirler.get(id)!;
      if (e.enEski > sinir.getTime()) continue;
      if (await guvenli(db, gunluk, async () => {
        if (!await s.takilanEmriBildirildiYap(db, id, sinir, simdi)) return false;
        await bildirimGonder(db, {
          tur: SAYIM_YAZILAMADI_TURU, kayitNo: e.emirNo, baslik: `SmartES sayımı yazılamadı: ${e.emirNo}`,
          metin: `${yazilamayanAdedi(e)} · ${e.nedenler.join(' · ')}`, yol: `/smartes/onay-bekleyenler?emir=${String(id)}`, kaynakKimlik: String(id),
        });
        return true;
      })) sonuc.bildirilen += 1;
    }
    for (const id of await s.duzelenEmirler(db, idler)) {
      if (await guvenli(db, gunluk, async () => {
        if (!await s.takilanEmriSil(db, id)) return false;
        await bildirimKapat(db, { tur: SAYIM_YAZILAMADI_TURU, kaynakKimlik: String(id) });
        return true;
      })) sonuc.kapanan += 1;
    }
    return sonuc;
  });
}
