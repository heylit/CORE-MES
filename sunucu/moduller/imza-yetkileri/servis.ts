import type { Db } from '#cekirdek/db.ts';
import { IMZA_ROLLERI } from '#paylasilan/imza-yetkisi-sabitleri.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { ImzaRevizyonlariCevabi, ImzaRevizyonu, ImzaRevizyonuOzeti, ImzaYetkileriCevabi } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { duzenleyebilirMi, herkeseAcikMi, revizyonlariSec } from './kurallar.ts';
import { bugunuOku, hucreleriOku, isleriOku, kurallariOku, revizyonOzetleri } from './sorgular.ts';

async function revizyonuOku(db: Db, ozetler: readonly ImzaRevizyonuOzeti[], id: number | null): Promise<ImzaRevizyonu | null> {
  const ozet = ozetler.find((r) => r.id === id);
  if (ozet === undefined) return null;
  const kurallar = await kurallariOku(db, ozet.id);
  const isler = await isleriOku(db, ozet.id);
  const hucreler = await hucreleriOku(db, ozet.id);
  return {
    ...ozet,
    kurallar,
    // Hücreler onay kademesi sırasıyla gider; hesap ve çizim bu sıraya dayanır.
    isler: isler.map((i) => ({
      ...i,
      hucreler: hucreler.filter((h) => h.isId === i.id).map(({ isId: _isId, ...h }) => h).sort((a, b) => IMZA_ROLLERI.indexOf(a.rol) - IMZA_ROLLERI.indexOf(b.rol)),
    })),
  };
}

export async function imzaYetkileri(db: Db, kullanici: Kullanici): Promise<ImzaYetkileriCevabi> {
  const ozetler = await revizyonOzetleri(db);
  const secim = revizyonlariSec(ozetler, await bugunuOku(db));
  const yururlukte = await revizyonuOku(db, ozetler, secim.yururlukte);
  if (!duzenleyebilirMi(kullanici.islemler)) return { yururlukte };
  return {
    yururlukte,
    duzenleme: { taslak: await revizyonuOku(db, ozetler, secim.taslak), bekleyen: await revizyonuOku(db, ozetler, secim.bekleyen) },
  };
}

export async function imzaRevizyonlari(db: Db, kullanici: Kullanici): Promise<ImzaRevizyonlariCevabi> {
  const ozetler = await revizyonOzetleri(db);
  return { revizyonlar: duzenleyebilirMi(kullanici.islemler) ? ozetler : ozetler.filter(herkeseAcikMi) };
}
