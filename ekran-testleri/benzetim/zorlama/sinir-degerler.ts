import type { DenetciVt } from '../denetci/kural.ts';
import type { KopyaVt } from './kopya.ts';
import { SUNUCU_HATASI, gonder, kurallariKos, lotlariOku, ortamAc } from './kosucu.ts';
import type { Ihlal, Sinanan } from './kosucu.ts';
import type { Sema, YazmaUcu } from './uc-listesi.ts';

// Kip, sayı ve metinlerin nereden seçildiğidir. Gövde her kipte şemaya uyar; `sinir-disi` bilerek bir fazlasını gönderir ve ret bekler.
export const KIPLER = ['olagan', 'en-az', 'en-cok', 'sinir-disi', 'bos', 'gun-donumu'] as const;
export type Kip = (typeof KIPLER)[number];
export type Kimlikler = Readonly<Record<string, readonly (number | string)[]>>;

// Süreci, oturumu ya da dış sistemi yöneten uçlar koşunun kendisini durdurur; adları rapora yazılır.
export const DISARIDA: readonly { desen: RegExp; neden: string }[] = [
  { desen: /^\/(guncelleme|sunucu-sureci|yedekler|veri-temizleme)\b/, neden: 'sunucu sürecini, yedeği ya da bütün veriyi yönetir' },
  { desen: /^\/(oturum|hesabim)\b/, neden: 'koşunun kendi oturumunu kapatır' },
  { desen: /^\/(kisiler|roller)\b/, neden: 'koşunun kendi hesabını ya da yetkisini değiştirir' },
  { desen: /^\/(logo|logo-gecisi|smartes|tezgah-baglantisi|malzeme-logo-[a-z]+)\b/, neden: 'dış sisteme bağlıdır; bozuk dış veri deneyleri bakar' },
];
export const disarida = (yol: string): string | null => DISARIDA.find((d) => d.desen.test(yol))?.neden ?? null;

const EN_COK_TAM = 2_147_483_647;
const UZUN_METIN = 4000;
const TARIHLER: Record<Kip, string> = { olagan: '2026-12-15', 'en-az': '2000-01-01', 'en-cok': '2099-12-31', 'sinir-disi': '2026-02-30', bos: '2026-12-15', 'gun-donumu': '2027-01-01' };
const ANLAR: Record<Kip, string> = { olagan: '2026-12-15T10:00:00.000Z', 'en-az': '2000-01-01T00:00:00.000Z', 'en-cok': '2099-12-31T23:59:59.999Z', 'sinir-disi': 'dün', bos: '2026-12-15T10:00:00.000Z', 'gun-donumu': '2026-12-31T20:59:59.999Z' };

export interface GovdeAyari { kip: Kip; kimlikler: Kimlikler; sira: number }
const aday = (a: GovdeAyari, ad: string): number | string | null => { const l = a.kimlikler[ad.toLowerCase()]; return l === undefined || l.length === 0 ? null : l[a.sira % l.length] ?? null; };

function metin(s: Sema, ad: string, a: GovdeAyari): string {
  const bilinen = aday(a, ad);
  if (typeof bilinen === 'string') return bilinen;
  const kucuk = ad.toLowerCase();
  if (s.format === 'date' || /^(tarih|bugun|baslangic|bitis|termin|teslim|vade)/.test(kucuk) && s.format === undefined && (s.maxLength ?? 10) <= 10) return TARIHLER[a.kip];
  if (s.format === 'date-time') return ANLAR[a.kip];
  if (s.format === 'uuid') return '00000000-0000-4000-8000-000000000001';
  if (s.format === 'email') return 'bnz@ornek.invalid';
  if (/miktar|fiyat|tutar|kur|oran|sure|yuzde|olcu|kabul|hatali|alinan|agirlik/.test(kucuk)) return { olagan: '2', 'en-az': '0', 'en-cok': '999999999', 'sinir-disi': '-1', bos: '', 'gun-donumu': '0.001' }[a.kip];
  if (s.pattern !== undefined) return [String(1 + a.sira), 'bnz-1', 'BNZ1', 'BNZ', '2026-12-15', '08:00', '1.5'].find((x) => { try { return new RegExp(s.pattern ?? '', 'u').test(x); } catch { return false; } }) ?? 'bnz-1';
  const enCok = Math.min(s.maxLength ?? UZUN_METIN, UZUN_METIN);
  if (a.kip === 'bos') return ' '.repeat(s.minLength ?? 0);
  if (a.kip === 'en-cok') return 'Ş'.repeat(enCok);
  if (a.kip === 'sinir-disi') return 'x'.repeat(s.maxLength === undefined ? UZUN_METIN : s.maxLength + 1);
  return `BNZ ${ad}`.slice(0, enCok).padEnd(s.minLength ?? 0, 'x');
}

function sayi(s: Sema, ad: string, a: GovdeAyari): number {
  const bilinen = aday(a, ad);
  if (typeof bilinen === 'number') return bilinen;
  const enAz = s.minimum ?? (s.exclusiveMinimum === undefined ? (/id$/i.test(ad) ? 1 : 0) : s.exclusiveMinimum + 1);
  const enCok = Math.min(s.maximum ?? s.exclusiveMaximum ?? EN_COK_TAM, Number.MAX_SAFE_INTEGER);
  if (/id$|surum$/i.test(ad)) return Math.max(1, enAz) + (/surum$/i.test(ad) ? 0 : a.sira % 3);
  return { olagan: Math.min(enCok, Math.max(enAz, 2)), 'en-az': enAz, 'en-cok': enCok, 'sinir-disi': enAz - 1, bos: enAz, 'gun-donumu': Math.min(enCok, enAz + 1) }[a.kip];
}

export function govdeKur(s: Sema, a: GovdeAyari, ad = '', kok: Sema = s, derinlik = 0): unknown {
  if (s.$ref !== undefined) { const h = s.$ref === '#' ? kok : kok.$defs?.[s.$ref.split('/').at(-1) ?? '']; return h === undefined || derinlik > 6 ? null : govdeKur(h, a, ad, kok, derinlik + 1); }
  if (s.const !== undefined) return s.const;
  if (s.enum !== undefined) return s.enum[a.sira % s.enum.length];
  const secenekler = s.anyOf ?? s.oneOf;
  if (secenekler !== undefined) {
    const bosluk = secenekler.find((x) => x.type === 'null');
    if (bosluk !== undefined && a.kip === 'bos') return null;
    const dolu = secenekler.filter((x) => x.type !== 'null');
    return dolu.length === 0 ? null : govdeKur(dolu[a.sira % dolu.length] ?? {}, a, ad, kok, derinlik + 1);
  }
  if (s.allOf !== undefined) return Object.assign({}, ...s.allOf.map((x) => govdeKur(x, a, ad, kok, derinlik + 1))) as unknown;
  const tur = Array.isArray(s.type) ? s.type[0] : s.type;
  if (tur === 'object' || s.properties !== undefined) {
    const zorunlu = new Set(s.required ?? []);
    // `bos` yalnız zorunlu alanları gönderir; ötekiler bütün alanları.
    return Object.fromEntries(Object.entries(s.properties ?? {}).filter(([k]) => zorunlu.has(k) || (a.kip !== 'bos' && derinlik < 5)).map(([k, x]) => [k, govdeKur(x, a, k, kok, derinlik + 1)]));
  }
  if (tur === 'array') {
    const n = a.kip === 'bos' || a.kip === 'en-az' ? s.minItems ?? 0 : a.kip === 'en-cok' ? Math.min(s.maxItems ?? 3, 3) : Math.max(1, s.minItems ?? 1);
    // En çokta aynı satır yinelenir: çift satır ayrı bir sınırdır.
    return Array.from({ length: n }, () => govdeKur(s.items ?? {}, a, ad.replace(/ler$|lar$/, ''), kok, derinlik + 1));
  }
  if (tur === 'integer' || tur === 'number') return sayi(s, ad, a);
  if (tur === 'boolean') return a.sira % 2 === 0;
  if (tur === 'string') return metin(s, ad, a);
  return null;
}

const TABLOLAR: Readonly<Record<string, string>> = {
  malzemeid: "SELECT no::int AS id FROM malzeme_katalog_karti WHERE kimlik LIKE 'bnz-zorla-%' ORDER BY no", kisiid: 'SELECT id FROM kisi WHERE aktif ORDER BY id LIMIT 5', istasyonid: "SELECT DISTINCT istasyon_id AS id FROM uretim_emirleri_is_emri WHERE istasyon_id IS NOT NULL ORDER BY 1 DESC LIMIT 3",
  makineid: 'SELECT id FROM makine ORDER BY id DESC LIMIT 5', konumid: "SELECT id FROM stok_konum WHERE aktif AND tur IN ('istasyon', 'kabul', 'depo_zemini') ORDER BY id DESC LIMIT 5", partiid: 'SELECT id::int AS id FROM stok_parti ORDER BY id DESC LIMIT 3',
  uretimemriid: 'SELECT id FROM uretim_emri ORDER BY id DESC LIMIT 6', isemriid: 'SELECT id FROM uretim_emirleri_is_emri ORDER BY id DESC LIMIT 6', firmaid: 'SELECT id FROM musteri_tedarikci_firma ORDER BY id DESC LIMIT 4',
  projeid: 'SELECT id FROM projeler_proje ORDER BY id DESC LIMIT 3', siparisid: 'SELECT id FROM siparisler_siparis ORDER BY id DESC LIMIT 3', depoid: 'SELECT id FROM stok_depo ORDER BY id LIMIT 3', malzemeno: "SELECT no::int AS id FROM malzeme_katalog_karti WHERE kimlik LIKE 'bnz-zorla-%' ORDER BY no",
};
export async function kimlikleriOku(vt: DenetciVt): Promise<{ kimlikler: Kimlikler; okunmayan: string[] }> {
  const kimlikler: Record<string, number[]> = {};
  const okunmayan: string[] = [];
  for (const [ad, sql] of Object.entries(TABLOLAR)) {
    try { kimlikler[ad] = (await vt.sorgu<{ id: number }>(sql)).map((x) => x.id); } catch { okunmayan.push(ad); }
  }
  for (const [es, ad] of [['emirid', 'uretimemriid'], ['hedefkonumid', 'konumid'], ['kaynakkonumid', 'konumid'], ['hammaddeno', 'malzemeid'], ['musteriid', 'firmaid'], ['tedarikciid', 'firmaid']] as const) if (kimlikler[ad] !== undefined) kimlikler[es] = kimlikler[ad];
  return { kimlikler, okunmayan };
}

// Yoldaki kimlik, yolun başındaki kayda göre seçilir; bilinmiyorsa ilk kayıtlar denenir.
const YOL_KIMLIGI: Readonly<Record<string, string>> = { 'uretim-emirleri': 'uretimemriid', 'adimli-emirler': 'uretimemriid', makineler: 'makineid', istasyonlar: 'istasyonid', siparisler: 'siparisid', projeler: 'projeid', 'musteri-tedarikci': 'firmaid' };
export function yolDoldur(u: YazmaUcu, a: GovdeAyari): string {
  const parca = u.yol.split('/')[1] ?? '';
  return `/api${u.yol.replace(/:([A-Za-z]+)/g, (_, ad: string) => {
    const s = u.parametre?.properties?.[ad] ?? { type: 'integer' };
    const k = ad.toLowerCase() === 'id' ? aday(a, YOL_KIMLIGI[parca] ?? '') : aday(a, ad);
    const sade: GovdeAyari = { ...a, kip: 'olagan' };
    return encodeURIComponent(String(k ?? (s.type === 'string' ? metin(s, ad, sade) : a.sira % 5 + 1)));
  })}`;
}

export interface SinirSonucu {
  denenen: Map<string, { kabul: number; ret: number }>;
  disarida: { uc: string; neden: string }[];
  denenmeyen: string[];
  ihlaller: { uc: string; kip: Kip; istek: string; ihlal: Ihlal }[];
  denetlenen: Record<string, number>;
  okunmayan: string[];
}

// Her yazma ucuna her kipte bir istek. Beklenen: kabul ya da gerekçeli ret; hiçbir istek 5xx vermez ve hiçbiri kaydın dengesini bozmaz.
export async function sinirlariKos(a: { sinanan: Sinanan; kopya: KopyaVt; ad: string; uclar: readonly YazmaUcu[]; tohum: number; sonMs: number }): Promise<SinirSonucu> {
  const s: SinirSonucu = { denenen: new Map(), disarida: [], denenmeyen: [], ihlaller: [], denetlenen: {}, okunmayan: [] };
  let o = await ortamAc(a.sinanan, a.kopya, a.ad);
  try {
    const lotlar = await lotlariOku(o);
    const { kimlikler, okunmayan } = await kimlikleriOku(o.vt);
    s.okunmayan = okunmayan;
    let n = 0;
    const gorulen = new Set<string>();
    for (const u of a.uclar) {
      const uc = `${u.yontem} ${u.yol}`;
      const neden = disarida(u.yol);
      if (neden !== null) { s.disarida.push({ uc, neden }); continue; }
      if (Date.now() > a.sonMs) { s.denenmeyen.push(uc); continue; }
      const sayac = { kabul: 0, ret: 0 };
      s.denenen.set(uc, sayac);
      for (const kip of KIPLER) {
        const ayar: GovdeAyari = { kip, kimlikler, sira: a.tohum + (n += 1) };
        const istek = { hesap: 'ornek.yonetici' as const, yontem: u.yontem, yol: yolDoldur(u, ayar), govde: u.govde === null ? undefined : govdeKur(u.govde, ayar) };
        const c = await gonder(o.istemci, istek);
        const yaz = (ihlal: Ihlal): void => {
          const k = `${uc} ${ihlal.kural} ${ihlal.yer}`;
          if (gorulen.has(k)) return;
          gorulen.add(k);
          s.ihlaller.push({ uc, kip, istek: `${istek.yontem} ${istek.yol} ${JSON.stringify(istek.govde ?? null).slice(0, 1500)}`, ihlal });
        };
        if (c.sonuc === 'hata') yaz({ kural: SUNUCU_HATASI, yer: uc, beklenen: 'kabul ya da gerekçeli ret', gelen: `${String(c.durum)} ${c.ileti}` });
        if (c.sonuc !== 'kabul') { sayac.ret += 1; continue; }
        sayac.kabul += 1;
        const bozuk = await kurallariKos(o, 'her-adim', { susan: new Set(), lotlar, denetlenen: s.denetlenen });
        bozuk.forEach(yaz);
        // Bozulan kaydın üstüne deney kurulmaz; kalan uçlar temiz kopyada sürer.
        if (bozuk.length > 0) { await o.kapat(); o = await ortamAc(a.sinanan, a.kopya, a.ad); }
      }
    }
  } finally { await o.kapat(); }
  return s;
}
