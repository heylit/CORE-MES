import type { ButceGiderKalemi } from '#paylasilan/sozlesme/finans.ts';
import type { YilButcesiKalemi, YilButcesi } from '#paylasilan/sozlesme/yil-butcesi.ts';

export const KALEMLER: readonly (readonly [YilButcesiKalemi, string])[] = [
  ['gelir', 'Gelir'], ['uretim_maliyeti', 'Üretim maliyeti (malzeme, fason, takım)'], ['personel', 'Personel'], ['egitim', 'Eğitim'],
  ['bakim_kalibrasyon', 'Bakım ve kalibrasyon'], ['genel_yonetim', 'Genel yönetim (kira, enerji, faiz, nakliye)'], ['yatirim', 'Yatırım'],
];
export const GIDER_KALEMLERI = KALEMLER.filter((k): k is readonly [ButceGiderKalemi, string] => k[0] !== 'gelir');
export const kalemAdi = (k: YilButcesiKalemi): string => KALEMLER.find(([a]) => a === k)![1];
export const AY_ADLARI = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'] as const;
export const AYLAR = AY_ADLARI.map((_, i) => i + 1);

// Birim seçimi: 'toplam' bütün birimlerin toplamıdır ve yazılmaz; 'genel' Şirket geneli; öteki değer departman numarasıdır.
export const TOPLAM = 'toplam';
export const GENEL = 'genel';
export const birimNosu = (b: string): number | null => (b === GENEL ? null : Number(b));

type Hucre = YilButcesi['hucreler'][number];
export const hucreAnahtari = (kalem: YilButcesiKalemi, ay: number): string => `${kalem}:${ay}`;
const kurus = (t: string): number => Math.round(Number(t) * 100);

// Hiç girilmemiş ay haritada yoktur: ekran sıfır değil boş gösterir.
export function birimTutarlari(hucreler: readonly Hucre[], birim: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const h of hucreler) {
    if (birim !== TOPLAM && h.birimNo !== birimNosu(birim)) continue;
    const a = hucreAnahtari(h.kalem, h.ay);
    m.set(a, (m.get(a) ?? 0) + kurus(h.tutar));
  }
  return new Map([...m].map(([a, k]) => [a, k / 100]));
}
export function kalemToplami(tutarlar: ReadonlyMap<string, number>, kalem: YilButcesiKalemi): number | null {
  const dolu = AYLAR.flatMap((ay) => { const t = tutarlar.get(hucreAnahtari(kalem, ay)); return t === undefined ? [] : [t]; });
  return dolu.length === 0 ? null : dolu.reduce((t, x) => t + Math.round(x * 100), 0) / 100;
}
export function ozetToplamlari(tutarlar: ReadonlyMap<string, number>) {
  const topla = (kalemler: readonly YilButcesiKalemi[]) => {
    const dolu = kalemler.map((k) => kalemToplami(tutarlar, k)).filter((t) => t !== null);
    return dolu.length === 0 ? null : dolu.reduce((t, x) => t + x, 0);
  };
  return { gelir: topla(['gelir']), gider: topla(['uretim_maliyeti', 'personel', 'egitim', 'bakim_kalibrasyon', 'genel_yonetim']), yatirim: topla(['yatirim']) };
}

// Virgül ondalık, nokta yalnız binliktir; boş metin hücreyi boşaltır, sıfır geçerli tutardır. Okunamayan metin undefined döner.
export function tutarOku(metin: string): number | null | undefined {
  const t = metin.trim();
  if (t === '') return null;
  const e = /^(\d+|\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/.exec(t);
  if (!e) return undefined;
  const n = Number(`${e[1]!.replace(/\./g, '')}.${e[2] ?? '0'}`);
  return n <= 1e13 ? n : undefined;
}
export const tutarMetni = (t: number | null | undefined): string => (t === null || t === undefined ? '' : t.toLocaleString('tr-TR', { minimumFractionDigits: Number.isInteger(t) ? 0 : 2, maximumFractionDigits: 2 }));

// Kaydet beklerken hangi kutunun düzeltileceği adıyla söylenir: telefonda kutu kapalı bir kalemin içinde kalabilir.
export function okunmayanlar(taslak: ReadonlyMap<string, { metin: string }>): string | null {
  const adlar = KALEMLER.flatMap(([k, ad]) => AYLAR.filter((ay) => { const t = taslak.get(hucreAnahtari(k, ay)); return t !== undefined && tutarOku(t.metin) === undefined; }).map((ay) => `${ad}, ${AY_ADLARI[ay - 1]}`));
  if (adlar.length === 0) return null;
  return adlar.length <= 2 ? adlar.join('; ') : `${adlar.slice(0, 2).join('; ')} ve ${adlar.length - 2} tutar daha`;
}

// Yıllık tutar on iki aya tam liraya yuvarlanarak bölünür, artık aralığa yazılır: ayların toplamı yazılan tutarı verir.
export function aylaraBol(yillik: number): number[] {
  const ay = Math.floor(yillik / 12);
  return AYLAR.map((a) => (a < 12 ? ay : Math.round((yillik - ay * 11) * 100) / 100));
}

// Bütçe genelde bir sonraki yıl için hazırlanır: eylülden sonra gelecek yıl açılır. İlk bütçe yılı 2027'dir (2026 eski kayıtla kapanır).
const ILK_YIL = 2027;
export function yilSecenekleri(bugun: string): { yillar: number[]; ilk: number } {
  const yil = Number(bugun.slice(0, 4));
  const ilk = Math.max(ILK_YIL, Number(bugun.slice(5, 7)) >= 9 ? yil + 1 : yil);
  return { yillar: [...new Set([yil - 1, yil, yil + 1, ilk])].filter((y) => y >= ILK_YIL), ilk };
}
