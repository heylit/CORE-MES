import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { adimKararSayaclari, aralikAdetleri, bolunmeAileleri, emirDurumlari, emirlerinIsEmriIdleri, emirlerinKatildigi, uretimEmriOzeti, ustleriyleStoktanOnceKilitle } from '../../uretim-emirleri/disari.ts';
import { ellePayiKullanildi, elleSayimdaKullanildi, partilerdeKalan, payToplami, type Parti } from '../elle-payi-kurallar.ts';
import { binde, hurdaninGirdisi, parcaOncekileri } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { birimi, birimPaylariOku, bolunendenCek, elleGeriAlmaKilidi, ellePayiniGeriCek, firesizIhtiyac, havuzDurumu, kullanilan, tamBolunenler, zinciriKur } from './elle-payi.ts';
import { elleKullanimlari } from './elle-sayimi.ts';
import { type AdimBilgisi, adimBilgileri } from './uretim.ts';

const enCok = (l: readonly bigint[]): bigint => l.reduce((t, x) => (x > t ? x : t), 0n);

interface Sarf { uretimEmriId: number; malzemeId: number }
interface Kullanan extends Sarf { once: bigint; birakilacak: { ham: boolean; kullanilan: bigint }[]; partilerde: bigint; dagitilmis: boolean }
// Elle verileni azaltan işi (geri alma, miktar düzeltme) sarar: kilitler bakiyeden önce alınır, iş bitince bölünenlerin payı ve emrin kendi
// sayımlarında kullanılan denetlenir.
export async function elleGeriAlmayla<T>(
  db: Db, kisiId: number, hareketler: readonly { tur: string; cikisNedeni: string | null; uretimEmriId: number | null; malzemeId: number }[], is: () => Promise<T>,
): Promise<T> {
  const sarflar = new Map(hareketler.flatMap((h) => (h.tur === 'cikis' && h.cikisNedeni === 'uretime_sarf' && h.uretimEmriId !== null
    ? [[`${String(h.uretimEmriId)}:${String(h.malzemeId)}`, { uretimEmriId: h.uretimEmriId, malzemeId: h.malzemeId }] as const] : [])));
  if (sarflar.size === 0) return is();
  const emirler = [...new Set([...sarflar.values()].map((x) => x.uretimEmriId))].sort((a, b) => a - b);
  const katildigi = await ustleriyleStoktanOnceKilitle(db, emirler);
  // Katılmış kola verileni katıldığı emir kullanır.
  const kullanan = (id: number): number => { const k = katildigi.get(id) ?? null; return k === null ? id : kullanan(k); };
  await elleGeriAlmaKilidi(db, [...new Set([...emirler, ...emirler.map(kullanan)])]);
  // Kullanılan işlemden önce okunur: hepsi geri alınınca emirde elle verilen kalmaz, zincir hesabı kurulmaz.
  const kullananlar = new Map<string, Kullanan>();
  for (const x of sarflar.values()) {
    const k = { uretimEmriId: kullanan(x.uretimEmriId), malzemeId: x.malzemeId };
    kullananlar.set(`${String(k.uretimEmriId)}:${String(k.malzemeId)}`, { ...k, once: await elleVerilen(db, k), ...await birakilacak(db, k) });
  }
  const sonuc = await is();
  const paylar = new Map<string, NonNullable<Awaited<ReturnType<typeof ellePayiniGeriCek>>>>();
  for (const x of sarflar.values()) {
    const p = await ellePayiniGeriCek(db, { ...x, kisiId });
    if (p !== null) paylar.set(`${String(kullanan(x.uretimEmriId))}:${String(x.malzemeId)}`, p);
  }
  for (const [anahtar, x] of kullananlar) await kullanilaniDenetle(db, { ...x, kisiId }, paylar.get(anahtar) ?? null);
  return sonuc;
}
const elleVerilen = async (db: Db, x: Sarf): Promise<bigint> => binde((await sorgular.emrinStatusuzSarfi(db, await birimi(db, x.uretimEmriId), x.malzemeId)).elle);

// Sayımda kullanılmış malzeme depoya dönerse stok o kadar fazla görünür (5024). Yalnız bu işlemin büyüttüğü açık reddedilir: açığı önceden olan eski iş kilitlenmez.
// pay: bölünenin sayımda kullandığı için geri çekilemeyen payı; iletisi bölüneni adıyla söyler.
async function kullanilaniDenetle(db: Db, g: Kullanan & { kisiId: number }, pay: Awaited<ReturnType<typeof ellePayiniGeriCek>>): Promise<void> {
  const azalan = g.once - await elleVerilen(db, g);
  if (azalan <= 0n && pay === null) return;
  const birim = await birimi(db, g.uretimEmriId);
  const acik = async (elle: bigint): Promise<bigint> => {
    const { gelen, giden } = await birimPaylariOku(db, birim, g.malzemeId);
    return enCok(g.birakilacak.map((h) => h.kullanilan - (elle + g.partilerde + payToplami(gelen) - (h.ham ? giden.get(null) ?? 0n : payToplami(giden)))));
  };
  const onceki = await acik(g.once);
  const buyuyen = await acik(g.once - azalan) - onceki;
  const eksik = buyuyen <= 0n ? 0n : buyuyen - await bolunendenCek(db, { ...g, birim, acik: buyuyen });
  if (eksik <= 0n && pay === null) return;
  const birimAdi = (await malzemeOzetleri(db, [g.malzemeId])).get(g.malzemeId)?.birim ?? null;
  const tamSayi = await ailedeTamMi(db, g);
  if (pay !== null) throw cakisma(ellePayiKullanildi({ kullananlar: pay.kullananlar, enCok: azalan - enCok([eksik, pay.eksik]), birim: birimAdi, tamSayi }));
  const iptal = (await emirDurumlari(db, [g.uretimEmriId])).get(g.uretimEmriId) === 'iptal';
  throw cakisma(elleSayimdaKullanildi({ kullanilan: enCok(g.birakilacak.map((h) => h.kullanilan)), enCok: azalan - eksik, birim: birimAdi, tamSayi, iptal, dagitilmis: g.dagitilmis }));
}
const ailedeTamMi = async (db: Db, g: Sarf): Promise<boolean> =>
  (await tamBolunenler(db, [...new Set([g.uretimEmriId, ...(await bolunmeAileleri(db, [g.uretimEmriId], true)).map((u) => u.id)])], [g.malzemeId]))(g.malzemeId);
// Emrin sayımlarında elle verilenden kullanılan, parçanın çekildiği hâl başına. Aynı malzeme sonraki hâllerde yeniden sayılır, toplanmaz. ham:
// hammadde hâli; sonraki hâlde bölünene geçmiş parça bu hâlde zaten sayılmıştır, ayrıca düşülmez.
async function sayimdaKullanilan(db: Db, g: Sarf): Promise<Kullanan['birakilacak']> {
  const e = await uretimEmriOzeti(db, g.uretimEmriId);
  if (e?.malzemeNo == null) return [];
  const z = await zinciriKur(db, g.uretimEmriId, e.malzemeNo, { malzemeId: g.malzemeId, kilitle: false, yalnizOku: true });
  if (z === null) return (await elleKullanimlari(db, g.uretimEmriId, e.malzemeNo, g.malzemeId)).map((k) => ({ ham: true, kullanilan: k }));
  const ham = kullanilan((await havuzDurumu(db, z, null))!);
  const sonraki: bigint[] = [];
  for (const havuz of new Set(z.adimlar.filter((a) => a.zincirde && a.kaynak !== null).map((a) => a.kaynak))) {
    const d = await havuzDurumu(db, z, havuz);
    if (d !== null) sonraki.push(kullanilan(d));
  }
  // Parçası üstten işlenmiş gelen işte hammadde hâlinden yalnız aynı malzemeli ayrı girdi çekilir; ikisi ayrı malzemedir.
  const ayri = z.miras !== null && z.miras.havuz !== null;
  return [{ ham: true, kullanilan: ham }, ...sonraki.map((k) => ({ ham: false, kullanilan: ayri ? ham + k : k }))];
}
// Bütünüyle dağıtılmış emrin sayılmış parçası partilerdedir (5070): kullandığı hammaddenin iptal edilmemiş partilere düşeni kalır. Partiye
// doğrudan verilip hammadde ihtiyacından artan onun yerini tutar (partilerde): önce doğru lot partilere verilir, sonra ana işinki geri alınır.
async function birakilacak(db: Db, g: Sarf): Promise<Pick<Kullanan, 'birakilacak' | 'partilerde' | 'dagitilmis'>> {
  const kullanilanlar = await sayimdaKullanilan(db, g);
  if ((await uretimEmriOzeti(db, g.uretimEmriId))?.ustKayit !== true) return { birakilacak: kullanilanlar, partilerde: 0n, dagitilmis: false };
  const ham = enCok(kullanilanlar.filter((h) => h.ham).map((h) => h.kullanilan));
  if (ham <= 0n) return { birakilacak: [], partilerde: 0n, dagitilmis: true };
  const uyeler = await bolunmeAileleri(db, [g.uretimEmriId], true);
  const katilan = await emirlerinKatildigi(db, uyeler.map((u) => u.id));
  const parti = async (ustId: number, iptal: boolean): Promise<Parti[]> => {
    const l: Parti[] = [];
    for (const u of uyeler) {
      if (u.ustId !== ustId || (katilan.get(u.id) ?? null) !== null) continue;
      const kalkti = iptal || u.iptal;
      l.push({
        adet: u.ustKayit ? 0n : BigInt((await uretimEmriOzeti(db, u.id))?.adet ?? 0) * 1000n, iptal: kalkti,
        artan: kalkti ? 0n : await ihtiyactanArtan(db, { uretimEmriId: u.id, malzemeId: g.malzemeId }), altlar: await parti(u.id, kalkti),
      });
    }
    return l;
  };
  const tamSayi = await ailedeTamMi(db, g);
  // Hurda ve red partilere geçmez, ana işin sayımında kalır.
  const { kalan, partilerde } = partilerdeKalan({ kullanilan: ham, kayip: await kullananKayip(db, g), partiler: await parti(g.uretimEmriId, false), tamSayi });
  return { birakilacak: [{ ham: true, kullanilan: kalan }], partilerde, dagitilmis: true };
}
// Malzemeyi kullanıp partilere geçmeyen parça, bin katıyla mamul adedi: hurda, red ve karar bekleyen. Hammaddenin girdiği ilk adımda ve malzemenin
// girdiği adımdan sonra yazılan sayılır; girdiği adımda önceden parça varsa malzemeyi hurda değil yalnız geçen (red dahil) çeker. Malzemenin
// önündeki malzemesiz adımın yalnız hurdası malzemeden düşmüştür.
async function kullananKayip(db: Db, g: Sarf): Promise<bigint> {
  const bilgiler = await adimBilgileri(db, (await emirlerinIsEmriIdleri(db, await birimi(db, g.uretimEmriId))).get(g.uretimEmriId) ?? []);
  const giren = [...bilgiler.values()].find((b) => b.girdiler.some((x) => x.malzemeNo === g.malzemeId));
  if (giren === undefined) return 0n;
  const onde = (b: AdimBilgisi): boolean => b !== giren && b.girdiler.length === 0 && hurdaninGirdisi(b)?.malzemeNo === g.malzemeId;
  const kullananlar = [...bilgiler].filter(([, b]) => b === giren || onde(b) || b.oncekiOpNolari.includes(giren.opNo));
  const adetler = await aralikAdetleri(db, 'is_emri', kullananlar.map(([id]) => id), '-infinity', 'infinity');
  const kararlar = (await adimKararSayaclari(db, [g.uretimEmriId])).get(g.uretimEmriId) ?? [];
  return kullananlar.reduce((t, [id, b]) => {
    const k = kararlar.find((x) => x.isEmriId === id);
    const adet = (b === giren && parcaOncekileri(b).length > 0 ? 0 : adetler.get(id)?.hurda ?? 0) + (onde(b) ? 0 : (k?.red ?? 0) + (k?.kararBekliyor ?? 0));
    return t + BigInt(adet) * 1000n / BigInt(b.emirAdimlari.find((a) => a.opNo === b.opNo)?.adetCarpani ?? 1);
  }, 0n);
}
// Partiye doğrudan verilenin hammadde ihtiyacından artanı.
async function ihtiyactanArtan(db: Db, g: Sarf): Promise<bigint> {
  const birim = await birimi(db, g.uretimEmriId);
  const elle = binde((await sorgular.emrinStatusuzSarfi(db, birim, g.malzemeId)).elle);
  if (elle <= 0n) return 0n;
  const { gelen, giden } = await birimPaylariOku(db, birim, g.malzemeId);
  const artan = elle + (gelen.get(null) ?? 0n) - (giden.get(null) ?? 0n) - ((await firesizIhtiyac(db, g.uretimEmriId)).get(g.malzemeId) ?? 0n);
  return artan <= 0n ? 0n : artan < elle ? artan : elle;
}
