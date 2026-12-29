import type { Db } from '#cekirdek/db.ts';
import { gecersiz } from '#cekirdek/hata.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import { binde, bindenMetin, eksiKaliteEngeli, kararAlanEngeli, serbestOlmayanEksiEngeli, sonradanKararAlan } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { HareketHam } from '../sorgular/depo/sorgular.ts';
import { netFarklar, okunan, tersFarklari, type SatirFarki } from './yoldaki.ts';

const birimi = async (db: Db, malzemeId: number): Promise<string | null> => (await malzemeOzeti(db, malzemeId))?.birim ?? null;

export async function serbestOlmayaniKoru(db: Db, malzemeId: number, kalite: KaliteDurumu, mevcut: string, miktar: string, eylem: 'çıkarılamaz' | 'geri alınamaz'): Promise<void> {
  if (kalite === 'serbest' || binde(mevcut) >= binde(miktar)) return;
  const engel = serbestOlmayanEksiEngeli({ kalite, mevcut, miktar, birim: await birimi(db, malzemeId), eylem });
  if (engel !== null) throw gecersiz(engel);
}

// Elle geri alınan ya da düzeltilen hareketin parçası sonradan kalite kararı aldıysa onaylı eksi onu ilk yerine sağlam olarak koyar. Ölçü net
// etkidir: satırı daha eksiye düşürmeyen işlem durmaz. Kararı alan parça başka yere, başka lota ya da stoktan çıkmış olabilir; bu yüzden lotun
// geçmişine bakılır. Düzeltilmiş harekette geçmiş ilk yazılışından başlar: doğrusu karardan sonra yazılmış olsa da parça karardan önce gelmiştir.
// Düzeltmenin yeni kaynağı geri alınan harekette yoktur, orada bugün duran sayılır. Yoldaki teslim denetiminden sonra çağrılır: satırları o kilitler.
export async function kararAlaniKoru(db: Db, hareketler: readonly HareketHam[], yeni: readonly SatirFarki[] = []): Promise<void> {
  for (const x of netFarklar([...hareketler.flatMap(tersFarklari), ...yeni])) {
    if (x.fark >= 0n) continue;
    const mevcut = await okunan(db, x);
    if (binde(mevcut) + x.fark >= 0n) continue;
    await serbestOlmayaniKoru(db, x.malzemeId, x.kaliteDurumu, mevcut, bindenMetin(-x.fark), 'geri alınamaz');
    const gelenler = hareketler.filter((h) => h.malzemeId === x.malzemeId && h.hedefKonumId === x.konumId && (h.hedefPartiId ?? h.partiId) === x.partiId);
    if (gelenler.length > 0) {
      const sonra = await sorgular.ilkHareket(db, gelenler.map((h) => h.id));
      const engel = kararAlanEngeli(sonradanKararAlan(await sorgular.kaliteHareketleri(db, x, sonra), sonra), await birimi(db, x.malzemeId));
      if (engel !== null) throw gecersiz(engel);
    }
    if (yeni.some((y) => y.fark < 0n && y.konumId === x.konumId)) {
      const engel = eksiKaliteEngeli(await sorgular.gozdekiKullanilamazKalite(db, x.malzemeId, x.konumId, x.partiId));
      if (engel !== null) throw gecersiz(engel);
    }
  }
}
