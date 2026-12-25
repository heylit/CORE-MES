// Sevkiyat durağı ve irsaliyesi. Her kalem ayrı iştir; aynı araçta art arda aynı noktaya aynı yönde giden işler tek yanaşmadır (durak).
// Durağın irsaliyesi daha dardır: aynı firmanın aynı türdeki malı tek irsaliyeye girer. İstemci listeyi, sunucu toplu numara yazımını bundan kurar.
import type { KalemKaynagi, RotaOgesi } from './sozlesme/sevkiyat.ts';

export interface DurakIsi {
  id: number; tur: 'teslimat' | 'alim' | 'aktarma'; alisNoktasiId: number | null; birakisNoktasiId: number | null;
  belgeNo: string | null; yapilamadiSayisi: number; sonYapilamadiTarihi?: string | null | undefined;
}
// siralar: durağın rota ögeleri içindeki yerleri.
export interface SevkDuragi<I> { anahtar: string; alis: boolean; noktaId: number | null; isler: I[]; siralar: number[] }

export function duraklaraAyir<I extends DurakIsi>(ogeler: readonly RotaOgesi[], isler: ReadonlyMap<number, I>): SevkDuragi<I>[] {
  const sonuc: SevkDuragi<I>[] = [];
  let acik: SevkDuragi<I> | null = null;
  ogeler.forEach((o, sira) => {
    if ('araDonus' in o) { acik = null; return; }
    const is = isler.get(o.isId);
    if (is === undefined) return;
    const noktaId = o.alis ? is.alisNoktasiId : is.birakisNoktasiId;
    if (acik !== null && noktaId !== null && acik.noktaId === noktaId && acik.alis === o.alis) { acik.isler.push(is); acik.siralar.push(sira); return; }
    // Aktarma işi iki durakta geçer; anahtar ucu da taşır.
    acik = { anahtar: `${String(is.id)}${is.tur === 'aktarma' && o.alis ? ':al' : ''}`, alis: o.alis, noktaId, isler: [is], siralar: [sira] };
    sonuc.push(acik);
  });
  return sonuc;
}

// 4935: kontrol listesi giden malındır. Teslimatta bırakıştaki, aktarmada malı yüklediğimiz alıştaki durakta sorulur; alımda sorulmaz.
export const listeIsteyenler = <I extends Pick<DurakIsi, 'tur'>>(durak: { alis: boolean; isler: readonly I[] }): I[] =>
  durak.isler.filter((i) => i.tur === (durak.alis ? 'aktarma' : 'teslimat'));

const IRSALIYE_TURU: Partial<Record<KalemKaynagi, 'satis' | 'fason'>> = { urun: 'satis', siparis: 'satis', fason: 'fason' };
export const irsaliyeTuru = (kaynak: KalemKaynagi | null): 'satis' | 'fason' | null => (kaynak === null ? null : IRSALIYE_TURU[kaynak] ?? null);
// Aynı irsaliyeye girebilen işler aynı anahtarı taşır. Null: iş yalnız kalır (elle açılmış ya da firması bilinmeyen).
export function irsaliyeAnahtari(k: { kaynak: KalemKaynagi; firmaId: number | null } | null | undefined): string | null {
  const tur = irsaliyeTuru(k?.kaynak ?? null);
  return tur === null || k?.firmaId == null ? null : `${tur}:${String(k.firmaId)}`;
}

// Toplu yazımda ortak olamayacak numara: aynı numara başka firmanın, başka türün ya da elle açılmış bir işin de olmuş. Yoksa null.
export function ortakOlmayanNumara(satirlar: readonly { belgeNo: string | null; anahtar: string | null }[]): string | null {
  const ilk = new Map<string, string | null>();
  for (const s of satirlar) {
    if (s.belgeNo === null) continue;
    if (!ilk.has(s.belgeNo)) { ilk.set(s.belgeNo, s.anahtar); continue; }
    if (s.anahtar === null || ilk.get(s.belgeNo) !== s.anahtar) return s.belgeNo;
  }
  return null;
}

// belgeNo: işlerin yazılmış ortak numarası. eksik: numarası yazılmamış iş var. onceki: numara önceki seferden kalmış (iş yapılamayıp
// dönmüş); o irsaliye eski güne kesildiği için yeni işe kendiliğinden önerilmez, kişi seçer.
export interface DurakIrsaliyesi<I> { isler: I[]; belgeNo: string | null; eksik: boolean; onceki: { belgeNo: string; tarih: string | null } | null }

export function irsaliyelereAyir<I extends DurakIsi>(durak: Pick<SevkDuragi<I>, 'alis' | 'isler'>, anahtarOf: (is: I) => string | null): DurakIrsaliyesi<I>[] {
  const gruplar = new Map<string, I[]>();
  for (const is of durak.isler) {
    // Alım irsaliyesini gönderen keser; aktarmanın irsaliyesi bırakışta bir kez sayılır.
    if (is.tur === 'alim' || (is.tur === 'aktarma' && durak.alis)) continue;
    const a = anahtarOf(is) ?? `is:${String(is.id)}`;
    gruplar.set(a, [...(gruplar.get(a) ?? []), is]);
  }
  return [...gruplar.values()].flatMap((isler) => {
    const nolar = [...new Set(isler.flatMap((i) => (i.belgeNo === null ? [] : [i.belgeNo])))];
    // Numarası farklı yazılmış işler ayrı irsaliyedir; o zaman boş olanın hangisine gireceği de bilinmez.
    const parcalar = nolar.length <= 1 ? [isler] : [...nolar.map((n) => isler.filter((i) => i.belgeNo === n)), isler.filter((i) => i.belgeNo === null)].filter((p) => p.length > 0);
    return parcalar.map((p): DurakIrsaliyesi<I> => {
      const yazili = p.filter((i) => i.belgeNo !== null);
      const belgeNo = yazili[0]?.belgeNo ?? null, eksik = yazili.length < p.length;
      const eskiMi = eksik && belgeNo !== null && yazili.every((i) => i.yapilamadiSayisi > 0);
      return { isler: p, belgeNo, eksik, onceki: eskiMi ? { belgeNo, tarih: yazili[0]!.sonYapilamadiTarihi ?? null } : null };
    });
  });
}

// Durağın kontrol listesinin sınırları; sözleşme ve ekran aynı sayıyı kullanır.
export const EN_COK_MADDE = 30;
export const MADDE_UZUNLUGU = 120;
export const KONTROL_NOTU_UZUNLUGU = 500;
// Reddin ayrıntısındaki neden: ekran işaretleri koruyup yeni listeyi gösterir.
export const LISTE_DEGISTI_NEDENI = 'kontrol-listesi-degisti';
