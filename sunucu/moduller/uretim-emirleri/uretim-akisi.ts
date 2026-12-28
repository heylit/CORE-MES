import type { Db } from '#cekirdek/db.ts';
import type { UretimAkisiPenceresi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { bekleyenDurumlari } from './kurallar.ts';
import * as sorgular from './sorgular/uretim-akisi/sorgular.ts';

// Yalnız karar bekleyen sayımda dolu: kararı hâlâ verilmemiş ve sonradan azaltılmış adet; öteki satırlarda 0.
export interface AkisKaynakSatiri extends sorgular.AkisKaynakSatiri { bekleyen: number; azaltilan: number }

export async function uretimAkisiKayitlari(db: Db, p: UretimAkisiPenceresi): Promise<AkisKaynakSatiri[]> {
  const satirlar = await sorgular.uretimAkisiKayitlari(db, p);
  const emirler = satirlar.flatMap((s) => (s.tur === 'karar_bekliyor' && s.emirId !== null ? [s.emirId] : []));
  const durumlar = emirler.length === 0 ? new Map<number, never>() : bekleyenDurumlari(await sorgular.bekleyenSayimSatirlari(db, emirler));
  return satirlar.map((s) => {
    const d = s.tur === 'karar_bekliyor' ? durumlar.get(Number(s.id.slice(1))) : undefined;
    return { ...s, bekleyen: d?.bekleyen ?? 0, azaltilan: d?.azaltilan ?? 0 };
  });
}
