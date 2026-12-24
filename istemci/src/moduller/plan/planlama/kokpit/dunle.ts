import type { DunkuPlanCevabi } from '#paylasilan/sozlesme/plan-dunle.ts';
import { tesisGunBasi, tesisGunu, tesisSaati } from '#paylasilan/tesis-zamani.ts';
import type { KokpitIsi, KokpitModeli } from './kurallar.ts';

// 4236 K4: "Dünle karşılaştır"ın saf yardımcıları. Seçim kutusu (datetime-local) tesis saatiyle yazılır ve okunur; tarayıcının saat dilimi
// sonuca karışmaz. Sunucuya saat dilimli ISO an gider. Seçilen an şimdiden sonra olamaz (gelecekteki plan "dünkü plan" değildir).

// Tesis saatiyle "YYYY-MM-DDTHH:mm" (datetime-local değeri).
export const yerelGirdi = (ms: number): string => tesisSaati(ms).replace(' ', 'T');

// datetime-local değeri tesis saatidir; geçersizse null.
export function girdiAni(deger: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(deger);
  if (!m) return null;
  const [, yil, ay, gun, saat, dakika] = m.map(Number) as [number, number, number, number, number, number];
  const gunu = new Date(Date.UTC(yil, ay - 1, gun));
  if (gunu.getUTCMonth() !== ay - 1 || gunu.getUTCDate() !== gun || saat > 23 || dakika > 59) return null;
  return tesisGunBasi(`${m[1]!}-${m[2]!}-${m[3]!}`) + (saat * 60 + dakika) * 60_000;
}

// Varsayılan karşılaştırma anı: dün bu saat (dakika başına yuvarlanır; aynı dakikada açılan iki panel aynı okumayı yapar).
export const dunBuSaat = (simdi: number): number => Math.floor((simdi - 24 * 3600_000) / 60_000) * 60_000;

// Seçilebilir en geç an: şimdi (dakika başı).
export const enGec = (simdi: number): number => Math.floor(simdi / 60_000) * 60_000;

// --- fark (D3) ---
type DunkuIs = DunkuPlanCevabi['isler'][number];
type Yer = NonNullable<DunkuIs['once']>;

// Kayma eşiği (saat): motor/fark.ts degisenler ile aynı; çeyrek saatten kısa oynama kayma sayılmaz.
export const KAYMA_ESIGI = 0.25;

export interface DunleYeri { m: string; S: number; C: number }
export type DunleTuru = 'kaydi' | 'yeni' | 'cikti' | 'yerinde';
export interface DunleIsi {
  k: string; isEmriId: number; job: string; ad: string; tur: DunleTuru;
  once: DunleYeri | null; simdi: DunleYeri | null; canli: DunleYeri | null;
  // Tahtadaki başlangıç eksi seçilen andaki (saat); yeni ya da çıkan işte null.
  kayma: number | null;
}
export interface DunleFarki {
  isler: DunleIsi[];
  // Yeri değişen, yeni ve plandan çıkan işler (isler'in alt kümesi).
  degisen: DunleIsi[];
  sayi: Record<DunleTuru, number>;
  enCok: DunleIsi | null;
  // Seçilen andaki yerde terminde biten, tahtada terminini aşan emirler.
  terminKacti: string[];
}

const kaynakKimligi = (k: Yer['kaynak']): string => (k.tur === 'makine' ? String(k.id) : `${k.tur}:${String(k.id)}`);

// Bölünmüş adım tahtada paylarıyla durur; karşılaştırma zarfladır (ilk payın başı, son payın sonu; tezgâh ilk payınki).
function tahtaYerleri(m: Pick<KokpitModeli, 'isler'>): Map<string, KokpitIsi & { zarf: DunleYeri }> {
  const y = new Map<string, KokpitIsi & { zarf: DunleYeri }>();
  for (const x of Object.values(m.isler)) {
    if (!Number.isFinite(x.S) || !Number.isFinite(x.C)) continue;
    const k = x.adim ?? x.id, o = y.get(k);
    if (!o) { y.set(k, { ...x, zarf: { m: x.m, S: x.S, C: x.C } }); continue; }
    if (x.S < o.zarf.S) { o.zarf.S = x.S; o.zarf.m = x.m; }
    o.zarf.C = Math.max(o.zarf.C, x.C);
  }
  return y;
}

const farkli = (a: DunleYeri, b: DunleYeri): boolean => a.m !== b.m || Math.abs(a.S - b.S) > KAYMA_ESIGI;

// saat: sunucunun ISO anını tahtanın plan saatine çevirir (okunamazsa null).
export function dunleFarki(
  cevap: Pick<DunkuPlanCevabi, 'isler'>, m: Pick<KokpitModeli, 'isler' | 'emirler'>, saat: (iso: string) => number | null,
): DunleFarki {
  const tahta = tahtaYerleri(m);
  const yer = (y: Yer | null): DunleYeri | null => {
    if (y === null) return null;
    const S = saat(y.baslangic), C = saat(y.bitis);
    return S === null || C === null ? null : { m: kaynakKimligi(y.kaynak), S, C };
  };
  const isler: DunleIsi[] = [];
  for (const x of cevap.isler) {
    if (x.k === null) continue;
    const t = tahta.get(x.k), once = yer(x.once), simdi = t ? t.zarf : null;
    if (once === null && simdi === null) continue;
    const tur: DunleTuru = once === null ? 'yeni' : simdi === null ? 'cikti' : farkli(once, simdi) ? 'kaydi' : 'yerinde';
    const job = t?.job ?? (x.k.includes('.') ? x.k.slice(0, x.k.lastIndexOf('.')) : x.k);
    isler.push({
      k: x.k, isEmriId: x.isEmriId, job, ad: t?.ad ?? '', tur, once, simdi, canli: yer(x.canli),
      kayma: once !== null && simdi !== null ? simdi.S - once.S : null,
    });
  }
  const degisen = isler.filter((x) => x.tur !== 'yerinde');
  const sayi: Record<DunleTuru, number> = { kaydi: 0, yeni: 0, cikti: 0, yerinde: 0 };
  for (const x of isler) sayi[x.tur]++;
  const enCok = degisen.reduce<DunleIsi | null>((a, b) => (b.kayma !== null && (a === null || Math.abs(b.kayma) > Math.abs(a.kayma ?? 0)) ? b : a), null);
  const onceBitis = new Map<string, number>();
  for (const x of isler) if (x.once) onceBitis.set(x.job, Math.max(onceBitis.get(x.job) ?? -Infinity, x.once.C));
  const terminKacti = m.emirler.filter((e) => {
    const o = onceBitis.get(e.id);
    return e.termin !== null && e.bitis !== null && o !== undefined && e.bitis > e.termin + 1e-6 && o <= e.termin + 1e-6;
  }).map((e) => e.id);
  return { isler, degisen, sayi, enCok, terminKacti };
}

// D4: tahtada hayaleti çizilecek işler (yalnız yeri değişen; yeni işin eski yeri, çıkan işin çubuğu yoktur), adım kimliğiyle.
export const hayaletYerleri = (f: Pick<DunleFarki, 'degisen'>): Record<string, DunleYeri> =>
  Object.fromEntries(f.degisen.flatMap((x) => (x.tur === 'kaydi' && x.once ? [[x.k, { ...x.once }]] : [])));

// Tahtadaki yer bugünkü onaylı plandan ayrıysa iş henüz canlıya alınmamış bir değişiklikle kaymıştır.
export const canlidanAyri = (x: DunleIsi): boolean =>
  x.simdi === null ? x.canli !== null : x.canli === null || farkli(x.simdi, x.canli);

export function kaymaMetni(x: DunleIsi, tezgahKodu: (m: string) => string): string {
  if (x.tur === 'yeni') return 'yeni';
  if (x.tur === 'cikti') return 'plandan çıktı';
  const p: string[] = [];
  if (x.once && x.simdi && x.once.m !== x.simdi.m) p.push(`${tezgahKodu(x.once.m)} → ${tezgahKodu(x.simdi.m)}`);
  if (x.kayma !== null && Math.abs(x.kayma) > KAYMA_ESIGI) p.push(saatFarki(x.kayma));
  return p.length === 0 ? 'yerinde' : p.join(' ');
}
export function saatFarki(h: number): string {
  const isaret = h > 0 ? '+' : '−', a = Math.abs(h);
  if (a < 1) return `${isaret}${String(Math.round(a * 60))} dk`;
  return `${isaret}${a.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} sa`;
}

// --- gruplar (D3) ---
export const DEGISIKLIK_ADI: Readonly<Record<string, string>> = {
  oner: 'Öneri', yerlestir: 'Yerleştirme', tasi: 'Elle taşıma', kaldir: 'Plandan çıkarma', kilitle: 'Kilit', kilidi_ac: 'Kilit açıldı',
  sirala: 'Sıralama', dondur: 'Dondurma', dondurmayi_kaldir: 'Dondurma kalktı', elle_sira_sil: 'Elle sıra silindi', ayar: 'Plan ayarı',
  oncelik: 'Öncelik', teslim: 'Teslim tarihi', acil_emir: 'Acil emir', makine_ariza: 'Duruş', gun_kapat: 'Kapalı gün',
  bedel_ayari: 'Bedel ayarı', siparis_carpani: 'Sipariş çarpanı', ek_mesai: 'Ek mesai',
};
export interface DunleSatiri { anahtar: string; ne: string; alt: string | null; isler: DunleIsi[] }
export type DunleGrupTuru = 'canli' | 'bekleyen' | 'nedensiz';
export interface DunleGrubu { anahtar: string; tur: DunleGrupTuru; baslik: string; alt: string; satirlar: DunleSatiri[]; isSayisi: number }

// Gruplar: önce her canlıya alma (eskiden yeniye; içinde taslağın değişiklik satırları ve kaydırdığı işler), sonra tahtada olup canlıya
// alınmamış kaymalar (defterin uygulanan satırlarıyla), en son hiçbir kayda bağlanamayan kaymalar. Neden metni kayıttaki metindir; uydurulmaz.
export function dunleGruplari(
  f: DunleFarki, cevap: Pick<DunkuPlanCevabi, 'canliyaAlmalar' | 'defter' | 'defterKesildi'>, an: (iso: string) => string,
): DunleGrubu[] {
  const ie = new Map(f.degisen.map((x) => [x.isEmriId, x]));
  const bagli = new Set<DunleIsi>();
  const gruplar: DunleGrubu[] = [];
  for (const a of [...cevap.canliyaAlmalar].sort((x, y) => Date.parse(x.zaman) - Date.parse(y.zaman))) {
    const kayan = a.isEmriIdleri.flatMap((id) => { const x = ie.get(id); return x ? [x] : []; });
    for (const x of kayan) bagli.add(x);
    const kapsanan = new Set<DunleIsi>();
    const satirlar: DunleSatiri[] = a.degisiklikler.map((d, i) => {
      const isler = d.isEmriIdleri.flatMap((id) => { const x = ie.get(id); return x && kayan.includes(x) ? [x] : []; });
      for (const x of isler) kapsanan.add(x);
      return { anahtar: `${String(a.senaryoId)}:${String(i)}`, ne: `${DEGISIKLIK_ADI[d.tur] ?? d.tur}: ${d.ozet}`, alt: null, isler };
    });
    const kalan = kayan.filter((x) => !kapsanan.has(x));
    if (kalan.length > 0) satirlar.push({ anahtar: `${String(a.senaryoId)}:diger`, ne: 'Canlıya almayla yeri değişen, taslakta satırı olmayan işler', alt: 'neden kaydı yok', isler: kalan });
    gruplar.push({
      anahtar: `canli:${String(a.senaryoId)}`, tur: 'canli', baslik: 'Canlıya alındı', isSayisi: kayan.length, satirlar,
      alt: [a.kisi ?? 'kişi bilinmiyor', an(a.zaman), `“${a.ad}”`, `${String(kayan.length)} iş`].join(' · '),
    });
  }
  const bekleyen = f.degisen.filter(canlidanAyri);
  if (bekleyen.length > 0) {
    for (const x of bekleyen) bagli.add(x);
    const kapsanan = new Set<DunleIsi>();
    const satirlar: DunleSatiri[] = [...cevap.defter].sort((x, y) => Date.parse(x.zaman) - Date.parse(y.zaman)).map((d) => {
      const isler = d.isler.includes('*') ? [] : bekleyen.filter((x) => d.isler.includes(x.job));
      for (const x of isler) kapsanan.add(x);
      return { anahtar: `defter:${String(d.id)}`, ne: d.ne, alt: [d.ayrinti === '' ? null : d.ayrinti, d.kisi, an(d.zaman)].filter((y) => y !== null).join(' · '), isler };
    });
    const kalan = bekleyen.filter((x) => !kapsanan.has(x));
    if (kalan.length > 0) satirlar.push({ anahtar: 'bekleyen:diger', ne: 'Tahtada yeri değişen, canlıya alınmamış işler', alt: 'defterde satırı yok', isler: kalan });
    const alt = [`yalnız Kokpit'te · ${String(bekleyen.length)} iş`, cevap.defterKesildi ? 'defterin en yeni satırları; daha eskisi gösterilmiyor' : null];
    gruplar.push({ anahtar: 'bekleyen', tur: 'bekleyen', baslik: 'Henüz canlıya alınmadı', alt: alt.filter((x) => x !== null).join(' · '), satirlar, isSayisi: bekleyen.length });
  }
  const nedensiz = f.degisen.filter((x) => !bagli.has(x));
  if (nedensiz.length > 0) {
    gruplar.push({
      anahtar: 'nedensiz', tur: 'nedensiz', baslik: 'Neden kaydı yok', alt: `${String(nedensiz.length)} iş`, isSayisi: nedensiz.length,
      satirlar: [{ anahtar: 'nedensiz', ne: 'Canlıya alma ya da defter satırına bağlanamayan kaymalar', alt: null, isler: nedensiz }],
    });
  }
  return gruplar;
}

// --- hazır anlar (D3) ---
export type HazirAn = 'dunAksam' | 'buSabah' | 'sonCanli' | 'sec';
export const HAZIR_AN_ADI: Record<HazirAn, string> = {
  dunAksam: 'Dün akşam', buSabah: 'Bu sabah vardiya başı', sonCanli: 'Son canlıya almadan önce', sec: 'Tarih ve saat seç',
};
// Seçimdeki yazı: "Dün akşam 17:00"; gece yarısında biten gün "Dün gece 00:00" (Arayüz D3 notu).
export function hazirAnEtiketi(x: Exclude<HazirAn, 'sec'>, ms: number): string {
  const saat = tesisSaati(ms).slice(11);
  return x === 'dunAksam' && saat === '00:00' ? `Dün gece ${saat}` : `${HAZIR_AN_ADI[x]} ${saat}`;
}
// D4: tahtadaki hayaletin kısa yazısı seçilen ana göre (Arayüz D4 1): "dünkü yer", "sabahki yer", "önceki yer"; elle seçilen anda tarih.
export function hayaletKisaAdi(x: HazirAn, ms: number): string {
  if (x === 'dunAksam') return 'dünkü yer';
  if (x === 'buSabah') return 'sabahki yer';
  if (x === 'sonCanli') return 'önceki yer';
  const t = tesisSaati(ms);
  return `${t.slice(8, 10)}.${t.slice(5, 7)} ${t.slice(11, 16)} yeri`;
}
const dk = (s: string): number | null => { const m = /^(\d{1,2}):(\d{2})$/.exec(s); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
// Dün akşam: dünün en geç biten vardiyasının sonu (gece yarısını aşan vardiyada gece yarısı). Bu sabah: bugünün en erken vardiya başı (şimdiden
// sonraysa yok). Son canlıya almadan önce: bilinen son canlıya almanın bir dakika öncesi. Takvim yoksa dün akşam ve bu sabah yoktur
// (saat uydurulmaz).
// `dunku`: dünün vardiyaları bugünkünden farklıysa (vardiya düzeni bugün değişti).
export function hazirAnlar(simdi: number, vardiyalar: readonly { bas: string; bit: string }[], sonCanliyaAlma: number | null, dunku = vardiyalar): Partial<Record<Exclude<HazirAn, 'sec'>, number>> {
  const y: Partial<Record<Exclude<HazirAn, 'sec'>, number>> = {};
  // Gece yarısını aşan vardiya dünü gece yarısında kapatır.
  const bitler = dunku.flatMap((v) => { const b = dk(v.bas), s = dk(v.bit); return b !== null && s !== null ? [s > b ? s : 24 * 60] : []; });
  const baslar = vardiyalar.flatMap((v) => { const b = dk(v.bas); return b === null ? [] : [b]; });
  if (bitler.length > 0) y.dunAksam = tesisGunBasi(tesisGunu(simdi - 24 * 3600_000)) + Math.max(...bitler) * 60_000;
  if (baslar.length > 0) { const t = tesisGunBasi(tesisGunu(simdi)) + Math.min(...baslar) * 60_000; if (t <= simdi) y.buSabah = t; }
  if (sonCanliyaAlma !== null && sonCanliyaAlma - 60_000 <= simdi) y.sonCanli = Math.floor((sonCanliyaAlma - 60_000) / 60_000) * 60_000;
  return y;
}
