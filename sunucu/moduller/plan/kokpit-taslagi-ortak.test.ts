import assert from 'node:assert/strict';
import type { TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import { degerlendirmeYap } from './degerlendirme.ts';
import { planGirdisi, sahaBindir, tasimaTakvimi } from './plan-girdisi.ts';
import { planaAlmaHesabi } from './plana-al.ts';
import { atolyeKur } from './rastgele-atolye-ortak.test.ts';
import { tasimaHesabi } from './tasima.ts';
import {
  adimEkBitisi, dataVerOf, dizImzasi, eksenOf, elleBolAdimi, emirOf, hesaplayan, imza, kilitKaydi, komutUygula, oynat, planiDusur, sahaOf, tabanOf, tazele, uygulaKarari, yedegiKoy,
  type DizKomutu, type KomutHesabi, type SatirKomutu, type TaslakSatiri,
} from './taslak-kurallar.ts';

// Kokpit'in yolu, veritabanı olmadan ve gerçek motorla: komut yazılır, plan taslağın görünümünde dizilir, önceki dizmenin planı düşer
// (taslak.ts ile aynı işlevler). Veriler uydurmadır.
export type Nesne = Record<string, unknown>;
export type Op = { id: string; job: string; m: string; S: number; C: number; fas: 0 | 1; act?: number; pin?: number; pay?: { asil: string; n: number } };
type Kilit = { m: string; S: number };
export type Calisma = Nesne & {
  plan: { ops: Record<string, Op>; fail: string[]; dataVer: number }; bekleyen?: { isler: string[] }[]; dataVer: number; locks: Record<string, Kilit>; w: Nesne; elleBol?: Record<string, { adet: number; m: string }[]>;
  gercek: Nesne; down: { m: string; from: number; to: number; oto?: unknown }[]; ekMesai: { m: string; gun: number; vardiya: string }[]; D: Nesne & { tezgahlar: { id: string }[]; siparisler: { id: string }[] };
};
export const AN = Date.parse('2026-10-19T09:00:00+03:00'), SIMDI = 9;
export const KISI = { kim: 'ORN Planlamacı', sayfa: 'Kokpit', t: AN, kilitYetkisi: true };
export const HESAP = { tasima: tasimaHesabi, planaAlma: planaAlmaHesabi, takvim: tasimaTakvimi, saha: sahaBindir };

// eski: satırlar 5527'den önceki biçimde yazılır (taban ve saklanan hesap yok).
// bagimsiz: hiçbir operasyon öncekini beklemez.
interface Secenek { akisli?: boolean; bagimsiz?: boolean; fason?: boolean; suren?: boolean; eski?: boolean }
// Sahada çalışan adım, kaynağın verdiği biçimle: S ve sayim planın ekseninde saat, kalan verimli dakika.
export interface SahaIsi { m: string; S: number; n?: number; A: number; kalan: number; sayim?: number }
export async function kokpit(tohum: number, s: Secenek = {}) {
  const a = atolyeKur(tohum, {}, s.akisli === true);
  if (s.fason) {
    Object.values(a.kayit.routes).forEach((r, i) => { if (i % 3 === 0 && r.steps.length > 2) Object.assign(r.steps[1]!, { stationId: null, fasonId: '900', fason: true, terminGun: 2 }); });
  }
  if (s.bagimsiz) for (const x of Object.values(a.kayit.routes)) x.steps.forEach((y, i) => { if (i > 0) Object.assign(y, { dep: 'bagimsiz' }); });
  const saha = new Map<string, SahaIsi>(), biten = new Set<string>();
  const an = (saat: number): string => new Date(AN + (saat - SIMDI) * 3_600_000).toISOString();
  const kaynakli = () => ({
    ...a,
    kayit: { ...a.kayit, opStatus: Object.fromEntries([...biten].map((id) => [`${emirOf(id)}|root|${String(Number(id.slice(id.lastIndexOf('.') + 1)) / 10)}`, 'tamam'])) },
    kaynak: { ...a.kaynak, durum: { ...a.kaynak.durum, calisanAdimlar: [...saha].map(([id, x]) => ({ anahtar: `E-${emirOf(id).slice(1)}|${id.slice(id.lastIndexOf('.') + 1)}`, makineId: x.m, baslangic: an(x.S), sayimAni: x.sayim === undefined ? null : an(x.sayim), kalanVerimliDk: x.kalan, saglam: x.n ?? 0, adet: x.A })) } },
  });
  const hesapla = async (calisma: unknown, istek: { tur: 'plan-kur' } | { tur: 'plan-uygula'; isler: string[] }): Promise<Nesne & { ops: Nesne }> => {
    const r = await degerlendirmeYap({ ...kaynakli(), calisma, istek } as Parameters<typeof degerlendirmeYap>[0], AN);
    assert.ok(r && !('hata' in r), JSON.stringify(r));
    return (r.sonuc as unknown as { plan: Nesne & { ops: Nesne } }).plan;
  };
  const g = planGirdisi(a); assert.ok(g);
  let c = { ...g.S, plan: { ...await hesapla(a.calisma, { tur: 'plan-kur' }), dataVer: g.S['dataVer'] } } as unknown as Calisma;
  if (s.suren) {
    // Her tezgâhın ilk işi başlamıştır, yarısı yapılmıştır.
    const ops = { ...c.plan.ops }, gercek: Nesne = {};
    for (const m of new Set(Object.values(ops).map((x) => x.m))) {
      const x = Object.values(ops).filter((y) => y.m === m && !y.fas).sort((p, q) => p.S - q.S)[0];
      if (x === undefined || x.S > SIMDI) continue;
      ops[x.id] = { ...x, act: 1, pin: 1 }; gercek[x.id] = { m: x.m, S: x.S, n: 2, A: 4, kalan: 2, sayim: SIMDI };
    }
    c = { ...c, gercek, plan: { ...c.plan, ops } };
  }
  // Ortak kayıt sahayla birleşmiş okunur (planlamaCalismasi).
  let kayitli = c;
  const birlestir = (x: Calisma): Calisma => { const y = planGirdisi({ ...kaynakli(), calisma: x }); assert.ok(y); return y.S as unknown as Calisma; };
  const sahaOku = (x: Calisma): Calisma => (saha.size === 0 && biten.size === 0 && Object.keys(x.gercek).length === 0 ? x : birlestir(x));
  // l: sunucunun sakladığı satırlar; tam: hiçbir planı düşürülmeyen aynı satırlar.
  let l: TaslakSatiri[] = [], tam: TaslakSatiri[] = [];
  const oku = (t = AN, taban: Calisma = c, satirlar = l) => { const o = oynat(taban, satirlar, { ...KISI, t }, HESAP, biten); return { ...o, deger: o.deger as Calisma }; };
  const tazelenmis = (x: TaslakSatiri[], o = oynat(c, x, KISI, HESAP, biten)): TaslakSatiri[] => (s.eski ? x : tazele(c, x, o));
  const ekle = (s0: TaslakSatiri, eski: TaslakSatiri[], dizilmemis: boolean): void => {
    const x = { ...s0, ...(dizilmemis ? { dizilmemis: true as const } : {}), ...(s.eski ? {} : { taban: tabanOf(c) }) };
    l = [...eski, x]; tam = [...tazelenmis(tam), x];
  };
  const diz = async (yalniz?: string[]): Promise<void> => {
    const o = oku(), b = yalniz ?? (o.deger.bekleyen ?? []).flatMap((x) => x.isler);
    if (b.length === 0) return;
    const isler = b.includes('*') ? ['*'] : [...new Set(b)];
    const plan = await hesapla(o.deger, { tur: 'plan-uygula', isler }), kilit = kilitKaydi(plan.ops);
    const komut: DizKomutu = { tur: 'diz', isler, plan, onceki: { imza: dizImzasi(o.deger, s.eski ? c : null), n: l.length, dataVer: dataVerOf(c) }, kilit, ...(s.eski ? {} : { saha: sahaOf(c) }) };
    ekle({ komut, ne: 'Plan yeniden dizildi', t: AN }, planiDusur(c, tazelenmis(l, o), KISI, HESAP), o.dizilmemis);
  };
  return {
    oku, diz,
    ortak: (): Calisma => c,
    ortakYaz: (x: Calisma): void => { kayitli = x; c = sahaOku(x); },
    // Sahada bir şey olur: iş başlar, sayılır (aynı kimlikle yeniden), durur (null) ya da biter. Ortak kayıt yazılmaz, okuma değişir.
    sahada: (id: string, x: SahaIsi | null | 'bitti'): void => {
      if (x === null || x === 'bitti') saha.delete(id); else saha.set(id, x);
      if (x === 'bitti') biten.add(id);
      c = birlestir(kayitli);
    },
    // Başkasının ilgisiz yazması ya da veri yenileme: sahanın bugünkü hâli kayda geçer.
    kaydaYaz: (): void => { kayitli = c; },
    birlestir, biten: (): ReadonlySet<string> => biten,
    uygula: () => uygulaKarari(c, imza(c), l, {}, KISI, HESAP, undefined, biten),
    gorunum: (): Calisma => oku().deger,
    satirlar: (): TaslakSatiri[] => l,
    satirYaz: (x: TaslakSatiri[]): void => { l = x; },
    hatalar: (): string[] => oku().hatalar.filter((h): h is string => h !== null),
    adimAdim: (): Calisma => { const o = oynat(c, tam, KISI, HESAP, biten); assert.deepEqual(o.hatalar.filter((h) => h !== null), []); return o.deger as Calisma; },
    yaz: (komut: TaslakKomutu): { deger: Calisma } | string | null => {
      const o = oku();
      let hesap: KomutHesabi | undefined;
      const r = komutUygula(o.deger, komut, KISI, hesaplayan(HESAP, (x) => { hesap = x; }), undefined, false, undefined, o.kilitler);
      if ('hata' in r) return r.hata.ileti;
      if (!r.degisti) return null;
      const bitis0 = komut.tur === 'adim-uzadi' ? adimEkBitisi(r.deger, komut.isId) : undefined;
      ekle({ komut, ne: komut.tur, t: AN, eksen: eksenOf(c), ...(bitis0 === undefined ? {} : { bitis0 }), ...(s.eski || hesap === undefined ? {} : { hesap }) }, tazelenmis(l, o), o.dizilmemis);
      return { deger: r.deger as Calisma };
    },
    sonuAl: (): SatirKomutu | undefined => { const k = l.at(-1)?.komut; l = yedegiKoy(c, l.slice(0, -1), KISI, HESAP, biten); tam = tam.slice(0, -1); return k; },
    // Kokpit'in Geri'si: sondaki dizmeler ve son komut birlikte düşer; geri alınan komut İleri için döner.
    geri: (): TaslakKomutu | null => { const n = l.findLastIndex((x) => x.komut.tur !== 'diz'); if (n < 0) return null; const k = l[n]!.komut; l = yedegiKoy(c, l.slice(0, n), KISI, HESAP, biten); tam = tam.slice(0, n); return k as TaslakKomutu; },
  };
}
export type Kokpit = Awaited<ReturnType<typeof kokpit>>;

export const isler = (c: Calisma): Op[] => Object.values(c.plan.ops).filter((x) => !x.fas && x.act !== 1 && x.S >= SIMDI + 4);
export const tasi = (x: Op, S: number, m = x.m): TaslakKomutu => ({ tur: 'tasi', isId: x.id, tezgah: m, baslangic: S });

// Bilinen türler; yeni komut türü eklenince burada karşılığı istenir (tip) ve sözleşmeyle karşılaştırılır.
export type Uretici = (v: Calisma, x: Op, r: () => number, cikan: string[]) => TaslakKomutu | null;
export const sec = <T>(l: readonly T[], r: () => number): T | undefined => l[Math.floor(r() * l.length)];
export const URET: Record<TaslakKomutu['tur'], Uretici> = {
  'tasi': (v, x, r) => { const h = sec(isler(v).filter((y) => y.m === x.m), r); return h === undefined ? null : tasi(x, h.S); },
  'plana-al': (_v, x, _r, cikan) => (cikan.length === 0 ? null : { tur: 'plana-al', emirId: cikan[0]!, tezgah: x.m, baslangic: x.S }),
  'plandan-cikar': (_v, x) => ({ tur: 'plandan-cikar', emirler: [x.job] }),
  'yon': (_v, x, r) => ({ tur: 'yon', emirId: x.job, yon: r() < 0.5 ? 'geri' : 'ileri' }),
  'ayar': (v, _x) => ({ tur: 'ayar', ayar: { w: { famK: v.w['famK'] === 0.5 ? 0.3 : 0.5 }, param: {}, ac: [], kapat: [] }, ayrinti: '' }),
  'sira': (v, x, r) => { const s = v.D.siparisler.map((y) => y.id).filter((y) => y !== x.job); s.splice(Math.floor(r() * 5), 0, x.job); return { tur: 'sira', sira: s.slice(0, 5), isler: s.slice(0, 5) }; },
  'istasyon-sira': (v, x, r) => { const s = isler(v).filter((y) => y.m === x.m && !y.id.includes('~')).sort((p, q) => p.S - q.S).map((y) => y.id).filter((y) => y !== x.id); s.splice(Math.floor(r() * (s.length + 1)), 0, x.id); return x.id.includes('~') ? null : { tur: 'istasyon-sira', tezgah: x.m, isId: x.id, sira: s.slice(0, s.indexOf(x.id) + 1) }; },
  'istasyon-sira-kaldir': (v) => { const m = Object.keys((v.w['istSira'] ?? {}) as Nesne); return m.length === 0 ? null : { tur: 'istasyon-sira-kaldir', tezgahlar: m.slice(0, 1) }; },
  'sabitleme-coz': (v, _x, r) => { const id = sec(Object.keys(v.locks), r); return id === undefined ? null : { tur: 'sabitleme-coz', isId: id }; },
  'yeniden-planla': (_v, x, r) => { const z = r(); return { tur: 'yeniden-planla', isler: [x.job], ...(z < 0.4 ? { kilitKaldir: true } : z < 0.8 ? { baslamisDiz: true } : {}) }; },
  'durus': (_v, x) => ({ tur: 'durus', tezgah: x.m, bas: Math.ceil(x.S), bit: Math.ceil(x.S) + 3, neden: 'arıza' }),
  'durus-sil': (v) => { const d = v.down.find((y) => !y.oto); return d === undefined ? null : { tur: 'durus-sil', tezgah: d.m, bas: d.from, bit: d.to }; },
  'ek-mesai': (v, x, r) => { const gun = r() < 0.5 ? 5 : 6; return v.ekMesai.some((e) => e.gun === gun) ? null : { tur: 'ek-mesai', tezgah: x.m, gun, vardiya: '3', personel: null }; },
  'ek-mesai-sil': (v) => { const e = v.ekMesai[0]; return e === undefined ? null : { tur: 'ek-mesai-sil', tezgah: e.m, gun: e.gun, vardiya: e.vardiya }; },
  'adim-uzadi': (_v, x) => ({ tur: 'adim-uzadi', isId: x.id, ekSaat: 4 }),
  'adim-uzadi-sil': (v) => { const id = Object.keys((v.w['adimEk'] ?? {}) as Nesne)[0]; return id === undefined ? null : { tur: 'adim-uzadi-sil', isId: id }; },
  'adim-bekler': (_v, x) => ({ tur: 'adim-bekler', isId: x.id, kadar: Math.ceil(x.S) + 6, neden: 'malzeme' }),
  'adim-bekler-sil': (v) => { const id = Object.keys((v.w['adimBekle'] ?? {}) as Nesne)[0]; return id === undefined ? null : { tur: 'adim-bekler-sil', isId: id }; },
  'elle-bol': (v, x) => {
    const b = x.id.includes('~') ? 'pay' : elleBolAdimi(v, x.id); if (typeof b === 'string' || b.adet < 2) return null;
    const n = Math.floor(b.adet / 2); return { tur: 'elle-bol', isId: x.id, paylar: [{ adet: n, tezgah: b.tezgahlar[0]! }, { adet: b.adet - n, tezgah: b.tezgahlar.at(-1)! }] };
  },
  'elle-bol-sil': (v) => { const id = Object.keys(v.elleBol ?? {})[0]; return id === undefined ? null : { tur: 'elle-bol-sil', isId: id }; },
};
