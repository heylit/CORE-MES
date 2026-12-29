import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kosuEngeli, robotAyariOku } from '../ayar.ts';
import { KosuKaydi } from '../kayit.ts';
import type { AdimSatiri, Sonuc } from '../sozlesme.ts';
import type { DenetciVt } from '../denetci/kural.ts';
import { kopmalariOku, kopmalariTopla } from '../denetci/lot-kopmalari.ts';
import type { KopmaSayilari } from '../denetci/lot-kopmalari.ts';
import { bilinenAcik } from './bilinen-aciklar.ts';
import { bozukLogoKos } from './bozuk-logo.ts';
import { BOZUKLUKLAR, bozukVeriKos, duzgunleKarsilastir } from './bozuk-veri.ts';
import type { BozukVeriSonucu } from './bozuk-veri.ts';
import { BOZMALAR } from './bozmalar.ts';
import { kayitliDiziler } from './diziler.ts';
import type { DunyaAdi, KayitliDizi } from './diziler.ts';
import { OZEL_ADLAR, OZEL_DUNYALAR, dunyaIslemleri, dunyaListesi, dunyalarAc } from './dunyalar.ts';
import type { Dunyalar } from './dunyalar.ts';
import { havuzda } from './havuz.ts';
import { hazirlananaKadar } from './hazirlik.ts';
import { islemBul } from './islemler.ts';
import { DIZI_UZUNLUGU } from './karsilastir.ts';
import { KARSILASTIRMALAR, karsilikKos } from './karsilik.ts';
import { KESINTILER, kesintiKos } from './kesinti.ts';
import { kopyaVtAc } from './kopya.ts';
import type { KopyaVt } from './kopya.ts';
import { bitirilirMi, diziKos, ortamAc } from './kosucu.ts';
import type { DiziSonucu, Ihlal, Kaynak, Sinanan } from './kosucu.ts';
import { TEKRAR_SAYISI, ayniIhlal, dogrula, kucult } from './kucult.ts';
import { sinananHazirla, parolaOku } from './sinanan.ts';
import { sinavKos } from './sinav.ts';
import { kopmaSatiriYaz, lotSatiriYaz, sayilanIsler } from '../lot-akisi.ts';
import { lotUreticisi } from './lot-dizisi.ts';
import { sinirlariKos } from './sinir-degerler.ts';
import { yazmaUclari } from './uc-listesi.ts';
import { ureticiAc } from './uretici.ts';
import type { Adim } from './uretici.ts';

// Gece komutu. `node zorla.ts` dizileri, `node zorla.ts lot` yalnız üretim lotu akışı açık yürüyen dizileri, `node zorla.ts sinav` denetçinin sınavını, `node zorla.ts dizi <tohum|dünya-tohum|dosya>` tek diziyi yeniden koşar.
// Kaynak veritabanı TMIV2_PG_DATABASE'dir (npm run ekran:hazirla sonrası); yalnız kopyası kullanılır, kendisine yazılmaz.
type Kip = 'dizi' | 'gece' | 'sinav' | 'lot';
const KOK = fileURLToPath(new URL('../../../', import.meta.url));
const DAKIKA = 60_000;
const ISCI_VARSAYILAN = 4;
const SURE_VARSAYILAN_DK = 60;
// Süre bitmeden yeni tohum açılmaz: bulunan ihlali kısaltmaya ve raporu yazmaya bu pay kalır. Yetmezse dizi kısalmadan, tohumuyla yazılır.
const KUCULTME_PAYI = 0.1;
const KUCULTME_SURESI_MS = 6 * DAKIKA;
const KESINTI_TOHUMU = 4;
const KARSILIK_TOHUMU = 3;
const LOGO_TOHUMU = 4;
const OZEL_TOHUMU = 16;
const OZEL_KESINTI_TOHUMU = 2;
const GUN_MS = 86_400_000;

function sayiOku(ad: string, varsayilan: number, enCok: number): number {
  const ham = process.env[ad]?.trim() ?? '';
  if (ham === '') return varsayilan;
  const n = Number(ham);
  if (!Number.isInteger(n) || n < 1 || n > enCok) throw new Error(`${ad} 1 ile ${String(enCok)} arasında tam sayı olmalı: "${ham}"`);
  return n;
}

export class Yazici {
  readonly yakalanan = new Set<string>();
  private readonly kayit: KosuKaydi;
  constructor(kayit: KosuKaydi) { this.kayit = kayit; }
  yaz(senaryo: string, adim: string, sonuc: Sonuc, ek: Partial<Pick<AdimSatiri, 'beklenen' | 'gelen' | 'ileti' | 'sureMs' | 'ek' | 'yontem' | 'yol'>> = {}): void {
    this.kayit.adim({ gun: 1, rol: 'zorlama', senaryo, adim, tur: 'degismez', sonuc, sureMs: 0, yontem: null, yol: null, beklenen: null, gelen: null, ileti: null, ek: [], ...ek });
  }
  // İhlal yoksa geçti, denenmediyse nedeni; her ihlal ayrı satır.
  deney(senaryo: string, adim: string, s: { ihlaller: readonly Ihlal[]; denenmedi: string | null; sureMs: number; iz?: readonly string[] }, islemler: readonly string[] = [], diziKarti?: string | null): void {
    const ek = s.ihlaller.length > 0 && s.iz !== undefined ? [this.kayit.ek(`${senaryo}-${adim}.txt`, s.iz.join('\n'))] : [];
    for (const i of s.ihlaller) this.ihlal(senaryo, adim, i, islemler, { sureMs: s.sureMs, ek }, diziKarti);
    if (s.ihlaller.length === 0) this.yaz(senaryo, adim, s.denenmedi === null ? 'gecti' : 'denenmedi', { ileti: s.denenmedi, sureMs: s.sureMs });
  }
  ihlal(senaryo: string, adim: string, i: Ihlal, islemler: readonly string[], ek: { sureMs?: number; ek?: string[]; ileti?: string } = {}, diziKarti?: string | null): void {
    const b = bilinenAcik(i, islemler, diziKarti);
    this.yaz(senaryo, `${adim}: ${i.kural} ${i.yer}`, b === null ? 'dustu' : 'denenmedi', { beklenen: i.beklenen, gelen: i.gelen, ...ek, ileti: b === null ? ek.ileti ?? null : `bilinen hata, kart ${String(b.kart)}: ${b.ne}` });
  }
  lot(ne: 'iş' | 'dizi', lotlu: number, toplam: number): void { lotSatiriYaz(this.kayit, { gun: 1, rol: 'zorlama', ne, sayi: [lotlu, toplam] }); }
  kopma(sayilar: KopmaSayilari, ret: number): void { kopmaSatiriYaz(this.kayit, { gun: 1, rol: 'zorlama', sayilar, ret }); }
  dosya(ad: string, veri: unknown): string { return this.kayit.ek(ad, JSON.stringify(veri)); }
  bitti(ad: string): void { this.kayit.senaryoBitti(ad); }
}

interface Calisma { sinanan: Sinanan; dunyalar: Dunyalar; kopya: KopyaVt; y: Yazici; isci: number; tohum: number; surum: string; sonMs: number;
  // Rastgele dizilerde her kuralın bakacak kayıt bulduğu dizi sayısı; alış ve sevk gibi özel fabrikalar da sayılır.
  bakilan: Map<string, number>;
  // Lotlu dizilerin her birinde sayılan işler ve bunlardan lotla yürüyenler.
  lotlular: { id: number; lotlu: boolean }[][];
  // Aynı dizilerin her birinde lotun kaybolduğu yerler ve terminalin aldığı ret.
  kopmalar: KopmaSayilari[]; ret: number }

async function tekDizi(c: Pick<Calisma, 'dunyalar' | 'kopya'>, ad: string, k: Kaynak, dunya: DunyaAdi = 'uretim', sonunda?: (vt: DenetciVt) => Promise<void>): Promise<DiziSonucu> {
  const o = await ortamAc(await c.dunyalar.al(dunya), c.kopya, ad);
  try {
    const s = await diziKos(o, k);
    await sonunda?.(o.vt);
    return s;
  } finally { await o.kapat(); }
}
function bakilaniSay(c: Calisma, s: DiziSonucu): void {
  for (const [no, k] of Object.entries(s.denetlenen)) c.bakilan.set(no, (c.bakilan.get(no) ?? 0) + (k > 0 && !s.susan.includes(no) ? 1 : 0));
}
const durulmaNotu = (s: DiziSonucu): string => s.durulmadi.length === 0 ? '' : `; sonunda kapanmayan: ${s.durulmadi.join(' | ').slice(0, 400)}`;
const islemleri = (dizi: readonly Adim[]): string[] => dizi.map((a) => a.islem);

// Her aşama kendi hatasını kendi yazar: bir deneyin çökmesi ötekileri denenmemiş bırakmaz ve ihlal gibi görünmez.
async function deneyler<T>(c: Calisma, senaryo: string, isler: readonly T[], ad: (x: T) => string, kos: (x: T, isci: number) => Promise<void>): Promise<void> {
  await havuzda(isler, c.isci, async (x, n) => {
    if (Date.now() > c.sonMs) { c.y.yaz(senaryo, ad(x), 'denenmedi', { ileti: 'süre doldu' }); return; }
    try { await kos(x, n); } catch (hata) { c.y.yaz(senaryo, ad(x), 'denenmedi', { ileti: `koşmadı: ${hata instanceof Error ? hata.message.slice(0, 500) : String(hata)}` }); }
  });
  c.y.bitti(senaryo);
}

const kayitliDizi = (c: Calisma, l: readonly KayitliDizi[]): Promise<void> => deneyler(c, 'eski-hatalar', l, (d) => d.ad, async (d, n) => {
  if (d.ayniAnda) {
    const k = await kesintiKos({ sinanan: await c.dunyalar.al(d.dunya), kopya: c.kopya, ad: `eski_${String(n)}`, tur: 'ayni-anda', tohum: d.tohum, dizi: d.dizi, islemler: dunyaListesi(d.dunya) });
    c.y.deney('eski-hatalar', d.ad, { ...k, iz: [JSON.stringify(k.islemler), ...k.siralama] }, islemleri(d.dizi), d.kart);
    return;
  }
  const s = await tekDizi(c, `eski_${String(n)}`, { dizi: d.dizi, bitir: d.bitir, islemler: dunyaListesi(d.dunya) }, d.dunya);
  // Sınav dizisinin son adımları yalnız bozuk kodda yapılabilir olabilir; eskidiğini sınav söyler (kaçtı).
  const atlanan = d.sinar === null ? s.izler.filter((i) => i.sonuc === 'atlandi').length : 0;
  c.y.deney('eski-hatalar', d.ad, { ...s, denenmedi: atlanan > 0 && s.ihlaller.length === 0 ? `${String(atlanan)} adımın kaydı bulunamadı, dizi eskimiş` : null }, islemleri(d.dizi), d.kart);
});

// Kesinti ve iki yol iki turda da koşar: geceninki ayar kapalı fabrikada, lotlu turunki malzemesi işe verilmiş `acik` fabrikada.
interface Tur { fabrika: 'uretim' | 'acik'; on: '' | 'lotlu-'; kesinti: number; karsilik: number }
const ESKI_AKIS: Tur = { fabrika: 'uretim', on: '', kesinti: KESINTI_TOHUMU, karsilik: KARSILIK_TOHUMU };
const LOTLU: Tur = { fabrika: 'acik', on: 'lotlu-', kesinti: 2, karsilik: 2 };

const kesintiler = (c: Calisma, t: Tur = ESKI_AKIS): Promise<void> => {
  const isler = Array.from({ length: t.kesinti }, (_, i) => c.tohum + i).flatMap((tohum) => KESINTILER.map((tur) => ({ tohum, tur })));
  return deneyler(c, `${t.on}kesinti`, isler, (x) => `${x.tur} tohum ${String(x.tohum)}`, async (x, n) => {
    const sinanan = await c.dunyalar.al(t.fabrika);
    const s = await hazirlananaKadar(x.tohum, c.sonMs, (tohum) => kesintiKos({ sinanan, kopya: c.kopya, ad: `kesinti_${String(n)}`, tur: x.tur, tohum, islemler: dunyaIslemleri(t.fabrika, tohum) }));
    c.y.deney(`${t.on}kesinti`, `${x.tur} tohum ${String(s.tohum)}`, { ...s, iz: [...s.hazirlik.map((i) => JSON.stringify(i)), JSON.stringify(s.islemler), ...s.siralama] }, islemleri([...s.hazirlik.filter((i) => i.sonuc === 'kabul').map((i) => i.adim), ...s.islemler]));
  });
};

// Rastgele üretim dizisinin varamadığı işler (`dunyalar.ts`): kendi fabrikasından başlayan diziler, sonra kesinti ve aynı anda iki komut.
type OzelDunya = (typeof OZEL_ADLAR)[number];
async function ozelDiziler(c: Calisma, dunya: OzelDunya): Promise<Bulgu[]> {
  const bulgular: Bulgu[] = [];
  const tohumlar = Array.from({ length: OZEL_TOHUMU }, (_, i) => c.tohum * 1000 + i);
  await deneyler(c, dunya, tohumlar, (t) => `tohum ${String(t)}`, async (tohum, n) => {
    const s = await tekDizi(c, `${dunya}_${String(n)}`, ozelKaynak(dunya, tohum), dunya);
    bakilaniSay(c, s);
    const dizi = s.izler.filter((i) => i.sonuc !== 'ret').map((i) => i.adim);
    if (s.ihlaller.length === 0) c.y.yaz(dunya, `tohum ${String(tohum)}`, 'gecti', { sureMs: s.sureMs, ileti: `${String(s.izler.filter((i) => i.sonuc === 'kabul').length)} işlem kabul edildi${durulmaNotu(s)}` });
    for (const ihlal of s.ihlaller) {
      if (bilinenAcik(ihlal, islemleri(dizi)) !== null || bulgular.some((b) => b.ihlal.kural === ihlal.kural)) c.y.ihlal(dunya, `tohum ${String(tohum)}`, ihlal, islemleri(dizi));
      else bulgular.push({ tohum, ihlal, dizi, bitir: false, dunya });
    }
  });
  const isler = Array.from({ length: OZEL_KESINTI_TOHUMU }, (_, i) => c.tohum + i).flatMap((tohum) => KESINTILER.map((tur) => ({ tohum, tur })));
  await deneyler(c, dunya, isler, (x) => `${x.tur} tohum ${String(x.tohum)}`, async (x, n) => {
    const sinanan = await c.dunyalar.al(dunya);
    const s = await hazirlananaKadar(x.tohum, c.sonMs, (tohum) => kesintiKos({ sinanan, kopya: c.kopya, ad: `${dunya}_${String(n)}`, islemler: dunyaIslemleri(dunya, tohum), tur: x.tur, tohum }));
    c.y.deney(dunya, `${x.tur} tohum ${String(s.tohum)}`, { ...s, iz: [...s.hazirlik.map((i) => JSON.stringify(i)), JSON.stringify(s.islemler), ...s.siralama] }, islemleri([...s.hazirlik.filter((i) => i.sonuc === 'kabul').map((i) => i.adim), ...s.islemler]));
  });
  return bulgular;
}
// Tohumun dizisi; gece ve yineleme aynı yerden kurar.
const tohumunKaynagi = (dunya: 'uretim' | 'lot', tohum: number): Kaynak & { bitir: boolean } => ({ uretici: dunya === 'lot' ? lotUreticisi(tohum) : ureticiAc(tohum), adimSayisi: DIZI_UZUNLUGU, bitir: bitirilirMi(tohum) });
const ozelKaynak = (dunya: OzelDunya, tohum: number): Kaynak => ({ uretici: ureticiAc(tohum, dunyaIslemleri(dunya, tohum)), adimSayisi: OZEL_DUNYALAR[dunya].uzunluk });

const karsiliklar = (c: Calisma, t: Tur = ESKI_AKIS): Promise<void> => {
  const isler = Array.from({ length: t.karsilik }, (_, i) => c.tohum + i).flatMap((tohum) => KARSILASTIRMALAR.map((tur) => ({ tohum, tur })));
  return deneyler(c, `${t.on}iki-yol`, isler, (x) => `${x.tur} tohum ${String(x.tohum)}`, async (x, n) => {
    const sinanan = await c.dunyalar.al(t.fabrika);
    const s = await hazirlananaKadar(x.tohum, c.sonMs, (tohum) => karsilikKos({ sinanan, kopya: c.kopya, ad: `yol_${String(n)}`, tur: x.tur, tohum, islemler: dunyaIslemleri(t.fabrika, tohum) }));
    c.y.deney(`${t.on}iki-yol`, `${x.tur} tohum ${String(s.tohum)}`, s);
  });
};

// SmartES ve Logo taklittir: bulgu "taklitte görüldü" diye yazılır, gerçek yardımcıda ayrıca bakılır (H6).
const TAKLIT = 'taklitte görüldü';
async function disVeri(c: Calisma): Promise<void> {
  let duzgun: Promise<BozukVeriSonucu> | null = null;
  const smartes = (ad: string, n: number): Promise<BozukVeriSonucu> => bozukVeriKos({ sinanan: c.sinanan, kopya: c.kopya, ad: `dis_${String(n)}`, bozukluk: ad });
  const isler = [...Object.keys(BOZUKLUKLAR).map((ad) => ({ ad, logo: null })), ...Array.from({ length: LOGO_TOHUMU }, (_, i) => ({ ad: `logo tohum ${String(c.tohum + i)}`, logo: c.tohum + i }))];
  await deneyler(c, 'dis-veri', isler, (x) => x.ad, async (x, n) => {
    if (x.logo !== null) { const s = await bozukLogoKos({ sinanan: c.sinanan, kopya: c.kopya, ad: `logo_${String(n)}`, tohum: x.logo }); c.y.deney('dis-veri', `${x.ad} (${TAKLIT})`, s); return; }
    duzgun ??= smartes('duzgun', n);
    const olcu = await duzgun;
    const s = x.ad === 'duzgun' ? olcu : await smartes(x.ad, n);
    c.y.deney('dis-veri', `smartes ${x.ad} (${TAKLIT})`, { ...s, denenmedi: s.denenmedi ?? olcu.denenmedi, ihlaller: [...s.ihlaller, ...duzgunleKarsilastir(olcu, s)] });
  });
}

async function sinirDegerler(c: Calisma): Promise<void> {
  const uclar = await yazmaUclari(c.sinanan.kok);
  await deneyler(c, 'sinir-degerler', Array.from({ length: c.isci }, (_, i) => i), (i) => `bölüm ${String(i + 1)}`, async (i, n) => {
    const s = await sinirlariKos({ sinanan: c.sinanan, kopya: c.kopya, ad: `sinir_${String(n)}`, uclar: uclar.filter((_, k) => k % c.isci === i), tohum: c.tohum, sonMs: c.sonMs });
    for (const x of s.ihlaller) c.y.ihlal('sinir-degerler', `${x.uc} ${x.kip}`, x.ihlal, [], { ek: [c.y.dosya(`sinir-${x.uc}-${x.kip}.json`, x.istek)] });
    const kabul = [...s.denenen.values()].filter((v) => v.kabul > 0).length;
    c.y.yaz('sinir-degerler', `bölüm ${String(i + 1)}`, 'gecti', { ileti: `${String(s.denenen.size)} yazma ucuna 6 türde istek; ${String(kabul)} uçta kabul edilen istek oldu, ötekiler yalnız ret verdi` });
    if (s.denenmeyen.length > 0) c.y.yaz('sinir-degerler', 'süre yetmeyen uçlar', 'denenmedi', { ileti: s.denenmeyen.join(', ') });
    if (s.okunmayan.length > 0) c.y.yaz('sinir-degerler', 'kimliği okunamayan kayıtlar', 'denenmedi', { ileti: s.okunmayan.join(', ') });
    if (s.disarida.length > 0) c.y.yaz('sinir-degerler', 'bilerek denenmeyen uçlar', 'baglanmamis', { ileti: s.disarida.map((x) => x.uc).join(', '), ek: [c.y.dosya(`disarida-${String(i + 1)}.json`, s.disarida)] });
  });
}

async function kaynaktakiIsler(c: Calisma): Promise<number[]> {
  const o = await ortamAc(await c.dunyalar.al('lot'), c.kopya, 'lot_basi');
  try { return (await sayilanIsler(o.vt)).map((x) => x.id); } finally { await o.kapat(); }
}
const TERMINAL_KAYDI = 'POST /arkon/kayitlar/:tur/ekle';
const SENARYO = { uretim: 'yeni-diziler', lot: 'lotlu-diziler' } as const;
interface Bulgu { tohum: number; ihlal: Ihlal; dizi: Adim[]; bitir: boolean; dunya: DunyaAdi }
// Yeni tohumlar süre bitene kadar; her ihlal türünden ilki kısaltılıp üç kez doğrulanır, dosyası `diziler/` için hazır yazılır.
async function yeniTohumlar(c: Calisma, sureMs: number, ozelBulgular: readonly Bulgu[], dunya: 'uretim' | 'lot' = 'uretim'): Promise<void> {
  const senaryo = SENARYO[dunya];
  // Örnek verinin sayılmış işleri lotlu sayıma girmez.
  const eskiler = new Set(dunya === 'lot' ? await kaynaktakiIsler(c) : []);
  const uretimSonu = c.sonMs - sureMs * KUCULTME_PAYI;
  const bulgular: Bulgu[] = [];
  let n = 0;
  await Promise.all(Array.from({ length: c.isci }, async (_, w) => {
    while (Date.now() < uretimSonu) {
      const tohum = c.tohum * 1000 + (n += 1);
      try {
        const kaynak = tohumunKaynagi(dunya, tohum);
        const s = await tekDizi(c, `yeni_${String(w)}`, kaynak, dunya, dunya === 'lot' ? async (vt) => {
          c.lotlular.push((await sayilanIsler(vt)).filter((x) => !eskiler.has(x.id)));
          c.kopmalar.push((await kopmalariOku(vt, { haricler: [...eskiler] })).sayilar);
        } : undefined);
        if (dunya === 'lot') c.ret += s.izler.filter((i) => i.sonuc === 'ret' && islemBul(i.adim.islem).uc === TERMINAL_KAYDI).length;
        bakilaniSay(c, s);
        const dizi = s.izler.filter((i) => i.sonuc !== 'ret').map((i) => i.adim);
        if (s.ihlaller.length === 0) c.y.yaz(senaryo, 'rastgele dizi', 'gecti', { sureMs: s.sureMs, ileti: `tohum ${String(tohum)}${durulmaNotu(s)}` });
        for (const ihlal of s.ihlaller) {
          const bilinen = bilinenAcik(ihlal, islemleri(dizi)) !== null;
          if (bilinen || bulgular.some((b) => b.ihlal.kural === ihlal.kural)) c.y.ihlal(senaryo, `tohum ${String(tohum)}`, ihlal, islemleri(dizi));
          else bulgular.push({ tohum, ihlal, dizi, bitir: kaynak.bitir, dunya });
        }
      } catch (hata) {
        c.y.yaz(senaryo, `tohum ${String(tohum)}`, 'denenmedi', { ileti: `koşmadı: ${hata instanceof Error ? hata.message.slice(0, 500) : String(hata)}` });
      }
    }
  }));
  if (n === 0) c.y.yaz(senaryo, 'rastgele dizi', 'denenmedi', { ileti: 'süre doldu, hiç yeni dizi koşmadı' });
  const bos = [...c.bakilan].sort().filter(([, k]) => k === 0).map(([no]) => no);
  // Lotlu tur özel fabrikaları koşmaz; onların kuralı burada kayıt bulmaz ve eksik sayılmaz.
  if (dunya === 'lot') { if (bos.length > 0) c.y.yaz(senaryo, 'bakacak kayıt bulmayan kurallar', 'baglanmamis', { ileti: bos.join(', ') }); }
  else for (const no of bos) c.y.yaz(senaryo, `kural ${no}`, 'denenmedi', { ileti: 'bu gece hiçbir dizide bakacak kayıt bulmadı' });
  // Kısaltma en sonda: bir bulgu dakikalar alır, önde olursa yeni tohumlara süre kalmaz.
  for (const b of [...bulgular, ...ozelBulgular]) await kisalt(c, b);
  c.y.bitti(senaryo);
}

// Üretim lotu akışı açık yürüyen diziler (5506). Kaçının gerçekten lotla yürüdüğü kayıttan sayılır; hiçbiri yürümediyse tur denenmemiş olur.
async function lotluTohumlar(c: Calisma, sureMs: number): Promise<void> {
  await kesintiler(c, LOTLU);
  await karsiliklar(c, LOTLU);
  await yeniTohumlar(c, sureMs, [], 'lot');
  const isler = c.lotlular.flat();
  c.y.lot('dizi', c.lotlular.filter((l) => l.some((x) => x.lotlu)).length, c.lotlular.length);
  c.y.lot('iş', isler.filter((x) => x.lotlu).length, isler.length);
  c.y.kopma(kopmalariTopla(c.kopmalar), c.ret);
}

async function kisalt(c: Calisma, b: Bulgu): Promise<void> {
  const bozarMi = async (dizi: readonly Adim[], i: number): Promise<boolean> => ayniIhlal(b.ihlal, (await tekDizi(c, `kisa_${String(i)}`, { dizi, bitir: b.bitir, islemler: dunyaListesi(b.dunya) }, b.dunya)).ihlaller);
  let not: string;
  let dizi = b.dizi;
  try {
    const kalan = Math.min(KUCULTME_SURESI_MS, c.sonMs - Date.now());
    if (kalan > 0) dizi = (await kucult(b.dizi, { bozarMi, isci: c.isci, sureMs: kalan })).dizi;
    const tutan = await dogrula(dizi, { bozarMi, isci: Math.min(c.isci, TEKRAR_SAYISI) });
    not = `tohum ${String(b.tohum)}: ${String(b.dizi.length)} adımdan ${String(dizi.length)} adıma indi, ${String(TEKRAR_SAYISI)} denemede ${String(tutan)} kez aynı`;
  } catch (hata) {
    not = `tohum ${String(b.tohum)}: kısaltılamadı, ${hata instanceof Error ? hata.message.slice(0, 200) : String(hata)}`;
  }
  const kayit: Omit<KayitliDizi, 'ad'> = { tohum: b.tohum, surum: c.surum, kart: null, kural: b.ihlal.kural, yer: b.ihlal.yer, bitir: b.bitir, ayniAnda: false, dunya: b.dunya, sinar: null, dizi };
  c.y.ihlal(b.dunya === 'uretim' || b.dunya === 'lot' ? SENARYO[b.dunya] : b.dunya, `tohum ${String(b.tohum)}`, b.ihlal, islemleri(b.dizi), { ileti: `${not}: ${dizi.map((a) => a.islem).join(', ')}`, ek: [c.y.dosya(`dizi-${String(b.tohum)}-${b.ihlal.kural}.json`, kayit)] });
}

// Sınav listesi her gece kaldığı yerden sürer: süre yetmezse başlangıç gün gün kayar ve listenin tamamı birkaç gecede biter.
async function sinav(c: Calisma): Promise<void> {
  const bas = (Math.floor(Date.now() / GUN_MS) * Math.ceil(BOZMALAR.length / 3)) % BOZMALAR.length;
  const liste = [...BOZMALAR.slice(bas), ...BOZMALAR.slice(0, bas)];
  const l = await sinavKos({
    sinanan: c.sinanan, dunyalar: c.dunyalar, kopya: c.kopya, bozmalar: liste, isci: c.isci, adimSayisi: DIZI_UZUNLUGU, sonMs: c.sonMs,
    bildir: (s) => { c.y.yaz('sinav', `${s.bozma.no} ${s.bozma.kural}: ${s.bozma.ne}`, s.sonuc === 'yakalandi' ? 'gecti' : s.sonuc === 'kacti' ? 'dustu' : 'denenmedi', { sureMs: s.sureMs, beklenen: `${s.bozma.kural} kırmızı`, gelen: s.sonuc, ileti: s.kanit === '' ? `${String(s.denenenTohum)} dizi denendi` : s.kanit }); },
  });
  const say = (x: string): number => l.filter((s) => s.sonuc === x).length;
  const denenen = say('yakalandi') + say('kacti');
  c.y.yaz('sinav', 'yakalama oranı', 'gecti', { ileti: `bu gece ${String(denenen)} bozma denendi, ${String(say('yakalandi'))} yakalandı; liste ${String(BOZMALAR.length)}, tamamı ${denenen === 0 ? 'bitmez' : `${String(Math.ceil(BOZMALAR.length / denenen))} gecede`}` });
  c.y.bitti('sinav');
}

async function kos(kip: Kip, arg: string | undefined): Promise<number> {
  kosuEngeli(process.env);
  const ayar = robotAyariOku(process.env, KOK);
  const sureMs = sayiOku('TMIV2_ROBOT_ZORLAMA_DK', SURE_VARSAYILAN_DK, 600) * DAKIKA;
  const isci = sayiOku('TMIV2_ROBOT_ZORLAMA_ISCI', ISCI_VARSAYILAN, 16);
  const sonMs = Date.now() + sureMs;
  const surum = execFileSync('git', ['-C', KOK, 'rev-parse', '--short=9', 'HEAD'], { encoding: 'utf8' }).trim();
  const kayitli = kayitliDiziler();
  const senaryolar = kip === 'sinav' ? ['sinav'] : kip === 'lot' ? ['lotlu-kesinti', 'lotlu-iki-yol', SENARYO.lot] : kip === 'dizi' ? ['eski-hatalar'] : ['eski-hatalar', 'kesinti', 'iki-yol', ...OZEL_ADLAR, 'dis-veri', 'sinir-degerler', 'yeni-diziler'];
  const kayit = new KosuKaydi({ kok: ayar.sonucKlasoru, kosuId: `${new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14)}-zorlama-${kip}`, taban: surum, tohum: ayar.tohum, gunSayisi: 1, roller: ['zorlama'], senaryolar, model: { kip: 'kapali', ustSinir: 0 } });
  kayit.gunBasladi(1);
  kayit.ilerlemeKur(Object.fromEntries(senaryolar.map((s) => [s, 1])));
  const y = new Yazici(kayit);
  const kopya = await kopyaVtAc();
  try {
    const hazir = process.env['TMIV2_PG_DATABASE'] ?? '';
    const sinanan = await sinananHazirla({ kok: KOK, hazir, parola: parolaOku(), ad: `gece_${kip}` });
    const dunyalar = dunyalarAc(sinanan, kopya, () => sinananHazirla({ kok: KOK, hazir, parola: parolaOku(), ad: `gece_${kip}_acik`, acikAkis: true }));
    const c: Calisma = { sinanan, dunyalar, kopya, y, isci, tohum: ayar.tohum, surum, sonMs, bakilan: new Map(), lotlular: [], kopmalar: [], ret: 0 };
    try {
      if (kip === 'sinav') await sinav(c);
      else if (kip === 'lot') await lotluTohumlar(c, sureMs);
      else if (kip === 'dizi') {
        const ozel = [...OZEL_ADLAR, 'lot' as const].find((x) => arg?.startsWith(`${x}-`));
        const secilen = kayitli.filter((d) => d.ad === arg);
        await (secilen.length > 0 ? kayitliDizi(c, secilen) : deneyler(c, 'eski-hatalar', [Number(arg?.replace(`${ozel ?? ''}-`, ''))], (t) => `tohum ${String(t)}`, async (t) => {
          if (!Number.isSafeInteger(t)) throw new Error(`Ne kayıtlı dizi ne tohum: ${String(arg)}`);
          const s = await tekDizi(c, 'tek', ozel === undefined || ozel === 'lot' ? tohumunKaynagi(ozel ?? 'uretim', t) : ozelKaynak(ozel, t), ozel);
          y.deney('eski-hatalar', `tohum ${String(t)}`, { ...s, denenmedi: null, iz: s.izler.map((i) => JSON.stringify(i)) }, islemleri(s.izler.filter((i) => i.sonuc === 'kabul').map((i) => i.adim)));
        }));
      } else {
        // Eski hatalar önce: süre dolarsa bilinen hata değil yeni tohum denenmemiş kalır (H4).
        await kayitliDizi(c, kayitli);
        await kesintiler(c);
        await karsiliklar(c);
        const ozelBulgular: Bulgu[] = [];
        for (const d of OZEL_ADLAR) ozelBulgular.push(...await ozelDiziler(c, d));
        await disVeri(c);
        await sinirDegerler(c);
        await yeniTohumlar(c, sureMs, ozelBulgular);
      }
    } finally { await dunyalar.sil(); await sinanan.birak(); }
    kayit.bitir('bitti');
  } catch (hata) {
    kayit.bitir('durdu', hata instanceof Error ? hata.message.slice(0, 1000) : String(hata));
  } finally { await kopya.kapat(); }
  console.log(`Koşu klasörü: ${join(ayar.sonucKlasoru, kayit.ozet.kosuId)}`);
  console.log(JSON.stringify(kayit.ozet.sayac));
  return kayit.ozet.durum === 'bitti' && kayit.ozet.sayac.dustu === 0 && kayit.ozet.sayac.denenmedi === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Süre sınırıyla öldürülen koşu sunucularını da kapatır (`sunucuAc` çıkışta bırakır).
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => { process.exit(1); });
  const [ilk, arg] = process.argv.slice(2);
  if (ilk !== undefined && ilk !== 'sinav' && ilk !== 'lot' && ilk !== 'dizi') throw new Error('Kullanım: node zorla.ts [sinav | lot | dizi <tohum ya da kayıtlı dizi adı>]');
  process.exit(await kos(ilk ?? 'gece', arg));
}
