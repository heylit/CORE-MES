import type { Db } from '#cekirdek/db.ts';
import { bolunmeAileleri, emirAdimlari, emirDurumlari, emirlerinBirlesmisKollari, emirlerinMalzemeIhtiyaci, hataliAdimlarinAsilOpNosu } from '../../uretim-emirleri/disari.ts';
import { EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { BITIS_GERI_ALINDI_NEDENI, BOSTA_KALMADI_NEDENI, EMIR_BITTI_NEDENI, binde, bindenMetin, ihtiyacToplami } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { devirleGelenler } from './devirle-gelen.ts';
import { acikAdimIhtiyaci, agactaVerilen, kapananIhtiyac, type AgacUyesi } from '../verilen-kurallar.ts';

const ACIK_DURUMLAR: readonly string[] = EMIR_DURUMLARI.filter((d) => d !== 'bitti' && d !== 'iptal');
type Miktarlar = Omit<AgacUyesi, 'id' | 'ustId' | 'ihtiyac'> & { bitende: bigint; elle: bigint; tasinan: bigint; getirilenBiten: bigint };
const BOS: Miktarlar = { cekilen: 0n, elde: 0n, birakilan: 0n, bitende: 0n, elle: 0n, tasinan: 0n, getirilenBiten: 0n };

// 5023: emirlere verilmiş malzeme, ihtiyaçla karşılaştırmak için: ham malzemeyi çeken emre yazılır (kural verilen-kurallar.ts). Emrin bütün
// bölünme ağacı okunur (bitmiş işler dahil); katılmış kol katıldığı emirle bir sayılır. Yalnız istenen emirler döner. Yetki denetlemez.
// miktar ihtiyaçtan düşülendir; kapanan, içinde gerçekten verilmemiş ama çeken adım bittiği için artık istenmeyen kısımdır.
export const ihtiyacaVerilen = async (db: Db, emirIdler: readonly number[]): Promise<Verilen[]> => (await verilenHesabi(db, emirIdler)).verilenler;

// 5028: emre serbest stoktan ayrılacak ham malzeme (malzeme -> emir -> miktar). Karşılanmamış ihtiyacı aşmaz ve yalnız bitmemiş adımların henüz
// çekmediği kadardır: malzemeyi çeken adımı bitmiş işte (dağıtılmış ana emir dahil) kaybolan işlenmiş parçadır, ham malzemeyi kimse çekmez.
// Ayrılan önce okunur: arada sayılan parça iki okumada da görünür, bekleyen fazla değil az çıkar.
export async function hamBekleyenler(db: Db, emirIdler: readonly number[], malzemeId?: number): Promise<Map<number, Map<number, bigint>>> {
  const sonuc = new Map<number, Map<number, bigint>>();
  for (const x of await hamIhtiyaclari(db, emirIdler, malzemeId)) {
    const bekleyen = x.istenen - x.ayrilan;
    if (bekleyen > 0n) sonuc.set(x.malzemeId, (sonuc.get(x.malzemeId) ?? new Map<number, bigint>()).set(x.emirId, bekleyen));
  }
  return sonuc;
}
// 5162: sayımı geri alınan malzeme, emrin henüz isteyeceği kadar ona ayrılı kalır; fazla sayılmış parçanınki serbest kalır. Yalnız bu
// düzeltmenin artırdığı ayırma azaltılır: önceden ayrılmış olana dokunulmaz.
export async function geriDonenAyirmayiSinirla(db: Db, emirId: number, geriAl: () => Promise<void>): Promise<void> {
  const malzemeler = [...new Set(((await emirlerinMalzemeIhtiyaci(db, [emirId])).get(emirId) ?? []).map((x) => x.malzemeNo))];
  const oku = async (): Promise<Map<number, bigint>> =>
    new Map((await sorgular.rezerveler(db, malzemeler)).filter((r) => r.statuId === null && r.uretimEmriId === emirId).map((r) => [r.malzemeId, binde(r.miktar)]));
  const once = malzemeler.length === 0 ? new Map<number, bigint>() : await oku();
  await geriAl();
  if (malzemeler.length === 0) return;
  const artan = [...await oku()].map(([m, miktar]) => [m, miktar - (once.get(m) ?? 0n)] as const).filter(([, n]) => n > 0n);
  if (artan.length === 0) return;
  const istenen = new Map((await hamIhtiyaclari(db, [emirId])).map((x) => [x.malzemeId, x]));
  for (const [malzemeId, n] of artan) {
    const x = istenen.get(malzemeId);
    const fazla = x === undefined ? 0n : x.ayrilan - (x.istenen > 0n ? x.istenen : 0n);
    if (fazla > 0n) await sorgular.rezerveAzalt(db, { malzemeId, statuId: null, uretimEmriId: emirId, miktar: bindenMetin(fazla < n ? fazla : n) });
  }
}
export async function hamIhtiyaclari(db: Db, emirIdler: readonly number[], malzemeId?: number): Promise<{ emirId: number; malzemeId: number; istenen: bigint; ayrilan: bigint }[]> {
  const ihtiyaclar = await emirlerinMalzemeIhtiyaci(db, emirIdler);
  const malzemeler = [...new Set([...ihtiyaclar.values()].flatMap((l) => (l ?? []).map((x) => x.malzemeNo)))].filter((m) => malzemeId === undefined || m === malzemeId);
  const sonuc: { emirId: number; malzemeId: number; istenen: bigint; ayrilan: bigint }[] = [];
  if (malzemeler.length === 0) return sonuc;
  const ham = new Map((await sorgular.rezerveler(db, malzemeler)).filter((r) => r.statuId === null).map((r) => [`${String(r.uretimEmriId)}:${String(r.malzemeId)}`, binde(r.miktar)]));
  const { verilenler, acikAdimlarin } = await verilenHesabi(db, emirIdler);
  const verilen = new Map(verilenler.map((v) => [`${String(v.emirId)}:${String(v.malzemeId)}`, binde(v.miktar)]));
  for (const [emirId, l] of ihtiyaclar) {
    // Tamamlamadaki ihtiyaçla aynı yuvarlanır; yoksa tam rezerve görünen emir tamamlamada 0,001 eksik çıkar.
    for (const [m, gereken] of ihtiyacToplami((l ?? []).map((x) => ({ malzemeId: x.malzemeNo, brut: x.brut })))) {
      if (malzemeId !== undefined && m !== malzemeId) continue;
      const anahtar = `${String(emirId)}:${String(m)}`;
      const kalan = gereken - (verilen.get(anahtar) ?? 0n);
      const acik = acikAdimlarin(emirId, m);
      sonuc.push({ emirId, malzemeId: m, istenen: kalan < acik ? kalan : acik, ayrilan: ham.get(anahtar) ?? 0n });
    }
  }
  return sonuc;
}

interface Verilen { emirId: number; malzemeId: number; miktar: string; kapanan: string }
async function verilenHesabi(db: Db, emirIdler: readonly number[]): Promise<{ verilenler: Verilen[]; acikAdimlarin: (emirId: number, malzemeId: number) => bigint }> {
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
  topla('birakilan', (await sorgular.emirlerinKapanistaBirakilani(db, idler, { bitti: EMIR_BITTI_NEDENI, geri: BITIS_GERI_ALINDI_NEDENI, kalmadi: BOSTA_KALMADI_NEDENI })).filter((x) => durumlar.get(x.emirId) === 'bitti' || hedef.has(x.emirId)));

  const ihtiyaclar = await emirlerinMalzemeIhtiyaci(db, idler);
  // İşlenmiş hâle geçiş hareketi iş emrini taşımaz: malzemeyi isteyen ilk adımındır.
  const ilkOp = (id: number, malzemeId: number): number => Math.min(...(ihtiyaclar.get(id) ?? []).filter((s) => s.malzemeNo === malzemeId).map((s) => s.opNo));
  // 5199: hatalı ayrılan parçanın çektiği, kendi kalite ya da rework adımına yazılır; malzemeyi isteyen, ayrıldığı adımdır.
  const asilOpu = new Map((await hataliAdimlarinAsilOpNosu(db, [...new Set(cekilen.flatMap((x) => x.isEmriId ?? []))])).map((a) => [a.isEmriId, a.opNo]));
  topla('bitende', cekilen.filter((x) => {
    const id = kendisi(x.emirId);
    const op = x.isEmriId === null ? undefined : asilOpu.get(x.isEmriId) ?? adimOpu.get(x.isEmriId);
    return bitenOplar.has(`${String(id)}:${String(op ?? ilkOp(id, x.malzemeId))}`);
  }));

  for (const d of await devirleGelenler(db, idler)) {
    const yaz = (emirId: number, isaret: bigint, alan: keyof Miktarlar, x: { malzemeId: number; miktar: bigint }) => topla(alan, [{ emirId, malzemeId: x.malzemeId, miktar: bindenMetin(isaret * x.miktar) }]);
    if (idler.includes(d.yeniEmirId)) {
      for (const x of d.gorunmeyen) { yaz(d.yeniEmirId, 1n, 'cekilen', x); yaz(d.yeniEmirId, 1n, 'elde', x); }
      for (const x of d.getirilen) if (bitenOplar.has(`${String(kendisi(d.yeniEmirId))}:${String(x.opNo)}`)) yaz(d.yeniEmirId, 1n, 'getirilenBiten', x);
      for (const x of d.tasinan) yaz(d.yeniEmirId, 1n, 'tasinan', x);
    }
    // Yeniden açılan eski iş, verdiği parçayı yeniden yapar.
    if (idler.includes(d.eskiEmirId) && ACIK_DURUMLAR.includes(durumlar.get(d.eskiEmirId) ?? '')) for (const x of d.gorunmeyen) yaz(d.eskiEmirId, -1n, 'elde', x);
  }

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
  const istenen = new Set(emirIdler);
  const verilenler = agaclar.flatMap(({ malzemeId, uyeler }) => {
    const verilen = agactaVerilen(uyeler.map((u) => ({ ...u, ihtiyac: ihtiyac(u.id, malzemeId, false) })));
    return uyeler.filter((u) => istenen.has(u.id)).flatMap((u) => {
      const kapanan = kapananIhtiyac(ihtiyac(u.id, malzemeId, true), u.bitende, u.elle + u.getirilenBiten);
      const miktar = verilen.get(u.id)! + kapanan;
      return miktar === 0n ? [] : [{ emirId: u.id, malzemeId, miktar: bindenMetin(miktar), kapanan: bindenMetin(kapanan) }];
    });
  });
  const acikAdimlarin = (id: number, malzemeId: number): bigint => {
    const { cekilen: c, bitende, elle, tasinan, getirilenBiten } = miktarlar.get(malzemeId)?.get(id) ?? BOS;
    return acikAdimIhtiyaci({ ihtiyac: ihtiyac(id, malzemeId, false), biten: ihtiyac(id, malzemeId, true), cekilen: c + tasinan, bitende: bitende + getirilenBiten, elle });
  };
  return { verilenler, acikAdimlarin };
}
