import type { Db } from '#cekirdek/db.ts';
import { onayGerekli } from '#cekirdek/hata.ts';
import type { BaskaIsOnayi, BaskaIsPayi, KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import { emirMalzemeleri } from '../../uretim-emirleri/disari.ts';
import { baskaIsMetni, baskaIsNotu, bindenMetin, onaydanCokMu, YUVARLAMA_ARTIGI } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { hamKullanilir, hamPayiKaybi } from './ham-payi.ts';
import { katildigiEmir } from './kol-emri.ts';
import { emirNoDe, emirNoHaritasi } from './ortak.ts';
import { depoIstasyonlari } from './rafa.ts';

// 5279 (kullanıcı 26.12, "Sorsun, onaylanınca gitsin"): bir iş için istasyona getirilen hammadde başka istasyona başka iş için ya da işi
// yazılmadan giderken sorulur. Soruyu yalnız kişinin gönderme ve okutarak alma komutları açar; içeriden yazılan teslimlerde null'dır.
// Bölünen gönderimin parçaları aynı soruya eklenir.
export interface BaskaIsSorusu { malzemeId: number | null; eksilen: Map<number, bigint> }

// Kaynak satır kilitlendikten sonra, teslim yazılmadan çağrılır. Dönen, malzeme başka işten gidiyorsa teslimin notudur.
export async function baskaIstenEksilen(db: Db, soru: BaskaIsSorusu | null, g: {
  malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint; uretimEmriId: number | null; hedefKonumId: number;
}): Promise<string | null> {
  if (soru === null || g.statuId !== null || !hamKullanilir(g.kaliteDurumu)) return null;
  // Depoya bırakılan başka işe verilmiyordur; depodaki malzeme kimsenin değildir.
  const depolar = await depoIstasyonlari(db);
  const uclar = await sorgular.teslimUclari(db, [g.konumId, g.hedefKonumId]);
  if (![g.konumId, g.hedefKonumId].every((k) => uclar.some((u) => u.konumId === k && u.istasyonId !== null && !depolar.includes(u.istasyonId)))) return null;
  const emir = g.uretimEmriId ?? (g.partiId === null ? null : await katildigiEmir(db, (await sorgular.partiBul(db, g.partiId))?.uretimEmriId ?? null));
  const kayip = await hamPayiKaybi(db, { ...g, emir });
  // İşin kendi ürünü ona getirilmiş malzeme değildir; sonraki işe gitmesi olağandır.
  const urunler = await emirMalzemeleri(db, [...kayip.keys()]);
  const isler = [...kayip].filter(([is, m]) => m > YUVARLAMA_ARTIGI && urunler.get(is)?.malzemeNo !== g.malzemeId);
  if (isler.length === 0) return null;
  soru.malzemeId = g.malzemeId;
  for (const [is, m] of isler) soru.eksilen.set(is, (soru.eksilen.get(is) ?? 0n) + m);
  const nolar = await emirNoHaritasi(db, isler.map(([is]) => is));
  return baskaIsNotu(isler.map(([is]) => emirNoDe(nolar, is) ?? String(is)));
}

// Bütün parçalar yazıldıktan sonra tek seferde sorulur; onaysızsa işlemin tamamı geri döner. Onay kişinin gördüğü iş ve miktarlardır: o arada
// artmışsa yeniden sorulur.
export async function baskaIsiSorarak<T>(db: Db, onay: BaskaIsOnayi | undefined, eylem: 'gonder' | 'al', yap: (soru: BaskaIsSorusu) => Promise<T>): Promise<T> {
  const soru: BaskaIsSorusu = { malzemeId: null, eksilen: new Map() };
  const sonuc = await yap(soru);
  if (soru.malzemeId === null || !onaydanCokMu(soru.eksilen, onay ?? [])) return sonuc;
  const nolar = await emirNoHaritasi(db, [...soru.eksilen.keys()]);
  const birim = (await malzemeOzeti(db, soru.malzemeId))?.birim ?? null;
  const baskaIs = [...soru.eksilen].map(([is, m]): BaskaIsPayi => ({ uretimEmriId: is, emirNo: emirNoDe(nolar, is) ?? String(is), miktar: bindenMetin(m), birim }));
  throw onayGerekli(baskaIsMetni(baskaIs, eylem), { eylem, baskaIs });
}
