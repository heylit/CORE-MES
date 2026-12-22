import { z } from 'zod';
import type { Islem } from '#paylasilan/islemler.ts';

// 4686 (ADR 0015 ek 5): olayın e-postada görünen ayrıntısı. Alan listesi kapalıdır: tutar, gerekçe ve not alanı yoktur; bilinmeyen
// alan reddedilir. Firma ve kalemler gönderim anında yetkiye ve posta kipine göre süzülür (ayrintiSuz).
export const EPOSTA_KALEM_EN_COK = 10;
// Gönderilemeyen satırda firma ve kalemlerin kuyrukta kalma süresi.
export const AYRINTI_SAKLAMA_GUN = 7;

// Değerler konu satırına da girer: satır sonu ve denetim karakteri başlık açmasın diye tek boşluğa iner.
export const tekSatir = (s: string): string => s.replace(/[\u0000-\u001f\u007f\u0085\u2028\u2029]+/g, ' ').trim();

export interface EpostaKalemi { kod?: string | undefined; ad?: string | undefined; hucreler: string[] }
export interface EpostaKalemleri { basliklar: string[]; satirlar: EpostaKalemi[]; toplam: number }
export interface EpostaAyrintisi {
  // Aynı türün ayrı iş adımı (talep, teklif, sipariş onayı); olay şablonunu seçer.
  varyant?: string | undefined;
  firma?: string | undefined; bagliKayit?: string | undefined; sonTarih?: string | undefined; oncelik?: string | undefined;
  islemYapan?: string | undefined; sonuc?: string | undefined; kalemler?: EpostaKalemleri | undefined;
}
type Bos<T> = { [K in keyof T]?: T[K] | null };
export type EpostaAyrintiGirdisi = Bos<Omit<EpostaAyrintisi, 'kalemler'>> & {
  // İlk başlık malzemenindir; ötekiler satırın hücreleriyle aynı sıradadır.
  kalemler?: { basliklar: readonly string[]; satirlar: readonly { kod?: string | null; ad?: string | null; hucreler: readonly string[] }[] };
};

const metin = (enUzun: number) => z.string().transform((s) => tekSatir(s).slice(0, enUzun));
const kayit = z.object({
  varyant: z.string().regex(/^[a-z-]{1,30}$/).optional(),
  firma: metin(160).optional(), bagliKayit: metin(100).optional(), sonTarih: z.iso.date().optional(), oncelik: metin(40).optional(),
  islemYapan: metin(120).optional(), sonuc: metin(80).optional(),
  kalemler: z.object({
    basliklar: z.array(metin(60)).min(1).max(4),
    satirlar: z.array(z.object({ kod: metin(60).optional(), ad: metin(160).optional(), hucreler: z.array(metin(60)).max(3) }).strict()).min(1).max(EPOSTA_KALEM_EN_COK),
    toplam: z.number().int().positive(),
  }).strict().refine((k) => k.satirlar.every((s) => s.hucreler.length === k.basliklar.length - 1)).optional(),
}).strict();

// Kuyruğun ayrıntısı. Şemaya uymayan ayrıntı (bilinmeyen alan, bozuk tarih) bütünüyle düşer: e-posta ayrıntısız gider, onu üreten iş durmaz.
export function ayrintiOku(ham: unknown): EpostaAyrintisi | null {
  const r = ham === null || ham === undefined ? null : kayit.safeParse(ham);
  return r?.success ? r.data : null;
}

const dolular = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== ''));
// Üretenin verdiği ayrıntı kuyruğa yazılacak biçime iner: boş alan düşer, kalem sayısı sınırlanır, toplamı saklanır.
export function ayrintiHazirla(g: EpostaAyrintiGirdisi | undefined): EpostaAyrintisi | null {
  if (g === undefined) return null;
  const { kalemler: k, ...alanlar } = g;
  const dolu = dolular({
    ...alanlar,
    kalemler: k === undefined || k.satirlar.length === 0 ? null : { basliklar: k.basliklar, satirlar: k.satirlar.slice(0, EPOSTA_KALEM_EN_COK).map(dolular), toplam: k.satirlar.length },
  });
  return Object.keys(dolu).length === 0 ? null : ayrintiOku(dolu);
}

// Firma adını uygulamada görebilen alıcı: satışta müşteri, ötekinde tedarikçi (satın almada okuyan, yazan ve onaylayan görür).
const firmaGormeIslemleri = (tur: string): readonly Islem[] => (tur.startsWith('siparisler.') ? ['siparisler.oku'] : ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla', 'kalite-merkezi.oku']);

export interface AyrintiSuzgeci { islemler: readonly string[]; ayrintiliKip: boolean }
// ayrintiliKip false: posta dış servisten geçiyor ve yönetici ayrıntıyı açmadı; firma ve kalem adı yazılmaz, kalem sayısı kalır.
export function ayrintiSuz(tur: string, a: EpostaAyrintisi | null, s: AyrintiSuzgeci): { ayrinti: EpostaAyrintisi | null; kalemSayisi: number | null } {
  const kalemSayisi = a?.kalemler?.toplam ?? null;
  if (a === null) return { ayrinti: null, kalemSayisi };
  const { firma, kalemler: k, ...kalan } = a;
  const firmaGorur = s.ayrintiliKip && firma !== undefined && firmaGormeIslemleri(tur).some((i) => s.islemler.includes(i));
  return { ayrinti: { ...kalan, ...(firmaGorur ? { firma } : {}), ...(s.ayrintiliKip && k !== undefined ? { kalemler: k } : {}) }, kalemSayisi };
}

// Günlük özetin satır eki: firma, ilk kalem (ad ve ilk hücresi, miktar) ve kalan kalem sayısı.
export function ozetAyrintisi(a: ReturnType<typeof ayrintiSuz>): string | null {
  const k = a.ayrinti?.kalemler;
  const ilk = k?.satirlar[0];
  const kalem = k === undefined || ilk === undefined ? (a.kalemSayisi === null ? null : `${String(a.kalemSayisi)} kalem`)
    : `${[ilk.ad ?? ilk.kod, ilk.hucreler[0]].filter(Boolean).join(' ')}${k.toplam > 1 ? ` ve ${String(k.toplam - 1)} kalem daha` : ''}`;
  return [a.ayrinti?.firma, kalem].filter((x) => x !== undefined && x !== null).join(' · ') || null;
}
