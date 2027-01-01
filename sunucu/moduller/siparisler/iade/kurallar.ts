// 5818: müşteriden dönen parçanın siparişe etkisi (saf). Kalan = (sipariş + ek) - giden; ek, yerine yenisi gidecek adet ile sipariş dışı
// gönderilip dönen adettir. Giden adedi hesaplayan her yer aynı eki kullanır, ikinci bir kalan hesabı yazılmaz.
import type { IadeKarariNedeni } from '#paylasilan/sozlesme/siparis-iadesi.ts';

const yuvarla = (x: number): number => Math.round(x * 10_000) / 10_000;
const topla = (l: readonly number[]): number => yuvarla(l.reduce((t, x) => t + x, 0));

export function grupla<T>(l: readonly T[], anahtar: (x: T) => number): Map<number, T[]> {
  const m = new Map<number, T[]>();
  for (const x of l) m.set(anahtar(x), [...(m.get(anahtar(x)) ?? []), x]);
  return m;
}

export interface IadeKarari { gonderilecek: number; gonderilmeyecek: number; neden: IadeKarariNedeni | null; baslangic: string | null }
export interface IadeGirdisi { takvimId: number | null; miktar: number; geriGonderilen: number; karar: IadeKarari | null }
export interface IadeHali { donen: number; bekleyen: number; gonderilecek: number; gonderilmeyecek: number }

// Müşteriye geri gönderilen adet yine müşteridedir; karar kalan adedi aşarsa önce yenisi gönderilecek adet azalır.
export function iadeHali(x: Pick<IadeGirdisi, 'miktar' | 'geriGonderilen' | 'karar'>): IadeHali {
  const donen = Math.max(0, yuvarla(x.miktar - x.geriGonderilen));
  const [g, gm] = [x.karar?.gonderilecek ?? 0, x.karar?.gonderilmeyecek ?? 0];
  const asan = Math.max(0, yuvarla(g + gm - donen));
  const gonderilecek = Math.max(0, yuvarla(g - asan));
  const gonderilmeyecek = Math.max(0, yuvarla(gm - Math.max(0, asan - g)));
  return { donen, gonderilecek, gonderilmeyecek, bekleyen: yuvarla(donen - gonderilecek - gonderilmeyecek) };
}

export interface GidenSevk { takvimId: number | null; adet: number; zaman: string }
// Karardan sonra giden parça önce iadenin yerine sayılır, artanı siparişin kalanınadır; bir sevk iki iadeye sayılmaz. Sevk başına pay döner.
function yerinePaylari(iadeler: readonly { gonderilecek: number; baslangic: string | null }[], sevkler: readonly GidenSevk[]): number[] {
  const paylar = sevkler.map(() => 0);
  const sira = sevkler.map((s, i) => ({ i, an: Date.parse(s.zaman) })).sort((a, b) => a.an - b.an);
  for (const x of iadeler.flatMap((i) => (i.baslangic === null ? [] : [{ istenen: i.gonderilecek, an: Date.parse(i.baslangic) }])).sort((a, b) => a.an - b.an)) {
    let istenen = x.istenen;
    for (const { i, an } of sira) {
      const bos = yuvarla(sevkler[i]!.adet - paylar[i]!);
      if (istenen <= 0) break;
      if (an < x.an || bos <= 0) continue;
      const pay = Math.min(istenen, bos);
      paylar[i] = yuvarla(paylar[i]! + pay);
      istenen = yuvarla(istenen - pay);
    }
  }
  return paylar;
}

export interface KalemIadesi {
  donen: number; bekleyen: number; gonderilecek: number; gonderilmeyecek: number;
  // Sipariş miktarına eklenir; takvimli kalemde payı iadenin geldiği teslim satırınadır (satırı bilinmeyen null altında).
  ek: number; takvimEkleri: Map<number | null, number>;
  yerineGiden: number; yerineBekleyen: number;
  // Girilen sevk sırasıyla, her sevkin iadenin yerine sayılan adedi.
  yerinePaylari: number[];
}
export function kalemIadesi(iadeler: readonly IadeGirdisi[], sevkler: readonly GidenSevk[]): KalemIadesi {
  const haller = iadeler.map((x) => ({ x, h: iadeHali(x) }));
  const eki = ({ x, h }: (typeof haller)[number]): number => h.gonderilecek + (x.karar?.neden === 'fazla_gonderilmisti' ? h.gonderilmeyecek : 0);
  const takvimEkleri = new Map<number | null, number>();
  for (const i of haller) if (eki(i) > 0) takvimEkleri.set(i.x.takvimId, yuvarla((takvimEkleri.get(i.x.takvimId) ?? 0) + eki(i)));
  const gonderilecek = topla(haller.map(({ h }) => h.gonderilecek));
  const paylar = yerinePaylari(haller.map(({ x, h }) => ({ gonderilecek: h.gonderilecek, baslangic: x.karar?.baslangic ?? null })), sevkler);
  const giden = topla(paylar);
  return {
    donen: topla(haller.map(({ h }) => h.donen)), bekleyen: topla(haller.map(({ h }) => h.bekleyen)), gonderilecek, gonderilmeyecek: topla(haller.map(({ h }) => h.gonderilmeyecek)),
    ek: topla(haller.map(eki)), takvimEkleri, yerineGiden: giden, yerineBekleyen: yuvarla(gonderilecek - giden), yerinePaylari: paylar,
  };
}
export const kalemKalani = (miktar: number, giden: number, iade: Pick<KalemIadesi, 'ek'> | null): { kalan: number; fazla: number } => {
  const fark = yuvarla(miktar + (iade?.ek ?? 0) - giden);
  return { kalan: Math.max(0, fark), fazla: Math.max(0, -fark) };
};

// Siparişin göndereceği adet: iade eki kaleme ve geldiği teslim satırına eklenir. Satırı bilinmeyen (ya da silinmiş) iadenin eki son teslim satırınadır.
export function iadeEkli<T extends { id: number; adet: string }>(kalem: { miktar: string; takvim: readonly T[] }, iade: Pick<KalemIadesi, 'ek' | 'takvimEkleri'> | undefined): { miktar: string; takvim: T[] } {
  if (iade === undefined || iade.ek === 0) return { miktar: kalem.miktar, takvim: [...kalem.takvim] };
  const kimlikler = new Set(kalem.takvim.map((t) => t.id));
  const satirsiz = topla([...iade.takvimEkleri].flatMap(([id, ek]) => (id !== null && kimlikler.has(id) ? [] : [ek])));
  return {
    miktar: String(yuvarla(Number(kalem.miktar) + iade.ek)),
    takvim: kalem.takvim.map((t, i) => {
      const ek = (iade.takvimEkleri.get(t.id) ?? 0) + (i === kalem.takvim.length - 1 ? satirsiz : 0);
      return ek === 0 ? t : { ...t, adet: String(yuvarla(Number(t.adet) + ek)) };
    }),
  };
}
// Üretilen kalemde yerine gidecek adet emrin ürününden ayrı sevk edilir; emirden gidenle birlikte siparişin gönderecek adedini aşmaz.
export const yerineAdayi = (miktar: number, iade: Pick<KalemIadesi, 'ek' | 'gonderilecek'>, emirdenGiden: number): number =>
  Math.max(0, Math.min(iade.gonderilecek, yuvarla(miktar + iade.ek - emirdenGiden)));

// Yerine açılmış emirlerin henüz gitmemiş adedi. Doğrudan siparişten giden parça, yalnız kendisinden önce açılmış emrin biten adedinden
// düşülür: emir açılmadan raftan giden yenisi o emrin ürünü değildir, açık işin adedi de daha rafa girmemiştir.
export function gitmemisYerineUretimi(emirler: readonly { biten: number; acik: number; acilma: string }[], dogrudan: readonly { adet: number; zaman: string }[]): number {
  const giden = dogrudan.map((s) => ({ adet: s.adet, an: Date.parse(s.zaman) }));
  let toplam = 0;
  for (const e of [...emirler].sort((a, b) => Date.parse(a.acilma) - Date.parse(b.acilma))) {
    let biten = e.biten;
    for (const s of giden.filter((x) => x.an >= Date.parse(e.acilma))) {
      const pay = Math.min(biten, s.adet);
      s.adet = yuvarla(s.adet - pay);
      biten = yuvarla(biten - pay);
    }
    toplam = yuvarla(toplam + biten + e.acik);
  }
  return toplam;
}

export const IADE_KARARI_BOS = 'Yenisi gönderilecek ya da gönderilmeyecek adedi yazın.';
export const IADE_KARARI_NEDENSIZ = 'Yenisi gönderilmeyecek adet için neden seçin.';
export const IADE_KARARI_ACIKLAMASIZ = 'Neden "Diğer" ise açıklama yazın.';
export const IADE_SIPARISI_KAPALI = 'Sipariş kapalı; yenisi için yeni sipariş açın.';
export const IADE_KARARI_DEGISTI = 'Bu iadenin kararı bu sırada değişti; sayfayı yenileyip yeniden deneyin.';
export const IADE_GERI_GITTI = 'Bu iade müşteriye geri gönderilmiş; karar istenmez.';
export function iadeKarariReddi(g: { gonderilecek: number; gonderilmeyecek: number; neden: IadeKarariNedeni | null; aciklama: string | null }, x: { donen: number; tam: boolean; birim: string | null; kapali: boolean }): { mesaj: string; alan: string } | null {
  if (x.donen <= 0) return { mesaj: IADE_GERI_GITTI, alan: 'gonderilecek' };
  const toplam = yuvarla(g.gonderilecek + g.gonderilmeyecek);
  if (toplam <= 0) return { mesaj: IADE_KARARI_BOS, alan: 'gonderilecek' };
  if (x.kapali && g.gonderilecek > 0) return { mesaj: IADE_SIPARISI_KAPALI, alan: 'gonderilecek' };
  if (x.tam && !(Number.isInteger(g.gonderilecek) && Number.isInteger(g.gonderilmeyecek))) return { mesaj: `Adet tam sayı olmalı (${x.birim ?? 'adet'}).`, alan: 'gonderilecek' };
  if (toplam > x.donen) return { mesaj: `Toplam, dönen ${x.donen.toLocaleString('tr-TR', { maximumFractionDigits: 3 })} ${x.birim ?? 'adet'} iadeyi aşamaz.`, alan: g.gonderilmeyecek > 0 ? 'gonderilmeyecek' : 'gonderilecek' };
  if (g.gonderilmeyecek > 0 && g.neden === null) return { mesaj: IADE_KARARI_NEDENSIZ, alan: 'neden' };
  if (g.gonderilmeyecek > 0 && g.neden === 'diger' && g.aciklama === null) return { mesaj: IADE_KARARI_ACIKLAMASIZ, alan: 'aciklama' };
  return null;
}
// Düzeltilen iade belgesinde karar yeni satırlara taşınır; yeni adedi aşan kısım önce yenisi gönderilecek adetten düşer.
export function tasinanKarar(k: { gonderilecek: number; gonderilmeyecek: number }, yeniMiktar: number): { gonderilecek: number; gonderilmeyecek: number; kalan: { gonderilecek: number; gonderilmeyecek: number } } {
  const gonderilmeyecek = Math.min(k.gonderilmeyecek, yeniMiktar);
  const gonderilecek = Math.min(k.gonderilecek, yuvarla(yeniMiktar - gonderilmeyecek));
  return { gonderilecek, gonderilmeyecek, kalan: { gonderilecek: yuvarla(k.gonderilecek - gonderilecek), gonderilmeyecek: yuvarla(k.gonderilmeyecek - gonderilmeyecek) } };
}
