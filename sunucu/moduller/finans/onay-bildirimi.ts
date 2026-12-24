import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import type { OnayTalebi } from '#paylasilan/sozlesme/finans.ts';
import { bildirimGonder, bildirimKapat } from '../bildirim/disari.ts';

// 4445: açılan onay talebi finans.onay taşıyanlara görevdir (açan hariç); karar ve vazgeçmeyle herkeste kapanır. Sonuç talebi açana
// gider, kararı veren almaz. Tutar, gerekçe, karar notu ve hedef bildirime girmez (ADR 0015 md 6); metin yalnız talep türüdür.
// Risk 1: bildirim yazılamazsa para komutu geri alınmaz; alt iş kendi ara noktasında geri alınır, hata günlüğe yazılır.
const YOL = '/finans/onaylar';
const BEKLIYOR = 'finans.onay-bekliyor';
const TUR_ADI: Record<OnayTalebi['tur'], string> = { odeme: 'Ödeme', iptal: 'İptal', esitleme: 'Hesap eşitleme' };

async function guvenli(db: Db, gunluk: Gunluk | undefined, is: () => Promise<unknown>): Promise<void> {
  try {
    const r = await kayitNoktasi(db, is);
    if (!r.tamam) gunluk?.uyar('Finans onay bildirimi yazılamadı', r.hata);
  } catch (hata) {
    gunluk?.uyar('Finans onay bildirimi yazılamadı', hata);
  }
}

export function onayBekliyorBildir(db: Db, t: OnayTalebi, gunluk?: Gunluk): Promise<void> {
  return guvenli(db, gunluk, () => bildirimGonder(db, {
    tur: BEKLIYOR, kayitNo: null, baslik: 'Onay bekleyen finans işlemi', metin: TUR_ADI[t.tur], yol: YOL, kaynakKimlik: String(t.id), haric: t.talepEdenId,
  }));
}

export function onayBekliyorKapat(db: Db, id: number, vazgecen: number, gunluk?: Gunluk): Promise<void> {
  return guvenli(db, gunluk, () => bildirimKapat(db, { tur: BEKLIYOR, kaynakKimlik: String(id), karar: { sonuc: 'geri-cekildi', kisiId: vazgecen } }));
}

export function onaySonucuBildir(db: Db, t: OnayTalebi, karar: 'onaylandi' | 'reddedildi', kararVeren: number, gunluk?: Gunluk): Promise<void> {
  return guvenli(db, gunluk, async () => {
    await bildirimKapat(db, { tur: BEKLIYOR, kaynakKimlik: String(t.id), karar: { sonuc: karar, kisiId: kararVeren } });
    if (t.talepEdenId === kararVeren) return;
    await bildirimGonder(db, {
      tur: karar === 'onaylandi' ? 'finans.onaylandi' : 'finans.reddedildi',
      kayitNo: null, baslik: karar === 'onaylandi' ? 'Finans onay talebin onaylandı' : 'Finans onay talebin reddedildi', metin: TUR_ADI[t.tur], yol: YOL,
      kaynakKimlik: `${String(t.id)}:${karar}`, kisiler: [t.talepEdenId], haric: kararVeren,
    });
  });
}
