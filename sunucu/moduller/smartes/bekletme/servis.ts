import type { Db } from '#cekirdek/db.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { bekleyenEmirler, type EmirAdimi, isEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { istekKapat } from '../elle-gonderim/sorgular.ts';
import { BEKLETME_AYARI, type BekletmeHali } from './kurallar.ts';
import { bekletmeIzleri } from './sorgular.ts';

export async function bekletmeHalleri(db: Db, adimlar: readonly Pick<EmirAdimi, 'isEmriId' | 'uretimEmriId' | 'durum'>[]): Promise<(a: Pick<EmirAdimi, 'isEmriId' | 'uretimEmriId' | 'durum'>) => BekletmeHali> {
  const bekleyen = await bekleyenEmirler(db, [...new Set(adimlar.map((a) => a.uretimEmriId))]);
  const izler = await bekletmeIzleri(db, adimlar.map((a) => a.isEmriId));
  const yansir = await sistemAyariOku(db, BEKLETME_AYARI) === true;
  return (a) => ({ beklemede: a.durum === 'bekliyor' && bekleyen.has(a.uretimEmriId), yansir, iz: izler.get(a.isEmriId) ?? null });
}

// Bekletme sürdükçe gitmeyen gönderme isteği, kişinin istediği başka SmartES işlemini kilitlemez: yerini ona bırakır.
export async function bekleyenIstegiBirak(db: Db, isEmriId: number): Promise<void> {
  const o = await isEmriOzeti(db, isEmriId);
  if (o?.durum !== 'bekliyor' || !(await bekleyenEmirler(db, [o.uretimEmriId])).has(o.uretimEmriId)) return;
  await istekKapat(db, [isEmriId], { durum: 'dustu', ileti: 'Emir beklemedeyken başka bir SmartES işlemi istendi' }, new Date());
}
