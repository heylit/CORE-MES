import type { DenetciVt } from './denetci/kural.ts';
import { KOPMALAR, kopmaMetni, type KopmaSayilari } from './denetci/lot-kopmalari.ts';
import type { KosuKaydi } from './kayit.ts';
import { alan, liste, sayi } from './senaryolar/uretim.ts';
import type { AdimSatiri } from './sozlesme.ts';

// "Üretim lotu akışı" açık koşulan turlar (5506). Koşu adı bu ekle başlar: özet ve pano onları ayarın kapalı olduğu aynı turdan ayrı sayar.
export const LOTLU_KOSU = 'lot-';
export const LOT_SENARYOSU = 'lot-akisi';
export const LOT_AYARI_YOLU = '/ayarlar/stok.uretim-lotu-akisi/degistir';

// Terminal, istasyonda işin birden çok lotu varken kaydı reddedip sorar: "Hangi lotla? … (UL-1, UL-2) …". Kişi listedekilerden birine dokunur;
// dönen kimlik kaydın yeniden gönderiminde (`lotlaKayit`) yazılır. Soru değilse ya da lot listede yoksa null.
export async function sorulanLot(ileti: string, sira: number, oku: (yol: string) => Promise<unknown>): Promise<number | null> {
  const adlar = /^Hangi lotla\?.*?\(([^)]*)\)/.exec(ileti)?.[1]?.split(', ') ?? [];
  if (adlar.length === 0) return null;
  const lotlar = liste(await oku('/api/stok/uretim-lotlari'), 'lotlar').filter((l) => adlar.includes(String(alan(l, 'lotNo'))));
  return lotlar.length === 0 ? null : sayi(lotlar[sira % lotlar.length], 'id');
}

// Reddedilen kaydın kimliği (`cid`) sunucuda işlenmiş sayılır: aynı kimlikle gelen cevap sessizce atlanır, terminal de yeni kimlikle gönderir.
export const lotlaKayit = (satir: Readonly<Record<string, unknown>>, lot: number): Record<string, unknown> => ({ ...satir, cid: `${String(satir['cid'])}-lot`, refakatPartisiId: lot });

// İstasyonun çıkan parçası lot lot durur; istenen miktar satır sırasıyla lotlara bölünür. Lotlar yetmezse kalan son payın üstüne yazılır ki
// eksiği tur değil sunucu söylesin.
export interface CikanPay { partiId: number | null; statuId: number | null; malzemeId: number; uretimEmriId: number | null; miktar: number }
export function cikanPaylar(cikan: readonly unknown[], istenen: number): CikanPay[] {
  const paylar: CikanPay[] = [];
  let kalan = istenen;
  for (const x of cikan) {
    const miktar = Math.min(kalan, Number(alan(x, 'miktar')));
    if (!(miktar > 0)) continue;
    paylar.push({ partiId: alan(x, 'partiId') as number | null, statuId: alan(x, 'statuId') as number | null, malzemeId: sayi(x, 'malzemeId'), uretimEmriId: alan(x, 'uretimEmriId') as number | null, miktar });
    kalan -= miktar;
  }
  const son = paylar.at(-1);
  if (son !== undefined) son.miktar += kalan;
  return paylar;
}

export type LotSayisi = readonly [lotlu: number, toplam: number];

// Terminalden sayılmış ana emirler ve bunlardan üretim lotu akışına girmiş olanlar. Ayarın açık olması yetmez: malzemesi depodan verilmeyen iş
// eski akışta kalır, bu yüzden sayı ayardan değil sunucunun yazdığı kayıttan okunur.
export async function sayilanIsler(vt: DenetciVt): Promise<{ id: number; lotlu: boolean }[]> {
  return await vt.sorgu<{ id: number; lotlu: boolean }>(`
    SELECT a.id, bool_or(l.uretim_emri_id IS NOT NULL) AS lotlu
    FROM (SELECT DISTINCT e.id AS emir_id, COALESCE(e.ust_emir_id, e.id) AS id FROM uretim_sayimi s JOIN uretim_emri e ON e.id = s.emir_id WHERE s.kaynak IS DISTINCT FROM 'gecmis') a
      LEFT JOIN stok_uretim_lotu_emri l ON l.uretim_emri_id IN (a.id, a.emir_id)
    GROUP BY a.id ORDER BY a.id`);
}

export const lotSayisi = (isler: readonly { lotlu: boolean }[]): LotSayisi => [isler.filter((x) => x.lotlu).length, isler.length];

// Hiç iş lotla yürümediyse tur bu akışı denememiştir: satır "denenmedi" olur ve koşu geçti sayılmaz.
export function lotSatiriYaz(kayit: Pick<KosuKaydi, 'adim'>, a: { gun: number; rol: string; ne: 'iş' | 'dizi'; sayi: LotSayisi }): void {
  const [lotlu, toplam] = a.sayi;
  kayit.adim({
    gun: a.gun, rol: a.rol, senaryo: LOT_SENARYOSU, adim: `üretim lotuyla yürüyen ${a.ne}`, tur: 'degismez', sonuc: lotlu > 0 ? 'gecti' : 'denenmedi', sureMs: 0, yontem: null, yol: null,
    beklenen: 'en az 1', gelen: `${String(lotlu)} / ${String(toplam)} ${a.ne}`, ileti: lotlu > 0 ? null : `hiçbir ${a.ne} üretim lotu akışına girmedi`, ek: [],
  });
}

// Lotun kaybolduğu yerler (5522) sayıdır, hata değildir: satır turu düşürmez. ret: sunucunun reddettiği terminal kaydı; yalnız isteği tutan zorlama turunda bilinir.
const KOPMA_ADIMI = 'lotun kaybolduğu yerler';
const RET = 'reddedilen terminal kaydı';
export function kopmaSatiriYaz(kayit: Pick<KosuKaydi, 'adim'>, a: { gun: number; rol: string; sayilar: KopmaSayilari; ret?: number }): void {
  kayit.adim({
    gun: a.gun, rol: a.rol, senaryo: LOT_SENARYOSU, adim: KOPMA_ADIMI, tur: 'degismez', sonuc: 'gecti', sureMs: 0, yontem: null, yol: null,
    beklenen: null, gelen: [kopmaMetni(a.sayilar), ...(a.ret === undefined ? [] : [`${RET} ${String(a.ret)}`])].join(', '), ileti: null, ek: [],
  });
}
export function kopmaSatiri(adimlar: readonly Pick<AdimSatiri, 'senaryo' | 'adim' | 'gelen'>[]): { metin: string; sayilar: Record<string, number> } | null {
  const metin = adimlar.findLast((a) => a.senaryo === LOT_SENARYOSU && a.adim === KOPMA_ADIMI)?.gelen ?? null;
  if (metin === null) return null;
  const adlar = [...Object.entries(KOPMALAR), ['ret', RET] as const];
  return { metin, sayilar: Object.fromEntries(metin.split(', ').flatMap((x) => adlar.filter(([, ad]) => x.startsWith(`${ad} `)).map(([k, ad]) => [k, Number(x.slice(ad.length))]))) };
}

// Raporun ve özetin okuduğu sayı; satır birden çok kez yazıldıysa (robotun günleri) sonuncusu geçerlidir.
export function lotSayilari(adimlar: readonly Pick<AdimSatiri, 'senaryo' | 'gelen'>[]): { is: LotSayisi | null; dizi: LotSayisi | null } | null {
  const s: { is: LotSayisi | null; dizi: LotSayisi | null } = { is: null, dizi: null };
  for (const a of adimlar) {
    const m = a.senaryo === LOT_SENARYOSU ? /^(\d+) \/ (\d+) (iş|dizi)$/.exec(a.gelen ?? '') : null;
    if (m !== null) s[m[3] === 'iş' ? 'is' : 'dizi'] = [Number(m[1]), Number(m[2])];
  }
  return s.is === null && s.dizi === null ? null : s;
}
