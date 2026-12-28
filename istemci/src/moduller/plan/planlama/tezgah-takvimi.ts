import { cikarmaOku } from '#paylasilan/plan-cikarilan.ts';
import { donemSecici, duzenleri, gununDuzeni, tezgahDuzeni, type DuzenDonemi } from '#paylasilan/vardiya-donemi.ts';
import type { PlanlamaCalismasi, PlanVerisi, Tezgah } from './tipler.ts';
import { ufukGunu } from './ufuk-olcegi.ts';

// Tezgâhın açık saatlerinin tek hesabı: Kokpit, Ek mesai planı, genel gider, yük haritası ve yıllık plan buradan okur. Kural motorun
// takvimiyle aynıdır (sunucu/moduller/plan/motor/engine.js compile). Saat ekseni planın başlangıç günü 00:00'dandır; gün sırası 0'dan başlar.
// Vardiya düzeni ileri bir günden başlayarak değişebilir (4931): her gün kendi döneminin saatleri, haftası ve vardiyalarıyla okunur.
// Bir günün hangi vardiyalarla açıldığına yalnız `gunVardiyalari`, `merkezGunu` ve `tezgahGunu` karar verir.
export type Pencere = [number, number];

type Nesne = Record<string, unknown>;
const nesneMi = (v: unknown): v is Nesne => typeof v === 'object' && v !== null && !Array.isArray(v);
const nesneler = (v: unknown): Nesne[] => (Array.isArray(v) ? v.filter(nesneMi) : []);
const kimlikler = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const sayi = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const metin = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const saatDk = (s: unknown): number => { const [h, m] = String(s ?? '').split(':').map(Number); return (h || 0) + (m || 0) / 60; };

function birlestir(W: readonly Pencere[]): Pencere[] {
  const o: Pencere[] = [];
  for (const [a, b] of [...W].sort((x, y) => x[0] - y[0])) {
    if (b <= a) continue;
    const son = o[o.length - 1];
    if (son && a <= son[1] + 1e-9) son[1] = Math.max(son[1], b);
    else o.push([a, b]);
  }
  return o;
}
function cikar(W: readonly Pencere[], D: readonly Pencere[]): Pencere[] {
  return W.flatMap((w) => D.reduce<Pencere[]>((par, [c, d]) => par.flatMap(([x, y]): Pencere[] => {
    if (d <= x || c >= y) return [[x, y]];
    return [...(c > x ? [[x, c] as Pencere] : []), ...(d < y ? [[d, y] as Pencere] : [])];
  }), [[w[0], w[1]]]));
}

const GUNLER = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'] as const;
const TARIH = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/;
const tabanMs = (D: PlanVerisi): number | null => {
  const m = TARIH.exec(metin(D.meta?.baslangic) ?? '');
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};
function saatOku(taban: number | null, s: unknown): number | null {
  const x = sayi(s);
  if (x !== null) return x;
  const m = TARIH.exec(metin(s) ?? '');
  return taban === null || !m ? null : (Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0)) - taban) / 3_600_000;
}

export interface TezgahKapanisi { m: string; from: number; to: number }
export interface TezgahEkMesaisi { m: string; gun: number; vardiya: string }
// Çalışmanın duruşları ve ek mesaileri: elle girilenler ile kayıttaki olaylar. Emre sonradan eklenen adım tezgâhı tutar, arıza kısıtı
// kapalıyken de düşülür. simdi: başlangıcı yazılmamış arızanın saati.
export function kapanisVeMesailer(c: PlanlamaCalismasi, simdi: number): { kapanis: TezgahKapanisi[]; ekMesai: TezgahEkMesaisi[] } {
  const taban = tabanMs(c.D);
  // Plandan çıkarılmış emrin ek adımı, sahada sürmüyorsa tezgâhı tutmaz (5388; motorda girdi.js cikanEkAdim).
  const { disarida } = cikarmaOku(c);
  const kapanislar = (l: unknown): TezgahKapanisi[] => nesneler(l).flatMap((d) => {
    const m = metin(d['m']), from = sayi(d['from']), to = sayi(d['to']);
    return m !== null && from !== null && to !== null ? [{ m, from, to }] : [];
  });
  const mesai = (e: Nesne): TezgahEkMesaisi[] => {
    const m = metin(e['m']), gun = sayi(e['gun']), vardiya = metin(e['vardiya']);
    return m !== null && gun !== null && vardiya !== null ? [{ m, gun, vardiya }] : [];
  };
  const olaylar = nesneler(c.olaylar);
  const ariza = olaylar.flatMap((e): TezgahKapanisi[] => {
    const m = e['tip'] === 'ariza' ? metin(e['m']) : null;
    if (m === null) return [];
    const from = (e['bas'] === undefined || e['bas'] === null ? null : saatOku(taban, e['bas'])) ?? simdi;
    return [{ m, from, to: from + (Number(e['saat']) || 8) }];
  });
  return {
    kapanis: [...(c.kapali.includes('ariza') ? [] : kapanislar(c.down)), ...kapanislar(nesneler(c.ekAdimlar).filter((e) => e['suruyor'] === 1 || !disarida(String(e['sip'] ?? '')))), ...ariza],
    ekMesai: [...nesneler(c.ekMesai).flatMap(mesai), ...olaylar.filter((e) => e['tip'] === 'mesai').flatMap(mesai)],
  };
}

export interface AtolyeTakvimi {
  // Atölyenin o gün açılan vardiyaları: iş merkezlerinin birleşimi. Kapalı gün sütunu ve kişi vardiyası buna bakar, tezgâh bakmaz.
  gunVardiyalari: (gun: number) => string[];
  // Tezgâhın o gün çalıştığı vardiyalar.
  tezgahGunu: (t: Tezgah, gun: number) => string[];
  // sw: vardiya, eksi kendi molası. rw: işin yürüdüğü saat; ışıksız tezgâhta iş merkezinin açık olduğu günün tamamı.
  pencereler: (t: Tezgah, ek?: { kapanis?: readonly TezgahKapanisi[]; ekMesai?: readonly TezgahEkMesaisi[]; gunSayisi?: number }) => { sw: Pencere[]; rw: Pencere[] };
}
// kapali: kapatılan kısıtlar ('tatil': tatilde çalışılır; 'tvardiya': makinenin kendi vardiya listesi sayılmaz; 'calismaGunu': haftası olmayan
// tezgâh her gün, atölyenin bütün vardiyalarında açıktır).
export function atolyeTakvimi(D: PlanVerisi, kapali: { has: (k: string) => boolean } = new Set<string>()): AtolyeTakvimi {
  const taban = tabanMs(D);
  const duzen = (donem: DuzenDonemi | null) => {
    const { vardiyalar, calismaGunleri } = gununDuzeni(D, donem);
    const gunler: Nesne = nesneMi(calismaGunleri) ? calismaGunleri : {};
    return {
      vardiya: new Map(nesneler(vardiyalar).map((v) => [String(v['id']), {
        bas: saatDk(v['bas']), bit: saatDk(v['bit']), mola: nesneler(v['molalar']).map((x): Pencere => [saatDk(x['bas']), saatDk(x['bit'])]),
      }])),
      gunler, hepsi: [...new Set(Object.values(gunler).flatMap(kimlikler))],
    };
  };
  const donemi = donemSecici(D), duzenler = new Map<DuzenDonemi | null, ReturnType<typeof duzen>>();
  const gunDuzeni = (gun: number): ReturnType<typeof duzen> => {
    const donem = donemi(gun);
    let y = duzenler.get(donem);
    if (y === undefined) { y = duzen(donem); duzenler.set(donem, y); }
    return y;
  };
  const tatil = new Set(kapali.has('tatil') ? [] : (D.tatiller ?? []).map((s) => saatOku(taban, s)).flatMap((t) => (t === null ? [] : [Math.floor(t / 24)])));
  const haftaGunu = (gun: number): string => GUNLER[(new Date((taban ?? 0) + gun * 86_400_000).getUTCDay() + 6) % 7]!;
  const gunVardiyalari = (gun: number): string[] => (tatil.has(gun) ? [] : kapali.has('calismaGunu') ? gunDuzeni(gun).hepsi : kimlikler(gunDuzeni(gun).gunler[haftaGunu(gun)]));
  const merkezGunu = (t: Tezgah, gun: number): string[] => {
    const { hafta } = tezgahDuzeni(donemi(gun), t);
    return !nesneMi(hafta) ? gunVardiyalari(gun) : tatil.has(gun) ? [] : kimlikler(hafta[haftaGunu(gun)]);
  };
  const tezgahGunu = (t: Tezgah, gun: number): string[] => {
    const acik = merkezGunu(t, gun), kendi = kimlikler(tezgahDuzeni(donemi(gun), t).vardiyalar), kisi = t.id.startsWith('kisi-');
    return !kisi && (kendi.length === 0 || kapali.has('tvardiya')) ? acik : acik.filter((v) => kendi.includes(v));
  };
  // Başlangıç gününden önceki gece vardiyasının 0'dan sonraki kısmı da çalışma saatidir. Vardiya başından önceki mola ertesi güne düşer.
  const calisma = (gun: number, id: string): Pencere[] => {
    const v = gunDuzeni(gun).vardiya.get(id);
    if (v === undefined) return [];
    const g = gun * 24, a = g + v.bas, b = g + v.bit + (v.bit <= v.bas ? 24 : 0);
    if (b <= 1e-9) return [];
    return cikar([[Math.max(0, a), b]], v.mola.map(([x, y]) => { const mb = g + x + (x < v.bas ? 24 : 0); const me = g + y; return [mb, me <= mb ? me + 24 : me]; }));
  };
  return {
    gunVardiyalari, tezgahGunu,
    pencereler: (t, { kapanis = [], ekMesai = [], gunSayisi = ufukGunu() } = {}) => {
      const W: Pencere[] = [], tam: Pencere[] = [];
      for (let g = -1; g < gunSayisi; g += 1) {
        W.push(...tezgahGunu(t, g).flatMap((v) => calisma(g, v)));
        if (t['isiksiz'] && g >= 0 && merkezGunu(t, g).length > 0) tam.push([g * 24, g * 24 + 24]);
      }
      const sw = birlestir([...W, ...ekMesai.filter((e) => e.m === t.id).flatMap((e) => calisma(e.gun, e.vardiya))]);
      const dn = kapanis.filter((x) => x.m === t.id).map((x): Pencere => [x.from, x.to]);
      return { sw: cikar(sw, dn), rw: cikar(tam.length > 0 ? birlestir([...tam, ...sw]) : sw, dn) };
    },
  };
}
// O günün düzenindeki vardiya tanımları.
export const gununVardiyalari = (D: PlanVerisi, gun: number): Nesne[] => nesneler(gununDuzeni(D, donemSecici(D)(gun)).vardiyalar);
// Vardiyanın tanımı: gün verilirse o günün düzeninden; kimlik orada yoksa ya da gün bilinmiyorsa bugünden, sonra bekleyen düzenlerden.
export function vardiyaTanimi(D: PlanVerisi, id: string, gun?: number): Nesne | null {
  const oGun = gun === undefined ? [] : gununVardiyalari(D, gun);
  return [...oGun, ...duzenleri(D).flatMap((y) => nesneler(y['vardiyalar']))].find((v) => String(v['id']) === id) ?? null;
}
// Vardiyanın o günkü saati (mola düşülmez; gece vardiyası ertesi güne taşar); o gün o vardiya yoksa 0.
export function vardiyaSaati(D: PlanVerisi, id: string, gun: number): number {
  const v = gununVardiyalari(D, gun).find((x) => String(x['id']) === id);
  if (v === undefined) return 0;
  const h = saatDk(v['bit']) - saatDk(v['bas']);
  return h <= 0 ? h + 24 : h;
}
// Tezgâhın bir düzende (verilmezse bugünkünde) hafta içinde herhangi bir gün çalıştığı vardiyalar (tatil sayılmaz).
export function tezgahVardiyalari(D: PlanVerisi, t: Tezgah, donem: DuzenDonemi | null = null): string[] {
  const { donemler: _ileri, dunkuDuzen: _dun, ...bugunku } = D;
  const { vardiyalar, calismaGunleri } = gununDuzeni<PlanVerisi>(bugunku, donem), { hafta, vardiyalar: kendi } = tezgahDuzeni(donem, t);
  const takvim = atolyeTakvimi({ ...bugunku, vardiyalar, calismaGunleri }, new Set(['tatil'])), duzeni = { ...t, hafta, vardiyalar: kendi } as Tezgah;
  return [...new Set(Array.from({ length: 7 }, (_, g) => takvim.tezgahGunu(duzeni, g)).flat())];
}
