import type { Db } from '#cekirdek/db.ts';
import { adimKararSayaclari, ayrilanliAdimlar, bolunmeAilesi, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { binde, kararPayi } from '../kurallar.ts';
import { kartlaraDagit, type KartIstegi, type KartPayi, OLCEK_TABANI, type ParcaOlcegi, parcaOlcegi, parcaYerleri } from '../olcum-ayirmasi-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { tekIsinPayi } from './aile-payi.ts';
import { adimParcasi } from './dis-akis.ts';
import { kaliteDegistir } from './hareket.ts';
import { korumali, siraliKilitle } from './ortak.ts';
import { kararIsleyicisi } from './uygunsuzluk-karari.ts';
import { olcumKaydi, tutmaHareketiniYaz } from './tutan.ts';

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
const adetler = (l: readonly { adet: number }[]): number => l.reduce((t, k) => t + k.adet, 0);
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

interface Okuma { parca: { malzemeId: number; statuId: number | null }; olcek: ParcaOlcegi; kartlar: KartIstegi[]; paylar: KartPayi[]; durum: AyrilabilirParca }
async function oku(db: Db, g: OlcumAyirmasiIstegi, kalite: KaliteDurumu): Promise<Okuma | null> {
  const parca = await adimParcasi(db, g.uretimEmriId, g.isEmriId, OLCEK_TABANI * 1000n);
  if (parca === null || parca.miktar <= 0n) return null;
  const olcek = parcaOlcegi(parca.miktar);
  const { adede } = olcek;
  const { anahtar, satirlar } = await emrinSatirlari(db, g.uretimEmriId, parca);
  const y = parcaYerleri(satirlar.filter((s) => s.kaliteDurumu === kalite), binde(await sorgular.emrinSevkEdileni(db, anahtar)));
  const kartlar: KartIstegi[] = [];
  for (const k of g.kartlar) {
    kartlar.push({ ...k, partiler: k.refakatPartisiId === null ? [] : await sorgular.refakatStokPartileri(db, await sorgular.refakatSoyu(db, k.refakatPartisiId)) });
  }
  const paylar = kartlaraDagit(kartlar, y.satirlar, olcek, g.enCok);
  const yerler = new Map<string, bigint>();
  for (const a of paylar.flatMap((p) => p.alinan)) yerler.set(a.satir.konumAd, (yerler.get(a.satir.konumAd) ?? 0n) + a.miktar);
  return {
    parca, olcek, kartlar, paylar, durum: {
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

export interface ParcaKalitesiIstegi extends OlcumAyirmasiIstegi { ayirmaId: number; kisiId: number; kaynak: KaliteDurumu; hedef: KaliteDurumu; aciklama: string }
// Adetler satırlar kilitlendikten sonra yeniden okunur: teslim ve sevk emri kilitlemeden parça alabilir. Emri çağıran kilitlemiştir.
export async function parcaKalitesiniCevir(db: Db, g: ParcaKalitesiIstegi): Promise<AyrilabilirParca & { hareketIdler: number[] }> {
  return korumali(async () => {
    const ilk = await oku(db, g, g.kaynak);
    if (ilk === null) return { ...(await ayrilabilirParca(db, g, g.kaynak)), hareketIdler: [] };
    const { malzemeId, statuId } = ilk.parca;
    // Bekleyenin bir bölümü uygunsuzlukta kırmızı olabilir: açılış ve kapanışla aynı satırlar beklenir.
    if (g.kaynak === 'karar_bekliyor') await sorgular.parcaSatirlariniKilitle(db, [ilk.parca], null);
    else {
      await siraliKilitle(db, ...ilk.paylar.flatMap((p) => p.alinan).flatMap(({ satir: { konumId, partiId } }) =>
        [g.kaynak, g.hedef].map((kaliteDurumu) => ({ malzemeId, statuId, konumId, partiId, kaliteDurumu }))));
    }
    const son = (await oku(db, g, g.kaynak))!;
    const emirNo = (await uretimEmriOzeti(db, g.uretimEmriId))?.emirNo ?? String(g.uretimEmriId);
    const hareketIdler: number[] = [];
    for (const { satir, miktar } of son.paylar.flatMap((p) => p.alinan)) {
      const hareketId = await kaliteDegistir(db, g.kisiId, {
        malzemeId, statuId, konumId: satir.konumId, partiId: satir.partiId, kaynak: g.kaynak, hedef: g.hedef, miktar, uretimEmriId: g.uretimEmriId,
        aciklama: `${g.aciklama} · emir ${emirNo}`,
      });
      // Redde ayırmanın tutması biter: parçayı açılan uygunsuzluk tutar.
      await tutmaHareketiniYaz(db, { ...olcumKaydi(g.ayirmaId), olay: g.hedef === 'karar_bekliyor' ? 'tut' : 'birak', hareketId, kisiId: g.kisiId });
      hareketIdler.push(hareketId);
    }
    if (g.kaynak === 'karar_bekliyor' && g.hedef === 'serbest') await uygunsuzluktakineIsle(db, g, son, emirNo);
    return { ...son.durum, hareketIdler };
  });
}

// 5383: sağlam denen parçanın uygunsuzlukta duranı kırmızı kalır, kapanışta serbest olur. Bulunamayan adet sonraki adımın kullandığı parça da olabilir:
// uygunsuzluktan yalnız adımın kararı verilmemiş öteki bekleyenine yetenden artan işlenir.
async function uygunsuzluktakineIsle(db: Db, g: ParcaKalitesiIstegi, { parca, olcek, kartlar, paylar }: Okuma, emirNo: string): Promise<void> {
  const sahip = tekIsinPayi(g.uretimEmriId), isleyici = await kararIsleyicisi(db, { kisiId: g.kisiId, ...parca, sahip, emirNo, tutan: olcumKaydi(g.ayirmaId), hedef: g.hedef, aciklama: g.aciklama });
  if (!isleyici.uygunsuzlukVar) return;
  const istenen = Math.min(g.enCok, adetler(kartlar));
  const bekleyen = (await adimKararSayaclari(db, [g.uretimEmriId])).get(g.uretimEmriId)?.find((a) => a.isEmriId === g.isEmriId)?.kararBekliyor ?? 0;
  const { satirlar, netler, tasimalar } = await isleyici.oku(sahip);
  const payi = kararPayi(satirlar, netler, tasimalar, g.uretimEmriId, topla(satirlar.map((s) => binde(s.miktar))));
  const artan = topla(payi.map((a) => a.alinan)) - olcek.birim(Math.max(0, bekleyen - istenen));
  if (artan <= 0n) return;
  const eksikler = kartlar.map((k, i) => ({ ...k, adet: k.adet - paylar[i]!.adet }));
  const uygunsuzlukta = payi.flatMap((satir) => (satir.alinan > satir.bekleyen ? [{ satir, miktar: satir.alinan - satir.bekleyen }] : []));
  for (const { satir, miktar } of kartlaraDagit(eksikler, uygunsuzlukta, olcek, Math.min(istenen - adetler(paylar), olcek.adede(artan))).flatMap((p) => p.alinan)) {
    await isleyici.cevir({ ...satir, bekleyen: 0n }, miktar);
  }
}

// Adımın kararını bekleyen parçasını tutan uygunsuzluklar; yoksa boş.
export async function bekleyeniTutanUygunsuzluklar(db: Db, uretimEmriId: number, isEmriId: number): Promise<string[]> {
  const parca = await adimParcasi(db, uretimEmriId, isEmriId, OLCEK_TABANI * 1000n);
  if (parca === null) return [];
  const sahip = tekIsinPayi(uretimEmriId), isleyici = await kararIsleyicisi(db, { kisiId: 0, malzemeId: parca.malzemeId, statuId: parca.statuId, sahip, emirNo: '', tutan: null, hedef: 'serbest', aciklama: '' });
  if (!isleyici.uygunsuzlukVar) return [];
  const { satirlar, netler, tasimalar } = await isleyici.oku(sahip);
  return isleyici.sahipleri(kararPayi(satirlar, netler, tasimalar, uretimEmriId, topla(satirlar.map((s) => binde(s.miktar)))).filter((a) => a.alinan > a.bekleyen));
}
