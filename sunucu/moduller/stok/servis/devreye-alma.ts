import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import { istasyonGetir } from '../../istasyonlar/disari.ts';
import { malzemeOzeti, malzemeOzetleri } from '../../malzemeler/disari.ts';
import {
  type DevreyeStokGeriAlicisi, type DevreyeStokGeriAlmaCozucusu, type DevreyeStokGeriAlmaHesabi, type DevreyeStokHesabi, type DevreyeStokIstegi, type DevreyeStokYazimi, uretimEmriOzeti,
} from '../../uretim-emirleri/disari.ts';
import {
  ayrilmisEngeli, BITMIS_KONUMU_OLMAZ, BITMIS_KONUMU_OLMAYAN, type KaynakAdayi, kaynaktanSec, miktarinAdedi, onFarki, yerindeDegilEngeli,
} from '../devreye-alma-kurallar.ts';
import { binde, bindenMetin, birikimliMiktar, elleSarfMahsubu, type GelenOrani, sktGecmisMi } from '../kurallar.ts';
import { devreyeGonderiminiKapat, devreyeLogoUyarilari } from '../devreye-fisi.ts';
import * as sorgular from '../sorgular.ts';
import { uretimGirdiKaynaklari } from './girdi-kaynaklari.ts';
import { baskasininArtani } from './artan-kapisi.ts';
import { birlesenDallar, fasonYariParcasi } from './dis-akis.ts';
import { firesizIhtiyac } from './elle-payi.ts';
import { tersCevir } from './hareket.ts';
import { aktifKonum, bakiyeDegistir, hareket, kilitliEksik, korumali, siraliKilitle, sktBugun, uretimPartisi } from './ortak.ts';
import { enAzi, sifirdan } from './miras.ts';
import { musteriyeGore, partininSahibi } from './parti-sahibi.ts';
import { stokHakki } from './rezerve.ts';
import { istasyonKonumuBul } from './teslim.ts';
import { adimBilgisi, adimGirdiPayi, dalliTasima, kullanilabilirStatu, rezerveDegistir, rezerveyiAsmasin, statuler, tasinanStatusu } from './uretim.ts';

// 4760: SmartES'te ilerlemiş emrin stok önizlemesi ve onaylanan satırların yazımı. Hesap var olan adım planındandır; önizleme yalnız okur,
// konum ya da statü satırı açmaz.
const KARTSIZ = 'Emrin ürünü malzeme kartına bağlı değil; hammadde ve ara parça hesaplanmaz.';
const BIRLESME = 'Birden çok öncüllü adımda adet hesaplanamaz; dal başına elle girilir.';
const ISTASYONSUZ = 'Adımın istasyonu yok; parçanın gireceği yer belli değil.';
const GIRDI_BILGISI_YOK = 'Adımın reçetesi okunamadı; hammadde hesaplanamaz.';
const GIRDISIZ = 'Emrin reçetesinde girdi malzemesi yok; hammadde ve ara parça hesaplanmaz.';

type Girdi = DevreyeStokHesabi['girdiler'][number];
type On = DevreyeStokHesabi['onler'][number];
type Bitmis = NonNullable<DevreyeStokHesabi['bitmis']>;
type Kaynak = Girdi['kaynaklar'][number];
type Istek = DevreyeStokIstegi;
type OnIstegi = Istek['onler'][number];
export const DEVREYE_ON_GECERSIZ = 'Ara parça adedi önerilenden çok olamaz; sayfayı yenileyin.';
export const DEVREYE_BITMIS_GECERSIZ = 'Bitmiş parça adedi önerilenden çok olamaz; sayfayı yenileyin.';
export const DEVREYE_STOK_DEGISTI = 'Stok bu sırada değişti, yeniden bakın.';
// acilmamis: statü satırı henüz yok (yalnız okumada); o statüde stok da yoktur.
// hammadde: önceki adım stokta iz bırakmaz, adımın önündeki henüz işlenmemiş hammaddedir.
interface OnParca { opNo: number; malzemeId: number; statuId: number | null; acilmamis: boolean; hammadde?: boolean; miktar: string; bolen?: number; oran?: GelenOrani }

// Konumu hiç açılmamış istasyonda stok yoktur; 0 hiçbir konumla eşleşmez.
export const istasyonKonumu = async (db: Db, istasyonId: number | null): Promise<number> => (istasyonId === null ? null : await sorgular.istasyonKonumu(db, istasyonId)) ?? 0;

type Yer = KaynakAdayi & { alinan: bigint; malzemeId: number; statuId: number | null };
export async function yerAdlari(db: Db, yerler: readonly KaynakAdayi[]): Promise<(x: KaynakAdayi) => Girdi['adaylar'][number]> {
  const e = await sorgular.konumPartiEtiketleri(db, yerler.map((x) => x.konumId), yerler.flatMap((x) => (x.partiId === null ? [] : [x.partiId])));
  return (x) => ({
    konumId: x.konumId, konum: e.konumlar.get(x.konumId) ?? String(x.konumId), partiId: x.partiId, lotNo: x.partiId === null ? null : e.partiler.get(x.partiId)?.lotNo ?? null,
    eldeki: bindenMetin(x.serbest),
  });
}
async function kaynakSatirlari(db: Db, secilen: readonly Yer[]): Promise<Kaynak[]> {
  const ad = await yerAdlari(db, secilen);
  return secilen.map((x) => ({ ...ad(x), malzemeId: x.malzemeId, statuId: x.statuId, miktar: bindenMetin(x.alinan) }));
}

// duran: başkasının payı düşülmeden önceki serbest miktar. gecmis: son kullanma tarihi geçmiş lot; yalnız gecmisler istenince döner.
export interface GirdiAdayi extends KaynakAdayi { duran: bigint; partiEmriId: number | null; gecmis: { lotNo: string | null; sonKullanma: string } | null }
// Kullanılabilir adaylar (tüketim sırasıyla); son kullanma tarihi geçmiş lot müdür onayı ister, önerilmez. Başka bitmiş işin
// artanı da onay ister (4985): satırda o kadarı aday değildir.
export async function girdiAdaylari(db: Db, g: { malzemeId: number; statuId: number | null; konumId: number; uretimEmriId: number; heryer: boolean; gecmisler?: true }): Promise<GirdiAdayi[]> {
  const l = await uretimGirdiKaynaklari(db, g.malzemeId, g.statuId, g.konumId, g.uretimEmriId, g.heryer);
  const { partiler } = await sorgular.konumPartiEtiketleri(db, [], l.flatMap((x) => (x.partiId === null ? [] : [x.partiId])));
  const artan = await baskasininArtani(db, g.malzemeId, g.statuId, g.uretimEmriId);
  const gecmis = (partiId: number | null): GirdiAdayi['gecmis'] => {
    const p = partiId === null ? undefined : partiler.get(partiId);
    return p === undefined || p.sonKullanma === null || !sktGecmisMi(p.sonKullanma, sktBugun()) ? null : { lotNo: p.lotNo, sonKullanma: p.sonKullanma };
  };
  return l.map((x) => ({
    konumId: x.konumId, partiId: x.partiId, partiEmriId: x.partiEmriId, duran: binde(x.serbest), serbest: binde(x.serbest) - artan({ ...x, kaliteDurumu: 'serbest' }), gecmis: gecmis(x.partiId),
  })).filter((x) => x.serbest > 0n && (g.gecmisler === true || x.gecmis === null));
}

// Adımın verilen adet için depodan alacağı malzemeler. Pay, önceki adımdan gelen parçayı da taşır; reçetenin statüsüz girdisi depodan gelendir.
async function depoPayi(db: Db, uretimEmriId: number, isEmriId: number, recete: ReadonlySet<number>, adet: number): Promise<Map<number, bigint> | null> {
  const toplam = new Map<number, bigint>();
  if (adet <= 0) return toplam;
  const pay = await adimGirdiPayi(db, uretimEmriId, isEmriId, adet);
  if (pay === null) return null;
  for (const p of pay) if (p.statuId === null && recete.has(p.malzemeId)) toplam.set(p.malzemeId, (toplam.get(p.malzemeId) ?? 0n) + p.miktar);
  return toplam;
}

// Karara bağlanmış adet (kapanan) düşülür; kalan miktar toplamların farkıdır, böylece parça parça yazılan ile bir kerede yazılan aynı eder.
async function girdiSatirlari(db: Db, g: Istek): Promise<Girdi[]> {
  const satirlar: { isEmriId: number; malzemeId: number; onerilen: number; adet: number; ihtiyac: bigint; istasyonId: number | null; engel: string | null }[] = [];
  const kararli = new Map<number, bigint>();
  for (const a of g.girdiler) {
    if (a.adet <= 0) continue;
    const bilgi = await adimBilgisi(db, a.isEmriId);
    const recete = new Set(bilgi?.girdiler.map((x) => x.malzemeNo) ?? []);
    const tam = bilgi === null ? null : await depoPayi(db, g.uretimEmriId, a.isEmriId, recete, a.adet);
    if (tam === null) {
      satirlar.push({ isEmriId: a.isEmriId, malzemeId: 0, onerilen: a.adet, adet: 0, ihtiyac: 0n, istasyonId: a.istasyonId, engel: GIRDI_BILGISI_YOK });
      continue;
    }
    for (const [malzemeId, toplam] of tam) {
      const anahtar = `${String(a.isEmriId)}:${String(malzemeId)}`;
      const kendiKarari = g.secim.kapanan.get(anahtar) ?? 0;
      const kapanan = kendiKarari + (g.secim.oncekiDusulmeyen.get(anahtar) ?? 0);
      if (g.oncekiEmirler.length > 0 && kendiKarari > 0) {
        kararli.set(malzemeId, (kararli.get(malzemeId) ?? 0n) + ((await depoPayi(db, g.uretimEmriId, a.isEmriId, recete, kendiKarari))?.get(malzemeId) ?? 0n));
      }
      const onerilen = a.adet - kapanan;
      if (onerilen <= 0 || toplam <= 0n) continue;
      const adet = g.secim.girdiler.get(anahtar)?.adet ?? onerilen;
      const once = (await depoPayi(db, g.uretimEmriId, a.isEmriId, recete, kapanan))?.get(malzemeId) ?? 0n;
      const sonra = (await depoPayi(db, g.uretimEmriId, a.isEmriId, recete, kapanan + adet))?.get(malzemeId) ?? 0n;
      satirlar.push({ isEmriId: a.isEmriId, malzemeId, onerilen, adet, ihtiyac: sonra - once, istasyonId: a.istasyonId, engel: null });
    }
  }
  if (satirlar.length === 0) return [];
  const idler = [...new Set(satirlar.flatMap((x) => (x.malzemeId === 0 ? [] : [x.malzemeId])))];
  const [ozetler, tarihler] = [await malzemeOzetleri(db, idler), await sorgular.malzemeSayimTarihleri(db, idler)];
  const emirIhtiyaci = await firesizIhtiyac(db, g.uretimEmriId);
  // Aynı malzeme birden çok adımda düşebilir: elle verilen ve eldeki stok satırlar boyunca bir kez harcanır.
  const cekilen = new Map<number, { net: bigint; elle: bigint }>();
  const onceki = new Map<number, { kalan: bigint; toplam: bigint }>();
  const harcanan = new Map<string, bigint>();
  const ayrilan = new Map<number, bigint>(), bizdenAyrilan = new Map<number, bigint>();
  const sonuc: Girdi[] = [];
  for (const s of satirlar) {
    const { ihtiyac, istasyonId, ...ortak } = s;
    const o = ozetler.get(s.malzemeId);
    const t = tarihler.get(s.malzemeId);
    if (s.engel !== null) {
      sonuc.push({ ...ortak, kod: null, ad: null, birim: null, ihtiyac: '0', verilen: '0', miktar: '0', kaynaklar: [], adaylar: [], eksik: null, sonSayim: null, acilisGirisi: null });
      continue;
    }
    const c = cekilen.get(s.malzemeId) ?? await statusuzCekilen(db, g.uretimEmriId, s.malzemeId);
    const oncekiHavuz = onceki.get(s.malzemeId) ?? await oncekilerinCektigi(db, g.oncekiEmirler, s.malzemeId, kararli.get(s.malzemeId) ?? 0n);
    const oncekiPay = oncekiHavuz.kalan < ihtiyac ? oncekiHavuz.kalan : ihtiyac;
    onceki.set(s.malzemeId, { kalan: oncekiHavuz.kalan - oncekiPay, toplam: oncekiHavuz.toplam });
    const kendi = ihtiyac - oncekiPay;
    const elleden = elleSarfMahsubu({ istenen: kendi, elle: c.elle, net: c.net + oncekiHavuz.toplam, ihtiyac: emirIhtiyaci.get(s.malzemeId) ?? null });
    const verilen = oncekiPay + elleden;
    const istenen = ihtiyac - verilen;
    cekilen.set(s.malzemeId, { elle: c.elle - elleden, net: c.net + istenen });
    // Kişi yer seçtiyse yalnız oradan alınır; seçilen yer yetmezse eksik görünür, başka yere geçilmez.
    const secili = g.secim.girdiler.get(`${String(s.isEmriId)}:${String(s.malzemeId)}`)?.yer ?? null;
    const alinmis = ayrilan.get(s.malzemeId) ?? 0n, bizdenAlinmis = bizdenAyrilan.get(s.malzemeId) ?? 0n;
    const hak = await stokHakki(db, s.malzemeId, null, g.uretimEmriId, istenen + alinmis);
    const yerler = (await girdiAdaylari(db, { malzemeId: s.malzemeId, statuId: null, konumId: await istasyonKonumu(db, istasyonId), uretimEmriId: g.uretimEmriId, heryer: false }))
      .map((x) => ({ ...x, malzemeId: s.malzemeId, statuId: null, serbest: x.serbest - (harcanan.get(`${String(x.konumId)}:${String(x.partiId)}`) ?? 0n) })).filter((x) => x.serbest > 0n);
    const hepsi: ((typeof yerler)[number] & { musterinin?: true })[] = hak.musteri === undefined ? yerler : await musteriyeGore(db, yerler, hak.musteri);
    const l = secili === null ? hepsi : hepsi.filter((x) => x.konumId === secili.konumId && x.partiId === secili.partiId);
    const k = kaynaktanSec(l, istenen, sifirdan(enAzi(hak.toplam, istenen + alinmis) - alinmis), sifirdan(hak.bizden - bizdenAlinmis));
    bizdenAyrilan.set(s.malzemeId, bizdenAlinmis + k.secilen.reduce((t, x) => (x.musterinin === true ? t : t + x.alinan), 0n));
    for (const x of k.secilen) harcanan.set(`${String(x.konumId)}:${String(x.partiId)}`, (harcanan.get(`${String(x.konumId)}:${String(x.partiId)}`) ?? 0n) + x.alinan);
    ayrilan.set(s.malzemeId, alinmis + istenen - k.eksik);
    sonuc.push({
      ...ortak, kod: o?.kod ?? null, ad: o?.ad ?? null, birim: o?.birim ?? null, ihtiyac: bindenMetin(ihtiyac), verilen: bindenMetin(verilen), miktar: bindenMetin(istenen),
      kaynaklar: await kaynakSatirlari(db, k.secilen), adaylar: hepsi.map(await yerAdlari(db, hepsi)), eksik: k.eksik > 0n ? bindenMetin(k.eksik) : null, sonSayim: t?.sonSayim ?? null, acilisGirisi: t?.acilisGirisi ?? null,
    });
  }
  return sonuc;
}

// Emrin statüsüz stoktan net çektiği (sarf ve statüye çevirme) ve bunun elle verileni. cekilen yalnız hareketlerdir, bölmede geçen pay girmez.
async function statusuzCekilen(db: Db, uretimEmriId: number, malzemeId: number): Promise<{ cekilen: bigint; net: bigint; elle: bigint }> {
  let net = 0n;
  let elle = 0n;
  for (const a of await sorgular.emrinHavuzAkisi(db, [uretimEmriId], malzemeId)) {
    if (a.kaynakStatuId === null) net += binde(a.miktar);
    if (a.tur === 'transfer' && a.hedefStatuId === null) net -= binde(a.miktar);
    if (a.elle) elle += binde(a.miktar);
  }
  // 5010: bölmede geçen pay da emre verilmiştir (gelen artı, giden eksi).
  const pay = binde((await sorgular.emirlerinEllePayi(db, [uretimEmriId])).find((p) => p.malzemeId === malzemeId)?.miktar ?? '0');
  return { cekilen: net, net: net + pay, elle: elle + pay };
}
// Bağı koparılıp baştan alınan işin eski emirlerinde düşülmüş hammadde: yeni emir aynı parçalar için yeniden düşmez. Hareketten okunur: eski
// emrin sarfı geri alınırsa o kadarı yeniden önerilir. kararli: yeni emirde karara bağlanmış ihtiyaç, havuzu önce o kullanmıştır.
async function oncekilerinCektigi(db: Db, oncekiEmirler: readonly number[], malzemeId: number, kararli: bigint): Promise<{ kalan: bigint; toplam: bigint }> {
  let toplam = 0n;
  for (const id of oncekiEmirler) toplam += (await statusuzCekilen(db, id, malzemeId)).cekilen;
  return { toplam, kalan: toplam > kararli ? toplam - kararli : 0n };
}

// Adımın önünde bekleyen parça: önceki adımın çıktısı (malzeme, statü, parça başına miktar). Birleşmede dal başına bir satır.
export async function onParcalari(db: Db, g: Pick<Istek, 'uretimEmriId'>, urunNo: number, o: { isEmriId: number; oncekiOpNo: number }): Promise<{ birlesme: boolean; parcalar: OnParca[] }> {
  const bilgi = await adimBilgisi(db, o.isEmriId);
  if (bilgi === null) return { birlesme: false, parcalar: [] };
  const dalli = await dalliTasima(db, urunNo, bilgi, g.uretimEmriId);
  if (dalli !== null) return { birlesme: dalli.kaynak.tur === 'birlesme', parcalar: dalli.gelenler.map((p) => ({ ...p, acilmamis: false })) };
  const p = await fasonYariParcasi(db, g.uretimEmriId, urunNo, o.isEmriId);
  if (p === null) return { birlesme: false, parcalar: [] };
  const okunan = p.statuId !== null || p.emirPartisi || tasinanStatusu === null ? p.statuId : await tasinanStatusu(db, { malzemeNo: urunNo, opNo: o.oncekiOpNo, uretimEmriId: g.uretimEmriId });
  // Statüsü olmayan rotada parça ilerlerken stokta görünmez: hammadde son adımda düşer (4641); yalnız son adımın önü hammadde bekler.
  if (okunan === null && !p.emirPartisi && !bilgi.sonAdim) return { birlesme: false, parcalar: [] };
  return { birlesme: false, parcalar: [{ opNo: o.oncekiOpNo, malzemeId: p.malzemeId, statuId: p.statuId, acilmamis: okunan === 'acilmamis', hammadde: okunan === null && !p.emirPartisi, miktar: p.birim }] };
}

export const statuNeti = async (db: Db, uretimEmriId: number, p: OnParca): Promise<bigint> =>
  (p.acilmamis ? 0n : binde(await sorgular.emrinStatuNeti(db, { uretimEmriId, malzemeId: p.malzemeId, statuId: p.statuId })));

async function onSatirlari(db: Db, g: Istek, urunNo: number): Promise<On[]> {
  const statuAdlari = new Map((await statuler(db)).statuler.map((x) => [x.id, x.ad]));
  const satirlar: On[] = [];
  for (const o of g.onler) {
    const { birlesme, parcalar } = await onParcalari(db, g, urunNo, o);
    const dallar = birlesme && o.fason ? await birlesenDallar(db, g.uretimEmriId, urunNo, o.isEmriId) ?? [] : [];
    for (const p of parcalar) {
      const m = await malzemeOzeti(db, p.malzemeId);
      const ortak = {
        isEmriId: o.isEmriId, oncekiOpNo: p.opNo, fason: o.fason, malzemeId: p.malzemeId, kod: m?.kod ?? null, ad: m?.ad ?? null, birim: m?.birim ?? null,
        statuId: p.statuId, istasyonId: o.istasyonId, statuAd: p.statuId === null ? null : statuAdlari.get(p.statuId) ?? null, yetmeyen: null, kaynaklar: [],
      };
      if (birlesme) {
        // Hesaplanamayan adedi kişi dal başına yazar; giriş adımın kendi istasyonunadır. Fasona giden parça dalının istasyonunda bekler (5057).
        const adet = g.secim.onler.get(`${String(o.isEmriId)}:${String(p.opNo)}`) ?? null;
        const istasyonId = o.fason ? dallar.find((d) => d.dalOp === p.opNo)?.istasyonId ?? null : o.istasyonId;
        const yer = await girisYeri(db, istasyonId);
        satirlar.push({
          ...ortak, istasyonId, yon: 'eksik', onerilen: null, adet, miktar: adet === null ? null : bindenMetin(planMiktari(p, adet)), olmali: null, var: null, konum: yer,
          uyarilar: [BIRLESME, ...await gidisUyarisi(db, g, p, o, (n) => planMiktari(p, n))], engel: yer === null ? ISTASYONSUZ : null,
        });
        continue;
      }
      const s = await onSatiri(db, g, urunNo, o, p, ortak);
      if (s !== null) satirlar.push(s);
    }
  }
  return satirlar;
}

const planMiktari = (p: OnParca, adet: number): bigint => birikimliMiktar(BigInt(adet) * 1000n, 0n, p.miktar, p.bolen, p.oran);

// Parçanın gireceği istasyonun adı; istasyon yoksa ya da pasif olup stok konumu hiç açılmamışsa null.
async function girisYeri(db: Db, istasyonId: number | null): Promise<string | null> {
  const istasyon = istasyonId === null ? null : await istasyonGetir(db, istasyonId);
  return istasyon === null || (!istasyon.aktif && (await istasyonKonumu(db, istasyonId)) === 0) ? null : istasyon.ad;
}

async function onSatiri(
  db: Db, g: Istek, urunNo: number, o: OnIstegi, p: OnParca, ortak: Omit<On, 'yon' | 'onerilen' | 'adet' | 'miktar' | 'olmali' | 'var' | 'konum' | 'uyarilar' | 'engel'>,
): Promise<On | null> {
  const miktarOf = (adet: number): bigint => planMiktari(p, adet);
  const olcu = Math.max(1000, Math.abs(o.fark));
  const adetOf = (m: bigint): number => miktarinAdedi(m, olcu, miktarOf(olcu));
  const elle = p.acilmamis ? { emirli: '0', emirsiz: '0' } : await sorgular.elleStatuNeti(db, { malzemeId: p.malzemeId, statuId: p.statuId, uretimEmriId: g.uretimEmriId, acilma: g.acilma });
  const yazilmis = p.acilmamis ? 0n : binde(await sorgular.yazilmisDevir(db, { uretimEmriId: g.uretimEmriId, malzemeId: p.malzemeId, statuId: p.statuId, isEmriId: o.isEmriId }));
  const f = onFarki({
    yazilmis,
    gereken: o.fark < 0 ? -miktarOf(-o.fark) : miktarOf(o.fark), elle: binde(elle.emirli),
  });
  if (f === null) return null;
  const mevcut = await statuNeti(db, g.uretimEmriId, p);
  const onerilen = adetOf(f.miktar);
  const adet = g.secim.onler.get(`${String(o.isEmriId)}:${String(p.opNo)}`) ?? onerilen;
  if (adet > onerilen) throw dogrulama(DEVREYE_ON_GECERSIZ, 'onler');
  const istenen = adet === onerilen ? f.miktar : miktarOf(adet);
  const varAdet = adetOf(mevcut);
  const birim = ortak.birim === null ? '' : ` ${ortak.birim}`;
  const uyarilar = [
    ...(f.elleKapatan > 0n ? [`${String(adetOf(f.elleKapatan))} parça elle yazılmış, düşüldü.`] : []),
    ...(f.yon === 'eksik' && p.statuId !== null && binde(elle.emirsiz) > 0n ? [`Emre bağlı olmayan ${bindenMetin(binde(elle.emirsiz))}${birim} bu statüye elle çevrilmiş; düşülmedi.`] : []),
    ...await gidisUyarisi(db, g, p, o, miktarOf),
  ];
  const satir = { ...ortak, yon: f.yon, onerilen, adet, miktar: bindenMetin(istenen), var: varAdet, olmali: f.yon === 'eksik' ? varAdet + onerilen : varAdet - onerilen, uyarilar };
  if (f.yon === 'eksik') {
    const yer = await girisYeri(db, o.istasyonId);
    return { ...satir, konum: yer, engel: yer === null ? ISTASYONSUZ : null };
  }
  // Fason önünün fazlası firmadan dönmüş parça olabilir: sonraki adımın önündeki parça önce aranır. Emrin kendi parçası kadar alınır.
  const yerler = [...(o.sonrakiIsEmriId === null ? [] : (await onParcalari(db, g, urunNo, { isEmriId: o.sonrakiIsEmriId, oncekiOpNo: p.opNo })).parcalar), p];
  const secilen: Yer[] = [];
  let kalan = istenen;
  for (const y of yerler) {
    if (y.acilmamis || kalan <= 0n) continue;
    const tavan = await statuNeti(db, g.uretimEmriId, y);
    const k = kaynaktanSec(await girdiAdaylari(db, { malzemeId: y.malzemeId, statuId: y.statuId, konumId: await istasyonKonumu(db, o.istasyonId), uretimEmriId: g.uretimEmriId, heryer: true }), kalan, tavan > 0n ? tavan : 0n);
    secilen.push(...k.secilen.map((x) => ({ ...x, malzemeId: y.malzemeId, statuId: y.statuId })));
    kalan = k.eksik;
  }
  return { ...satir, konum: null, kaynaklar: await kaynakSatirlari(db, secilen), yetmeyen: kalan > 0n ? bindenMetin(kalan) : null, engel: null };
}

// Yazılmış fason gidişinin stoktan firmaya taşımadığı parça: ara parça yazıldıktan sonra gidiş düzeltilir (4679).
async function gidisUyarisi(db: Db, g: Istek, p: OnParca, o: OnIstegi, miktarOf: (adet: number) => bigint): Promise<string[]> {
  const gidisler = o.gidisler.filter((x) => x.net > 0);
  if (gidisler.length === 0) return [];
  const giden = gidisler.reduce((n, x) => n + x.net, 0);
  const tasinan = binde(await sorgular.gidislerinTasidigi(db, { uretimEmriId: g.uretimEmriId, malzemeId: p.malzemeId, gidisler: gidisler.map((x) => x.id) }));
  const eksik = giden - miktarinAdedi(tasinan, giden, miktarOf(giden));
  return eksik > 0 ? [`Fason gidişinin ${String(eksik)} parçası stoktan düşmemiş; stoğa yazdıktan sonra gidişi düzeltip yeniden yazın.`] : [];
}

const sayimDisiGiris = async (db: Db, uretimEmriId: number, malzemeId: number): Promise<number> => Math.ceil(Number(await sorgular.sayimDisiUrunGirisi(db, { uretimEmriId, malzemeId })));

// Son adımdan geçmişte çıkmış, depoya girmemiş ürün. Depoya sayım dışı yolla girmiş olan düşülür: yoksa elle girilmiş ya da sevk edilmiş
// parça ikinci kez girerdi. Stokta ürünün adedi parçadır (canlı sayım da öyle yazar).
async function bitmisSatiri(db: Db, g: Istek, urunNo: number): Promise<Bitmis | null> {
  const b = g.bitmis;
  if (b === null) return null;
  const o = await malzemeOzeti(db, urunNo);
  if (o === null || (o.tur !== 'mamul' && o.tur !== 'yarimamul')) return null;
  // Baştan alınan işin eski emirlerde depoya giren parçası, hangi yolla girdiyse girsin, yeniden girmez.
  const girilmis = await sayimDisiGiris(db, g.uretimEmriId, urunNo) + Math.ceil(Number(await sorgular.emirlerinUrunGirisi(db, g.oncekiEmirler, urunNo)));
  const onerilen = b.adet - girilmis;
  if (onerilen <= 0) return null;
  const adet = g.secim.bitmis?.adet ?? onerilen;
  if (adet > onerilen) throw dogrulama(DEVREYE_BITMIS_GECERSIZ, 'bitmis');
  const ortak = { isEmriId: b.isEmriId, malzemeId: urunNo, istasyonId: b.istasyonId, onerilen, adet, girilmis, miktar: bindenMetin(BigInt(adet) * 1000n) };
  const secilen = g.secim.bitmis?.konumId ?? null;
  if (secilen !== null) {
    const konum = await aktifKonum(db, secilen, 'bitmis');
    if (BITMIS_KONUMU_OLMAYAN.includes(konum.tur)) throw dogrulama(BITMIS_KONUMU_OLMAZ, 'bitmis');
    return { ...ortak, konumId: konum.id, konum: konum.ad ?? konum.kod, engel: b.engel };
  }
  const yer = await girisYeri(db, b.istasyonId);
  return { ...ortak, konumId: null, konum: yer, engel: b.engel ?? (yer === null ? ISTASYONSUZ : null) };
}

export async function devreyeStokHesabi(db: Db, g: Istek): Promise<DevreyeStokHesabi> {
  const emir = await uretimEmriOzeti(db, g.uretimEmriId);
  const urunNo = emir?.malzemeNo ?? null;
  if (urunNo === null) return { neden: KARTSIZ, girdiler: [], onler: [], bitmis: null };
  const girdiler = await girdiSatirlari(db, g);
  if (girdiler.length > 0 && girdiler.every((x) => x.engel === GIRDI_BILGISI_YOK)) return { neden: GIRDISIZ, girdiler: [], onler: [], bitmis: null };
  return { neden: null, girdiler, onler: await onSatirlari(db, g, urunNo), bitmis: await bitmisSatiri(db, g, urunNo) };
}

// Elle giriş ve "stokta tamamla" ile aynı kilit: girilmiş adet hesaptan yazıma kadar değişmez.
export const devreyeStokKilidi = (db: Db, uretimEmriId: number): Promise<void> => sorgular.emirTamamlamaKilidi(db, uretimEmriId);

// Onaylanan satırlar: hammadde emrin üretime sarfıdır, eksik ara parça ve bitmiş parça emrin partisiyle girer, fazla ara parça sarf sayılmadan
// çıkar. Hepsi devreye almanın kendi fişine bağlanır. Kaynak kilitlendikten sonra istenen kalmadıysa hiçbir şey yazılmaz.
export async function devreyeStokYaz(db: Db, g: DevreyeStokYazimi): Promise<void> {
  const emir = await uretimEmriOzeti(db, g.uretimEmriId);
  const aciklama = (ek: string): string => `Devreye alma · emir ${emir?.emirNo ?? String(g.uretimEmriId)} · ${ek}`;
  const cikar = async (isEmriId: number, k: Kaynak, sarf: boolean, ek: string): Promise<void> => {
    const miktar = binde(k.miktar);
    await rezerveyiAsmasin(db, k.malzemeId, k.statuId, g.uretimEmriId, miktar, { alinan: { konumId: k.konumId, partiId: k.partiId, kalite: 'serbest' } });
    if (await kilitliEksik(db, k, miktar) > 0n) throw cakisma(DEVREYE_STOK_DEGISTI);
    const id = await sorgular.hareketYaz(db, hareket({
      tur: 'cikis', malzemeId: k.malzemeId, miktar: k.miktar, kisiId: g.kisiId, partiId: k.partiId, partiSecimi: k.partiId === null ? null : 'en_eski', kaynakKonumId: k.konumId,
      kaynakStatuId: k.statuId, kaynakKaliteDurumu: 'serbest', cikisNedeni: sarf ? 'uretime_sarf' : 'diger', uretimEmriId: g.uretimEmriId, isEmriId, aciklama: aciklama(ek),
      devreye: { almaId: g.devreyeAlmaId, tur: sarf ? 'devreye_sarf' : 'devreye_ara' },
    }));
    await bakiyeDegistir(db, { malzemeId: k.malzemeId, konumId: k.konumId, partiId: k.partiId, statuId: k.statuId, kaliteDurumu: 'serbest', fark: -miktar });
    // Ayrılan sıfırda durarak düşer: geri almada yalnız gerçekten düşen geri verilir.
    await sorgular.devreyeRezerveDususuYaz(db, id, await sorgular.rezerveAzalt(db, { malzemeId: k.malzemeId, statuId: k.statuId, uretimEmriId: g.uretimEmriId, miktar: k.miktar }));
  };
  const gir = async (x: { isEmriId: number; malzemeId: number; statuId: number | null; istasyonId: number | null; konumId: number | null; miktar: string | null }, tur: 'devreye_ara' | 'devreye_giris', ek: string): Promise<void> => {
    if ((x.konumId === null && x.istasyonId === null) || x.miktar === null) throw cakisma(ISTASYONSUZ);
    const konumId = x.konumId ?? await istasyonKonumuBul(db, x.istasyonId!, 'istasyonId');
    const partiId = await uretimPartisi(db, { malzemeId: x.malzemeId, uretimEmriId: g.uretimEmriId, refakatPartisiId: null, kisiId: g.kisiId });
    await sorgular.hareketYaz(db, hareket({
      tur: 'giris', malzemeId: x.malzemeId, miktar: x.miktar, kisiId: g.kisiId, partiId, partiSecimi: 'giris', hedefKonumId: konumId, hedefStatuId: x.statuId, hedefKaliteDurumu: 'serbest',
      girisKaynagi: 'uretim', uretimEmriId: g.uretimEmriId, isEmriId: x.isEmriId, aciklama: aciklama(ek),
      devreye: { almaId: g.devreyeAlmaId, tur },
    }));
    await bakiyeDegistir(db, { malzemeId: x.malzemeId, konumId, partiId, statuId: x.statuId, kaliteDurumu: 'serbest', fark: binde(x.miktar) });
  };
  await korumali(async () => {
    for (const x of g.girdiler) for (const k of x.kaynaklar) await cikar(x.isEmriId, k, true, 'geçmiş üretimin hammaddesi');
    for (const x of g.onler) {
      if (x.yon === 'fazla') for (const k of x.kaynaklar) await cikar(x.isEmriId, k, false, `OP ${String(x.oncekiOpNo)} çıktısının fazlası`);
      else await gir({ ...x, konumId: null }, 'devreye_ara', `OP ${String(x.oncekiOpNo)} çıktısı`);
    }
    if (g.bitmis === null) return;
    await gir({ ...g.bitmis, statuId: null }, 'devreye_giris', 'bitmiş parça');
  });
}

// ---- Geri alma ---------------------------------------------------------------------------------------------------------------------
type Hareket = sorgular.DevreyeHareketi;
const yeri = (h: Hareket) => ({ malzemeId: h.malzemeId, konumId: h.konumId, partiId: h.partiId, statuId: h.statuId, kaliteDurumu: 'serbest' as const });

// Hareketler yeniden eskiye geri alınırken her yerde ve her ayrılanda ne kalacağı. Eksiye düşerek geri alma yoktur: devreye almanın girdiği
// parça yerinde değilse ya da bir emre ayrıldıysa engeldir. Emrin kendi ayırdığı da sayılır; yoksa ayrılan stoktan çok kalırdı.
async function geriAlmaHesabi(db: Db, hareketler: readonly Hareket[], almaZamani: string): Promise<DevreyeStokGeriAlmaHesabi> {
  const ozetler = await malzemeOzetleri(db, [...new Set(hareketler.map((h) => h.malzemeId))]);
  const adi = (id: number): string => { const o = ozetler.get(id); return o?.kod ?? o?.ad ?? 'malzeme'; };
  const yerdeki = new Map<string, bigint>();
  // null: ayrılan yok, sınır yalnız yerdeki miktardır.
  const ayrilmamis = new Map<string, bigint | null>();
  const engeller: string[] = [];
  for (const h of hareketler) {
    const yer = JSON.stringify([h.malzemeId, h.konumId, h.partiId, h.statuId]);
    const sahip = h.statuId === null ? await partininSahibi(db, h.partiId) : null;
    const statu = JSON.stringify([h.malzemeId, h.statuId, sahip]);
    if (!yerdeki.has(yer)) {
      yerdeki.set(yer, binde(await sorgular.yerdekiMiktar(db, h)) - binde(await sorgular.yoldaAyrilan(db, h.malzemeId, h.konumId, h.partiId, h.statuId)));
    }
    if (!ayrilmamis.has(statu)) {
      // Müşterinin partisi olan kartta bizim satırın sınırı bizim miktardır; müşterininki ayrılmış sayılmaz.
      const duran = await sorgular.sahipliStatuToplami(db, h.malzemeId, h.statuId);
      const toplam = h.statuId !== null || sahip !== null ? binde(duran.toplam) : [...duran.sahipli.values()].reduce((t, m) => t - binde(m), binde(duran.toplam));
      const serbest = await kullanilabilirStatu(db, h.malzemeId, h.statuId, null, toplam, { musteri: sahip });
      ayrilmamis.set(statu, serbest < toplam ? serbest : null);
    }
    const ayrilmayan = ayrilmamis.get(statu) ?? null;
    const miktar = binde(h.miktar);
    if (h.tur === 'cikis') {
      yerdeki.set(yer, yerdeki.get(yer)! + miktar);
      if (ayrilmayan !== null) ayrilmamis.set(statu, ayrilmayan + miktar - binde(h.rezerve ?? '0'));
      continue;
    }
    const satir = { malzeme: adi(h.malzemeId), birim: ozetler.get(h.malzemeId)?.birim ?? null, miktar: h.miktar };
    if (yerdeki.get(yer)! < miktar) engeller.push(yerindeDegilEngeli({ ...satir, konum: h.konum, kalan: bindenMetin(yerdeki.get(yer)!), cikis: await sorgular.yerdenSonCikis(db, h) }));
    else if (ayrilmayan !== null && ayrilmayan < miktar) engeller.push(ayrilmisEngeli({ ...satir, ayrilmamis: bindenMetin(ayrilmayan) }));
    yerdeki.set(yer, yerdeki.get(yer)! - miktar);
    if (ayrilmayan !== null) ayrilmamis.set(statu, ayrilmayan - miktar);
  }
  const donenler = [...new Set(hareketler.flatMap((h) => (h.tur === 'cikis' && h.statuId === null ? [h.malzemeId] : [])))];
  const sayilanlar = [...await sorgular.malzemeSayimTarihleri(db, donenler)].flatMap(([id, t]) =>
    (t.sonSayim !== null && Date.parse(t.sonSayim) > Date.parse(almaZamani) ? [{ malzeme: adi(id), sonSayim: t.sonSayim }] : []));
  return { engeller, uyarilar: [], rezerveBilinmiyor: hareketler.some((h) => h.tur === 'cikis' && h.rezerve === null), sayilanlar };
}
export const devreyeStokGeriAlmaHesabi: DevreyeStokGeriAlmaCozucusu = async (db, g) => {
  const stok = await geriAlmaHesabi(db, await sorgular.devreyeHareketleri(db, g.devreyeAlmaId), g.almaZamani);
  const logo = await devreyeLogoUyarilari(db, g.devreyeAlmaId);
  return { ...stok, engeller: [...stok.engeller, ...logo.engeller], uyarilar: logo.uyarilar };
};

export const devreyeStokGeriAl: DevreyeStokGeriAlicisi = async (db, g) => {
  await devreyeGonderiminiKapat(db, (await sorgular.almaninDevreyeFisleri(db, g.devreyeAlmaId)).map((f) => f.id), true);
  const okunan = await sorgular.devreyeHareketleri(db, g.devreyeAlmaId);
  for (const id of [...new Set(okunan.map((h) => h.malzemeId))].sort((a, b) => a - b)) await sorgular.rezerveKilidi(db, id);
  await siraliKilitle(db, ...okunan.map(yeri));
  // Stok Merkezi emri kilitlemez: hareketler ve yerdeki parça kilitten sonra yeniden okunur.
  const hareketler = await sorgular.devreyeHareketleri(db, g.devreyeAlmaId);
  const { engeller } = await geriAlmaHesabi(db, hareketler, g.almaZamani);
  if (engeller[0] !== undefined) throw cakisma(engeller[0]);
  for (const h of hareketler) {
    await tersCevir(db, g.kisiId, h.id, false, g.aciklama);
    if (h.tur === 'cikis') await rezerveDegistir(db, { malzemeId: h.malzemeId, statuId: h.statuId, uretimEmriId: g.uretimEmriId, fark: binde(h.rezerve ?? '0') });
  }
};
