import type { Db } from '#cekirdek/db.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { projeKodAdlari } from '../projeler/disari.ts';
import { logoProjeDurumlari } from '../siparisler/disari.ts';
import { PROJE_AYARI, belgeProjeNotu } from './kurallar.ts';
import * as s from './sorgular.ts';
import { belgeProjeleri } from './teklif-projesi.ts';

// 5126: Logo'da projesiz ya da eski projeli duran satış siparişi ve teklifinin notu. Yalnız okur, Logo'ya istek atmaz. Proje kartı gönderimi
// kapalıyken kod yazılmadığından not da yoktur.
export async function projeNotlari(db: Db, tur: 'siparis' | 'teklif', belgeIdler: readonly number[]): Promise<Map<number, { metin: string; sorun: boolean }>> {
  const notlar = new Map<number, { metin: string; sorun: boolean }>();
  if (belgeIdler.length === 0 || (await sistemAyariOku(db, PROJE_AYARI)) !== true) return notlar;
  const projeli = await belgeProjeleri(db, await logoProjeDurumlari(db, tur, belgeIdler));
  const projeler = [...new Set(projeli.map((x) => x.projeId))];
  if (projeler.length === 0) return notlar;
  const kodlar = await projeKodAdlari(db, projeler);
  const logoda = new Set((await s.logodakiProjeler(db, projeler)).map((x) => x.belgeNo));
  for (const { a, projeId } of projeli) {
    const kod = kodlar.get(projeId)?.kod;
    const not = kod === undefined ? null : belgeProjeNotu({ kod, projeLogoda: logoda.has(projeId), bilinen: a.bilinen, gonderiliyor: a.gonderiliyor, hata: a.hata });
    if (not !== null) notlar.set(a.belgeId, not);
  }
  return notlar;
}
