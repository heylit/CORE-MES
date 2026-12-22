// Katalog araması: yazılan her sözcük kartta geçmelidir, sırası ve hangi alanda olduğu önemsizdir ("6082 Ø50", "316L levha").
import { tlc } from '../bicim.ts';
import { FORM_KELIME } from '../kurallar/cekirdek/durum.ts';
import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import { aramaMetinleri, type StandartAdlari } from '../standart-adlari.ts';
import type { KartKaydi } from '../tipler.ts';
import { kaliteMetni, kategoriAdi, turAdi } from './kategori.ts';

const HARF: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', '⌀': 'ø', '×': 'x' };
export const sadelestir = (s: unknown): string => tlc(String(s ?? '')).replace(/[çğıöşüâî⌀×]/g, (h) => HARF[h]!).replace(/(\d),(\d)/g, '$1.$2');

interface AramaDizini { metin: string; form: string | null; sayilar: readonly number[]; caplar: readonly number[] }

const sayi = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  return typeof v === 'string' && /^\d+([.,]\d+)?$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : null;
};
const sayilari = (o: Record<string, unknown>): number[] => Object.values(o).map(sayi).filter((n) => n !== null);

export function dizinle(x: KartKaydi, adlar: StandartAdlari, b?: KuralBaglami): AramaDizini {
  const c = x.com ?? {};
  const o = x.opts ?? {};
  const g = x.g ?? {};
  const dims = x.dims ?? {};
  const islem: unknown[] = Array.isArray(o.islem) ? o.islem : [o.islem];
  const alanlar: unknown[] = [c.kod, c.ad, c.ted, c.tkod, c.eskiKod, c.ac1, c.ac2, c.ac3, ...aramaMetinleri([o.durum, ...islem], adlar)];
  // Türün alanları: resim no, müşteri kodu, marka, üretici kodu, seri no ...
  alanlar.push(...Object.values(g).filter((v) => typeof v === 'string'));
  const form = b && x.form ? b.t.FORMS[x.form] : undefined;
  if (b) {
    const kalite = kaliteMetni(x, b);
    alanlar.push(turAdi(x.tur ?? 'hammadde', b), kategoriAdi(x, b), kalite?.kalite, kalite?.sinif, form?.ad);
    // Kalitenin karşılıkları: 1.4301 ya da AISI 304 yazan aynı kartı bulur.
    if (kalite && x.grade !== '__ozel') alanlar.push(...Object.entries(K.grade(x, b)?.eq ?? {}).flat());
  }
  return {
    metin: ` ${alanlar.map(sadelestir).filter(Boolean).join(' | ')} `,
    form: x.form,
    // Kart, önce seçilmiş başka formun ölçüsünü de taşıyabilir; yalnız kendi formunun ölçüsü aranır.
    sayilar: [...(form ? form.dims.map(([k]) => sayi(dims[k])).filter((n) => n !== null) : sayilari(dims)), ...sayilari(g)],
    caplar: [...['d', 'D'].filter((k) => !form || form.dims.some(([a]) => a === k)).map((k) => dims[k]), g['cap']].map(sayi).filter((n) => n !== null),
  };
}

export function sozcukler(ara: string): string[] {
  return sadelestir(ara)
    .replace(/(\d)\s*[x*]\s*(?=ø?\s*\d)/g, '$1 ').replace(/\bcap\s*(?=\d)/g, 'ø').replace(/ø\s*/g, 'ø').replace(/\s*\bmm\b/g, ' ')
    .split(/[\s;]+/).filter((w) => /[a-z0-9]/.test(w));
}

const kacir = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const FORMLAR = FORM_KELIME.map(([form, re]) => ({ form, re: new RegExp(`^(?:${re.split('|').map((p) => sadelestir(p)).join('|')})$`) }));

type Sinama = (d: AramaDizini) => boolean;

// Sayı bütündür: "50" yazınca Ø50 gelir, Ø150 ve Ø500 gelmez. `yarim` iken sözcüğün gerisi yazılıyor sayılır ("60" ile 6082).
// `bol` iken tireli sözcük parça parça da aranır ("6082-T6").
function sinama(w: string, yarim: boolean, bol: boolean): Sinama {
  const bitis = yarim || !/\d$/.test(w) ? '' : '(?![\\d]|\\.\\d)';
  const tutar = (n: string) => (v: number) => (yarim ? String(v).startsWith(n) : v === Number(n));
  if (/^ø\d/.test(w)) {
    const n = tutar(w.slice(1));
    const re = new RegExp(`ø ?${kacir(w.slice(1))}${bitis}`);
    return (d) => d.caplar.some(n) || re.test(d.metin);
  }
  if (/\d/.test(w)) {
    const re = new RegExp(`(?<!\\d|\\d\\.)${/^\d/.test(w) ? '0*' : ''}${kacir(w)}${bitis}`);
    const n = /^(0|[1-9]\d*)(\.\d+)?$/.test(w) ? tutar(w) : null;
    const parca = bol && /[-+/]/.test(w) ? w.split(/[-+/]+/).filter(Boolean).map((p) => sinama(p, yarim, false)) : [];
    return (d) => re.test(d.metin) || (n !== null && d.sayilar.some(n)) || (parca.length > 1 && parca.every((p) => p(d)));
  }
  // Bir iki harf sözcük başında aranır; "al" her "metal" ve "malzeme"de geçer.
  if (w.length < 3) {
    const re = new RegExp(`(?<![a-z0-9])${kacir(w)}`);
    return (d) => re.test(d.metin);
  }
  const form = FORMLAR.find((f) => f.re.test(w))?.form;
  return (d) => d.metin.includes(w) || (form !== undefined && d.form === form);
}

// Kart değişince kaydı yeni nesnedir; tanımlar değişince bağlam yeni nesnedir. İkisi de aynıysa dizin yeniden kurulmaz.
const dizinler = new WeakMap<KartKaydi, { anahtar: object; dizin: AramaDizini }>();
function dizin(x: KartKaydi, adlar: StandartAdlari, b?: KuralBaglami): AramaDizini {
  const anahtar = b ?? adlar;
  const v = dizinler.get(x);
  if (v?.anahtar === anahtar) return v.dizin;
  const yeni = dizinle(x, adlar, b);
  dizinler.set(x, { anahtar, dizin: yeni });
  return yeni;
}

export function aramayaUyanlar<T extends { kayit: KartKaydi }>(kartlar: readonly T[], ara: string, adlar: StandartAdlari, b?: KuralBaglami): T[] {
  const ws = sozcukler(ara);
  if (!ws.length) return [...kartlar];
  for (const [yarim, bol] of [[false, true], [true, false], [true, true]] as const) {
    const s = ws.map((w) => sinama(w, yarim, bol));
    const bulunan = kartlar.filter((k) => { const d = dizin(k.kayit, adlar, b); return s.every((f) => f(d)); });
    if (bulunan.length) return bulunan;
  }
  // Kodun ortasından yazılan parça ("0059", "9999") da bulunur.
  const q = sadelestir(ara.trim());
  return kartlar.filter((k) => dizin(k.kayit, adlar, b).metin.includes(q));
}
