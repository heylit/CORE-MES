import type { Db } from '#cekirdek/db.ts';
import { bolunmeAileleri, emirAdimlari, emirDurumlari, emirlerinBirlesmisKollari, emirlerinMalzemeIhtiyaci } from '../../uretim-emirleri/disari.ts';
import { aileYuvarlamaFazlasi, EMIR_BITTI_NEDENI, binde, bindenMetin, ihtiyacToplami } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { agactaVerilen, kapananIhtiyac, yuvarlamadanKapanan, type AgacUyesi } from '../verilen-kurallar.ts';

type Miktarlar = Omit<AgacUyesi, 'id' | 'ustId' | 'ihtiyac'> & { bitende: bigint; elle: bigint };
const BOS: Miktarlar = { cekilen: 0n, elde: 0n, birakilan: 0n, bitende: 0n, elle: 0n };

// 5023: emirlere verilmiş malzeme, ihtiyaçla karşılaştırmak için: ham malzemeyi çeken emre yazılır (kural verilen-kurallar.ts). Emrin bütün
// bölünme ağacı okunur (bitmiş işler dahil); katılmış kol katıldığı emirle bir sayılır. Yalnız istenen emirler döner. Yetki denetlemez.
// miktar ihtiyaçtan düşülendir; kapanan, içinde gerçekten verilmemiş ama çeken adım bittiği için artık istenmeyen kısımdır.
export async function ihtiyacaVerilen(db: Db, emirIdler: readonly number[]): Promise<{ emirId: number; malzemeId: number; miktar: string; kapanan: string }[]> {
  const aile = await bolunmeAileleri(db, emirIdler, true);
  const ustler = new Map(aile.map((u) => [u.id, u.ustId]));
  const idler = [...new Set([...emirIdler, ...ustler.keys()])];
  const hedef = new Map<number, number>();
  // En son katılınan emir: katılan kolun katıldığı da başkasına katılmış olabilir.
  const kollar = await emirlerinBirlesmisKollari(db, idler);
  for (const [emirId, l] of kollar) if (![...kollar.values()].some((x) => x.includes(emirId))) for (const k of l) hedef.set(k, emirId);
  const kendisi = (id: number): number => hedef.get(id) ?? id;
  const kok = (id: number): number => { let k = id; for (let u = ustler.get(k) ?? null; u !== null; u = ustler.get(k) ?? null) k = u; return k; };

  const adimlar = await emirAdimlari(db, idler);
  const adimOpu = new Map(adimlar.map((a) => [a.isEmriId, a.opNo]));
  const bitenOplar = new Set(adimlar.filter((a) => a.durum === 'tamam').map((a) => `${String(a.uretimEmriId)}:${String(a.opNo)}`));

  const miktarlar = new Map<number, Map<number, Miktarlar>>();
  const topla = (alan: keyof Miktarlar, l: readonly { emirId: number; malzemeId: number; miktar: string }[]): void => {
    for (const x of l) {
      const id = kendisi(x.emirId);
      const m = miktarlar.get(x.malzemeId) ?? new Map<number, Miktarlar>();
      const s = m.get(id) ?? BOS;
      m.set(id, { ...s, [alan]: s[alan] + binde(x.miktar) });
      miktarlar.set(x.malzemeId, m);
    }
  };
  const pay = await sorgular.emirlerinEllePayi(db, idler);
  const cekilen = await sorgular.emirlerinHamdanCekileni(db, idler);
  topla('cekilen', cekilen);
  topla('cekilen', pay);
  topla('elle', pay);
  topla('elde', await sorgular.emirlerinNetSarfi(db, idler));
  topla('elde', pay);
  topla('elde', await sorgular.emirlerinZincirdekiMiktari(db, idler));
  // Yeniden açılan işin bırakılanı yine gerekir; kapanmış ya da katılmış işinki gerekmez.
  const durumlar = await emirDurumlari(db, idler);
  topla('birakilan', (await sorgular.emirlerinKapanistaBirakilani(db, idler, EMIR_BITTI_NEDENI)).filter((x) => durumlar.get(x.emirId) === 'bitti' || hedef.has(x.emirId)));

  const ihtiyaclar = await emirlerinMalzemeIhtiyaci(db, idler);
  // İşlenmiş hâle geçiş hareketi iş emrini taşımaz: malzemeyi isteyen ilk adımındır.
  const ilkOp = (id: number, malzemeId: number): number => Math.min(...(ihtiyaclar.get(id) ?? []).filter((s) => s.malzemeNo === malzemeId).map((s) => s.opNo));
  topla('bitende', cekilen.filter((x) => {
    const id = kendisi(x.emirId);
    return bitenOplar.has(`${String(id)}:${String((x.isEmriId === null ? undefined : adimOpu.get(x.isEmriId)) ?? ilkOp(id, x.malzemeId))}`);
  }));

  const agaclar: { malzemeId: number; uyeler: (Omit<AgacUyesi, 'ihtiyac'> & Miktarlar)[] }[] = [];
  for (const [malzemeId, m] of miktarlar) {
    const kokle = new Map<number, (Omit<AgacUyesi, 'ihtiyac'> & Miktarlar)[]>();
    for (const [id, s] of m) kokle.set(kok(id), [...(kokle.get(kok(id)) ?? []), { id, ustId: ustler.get(id) ?? null, ...s }]);
    // Elinde malzeme görünmeyen üst de ağacın üyesidir: artan ona da yazılabilir.
    for (const uyeler of kokle.values()) {
      for (const u of uyeler) if (u.ustId !== null && !uyeler.some((x) => x.id === u.ustId)) uyeler.push({ id: u.ustId, ustId: ustler.get(u.ustId) ?? null, ...BOS });
      agaclar.push({ malzemeId, uyeler });
    }
  }
  const ihtiyac = (id: number, malzemeId: number, yalnizBiten: boolean): bigint => ihtiyacToplami((ihtiyaclar.get(id) ?? [])
    .filter((s) => !yalnizBiten || bitenOplar.has(`${String(id)}:${String(s.opNo)}`)).map((s) => ({ malzemeId: s.malzemeNo, brut: s.brut }))).get(malzemeId) ?? 0n;
  // 5038: bölünmüş işler kendi ihtiyacını ayrı yuvarlar; ağacın toplamından fazla ettikleri küsurat çekilmez, eksik de sayılmaz.
  const agacFazlasi = (kokId: number, malzemeId: number): bigint => aileYuvarlamaFazlasi(idler.filter((id) => !hedef.has(id) && kok(id) === kokId)
    .flatMap((id) => (ihtiyaclar.get(id) ?? []).filter((s) => s.malzemeNo === malzemeId).map((s) => ({ adet: 1000n, miktar: s.brut }))));
  const istenen = new Set(emirIdler);
  return agaclar.flatMap(({ malzemeId, uyeler }) => {
    const verilen = agactaVerilen(uyeler.map((u) => ({ ...u, ihtiyac: ihtiyac(u.id, malzemeId, false) })));
    const biten = new Map(uyeler.map((u) => [u.id, kapananIhtiyac(ihtiyac(u.id, malzemeId, true), u.bitende, u.elle)]));
    const kusurat = uyeler.length === 1 ? new Map<number, bigint>() : yuvarlamadanKapanan(
      uyeler.map((u) => ({ id: u.id, verilen: verilen.get(u.id)!, eksik: ihtiyac(u.id, malzemeId, false) - verilen.get(u.id)! - biten.get(u.id)! })), agacFazlasi(kok(uyeler[0]!.id), malzemeId));
    return uyeler.filter((u) => istenen.has(u.id)).flatMap((u) => {
      const kapanan = biten.get(u.id)! + (kusurat.get(u.id) ?? 0n);
      const miktar = verilen.get(u.id)! + kapanan;
      return miktar === 0n ? [] : [{ emirId: u.id, malzemeId, miktar: bindenMetin(miktar), kapanan: bindenMetin(kapanan) }];
    });
  });
}
