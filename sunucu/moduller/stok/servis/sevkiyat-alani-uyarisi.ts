import type { Db } from '#cekirdek/db.ts';
import { bildirimGonder, bildirimKapat, gorevAcikMi } from '../../bildirim/disari.ts';
import { fasonIsEmirleri } from '../../uretim-emirleri/disari.ts';
import * as sorgular from '../sorgular.ts';

const TUR = 'stok.sevkiyat-alani-cizili-degil' as const;
// Uyarı atölye başına tektir: hangi fason işinin açtığı fark etmez.
const KAYNAK = 'atolye';

// 5415: çizili sevkiyat alanı yokken fasona gidecek parça yalnız istasyonun çıkış alanına bırakılabilir. Durum sürdükçe tek uyarı durur.
export async function sevkiyatAlaniUyarisi(db: Db): Promise<void> {
  const gerekli = !(await sorgular.sevkiyatKonumlari(db)).some((k) => k.alanId !== null) && (await fasonIsEmirleri(db)).length > 0;
  if (gerekli === await gorevAcikMi(db, TUR, KAYNAK)) return;
  if (!gerekli) { await bildirimKapat(db, { tur: TUR, kaynakKimlik: KAYNAK }); return; }
  await bildirimGonder(db, {
    tur: TUR, kayitNo: null, baslik: 'Sevkiyat alanı haritada çizili değil', metin: 'Fasona gidecek parça sevkiyat alanına götürülemiyor. Fabrika Haritası’nda sevkiyat alanı çizin.',
    kaynakKimlik: KAYNAK,
  });
}
