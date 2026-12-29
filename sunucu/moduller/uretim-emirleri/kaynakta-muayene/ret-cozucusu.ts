import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';

// 5526: firmada ret edilen parça karar anında firmadaki stokta kırmızı olur ve uygunsuzluğu açılır; kararı geri almak ikisini de geri alır. İşi
// Kalite Merkezi yapar, bu modül onu ithal etseydi modüller döngüye girerdi. kilitle: uygunsuzluk kaydının kilidi emirden önce alınır;
// uygunsuzluğun kapanışı da bu sırayla kilitler.
export type FirmadaRetIslemi =
  | { islem: 'kilitle' }
  | { islem: 'ret'; muayeneIsEmriId: number; kararNo: number; fasonIsEmriId: number; uretimEmriId: number; opNo: number; adet: number; hurdaNedeniKodu: string; aciklama: string | null }
  | { islem: 'geri-al'; muayeneIsEmriId: number; kararNo: number; neden: string };
export type FirmadaRetCozucusu = (db: Db, kullanici: Kullanici, g: FirmadaRetIslemi) => Promise<void>;
let cozucu: FirmadaRetCozucusu | null = null;
export function firmadaRetCozucusuKaydet(c: FirmadaRetCozucusu | null): void { cozucu = c; }
export async function firmadaRetIsle(db: Db, kullanici: Kullanici, g: FirmadaRetIslemi): Promise<void> {
  if (cozucu === null) throw new Error('Firmadaki muayenenin ret yolu bağlı değil.');
  await cozucu(db, kullanici, g);
}
