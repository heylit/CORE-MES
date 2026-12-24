import type { Db } from '#cekirdek/db.ts';
import type { KapanisMaddeBilgisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { emirlerinMalzemeIhtiyaci, uretimEmriOzetleri } from '../uretim-emirleri/disari.ts';
import { girmeyenBitmisler } from './devreye-girmeyen.ts';
import { binde, ihtiyacToplami, kapanisFasonu, kapanisIzlenebilirligi, kapanisStoguIslendi, stoklanirMi } from './kurallar.ts';
import { yalnizGkkKusurati } from './servis/fason-gkk.ts';
import { istasyonArtilari, istasyonEksileri } from './servis/lotsuz-eksi.ts';
import * as sorgular from './sorgular.ts';

// Onaylı kapanışın stok maddeleri (1074 a): Üretim Emirleri bu çözücüleri madde başına kaydeder (bağı kablolama kurar; stok onu
// ithal eder, tersi olmaz). Bulunamayan ya da ürün kartı olmayan (eski) emir haritada yoktur; madde orada 'bilinmiyor' olur.
// Salt okur, yetki denetlemez. Sorgular sırayla atılır: çağıranın işlemindeki tek bağlantıda eşzamanlı koşamaz.
type KapanisDurumlari = Map<number, KapanisMaddeBilgisi>;
function grupla<T extends { uretimEmriId: number }>(satirlar: readonly T[]): Map<number, T[]> {
  const m = new Map<number, T[]>();
  for (const x of satirlar) {
    const l = m.get(x.uretimEmriId);
    if (l === undefined) m.set(x.uretimEmriId, [x]);
    else l.push(x);
  }
  return m;
}

// Emrin stoklu bileşenlerinin brüt ihtiyacı (binde). Hizmet bileşeni stoklanmaz, sayılmaz; kartı okunamayan bileşen stoklu sayılır
// (stokta tamamlamayla aynı). Tanınmayan emir haritada yoktur.
async function stokluIhtiyaclar(db: Db, emirIdleri: readonly number[]): Promise<Map<number, Map<number, bigint>>> {
  const ihtiyaclar = new Map([...(await emirlerinMalzemeIhtiyaci(db, emirIdleri))].flatMap(([id, l]) => (l === null ? [] : [[id, ihtiyacToplami(l.map((m) => ({ malzemeId: m.malzemeNo, brut: m.brut })))] as const])));
  const kartlar = await malzemeOzetleri(db, [...new Set([...ihtiyaclar.values()].flatMap((i) => [...i.keys()]))]);
  for (const ihtiyac of ihtiyaclar.values()) {
    for (const malzemeId of [...ihtiyac.keys()]) {
      const kart = kartlar.get(malzemeId);
      if (kart !== undefined && !stoklanirMi(kart.tur)) ihtiyac.delete(malzemeId);
    }
  }
  return ihtiyaclar;
}

// İzlenebilirlik: refakat kartlarında lot ve sertifika no.
export async function izlenebilirlikDurumlari(db: Db, emirIdleri: readonly number[]): Promise<KapanisDurumlari> {
  const ihtiyaclar = await stokluIhtiyaclar(db, emirIdleri);
  const kartlar = grupla((await sorgular.emirlerinRefakatPartileri(db, [...ihtiyaclar.keys()])).filter((r) => r.durum !== 'iptal'));
  return new Map([...ihtiyaclar].map(([id, ihtiyac]) => [id, kapanisIzlenebilirligi(kartlar.get(id) ?? [], ihtiyac.size > 0)]));
}

// Stoğa işlendi: ürün sağlam adedi kadar girdi, istasyonda emrin eksiden düştüğü açık satır yok (1214 O-5) ve emrin istasyonda kalan artı
// bakiyesi yok (K-2 a, 1386). Tüketim fiilidir, kalan sarf aranmaz (K-1 a, 1385). Sağlamsız emirde giriş gerekmez (1079 a).
export async function stokDurumlari(db: Db, emirIdleri: readonly number[]): Promise<KapanisDurumlari> {
  const emirler = [...(await uretimEmriOzetleri(db, emirIdleri)).values()].flatMap((e) => (e.malzemeNo === null ? [] : [{ ...e, malzemeId: e.malzemeNo }]));
  const saglamli = emirler.filter((e) => e.saglamAdet !== 0);
  const girisler = new Map((await sorgular.emirlerinUretimGirisi(db, saglamli)).map((x) => [x.uretimEmriId, binde(x.miktar)]));
  const girmeyenler = await girmeyenBitmisler(db, saglamli.map((e) => e.id));
  const eksiler = await istasyonEksileri(db, saglamli.map((e) => e.id));
  const artilar = await istasyonArtilari(db, emirler.map((e) => e.id));
  const kartlar = await malzemeOzetleri(db, [...new Set([...eksiler, ...artilar].map((x) => x.malzemeId))]);
  const beklenenler = await uretimEmriOzetleri(db, [...new Set(artilar.flatMap((x) => x.beklenenler))]);
  const kod = (id: number): string => kartlar.get(id)?.kod ?? `#${String(id)}`;
  const emrinEksileri = grupla(eksiler);
  const emrinArtilari = grupla(artilar);
  return new Map(emirler.map((emir) => {
    const eksikler = (emrinEksileri.get(emir.id) ?? []).map((x) => ({
      malzeme: kod(x.malzemeId), konum: x.konumKod, miktar: x.miktar, statulu: x.statuId !== null,
      karsiliklar: x.karsiliklar.map((k) => ({ konum: k.konumKod, miktar: k.miktar })),
    }));
    const kalanlar = (emrinArtilari.get(emir.id) ?? []).map((x) => ({
      malzeme: kod(x.malzemeId), konum: x.konumKod, miktar: x.miktar, statulu: x.statuId !== null,
      ...(x.bekleyen > 0n ? { bekleyen: { miktar: x.bekleyen, isler: x.beklenenler.map((id) => beklenenler.get(id)?.emirNo ?? `#${String(id)}`) } } : {}),
    }));
    return [emir.id, kapanisStoguIslendi({ adet: emir.adet, saglamAdet: emir.saglamAdet, girilen: girisler.get(emir.id) ?? 0n, girmeyen: girmeyenler.get(emir.id) ?? 0, istasyonEksileri: eksikler, istasyonArtilari: kalanlar })];
  }));
}

// Fason (3982): emrin firmada kalan ve karantinada GKK kararı bekleyen parçası (yarı parça dahil).
export async function fasonDurumlari(db: Db, emirIdleri: readonly number[]): Promise<KapanisDurumlari> {
  const idler = [...(await uretimEmriOzetleri(db, emirIdleri)).keys()];
  const satirlar = await sorgular.emirlerinFasonParcalari(db, idler);
  const kartlar = await malzemeOzetleri(db, [...new Set(satirlar.map((x) => x.malzemeId))]);
  const emrinSatirlari = grupla(satirlar);
  for (const x of satirlar) if (binde(x.kararBekliyor) > 0n && await yalnizGkkKusurati(db, x.uretimEmriId, x.malzemeId, binde(x.kararBekliyor))) x.kararBekliyor = '0';
  return new Map(idler.map((id) => [id, kapanisFasonu((emrinSatirlari.get(id) ?? []).map((x) => ({
    malzeme: kartlar.get(x.malzemeId)?.kod ?? `#${String(x.malzemeId)}`, birim: kartlar.get(x.malzemeId)?.birim ?? null,
    firmada: binde(x.firmada), kararBekliyor: binde(x.kararBekliyor),
  })))]));
}
