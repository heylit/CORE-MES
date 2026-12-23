import type { Db } from '#cekirdek/db.ts';
import { istasyonGetir } from '../../istasyonlar/disari.ts';
import { malzemeOzeti, malzemeOzetleri } from '../../malzemeler/disari.ts';
import { type DevreyeStokHesabi, type DevreyeStokIstegi, emirMalzemeIhtiyaci, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { type KaynakAdayi, kaynaktanSec, miktarinAdedi, onFarki } from '../devreye-alma-kurallar.ts';
import { binde, bindenMetin, birikimliMiktar, elleSarfMahsubu, type GelenOrani, ihtiyacToplami, sktGecmisMi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { fasonYariParcasi } from './dis-akis.ts';
import { sktBugun } from './ortak.ts';
import { adimBilgisi, adimGirdiPayi, dalliTasima, kullanilabilirStatu, statuler, tasinanStatusu } from './uretim.ts';

// 4760: SmartES'te ilerlemiş emrin stok önizlemesi. Hesap var olan adım planındandır; yalnız okur, konum ya da statü satırı açmaz.
const KARTSIZ = 'Emrin ürünü malzeme kartına bağlı değil; hammadde ve ara parça hesaplanmaz.';
const BIRLESME = 'Birden çok öncüllü adımda adet hesaplanamaz; dal başına elle girilir.';
const ISTASYONSUZ = 'Adımın istasyonu yok; parçanın gireceği yer belli değil.';
const GIRDI_BILGISI_YOK = 'Adımın reçetesi okunamadı; hammadde hesaplanamaz.';
const GIRDISIZ = 'Emrin reçetesinde girdi malzemesi yok; hammadde ve ara parça hesaplanmaz.';

type Girdi = DevreyeStokHesabi['girdiler'][number];
type On = DevreyeStokHesabi['onler'][number];
type Kaynak = Girdi['kaynaklar'][number];
type Istek = DevreyeStokIstegi;
type OnIstegi = Istek['onler'][number];
// acilmamis: statü satırı henüz yok (yalnız okumada); o statüde stok da yoktur.
interface OnParca { opNo: number; malzemeId: number; statuId: number | null; acilmamis: boolean; miktar: string; bolen?: number; oran?: GelenOrani }

// Konumu hiç açılmamış istasyonda stok yoktur; 0 hiçbir konumla eşleşmez.
const istasyonKonumu = async (db: Db, istasyonId: number | null): Promise<number> => (istasyonId === null ? null : await sorgular.istasyonKonumu(db, istasyonId)) ?? 0;

async function kaynakSatirlari(db: Db, secilen: readonly (KaynakAdayi & { alinan: bigint })[]): Promise<Kaynak[]> {
  const e = await sorgular.konumPartiEtiketleri(db, secilen.map((x) => x.konumId), secilen.flatMap((x) => (x.partiId === null ? [] : [x.partiId])));
  return secilen.map((x) => ({
    konumId: x.konumId, konum: e.konumlar.get(x.konumId) ?? String(x.konumId), partiId: x.partiId, lotNo: x.partiId === null ? null : e.partiler.get(x.partiId)?.lotNo ?? null,
    miktar: bindenMetin(x.alinan), eldeki: bindenMetin(x.serbest),
  }));
}

// Kullanılabilir adaylar (tüketim sırasıyla); son kullanma tarihi geçmiş lot müdür onayı ister, önerilmez.
async function adaylar(db: Db, g: { malzemeId: number; statuId: number | null; konumId: number; uretimEmriId: number; heryer: boolean }): Promise<KaynakAdayi[]> {
  const l = await sorgular.uretimGirdiKaynaklari(db, g.malzemeId, g.statuId, g.konumId, g.uretimEmriId, g.heryer);
  const { partiler } = await sorgular.konumPartiEtiketleri(db, [], l.flatMap((x) => (x.partiId === null ? [] : [x.partiId])));
  return l.filter((x) => x.partiId === null || !sktGecmisMi(partiler.get(x.partiId)?.sonKullanma ?? null, sktBugun()))
    .map((x) => ({ konumId: x.konumId, partiId: x.partiId, serbest: binde(x.serbest) })).filter((x) => x.serbest > 0n);
}

async function girdiSatirlari(db: Db, g: Istek): Promise<Girdi[]> {
  const satirlar: (Omit<Girdi, 'kaynaklar' | 'eksik' | 'kod' | 'ad' | 'birim' | 'sonSayim' | 'acilisGirisi' | 'verilen' | 'miktar' | 'ihtiyac'> & { ihtiyac: bigint; istasyonId: number | null })[] = [];
  for (const a of g.girdiler) {
    if (a.adet <= 0) continue;
    const bilgi = await adimBilgisi(db, a.isEmriId);
    const pay = await adimGirdiPayi(db, g.uretimEmriId, a.isEmriId, a.adet);
    if (bilgi === null || pay === null) {
      satirlar.push({ isEmriId: a.isEmriId, malzemeId: 0, adet: a.adet, ihtiyac: 0n, istasyonId: a.istasyonId, engel: GIRDI_BILGISI_YOK });
      continue;
    }
    // Pay, önceki adımdan gelen parçayı da taşır; reçetenin statüsüz girdisi depodan gelendir.
    const recete = new Set(bilgi.girdiler.map((x) => x.malzemeNo));
    const toplam = new Map<number, bigint>();
    for (const p of pay) if (p.statuId === null && recete.has(p.malzemeId)) toplam.set(p.malzemeId, (toplam.get(p.malzemeId) ?? 0n) + p.miktar);
    for (const [malzemeId, ihtiyac] of toplam) if (ihtiyac > 0n) satirlar.push({ isEmriId: a.isEmriId, malzemeId, adet: a.adet, ihtiyac, istasyonId: a.istasyonId, engel: null });
  }
  if (satirlar.length === 0) return [];
  const idler = [...new Set(satirlar.flatMap((x) => (x.malzemeId === 0 ? [] : [x.malzemeId])))];
  const [ozetler, tarihler] = [await malzemeOzetleri(db, idler), await sorgular.malzemeSayimTarihleri(db, idler)];
  const emirIhtiyaci = ihtiyacToplami(((await emirMalzemeIhtiyaci(db, g.uretimEmriId)) ?? []).map((m) => ({ malzemeId: m.malzemeNo, brut: m.brut })));
  // Aynı malzeme birden çok adımda düşebilir: elle verilen ve eldeki stok satırlar boyunca bir kez harcanır.
  const cekilen = new Map<number, { net: bigint; elle: bigint }>();
  const harcanan = new Map<string, bigint>();
  const ayrilan = new Map<number, bigint>();
  const sonuc: Girdi[] = [];
  for (const s of satirlar) {
    const { ihtiyac, istasyonId, ...ortak } = s;
    const o = ozetler.get(s.malzemeId);
    const t = tarihler.get(s.malzemeId);
    if (s.engel !== null) {
      sonuc.push({ ...ortak, kod: null, ad: null, birim: null, ihtiyac: '0', verilen: '0', miktar: '0', kaynaklar: [], eksik: null, sonSayim: null, acilisGirisi: null });
      continue;
    }
    const c = cekilen.get(s.malzemeId) ?? await statusuzCekilen(db, g.uretimEmriId, s.malzemeId);
    const verilen = elleSarfMahsubu({ istenen: ihtiyac, elle: c.elle, net: c.net, ihtiyac: emirIhtiyaci.get(s.malzemeId) ?? null });
    const istenen = ihtiyac - verilen;
    cekilen.set(s.malzemeId, { elle: c.elle - verilen, net: c.net + istenen });
    const l = (await adaylar(db, { malzemeId: s.malzemeId, statuId: null, konumId: await istasyonKonumu(db, istasyonId), uretimEmriId: g.uretimEmriId, heryer: false }))
      .map((x) => ({ ...x, serbest: x.serbest - (harcanan.get(`${String(x.konumId)}:${String(x.partiId)}`) ?? 0n) })).filter((x) => x.serbest > 0n);
    const alinmis = ayrilan.get(s.malzemeId) ?? 0n;
    const hak = await kullanilabilirStatu(db, s.malzemeId, null, g.uretimEmriId, istenen + alinmis) - alinmis;
    const k = kaynaktanSec(l, istenen, hak > 0n ? hak : 0n);
    for (const x of k.secilen) harcanan.set(`${String(x.konumId)}:${String(x.partiId)}`, (harcanan.get(`${String(x.konumId)}:${String(x.partiId)}`) ?? 0n) + x.alinan);
    ayrilan.set(s.malzemeId, alinmis + istenen - k.eksik);
    sonuc.push({
      ...ortak, kod: o?.kod ?? null, ad: o?.ad ?? null, birim: o?.birim ?? null, ihtiyac: bindenMetin(ihtiyac), verilen: bindenMetin(verilen), miktar: bindenMetin(istenen),
      kaynaklar: await kaynakSatirlari(db, k.secilen), eksik: k.eksik > 0n ? bindenMetin(k.eksik) : null, sonSayim: t?.sonSayim ?? null, acilisGirisi: t?.acilisGirisi ?? null,
    });
  }
  return sonuc;
}

// Emrin statüsüz stoktan net çektiği (sarf ve statüye çevirme) ve bunun elle verileni.
async function statusuzCekilen(db: Db, uretimEmriId: number, malzemeId: number): Promise<{ net: bigint; elle: bigint }> {
  let net = 0n;
  let elle = 0n;
  for (const a of await sorgular.emrinHavuzAkisi(db, uretimEmriId, malzemeId)) {
    if (a.kaynakStatuId === null) net += binde(a.miktar);
    if (a.tur === 'transfer' && a.hedefStatuId === null) net -= binde(a.miktar);
    if (a.elle) elle += binde(a.miktar);
  }
  return { net, elle };
}

// Adımın önünde bekleyen parça: önceki adımın çıktısı (malzeme, statü, parça başına miktar). Birleşmede dal başına bir satır.
async function onParcalari(db: Db, g: Istek, urunNo: number, o: { isEmriId: number; oncekiOpNo: number }): Promise<{ birlesme: boolean; parcalar: OnParca[] }> {
  const bilgi = await adimBilgisi(db, o.isEmriId);
  if (bilgi === null) return { birlesme: false, parcalar: [] };
  const dalli = await dalliTasima(db, urunNo, bilgi, g.uretimEmriId);
  if (dalli !== null) return { birlesme: dalli.kaynak.tur === 'birlesme', parcalar: dalli.gelenler.map((p) => ({ ...p, acilmamis: false })) };
  const p = await fasonYariParcasi(db, g.uretimEmriId, urunNo, o.isEmriId);
  if (p === null) return { birlesme: false, parcalar: [] };
  const okunan = p.statuId !== null || p.emirPartisi || tasinanStatusu === null ? p.statuId : await tasinanStatusu(db, { malzemeNo: urunNo, opNo: o.oncekiOpNo, uretimEmriId: g.uretimEmriId });
  // Statüsü olmayan rotada parça ilerlerken stokta görünmez: hammadde son adımda düşer (4641); yalnız son adımın önü hammadde bekler.
  if (okunan === null && !p.emirPartisi && !bilgi.sonAdim) return { birlesme: false, parcalar: [] };
  return { birlesme: false, parcalar: [{ opNo: o.oncekiOpNo, malzemeId: p.malzemeId, statuId: p.statuId, acilmamis: okunan === 'acilmamis', miktar: p.birim }] };
}

const net = async (db: Db, uretimEmriId: number, p: OnParca, oku: (db: Db, g: { uretimEmriId: number; malzemeId: number; statuId: number | null }) => Promise<string>): Promise<bigint> =>
  (p.acilmamis ? 0n : binde(await oku(db, { uretimEmriId, malzemeId: p.malzemeId, statuId: p.statuId })));

async function onSatirlari(db: Db, g: Istek, urunNo: number): Promise<On[]> {
  const statuAdlari = new Map((await statuler(db)).statuler.map((x) => [x.id, x.ad]));
  const satirlar: On[] = [];
  for (const o of g.onler) {
    const { birlesme, parcalar } = await onParcalari(db, g, urunNo, o);
    for (const p of parcalar) {
      const m = await malzemeOzeti(db, p.malzemeId);
      const ortak = {
        isEmriId: o.isEmriId, oncekiOpNo: p.opNo, fason: o.fason, malzemeId: p.malzemeId, kod: m?.kod ?? null, ad: m?.ad ?? null, birim: m?.birim ?? null,
        statuAd: p.statuId === null ? null : statuAdlari.get(p.statuId) ?? null, yetmeyen: null, kaynaklar: [],
      };
      if (birlesme) {
        satirlar.push({ ...ortak, yon: 'eksik', adet: null, miktar: null, olmali: null, var: null, konum: null, uyarilar: [], engel: BIRLESME });
        continue;
      }
      const s = await onSatiri(db, g, urunNo, o, p, ortak);
      if (s !== null) satirlar.push(s);
    }
  }
  return satirlar;
}

async function onSatiri(
  db: Db, g: Istek, urunNo: number, o: OnIstegi, p: OnParca, ortak: Omit<On, 'yon' | 'adet' | 'miktar' | 'olmali' | 'var' | 'konum' | 'uyarilar' | 'engel'>,
): Promise<On | null> {
  const miktarOf = (adet: number): bigint => birikimliMiktar(BigInt(adet) * 1000n, 0n, p.miktar, p.bolen, p.oran);
  const olcu = Math.max(1000, Math.abs(o.fark));
  const adetOf = (m: bigint): number => miktarinAdedi(m, olcu, miktarOf(olcu));
  const elle = p.acilmamis ? { emirli: '0', emirsiz: '0' } : await sorgular.elleStatuNeti(db, { malzemeId: p.malzemeId, statuId: p.statuId, uretimEmriId: g.uretimEmriId, acilma: g.acilma });
  const f = onFarki({
    gereken: o.fark < 0 ? -miktarOf(-o.fark) : miktarOf(o.fark), yazilmis: await net(db, g.uretimEmriId, p, sorgular.yazilmisDevir), elle: binde(elle.emirli),
  });
  if (f === null) return null;
  const mevcut = await net(db, g.uretimEmriId, p, sorgular.emrinStatuNeti);
  const adet = adetOf(f.miktar);
  const varAdet = adetOf(mevcut);
  const birim = ortak.birim === null ? '' : ` ${ortak.birim}`;
  const uyarilar = [
    ...(f.elleKapatan > 0n ? [`${String(adetOf(f.elleKapatan))} parça elle yazılmış, düşüldü.`] : []),
    ...(f.yon === 'eksik' && p.statuId !== null && binde(elle.emirsiz) > 0n ? [`Emre bağlı olmayan ${bindenMetin(binde(elle.emirsiz))}${birim} bu statüye elle çevrilmiş; düşülmedi.`] : []),
    ...await gidisUyarisi(db, g, p, o, miktarOf),
  ];
  const satir = { ...ortak, yon: f.yon, adet, miktar: bindenMetin(f.miktar), var: varAdet, olmali: f.yon === 'eksik' ? varAdet + adet : varAdet - adet, uyarilar };
  if (f.yon === 'eksik') {
    const istasyon = o.istasyonId === null ? null : await istasyonGetir(db, o.istasyonId);
    const yok = istasyon === null || (!istasyon.aktif && (await istasyonKonumu(db, o.istasyonId)) === 0);
    return { ...satir, konum: istasyon?.ad ?? null, engel: yok ? ISTASYONSUZ : null };
  }
  // Fason önünün fazlası firmadan dönmüş parça olabilir: sonraki adımın önündeki parça önce aranır. Emrin kendi parçası kadar alınır.
  const yerler = [...(o.sonrakiIsEmriId === null ? [] : (await onParcalari(db, g, urunNo, { isEmriId: o.sonrakiIsEmriId, oncekiOpNo: p.opNo })).parcalar), p];
  const secilen: (KaynakAdayi & { alinan: bigint })[] = [];
  let kalan = f.miktar;
  for (const y of yerler) {
    if (y.acilmamis || kalan <= 0n) continue;
    const tavan = await net(db, g.uretimEmriId, y, sorgular.emrinStatuNeti);
    const k = kaynaktanSec(await adaylar(db, { malzemeId: y.malzemeId, statuId: y.statuId, konumId: await istasyonKonumu(db, o.istasyonId), uretimEmriId: g.uretimEmriId, heryer: true }), kalan, tavan > 0n ? tavan : 0n);
    secilen.push(...k.secilen);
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

export async function devreyeStokHesabi(db: Db, g: Istek): Promise<DevreyeStokHesabi> {
  const emir = await uretimEmriOzeti(db, g.uretimEmriId);
  const urunNo = emir?.malzemeNo ?? null;
  if (urunNo === null) return { neden: KARTSIZ, girdiler: [], onler: [] };
  const girdiler = await girdiSatirlari(db, g);
  if (girdiler.length > 0 && girdiler.every((x) => x.engel === GIRDI_BILGISI_YOK)) return { neden: GIRDISIZ, girdiler: [], onler: [] };
  return { neden: null, girdiler, onler: await onSatirlari(db, g, urunNo) };
}
