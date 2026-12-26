import { ayarOku, pgVeriDiziniOku } from '#cekirdek/ayar.ts';
import type { Db } from '#cekirdek/db.ts';
import { isDurumlari } from '#cekirdek/zamanlayici.ts';
import { bakilacakBakimlar } from '#paylasilan/bakim-isleri.ts';
import { yedekOrtaminiKur } from '../ayarlar/disari.ts';
import { ayrintiTopla, surecYedegi } from './servis.ts';
import { surecUzakBekcisi } from './uzak-bekci.ts';

// Menü her açık ekranda yoklanır; disk ve yedek klasörü o sıklıkta okunmaz.
export const BAKIM_SAYISI_TAZELIGI_MS = 60_000;

// Okunamayan sayı null: menüde sayı görünmez, sıfır uydurulmaz.
export function bakimSayaci(oku: (db: Db) => Promise<number>, simdi: () => number = Date.now): (db: Db) => Promise<number | null> {
  let son: { an: number; sayi: Promise<number | null> } | null = null;
  return (db) => {
    if (son === null || simdi() - son.an >= BAKIM_SAYISI_TAZELIGI_MS) son = { an: simdi(), sayi: oku(db).catch(() => null) };
    return son.sayi;
  };
}

export const bakimSayisi = bakimSayaci(async (db) => {
  const ayrinti = await ayrintiTopla(db, {
    gitOkuyucu: () => Promise.resolve(null), ortamCommit: null, ortam: ayarOku().ortam, calismaSuresiSn: Math.floor(process.uptime()), isDurumlari,
    diskDizinleri: async () => ({ yedek: (await yedekOrtaminiKur(db)).dizin, veritabani: pgVeriDiziniOku() }), yedekOku: () => surecYedegi(db), uzakBekci: surecUzakBekcisi.oku(),
  });
  return bakilacakBakimlar(ayrinti).length;
});
