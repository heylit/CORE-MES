import { UygulamaHatasi } from '#cekirdek/hata.ts';
import type { HataKodu } from '#paylasilan/hata.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { emirBaslat, emirBitir, emirSayim, hataliKarariVer, kararliSayimiSonuclandir, testAcilisKontrolModeli, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { DalAdimi, Dizi } from './elle-payi-ortak.test.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import { binde, bindenMetin, emirlereBol } from './kurallar.ts';
import { paylaraBol } from './servis/kol-emri.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import * as sorgular from './sorgular.ts';

// 5154: stok durum üreteci. Tohumdan iş türü ve işlem sırası üretir, sırayı gerçek sunucuda koşar, her işlemden sonra kendi parça sayımıyla
// (ürünün sorgularından okunmaz) stoku karşılaştırır. Yapı (emir, adım, kimlik) üründen okunur; adetler yalnız buradaki modelindir.
// Kurallar: K1 eksi satır, K2 haksız uyarı, K3 haksız ret, K4 bitmeyen iş, K5 hâl başına stok, K6 ayrılan ve elle pay, K7 geri alma, K8 mamul,
// K9 öteki işin ayrılanı, K10 haksız kabul, K11 reddedilen işlemin izi. Veriler uydurmadır.

export interface Kurulum {
  kanal: 'ret' | 'terminal'; rota: 'duz' | 'onde' | 'cift' | 'dalli' | 'derin'; aralik: 10 | 100; adet: number; bir: '5' | '1.6666';
  elle: 'yok' | 'kismi' | 'hepsi'; bosta: number; fason: boolean; komsu: boolean;
}
export const ISLEMLER = [
  'say', 'say', 'say', 'say', 'bitir', 'bitir', 'hurda', 'azalt', 'hatali', 'hatali', 'hepsiHatali', 'karar', 'karar', 'karar', 'kismiKarar',
  'dagit', 'kol', 'kolIptal', 'birlestir', 'gidis', 'gidis', 'donus', 'donus', 'gidisDuzelt', 'fazla', 'fazlaHurda', 'fazlaGeri', 'yasak', 'kolIptal',
] as const;
export type IslemAdi = typeof ISLEMLER[number];
export interface Islem { is: IslemAdi; e: number; n: number }
export interface Senaryo { tohum: number; kurulum: Kurulum; islemler: Islem[]; bitis: number; dalKolu: boolean; darFazla: boolean }
export interface Bulgu { kural: string; islem: string; imza: string; ayrinti: string }
// yumusak: stoku bozmayan bulgular; koşu sürer ki arkalarındaki hata görünsün.
export interface Sonuc { bulgu: Bulgu | null; yumusak: (Bulgu & { satir: number })[]; iz: string[]; yuvarlama: number; sayac: Record<string, { denendi: number; atlandi: number; beklenenRet: number }> }

// mulberry32: aynı tohum her makinede aynı sırayı verir.
export function zarAt(tohum: number): (n: number) => number {
  let a = tohum >>> 0;
  return (n) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

// kapali: bilinen hataları tetikleyen işlemler; arkalarındaki hatalar görünsün diye üretilmez.
const malzemesiOnde = (r: Kurulum['rota']): boolean => r === 'onde' || r === 'cift';
// rota verilirse tohumun seçtiğinin yerine geçer; onde ve cift (5470): malzeme ikinci ya da üçüncü operasyonda yazılı,
// öndekiler malzemesiz.
export function senaryoUret(tohum: number, g: { kapali?: readonly string[]; boy?: number; rota?: Kurulum['rota'] } = {}): Senaryo {
  const zar = zarAt(tohum);
  const sec = <T>(l: readonly T[]): T => l[zar(l.length)]!;
  const secilen = sec(['duz', 'duz', 'dalli', 'derin'] as const), rota = g.rota ?? secilen;
  const kurulum: Kurulum = {
    kanal: sec(['ret', 'terminal'] as const), rota, aralik: sec([10, 100] as const), adet: sec([1, 4, 6, 9, 9]), bir: (g.kapali ?? []).includes('kesir') ? '5' : sec(['5', '5', '1.6666'] as const),
    elle: sec(['yok', 'yok', 'kismi', 'hepsi'] as const), bosta: sec([0, 0, 40]), fason: rota !== 'dalli' && !malzemesiOnde(rota) && zar(3) === 0, komsu: zar(3) === 0,
  };
  const secenek = ISLEMLER.filter((i) => !(g.kapali ?? []).includes(i));
  const boy = g.boy ?? 6 + zar(14);
  return { tohum, kurulum, islemler: Array.from({ length: boy }, () => ({ is: sec(secenek), e: zar(1000), n: zar(1000) })), bitis: zar(1_000_000), dalKolu: !(g.kapali ?? []).includes('dalKolu'), darFazla: !(g.kapali ?? []).includes('darFazla') };
}

// Elle yazılan sıra: "işlem e n"; e yerini, n adedini ya da kararı seçer.
export function elleSenaryo(kurulum: Partial<Kurulum>, sira: string[], bitis = 7): Senaryo {
  return {
    tohum: 0, bitis, dalKolu: true, darFazla: true,
    kurulum: { kanal: 'ret', rota: 'duz', aralik: 10, adet: 2, bir: '5', elle: 'yok', bosta: 0, fason: false, komsu: false, ...kurulum },
    islemler: sira.map((y) => { const [is, e, n] = y.split(' '); return { is: is as IslemAdi, e: Number(e), n: Number(n) }; }),
  };
}
export const bulguMetni = (b: Bulgu): string => `${b.kural} ${b.islem}: ${b.imza}`;

// Rota: malzemenin girdiği ve parçanın geçtiği operasyonlar. ikinci: B dalının malzemesi (mamule 2 kg).
interface RotaTanimi { adimlar: DalAdimi[]; oncul: Map<number, number[]>; fasonOp: number | null }
function rotaKur(k: Kurulum): RotaTanimi {
  const o = (i: number): number => i * k.aralik;
  const fasonOp = k.fason ? o(2) : null;
  const adimlar: DalAdimi[] = k.rota === 'duz' ? [{ op: o(1), ham: k.bir }, { op: o(2) }, { op: o(3) }]
    : k.rota === 'onde' ? [{ op: o(1) }, { op: o(2), ham: k.bir }, { op: o(3) }]
    : k.rota === 'cift' ? [{ op: o(1) }, { op: o(2) }, { op: o(3), ham: k.bir }]
    : k.rota === 'dalli' ? [{ op: o(1), dal: 'A', oncul: [], ham: k.bir }, { op: o(3), dal: 'B', oncul: [], ikinci: '2' }, { op: o(5), oncul: [o(1), o(3)] }]
      : [{ op: o(1), dal: 'A', oncul: [], ham: k.bir }, { op: o(2), dal: 'A', oncul: [o(1)] }, { op: o(3), dal: 'B', oncul: [], ikinci: '2' }, { op: o(5), oncul: [o(2), o(3)] }, { op: o(6), oncul: [o(5)] }];
  return { adimlar, oncul: new Map(adimlar.map((a, i) => [a.op, a.oncul ?? (i === 0 ? [] : [adimlar[i - 1]!.op])])), fasonOp };
}

type Tip = 'rota' | 'kalite' | 'rework' | 'tekrar';
interface MAdim { ie: number; op: number; sira: number; tip: Tip; asil: number; saglam: number; hurda: number; ayrilan: number; kabul: number; cikan: number; giden: number; donen: number; durum: string; fason: boolean }
interface MEmir { id: number; kok: number; ust: number | null; birlesme: number | null; adet: number; hataliOp: number | null; ustKayit: boolean; durum: string; katilan: Map<number, number>; adimlar: MAdim[]; kapandi: boolean }
interface MKayit { id: number; emir: number; hedef: number; op: number; adet: number; karar: string | null }

class Bozuldu extends Error {
  readonly bulgu: Bulgu;
  constructor(bulgu: Bulgu) { super(`${bulgu.kural} ${bulgu.islem}: ${bulgu.ayrinti}`); this.bulgu = bulgu; }
}
const fark = (a: string, b: string): string => (JSON.parse(a) as unknown[][]).map((l, i) => { const m = (JSON.parse(b) as unknown[][])[i]!.map((y) => JSON.stringify(y)), n = l.map((y) => JSON.stringify(y)); return `önce ${n.filter((y) => !m.includes(y)).join(' ')} sonra ${m.filter((y) => !n.includes(y)).join(' ')}`; }).join(' | ');
const yuvarla = (x: number): number => Math.round(x * 10_000) / 10_000;

// Stoku bozmayan haksız ret ve uyarılar (işin önünü kesiyorsa bitirme aşaması K4 ile yakalar).
const YUMUSAK_ILETI = /eksi bakiyeyle bitti|bölündüğü adımdan önceki adım bitmeden|adım parti gelmeden bitirilemez|Sonraki adım başladığı için hatalı|hedef \d+; \d+ fazla|bölünmüş emrin adedi/;

// gozcu: her işlemden sonra, modelin kendi denetiminden önce çağrılır.
export function durumUreticiOrtami(ad: string, gozcu?: (g: { kokler: number[]; islem: string; fazla: boolean; satir: number }) => Promise<void>) {
  const t = fasonOrtami(ad);
  const sorgu = <T>(sql: string, p: unknown[] = []): Promise<T[]> => t.o().sahip.sorgu(sql, p) as Promise<T[]>;

  async function kos(s: Senaryo): Promise<Sonuc> {
    const { kurulum: g } = s;
    const rota = rotaKur(g);
    const bir = Number(g.bir), iz: string[] = [];
    const sonuc: Sonuc = { bulgu: null, yumusak: [], iz, yuvarlama: 0, sayac: {} };
    const emirler = new Map<number, MEmir>();
    const kayitlar: MKayit[] = [];
    let sonAyrilan: number | null = null;
    const kararHurda = new Map<string, number>();
    const iptalden = new Map<string, number>();
    let fazla: { emir: number; ie: number; tur: 'saglam' | 'hurda'; once: string } | null = null;
    let islem = 'kur';
    t.kanalSec(g.kanal);
    t.uyarilar.splice(0);
    const bozul = (kural: string, imza: string, ayrinti: string): never => { throw new Bozuldu({ kural, islem, imza, ayrinti }); };

    const yumusak = (kural: string, imza: string, ayrinti: string): void => {
      if (!sonuc.yumusak.some((y) => y.kural === kural && y.islem === islem && y.imza === imza)) sonuc.yumusak.push({ kural, islem, imza, ayrinti, satir: iz.length });
    };
    const sade = (m: string): string => m.replace(/\d+([.,]\d+)?/g, 'N').slice(0, 160);
    const komsuAdet = g.komsu ? 4 : 0;
    const ustKg = (n: number): number => Math.ceil(yuvarla(n * bir) * 1000) / 1000;
    const elleKg = g.elle === 'yok' ? 0 : g.elle === 'hepsi' ? ustKg(g.adet) : Math.max(1, Math.floor((g.adet * bir) / 3));
    const konan = yuvarla(ustKg(g.adet) + ustKg(komsuAdet) + g.bosta);
    const ikinciKonan = 200;
    const kur = { adet: g.adet, birAdet: g.bir, stok: String(konan), adimlar: rota.adimlar };
    const x: FasonIsi = rota.fasonOp === null ? { k: await t.kur(kur), firma: 0, isEmriId: 0 } : await t.isKur({ ...kur, fasonOp: rota.fasonOp });
    const k: Dizi = x.k;
    const tekHat = g.rota === 'duz' || malzemesiOnde(g.rota);
    if (!tekHat) await sorgu('UPDATE stok_bakiye SET miktar = $2 WHERE malzeme_id = $1', [k.ikinci, ikinciKonan]);
    const kokler = [k.id];
    if (g.komsu) kokler.push(await komsuAc(k, komsuAdet, rota, x.firma));
    if (elleKg > 0) await t.verildi(k, String(elleKg));

    // --- yapı: emir ve adımlar üründen, adetler modelden
    const yeniAdim = (a: { ie: number; op: number; sira: number; tur: string; ad: string; ek: string | null; durum: string; fason: boolean }, e: MEmir): MAdim => {
      const ekOp = /^OP (\d+)/.exec(a.ek ?? '');
      const tip: Tip = a.tur === 'ek' ? 'kalite' : a.tur === 'rework' ? (ekOp ? 'tekrar' : 'rework') : e.hataliOp === a.op ? 'tekrar' : 'rota';
      const asil = tip === 'rota' ? a.op : ekOp ? asilOp(Number(ekOp[1]), e) : tip === 'tekrar' ? a.op : sonAyrilan ?? e.hataliOp ?? 0;
      return { ie: a.ie, op: a.op, sira: a.sira, tip, asil, saglam: 0, hurda: 0, ayrilan: 0, kabul: 0, cikan: 0, giden: 0, donen: 0, durum: a.durum, fason: a.fason };
    };
    // Tekrar adımının numarası rotada yoktur; rotadaki aslı en yakın alt operasyondur.
    const asilOp = (op: number, e: MEmir): number => (rota.oncul.has(op) ? op : [...rota.oncul.keys()].filter((r) => r <= op).at(-1) ?? e.hataliOp ?? op);
    const esitle = async (yeni: (id: number) => Partial<MEmir> = () => ({})): Promise<void> => {
      const satirlar = await sorgu<{ id: number; ust: number | null; b: number | null; uk: boolean; d: string; kok: number; ie: number; op: number; sira: number; tur: string; ad: string; ek: string | null; ad_durum: string; fason: boolean }>(
        `WITH RECURSIVE f(id, kok) AS (SELECT e.id, e.id FROM uretim_emri e WHERE e.id = ANY($1::int[]) UNION ALL SELECT e.id, f.kok FROM f JOIN uretim_emri e ON e.ust_emir_id = f.id)
         SELECT e.id, e.ust_emir_id AS ust, e.birlesme_op_no AS b, e.ust_kayit AS uk, e.durum AS d, f.kok, i.id AS ie, i.op_no AS op, i.sira, i.tur, i.ad, i.ek_aciklama AS ek, i.durum AS ad_durum, i.fason_firma_id IS NOT NULL AS fason
           FROM f JOIN uretim_emri e ON e.id = f.id JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id ORDER BY e.id, i.sira`, [kokler]);
      const gorulen = new Set<number>();
      for (const r of satirlar) {
        let e = emirler.get(r.id);
        if (!e) {
          e = { id: r.id, kok: r.kok, ust: r.ust, birlesme: r.b, adet: 0, hataliOp: null, ustKayit: r.uk, durum: r.d, katilan: new Map(), adimlar: [], kapandi: false, ...yeni(r.id) };
          emirler.set(r.id, e);
        }
        Object.assign(e, { ustKayit: r.uk, durum: r.d, birlesme: r.b });
        gorulen.add(r.ie);
        const a = e.adimlar.find((y) => y.ie === r.ie);
        if (a) Object.assign(a, { durum: r.ad_durum, sira: r.sira });
        else e.adimlar.push(yeniAdim({ ie: r.ie, op: r.op, sira: r.sira, tur: r.tur, ad: r.ad, ek: r.ek, durum: r.ad_durum, fason: r.fason }, e));
      }
      for (const e of emirler.values()) {
        for (const a of e.adimlar) if (!gorulen.has(a.ie)) a.durum = 'iptal';
        e.adimlar.sort((a, b) => a.sira - b.sira);
        if (!e.kapandi && ['bitti', 'iptal'].includes(e.durum)) {
          e.kapandi = true;
          const u = e.ust === null || e.birlesme === null ? undefined : emirler.get(e.ust);
          if (u) { const p = sonOp(e); u.katilan.set(p, (u.katilan.get(p) ?? 0) + cikti(e, p)); }
        }
      }
    };
    const adimAcik = (a: MAdim): boolean => a.durum !== 'tamam' && a.durum !== 'iptal';
    const emirAcik = (e: MEmir): boolean => !e.kapandi && !e.ustKayit;
    const sonOp = (e: MEmir): number => rota.oncul.get(e.birlesme!)?.filter((p) => e.adimlar.some((a) => a.asil === p && a.tip !== 'kalite' && a.tip !== 'rework')).at(-1) ?? e.hataliOp ?? e.adimlar.at(-1)!.asil;
    const cikti = (e: MEmir, op: number): number => e.adimlar.filter((a) => a.asil === op && (a.tip === 'rota' || a.tip === 'tekrar')).reduce((n, a) => n + a.saglam + a.kabul, 0) + (e.katilan.get(op) ?? 0);
    const onceki = (e: MEmir, a: MAdim): MAdim | undefined => e.adimlar.filter((y) => y.sira < a.sira && y.durum !== 'iptal').at(-1);
    const giren = (e: MEmir, a: MAdim): number => {
      if (a.tip === 'kalite') return kayitlar.filter((h) => h.hedef === e.id && h.karar === null).reduce((n, h) => n + h.adet, 0);
      if (a.tip !== 'rota') {
        const p = onceki(e, a);
        if (!p) return e.adet;
        // Aynı emirde kalan rework: kararı rework olan kaydın adedi.
        return p.tip === 'kalite' ? p.kabul : p.saglam;
      }
      const onculler = rota.oncul.get(a.asil)!;
      return onculler.length === 0 ? e.adet : Math.min(...onculler.map((p) => (e.adimlar.some((y) => y.asil === p && y.tip !== 'kalite' && y.tip !== 'rework') || e.katilan.has(p) ? cikti(e, p) : e.adet)));
    };
    const kalan = (e: MEmir, a: MAdim): number => giren(e, a) - a.cikan - a.saglam - a.hurda - a.ayrilan;
    // Hatalı parçanın kolu sonraki adımı tutmaz (ayar Uyarır): iş sağlam parçayla başlar.
    const bekleyenKol = (e: MEmir, op: number, hatali = false): boolean => [...emirler.values()].some((y) => (hatali || y.hataliOp === null) && y.ust === e.id && !y.kapandi && y.birlesme !== null && y.birlesme <= op && ustundeMi(y.birlesme, op));
    const ustundeMi = (once: number, op: number): boolean => once === op || (rota.oncul.get(op) ?? []).some((p) => ustundeMi(once, p));
    const hazir = (e: MEmir, a: MAdim): boolean => {
      if (!emirAcik(e) || !adimAcik(a) || a.tip === 'kalite') return false;
      if (a.tip !== 'rota') { const p = onceki(e, a); return p === undefined || !adimAcik(p); }
      return (rota.oncul.get(a.asil) ?? []).every((p) => e.adimlar.every((y) => y.asil !== p || !adimAcik(y))) && !bekleyenKol(e, a.asil);
    };
    // Adımda birleşecek kol varken adım bitmez; düz rotada hatalı parçanın kolu sıradaki adıma kayar.
    const biter = (e: MEmir, a: MAdim): boolean => a.durum === 'calisiyor' && kalan(e, a) <= 0
      && (!bekleyenKol(e, a.asil, true) || (a.tip === 'rota' && tekHat && !g.fason && ardil(a.asil) !== null && !bekleyenKol(e, a.asil)));
    const fasonBiter = (e: MEmir, a: MAdim): boolean => a.fason && hazir(e, a) && a.donen > 0 && a.donen === a.giden && kalan(e, a) === 0 && !bekleyenKol(e, a.asil, true);
    // Bütün parçası rework'te hurda olan tekrar adımı boş kalır; açılıp kapatılır ki kolun parçası ilerlesin.
    // Kalanı partilere dağıtılan adım da boş kalır: işin tek parçasını katılan kol getirmiştir (kart 5192).
    const bosAdim = (e: MEmir, a: MAdim): boolean => a.durum === 'bekliyor' && !a.fason && hazir(e, a) && !calisan(e) && (a.tip === 'tekrar' ? giren(e, a) === 0 : a.tip === 'rota' && a.cikan > 0 && kalan(e, a) === 0) && a.sira < 1e6 && (e.birlesme !== null || [...e.katilan.values()].some((n) => n > 0));
    const calisan = (e: MEmir): MAdim | undefined => e.adimlar.find((a) => a.durum === 'calisiyor');
    const hepsi = (): [MEmir, MAdim][] => [...emirler.values()].flatMap((e) => e.adimlar.map((a): [MEmir, MAdim] => [e, a]));
    // Sayılabilir adım: çalışan ya da başlatılabilir (emirde başka çalışan yok).
    const sayilabilir = (): [MEmir, MAdim][] => hepsi().filter(([e, a]) => !a.fason && hazir(e, a) && (calisan(e) ?? a) === a && fazla?.ie !== a.ie);

    // --- stok beklentisi
    const coz = (kok: number, op: number): number => {
      let n = kararHurda.get(`${kok}/${op}`) ?? 0;
      for (const [e, a] of hepsi()) if (e.kok === kok && a.asil === op) {
        if (a.tip === 'rota' || a.tip === 'tekrar') n += a.saglam + a.hurda + a.kabul; else if (a.tip === 'rework') n += a.hurda;
      }
      return n;
    };
    // Malzemenin girdiği adımın önündeki malzemesiz adımda yalnız hurda hammadde yer.
    const onundekiler = (ilkOp: number): number[] => (malzemesiOnde(g.rota) ? rota.adimlar.map((a) => a.op).filter((op) => op < ilkOp) : []);
    const uretilen = (kok: number, op: number): number => hepsi().reduce((n, [e, a]) => (e.kok === kok && a.asil === op && (a.tip === 'rota' || a.tip === 'tekrar') ? n + a.saglam + a.kabul : n), 0);
    const ardil = (op: number): number | null => [...rota.oncul].find(([, p]) => p.includes(op))?.[0] ?? null;
    // Hammaddenin hâlleri birleşmeye kadardır: birleşen adımda malzeme mamule girer, sonrası mamulün hâlidir.
    const birlesim = [...rota.oncul].find(([, p]) => p.length > 1)?.[0] ?? null;
    const zincir = (op: number): number[] => { const l = [op]; for (let y = ardil(op); y !== null && op !== birlesim; y = y === birlesim ? null : ardil(y)) l.push(y); return l; };
    const kokAdet = new Map(kokler.map((id, i) => [id, i === 0 ? g.adet : komsuAdet]));
    const kokElle = (kok: number): number => (kok === k.id ? elleKg : 0);

    const goruntu = async (): Promise<string> => JSON.stringify([
      await sorgu('SELECT malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = ANY($1::int[]) AND miktar <> 0 GROUP BY 1, 2, 3, 4, 5 ORDER BY 1, 2, 3, 4, 5', [[k.ham, k.ikinci]]),
      await sorgu('SELECT malzeme_id, uretim_emri_id, statu_id, miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = ANY($1::int[]) AND miktar <> 0 ORDER BY 1, 2, 3', [[k.ham, k.ikinci]]),
      await sorgu('SELECT emir, statu_id, sum(m)::float8 AS m FROM (SELECT hedef_emir_id AS emir, statu_id, miktar AS m FROM stok_elle_payi WHERE malzeme_id = $1 UNION ALL SELECT kaynak_emir_id, statu_id, -miktar FROM stok_elle_payi WHERE malzeme_id = $1) p GROUP BY 1, 2 HAVING sum(m) <> 0 ORDER BY 1, 2', [k.ham]),
    ]);
    const sayimGoruntusu = async (): Promise<string> => JSON.stringify(await sorgu(
      'SELECT is_emri_id, tur, sum(adet)::int AS n FROM uretim_sayimi WHERE emir_id = ANY($1::int[]) GROUP BY 1, 2 HAVING sum(adet) <> 0 ORDER BY 1, 2', [[...emirler.keys()]]));

    const denetle = async (son = false): Promise<void> => {
      await gozcu?.({ kokler, islem, fazla: fazla !== null, satir: iz.length });
      // Hazırlık uyarısı stokla ilgili değildir.
      const uyari = t.uyarilar.splice(0).map((y) => y.replace(/Hazırlık uyarısı:.*?eksik maddeyi tamamla\.\s*/s, '')).filter((y) => y !== '');
      for (const y of fazla && islem.startsWith('fazla') ? [] : uyari) {
        if (/iş sağlam parçalarla başladı/.test(y) && !/eksik/.test(y)) continue;
        // Fazla sayılan parça kalan işin malzemesini gerçekten yemiştir.
        if (fazla && g.bosta === 0 && /Malzeme eksik|eksiye düştü/.test(y)) continue;
        // Bütün parçası hurda olan emrin durması beklenir.
        if (/Emir durdu: bütün parça hurda/.test(y) && /hurda/.test(islem)) continue;
        ((YUMUSAK_ILETI.test(y) && !/eksiye düştü/.test(y)) || islem === 'bitir tekrar' ? yumusak : bozul)('K2', sade(y), y);
      }
      for (const [malzeme, ilkOp, birim, konulan] of [[k.ham, rota.adimlar.find((a) => a.ham !== undefined)!.op, bir, konan], ...(tekHat ? [] : [[k.ikinci, 3 * g.aralik, 2, ikinciKonan] as const])] as const) {
        const ops = zincir(ilkOp), onde = onundekiler(ilkOp);
        const cekilen = (kok: number): number => coz(kok, ilkOp) + onde.reduce((n, op) => n + coz(kok, op) - uretilen(kok, op), 0);
        const satir = await sorgu<{ s: number | null; m: number; eksi: number }>(
          `SELECT split_part(s.kaynak_adim, '-o', 2)::int AS s, sum(b.miktar)::float8 AS m, COALESCE(sum(b.miktar) FILTER (WHERE b.miktar < 0), 0)::float8 AS eksi
             FROM stok_bakiye b LEFT JOIN recete_rota_statu s ON s.id = b.statu_id WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1`, [malzeme]);
        const olan = new Map(satir.map((r) => [r.s, r]));
        const elle = malzeme === k.ham ? elleKg : 0;
        const bekle = (hal: number | null): number => {
          if (hal === null) return konulan - elle - kokler.reduce((n, kok) => n + Math.min(cekilen(kok) * birim, Math.max(cekilen(kok), kokAdet.get(kok)!) * birim - (malzeme === k.ham ? kokElle(kok) : 0)), 0);
          return kokler.reduce((n, kok) => n + (uretilen(kok, hal) - coz(kok, ardil(hal)!)) * birim, 0);
        };
        const fazlaOp = fazla ? hepsi().find(([, a]) => a.ie === fazla!.ie)![1].asil : null;
        let serbestten = false;
        for (const hal of [null, ...ops.slice(0, -1)]) {
          const b = hal === null ? konulan - elle - kokler.reduce((n, kok) => n + Math.max(cekilen(kok) * birim - (malzeme === k.ham ? kokElle(kok) : 0), 0), 0) : bekle(hal), o = olan.get(hal)?.m ?? 0, eksi = olan.get(hal)?.eksi ?? 0;
          const izinli = fazla && (hal === null ? ops[0] === fazlaOp || onde.includes(fazlaOp!) : ardil(hal) === fazlaOp) ? birim : 0;
          if (eksi < -izinli - 0.0005) bozul('K1', `eksi ${hal === null ? 'hammadde' : 'ara'}`, `OP ${String(hal)} hâlinde eksi ${eksi}`);
          const alt = hal === null ? bekle(null) - (elle > 0 ? izinli : 0) : elle > 0 ? b - elle : b, d = o < alt ? o - alt : o > b ? o - b : 0;
          // Girdisi kalmamış fazla hurda, boşta hammadde varsa ondan düşer (STK-U3 sırası); ara hâldeki parçalar yerinde kalır.
          const hurda = fazla?.tur === 'hurda' && g.bosta >= birim && malzeme === k.ham && ops.includes(fazlaOp!) && fazlaOp !== ops[0];
          // Komşu işin aynı hâldeki parçası bu işin girdisi değildir; eksik, sayan işin kendi hesabından okunur.
          const fazlaKok = fazla === null ? null : emirler.get(fazla.emir)!.kok;
          const girdisiYok = fazlaKok !== null && hal !== null && uretilen(fazlaKok, hal) < coz(fazlaKok, ardil(hal)!);
          if (hurda && hal === null && Math.abs(d + birim) < 0.0205) serbestten = true;
          else if (serbestten && izinli > 0 && girdisiYok && Math.abs(d - birim) < 0.0205) serbestten = false;
          else if (Math.abs(d) > 0.0005) {
            if (g.bir !== '5' && Math.abs(d) <= 0.0205 && malzeme === k.ham) { if (son) sonuc.yuvarlama = Math.max(sonuc.yuvarlama, Math.abs(yuvarla(d))); if (Math.abs(d) > 0.0055) bozul('K5', `yuvarlama ${d < 0 ? '-' : '+'} ${hal === null ? 'hammadde' : 'ara'}`, `OP ${String(hal)}: beklenen ${yuvarla(b)}, olan ${o}`); }
            else if (fazla?.tur === 'hurda' && izinli > 0 && Math.abs(d - birim) < 0.0205) yumusak('K5', 'fazla hurda stoktan düşmedi', `beklenen ${yuvarla(b)}, olan ${o}`);
            // Fazla hurda, girdiden değil adımın sağlamından düşer (kart 5153).
            else if (fazla?.tur === 'hurda' && hal !== null && hal === fazlaOp && Math.abs(d + birim) < 0.0205) yumusak('K5', 'fazla hurda sağlam parçadan düştü', `beklenen ${yuvarla(b)}, olan ${o}`);
            // Elle verilen varken hangi parçanın elle malzemeden yapıldığı ara anda yer değiştirebilir; kesin ölçü iş bitincedir.
            else (elle > 0 && !son ? yumusak : bozul)('K5', `${d < 0 ? 'eksik' : 'fazla'} ${hal === null ? 'hammadde' : 'ara'}`, `${malzeme === k.ham ? 'hammadde' : 'ikinci malzeme'} OP ${String(hal)} hâli: beklenen ${yuvarla(b)}${alt === b ? '' : ` (en az ${yuvarla(alt)})`}, olan ${o}`);
          }
          olan.delete(hal);
        }
        if (serbestten) bozul('K5', 'fazla hurda iki yerden düştü', `OP ${String(fazlaOp)}`);
        if (olan.size > 0) bozul('K5', 'beklenmeyen hâl', JSON.stringify([...olan]));
        if (elle === 0 && !fazla) {
          for (const kok of kokler) {
            const aile = [...emirler.values()].filter((e) => e.kok === kok).map((e) => e.id);
            const ayr = new Map((await sorgu<{ s: number | null; m: number }>(
              `SELECT split_part(s.kaynak_adim, '-o', 2)::int AS s, sum(r.miktar)::float8 AS m FROM stok_rezerve r LEFT JOIN recete_rota_statu s ON s.id = r.statu_id WHERE r.malzeme_id = $1 AND r.uretim_emri_id = ANY($2::int[]) GROUP BY 1`, [malzeme, aile])).map((r) => [r.s, r.m]));
            for (const hal of ops.slice(0, -1)) {
              const b = aile.every((id) => emirler.get(id)!.kapandi || emirler.get(id)!.ustKayit) ? 0 : (uretilen(kok, hal) - coz(kok, ardil(hal)!)) * birim, o = ayr.get(hal) ?? 0;
              // Biten işin birleşmeye girmeyen fazla dal parçası serbest kalır.
              const artan = birlesim !== null && [...emirler.values()].some((e) => e.kok === kok && e.kapandi && e.durum === 'bitti') ? b : 0;
              const pay = g.bir === '5' ? 0.0005 : 0.0205;
              if (o > b + pay || o < b - artan - pay) bozul(kokler.length > 1 ? 'K9' : 'K6', `ayrılan ${o < b ? 'eksik' : 'fazla'}`, `kök ${kokler.indexOf(kok)} OP ${hal} hâli: ayrılan ${o}, beklenen ${yuvarla(b)}`);
            }
          }
        }
      }
      const sonAdim = rota.adimlar.at(-1)!.op;
      const mamul = (await sorgu<{ m: number }>('SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b WHERE b.malzeme_id = (SELECT malzeme_no FROM uretim_emri WHERE id = $1)', [k.id]))[0]!.m;
      const araMamul = birlesim === null || birlesim === sonAdim ? 0 : kokler.reduce((n, kok) => n + uretilen(kok, birlesim) - coz(kok, sonAdim), 0);
      const bm = araMamul + kokler.reduce((n, kok) => n + uretilen(kok, sonAdim), 0);
      if (mamul !== bm) bozul('K8', mamul < bm ? 'eksik mamul' : 'fazla mamul', `mamul stoku ${mamul}, beklenen ${bm} (ara hâlde ${araMamul})`);
    };

    // --- işlemler
    const yolla = t.yolla;
    const uret = async <T extends { uyari: string | null }>(is: Promise<T>): Promise<T> => { const c = await is; if (c.uyari !== null) t.uyarilar.push(c.uyari); return c; };
    const baslat = async (e: MEmir, a: MAdim): Promise<void> => {
      if (a.durum === 'calisiyor') return;
      await t.makineVer(e.id, true);
      await uret(yolla((db) => emirBaslat(db, t.kim('operator'), e.id, undefined, undefined, a.ie)));
      a.durum = 'calisiyor';
    };
    const sayYaz = async (e: MEmir, a: MAdim, adet: number, tur: 'saglam' | 'hurda'): Promise<void> => {
      const kisi = t.kim(adet < 0 ? 'yonetici' : 'operator');
      const yaz = (n: number) => uret(yolla((db) => emirSayim(db, kisi, e.id, { tur, adet: n, ...(tur === 'hurda' ? { hurdaNedeniId: hurdaNedeni } : {}) }, { isEmriId: a.ie })));
      // İlk parça onay bekler: önce bir parça sayılır ve onaylanır.
      const ilk = tur === 'saglam' && adet > 0 && a.saglam === 0;
      await yaz(ilk ? 1 : adet);
      if (ilk) {
        const b = (await sorgu<{ n: number }>("SELECT COALESCE(sum(adet), 0)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'karar_bekliyor'", [a.ie]))[0]!.n;
        if (b > 0) await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), e.id, 'onay', a.ie));
        if (adet > 1) await yaz(adet - 1);
      }
      a[tur] += adet;
    };
    const hurdaNedeni = (await sorgu<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'EP-H'"))[0]!.id;
    const tamam = async (c: Promise<{ durum: number; govde: unknown }>): Promise<unknown> => {
      const r = await c;
      const g2 = r.govde as { kod: HataKodu; mesaj: string };
      if (r.durum >= 500) throw new Error(`${r.durum} ${g2.mesaj}`);
      if (r.durum !== 200) throw new UygulamaHatasi(g2.kod, g2.mesaj);
      return r.govde;
    };
    const kapat = async (e: MEmir, a: MAdim): Promise<void> => { await uret(yolla((db) => emirBitir(db, t.kim('operator'), e.id, undefined, undefined, a.ie))); };
    const ayir = async (e: MEmir, a: MAdim, adet: number): Promise<void> => {
      const c = await tamam(t.istek('operator', 'POST', `/uretim-emirleri/${e.id}/hatali`, { hurdaNedeniKodu: 'EP-H', adet, isEmriId: a.ie })) as { kayitId: number; hedefEmir: { id: number }; uyari: string | null };
      if (c.uyari !== null) t.uyarilar.push(c.uyari);
      a.ayrilan += adet;
      kayitlar.push({ id: c.kayitId, emir: e.id, hedef: c.hedefEmir.id, op: a.asil, adet, karar: null });
      sonAyrilan = a.asil;
      await esitle(() => ({ adet, hataliOp: a.asil }));
      sonAyrilan = null;
    };
    const kararVer = async (h: MKayit, karar: 'kabul' | 'sartli_kabul' | 'rework' | 'hurda', adet?: number): Promise<void> => {
      const r = await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.id, { karar, not: 'ORN not', ncrKimlik: null, ...(adet === undefined ? {} : { adet }), beklenenAdet: h.adet }));
      if (r.uyari !== null) t.uyarilar.push(r.uyari);
      let y = h;
      const ana = emirler.get(h.emir)!;
      if (adet !== undefined && adet < h.adet) {
        const hedef = (await sorgu<{ id: number; hedef: number }>('SELECT id, hedef_emir_id AS hedef FROM uretim_emirleri_hatali_kaydi WHERE bolunen_kayit_id = $1 ORDER BY id DESC LIMIT 1', [h.id]))[0]!;
        const kolda = h.hedef !== h.emir;
        h.adet -= adet;
        if (kolda) emirler.get(h.hedef)!.adet -= adet;
        y = { id: hedef.id, emir: h.emir, hedef: hedef.hedef, op: h.op, adet, karar: null };
        kayitlar.push(y);
      }
      y.karar = karar;
      const kok = ana.kok;
      if (karar === 'hurda') kararHurda.set(`${kok}/${y.op}`, (kararHurda.get(`${kok}/${y.op}`) ?? 0) + y.adet);
      // Kabul edilen parça hatalı adımın sağlamıdır; kolda kolla birlikte katılır. Kol daha modelde yoksa eşitlemeden önce açılır.
      const hedefEmir = emirler.get(y.hedef);
      const isle = (e: MEmir): void => {
        const kalite = e.adimlar.filter((a) => a.tip === 'kalite' && a.asil === y.op).at(-1)!;
        if (karar === 'rework') { kalite.kabul += y.adet; return; }
        if (karar === 'hurda') return;
        (e.adimlar.filter((a) => a.tip === 'tekrar' && a.asil === y.op && a.sira > kalite.sira).at(-1) ?? e.adimlar.filter((a) => a.asil === y.op && a.tip !== 'rework' && a.tip !== 'kalite').at(-1) ?? hayalet(e, y.op)).kabul += y.adet;
      };
      if (hedefEmir) isle(hedefEmir);
      else {
        // Kısmi kararın kolu karar işlemi içinde açılıp kapanmış olabilir.
        const u = (await sorgu<{ ust: number | null; b: number | null }>('SELECT ust_emir_id AS ust, birlesme_op_no AS b FROM uretim_emri WHERE id = $1', [y.hedef]))[0]!;
        const e: MEmir = { id: y.hedef, kok, ust: u.ust, birlesme: u.b, adet: y.adet, hataliOp: y.op, ustKayit: false, durum: 'planli', katilan: new Map(), adimlar: [], kapandi: false };
        emirler.set(e.id, e);
        for (const a of await sorgu<{ ie: number; op: number; sira: number; tur: string; ad: string; ek: string | null; durum: string; fason: boolean }>('SELECT id AS ie, op_no AS op, sira, tur, ad, ek_aciklama AS ek, durum, fason_firma_id IS NOT NULL AS fason FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e.id])) e.adimlar.push(yeniAdim(a, e));
        isle(e);
      }
      await esitle();
    };
    // Kabulde kopya adım silinmiştir; kabul edilen parça modelde yerini bu satırda tutar.
    const hayalet = (e: MEmir, op: number): MAdim => { const a: MAdim = { ie: -e.id, op, sira: 1e6, tip: 'tekrar', asil: op, saglam: 0, hurda: 0, ayrilan: 0, kabul: 0, cikan: 0, giden: 0, donen: 0, durum: 'iptal', fason: false }; e.adimlar.push(a); return a; };
    const bekleyenKarar = (): MKayit[] => kayitlar.filter((h) => h.karar === null);
    const ilkAcik = (e: MEmir): MAdim | undefined => e.adimlar.find(adimAcik);

    const fasonAlinabilir = (): [MEmir, MAdim][] => hepsi().filter(([e, a]) => a.fason && hazir(e, a));
    // Fasondan kabul alanına dönen parça istasyona taşınır; hareketi, rafa yerleştirmedeki gibi, orada parçası duran işlerin adına yazılır.
    const istasyonaAl = async (): Promise<void> => {
      for (const b of await sorgu<{ konum: number; s: number | null; q: KaliteDurumu; m: string }>("SELECT b.konum_id AS konum, b.statu_id AS s, b.kalite_durumu AS q, b.miktar::text AS m FROM stok_bakiye b JOIN stok_konum kn ON kn.id = b.konum_id WHERE kn.kod LIKE '%KABUL' AND b.malzeme_id = $1 AND b.miktar > 0 ORDER BY b.id", [k.ham])) await t.tx(async (db) => {
        const yer = { malzemeId: k.ham, partiId: null, statuId: b.s, kaliteDurumu: b.q };
        for (const p of emirlereBol(binde(b.m), [...await paylaraBol(db, await sorgular.yerdekiEmirNetleri(db, { ...yer, konumId: b.konum }))].map(([uretimEmriId, net]) => ({ uretimEmriId, net })))) await sorgular.hareketYaz(db, hareket({
          tur: 'transfer', malzemeId: k.ham, miktar: bindenMetin(p.miktar), kisiId: t.kim('yonetici').id, partiId: null, partiSecimi: null, kaynakKonumId: b.konum, hedefKonumId: k.konum, kaynakStatuId: b.s, hedefStatuId: b.s,
          kaynakKaliteDurumu: b.q, hedefKaliteDurumu: b.q, uretimEmriId: p.uretimEmriId, aciklama: null,
        }));
        await bakiyeDegistir(db, { ...yer, konumId: b.konum, fark: -binde(b.m) });
        await bakiyeDegistir(db, { ...yer, konumId: k.konum, fark: binde(b.m) });
      });
    };
    const isi = (a: MAdim): FasonIsi => ({ ...x, isEmriId: a.ie });

    // Dönen: denenen işlemin açıklaması; null ise uygulanacak yer yoktur (atlandı).
    const uygula = async (i: Islem): Promise<string | null> => {
      const al = <T>(l: T[]): T | undefined => (l.length === 0 ? undefined : l[i.e % l.length]);
      const ad = (e: MEmir, a: MAdim): string => `#${[...emirler.keys()].indexOf(e.id)} OP ${a.op}${a.tip === 'rota' ? '' : ` ${a.tip}`}`;
      switch (i.is) {
        case 'say': case 'hurda': {
          const y = al(sayilabilir().filter(([e, a]) => kalan(e, a) > 0)); if (!y) return null;
          const [e, a] = y, tur = i.is === 'say' ? 'saglam' as const : 'hurda' as const, m = kalan(e, a), n = i.is === 'hurda' ? 1 + (i.n % Math.min(2, m)) : i.n % 3 === 0 ? m : 1 + (i.n % m);
          islem = `${i.is} ${a.tip}`; iz.push(`${ad(e, a)}: ${n} ${tur}`);
          await baslat(e, a); await sayYaz(e, a, n, tur); await esitle(); return '';
        }
        case 'bitir': {
          const y = al([...sayilabilir().filter(([e, a]) => biter(e, a)), ...hepsi().filter(([e, a]) => fasonBiter(e, a) || bosAdim(e, a))]); if (!y) return null;
          if (y[1].fason) { islem = 'fasonTamamla'; iz.push(`${ad(...y)}: fason tamamla`); await tamam(t.istek('yonetici', 'POST', `/adimli-emirler/${y[0].id}/is-emirleri/${y[1].ie}/fason-tamamla`)); await esitle(); return ''; }
          islem = `bitir ${y[1].tip}`; iz.push(`${ad(...y)}: bitir`); if (y[1].durum === 'bekliyor' && y[1].tip === 'tekrar') yumusak('K4', 'parçası kalmayan tekrar adımı kendiliğinden kapanmıyor', ad(...y));
          await baslat(...y); await kapat(...y); await esitle(); return '';
        }
        case 'azalt': {
          const y = al(sayilabilir().filter(([, a]) => a.durum === 'calisiyor' && a.saglam > 1)); if (!y) return null;
          islem = `azalt ${y[1].tip}`; iz.push(`${ad(...y)}: sağlam 1 geri`); await sayYaz(...y, -1, 'saglam'); return '';
        }
        case 'hatali': case 'hepsiHatali': {
          const y = al(sayilabilir().filter(([e, a]) => kalan(e, a) > 0 && a.tip !== 'rework' && (i.is === 'hatali' || a.saglam + a.hurda === 0))); if (!y) return null;
          const [e, a] = y, m = kalan(e, a), n = i.is === 'hepsiHatali' ? m : 1 + (i.n % m);
          islem = `${i.is} ${a.tip}`; iz.push(`${ad(e, a)}: ${n} hatalı ayır${n === m ? ' (kalanın hepsi)' : ''}`);
          await baslat(e, a); await ayir(e, a, n); return '';
        }
        case 'karar': case 'kismiKarar': {
          const h = al(bekleyenKarar().filter((y) => i.is === 'karar' || y.adet > 1)); if (!h) return null;
          const karar = (['kabul', 'sartli_kabul', 'rework', 'rework', 'hurda'] as const)[i.n % 5]!, n = i.is === 'karar' ? undefined : 1 + (i.n % (h.adet - 1));
          islem = `${i.is} ${karar}`; iz.push(`OP ${h.op} hatalısı (${h.adet}): ${n ?? 'hepsi'} ${karar}`); await kararVer(h, karar, n); return '';
        }
        case 'dagit': {
          const y = al([...emirler.values()].flatMap((e): [MEmir, MAdim][] => { const a = ilkAcik(e); return emirAcik(e) && a && !a.fason && hazir(e, a) && kalan(e, a) > 1 && e.birlesme === null && !bekleyenKol(e, 1e9, true) && !kolVar(e) && !(calisan(e) && calisan(e) !== a) && a.ie !== fazla?.ie ? [[e, a]] : []; })); if (!y) return null;
          const [e, a] = y, m = kalan(e, a), ilk = 1 + (i.n % (m - 1)), adetler = m - ilk > 1 && i.n % 3 === 0 ? [ilk, 1, m - ilk - 1] : [ilk, m - ilk];
          islem = `dagit ${a.tip}`; iz.push(`${ad(e, a)}: partilere dağıt ${adetler.join(' + ')}`);
          const c = await tamam(t.istek('planlama', 'POST', `/adimli-emirler/${e.id}/partilere-dagit`, { surum: await t.surum(e.id), partiler: adetler.map((adet) => ({ adet })) })) as { altEmirIdleri: number[] };
          for (const p of c.altEmirIdleri) await t.makineVer(p, true);
          const ilkMi = onceki(e, a) === undefined || (rota.oncul.get(a.asil)?.length === 0 && a.tip === 'rota');
          e.adet -= m; if (!ilkMi) a.cikan += m;
          await esitle((id) => ({ adet: adetler[c.altEmirIdleri.indexOf(id)]!, hataliOp: e.hataliOp })); return '';
        }
        case 'kol': {
          const y = al(sayilabilir().filter(([e, a]) => (g.rota === 'duz' || s.dalKolu) && a.tip === 'rota' && kalan(e, a) > 1 && ardil(a.asil) !== null && !(e.birlesme !== null && ustundeMi(e.birlesme, ardil(a.asil)!)) && e.adimlar.some((b) => b.asil === ardil(a.asil)))); if (!y) return null;
          const [e, a] = y, n = 1 + (i.n % (kalan(e, a) - 1)), b = ardil(a.asil)!;
          islem = 'kol'; iz.push(`${ad(e, a)}: ${n} parça kola, OP ${b}'de birleşir`);
          const c = await tamam(t.istek('planlama', 'POST', `/adimli-emirler/${e.id}/bol`, { adimSira: a.sira, adet: n, birlesmeOpNo: b, surum: await t.surum(e.id) })) as { altEmirId: number };
          await t.makineVer(c.altEmirId);
          a.cikan += n;
          await esitle(() => ({ adet: n, hataliOp: e.hataliOp === a.asil ? a.asil : null })); return '';
        }
        case 'kolIptal': {
          const e = al([...emirler.values()].filter((y) => emirAcik(y) && y.birlesme !== null && y.hataliOp === null && y.adimlar.every((a) => a.durum === 'bekliyor') && !kolVar(y) && (g.rota === 'duz' || rota.oncul.get(y.adimlar[0]!.asil)!.length === 0))); if (!e) return null;
          islem = 'kolIptal'; iz.push(`#${[...emirler.keys()].indexOf(e.id)}: kol iptal`);
          await tamam(t.istek('yonetici', 'POST', `/adimli-emirler/${e.id}/iptal`, { surum: await t.surum(e.id) }));
          // İptal edilen kolun parçası artık yapılmayacaktır: işin adedi düşer.
          const u = emirler.get(e.ust!)!, a = u.adimlar.find((y) => y.asil === e.adimlar[0]!.asil && y.cikan >= e.adet)!;
          if (rota.oncul.get(a.asil)!.length === 0) { a.cikan -= e.adet; u.adet -= e.adet; }
          // Önceki adımda yapılmış parçası işten çıkar, yarı mamul olarak boşta kalır.
          else for (const p of rota.oncul.get(a.asil)!) iptalden.set(`${e.kok}/${p}`, (iptalden.get(`${e.kok}/${p}`) ?? 0) + e.adet);
          e.kapandi = true; e.adet = 0; await esitle(); return '';
        }
        case 'birlestir': {
          const y = al([...emirler.values()].flatMap((e): [MEmir, MEmir][] => [...emirler.values()].flatMap((b): [MEmir, MEmir][] =>
            (e.id !== b.id && e.ust !== null && e.ust === b.ust && [e, b].every((z) => emirAcik(z) && z.birlesme === null && z.hataliOp === null && !kolVar(z) && z.adimlar.every((a) => a.durum === 'bekliyor')) && e.adimlar.length === b.adimlar.length ? [[e, b]] : [])))); if (!y) return null;
          const [e, b] = y;
          islem = 'birlestir'; iz.push(`#${[...emirler.keys()].indexOf(e.id)}: #${[...emirler.keys()].indexOf(b.id)} ile birleştir`);
          await tamam(t.istek('planlama', 'POST', `/adimli-emirler/${e.id}/birlestir`, { kaynakEmirId: b.id, surum: await t.surum(e.id), kaynakSurum: await t.surum(b.id) }));
          e.adet += b.adet; b.adet = 0; b.kapandi = true; await esitle(); return '';
        }
        case 'gidis': {
          const y = al(fasonAlinabilir().filter(([e, a]) => giren(e, a) - a.cikan - a.giden > 0)); if (!y) return null;
          const [e, a] = y, m = giren(e, a) - a.cikan - a.giden, n = i.n % 2 === 0 ? m : 1 + (i.n % m);
          islem = 'gidis'; iz.push(`${ad(e, a)}: fasona ${n}`);
          const c = await tamam(t.gidisYaz(isi(a), n)) as { tasinamayan?: number | null };
          a.giden += n; // Elle verilenle yapılan parça stokta görünmez, taşınacak satırı yoktur.
          if ((c.tasinamayan ?? 0) * bir > kokElle(e.kok) + 0.0205) bozul('K3', 'taşınamayan parça', `${String(c.tasinamayan)} / ${n}`);
          await esitle(); return '';
        }
        case 'donus': {
          const y = al(hepsi().filter(([e, a]) => a.fason && emirAcik(e) && adimAcik(a) && a.giden > a.donen)); if (!y) return null;
          const [e, a] = y, m = a.giden - a.donen, n = i.n % 2 === 0 ? m : 1 + (i.n % m);
          islem = 'donus'; iz.push(`${ad(e, a)}: fasondan ${n} döner`);
          await tamam(t.donus(isi(a), n)); a.donen += n; a.saglam += n; await istasyonaAl();
          await esitle(); return '';
        }
        case 'gidisDuzelt': {
          const y = al(hepsi().filter(([e, a]) => a.fason && emirAcik(e) && adimAcik(a) && a.donen === 0 && a.giden > 1)); if (!y) return null;
          const son = (await sorgu<{ n: number }>("SELECT adet::int AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis' AND ters_hareket_id IS NULL ORDER BY id DESC LIMIT 1", [y[1].ie]))[0]!.n;
          if (son < 2) return null;
          islem = 'gidisDuzelt'; iz.push(`${ad(...y)}: son gidiş ${son} yerine ${son - 1}`); await tamam(t.gidisDuzelt(isi(y[1]), son - 1)); y[1].giden -= 1; await esitle(); return '';
        }
        case 'fazla': case 'fazlaHurda': {
          if (fazla || (g.bosta === 0 && !s.darFazla)) return null;
          const y = al(sayilabilir().filter(([e, a]) => a.tip === 'rota' && (kalan(e, a) > 0 || (a.durum === 'calisiyor' && a.saglam > 0)) && !bekleyenKol(e, a.asil, true))); if (!y) return null;
          const [e, a] = y, tur = i.is === 'fazla' ? 'saglam' as const : 'hurda' as const;
          const m = kalan(e, a);
          if (m > 0) { islem = `say ${a.tip}`; iz.push(`${ad(e, a)}: ${m} saglam`); await baslat(e, a); await sayYaz(e, a, m, 'saglam'); await esitle(); onceki11 = [await goruntu(), await sayimGoruntusu()]; }
          islem = i.is; const once = await goruntu(); iz.push(`${ad(e, a)}: 1 fazla ${tur}`);
          fazla = { emir: e.id, ie: a.ie, tur, once }; sira = 0;
          await sayYaz(e, a, 1, tur); return '';
        }
        case 'fazlaGeri': {
          if (!fazla) return null;
          await fazlayiGeriAl(); return '';
        }
        case 'yasak': return yasakDene(i);
      }
    };
    const kolVar = (e: MEmir): boolean => [...emirler.values()].some((y) => y.ust === e.id && !y.kapandi);
    let sira = 0;
    let onceki11: string[] = [];
    const fazlayiGeriAl = async (): Promise<void> => {
      const f = fazla!, [e, a] = hepsi().find(([, y]) => y.ie === f.ie)!;
      islem = 'fazlaGeri'; iz.push(`#${[...emirler.keys()].indexOf(e.id)} OP ${a.op}: fazla ${f.tur} geri`);
      await sayYaz(e, a, -1, f.tur); fazla = null;
      const simdi = await goruntu();
      if (sira !== 1 || simdi === f.once) return;
      const [o1, o2] = [f.once, simdi].map((y) => JSON.stringify((JSON.parse(y) as unknown[])[0]));
      if (o1 !== o2) bozul('K7', 'stok eski hâle dönmedi', fark(f.once, simdi)); else yumusak('K7', 'ayrılan ya da elle pay eski hâle dönmedi', fark(f.once, simdi));
    };
    // K10, K11: modelin yasak dediği işlem reddedilir ve iz bırakmaz.
    const yasakDene = async (i: Islem): Promise<string | null> => {
      const al = <T>(l: T[]): T | undefined => (l.length === 0 ? undefined : l[i.e % l.length]);
      const adaylar: [string, () => Promise<unknown>][] = [];
      const bekleyen = al(hepsi().filter(([e, a]) => emirAcik(e) && a.tip === 'rota' && !a.fason && a.durum === 'bekliyor' && !calisan(e) && [...emirler.values()].some((y) => y.ust === e.id && !y.kapandi && y.hataliOp === null && y.birlesme === a.asil)));
      if (bekleyen) adaylar.push(['kol gelmeden başlat', () => yolla((db) => emirBaslat(db, t.kim('operator'), bekleyen[0].id, undefined, undefined, bekleyen[1].ie))]);
      const hat = al(sayilabilir().filter(([e, a]) => a.durum === 'calisiyor' && a.tip !== 'rework' && kalan(e, a) >= 0));
      if (hat) adaylar.push(['kalandan fazla hatalı', () => tamam(t.istek('operator', 'POST', `/uretim-emirleri/${hat[0].id}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: kalan(...hat) + 1, isEmriId: hat[1].ie }))]);
      const fas = al(fasonAlinabilir());
      if (fas) adaylar.push(['girenden fazla fason gidişi', () => tamam(t.gidisYaz(isi(fas[1]), giren(...fas) - fas[1].cikan - fas[1].giden + 1))]);
      const dis = al(hepsi().filter(([e, a]) => a.fason && emirAcik(e) && adimAcik(a) && a.giden > a.donen));
      if (dis) adaylar.push(['parça dışarıdayken fason tamamla', () => tamam(t.istek('yonetici', 'POST', `/adimli-emirler/${dis[0].id}/is-emirleri/${dis[1].ie}/fason-tamamla`))]);
      const y = adaylar.length === 0 ? undefined : adaylar[i.n % adaylar.length]; if (!y) return null;
      islem = `yasak: ${y[0]}`; iz.push(`(denenir) ${y[0]}`);
      try { await y[1](); } catch (h) { if (h instanceof UygulamaHatasi) { iz.push(`  ret: ${h.message}`); return ''; } throw h; }
      return bozul('K10', y[0], 'kabul edildi');
    };

    // --- koşu
    const yap = async (i: Islem): Promise<void> => {
      const c = sonuc.sayac[i.is] ??= { denendi: 0, atlandi: 0, beklenenRet: 0 };
      onceki11 = [await goruntu(), await sayimGoruntusu()];
      sira += 1;
      try {
        if (await uygula(i) === null) { c.atlandi += 1; return; }
        c.denendi += 1;
      } catch (h) {
        if (!(h instanceof UygulamaHatasi)) throw h;
        iz.push(`  RET (${islem}): ${h.message}`);
        const fazlaRet = fazla !== null && islem.startsWith('fazla') && islem !== 'fazlaGeri';
        if (fazlaRet) fazla = null;
        // Fazla parçaya yetecek sahipsiz malzeme yoksa ret kanalı sayımı almaz.
        if (!(((fazlaRet && /Önceki adımın parçası/.test(h.message)) || ((fazlaRet || fazla !== null) && g.bosta === 0)) && /yetmiyor|başka emre ayrılı/.test(h.message))) (YUMUSAK_ILETI.test(h.message) || (g.rota !== 'duz' && /henüz sayılmamış adedi aşamaz|sonraki adımlar başlamamış olmalı|bütün adede tek karar verilir/.test(h.message)) ? yumusak : bozul)('K3', sade(h.message), h.message);
        c.beklenenRet += 1;
        if (JSON.stringify([await goruntu(), await sayimGoruntusu()]) !== JSON.stringify(onceki11)) bozul('K11', 'ret iz bıraktı', islem);
      }
      await denetle();
    };
    const zar = zarAt(s.bitis);
    try {
      await esitle((id) => ({ adet: kokAdet.get(id) ?? 0 }));
      await denetle();
      for (const i of s.islemler) await yap(i);
      iz.push('-- düz yoldan bitirme');
      sira += 1;
      if (fazla) { await fazlayiGeriAl(); await denetle(); }
      let ilerleme = 0;
      for (let tur = 0; ; tur += 1) {
        const retler = (): number => Object.values(sonuc.sayac).reduce((n, c) => n + c.beklenenRet, 0);
        if (tur > 200 || tur - ilerleme > 25) {
          const kalanlar = JSON.stringify([...emirler.values()].filter(emirAcik).map((e) => [[...emirler.keys()].indexOf(e.id), e.adimlar.filter(adimAcik).map((a) => a.op)]));
          // Bir dalı bütünüyle hurda olan işten ürün çıkmaz; öteki dalın bitememesi stoku bozmaz.
          const oluDal = g.rota !== 'duz' && kokler.some((kok) => [...rota.oncul].some(([op, p]) => p.length === 0 && uretilen(kok, op) === 0));
          (oluDal ? yumusak : bozul)('K4', oluDal ? 'dalı biten iş açık kaldı' : 'iş bitmiyor', kalanlar);
          break;
        }
        const oncelik: Islem[] = [];
        if (bekleyenKarar().length > 0) oncelik.push({ is: 'karar', e: zar(1000), n: 5 * zar(9) + [0, 1, 2, 4][zar(4)]! });
        if (sayilabilir().some(([e, a]) => biter(e, a)) || hepsi().some(([e, a]) => fasonBiter(e, a) || bosAdim(e, a))) oncelik.push({ is: 'bitir', e: zar(1000), n: 0 });
        if (sayilabilir().some(([e, a]) => kalan(e, a) > 0)) oncelik.push({ is: 'say', e: zar(1000), n: 3 * zar(300) });
        if (fasonAlinabilir().some(([e, a]) => giren(e, a) - a.cikan - a.giden > 0)) oncelik.push({ is: 'gidis', e: zar(1000), n: zar(1000) });
        if (hepsi().some(([e, a]) => a.fason && emirAcik(e) && adimAcik(a) && a.giden > a.donen)) oncelik.push({ is: 'donus', e: zar(1000), n: zar(1000) });
        if (oncelik.length === 0) break;
        const once = retler();
        await yap(oncelik[zar(oncelik.length)]!);
        if (retler() === once) ilerleme = tur;
      }
      islem = 'son';
      const acik = [...emirler.values()].filter((e) => !e.ustKayit && !['bitti', 'iptal'].includes(e.durum));
      // Hiç parçası kalmayan emir durur; kapatması planlamanındır.
      const parcali = acik.filter((e) => e.adimlar.filter(adimAcik).some((a) => a.tip === 'kalite' || kalan(e, a) > 0));
      if (parcali.length > 0) bozul('K4', 'iş açık kaldı', JSON.stringify(parcali.map((e) => [e.id, e.durum, e.adimlar.filter(adimAcik).map((a) => [a.op, a.tip, kalan(e, a)])])));
      // Parçası kalmamış kol ana işi tutmaz, ürünü çıkan iş açık durmaz.
      const bosta = parcali.length > 0 ? [] : acik.filter((e) => e.birlesme !== null || e.adimlar.some((a) => ardil(a.asil) === null && a.tip !== 'kalite' && a.saglam > 0));
      if (bosta.length > 0) yumusak('K4', 'parçasız iş açık kaldı', JSON.stringify(bosta.map((e) => [e.id, e.durum, e.birlesme])));
      await denetle(acik.length === 0);
      // Kapanan işte hiçbir parça iki adım arasında kalmaz; dallı işte yalnız eşi olmayan dal parçası artar.
      if (acik.length === 0) for (const kok of kokler) {
        const kalanlar = [...rota.oncul.keys()].filter((op) => ardil(op) !== null).map((op) => ({ op, n: uretilen(kok, op) - coz(kok, ardil(op)!) - (iptalden.get(`${kok}/${op}`) ?? 0) }));
        // Dalların artığı ayrı partilerdeyse eşleşmez: bir partide A, ötekinde B dalının parçası hurda olmuştur.
        const eslesir = hepsi().some(([e, a]) => e.kok === kok && a.asil === birlesim && a.tip === 'rota' && kalan(e, a) > 0);
        // Ana işe katılmadan biten kolun parçası da yolda kalmıştır: kendi birleşme adımı yoktur, katılacağı iş onu hiç görmez.
        const katilmayan = [...emirler.values()].some((e) => e.kok === kok && e.ust !== null && e.durum === 'bitti' && e.birlesme === null
          && !e.adimlar.some((a) => a.asil === birlesim) && e.adimlar.some((a) => a.tip !== 'kalite' && a.saglam + a.kabul > 0));
        const birlesen = birlesim === null ? [] : kalanlar.filter((y) => rota.oncul.get(birlesim)!.includes(y.op));
        if (kalanlar.some((y) => y.n > 0 && !birlesen.includes(y)) || (birlesen.length > 0 && birlesen.every((y) => y.n > 0) && (eslesir || katilmayan))) bozul('K4', 'iş kapandı, parça yolda kaldı', JSON.stringify(kalanlar));
      }
      const ayr = await sorgu('SELECT uretim_emri_id, statu_id, miktar FROM stok_rezerve WHERE malzeme_id = $1 AND miktar <> 0', [k.ham]);
      if (ayr.length > 0 && acik.length === 0) bozul('K6', 'sonda ayrılan kaldı', JSON.stringify(ayr));
    } catch (h) {
      if (h instanceof Bozuldu) sonuc.bulgu = h.bulgu;
      else sonuc.bulgu = { kural: 'HATA', islem, imza: String((h as Error).message).replace(/\d+/g, 'N').slice(0, 160), ayrinti: String((h as Error).stack).slice(0, 900) };
    } finally { t.uyarilar.splice(0); t.kanalSec('ret'); }
    return sonuc;
  }

  // Aynı ürünü ve aynı hammaddeyi kullanan ikinci iş.
  async function komsuAc(k: Dizi, adet: number, rota: RotaTanimi, firma: number): Promise<number> {
    const e = (await sorgu<{ m: number; r: number; p: number }>('SELECT malzeme_no AS m, kaynak_rota_revizyonu_id AS r, proje_id AS p FROM uretim_emri WHERE id = $1', [k.id]))[0]!;
    const makineler: number[] = [];
    for (const a of rota.adimlar) makineler.push((await sorgu<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'Tezgah', $2) RETURNING id", [`KMS${k.id}-${a.op}`, t.istasyon()]))[0]!.id);
    testAcilisKontrolModeli('rota');
    const id = (await t.tx((db) => uretimEmriAc(db, t.kim('planlama'), {
      malzemeNo: e.m, adet, teslim: null, kaynakRotaRevizyonId: e.r, projeId: e.p,
      isEmirleri: rota.adimlar.map((a, i) => ({
        ...t.adim(i + 1, makineler[i]!), opNo: a.op,
        ...(a.oncul === undefined ? {} : { dal: a.dal ?? null, adetCarpani: null, onculler: a.oncul.map((opNo) => ({ opNo, tur: 'bekleyen' as const, devirAdedi: null })) }),
        ...(a.op === rota.fasonOp ? { kaynak: { tur: 'fason' as const, id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 } : {}),
      })),
    })).finally(() => { testAcilisKontrolModeli('karantina'); })).uretimEmriId;
    await sorgu(`INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar)
      SELECT y.id, b.malzeme_no, b.miktar FROM uretim_emirleri_is_emri y JOIN uretim_emirleri_is_emri a ON a.uretim_emri_id = $2 AND a.op_no = y.op_no JOIN uretim_emirleri_is_emri_bileseni b ON b.is_emri_id = a.id WHERE y.uretim_emri_id = $1`, [id, k.id]);
    return id;
  }

  // Aynı kural ve aynı işlem aynı biçimde bozuldukça işlemler ve kurulum özellikleri eksiltilir.
  async function kisalt(s: Senaryo, b: Bulgu, azami = 60): Promise<{ senaryo: Senaryo; sonuc: Sonuc }> {
    const ayni = (y: Bulgu | null): boolean => y !== null && y.kural === b.kural && y.islem === b.islem && y.imza === b.imza;
    let en = s, sonuc = await kos(s), deneme = 0;
    const dene = async (y: Senaryo): Promise<boolean> => {
      if (deneme >= azami) return false;
      deneme += 1;
      const r = await kos(y);
      if (!ayni(r.bulgu)) return false;
      en = y; sonuc = r;
      return true;
    };
    for (let boy = Math.ceil(en.islemler.length / 2); boy >= 1; boy = boy === 1 ? 0 : Math.ceil(boy / 2)) {
      for (let i = 0; i < en.islemler.length;) if (!await dene({ ...en, islemler: en.islemler.filter((_, y) => y < i || y >= i + boy) })) i += boy;
    }
    const sade: Partial<Kurulum>[] = [{ komsu: false }, { bosta: 0 }, { elle: 'yok' }, { bir: '5' }, { fason: false }, { rota: 'duz' }, { rota: 'dalli', fason: false }, { kanal: 'ret' }, { adet: 2 }, { adet: 3 }, { adet: 4 }];
    for (const d of sade) if (Object.entries(d).some(([ad, v]) => en.kurulum[ad as keyof Kurulum] !== v) && !('adet' in d && d.adet! >= en.kurulum.adet)) await dene({ ...en, kurulum: { ...en.kurulum, ...d } });
    return { senaryo: en, sonuc };
  }
  return { kos, kisalt, ortam: t };
}
