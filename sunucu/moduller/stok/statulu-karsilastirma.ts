import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { StatuluKarsilastirmaCevabi } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { emirDurumlari, emirNolari } from '../uretim-emirleri/disari.ts';
import { elleAnahtari, karsilastirmaHesapla, type SurecKaynagi } from './karsilastirma-kurallar.ts';
import { binde, bindenMetin, sahipsizStatuluHesapla } from './kurallar.ts';
import { elleVerilenleriOku } from './servis/uretim.ts';
import * as sorgular from './sorgular.ts';

// Rota adımı ve emir ilerlemesi Reçete ve Rota'nındır; o modül stoğu okuduğu için kaynak kablolamada kaydedilir.
export type SurecKaynagiCozucusu = (db: Db, kullanici: Kullanici) => Promise<SurecKaynagi>;
let surecKaynagi: SurecKaynagiCozucusu | null = null;
export function surecKaynagiCozucusu(c: SurecKaynagiCozucusu): void { surecKaynagi = c; }

// Sayımın istediği ile stoktan gerçekte çekilen arasındaki fark, elle verilenin sayımda yeniden düşülmeyen kısmıdır (kurallar.ts havuzPayi).
async function elleGecenler(db: Db, kaynak: SurecKaynagi): Promise<Map<string, bigint>> {
  const ciftler = new Map((kaynak.surec?.satirlar ?? []).flatMap((s) => s.emirler.flatMap((e) => e.kok.emirler.map((id) => [elleAnahtari(id, e.tasinan.malzemeNo), { id, malzemeNo: e.tasinan.malzemeNo }] as const))));
  const elle = await elleVerilenleriOku(db, [...new Set([...ciftler.values()].map((c) => c.id))]);
  return new Map([...ciftler].flatMap(([anahtar, c]) => {
    const v = elle.girdi(c.id, c.malzemeNo);
    if (v === undefined) return [];
    const gecen = (v.sayilan ?? v.cekilen) - v.cekilen;
    return gecen > 0n && v.elle > 0n ? [[anahtar, gecen < v.elle ? gecen : v.elle] as const] : [];
  }));
}

export async function statuluKarsilastirma(db: Db, kullanici: Kullanici): Promise<StatuluKarsilastirmaCevabi> {
  const kaynak: SurecKaynagi = surecKaynagi === null ? { statuler: [], surec: null } : await surecKaynagi(db, kullanici);
  const stoklar = (await sorgular.statuluStoklar(db)).map((s) => ({ ...s, miktar: binde(s.miktar) }));
  const malzemeler = [...new Set(stoklar.map((s) => s.malzemeId))];
  const rezerveler = (malzemeler.length === 0 ? [] : await sorgular.rezerveler(db, malzemeler)).flatMap((r) => (r.statuId === null ? [] : [{ ...r, statuId: r.statuId }]));
  const durumlar = await emirDurumlari(db, [...new Set(rezerveler.map((r) => r.uretimEmriId))]);
  const satirlar = karsilastirmaHesapla({
    stoklar, kaynak, elleVerilenler: await elleGecenler(db, kaynak), izler: malzemeler.length === 0 ? [] : await sorgular.statuSonHareketleri(db, malzemeler),
    sahipsizler: sahipsizStatuluHesapla(stoklar, rezerveler.map((r) => ({ malzemeId: r.malzemeId, statuId: r.statuId, miktar: binde(r.miktar), emirDurumu: durumlar.get(r.uretimEmriId) ?? null }))),
  });
  const kartlar = await malzemeOzetleri(db, [...new Set(satirlar.flatMap((s) => [s.malzemeId, ...(s.urunId === null ? [] : [s.urunId])]))]);
  const nolar = await emirNolari(db, [...new Set(satirlar.flatMap((s) => (s.kaynakEmirId === null ? [] : [s.kaynakEmirId])))]);
  const metin = (b: bigint | null): string | null => (b === null ? null : bindenMetin(b));
  return {
    emirGorunur: kaynak.surec !== null,
    satirlar: satirlar.map((s) => {
      const kart = kartlar.get(s.malzemeId);
      return {
        anahtar: s.anahtar, malzemeId: s.malzemeId, malzemeKod: kart?.kod ?? null, malzemeAd: kart?.ad ?? null, birim: kart?.birim ?? null,
        urunKod: s.urunId === null ? null : kartlar.get(s.urunId)?.kod ?? null, opNo: s.opNo, statuler: s.statuler,
        depoda: metin(s.depoda), emirlere: metin(s.emirlere), fark: metin(s.fark), sahipsiz: metin(s.sahipsiz), kararBekleyen: metin(s.kararBekleyen), elleVerilen: metin(s.elleVerilen), neden: s.neden,
        emirler: s.emirler.map((e) => ({ ...e, miktar: bindenMetin(e.miktar) })),
        kaynakEmir: s.kaynakEmirId === null ? null : { id: s.kaynakEmirId, no: nolar.get(s.kaynakEmirId) ?? null }, sonHareket: s.sonHareket,
      };
    }),
  };
}
