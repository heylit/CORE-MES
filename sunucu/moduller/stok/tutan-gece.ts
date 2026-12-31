import { setImmediate as siraBirak } from 'node:timers/promises';
import type { Db, Veritabani } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { isBekliyor, type IsBekliyor } from '#cekirdek/zamanlayici.ts';
import type { KaliteDurumu, TutanKaydiFarki, TutanKaydiKarti } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { hataliKayitlariOku } from '../uretim-emirleri/disari.ts';
import { ayarAcikMi, GECE_IS_KARSILASTIRMA_SAATI } from './gece-karsilastirma.ts';
import { DONEN_PARCA_BEKLER, DONEN_PARCA_RETI, ONCEKI_KARARI_BEKLER } from './gecen-karar-kurallar.ts';
import { binde, bindenMetin } from './kurallar.ts';
import { dilimleriAyrintiliIsle, type IslemeOzeti, type IslenenMalzeme, yutulanHata, yutulaniDus } from './servis/tutan.ts';
import * as sorgular from './sorgular.ts';
import { payYerAdlari } from './sorgular/pay/sorgular.ts';
import * as tutan from './sorgular/tutan/sorgular.ts';
import { type AcikSatir, artArdaTemiz, type BilinenSatir, geceDurumu, geceFarklari, type GeceDurumu, type GeceFarki, type GeceYeri, hataliPaylari, type HataliPayi, KAPANIS_SINIFLARI, kapanisiKiyasla, type KapanisSinifi, kontrolsuzAcilan } from './tutan-gece-kurallar.ts';

// 5563 3b-1c: tutma kaydı her gece işlenir ve stokla karşılaştırılır. Stok hareketi yazılmaz, hiçbir kural sonucu okumaz. Sonuç tablodadır: art arda temiz
// gece sayısı sunucu yeniden başlayınca kaybolmaz.
export const ISLEME_SURESI_MS = 10 * 60_000;
export const FARK_SINIRI = 20;
const SUREC_BASI = Date.now() - process.uptime() * 1000;
// Tutulan kaliteye bir kaydın tutması yazılmadan geçen yollar.
const OLAYSIZ_NOTLAR = [ONCEKI_KARARI_BEKLER.trim(), DONEN_PARCA_RETI, DONEN_PARCA_BEKLER];

interface SaklananYer { m: number; k: number; p: number | null; s: number | null; q: string }
interface SaklananBilinen {
  satirlar: (SaklananYer & { once: string; olaysiz: string })[]; bilinmeyen: { m: number; miktar: string }[];
  // islenen: bu gecenin gördüğü son işleme satırı. Karşılaştırılamayan malzemenin girişleri ve işleme sayıları kaldığı yerden okunur; ilk: hiç karşılaştırılmadı.
  islenen: number;
  bekleyen: { m: number; son: number; islenen: number; ilk: boolean }[];
  // Kapanışta kararı verilemediği için açılmış, kayıtta bekleyen parça.
  acik: (SaklananYer & { miktar: string })[];
}
const yeri = (y: SaklananYer): GeceYeri => ({ malzemeId: y.m, konumId: y.k, partiId: y.p, statuId: y.s, kalite: y.q });
const saklanan = (y: GeceYeri): SaklananYer => ({ m: y.malzemeId, k: y.konumId, p: y.partiId, s: y.statuId, q: y.kalite });
interface SaklananFark extends Partial<SaklananYer> { tur: GeceFarki['tur']; kayit: string | null; stokta: string; kayitta: string; miktar: string; hareketler: number[] }
interface SaklananKapanis { olay: number; sinif: KapanisSinifi; birakilan: string; fazla: string; az: string; aciklanan: string; bekleyen: string }
interface GeceSayilari {
  bakilanSatir: number; bakilanParca: string; kayitli: string; partisiz: string; onceden: string; olaysiz: string; turler: Partial<Record<GeceFarki['tur'], { satir: number; miktar: string }>>;
  farkSayisi: number; tutanHareket: number; malzeme: number;
  // Fark sayılmaz; kayıt kullanıma açılmadan önce bakılır.
  takaslanan: string; donusumden: string;
  atlanan: number; dusen: number; kalan: number; islenmemis: number; yutulan: number; bekleyenKapanis: number; islemeMs: number; enUzunMs: number;
}
const topla = (l: readonly bigint[]): bigint => l.reduce((t, x) => t + x, 0n);
// Karşılaştırılamayan malzemeye bu gece geçen, onun önceki gecelerden kalanına eklenir.
const toplaBilinmeyen = (...l: (readonly [number, bigint])[][]): Map<number, bigint> => l.flat().reduce((m, [k, x]) => m.set(k, (m.get(k) ?? 0n) + x), new Map<number, bigint>());

export interface GeceSecenegi { saat?: number; surecBasi?: number; sureMs?: number; karsilastirmadanOnce?: () => Promise<void> }
export async function tutanGeceIsi(vt: Pick<Veritabani, 'tx' | 'okumaTx'>, gunluk?: Gunluk, g: GeceSecenegi = {}): Promise<IsBekliyor | undefined> {
  const saat = g.saat ?? GECE_IS_KARSILASTIRMA_SAATI, baslangic = new Date();
  const okunan = await vt.okumaTx(async (db) => ((await ayarAcikMi(db)) ? { gun: (await sorgular.geceGunu(db, saat)).gun, son: await tutan.sonGece(db) } : null));
  if (okunan === null) return isBekliyor('Gece iş ve stok karşılaştırması ayarı kapalı');
  const { gun, son } = okunan;
  if (son !== null && son.gun >= gun) return undefined;
  const isleme = await malzemeleriIsle(vt, gun, g.sureMs ?? ISLEME_SURESI_MS, gunluk);
  await g.karsilastirmadanOnce?.();
  const yutulan = yutulanHata();
  const yenidenBasladi = son !== null && (g.surecBasi ?? SUREC_BASI) > Date.parse(son.bitis);
  const s = await vt.okumaTx((db) => karsilastir(db, son, { ...isleme, yutulan, yenidenBasladi }));
  if (await vt.tx((db) => tutan.geceYaz(db, { gun, baslangic, ...s }))) yutulaniDus(yutulan);
  const { bakilanSatir, farkSayisi, atlanan, dusen, kalan } = s.sayilar;
  gunluk?.uyar(`Tutulan parça kaydı ${gun}: ${s.durum}; ${String(bakilanSatir)} satır, ${String(farkSayisi)} fark, ${String(s.kapanislar.length)} kapanış; işlenemeyen ${String(atlanan)}/${String(dusen)}/${String(kalan)}, yutulan hata ${String(yutulan)}`);
  return undefined;
}

interface Isleme { malzeme: number; atlanan: number; dusen: number; kalan: number; islemeMs: number; enUzunMs: number }
const BOS_SAYILAR = { hareket: 0, tutanHareket: 0, belirsiz: '0', tutmayaniBirakti: '0', bilinmeyeniBirakti: '0', oncedenBilinmeyen: '0', takaslanan: '0', gecKalanTasima: 0, bakiyeyiAsan: 0 };
const ozetSayilari = (o: IslemeOzeti): typeof BOS_SAYILAR => ({
  hareket: o.hareket, tutanHareket: o.tutanHareket, belirsiz: bindenMetin(o.belirsiz), tutmayaniBirakti: bindenMetin(o.tutmayaniBirakti), bilinmeyeniBirakti: bindenMetin(o.bilinmeyeniBirakti), oncedenBilinmeyen: bindenMetin(o.oncedenBilinmeyen), takaslanan: bindenMetin(o.takaslanan),
  gecKalanTasima: o.gecKalanTasima, bakiyeyiAsan: o.bakiyeyiAsan,
});
const kapanisPayi = (m: IslenenMalzeme): tutan.GeceKapanisi[] => m.kapanislar.map((k) => ({
  olayId: k.olayId,
  satirlar: k.satirlar.map((x) => ({ konum: x.konumId, parti: x.partiId, statu: x.statuId, acilan: bindenMetin(x.acilan), bekleyen: bindenMetin(x.bekleyen), bilinmiyor: bindenMetin(x.bilinmiyor) })),
}));
// Her malzeme kendi kısa işleminde işlenir; düşen ya da kilidi alınamayan ötekileri durdurmaz. Süre dolunca kalan ertesi geceye kalır, sıra ondan başlar.
async function malzemeleriIsle(vt: Pick<Veritabani, 'tx' | 'okumaTx'>, gun: string, sureMs: number, gunluk?: Gunluk): Promise<Isleme> {
  const l = await vt.okumaTx(tutan.geceMalzemeleri), basla = performance.now(), gecen = (): number => performance.now() - basla;
  let atlananlar: number[] = [], dusen = 0, enUzunMs = 0, kalan = 0;
  const isle = async (malzemeId: number): Promise<'islendi' | 'atlandi' | 'dustu'> => {
    const once = performance.now(), sure = (): number => performance.now() - once;
    try {
      const { atlandi, dustu } = await vt.tx(async (db) => {
        const { ozet, malzemeler } = await dilimleriAyrintiliIsle(db, malzemeId);
        for (const m of malzemeler) await tutan.geceMalzemeYaz(db, { gun, malzemeId: m.malzemeId, sonuc: 'islendi', sureMs: m.malzemeId === malzemeId ? sure() : 0, sayilar: ozetSayilari(m.ozet), kapanislar: kapanisPayi(m) });
        // Kaydı hiç başlamamış malzemede işlenecek yoktur; sırası yine de ilerler.
        if (!ozet.atlandi && ozet.dustu !== true && !malzemeler.some((m) => m.malzemeId === malzemeId)) await tutan.geceMalzemeYaz(db, { gun, malzemeId, sonuc: 'islendi', sureMs: sure(), sayilar: BOS_SAYILAR, kapanislar: [] });
        return ozet;
      });
      if (dustu !== true) return atlandi ? 'atlandi' : 'islendi';
    } catch (hata) {
      gunluk?.hata(`Tutulan parça kaydı işlenemedi (malzeme ${String(malzemeId)})`, hata);
    } finally {
      enUzunMs = Math.max(enUzunMs, sure());
    }
    return 'dustu';
  };
  const bitmedi = async (malzemeId: number, sonuc: 'atlandi' | 'dustu'): Promise<void> => { await vt.tx((db) => tutan.geceMalzemeYaz(db, { gun, malzemeId, sonuc, sureMs: 0, sayilar: {}, kapanislar: [] })); };
  for (const [i, id] of l.entries()) {
    if (gecen() >= sureMs) { kalan = l.length - i; break; }
    const s = await isle(id);
    if (s === 'atlandi') atlananlar.push(id);
    if (s === 'dustu') { dusen += 1; await bitmedi(id, s); }
    await siraBirak();
  }
  // Kilidi o an başkasında olan malzeme bir kez daha denenir.
  const yeniden = atlananlar;
  atlananlar = [];
  for (const id of yeniden) {
    const s = await isle(id);
    if (s === 'islendi') continue;
    if (s === 'dustu') dusen += 1; else atlananlar.push(id);
    await bitmedi(id, s);
  }
  return { malzeme: l.length, atlanan: atlananlar.length, dusen, kalan, islemeMs: Math.round(gecen()), enUzunMs: Math.round(enUzunMs) };
}

// Kararı verilmemiş hatalı kayıtlarının malzeme başına payı ve tuttuğu.
export async function acikHatalilar(db: Db, bakilir: (malzemeId: number) => boolean = () => true): Promise<HataliPayi[]> {
  const tutmalar = (await tutan.hataliTutmalari(db)).filter((h) => h.malzemeler.every(bakilir)), sonuc: HataliPayi[] = [];
  const acik = new Map((await hataliKayitlariOku(db, tutmalar.map((h) => Number(h.kayit)))).filter((k) => k.karar === null).map((k) => [String(k.id), k.adet]));
  for (const { kayit, lotId, lotAdedi, dilimler } of tutmalar) {
    const adet = acik.get(kayit);
    if (adet === undefined) continue;
    const ayrilan = (await sorgular.hataliPayHareketleri(db, lotId)).map((x) => ({ malzemeId: x.malzemeId, miktar: binde(x.beklenen) }));
    sonuc.push(...hataliPaylari({ kayit, adet, lotAdedi, ayrilan, dilimler: dilimler.map((x) => ({ malzemeId: x.m, miktar: binde(x.miktar) })) }).filter((x) => bakilir(x.malzemeId)));
  }
  return sonuc;
}

async function karsilastir(db: Db, son: tutan.GeceHam | null, i: Isleme & { yutulan: number; yenidenBasladi: boolean }) {
  const eski = son === null ? null : son.bilinen as SaklananBilinen, geceler = await tutan.geceDurumlari(db), sonHareket = await tutan.sonHareketNo(db);
  const kalanlar = new Map((eski?.bekleyen ?? []).map((b) => [b.m, b])), oncekiSon = son?.sonHareket ?? 0, okunanSon = (m: number): number => kalanlar.get(m)?.son ?? oncekiSon;
  const sonIsleme = await tutan.sonIslemeNo(db), tumToplamlar = await tutan.islenenToplamlari(db, { son: eski?.islenen ?? 0, kalanlar: [...kalanlar.values()] });
  const enEski = Math.min(oncekiSon, ...[...kalanlar.values()].map((k) => k.son)), islenmemis = new Set(await tutan.islenmemisMalzemeler(db));
  const gecisler = (await tutan.bilinmeyenGecisleri(db, enEski)).filter((x) => x.id > okunanSon(x.kaynak)).map((x) => ({ ...x, miktar: binde(x.miktar), urun: binde(x.urun) }));
  // Geçen parçanın nedeni verdiği malzemede bilinir: o karşılaştırılamıyorsa alan da bekler.
  for (let once = -1; once !== islenmemis.size;) { once = islenmemis.size; for (const x of gecisler) if (islenmemis.has(x.kaynak)) islenmemis.add(x.hedef); }
  const bakilir = (m: number): boolean => !islenmemis.has(m), toplamlar = tumToplamlar.filter((t) => bakilir(t.malzemeId));
  const satirlar = (await tutan.geceSatirlari(db)).filter((s) => bakilir(s.malzemeId)).map((s) => ({ ...s, bakiye: binde(s.bakiye), dilim: binde(s.dilim), bilinmiyor: binde(s.bilinmiyor) }));
  const girisler = (await tutan.olaysizGirisler(db, { son: enEski, ilkSon: geceler[0]?.sonHareket ?? sonHareket, notlar: OLAYSIZ_NOTLAR }))
    .filter((x) => bakilir(x.malzemeId) && x.id > okunanSon(x.malzemeId)).map((x) => ({ ...x, miktar: binde(x.miktar) }));
  const hatalilar = await acikHatalilar(db, bakilir);
  const oncekiSatirlar: BilinenSatir[] = (eski?.satirlar ?? []).map((x) => ({ ...yeri(x), onceden: binde(x.once), olaysiz: binde(x.olaysiz) }));
  const { kapanislar, bekleyen, acilanlar } = await kapanislariKiyasla(db), acikYerler: AcikSatir[] = [...(eski?.acik ?? []).map((x) => ({ ...yeri(x), miktar: binde(x.miktar) })), ...acilanlar];
  const acikGirisler = acikYerler.length === 0 ? [] : (await tutan.serbesteGirenler(db, { son: enEski, partiler: [...new Set(acikYerler.flatMap((x) => x.partiId ?? []))] })).filter((x) => x.id > okunanSon(x.malzemeId));
  const { farklar, bilinen, bilinmeyen, donusumden, acik: acikKalan } = geceFarklari({
    onceki: eski === null ? null : { satirlar: oncekiSatirlar.filter((x) => bakilir(x.malzemeId)), bilinmeyen: new Map(eski.bilinmeyen.filter((x) => bakilir(x.m)).map((x) => [x.m, binde(x.miktar)])) },
    satirlar, girisler, ilkler: new Set([...kalanlar.values()].filter((k) => k.ilk).map((k) => k.m)), islenen: new Map(toplamlar.map((t) => [t.malzemeId, { tutmayaniBirakti: binde(t.tutmayaniBirakti), bilinmeyeniBirakti: binde(t.bilinmeyeniBirakti), oncedenBilinmeyen: binde(t.oncedenBilinmeyen) }])),
    acik: { bilinen: acikYerler.filter((x) => bakilir(x.malzemeId)), girisler: acikGirisler.map((x) => ({ ...x, miktar: binde(x.miktar) })) },
    gecisler: gecisler.filter((x) => bakilir(x.kaynak)), bakilmayan: islenmemis,
    hatalilar,
  });
  const tutulan = satirlar.filter((s) => s.kalite === 'red' || s.kalite === 'karar_bekliyor'), kayitli = topla(tutulan.map((s) => s.dilim)), tutanHareket = toplamlar.reduce((t, x) => t + x.tutanHareket, 0);
  const turler: GeceSayilari['turler'] = {};
  for (const f of farklar) { const x = turler[f.tur]; turler[f.tur] = { satir: (x?.satir ?? 0) + 1, miktar: bindenMetin(binde(x?.miktar ?? '0') + f.miktar) }; }
  const sayilar: GeceSayilari = {
    bakilanSatir: tutulan.length, bakilanParca: bindenMetin(topla(tutulan.map((s) => (s.bakiye > 0n ? s.bakiye : 0n)))), kayitli: bindenMetin(kayitli), partisiz: bindenMetin(topla(tutulan.filter((s) => s.partiId === null).map((s) => s.bakiye))),
    onceden: bindenMetin(topla(bilinen.map((b) => b.onceden))), olaysiz: bindenMetin(topla(bilinen.map((b) => b.olaysiz))), turler, farkSayisi: farklar.length, tutanHareket,
    takaslanan: bindenMetin(topla(toplamlar.map((t) => binde(t.takaslanan)))), donusumden: bindenMetin(donusumden),
    malzeme: i.malzeme, atlanan: i.atlanan, dusen: i.dusen, kalan: i.kalan, islenmemis: islenmemis.size, yutulan: i.yutulan, bekleyenKapanis: bekleyen, islemeMs: i.islemeMs, enUzunMs: i.enUzunMs,
  };
  const yazilan: SaklananFark[] = [];
  for (const f of farklar.slice(0, FARK_SINIRI)) {
    yazilan.push({
      tur: f.tur, kayit: f.kayit, ...(f.yer !== null ? saklanan(f.yer) : f.malzemeId === null ? {} : { m: f.malzemeId }), stokta: bindenMetin(f.stokta), kayitta: bindenMetin(f.kayitta), miktar: bindenMetin(f.miktar),
      hareketler: f.malzemeId === null ? [] : await tutan.sonHareketler(db, { malzemeId: f.malzemeId, konumId: f.yer?.konumId ?? null }),
    });
  }
  const saklananBilinen: SaklananBilinen = {
    // Bu gece karşılaştırılamayan malzemenin bilinen farkı ve okunduğu yer önceki geceki gibi kalır.
    satirlar: [...bilinen, ...oncekiSatirlar.filter((x) => !bakilir(x.malzemeId))].map((b) => ({ ...saklanan(b), once: bindenMetin(b.onceden), olaysiz: bindenMetin(b.olaysiz) })),
    bilinmeyen: [...toplaBilinmeyen([...bilinmeyen], (eski?.bilinmeyen ?? []).filter((x) => !bakilir(x.m)).map((x) => [x.m, binde(x.miktar)]))].map(([m, miktar]) => ({ m, miktar: bindenMetin(miktar) })),
    acik: [...acikKalan, ...acikYerler.filter((x) => !bakilir(x.malzemeId))].map((x) => ({ ...saklanan(x), miktar: bindenMetin(x.miktar) })),
    islenen: sonIsleme,
    bekleyen: [...islenmemis].map((m) => ({ m, son: okunanSon(m), islenen: kalanlar.get(m)?.islenen ?? eski?.islenen ?? 0, ilk: eski === null || kalanlar.get(m)?.ilk === true })),
  };
  const durum = geceDurumu({
    ilk: son === null, fark: farklar.length > 0, eksik: i.atlanan + i.dusen + i.kalan + islenmemis.size + i.yutulan > 0, yenidenBasladi: i.yenidenBasladi, tutulan: kayitli, tutanHareket,
  });
  return { durum, sonHareket, sayilar, bilinen: saklananBilinen, farklar: yazilan, kapanislar };
}

async function kapanislariKiyasla(db: Db): Promise<{ kapanislar: SaklananKapanis[]; bekleyen: number; acilanlar: AcikSatir[] }> {
  const l = await tutan.sonucsuzKapanislar(db), hazir = l.filter((k) => !k.bekliyor), idler = hazir.map((k) => k.olayId);
  const paylar = await tutan.kapanisPaylari(db, idler), birakmalar = await tutan.kapanisBirakmalari(db, idler), acilanlar: (Omit<AcikSatir, 'malzemeId'> & { partiId: number })[] = [], kapanislar: SaklananKapanis[] = [];
  for (const k of hazir) {
    const payi = paylar.filter((p) => p.olayId === k.olayId), kayitta = payi.length === 0 ? null : payi.flatMap((p) => p.satirlar.map((x) => ({
      konumId: x.konum, partiId: x.parti, statuId: x.statu, acilan: binde(x.acilan), bekleyen: binde(x.bekleyen), bilinmiyor: binde(x.bilinmiyor),
    })));
    const s = kapanisiKiyasla(k.birakan, k.enCok, kayitta, birakmalar.filter((b) => b.olayId === k.olayId).map((b) => ({ ...b, miktar: binde(b.miktar) })));
    kapanislar.push({ olay: k.olayId, sinif: s.sinif, birakilan: bindenMetin(s.birakilan), fazla: bindenMetin(s.fazla), az: bindenMetin(s.az), aciklanan: bindenMetin(s.aciklanan), bekleyen: bindenMetin(s.bekleyen) });
    if (k.birakan) acilanlar.push(...kontrolsuzAcilan(k.enCok, kayitta).map((x) => ({ ...x, kalite: 'serbest' })));
  }
  const malzemeler = acilanlar.length === 0 ? new Map<number, number>() : new Map((await tutan.partiMalzemeleri(db, acilanlar.map((x) => x.partiId))).map((p) => [p.id, p.malzemeId]));
  return { bekleyen: l.length - hazir.length, kapanislar, acilanlar: acilanlar.map((x) => ({ ...x, malzemeId: malzemeler.get(x.partiId)! })) };
}

// null: ayar kapalı; yazılmış geceler de gösterilmez.
export async function tutanKaydiKarti(db: Db, saat = GECE_IS_KARSILASTIRMA_SAATI): Promise<TutanKaydiKarti | null> {
  if (!(await ayarAcikMi(db))) return null;
  const son = await tutan.sonGece(db);
  if (son === null) return { zaman: null, guncel: false, sonuc: null };
  const geceler = await tutan.geceDurumlari(db), s = son.sayilar as GeceSayilari, farklar = son.farklar as SaklananFark[];
  const kapanis = Object.fromEntries(KAPANIS_SINIFLARI.map((x) => [x, 0])) as Record<KapanisSinifi, number>;
  for (const k of geceler.flatMap((x) => x.kapanislar)) kapanis[k.sinif as KapanisSinifi] += 1;
  const kartlar = await malzemeOzetleri(db, [...new Set(farklar.flatMap((f) => f.m ?? []))]);
  const { konum, lot } = await payYerAdlari(db, farklar.flatMap((f) => f.k ?? []), farklar.flatMap((f) => f.p ?? []));
  return {
    zaman: son.bitis, guncel: son.gun === (await sorgular.geceGunu(db, saat)).gun,
    sonuc: {
      durum: son.durum satisfies GeceDurumu, artArda: artArdaTemiz(geceler), gece: geceler.length, kapanis, bekleyenKapanis: s.bekleyenKapanis,
      bakilanParca: s.bakilanParca, kayitli: s.kayitli, partisiz: s.partisiz, onceden: s.onceden, olaysiz: s.olaysiz, takaslanan: s.takaslanan, donusumden: s.donusumden, islenemeyen: Math.max(s.atlanan + s.dusen + s.kalan, s.islenmemis), yutulan: s.yutulan,
      turler: Object.entries(s.turler).map(([tur, x]) => ({ tur: tur as GeceFarki['tur'], ...x })), farkSayisi: s.farkSayisi,
      farklar: farklar.map((f): TutanKaydiFarki => ({
        tur: f.tur, malzemeId: f.m ?? null, malzemeKod: kartlar.get(f.m ?? 0)?.kod ?? null, malzemeAd: kartlar.get(f.m ?? 0)?.ad ?? null, birim: kartlar.get(f.m ?? 0)?.birim ?? null,
        konumKod: f.k === undefined ? null : konum.get(f.k) ?? null, lotNo: f.p == null ? null : lot.get(f.p) ?? null, kaliteDurumu: (f.q as KaliteDurumu | undefined) ?? null, stokta: f.stokta, kayitta: f.kayitta, miktar: f.miktar, hareketler: f.hareketler,
      })),
    },
  };
}
