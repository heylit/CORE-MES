import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { bildirimGonder, bildirimKapat } from '../../bildirim/disari.ts';
import * as sorgular from '../sorgular.ts';

// 4445: onaya giden sayım farkı stok.sayim-onayla taşıyanlara görevdir; görev sayan başınadır (aynı kişinin yeni sayımı açık görevi
// tazeler), sayanın bekleyen farkı kalmayınca kapanır. Sonuç sayana karar başına tektir: toplu onayda kişi başına tek bildirim ve tek
// e-posta (Risk 2). Malzeme, göz ve miktar bildirime girmez; metin yalnız fark sayısıdır. Risk 1: bildirim yazılamazsa stok komutu
// geri alınmaz; alt iş kendi ara noktasında geri alınır, hata günlüğe yazılır.
const YOL = '/stok/sayim-duzeltme';
const BEKLIYOR = 'stok.sayim-farki-onay-bekliyor';
const kaynak = (sayan: number): string => `sayan-${String(sayan)}`;

async function guvenli(db: Db, gunluk: Gunluk | undefined, is: () => Promise<unknown>): Promise<void> {
  try {
    const r = await kayitNoktasi(db, is);
    if (!r.tamam) gunluk?.uyar('Sayım farkı bildirimi yazılamadı', r.hata);
  } catch (hata) {
    gunluk?.uyar('Sayım farkı bildirimi yazılamadı', hata);
  }
}

export function sayimOnayBekliyorBildir(db: Db, sayan: number, gunluk?: Gunluk): Promise<void> {
  return guvenli(db, gunluk, async () => {
    const n = await sorgular.kisininBekleyenSayimFarkiSayisi(db, sayan);
    if (n === 0) return;
    await bildirimGonder(db, {
      tur: BEKLIYOR, kayitNo: null, baslik: 'Onay bekleyen sayım farkı', metin: `${String(n)} fark onay bekliyor`, yol: YOL, kaynakKimlik: kaynak(sayan), haric: sayan,
    });
  });
}

// kararlar: karar verilen farkların sayanları ve kimlikleri; aynı sayanın farkları tek bildirimde toplanır.
export function sayimSonucuBildir(
  db: Db, kararlar: readonly { id: number; sayan: number }[], sonuc: 'onaylandi' | 'reddedildi', kararVeren: number, gunluk?: Gunluk,
): Promise<void> {
  return guvenli(db, gunluk, async () => {
    const sayana = new Map<number, number[]>();
    for (const k of kararlar) sayana.set(k.sayan, [...(sayana.get(k.sayan) ?? []), k.id]);
    for (const [sayan, idler] of sayana) {
      // Görev sayanın bütün farklarınındır, farkların kararı ayrı olabilir: sonuç tek söz değildir, yalnız son kararı veren yazılır.
      if ((await sorgular.kisininBekleyenSayimFarkiSayisi(db, sayan)) === 0) {
        await bildirimKapat(db, { tur: BEKLIYOR, kaynakKimlik: kaynak(sayan), karar: { sonuc: 'kapandi', kisiId: kararVeren } });
      }
      if (sayan === kararVeren) continue;
      await bildirimGonder(db, {
        tur: sonuc === 'onaylandi' ? 'stok.sayim-farki-onaylandi' : 'stok.sayim-farki-reddedildi',
        kayitNo: null, baslik: sonuc === 'onaylandi' ? 'Sayım farkın onaylandı' : 'Sayım farkın reddedildi', metin: `${String(idler.length)} fark`, yol: YOL,
        // Bir fark bir kez karara bağlanır: kararın en küçük fark kimliği o kararı tekil tanır.
        kaynakKimlik: `${kaynak(sayan)}:${sonuc}:${String(Math.min(...idler))}`, kisiler: [sayan], haric: kararVeren,
      });
    }
  });
}
