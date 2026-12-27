import type { Db } from '#cekirdek/db.ts';
import { ayrilanliAdimlar, bolunmeAilesi, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { binde } from '../kurallar.ts';
import { kartlaraDagit, type KartPayi, OLCEK_TABANI, parcaOlcegi, parcaYerleri } from '../olcum-ayirmasi-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { adimParcasi } from './dis-akis.ts';
import { kaliteDegistir } from './hareket.ts';
import { korumali, siraliKilitle } from './ortak.ts';

// 4877 D3c: sınır dışı ölçüm yüzünden ayrılan parça yerinden oynamaz, kalitesi değişir. Emrin kendi parçasıdır: aynı satırda duran başka emrin
// parçasına dokunulmaz.
export interface KartAdedi { refakatPartisiId: number | null; adet: number }
export interface OlcumAyirmasiIstegi {
  uretimEmriId: number; isEmriId: number;
  // Kart başına istenen, sırayla dağıtılır. Adımın istemediği kartı da 0 adetle gelir: onun lotu başka karta verilmez.
  kartlar: readonly KartAdedi[];
  // Kartların toplamı bunu aşmaz.
  enCok: number;
}
export interface AyrilabilirParca {
  // Adımın parçası stokta izlenmiyorsa sayım tek başına ayrılır.
  izleniyor: boolean; kartlar: KartAdedi[]; yerler: { yer: string; adet: number }[]; yolda: number; fasonda: number; sevkte: number; numunede: number;
  // Aynı istasyonda, istenen kartların almadığı parça: başka lotundur.
  lotta: number;
}

const topla = (l: readonly bigint[]): bigint => l.reduce((t, n) => t + n, 0n);
// Stokta izlenmeyen parçada yalnız adet sınırlanır.
const sinirla = (kartlar: readonly KartAdedi[], enCok: number): KartAdedi[] => {
  let kalan = enCok;
  return kartlar.map((k) => { const adet = Math.max(0, Math.min(k.adet, kalan)); kalan -= adet; return { ...k, adet }; });
};

async function emrinSatirlari(db: Db, uretimEmriId: number, parca: { malzemeId: number; statuId: number | null }) {
  const aile = await bolunmeAilesi(db, uretimEmriId);
  const birimId = aile.find((a) => a.emirId === uretimEmriId)?.birimId ?? uretimEmriId;
  const emirler = [...new Set([uretimEmriId, ...aile.flatMap((a) => (a.birimId === birimId ? [a.emirId] : []))])];
  const anahtar = { malzemeId: parca.malzemeId, statuId: parca.statuId, emirler };
  return { anahtar, satirlar: await sorgular.emrinParcaSatirlari(db, { ...anahtar, aile }) };
}

interface Okuma { parca: { malzemeId: number; statuId: number | null }; paylar: KartPayi[]; durum: AyrilabilirParca }
async function oku(db: Db, g: OlcumAyirmasiIstegi, kalite: KaliteDurumu): Promise<Okuma | null> {
  const parca = await adimParcasi(db, g.uretimEmriId, g.isEmriId, OLCEK_TABANI * 1000n);
  if (parca === null || parca.miktar <= 0n) return null;
  const olcek = parcaOlcegi(parca.miktar);
  const { adede } = olcek;
  const { anahtar, satirlar } = await emrinSatirlari(db, g.uretimEmriId, parca);
  const y = parcaYerleri(satirlar.filter((s) => s.kaliteDurumu === kalite), binde(await sorgular.emrinSevkEdileni(db, anahtar)));
  const kartlar = [];
  for (const k of g.kartlar) {
    kartlar.push({ ...k, partiler: k.refakatPartisiId === null ? [] : await sorgular.refakatStokPartileri(db, await sorgular.refakatSoyu(db, k.refakatPartisiId)) });
  }
  const paylar = kartlaraDagit(kartlar, y.satirlar, olcek, g.enCok);
  const yerler = new Map<string, bigint>();
  for (const a of paylar.flatMap((p) => p.alinan)) yerler.set(a.satir.konumAd, (yerler.get(a.satir.konumAd) ?? 0n) + a.miktar);
  return {
    parca, paylar, durum: {
      izleniyor: true, kartlar: paylar.map(({ refakatPartisiId, adet }) => ({ refakatPartisiId, adet })), yerler: [...yerler].map(([yer, m]) => ({ yer, adet: adede(m) })),
      yolda: adede(y.yolda), fasonda: adede(y.fasonda), sevkte: adede(y.sevkte), numunede: adede(y.numunede),
      lotta: adede(topla(y.satirlar.map((x) => x.miktar)) - topla(paylar.flatMap((p) => p.alinan.map((a) => a.miktar)))),
    },
  };
}

export async function ayrilabilirParca(db: Db, g: OlcumAyirmasiIstegi, kalite: KaliteDurumu = 'serbest'): Promise<AyrilabilirParca> {
  return (await oku(db, g, kalite))?.durum ?? { izleniyor: false, kartlar: sinirla(g.kartlar, g.enCok), yerler: [], yolda: 0, fasonda: 0, sevkte: 0, numunede: 0, lotta: 0 };
}

// Partide, sınır dışı ölçümle ayrılmış ve kararı verilmemiş parça var mı.
export async function ayrilanBekleyenPartiMi(db: Db, partiId: number): Promise<boolean> {
  for (const { uretimEmriId, isEmriId } of await ayrilanliAdimlar(db)) {
    const parca = await adimParcasi(db, uretimEmriId, isEmriId, OLCEK_TABANI * 1000n);
    if (parca === null || parca.miktar <= 0n) continue;
    const { satirlar } = await emrinSatirlari(db, uretimEmriId, parca);
    if (satirlar.some((s) => s.partiId === partiId && s.kaliteDurumu === 'karar_bekliyor')) return true;
  }
  return false;
}

export interface ParcaKalitesiIstegi extends OlcumAyirmasiIstegi { kisiId: number; kaynak: KaliteDurumu; hedef: KaliteDurumu; aciklama: string }
// Adetler satırlar kilitlendikten sonra yeniden okunur: teslim ve sevk emri kilitlemeden parça alabilir. Emri çağıran kilitlemiştir.
export async function parcaKalitesiniCevir(db: Db, g: ParcaKalitesiIstegi): Promise<AyrilabilirParca & { hareketIdler: number[] }> {
  return korumali(async () => {
    const ilk = await oku(db, g, g.kaynak);
    if (ilk === null) return { ...(await ayrilabilirParca(db, g, g.kaynak)), hareketIdler: [] };
    const { malzemeId, statuId } = ilk.parca;
    await siraliKilitle(db, ...ilk.paylar.flatMap((p) => p.alinan).flatMap(({ satir: { konumId, partiId } }) =>
      [g.kaynak, g.hedef].map((kaliteDurumu) => ({ malzemeId, statuId, konumId, partiId, kaliteDurumu }))));
    const son = (await oku(db, g, g.kaynak))!;
    const emir = await uretimEmriOzeti(db, g.uretimEmriId);
    const hareketIdler: number[] = [];
    for (const { satir, miktar } of son.paylar.flatMap((p) => p.alinan)) {
      hareketIdler.push(await kaliteDegistir(db, g.kisiId, {
        malzemeId, statuId, konumId: satir.konumId, partiId: satir.partiId, kaynak: g.kaynak, hedef: g.hedef, miktar, uretimEmriId: g.uretimEmriId,
        aciklama: `${g.aciklama} · emir ${emir?.emirNo ?? String(g.uretimEmriId)}`,
      }));
    }
    return { ...son.durum, hareketIdler };
  });
}
