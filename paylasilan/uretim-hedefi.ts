// 4640: üretim hedefi tek hesaptır. Üretim Terminali (vardiya hedefi, 4637) ve Üretim > Günlük Hedef sayfası (plan yerleşiminden
// günlük hedef, iş başlayınca kesinleşen hedef) aynı fonksiyonu kullanır; iki ekranda aynı iş için farklı sayı çıkmasın (fark 4).
// Saf ve deterministiktir: aynı girdiyle her açılışta aynı sayı; hedef kayda yazılmaz.
import type { PanoMakineDurumu, UretimPanosuCevabi } from './sozlesme/uretim-panosu.ts';

export type An = string | number | Date;
export interface Aralik { baslangic: An; bitis: An }

export interface UretimHedefiGirdisi {
  // Çalışma pencereleri: vardiyalar ya da plan yerleşiminin vardiyalarla kesişimi. Boşsa hedef verilmez.
  pencereler: readonly Aralik[];
  // Pencereden düşülen aralıklar: molalar ve planlı duruşlar. Bilinmiyorsa null; null düşülmez demektir.
  dusulenler?: readonly Aralik[] | null;
  // Hesabın başladığı an: işin başladığı an ya da plandaki başlangıcı. null ise ilk pencerenin başı.
  baslama: An | null;
  // Bu pencerelerde harcanacak kalan hazırlık (ayar) süresi; parça çıkmayan süre olarak net süreden düşülür. null düşülmez.
  kalanHazirlikDk: number | null;
  cevrimSn: number | null;
  // Bir çevrimde çıkan parça (çok gözlü bağlama); yoksa 1.
  cevrimdeParca?: number | null;
  // Emrin şu anki kalanı (bu pencerelerde yapılan düşülmüş); null ise sınır yok.
  kalanAdet: number | null;
  // Bu pencerelerde yapılan iyi adet (hurda sayılmaz).
  yapilan?: number;
  // Plana göre önde/geride için şimdiki an; yoksa hesaplanmaz.
  an?: An | null;
}

// Adımın birim süresi (dk) parça başınadır; çevrim süresi çevrimdeki parça sayısıyla çarpılır. Dönüşüm yalnız buradadır: terminal ve
// Günlük hedef aynı iş için aynı sayıyı verir.
export function cevrimSuresiSn(birimSureDk: number | null, cevrimdeParca: number): number | null {
  return birimSureDk === null ? null : birimSureDk * 60 * Math.max(1, cevrimdeParca);
}

export type HedefYokNedeni = 'pencere-yok' | 'cevrim-yok';
export const HEDEF_YOK_ILETISI: Readonly<Record<HedefYokNedeni, string>> = {
  'pencere-yok': 'Vardiya dışında hedef verilmez',
  'cevrim-yok': 'Çevrim süresi yok',
};

export type UretimHedefi =
  | { hedef: number; netDk: number; hazirlikDk: number; yapilan: number; kalan: number; planaGore: number | null }
  | { hedef: null; neden: HedefYokNedeni; iletisi: string };

const ms = (a: An): number => (a instanceof Date ? a.getTime() : typeof a === 'number' ? a : Date.parse(a));
interface Ms { b: number; s: number }

// Pencereleri [bas, son) ile keser, düşülenleri çıkarır; kalan sürenin dakikası.
function netDakika(pencereler: readonly Ms[], dusulenler: readonly Ms[], bas: number, son: number): number {
  let toplam = 0;
  for (const p of pencereler) {
    let parcalar: Ms[] = [{ b: Math.max(p.b, bas), s: Math.min(p.s, son) }].filter((x) => x.s > x.b);
    for (const d of dusulenler) {
      parcalar = parcalar.flatMap((x) => (d.s <= x.b || d.b >= x.s ? [x] : [{ b: x.b, s: d.b }, { b: d.s, s: x.s }].filter((y) => y.s > y.b)));
    }
    toplam += parcalar.reduce((t, x) => t + (x.s - x.b), 0);
  }
  return toplam / 60000;
}

// Örtüşen pencereler bir kez sayılır (aynı vardiya iki kez verilirse hedef iki katına çıkmasın).
function birlestir(a: readonly Aralik[]): Ms[] {
  const s = a.map((x) => ({ b: ms(x.baslangic), s: ms(x.bitis) })).filter((x) => Number.isFinite(x.b) && Number.isFinite(x.s) && x.s > x.b)
    .sort((x, y) => x.b - y.b);
  const out: Ms[] = [];
  for (const x of s) {
    const son = out.at(-1);
    if (son !== undefined && x.b <= son.s) son.s = Math.max(son.s, x.s);
    else out.push({ ...x });
  }
  return out;
}

const adet = (dk: number, cevrimSn: number, parca: number): number => Math.floor((Math.max(0, dk) * 60) / cevrimSn + 1e-9) * parca;

export function uretimHedefi(g: UretimHedefiGirdisi): UretimHedefi {
  if (g.cevrimSn === null || !(g.cevrimSn > 0)) return { hedef: null, neden: 'cevrim-yok', iletisi: HEDEF_YOK_ILETISI['cevrim-yok'] };
  const pencereler = birlestir(g.pencereler);
  const dusulenler = birlestir(g.dusulenler ?? []);
  const bas = g.baslama === null ? (pencereler[0]?.b ?? Number.NaN) : ms(g.baslama);
  const netDk = Number.isFinite(bas) ? netDakika(pencereler, dusulenler, bas, Number.POSITIVE_INFINITY) : 0;
  if (!(netDk > 0)) return { hedef: null, neden: 'pencere-yok', iletisi: HEDEF_YOK_ILETISI['pencere-yok'] };
  const parca = g.cevrimdeParca !== null && g.cevrimdeParca !== undefined && g.cevrimdeParca > 0 ? Math.floor(g.cevrimdeParca) : 1;
  const hazirlikDk = Math.min(netDk, Math.max(0, g.kalanHazirlikDk ?? 0));
  const yapilan = Math.max(0, g.yapilan ?? 0);
  const sureyle = adet(netDk - hazirlikDk, g.cevrimSn, parca);
  const hedef = g.kalanAdet === null ? sureyle : Math.min(sureyle, Math.max(0, g.kalanAdet) + yapilan);
  let planaGore: number | null = null;
  if (g.an !== null && g.an !== undefined && Number.isFinite(ms(g.an))) {
    const gecenDk = netDakika(pencereler, dusulenler, bas, ms(g.an));
    planaGore = yapilan - Math.min(hedef, adet(gecenDk - hazirlikDk, g.cevrimSn, parca));
  }
  return { hedef, netDk, hazirlikDk, yapilan, kalan: Math.max(0, hedef - yapilan), planaGore };
}

// Üretim tablosunun (4714) kutu sayıları: hedef toplamı ve onunla aynı satırdaki durum sayıları. Sunucu bütün kümeden, ekran seçili tesisin kümesinden aynı kuralla sayar. Kapalı bölüm null kalır.
export type PanoBolumleri = Pick<UretimPanosuCevabi, 'makine' | 'hedef' | 'sapma' | 'hazirlik' | 'bakim'>;

const topla = (l: readonly (number | null)[]): number | null => {
  const dolu = l.filter((x): x is number => x !== null);
  return dolu.length === 0 ? null : dolu.reduce((a, b) => a + b, 0);
};
export function panoOzeti(b: PanoBolumleri): UretimPanosuCevabi['ozet'] {
  const durumda = (d: PanoMakineDurumu): number => b.makine?.durumlar.filter((x) => x.durum === d).length ?? 0;
  const makineHedefleri = b.hedef?.kaynaklar.filter((k) => k.tur === 'makine') ?? [];
  return {
    makine: b.makine === null ? null : {
      toplam: b.makine.durumlar.length, calisiyor: durumda('calisiyor'), plansizDurus: durumda('durdu'), planliDurus: durumda('planli-durus'),
      acikCagri: b.makine.cagrilar.length, yukseltilenCagri: b.makine.cagrilar.filter((c) => c.yukseltildi).length, arizali: b.makine.durumlar.filter((d) => d.hal === 'ariza').length,
    },
    hedef: b.hedef === null ? null : { planlanan: topla(makineHedefleri.map((k) => k.planlanan)), yapilan: makineHedefleri.reduce((t, k) => t + k.yapilan, 0) },
    sapma: b.sapma === null ? null : { is: b.sapma.isler.length, olay: b.sapma.olaylar.length + b.sapma.eksikIsler.length },
    hazirlik: b.hazirlik === null ? null : { eksikIs: b.hazirlik.isler.filter((i) => i.eksik > 0).length, uyariliIs: b.hazirlik.isler.filter((i) => i.eksik === 0 && i.uyari > 0).length },
    bakim: b.bakim === null ? null : { ariza: b.bakim.arizalar.length, geciken: b.bakim.planlar.filter((p) => p.durum === 'gecikti').length },
  };
}
