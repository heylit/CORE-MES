import type { Db } from '#cekirdek/db.ts';
import { bildirimGonder, bildirimKapat } from '../../bildirim/disari.ts';
import { etkinVekaletler, etkinVekiller, kisilerinIslemleri, rolIslemiVar } from '../../kisiler/disari.ts';

// Onaya giden belge, yayımlama işlemini kendi rolünde taşıyana ve onun etkin vekillerine görevdir; yöneticinin bütün işlemleri burada
// sayılmaz, çünkü servis de onu yayımlatmaz. Karar, geri çekme ya da silme görevi herkeste kapatır.
export const YAYIMLA = 'belge-merkezi.yonetim-yayimla';
const BEKLIYOR = 'belge-merkezi.yonetim-onay-bekliyor';
const yolu = (belgeId: number) => `/formlar/belge/${String(belgeId)}` as const;

export async function yayimlayanlar(db: Db): Promise<number[]> {
  const adaylar = [...await kisilerinIslemleri(db)].filter(([, islemler]) => islemler.includes(YAYIMLA)).map(([id]) => id);
  const sonuc = new Set<number>();
  for (const id of adaylar) if (await rolIslemiVar(db, id, YAYIMLA)) sonuc.add(id);
  for (const vekil of await etkinVekiller(db, YAYIMLA)) if ((await adinaYayimlanan(db, vekil)) !== null) sonuc.add(vekil);
  return [...sonuc];
}

// Vekaleti veren de işlemi kendi rolünde taşımalıdır: yönetici yayımlayamadığı işi vekile de veremez.
export async function adinaYayimlanan(db: Db, vekilId: number): Promise<number | null> {
  for (const v of await etkinVekaletler(db, vekilId, YAYIMLA)) if (await rolIslemiVar(db, v.verenId, YAYIMLA)) return v.verenId;
  return null;
}

interface BildirilenBelge { id: number; numara: string }
// Ad kısıtlı belgeyi ele verebilir: başlıkta ve e-postada yalnız numara vardır.
export async function onayBekliyorBildir(db: Db, b: BildirilenBelge, surumId: number): Promise<void> {
  const kisiler = await yayimlayanlar(db);
  if (kisiler.length === 0) return;
  await bildirimGonder(db, { tur: BEKLIYOR, kayitNo: b.numara, baslik: `Yayımlanmayı bekleyen belge: ${b.numara}`, yol: yolu(b.id), kaynakKimlik: String(surumId), kisiler });
}

// Kişi ve gün başına tek bilgi: 40 prosedür kâğıttan alınınca 40 bildirim değil, toplamı söyleyen bir bildirim durur.
export async function kagittanBildir(db: Db, kisiId: number, gun: string, sayi: number): Promise<void> {
  const kisiler = (await yayimlayanlar(db)).filter((id) => id !== kisiId);
  if (kisiler.length === 0) return;
  await bildirimGonder(db, {
    tur: 'belge-merkezi.yonetim-kagittan-alindi', kayitNo: null, baslik: `Bugün ${String(sayi)} belge kâğıttan alındı`, yol: '/formlar', kaynakKimlik: `${String(kisiId)}:${gun}`, kisiler, haric: kisiId,
  });
}

export async function gorevKapat(db: Db, surumId: number, karar: { sonuc: 'onaylandi' | 'reddedildi' | 'geri-cekildi'; kisiId: number; vekaletenId?: number | null }): Promise<void> {
  await bildirimKapat(db, { tur: BEKLIYOR, kaynakKimlik: String(surumId), karar });
}

export async function sonucBildir(db: Db, b: BildirilenBelge, s: { surumId: number; surum: number; kisiler: readonly number[] }, sonuc: 'yayimlandi' | 'geri-cevrildi', kararVeren: number): Promise<void> {
  const kisiler = [...new Set(s.kisiler)].filter((id) => id !== kararVeren);
  if (kisiler.length === 0) return;
  await bildirimGonder(db, {
    tur: sonuc === 'yayimlandi' ? 'belge-merkezi.yonetim-yayimlandi' : 'belge-merkezi.yonetim-geri-cevrildi',
    kayitNo: b.numara, baslik: `${sonuc === 'yayimlandi' ? 'Hazırladığın belge yayımlandı' : 'Hazırladığın belge geri çevrildi'}: ${b.numara}`,
    yol: yolu(b.id), kaynakKimlik: `${String(s.surumId)}:${sonuc}:${String(s.surum)}`, kisiler, haric: kararVeren,
  });
}
