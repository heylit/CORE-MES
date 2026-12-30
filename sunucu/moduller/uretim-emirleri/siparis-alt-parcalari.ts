import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { kalemAltParcaKarari, type AltParcaDugumu, type AltParcaSecimi, type KalemKarari } from '#paylasilan/alt-parca-karari.ts';
import type { EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { emirlerinMalzemeIhtiyaci } from './is-emri-servis.ts';
import { altParcaEklenemedi, altParcalarEklenemedi, stokYetmiyor } from './siparis-acilisi-kurallar.ts';
import type { SiparisAcilisiCozuculeri, SiparisAcilisiRotasi } from './siparis-acilisi.ts';

// 5666: siparişten açılacak emirlerin alt parçaları. Karar paylasilan/alt-parca-karari.ts'tedir; ağaç Rota'dan, serbest stok Stok'tan gelir.
export interface AltParcaIstegi {
  kalemSira: number; malzemeNo: number; emirTuru: EmirTuru; adet: number; rotaId: number | null; secimler?: ReadonlyMap<number, AltParcaSecimi> | undefined;
}
// rota: emrin türüne düşen rota; null ya da revizyonsuzsa emir rota bekler, alt parçası rota yürürlüğe girince belli olur.
export interface AltParcaSonucu { rota: SiparisAcilisiRotasi | null; dugumler: AltParcaDugumu[]; ileti: string | null; karar: KalemKarari | null; uyarilar: string[] }
export interface AltParcaStogu { kod: string; ad: string | null; serbest: number; bekleyen: number }
export interface EskiEmir { emirId: number; kalemSira: number; malzemeNo: number; emirTuru: EmirTuru; rotaId: number | null }

export async function altParcaKararlari(db: Db, c: SiparisAcilisiCozuculeri, istekler: readonly AltParcaIstegi[], g: {
  // Yazan çağıran true verir: aynı anda açılan ikinci sipariş birincinin emirlerini görene dek bekler.
  kilitle: boolean;
  haricEmirler?: readonly number[];
  // Yeniden bağlanan emirler: adımları değişmez, stoktan beklediği parça yetmiyorsa uyarı döner.
  eskiler?: readonly EskiEmir[];
  ekKalemler?: readonly { satirId: number; malzemeNo: number; miktar: number }[];
}): Promise<{ sonuclar: AltParcaSonucu[]; uyarilar: string[]; stok: ReadonlyMap<number, AltParcaStogu> }> {
  const agaclar = new Map<string, { ileti: string | null; dugumler: AltParcaDugumu[] }>();
  const agacAl = async (revizyonId: number, tur: EmirTuru) => {
    const anahtar = `${String(revizyonId)}:${tur}`;
    const a = agaclar.get(anahtar) ?? await c.altParca?.agac(db, revizyonId, tur) ?? { ileti: null, dugumler: [] };
    agaclar.set(anahtar, a);
    return a;
  };
  const okunan = [];
  for (const i of istekler) {
    const rota = await c.turunRotasi(db, i.malzemeNo, i.emirTuru, i.rotaId);
    okunan.push({ i, rota, agac: rota?.revizyonId == null ? null : await agacAl(rota.revizyonId, i.emirTuru) });
  }
  const eskiler = [];
  for (const e of g.eskiler ?? []) {
    const rota = await c.turunRotasi(db, e.malzemeNo, e.emirTuru, e.rotaId);
    const dugumler = rota?.revizyonId == null ? [] : (await agacAl(rota.revizyonId, e.emirTuru)).dugumler;
    if (dugumler.length > 0) eskiler.push({ e, parcalar: new Set(dugumler.map((d) => d.malzemeNo)) });
  }
  const nolar = [...new Set([...okunan.flatMap((o) => o.agac?.dugumler.map((d) => d.malzemeNo) ?? []), ...eskiler.flatMap((e) => [...e.parcalar])])].sort((a, b) => a - b);
  if (nolar.length === 0 || c.altParca === undefined) {
    return { sonuclar: okunan.map(({ i, rota, agac }) => ({ rota, dugumler: [], ileti: agac?.ileti ?? null, karar: null, uyarilar: agac?.ileti == null ? [] : [altParcalarEklenemedi(i.kalemSira, agac.ileti)] })), uyarilar: [], stok: new Map() };
  }
  // Ayırma kilidi değil, yalnız açılışları sıraya sokan ayrı kilit: ayırma kilidi emir numarasından sonra da alınır, burada önce alınsaydı
  // "Stoktan rezerve et" ile açılan emirle karşılıklı beklerdi. Araya giren ayırma sonucu değiştirmez: ayıran emrin ihtiyacı zaten düşülür.
  if (g.kilitle) for (const m of nolar) await islemKilidiAl(db, 'uretim-emirleri.yeni-is-stogu', m);
  const eskiIdler = eskiler.map(({ e }) => e.emirId);
  const okunanStok = await c.altParca.serbest(db, nolar, { haricEmirler: [...(g.haricEmirler ?? []), ...eskiIdler], ekKalemler: g.ekKalemler ?? [] });
  const adlar = await malzemeOzetleri(db, nolar);
  const kod = (m: number): string => adlar.get(m)?.kod ?? `#${String(m)}`;
  const kalan = new Map(nolar.map((m) => [m, okunanStok.get(m)?.serbest ?? 0]));
  const uyarilar: string[] = [];
  const ihtiyaclar = eskiIdler.length === 0 ? new Map<number, null>() : await emirlerinMalzemeIhtiyaci(db, eskiIdler);
  for (const { e, parcalar } of eskiler) {
    const gereken = new Map<number, number>();
    for (const x of ihtiyaclar.get(e.emirId) ?? []) if (parcalar.has(x.malzemeNo)) gereken.set(x.malzemeNo, (gereken.get(x.malzemeNo) ?? 0) + Number(x.brut));
    for (const [m, n] of gereken) {
      const eksik = Math.round((n - Math.max(0, kalan.get(m) ?? 0)) * 1000) / 1000;
      if (eksik > 0) uyarilar.push(stokYetmiyor(e.kalemSira, kod(m), eksik));
      kalan.set(m, (kalan.get(m) ?? 0) - n);
    }
  }
  const sonuclar = okunan.map(({ i, rota, agac }): AltParcaSonucu => {
    if (agac === null) return { rota, dugumler: [], ileti: null, karar: null, uyarilar: [] };
    if (agac.ileti !== null) return { rota, dugumler: [], ileti: agac.ileti, karar: null, uyarilar: [altParcalarEklenemedi(i.kalemSira, agac.ileti)] };
    if (agac.dugumler.length === 0) return { rota, dugumler: [], ileti: null, karar: null, uyarilar: [] };
    const karar = kalemAltParcaKarari(agac.dugumler, i.adet, kalan, i.secimler ?? new Map());
    return {
      rota, dugumler: agac.dugumler, ileti: null, karar,
      uyarilar: [
        ...karar.engeller.map((x) => altParcaEklenemedi(i.kalemSira, kod(x.malzemeNo), x.engel)),
        ...karar.parcalar.filter((x) => x.eksik > 0).map((x) => stokYetmiyor(i.kalemSira, kod(x.malzemeNo), x.eksik)),
      ],
    };
  });
  const stok = new Map(nolar.map((m) => [m, { kod: kod(m), ad: adlar.get(m)?.ad ?? null, serbest: okunanStok.get(m)?.serbest ?? 0, bekleyen: okunanStok.get(m)?.bekleyen ?? 0 }]));
  return { sonuclar, uyarilar, stok };
}
